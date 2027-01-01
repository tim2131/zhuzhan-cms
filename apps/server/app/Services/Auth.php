<?php
namespace App\Services;

use App\Support\Cookies;
use App\Support\Ctx;
use App\Support\Db;
use App\Support\J;
use App\Support\Jwt;
use App\Support\Shared;

/**
 * 登入憑證：JWT 放在 httpOnly cookie；閒置時間依站台「使用者設定」，每次請求都回資料庫確認帳號狀態
 * （ISO 27001 A.5.15 存取控制、A.5.18 存取權限、A.8.5 安全鑑別）
 */
final class Auth
{
    /** 閒置登出分鐘數：0 代表不限制，示範版上限 12 小時 */
    public static function idleSeconds(int $minutes): int { return ($minutes > 0 ? $minutes : 720) * 60; }

    public static function issue(int $userId, int $ver, string $sbx, int $site, int $idleMinutes): void
    {
        $ttl = self::idleSeconds($idleMinutes);
        Cookies::set(Cookies::SESSION, Jwt::sign(['sbx' => $sbx, 'ver' => $ver, 'site' => $site, 'idle' => $idleMinutes], $ttl, (string) $userId), $ttl);
    }

    public static function clear(): void { Cookies::clear(Cookies::SESSION); }

    /** 帳號還能不能使用：停用、到期（到期日當天整天仍可登入） */
    public static function accountProblem(array $u): ?string
    {
        if ($u['status'] !== 'active') return '帳號已停用，請聯絡網站管理者';
        if (!empty($u['expires_at']) && substr((string) $u['expires_at'], 0, 10) < J::today()) return '帳號已超過使用期限，請聯絡網站管理者';
        return null;
    }

    /** 密碼是否要強制變更：新帳號、管理者重設、或超過密碼有效天數 */
    public static function mustChange(array $u, array $userSettings): bool
    {
        if (!empty($u['must_change_password'])) return true;
        $p = $userSettings['password'];
        if (empty($p['forceChangeOnExpire']) || empty($u['password_changed_at'])) return false;
        return time() - J::ts($u['password_changed_at']) > $p['maxAgeDays'] * 86400;
    }

    /**
     * 有登入就帶出使用者、目前站台與權限，沒有也不擋。
     * $want：這個分頁正在管理的站台代號（X-Site 標頭）。每個分頁各自記自己的站台，同時開兩個分頁管兩個站台不會互相影響；
     * 沒帶就用登入憑證裡的（最後一次切換到的站台）。
     */
    public static function load(?string $token, ?string $want = null): void
    {
        $ctx = Ctx::get();
        if (!$token || !$ctx->sandbox) return;
        $c = Jwt::verify($token);
        if (!$c) { self::clear(); return; }
        if (($c['sbx'] ?? null) !== $ctx->sandbox['id']) return;
        $u = Db::one('SELECT * FROM users WHERE id = ? AND sandbox_id = ?', [(int) ($c['sub'] ?? 0), $ctx->sandbox['id']]);
        if (!$u || (int) $u['token_version'] !== (int) ($c['ver'] ?? -1) || self::accountProblem($u)) { self::clear(); return; }
        $home = Site::get($ctx->sandbox['id'], (int) $u['site_id']);
        if (!$home) return;
        // 只有主站台的最高管理者、救援帳號可以進其他站台
        $roams = $home['isMain'] && in_array($u['role'], ['super', 'rescue'], true);
        $reach = fn (?array $s) => $s && ($s['id'] === $home['id'] || $roams) ? $s : null;
        $saved = (int) ($c['site'] ?? 0) === $home['id'] ? $home : ($reach(Site::get($ctx->sandbox['id'], (int) ($c['site'] ?? 0))) ?? $home);
        $site = $saved;
        if ($want !== null && $want !== $saved['code']) {
            $site = $reach(Site::get($ctx->sandbox['id'], null, $want)) ?? $saved;
            // 站台剛被刪除、或換了帳號：不能默默改到別的站台，由 Need 擋下並請前端重新確認
            $ctx->siteGone = $site['code'] !== $want;
        }
        $ctx->user = ['id' => (int) $u['id'], 'account' => $u['account'], 'name' => $u['name'], 'email' => $u['email'], 'role' => $u['role'], 'homeSiteId' => $home['id'], 'mustChange' => self::mustChange($u, $home['settings']['users'])];
        $ctx->site = $site;
        $ctx->perms = array_fill_keys(Shared::rolePerms($u['role'], $site['settings']['permissions'] ?? null, $site['isMain']), true);
        // 滑動期限：超過 1 分鐘就換發，並記錄最後活動時間
        if (time() - (int) ($c['iat'] ?? 0) > 60) {
            self::issue($ctx->user['id'], (int) $c['ver'], $ctx->sandbox['id'], $saved['id'], (int) $home['settings']['users']['login']['idleLogoutMinutes']);
            Db::exec('UPDATE users SET last_active_at = ? WHERE id = ?', [J::now(), $ctx->user['id']]);
        }
    }
}

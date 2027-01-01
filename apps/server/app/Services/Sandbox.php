<?php
namespace App\Services;

use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;

/**
 * 訪客沙盒：每位訪客第一次進站時，從示範資料快照（database/demo/snapshot.json）複製一份完整的網站，
 * 所有 ID 重新對應、日期以「現在」重新換算；超過期限自動清除。
 * 快照由 TypeScript 的示範資料產生（apps/api/scripts-export.ts），兩邊永遠一致。
 */
final class Sandbox
{
    private static ?array $snap = null;
    private static int $now = 0;
    /** 示範活動「光影藝術節」的年份和月份：永遠是接下來的那個月 */
    private static array $fest = [];

    public static function ttl(): int { return (int) round(config('zz.sandbox_ttl_hours') * 3600); }

    public static function find(string $id): ?array
    {
        $r = Db::one('SELECT id, created_at, last_seen_at, permanent FROM sandboxes WHERE id = ?', [$id]);
        if (!$r) return null;
        $last = J::ts($r['last_seen_at']);
        $permanent = (bool) $r['permanent'];
        // 從建立那天算起，示範公告的日期才不會越放越舊。站長的正式資料不會到期
        $created = J::ts($r['created_at']);
        if (!$permanent && time() - $created > self::ttl()) return null;
        return ['id' => $r['id'], 'lastSeen' => $last, 'expires' => $permanent ? null : $created + self::ttl(), 'permanent' => $permanent];
    }

    /**
     * 正式模式（站長）的資料：一個永久保存的沙盒。第一次使用時從示範資料複製一份，
     * 只保留一個最高管理者當站長帳號（帳號、密碼來自環境變數 OWNER_ACCOUNT／OWNER_PASSWORD），
     * 其他示範帳號一律停用並換成隨機密碼——示範密碼是公開的，不能拿來登入正式資料。
     * 密碼以環境變數為準：在主機上改了 OWNER_PASSWORD，下次登入時自動更新（其他裝置會登出）。
     */
    public static function owner(): ?array
    {
        $pw = (string) config('zz.owner_password');
        if (strlen($pw) < 12) return null;
        $account = trim((string) config('zz.owner_account')) ?: 'owner';
        $r = Db::one('SELECT id, last_seen_at FROM sandboxes WHERE permanent = 1 ORDER BY created_at, id LIMIT 1');
        if (!$r) {
            $id = rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
            Db::tx(function () use ($id, $account, $pw) {
                Db::exec('INSERT INTO sandboxes (id, ip_hash, created_at, last_seen_at, permanent) VALUES (?, ?, ?, ?, 1)', [$id, str_repeat('0', 16), J::now(), J::now()]);
                self::seed($id);
                $main = (int) Db::val('SELECT id FROM sites WHERE sandbox_id = ? AND is_main = 1', [$id]);
                $owner = Db::one("SELECT id FROM users WHERE site_id = ? AND role = 'super' ORDER BY id LIMIT 1", [$main]);
                $cost = ['cost' => (int) config('zz.bcrypt_cost')];
                foreach (Db::q('SELECT id FROM users WHERE sandbox_id = ?', [$id]) as $u) {
                    if ($owner && (int) $u['id'] === (int) $owner['id']) continue;
                    Db::exec("UPDATE users SET status = 'disabled', password_hash = ?, token_version = token_version + 1 WHERE id = ?", [password_hash(bin2hex(random_bytes(24)), PASSWORD_BCRYPT, $cost), $u['id']]);
                }
                if ($owner) Db::exec("UPDATE users SET account = ?, name = '站長', password_hash = ?, status = 'active', must_change_password = 0, failed_count = 0, locked_until = NULL, expires_at = NULL, password_changed_at = ? WHERE id = ?", [$account, password_hash($pw, PASSWORD_BCRYPT, $cost), J::now(), $owner['id']]);
            });
            $r = ['id' => $id, 'last_seen_at' => J::now()];
        }
        // 帳號名稱與密碼以環境變數為準
        $u = self::ownerUser($r['id']);
        if ($u) {
            if ($u['account'] !== $account && !Db::one('SELECT id FROM users WHERE site_id = ? AND account = ? AND id <> ?', [$u['site_id'], $account, $u['id']])) Db::exec('UPDATE users SET account = ? WHERE id = ?', [$account, $u['id']]);
            if (!password_verify($pw, $u['password_hash'])) Db::exec('UPDATE users SET password_hash = ?, password_changed_at = ?, token_version = token_version + 1, failed_count = 0, locked_until = NULL WHERE id = ?', [password_hash($pw, PASSWORD_BCRYPT, ['cost' => (int) config('zz.bcrypt_cost')]), J::now(), $u['id']]);
        }
        return ['id' => $r['id'], 'lastSeen' => J::ts($r['last_seen_at']), 'expires' => null, 'permanent' => true];
    }

    /** 正式資料裡的站長帳號：主站台第一個最高管理者 */
    public static function ownerUser(string $sbx): ?array
    {
        return Db::one("SELECT u.* FROM users u JOIN sites s ON s.id = u.site_id WHERE s.sandbox_id = ? AND s.is_main = 1 AND u.role = 'super' ORDER BY u.id LIMIT 1", [$sbx]);
    }

    public static function touch(string $id): void
    {
        Db::exec('UPDATE sandboxes SET last_seen_at = ? WHERE id = ?', [J::now(), $id]);
    }

    public static function create(string $ip): array
    {
        // 順便清理過期的沙盒（約每 20 次建立清一次），沒有排程器的免費主機也不會越堆越多
        if (random_int(1, 20) === 1) self::purge();
        $max = (int) config('zz.max_sandboxes');
        if ((int) Db::val('SELECT COUNT(*) FROM sandboxes WHERE permanent = 0') >= $max) {
            self::purge();
            // 還是滿的：清掉最久沒用的示範資料，新訪客永遠進得來（站長的正式資料不受影響）
            $over = (int) Db::val('SELECT COUNT(*) FROM sandboxes WHERE permanent = 0') - $max + 1;
            if ($over > 0) foreach (Db::q('SELECT id FROM sandboxes WHERE permanent = 0 ORDER BY last_seen_at LIMIT ' . min(50, $over)) as $old) Db::exec('DELETE FROM sandboxes WHERE id = ? AND permanent = 0', [$old['id']]);
        }
        $id = rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
        // 只存雜湊後的 IP（A.8.11 資料遮罩）
        $ipHash = substr(hash('sha256', $ip . config('zz.jwt_secret')), 0, 16);
        Db::tx(function () use ($id, $ipHash) {
            Db::exec('INSERT INTO sandboxes (id, ip_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)', [$id, $ipHash, J::now(), J::now()]);
            self::seed($id);
        });
        Db::exec("INSERT INTO counters (k, n) VALUES ('visits', 1) ON DUPLICATE KEY UPDATE n = n + 1");
        return ['id' => $id, 'lastSeen' => time(), 'expires' => time() + self::ttl(), 'permanent' => false];
    }

    /** 重設示範資料：刪掉站台（其餘資料表依外鍵連帶刪除）與修訂版本，再重新複製 */
    public static function reset(string $id): void
    {
        if ((int) Db::val('SELECT permanent FROM sandboxes WHERE id = ?', [$id]) === 1) throw ApiError::forbidden('正式資料不能重設');
        Db::tx(function () use ($id) {
            Db::exec('DELETE FROM revisions WHERE sandbox_id = ?', [$id]);
            Db::exec('DELETE FROM sites WHERE sandbox_id = ?', [$id]);
            self::seed($id);
            Db::exec('UPDATE sandboxes SET created_at = ? WHERE id = ?', [J::now(), $id]);
        });
    }

    public static function purge(): int
    {
        return Db::exec('DELETE FROM sandboxes WHERE permanent = 0 AND created_at < ?', [J::now(-self::ttl())]);
    }

    /* ------------------------------------------------------------ 複製快照 */

    private static function snapshot(): array
    {
        return self::$snap ??= json_decode(file_get_contents(database_path('demo/snapshot.json')), true);
    }

    /** 快照裡的相對時間 {$t: 秒} / {$d: 天} 換成實際日期 */
    private static function v(mixed $v): mixed
    {
        if (is_array($v) && array_key_exists('$t', $v)) return gmdate('Y-m-d H:i:s', self::$now + (int) $v['$t']);
        if (is_array($v) && array_key_exists('$d', $v)) return gmdate('Y-m-d', strtotime(gmdate('Y-m-d', self::$now) . ' 00:00:00 UTC') + (int) $v['$d'] * 86400);
        return is_string($v) ? strtr($v, self::$fest) : $v;
    }

    /** 快照裡的藝術節寫的是 2027 年 3 月（3/1–3/30），換成下個月；二月放不下三十天，直接到三月 */
    private static function festival(int $now): array
    {
        $at = $now + 8 * 3600;
        $y = (int) gmdate('Y', $at);
        $m = (int) gmdate('n', $at) + 1;
        if ($m > 12) { $m = 1; $y++; }
        if ($m === 2) $m = 3;
        $out = [];
        foreach (['2027 港町光影藝術節', '2027 光影藝術節', 'HARBOR LIGHTS 2027', '2027 年度展覽預告', 'season-2027', 'zz-eyebrow\\">2027<'] as $s) $out[$s] = str_replace('2027', (string) $y, $s);
        foreach (['1–3/7', '8–3/21', '22–3/30'] as $s) $out['>3/' . $s . '<'] = '>' . $m . '/' . str_replace('–3/', '–' . $m . '/', $s) . '<';
        $out['最後更新：2026 年 12 月'] = '最後更新：' . gmdate('Y 年 n 月', $at - 20 * 86400);
        return $out;
    }

    /** 編輯器內容裡的元件設定（data-props）與站內圖片網址也要換成新的 ID */
    private static function remapBody(?string $json, array $map): ?string
    {
        if ($json === null) return null;
        $json = str_replace('© 2026', '© ' . gmdate('Y', time() + 8 * 3600), $json); // 頁尾年份跟著今年
        $json = preg_replace_callback('/(&quot;|\\\\")(feed|nav)\1:(\d+)/', function ($m) use ($map) {
            $t = $m[2] === 'feed' ? 'feeds' : 'navbars';
            return $m[1] . $m[2] . $m[1] . ':' . ($map[$t][(int) $m[3]] ?? $m[3]);
        }, $json);
        return preg_replace_callback('#/api/media/(\d+)/file#', fn ($m) => '/api/media/' . ($map['media'][(int) $m[1]] ?? $m[1]) . '/file', $json);
    }

    private static function seed(string $sbx): void
    {
        $s = self::snapshot();
        self::$now = time();
        self::$fest = self::festival(self::$now);
        $map = ['sites' => [], 'users' => [], 'terms' => [], 'media' => [], 'contents' => [], 'templates' => [], 'navbars' => [], 'nav_items' => [], 'feeds' => []];
        // 用參照取得最新的對應表（箭頭函式會複製一份，後來加入的 ID 看不到）
        $m = function (string $t, $old) use (&$map) { return $old === null ? null : ($map[$t][(int) $old] ?? null); };

        // 一筆一筆寫入、取得新 ID（之後的資料表要用）
        $ins = function (string $table, array $row, bool $withSbx = true) use ($sbx): int {
            unset($row['id']);
            $row = array_map(fn ($v) => self::v($v), $row);
            if ($withSbx) $row = ['sandbox_id' => $sbx] + $row;
            $cols = array_keys($row);
            return Db::insert("INSERT INTO {$table} (" . implode(',', $cols) . ') VALUES (' . Db::in($cols) . ')', array_values($row));
        };
        // 不會被其他資料參照的資料表：分批一次寫入
        $bulk = function (string $table, array $rows) {
            if (!$rows) return;
            foreach (array_chunk($rows, 100) as $chunk) {
                $cols = array_keys($chunk[0]);
                $ph = '(' . Db::in($cols) . ')';
                $vals = [];
                foreach ($chunk as $r) foreach ($cols as $c) $vals[] = self::v($r[$c]);
                Db::exec("INSERT INTO {$table} (" . implode(',', $cols) . ') VALUES ' . implode(',', array_fill(0, count($chunk), $ph)), $vals);
            }
        };

        foreach ($s['sites'] as $r) $map['sites'][$r['id']] = $ins('sites', $r);
        foreach ($s['users'] as $r) { $r['site_id'] = $m('sites', $r['site_id']); $map['users'][$r['id']] = $ins('users', $r); }
        foreach ($s['terms'] as $r) { $r['site_id'] = $m('sites', $r['site_id']); $map['terms'][$r['id']] = $ins('terms', $r); }
        foreach ($s['media'] as $r) {
            $r['site_id'] = $m('sites', $r['site_id']); $r['category_id'] = $m('terms', $r['category_id']); $r['uploader_id'] = $m('users', $r['uploader_id']);
            $map['media'][$r['id']] = $ins('media', $r);
        }
        foreach ($s['navbars'] as $r) { $r['site_id'] = $m('sites', $r['site_id']); $r['brand_media_id'] = $m('media', $r['brand_media_id']); $map['navbars'][$r['id']] = $ins('navbars', $r); }
        foreach ($s['feeds'] as $r) { $r['site_id'] = $m('sites', $r['site_id']); $map['feeds'][$r['id']] = $ins('feeds', $r); }
        foreach ($s['contents'] as $r) {
            foreach (['site_id' => 'sites', 'author_id' => 'users', 'category_id' => 'terms', 'featured_media_id' => 'media', 'review_by' => 'users'] as $col => $t) $r[$col] = $m($t, $r[$col]);
            $r['body'] = self::remapBody($r['body'], $map);
            $r['pending_body'] = self::remapBody($r['pending_body'], $map);
            $map['contents'][$r['id']] = $ins('contents', $r);
        }
        foreach ($s['templates'] as $r) {
            $r['site_id'] = $m('sites', $r['site_id']); $r['author_id'] = $m('users', $r['author_id']); $r['body'] = self::remapBody($r['body'], $map);
            $map['templates'][$r['id']] = $ins('templates', $r);
        }
        foreach ($s['nav_items'] as $r) {
            $r['navbar_id'] = $m('navbars', $r['navbar_id']); $r['parent_id'] = $m('nav_items', $r['parent_id']);
            $r['ref_id'] = match ($r['type']) { 'page', 'post' => $m('contents', $r['ref_id']), 'category' => $m('terms', $r['ref_id']), default => null };
            $map['nav_items'][$r['id']] = $ins('nav_items', $r, false);
        }
        $bulk('feed_items', array_map(function ($r) use ($m) {
            unset($r['id']);
            $r['feed_id'] = $m('feeds', $r['feed_id']); $r['media_id'] = $m('media', $r['media_id']);
            $r['ref_id'] = in_array($r['link_type'], ['page', 'post'], true) ? $m('contents', $r['ref_id']) : null;
            return $r;
        }, $s['feed_items']));
        $bulk('content_tags', array_map(fn ($r) => ['content_id' => $m('contents', $r['content_id']), 'term_id' => $m('terms', $r['term_id'])], $s['content_tags']));
        $bulk('revisions', array_map(function ($r) use ($m, $sbx, $map) {
            unset($r['id']);
            $r['entity_id'] = $m($r['entity'] === 'template' ? 'templates' : 'contents', $r['entity_id']);
            $r['author_id'] = $m('users', $r['author_id']); $r['body'] = self::remapBody($r['body'], $map);
            return ['sandbox_id' => $sbx] + $r;
        }, $s['revisions']));
        $bulk('site_components', array_map(fn ($r) => ['site_id' => $m('sites', $r['site_id'])] + $r, $s['site_components']));
        $bulk('logs', array_map(function ($r) use ($m, $sbx) {
            unset($r['id']);
            $r['site_id'] = $m('sites', $r['site_id']); $r['user_id'] = $m('users', $r['user_id']);
            return ['sandbox_id' => $sbx] + $r;
        }, $s['logs']));
        $bulk('blocks', array_map(function ($r) use ($m, $sbx, $map) {
            unset($r['id']);
            $r['site_id'] = $m('sites', $r['site_id']); $r['owner_id'] = $m('users', $r['owner_id']); $r['body'] = self::remapBody($r['body'], $map);
            return ['sandbox_id' => $sbx] + $r;
        }, $s['blocks'] ?? []));

        // 站台設定裡的首頁、分享圖、網站圖示也要換成新 ID
        foreach ($s['sites'] as $r) {
            $set = J::arr($r['settings']);
            if (!empty($set['web']['homePageId'])) $set['web']['homePageId'] = $m('contents', $set['web']['homePageId']);
            foreach (['shareImage', 'favicon', 'logo'] as $k) if (!empty($set['web'][$k])) $set['web'][$k] = $m('media', $set['web'][$k]);
            Db::exec('UPDATE sites SET settings = ? WHERE id = ?', [J::enc($set), $map['sites'][$r['id']]]);
        }
    }
}

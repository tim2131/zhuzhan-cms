<?php
namespace App\Http\Controllers;

use App\Http\Middleware\Boot;
use App\Services\Audit;
use App\Services\Auth;
use App\Services\Sandbox;
use App\Services\Site;
use App\Support\ApiError;
use App\Support\Cookies;
use App\Support\Db;
use App\Support\Ip;
use App\Support\J;
use App\Support\Jwt;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/**
 * 帳號：進站、登入（連續失敗鎖定、兩步驟驗證）、登出、切換站台、個人資料、改密碼、忘記密碼、重設示範資料
 * ISO 27001 A.5.17 鑑別資訊、A.8.5 安全鑑別、A.8.15 日誌
 */
class AuthController extends Controller
{
    /** 站長正式資料的 cookie 保存 400 天（瀏覽器上限），登出時清除 */
    private const OWNER_COOKIE = 400 * 86400;

    /** 帳號不存在時也跑一次比對，回應時間一致（無法藉此判斷帳號是否存在） */
    private const DUMMY_HASH = '$2y$10$4t7CN7F8ReLvDJVI3DvZVOvRIsIy1hYhLzO9jMr5uQbXTyxRLJe9e';

    /** 目前登入者：給前端決定選單、按鈕與畫面 */
    private function me(): ?array
    {
        $ctx = $this->ctx;
        if (!$ctx->user || !$ctx->site) return null;
        $u = $ctx->user;
        $super = in_array($u['role'], ['super', 'rescue'], true);
        $home = Site::get($ctx->sbx(), $u['homeSiteId']);
        $canSwitch = ($home['isMain'] ?? false) && $super;
        // 站台清單帶上「等你審核」的篇數：不用一個一個切過去看
        $sites = $canSwitch ? Db::q("SELECT s.id, s.code, s.name, s.is_main, s.status, (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id AND c.review_status = 'pending' AND c.deleted_at IS NULL AND (c.review_by IS NULL OR c.review_by <> ?)) AS pending FROM sites s WHERE s.sandbox_id = ? ORDER BY s.is_main DESC, s.id", [$u['id'], $ctx->sbx()]) : [];
        $s = $ctx->site;
        return [
            'id' => $u['id'], 'account' => $u['account'], 'name' => $u['name'], 'email' => $u['email'], 'role' => $u['role'], 'roleLabel' => Shared::c('roleLabel')[$u['role']],
            'mustChange' => $u['mustChange'], 'perms' => array_keys($ctx->perms),
            'site' => ['id' => $s['id'], 'code' => $s['code'], 'name' => $s['name'], 'isMain' => $s['isMain'], 'homePageId' => $s['settings']['web']['homePageId'] ?? null, 'theme' => $s['settings']['theme']],
            'homeSiteId' => $u['homeSiteId'],
            'sites' => array_map(fn ($x) => ['id' => (int) $x['id'], 'code' => $x['code'], 'name' => $x['name'], 'isMain' => (bool) $x['is_main'], 'status' => $x['status'], 'pending' => (int) $x['pending']], $sites),
            'idleMinutes' => (int) ($home['settings']['users']['login']['idleLogoutMinutes'] ?? 30),
            'pendingReviews' => $ctx->has('post.review') ? (int) Db::val("SELECT COUNT(*) FROM contents WHERE site_id = ? AND review_status = 'pending' AND deleted_at IS NULL AND (review_by IS NULL OR review_by <> ?)", [$s['id'], $u['id']]) : 0,
        ];
    }

    /** 進站：建立（或沿用）訪客沙盒、發 CSRF token、回傳目前登入者與示範帳號 */
    public function session(Request $r)
    {
        $ctx = $this->ctx;
        if (!$ctx->sandbox) { $ctx->sandbox = Sandbox::create(Ip::client($r)); $ctx->sandboxCreated = true; }
        $owner = !empty($ctx->sandbox['permanent']);
        Cookies::set(Cookies::SANDBOX, $ctx->sandbox['id'], $owner ? self::OWNER_COOKIE : Sandbox::ttl());
        $csrf = Boot::issueCsrf($r);
        $sites = Db::q("SELECT code, name, is_main FROM sites WHERE sandbox_id = ? AND status = 'active' ORDER BY is_main DESC, id", [$ctx->sandbox['id']]);
        $siteList = array_map(fn ($s) => ['code' => $s['code'], 'name' => $s['name'], 'isMain' => (bool) $s['is_main']], $sites);
        return [
            'csrf' => $csrf, 'me' => $this->me(), 'brand' => Shared::c('brand'),
            // mode：demo＝訪客的示範資料（會到期清除）；owner＝站長的正式資料（永久保存，不提供示範帳號）
            'mode' => $owner ? 'owner' : 'demo',
            'ownerLogin' => strlen((string) config('zz.owner_password')) >= 12,
            'demo' => $owner
                ? ['password' => '', 'accounts' => [], 'sites' => $siteList, 'expiresAt' => null]
                : ['password' => Shared::c('demoPassword'), 'accounts' => Shared::c('demoAccounts'), 'sites' => $siteList, 'expiresAt' => gmdate('Y-m-d\TH:i:s', $ctx->sandbox['expires']) . '.000Z'],
        ];
    }

    public function me_() { return $this->me(); }

    private function startSession(array $u, int $siteId): void
    {
        $ctx = $this->ctx;
        $site = Site::get($ctx->sbx(), $siteId);
        Db::exec('UPDATE users SET failed_count = 0, locked_until = NULL, last_login_at = ?, last_active_at = ? WHERE id = ?', [J::now(), J::now(), $u['id']]);
        Auth::issue((int) $u['id'], (int) $u['token_version'], $ctx->sbx(), $site['id'], (int) $site['settings']['users']['login']['idleLogoutMinutes']);
        $ctx->user = ['id' => (int) $u['id'], 'account' => $u['account'], 'name' => $u['name'], 'email' => $u['email'], 'role' => $u['role'], 'homeSiteId' => $site['id'], 'mustChange' => Auth::mustChange($u, $site['settings']['users'])];
        Audit::log('auth', $u['role'] === 'rescue' ? '救援帳號登入' : '登入成功', $u['account'], null, $site['id']);
    }

    public function login()
    {
        $v = V::of($this->in());
        $code = $v->text('site', 40, '站台', false, null, 'main');
        $account = $v->text('account', 120, '帳號', true, '請輸入帳號');
        $password = $v->str('password', 200, '請輸入密碼', true, 1, '請輸入密碼');
        $asOwner = ($this->in()['owner'] ?? false) === true;
        $v->done();
        $ctx = $this->ctx;
        // 站長登入：改用正式資料（永久保存）；示範密碼在正式資料裡一律無效
        if ($asOwner) {
            $sb = Sandbox::owner();
            if (!$sb) throw ApiError::bad('還沒有設定站長帳號（主機的環境變數 OWNER_PASSWORD）');
            $ctx->sandbox = $sb;
        } elseif (!empty($ctx->sandbox['permanent'])) {
            // 在正式資料的瀏覽器改用示範帳號：換回一份新的示範資料
            $ctx->sandbox = Sandbox::create(Ip::client(request()));
            Cookies::set(Cookies::SANDBOX, $ctx->sandbox['id'], Sandbox::ttl());
        }
        $site = Site::get($ctx->sbx(), null, $code ?: 'main');
        if (!$site || $site['status'] !== 'active') throw ApiError::bad('找不到這個站台，或站台已停用');
        $u = Db::one('SELECT * FROM users WHERE site_id = ? AND (account = ? OR email = ?)', [$site['id'], $account, strtolower($account)]);
        $rules = $site['settings']['users']['login'];
        $locked = $u && $u['locked_until'] ? J::ts($u['locked_until']) : null;
        if ($u && $locked && $locked > time()) throw new ApiError(423, '密碼錯誤次數過多，帳號已暫時鎖定，請 ' . (int) ceil(($locked - time()) / 60) . ' 分鐘後再試，或請管理者解除鎖定', 'LOCKED');
        $ok = password_verify($password, $u['password_hash'] ?? self::DUMMY_HASH);
        if (!$u || !$ok) {
            if ($u) {
                $failed = (int) $u['failed_count'] + 1;
                $lock = $rules['maxFailures'] > 0 && $failed >= $rules['maxFailures'] && $rules['lockMinutes'] > 0;
                Db::exec('UPDATE users SET failed_count = ?, locked_until = ? WHERE id = ?', [$lock ? 0 : $failed, $lock ? J::now($rules['lockMinutes'] * 60) : null, $u['id']]);
                Audit::log('auth', $lock ? "帳號已鎖定（連續錯誤 {$failed} 次）" : '登入失敗（密碼錯誤）', $u['account'], null, $site['id']);
                if ($lock) throw new ApiError(423, "密碼連續錯誤 {$failed} 次，帳號已鎖定 {$rules['lockMinutes']} 分鐘", 'LOCKED');
            }
            throw ApiError::unauthorized('帳號或密碼錯誤');
        }
        if ($p = Auth::accountProblem($u)) throw ApiError::forbidden($p);
        // 太久沒登入自動停用（使用者設定「閒置停用天數」）
        if ($rules['idleDisableDays'] > 0 && $u['last_login_at'] && time() - J::ts($u['last_login_at']) > $rules['idleDisableDays'] * 86400 && $u['role'] !== 'rescue') {
            Db::exec("UPDATE users SET status = 'disabled' WHERE id = ?", [$u['id']]);
            Audit::log('auth', "超過 {$rules['idleDisableDays']} 天未登入，帳號自動停用", $u['account'], null, $site['id']);
            throw ApiError::forbidden("超過 {$rules['idleDisableDays']} 天沒有登入，帳號已自動停用，請聯絡網站管理者");
        }
        // 兩步驟驗證：站台開啟、且帳號本身也開啟的使用者才需要
        if (!empty($site['settings']['users']['twofa']['enabled']) && $u['twofa']) {
            $code6 = str_pad((string) random_int(0, 999_999), 6, '0', STR_PAD_LEFT);
            Db::exec('DELETE FROM otp_codes WHERE user_id = ?', [$u['id']]);
            Db::exec('INSERT INTO otp_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)', [$u['id'], hash('sha256', $code6 . $u['id']), J::now(300)]);
            Cookies::set(Cookies::OTP, Jwt::sign(['sbx' => $ctx->sbx(), 'site' => $site['id'], 'purpose' => 'otp'], 300, (string) $u['id']), 300);
            if ($asOwner) Cookies::set(Cookies::SANDBOX, $ctx->sbx(), self::OWNER_COOKIE);
            // 示範版不寄信，直接把驗證碼顯示在畫面上
            return ['otp' => true, 'email' => Shared::maskEmail($u['email']), 'demoCode' => $code6];
        }
        $this->startSession($u, $site['id']);
        if ($asOwner) Cookies::set(Cookies::SANDBOX, $ctx->sbx(), self::OWNER_COOKIE);
        return ['otp' => false, 'mustChange' => $ctx->user['mustChange']];
    }

    public function otp()
    {
        $ctx = $this->ctx;
        $code = preg_replace('/\D/', '', (string) (is_scalar($this->in()['code'] ?? null) ? $this->in()['code'] : ''));
        $t = Jwt::verify(request()->cookies->get(Cookies::OTP));
        if (!$t) throw new ApiError(401, '驗證碼已過期，請重新登入', 'OTP_EXPIRED');
        if (($t['purpose'] ?? '') !== 'otp' || ($t['sbx'] ?? '') !== $ctx->sbx()) throw ApiError::unauthorized('驗證碼已過期，請重新登入');
        $uid = (int) $t['sub'];
        $o = Db::one('SELECT * FROM otp_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1', [$uid]);
        if (!$o || J::ts($o['expires_at']) < time() || (int) $o['tries'] >= 5) {
            Cookies::clear(Cookies::OTP);
            throw new ApiError(401, '驗證碼已過期或錯誤次數過多，請重新登入', 'OTP_EXPIRED');
        }
        if (!hash_equals($o['code_hash'], hash('sha256', $code . $uid))) {
            Db::exec('UPDATE otp_codes SET tries = tries + 1 WHERE id = ?', [$o['id']]);
            throw ApiError::bad('驗證碼不正確，還可以再試 ' . (4 - (int) $o['tries']) . ' 次', ['code' => '驗證碼不正確']);
        }
        Db::exec('DELETE FROM otp_codes WHERE user_id = ?', [$uid]);
        Cookies::clear(Cookies::OTP);
        $u = Db::one('SELECT * FROM users WHERE id = ? AND sandbox_id = ?', [$uid, $ctx->sbx()]);
        if (!$u || Auth::accountProblem($u)) throw ApiError::forbidden('帳號已停用');
        $this->startSession($u, (int) $t['site']);
        return ['ok' => true, 'mustChange' => $ctx->user['mustChange']];
    }

    public function logout()
    {
        if ($this->ctx->user) Audit::log('auth', !empty($this->in()['idle']) ? '閒置過久，自動登出' : '登出', $this->ctx->user['account']);
        Auth::clear();
        // 站長登出：瀏覽器不再停在正式資料，下次進站是一份新的示範資料
        if (!empty($this->ctx->sandbox['permanent'])) Cookies::clear(Cookies::SANDBOX);
        return ['ok' => true];
    }

    /** 最高管理者切換要管理的站台 */
    public function switchSite()
    {
        $ctx = $this->ctx;
        $target = ($id = J::int($this->in()['siteId'] ?? null)) ? Site::get($ctx->sbx(), $id) : null;
        $home = Site::get($ctx->sbx(), $ctx->user['homeSiteId']);
        if (!$target) throw ApiError::bad('找不到這個站台');
        if ($target['id'] !== $home['id'] && !($home['isMain'] && in_array($ctx->user['role'], ['super', 'rescue'], true))) throw ApiError::forbidden('只有主站台的最高管理者可以切換站台');
        $ver = (int) Db::val('SELECT token_version FROM users WHERE id = ?', [$ctx->uid()]);
        Auth::issue($ctx->uid(), $ver, $ctx->sbx(), $target['id'], (int) $home['settings']['users']['login']['idleLogoutMinutes']);
        Audit::log('other', "切換到站台「{$target['name']}」", $target['code'], null, $home['id']);
        return ['ok' => true, 'message' => "已切換到「{$target['name']}」"];
    }

    /* ------------------------------------------------------------ 個人專區 */
    public function profile()
    {
        $v = V::of($this->in());
        $name = $v->name('name');
        $email = $v->email('email');
        $v->done();
        $ctx = $this->ctx;
        if (Db::one('SELECT id FROM users WHERE site_id = ? AND email = ? AND id <> ?', [$ctx->user['homeSiteId'], $email, $ctx->uid()])) throw ApiError::bad('這個電子信箱已被其他帳號使用', ['email' => '已被使用']);
        Db::exec('UPDATE users SET name = ?, email = ? WHERE id = ?', [$name, $email, $ctx->uid()]);
        Audit::log('update', '修改個人資料', $ctx->user['account'], $email !== $ctx->user['email'] ? ['email' => ['from' => $ctx->user['email'], 'to' => $email]] : null, $ctx->user['homeSiteId']);
        return ['message' => '已更新個人資料'];
    }

    public function password()
    {
        $v = V::of($this->in());
        $current = $v->str('current', 200, '請輸入目前的密碼', true, 1, '請輸入目前的密碼');
        $next = $v->str('next', 200, '新密碼格式不正確', true);
        $confirm = $v->str('confirm', 200, '格式不正確', true);
        $v->done();
        $ctx = $this->ctx;
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$ctx->uid()]);
        if (!empty($ctx->sandbox['permanent']) && ($o = Sandbox::ownerUser($ctx->sbx())) && (int) $o['id'] === (int) $u['id']) throw ApiError::bad('站長帳號的密碼以主機的環境變數 OWNER_PASSWORD 為準，請到主機設定修改');
        $home = Site::get($ctx->sbx(), (int) $u['site_id']);
        $rules = $home['settings']['users']['password'];
        $errors = [];
        if (!password_verify($current, $u['password_hash'])) $errors['current'] = '目前的密碼不正確';
        $probs = Shared::passwordProblems($next);
        if ($probs) $errors['next'] = '新密碼' . implode('、', $probs);
        if ($next !== $confirm) $errors['confirm'] = '兩次輸入的新密碼不一樣';
        if (empty($errors['next']) && $next === $current) $errors['next'] = '新密碼不能和目前的密碼相同';
        // 不能和最近 N 次用過的密碼相同（含目前的密碼）
        $history = J::arr($u['password_history']);
        if (empty($errors['next']) && $rules['historyCount'] > 0) {
            foreach (array_slice($history, 0, $rules['historyCount']) as $h) if (is_string($h) && password_verify($next, $h)) { $errors['next'] = "不能使用最近 {$rules['historyCount']} 次用過的密碼"; break; }
        }
        // 密碼變更間隔（強制改密碼時不受限制）
        if (empty($errors['next']) && $rules['changeIntervalDays'] > 0 && !Auth::mustChange($u, $home['settings']['users']) && $u['password_changed_at'] && time() - J::ts($u['password_changed_at']) < $rules['changeIntervalDays'] * 86400) {
            $errors['next'] = "密碼 {$rules['changeIntervalDays']} 天內只能變更一次";
        }
        if ($errors) throw ApiError::bad(implode('；', $errors), $errors);
        $ver = $rules['logoutAfterChange'] ? (int) $u['token_version'] + 1 : (int) $u['token_version'];
        Db::exec('UPDATE users SET password_hash = ?, password_history = ?, password_changed_at = ?, must_change_password = 0, token_version = ? WHERE id = ?', [
            password_hash($next, PASSWORD_BCRYPT, ['cost' => (int) config('zz.bcrypt_cost')]), J::enc(array_slice([$u['password_hash'], ...$history], 0, 3)), J::now(), $ver, $u['id']]);
        // 其他裝置登出，目前這個裝置換發新憑證
        Auth::issue((int) $u['id'], $ver, $ctx->sbx(), $ctx->siteId(), (int) $home['settings']['users']['login']['idleLogoutMinutes']);
        Audit::log('update', '變更密碼', $ctx->user['account'], null, $home['id']);
        return ['message' => $rules['logoutAfterChange'] ? '密碼已更新，其他裝置已登出' : '密碼已更新'];
    }

    /** 忘記密碼：回應內容固定，看不出帳號是否存在（示範版不寄信） */
    public function forgot()
    {
        $data = $this->in();
        $email = strtolower(mb_substr(trim((string) (is_string($data['email'] ?? null) ? $data['email'] : '')), 0, 120));
        $code = mb_substr((string) (is_string($data['site'] ?? null) ? $data['site'] : 'main'), 0, 40);
        $site = Site::get($this->ctx->sbx(), null, $code);
        $u = $site && $email !== '' ? Db::one('SELECT id, account FROM users WHERE site_id = ? AND email = ?', [$site['id'], $email]) : null;
        if ($u) Audit::log('auth', '申請重設密碼', $u['account'], null, $site['id']);
        // 帳號不存在時多等一下，讓回應時間和「有帳號、寫了記錄」差不多
        else usleep(random_int(20_000, 60_000));
        return ['message' => '如果這個信箱有對應的帳號，重設密碼的信會在幾分鐘內寄出（示範版不會真的寄信，請直接使用示範帳號登入）'];
    }

    /** 重設示範資料（回到初始狀態） */
    public function reset()
    {
        Sandbox::reset($this->ctx->sbx());
        Auth::clear();
        return ['message' => '示範資料已重設'];
    }
}

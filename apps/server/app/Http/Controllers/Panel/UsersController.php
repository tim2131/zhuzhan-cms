<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\Site;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/**
 * 使用者、使用者設定（密碼與登入規則）、權限總覽
 * A.5.16 身分管理、A.5.18 存取權限（不能給比自己高的角色、不能停用自己）、A.8.11 清單遮罩信箱
 */
class UsersController extends Controller
{
    private const ASSIGNABLE = ['super', 'admin', 'user'];

    private static function label(string $role): string { return Shared::c('roleLabel')[$role] ?? $role; }
    private static function rank(string $role): int { return Shared::c('roleRank')[$role] ?? 0; }
    private static function hash(string $pw, ?int $cost = null): string { return password_hash($pw, PASSWORD_BCRYPT, ['cost' => $cost ?? (int) config('zz.bcrypt_cost')]); }

    private static function item(array $u, bool $full = false): array
    {
        return [
            'id' => (int) $u['id'], 'account' => $u['account'], 'name' => $u['name'], 'email' => $full ? $u['email'] : Shared::maskEmail($u['email']),
            'role' => $u['role'], 'roleLabel' => self::label($u['role']), 'status' => $u['status'],
            'locked' => !empty($u['locked_until']) && J::ts($u['locked_until']) > time(),
            'expired' => !empty($u['expires_at']) && J::ymd($u['expires_at']) < J::today(),
            'twofa' => (bool) $u['twofa'], 'mustChange' => (bool) $u['must_change_password'], 'expiresAt' => J::ymd($u['expires_at']), 'lastLoginAt' => J::iso($u['last_login_at']), 'createdAt' => J::iso($u['created_at']),
        ];
    }

    /** 不能管理比自己高（或救援帳號）的帳號 */
    private function guardTarget(array $u): void
    {
        if ($this->manageable($u)) return;
        if ($u['role'] === 'rescue') throw ApiError::forbidden('救援帳號只能由救援帳號自己修改');
        throw ApiError::forbidden('你不能修改「' . self::label($u['role']) . '」的帳號');
    }

    private function manageable(array $u): bool
    {
        $me = $this->ctx->user['role'];
        return $u['role'] === 'rescue' ? $me === 'rescue' : self::rank($u['role']) <= self::rank($me);
    }

    private function guardRole(string $role): void
    {
        if (!in_array($role, self::ASSIGNABLE, true)) throw ApiError::bad('角色不正確');
        if (self::rank($role) > self::rank($this->ctx->user['role'])) throw ApiError::forbidden('你不能指派比自己高的角色（' . self::label($role) . '）');
    }

    private function load(int $id): array
    {
        $u = Db::one('SELECT * FROM users WHERE id = ? AND site_id = ?', [$id, $this->ctx->siteId()]);
        if (!$u) throw ApiError::notFound('找不到這個使用者');
        return $u;
    }

    public function index(Request $r)
    {
        [$page, $per, $offset] = J::paging($r->query());
        $where = ['site_id = ?']; $params = [$this->ctx->siteId()];
        $kw = J::str($r->query('q'), 60);
        if ($kw !== '') { $where[] = '(account LIKE ? OR name LIKE ? OR email LIKE ?)'; array_push($params, J::like($kw), J::like($kw), J::like($kw)); }
        $role = J::str($r->query('role'), 10);
        if ($role !== '') { $where[] = 'role = ?'; $params[] = $role; }
        $status = J::str($r->query('status'), 10);
        if (in_array($status, ['active', 'disabled'], true)) { $where[] = 'status = ?'; $params[] = $status; }
        if ($status === 'locked') { $where[] = 'locked_until > ?'; $params[] = J::now(); }
        $w = implode(' AND ', $where);
        $n = (int) Db::val("SELECT COUNT(*) FROM users WHERE {$w}", $params);
        $rows = Db::q("SELECT * FROM users WHERE {$w} ORDER BY FIELD(role, 'rescue', 'super', 'admin', 'user'), id LIMIT {$per} OFFSET {$offset}", $params);
        return ['items' => array_map(fn ($u) => self::item($u), $rows), 'total' => $n, 'page' => $page, 'per' => $per];
    }

    public function show(string $id)
    {
        $u = $this->load($this->id($id));
        // 刪除前要知道這個人有多少內容要轉移
        $counts = [
            'contents' => (int) Db::val('SELECT COUNT(*) FROM contents WHERE author_id = ?', [$u['id']]),
            'media' => (int) Db::val('SELECT COUNT(*) FROM media WHERE uploader_id = ?', [$u['id']]),
            'templates' => (int) Db::val('SELECT COUNT(*) FROM templates WHERE author_id = ?', [$u['id']]),
            'blocks' => (int) Db::val("SELECT COUNT(*) FROM blocks WHERE owner_id = ? AND scope = 'mine'", [$u['id']]),
        ];
        return self::item($u, true) + ['counts' => $counts, 'editable' => $this->manageable($u)];
    }

    private function dupCheck(string $account, string $email, int $self = 0): void
    {
        $sid = $this->ctx->siteId();
        $errors = [];
        if (Db::one('SELECT id FROM users WHERE site_id = ? AND account = ? AND id <> ?', [$sid, $account, $self])) $errors['account'] = '帳號已被使用';
        if (Db::one('SELECT id FROM users WHERE site_id = ? AND email = ? AND id <> ?', [$sid, $email, $self])) $errors['email'] = '電子信箱已被使用';
        if ($errors) throw ApiError::conflict(implode('；', $errors), $errors);
    }

    /** 新增／編輯共用欄位 */
    private function parse(bool $create, bool $rescue = false): array
    {
        $v = V::of($this->in());
        $o = [];
        if ($create) $o['account'] = $v->account('account');
        $o['name'] = $v->name('name');
        $o['email'] = $v->email('email');
        $o['role'] = $rescue ? 'rescue' : $v->enum('role', ['super', 'admin', 'user'], true, '角色不正確'); // 救援帳號的角色固定
        $o['twofa'] = $v->bool('twofa', true);
        $o['expiresAt'] = $v->date('expiresAt');
        if (!$create) {
            $o['status'] = $v->enum('status', ['active', 'disabled'], true);
            $o['mustChange'] = $v->bool('mustChange');
            if ($o['mustChange'] === null) $v->fail('mustChange', '格式不正確');
        }
        $v->done();
        return $o;
    }

    public function store()
    {
        $v = $this->parse(true);
        $this->guardRole($v['role']);
        $this->dupCheck($v['account'], $v['email']);
        // 由系統產生 16 碼密碼，只顯示這一次；第一次登入要改密碼
        $password = Shared::generatePassword();
        $id = Db::insert('INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, twofa, expires_at, password_changed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)', [
            $this->ctx->sbx(), $this->ctx->siteId(), $v['account'], $v['email'], $v['name'], $v['role'], self::hash($password), $v['twofa'] ? 1 : 0, $v['expiresAt'], J::now(), J::now()]);
        Audit::log('create', '新增使用者', "{$v['account']}（{$v['name']}）", ['role' => $v['role']]);
        return response()->json(['id' => $id, 'password' => $password, 'message' => '已建立帳號。初始密碼只會顯示這一次，請交給本人，第一次登入時會要求變更'], 201);
    }

    public function update(string $id)
    {
        $u = $this->load($this->id($id));
        $this->guardTarget($u);
        $v = $this->parse(false, $u['role'] === 'rescue');
        if ($u['role'] !== 'rescue') $this->guardRole($v['role']);
        if ((int) $u['id'] === $this->ctx->uid() && ($v['status'] !== 'active' || $v['role'] !== $u['role'])) throw ApiError::bad('不能停用自己或修改自己的角色，請請其他管理者處理');
        $this->dupCheck($u['account'], $v['email'], (int) $u['id']);
        $role = $v['role'];
        // 角色或狀態變了：強制重新登入
        $relogin = $role !== $u['role'] || $v['status'] !== $u['status'];
        Db::exec('UPDATE users SET name = ?, email = ?, role = ?, status = ?, twofa = ?, must_change_password = ?, expires_at = ?' . ($relogin ? ', token_version = token_version + 1' : '') . ' WHERE id = ?', [
            $v['name'], $v['email'], $role, $v['status'], $v['twofa'] ? 1 : 0, $v['mustChange'] ? 1 : 0, $v['expiresAt'], $u['id']]);
        $changes = [];
        if ($u['email'] !== $v['email']) $changes['email'] = ['from' => $u['email'], 'to' => $v['email']];
        if ($u['role'] !== $role) $changes['role'] = ['from' => self::label($u['role']), 'to' => self::label($role)];
        if ($u['status'] !== $v['status']) $changes['status'] = ['from' => $u['status'], 'to' => $v['status']];
        Audit::log('update', '編輯使用者', "{$u['account']}（{$v['name']}）", $changes ?: null);
        return ['message' => $relogin ? '已儲存，對方需要重新登入' : '已儲存'];
    }

    public function resetPassword(string $id)
    {
        $u = $this->load($this->id($id));
        $this->guardTarget($u);
        $password = Shared::generatePassword();
        Db::exec('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, failed_count = 0, locked_until = NULL, password_changed_at = ? WHERE id = ?', [self::hash($password), J::now(), $u['id']]);
        Audit::log('update', '重設使用者密碼（密碼已變更、已強制登出）', $u['account']);
        return ['password' => $password, 'message' => '已重設密碼，新密碼只會顯示這一次；對方下次登入時要再變更'];
    }

    public function batch()
    {
        $v = V::of($this->in());
        $ids = $v->ids('ids', 200, null, 1, '請先勾選使用者', true);
        $action = $v->enum('action', ['unlock', 'logout', 'enable', 'disable'], true);
        $v->done();
        $rows = Db::q('SELECT * FROM users WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $this->ctx->siteId()]);
        $skipped = [];
        $ok = array_values(array_filter($rows, function ($u) use (&$skipped, $action) {
            try { $this->guardTarget($u); } catch (ApiError) { $skipped[] = "{$u['account']}（權限不足）"; return false; }
            if ((int) $u['id'] === $this->ctx->uid() && in_array($action, ['disable', 'logout'], true)) { $skipped[] = "{$u['account']}（不能對自己操作）"; return false; }
            return true;
        }));
        $sql = ['unlock' => 'failed_count = 0, locked_until = NULL', 'logout' => 'token_version = token_version + 1', 'enable' => "status = 'active'", 'disable' => "status = 'disabled', token_version = token_version + 1"][$action];
        $label = ['unlock' => '解除鎖定', 'logout' => '強制登出', 'enable' => '啟用', 'disable' => '停用'][$action];
        if ($ok) {
            $oids = array_map(fn ($u) => (int) $u['id'], $ok);
            Db::exec("UPDATE users SET {$sql} WHERE id IN (" . Db::in($oids) . ')', $oids);
            Audit::log(in_array($action, ['unlock', 'logout'], true) ? 'auth' : 'update', "{$label}使用者", implode('、', array_column($ok, 'account')));
        }
        return ['message' => "已{$label} " . count($ok) . ' 位' . ($skipped ? '，略過：' . implode('、', $skipped) : '')];
    }

    /** 刪除使用者：內容（頁面、文章、媒體、模板、我的元件）轉給指定的人；每位使用者寫一筆記錄 */
    public function destroy()
    {
        $v = V::of($this->in());
        $ids = $v->ids('ids', 100, null, 1, '請先勾選使用者', true);
        $transferTo = $v->id('transferTo');
        $v->done();
        return Db::tx(function () use ($ids, $transferTo) {
            $sid = $this->ctx->siteId();
            $rows = Db::q('SELECT * FROM users WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $sid]);
            $receiver = null;
            if ($transferTo) {
                $receiver = Db::one("SELECT * FROM users WHERE id = ? AND site_id = ? AND status = 'active'", [$transferTo, $sid]);
                if (!$receiver) throw ApiError::bad('接收內容的使用者不存在或已停用', ['transferTo' => '請重新選擇']);
                if (in_array($transferTo, $ids, true)) throw ApiError::bad('接收者不能是要刪除的人', ['transferTo' => '請選其他人']);
            }
            $n = 0;
            foreach ($rows as $u) {
                $this->guardTarget($u);
                if ((int) $u['id'] === $this->ctx->uid()) throw ApiError::bad('不能刪除自己的帳號');
                if ($u['role'] === 'rescue') throw ApiError::bad('救援帳號不能刪除');
                $uid = $u['id'];
                $owns = (int) Db::val("SELECT (SELECT COUNT(*) FROM contents WHERE author_id = ?) + (SELECT COUNT(*) FROM media WHERE uploader_id = ?) + (SELECT COUNT(*) FROM templates WHERE author_id = ?) + (SELECT COUNT(*) FROM blocks WHERE owner_id = ? AND scope = 'mine')", [$uid, $uid, $uid, $uid]);
                if ($owns && !$receiver) throw ApiError::bad("「{$u['name']}」還有 {$owns} 筆內容（含我的元件），請選擇要轉給誰", ['transferTo' => '請選擇接收者']);
                if ($receiver) {
                    Db::exec('UPDATE contents SET author_id = ? WHERE author_id = ?', [$receiver['id'], $uid]);
                    Db::exec('UPDATE media SET uploader_id = ? WHERE uploader_id = ?', [$receiver['id'], $uid]);
                    Db::exec('UPDATE templates SET author_id = ? WHERE author_id = ?', [$receiver['id'], $uid]);
                    Db::exec('UPDATE blocks SET owner_id = ? WHERE owner_id = ?', [$receiver['id'], $uid]);
                }
                Db::exec('DELETE FROM users WHERE id = ?', [$uid]);
                Audit::log('delete', '刪除使用者', "{$u['account']}（{$u['name']}）", $receiver ? ['transferTo' => "{$receiver['account']}（{$receiver['name']}）", 'items' => $owns] : null);
                $n++;
            }
            return ['message' => "已刪除 {$n} 位使用者" . ($receiver ? "，內容已轉給「{$receiver['name']}」" : '')];
        });
    }

    /* ------------------------------------------------------------ 匯入、匯出 */
    /** 防 CSV 公式注入：=、+、-、@、Tab、CR 開頭的欄位前面加 ' */
    public static function csvLine(array $cells): string
    {
        return implode(',', array_map(function ($c) {
            $s = (string) ($c ?? '');
            if (preg_match('/^[=+\-@\t\r]/', $s)) $s = "'" . $s;
            return '"' . str_replace('"', '""', $s) . '"';
        }, $cells));
    }

    public function export()
    {
        $rows = Db::q('SELECT * FROM users WHERE site_id = ? ORDER BY id', [$this->ctx->siteId()]);
        $lines = [self::csvLine(['帳號', '姓名', '電子信箱', '角色', '狀態', '兩步驟驗證', '使用期限', '最後登入', '建立時間'])];
        foreach ($rows as $u) $lines[] = self::csvLine([$u['account'], $u['name'], $u['email'], self::label($u['role']), $u['status'] === 'active' ? '啟用' : '停用', $u['twofa'] ? '是' : '否', J::ymd($u['expires_at']) ?? '', J::iso($u['last_login_at']) ?? '', J::iso($u['created_at'])]);
        Audit::log('io', '匯出使用者', count($rows) . ' 筆');
        $name = rawurlencode("使用者_{$this->ctx->site['code']}_" . J::today() . '.csv');
        return response("\u{FEFF}" . implode("\r\n", $lines), 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => "attachment; filename*=UTF-8''{$name}"]);
    }

    public function import()
    {
        $rows = $this->in()['rows'] ?? null;
        $rows = is_array($rows) && array_is_list($rows) ? $rows : [];
        if (!$rows) throw ApiError::bad('檔案沒有資料列', ['file' => '檔案沒有資料列']);
        // 一次最多 100 筆，超過在建立任何帳號前就擋下
        if (count($rows) > 100) throw ApiError::bad('一次最多匯入 100 筆，這個檔案有 ' . count($rows) . ' 筆，請分批匯入', ['file' => '超過 100 筆']);
        $roleBy = ['最高管理者' => 'super', '一般管理者' => 'admin', '投稿者' => 'user', '一般使用者' => 'user', 'super' => 'super', 'admin' => 'admin', 'user' => 'user'];
        $errors = [];
        $parsed = [];
        foreach ($rows as $i => $raw) {
            $line = '第 ' . ($i + 2) . ' 列';
            $v = V::of(is_array($raw) ? $raw : []);
            $a = $v->account('account');
            $n = $v->ok() ? $v->name('name') : null;
            $e = $v->ok() ? $v->email('email') : null;
            $role = $roleBy[trim((string) (is_array($raw) ? ($raw['role'] ?? '') : ''))] ?? null;
            if (!$v->ok()) { $field = $a === null ? 'account' : ($n === null ? 'name' : 'email'); $errors["rows.{$i}.{$field}"] = "{$line}：" . $v->first(); }
            elseif (!$role) $errors["rows.{$i}.role"] = "{$line}：角色要填「最高管理者」「一般管理者」或「投稿者」";
            elseif (self::rank($role) > self::rank($this->ctx->user['role'])) $errors["rows.{$i}.role"] = "{$line}：不能匯入比自己高的角色";
            elseif (array_filter($parsed, fn ($p) => $p['account'] === $a || $p['email'] === $e)) $errors["rows.{$i}.account"] = "{$line}：檔案內帳號或信箱重複";
            else $parsed[] = ['account' => $a, 'name' => $n, 'email' => $e, 'role' => $role];
        }
        if (!$errors && $parsed) {
            $acc = array_column($parsed, 'account'); $em = array_column($parsed, 'email');
            foreach (Db::q('SELECT account, email FROM users WHERE site_id = ? AND (account IN (' . Db::in($acc) . ') OR email IN (' . Db::in($em) . '))', [$this->ctx->siteId(), ...$acc, ...$em]) as $d) {
                foreach ($parsed as $i => $p) if ($p['account'] === $d['account'] || $p['email'] === $d['email']) { $errors["rows.{$i}.account"] = '第 ' . ($i + 2) . " 列：帳號或信箱「{$d['account']}」已存在"; break; }
            }
        }
        if ($errors) throw ApiError::bad('匯入檔有 ' . count($errors) . ' 個錯誤，沒有建立任何帳號', $errors);
        $created = Db::tx(function () use ($parsed) {
            $out = [];
            foreach ($parsed as $p) {
                $password = Shared::generatePassword();
                Db::exec('INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, password_changed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)', [$this->ctx->sbx(), $this->ctx->siteId(), $p['account'], $p['email'], $p['name'], $p['role'], self::hash($password, 8), J::now(), J::now()]);
                $out[] = ['account' => $p['account'], 'password' => $password];
            }
            Audit::log('io', '匯入使用者', count($out) . ' 筆');
            return $out;
        });
        return ['created' => $created, 'message' => '已建立 ' . count($created) . ' 個帳號，初始密碼只會顯示這一次'];
    }

    /* ------------------------------------------------------------ 使用者設定（密碼與登入規則） */
    public function settings()
    {
        return ['settings' => $this->ctx->site['settings']['users'], 'limits' => Shared::c('userSettingLimits')];
    }

    public function saveSettings()
    {
        $L = Shared::c('userSettingLimits');
        $data = $this->in();
        $v = V::of($data);
        $num = function (V $o, string $k, array $lim, string $label) {
            $x = $o->raw($k);
            if (!is_int($x) && !(is_float($x) && floor($x) === $x)) { $o->fail($k, is_numeric($x) ? "{$label}要是整數" : "{$label}要填數字"); return null; }
            $x = (int) $x;
            if ($x < $lim[0]) { $o->fail($k, "{$label}最小 {$lim[0]}"); return null; }
            if ($x > $lim[1]) { $o->fail($k, "{$label}最大 {$lim[1]}"); return null; }
            return $x;
        };
        $bool = function (V $o, string $k) { $x = $o->raw($k); if (!is_bool($x)) $o->fail($k, '格式不正確'); return (bool) $x; };
        $p = V::of($data['password'] ?? null); $l = V::of($data['login'] ?? null); $t = V::of($data['twofa'] ?? null);
        $out = [
            'password' => ['maxAgeDays' => $num($p, 'maxAgeDays', $L['password']['maxAgeDays'], '密碼有效天數'), 'historyCount' => $num($p, 'historyCount', $L['password']['historyCount'], '不可重複次數'), 'changeIntervalDays' => $num($p, 'changeIntervalDays', $L['password']['changeIntervalDays'], '變更間隔'), 'resetIntervalHours' => $num($p, 'resetIntervalHours', $L['password']['resetIntervalHours'], '重設間隔'), 'forceChangeOnExpire' => $bool($p, 'forceChangeOnExpire'), 'logoutAfterChange' => $bool($p, 'logoutAfterChange')],
            'login' => ['maxFailures' => $num($l, 'maxFailures', $L['login']['maxFailures'], '錯誤次數'), 'lockMinutes' => $num($l, 'lockMinutes', $L['login']['lockMinutes'], '鎖定分鐘'), 'idleLogoutMinutes' => $num($l, 'idleLogoutMinutes', $L['login']['idleLogoutMinutes'], '閒置登出分鐘'), 'idleDisableDays' => $num($l, 'idleDisableDays', $L['login']['idleDisableDays'], '閒置停用天數')],
            'twofa' => ['enabled' => $bool($t, 'enabled')],
        ];
        $v->merge('password', $p); $v->merge('login', $l); $v->merge('twofa', $t);
        $v->done();
        // 兩步驟驗證只在主站台設定（子站台沿用）
        if (!$this->ctx->site['isMain']) $out['twofa'] = $this->ctx->site['settings']['users']['twofa'];
        Site::saveSettings($this->ctx->siteId(), 'users', $out);
        Audit::log('update', '更新使用者設定', '密碼與登入規則', $out);
        return ['message' => '已儲存，新的規則立即生效'];
    }

    /* ------------------------------------------------------------ 權限總覽 */
    public function permissions()
    {
        $s = $this->ctx->site;
        $perms = array_values(array_filter(Shared::c('permissions'), fn ($p) => $s['isMain'] || empty($p['mainOnly'])));
        $roles = ['rescue', 'super', 'admin', 'user'];
        return [
            'items' => array_map(fn ($p) => ['code' => $p['code'], 'desc' => $p['desc'], 'module' => $p['module'], 'fixed' => !empty($p['fixed']), 'superOnly' => !empty($p['superOnly']), 'requires' => $p['requires'] ?? []], $perms),
            'roles' => array_map(fn ($r) => ['role' => $r, 'label' => self::label($r), 'editable' => $r === 'admin' || $r === 'user', 'perms' => Shared::rolePerms($r, $s['settings']['permissions'] ?? null, $s['isMain'])], $roles),
            'canEdit' => $this->ctx->has('permission.edit'), 'customized' => !empty($s['settings']['permissions']),
        ];
    }

    public function savePermissions()
    {
        $data = $this->in();
        $v = V::of($data);
        foreach (['admin', 'user'] as $k) {
            $x = $data[$k] ?? null;
            if (!is_array($x) || !array_is_list($x) || count($x) > 100 || array_filter($x, fn ($c) => !is_string($c))) $v->fail($k, '格式不正確');
        }
        $v->done();
        $map = Shared::permMap();
        $clean = function (array $list) use ($map) {
            $r = Shared::withRequired(array_values(array_filter($list, fn ($c) => isset($map[$c]) && empty($map[$c]['superOnly']))));
            $r = array_values(array_filter($r, fn ($c) => empty($map[$c]['superOnly'])));
            sort($r);
            return $r;
        };
        $s = $this->ctx->site;
        $next = ['admin' => $clean($data['admin']), 'user' => $clean($data['user'])];
        $before = ['admin' => Shared::rolePerms('admin', $s['settings']['permissions'] ?? null, $s['isMain']), 'user' => Shared::rolePerms('user', $s['settings']['permissions'] ?? null, $s['isMain'])];
        $diff = fn (array $a, array $b) => ['added' => array_values(array_diff($b, $a)), 'removed' => array_values(array_filter(array_diff($a, $b), fn ($x) => empty($map[$x]['fixed'])))];
        Site::saveSettings($s['id'], 'permissions', $next);
        Audit::log('update', '更新權限設定', $s['name'], ['admin' => $diff($before['admin'], $next['admin']), 'user' => $diff($before['user'], $next['user'])]);
        return ['message' => '已儲存，相關人員下一次操作時就會套用新的權限', 'saved' => $next];
    }

    public function resetPermissions()
    {
        Site::saveSettings($this->ctx->siteId(), 'permissions', null);
        Audit::log('update', '權限設定恢復預設值', $this->ctx->site['name']);
        return ['message' => '已恢復預設的權限設定'];
    }
}

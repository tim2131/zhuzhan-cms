<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Http\Middleware\Throttle;
use App\Services\Audit;
use App\Services\Site;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Cache\RateLimiter;
use Illuminate\Http\Request;

/** 多站台管理（主站台最高管理者）、多站台元件管理、編輯器設定 */
class SitesController extends Controller
{
    private function mainOnly(): void { if (!$this->ctx->site['isMain']) throw ApiError::forbidden('多站台管理只能在主站台操作'); }

    public function index()
    {
        $this->mainOnly();
        $rows = Db::q('SELECT s.*, (SELECT COUNT(*) FROM users u WHERE u.site_id = s.id) AS n_users, (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id AND c.deleted_at IS NULL) AS n_contents FROM sites s WHERE s.sandbox_id = ? ORDER BY s.is_main DESC, s.id', [$this->ctx->sbx()]);
        return ['items' => array_map(fn ($s) => ['id' => (int) $s['id'], 'code' => $s['code'], 'name' => $s['name'], 'isMain' => (bool) $s['is_main'], 'status' => $s['status'], 'ownerEmail' => $s['owner_email'], 'users' => (int) $s['n_users'], 'contents' => (int) $s['n_contents'], 'url' => $s['is_main'] ? '/' : "/t/{$s['code']}/", 'createdAt' => J::iso($s['created_at'])], $rows)];
    }

    public function store()
    {
        $this->mainOnly();
        $data = $this->in();
        $v = V::of($data);
        $code = null;
        if ($p = Shared::siteCodeProblem($data['code'] ?? null)) $v->fail('code', $p); else $code = trim($data['code']);
        $name = $v->text('name', 80, '站台名稱', true, '請輸入站台名稱');
        $owner = $v->email('ownerEmail');
        $v->done();
        $sbx = $this->ctx->sbx();
        if (Db::one('SELECT id FROM sites WHERE sandbox_id = ? AND code = ?', [$sbx, $code])) throw ApiError::conflict('站台代號已被使用', ['code' => '代號已被使用']);
        // 示範環境：每位訪客最多 12 個站台，避免被大量建立
        if ((int) Db::val('SELECT COUNT(*) FROM sites WHERE sandbox_id = ?', [$sbx]) >= 12) throw ApiError::bad('示範環境最多 12 個站台，請先刪除不用的站台');
        $password = Shared::generatePassword();
        $id = Db::tx(function () use ($sbx, $code, $name, $owner, $password) {
            $name = Sanitizer::plain($name);
            $now = J::now();
            $settings = ['web' => array_merge(Shared::c('defaultWebSettings'), ['siteName' => $name]), 'users' => Shared::c('defaultUserSettings'), 'theme' => Shared::c('defaultTheme')];
            $sid = Db::insert('INSERT INTO sites (sandbox_id, code, name, owner_email, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [$sbx, $code, $name, $owner, J::enc($settings), $now, $now]);
            // 救援帳號：負責人信箱，初始密碼只顯示一次
            Db::exec("INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, password_changed_at, created_at) VALUES (?, ?, 'rescue', ?, ?, 'rescue', ?, 1, ?, ?)", [$sbx, $sid, $owner, mb_substr("{$name}救援帳號", 0, 40), password_hash($password, PASSWORD_BCRYPT, ['cost' => (int) config('zz.bcrypt_cost')]), $now, $now]);
            foreach ([['post_category', '未分類', 'uncategorized', 2], ['post_category', '最新消息', 'latest-news', 1], ['media_category', '未分類', 'uncategorized', 2]] as [$tax, $n, $slug, $lock]) {
                Db::exec('INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, locked) VALUES (?, ?, ?, ?, ?, ?)', [$sbx, $sid, $tax, $n, $slug, $lock]);
            }
            $nav = Db::insert('INSERT INTO navbars (sandbox_id, site_id, title, brand_text, created_at) VALUES (?, ?, ?, ?, ?)', [$sbx, $sid, '主選單', mb_substr($name, 0, 60), $now]);
            $tpl = Shared::c('newSite');
            $fill = fn (string $s) => str_replace(['{{NAME}}', '{{YEAR}}', '987654321'], [$name, gmdate('Y'), (string) $nav], $s);
            $home = Db::insert("INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, body, published_at, created_at, updated_at) VALUES (?, ?, 'page', '首頁', 'home', 'publish', ?, ?, ?, ?)", [$sbx, $sid, J::enc(['html' => $fill($tpl['home']), 'css' => '']), $now, $now, $now]);
            Db::exec("INSERT INTO nav_items (navbar_id, sort, title, type, ref_id) VALUES (?, 1, '首頁', 'page', ?)", [$nav, $home]);
            Db::exec("UPDATE sites SET settings = JSON_SET(settings, '$.web.homePageId', ?) WHERE id = ?", [$home, $sid]);
            foreach (['header' => '頁首', 'footer' => '頁尾'] as $type => $label) {
                Db::exec("INSERT INTO templates (sandbox_id, site_id, type, name, status, body, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)", [$sbx, $sid, $type, $label, J::enc(['html' => $fill($tpl[$type]), 'css' => '']), $now, $now]);
            }
            foreach (Shared::c('components') as [$k]) Db::exec('INSERT INTO site_components (site_id, component, synced_at) VALUES (?, ?, ?)', [$sid, $k, $now]);
            Audit::log('create', '新增站台', "{$name}（{$code}）", ['ownerEmail' => $owner]);
            return $sid;
        });
        return response()->json(['id' => $id, 'password' => $password, 'message' => "已建立站台。救援帳號 rescue 的初始密碼只會顯示這一次，請交給負責人（{$owner}）"], 201);
    }

    public function update(string $id)
    {
        $this->mainOnly();
        $v = V::of($this->in());
        $name = $v->text('name', 80, '站台名稱', true, '請輸入站台名稱');
        $status = $v->enum('status', ['active', 'disabled'], true);
        $owner = $v->email('ownerEmail');
        $v->done();
        $s = Db::one('SELECT * FROM sites WHERE id = ? AND sandbox_id = ?', [$this->id($id), $this->ctx->sbx()]);
        if (!$s) throw ApiError::notFound();
        if ($s['is_main'] && $status !== 'active') throw ApiError::bad('主站台不能停用');
        $name = Sanitizer::plain($name);
        Db::exec("UPDATE sites SET name = ?, status = ?, owner_email = ?, settings = JSON_SET(settings, '$.web.siteName', ?), updated_at = ? WHERE id = ?", [$name, $status, $owner, $name, J::now(), $s['id']]);
        if ($s['owner_email'] !== $owner) {
            Db::exec("UPDATE users SET email = ? WHERE site_id = ? AND role = 'rescue'", [$owner, $s['id']]);
            Audit::log('update', '變更站台負責人信箱', "{$s['name']}（{$s['code']}）", ['email' => ['from' => $s['owner_email'], 'to' => $owner]]);
        }
        if ($s['name'] !== $name || $s['status'] !== $status) Audit::log('update', '編輯站台', "{$name}（{$s['code']}）", $s['status'] !== $status ? ['status' => ['from' => $s['status'], 'to' => $status]] : null);
        return ['message' => $status === 'disabled' ? '已儲存，站台已停用，前台會顯示「網站暫停服務」' : '已儲存'];
    }

    /** 刪除站台：再輸入一次自己的密碼（每分鐘最多 6 次） */
    public function destroy(Request $r, RateLimiter $limiter)
    {
        $this->mainOnly();
        if (!app()->environment('testing')) {
            $key = 'zz:sensitive:' . Throttle::key($r);
            if ($limiter->tooManyAttempts($key, 6)) throw new ApiError(429, '嘗試太多次，請 1 分鐘後再試', 'RATE_LIMIT');
            $limiter->hit($key, 60);
        }
        $data = $this->in();
        $ids = array_values(array_filter(array_map(fn ($x) => J::int($x), (array) ($data['ids'] ?? []))));
        SystemController::confirmPassword($data['password'] ?? null);
        $rows = $ids ? Db::q('SELECT * FROM sites WHERE id IN (' . Db::in($ids) . ') AND sandbox_id = ? AND is_main = 0', [...$ids, $this->ctx->sbx()]) : [];
        if (!$rows) throw ApiError::bad('沒有可以刪除的站台（主站台不能刪除）');
        Db::tx(function () use ($rows) {
            $sids = array_map(fn ($s) => (int) $s['id'], $rows);
            $in = Db::in($sids);
            Db::exec("DELETE r FROM revisions r JOIN contents c ON r.entity = 'content' AND r.entity_id = c.id WHERE c.site_id IN ({$in})", $sids);
            Db::exec("DELETE r FROM revisions r JOIN templates t ON r.entity = 'template' AND r.entity_id = t.id WHERE t.site_id IN ({$in})", $sids);
            Db::exec("DELETE FROM sites WHERE id IN ({$in})", $sids);
            foreach ($rows as $s) Audit::log('delete', '刪除站台', "{$s['name']}（{$s['code']}）");
        });
        return ['message' => '已刪除 ' . count($rows) . ' 個站台'];
    }

    /* ------------------------------------------------------------ 多站台元件管理 */
    public function components()
    {
        $this->mainOnly();
        $sites = Db::q('SELECT id, code, name FROM sites WHERE sandbox_id = ? AND is_main = 0 ORDER BY id', [$this->ctx->sbx()]);
        $sids = array_map(fn ($s) => (int) $s['id'], $sites);
        $rows = $sids ? Db::q('SELECT * FROM site_components WHERE site_id IN (' . Db::in($sids) . ')', $sids) : [];
        $by = [];
        foreach ($rows as $x) $by[$x['site_id'] . ':' . $x['component']] = $x;
        $comps = Shared::c('components');
        return [
            'categories' => Shared::c('componentCategories'),
            'components' => array_map(fn ($c) => ['key' => $c[0], 'label' => $c[1], 'category' => $c[2]], $comps),
            'sites' => array_map(function ($s) use ($comps, $by) {
                $items = [];
                foreach ($comps as [$k]) { $x = $by[$s['id'] . ':' . $k] ?? null; $items[$k] = ['enabled' => $x ? (bool) $x['enabled'] : true, 'editor' => $x ? (bool) $x['editor'] : true, 'render' => $x ? (bool) $x['render'] : true]; }
                return ['id' => (int) $s['id'], 'code' => $s['code'], 'name' => $s['name'], 'items' => $items];
            }, $sites),
        ];
    }

    public function saveComponents()
    {
        $this->mainOnly();
        $data = $this->in();
        $v = V::of($data);
        $siteIds = $v->ids('siteIds', 100, null, 1, '請選擇站台', true);
        $list = $data['components'] ?? null;
        if (!is_array($list) || !array_is_list($list) || !$list || count($list) > 40) $v->fail('components', '請選擇元件');
        $flags = [];
        foreach (['enabled', 'editor', 'render'] as $k) { $flags[$k] = $v->bool($k); if ($flags[$k] === null) $v->fail($k, '格式不正確'); }
        $v->done();
        $valid = array_map(fn ($c) => $c[0], Shared::c('components'));
        $keys = array_values(array_filter($list, fn ($k) => is_string($k) && in_array($k, $valid, true)));
        $sites = Db::q('SELECT id, name FROM sites WHERE id IN (' . Db::in($siteIds) . ') AND sandbox_id = ? AND is_main = 0', [...$siteIds, $this->ctx->sbx()]);
        // 停用時編輯器與前台一併關閉；啟用時照勾選
        $f = $flags['enabled'] ? [1, $flags['editor'] ? 1 : 0, $flags['render'] ? 1 : 0] : [0, 0, 0];
        foreach ($sites as $s) foreach ($keys as $k) {
            Db::exec('INSERT INTO site_components (site_id, component, enabled, editor, render, synced_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), editor = VALUES(editor), render = VALUES(render), synced_at = VALUES(synced_at)', [$s['id'], $k, ...$f, J::now()]);
        }
        Audit::log('update', '更新站台元件設定', implode('、', array_column($sites, 'name')), ['components' => $keys] + $flags);
        return ['message' => '已更新 ' . count($sites) . ' 個站台的 ' . count($keys) . ' 個元件'];
    }

    /* ------------------------------------------------------------ 編輯器設定：這個站台可用的元件、版型、樣式、動畫 */
    public function editorConfig()
    {
        $ctx = $this->ctx;
        if (!array_filter(['page.edit', 'post.edit', 'theme.edit', 'page.template', 'post.template'], fn ($p) => $ctx->has($p))) throw ApiError::forbidden();
        $s = $ctx->site;
        $off = [];
        if (!$s['isMain']) foreach (Db::q('SELECT component, enabled, editor FROM site_components WHERE site_id = ?', [$s['id']]) as $x) if (!$x['enabled'] || !$x['editor']) $off[$x['component']] = true;
        if (!$ctx->has('html.custom')) $off['html'] = true;
        $settings = Site::normalize(Db::val('SELECT settings FROM sites WHERE id = ?', [$s['id']]));
        return [
            'components' => array_values(array_map(fn ($c) => ['key' => $c[0], 'label' => $c[1], 'category' => $c[2]], array_filter(Shared::c('components'), fn ($c) => !isset($off[$c[0]])))),
            'disabled' => array_keys($off), 'categories' => Shared::c('componentCategories'), 'layouts' => Shared::c('builtinLayouts'),
            'theme' => $settings['theme'], 'motion' => ['presets' => Shared::c('motionPresets'), 'speed' => Shared::c('motionSpeed')],
            'site' => ['code' => $s['code'], 'isMain' => $s['isMain'], 'name' => $s['name']],
        ];
    }
}

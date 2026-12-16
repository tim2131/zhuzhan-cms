<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\Content;
use App\Services\Site;
use App\Support\ApiError;
use App\Support\Ctx;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/** 操作記錄、網站設定、全站樣式與進階 CSS、清除快取、儀表板、區塊版型與我的元件 */
class SystemController extends Controller
{
    private const ACTION = ['auth' => '登入登出', 'io' => '匯入匯出', 'restore' => '還原', 'delete' => '刪除', 'create' => '新增', 'update' => '修改', 'other' => '其他'];

    /* ------------------------------------------------------------ 操作記錄（只能看、不能改） */
    private function logWhere(Request $r): array
    {
        $where = ['site_id = ?', 'type = ?']; $params = [$this->ctx->siteId(), $r->query('type') === 'system' ? 'system' : 'web'];
        $kw = J::str($r->query('q'), 60);
        if ($kw !== '') { $where[] = '(user_name LIKE ? OR target LIKE ? OR message LIKE ?)'; array_push($params, J::like($kw), J::like($kw), J::like($kw)); }
        $action = J::str($r->query('action'), 10);
        if (isset(self::ACTION[$action])) { $where[] = 'action = ?'; $params[] = $action; }
        // 日期以台灣時間計算
        $from = J::str($r->query('from'), 10);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) { $where[] = 'created_at >= ?'; $params[] = gmdate('Y-m-d H:i:s', strtotime("{$from}T00:00:00+08:00")); }
        $to = J::str($r->query('to'), 10);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) { $where[] = 'created_at < ?'; $params[] = gmdate('Y-m-d H:i:s', strtotime("{$to}T00:00:00+08:00") + 86400); }
        return [implode(' AND ', $where), $params];
    }

    public function logs(Request $r)
    {
        [$page, $per, $offset] = J::paging($r->query());
        [$w, $p] = $this->logWhere($r);
        $n = (int) Db::val("SELECT COUNT(*) FROM logs WHERE {$w}", $p);
        $rows = Db::q("SELECT * FROM logs WHERE {$w} ORDER BY id DESC LIMIT {$per} OFFSET {$offset}", $p);
        return ['items' => array_map(fn ($x) => ['id' => (int) $x['id'], 'action' => $x['action'], 'actionLabel' => self::ACTION[$x['action']] ?? '', 'user' => $x['user_name'], 'ip' => $x['ip'], 'url' => $x['url'], 'target' => $x['target'], 'message' => $x['message'], 'detail' => J::obj($x['detail']), 'createdAt' => J::iso($x['created_at'])], $rows), 'total' => $n, 'page' => $page, 'per' => $per, 'actions' => self::ACTION];
    }

    public function logsExport(Request $r)
    {
        [$w, $p] = $this->logWhere($r);
        $rows = Db::q("SELECT * FROM logs WHERE {$w} ORDER BY id DESC LIMIT 5000", $p);
        $lines = [UsersController::csvLine(['時間', '類型', '操作者', 'IP（遮罩）', '動作', '對象', '頁面'])];
        foreach ($rows as $x) {
            $t = gmdate('Y/n/j H:i:s', J::ts($x['created_at']) + 8 * 3600);
            $lines[] = UsersController::csvLine([$t, self::ACTION[$x['action']] ?? '', $x['user_name'], $x['ip'], $x['message'], $x['target'], $x['url']]);
        }
        Audit::log('io', '匯出操作記錄', count($rows) . ' 筆');
        $name = rawurlencode("操作記錄_{$this->ctx->site['code']}_" . J::today() . '.csv');
        return response("\u{FEFF}" . implode("\r\n", $lines), 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => "attachment; filename*=UTF-8''{$name}"]);
    }

    /* ------------------------------------------------------------ 網站設定 */
    public function web()
    {
        $sid = $this->ctx->siteId();
        $pages = Db::q("SELECT id, title FROM contents WHERE site_id = ? AND kind = 'page' AND visibility = 'publish' AND deleted_at IS NULL ORDER BY title", [$sid]);
        $site = Db::one('SELECT name, description, lang FROM sites WHERE id = ?', [$sid]);
        // Logo、網站圖示、分享圖片的預覽網址（圖片被刪除時回 null，前端會顯示「請重新選擇」）
        $web = $this->ctx->site['settings']['web'];
        $images = [];
        foreach (['logo', 'favicon', 'shareImage'] as $k) {
            $m = !empty($web[$k]) ? Db::one("SELECT id, src FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [$web[$k], $sid]) : null;
            $images[$k] = $m ? MediaController::src($m) : null;
        }
        return ['settings' => $web, 'images' => $images, 'site' => $site, 'homeOptions' => array_map(fn ($x) => ['id' => (int) $x['id'], 'title' => $x['title']], $pages)];
    }

    public function saveWeb()
    {
        $data = $this->in();
        $v = V::of($data);
        $o = [];
        $o['siteName'] = $v->text('siteName', 80, '網站名稱', true, '請輸入網站名稱');
        $o['description'] = $v->text('description', 300, '網站說明', false, null, '');
        $o['homePageId'] = $v->id('homePageId', true, '請選擇首頁');
        foreach (['favicon', 'shareImage'] as $k) { if (!$v->present($k)) $v->fail($k, '格式不正確'); $o[$k] = $v->id($k); }
        // 網站 Logo：舊版前端不會送這個欄位，沒送就保留原本的設定
        if ($v->present('logo')) $o['logo'] = $v->id('logo');
        $o['lang'] = $v->enum('lang', ['zh-TW', 'en'], true);
        foreach (['backToTop', 'noindex'] as $k) { $o[$k] = $v->bool($k); if ($o[$k] === null) $v->fail($k, '格式不正確'); }
        $o['googleVerify'] = $v->text('googleVerify', 100, '驗證碼', false, null, '');
        if ($o['googleVerify'] !== null && !preg_match('/^[A-Za-z0-9_-]*$/', $o['googleVerify'])) $v->fail('googleVerify', '驗證碼只能包含英數字、底線與連字號');
        foreach (['revisions' => [1, 50], 'cache' => [0, 1440]] as $k => [$min, $max]) {
            $s = V::of($data[$k] ?? null);
            $o[$k] = ['page' => $s->int('page', $min, $max), 'post' => $s->int('post', $min, $max)];
            if ($o[$k]['page'] === null) $s->fail('page', '格式不正確');
            if ($o[$k]['post'] === null) $s->fail('post', '格式不正確');
            $v->merge($k, $s);
        }
        // AI 助手：舊版前端不會送這個欄位，沒送就保留原本的設定
        if ($v->present('ai')) {
            $a = is_array($data['ai'] ?? null) ? $data['ai'] : [];
            $o['ai'] = ['enabled' => ($a['enabled'] ?? null) === true, 'provider' => is_string($a['provider'] ?? null) && preg_match('/^[a-z]{0,20}$/', $a['provider']) ? $a['provider'] : '', 'model' => is_string($a['model'] ?? null) && preg_match('/^[A-Za-z0-9._:\/-]{0,80}$/', $a['model']) ? $a['model'] : ''];
            if (!is_bool($a['enabled'] ?? null)) $v->fail('ai', 'AI 助手設定格式不正確');
        }
        $alert = $data['alertEmail'] ?? null;
        if (!is_string($alert)) $v->fail('alertEmail', '通知信箱格式不正確');
        else { $alert = strtolower(trim($alert)); if ($alert !== '' && !preg_match(Shared::EMAIL_RE, $alert)) $v->fail('alertEmail', '通知信箱格式不正確'); $o['alertEmail'] = $alert; }
        $v->done();
        $sid = $this->ctx->siteId();
        if (!Db::one("SELECT id FROM contents WHERE id = ? AND site_id = ? AND kind = 'page' AND visibility = 'publish' AND deleted_at IS NULL", [$o['homePageId'], $sid])) throw ApiError::bad('首頁只能選擇已發布的頁面', ['homePageId' => '請選擇已發布的頁面']);
        // 網站圖示與分享圖片必須是這個站台的媒體
        foreach (['favicon', 'shareImage', 'logo'] as $k) if (!empty($o[$k]) && !Db::one("SELECT id FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [$o[$k], $sid])) throw ApiError::bad('圖片已被刪除，請重新選擇', [$k => '圖片不存在']);
        $next = array_merge($this->ctx->site['settings']['web'], $o, ['siteName' => Sanitizer::plain($o['siteName']), 'description' => Sanitizer::plain($o['description'])]);
        Site::saveSettings($sid, 'web', $next);
        Db::exec('UPDATE sites SET name = ?, description = ?, lang = ? WHERE id = ?', [mb_substr($next['siteName'], 0, 80), mb_substr($next['description'], 0, 300), $o['lang'], $sid]);
        Audit::log('update', '更新網站設定', $next['siteName']);
        return ['message' => '已儲存網站設定'];
    }

    /* ------------------------------------------------------------ 全站樣式：表單調整＋進階 CSS（有版本紀錄，可比對與還原） */
    public function style()
    {
        $s = $this->ctx->site['settings'];
        return ['theme' => $s['theme'], 'defaults' => Shared::c('defaultTheme'), 'fonts' => Shared::c('fonts'), 'history' => array_map(fn ($h, $i) => ['index' => $i, 'at' => $h['at'], 'by' => $h['by'], 'length' => mb_strlen($h['css'])], $s['cssHistory'] ?? [], array_keys($s['cssHistory'] ?? []))];
    }

    public function styleHistory(string $i)
    {
        $h = $this->ctx->site['settings']['cssHistory'][(int) $i] ?? null;
        if (!preg_match('/^\d{1,2}$/', $i) || !$h) throw ApiError::notFound('找不到這個版本');
        return $h;
    }

    public function saveStyle()
    {
        $data = $this->in();
        $v = V::of($data);
        $hex = function (V $o, string $k) { $x = $o->raw($k); if (!is_string($x) || !preg_match('/^#[0-9a-fA-F]{6}$/', $x)) { $o->fail($k, '顏色格式要是 #RRGGBB'); return null; } return $x; };
        $c = V::of($data['colors'] ?? null); $f = V::of($data['font'] ?? null); $h = V::of($data['heading'] ?? null); $b = V::of($data['button'] ?? null); $l = V::of($data['link'] ?? null); $m = V::of($data['motion'] ?? null);
        $req = function (V $o, string $k, $val) { if ($val === null) $o->fail($k, '格式不正確'); return $val; };
        $theme = [
            'colors' => array_combine(['primary', 'secondary', 'accent', 'text', 'muted', 'bg', 'surface', 'border'], array_map(fn ($k) => $hex($c, $k), ['primary', 'secondary', 'accent', 'text', 'muted', 'bg', 'surface', 'border'])),
            'font' => ['body' => $req($f, 'body', $f->str('body', 40)), 'heading' => $req($f, 'heading', $f->str('heading', 40)), 'baseSize' => $req($f, 'baseSize', $f->num('baseSize', 14, 20)), 'lineHeight' => $req($f, 'lineHeight', $f->num('lineHeight', 1.3, 2.2))],
            'heading' => ['weight' => $req($h, 'weight', $h->int('weight', 400, 900)), 'h1' => $req($h, 'h1', $h->num('h1', 1.5, 4)), 'h2' => $req($h, 'h2', $h->num('h2', 1.2, 3)), 'h3' => $req($h, 'h3', $h->num('h3', 1, 2.4))],
            'button' => ['radius' => $req($b, 'radius', $b->num('radius', 0, 40)), 'paddingY' => $req($b, 'paddingY', $b->num('paddingY', 0.2, 1.6)), 'paddingX' => $req($b, 'paddingX', $b->num('paddingX', 0.4, 3)), 'weight' => $req($b, 'weight', $b->int('weight', 400, 800))],
            'link' => ['underline' => $l->enum('underline', ['always', 'hover', 'none'], true)],
            'container' => $req($v, 'container', $v->int('container', 960, 1600)),
            'radius' => $v->int('radius', 0, 40, '格式不正確', 14),
            'motion' => ['preset' => $m->enum('preset', array_keys(Shared::c('motionPresets')), true), 'speed' => $m->enum('speed', ['fast', 'normal', 'slow'], true), 'onScroll' => $req($m, 'onScroll', $m->bool('onScroll'))],
        ];
        $css = $v->str('css', 100_000, '進階 CSS 最多 100000 個字', true);
        foreach (['colors' => $c, 'font' => $f, 'heading' => $h, 'button' => $b, 'link' => $l, 'motion' => $m] as $k => $o) $v->merge($k, $o);
        $v->done();
        // 數字維持原本的型別（整數不要變成 16.0）
        array_walk_recursive($theme, function (&$x) { if (is_float($x) && floor($x) === $x && abs($x) < 1e6) $x = (int) $x; });
        $fonts = Shared::c('fonts');
        if (!in_array($theme['font']['body'], $fonts, true) || !in_array($theme['font']['heading'], $fonts, true)) throw ApiError::bad('請從清單選擇字型');
        $site = $this->ctx->site;
        $before = $site['settings']['theme'];
        $clean = Sanitizer::css($css);
        $theme['css'] = $clean;
        // 進階 CSS 有改才留一版（最多 10 版），可以比對與還原
        if ($before['css'] !== $clean) {
            $hist = array_slice([['css' => $before['css'], 'at' => gmdate('Y-m-d\TH:i:s') . '.000Z', 'by' => $this->ctx->user['name']], ...($site['settings']['cssHistory'] ?? [])], 0, 10);
            Site::saveSettings($site['id'], 'cssHistory', $hist);
        }
        Site::saveSettings($site['id'], 'theme', $theme);
        $pages = (int) Db::val("SELECT COUNT(*) FROM contents WHERE site_id = ? AND visibility <> 'draft' AND deleted_at IS NULL", [$site['id']]);
        Audit::log('update', '更新全站樣式', $before['css'] !== $clean ? '含進階 CSS' : '樣式設定');
        return ['message' => "已儲存，全站 {$pages} 個頁面與文章已套用新樣式", 'removed' => mb_strlen($clean) < mb_strlen($css) ? '進階 CSS 裡有不安全的寫法（例如 @import、javascript:）已自動移除' : null];
    }

    /** 清除快取：本站（內容、選單、元件）；全站要再確認 */
    public function clearCache()
    {
        $scope = ($this->in()['scope'] ?? null) === 'all' ? 'all' : 'site';
        if ($scope === 'all' && !($this->ctx->site['isMain'] && $this->ctx->has('tenant.manage'))) throw ApiError::forbidden('只有主站台的最高管理者能清除全站快取');
        Db::exec('INSERT INTO counters (k, n) VALUES (?, 1) ON DUPLICATE KEY UPDATE n = n + 1', [mb_substr("cache:{$this->ctx->sbx()}:" . ($scope === 'all' ? 'all' : $this->ctx->siteId()), 0, 32)]);
        Audit::log('other', $scope === 'all' ? '清除全站快取' : '清除本站快取', $this->ctx->site['name']);
        return ['message' => $scope === 'all' ? '已清除所有站台的快取，各站下一次開啟會重新產生' : '已清除本站快取'];
    }

    /* ------------------------------------------------------------ 儀表板 */
    public function dashboard()
    {
        $ctx = $this->ctx;
        $sid = $ctx->siteId(); $me = $ctx->uid();
        $others = $ctx->has('content.others');
        $s = $ctx->site;
        $site = ['code' => $s['code'], 'isMain' => $s['isMain'], 'homeId' => $s['settings']['web']['homePageId'] ?? null];
        $list = fn (string $where, array $p) => array_map(fn ($x) => Content::listItem($x, $site), Db::q(Content::LIST_SELECT . ' WHERE ' . $where, $p));
        $out = [];
        if ($ctx->has('page.view')) $out['pages'] = (int) Db::val("SELECT COUNT(*) FROM contents WHERE site_id = ? AND kind = 'page' AND deleted_at IS NULL", [$sid]);
        if ($ctx->has('post.view')) {
            $out['posts'] = (int) Db::val("SELECT COUNT(*) FROM contents WHERE site_id = ? AND kind IN ('post','link') AND deleted_at IS NULL" . ($others ? '' : ' AND author_id = ?'), $others ? [$sid] : [$sid, $me]);
            // 我的草稿、修改稿（投稿者最需要看到的）
            $out['myDrafts'] = $list("c.site_id = ? AND c.author_id = ? AND c.deleted_at IS NULL AND (c.visibility = 'draft' OR c.pending_body IS NOT NULL) ORDER BY c.updated_at DESC LIMIT 5", [$sid, $me]);
        }
        if ($ctx->has('post.review')) $out['reviews'] = $list("c.site_id = ? AND c.review_status = 'pending' AND c.deleted_at IS NULL AND (c.review_by IS NULL OR c.review_by <> ?) ORDER BY c.review_at", [$sid, $me]);
        if ($ctx->has('media.view')) $out['media'] = (int) Db::val('SELECT COUNT(*) FROM media WHERE site_id = ?', [$sid]);
        if ($ctx->has('user.view')) $out['users'] = (int) Db::val("SELECT COUNT(*) FROM users WHERE site_id = ? AND status = 'active'", [$sid]);
        $recent = Db::q(Content::LIST_SELECT . ' WHERE c.site_id = ? AND c.deleted_at IS NULL' . ($others ? '' : ' AND c.author_id = ?') . ' ORDER BY c.updated_at DESC LIMIT 6', $others ? [$sid] : [$sid, $me]);
        $out['recent'] = array_values(array_map(fn ($x) => Content::listItem($x, $site), array_filter($recent, fn ($x) => $ctx->has($x['kind'] === 'page' ? 'page.view' : 'post.view'))));
        $out['views'] = (int) Db::val('SELECT COALESCE(SUM(views), 0) FROM contents WHERE site_id = ? AND deleted_at IS NULL', [$sid]);
        $out['logins'] = array_map(fn ($x) => ['message' => $x['message'], 'at' => J::iso($x['created_at']), 'ip' => $x['ip']], Db::q("SELECT message, created_at, ip FROM logs WHERE site_id = ? AND user_id = ? AND action = 'auth' ORDER BY id DESC LIMIT 5", [$sid, $me]));
        // 需要注意的事：導覽列失效連結、沒有替代文字的圖片
        $notices = [];
        if ($ctx->has('nav.manage')) {
            $items = Db::q("SELECT i.title, c.visibility, c.deleted_at, c.review_status, c.reject_reason, c.published_at, c.show_from, c.show_to, c.id FROM nav_items i JOIN navbars n ON n.id = i.navbar_id LEFT JOIN contents c ON c.id = i.ref_id WHERE n.site_id = ? AND i.type IN ('page','post')", [$sid]);
            $hidden = array_filter($items, fn ($b) => !$b['id'] || !in_array(Content::status($b), ['publish', 'password'], true));
            if ($hidden) $notices[] = ['level' => 'warn', 'text' => '導覽列有 ' . count($hidden) . ' 個項目連到未發布或已刪除的內容，前台已先隱藏：' . implode('', array_map(fn ($x) => "「{$x['title']}」", $hidden)), 'to' => '/panel/navbars'];
        }
        if ($ctx->has('media.view')) {
            $noAlt = (int) Db::val("SELECT COUNT(*) FROM media WHERE site_id = ? AND mime LIKE 'image/%' AND alt = ''", [$sid]);
            if ($noAlt) $notices[] = ['level' => 'info', 'text' => "有 {$noAlt} 張圖片還沒有替代文字，視障朋友會不知道圖片內容", 'to' => '/panel/media?noalt=1'];
        }
        if ($ctx->user['mustChange']) array_unshift($notices, ['level' => 'warn', 'text' => '你的密碼需要變更，變更前無法使用其他功能', 'to' => '/panel/profile']);
        $out['notices'] = $notices;
        return $out;
    }

    /* ------------------------------------------------------------ 區塊版型（站台共用）、我的元件（個人）、樣式片段 */
    public function blocks()
    {
        if (!$this->ctx->has('page.edit') && !$this->ctx->has('post.edit') && !$this->ctx->has('theme.edit')) throw ApiError::forbidden();
        $rows = Db::q("SELECT b.*, u.name AS owner_name FROM blocks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.site_id = ? AND (b.scope IN ('site','style') OR b.owner_id = ?) ORDER BY b.scope, b.category, b.name", [$this->ctx->siteId(), $this->ctx->uid()]);
        return ['items' => array_map(fn ($b) => ['id' => (int) $b['id'], 'scope' => $b['scope'], 'name' => $b['name'], 'category' => $b['category'], 'owner' => $b['owner_name'], 'mine' => (int) $b['owner_id'] === $this->ctx->uid(), 'body' => J::arr($b['body'], ['html' => '', 'css' => '']), 'createdAt' => J::iso($b['created_at'])], $rows)];
    }

    public function blockStore()
    {
        $v = V::of($this->in());
        $scope = $v->enum('scope', ['site', 'mine', 'style'], true);
        $name = $v->text('name', 80, '名稱', true, '請輸入名稱');
        $category = $v->text('category', 40, '分類', false, null, '');
        $body = $v->body('body');
        if (!$v->has('body')) $v->fail('body', '格式不正確');
        $v->done();
        if ($scope === 'site' && !$this->ctx->has('page.template')) throw ApiError::forbidden('建立站台共用的區塊版型需要「管理頁面模板」權限');
        if ($scope === 'style' && !$this->ctx->has('setting.style')) throw ApiError::forbidden();
        if ($scope === 'mine' && !$this->ctx->has('page.edit') && !$this->ctx->has('post.edit')) throw ApiError::forbidden();
        // 沒有「自訂 HTML」權限的人，不能把自訂 HTML 元件存成區塊再拿去用
        if (!$this->ctx->has('html.custom') && str_contains($body['html'], 'data-zz-c="html"')) throw ApiError::forbidden('你的帳號不能使用「自訂 HTML」元件');
        $id = Db::insert('INSERT INTO blocks (sandbox_id, site_id, scope, owner_id, name, category, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [$this->ctx->sbx(), $this->ctx->siteId(), $scope, $this->ctx->uid(), Sanitizer::plain($name), Sanitizer::plain($category), J::enc(Sanitizer::body($body)), J::now()]);
        Audit::log('create', ['site' => '新增區塊版型', 'mine' => '新增我的元件', 'style' => '新增樣式片段'][$scope], $name);
        return response()->json(['id' => $id, 'message' => "已存成「{$name}」"], 201);
    }

    public function blockDestroy(string $id)
    {
        $b = Db::one('SELECT * FROM blocks WHERE id = ? AND site_id = ?', [$this->id($id), $this->ctx->siteId()]);
        if (!$b) throw ApiError::notFound();
        $ctx = $this->ctx;
        $ok = (int) $b['owner_id'] === $ctx->uid() || ($b['scope'] === 'site' && $ctx->has('page.template') && $ctx->has('content.others')) || ($b['scope'] === 'style' && $ctx->has('setting.style'));
        if (!$ok) throw ApiError::forbidden('只能刪除自己建立的元件');
        Db::exec('DELETE FROM blocks WHERE id = ?', [$b['id']]);
        Audit::log('delete', '刪除區塊', $b['name']);
        return ['message' => '已刪除'];
    }

    /** 敏感操作前再確認密碼（刪除站台等） */
    public static function confirmPassword(mixed $password): void
    {
        $hash = (string) Db::val('SELECT password_hash FROM users WHERE id = ?', [Ctx::get()->uid()]);
        if (!is_string($password) || $password === '' || strlen($password) > 200 || !password_verify($password, $hash)) throw ApiError::bad('密碼不正確', ['password' => '密碼不正確']);
    }
}

<?php
namespace App\Http\Controllers;

use App\Http\Controllers\Panel\MediaController;
use App\Services\Content;
use App\Services\Site;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use Illuminate\Http\Request;

/**
 * 前台：頁面、文章、列表、搜尋、動態元件資料、密碼解鎖、瀏覽計數、sitemap
 * 只回傳「看得到」的內容：已發布、在上下架期間內；受密碼保護的先回標題，解鎖後才給內容
 */
class PublicController extends Controller
{
    private function siteOf(string $code): array
    {
        $s = Site::get($this->ctx->sbx(), null, mb_substr($code, 0, 40));
        if (!$s) throw ApiError::notFound('找不到這個網站');
        if ($s['status'] !== 'active') throw new ApiError(503, '網站暫停服務中', 'SITE_DISABLED');
        return $s;
    }

    private static function base(array $s): string { return $s['isMain'] ? '' : "/t/{$s['code']}"; }
    private static function home(array $s): ?int { $h = $s['settings']['web']['homePageId'] ?? null; return $h === null ? null : (int) $h; }

    /** 網站設定裡的圖片（Logo、網站圖示、分享圖片）：只接受這個站台自己的圖片 */
    private static function siteImage(array $s, string $key): ?array
    {
        $id = $s['settings']['web'][$key] ?? null;
        return $id ? Db::one("SELECT id, src, alt, mime FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [$id, $s['id']]) : null;
    }

    /** 網站外框：名稱、樣式、頁首頁尾、停用的元件 */
    public function site(string $site)
    {
        $s = $this->siteOf($site);
        $parts = Db::q("SELECT type, body FROM templates WHERE site_id = ? AND type IN ('header','footer') AND status = 'active' ORDER BY id", [$s['id']]);
        $off = $s['isMain'] ? [] : array_column(Db::q('SELECT component FROM site_components WHERE site_id = ? AND (enabled = 0 OR render = 0)', [$s['id']]), 'component');
        $share = self::siteImage($s, 'shareImage');
        $logo = self::siteImage($s, 'logo');
        $icon = self::siteImage($s, 'favicon');
        $part = function (string $type) use ($parts) { foreach ($parts as $p) if ($p['type'] === $type) return J::arr($p['body'], ['html' => '', 'css' => '']); return ['html' => '', 'css' => '']; };
        $w = $s['settings']['web'];
        return [
            'code' => $s['code'], 'name' => $w['siteName'] ?: $s['name'], 'description' => $w['description'], 'lang' => $w['lang'], 'isMain' => $s['isMain'], 'base' => self::base($s),
            'theme' => $s['settings']['theme'], 'backToTop' => $w['backToTop'], 'noindex' => $w['noindex'], 'shareImage' => $share ? MediaController::src($share) : null,
            // 網站 Logo 與網站圖示（favicon）：每個站台各自設定，沒設定時前端用預設圖示
            'logo' => $logo ? ['src' => MediaController::src($logo), 'alt' => $logo['alt'] ?: ($w['siteName'] ?: $s['name'])] : null,
            'favicon' => $icon ? ['src' => MediaController::src($icon), 'mime' => $icon['mime']] : null,
            'header' => $part('header'), 'footer' => $part('footer'), 'disabledComponents' => $off,
        ];
    }

    private function content(array $s, array $r, bool $unlocked): array
    {
        $locked = $r['visibility'] === 'password' && !$unlocked;
        $seo = J::arr($r['seo']);
        $w = $s['settings']['web'];
        return [
            'id' => (int) $r['id'], 'kind' => $r['kind'], 'title' => $r['title'], 'url' => Content::url($s['code'], $s['isMain'], $r, self::home($s)), 'locked' => $locked,
            'body' => $locked ? null : J::arr($r['body'], ['html' => '', 'css' => '']), 'excerpt' => $r['excerpt'], 'options' => J::obj($r['options'], (object) []),
            // 沒有 SEO 標題時用內容標題，再沒有就用站名
            'seo' => ['title' => ($seo['title'] ?? '') ?: ($r['title'] ?: ($w['siteName'] ?: $s['name'])), 'description' => ($seo['description'] ?? '') ?: ($r['excerpt'] ?: $w['description']), 'noindex' => !empty($seo['noindex']) || $w['noindex']],
            'publishedAt' => J::iso($r['published_at']), 'updatedAt' => J::iso($r['updated_at']), 'views' => (int) ($r['views'] ?? 0),
        ];
    }

    public function page(Request $req, string $site)
    {
        $s = $this->siteOf($site);
        $slug = J::str($req->query('slug'), 200);
        $r = $slug !== ''
            ? Db::one("SELECT * FROM contents WHERE site_id = ? AND kind = 'page' AND slug = ? AND " . Content::LIVE_SQL, [$s['id'], $slug, ...Content::liveParams()])
            : Db::one('SELECT * FROM contents WHERE id = ? AND site_id = ? AND ' . Content::LIVE_SQL, [self::home($s) ?? 0, $s['id'], ...Content::liveParams()]);
        if (!$r) throw ApiError::notFound('找不到這個頁面，可能已移除或尚未公開');
        return $this->content($s, $r, false);
    }

    public function post(string $site, string $id)
    {
        $s = $this->siteOf($site);
        $r = Db::one("SELECT c.*, t.name AS category_name, t.slug AS category_slug, u.name AS author_name, m.src AS fsrc, m.id AS fid, m.alt AS falt FROM contents c
            LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN users u ON u.id = c.author_id LEFT JOIN media m ON m.id = c.featured_media_id
            WHERE c.id = ? AND c.site_id = ? AND c.kind = 'post' AND " . Content::liveSql('c'), [$this->id($id), $s['id'], ...Content::liveParams()]);
        if (!$r) throw ApiError::notFound('找不到這篇文章，可能已下架');
        $tags = Db::q('SELECT t.name, t.slug FROM content_tags ct JOIN terms t ON t.id = ct.term_id WHERE ct.content_id = ?', [$r['id']]);
        $near = function (string $op) use ($s, $r) {
            $x = Db::one("SELECT id, title FROM contents WHERE site_id = ? AND kind = 'post' AND " . Content::LIVE_SQL . " AND COALESCE(published_at, created_at) {$op} ? ORDER BY COALESCE(published_at, created_at) " . ($op === '<' ? 'DESC' : 'ASC') . ' LIMIT 1', [$s['id'], ...Content::liveParams(), $r['published_at'] ?? $r['created_at']]);
            return $x ? ['id' => (int) $x['id'], 'title' => $x['title']] : null;
        };
        $opts = J::arr($r['options']);
        return $this->content($s, $r, false) + [
            'category' => $r['category_name'] ? ['name' => $r['category_name'], 'slug' => $r['category_slug']] : null, 'tags' => $tags,
            'author' => !empty($opts['hideAuthor']) ? null : ($r['author_name'] ?? null),
            'featured' => $r['fid'] ? ['src' => MediaController::src(['id' => $r['fid'], 'src' => $r['fsrc']]), 'alt' => $r['falt']] : null,
            'prev' => $near('<'), 'next' => $near('>'),
        ];
    }

    /** 受密碼保護的內容：驗證後回傳內容（不發 cookie，重新整理要再輸入） */
    public function unlock(string $site, string $id)
    {
        $s = $this->siteOf($site);
        $r = Db::one("SELECT * FROM contents WHERE id = ? AND site_id = ? AND visibility = 'password' AND " . Content::LIVE_SQL, [$this->id($id), $s['id'], ...Content::liveParams()]);
        if (!$r) throw ApiError::notFound();
        $pw = $this->in()['password'] ?? null;
        if (!is_string($pw) || strlen($pw) > 200 || !password_verify($pw, (string) ($r['password'] ?? ''))) throw ApiError::bad('密碼不正確', ['password' => '密碼不正確']);
        return $this->content($s, $r, true);
    }

    /** 瀏覽計數：前端同一個分頁只送一次 */
    public function view(string $site, string $id)
    {
        $s = $this->siteOf($site);
        Db::exec('UPDATE contents SET views = views + 1 WHERE id = ? AND site_id = ? AND ' . Content::LIVE_SQL, [$this->id($id), $s['id'], ...Content::liveParams()]);
        return ['ok' => true];
    }

    /** 文章列表（分類頁、標籤頁、最新消息、文章卡片元件） */
    public function posts(Request $req, string $site)
    {
        $s = $this->siteOf($site);
        [$page, $per, $offset] = J::paging($req->query(), 24);
        $where = ['c.site_id = ?', "c.kind IN ('post','link')", Content::liveSql('c')];
        $params = [$s['id'], ...Content::liveParams()];
        $cat = J::str($req->query('category'), 80);
        if ($cat !== '') { $where[] = 't.slug = ?'; $params[] = $cat; }
        $tag = J::str($req->query('tag'), 80);
        if ($tag !== '') { $where[] = "c.id IN (SELECT ct.content_id FROM content_tags ct JOIN terms tg ON tg.id = ct.term_id WHERE tg.slug = ? AND tg.taxonomy = 'post_tag' AND tg.site_id = ?)"; $params[] = $tag; $params[] = $s['id']; }
        $kw = J::str($req->query('q'), 60);
        if ($kw !== '') { $where[] = '(c.title LIKE ? OR c.excerpt LIKE ?)'; $params[] = J::like($kw); $params[] = J::like($kw); }
        $from = 'FROM contents c LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN media m ON m.id = c.featured_media_id WHERE ' . implode(' AND ', $where);
        $n = (int) Db::val("SELECT COUNT(*) {$from}", $params);
        $rows = Db::q("SELECT c.id, c.kind, c.title, c.excerpt, c.url, c.published_at, c.created_at, c.slug, t.name AS category_name, t.slug AS category_slug, m.id AS mid, m.src AS msrc, m.alt AS malt {$from} ORDER BY COALESCE(c.published_at, c.created_at) DESC, c.id DESC LIMIT {$per} OFFSET {$offset}", $params);
        $term = $cat !== '' ? Db::one("SELECT name, description FROM terms WHERE site_id = ? AND taxonomy = 'post_category' AND slug = ?", [$s['id'], $cat])
            : ($tag !== '' ? Db::one("SELECT name, description FROM terms WHERE site_id = ? AND taxonomy = 'post_tag' AND slug = ?", [$s['id'], $tag]) : null);
        return [
            'term' => $term, 'total' => $n, 'page' => $page, 'per' => $per,
            'items' => array_map(fn ($r) => ['id' => (int) $r['id'], 'kind' => $r['kind'], 'title' => $r['title'], 'excerpt' => $r['excerpt'], 'url' => Content::url($s['code'], $s['isMain'], $r), 'external' => $r['kind'] === 'link', 'publishedAt' => J::iso($r['published_at'] ?? $r['created_at']),
                'category' => $r['category_name'] ? ['name' => $r['category_name'], 'slug' => $r['category_slug']] : null, 'image' => $r['mid'] ? ['src' => MediaController::src(['id' => $r['mid'], 'src' => $r['msrc']]), 'alt' => $r['malt']] : null], $rows),
        ];
    }

    /** 站內搜尋：頁面與文章 */
    public function search(Request $req, string $site)
    {
        $s = $this->siteOf($site);
        $kw = J::str($req->query('q'), 60);
        if ($kw === '') return ['items' => [], 'q' => ''];
        $rows = Db::q("SELECT id, kind, title, slug, excerpt, url, body, published_at FROM contents WHERE site_id = ? AND kind IN ('page','post','link') AND visibility = 'publish' AND " . Content::LIVE_SQL . " AND (title LIKE ? OR excerpt LIKE ? OR CAST(body AS CHAR) LIKE ?) ORDER BY kind = 'page' DESC, COALESCE(published_at, created_at) DESC LIMIT 30", [$s['id'], ...Content::liveParams(), J::like($kw), J::like($kw), J::like($kw)]);
        $text = fn ($b) => trim(preg_replace('/\s+/u', ' ', preg_replace('/&[a-z#0-9]+;/i', ' ', preg_replace('/<[^>]+>/', ' ', J::arr($b, ['html' => ''])['html'] ?? ''))));
        return ['q' => $kw, 'items' => array_map(function ($r) use ($s, $text, $kw) {
            $t = $text($r['body']);
            $i = mb_strpos($t, $kw);
            $snippet = $r['excerpt'] ?: ($i !== false ? '…' . mb_substr($t, max(0, $i - 40), $i - max(0, $i - 40) + 80) . '…' : mb_substr($t, 0, 120));
            return ['id' => (int) $r['id'], 'kind' => $r['kind'], 'title' => $r['title'], 'url' => Content::url($s['code'], $s['isMain'], $r, self::home($s)), 'snippet' => $snippet, 'publishedAt' => J::iso($r['published_at'])];
        }, $rows)];
    }

    /* ------------------------------------------------------------ 動態元件資料 */
    public function nav(string $site, string $id)
    {
        $s = $this->siteOf($site);
        $n = Db::one("SELECT * FROM navbars WHERE id = ? AND site_id = ? AND status = 'active'", [$this->id($id), $s['id']]);
        if (!$n) return response()->json(null);
        $items = Db::q('SELECT * FROM nav_items WHERE navbar_id = ? ORDER BY sort, id', [$n['id']]);
        $refIds = array_values(array_unique(array_map(fn ($i) => (int) $i['ref_id'], array_filter($items, fn ($i) => $i['ref_id'] && in_array($i['type'], ['page', 'post'], true)))));
        $refs = [];
        if ($refIds) foreach (Db::q('SELECT * FROM contents WHERE id IN (' . Db::in($refIds) . ') AND site_id = ?', [...$refIds, $s['id']]) as $c) $refs[(int) $c['id']] = $c;
        $cats = [];
        foreach (Db::q("SELECT id, slug FROM terms WHERE site_id = ? AND taxonomy = 'post_category'", [$s['id']]) as $c) $cats[(int) $c['id']] = $c;
        // 圖片標誌：導覽列自己選的圖片優先；沒選就用「網站設定」裡的網站 Logo
        $logo = null;
        if ($n['brand_mode'] === 'image') {
            $logo = $n['brand_media_id'] ? Db::one('SELECT id, src, alt FROM media WHERE id = ? AND site_id = ?', [$n['brand_media_id'], $s['id']]) : null;
            $logo ??= self::siteImage($s, 'logo');
        }
        $home = self::home($s);
        $build = function ($parent) use (&$build, $items, $refs, $cats, $s, $home): array {
            $out = [];
            foreach ($items as $i) {
                if (($i['parent_id'] === null ? null : (int) $i['parent_id']) !== $parent) continue;
                $children = $build((int) $i['id']);
                $href = null;
                if ($i['type'] === 'url') $href = $i['url'];
                if (in_array($i['type'], ['page', 'post'], true)) {
                    $c = $refs[(int) $i['ref_id']] ?? null;
                    // 連到的內容沒公開：有子選單的改成純標題，沒有就整個隱藏
                    if ($c && Content::isLive($c)) $href = Content::url($s['code'], $s['isMain'], $c, $home);
                    elseif (!$children) continue;
                }
                if ($i['type'] === 'category') {
                    $c = $cats[(int) $i['ref_id']] ?? null;
                    if ($c) $href = self::base($s) . '/news?category=' . rawurlencode($c['slug']);
                    elseif (!$children) continue;
                }
                if ($i['type'] === 'heading' && !$children) continue;
                $out[] = ['title' => $i['title'], 'href' => $href, 'children' => $children];
            }
            return $out;
        };
        return ['brand' => ['mode' => $n['brand_mode'], 'text' => $n['brand_text'], 'image' => $logo ? ['src' => MediaController::src($logo), 'alt' => $logo['alt'] ?: $n['brand_text']] : null, 'href' => self::base($s) . '/'], 'items' => $build(null)];
    }

    public function feed(string $site, string $id)
    {
        $s = $this->siteOf($site);
        $f = Db::one("SELECT * FROM feeds WHERE id = ? AND site_id = ? AND status = 'active'", [$this->id($id), $s['id']]);
        if (!$f) return response()->json(null);
        $today = J::today();
        // 圖片只取同一個站台的（避免連到其他訪客的檔案）
        $items = Db::q('SELECT i.*, m.src, m.id AS mid, m.width, m.height FROM feed_items i LEFT JOIN media m ON m.id = i.media_id AND m.site_id = ? WHERE i.feed_id = ? AND (i.start_at IS NULL OR i.start_at <= ?) AND (i.end_at IS NULL OR i.end_at >= ?) ORDER BY i.sort', [$s['id'], $f['id'], $today, $today]);
        $refIds = array_values(array_unique(array_filter(array_map(fn ($i) => (int) $i['ref_id'], $items))));
        $refs = [];
        if ($refIds) foreach (Db::q('SELECT * FROM contents WHERE id IN (' . Db::in($refIds) . ') AND site_id = ?', [...$refIds, $s['id']]) as $c) $refs[(int) $c['id']] = $c;
        $home = self::home($s);
        $out = [];
        foreach ($items as $i) {
            if ($f['type'] !== 'marquee' && !$i['mid']) continue;
            $href = $i['link_type'] === 'url' ? $i['url'] : null;
            if (in_array($i['link_type'], ['page', 'post'], true)) { $c = $refs[(int) $i['ref_id']] ?? null; $href = $c && Content::isLive($c) ? Content::url($s['code'], $s['isMain'], $c, $home) : null; }
            $out[] = ['text' => $i['text'], 'preText' => $i['pre_text'], 'alt' => $i['alt'], 'href' => $href, 'image' => $i['mid'] ? ['src' => MediaController::src(['id' => $i['mid'], 'src' => $i['src']]), 'width' => $i['width'] === null ? null : (int) $i['width'], 'height' => $i['height'] === null ? null : (int) $i['height']] : null];
        }
        return ['type' => $f['type'], 'items' => $out];
    }

    /** 其他站台最新消息：彙整同語系其他站台的「最新消息」分類 */
    public function siteNews(Request $req, string $site)
    {
        $s = $this->siteOf($site);
        $count = min(12, max(1, (int) $req->query('count', 6) ?: 6));
        $rows = Db::q("SELECT c.id, c.title, c.excerpt, c.published_at, c.created_at, c.kind, c.url, st.code, st.name AS site_name FROM contents c JOIN sites st ON st.id = c.site_id JOIN terms t ON t.id = c.category_id
            WHERE st.sandbox_id = ? AND st.id <> ? AND st.lang = (SELECT lang FROM sites WHERE id = ?) AND st.status = 'active' AND t.slug = 'latest-news' AND c.kind IN ('post','link') AND " . Content::liveSql('c') . "
            ORDER BY COALESCE(c.published_at, c.created_at) DESC LIMIT {$count}", [$this->ctx->sbx(), $s['id'], $s['id'], ...Content::liveParams()]);
        return ['items' => array_map(fn ($r) => ['id' => (int) $r['id'], 'title' => $r['title'], 'excerpt' => $r['excerpt'], 'site' => $r['site_name'], 'url' => Content::url($r['code'], false, $r), 'publishedAt' => J::iso($r['published_at'] ?? $r['created_at'])], $rows)];
    }

    /** sitemap.xml：已發布、沒設不收錄的頁面與文章 */
    public function sitemap(Request $req, string $site)
    {
        $s = $this->siteOf($site);
        $origin = $req->getSchemeAndHttpHost();
        $rows = $s['settings']['web']['noindex'] ? [] : Db::q("SELECT id, kind, slug, url, seo, updated_at, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents WHERE site_id = ? AND kind IN ('page','post') AND visibility = 'publish' AND " . Content::LIVE_SQL, [$s['id'], ...Content::liveParams()]);
        $esc = fn (string $v) => htmlspecialchars($v, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $urls = '';
        foreach ($rows as $r) {
            if (Content::status($r) !== 'publish' || !empty(J::arr($r['seo'])['noindex'])) continue;
            $urls .= '<url><loc>' . $esc($origin . Content::url($s['code'], $s['isMain'], $r, self::home($s))) . '</loc><lastmod>' . substr(J::iso($r['updated_at']), 0, 10) . '</lastmod></url>';
        }
        return response("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">{$urls}</urlset>", 200, ['Content-Type' => 'application/xml; charset=utf-8', 'Cache-Control' => 'public, max-age=300']);
    }
}

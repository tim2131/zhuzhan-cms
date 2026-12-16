<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\FileType;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/** 媒體庫：上傳（依內容判斷格式、檢查副檔名）、列表、編輯、裁切另存、刪除（顯示使用位置） */
class MediaController extends Controller
{
    private const SELECT = 'SELECT m.id, m.name, m.mime, m.size, m.width, m.height, m.alt, m.caption, m.category_id, m.uploader_id, m.src, m.created_at, t.name AS category_name, u.name AS uploader_name FROM media m LEFT JOIN terms t ON t.id = m.category_id LEFT JOIN users u ON u.id = m.uploader_id';

    public static function src(array $m): string { return ($m['src'] ?? null) ?: "/api/media/{$m['id']}/file"; }

    private static function item(array $m): array
    {
        $group = '其他';
        foreach (Shared::c('uploadTypes') as $t) if ($t['mime'] === $m['mime']) { $group = $t['group']; break; }
        return [
            'id' => (int) $m['id'], 'name' => $m['name'], 'mime' => $m['mime'], 'size' => (int) $m['size'], 'width' => $m['width'] === null ? null : (int) $m['width'], 'height' => $m['height'] === null ? null : (int) $m['height'],
            'alt' => $m['alt'], 'caption' => $m['caption'], 'category' => $m['category_id'] ? ['id' => (int) $m['category_id'], 'name' => $m['category_name'] ?? ''] : null,
            'uploader' => ['id' => $m['uploader_id'] === null ? null : (int) $m['uploader_id'], 'name' => $m['uploader_id'] && !$m['uploader_name'] ? '已刪除的使用者' : ($m['uploader_name'] ?? '系統')],
            'src' => self::src($m), 'createdAt' => J::iso($m['created_at']), 'group' => $group,
        ];
    }

    private function canEdit(array $m): bool
    {
        return ((int) $m['uploader_id'] === $this->ctx->uid() && $this->ctx->has('media.upload')) || ($this->ctx->has('media.edit') && $this->ctx->has('content.others'));
    }

    public function index(Request $r)
    {
        // 媒體選擇器（編輯器、精選圖片）也用這支：有上傳權限就能讀
        if (!$this->ctx->has('media.view') && !$this->ctx->has('media.upload')) throw ApiError::forbidden();
        [$page, $per, $offset] = J::paging($r->query(), 60);
        $where = ['m.site_id = ?']; $params = [$this->ctx->siteId()];
        $kw = J::str($r->query('q'), 60);
        if ($kw !== '') { $where[] = '(m.name LIKE ? OR m.alt LIKE ?)'; $params[] = J::like($kw); $params[] = J::like($kw); }
        $cat = J::str($r->query('category'), 20);
        if ($cat === 'none') $where[] = 'm.category_id IS NULL';
        elseif ($n = J::int($cat)) { $where[] = 'm.category_id = ?'; $params[] = $n; }
        $group = J::str($r->query('group'), 10);
        if ($group !== '') {
            $mimes = array_values(array_map(fn ($t) => $t['mime'], array_filter(Shared::c('uploadTypes'), fn ($t) => $t['group'] === $group))) ?: ['-'];
            $where[] = 'm.mime IN (' . Db::in($mimes) . ')'; array_push($params, ...$mimes);
        }
        if ($r->query('noalt') === '1') $where[] = "m.mime LIKE 'image/%' AND m.alt = ''";
        if ($r->query('mine') === '1' || !$this->ctx->has('media.view')) { $where[] = 'm.uploader_id = ?'; $params[] = $this->ctx->uid(); }
        $w = implode(' AND ', $where);
        $n = (int) Db::val("SELECT COUNT(*) FROM media m WHERE {$w}", $params);
        $rows = Db::q(self::SELECT . " WHERE {$w} ORDER BY m.id DESC LIMIT {$per} OFFSET {$offset}", $params);
        return ['items' => array_map(fn ($m) => self::item($m), $rows), 'total' => $n, 'page' => $page, 'per' => $per, 'types' => Shared::c('uploadTypes'), 'maxBytes' => Shared::c('uploadMaxBytes')];
    }

    /** 這些媒體被哪些內容用到（刪除前提醒） */
    private function usage(array $ids): array
    {
        $sid = $this->ctx->siteId();
        $out = [];
        foreach ($ids as $mid) {
            $needle = J::like("/api/media/{$mid}/file");
            $src = Db::val('SELECT src FROM media WHERE id = ?', [$mid]);
            $srcNeedle = $src ? J::like((string) $src) : $needle;
            $rows = Db::q('SELECT title, kind FROM contents WHERE site_id = ? AND deleted_at IS NULL AND (featured_media_id = ? OR CAST(body AS CHAR) LIKE ? OR CAST(body AS CHAR) LIKE ?) LIMIT 20', [$sid, $mid, $needle, $srcNeedle]);
            $feeds = Db::q('SELECT f.title FROM feed_items i JOIN feeds f ON f.id = i.feed_id WHERE f.site_id = ? AND i.media_id = ?', [$sid, $mid]);
            $tpl = Db::q('SELECT name FROM templates WHERE site_id = ? AND (CAST(body AS CHAR) LIKE ? OR CAST(body AS CHAR) LIKE ?)', [$sid, $needle, $srcNeedle]);
            $navs = Db::q('SELECT title FROM navbars WHERE site_id = ? AND brand_media_id = ?', [$sid, $mid]);
            $web = $this->ctx->site['settings']['web'] ?? [];
            $set = array_values(array_filter(['logo' => '網站 Logo', 'favicon' => '網站圖示', 'shareImage' => '分享圖片'], fn ($k) => (int) ($web[$k] ?? 0) === $mid, ARRAY_FILTER_USE_KEY));
            $out[$mid] = [...array_map(fn ($x) => "網站設定「{$x}」", $set), ...array_map(fn ($x) => ($x['kind'] === 'page' ? '頁面' : '文章') . "「{$x['title']}」", $rows), ...array_map(fn ($x) => "橫幅「{$x['title']}」", $feeds), ...array_map(fn ($x) => "導覽列「{$x['title']}」", $navs), ...array_map(fn ($x) => "版面／模板「{$x['name']}」", $tpl)];
        }
        return $out;
    }

    public function show(string $id)
    {
        $m = Db::one(self::SELECT . ' WHERE m.id = ? AND m.site_id = ?', [$this->id($id), $this->ctx->siteId()]);
        if (!$m) throw ApiError::notFound('找不到這個檔案');
        if (!$this->ctx->has('media.view') && (int) $m['uploader_id'] !== $this->ctx->uid()) throw ApiError::forbidden();
        return self::item($m) + ['usage' => $this->usage([(int) $m['id']])[(int) $m['id']], 'canEdit' => $this->canEdit($m)];
    }

    /** 上傳：一次一個檔案，內容放在 request body，檔名放在 X-Filename 標頭（URL 編碼） */
    public function upload(Request $r)
    {
        $this->must('media.upload');
        $buf = $r->getContent();
        if ($buf === '') throw ApiError::bad('沒有收到檔案內容');
        if (strlen($buf) > Shared::c('uploadMaxBytes')) throw new ApiError(413, '檔案太大，單檔上限 ' . (Shared::c('uploadMaxBytes') / 1048576) . ' MB', 'TOO_LARGE');
        $raw = rawurldecode((string) $r->headers->get('x-filename', ''));
        if (!mb_check_encoding($raw, 'UTF-8')) throw ApiError::bad('檔名格式不正確');
        $parts = preg_split('#[\\\\/]#', $raw);
        $filename = mb_substr(trim(preg_replace('/[\x00-\x1f]/', '', end($parts))), 0, 160);
        if ($filename === '') throw ApiError::bad('請輸入檔名');
        $check = FileType::check($buf, $filename);
        if (!$check['ok']) throw ApiError::bad($check['message']);
        $mime = $check['mime'];
        $size = str_starts_with($mime, 'image/') ? FileType::imageSize($buf, $mime) : null;
        $replaceId = J::int($r->headers->get('x-replace-id'));
        $catId = J::int($r->headers->get('x-category-id'));
        $sid = $this->ctx->siteId();
        if ($replaceId) {
            // 裁切後覆蓋原檔（「另存新檔」則走一般上傳）
            $m = Db::one('SELECT * FROM media WHERE id = ? AND site_id = ?', [$replaceId, $sid]);
            if (!$m) throw ApiError::notFound();
            if (!$this->canEdit($m)) throw ApiError::forbidden('只能修改自己上傳的檔案');
            if ($m['mime'] !== $mime) throw ApiError::bad('覆蓋原檔時格式要和原檔相同，或改用「另存新檔」');
            Db::exec('UPDATE media SET data = ?, size = ?, width = ?, height = ?, src = NULL WHERE id = ?', [$buf, strlen($buf), $size['width'] ?? null, $size['height'] ?? null, $m['id']]);
            Audit::log('update', '編輯圖片（覆蓋原檔）', $m['name']);
            return ['item' => self::item(Db::one(self::SELECT . ' WHERE m.id = ?', [$m['id']])), 'message' => '已覆蓋原圖'];
        }
        if ($catId && !Db::one("SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'media_category'", [$catId, $sid])) throw ApiError::bad('分類不存在');
        $alt = mb_substr(Sanitizer::plain(rawurldecode((string) $r->headers->get('x-alt', ''))), 0, 200);
        $id = Db::insert('INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, category_id, uploader_id, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            $this->ctx->sbx(), $sid, $filename, $mime, strlen($buf), $size['width'] ?? null, $size['height'] ?? null, $alt, $catId, $this->ctx->uid(), $buf, J::now()]);
        Audit::log('create', '上傳媒體', $filename);
        return response()->json(['item' => self::item(Db::one(self::SELECT . ' WHERE m.id = ?', [$id])), 'message' => "已上傳「{$filename}」"], 201);
    }

    public function update(string $id)
    {
        $v = V::of($this->in());
        $name = $v->text('name', 160, '檔名', true, '請輸入檔名');
        if ($name !== null && preg_match('#[\\\\/]#', $name)) $v->fail('name', '檔名不能包含斜線（下載時斜線代表資料夾）');
        $alt = $v->text('alt', 200, '替代文字', false, null, '');
        $caption = $v->text('caption', 300, '說明', false, null, '');
        $categoryId = $v->id('categoryId');
        $v->done();
        $m = Db::one('SELECT * FROM media WHERE id = ? AND site_id = ?', [$this->id($id), $this->ctx->siteId()]);
        if (!$m) throw ApiError::notFound();
        if (!$this->canEdit($m)) throw ApiError::forbidden('只能修改自己上傳的檔案');
        // 改名不能換副檔名（避免把圖片改成 .html）
        $ext = fn (string $n) => strtolower(pathinfo($n, PATHINFO_EXTENSION));
        if ($ext($name) !== $ext($m['name'])) throw ApiError::bad('副檔名不能修改，請保留 .' . $ext($m['name']), ['name' => '副檔名不能修改']);
        if ($categoryId && !Db::one("SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'media_category'", [$categoryId, $this->ctx->siteId()])) throw ApiError::bad('分類不存在', ['categoryId' => '分類不存在']);
        Db::exec('UPDATE media SET name = ?, alt = ?, caption = ?, category_id = ? WHERE id = ?', [$name, Sanitizer::plain($alt), Sanitizer::plain($caption), $categoryId, $m['id']]);
        Audit::log('update', '編輯媒體資訊', $name);
        return ['message' => '已儲存'];
    }

    /** 刪除：有被使用時先回傳使用位置，使用者確認後帶 force 再刪 */
    public function destroy()
    {
        $data = $this->in();
        $ids = array_slice(array_values(array_filter(array_map(fn ($x) => J::int($x), (array) ($data['ids'] ?? [])))), 0, 100);
        if (!$ids) throw ApiError::bad('請先勾選檔案');
        $rows = Db::q('SELECT id, name, uploader_id, src FROM media WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $this->ctx->siteId()]);
        $ok = array_values(array_filter($rows, fn ($m) => $this->canEdit($m)));
        $okIds = array_map(fn ($m) => (int) $m['id'], $ok);
        $used = $this->usage($okIds);
        $inUse = array_values(array_filter($ok, fn ($m) => $used[(int) $m['id']]));
        if ($inUse && empty($data['force'])) {
            return response()->json(['error' => ['code' => 'IN_USE', 'message' => '有檔案正在使用中，刪除後這些地方的圖片會無法顯示', 'details' => array_map(fn ($m) => ['id' => (int) $m['id'], 'name' => $m['name'], 'usage' => $used[(int) $m['id']]], $inUse)]], 409);
        }
        if ($ok) {
            Db::tx(function () use ($okIds, $ok) {
                $in = Db::in($okIds);
                Db::exec("UPDATE contents SET featured_media_id = NULL WHERE featured_media_id IN ({$in})", $okIds);
                Db::exec("UPDATE feed_items SET media_id = NULL WHERE media_id IN ({$in})", $okIds);
                Db::exec("UPDATE navbars SET brand_media_id = NULL WHERE brand_media_id IN ({$in})", $okIds);
                Db::exec("DELETE FROM media WHERE id IN ({$in})", $okIds);
                Audit::log('delete', '刪除媒體', implode('、', array_column($ok, 'name')));
            });
        }
        return ['message' => '已刪除 ' . count($ok) . ' 個檔案' . (count($rows) > count($ok) ? '，略過 ' . (count($rows) - count($ok)) . ' 個不是你上傳的檔案' : '')];
    }

    /** 讀檔（前台也用）：只給同一個沙盒；加 nosniff 與 sandbox CSP，即使內容有問題也不會執行 */
    public function file(string $id)
    {
        $m = Db::one('SELECT id, name, mime, width, height, data FROM media WHERE id = ? AND sandbox_id = ?', [$this->id($id), $this->ctx->sandbox['id'] ?? '']);
        if (!$m || $m['data'] === null) throw ApiError::notFound('找不到檔案');
        // ?w=640|1280|1920：前台依螢幕寬度要縮小版（WebP）；不在清單內的寬度、非點陣圖或原圖已經夠小，就給原圖
        $w = (int) request()->query('w', 0);
        $data = $m['data']; $mime = $m['mime'];
        if ($w && in_array($w, Shared::c('imageWidths'), true)) [$data, $mime] = self::variant($m, $w);
        $inline = (bool) preg_match('#^(image|audio|video)/|application/pdf#', $mime);
        // 版本標記：檔案沒變就回 304，瀏覽器沿用快取（換檔、裁切後內容不同，標記跟著變）
        $etag = '"' . md5($data) . '"';
        $cache = ['ETag' => $etag, 'Cache-Control' => 'private, max-age=3600, must-revalidate', 'Vary' => 'Accept-Encoding'];
        if (trim((string) request()->headers->get('if-none-match')) === $etag) return response('', 304, $cache);
        $name = $mime === $m['mime'] ? $m['name'] : preg_replace('/\.[^.]+$/', '', $m['name']) . "-{$w}.webp";
        return response($data, 200, $cache + [
            'Content-Type' => $mime,
            'Content-Security-Policy' => "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
            'Content-Disposition' => ($inline ? 'inline' : 'attachment') . "; filename*=UTF-8''" . rawurlencode($name),
            'Cross-Origin-Resource-Policy' => 'same-site',
        ]);
    }

    /** 取得（或產生並存起來）寬度 $w 的 WebP 縮小版；做不出來就回原圖 */
    private static function variant(array $m, int $w): array
    {
        $orig = [$m['data'], $m['mime']];
        if (!in_array($m['mime'], ['image/jpeg', 'image/png', 'image/webp'], true)) return $orig; // GIF 可能是動畫、SVG 本來就是向量
        if ($m['width'] !== null && (int) $m['width'] <= $w) return $orig;
        $src = md5($m['data']);
        $row = Db::one('SELECT src_etag, mime, data FROM media_variants WHERE media_id = ? AND width = ?', [$m['id'], $w]);
        if ($row && $row['src_etag'] === $src) return [$row['data'], $row['mime']];
        $out = self::resize($m['data'], $w);
        if ($out === null || strlen($out) >= strlen($m['data'])) return $orig; // 縮完反而比較大就沒意義
        try {
            Db::exec('REPLACE INTO media_variants (media_id, width, src_etag, mime, data, created_at) VALUES (?, ?, ?, ?, ?, ?)', [$m['id'], $w, $src, 'image/webp', $out, J::now()]);
        } catch (\Throwable) { /* 同時有兩個請求在做也沒關係，下次就有了 */ }
        return [$out, 'image/webp'];
    }

    /** 以 GD 等比縮到寬 $w 並轉成 WebP；像素太多（避免吃光記憶體）或環境不支援時回 null */
    public static function resize(string $data, int $w): ?string
    {
        if (!function_exists('imagewebp') || !function_exists('imagecreatefromstring')) return null;
        $info = @getimagesizefromstring($data);
        if (!$info || $info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > 24_000_000) return null;
        if ($info[0] <= $w) return null;
        $img = @imagecreatefromstring($data);
        if (!$img) return null;
        // 手機照片常用 EXIF 記錄方向，瀏覽器顯示原圖會轉正；GD 不會，先依方向轉好（縮小版不帶 EXIF）
        $img = self::orient($img, $info[2] === IMAGETYPE_JPEG ? $data : null);
        $sw = imagesx($img); $sh = imagesy($img);
        if ($sw <= $w) return null;
        $h = max(1, (int) round($sh * $w / $sw));
        $dst = imagecreatetruecolor($w, $h);
        imagealphablending($dst, false);
        imagesavealpha($dst, true);
        imagecopyresampled($dst, $img, 0, 0, 0, 0, $w, $h, $sw, $sh);
        ob_start();
        $ok = imagewebp($dst, null, 80);
        $out = (string) ob_get_clean();
        return $ok && $out !== '' ? $out : null;
    }

    private static function orient(\GdImage $img, ?string $jpeg): \GdImage
    {
        if ($jpeg === null || !function_exists('exif_read_data')) return $img;
        $exif = @exif_read_data('data://image/jpeg;base64,' . base64_encode($jpeg));
        $o = (int) ($exif['Orientation'] ?? 1);
        if (in_array($o, [2, 4, 5, 7], true)) imageflip($img, IMG_FLIP_HORIZONTAL);
        $deg = match ($o) { 3, 4 => 180, 6, 7 => -90, 5, 8 => 90, default => 0 };
        if ($deg) { $r = imagerotate($img, $deg, 0); if ($r) $img = $r; }
        return $img;
    }
}

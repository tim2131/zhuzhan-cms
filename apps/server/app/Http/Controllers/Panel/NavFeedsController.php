<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\Content;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\V;
use Illuminate\Http\Request;

/** 導覽列（三層樹狀）、橫幅與跑馬燈 */
class NavFeedsController extends Controller
{
    private const FEED = ['banner' => '橫幅', 'marquee' => '跑馬燈'];

    private static function feedPerm(string $t): string { return $t === 'banner' ? 'banner.manage' : 'marquee.manage'; }
    private static function feedType(mixed $v): string { return $v === 'marquee' ? 'marquee' : 'banner'; }

    /** 這個導覽列／橫幅被哪些頁首、頁尾、頁面放進去（刪除前提醒） */
    private function usedIn(string $key, int $id): array
    {
        $re = "&quot;{$key}&quot;:{$id}[,&]";
        $sid = $this->ctx->siteId();
        $c = Db::q('SELECT title, kind FROM contents WHERE site_id = ? AND deleted_at IS NULL AND CAST(body AS CHAR) REGEXP ?', [$sid, $re]);
        $t = Db::q('SELECT name FROM templates WHERE site_id = ? AND CAST(body AS CHAR) REGEXP ?', [$sid, $re]);
        return [...array_map(fn ($x) => "「{$x['name']}」", $t), ...array_map(fn ($x) => ($x['kind'] === 'page' ? '頁面' : '文章') . "「{$x['title']}」", $c)];
    }

    /* ------------------------------------------------------------ 導覽列 */
    public function navIndex()
    {
        $rows = Db::q('SELECT n.*, (SELECT COUNT(*) FROM nav_items i WHERE i.navbar_id = n.id) AS n_items FROM navbars n WHERE n.site_id = ? ORDER BY n.id', [$this->ctx->siteId()]);
        return ['items' => array_map(fn ($r) => ['id' => (int) $r['id'], 'title' => $r['title'], 'status' => $r['status'], 'items' => (int) $r['n_items'], 'createdAt' => J::iso($r['created_at']), 'usedIn' => $this->usedIn('nav', (int) $r['id'])], $rows)];
    }

    public function navShow(string $id)
    {
        $s = $this->ctx->site;
        $n = Db::one('SELECT * FROM navbars WHERE id = ? AND site_id = ?', [$this->id($id), $s['id']]);
        if (!$n) throw ApiError::notFound('找不到這個導覽列');
        $items = Db::q('SELECT * FROM nav_items WHERE navbar_id = ? ORDER BY parent_id IS NOT NULL, sort, id', [$n['id']]);
        $refIds = array_values(array_unique(array_map(fn ($i) => (int) $i['ref_id'], array_filter($items, fn ($i) => $i['ref_id'] && in_array($i['type'], ['page', 'post'], true)))));
        $refs = [];
        if ($refIds) foreach (Db::q('SELECT id, kind, title, slug, url, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents WHERE id IN (' . Db::in($refIds) . ') AND site_id = ?', [...$refIds, $s['id']]) as $c) $refs[(int) $c['id']] = $c;
        $cats = [];
        foreach (Db::q("SELECT id, name, slug FROM terms WHERE site_id = ? AND taxonomy = 'post_category'", [$s['id']]) as $c) $cats[(int) $c['id']] = $c;
        $homeId = $s['settings']['web']['homePageId'] ?? null;
        $stLabel = ['draft' => '草稿', 'private' => '私密', 'pending' => '待審核', 'rejected' => '已退回', 'scheduled' => '尚未上架', 'expired' => '已下架'];
        $node = function (array $i) use (&$node, $items, $refs, $cats, $s, $homeId, $stLabel): array {
            $target = null;
            if (in_array($i['type'], ['page', 'post'], true)) {
                $c = $refs[(int) $i['ref_id']] ?? null;
                $st = $c ? Content::status($c) : 'deleted';
                // 前台會隱藏的原因：給管理者看
                $hidden = !$c ? '連到的內容已刪除' : ($st === 'trash' ? '連到的內容在回收桶' : (isset($stLabel[$st]) ? "連到的內容目前是「{$stLabel[$st]}」" : null));
                $target = ['id' => (int) $i['ref_id'], 'title' => $c['title'] ?? '（已刪除）', 'status' => $st, 'hidden' => $hidden, 'url' => $c ? Content::url($s['code'], $s['isMain'], $c, $homeId) : null];
            }
            if ($i['type'] === 'category') {
                $c = $cats[(int) $i['ref_id']] ?? null;
                $target = ['id' => (int) $i['ref_id'], 'title' => $c['name'] ?? '（已刪除）', 'hidden' => $c ? null : '連到的分類已刪除', 'url' => $c ? ($s['isMain'] ? '' : "/t/{$s['code']}") . '/news?category=' . $c['slug'] : null];
            }
            $children = array_values(array_filter($items, fn ($c) => (int) $c['parent_id'] === (int) $i['id']));
            return ['id' => (int) $i['id'], 'title' => $i['title'], 'type' => $i['type'], 'refId' => $i['ref_id'] === null ? null : (int) $i['ref_id'], 'url' => $i['url'], 'target' => $target, 'children' => array_map($node, $children)];
        };
        return [
            'id' => (int) $n['id'], 'title' => $n['title'], 'status' => $n['status'], 'brandMode' => $n['brand_mode'], 'brandText' => $n['brand_text'], 'brandMediaId' => $n['brand_media_id'] === null ? null : (int) $n['brand_media_id'],
            'items' => array_map($node, array_values(array_filter($items, fn ($i) => !$i['parent_id']))), 'usedIn' => $this->usedIn('nav', (int) $n['id']),
        ];
    }

    public function navStore()
    {
        $t = $this->in()['title'] ?? null;
        $title = mb_substr(Sanitizer::plain(is_string($t) ? $t : ''), 0, 80);
        if ($title === '') throw ApiError::bad('請輸入導覽列名稱', ['title' => '請輸入名稱']);
        $id = Db::insert('INSERT INTO navbars (sandbox_id, site_id, title, brand_text, created_at) VALUES (?, ?, ?, ?, ?)', [$this->ctx->sbx(), $this->ctx->siteId(), $title, mb_substr($this->ctx->site['name'], 0, 60), J::now()]);
        Audit::log('create', '新增導覽列', $title);
        return response()->json(['id' => $id, 'message' => '已建立導覽列'], 201);
    }

    /** 驗證選單樹（最多 3 層、每層最多 30 項） */
    private static function parseNodes(V $v, mixed $list, string $path, int $depth): array
    {
        if (!is_array($list) || !array_is_list($list)) { $v->fail($path, '格式不正確'); return []; }
        if (count($list) > 30) { $v->fail($path, '每一層最多 30 個項目'); return []; }
        if ($depth > 3) { $v->fail('_', '導覽列最多 3 層'); return []; }
        $out = [];
        foreach ($list as $i => $raw) {
            $p = "{$path}.{$i}";
            $n = V::of($raw);
            $title = $n->text('title', 80, '選單名稱', true, '請輸入選單名稱');
            $type = $n->enum('type', ['page', 'post', 'category', 'url', 'heading'], true);
            $refId = $n->id('refId');
            $url = $n->has('url') ? $n->text('url', 500, '網址') : null;
            if ($type === 'url' && !preg_match('/^(https?:\/\/\S+|\/\S*|#\S*|mailto:\S+|tel:[\d+\-()#\s]+)$/i', $url ?? '')) $n->fail('url', '網址要以 https://、/、#、mailto: 或 tel: 開頭');
            if (in_array($type, ['page', 'post', 'category'], true) && !$refId) $n->fail('refId', '請選擇要連到的目標');
            $v->merge($p, $n);
            $children = isset($raw['children']) && $raw['children'] !== null ? self::parseNodes($v, $raw['children'], "{$p}.children", $depth + 1) : [];
            $out[] = ['title' => $title, 'type' => $type, 'refId' => $refId, 'url' => $url, 'children' => $children];
        }
        return $out;
    }

    public function navUpdate(string $id)
    {
        $data = $this->in();
        $v = V::of($data);
        $title = $v->text('title', 80, '導覽列名稱', true, '請輸入導覽列名稱');
        $status = $v->enum('status', ['active', 'disabled'], true);
        $brandMode = $v->enum('brandMode', ['none', 'text', 'image'], true);
        $brandText = $v->text('brandText', 60, '品牌文字', false, null, '');
        $brandMediaId = $v->id('brandMediaId');
        $items = self::parseNodes($v, $data['items'] ?? null, 'items', 1);
        $v->done();
        $sid = $this->ctx->siteId();
        Db::tx(function () use ($id, $sid, $title, $status, $brandMode, $brandText, $brandMediaId, $items) {
            $n = Db::one('SELECT * FROM navbars WHERE id = ? AND site_id = ?', [$this->id($id), $sid]);
            if (!$n) throw ApiError::notFound();
            // 連結目標、品牌圖片都必須屬於這個站台（不能借用其他站台或其他訪客的資料）
            $all = [];
            $walk = function (array $ns) use (&$walk, &$all) { foreach ($ns as $x) { $all[] = $x; $walk($x['children']); } };
            $walk($items);
            $cids = array_values(array_unique(array_map(fn ($x) => $x['refId'], array_filter($all, fn ($x) => in_array($x['type'], ['page', 'post'], true)))));
            if ($cids && count(Db::q('SELECT id FROM contents WHERE id IN (' . Db::in($cids) . ') AND site_id = ?', [...$cids, $sid])) !== count($cids)) throw ApiError::bad('有選單項目連到的內容已被刪除，請重新選擇');
            $tids = array_values(array_unique(array_map(fn ($x) => $x['refId'], array_filter($all, fn ($x) => $x['type'] === 'category'))));
            if ($tids && count(Db::q('SELECT id FROM terms WHERE id IN (' . Db::in($tids) . ") AND site_id = ? AND taxonomy = 'post_category'", [...$tids, $sid])) !== count($tids)) throw ApiError::bad('有選單項目連到的分類已被刪除，請重新選擇');
            if ($brandMediaId && !Db::one('SELECT id FROM media WHERE id = ? AND site_id = ?', [$brandMediaId, $sid])) throw ApiError::bad('品牌圖片已被刪除，請重新選擇', ['brandMediaId' => '圖片不存在']);
            Db::exec('UPDATE navbars SET title = ?, status = ?, brand_mode = ?, brand_text = ?, brand_media_id = ? WHERE id = ?', [Sanitizer::plain($title), $status, $brandMode, Sanitizer::plain($brandText), $brandMediaId, $n['id']]);
            Db::exec('DELETE FROM nav_items WHERE navbar_id = ?', [$n['id']]);
            $insert = function (array $ns, ?int $parent) use (&$insert, $n) {
                foreach ($ns as $i => $x) {
                    $nid = Db::insert('INSERT INTO nav_items (navbar_id, parent_id, sort, title, type, ref_id, url) VALUES (?, ?, ?, ?, ?, ?, ?)', [$n['id'], $parent, $i + 1, Sanitizer::plain($x['title']), $x['type'], in_array($x['type'], ['url', 'heading'], true) ? null : $x['refId'], $x['type'] === 'url' ? $x['url'] : null]);
                    if ($x['children']) $insert($x['children'], $nid);
                }
            };
            $insert($items, null);
            Audit::log('update', '更新導覽列', $title);
        });
        return ['message' => '已儲存，前台導覽列已更新'];
    }

    public function navDestroy()
    {
        $data = $this->in();
        $ids = array_values(array_filter(array_map(fn ($x) => J::int($x), (array) ($data['ids'] ?? []))));
        $rows = $ids ? Db::q('SELECT * FROM navbars WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $this->ctx->siteId()]) : [];
        if (empty($data['force'])) foreach ($rows as $r) {
            $used = $this->usedIn('nav', (int) $r['id']);
            if ($used) throw ApiError::conflict("導覽列「{$r['title']}」正在 " . implode('、', $used) . ' 使用，刪除後那裡的選單會消失。確定要刪除嗎？', ['usedIn' => $used]);
        }
        if ($rows) {
            $rids = array_map(fn ($r) => (int) $r['id'], $rows);
            Db::exec('DELETE FROM navbars WHERE id IN (' . Db::in($rids) . ')', $rids);
            Audit::log('delete', '刪除導覽列', implode('、', array_column($rows, 'title')));
        }
        return ['message' => '已刪除 ' . count($rows) . ' 個導覽列'];
    }

    /* ------------------------------------------------------------ 橫幅、跑馬燈 */
    private function loadFeed(int $id): array
    {
        $f = Db::one('SELECT * FROM feeds WHERE id = ? AND site_id = ?', [$id, $this->ctx->siteId()]);
        if (!$f) throw ApiError::notFound();
        $this->must(self::feedPerm($f['type']));
        return $f;
    }

    public function feedIndex(Request $r)
    {
        $type = self::feedType($r->query('type'));
        $this->must(self::feedPerm($type));
        $rows = Db::q('SELECT f.*, (SELECT COUNT(*) FROM feed_items i WHERE i.feed_id = f.id) AS n_items FROM feeds f WHERE f.site_id = ? AND f.type = ? ORDER BY f.id DESC', [$this->ctx->siteId(), $type]);
        return ['items' => array_map(fn ($x) => ['id' => (int) $x['id'], 'title' => $x['title'], 'status' => $x['status'], 'items' => (int) $x['n_items'], 'createdAt' => J::iso($x['created_at']), 'usedIn' => $this->usedIn('feed', (int) $x['id'])], $rows)];
    }

    public function feedShow(string $id)
    {
        $f = $this->loadFeed($this->id($id));
        $items = Db::q('SELECT i.*, m.src, m.name AS media_name, m.id AS mid FROM feed_items i LEFT JOIN media m ON m.id = i.media_id WHERE i.feed_id = ? ORDER BY i.sort, i.id', [$f['id']]);
        return [
            'id' => (int) $f['id'], 'type' => $f['type'], 'title' => $f['title'], 'status' => $f['status'], 'usedIn' => $this->usedIn('feed', (int) $f['id']),
            'items' => array_map(fn ($i) => ['id' => (int) $i['id'], 'text' => $i['text'], 'preText' => $i['pre_text'], 'alt' => $i['alt'], 'linkType' => $i['link_type'], 'refId' => $i['ref_id'] === null ? null : (int) $i['ref_id'], 'url' => $i['url'], 'startAt' => J::ymd($i['start_at']), 'endAt' => J::ymd($i['end_at']),
                'media' => $i['mid'] ? ['id' => (int) $i['mid'], 'src' => MediaController::src(['id' => $i['mid'], 'src' => $i['src']]), 'name' => $i['media_name']] : null], $items),
        ];
    }

    public function feedStore()
    {
        $data = $this->in();
        $type = self::feedType($data['type'] ?? null);
        $this->must(self::feedPerm($type));
        $title = is_string($data['title'] ?? null) ? mb_substr(Sanitizer::plain($data['title']), 0, 80) : '';
        if ($title === '') throw ApiError::bad('請輸入' . self::FEED[$type] . '名稱', ['title' => '請輸入名稱']);
        $id = Db::insert('INSERT INTO feeds (sandbox_id, site_id, type, title, created_at) VALUES (?, ?, ?, ?, ?)', [$this->ctx->sbx(), $this->ctx->siteId(), $type, $title, J::now()]);
        Audit::log('create', '新增' . self::FEED[$type], $title);
        return response()->json(['id' => $id, 'message' => '已建立' . self::FEED[$type]], 201);
    }

    public function feedUpdate(string $id)
    {
        $f = $this->loadFeed($this->id($id));
        $data = $this->in();
        $v = V::of($data);
        $title = $v->text('title', 80, '名稱', true, '請輸入名稱');
        $status = $v->enum('status', ['active', 'disabled'], true);
        $list = $data['items'] ?? null;
        $items = [];
        if (!is_array($list) || !array_is_list($list)) $v->fail('items', '格式不正確');
        elseif (count($list) > 20) $v->fail('items', '最多 20 個項目');
        else foreach ($list as $i => $raw) {
            $n = V::of($raw);
            $it = [
                'text' => $n->text('text', 300, '文字', false, null, ''), 'preText' => $n->text('preText', 120, '標題', false, null, ''), 'alt' => $n->text('alt', 200, '替代文字', false, null, ''),
                'mediaId' => $n->id('mediaId'), 'linkType' => $n->enum('linkType', ['none', 'url', 'page', 'post'], true), 'refId' => $n->id('refId'),
                'url' => $n->has('url') ? $n->text('url', 500, '網址') : null, 'startAt' => $n->date('startAt'), 'endAt' => $n->date('endAt'),
            ];
            if ($it['linkType'] === 'url' && !preg_match('/^(https?:\/\/\S+|\/\S*)$/i', $it['url'] ?? '')) $n->fail('url', '網址要以 https:// 或 / 開頭');
            if (in_array($it['linkType'], ['page', 'post'], true) && !$it['refId']) $n->fail('refId', '請選擇要連到的頁面或文章');
            if ($it['startAt'] && $it['endAt'] && $it['startAt'] > $it['endAt']) $n->fail('endAt', '結束日期不能早於開始日期');
            $v->merge("items.{$i}", $n);
            $items[] = $it;
        }
        $v->done();
        // 每個項目的必填欄位：錯誤標在該項目的欄位上（items.2.mediaId）
        $errors = [];
        foreach ($items as $i => $it) {
            $no = $i + 1;
            if ($f['type'] === 'banner' && !$it['mediaId']) $errors["items.{$i}.mediaId"] = "第 {$no} 張：請選擇圖片";
            if ($f['type'] === 'banner' && $it['mediaId'] && $it['alt'] === '') $errors["items.{$i}.alt"] = "第 {$no} 張：請填寫替代文字（無障礙需要）";
            if ($f['type'] === 'marquee' && $it['text'] === '') $errors["items.{$i}.text"] = "第 {$no} 則：請輸入跑馬燈文字";
        }
        if ($errors) throw ApiError::bad(implode('；', $errors), $errors);
        // 圖片與連結目標必須屬於這個站台
        $sid = $this->ctx->siteId();
        $mids = array_values(array_unique(array_filter(array_column($items, 'mediaId'))));
        if ($mids && count(Db::q('SELECT id FROM media WHERE id IN (' . Db::in($mids) . ') AND site_id = ?', [...$mids, $sid])) !== count($mids)) throw ApiError::bad('有圖片已被刪除，請重新選擇');
        $rids = array_values(array_unique(array_map(fn ($it) => $it['refId'], array_filter($items, fn ($it) => in_array($it['linkType'], ['page', 'post'], true)))));
        if ($rids && count(Db::q('SELECT id FROM contents WHERE id IN (' . Db::in($rids) . ') AND site_id = ?', [...$rids, $sid])) !== count($rids)) throw ApiError::bad('有項目連到的內容已被刪除，請重新選擇');
        $changed = Db::tx(function () use ($f, $items, $title, $status) {
            $cols = 'SELECT sort, media_id, text, pre_text, alt, link_type, ref_id, url, start_at, end_at FROM feed_items WHERE feed_id = ? ORDER BY sort';
            $before = J::enc(Db::q($cols, [$f['id']]));
            Db::exec('DELETE FROM feed_items WHERE feed_id = ?', [$f['id']]);
            foreach ($items as $i => $it) {
                Db::exec('INSERT INTO feed_items (feed_id, sort, media_id, text, pre_text, alt, link_type, ref_id, url, start_at, end_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                    $f['id'], $i + 1, $it['mediaId'], Sanitizer::plain($it['text']), Sanitizer::plain($it['preText']), Sanitizer::plain($it['alt']), $it['linkType'],
                    in_array($it['linkType'], ['page', 'post'], true) ? $it['refId'] : null, $it['linkType'] === 'url' ? $it['url'] : null, $it['startAt'], $it['endAt']]);
            }
            $title = Sanitizer::plain($title);
            Db::exec('UPDATE feeds SET title = ?, status = ? WHERE id = ?', [$title, $status, $f['id']]);
            $after = J::enc(Db::q($cols, [$f['id']]));
            // 沒有變動就不寫操作記錄
            $diff = $before !== $after || $f['title'] !== $title || $f['status'] !== $status;
            if ($diff) Audit::log('update', '更新' . self::FEED[$f['type']], $title);
            return $diff;
        });
        return ['message' => $changed ? '已儲存，前台已更新' : '沒有變更'];
    }

    public function feedDestroy()
    {
        $data = $this->in();
        $ids = array_values(array_filter(array_map(fn ($x) => J::int($x), (array) ($data['ids'] ?? []))));
        $rows = $ids ? Db::q('SELECT * FROM feeds WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $this->ctx->siteId()]) : [];
        $ok = array_values(array_filter($rows, fn ($r) => $this->ctx->has(self::feedPerm($r['type']))));
        if (empty($data['force'])) foreach ($ok as $r) {
            $used = $this->usedIn('feed', (int) $r['id']);
            if ($used) throw ApiError::conflict("「{$r['title']}」正在 " . implode('、', $used) . ' 使用，刪除後那裡會變成空白。確定要刪除嗎？', ['usedIn' => $used]);
        }
        if ($ok) {
            $oids = array_map(fn ($r) => (int) $r['id'], $ok);
            Db::exec('DELETE FROM feeds WHERE id IN (' . Db::in($oids) . ')', $oids);
            Audit::log('delete', '刪除' . self::FEED[$ok[0]['type']], implode('、', array_column($ok, 'title')));
        }
        return ['message' => '已刪除 ' . count($ok) . ' 筆'];
    }
}

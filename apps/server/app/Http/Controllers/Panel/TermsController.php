<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/**
 * 文章分類、文章標籤、媒體分類。
 * 「未分類」與「最新消息」不能刪除、代稱不能改（文章沒選分類時要歸到未分類；其他站台最新消息靠代稱彙整）
 */
class TermsController extends Controller
{
    private const TAX = ['post_category' => '文章分類', 'post_tag' => '文章標籤', 'media_category' => '媒體分類'];
    private const LOCK = [1 => '「最新消息」是首頁與子站台最新消息彙整使用的分類，不能刪除，代稱也不能修改', 2 => '「未分類」是沒選分類時自動歸入的分類，不能刪除，代稱也不能修改'];

    private static function tax(mixed $v): string { return in_array($v, ['post_tag', 'media_category'], true) ? $v : 'post_category'; }

    public function index(Request $r)
    {
        $tax = self::tax($r->query('taxonomy'));
        // 寫文章、選媒體時也要讀分類清單
        if (!$this->ctx->has('term.manage') && !$this->ctx->has($tax === 'media_category' ? 'media.view' : 'post.edit')) throw ApiError::forbidden();
        $kw = J::str($r->query('q'), 60);
        $count = match ($tax) {
            'media_category' => 'SELECT COUNT(*) FROM media m WHERE m.category_id = t.id',
            'post_tag' => 'SELECT COUNT(*) FROM content_tags ct JOIN contents c ON c.id = ct.content_id WHERE ct.term_id = t.id AND c.deleted_at IS NULL',
            default => 'SELECT COUNT(*) FROM contents c WHERE c.category_id = t.id AND c.deleted_at IS NULL',
        };
        $rows = Db::q("SELECT t.*, ({$count}) AS n FROM terms t WHERE t.site_id = ? AND t.taxonomy = ?" . ($kw !== '' ? ' AND (t.name LIKE ? OR t.slug LIKE ?)' : '') . ' ORDER BY t.locked = 2 DESC, t.name', array_merge([$this->ctx->siteId(), $tax], $kw !== '' ? [J::like($kw), J::like($kw)] : []));
        return ['items' => array_map(fn ($x) => ['id' => (int) $x['id'], 'name' => $x['name'], 'slug' => $x['slug'], 'description' => $x['description'], 'count' => (int) $x['n'], 'locked' => (int) $x['locked'], 'lockReason' => self::LOCK[(int) $x['locked']] ?? null], $rows), 'label' => self::TAX[$tax]];
    }

    private function input(): array
    {
        $v = V::of($this->in());
        $name = $v->text('name', 60, '名稱', true, '請輸入名稱');
        $slug = $v->text('slug', 80, '代稱');
        $desc = $v->text('description', 200, '內容說明');
        $v->done();
        return [$name, $slug, $desc];
    }

    private function uniqueSlug(string $tax, string $slug, int $self = 0): void
    {
        if (Db::one('SELECT id FROM terms WHERE site_id = ? AND taxonomy = ? AND slug = ? AND id <> ?', [$this->ctx->siteId(), $tax, $slug, $self])) throw ApiError::conflict("代稱「{$slug}」已經有人用了", ['slug' => '代稱重複']);
    }

    public function store()
    {
        $tax = self::tax($this->in()['taxonomy'] ?? null);
        [$name, $slugIn, $desc] = $this->input();
        $name = Sanitizer::plain($name);
        $slug = Shared::toSlug($slugIn ?: $name);
        if ($slug === '') throw ApiError::bad('代稱只能使用文字、數字與連字號', ['slug' => '格式不正確']);
        if (Db::one('SELECT id FROM terms WHERE site_id = ? AND taxonomy = ? AND name = ?', [$this->ctx->siteId(), $tax, $name])) throw ApiError::conflict("已經有名為「{$name}」的" . self::TAX[$tax], ['name' => '名稱重複']);
        $this->uniqueSlug($tax, $slug);
        $id = Db::insert('INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description) VALUES (?, ?, ?, ?, ?, ?)', [$this->ctx->sbx(), $this->ctx->siteId(), $tax, $name, $slug, Sanitizer::plain($desc ?? '')]);
        Audit::log('create', '新增' . self::TAX[$tax], $name);
        return response()->json(['id' => $id, 'message' => '已新增' . self::TAX[$tax] . "「{$name}」"], 201);
    }

    public function update(string $id)
    {
        $t = Db::one('SELECT * FROM terms WHERE id = ? AND site_id = ?', [$this->id($id), $this->ctx->siteId()]);
        if (!$t) throw ApiError::notFound();
        [$name, $slugIn, $desc] = $this->input();
        $name = Sanitizer::plain($name);
        $slug = $t['slug'];
        if ($slugIn !== null && Shared::toSlug($slugIn) !== $slug) {
            if ($t['locked']) throw ApiError::bad(self::LOCK[(int) $t['locked']], ['slug' => '這個分類的代稱不能修改']);
            $slug = Shared::toSlug($slugIn ?: $name);
            if ($slug === '') throw ApiError::bad('代稱只能使用文字、數字與連字號', ['slug' => '格式不正確']);
            $this->uniqueSlug($t['taxonomy'], $slug, (int) $t['id']);
        }
        Db::exec('UPDATE terms SET name = ?, slug = ?, description = ? WHERE id = ?', [$name, $slug, Sanitizer::plain($desc ?? ''), $t['id']]);
        Audit::log('update', '更新' . self::TAX[$t['taxonomy']], $name, $t['name'] !== $name ? ['name' => ['from' => $t['name'], 'to' => $name]] : null);
        return ['message' => '已儲存'];
    }

    /** 刪除：分類下的文章改歸「未分類」；媒體改成沒有分類；標籤直接移除 */
    public function destroy()
    {
        $ids = array_slice(array_values(array_filter(array_map(fn ($x) => J::int($x), (array) ($this->in()['ids'] ?? [])))), 0, 200);
        if (!$ids) throw ApiError::bad('請先勾選項目');
        return Db::tx(function () use ($ids) {
            $sid = $this->ctx->siteId();
            $rows = Db::q('SELECT * FROM terms WHERE id IN (' . Db::in($ids) . ') AND site_id = ?', [...$ids, $sid]);
            $skipped = array_values(array_map(fn ($r) => ['id' => (int) $r['id'], 'title' => $r['name'], 'reason' => self::LOCK[(int) $r['locked']]], array_filter($rows, fn ($r) => $r['locked'])));
            $del = array_values(array_filter($rows, fn ($r) => !$r['locked']));
            if ($del) {
                $dids = array_map(fn ($r) => (int) $r['id'], $del);
                $in = Db::in($dids);
                // 同一次只處理同一種分類（畫面上一次只會顯示一種）
                $tax = $del[0]['taxonomy'];
                if ($tax === 'post_category') Db::exec("UPDATE contents SET category_id = ? WHERE category_id IN ({$in}) AND site_id = ?", [\App\Services\Content::uncategorizedId($sid), ...$dids, $sid]);
                if ($tax === 'media_category') Db::exec("UPDATE media SET category_id = NULL WHERE category_id IN ({$in}) AND site_id = ?", [...$dids, $sid]);
                Db::exec("DELETE FROM terms WHERE id IN ({$in})", $dids);
                Audit::log('delete', '刪除' . self::TAX[$tax], implode('、', array_column($del, 'name')));
            }
            $message = $del ? '已刪除 ' . count($del) . ' 筆' : '沒有刪除任何項目';
            if (!$del && count($skipped) === 1) $message = $skipped[0]['reason'];
            elseif ($skipped) $message .= '，略過 ' . count($skipped) . ' 筆（' . implode('、', array_column($skipped, 'title')) . ' 不能刪除）';
            return ['message' => $message, 'skipped' => $skipped];
        });
    }
}

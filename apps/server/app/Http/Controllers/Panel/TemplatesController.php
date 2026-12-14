<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\Revisions;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\V;
use Illuminate\Http\Request;

/** 頁面模板、文章模板、版面配置（頁首、頁尾）；四種都有修訂版本 */
class TemplatesController extends Controller
{
    private const LABEL = ['page' => '頁面模板', 'post' => '文章模板', 'header' => '頁首', 'footer' => '頁尾'];

    private static function perm(string $t): string { return $t === 'page' ? 'page.template' : ($t === 'post' ? 'post.template' : 'theme.edit'); }
    private static function type(mixed $v): string { return in_array($v, ['page', 'post', 'header', 'footer'], true) ? $v : 'page'; }
    private static function global(array $t): bool { return $t['type'] === 'header' || $t['type'] === 'footer'; }
    private function keep(): int { return (int) ($this->ctx->site['settings']['web']['revisions']['page'] ?? 20); }

    private function load(int $id, bool $write = false): array
    {
        $t = Db::one('SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id WHERE t.id = ? AND t.site_id = ?', [$id, $this->ctx->siteId()]);
        if (!$t) throw ApiError::notFound('找不到這個模板');
        if (!$this->ctx->has(self::perm($t['type']))) throw ApiError::forbidden();
        // 模板只有建立者能編輯，除非有「管理他人內容」權限；頁首頁尾是全站共用，不限建立者
        if ($write && !self::global($t) && (int) $t['author_id'] !== $this->ctx->uid() && !$this->ctx->has('content.others')) throw ApiError::forbidden('只能修改自己建立的模板');
        return $t;
    }

    private function canEdit(array $t): bool { return self::global($t) || (int) $t['author_id'] === $this->ctx->uid() || $this->ctx->has('content.others'); }

    private static function item(array $t): array
    {
        return [
            'id' => (int) $t['id'], 'type' => $t['type'], 'name' => $t['name'], 'description' => $t['description'], 'status' => $t['status'],
            'author' => $t['author_id'] && !($t['author_name'] ?? null) ? '已刪除的使用者' : ($t['author_name'] ?? ''), 'authorId' => $t['author_id'] === null ? null : (int) $t['author_id'],
            'updatedAt' => J::iso($t['updated_at']), 'createdAt' => J::iso($t['created_at']),
        ];
    }

    public function index(Request $r)
    {
        $type = self::type($r->query('type'));
        // 新增頁面或文章時要能選模板，所以有編輯權限也可以讀啟用中的模板
        $pick = $r->query('active') === '1' && $this->ctx->has($type === 'page' ? 'page.edit' : 'post.edit');
        if (!$this->ctx->has(self::perm($type)) && !$pick) throw ApiError::forbidden();
        $kw = J::str($r->query('q'), 60);
        $rows = Db::q('SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id WHERE t.site_id = ? AND t.type = ?'
            . ($pick ? " AND t.status = 'active'" : '') . ($kw !== '' ? ' AND t.name LIKE ?' : '') . ' ORDER BY ' . (in_array($type, ['header', 'footer'], true) ? 't.id' : 't.name'),
            array_merge([$this->ctx->siteId(), $type], $kw !== '' ? [J::like($kw)] : []));
        return ['items' => array_map(fn ($t) => self::item($t), $rows)];
    }

    /** 版面配置：頁首與頁尾各一份，沒有就建立空白的 */
    public function layout()
    {
        $this->must('theme.edit');
        $out = [];
        foreach (['header', 'footer'] as $type) {
            $t = Db::one('SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id WHERE t.site_id = ? AND t.type = ? ORDER BY t.id LIMIT 1', [$this->ctx->siteId(), $type]);
            if (!$t) {
                $id = Db::insert("INSERT INTO templates (sandbox_id, site_id, type, name, status, body, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)", [$this->ctx->sbx(), $this->ctx->siteId(), $type, self::LABEL[$type], J::enc(['html' => '', 'css' => '']), J::now(), J::now()]);
                $t = Db::one('SELECT * FROM templates WHERE id = ?', [$id]);
            }
            $out[$type] = self::item($t) + ['revisionCount' => count(Revisions::list($this->ctx->sbx(), 'template', (int) $t['id']))];
        }
        return $out;
    }

    public function show(string $id)
    {
        $t = $this->load($this->id($id));
        return self::item($t) + ['body' => J::arr($t['body'], ['html' => '', 'css' => '']), 'options' => J::obj($t['options'], (object) []), 'revisionCount' => count(Revisions::list($this->ctx->sbx(), 'template', (int) $t['id'])), 'canEdit' => $this->canEdit($t)];
    }

    public function store()
    {
        $v = V::of($this->in());
        $type = $v->enum('type', ['page', 'post'], true);
        $name = $v->text('name', 120, '模板名稱', true, '請輸入模板名稱');
        $desc = $v->text('description', 300, '說明');
        $from = $v->id('fromContentId');
        $v->done();
        $this->must(self::perm($type));
        $b = ['html' => '', 'css' => ''];
        // 「另存為模板」：從現有頁面或文章建立
        if ($from) {
            $c = Db::one('SELECT body, kind FROM contents WHERE id = ? AND site_id = ?', [$from, $this->ctx->siteId()]);
            if (!$c) throw ApiError::bad('找不到來源內容');
            $b = J::arr($c['body'], $b);
        }
        $b = Sanitizer::body($b);
        $name = Sanitizer::plain($name);
        $id = Db::insert("INSERT INTO templates (sandbox_id, site_id, type, name, description, status, author_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'disabled', ?, ?, ?, ?)", [$this->ctx->sbx(), $this->ctx->siteId(), $type, $name, Sanitizer::plain($desc ?? ''), $this->ctx->uid(), J::enc($b), J::now(), J::now()]);
        Revisions::save('template', $id, $name, $b, '建立', $this->keep());
        Audit::log('create', '新增' . self::LABEL[$type], $name);
        return response()->json(['id' => $id, 'message' => '已建立' . self::LABEL[$type] . '（停用中，確認內容後再啟用）'], 201);
    }

    private static function parseSave(array $data): array
    {
        $v = V::of($data);
        $o = [];
        if ($v->has('name')) $o['name'] = $v->text('name', 120, '名稱', true, '請輸入名稱');
        if ($v->has('description')) $o['description'] = $v->text('description', 300, '說明');
        if ($v->has('body')) $o['body'] = $v->body('body');
        if ($v->has('options')) { $s = $v->obj('options'); $o['options'] = $s ? (array) $data['options'] : []; }
        if ($v->has('note')) $o['note'] = $v->str('note', 120);
        if ($v->present('baseUpdatedAt')) $o['baseUpdatedAt'] = is_string($v->raw('baseUpdatedAt')) ? $v->raw('baseUpdatedAt') : null;
        if ($v->has('force')) $o['force'] = $v->bool('force');
        $v->done();
        return $o;
    }

    private function saveTemplate(array $t, array $in, ?string $note = null): bool
    {
        if (!empty($in['baseUpdatedAt']) && empty($in['force']) && $in['baseUpdatedAt'] !== J::iso($t['updated_at'])) throw new ApiError(409, '這個模板在你開啟後已被其他人修改，要覆蓋對方的修改嗎？', 'EDIT_CONFLICT');
        $before = J::arr($t['body'], ['html' => '', 'css' => '']);
        $next = !empty($in['body']) ? Sanitizer::body($in['body']) : $before;
        $name = !empty($in['name']) ? Sanitizer::plain($in['name']) : $t['name'];
        $options = (object) array_merge(J::arr($t['options']), $in['options'] ?? []);
        Db::exec('UPDATE templates SET name = ?, description = ?, body = ?, options = ?, updated_at = ? WHERE id = ?', [
            $name, array_key_exists('description', $in) ? Sanitizer::plain((string) $in['description']) : $t['description'], J::enc($next), J::enc($options), J::now(), $t['id']]);
        $saved = Revisions::save('template', (int) $t['id'], $name, $next, $note ?? $in['note'] ?? '', $this->keep());
        if (!Sanitizer::same($before, $next) || $name !== $t['name']) Audit::log('update', '更新' . self::LABEL[$t['type']], $name);
        return $saved;
    }

    public function update(string $id)
    {
        $in = self::parseSave($this->in());
        return Db::tx(function () use ($id, $in) {
            $t = $this->load($this->id($id), true);
            $this->saveTemplate($t, $in);
            $fresh = Db::one('SELECT updated_at FROM templates WHERE id = ?', [$t['id']]);
            $pages = self::global($t) ? (int) Db::val("SELECT COUNT(*) FROM contents WHERE site_id = ? AND visibility <> 'draft' AND deleted_at IS NULL", [$this->ctx->siteId()]) : 0;
            return ['message' => self::global($t) ? "已儲存，全站 {$pages} 個頁面與文章的" . self::LABEL[$t['type']] . '已更新' : '已儲存', 'updatedAt' => J::iso($fresh['updated_at'])];
        });
    }

    /** 可以操作的頁面／文章模板（自己建立的，或有管理他人內容權限） */
    private function editable(array $ids): array
    {
        $ids = array_values(array_filter(array_map(fn ($x) => J::int($x), $ids)));
        $rows = $ids ? Db::q('SELECT * FROM templates WHERE id IN (' . Db::in($ids) . ") AND site_id = ? AND type IN ('page','post')", [...$ids, $this->ctx->siteId()]) : [];
        $ok = array_values(array_filter($rows, fn ($t) => $this->ctx->has(self::perm($t['type'])) && ((int) $t['author_id'] === $this->ctx->uid() || $this->ctx->has('content.others'))));
        return [$rows, $ok];
    }

    public function status()
    {
        $data = $this->in();
        $status = ($data['status'] ?? null) === 'active' ? 'active' : 'disabled';
        [$rows, $ok] = $this->editable((array) ($data['ids'] ?? []));
        if ($ok) {
            $ids = array_map(fn ($t) => (int) $t['id'], $ok);
            Db::exec('UPDATE templates SET status = ? WHERE id IN (' . Db::in($ids) . ')', [$status, ...$ids]);
            Audit::log('update', $status === 'active' ? '啟用模板' : '停用模板', implode('、', array_column($ok, 'name')));
        }
        return ['message' => '已' . ($status === 'active' ? '啟用' : '停用') . ' ' . count($ok) . ' 個模板' . (count($rows) > count($ok) ? '，略過 ' . (count($rows) - count($ok)) . ' 個不是你建立的模板' : '')];
    }

    public function duplicate(string $id)
    {
        $t = $this->load($this->id($id));
        if (self::global($t)) throw ApiError::bad('頁首頁尾不能複製');
        $name = mb_substr("{$t['name']}（複本）", 0, 120);
        $nid = Db::insert("INSERT INTO templates (sandbox_id, site_id, type, name, description, status, author_id, body, options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'disabled', ?, ?, ?, ?, ?)", [$this->ctx->sbx(), $this->ctx->siteId(), $t['type'], $name, $t['description'], $this->ctx->uid(), $t['body'], $t['options'], J::now(), J::now()]);
        Revisions::save('template', $nid, $name, J::arr($t['body'], ['html' => '', 'css' => '']), '複製', $this->keep());
        Audit::log('create', '複製' . self::LABEL[$t['type']], $name);
        return response()->json(['id' => $nid, 'message' => '已複製（停用中）'], 201);
    }

    /** 刪除模板：修訂版本一併刪除 */
    public function destroy()
    {
        [$rows, $ok] = $this->editable((array) ($this->in()['ids'] ?? []));
        if ($ok) {
            Db::tx(function () use ($ok) {
                $ids = array_map(fn ($t) => (int) $t['id'], $ok);
                Db::exec('DELETE FROM templates WHERE id IN (' . Db::in($ids) . ')', $ids);
                Revisions::delete($this->ctx->sbx(), 'template', $ids);
                Audit::log('delete', '刪除模板', implode('、', array_column($ok, 'name')));
            });
        }
        return ['message' => '已刪除 ' . count($ok) . ' 個模板' . (count($rows) > count($ok) ? '，略過 ' . (count($rows) - count($ok)) . ' 個不是你建立的模板' : '')];
    }

    /* ------------------------------------------------------------ 修訂版本 */
    public function revisions(string $id)
    {
        $t = $this->load($this->id($id));
        $sbx = $this->ctx->sbx();
        $items = Revisions::list($sbx, 'template', (int) $t['id']);
        $cur = J::arr($t['body'], ['html' => '', 'css' => '']);
        $currentId = null;
        foreach ($items as $x) { $full = Revisions::get($sbx, 'template', (int) $t['id'], $x['id']); if ($full && Sanitizer::same($full['body'], $cur)) { $currentId = $x['id']; break; } }
        return ['title' => $t['name'], 'type' => $t['type'], 'items' => $items, 'currentId' => $currentId, 'keep' => $this->keep(), 'canRestore' => $this->canEdit($t)];
    }

    public function revision(string $id, string $rid)
    {
        $t = $this->load($this->id($id));
        $v = Revisions::get($this->ctx->sbx(), 'template', (int) $t['id'], $this->id($rid));
        if (!$v) throw ApiError::notFound('找不到這個版本');
        return $v;
    }

    public function restore(string $id, string $rid)
    {
        return Db::tx(function () use ($id, $rid) {
            $t = $this->load($this->id($id), true);
            $sbx = $this->ctx->sbx();
            $v = Revisions::get($sbx, 'template', (int) $t['id'], $this->id($rid));
            if (!$v) throw ApiError::notFound('找不到這個版本');
            $no = null;
            foreach (Revisions::list($sbx, 'template', (int) $t['id']) as $x) if ($x['id'] === $v['id']) $no = $x['no'];
            $this->saveTemplate($t, ['body' => $v['body']], "還原自第 {$no} 版");
            Audit::log('restore', '還原修訂版本', "{$t['name']}（第 {$no} 版）");
            return ['message' => self::global($t) ? '已還原，全站' . self::LABEL[$t['type']] . '已更新' : ($t['status'] === 'active' ? '已還原，之後用這個模板建立的內容會套用還原後的版本' : '已還原（模板停用中）')];
        });
    }
}

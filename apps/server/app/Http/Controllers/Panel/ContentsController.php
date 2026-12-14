<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\Content;
use App\Services\Revisions;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use App\Support\V;
use Illuminate\Http\Request;

/** 頁面、文章、外部連結：列表、新增、存檔、送審與審核、回收桶、修訂版本 */
class ContentsController extends Controller
{
    private const LABEL = ['page' => '頁面', 'post' => '文章', 'link' => '外部連結'];

    private static function p(string $action, string $kind): string { return ($kind === 'page' ? 'page.' : 'post.') . $action; }
    private static function kinds(string $k): array { return $k === 'page' ? ['page'] : ['post', 'link']; }
    private function siteInfo(): array { $s = $this->ctx->site; return ['code' => $s['code'], 'isMain' => $s['isMain'], 'homeId' => $s['settings']['web']['homePageId'] ?? null]; }
    private function homeId(): ?int { $h = $this->ctx->site['settings']['web']['homePageId'] ?? null; return $h === null ? null : (int) $h; }
    private function keep(string $kind): int { return (int) ($this->ctx->site['settings']['web']['revisions'][$kind === 'page' ? 'page' : 'post'] ?? 20); }

    /** 回收桶超過 30 天的自動永久刪除（列表時順便清，不必排程） */
    private function purgeTrash(): void
    {
        $old = array_column(Db::q('SELECT id FROM contents WHERE site_id = ? AND deleted_at < ?', [$this->ctx->siteId(), J::now(-Shared::c('trashDays') * 86400)]), 'id');
        if (!$old) return;
        Db::exec('DELETE FROM contents WHERE id IN (' . Db::in($old) . ')', $old);
        Db::exec("DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN (" . Db::in($old) . ')', [$this->ctx->sbx(), ...$old]);
    }

    /* ------------------------------------------------------------ 列表 */
    public function index(Request $r)
    {
        $kind = $r->query('kind') === 'page' ? 'page' : 'post';
        $this->must(self::p('view', $kind));
        $this->purgeTrash();
        [$page, $per, $offset] = J::paging($r->query());
        $kinds = self::kinds($kind);
        $where = ['c.site_id = ?', 'c.kind IN (' . Db::in($kinds) . ')'];
        $params = [$this->ctx->siteId(), ...$kinds];
        // 沒有「管理他人內容」權限：只看得到自己的
        $mineOnly = !$this->ctx->has('content.others') || $r->query('mine') === '1';
        if ($mineOnly) { $where[] = 'c.author_id = ?'; $params[] = $this->ctx->uid(); }
        $kw = J::str($r->query('q'), 60);
        if ($kw !== '') { $where[] = '(c.title LIKE ? OR c.slug LIKE ?)'; $params[] = J::like($kw); $params[] = J::like($kw); }
        foreach (['category' => 'c.category_id = ?', 'tag' => 'c.id IN (SELECT content_id FROM content_tags WHERE term_id = ?)', 'author' => 'c.author_id = ?'] as $k => $sql) {
            if ($n = J::int($r->query($k))) { $where[] = $sql; $params[] = $n; }
        }
        $all = Db::q('SELECT c.id, c.visibility, c.review_status, c.reject_reason, c.published_at, c.show_from, c.show_to, c.deleted_at FROM contents c WHERE ' . implode(' AND ', $where), $params);
        $counts = ['all' => 0];
        foreach ($all as $row) { $s = Content::status($row); $counts[$s] = ($counts[$s] ?? 0) + 1; if ($s !== 'trash') $counts['all']++; }
        $status = J::str($r->query('status'), 20) ?: 'all';
        $ids = array_values(array_map(fn ($x) => (int) $x['id'], array_filter($all, fn ($x) => $status === 'all' ? !$x['deleted_at'] : Content::status($x) === $status)));
        $sorts = ['date' => 'COALESCE(c.published_at, c.created_at)', 'updated' => 'c.updated_at', 'title' => 'c.title', 'views' => 'c.views'];
        $sort = $sorts[J::str($r->query('sort'), 10)] ?? $sorts['date'];
        $dir = $r->query('dir') === 'asc' ? 'ASC' : 'DESC';
        $rows = $ids ? Db::q(Content::LIST_SELECT . ' WHERE c.id IN (' . Db::in($ids) . ") ORDER BY {$sort} {$dir}, c.id DESC LIMIT {$per} OFFSET {$offset}", $ids) : [];
        return ['items' => array_map(fn ($x) => Content::listItem($x, $this->siteInfo()), $rows), 'total' => count($ids), 'page' => $page, 'per' => $per, 'counts' => $counts, 'mineOnly' => $mineOnly];
    }

    /** 導覽列、站內連結選擇器：最新 50 筆，其餘用關鍵字搜尋 */
    public function lookup(Request $r)
    {
        $kind = $r->query('kind') === 'page' ? 'page' : 'post';
        if (!$this->ctx->has('nav.manage') && !$this->ctx->has(self::p('edit', $kind))) throw ApiError::forbidden();
        $kw = J::str($r->query('q'), 60);
        $cols = 'id, kind, title, slug, url, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at';
        $rows = Db::q("SELECT {$cols} FROM contents WHERE site_id = ? AND kind = ? AND deleted_at IS NULL" . ($kw !== '' ? ' AND title LIKE ?' : '') . ' ORDER BY COALESCE(published_at, created_at) DESC LIMIT 50', array_merge([$this->ctx->siteId(), $kind], $kw !== '' ? [J::like($kw)] : []));
        $include = J::int($r->query('include'));
        if ($include && !in_array($include, array_map(fn ($x) => (int) $x['id'], $rows), true)) array_unshift($rows, ...Db::q("SELECT {$cols} FROM contents WHERE id = ? AND site_id = ?", [$include, $this->ctx->siteId()]));
        $s = $this->siteInfo();
        return ['items' => array_map(fn ($x) => ['id' => (int) $x['id'], 'title' => $x['title'], 'status' => Content::status($x), 'url' => Content::url($s['code'], $s['isMain'], $x, $s['homeId'])], $rows)];
    }

    /* ------------------------------------------------------------ 單筆 */
    private function detail(array $r): array
    {
        $ctx = $this->ctx;
        $draft = J::arr($r['pending_body']) ?: null;
        $tagIds = Content::tagIds((int) $r['id']);
        $author = Db::val('SELECT name FROM users WHERE id = ?', [$r['author_id'] ?? 0]);
        $reviewer = $r['review_by'] ? Db::val('SELECT name FROM users WHERE id = ?', [$r['review_by']]) : null;
        $live = ['title' => $r['title'], 'body' => Content::body($r) ?? ['html' => '', 'css' => ''], 'excerpt' => $r['excerpt'], 'categoryId' => $r['category_id'] === null ? null : (int) $r['category_id'], 'tagIds' => $tagIds, 'featuredMediaId' => $r['featured_media_id'] === null ? null : (int) $r['featured_media_id']];
        $kind = $r['kind'];
        $s = $this->siteInfo();
        $mine = (int) $r['author_id'] === $ctx->uid();
        return array_merge(Content::listItem(array_merge($r, ['author_name' => $author, 'pending_body' => (bool) $draft, 'category_name' => null, 'featured_src' => null]), $s), [
            'slug' => $r['slug'], 'url' => $kind === 'link' ? $r['url'] : Content::url($s['code'], $s['isMain'], $r, $s['homeId']),
            // 編輯器載入的是「工作稿」：有修改稿就載修改稿
            'working' => $draft ?? $live, 'live' => $draft ? $live : null,
            'seo' => J::obj($r['seo'], (object) []), 'options' => J::obj($r['options'], (object) []), 'showFrom' => J::ymd($r['show_from']), 'showTo' => J::ymd($r['show_to']), 'hasPassword' => (bool) $r['password'],
            'review' => ['status' => $r['review_status'], 'target' => $r['review_target'], 'by' => $reviewer, 'byMe' => (int) $r['review_by'] === $ctx->uid(), 'at' => J::iso($r['review_at']), 'rejectReason' => $r['reject_reason']],
            'can' => [
                'edit' => $ctx->has(self::p('edit', $kind)) && ($mine || $ctx->has('content.others')),
                'publish' => $ctx->has(self::p('publish', $kind)),
                // 不能審核自己送出的送審
                'review' => $kind !== 'page' && $ctx->has('post.review') && $r['review_status'] === 'pending' && (int) $r['review_by'] !== $ctx->uid(),
                'trash' => $ctx->has(self::p('trash', $kind)),
                'html' => $ctx->has('html.custom'),
            ],
            'navUsage' => $kind === 'link' ? [] : Content::navUsage($ctx->siteId(), $kind, [(int) $r['id']]),
            'revisionCount' => (int) Db::val("SELECT COUNT(*) FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id = ?", [$ctx->sbx(), $r['id']]),
            'updatedAt' => J::iso($r['updated_at']),
        ]);
    }

    public function show(string $id)
    {
        $r = Content::load($this->id($id), ['page', 'post', 'link']);
        $this->must(self::p('view', $r['kind']));
        if ((int) $r['author_id'] !== $this->ctx->uid() && !$this->ctx->has('content.others')) throw ApiError::forbidden('只能查看自己建立的內容');
        return $this->detail($r);
    }

    /* ------------------------------------------------------------ 新增：按下「新增」才建立 */
    public function store()
    {
        $v = V::of($this->in());
        $kind = $v->enum('kind', ['page', 'post', 'link'], true);
        $title = $v->text('title', 200, '標題', true, '請輸入標題');
        $templateId = $v->id('templateId');
        $url = $v->url('url', '外部連結必須是完整的 http 或 https 網址');
        $categoryId = $v->id('categoryId');
        $v->done();
        $this->must(self::p('edit', $kind));
        // 外部連結存檔即上線，需要直接發布權限
        if ($kind === 'link') { $this->must('post.publish'); if (!$url) throw ApiError::bad('請輸入外部連結網址', ['url' => '請輸入網址']); }
        $ctx = $this->ctx;
        $id = Db::tx(function () use ($kind, $title, $templateId, $url, $categoryId, $ctx) {
            $body = ['html' => '', 'css' => ''];
            $options = (object) [];
            if ($templateId) {
                $t = Db::one('SELECT body, options, status FROM templates WHERE id = ? AND site_id = ? AND type = ?', [$templateId, $ctx->siteId(), $kind === 'page' ? 'page' : 'post']);
                if (!$t) throw ApiError::bad('找不到這個模板');
                $body = J::arr($t['body'], $body); $options = J::obj($t['options'], (object) []);
            }
            $title = Sanitizer::plain($title);
            $slug = Content::resolveSlug($ctx->siteId(), $kind, null, $title);
            $cat = $kind === 'page' ? null : $this->checkCategory($categoryId);
            $now = J::now();
            $id = Db::insert('INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, url, category_id, options, published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $ctx->sbx(), $ctx->siteId(), $kind, $title, $slug, $kind === 'link' ? 'publish' : 'draft', $ctx->uid(), J::enc(Sanitizer::body($body)), $url, $cat, J::enc($options), $kind === 'link' ? $now : null, $now, $now]);
            Audit::log('create', '新增' . self::LABEL[$kind], $title);
            return $id;
        });
        return response()->json(['id' => $id, 'message' => '已建立' . self::LABEL[$kind]], 201);
    }

    private function checkCategory(?int $catId): ?int
    {
        if (!$catId) return Content::uncategorizedId($this->ctx->siteId());
        if (!Db::one("SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'post_category'", [$catId, $this->ctx->siteId()])) throw ApiError::bad('分類不存在，請重新選擇', ['categoryId' => '分類不存在']);
        return $catId;
    }

    private function checkTags(array $ids): array
    {
        $uniq = array_values(array_unique($ids));
        if (!$uniq) return [];
        $ok = Db::q("SELECT id FROM terms WHERE id IN (" . Db::in($uniq) . ") AND site_id = ? AND taxonomy = 'post_tag'", [...$uniq, $this->ctx->siteId()]);
        if (count($ok) !== count($uniq)) throw ApiError::bad('有標籤已被刪除，請重新選擇', ['tagIds' => '標籤不存在']);
        sort($uniq);
        return $uniq;
    }

    private function checkMedia(?int $mid): ?int
    {
        if (!$mid) return null;
        if (!Db::one('SELECT id FROM media WHERE id = ? AND site_id = ?', [$mid, $this->ctx->siteId()])) throw ApiError::bad('精選圖片已被刪除，請重新選擇', ['featuredMediaId' => '圖片不存在']);
        return $mid;
    }

    /** 沒有「自訂 HTML」權限的人，不能新增自訂 HTML 元件（原本就有的可以保留） */
    private function guardCustomHtml(?array $before, array $after): void
    {
        if ($this->ctx->has('html.custom')) return;
        $count = fn (?array $b) => preg_match_all('/data-zz-c="html"/', $b['html'] ?? '');
        if ($count($after) > $count($before)) throw ApiError::forbidden('你的帳號不能使用「自訂 HTML」元件，請改用其他元件或請管理者協助');
    }

    /** 存檔資料的驗證（和前端 contentSaveSchema 相同）；沒帶的欄位不出現在結果裡 */
    public static function parseSave(array $data): array
    {
        $v = V::of($data);
        $o = [];
        $o['title'] = $v->text('title', 200, '標題', true, '請輸入標題');
        if ($v->has('slug')) $o['slug'] = $v->text('slug', 120, '代稱');
        if ($v->has('body')) $o['body'] = $v->body('body');
        if ($v->has('excerpt')) $o['excerpt'] = $v->text('excerpt', 500, '摘要');
        if ($v->has('url')) $o['url'] = $v->url('url', '外部連結必須是完整的 http 或 https 網址');
        foreach (['categoryId', 'featuredMediaId'] as $k) if ($v->present($k)) $o[$k] = $v->id($k);
        if ($v->has('tagIds')) $o['tagIds'] = $v->ids('tagIds', 30, '標籤最多 30 個');
        if ($v->has('seo') && ($s = $v->obj('seo'))) {
            $o['seo'] = ['title' => $s->text('title', 70, 'SEO 標題', false, null, ''), 'description' => $s->text('description', 160, 'SEO 描述', false, null, ''), 'noindex' => $s->bool('noindex', false)];
            $v->merge('seo', $s);
        }
        if ($v->has('options') && ($s = $v->obj('options'))) {
            $opt = [];
            foreach (['hideTitle', 'hideAuthor', 'hideDate'] as $k) if ($s->has($k)) $opt[$k] = $s->bool($k);
            if ($s->has('motion')) $opt['motion'] = $s->str('motion', 20);
            $v->merge('options', $s);
            $o['options'] = $opt;
        }
        foreach (['showFrom', 'showTo'] as $k) if ($v->present($k)) $o[$k] = $v->date($k);
        if ($v->has('visibility')) $o['visibility'] = $v->enum('visibility', ['publish', 'draft', 'private', 'password']);
        if ($v->has('password')) $o['password'] = $v->str('password', 60);
        if ($v->present('publishedAt')) $o['publishedAt'] = $v->datetime('publishedAt', '發布時間格式不正確');
        if ($v->has('note')) $o['note'] = $v->text('note', 120, '版本說明');
        if ($v->present('baseUpdatedAt')) $o['baseUpdatedAt'] = is_string($v->raw('baseUpdatedAt')) ? $v->raw('baseUpdatedAt') : null;
        if ($v->has('force')) $o['force'] = $v->bool('force');
        if (!empty($o['showFrom']) && !empty($o['showTo']) && $o['showFrom'] > $o['showTo']) $v->fail('showTo', '下架日期不能早於上架日期');
        if (($o['visibility'] ?? null) === 'password' && isset($o['password']) && mb_strlen($o['password']) < 4) $v->fail('password', '密碼至少 4 個字元');
        $v->done();
        return $o;
    }

    /* ------------------------------------------------------------ 存檔（含送審規則） */
    private function save(array $r, array $in, ?string $note = null, ?string $submit = null): array
    {
        $ctx = $this->ctx;
        $kind = $r['kind'];
        $cid = (int) $r['id'];
        $canPub = $ctx->has(self::p('publish', $kind));
        $notices = [];
        $curTags = Content::tagIds($cid);
        $draftNow = J::arr($r['pending_body']) ?: null;
        $live = ['title' => $r['title'], 'body' => Content::body($r) ?? ['html' => '', 'css' => ''], 'excerpt' => $r['excerpt'], 'categoryId' => $r['category_id'] === null ? null : (int) $r['category_id'], 'tagIds' => $curTags, 'featuredMediaId' => $r['featured_media_id'] === null ? null : (int) $r['featured_media_id']];
        $working = $draftNow ?? $live;

        // 別人同時改過：回 409，讓使用者選擇覆蓋或重新載入
        if (!empty($in['baseUpdatedAt']) && empty($in['force']) && J::iso($r['updated_at']) !== $in['baseUpdatedAt']) {
            $u = Db::one("SELECT user_name FROM logs WHERE site_id = ? AND target = ? AND action = 'update' ORDER BY id DESC LIMIT 1", [$ctx->siteId(), $r['title']]);
            throw new ApiError(409, '這筆內容在你開啟後已被' . ($u ? "「{$u['user_name']}」" : '其他人') . '修改，要覆蓋對方的修改嗎？', 'EDIT_CONFLICT');
        }

        $next = [
            'title' => array_key_exists('title', $in) ? Sanitizer::plain($in['title']) : $working['title'],
            'body' => !empty($in['body']) ? Sanitizer::body($in['body']) : $working['body'],
            'excerpt' => array_key_exists('excerpt', $in) ? Sanitizer::plain($in['excerpt']) : $working['excerpt'],
            'categoryId' => $kind === 'page' ? null : (array_key_exists('categoryId', $in) ? $this->checkCategory($in['categoryId']) : $working['categoryId']),
            'tagIds' => $kind === 'page' ? [] : (isset($in['tagIds']) ? $this->checkTags($in['tagIds']) : $working['tagIds']),
            'featuredMediaId' => array_key_exists('featuredMediaId', $in) ? $this->checkMedia($in['featuredMediaId']) : $working['featuredMediaId'],
        ];
        if ($next['title'] === '') throw ApiError::bad('請輸入標題', ['title' => '請輸入標題']);
        $this->guardCustomHtml($working['body'], $next['body']);
        $changed = $next['title'] !== $working['title'] || !Sanitizer::same($next['body'], $working['body']) || $next['categoryId'] !== $working['categoryId'] || $next['tagIds'] !== $working['tagIds'] || $next['excerpt'] !== $working['excerpt'] || $next['featuredMediaId'] !== $working['featuredMediaId'];

        $sets = [];
        $wasLive = !$r['deleted_at'] && $r['visibility'] !== 'draft';
        $visibility = $r['visibility'];
        if ($kind === 'link' && array_key_exists('url', $in)) $sets['url'] = $in['url'];
        if ($kind === 'page') $sets['slug'] = Content::resolveSlug($ctx->siteId(), $kind, $in['slug'] ?? null, $next['title'], $cid);
        if (isset($in['seo'])) $sets['seo'] = J::enc(['title' => Sanitizer::plain($in['seo']['title'] ?? ''), 'description' => Sanitizer::plain($in['seo']['description'] ?? ''), 'noindex' => (bool) ($in['seo']['noindex'] ?? false)]);
        if (isset($in['options'])) $sets['options'] = J::enc((object) array_merge(J::arr($r['options']), $in['options']));
        if (array_key_exists('showFrom', $in)) $sets['show_from'] = $in['showFrom'];
        if (array_key_exists('showTo', $in)) $sets['show_to'] = $in['showTo'];
        $homeId = $this->homeId();

        $message = '已儲存';
        if ($canPub) {
            // 有發布權限：直接寫入
            $sets += ['title' => $next['title'], 'body' => J::enc($next['body']), 'excerpt' => $next['excerpt'], 'category_id' => $next['categoryId'], 'featured_media_id' => $next['featuredMediaId']];
            if (!empty($in['visibility'])) $visibility = $in['visibility'];
            if ($kind === 'page' && $cid === $homeId && $visibility !== 'publish') throw ApiError::bad('這是網站首頁，必須維持發布。要下架請先到「網站設定」更換首頁');
            $sets['visibility'] = $visibility;
            if ($visibility === 'password') {
                if (!empty($in['password'])) $sets['password'] = password_hash($in['password'], PASSWORD_BCRYPT, ['cost' => 10]);
                elseif (!$r['password']) throw ApiError::bad('受密碼保護的內容請設定密碼', ['password' => '請設定密碼']);
            }
            if (array_key_exists('publishedAt', $in)) $sets['published_at'] = $in['publishedAt'];
            if ($visibility !== 'draft' && !$r['published_at'] && empty($sets['published_at'])) $sets['published_at'] = J::now();
            if ($r['review_status'] === 'pending' || $draftNow) {
                $sets += ['review_status' => 'none', 'review_target' => null, 'review_by' => null, 'review_at' => null, 'pending_body' => null];
                if ($r['review_status'] === 'pending') $notices[] = '這篇原本在審核中，你的儲存已直接套用並結束審核。';
            }
            if ($visibility !== 'draft') $sets['reject_reason'] = null;
            $message = $visibility === 'draft' ? '已儲存草稿' : ($wasLive ? '已儲存，前台已更新' : '已發布');
            if ($wasLive && $visibility === 'draft' && $kind !== 'link') {
                $navs = Content::navUsage($ctx->siteId(), $kind, [$cid]);
                if ($navs) $notices[] = '導覽列「' . implode('」、「', $navs) . '」有連到這' . self::LABEL[$kind] . '，前台會先隱藏該項目，重新發布後自動恢復。';
            }
        } else {
            // 沒有發布權限：已上線的內容改存修改稿；草稿直接改
            $isLiveNow = $r['visibility'] !== 'draft' && !$draftNow ? true : (bool) $draftNow;
            if ($isLiveNow) $sets['pending_body'] = J::enc($next);
            else $sets += ['title' => $next['title'], 'body' => J::enc($next['body']), 'excerpt' => $next['excerpt'], 'category_id' => $next['categoryId'], 'featured_media_id' => $next['featuredMediaId']];
            if ($r['review_status'] === 'pending') {
                if ($changed && !$submit) {
                    // 送審後又改內容：撤回送審，避免審核者通過的是沒看過的版本
                    $sets += ['review_status' => 'none', 'review_target' => null, 'review_by' => null, 'review_at' => null];
                    $message = '內容有修改，已撤回送審並改回草稿，確認後請重新送審';
                } else $message = '已儲存，仍在審核中';
            } else $message = $isLiveNow ? '已儲存修改稿，送審通過後才會更新前台' : '已儲存草稿';
            if (!empty($in['visibility']) && $in['visibility'] !== 'draft' && !$submit && $r['visibility'] === 'draft') $notices[] = '你的帳號需要送審才能發布，請按「送審」。';
        }
        if ($submit) {
            if ($r['review_status'] === 'pending' && !$changed) throw ApiError::conflict('這篇已在審核中，不必重複送審');
            $sets = array_merge($sets, ['review_status' => 'pending', 'review_target' => $submit, 'review_by' => $ctx->uid(), 'review_at' => J::now(), 'reject_reason' => null]);
            $message = '已送審，管理者審核通過後就會發布';
        }

        $sets['updated_at'] = J::now();
        $keys = array_keys($sets);
        Db::exec('UPDATE contents SET ' . implode(', ', array_map(fn ($k) => "{$k} = ?", $keys)) . ' WHERE id = ?', [...array_values($sets), $cid]);
        if ($kind !== 'page' && ($canPub || $r['visibility'] === 'draft') && $next['tagIds'] !== $curTags) {
            Db::exec('DELETE FROM content_tags WHERE content_id = ?', [$cid]);
            foreach ($next['tagIds'] as $t) Db::exec('INSERT INTO content_tags (content_id, term_id) VALUES (?, ?)', [$cid, $t]);
        }
        $note ??= $in['note'] ?? ($submit ? '送審' : (!$canPub && isset($sets['pending_body']) ? '修改稿' : ''));
        $revision = Revisions::save('content', $cid, $next['title'], $next['body'], $note, $this->keep($kind));
        if ($changed || !empty($in['visibility']) || $submit) Audit::log('update', ($submit ? '送審' : '更新') . self::LABEL[$kind], $next['title']);
        return ['message' => $message, 'notices' => $notices, 'revision' => $revision];
    }

    public function update(string $id)
    {
        $in = self::parseSave($this->in());
        return Db::tx(function () use ($id, $in) {
            $r = Content::load($this->id($id), ['page', 'post', 'link'], true);
            $this->must(self::p('edit', $r['kind']));
            if ($r['deleted_at']) throw ApiError::bad('回收桶裡的內容要先還原才能編輯');
            $result = $this->save($r, $in);
            return $result + ['item' => $this->detail(Db::one('SELECT * FROM contents WHERE id = ?', [$r['id']]))];
        });
    }

    /* ------------------------------------------------------------ 送審與審核（文章） */
    public function submit(string $id)
    {
        $data = $this->in();
        $target = in_array($data['target'] ?? null, ['publish', 'private', 'password'], true) ? $data['target'] : 'publish';
        return Db::tx(function () use ($id, $data, $target) {
            $r = Content::load($this->id($id), ['post'], true);
            $this->must('post.edit');
            if ($r['review_status'] === 'pending') throw ApiError::conflict('這篇已在審核中，不必重複送審');
            $in = !empty($data['content']) && is_array($data['content']) ? self::parseSave($data['content']) : ['title' => $r['title']];
            return $this->save($r, $in, null, $target);
        });
    }

    public function approve(string $id)
    {
        $this->must('post.review');
        return Db::tx(function () use ($id) {
            $r = Content::load($this->id($id), ['post']);
            if ($r['review_status'] !== 'pending') throw ApiError::conflict('這篇已不在審核中（可能作者撤回或已有人審核）');
            if ((int) $r['review_by'] === $this->ctx->uid()) throw ApiError::forbidden('不能審核自己送出的送審，請由其他管理者審核');
            $draft = J::arr($r['pending_body']) ?: null;
            $sets = ['visibility' => $r['review_target'] ?? 'publish', 'review_status' => 'none', 'review_target' => null, 'review_by' => null, 'review_at' => null, 'reject_reason' => null, 'pending_body' => null, 'updated_at' => J::now()];
            if (!$r['published_at']) $sets['published_at'] = J::now();
            if ($draft) {
                $sets += ['title' => $draft['title'], 'body' => J::enc($draft['body']), 'excerpt' => $draft['excerpt'], 'category_id' => $draft['categoryId'], 'featured_media_id' => $draft['featuredMediaId']];
                Db::exec('DELETE FROM content_tags WHERE content_id = ?', [$r['id']]);
                foreach ($draft['tagIds'] as $t) Db::exec('INSERT INTO content_tags (content_id, term_id) VALUES (?, ?)', [$r['id'], $t]);
            }
            $keys = array_keys($sets);
            Db::exec('UPDATE contents SET ' . implode(', ', array_map(fn ($k) => "{$k} = ?", $keys)) . ' WHERE id = ?', [...array_values($sets), $r['id']]);
            Revisions::save('content', (int) $r['id'], $draft['title'] ?? $r['title'], $draft['body'] ?? Content::body($r) ?? ['html' => '', 'css' => ''], '審核通過', $this->keep('post'));
            Audit::log('update', '審核通過', $draft['title'] ?? $r['title']);
            return ['message' => '已通過，文章已發布'];
        });
    }

    public function reject(string $id)
    {
        $this->must('post.review');
        $reason = Sanitizer::plain(J::str($this->in()['reason'] ?? null, 300));
        if ($reason === '') throw ApiError::bad('請寫下退回原因，作者才知道要改哪裡', ['reason' => '請輸入退回原因']);
        Db::tx(function () use ($id, $reason) {
            $r = Content::load($this->id($id), ['post']);
            if ($r['review_status'] !== 'pending') throw ApiError::conflict('這篇已不在審核中');
            if ((int) $r['review_by'] === $this->ctx->uid()) throw ApiError::forbidden('不能審核自己送出的送審');
            // 修改稿保留，作者可以接著改
            Db::exec("UPDATE contents SET review_status = 'none', review_target = NULL, review_at = NULL, reject_reason = ?, updated_at = ? WHERE id = ?", [$reason, J::now(), $r['id']]);
            Audit::log('update', '退回文章', $r['title'], ['reason' => $reason]);
        });
        return ['message' => '已退回，作者會在文章列表看到退回原因'];
    }

    /* ------------------------------------------------------------ 複製 */
    public function duplicate(string $id)
    {
        $newId = Db::tx(function () use ($id) {
            $ctx = $this->ctx;
            $r = Content::load($this->id($id), ['page', 'post']);
            $this->must(self::p('edit', $r['kind']));
            $title = mb_substr("{$r['title']}（複本）", 0, 200);
            $slug = Content::resolveSlug($ctx->siteId(), $r['kind'], null, ($r['slug'] ?: $r['title']) . '-copy');
            $now = J::now();
            $nid = Db::insert('INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, excerpt, category_id, featured_media_id, seo, options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $ctx->sbx(), $ctx->siteId(), $r['kind'], $title, $slug, 'draft', $ctx->uid(), $r['body'], $r['excerpt'], $r['category_id'], $r['featured_media_id'], $r['seo'], $r['options'], $now, $now]);
            foreach (Content::tagIds((int) $r['id']) as $t) Db::exec('INSERT INTO content_tags (content_id, term_id) VALUES (?, ?)', [$nid, $t]);
            Audit::log('create', '複製' . self::LABEL[$r['kind']], $title, ['from' => (int) $r['id']]);
            return $nid;
        });
        return response()->json(['id' => $newId, 'message' => '已複製成草稿'], 201);
    }

    /* ------------------------------------------------------------ 批次：回收桶、還原、永久刪除、發布 */
    public function bulk()
    {
        $data = $this->in();
        $v = V::of($data);
        $ids = $v->ids('ids', 200, null, 1, '請先勾選項目', true);
        $action = $v->enum('action', ['trash', 'restore', 'delete', 'publish', 'draft'], true);
        $v->done();
        $kind = ($data['kind'] ?? null) === 'page' ? 'page' : 'post';
        $this->must(match ($action) { 'delete' => self::p('delete', $kind), 'trash', 'restore' => self::p('trash', $kind), default => self::p('publish', $kind) });
        return Db::tx(function () use ($ids, $action, $kind) {
            $ctx = $this->ctx;
            $kinds = self::kinds($kind);
            $rows = Db::q('SELECT * FROM contents WHERE id IN (' . Db::in($ids) . ') AND site_id = ? AND kind IN (' . Db::in($kinds) . ')', [...$ids, $ctx->siteId(), ...$kinds]);
            $skipped = [];
            $done = [];
            $homeId = $this->homeId();
            foreach ($rows as $r) {
                $skip = function (string $reason) use (&$skipped, $r) { $skipped[] = ['id' => (int) $r['id'], 'title' => $r['title'], 'reason' => $reason]; };
                if ((int) $r['author_id'] !== $ctx->uid() && !$ctx->has('content.others')) { $skip('不是你建立的內容'); continue; }
                if ($kind === 'page' && (int) $r['id'] === $homeId && in_array($action, ['trash', 'delete', 'draft'], true)) { $skip('網站首頁不能移至回收桶或下架，請先到網站設定更換首頁'); continue; }
                if ($action === 'delete' && !$r['deleted_at']) { $skip('要先移至回收桶才能永久刪除'); continue; }
                if ($action === 'restore' && !$r['deleted_at']) { $skip('不在回收桶裡'); continue; }
                if (in_array($action, ['publish', 'draft'], true) && $r['deleted_at']) { $skip('在回收桶裡，請先還原'); continue; }
                $done[] = $r;
            }
            $dids = array_map(fn ($r) => (int) $r['id'], $done);
            $notices = [];
            if ($dids) {
                $in = Db::in($dids);
                $now = J::now();
                match ($action) {
                    'trash' => Db::exec("UPDATE contents SET deleted_at = ? WHERE id IN ({$in})", [$now, ...$dids]),
                    'restore' => Db::exec("UPDATE contents SET deleted_at = NULL WHERE id IN ({$in})", $dids),
                    'publish' => Db::exec("UPDATE contents SET visibility = 'publish', published_at = COALESCE(published_at, ?), review_status = 'none', reject_reason = NULL, updated_at = ? WHERE id IN ({$in})", [$now, $now, ...$dids]),
                    'draft' => Db::exec("UPDATE contents SET visibility = 'draft', updated_at = ? WHERE id IN ({$in})", [$now, ...$dids]),
                    'delete' => Db::exec("DELETE FROM contents WHERE id IN ({$in})", $dids) + Db::exec("DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN ({$in})", [$ctx->sbx(), ...$dids]),
                };
                if (in_array($action, ['trash', 'delete', 'draft'], true)) {
                    $navs = Content::navUsage($ctx->siteId(), $kind === 'page' ? 'page' : 'post', $dids);
                    if ($navs) $notices[] = '導覽列「' . implode('」、「', $navs) . '」有連到這些' . self::LABEL[$kind] . '，前台已先隱藏這些項目' . ($action === 'delete' ? '，建議到導覽列移除' : '，還原或重新發布後自動恢復') . '。';
                }
                $label = ['trash' => '移至回收桶', 'restore' => '從回收桶還原', 'delete' => '永久刪除', 'publish' => '發布', 'draft' => '改為草稿'][$action];
                Audit::log(in_array($action, ['delete', 'trash'], true) ? 'delete' : ($action === 'restore' ? 'restore' : 'update'), $label . self::LABEL[$kind], mb_substr(implode('、', array_column($done, 'title')), 0, 200), ['ids' => $dids]);
            }
            $label = ['trash' => '移至回收桶', 'restore' => '還原', 'delete' => '永久刪除', 'publish' => '發布', 'draft' => '改為草稿'][$action];
            $message = $dids ? "已{$label} " . count($dids) . ' 筆' : '沒有可處理的項目';
            if ($skipped) $message .= '，略過 ' . count($skipped) . ' 筆';
            if (!$dids && count($skipped) === 1) $message = $skipped[0]['reason'];
            return ['done' => $dids, 'skipped' => $skipped, 'message' => $message, 'notices' => $notices];
        });
    }

    public function emptyTrash()
    {
        $kind = ($this->in()['kind'] ?? null) === 'page' ? 'page' : 'post';
        $this->must(self::p('delete', $kind));
        $ctx = $this->ctx;
        $kinds = self::kinds($kind);
        $mine = $ctx->has('content.others') ? '' : ' AND author_id = ?';
        $ids = array_column(Db::q('SELECT id FROM contents WHERE site_id = ? AND kind IN (' . Db::in($kinds) . ") AND deleted_at IS NOT NULL{$mine}", array_merge([$ctx->siteId(), ...$kinds], $mine ? [$ctx->uid()] : [])), 'id');
        if ($ids) {
            Db::exec('DELETE FROM contents WHERE id IN (' . Db::in($ids) . ')', $ids);
            Db::exec("DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN (" . Db::in($ids) . ')', [$ctx->sbx(), ...$ids]);
            Audit::log('delete', '清空' . self::LABEL[$kind] . '回收桶', count($ids) . ' 筆');
        }
        return ['message' => $ids ? '已永久刪除 ' . count($ids) . ' 筆' : '回收桶是空的'];
    }

    /* ------------------------------------------------------------ 修訂版本 */
    public function revisions(string $id)
    {
        $ctx = $this->ctx;
        $r = Content::load($this->id($id), ['page', 'post']);
        $this->must(self::p('view', $r['kind']));
        $list = Revisions::list($ctx->sbx(), 'content', (int) $r['id']);
        // 標出「目前版本」：和工作稿內容相同的最新一版
        $draft = J::arr($r['pending_body']) ?: null;
        $cur = $draft ? $draft['body'] : Content::body($r);
        $currentId = null;
        foreach ($list as $x) {
            $full = Revisions::get($ctx->sbx(), 'content', (int) $r['id'], $x['id']);
            if ($full && Sanitizer::same($full['body'], $cur) && $full['title'] === ($draft['title'] ?? $r['title'])) { $currentId = $x['id']; break; }
        }
        return ['title' => $r['title'], 'kind' => $r['kind'], 'status' => Content::status($r), 'isLive' => Content::isLive($r), 'items' => $list, 'currentId' => $currentId, 'keep' => $this->keep($r['kind']),
            'canRestore' => $ctx->has(self::p('edit', $r['kind'])) && ((int) $r['author_id'] === $ctx->uid() || $ctx->has('content.others')) && !$r['deleted_at']];
    }

    public function revision(string $id, string $rid)
    {
        $r = Content::load($this->id($id), ['page', 'post']);
        $this->must(self::p('view', $r['kind']));
        $v = Revisions::get($this->ctx->sbx(), 'content', (int) $r['id'], $this->id($rid));
        if (!$v) throw ApiError::notFound('找不到這個版本，可能超過保留份數已被清除');
        return $v;
    }

    public function restore(string $id, string $rid)
    {
        return Db::tx(function () use ($id, $rid) {
            $ctx = $this->ctx;
            $r = Content::load($this->id($id), ['page', 'post'], true);
            $this->must(self::p('edit', $r['kind']));
            if ($r['deleted_at']) throw ApiError::bad('回收桶裡的內容要先還原才能使用修訂版本');
            $v = Revisions::get($ctx->sbx(), 'content', (int) $r['id'], $this->id($rid));
            if (!$v) throw ApiError::notFound('找不到這個版本');
            $no = null;
            foreach (Revisions::list($ctx->sbx(), 'content', (int) $r['id']) as $x) if ($x['id'] === $v['id']) $no = $x['no'];
            // 還原 = 用舊版內容存一次（同樣遵守送審規則），並留下一筆「還原自第 N 版」的新版本
            $result = $this->save($r, ['title' => $v['title'], 'body' => $v['body']], '還原自第 ' . ($no ?? '?') . ' 版');
            $fresh = Db::one('SELECT * FROM contents WHERE id = ?', [$r['id']]);
            $live = $fresh['visibility'] !== 'draft' && !$fresh['pending_body'];
            Audit::log('restore', '還原修訂版本', "{$r['title']}（第 {$no} 版）");
            return array_merge($result, ['message' => $live ? '已還原，前台已更新' : ($fresh['pending_body'] ? '已還原成修改稿，送審通過後才會更新前台' : '已還原（草稿，尚未公開）')]);
        });
    }
}

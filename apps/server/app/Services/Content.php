<?php
namespace App\Services;

use App\Support\ApiError;
use App\Support\Ctx;
use App\Support\Db;
use App\Support\J;
use App\Support\Shared;

/** 頁面、文章共用：狀態判斷、網址、導覽列反查 */
final class Content
{
    public const LIVE_SQL = "deleted_at IS NULL AND visibility IN ('publish','password') AND (published_at IS NULL OR published_at <= ?) AND (show_from IS NULL OR show_from <= ?) AND (show_to IS NULL OR show_to >= ?)";

    /** 加上資料表別名的版本（c.deleted_at …） */
    public static function liveSql(string $alias = ''): string
    {
        return $alias === '' ? self::LIVE_SQL : preg_replace('/\b(deleted_at|visibility|published_at|show_from|show_to)\b/', $alias . '.$1', self::LIVE_SQL);
    }

    public static function liveParams(): array { return [J::now(), J::today(), J::today()]; }

    /** 前台網址：主站台 /代稱；子站台 /t/站台代號/代稱 */
    public static function url(string $siteCode, bool $isMain, array $r, ?int $homeId = null): string
    {
        $base = $isMain ? '' : "/t/{$siteCode}";
        if (($r['kind'] ?? '') === 'link') return (string) ($r['url'] ?? '');
        if (($r['kind'] ?? '') === 'page') return (int) $r['id'] === $homeId ? $base . '/' : $base . '/' . rawurlencode((string) (($r['slug'] ?? '') ?: $r['id']));
        return "{$base}/post/{$r['id']}";
    }

    public static function status(array $r): string
    {
        if (!empty($r['deleted_at'])) return 'trash';
        if (($r['review_status'] ?? '') === 'pending') return 'pending';
        if ($r['visibility'] === 'draft' && !empty($r['reject_reason'])) return 'rejected';
        if ($r['visibility'] === 'publish') {
            if (!empty($r['published_at']) && J::ts($r['published_at']) > time()) return 'scheduled';
            if (!empty($r['show_to']) && J::ymd($r['show_to']) < J::today()) return 'expired';
            if (!empty($r['show_from']) && J::ymd($r['show_from']) > J::today()) return 'scheduled';
        }
        return $r['visibility'];
    }

    public static function isLive(array $r): bool { $s = self::status($r); return $s === 'publish' || $s === 'password'; }

    public const LIST_SELECT = "SELECT c.id, c.kind, c.title, c.slug, c.visibility, c.author_id, c.excerpt, c.url, c.category_id, c.featured_media_id, c.views,
      c.show_from, c.show_to, c.review_status, c.review_target, c.reject_reason, c.pending_body IS NOT NULL AS pending_body, c.published_at, c.deleted_at, c.created_at, c.updated_at,
      u.name AS author_name, t.name AS category_name, COALESCE(m.src, IF(m.id IS NULL, NULL, CONCAT('/api/media/', m.id, '/file'))) AS featured_src
      FROM contents c LEFT JOIN users u ON u.id = c.author_id LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN media m ON m.id = c.featured_media_id";

    public static function listItem(array $r, array $site): array
    {
        return [
            'id' => (int) $r['id'], 'kind' => $r['kind'], 'title' => $r['title'], 'slug' => $r['slug'], 'status' => self::status($r), 'visibility' => $r['visibility'],
            'author' => ['id' => $r['author_id'] === null ? null : (int) $r['author_id'], 'name' => $r['author_id'] && !$r['author_name'] ? '已刪除的使用者' : ($r['author_name'] ?? '')],
            'category' => $r['category_id'] ? ['id' => (int) $r['category_id'], 'name' => $r['category_name'] ?? ''] : null,
            'excerpt' => $r['excerpt'], 'views' => (int) ($r['views'] ?? 0), 'isHome' => $r['kind'] === 'page' && (int) $r['id'] === $site['homeId'],
            'hasPending' => (bool) $r['pending_body'], 'rejectReason' => $r['reject_reason'] ?? null,
            'featured' => $r['featured_src'] ? ['id' => (int) $r['featured_media_id'], 'src' => $r['featured_src']] : null,
            'publishedAt' => J::iso($r['published_at']), 'updatedAt' => J::iso($r['updated_at']), 'deletedAt' => J::iso($r['deleted_at']), 'createdAt' => J::iso($r['created_at']),
            'url' => self::url($site['code'], $site['isMain'], $r, $site['homeId']),
        ];
    }

    /** 取一筆內容並檢查：同沙盒、同站台、種類對得上、是自己的或有「管理他人內容」權限 */
    public static function load(int $id, array $kinds, bool $write = false): array
    {
        $ctx = Ctx::get();
        $r = Db::one('SELECT * FROM contents WHERE id = ? AND site_id = ? AND sandbox_id = ?', [$id, $ctx->siteId(), $ctx->sbx()]);
        if (!$r || !in_array($r['kind'], $kinds, true)) throw ApiError::notFound('找不到這筆資料，可能已被刪除');
        if ($write && (int) $r['author_id'] !== $ctx->uid() && !$ctx->has('content.others')) throw ApiError::forbidden('只能修改自己建立的內容');
        return $r;
    }

    public static function body(array $r, string $key = 'body'): ?array
    {
        $b = J::arr($r[$key] ?? null);
        return $b ?: null;
    }

    /** 哪些導覽列連到這些內容（下架、回收、刪除時提醒） */
    public static function navUsage(int $siteId, string $kind, array $ids): array
    {
        if (!$ids) return [];
        return array_column(Db::q('SELECT DISTINCT n.title FROM nav_items i JOIN navbars n ON n.id = i.navbar_id WHERE n.site_id = ? AND i.type = ? AND i.ref_id IN (' . Db::in($ids) . ')', [$siteId, $kind, ...$ids]), 'title');
    }

    private const RESERVED = ['panel', 'api', 'post', 'news', 'search', 't', 'preview', 'category', 'tag', 'sitemap.xml', 'robots.txt', 'feed', 'seed', 'assets'];

    /** 代稱：沒填用標題；不可重複、不可用系統保留字 */
    public static function resolveSlug(int $siteId, string $kind, ?string $wanted, string $title, ?int $selfId = null): string
    {
        if ($kind !== 'page') return '';
        $root = Shared::toSlug($wanted ?: $title) ?: 'page';
        $slug = $root;
        if (in_array($slug, self::RESERVED, true)) throw ApiError::conflict("代稱「{$slug}」是系統保留字，請換一個", ['slug' => '這是系統保留字']);
        $taken = fn (string $s) => (bool) Db::one("SELECT id FROM contents WHERE site_id = ? AND kind = 'page' AND slug = ? AND id <> ? AND deleted_at IS NULL", [$siteId, $s, $selfId ?? 0]);
        if ($wanted && $taken($slug)) throw ApiError::conflict("代稱「{$slug}」已被其他頁面使用", ['slug' => '代稱已被使用']);
        for ($i = 2; $taken($slug) && $i < 100; $i++) $slug = "{$root}-{$i}";
        return $slug;
    }

    public static function tagIds(int $id): array
    {
        return array_map('intval', array_column(Db::q('SELECT term_id FROM content_tags WHERE content_id = ? ORDER BY term_id', [$id]), 'term_id'));
    }

    public static function uncategorizedId(int $siteId): ?int
    {
        $v = Db::val("SELECT id FROM terms WHERE site_id = ? AND taxonomy = 'post_category' AND slug = 'uncategorized'", [$siteId]);
        return $v === null ? null : (int) $v;
    }
}

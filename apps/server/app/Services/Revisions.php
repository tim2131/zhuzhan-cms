<?php
namespace App\Services;

use App\Support\Ctx;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;

/** 修訂版本：內容有變才存一版；保留份數依網站設定，超過刪最舊的 */
final class Revisions
{
    public static function latest(string $sbx, string $entity, int $id): ?array
    {
        $r = Db::one('SELECT id, title, body FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1', [$sbx, $entity, $id]);
        return $r ? ['id' => (int) $r['id'], 'title' => $r['title'], 'body' => J::arr($r['body'], []) ?: null] : null;
    }

    /** 存一版；內容與標題都沒變就略過，回傳是否有存 */
    public static function save(string $entity, int $id, string $title, array $body, string $note = '', int $keep = 20): bool
    {
        $ctx = Ctx::get();
        $sbx = $ctx->sbx();
        $last = self::latest($sbx, $entity, $id);
        if ($last && $last['title'] === $title && Sanitizer::same($last['body'], $body)) return false;
        Db::exec('INSERT INTO revisions (sandbox_id, entity, entity_id, title, body, author_id, author_name, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            $sbx, $entity, $id, mb_substr($title, 0, 200), J::enc($body), $ctx->user['id'] ?? null, $ctx->user['name'] ?? '', mb_substr($note, 0, 120), J::now(),
        ]);
        $extra = array_column(Db::q('SELECT id FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1000 OFFSET ' . max(1, $keep), [$sbx, $entity, $id]), 'id');
        if ($extra) Db::exec('DELETE FROM revisions WHERE id IN (' . Db::in($extra) . ')', $extra);
        return true;
    }

    /** 版本清單（不含內容），最舊的是第 1 版 */
    public static function list(string $sbx, string $entity, int $id): array
    {
        $rows = Db::q('SELECT r.id, r.title, r.author_id, r.author_name, r.note, r.created_at, u.id AS uid FROM revisions r LEFT JOIN users u ON u.id = r.author_id WHERE r.sandbox_id = ? AND r.entity = ? AND r.entity_id = ? ORDER BY r.id DESC', [$sbx, $entity, $id]);
        $n = count($rows);
        $out = [];
        foreach ($rows as $i => $r) {
            $out[] = [
                'id' => (int) $r['id'], 'no' => $n - $i, 'title' => $r['title'], 'note' => $r['note'], 'createdAt' => J::iso($r['created_at']),
                'author' => $r['author_id'] && !$r['uid'] ? '已刪除的使用者' : ($r['author_name'] ?: '系統'),
            ];
        }
        return $out;
    }

    public static function get(string $sbx, string $entity, int $entityId, int $revId): ?array
    {
        $r = Db::one('SELECT * FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? AND id = ?', [$sbx, $entity, $entityId, $revId]);
        return $r ? ['id' => (int) $r['id'], 'title' => $r['title'], 'body' => J::arr($r['body'], ['html' => '', 'css' => '']), 'note' => $r['note'], 'createdAt' => J::iso($r['created_at']), 'author' => $r['author_name']] : null;
    }

    public static function delete(string $sbx, string $entity, array $ids): void
    {
        if ($ids) Db::exec('DELETE FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id IN (' . Db::in($ids) . ')', [$sbx, $entity, ...$ids]);
    }
}

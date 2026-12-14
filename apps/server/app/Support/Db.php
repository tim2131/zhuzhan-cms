<?php
namespace App\Support;

use Closure;
use Illuminate\Support\Facades\DB as L;

/** 參數化查詢的小包裝：一律用 ? 佔位，結果轉成陣列 */
final class Db
{
    /** @return array<int,array<string,mixed>> */
    public static function q(string $sql, array $p = []): array
    {
        return array_map(fn ($r) => (array) $r, L::select($sql, $p));
    }

    /** @return array<string,mixed>|null */
    public static function one(string $sql, array $p = []): ?array
    {
        $r = L::selectOne($sql, $p);
        return $r === null ? null : (array) $r;
    }

    public static function val(string $sql, array $p = []): mixed
    {
        $r = self::one($sql, $p);
        return $r === null ? null : reset($r);
    }

    /** 回傳影響筆數 */
    public static function exec(string $sql, array $p = []): int
    {
        return L::affectingStatement($sql, $p);
    }

    /** INSERT 後回傳新 id */
    public static function insert(string $sql, array $p = []): int
    {
        L::insert($sql, $p);
        return (int) L::getPdo()->lastInsertId();
    }

    /** IN (...) 的佔位符：in([1,2,3]) → "?,?,?"；空陣列給 NULL（永遠不成立） */
    public static function in(array $ids): string
    {
        return $ids ? implode(',', array_fill(0, count($ids), '?')) : 'NULL';
    }

    public static function tx(Closure $fn): mixed
    {
        return L::transaction($fn);
    }
}

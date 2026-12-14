<?php
namespace App\Support;

/** JSON 欄位與日期的小工具 */
final class J
{
    /** 解析 JSON 欄位成陣列（內部運算用） */
    public static function arr(mixed $v, array $fallback = []): array
    {
        if ($v === null || $v === '') return $fallback;
        if (is_array($v)) return $v;
        $d = json_decode((string) $v, true);
        return is_array($d) ? $d : $fallback;
    }

    /** 解析 JSON 欄位並保留物件型別（原樣回傳給前端，空物件才不會變成 []） */
    public static function obj(mixed $v, mixed $fallback = null): mixed
    {
        if ($v === null || $v === '') return $fallback;
        $d = json_decode((string) $v, false);
        return $d === null ? $fallback : $d;
    }

    public static function enc(mixed $v): string
    {
        return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    }

    /** 資料庫的 DATETIME（UTC）→ ISO 8601 */
    public static function iso(mixed $v): ?string
    {
        if (!$v) return null;
        $t = strtotime(str_replace(' ', 'T', substr((string) $v, 0, 19)) . 'Z');
        return $t === false ? null : gmdate('Y-m-d\TH:i:s', $t) . '.000Z';
    }

    public static function ymd(mixed $v): ?string { return $v ? substr((string) $v, 0, 10) : null; }

    /** 現在（UTC）寫進資料庫的格式 */
    public static function now(int $plusSeconds = 0): string { return gmdate('Y-m-d H:i:s', time() + $plusSeconds); }

    /** DATETIME 字串 → Unix 秒 */
    public static function ts(mixed $v): int { return (int) strtotime(substr((string) $v, 0, 19) . ' UTC'); }

    /** 台灣時間的今天 */
    public static function today(): string { return gmdate('Y-m-d', time() + 8 * 3600); }

    public static function like(string $s): string { return '%' . addcslashes($s, '\\%_') . '%'; }

    public static function str(mixed $v, int $max = 100): string { return is_string($v) ? mb_substr(trim($v), 0, $max) : ''; }

    public static function int(mixed $v): ?int
    {
        if (is_int($v)) return $v > 0 ? $v : null;
        if (is_string($v) && preg_match('/^\d{1,10}$/', $v)) { $n = (int) $v; return $n > 0 ? $n : null; }
        if (is_float($v) && floor($v) === $v && $v > 0) return (int) $v;
        return null;
    }

    /** 分頁參數 */
    public static function paging(array $q, int $maxPer = 100): array
    {
        $page = max(1, min(10000, (int) ($q['page'] ?? 1) ?: 1));
        $per = max(1, min($maxPer, (int) ($q['per'] ?? 20) ?: 20));
        return [$page, $per, ($page - 1) * $per];
    }
}

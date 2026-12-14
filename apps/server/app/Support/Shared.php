<?php
namespace App\Support;

/**
 * 前後端共用的常數與規則。常數來自 resources/shared/constants.json（由 TypeScript 的 @zz/shared 匯出），
 * 這裡只放需要在伺服器端執行的規則：權限計算、密碼強度、代稱、站台代號等。
 */
final class Shared
{
    private static ?array $c = null;
    private static ?array $perm = null;

    public static function c(?string $key = null): mixed
    {
        self::$c ??= json_decode(file_get_contents(resource_path('shared/constants.json')), true);
        return $key === null ? self::$c : self::$c[$key];
    }

    /** code => 權限定義 */
    public static function permMap(): array
    {
        if (self::$perm === null) {
            self::$perm = [];
            foreach (self::c('permissions') as $p) self::$perm[$p['code']] = $p;
        }
        return self::$perm;
    }

    public static function defaultPerms(string $role): array
    {
        return array_values(array_map(fn ($p) => $p['code'], array_filter(self::c('permissions'), fn ($p) => in_array($role, $p['roles'], true))));
    }

    /** 角色實際擁有的權限：最高管理者全部、救援帳號照預設、其他角色看站台設定 */
    public static function rolePerms(string $role, ?array $overrides, bool $isMain = true): array
    {
        $avail = array_filter(self::c('permissions'), fn ($p) => $isMain || empty($p['mainOnly']));
        $availCodes = array_map(fn ($p) => $p['code'], $avail);
        if ($role === 'super') return array_values($availCodes);
        $base = $role === 'rescue' ? self::defaultPerms($role) : ($overrides[$role] ?? self::defaultPerms($role));
        $map = self::permMap();
        $out = [];
        foreach ((array) $base as $c) {
            if (is_string($c) && in_array($c, $availCodes, true) && ($role === 'rescue' || empty($map[$c]['superOnly']))) $out[$c] = true;
        }
        foreach ($avail as $p) if (!empty($p['fixed'])) $out[$p['code']] = true;
        return array_keys($out);
    }

    /** 勾選一項權限時，連同它需要的權限一起勾（遞迴） */
    public static function withRequired(array $perms): array
    {
        $map = self::permMap();
        $out = array_fill_keys($perms, true);
        $add = function (string $c) use (&$add, &$out, $map) {
            foreach ($map[$c]['requires'] ?? [] as $r) if (!isset($out[$r])) { $out[$r] = true; $add($r); }
        };
        foreach (array_keys($out) as $c) $add($c);
        return array_keys($out);
    }

    /** 取消勾選時，連同依賴它的權限一起取消 */
    public static function withoutDependents(array $perms, string $removed): array
    {
        $map = self::permMap();
        $out = array_fill_keys($perms, true);
        unset($out[$removed]);
        do {
            $changed = false;
            foreach (array_keys($out) as $c) {
                foreach ($map[$c]['requires'] ?? [] as $r) if (!isset($out[$r])) { unset($out[$c]); $changed = true; break; }
            }
        } while ($changed);
        return array_keys($out);
    }

    /** 密碼：12 字元以上，數字、大寫、小寫、特殊符號其中三種（ISO 27001 A.5.17） */
    public static function passwordProblems(string $pw): array
    {
        $out = [];
        $len = mb_strlen($pw);
        if ($len < 12) $out[] = '至少 12 個字元';
        if ($len > 72) $out[] = '最多 72 個字元';
        $kinds = 0;
        foreach (['/\d/', '/[A-Z]/', '/[a-z]/', '/[^A-Za-z0-9]/'] as $re) if (preg_match($re, $pw)) $kinds++;
        if ($kinds < 3) $out[] = '需包含數字、英文大寫、小寫及特殊符號其中三種';
        return $out;
    }

    public static function toSlug(string $s): string
    {
        $s = mb_strtolower(trim($s));
        $s = preg_replace('/[\s_]+/u', '-', $s);
        $s = preg_replace('/[\/?#%\\\\"\'<>]+/u', '', $s);
        $s = preg_replace('/-+/', '-', $s);
        $s = preg_replace('/^-|-$/', '', $s);
        return mb_substr($s, 0, 120);
    }

    public const EMAIL_RE = '/^(?!\.)(?!.*\.\.)([A-Za-z0-9_\'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/';
    public const RESERVED_SUBDOMAINS = ['www', 'mail', 'api', 'admin', 'panel', 'ftp', 'smtp', 'main', 'static', 'assets', 'cdn'];

    /** 站台代號規則（建立站台、子網域共用）；回傳錯誤訊息或 null */
    public static function siteCodeProblem(mixed $v): ?string
    {
        if (!is_string($v)) return '請輸入站台代號';
        $v = trim($v);
        if (mb_strlen($v) < 2) return '站台代號至少 2 個字元';
        if (mb_strlen($v) > 40) return '站台代號最多 40 個字元';
        if (!preg_match('/^[a-z0-9-]+$/', $v)) return '站台代號只能包含小寫字母、數字和連字號';
        if (preg_match('/^-|-$/', $v)) return '站台代號不能用連字號開頭或結尾';
        if (in_array($v, self::RESERVED_SUBDOMAINS, true)) return '這個代號保留給系統使用，請換一個';
        return null;
    }

    /** 產生 16 碼亂數密碼（使用密碼學安全的亂數） */
    public static function generatePassword(): string
    {
        $sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?-_'];
        $all = implode('', $sets);
        $chars = array_map(fn ($s) => $s[random_int(0, strlen($s) - 1)], $sets);
        while (count($chars) < 16) $chars[] = $all[random_int(0, strlen($all) - 1)];
        for ($i = count($chars) - 1; $i > 0; $i--) { $j = random_int(0, $i); [$chars[$i], $chars[$j]] = [$chars[$j], $chars[$i]]; }
        return implode('', $chars);
    }

    public static function maskEmail(string $e): string
    {
        return preg_replace('/^(.{2})[^@]*(@.*)$/u', '$1***$2', $e);
    }
}

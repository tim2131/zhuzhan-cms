<?php
namespace App\Services;

use App\Support\Db;
use App\Support\J;
use App\Support\Shared;

/** 站台與站台設定：設定存成 JSON，讀取時與預設值合併（新增的設定項目不必改資料） */
final class Site
{
    public static function merge(mixed $base, mixed $over): mixed
    {
        $isObj = fn ($v) => is_array($v) && ($v === [] || !array_is_list($v));
        if (!$isObj($base) || !$isObj($over)) return $over === null ? $base : $over;
        $out = $base;
        foreach ($over as $k => $v) $out[$k] = array_key_exists($k, $base) ? self::merge($base[$k], $v) : $v;
        return $out;
    }

    public static function normalize(mixed $raw): array
    {
        $s = J::arr($raw);
        return [
            'web' => self::merge(Shared::c('defaultWebSettings'), $s['web'] ?? null),
            'users' => self::merge(Shared::c('defaultUserSettings'), $s['users'] ?? null),
            'theme' => self::merge(Shared::c('defaultTheme'), $s['theme'] ?? null),
            'permissions' => $s['permissions'] ?? null,
            'cssHistory' => $s['cssHistory'] ?? [],
        ];
    }

    /** @return array{id:int,code:string,name:string,isMain:bool,status:string,lang:string,settings:array}|null */
    public static function get(string $sbx, ?int $id = null, ?string $code = null): ?array
    {
        $r = $id !== null
            ? Db::one('SELECT * FROM sites WHERE sandbox_id = ? AND id = ?', [$sbx, $id])
            : Db::one('SELECT * FROM sites WHERE sandbox_id = ? AND code = ?', [$sbx, $code ?? 'main']);
        if (!$r) return null;
        return ['id' => (int) $r['id'], 'code' => $r['code'], 'name' => $r['name'], 'isMain' => (bool) $r['is_main'], 'status' => $r['status'], 'lang' => $r['lang'], 'settings' => self::normalize($r['settings'])];
    }

    public static function mainId(string $sbx): ?int
    {
        $v = Db::val('SELECT id FROM sites WHERE sandbox_id = ? AND is_main = 1', [$sbx]);
        return $v === null ? null : (int) $v;
    }

    /** 更新設定的某一段（web / users / theme / permissions / cssHistory） */
    public static function saveSettings(int $siteId, string $key, mixed $value): void
    {
        $s = J::arr(Db::val('SELECT settings FROM sites WHERE id = ?', [$siteId]));
        $s[$key] = $value;
        Db::exec('UPDATE sites SET settings = ?, updated_at = ? WHERE id = ?', [J::enc($s), J::now(), $siteId]);
    }
}

<?php
namespace App\Support;

use Firebase\JWT\JWT as FJwt;
use Firebase\JWT\Key;
use Throwable;

/** 只用 HS256，驗證時固定演算法（防 alg 置換攻擊） */
final class Jwt
{
    public static function secret(): string { return (string) config('zz.jwt_secret'); }

    public static function sign(array $claims, int $ttlSeconds, string $sub): string
    {
        $now = time();
        return FJwt::encode($claims + ['sub' => $sub, 'iat' => $now, 'exp' => $now + $ttlSeconds], self::secret(), 'HS256');
    }

    public static function verify(?string $token): ?array
    {
        if (!$token || strlen($token) > 2048) return null;
        try {
            return (array) FJwt::decode($token, new Key(self::secret(), 'HS256'));
        } catch (Throwable) {
            return null;
        }
    }
}

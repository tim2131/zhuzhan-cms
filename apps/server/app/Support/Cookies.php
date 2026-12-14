<?php
namespace App\Support;

use Symfony\Component\HttpFoundation\Cookie;

/** cookie：SameSite=Lax、正式環境 Secure；登入憑證 httpOnly（JS 讀不到，防 XSS 竊取） */
final class Cookies
{
    public const SANDBOX = 'zz_sbx';
    public const SESSION = 'zz_sid';
    public const CSRF = 'zz_csrf';
    public const OTP = 'zz_otp';

    public static function set(string $name, string $value, int $maxAgeSeconds, bool $httpOnly = true): void
    {
        Ctx::get()->cookies[$name] = Cookie::create($name, $value, time() + $maxAgeSeconds, '/', null, (bool) config('zz.cookie_secure'), $httpOnly, true, Cookie::SAMESITE_LAX);
    }

    public static function clear(string $name): void
    {
        Ctx::get()->cookies[$name] = Cookie::create($name, '', 1, '/', null, (bool) config('zz.cookie_secure'), true, true, Cookie::SAMESITE_LAX);
    }
}

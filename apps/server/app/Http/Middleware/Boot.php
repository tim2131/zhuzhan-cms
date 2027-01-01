<?php
namespace App\Http\Middleware;

use App\Services\Auth;
use App\Services\Sandbox;
use App\Support\ApiError;
use App\Support\Cookies;
use App\Support\Ctx;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** 每個 API 請求：找出訪客沙盒 → 登入者 → 不安全的方法（POST/PUT/DELETE）檢查 CSRF */
class Boot
{
    public function handle(Request $request, Closure $next): Response
    {
        $ctx = Ctx::get();
        $id = $request->cookies->get(Cookies::SANDBOX);
        if (is_string($id) && preg_match('/^[A-Za-z0-9_-]{22}$/', $id) && ($sbx = Sandbox::find($id))) {
            $ctx->sandbox = $sbx;
            // 每分鐘最多更新一次最後使用時間，避免每個請求都寫入
            if (time() - $sbx['lastSeen'] > 60) Sandbox::touch($sbx['id']);
        }
        $token = $request->cookies->get(Cookies::SESSION);
        $want = $request->headers->get('x-site');
        Auth::load(is_string($token) ? $token : null, is_string($want) && preg_match('/^[a-z0-9-]{1,40}$/', $want) ? $want : null);
        if (!in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true)) self::csrf($request);
        return $next($request);
    }

    /** CSRF：雙重提交（cookie 與標頭需一致，固定時間比較）＋檢查來源網域 */
    private static function csrf(Request $r): void
    {
        $origin = $r->headers->get('origin');
        if ($origin && !in_array(rtrim($origin, '/'), config('zz.cors_origins'), true) && $origin !== $r->getSchemeAndHttpHost()) {
            throw new ApiError(403, '不允許的來源', 'BAD_ORIGIN');
        }
        $cookie = $r->cookies->get(Cookies::CSRF);
        $header = $r->headers->get('x-csrf-token');
        if (!is_string($cookie) || !is_string($header) || strlen($cookie) !== 43 || !hash_equals($cookie, $header)) {
            throw new ApiError(403, '安全驗證失敗，請重新整理頁面', 'CSRF');
        }
    }

    public static function issueCsrf(Request $r): string
    {
        $t = $r->cookies->get(Cookies::CSRF);
        if (!is_string($t) || !preg_match('/^[A-Za-z0-9_-]{43}$/', $t)) {
            $t = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
            Cookies::set(Cookies::CSRF, $t, Sandbox::ttl(), false);
        }
        return $t;
    }
}

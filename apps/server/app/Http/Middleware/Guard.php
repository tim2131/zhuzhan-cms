<?php
namespace App\Http\Middleware;

use App\Support\ApiError;
use App\Support\Ctx;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * 最外層：資安標頭、請求編號、內容大小與 JSON 格式檢查、回寫 cookie。
 * API 只回 JSON，CSP 設成最嚴格（不允許載入任何東西），即使被當成網頁打開也無法執行內容。
 */
class Guard
{
    public function handle(Request $request, Closure $next): Response
    {
        $id = (string) Str::uuid();
        if (function_exists('header_remove')) header_remove('X-Powered-By');
        $max = $request->is('api/panel/media/upload') || $request->is('api/panel/ai/assist') ? 5 * 1024 * 1024 : 1024 * 1024;
        $len = (int) $request->headers->get('content-length', '0');
        if ($len > $max) {
            $response = response()->json((new ApiError(413, '資料量過大', 'TOO_LARGE'))->toArray(), 413);
        } elseif ($request->isJson() && !in_array($request->method(), ['GET', 'HEAD'], true) && trim($request->getContent()) !== '' && json_decode($request->getContent()) === null && json_last_error() !== JSON_ERROR_NONE) {
            $response = response()->json((new ApiError(400, '資料格式不正確', 'BAD_JSON'))->toArray(), 400);
        } else {
            $response = $next($request);
        }
        foreach (Ctx::get()->cookies as $c) $response->headers->setCookie($c);
        $h = $response->headers;
        $h->set('X-Request-Id', $id);
        $h->set('X-Content-Type-Options', 'nosniff');
        $h->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        $h->set('X-Frame-Options', 'SAMEORIGIN');
        $h->set('Cross-Origin-Opener-Policy', 'same-origin');
        $h->set('Cross-Origin-Resource-Policy', 'same-origin');
        $h->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        if (!$h->has('Content-Security-Policy')) $h->set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        if (config('zz.cookie_secure')) $h->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        // 有個人資料的 API 回應不讓瀏覽器或中間代理快取
        if (!$h->has('Cache-Control') || str_contains((string) $h->get('Cache-Control'), 'no-cache, private')) $h->set('Cache-Control', 'no-store');
        return $response;
    }
}

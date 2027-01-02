<?php
namespace App\Http\Middleware;

use App\Support\ApiError;
use App\Support\Ctx;
use App\Support\Ip;
use Closure;
use Illuminate\Cache\RateLimiter;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * 依 IP 限制請求次數（IPv6 以 /56 網段計算，避免換位址繞過）。
 * read（只是看）：每分鐘 1200 次，同一間公司、學校共用一個 IP 也夠用；api（會改資料）：每分鐘 300 次；login：每 15 分鐘 20 次（帳號另有連續失敗鎖定）；sandbox：每小時建立 30 個示範環境；ai：每小時 30 次
 */
class Throttle
{
    private const RULES = [
        'read' => [1200, 60, '現在瀏覽的人比較多，請等幾秒再試'],
        'api' => [300, 60, '請求太頻繁，請稍後再試'],
        'login' => [20, 900, '登入嘗試次數過多，請 15 分鐘後再試'],
        'sandbox' => [30, 3600, '建立示範環境太頻繁，請稍後再試'],
        'csp' => [60, 60, '請求太頻繁'],
        'ai' => [30, 3600, 'AI 助手使用太頻繁，請稍後再試'],
    ];

    public function __construct(private RateLimiter $limiter) {}

    public static function key(Request $r): string
    {
        $ip = Ip::client($r);
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $bin = inet_pton($ip);
            $ip = bin2hex(substr($bin, 0, 7)) . '::/56';
        }
        return $ip;
    }

    public function handle(Request $request, Closure $next, string $name = 'api'): Response
    {
        if (app()->environment('testing')) return $next($request);
        if ($name === 'api' && $request->isMethodSafe()) $name = 'read';
        [$limit, $window, $msg] = self::RULES[$name];
        if ($name === 'read' && !app()->isProduction()) $limit = 6000; // 本機自動測試一次看很多頁
        if ($name === 'sandbox') {
            // 已經有示範環境的訪客不算；非正式環境放寬，方便測試
            if (Ctx::get()->sandbox) return $next($request);
            if (!app()->isProduction()) $limit = 600;
        }
        $key = "zz:{$name}:" . self::key($request);
        if ($this->limiter->tooManyAttempts($key, $limit)) {
            $retry = $this->limiter->availableIn($key);
            return response()->json((new ApiError(429, $msg, 'RATE_LIMIT'))->toArray(), 429, ['Retry-After' => $retry, 'RateLimit-Policy' => "{$limit};w={$window}"]);
        }
        $this->limiter->hit($key, $window);
        $response = $next($request);
        $response->headers->set('RateLimit', sprintf('limit=%d, remaining=%d, reset=%d', $limit, max(0, $limit - $this->limiter->attempts($key)), $this->limiter->availableIn($key)));
        return $response;
    }
}

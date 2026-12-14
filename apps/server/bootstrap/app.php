<?php

use App\Http\Middleware\Boot;
use App\Http\Middleware\Guard;
use App\Http\Middleware\Need;
use App\Http\Middleware\Throttle;
use App\Support\ApiError;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // 只有 API：不使用 session、cookie 加密與 Laravel 內建的 CSRF（改用自己的雙重提交，見 Boot）
        $middleware->group('api', [Guard::class, Throttle::class.':api', Boot::class]);
        $middleware->alias(['need' => Need::class, 'throttle.zz' => Throttle::class]);
        // 部署在 Render 的負載平衡器後面：信任它轉送的 X-Forwarded-*（只取最右邊由代理加上的那一個 IP）
        $middleware->trustProxies(at: env('TRUSTED_PROXIES') ?: null);
        $middleware->remove(\Illuminate\Http\Middleware\ValidatePostSize::class);
        $middleware->remove(\Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull::class);
        $middleware->remove(\Illuminate\Foundation\Http\Middleware\TrimStrings::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport([ApiError::class]);
        $exceptions->render(function (Throwable $e, Request $request) {
            if ($e instanceof ApiError) return response()->json($e->toArray(), $e->status);
            if ($e instanceof NotFoundHttpException || $e instanceof MethodNotAllowedHttpException) {
                return response()->json(['error' => ['code' => 'NOT_FOUND', 'message' => '找不到這個 API']], 404);
            }
            if ($e instanceof HttpExceptionInterface && $e->getStatusCode() < 500) {
                return response()->json(['error' => ['code' => 'ERROR', 'message' => '請求無法處理']], $e->getStatusCode());
            }
            // 不把內部錯誤細節回傳給使用者（錯誤本身會寫進伺服器日誌）
            report($e);
            return response()->json(['error' => ['code' => 'INTERNAL', 'message' => '系統發生錯誤，請稍後再試']], 500);
        });
    })->create();

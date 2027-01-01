<?php
// 築站 API 路由：和 Node 版完全相同的網址與行為（前端不用改）
// 每個請求都會經過 api 群組：資安標頭 → 限流 → 沙盒／登入／CSRF（見 bootstrap/app.php）

use App\Http\Controllers\AuthController as A;
use App\Http\Controllers\Panel\AiController as AI;
use App\Http\Controllers\Panel\ContentsController as C;
use App\Http\Controllers\Panel\MediaController as M;
use App\Http\Controllers\Panel\NavFeedsController as N;
use App\Http\Controllers\Panel\SitesController as S;
use App\Http\Controllers\Panel\SystemController as Y;
use App\Http\Controllers\Panel\TemplatesController as T;
use App\Http\Controllers\Panel\TermsController as G;
use App\Http\Controllers\Panel\UsersController as U;
use App\Http\Controllers\PublicController as P;
use App\Http\Middleware\Boot;
use App\Http\Middleware\Throttle;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;

// 健康檢查（Render 與排程喚醒用）：不建立沙盒、不計入限流。v 是線上跑的版本（Git 的前 7 碼），推上去之後看這裡就知道更新好了沒
Route::get('/health', function () {
    DB::select('SELECT 1');
    return ['ok' => true, 'v' => substr((string) config('zz.version'), 0, 7)];
})->withoutMiddleware([Boot::class, Throttle::class.':api']);

// CSP 違規回報：瀏覽器直接送出，不帶 CSRF；每分鐘最多 60 筆，只寫伺服器日誌
Route::post('/csp-report', function () {
    $d = json_decode(substr((string) request()->getContent(), 0, 16384), true) ?: [];
    $r = $d['csp-report'] ?? $d;
    Log::warning('CSP 違規', ['doc' => mb_substr((string) ($r['document-uri'] ?? ''), 0, 200), 'blocked' => mb_substr((string) ($r['blocked-uri'] ?? ''), 0, 200), 'directive' => mb_substr((string) ($r['violated-directive'] ?? $r['effective-directive'] ?? ''), 0, 80)]);
    return response()->noContent();
})->withoutMiddleware([Boot::class])->middleware('throttle.zz:csp');

/* ------------------------------------------------------------ 進站與帳號 */
Route::get('/session', [A::class, 'session'])->middleware('throttle.zz:sandbox');
Route::post('/auth/logout', [A::class, 'logout']);
Route::middleware(['throttle.zz:login', 'need:sandbox'])->group(function () {
    Route::post('/auth/login', [A::class, 'login']);
    Route::post('/auth/otp', [A::class, 'otp']);
    Route::post('/auth/forgot', [A::class, 'forgot']);
});
Route::middleware('need:auth')->group(function () {
    Route::get('/auth/me', [A::class, 'me_']);
    Route::post('/auth/switch-site', [A::class, 'switchSite']);
    Route::put('/auth/profile', [A::class, 'profile']);
    Route::put('/auth/password', [A::class, 'password']);
});
Route::post('/sandbox/reset', [A::class, 'reset'])->middleware('need:sandbox');

/* ------------------------------------------------------------ 前台 */
Route::middleware('need:sandbox')->group(function () {
    Route::prefix('pub/{site}')->where(['site' => '[A-Za-z0-9-]{1,40}', 'id' => '[0-9]{1,10}'])->group(function () {
        Route::get('/site', [P::class, 'site']);
        Route::get('/page', [P::class, 'page']);
        Route::get('/post/{id}', [P::class, 'post']);
        Route::post('/unlock/{id}', [P::class, 'unlock'])->middleware('throttle.zz:login');
        Route::post('/view/{id}', [P::class, 'view']);
        Route::get('/posts', [P::class, 'posts']);
        Route::get('/search', [P::class, 'search']);
        Route::get('/nav/{id}', [P::class, 'nav']);
        Route::get('/feed/{id}', [P::class, 'feed']);
        Route::get('/site-news', [P::class, 'siteNews']);
        Route::get('/sitemap.xml', [P::class, 'sitemap']);
    });
    Route::get('/media/{id}/file', [M::class, 'file'])->where('id', '[0-9]{1,10}');
});

/* ------------------------------------------------------------ 後台：一律要登入；需要強制改密碼時只能用個人專區 */
Route::prefix('panel')->middleware('need:panel')->group(function () {
    // 頁面、文章
    Route::get('/contents', [C::class, 'index']);
    Route::get('/contents/lookup', [C::class, 'lookup']);
    Route::post('/contents/bulk', [C::class, 'bulk']);
    Route::post('/contents/empty-trash', [C::class, 'emptyTrash']);
    Route::post('/contents', [C::class, 'store']);
    Route::get('/contents/{id}', [C::class, 'show']);
    Route::put('/contents/{id}', [C::class, 'update']);
    Route::post('/contents/{id}/submit', [C::class, 'submit']);
    Route::post('/contents/{id}/approve', [C::class, 'approve']);
    Route::post('/contents/{id}/reject', [C::class, 'reject']);
    Route::post('/contents/{id}/duplicate', [C::class, 'duplicate']);
    Route::get('/contents/{id}/revisions', [C::class, 'revisions']);
    Route::get('/contents/{id}/revisions/{rid}', [C::class, 'revision']);
    Route::post('/contents/{id}/revisions/{rid}/restore', [C::class, 'restore']);
    // 分類與標籤
    Route::get('/terms', [G::class, 'index']);
    Route::middleware('need:perm,term.manage')->group(function () {
        Route::post('/terms', [G::class, 'store']);
        Route::post('/terms/delete', [G::class, 'destroy']);
        Route::put('/terms/{id}', [G::class, 'update']);
    });
    // 模板、頁首頁尾
    Route::get('/templates', [T::class, 'index']);
    Route::get('/layout', [T::class, 'layout']);
    Route::post('/templates', [T::class, 'store']);
    Route::post('/templates/status', [T::class, 'status']);
    Route::post('/templates/delete', [T::class, 'destroy']);
    Route::get('/templates/{id}', [T::class, 'show']);
    Route::put('/templates/{id}', [T::class, 'update']);
    Route::post('/templates/{id}/duplicate', [T::class, 'duplicate']);
    Route::get('/templates/{id}/revisions', [T::class, 'revisions']);
    Route::get('/templates/{id}/revisions/{rid}', [T::class, 'revision']);
    Route::post('/templates/{id}/revisions/{rid}/restore', [T::class, 'restore']);
    // 媒體
    Route::get('/media', [M::class, 'index']);
    Route::post('/media/upload', [M::class, 'upload']);
    Route::post('/media/delete', [M::class, 'destroy']);
    Route::get('/media/{id}', [M::class, 'show']);
    Route::put('/media/{id}', [M::class, 'update']);
    // 導覽列、橫幅、跑馬燈
    Route::middleware('need:perm,nav.manage')->group(function () {
        Route::get('/navbars', [N::class, 'navIndex']);
        Route::post('/navbars', [N::class, 'navStore']);
        Route::post('/navbars/delete', [N::class, 'navDestroy']);
        Route::get('/navbars/{id}', [N::class, 'navShow']);
        Route::put('/navbars/{id}', [N::class, 'navUpdate']);
    });
    Route::get('/feeds', [N::class, 'feedIndex']);
    Route::post('/feeds', [N::class, 'feedStore']);
    Route::post('/feeds/delete', [N::class, 'feedDestroy']);
    Route::get('/feeds/{id}', [N::class, 'feedShow']);
    Route::put('/feeds/{id}', [N::class, 'feedUpdate']);
    // 使用者、使用者設定、權限
    Route::get('/users', [U::class, 'index'])->middleware('need:perm,user.view');
    Route::get('/users-export', [U::class, 'export'])->middleware('need:perm,user.io');
    Route::post('/users-import', [U::class, 'import'])->middleware('need:perm,user.io');
    Route::middleware('need:perm,user.manage')->group(function () {
        Route::post('/users', [U::class, 'store']);
        Route::post('/users/batch', [U::class, 'batch']);
        Route::post('/users/delete', [U::class, 'destroy']);
        Route::put('/users/{id}', [U::class, 'update']);
        Route::post('/users/{id}/reset-password', [U::class, 'resetPassword']);
    });
    Route::get('/users/{id}', [U::class, 'show'])->middleware('need:perm,user.view');
    Route::get('/settings/users', [U::class, 'settings'])->middleware('need:perm,user.setting');
    Route::put('/settings/users', [U::class, 'saveSettings'])->middleware('need:perm,user.setting');
    Route::get('/permissions', [U::class, 'permissions'])->middleware('need:perm,permission.view');
    Route::put('/permissions', [U::class, 'savePermissions'])->middleware('need:perm,permission.edit');
    Route::post('/permissions/reset', [U::class, 'resetPermissions'])->middleware('need:perm,permission.edit');
    // 操作記錄、網站設定、樣式、快取、儀表板、區塊
    Route::get('/logs', [Y::class, 'logs'])->middleware('need:perm,log.view');
    Route::get('/logs-export', [Y::class, 'logsExport'])->middleware('need:perm,log.export');
    Route::get('/settings/web', [Y::class, 'web'])->middleware('need:perm,setting.web');
    Route::put('/settings/web', [Y::class, 'saveWeb'])->middleware('need:perm,setting.web');
    Route::get('/settings/style', [Y::class, 'style'])->middleware('need:perm,setting.style');
    Route::get('/settings/style/history/{i}', [Y::class, 'styleHistory'])->middleware('need:perm,setting.style');
    Route::put('/settings/style', [Y::class, 'saveStyle'])->middleware('need:perm,setting.style');
    Route::post('/cache/clear', [Y::class, 'clearCache'])->middleware('need:perm,setting.cache');
    Route::get('/dashboard', [Y::class, 'dashboard']);
    Route::get('/blocks', [Y::class, 'blocks']);
    Route::post('/blocks', [Y::class, 'blockStore']);
    Route::post('/blocks/{id}/delete', [Y::class, 'blockDestroy']);
    // 多站台、元件管理、編輯器設定
    Route::middleware('need:perm,tenant.manage')->group(function () {
        Route::get('/sites', [S::class, 'index']);
        Route::post('/sites', [S::class, 'store']);
        Route::post('/sites/delete', [S::class, 'destroy']);
        Route::put('/sites/{id}', [S::class, 'update']);
    });
    Route::get('/components', [S::class, 'components'])->middleware('need:perm,component.manage');
    Route::put('/components', [S::class, 'saveComponents'])->middleware('need:perm,component.manage');
    Route::get('/editor/config', [S::class, 'editorConfig']);
    // AI 助手：每個 IP 每小時另有上限（訪客與全站的次數在 Ai 服務裡計算）
    Route::get('/ai/catalog', [AI::class, 'catalog']);
    Route::get('/ai/recent', [AI::class, 'recent']);
    Route::post('/ai/assist', [AI::class, 'assist'])->middleware('throttle.zz:ai');
    Route::get('/ai/jobs/{id}', [AI::class, 'job']);
});

// 其他 /api 網址一律回 JSON 404
Route::any('/{any}', fn () => response()->json(['error' => ['code' => 'NOT_FOUND', 'message' => '找不到這個 API']], 404))->where('any', '.*');

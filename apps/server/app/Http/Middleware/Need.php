<?php
namespace App\Http\Middleware;

use App\Support\ApiError;
use App\Support\Ctx;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * 存取檢查：need:sandbox 要有示範環境；need:auth 要登入；need:panel 要登入且不需強制改密碼；
 * need:perm,a,b 任一權限符合即可
 */
class Need
{
    public function handle(Request $request, Closure $next, string $what, string ...$perms): Response
    {
        $ctx = Ctx::get();
        $ctx->sbx();
        if ($what === 'auth' || $what === 'panel' || $what === 'perm') {
            if (!$ctx->user) throw ApiError::unauthorized();
            if ($what !== 'auth' && $ctx->user['mustChange']) throw new ApiError(403, '請先變更密碼才能繼續使用', 'MUST_CHANGE_PASSWORD');
            if ($what !== 'auth' && $ctx->siteGone) throw new ApiError(409, '找不到你正在管理的站台（可能已經刪除，或換了登入帳號），已經幫你回到原本的站台', 'SITE_GONE');
            if ($what === 'perm') $ctx->need(...$perms);
        }
        return $next($request);
    }
}

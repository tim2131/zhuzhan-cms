<?php

namespace App\Providers;

use App\Support\Ctx;
use Illuminate\Support\ServiceProvider;
use RuntimeException;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // 每個請求一份狀態（沙盒、登入者、站台、要回寫的 cookie）
        $this->app->scoped(Ctx::class, fn () => new Ctx());
    }

    public function boot(): void
    {
        // 簽章密鑰：正式環境處理請求時必須設定且夠強，否則拒絕服務（建置映像時的指令列不檢查）
        $secret = (string) config('zz.jwt_secret');
        if ($this->app->isProduction() && !$this->app->runningInConsole() && (strlen($secret) < 32 || str_starts_with($secret, 'dev-only'))) {
            throw new RuntimeException('JWT_SECRET 太弱：正式環境請設定至少 32 字元的隨機字串');
        }
        if ($secret === '') config(['zz.jwt_secret' => 'dev-only-secret-change-me-please']);
    }
}

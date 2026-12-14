<?php

use App\Services\Sandbox;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

// 清除閒置超過期限的訪客沙盒（建立新沙盒時也會順便清理，沒有排程器的主機也不會堆積）
Artisan::command('zz:purge', function () {
    $this->info('已清除 ' . Sandbox::purge() . ' 個過期的示範環境');
})->purpose('清除過期的訪客示範環境');

Schedule::command('zz:purge')->hourly();

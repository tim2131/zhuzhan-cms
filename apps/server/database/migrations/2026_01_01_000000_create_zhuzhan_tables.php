<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// 資料表結構和 Node 版共用同一份 SQL（database/schema/001_init.sql），兩個版本的資料庫完全相容
return new class extends Migration
{
    public function up(): void
    {
        $sql = file_get_contents(database_path('schema/001_init.sql'));
        $sql = preg_replace('/^\s*--.*$/m', '', $sql);
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) DB::unprepared($stmt);
    }

    public function down(): void
    {
        foreach (['failed_jobs', 'logs', 'site_components', 'feed_items', 'feeds', 'nav_items', 'navbars', 'blocks', 'templates', 'revisions', 'content_tags', 'contents', 'terms', 'media', 'otp_codes', 'users', 'sites', 'counters', 'sandboxes'] as $t) DB::statement("DROP TABLE IF EXISTS {$t}");
    }
};

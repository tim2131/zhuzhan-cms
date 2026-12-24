<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// 分類頁的文章數量、依分類篩選：補上索引，資料變多時查詢不會變慢
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasIndex('contents', 'idx_category')) DB::statement('ALTER TABLE contents ADD KEY idx_category (category_id, deleted_at)');
    }

    public function down(): void
    {
        if (Schema::hasIndex('contents', 'idx_category')) DB::statement('ALTER TABLE contents DROP KEY idx_category');
    }
};

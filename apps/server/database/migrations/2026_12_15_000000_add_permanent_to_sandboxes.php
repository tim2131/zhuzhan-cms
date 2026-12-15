<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// 正式模式：站長的資料放在「永久」的沙盒，不會到期、不會被清除、不能重設
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('sandboxes', 'permanent')) DB::statement('ALTER TABLE sandboxes ADD COLUMN permanent TINYINT(1) NOT NULL DEFAULT 0');
    }

    public function down(): void
    {
        if (Schema::hasColumn('sandboxes', 'permanent')) DB::statement('ALTER TABLE sandboxes DROP COLUMN permanent');
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// AI 助手的排隊與進度：前端輪詢顯示「前面還有 N 人」「已產生約 N 字」；一小時後自動清掉
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
CREATE TABLE IF NOT EXISTS ai_jobs (
  seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id VARCHAR(40) NOT NULL,
  sandbox_id CHAR(22) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'queued',
  chars INT UNSIGNED NOT NULL DEFAULT 0,
  model VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (seq),
  UNIQUE KEY uq_ai_jobs_id (id),
  KEY idx_ai_jobs_status (status, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
SQL);
    }

    public function down(): void
    {
        DB::statement('DROP TABLE IF EXISTS ai_jobs');
    }
};

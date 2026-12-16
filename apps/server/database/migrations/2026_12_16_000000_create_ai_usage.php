<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// AI 助手的使用紀錄：計算每位訪客的次數上限，也是「AI 使用紀錄」的資料來源（不存提示詞內容）
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
CREATE TABLE IF NOT EXISTS ai_usage (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NULL,
  provider VARCHAR(20) NOT NULL,
  model VARCHAR(80) NOT NULL,
  prompt_version VARCHAR(20) NOT NULL DEFAULT '',
  ok TINYINT(1) NOT NULL DEFAULT 0,
  ms INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ai_sbx_time (sandbox_id, created_at),
  CONSTRAINT fk_ai_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
SQL);
    }

    public function down(): void
    {
        DB::statement('DROP TABLE IF EXISTS ai_usage');
    }
};

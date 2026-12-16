<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// 圖片的縮小版（WebP，寬 640／1280／1920）：第一次有人用到才產生並存起來；原圖換掉後依 src_etag 判斷重做
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
CREATE TABLE IF NOT EXISTS media_variants (
  media_id INT UNSIGNED NOT NULL,
  width SMALLINT UNSIGNED NOT NULL,
  src_etag CHAR(32) NOT NULL,
  mime VARCHAR(30) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (media_id, width),
  CONSTRAINT fk_mv_media FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
SQL);
    }

    public function down(): void
    {
        DB::statement('DROP TABLE IF EXISTS media_variants');
    }
};

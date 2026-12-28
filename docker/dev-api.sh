#!/bin/sh
# 開發模式啟動 API：安裝套件（composer.lock 有變動才重裝）→ 建立資料表 → 啟動。改 PHP 檔案存檔後，下一個請求就是新的
set -e
cd /app
export COMPOSER_ALLOW_SUPERUSER=1
sum=$(sha1sum composer.lock | cut -d' ' -f1)
if [ "$(cat vendor/.lock-sum 2>/dev/null)" != "$sum" ]; then
  composer install --prefer-dist --no-interaction --no-progress
  echo "$sum" > vendor/.lock-sum
fi
mkdir -p storage/logs storage/framework/cache/data storage/framework/views storage/framework/sessions bootstrap/cache
# 正式版留下的設定快取會蓋掉這裡的環境變數，開發時一律清掉
rm -f bootstrap/cache/config.php bootstrap/cache/routes-v7.php
php artisan migrate --force --no-interaction
exec frankenphp php-server --root public/ --listen :4200

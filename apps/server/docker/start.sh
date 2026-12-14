#!/bin/sh
# 容器啟動：快取設定與路由（啟動快、每個請求少讀檔）→ 建立資料表（已存在就略過）→ 啟動 FrankenPHP
set -e
cd /app
# Laravel 需要 APP_KEY（本專案不加密 cookie，只用於框架內部）；沒設定就產生一次性的
[ -n "$APP_KEY" ] || export APP_KEY="base64:$(head -c 32 /dev/urandom | base64)"
php artisan config:cache --no-interaction
php artisan route:cache --no-interaction
php artisan migrate --force --no-interaction
exec frankenphp run --config /etc/caddy/Caddyfile

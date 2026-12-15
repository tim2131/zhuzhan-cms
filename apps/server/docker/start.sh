#!/bin/sh
# 容器啟動：快取設定與路由（啟動快、每個請求少讀檔）→ 建立資料表（已存在就略過）→ 啟動 FrankenPHP
set -e
cd /app
# Laravel 需要 APP_KEY（本專案不加密 cookie，只用於框架內部）；沒設定就產生一次性的
[ -n "$APP_KEY" ] || export APP_KEY="base64:$(head -c 32 /dev/urandom | base64)"
php artisan config:cache --no-interaction
php artisan route:cache --no-interaction
php artisan migrate --force --no-interaction
# 保持清醒：Render 免費方案閒置 15 分鐘會休眠，休眠後第一次開啟要等將近 1 分鐘。
# 服務醒著時每 10 分鐘經由對外網址打一次健康檢查（算是外部流量），就不會再休眠。
# 一個月最多 744 小時，在 Render 每月 750 小時的免費額度內（帳號裡只有這一個免費服務）。KEEP_ALIVE=0 可關閉
if [ -n "$RENDER_EXTERNAL_URL" ] && [ "${KEEP_ALIVE:-1}" = "1" ]; then
  ( while true; do sleep 600; php -r '@file_get_contents(rtrim(getenv("RENDER_EXTERNAL_URL"), "/") . "/api/health");' >/dev/null 2>&1 || true; done ) &
fi
exec frankenphp run --config /etc/caddy/Caddyfile

# syntax=docker/dockerfile:1
# 築站 API（Laravel 13＋FrankenPHP）。建置時以專案根目錄為 context：
#   docker build -f apps/server/Dockerfile .
# 同一個映像也會提供前台與後台的靜態檔（/api 以外的網址），只部署 Render 也能完整使用；
# 正式環境另外把前端放在 Vercel（不會休眠），/api 由 Vercel 轉送過來

# ---- 1. 前端：React＋Vite 建置
FROM node:22-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @zz/web --workspace @zz/shared --include-workspace-root --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @zz/web

# ---- 2. PHP 套件（不含開發用套件）
FROM composer:2 AS vendor
WORKDIR /app
COPY apps/server/composer.json apps/server/composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --no-progress
COPY apps/server ./
RUN composer dump-autoload --optimize --classmap-authoritative --no-dev

# ---- 3. 執行環境
FROM dunglas/frankenphp:1-php8.3-bookworm
# 官方映像替 frankenphp 加了「可綁 80 埠」的檔案能力（file capability）；
# Render 等平台以 no_new_privs 執行非 root 程式時，帶能力的執行檔會被拒絕（Operation not permitted）。
# 我們只聽 10000 埠用不到它，複製一份不帶能力的執行檔取代原檔
RUN install-php-extensions pdo_mysql opcache intl gd exif \
 && cp /usr/local/bin/frankenphp /usr/local/bin/frankenphp.plain \
 && mv -f /usr/local/bin/frankenphp.plain /usr/local/bin/frankenphp \
 && chmod 0755 /usr/local/bin/frankenphp \
 && useradd --create-home --uid 10001 app \
 && mkdir -p /data/caddy /config/caddy \
 && chown -R app:app /data /config
COPY apps/server/docker/php.ini /usr/local/etc/php/conf.d/zz.ini
COPY apps/server/docker/Caddyfile /etc/caddy/Caddyfile
COPY --chown=app:app --from=vendor /app /app
COPY --chown=app:app --from=web /src/apps/web/dist /app/web
COPY --chown=app:app apps/server/docker/start.sh /usr/local/bin/zz-start
RUN chmod +x /usr/local/bin/zz-start && rm -f /app/.env
ENV APP_ENV=production APP_DEBUG=false DB_CONNECTION=mysql LOG_CHANNEL=stderr LOG_LEVEL=warning CACHE_STORE=file SESSION_DRIVER=array QUEUE_CONNECTION=sync \
    COOKIE_SECURE=true TRUSTED_PROXIES=* MYSQL_ATTR_SSL_CA=/etc/ssl/certs/ca-certificates.crt PORT=10000
WORKDIR /app
# 不用 root 執行
USER app
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD php -r "exit(@file_get_contents('http://127.0.0.1:'.getenv('PORT').'/api/health') ? 0 : 1);"
CMD ["zz-start"]

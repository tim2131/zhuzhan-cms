# 築站 API 開發用映像：和正式版同一個 FrankenPHP＋PHP 8.3，多了 Composer；程式碼由 docker-compose.dev.yml 掛載進來
FROM dunglas/frankenphp:1-php8.3-bookworm
RUN install-php-extensions pdo_mysql opcache intl gd exif zip
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
COPY docker/dev-api.sh /usr/local/bin/zz-dev
RUN chmod +x /usr/local/bin/zz-dev
WORKDIR /app
CMD ["zz-dev"]

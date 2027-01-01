<?php
// 跨網域：只允許設定的前端網址，並允許帶 cookie（正式環境前端透過 Vercel 轉送，屬於同網域，通常用不到）
return [
    'paths' => ['api/*'],
    'allowed_methods' => ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    'allowed_origins' => config('zz.cors_origins', []) ?: array_values(array_filter(array_map(fn ($s) => rtrim(trim($s), '/'), explode(',', (string) env('CORS_ORIGINS', 'http://localhost:5173'))))),
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['Content-Type', 'X-CSRF-Token', 'X-Panel-Path', 'X-Site', 'X-Filename', 'X-Replace-Id', 'X-Category-Id', 'X-Alt'],
    'exposed_headers' => ['X-Request-Id', 'Content-Disposition'],
    'max_age' => 600,
    'supports_credentials' => true,
];

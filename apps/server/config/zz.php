<?php
// 築站的環境設定：缺少或太弱的設定在正式環境直接拒絕啟動（見 AppServiceProvider）
return [
    // 線上跑的版本：Render 會自動帶入
    'version' => env('RENDER_GIT_COMMIT', 'dev'),
    'jwt_secret' => env('JWT_SECRET', ''),
    'cors_origins' => array_values(array_filter(array_map(fn ($s) => rtrim(trim($s), '/'), explode(',', (string) env('CORS_ORIGINS', 'http://localhost:5173') . ',' . (string) env('RENDER_EXTERNAL_URL', ''))))),
    'cookie_secure' => env('COOKIE_SECURE') !== null ? filter_var(env('COOKIE_SECURE'), FILTER_VALIDATE_BOOL) : env('APP_ENV') === 'production',
    'sandbox_ttl_hours' => (float) env('SANDBOX_TTL_HOURS', 24),
    'max_sandboxes' => (int) env('MAX_SANDBOXES', 500),
    // 平台前面的 CDN 會覆寫、無法偽造的訪客 IP 標頭（逗號分隔）；只在確定一定經過該 CDN 時設定
    'client_ip_headers' => array_values(array_filter(array_map(fn ($s) => strtolower(trim($s)), explode(',', (string) env('CLIENT_IP_HEADER', ''))))),
    // 前端（Vercel）轉送 /api 時帶的共用密鑰：只有帶對密鑰的請求，才相信它提供的訪客 IP
    'edge_secret' => env('EDGE_SECRET', ''),
    // 正式模式（站長）：設了 OWNER_PASSWORD（至少 12 字元）才會啟用；資料永久保存，訪客的示範資料改不到
    'owner_password' => (string) env('OWNER_PASSWORD', ''),
    'owner_account' => (string) env('OWNER_ACCOUNT', 'owner'),
    'bcrypt_cost' => (int) env('BCRYPT_COST', 10),
    'display_timezone' => env('DISPLAY_TIMEZONE', 'Asia/Taipei'),
    // AI 助手：各供應商的金鑰與（選填）固定模型清單；正式環境會 config:cache，程式只能從這裡讀，不能直接 env()
    'ai' => [
        'keys' => ['AI_GEMINI_KEY' => (string) env('AI_GEMINI_KEY', ''), 'AI_GROQ_KEY' => (string) env('AI_GROQ_KEY', ''), 'AI_OPENROUTER_KEY' => (string) env('AI_OPENROUTER_KEY', '')],
        'models' => ['AI_GEMINI_MODELS' => (string) env('AI_GEMINI_MODELS', ''), 'AI_GROQ_MODELS' => (string) env('AI_GROQ_MODELS', ''), 'AI_OPENROUTER_MODELS' => (string) env('AI_OPENROUTER_MODELS', '')],
        'mock' => filter_var(env('AI_MOCK', false), FILTER_VALIDATE_BOOL),
        'global_per_day' => env('AI_GLOBAL_PER_DAY'),
        'max_concurrent' => env('AI_MAX_CONCURRENT'),
    ],
];

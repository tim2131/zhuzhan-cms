// 環境變數集中在這裡驗證；缺少或格式錯誤時直接拒絕啟動
import { randomBytes } from 'node:crypto'
import { z } from 'zod'

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional()

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().url().default('mysql://cta:cta@127.0.0.1:3306/cta'),
  /** 簽發登入憑證的密鑰，正式環境至少 32 字元 */
  JWT_SECRET: z.string().optional(),
  /** 允許跨網域呼叫 API 的前端網址，逗號分隔 */
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  /** 部署在反向代理後面時設為 1，才能取得真實 IP */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  COOKIE_SECURE: bool,
  SANDBOX_TTL_HOURS: z.coerce.number().positive().default(24),
  MAX_SANDBOXES: z.coerce.number().int().positive().default(500),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(120),
  /** 雲端資料庫要求加密連線時設為 true（例如 TiDB Cloud） */
  DB_SSL: bool,
  /** 雲端資料庫提供的 CA 憑證（PEM 內容，換行可寫成 \n） */
  DB_SSL_CA: z.string().optional(),
  /**
   * MySQL 8.4 預設的 caching_sha2_password 在未加密連線時需要取得伺服器公鑰。
   * 只在資料庫與 API 位於同一個私有網路（Docker Compose、CI）時開啟；公開網路請改用 DB_SSL。
   */
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: bool,
  /** 正式環境由 API 一併提供前端靜態檔（React build 的資料夾） */
  WEB_DIST: z.string().optional(),
  /** Render 會自動提供服務的公開網址，直接加進允許來源 */
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  /**
   * 平台前面的 CDN 會覆寫、無法偽造的訪客 IP 標頭，逗號分隔依序嘗試（例如 Render 前面的 Cloudflare 用 cf-connecting-ip）。
   * 只能在確定請求一定經過該 CDN 時設定，否則訪客可以自己帶這個標頭偽造 IP。
   */
  CLIENT_IP_HEADER: z.string().optional(),
  /** 日誌時間使用的時區 */
  APP_TIMEZONE: z.string().default('Asia/Taipei'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error('環境變數設定錯誤：', z.prettifyError(parsed.error))
  process.exit(1)
}
const env = parsed.data

// 簽章密鑰：正式環境沒設定就自動產生隨機值（重啟後要重新登入）；設定了但太弱則拒絕啟動
let jwtSecret = env.JWT_SECRET?.trim() || ''
if (env.NODE_ENV === 'production') {
  if (!jwtSecret) {
    jwtSecret = randomBytes(48).toString('base64url')
    console.warn('未設定 JWT_SECRET，已產生暫時的隨機密鑰；伺服器重啟後所有人需重新登入。')
  } else if (jwtSecret.length < 32 || jwtSecret.startsWith('dev-only')) {
    console.error('JWT_SECRET 太弱：正式環境請設定至少 32 字元的隨機字串')
    process.exit(1)
  }
} else if (!jwtSecret) jwtSecret = 'dev-only-secret-change-me-please'

export const config = {
  ...env,
  JWT_SECRET: jwtSecret,
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  corsOrigins: [...env.CORS_ORIGINS.split(','), env.RENDER_EXTERNAL_URL ?? '']
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean),
  clientIpHeaders: (env.CLIENT_IP_HEADER ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
}

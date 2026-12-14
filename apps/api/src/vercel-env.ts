// Vercel 上的預設環境變數：只需要在 Vercel 設定 DATABASE_URL。
// 這個檔案必須在其他模組（config）之前載入，所以由 vercel.ts 第一個 import。
import { createHash } from 'node:crypto'

const def = (k: string, v: string) => {
  if (!process.env[k]) process.env[k] = v
}
def('NODE_ENV', 'production')
def('DB_SSL', 'true')
def('COOKIE_SECURE', 'true')
def('TRUST_PROXY', '1')
def('CLIENT_IP_HEADER', 'x-real-ip') // Vercel 會覆寫這個標頭，訪客無法偽造
def('MAX_SANDBOXES', '300')
// 沒另外設定 JWT_SECRET 時，由資料庫連線字串（本身就是機密）衍生一組固定密鑰；
// 無伺服器函式可能同時有好幾個執行個體，密鑰必須一致，不能每次隨機產生
if (!process.env.JWT_SECRET && process.env.DATABASE_URL) {
  process.env.JWT_SECRET = createHash('sha256').update(`jwt:${process.env.DATABASE_URL}`).digest('base64url')
}

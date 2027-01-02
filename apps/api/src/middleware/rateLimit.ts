import type { Request } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { config } from '../config'
import { clientIp } from '../lib/ip'

const message = (msg: string) => ({ error: { code: 'RATE_LIMIT', message: msg } })
const skip = () => config.isTest
/** 依訪客真實 IP 計數（IPv6 以 /56 網段計算，避免換位址繞過） */
const keyGenerator = (req: Request) => ipKeyGenerator(clientIp(req))

/** 全部 API：每個 IP 每分鐘，只是看 1200 次（同一間公司、學校共用一個 IP 也夠用），會改資料 300 次 */
const reading = (req: Request) => req.method === 'GET' || req.method === 'HEAD'
export const apiLimiter = rateLimit({
  windowMs: 60e3,
  limit: (req) => (reading(req) ? 1200 : 300),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => (reading(req) ? 'read:' : 'write:') + keyGenerator(req),
  message: message('請求太頻繁，請稍後再試'),
  skip,
})

/** 登入：每個 IP 每 15 分鐘 20 次（帳號另有連續失敗鎖定） */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60e3,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator,
  message: message('登入嘗試次數過多，請 15 分鐘後再試'),
  skip,
})

/** 建立沙盒：每個 IP 每小時 30 個 */
export const sandboxLimiter = rateLimit({
  windowMs: 60 * 60e3,
  limit: config.isProd ? 30 : 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator,
  message: message('建立示範環境太頻繁，請稍後再試'),
  skip: (req) => skip() || !!req.sandbox,
})

// Vercel 入口：前端由 Vercel CDN 直接提供（不會休眠），/api/* 交給這個函式（Express）
// 冷啟動約 1 秒，不會出現 Render 免費方案的黑色喚醒畫面
import './vercel-env'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from './app'
import { migrate } from './db/migrate'
import { logger } from './lib/logger'
import { purgeExpired } from './services/sandbox'

let ready: Promise<void> | null = null
let app: ReturnType<typeof createApp> | null = null
let lastPurge = 0

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // 第一次啟動：資料表遷移
  ready ??= (async () => {
    await migrate()
  })().catch((e) => {
    ready = null
    throw e
  })
  try {
    await ready
  } catch (e) {
    logger.error(e)
    res.statusCode = 503
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: '伺服器暫時無法連線資料庫，請稍後再試' } }))
    return
  }
  app ??= createApp()
  // 每 10 分鐘清一次過期沙盒（原本是 setInterval）
  if (Date.now() - lastPurge > 10 * 60e3) {
    lastPurge = Date.now()
    purgeExpired().catch((e) => logger.error(e))
  }
  app(req as never, res as never)
}

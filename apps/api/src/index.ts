import { createApp } from './app'
import { config } from './config'
import { pool } from './db/pool'
import { migrate } from './db/migrate'
import { logger } from './lib/logger'
import { purgeExpired } from './services/sandbox'

await migrate()
const app = createApp()
const server = app.listen(config.PORT, () => logger.info(`API 已啟動：http://localhost:${config.PORT}`))

// 每 10 分鐘清一次過期沙盒
const timer = setInterval(() => purgeExpired().catch((e) => logger.error(e)), 10 * 60e3)
purgeExpired().catch((e) => logger.error(e))

const shutdown = () => {
  logger.info('關閉中…')
  clearInterval(timer)
  server.close(() => pool.end().then(() => process.exit(0)))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

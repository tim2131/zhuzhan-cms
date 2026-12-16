import express, { Router } from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { config } from './config'
import { pool } from './db/pool'
import { logger } from './lib/logger'
import { loadUser } from './middleware/auth'
import { csrfProtection } from './middleware/csrf'
import { errorHandler, notFoundHandler } from './middleware/error'
import { apiLimiter } from './middleware/rateLimit'
import { loadSandbox, requireSandbox } from './middleware/sandbox'
import { requireAuth, requirePasswordOk } from './middleware/auth'
import { authRouter } from './routes/auth'
import { publicRouter } from './routes/public'
import { contentsRouter } from './routes/panel/contents'
import { mediaFileRouter, mediaRouter } from './routes/panel/media'
import { navfeedsRouter } from './routes/panel/navfeeds'
import { sitesRouter } from './routes/panel/sites'
import { aiRouter } from './routes/panel/ai'
import { systemRouter } from './routes/panel/system'
import { templatesRouter } from './routes/panel/templates'
import { termsRouter } from './routes/panel/terms'
import { usersRouter } from './routes/panel/users'
import rateLimit from 'express-rate-limit'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.TRUST_PROXY)

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID()
        res.setHeader('x-request-id', id)
        return id
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  )
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://player.vimeo.com', 'https://www.google.com'],
          frameAncestors: ["'self'"],
          reportUri: ['/api/csp-report'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: config.cookieSecure ? [] : null,
        },
      },
      strictTransportSecurity: config.cookieSecure ? { maxAge: 31536000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  )
  if (config.cookieSecure) {
    app.use((req, res, next) => {
      if (req.secure || req.path === '/api/health') return next()
      res.redirect(308, 'https://' + req.get('host') + req.originalUrl)
    })
  }
  app.use(cors({ origin: config.corsOrigins, credentials: true }))
  // 編輯器存檔的內容較大（上限 50 萬字元的 HTML），其餘 API 不需要這麼大
  app.use('/api/panel/media/upload', (_req, _res, next) => next())
  // AI 助手的請求可以附圖片（上限 5MB，在路由裡另外解析），其餘 API 1MB
  const json1mb = express.json({ limit: '1mb' })
  app.use((req, res, next) => (req.path === '/api/panel/ai/assist' ? next() : json1mb(req, res, next)))
  app.use(cookieParser())

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  })

  // CSP 違規回報：瀏覽器直接送出，不帶 CSRF；同一個 IP 每分鐘最多 60 筆，只寫伺服器日誌
  app.post('/api/csp-report', rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }), express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: '16kb' }), (req, res) => {
    const r = (req.body?.['csp-report'] ?? req.body) as Record<string, unknown> | undefined
    logger.warn({ csp: { doc: String(r?.['document-uri'] ?? '').slice(0, 200), blocked: String(r?.['blocked-uri'] ?? '').slice(0, 200), directive: String(r?.['violated-directive'] ?? r?.['effective-directive'] ?? '').slice(0, 80) } }, 'CSP 違規')
    res.status(204).end()
  })

  const api = Router()
  api.use(apiLimiter, loadSandbox, loadUser, csrfProtection)
  api.use(authRouter)
  const sbx = Router()
  sbx.use(requireSandbox)
  sbx.use(publicRouter, mediaFileRouter)
  // 後台：一律要登入；需要強制改密碼時只能用個人專區（/auth/*）
  const panel = Router()
  panel.use(requireAuth, requirePasswordOk)
  panel.use(contentsRouter, termsRouter, templatesRouter, mediaRouter, navfeedsRouter, usersRouter, systemRouter, sitesRouter, aiRouter)
  sbx.use('/panel', panel)
  api.use(sbx)
  app.use('/api', api, notFoundHandler)

  // 正式環境：同一個伺服器提供前端，前後端同網域
  const dist = config.WEB_DIST ? resolve(config.WEB_DIST) : null
  if (dist && existsSync(join(dist, 'index.html'))) {
    app.use(
      express.static(dist, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, path) => {
          // HTML、Service Worker、manifest 不能被長期快取，否則更新後使用者拿不到新版
          if (/\.(html|webmanifest)$|sw\.js$/.test(path)) res.setHeader('Cache-Control', 'no-cache')
        },
      }),
    )
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(join(dist, 'index.html'))
    })
  }
  app.use(errorHandler)
  return app
}

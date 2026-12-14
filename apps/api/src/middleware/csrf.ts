// CSRF 防護：雙重提交（cookie 與標頭需一致）＋檢查來源網域
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { config } from '../config'
import { COOKIE, readable } from '../lib/cookies'
import { HttpError } from '../lib/errors'

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export function issueCsrf(req: Request, res: Response) {
  let token = req.cookies?.[COOKIE.csrf]
  if (typeof token !== 'string' || token.length !== 43) {
    token = randomBytes(32).toString('base64url')
    res.cookie(COOKIE.csrf, token, readable(config.SANDBOX_TTL_HOURS * 3600e3))
  }
  return token as string
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next()
  const origin = req.get('origin')
  if (origin && !config.corsOrigins.includes(origin) && origin !== `${req.protocol}://${req.get('host')}`) {
    throw new HttpError(403, '不允許的來源', 'BAD_ORIGIN')
  }
  const cookie = req.cookies?.[COOKIE.csrf]
  const header = req.get('x-csrf-token')
  if (
    typeof cookie !== 'string' ||
    typeof header !== 'string' ||
    cookie.length !== header.length ||
    !timingSafeEqual(Buffer.from(cookie), Buffer.from(header))
  ) {
    throw new HttpError(403, '安全驗證失敗，請重新整理頁面', 'CSRF')
  }
  next()
}

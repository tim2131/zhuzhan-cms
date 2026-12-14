// 依 sbx cookie 找到訪客的沙盒；沒有或已過期就建一個新的
import type { NextFunction, Request, Response } from 'express'
import { config } from '../config'
import { COOKIE, httpOnly } from '../lib/cookies'
import { clientIp } from '../lib/ip'
import { createSandbox, findSandbox, touchSandbox } from '../services/sandbox'

const TTL = () => config.SANDBOX_TTL_HOURS * 3600e3
const SBX_RE = /^[A-Za-z0-9_-]{22}$/

/** 只讀取既有沙盒，不建立（大部分 API 用這個） */
export async function loadSandbox(req: Request, _res: Response, next: NextFunction) {
  const id = req.cookies?.[COOKIE.sandbox]
  if (typeof id === 'string' && SBX_RE.test(id)) {
    const sbx = await findSandbox(id)
    if (sbx) {
      req.sandbox = sbx
      // 每分鐘最多更新一次最後使用時間，避免每個請求都寫入
      if (Date.now() - sbx.lastSeenAt.getTime() > 60e3) await touchSandbox(sbx.id)
    }
  }
  next()
}

/** 確保有沙盒（只用在 GET /api/session） */
export async function ensureSandbox(req: Request, res: Response, next: NextFunction) {
  if (!req.sandbox) {
    req.sandbox = await createSandbox(clientIp(req))
    res.locals.sandboxCreated = true
  }
  res.cookie(COOKIE.sandbox, req.sandbox.id, httpOnly(TTL()))
  next()
}

export function requireSandbox(req: Request, res: Response, next: NextFunction) {
  if (!req.sandbox) {
    res.status(401).json({ error: { code: 'NO_SANDBOX', message: '示範環境已過期，請重新整理頁面' } })
    return
  }
  next()
}

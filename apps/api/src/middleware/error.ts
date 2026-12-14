import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../lib/errors'
import { logger } from '../lib/logger'

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '找不到這個 API' } })
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } })
    return
  }
  // body-parser 的 JSON 格式錯誤、內容過大
  const e = err as { type?: string; status?: number }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_JSON', message: '資料格式不正確' } })
    return
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'TOO_LARGE', message: '資料量過大' } })
    return
  }
  logger.error({ err, url: req.originalUrl }, '未處理的錯誤')
  // 不把內部錯誤細節回傳給使用者
  res.status(500).json({ error: { code: 'INTERNAL', message: '系統發生錯誤，請稍後再試' } })
}

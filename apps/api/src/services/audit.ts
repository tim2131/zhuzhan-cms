// 操作記錄（A.8.15 日誌、A.8.16 監控）：只新增，系統不提供修改與刪除的 API；IP 遮罩後保存（A.8.11）
import type { Request } from 'express'
import { exec, pool, type Db } from '../db/pool'
import { clientIp, maskIp } from '../lib/ip'

export type LogAction = 'auth' | 'io' | 'restore' | 'delete' | 'create' | 'update' | 'other'

export async function audit(req: Request, action: LogAction, message: string, target = '', detail?: unknown, db: Db = pool, siteId?: number) {
  const sid = siteId ?? req.site?.id
  if (!req.sandbox || !sid) return
  await exec(db, 'INSERT INTO logs (sandbox_id, site_id, type, action, user_id, user_name, ip, url, target, message, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    req.sandbox.id, sid, 'web', action, req.user?.id ?? null, (req.user?.name ?? '訪客').slice(0, 60), maskIp(clientIp(req)),
    (req.get('x-panel-path') ?? req.originalUrl).slice(0, 300), target.slice(0, 200), message.slice(0, 300), detail === undefined ? null : JSON.stringify(detail),
  ])
}

// 訪客沙盒：每位訪客第一次進站時建立一份完整的示範網站（3 個站台、帳號、頁面、文章…），閒置超過期限自動清除
import { createHash, randomBytes } from 'node:crypto'
import { config } from '../config'
import { exec, pool, q, tx } from '../db/pool'
import { HttpError } from '../lib/errors'
import { logger } from '../lib/logger'
import { seedSandbox } from './seed'

export { BCRYPT_COST, getDemoHash } from './seed'

export interface Sandbox { id: string; lastSeenAt: Date }

export async function createSandbox(ip: string): Promise<Sandbox> {
  const [{ n }] = await q<{ n: number }>(pool, 'SELECT COUNT(*) AS n FROM sandboxes')
  if (Number(n) >= config.MAX_SANDBOXES) {
    await purgeExpired()
    const [{ n: m }] = await q<{ n: number }>(pool, 'SELECT COUNT(*) AS n FROM sandboxes')
    if (Number(m) >= config.MAX_SANDBOXES) throw new HttpError(503, '目前示範人數較多，請稍後再試', 'BUSY')
  }
  const id = randomBytes(16).toString('base64url')
  // 只存雜湊後的 IP（A.8.11 資料遮罩）
  const ipHash = createHash('sha256').update(ip + config.JWT_SECRET).digest('hex').slice(0, 16)
  await tx(async (conn) => {
    await exec(conn, 'INSERT INTO sandboxes (id, ip_hash) VALUES (?, ?)', [id, ipHash])
    await seedSandbox(conn, id)
  })
  await exec(pool, "INSERT INTO counters (k, n) VALUES ('visits', 1) ON DUPLICATE KEY UPDATE n = n + 1")
  logger.info({ sbx: id.slice(0, 6) }, '建立訪客沙盒')
  return { id, lastSeenAt: new Date() }
}

export async function findSandbox(id: string): Promise<Sandbox | null> {
  const [r] = await q(pool, 'SELECT id, last_seen_at FROM sandboxes WHERE id = ?', [id])
  if (!r) return null
  const last = new Date(String(r.last_seen_at).replace(' ', 'T') + 'Z')
  if (Date.now() - last.getTime() > config.SANDBOX_TTL_HOURS * 3600e3) return null
  return { id: r.id as string, lastSeenAt: last }
}

export const touchSandbox = (id: string) => exec(pool, 'UPDATE sandboxes SET last_seen_at = ? WHERE id = ?', [new Date(), id])

/** 重設示範資料：刪掉這個沙盒的站台（其餘資料表依外鍵連帶刪除）與修訂版本，再重新寫入 */
export async function resetSandbox(id: string) {
  await tx(async (conn) => {
    await exec(conn, 'DELETE FROM revisions WHERE sandbox_id = ?', [id])
    await exec(conn, 'DELETE FROM sites WHERE sandbox_id = ?', [id])
    await seedSandbox(conn, id)
  })
}

export async function purgeExpired() {
  const before = new Date(Date.now() - config.SANDBOX_TTL_HOURS * 3600e3)
  const res = await exec(pool, 'DELETE FROM sandboxes WHERE last_seen_at < ?', [before])
  if (res.affectedRows) logger.info({ count: res.affectedRows }, '已清除過期沙盒')
  return res.affectedRows
}

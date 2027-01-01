// 登入憑證：JWT 放在 httpOnly cookie；閒置時間依站台的「使用者設定」，每次請求都回資料庫確認帳號狀態
// ISO 27001 A.5.15 存取控制、A.5.18 存取權限、A.8.5 安全鑑別
import jwt from 'jsonwebtoken'
import type { NextFunction, Request, Response } from 'express'
import { rolePerms, type Permission, type Role } from '@zz/shared'
import { config } from '../config'
import { exec, pool, q } from '../db/pool'
import { COOKIE, httpOnly } from '../lib/cookies'
import { forbidden, HttpError, unauthorized } from '../lib/errors'
import { getSite } from '../services/site'
import { taipeiToday } from '../services/util'

interface Claims { sub: string; sbx: string; ver: number; site: number; iat: number; idle: number }

/** 閒置登出分鐘數：0 代表不限制，示範版上限 12 小時 */
export const idleMs = (minutes: number) => (minutes > 0 ? minutes : 720) * 60e3

export function issueSession(res: Response, p: { userId: number; ver: number; sbx: string; site: number; idleMinutes: number }) {
  const ttl = idleMs(p.idleMinutes)
  const token = jwt.sign({ sbx: p.sbx, ver: p.ver, site: p.site, idle: p.idleMinutes }, config.JWT_SECRET, {
    subject: String(p.userId), expiresIn: Math.round(ttl / 1000), algorithm: 'HS256',
  })
  res.cookie(COOKIE.session, token, httpOnly(ttl))
}

export const clearSession = (res: Response) => res.clearCookie(COOKIE.session, { path: '/' })

/** 帳號還能不能使用：停用、到期（到期日當天整天仍可登入） */
export function accountProblem(u: Record<string, unknown>) {
  if (u.status !== 'active') return '帳號已停用，請聯絡網站管理者'
  if (u.expires_at && String(u.expires_at).slice(0, 10) < taipeiToday()) return '帳號已超過使用期限，請聯絡網站管理者'
  return null
}

/** 有登入就帶出使用者、目前站台與權限，沒有也不擋 */
export async function loadUser(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE.session]
  if (!token || !req.sandbox) return next()
  let c: Claims
  try {
    c = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as Claims
  } catch {
    clearSession(res)
    return next()
  }
  if (c.sbx !== req.sandbox.id) return next()
  const [u] = await q(pool, 'SELECT * FROM users WHERE id = ? AND sandbox_id = ?', [Number(c.sub), req.sandbox.id])
  if (!u || u.token_version !== c.ver || accountProblem(u)) {
    clearSession(res)
    return next()
  }
  const home = await getSite(pool, req.sandbox.id, { id: u.site_id as number })
  if (!home) return next()
  // 只有主站台的最高管理者、救援帳號可以進其他站台
  const roams = home.isMain && ['super', 'rescue'].includes(u.role as string)
  const reach = (s: typeof home | null | undefined) => (s && (s.id === home.id || roams) ? s : null)
  const saved = c.site === home.id ? home : reach(await getSite(pool, req.sandbox.id, { id: c.site })) ?? home
  let site = saved
  // 這個分頁正在管理的站台（X-Site 標頭，站台代號）：同時開兩個分頁管兩個站台不會互相影響；沒帶就用最後一次切換到的站台
  const want = req.get('x-site')
  if (want && /^[a-z0-9-]{1,40}$/.test(want) && want !== saved.code) {
    site = reach(await getSite(pool, req.sandbox.id, { code: want })) ?? saved
    // 站台剛被刪除、或換了帳號：不能默默改到別的站台，由 requirePasswordOk 擋下並請前端重新確認
    req.siteGone = site.code !== want
  }
  const role = u.role as Role
  req.user = { id: u.id as number, account: u.account as string, name: u.name as string, email: u.email as string, role, homeSiteId: home.id, mustChange: mustChangePassword(u, home.settings.users) }
  // 進到別的站台時，用「最高管理者」身分操作該站台
  req.site = { id: site.id, code: site.code, name: site.name, isMain: site.isMain, settings: site.settings }
  req.perms = rolePerms(role, site.settings.permissions, site.isMain)
  // 滑動期限：超過 1 分鐘就換發，並記錄最後活動時間
  if (Date.now() / 1000 - c.iat > 60) {
    issueSession(res, { userId: req.user.id, ver: c.ver, sbx: req.sandbox.id, site: saved.id, idleMinutes: home.settings.users.login.idleLogoutMinutes })
    await exec(pool, 'UPDATE users SET last_active_at = ? WHERE id = ?', [new Date(), req.user.id])
  }
  next()
}

/** 密碼是否要強制變更：新帳號、管理者重設、或超過密碼有效天數 */
export function mustChangePassword(u: Record<string, unknown>, s: { password: { maxAgeDays: number; forceChangeOnExpire: boolean } }) {
  if (u.must_change_password) return true
  if (!s.password.forceChangeOnExpire || !u.password_changed_at) return false
  const changed = new Date(String(u.password_changed_at).replace(' ', 'T') + 'Z').getTime()
  return Date.now() - changed > s.password.maxAgeDays * 86400e3
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) throw unauthorized()
  next()
}

/** 需要強制改密碼、或分頁指定的站台進不去時，除了改密碼、登出與讀取自己的資料，其他後台操作一律擋下 */
export function requirePasswordOk(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.mustChange) throw new HttpError(403, '請先變更密碼才能繼續使用', 'MUST_CHANGE_PASSWORD')
  if (req.siteGone) throw new HttpError(409, '找不到你正在管理的站台（可能已經刪除，或換了登入帳號），已經幫你回到原本的站台', 'SITE_GONE')
  next()
}

/** 權限檢查：任一權限符合即可 */
export const need = (...perms: Permission[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw unauthorized()
  if (!perms.some((p) => req.perms?.has(p))) throw forbidden()
  next()
}
export const has = (req: Request, perm: Permission) => !!req.perms?.has(perm)

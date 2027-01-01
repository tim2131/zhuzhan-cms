// 帳號：進站、登入（連續失敗鎖定、兩步驟驗證）、登出、切換站台、個人資料、改密碼、忘記密碼、重設示範資料
// ISO 27001 A.5.17 鑑別資訊、A.8.5 安全鑑別、A.8.15 日誌
import { createHash, randomInt } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { BRAND, DEMO_ACCOUNTS, DEMO_PASSWORD, emailSchema, nameSchema, passwordProblems, ROLE_LABEL, type Role } from '@zz/shared'
import { config } from '../config'
import { exec, json, pool, q, type Row } from '../db/pool'
import { COOKIE, httpOnly } from '../lib/cookies'
import { badRequest, forbidden, HttpError, unauthorized } from '../lib/errors'
import { logger } from '../lib/logger'
import { accountProblem, clearSession, issueSession, mustChangePassword, requireAuth } from '../middleware/auth'
import { issueCsrf } from '../middleware/csrf'
import { loginLimiter, sandboxLimiter } from '../middleware/rateLimit'
import { ensureSandbox, requireSandbox } from '../middleware/sandbox'
import { body } from '../middleware/validate'
import { audit } from '../services/audit'
import { BCRYPT_COST, resetSandbox } from '../services/sandbox'
import { getSite } from '../services/site'
import { dt } from '../services/util'

const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-not-a-password', 4)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export const authRouter = Router()

/** 目前登入者：給前端決定選單、按鈕與畫面 */
async function me(req: Request) {
  if (!req.user || !req.site) return null
  const sites = req.user.role === 'super' || req.user.role === 'rescue'
    // 站台清單帶上「等你審核」的篇數：不用一個一個切過去看
    ? (await q(pool, "SELECT s.id, s.code, s.name, s.is_main, s.status, (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id AND c.review_status = 'pending' AND c.deleted_at IS NULL AND (c.review_by IS NULL OR c.review_by <> ?)) AS pending FROM sites s WHERE s.sandbox_id = ? ORDER BY s.is_main DESC, s.id", [req.user.id, req.sandbox!.id]))
    : []
  const home = await getSite(pool, req.sandbox!.id, { id: req.user.homeSiteId })
  const canSwitch = !!home?.isMain && (req.user.role === 'super' || req.user.role === 'rescue')
  return {
    id: req.user.id, account: req.user.account, name: req.user.name, email: req.user.email, role: req.user.role, roleLabel: ROLE_LABEL[req.user.role],
    mustChange: req.user.mustChange, perms: [...(req.perms ?? [])],
    site: { id: req.site.id, code: req.site.code, name: req.site.name, isMain: req.site.isMain, homePageId: req.site.settings.web.homePageId, theme: req.site.settings.theme },
    homeSiteId: req.user.homeSiteId,
    sites: canSwitch ? sites.map((s) => ({ id: s.id as number, code: s.code as string, name: s.name as string, isMain: !!s.is_main, status: s.status as string, pending: Number(s.pending) })) : [],
    idleMinutes: home?.settings.users.login.idleLogoutMinutes ?? 30,
    pendingReviews: req.perms?.has('post.review')
      ? Number((await q(pool, "SELECT COUNT(*) AS n FROM contents WHERE site_id = ? AND review_status = 'pending' AND deleted_at IS NULL AND (review_by IS NULL OR review_by <> ?)", [req.site.id, req.user.id]))[0].n)
      : 0,
  }
}

/** 進站：建立（或沿用）訪客沙盒、發 CSRF token、回傳目前登入者與示範帳號 */
authRouter.get('/session', sandboxLimiter, ensureSandbox, async (req, res) => {
  const csrf = issueCsrf(req, res)
  const sites = await q(pool, "SELECT code, name, is_main FROM sites WHERE sandbox_id = ? AND status = 'active' ORDER BY is_main DESC, id", [req.sandbox!.id])
  res.json({
    csrf, me: await me(req), brand: BRAND,
    demo: { password: DEMO_PASSWORD, accounts: DEMO_ACCOUNTS, sites: sites.map((s) => ({ code: s.code, name: s.name, isMain: !!s.is_main })), expiresAt: new Date(req.sandbox!.lastSeenAt.getTime() + config.SANDBOX_TTL_HOURS * 3600e3).toISOString() },
  })
})

authRouter.get('/auth/me', requireAuth, async (req, res) => res.json(await me(req)))

/* ------------------------------------------------------------ 登入 */
const loginSchema = z.object({ site: z.string().trim().max(40).default('main'), account: z.string().trim().min(1, '請輸入帳號').max(120), password: z.string().min(1, '請輸入密碼').max(200) })

async function startSession(req: Request, res: Response, u: Row, siteId: number) {
  const site = (await getSite(pool, req.sandbox!.id, { id: siteId }))!
  await exec(pool, 'UPDATE users SET failed_count = 0, locked_until = NULL, last_login_at = ?, last_active_at = ? WHERE id = ?', [new Date(), new Date(), u.id])
  issueSession(res, { userId: u.id as number, ver: u.token_version as number, sbx: req.sandbox!.id, site: site.id, idleMinutes: site.settings.users.login.idleLogoutMinutes })
  req.user = { id: u.id as number, account: u.account as string, name: u.name as string, email: u.email as string, role: u.role as Role, homeSiteId: site.id, mustChange: mustChangePassword(u, site.settings.users) }
  await audit(req, 'auth', u.role === 'rescue' ? '救援帳號登入' : '登入成功', u.account as string, undefined, pool, site.id)
}

authRouter.post('/auth/login', loginLimiter, requireSandbox, async (req, res) => {
  const { site: code, account, password } = body(req, loginSchema)
  const site = await getSite(pool, req.sandbox!.id, { code })
  if (!site || site.status !== 'active') throw badRequest('找不到這個站台，或站台已停用')
  const [u] = await q(pool, 'SELECT * FROM users WHERE site_id = ? AND (account = ? OR email = ?)', [site.id, account, account.toLowerCase()])
  const rules = site.settings.users.login
  const locked = u?.locked_until ? dt(u.locked_until) : null
  if (u && locked && locked.getTime() > Date.now()) {
    throw new HttpError(423, `密碼錯誤次數過多，帳號已暫時鎖定，請 ${Math.ceil((locked.getTime() - Date.now()) / 60e3)} 分鐘後再試，或請管理者解除鎖定`, 'LOCKED')
  }
  // 帳號不存在也跑一次比對，回應時間一致，無法藉此判斷帳號是否存在
  const ok = await bcrypt.compare(password, (u?.password_hash as string) ?? DUMMY_HASH)
  if (!u || !ok) {
    if (u) {
      const failed = Number(u.failed_count) + 1
      const lock = rules.maxFailures > 0 && failed >= rules.maxFailures && rules.lockMinutes > 0
      await exec(pool, 'UPDATE users SET failed_count = ?, locked_until = ? WHERE id = ?', [lock ? 0 : failed, lock ? new Date(Date.now() + rules.lockMinutes * 60e3) : null, u.id])
      await audit(req, 'auth', lock ? `帳號已鎖定（連續錯誤 ${failed} 次）` : '登入失敗（密碼錯誤）', u.account as string, undefined, pool, site.id)
      if (lock) throw new HttpError(423, `密碼連續錯誤 ${failed} 次，帳號已鎖定 ${rules.lockMinutes} 分鐘`, 'LOCKED')
    }
    throw unauthorized('帳號或密碼錯誤')
  }
  const problem = accountProblem(u)
  if (problem) throw forbidden(problem)
  // 太久沒登入自動停用（使用者設定「閒置停用天數」）
  if (rules.idleDisableDays > 0 && u.last_login_at && Date.now() - dt(u.last_login_at).getTime() > rules.idleDisableDays * 86400e3 && u.role !== 'rescue') {
    await exec(pool, "UPDATE users SET status = 'disabled' WHERE id = ?", [u.id])
    await audit(req, 'auth', `超過 ${rules.idleDisableDays} 天未登入，帳號自動停用`, u.account as string, undefined, pool, site.id)
    throw forbidden(`超過 ${rules.idleDisableDays} 天沒有登入，帳號已自動停用，請聯絡網站管理者`)
  }
  // 兩步驟驗證：站台開啟、且帳號本身也開啟的使用者才需要
  if (site.settings.users.twofa.enabled && u.twofa) {
    const code6 = String(randomInt(0, 1_000_000)).padStart(6, '0')
    await exec(pool, 'DELETE FROM otp_codes WHERE user_id = ?', [u.id])
    await exec(pool, 'INSERT INTO otp_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)', [u.id, sha(code6 + u.id), new Date(Date.now() + 5 * 60e3)])
    const ticket = jwt.sign({ sbx: req.sandbox!.id, site: site.id, purpose: 'otp' }, config.JWT_SECRET, { subject: String(u.id), expiresIn: 300, algorithm: 'HS256' })
    res.cookie(COOKIE.otp, ticket, httpOnly(300e3))
    // 示範版不寄信，直接把驗證碼顯示在畫面上
    res.json({ otp: true, email: String(u.email).replace(/^(.{2})[^@]*(@.*)$/, '$1***$2'), demoCode: code6 })
    return
  }
  await startSession(req, res, u, site.id)
  res.json({ otp: false, mustChange: req.user!.mustChange })
})

authRouter.post('/auth/otp', loginLimiter, requireSandbox, async (req, res) => {
  const code = String(req.body?.code ?? '').replace(/\D/g, '')
  let t: { sub: string; sbx: string; site: number; purpose: string }
  try {
    t = jwt.verify(req.cookies?.[COOKIE.otp] ?? '', config.JWT_SECRET, { algorithms: ['HS256'] }) as typeof t
  } catch { throw new HttpError(401, '驗證碼已過期，請重新登入', 'OTP_EXPIRED') }
  if (t.purpose !== 'otp' || t.sbx !== req.sandbox!.id) throw unauthorized('驗證碼已過期，請重新登入')
  const uid = Number(t.sub)
  const [o] = await q(pool, 'SELECT * FROM otp_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1', [uid])
  if (!o || dt(o.expires_at).getTime() < Date.now() || Number(o.tries) >= 5) {
    res.clearCookie(COOKIE.otp, { path: '/' })
    throw new HttpError(401, '驗證碼已過期或錯誤次數過多，請重新登入', 'OTP_EXPIRED')
  }
  if (sha(code + uid) !== o.code_hash) {
    await exec(pool, 'UPDATE otp_codes SET tries = tries + 1 WHERE id = ?', [o.id])
    throw badRequest(`驗證碼不正確，還可以再試 ${4 - Number(o.tries)} 次`, { code: '驗證碼不正確' })
  }
  await exec(pool, 'DELETE FROM otp_codes WHERE user_id = ?', [uid])
  res.clearCookie(COOKIE.otp, { path: '/' })
  const [u] = await q(pool, 'SELECT * FROM users WHERE id = ? AND sandbox_id = ?', [uid, req.sandbox!.id])
  if (!u || accountProblem(u)) throw forbidden('帳號已停用')
  await startSession(req, res, u, t.site)
  res.json({ ok: true, mustChange: req.user!.mustChange })
})

authRouter.post('/auth/logout', async (req, res) => {
  if (req.user) await audit(req, 'auth', req.body?.idle ? '閒置過久，自動登出' : '登出', req.user.account)
  clearSession(res)
  res.json({ ok: true })
})

/** 最高管理者切換要管理的站台 */
authRouter.post('/auth/switch-site', requireAuth, async (req, res) => {
  const target = await getSite(pool, req.sandbox!.id, { id: Number(req.body?.siteId) })
  const home = await getSite(pool, req.sandbox!.id, { id: req.user!.homeSiteId })
  if (!target) throw badRequest('找不到這個站台')
  if (target.id !== home!.id && !(home!.isMain && ['super', 'rescue'].includes(req.user!.role))) throw forbidden('只有主站台的最高管理者可以切換站台')
  const [u] = await q(pool, 'SELECT token_version FROM users WHERE id = ?', [req.user!.id])
  issueSession(res, { userId: req.user!.id, ver: u.token_version as number, sbx: req.sandbox!.id, site: target.id, idleMinutes: home!.settings.users.login.idleLogoutMinutes })
  await audit(req, 'other', `切換到站台「${target.name}」`, target.code, undefined, pool, home!.id)
  res.json({ ok: true, message: `已切換到「${target.name}」` })
})

/* ------------------------------------------------------------ 個人專區 */
authRouter.put('/auth/profile', requireAuth, async (req, res) => {
  const { name, email } = body(req, z.object({ name: nameSchema, email: emailSchema }))
  const [dup] = await q(pool, 'SELECT id FROM users WHERE site_id = ? AND email = ? AND id <> ?', [req.user!.homeSiteId, email, req.user!.id])
  if (dup) throw badRequest('這個電子信箱已被其他帳號使用', { email: '已被使用' })
  await exec(pool, 'UPDATE users SET name = ?, email = ? WHERE id = ?', [name, email, req.user!.id])
  await audit(req, 'update', '修改個人資料', req.user!.account, email !== req.user!.email ? { email: { from: req.user!.email, to: email } } : undefined, pool, req.user!.homeSiteId)
  res.json({ message: '已更新個人資料' })
})

const pwSchema = z.object({ current: z.string().min(1, '請輸入目前的密碼').max(200), next: z.string().max(200), confirm: z.string().max(200) })
authRouter.put('/auth/password', requireAuth, async (req, res) => {
  const { current, next, confirm } = body(req, pwSchema)
  const [u] = await q(pool, 'SELECT * FROM users WHERE id = ?', [req.user!.id])
  const home = (await getSite(pool, req.sandbox!.id, { id: u.site_id as number }))!
  const rules = home.settings.users.password
  const errors: Record<string, string> = {}
  if (!(await bcrypt.compare(current, u.password_hash as string))) errors.current = '目前的密碼不正確'
  const probs = passwordProblems(next)
  if (probs.length) errors.next = '新密碼' + probs.join('、')
  if (next !== confirm) errors.confirm = '兩次輸入的新密碼不一樣'
  if (!errors.next && next === current) errors.next = '新密碼不能和目前的密碼相同'
  // 不能和最近 N 次用過的密碼相同
  const history = json<string[]>(u.password_history, [])
  if (!errors.next && rules.historyCount > 0) {
    for (const h of history.slice(0, rules.historyCount)) if (await bcrypt.compare(next, h)) { errors.next = `不能使用最近 ${rules.historyCount} 次用過的密碼`; break }
  }
  // 密碼變更間隔（強制改密碼時不受限制）
  if (!errors.next && rules.changeIntervalDays > 0 && !mustChangePassword(u, home.settings.users) && u.password_changed_at && Date.now() - dt(u.password_changed_at).getTime() < rules.changeIntervalDays * 86400e3) {
    errors.next = `密碼 ${rules.changeIntervalDays} 天內只能變更一次`
  }
  if (Object.keys(errors).length) throw badRequest(Object.values(errors).join('；'), errors)
  const hash = await bcrypt.hash(next, BCRYPT_COST)
  const ver = rules.logoutAfterChange ? Number(u.token_version) + 1 : Number(u.token_version)
  await exec(pool, 'UPDATE users SET password_hash = ?, password_history = ?, password_changed_at = ?, must_change_password = 0, token_version = ? WHERE id = ?', [
    hash, JSON.stringify([u.password_hash, ...history].slice(0, 3)), new Date(), ver, u.id])
  // 其他裝置登出，目前這個裝置換發新憑證
  issueSession(res, { userId: u.id as number, ver, sbx: req.sandbox!.id, site: req.site!.id, idleMinutes: home.settings.users.login.idleLogoutMinutes })
  await audit(req, 'update', '變更密碼', req.user!.account, undefined, pool, home.id)
  res.json({ message: rules.logoutAfterChange ? '密碼已更新，其他裝置已登出' : '密碼已更新' })
})

/** 忘記密碼：先回應、再處理，從回應時間與內容都看不出帳號是否存在（示範版不寄信） */
authRouter.post('/auth/forgot', loginLimiter, requireSandbox, async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase().slice(0, 120)
  const code = String(req.body?.site ?? 'main').slice(0, 40)
  res.json({ message: '如果這個信箱有對應的帳號，重設密碼的信會在幾分鐘內寄出（示範版不會真的寄信，請直接使用示範帳號登入）' })
  setImmediate(async () => {
    try {
      const site = await getSite(pool, req.sandbox!.id, { code })
      const [u] = site ? await q(pool, 'SELECT id, account FROM users WHERE site_id = ? AND email = ?', [site.id, email]) : []
      if (u) await audit(req, 'auth', '申請重設密碼', u.account as string, undefined, pool, site!.id)
    } catch (e) { logger.error(e) }
  })
})

/** 重設示範資料（回到初始狀態） */
authRouter.post('/sandbox/reset', requireSandbox, async (req, res) => {
  await resetSandbox(req.sandbox!.id)
  clearSession(res)
  res.json({ message: '示範資料已重設' })
})

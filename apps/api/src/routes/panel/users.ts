// 使用者、使用者設定（密碼與登入規則）、權限總覽
// A.5.16 身分管理、A.5.18 存取權限（不能給比自己高的角色、不能停用自己）、A.8.11 清單遮罩信箱
import { Router, type Request } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import {
  accountSchema, emailSchema, generatePassword, maskEmail, nameSchema, PERMISSION_LIST, permOpt, ROLE_LABEL, ROLE_RANK, rolePerms, USER_SETTING_LIMITS, withRequired, type Role,
} from '@zz/shared'
import { exec, pool, q, tx, type Row } from '../../db/pool'
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors'
import { need } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { BCRYPT_COST } from '../../services/sandbox'
import { saveSettings } from '../../services/site'
import { iso, like, paging, str, taipeiToday, ymd } from '../../services/util'

export const usersRouter = Router()
const ASSIGNABLE: Role[] = ['super', 'admin', 'user']

const item = (u: Row, full = false) => ({
  id: u.id as number, account: u.account as string, name: u.name as string, email: full ? (u.email as string) : maskEmail(u.email as string),
  role: u.role as Role, roleLabel: ROLE_LABEL[u.role as Role], status: u.status as string,
  locked: !!u.locked_until && new Date(String(u.locked_until).replace(' ', 'T') + 'Z').getTime() > Date.now(),
  expired: !!u.expires_at && ymd(u.expires_at)! < taipeiToday(),
  twofa: !!u.twofa, mustChange: !!u.must_change_password, expiresAt: ymd(u.expires_at), lastLoginAt: iso(u.last_login_at), createdAt: iso(u.created_at),
})

/** 不能管理比自己高（或同級的救援帳號）的帳號 */
const manageable = (me: Role, role: Role) => (role === 'rescue' ? me === 'rescue' : ROLE_RANK[role] <= ROLE_RANK[me])
function guardTarget(req: Request, u: Row) {
  if (manageable(req.user!.role, u.role as Role)) return
  if (u.role === 'rescue') throw forbidden('救援帳號只能由救援帳號自己修改')
  throw forbidden(`你不能修改「${ROLE_LABEL[u.role as Role]}」的帳號`)
}
function guardRole(req: Request, role: Role) {
  if (!ASSIGNABLE.includes(role)) throw badRequest('角色不正確')
  if (ROLE_RANK[role] > ROLE_RANK[req.user!.role]) throw forbidden(`你不能指派比自己高的角色（${ROLE_LABEL[role]}）`)
}
async function loadUser(req: Request, id: number) {
  const [u] = await q(pool, 'SELECT * FROM users WHERE id = ? AND site_id = ?', [id, req.site!.id])
  if (!u) throw notFound('找不到這個使用者')
  return u
}

usersRouter.get('/users', need('user.view'), async (req, res) => {
  const { page, per, offset } = paging(req.query)
  const where = ['site_id = ?']; const params: unknown[] = [req.site!.id]
  const kw = str(req.query.q, 60); if (kw) { where.push('(account LIKE ? OR name LIKE ? OR email LIKE ?)'); params.push(like(kw), like(kw), like(kw)) }
  const role = str(req.query.role, 10); if (role) { where.push('role = ?'); params.push(role) }
  const status = str(req.query.status, 10)
  if (status === 'active' || status === 'disabled') { where.push('status = ?'); params.push(status) }
  if (status === 'locked') { where.push('locked_until > ?'); params.push(new Date()) }
  const [{ n }] = await q(pool, `SELECT COUNT(*) AS n FROM users WHERE ${where.join(' AND ')}`, params)
  const rows = await q(pool, `SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY FIELD(role, 'rescue', 'super', 'admin', 'user'), id LIMIT ? OFFSET ?`, [...params, per, offset])
  res.json({ items: rows.map((u) => item(u)), total: Number(n), page, per })
})

usersRouter.get('/users/:id', need('user.view'), async (req, res) => {
  const u = await loadUser(req, Number(req.params.id))
  // 刪除前要知道這個人有多少內容要轉移
  const counts = {
    contents: Number((await q(pool, 'SELECT COUNT(*) AS n FROM contents WHERE author_id = ?', [u.id]))[0].n),
    media: Number((await q(pool, 'SELECT COUNT(*) AS n FROM media WHERE uploader_id = ?', [u.id]))[0].n),
    templates: Number((await q(pool, 'SELECT COUNT(*) AS n FROM templates WHERE author_id = ?', [u.id]))[0].n),
    blocks: Number((await q(pool, "SELECT COUNT(*) AS n FROM blocks WHERE owner_id = ? AND scope = 'mine'", [u.id]))[0].n),
  }
  res.json({ ...item(u, true), counts, editable: manageable(req.user!.role, u.role as Role) })
})

const createSchema = z.object({
  account: accountSchema, name: nameSchema, email: emailSchema, role: z.enum(['super', 'admin', 'user']),
  twofa: z.boolean().default(true), expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
})
async function dupCheck(siteId: number, account: string, email: string, self = 0) {
  const errors: Record<string, string> = {}
  if ((await q(pool, 'SELECT id FROM users WHERE site_id = ? AND account = ? AND id <> ?', [siteId, account, self])).length) errors.account = '帳號已被使用'
  if ((await q(pool, 'SELECT id FROM users WHERE site_id = ? AND email = ? AND id <> ?', [siteId, email, self])).length) errors.email = '電子信箱已被使用'
  if (Object.keys(errors).length) throw conflict(Object.values(errors).join('；'), errors)
}

usersRouter.post('/users', need('user.manage'), async (req, res) => {
  const v = body(req, createSchema)
  guardRole(req, v.role)
  await dupCheck(req.site!.id, v.account, v.email)
  // 由系統產生 16 碼密碼，只顯示這一次；第一次登入要改密碼
  const password = generatePassword()
  const r = await exec(pool, 'INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, twofa, expires_at, password_changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)', [
    req.sandbox!.id, req.site!.id, v.account, v.email, v.name, v.role, await bcrypt.hash(password, BCRYPT_COST), v.twofa ? 1 : 0, v.expiresAt ?? null, new Date()])
  await audit(req, 'create', '新增使用者', `${v.account}（${v.name}）`, { role: v.role })
  res.status(201).json({ id: r.insertId, password, message: '已建立帳號。初始密碼只會顯示這一次，請交給本人，第一次登入時會要求變更' })
})

const updateSchema = createSchema.omit({ account: true }).extend({ status: z.enum(['active', 'disabled']), mustChange: z.boolean() })
usersRouter.put('/users/:id', need('user.manage'), async (req, res) => {
  const u = await loadUser(req, Number(req.params.id))
  guardTarget(req, u)
  // 救援帳號的角色固定，不看送來的值
  const v = body({ ...req, body: u.role === 'rescue' ? { ...req.body, role: 'super' } : req.body } as Request, updateSchema)
  if (u.role !== 'rescue') guardRole(req, v.role)
  if (u.id === req.user!.id && (v.status !== 'active' || (u.role !== 'rescue' && v.role !== u.role))) throw badRequest('不能停用自己或修改自己的角色，請請其他管理者處理')
  await dupCheck(req.site!.id, u.account as string, v.email, u.id as number)
  const role = u.role === 'rescue' ? 'rescue' : v.role
  // 角色或狀態變了：強制重新登入
  const relogin = role !== u.role || v.status !== u.status
  await exec(pool, `UPDATE users SET name = ?, email = ?, role = ?, status = ?, twofa = ?, must_change_password = ?, expires_at = ?${relogin ? ', token_version = token_version + 1' : ''} WHERE id = ?`, [
    v.name, v.email, role, v.status, v.twofa ? 1 : 0, v.mustChange ? 1 : 0, v.expiresAt ?? null, u.id])
  const changes: Record<string, unknown> = {}
  if (u.email !== v.email) changes.email = { from: u.email, to: v.email }
  if (u.role !== role) changes.role = { from: ROLE_LABEL[u.role as Role], to: ROLE_LABEL[role] }
  if (u.status !== v.status) changes.status = { from: u.status, to: v.status }
  await audit(req, 'update', '編輯使用者', `${u.account}（${v.name}）`, Object.keys(changes).length ? changes : undefined)
  res.json({ message: relogin ? '已儲存，對方需要重新登入' : '已儲存' })
})

usersRouter.post('/users/:id/reset-password', need('user.manage'), async (req, res) => {
  const u = await loadUser(req, Number(req.params.id))
  guardTarget(req, u)
  const password = generatePassword()
  await exec(pool, 'UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, failed_count = 0, locked_until = NULL, password_changed_at = ? WHERE id = ?', [await bcrypt.hash(password, BCRYPT_COST), new Date(), u.id])
  await audit(req, 'update', '重設使用者密碼（密碼已變更、已強制登出）', u.account as string)
  res.json({ password, message: '已重設密碼，新密碼只會顯示這一次；對方下次登入時要再變更' })
})

const batchSchema = z.object({ ids: z.array(z.number().int().positive()).min(1, '請先勾選使用者').max(200), action: z.enum(['unlock', 'logout', 'enable', 'disable']) })
usersRouter.post('/users/batch', need('user.manage'), async (req, res) => {
  const { ids, action } = body(req, batchSchema)
  const rows = await q(pool, 'SELECT * FROM users WHERE id IN (?) AND site_id = ?', [ids, req.site!.id])
  const skipped: string[] = []
  const ok = rows.filter((u) => {
    try { guardTarget(req, u) } catch { skipped.push(`${u.account}（權限不足）`); return false }
    if (u.id === req.user!.id && (action === 'disable' || action === 'logout')) { skipped.push(`${u.account}（不能對自己操作）`); return false }
    return true
  })
  const SQL = { unlock: 'failed_count = 0, locked_until = NULL', logout: 'token_version = token_version + 1', enable: "status = 'active'", disable: "status = 'disabled', token_version = token_version + 1" }
  const LABEL = { unlock: '解除鎖定', logout: '強制登出', enable: '啟用', disable: '停用' }
  if (ok.length) {
    await exec(pool, `UPDATE users SET ${SQL[action]} WHERE id IN (?)`, [ok.map((u) => u.id)])
    await audit(req, action === 'unlock' || action === 'logout' ? 'auth' : 'update', `${LABEL[action]}使用者`, ok.map((u) => u.account).join('、'))
  }
  res.json({ message: `已${LABEL[action]} ${ok.length} 位${skipped.length ? `，略過：${skipped.join('、')}` : ''}` })
})

/** 刪除使用者：內容（頁面、文章、媒體、模板、我的元件）轉給指定的人；每位使用者寫一筆記錄 */
usersRouter.post('/users/delete', need('user.manage'), async (req, res) => {
  const { ids, transferTo } = body(req, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100), transferTo: z.number().int().positive().nullable().optional() }))
  const out = await tx(async (conn) => {
    const rows = await q(conn, 'SELECT * FROM users WHERE id IN (?) AND site_id = ?', [ids, req.site!.id])
    let receiver: Row | undefined
    if (transferTo) {
      ;[receiver] = await q(conn, "SELECT * FROM users WHERE id = ? AND site_id = ? AND status = 'active'", [transferTo, req.site!.id])
      if (!receiver) throw badRequest('接收內容的使用者不存在或已停用', { transferTo: '請重新選擇' })
      if (ids.includes(transferTo)) throw badRequest('接收者不能是要刪除的人', { transferTo: '請選其他人' })
    }
    let n = 0
    for (const u of rows) {
      guardTarget(req, u)
      if (u.id === req.user!.id) throw badRequest('不能刪除自己的帳號')
      if (u.role === 'rescue') throw badRequest('救援帳號不能刪除')
      const owns = Number((await q(conn, "SELECT (SELECT COUNT(*) FROM contents WHERE author_id = ?) + (SELECT COUNT(*) FROM media WHERE uploader_id = ?) + (SELECT COUNT(*) FROM templates WHERE author_id = ?) + (SELECT COUNT(*) FROM blocks WHERE owner_id = ? AND scope = 'mine') AS n", [u.id, u.id, u.id, u.id]))[0].n)
      if (owns && !receiver) throw badRequest(`「${u.name}」還有 ${owns} 筆內容（含我的元件），請選擇要轉給誰`, { transferTo: '請選擇接收者' })
      if (receiver) {
        await exec(conn, 'UPDATE contents SET author_id = ? WHERE author_id = ?', [receiver.id, u.id])
        await exec(conn, 'UPDATE media SET uploader_id = ? WHERE uploader_id = ?', [receiver.id, u.id])
        await exec(conn, 'UPDATE templates SET author_id = ? WHERE author_id = ?', [receiver.id, u.id])
        await exec(conn, 'UPDATE blocks SET owner_id = ? WHERE owner_id = ?', [receiver.id, u.id])
      }
      await exec(conn, 'DELETE FROM users WHERE id = ?', [u.id])
      await audit(req, 'delete', '刪除使用者', `${u.account}（${u.name}）`, receiver ? { transferTo: `${receiver.account}（${receiver.name}）`, items: owns } : undefined, conn)
      n++
    }
    return { message: `已刪除 ${n} 位使用者${receiver ? `，內容已轉給「${receiver.name}」` : ''}` }
  })
  res.json(out)
})

/* ------------------------------------------------------------ 匯入、匯出 */
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s } // 防 CSV 公式注入
const csvLine = (cells: unknown[]) => cells.map((c) => `"${csvCell(c).replace(/"/g, '""')}"`).join(',')

usersRouter.get('/users-export', need('user.io'), async (req, res) => {
  const rows = await q(pool, 'SELECT * FROM users WHERE site_id = ? ORDER BY id', [req.site!.id])
  const lines = [csvLine(['帳號', '姓名', '電子信箱', '角色', '狀態', '兩步驟驗證', '使用期限', '最後登入', '建立時間'])]
  for (const u of rows) lines.push(csvLine([u.account, u.name, u.email, ROLE_LABEL[u.role as Role], u.status === 'active' ? '啟用' : '停用', u.twofa ? '是' : '否', ymd(u.expires_at) ?? '', iso(u.last_login_at) ?? '', iso(u.created_at)]))
  await audit(req, 'io', '匯出使用者', `${rows.length} 筆`)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`使用者_${req.site!.code}_${taipeiToday()}.csv`)}`)
  res.send('﻿' + lines.join('\r\n'))
})

const ROLE_BY_LABEL: Record<string, Role> = { 最高管理者: 'super', 一般管理者: 'admin', 投稿者: 'user', 一般使用者: 'user', super: 'super', admin: 'admin', user: 'user' }
usersRouter.post('/users-import', need('user.io'), async (req, res) => {
  const rows: unknown[] = Array.isArray(req.body?.rows) ? req.body.rows : []
  if (!rows.length) throw badRequest('檔案沒有資料列', { file: '檔案沒有資料列' })
  // 一次最多 100 筆，超過在建立任何帳號前就擋下
  if (rows.length > 100) throw badRequest(`一次最多匯入 100 筆，這個檔案有 ${rows.length} 筆，請分批匯入`, { file: '超過 100 筆' })
  const errors: Record<string, string> = {}
  const parsed: { account: string; name: string; email: string; role: Role }[] = []
  rows.forEach((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>
    const line = `第 ${i + 2} 列`
    const a = accountSchema.safeParse(r.account); const n = nameSchema.safeParse(r.name); const e = emailSchema.safeParse(r.email)
    const role = ROLE_BY_LABEL[String(r.role ?? '').trim()]
    if (!a.success) errors[`rows.${i}.account`] = `${line}：${a.error.issues[0].message}`
    else if (!n.success) errors[`rows.${i}.name`] = `${line}：${n.error.issues[0].message}`
    else if (!e.success) errors[`rows.${i}.email`] = `${line}：${e.error.issues[0].message}`
    else if (!role) errors[`rows.${i}.role`] = `${line}：角色要填「最高管理者」「一般管理者」或「投稿者」`
    else if (ROLE_RANK[role] > ROLE_RANK[req.user!.role]) errors[`rows.${i}.role`] = `${line}：不能匯入比自己高的角色`
    else if (parsed.some((p) => p.account === a.data || p.email === e.data)) errors[`rows.${i}.account`] = `${line}：檔案內帳號或信箱重複`
    else parsed.push({ account: a.data, name: n.data, email: e.data, role })
  })
  if (!Object.keys(errors).length) {
    const dup = await q(pool, 'SELECT account, email FROM users WHERE site_id = ? AND (account IN (?) OR email IN (?))', [req.site!.id, parsed.map((p) => p.account), parsed.map((p) => p.email)])
    for (const d of dup) { const i = parsed.findIndex((p) => p.account === d.account || p.email === d.email); errors[`rows.${i}.account`] = `第 ${i + 2} 列：帳號或信箱「${d.account}」已存在` }
  }
  if (Object.keys(errors).length) throw badRequest(`匯入檔有 ${Object.keys(errors).length} 個錯誤，沒有建立任何帳號`, errors)
  const created = await tx(async (conn) => {
    const out: { account: string; password: string }[] = []
    for (const p of parsed) {
      const password = generatePassword()
      await exec(conn, 'INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, password_changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', [req.sandbox!.id, req.site!.id, p.account, p.email, p.name, p.role, await bcrypt.hash(password, 8), new Date()])
      out.push({ account: p.account, password })
    }
    await audit(req, 'io', '匯入使用者', `${out.length} 筆`, undefined, conn)
    return out
  })
  res.json({ created, message: `已建立 ${created.length} 個帳號，初始密碼只會顯示這一次` })
})

/* ------------------------------------------------------------ 使用者設定（密碼與登入規則） */
usersRouter.get('/settings/users', need('user.setting'), (req, res) => res.json({ settings: req.site!.settings.users, limits: USER_SETTING_LIMITS }))

usersRouter.put('/settings/users', need('user.setting'), async (req, res) => {
  const L = USER_SETTING_LIMITS
  const n = (k: readonly [number, number], label: string) => z.number({ error: `${label}要填數字` }).int(`${label}要是整數`).min(k[0], `${label}最小 ${k[0]}`).max(k[1], `${label}最大 ${k[1]}`)
  const v = body(req, z.object({
    password: z.object({ maxAgeDays: n(L.password.maxAgeDays, '密碼有效天數'), historyCount: n(L.password.historyCount, '不可重複次數'), changeIntervalDays: n(L.password.changeIntervalDays, '變更間隔'), resetIntervalHours: n(L.password.resetIntervalHours, '重設間隔'), forceChangeOnExpire: z.boolean(), logoutAfterChange: z.boolean() }),
    login: z.object({ maxFailures: n(L.login.maxFailures, '錯誤次數'), lockMinutes: n(L.login.lockMinutes, '鎖定分鐘'), idleLogoutMinutes: n(L.login.idleLogoutMinutes, '閒置登出分鐘'), idleDisableDays: n(L.login.idleDisableDays, '閒置停用天數') }),
    twofa: z.object({ enabled: z.boolean() }),
  }))
  // 兩步驟驗證只在主站台設定（子站台沿用）
  if (!req.site!.isMain) v.twofa = req.site!.settings.users.twofa
  await saveSettings(pool, req.site!.id, 'users', v)
  await audit(req, 'update', '更新使用者設定', '密碼與登入規則', v)
  res.json({ message: '已儲存，新的規則立即生效' })
})

/* ------------------------------------------------------------ 權限總覽 */
usersRouter.get('/permissions', need('permission.view'), (req, res) => {
  const isMain = req.site!.isMain
  const perms = PERMISSION_LIST.filter((p) => isMain || !p[4].mainOnly)
  const roles: Role[] = ['rescue', 'super', 'admin', 'user']
  const has = Object.fromEntries(roles.map((r) => [r, [...rolePerms(r, req.site!.settings.permissions, isMain)]]))
  res.json({
    items: perms.map(([code, desc, module, , opt]) => ({ code, desc, module, fixed: !!opt.fixed, superOnly: !!opt.superOnly, requires: opt.requires ?? [] })),
    roles: roles.map((r) => ({ role: r, label: ROLE_LABEL[r], editable: r === 'admin' || r === 'user', perms: has[r] })),
    canEdit: !!req.perms?.has('permission.edit'), customized: !!req.site!.settings.permissions,
  })
})

usersRouter.put('/permissions', need('permission.edit'), async (req, res) => {
  const v = body(req, z.object({ admin: z.array(z.string()).max(100), user: z.array(z.string()).max(100) }))
  const valid = new Set(PERMISSION_LIST.map((p) => p[0] as string))
  const clean = (list: string[]) => withRequired(list.filter((c) => valid.has(c) && !permOpt(c).superOnly)).filter((c) => !permOpt(c).superOnly).sort()
  const next = { admin: clean(v.admin), user: clean(v.user) }
  const before = { admin: [...rolePerms('admin', req.site!.settings.permissions, req.site!.isMain)], user: [...rolePerms('user', req.site!.settings.permissions, req.site!.isMain)] }
  const diff = (a: string[], b: string[]) => ({ added: b.filter((x) => !a.includes(x)), removed: a.filter((x) => !b.includes(x) && !permOpt(x).fixed) })
  await saveSettings(pool, req.site!.id, 'permissions', next)
  await audit(req, 'update', '更新權限設定', req.site!.name, { admin: diff(before.admin, next.admin), user: diff(before.user, next.user) })
  res.json({ message: '已儲存，相關人員下一次操作時就會套用新的權限', saved: next })
})

usersRouter.post('/permissions/reset', need('permission.edit'), async (req, res) => {
  await saveSettings(pool, req.site!.id, 'permissions', undefined)
  await audit(req, 'update', '權限設定恢復預設值', req.site!.name)
  res.json({ message: '已恢復預設的權限設定' })
})

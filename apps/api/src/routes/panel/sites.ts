// 多站台管理（主站台最高管理者）、多站台元件管理、編輯器設定
import { Router, type Request } from 'express'
import rateLimit from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { B, COMPONENTS, COMPONENT_CATEGORIES, DEFAULT_THEME, DEFAULT_USER_SETTINGS, DEFAULT_WEB_SETTINGS, emailSchema, generatePassword, MOTION_PRESETS, MOTION_SPEED, siteCodeSchema, BUILTIN_LAYOUTS } from '@zz/shared'
import { config } from '../../config'
import { exec, pool, q, tx } from '../../db/pool'
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors'
import { plain } from '../../lib/sanitize'
import { has, need } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { BCRYPT_COST } from '../../services/sandbox'
import { normalizeSettings } from '../../services/site'
import { iso } from '../../services/util'
import { confirmPassword } from './system'

export const sitesRouter = Router()
const mainOnly = (req: Request) => { if (!req.site!.isMain) throw forbidden('多站台管理只能在主站台操作') }
/** 需要再輸入密碼的動作：每分鐘最多 6 次 */
const sensitiveLimiter = rateLimit({ windowMs: 60e3, limit: 6, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => config.isTest, message: { error: { code: 'RATE_LIMIT', message: '嘗試太多次，請 1 分鐘後再試' } } })

sitesRouter.get('/sites', need('tenant.manage'), async (req, res) => {
  mainOnly(req)
  const rows = await q(pool, `SELECT s.*, (SELECT COUNT(*) FROM users u WHERE u.site_id = s.id) AS n_users,
    (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id AND c.deleted_at IS NULL) AS n_contents FROM sites s WHERE s.sandbox_id = ? ORDER BY s.is_main DESC, s.id`, [req.sandbox!.id])
  res.json({ items: rows.map((s) => ({ id: s.id, code: s.code, name: s.name, isMain: !!s.is_main, status: s.status, ownerEmail: s.owner_email, users: Number(s.n_users), contents: Number(s.n_contents), url: s.is_main ? '/' : `/t/${s.code}/`, createdAt: iso(s.created_at) })) })
})

const createSchema = z.object({ code: siteCodeSchema, name: z.string({ error: '請輸入站台名稱' }).trim().min(1, '請輸入站台名稱').max(80), ownerEmail: emailSchema })
sitesRouter.post('/sites', need('tenant.manage'), async (req, res) => {
  mainOnly(req)
  const v = body(req, createSchema)
  if ((await q(pool, 'SELECT id FROM sites WHERE sandbox_id = ? AND code = ?', [req.sandbox!.id, v.code])).length) throw conflict('站台代號已被使用', { code: '代號已被使用' })
  const password = generatePassword()
  const id = await tx(async (conn) => {
    const name = plain(v.name)
    const settings = { web: { ...DEFAULT_WEB_SETTINGS, siteName: name }, users: DEFAULT_USER_SETTINGS, theme: DEFAULT_THEME }
    const s = await exec(conn, 'INSERT INTO sites (sandbox_id, code, name, owner_email, settings) VALUES (?, ?, ?, ?, ?)', [req.sandbox!.id, v.code, name, v.ownerEmail, JSON.stringify(settings)])
    const sid = s.insertId
    // 救援帳號：負責人信箱，初始密碼只顯示一次
    await exec(conn, "INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, must_change_password, password_changed_at) VALUES (?, ?, 'rescue', ?, ?, 'rescue', ?, 1, ?)", [req.sandbox!.id, sid, v.ownerEmail, `${name}救援帳號`, await bcrypt.hash(password, BCRYPT_COST), new Date()])
    await exec(conn, "INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, locked) VALUES ?", [[[req.sandbox!.id, sid, 'post_category', '未分類', 'uncategorized', 2], [req.sandbox!.id, sid, 'post_category', '最新消息', 'latest-news', 1], [req.sandbox!.id, sid, 'media_category', '未分類', 'uncategorized', 2]]])
    const nav = await exec(conn, 'INSERT INTO navbars (sandbox_id, site_id, title, brand_text) VALUES (?, ?, ?, ?)', [req.sandbox!.id, sid, '主選單', name])
    const home = await exec(conn, "INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, body, published_at) VALUES (?, ?, 'page', '首頁', 'home', 'publish', ?, ?)", [req.sandbox!.id, sid,
      JSON.stringify({ html: B.hero('/seed/banner-2.jpg', name, '歡迎來到我們的網站', '', { align: 'center' }) + B.section(B.postCards({ category: 'latest-news', count: 3, title: '最新消息' })), css: '' }), new Date()])
    await exec(conn, 'INSERT INTO nav_items (navbar_id, sort, title, type, ref_id) VALUES (?, 1, ?, ?, ?)', [nav.insertId, '首頁', 'page', home.insertId])
    await exec(conn, "UPDATE sites SET settings = JSON_SET(settings, '$.web.homePageId', ?) WHERE id = ?", [home.insertId, sid])
    await exec(conn, "INSERT INTO templates (sandbox_id, site_id, type, name, status, body) VALUES ?", [[
      [req.sandbox!.id, sid, 'header', '頁首', 'active', JSON.stringify({ html: B.navbar(nav.insertId), css: '' })],
      [req.sandbox!.id, sid, 'footer', '頁尾', 'active', JSON.stringify({ html: `<footer class="zz-footer"><div class="zz-container"><p>© ${new Date().getFullYear()} ${name}</p></div></footer>`, css: '' })]]])
    await exec(conn, 'INSERT INTO site_components (site_id, component, synced_at) VALUES ?', [COMPONENTS.map(([k]) => [sid, k, new Date()])])
    await audit(req, 'create', '新增站台', `${name}（${v.code}）`, { ownerEmail: v.ownerEmail }, conn)
    return sid
  })
  res.status(201).json({ id, password, message: `已建立站台。救援帳號 rescue 的初始密碼只會顯示這一次，請交給負責人（${v.ownerEmail}）` })
})

const updateSchema = z.object({ name: z.string().trim().min(1, '請輸入站台名稱').max(80), status: z.enum(['active', 'disabled']), ownerEmail: emailSchema })
sitesRouter.put('/sites/:id', need('tenant.manage'), async (req, res) => {
  mainOnly(req)
  const v = body(req, updateSchema)
  const [s] = await q(pool, 'SELECT * FROM sites WHERE id = ? AND sandbox_id = ?', [Number(req.params.id), req.sandbox!.id])
  if (!s) throw notFound()
  if (s.is_main && v.status !== 'active') throw badRequest('主站台不能停用')
  await exec(pool, "UPDATE sites SET name = ?, status = ?, owner_email = ?, settings = JSON_SET(settings, '$.web.siteName', ?) WHERE id = ?", [plain(v.name), v.status, v.ownerEmail, plain(v.name), s.id])
  if (s.owner_email !== v.ownerEmail) {
    await exec(pool, "UPDATE users SET email = ? WHERE site_id = ? AND role = 'rescue'", [v.ownerEmail, s.id])
    await audit(req, 'update', '變更站台負責人信箱', `${s.name}（${s.code}）`, { email: { from: s.owner_email, to: v.ownerEmail } })
  }
  if (s.name !== v.name || s.status !== v.status) await audit(req, 'update', '編輯站台', `${v.name}（${s.code}）`, s.status !== v.status ? { status: { from: s.status, to: v.status } } : undefined)
  res.json({ message: v.status === 'disabled' ? '已儲存，站台已停用，前台會顯示「網站暫停服務」' : '已儲存' })
})

/** 刪除站台：再輸入一次自己的密碼 */
sitesRouter.post('/sites/delete', need('tenant.manage'), sensitiveLimiter, async (req, res) => {
  mainOnly(req)
  const ids: number[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0)
  await confirmPassword(req, req.body?.password)
  const rows = ids.length ? await q(pool, 'SELECT * FROM sites WHERE id IN (?) AND sandbox_id = ? AND is_main = 0', [ids, req.sandbox!.id]) : []
  if (!rows.length) throw badRequest('沒有可以刪除的站台（主站台不能刪除）')
  await tx(async (conn) => {
    await exec(conn, "DELETE r FROM revisions r JOIN contents c ON r.entity = 'content' AND r.entity_id = c.id WHERE c.site_id IN (?)", [rows.map((s) => s.id)])
    await exec(conn, "DELETE r FROM revisions r JOIN templates t ON r.entity = 'template' AND r.entity_id = t.id WHERE t.site_id IN (?)", [rows.map((s) => s.id)])
    await exec(conn, 'DELETE FROM sites WHERE id IN (?)', [rows.map((s) => s.id)])
    for (const s of rows) await audit(req, 'delete', '刪除站台', `${s.name}（${s.code}）`, undefined, conn)
  })
  res.json({ message: `已刪除 ${rows.length} 個站台` })
})

/* ------------------------------------------------------------ 多站台元件管理 */
sitesRouter.get('/components', need('component.manage'), async (req, res) => {
  mainOnly(req)
  const sites = await q(pool, 'SELECT id, code, name FROM sites WHERE sandbox_id = ? AND is_main = 0 ORDER BY id', [req.sandbox!.id])
  const rows = sites.length ? await q(pool, 'SELECT * FROM site_components WHERE site_id IN (?)', [sites.map((s) => s.id)]) : []
  res.json({
    categories: COMPONENT_CATEGORIES,
    components: COMPONENTS.map(([key, label, cat]) => ({ key, label, category: cat })),
    sites: sites.map((s) => ({ id: s.id, code: s.code, name: s.name, items: Object.fromEntries(COMPONENTS.map(([k]) => { const r = rows.find((x) => x.site_id === s.id && x.component === k); return [k, { enabled: r ? !!r.enabled : true, editor: r ? !!r.editor : true, render: r ? !!r.render : true }] })) })),
  })
})
const compSchema = z.object({ siteIds: z.array(z.number().int().positive()).min(1).max(100), components: z.array(z.string()).min(1).max(40), enabled: z.boolean(), editor: z.boolean(), render: z.boolean() })
sitesRouter.put('/components', need('component.manage'), async (req, res) => {
  mainOnly(req)
  const v = body(req, compSchema)
  const keys = v.components.filter((k) => COMPONENTS.some(([c]) => c === k))
  const sites = await q(pool, 'SELECT id, name FROM sites WHERE id IN (?) AND sandbox_id = ? AND is_main = 0', [v.siteIds, req.sandbox!.id])
  // 停用時編輯器與前台一併關閉；啟用時照勾選
  const flags = v.enabled ? [1, v.editor ? 1 : 0, v.render ? 1 : 0] : [0, 0, 0]
  for (const s of sites) for (const k of keys) await exec(pool, 'INSERT INTO site_components (site_id, component, enabled, editor, render, synced_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), editor = VALUES(editor), render = VALUES(render), synced_at = VALUES(synced_at)', [s.id, k, ...flags, new Date()])
  await audit(req, 'update', '更新站台元件設定', sites.map((s) => s.name).join('、'), { components: keys, enabled: v.enabled, editor: v.editor, render: v.render })
  res.json({ message: `已更新 ${sites.length} 個站台的 ${keys.length} 個元件` })
})

/* ------------------------------------------------------------ 編輯器設定：這個站台可用的元件、版型、樣式、動畫 */
sitesRouter.get('/editor/config', async (req, res) => {
  if (!has(req, 'page.edit') && !has(req, 'post.edit') && !has(req, 'theme.edit') && !has(req, 'page.template') && !has(req, 'post.template')) throw forbidden()
  const rows = req.site!.isMain ? [] : await q(pool, 'SELECT * FROM site_components WHERE site_id = ?', [req.site!.id])
  const off = new Set(rows.filter((r) => !r.enabled || !r.editor).map((r) => r.component as string))
  if (!has(req, 'html.custom')) off.add('html')
  const [s] = await q(pool, 'SELECT settings FROM sites WHERE id = ?', [req.site!.id])
  const settings = normalizeSettings(s.settings)
  res.json({
    components: COMPONENTS.filter(([k]) => !off.has(k)).map(([key, label, category]) => ({ key, label, category })),
    disabled: [...off], categories: COMPONENT_CATEGORIES, layouts: BUILTIN_LAYOUTS,
    theme: settings.theme, motion: { presets: MOTION_PRESETS, speed: MOTION_SPEED },
    site: { code: req.site!.code, isMain: req.site!.isMain, name: req.site!.name },
  })
})

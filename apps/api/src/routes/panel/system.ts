// 操作記錄、網站設定、全站樣式與進階 CSS、清除快取、儀表板、區塊版型與我的元件
import { Router, type Request } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { bodySchema, DEFAULT_THEME, MOTION_PRESETS, type ThemeSettings, type WebSettings } from '@zz/shared'
import { exec, json, pool, q, tx } from '../../db/pool'
import { badRequest, forbidden, notFound } from '../../lib/errors'
import { cleanBody, cleanCss, plain } from '../../lib/sanitize'
import { has, need } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { LIST_SELECT, listItem, statusOf } from '../../services/content'
import { saveSettings } from '../../services/site'
import { iso, like, paging, str, taipeiToday } from '../../services/util'
import { mediaSrc } from './media'

export const systemRouter = Router()
const ACTION_LABEL = { auth: '登入登出', io: '匯入匯出', restore: '還原', delete: '刪除', create: '新增', update: '修改', other: '其他' } as const

/* ------------------------------------------------------------ 操作記錄（只能看、不能改） */
function logWhere(req: Request) {
  const where = ['site_id = ?', 'type = ?']; const params: unknown[] = [req.site!.id, req.query.type === 'system' ? 'system' : 'web']
  const kw = str(req.query.q, 60); if (kw) { where.push('(user_name LIKE ? OR target LIKE ? OR message LIKE ?)'); params.push(like(kw), like(kw), like(kw)) }
  const action = str(req.query.action, 10); if (action in ACTION_LABEL) { where.push('action = ?'); params.push(action) }
  const from = str(req.query.from, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push('created_at >= ?'); params.push(new Date(from + 'T00:00:00+08:00')) }
  const to = str(req.query.to, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push('created_at < ?'); params.push(new Date(new Date(to + 'T00:00:00+08:00').getTime() + 86400e3)) }
  return { where: where.join(' AND '), params }
}
const logItem = (r: Record<string, unknown>) => ({ id: Number(r.id), action: r.action, actionLabel: ACTION_LABEL[r.action as keyof typeof ACTION_LABEL], user: r.user_name, ip: r.ip, url: r.url, target: r.target, message: r.message, detail: json(r.detail, null), createdAt: iso(r.created_at) })

systemRouter.get('/logs', need('log.view'), async (req, res) => {
  const { page, per, offset } = paging(req.query)
  const { where, params } = logWhere(req)
  const [{ n }] = await q(pool, `SELECT COUNT(*) AS n FROM logs WHERE ${where}`, params)
  const rows = await q(pool, `SELECT * FROM logs WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, per, offset])
  res.json({ items: rows.map(logItem), total: Number(n), page, per, actions: ACTION_LABEL })
})

systemRouter.get('/logs-export', need('log.export'), async (req, res) => {
  const { where, params } = logWhere(req)
  const rows = await q(pool, `SELECT * FROM logs WHERE ${where} ORDER BY id DESC LIMIT 5000`, params)
  const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`
  const lines = [['時間', '類型', '操作者', 'IP（遮罩）', '動作', '對象', '頁面'].map(cell).join(',')]
  for (const r of rows) lines.push([new Date(String(r.created_at).replace(' ', 'T') + 'Z').toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }), ACTION_LABEL[r.action as keyof typeof ACTION_LABEL], r.user_name, r.ip, r.message, r.target, r.url].map(cell).join(','))
  await audit(req, 'io', '匯出操作記錄', `${rows.length} 筆`)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`操作記錄_${req.site!.code}_${taipeiToday()}.csv`)}`)
  res.send('﻿' + lines.join('\r\n'))
})

/* ------------------------------------------------------------ 網站設定 */
systemRouter.get('/settings/web', need('setting.web'), async (req, res) => {
  const pages = await q(pool, "SELECT id, title FROM contents WHERE site_id = ? AND kind = 'page' AND visibility = 'publish' AND deleted_at IS NULL ORDER BY title", [req.site!.id])
  const [site] = await q(pool, 'SELECT name, description, lang FROM sites WHERE id = ?', [req.site!.id])
  // Logo、網站圖示、分享圖片的預覽網址（圖片被刪除時回 null）
  const images: Record<string, string | null> = {}
  for (const k of ['logo', 'favicon', 'shareImage'] as const) {
    const id = (req.site!.settings.web as unknown as Record<string, unknown>)[k]
    const [m] = id ? await q(pool, "SELECT id, src FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [id, req.site!.id]) : []
    images[k] = m ? mediaSrc(m) : null
  }
  res.json({ settings: req.site!.settings.web, images, site, homeOptions: pages })
})

const webSchema = z.object({
  siteName: z.string({ error: '網站名稱必須是文字' }).trim().min(1, '請輸入網站名稱').max(80),
  description: z.string().trim().max(300).default(''),
  homePageId: z.number().int().positive({ error: '請選擇首頁' }),
  favicon: z.number().int().positive().nullable(), shareImage: z.number().int().positive().nullable(),
  logo: z.number().int().positive().nullable().optional(), // 舊版前端不會送，沒送就保留原設定
  lang: z.enum(['zh-TW', 'en']), backToTop: z.boolean(), noindex: z.boolean(),
  googleVerify: z.string().trim().max(100).regex(/^[A-Za-z0-9_-]*$/, '驗證碼只能包含英數字、底線與連字號').default(''),
  revisions: z.object({ page: z.number().int().min(1).max(50), post: z.number().int().min(1).max(50) }),
  cache: z.object({ page: z.number().int().min(0).max(1440), post: z.number().int().min(0).max(1440) }),
  alertEmail: z.union([z.literal(''), z.string().trim().email('通知信箱格式不正確')]),
  // AI 助手：舊版前端不會送，沒送就保留原設定
  ai: z.object({ enabled: z.boolean({ error: 'AI 助手設定格式不正確' }), provider: z.string().regex(/^[a-z]{0,20}$/).catch(''), model: z.string().regex(/^[A-Za-z0-9._:/-]{0,80}$/).catch('') }, { error: 'AI 助手設定格式不正確' }).optional(),
})
systemRouter.put('/settings/web', need('setting.web'), async (req, res) => {
  const v = body(req, webSchema)
  const [home] = await q(pool, "SELECT id FROM contents WHERE id = ? AND site_id = ? AND kind = 'page' AND visibility = 'publish' AND deleted_at IS NULL", [v.homePageId, req.site!.id])
  if (!home) throw badRequest('首頁只能選擇已發布的頁面', { homePageId: '請選擇已發布的頁面' })
  // 網站圖示、分享圖片、Logo 必須是這個站台的圖片
  for (const k of ['favicon', 'shareImage', 'logo'] as const) {
    if (!v[k]) continue
    const [m] = await q(pool, "SELECT id FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [v[k], req.site!.id])
    if (!m) throw badRequest('圖片已被刪除，請重新選擇', { [k]: '圖片不存在' })
  }
  if (v.logo === undefined) delete (v as Partial<typeof v>).logo
  if (v.ai === undefined) delete (v as Partial<typeof v>).ai
  const next: WebSettings = { ...req.site!.settings.web, ...v, siteName: plain(v.siteName), description: plain(v.description) }
  await saveSettings(pool, req.site!.id, 'web', next)
  await exec(pool, 'UPDATE sites SET name = ?, description = ?, lang = ? WHERE id = ?', [next.siteName, next.description, v.lang, req.site!.id])
  await audit(req, 'update', '更新網站設定', next.siteName)
  res.json({ message: '已儲存網站設定' })
})

/* ------------------------------------------------------------ 全站樣式：表單調整＋進階 CSS（有版本紀錄，可比對與還原） */
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, '顏色格式要是 #RRGGBB')
const themeSchema = z.object({
  colors: z.object({ primary: hex, secondary: hex, accent: hex, text: hex, muted: hex, bg: hex, surface: hex, border: hex }),
  font: z.object({ body: z.string().max(40), heading: z.string().max(40), baseSize: z.number().min(14).max(20), lineHeight: z.number().min(1.3).max(2.2) }),
  heading: z.object({ weight: z.number().int().min(400).max(900), h1: z.number().min(1.5).max(4), h2: z.number().min(1.2).max(3), h3: z.number().min(1).max(2.4) }),
  button: z.object({ radius: z.number().min(0).max(40), paddingY: z.number().min(0.2).max(1.6), paddingX: z.number().min(0.4).max(3), weight: z.number().int().min(400).max(800) }),
  link: z.object({ underline: z.enum(['always', 'hover', 'none']) }),
  container: z.number().int().min(960).max(1600),
  radius: z.number().int().min(0).max(40).default(14),
  motion: z.object({ preset: z.enum(Object.keys(MOTION_PRESETS) as [keyof typeof MOTION_PRESETS]), speed: z.enum(['fast', 'normal', 'slow']), onScroll: z.boolean() }),
  css: z.string().max(100_000, '進階 CSS 最多 100000 個字'),
  note: z.string().max(120).optional(),
})
const FONTS = ['Noto Sans TC', 'Noto Serif TC', 'LXGW WenKai TC', 'Taipei Sans TC', 'system-ui']
export { FONTS }

systemRouter.get('/settings/style', need('setting.style'), (req, res) => {
  res.json({ theme: req.site!.settings.theme, defaults: DEFAULT_THEME, fonts: FONTS, history: (req.site!.settings.cssHistory ?? []).map((h, i) => ({ index: i, at: h.at, by: h.by, length: h.css.length })) })
})
systemRouter.get('/settings/style/history/:i', need('setting.style'), (req, res) => {
  const h = req.site!.settings.cssHistory?.[Number(req.params.i)]
  if (!h) throw notFound('找不到這個版本')
  res.json(h)
})
systemRouter.put('/settings/style', need('setting.style'), async (req, res) => {
  const v = body(req, themeSchema)
  if (!FONTS.includes(v.font.body) || !FONTS.includes(v.font.heading)) throw badRequest('請從清單選擇字型')
  const before = req.site!.settings.theme
  const css = cleanCss(v.css)
  const { note: _n, ...theme } = v
  const next: ThemeSettings = { ...theme, css } as ThemeSettings
  // 進階 CSS 有改才留一版（最多 10 版），可以比對與還原
  if (before.css !== css) {
    const hist = [{ css: before.css, at: new Date().toISOString(), by: req.user!.name }, ...(req.site!.settings.cssHistory ?? [])].slice(0, 10)
    await saveSettings(pool, req.site!.id, 'cssHistory', hist)
  }
  await saveSettings(pool, req.site!.id, 'theme', next)
  const pages = Number((await q(pool, "SELECT COUNT(*) AS n FROM contents WHERE site_id = ? AND visibility <> 'draft' AND deleted_at IS NULL", [req.site!.id]))[0].n)
  await audit(req, 'update', '更新全站樣式', before.css !== css ? '含進階 CSS' : '樣式設定')
  res.json({ message: `已儲存，全站 ${pages} 個頁面與文章已套用新樣式`, removed: css.length < v.css.length ? '進階 CSS 裡有不安全的寫法（例如 @import、javascript:）已自動移除' : null })
})

/** 清除快取：本站（內容、選單、元件）；全站要再確認 */
systemRouter.post('/cache/clear', need('setting.cache'), async (req, res) => {
  const scope = req.body?.scope === 'all' ? 'all' : 'site'
  if (scope === 'all' && !(req.site!.isMain && has(req, 'tenant.manage'))) throw forbidden('只有主站台的最高管理者能清除全站快取')
  await exec(pool, "INSERT INTO counters (k, n) VALUES (?, 1) ON DUPLICATE KEY UPDATE n = n + 1", [`cache:${req.sandbox!.id}:${scope === 'all' ? 'all' : req.site!.id}`])
  await audit(req, 'other', scope === 'all' ? '清除全站快取' : '清除本站快取', req.site!.name)
  res.json({ message: scope === 'all' ? '已清除所有站台的快取，各站下一次開啟會重新產生' : '已清除本站快取' })
})

/* ------------------------------------------------------------ 儀表板 */
systemRouter.get('/dashboard', async (req, res) => {
  const sid = req.site!.id
  const me = req.user!.id
  const others = has(req, 'content.others')
  const count = async (sql: string, p: unknown[]) => Number((await q(pool, sql, p))[0].n)
  const site = { code: req.site!.code, isMain: req.site!.isMain, homeId: req.site!.settings.web.homePageId }
  const out: Record<string, unknown> = {}
  if (has(req, 'page.view')) out.pages = await count("SELECT COUNT(*) AS n FROM contents WHERE site_id = ? AND kind = 'page' AND deleted_at IS NULL", [sid])
  if (has(req, 'post.view')) {
    out.posts = await count(`SELECT COUNT(*) AS n FROM contents WHERE site_id = ? AND kind IN ('post','link') AND deleted_at IS NULL${others ? '' : ' AND author_id = ?'}`, others ? [sid] : [sid, me])
    // 我的草稿、被退回的（投稿者最需要看到的）
    out.myDrafts = (await q(pool, `${LIST_SELECT} WHERE c.site_id = ? AND c.author_id = ? AND c.deleted_at IS NULL AND (c.visibility = 'draft' OR c.pending_body IS NOT NULL) ORDER BY c.updated_at DESC LIMIT 5`, [sid, me])).map((r) => listItem(r, site))
  }
  if (has(req, 'post.review')) out.reviews = (await q(pool, `${LIST_SELECT} WHERE c.site_id = ? AND c.review_status = 'pending' AND c.deleted_at IS NULL AND (c.review_by IS NULL OR c.review_by <> ?) ORDER BY c.review_at`, [sid, me])).map((r) => listItem(r, site))
  if (has(req, 'media.view')) out.media = await count('SELECT COUNT(*) AS n FROM media WHERE site_id = ?', [sid])
  if (has(req, 'user.view')) out.users = await count("SELECT COUNT(*) AS n FROM users WHERE site_id = ? AND status = 'active'", [sid])
  out.recent = (await q(pool, `${LIST_SELECT} WHERE c.site_id = ? AND c.deleted_at IS NULL${others ? '' : ' AND c.author_id = ?'} ORDER BY c.updated_at DESC LIMIT 6`, others ? [sid] : [sid, me]))
    .filter((r) => (r.kind === 'page' ? has(req, 'page.view') : has(req, 'post.view'))).map((r) => listItem(r, site))
  out.views = await count("SELECT COALESCE(SUM(views), 0) AS n FROM contents WHERE site_id = ? AND deleted_at IS NULL", [sid])
  out.logins = (await q(pool, "SELECT message, created_at, ip FROM logs WHERE site_id = ? AND user_id = ? AND action = 'auth' ORDER BY id DESC LIMIT 5", [sid, me])).map((r) => ({ message: r.message, at: iso(r.created_at), ip: r.ip }))
  // 需要注意的事：首頁、導覽列失效連結、沒有替代文字的圖片
  const notices: { level: 'warn' | 'info'; text: string; to?: string }[] = []
  if (has(req, 'nav.manage')) {
    const broken = await q(pool, "SELECT i.title, n.title AS nav, c.visibility, c.deleted_at, c.review_status, c.reject_reason, c.published_at, c.show_from, c.show_to, c.id FROM nav_items i JOIN navbars n ON n.id = i.navbar_id LEFT JOIN contents c ON c.id = i.ref_id WHERE n.site_id = ? AND i.type IN ('page','post')", [sid])
    const hidden = broken.filter((b) => !b.id || !['publish', 'password'].includes(statusOf(b)))
    if (hidden.length) notices.push({ level: 'warn', text: `導覽列有 ${hidden.length} 個項目連到未發布或已刪除的內容，前台已先隱藏：${hidden.map((h) => `「${h.title}」`).join('')}`, to: '/panel/navbars' })
  }
  if (has(req, 'media.view')) {
    const noAlt = await count("SELECT COUNT(*) AS n FROM media WHERE site_id = ? AND mime LIKE 'image/%' AND alt = ''", [sid])
    if (noAlt) notices.push({ level: 'info', text: `有 ${noAlt} 張圖片還沒有替代文字，視障朋友會不知道圖片內容`, to: '/panel/media?noalt=1' })
  }
  if (req.user!.mustChange) notices.unshift({ level: 'warn', text: '你的密碼需要變更，變更前無法使用其他功能', to: '/panel/profile' })
  out.notices = notices
  res.json(out)
})

/* ------------------------------------------------------------ 區塊版型（站台共用）、我的元件（個人）、樣式片段 */
systemRouter.get('/blocks', async (req, res) => {
  if (!has(req, 'page.edit') && !has(req, 'post.edit') && !has(req, 'theme.edit')) throw forbidden()
  const rows = await q(pool, "SELECT b.*, u.name AS owner_name FROM blocks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.site_id = ? AND (b.scope IN ('site','style') OR b.owner_id = ?) ORDER BY b.scope, b.category, b.name", [req.site!.id, req.user!.id])
  res.json({ items: rows.map((b) => ({ id: b.id, scope: b.scope, name: b.name, category: b.category, owner: b.owner_name, mine: b.owner_id === req.user!.id, body: json(b.body, { html: '', css: '' }), createdAt: iso(b.created_at) })) })
})
const blockSchema = z.object({ scope: z.enum(['site', 'mine', 'style']), name: z.string().trim().min(1, '請輸入名稱').max(80), category: z.string().trim().max(40).default(''), body: bodySchema })
systemRouter.post('/blocks', async (req, res) => {
  const v = body(req, blockSchema)
  if (v.scope === 'site' && !has(req, 'page.template')) throw forbidden('建立站台共用的區塊版型需要「管理頁面模板」權限')
  if (v.scope === 'style' && !has(req, 'setting.style')) throw forbidden()
  if (v.scope === 'mine' && !has(req, 'page.edit') && !has(req, 'post.edit')) throw forbidden()
  const r = await exec(pool, 'INSERT INTO blocks (sandbox_id, site_id, scope, owner_id, name, category, body) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.sandbox!.id, req.site!.id, v.scope, req.user!.id, plain(v.name), plain(v.category), JSON.stringify(cleanBody(v.body))])
  await audit(req, 'create', { site: '新增區塊版型', mine: '新增我的元件', style: '新增樣式片段' }[v.scope], v.name)
  res.status(201).json({ id: r.insertId, message: `已存成「${v.name}」` })
})
systemRouter.post('/blocks/:id/delete', async (req, res) => {
  const [b] = await q(pool, 'SELECT * FROM blocks WHERE id = ? AND site_id = ?', [Number(req.params.id), req.site!.id])
  if (!b) throw notFound()
  const ok = b.owner_id === req.user!.id || (b.scope === 'site' && has(req, 'page.template') && has(req, 'content.others')) || (b.scope === 'style' && has(req, 'setting.style'))
  if (!ok) throw forbidden('只能刪除自己建立的元件')
  await exec(pool, 'DELETE FROM blocks WHERE id = ?', [b.id])
  await audit(req, 'delete', '刪除區塊', b.name as string)
  res.json({ message: '已刪除' })
})

/* ------------------------------------------------------------ 敏感操作前再確認密碼（刪除站台、匯出資料） */
export async function confirmPassword(req: Request, password: unknown) {
  const [u] = await q(pool, 'SELECT password_hash FROM users WHERE id = ?', [req.user!.id])
  if (typeof password !== 'string' || !password || !(await bcrypt.compare(password, u.password_hash as string))) throw badRequest('密碼不正確', { password: '密碼不正確' })
}
void tx

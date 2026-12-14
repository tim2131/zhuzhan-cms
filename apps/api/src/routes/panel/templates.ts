// 頁面模板、文章模板、版面配置（頁首、頁尾）；四種都有修訂版本
import { Router, type Request } from 'express'
import { z } from 'zod'
import { bodySchema, type Permission } from '@zz/shared'
import { exec, json, pool, q, tx, type Db, type Row } from '../../db/pool'
import { badRequest, forbidden, HttpError, notFound } from '../../lib/errors'
import { cleanBody, plain, sameBody, type Body } from '../../lib/sanitize'
import { has } from '../../middleware/auth'
import { body as parse } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { deleteRevisions, getRevision, listRevisions, saveRevision } from '../../services/revisions'
import { iso, like, str } from '../../services/util'

export const templatesRouter = Router()
type TType = 'page' | 'post' | 'header' | 'footer'
const LABEL: Record<TType, string> = { page: '頁面模板', post: '文章模板', header: '頁首', footer: '頁尾' }
const perm = (t: TType): Permission => (t === 'page' ? 'page.template' : t === 'post' ? 'post.template' : 'theme.edit')
const typeOf = (v: unknown): TType => (['page', 'post', 'header', 'footer'].includes(String(v)) ? (v as TType) : 'page')
const keep = (req: Request) => req.site!.settings.web.revisions.page ?? 20

async function load(db: Db, req: Request, id: number, write = false) {
  const [t] = await q(db, 'SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id WHERE t.id = ? AND t.site_id = ?', [id, req.site!.id])
  if (!t) throw notFound('找不到這個模板')
  if (!has(req, perm(t.type as TType))) throw forbidden()
  // 模板只有建立者能編輯，除非有「管理他人內容」權限；頁首頁尾是全站共用，不限建立者
  if (write && (t.type === 'page' || t.type === 'post') && t.author_id !== req.user!.id && !has(req, 'content.others')) throw forbidden('只能修改自己建立的模板')
  return t
}
const item = (t: Row) => ({
  id: t.id as number, type: t.type as TType, name: t.name as string, description: t.description as string, status: t.status as string,
  author: t.author_id && !t.author_name ? '已刪除的使用者' : ((t.author_name as string) ?? ''), authorId: t.author_id as number | null,
  updatedAt: iso(t.updated_at), createdAt: iso(t.created_at),
})

templatesRouter.get('/templates', async (req, res) => {
  const type = typeOf(req.query.type)
  // 新增頁面或文章時要能選模板，所以有編輯權限也可以讀啟用中的模板
  const pick = req.query.active === '1' && has(req, type === 'page' ? 'page.edit' : 'post.edit')
  if (!has(req, perm(type)) && !pick) throw forbidden()
  const kw = str(req.query.q, 60)
  const rows = await q(pool, `SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id
    WHERE t.site_id = ? AND t.type = ? ${pick ? "AND t.status = 'active'" : ''} ${kw ? 'AND t.name LIKE ?' : ''} ORDER BY ${type === 'header' || type === 'footer' ? 't.id' : 't.name'}`,
  [req.site!.id, type, ...(kw ? [like(kw)] : [])])
  res.json({ items: rows.map(item) })
})

/** 版面配置：頁首與頁尾各一份，沒有就建立空白的 */
templatesRouter.get('/layout', async (req, res) => {
  if (!has(req, 'theme.edit')) throw forbidden()
  const out: Record<string, unknown> = {}
  for (const type of ['header', 'footer'] as const) {
    let [t] = await q(pool, 'SELECT t.*, u.name AS author_name FROM templates t LEFT JOIN users u ON u.id = t.author_id WHERE t.site_id = ? AND t.type = ? ORDER BY t.id LIMIT 1', [req.site!.id, type])
    if (!t) {
      const r = await exec(pool, "INSERT INTO templates (sandbox_id, site_id, type, name, status, body) VALUES (?, ?, ?, ?, 'active', ?)", [req.sandbox!.id, req.site!.id, type, LABEL[type], JSON.stringify({ html: '', css: '' })])
      ;[t] = await q(pool, 'SELECT * FROM templates WHERE id = ?', [r.insertId])
    }
    out[type] = { ...item(t), revisionCount: (await listRevisions(pool, req.sandbox!.id, 'template', t.id as number)).length }
  }
  res.json(out)
})

templatesRouter.get('/templates/:id', async (req, res) => {
  const t = await load(pool, req, Number(req.params.id))
  res.json({ ...item(t), body: json<Body>(t.body, { html: '', css: '' }), options: json(t.options, {}), revisionCount: (await listRevisions(pool, req.sandbox!.id, 'template', t.id as number)).length, canEdit: t.type === 'header' || t.type === 'footer' || t.author_id === req.user!.id || has(req, 'content.others') })
})

const createSchema = z.object({ type: z.enum(['page', 'post']), name: z.string().trim().min(1, '請輸入模板名稱').max(120), description: z.string().trim().max(300).optional(), fromContentId: z.number().int().positive().optional() })
templatesRouter.post('/templates', async (req, res) => {
  const v = parse(req, createSchema)
  if (!has(req, perm(v.type))) throw forbidden()
  let b: Body = { html: '', css: '' }
  // 「另存為模板」：從現有頁面或文章建立
  if (v.fromContentId) {
    const [c] = await q(pool, 'SELECT body, kind FROM contents WHERE id = ? AND site_id = ?', [v.fromContentId, req.site!.id])
    if (!c) throw badRequest('找不到來源內容')
    b = json(c.body, b)
  }
  const r = await exec(pool, "INSERT INTO templates (sandbox_id, site_id, type, name, description, status, author_id, body) VALUES (?, ?, ?, ?, ?, 'disabled', ?, ?)", [req.sandbox!.id, req.site!.id, v.type, plain(v.name), plain(v.description ?? ''), req.user!.id, JSON.stringify(cleanBody(b))])
  await saveRevision(pool, req, 'template', r.insertId, plain(v.name), cleanBody(b), '建立', keep(req))
  await audit(req, 'create', `新增${LABEL[v.type]}`, v.name)
  res.status(201).json({ id: r.insertId, message: `已建立${LABEL[v.type]}（停用中，確認內容後再啟用）` })
})

const saveSchema = z.object({ name: z.string().trim().min(1, '請輸入名稱').max(120).optional(), description: z.string().trim().max(300).optional(), body: bodySchema.optional(), options: z.record(z.string(), z.unknown()).optional(), note: z.string().max(120).optional(), baseUpdatedAt: z.string().nullable().optional(), force: z.boolean().optional() })

async function saveTemplate(db: Db, req: Request, t: Row, v: z.infer<typeof saveSchema>, note?: string) {
  if (v.baseUpdatedAt && !v.force && v.baseUpdatedAt !== iso(t.updated_at)) throw new HttpError(409, '這個模板在你開啟後已被其他人修改，要覆蓋對方的修改嗎？', 'EDIT_CONFLICT')
  const before = json<Body>(t.body, { html: '', css: '' })
  const next = v.body ? cleanBody(v.body) : before
  const name = v.name ? plain(v.name) : (t.name as string)
  await exec(db, 'UPDATE templates SET name = ?, description = ?, body = ?, options = ?, updated_at = ? WHERE id = ?', [
    name, v.description !== undefined ? plain(v.description) : t.description, JSON.stringify(next), JSON.stringify({ ...json(t.options, {}), ...(v.options ?? {}) }), new Date(), t.id])
  const saved = await saveRevision(db, req, 'template', t.id as number, name, next, note ?? v.note ?? '', keep(req))
  if (!sameBody(before, next) || name !== t.name) await audit(req, 'update', `更新${LABEL[t.type as TType]}`, name, undefined, db)
  return saved
}

templatesRouter.put('/templates/:id', async (req, res) => {
  const v = parse(req, saveSchema)
  const out = await tx(async (conn) => {
    const t = await load(conn, req, Number(req.params.id), true)
    await saveTemplate(conn, req, t, v)
    const [fresh] = await q(conn, 'SELECT * FROM templates WHERE id = ?', [t.id])
    const global = t.type === 'header' || t.type === 'footer'
    let pages = 0
    if (global) pages = Number((await q(conn, "SELECT COUNT(*) AS n FROM contents WHERE site_id = ? AND visibility <> 'draft' AND deleted_at IS NULL", [req.site!.id]))[0].n)
    return { message: global ? `已儲存，全站 ${pages} 個頁面與文章的${LABEL[t.type as TType]}已更新` : '已儲存', updatedAt: iso(fresh.updated_at) }
  })
  res.json(out)
})

templatesRouter.post('/templates/status', async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0)
  const status = req.body?.status === 'active' ? 'active' : 'disabled'
  const rows = ids.length ? await q(pool, "SELECT * FROM templates WHERE id IN (?) AND site_id = ? AND type IN ('page','post')", [ids, req.site!.id]) : []
  const ok = rows.filter((t) => has(req, perm(t.type as TType)) && (t.author_id === req.user!.id || has(req, 'content.others')))
  if (ok.length) await exec(pool, 'UPDATE templates SET status = ? WHERE id IN (?)', [status, ok.map((t) => t.id)])
  if (ok.length) await audit(req, 'update', status === 'active' ? '啟用模板' : '停用模板', ok.map((t) => t.name).join('、'))
  res.json({ message: `已${status === 'active' ? '啟用' : '停用'} ${ok.length} 個模板${rows.length > ok.length ? `，略過 ${rows.length - ok.length} 個不是你建立的模板` : ''}` })
})

templatesRouter.post('/templates/:id/duplicate', async (req, res) => {
  const t = await load(pool, req, Number(req.params.id))
  if (t.type === 'header' || t.type === 'footer') throw badRequest('頁首頁尾不能複製')
  const name = `${t.name}（複本）`.slice(0, 120)
  const r = await exec(pool, "INSERT INTO templates (sandbox_id, site_id, type, name, description, status, author_id, body, options) VALUES (?, ?, ?, ?, ?, 'disabled', ?, ?, ?)", [req.sandbox!.id, req.site!.id, t.type, name, t.description, req.user!.id, t.body, t.options])
  await saveRevision(pool, req, 'template', r.insertId, name, json(t.body, { html: '', css: '' }), '複製', keep(req))
  await audit(req, 'create', `複製${LABEL[t.type as TType]}`, name)
  res.status(201).json({ id: r.insertId, message: '已複製（停用中）' })
})

/** 刪除模板：修訂版本一併刪除 */
templatesRouter.post('/templates/delete', async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0)
  const rows = ids.length ? await q(pool, "SELECT * FROM templates WHERE id IN (?) AND site_id = ? AND type IN ('page','post')", [ids, req.site!.id]) : []
  const ok = rows.filter((t) => has(req, perm(t.type as TType)) && (t.author_id === req.user!.id || has(req, 'content.others')))
  if (ok.length) {
    await tx(async (conn) => {
      await exec(conn, 'DELETE FROM templates WHERE id IN (?)', [ok.map((t) => t.id)])
      await deleteRevisions(conn, req.sandbox!.id, 'template', ok.map((t) => t.id as number))
      await audit(req, 'delete', '刪除模板', ok.map((t) => t.name).join('、'), undefined, conn)
    })
  }
  res.json({ message: `已刪除 ${ok.length} 個模板${rows.length > ok.length ? `，略過 ${rows.length - ok.length} 個不是你建立的模板` : ''}` })
})

/* ------------------------------------------------------------ 修訂版本 */
templatesRouter.get('/templates/:id/revisions', async (req, res) => {
  const t = await load(pool, req, Number(req.params.id))
  const items = await listRevisions(pool, req.sandbox!.id, 'template', t.id as number)
  const cur = json<Body>(t.body, { html: '', css: '' })
  let currentId: number | null = null
  for (const v of items) { const full = await getRevision(pool, req.sandbox!.id, 'template', t.id as number, v.id); if (full && sameBody(full.body, cur)) { currentId = v.id; break } }
  res.json({ title: t.name, type: t.type, items, currentId, keep: keep(req), canRestore: t.type === 'header' || t.type === 'footer' || t.author_id === req.user!.id || has(req, 'content.others') })
})
templatesRouter.get('/templates/:id/revisions/:rid', async (req, res) => {
  const t = await load(pool, req, Number(req.params.id))
  const v = await getRevision(pool, req.sandbox!.id, 'template', t.id as number, Number(req.params.rid))
  if (!v) throw notFound('找不到這個版本')
  res.json(v)
})
templatesRouter.post('/templates/:id/revisions/:rid/restore', async (req, res) => {
  const out = await tx(async (conn) => {
    const t = await load(conn, req, Number(req.params.id), true)
    const v = await getRevision(conn, req.sandbox!.id, 'template', t.id as number, Number(req.params.rid))
    if (!v) throw notFound('找不到這個版本')
    const no = (await listRevisions(conn, req.sandbox!.id, 'template', t.id as number)).find((x) => x.id === v.id)?.no
    await saveTemplate(conn, req, t, { body: v.body }, `還原自第 ${no} 版`)
    await audit(req, 'restore', '還原修訂版本', `${t.name}（第 ${no} 版）`, undefined, conn)
    const global = t.type === 'header' || t.type === 'footer'
    return { message: global ? `已還原，全站${LABEL[t.type as TType]}已更新` : t.status === 'active' ? '已還原，之後用這個模板建立的內容會套用還原後的版本' : '已還原（模板停用中）' }
  })
  res.json(out)
})

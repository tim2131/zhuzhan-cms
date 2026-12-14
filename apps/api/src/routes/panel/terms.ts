// 文章分類、文章標籤、媒體分類
// 「未分類」與「最新消息」不能刪除、代稱不能改（文章沒選分類時要歸到未分類；子站台最新消息靠代稱彙整）
import { Router } from 'express'
import { toSlug, termSchema } from '@zz/shared'
import { exec, pool, q, tx } from '../../db/pool'
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors'
import { plain } from '../../lib/sanitize'
import { has, need } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { like, str } from '../../services/util'

export const termsRouter = Router()
type Tax = 'post_category' | 'post_tag' | 'media_category'
const TAX: Record<Tax, string> = { post_category: '文章分類', post_tag: '文章標籤', media_category: '媒體分類' }
const taxOf = (v: unknown): Tax => (v === 'post_tag' || v === 'media_category' ? v : 'post_category')
const LOCK_REASON: Record<number, string> = { 1: '「最新消息」是首頁與子站台最新消息彙整使用的分類，不能刪除，代稱也不能修改', 2: '「未分類」是沒選分類時自動歸入的分類，不能刪除，代稱也不能修改' }

termsRouter.get('/terms', async (req, res) => {
  const tax = taxOf(req.query.taxonomy)
  // 寫文章、選媒體時也要讀分類清單
  if (!has(req, 'term.manage') && !has(req, tax === 'media_category' ? 'media.view' : 'post.edit')) throw forbidden()
  const kw = str(req.query.q, 60)
  const countSql = tax === 'media_category' ? 'SELECT COUNT(*) FROM media m WHERE m.category_id = t.id'
    : tax === 'post_tag' ? 'SELECT COUNT(*) FROM content_tags ct JOIN contents c ON c.id = ct.content_id WHERE ct.term_id = t.id AND c.deleted_at IS NULL'
      : 'SELECT COUNT(*) FROM contents c WHERE c.category_id = t.id AND c.deleted_at IS NULL'
  const rows = await q(pool, `SELECT t.*, (${countSql}) AS n FROM terms t WHERE t.site_id = ? AND t.taxonomy = ? ${kw ? 'AND (t.name LIKE ? OR t.slug LIKE ?)' : ''} ORDER BY t.locked = 2 DESC, t.name`, [req.site!.id, tax, ...(kw ? [like(kw), like(kw)] : [])])
  res.json({
    items: rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, description: r.description, count: Number(r.n), locked: Number(r.locked), lockReason: LOCK_REASON[Number(r.locked)] ?? null })),
    label: TAX[tax],
  })
})

async function uniqueSlug(siteId: number, tax: Tax, slug: string, self = 0) {
  const [d] = await q(pool, 'SELECT id FROM terms WHERE site_id = ? AND taxonomy = ? AND slug = ? AND id <> ?', [siteId, tax, slug, self])
  if (d) throw conflict(`代稱「${slug}」已經有人用了`, { slug: '代稱重複' })
}

termsRouter.post('/terms', need('term.manage'), async (req, res) => {
  const tax = taxOf(req.body?.taxonomy)
  const v = body(req, termSchema)
  const name = plain(v.name)
  const slug = toSlug(v.slug || name)
  if (!slug) throw badRequest('代稱只能使用文字、數字與連字號', { slug: '格式不正確' })
  const [dupName] = await q(pool, 'SELECT id FROM terms WHERE site_id = ? AND taxonomy = ? AND name = ?', [req.site!.id, tax, name])
  if (dupName) throw conflict(`已經有名為「${name}」的${TAX[tax]}`, { name: '名稱重複' })
  await uniqueSlug(req.site!.id, tax, slug)
  const r = await exec(pool, 'INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description) VALUES (?, ?, ?, ?, ?, ?)', [req.sandbox!.id, req.site!.id, tax, name, slug, plain(v.description ?? '')])
  await audit(req, 'create', `新增${TAX[tax]}`, name)
  res.status(201).json({ id: r.insertId, message: `已新增${TAX[tax]}「${name}」` })
})

termsRouter.put('/terms/:id', need('term.manage'), async (req, res) => {
  const [t] = await q(pool, 'SELECT * FROM terms WHERE id = ? AND site_id = ?', [Number(req.params.id), req.site!.id])
  if (!t) throw notFound()
  const v = body(req, termSchema)
  const name = plain(v.name)
  let slug = t.slug as string
  if (v.slug !== undefined && toSlug(v.slug) !== slug) {
    if (t.locked) throw badRequest(LOCK_REASON[Number(t.locked)], { slug: '這個分類的代稱不能修改' })
    slug = toSlug(v.slug || name)
    await uniqueSlug(req.site!.id, t.taxonomy as Tax, slug, t.id as number)
  }
  await exec(pool, 'UPDATE terms SET name = ?, slug = ?, description = ? WHERE id = ?', [name, slug, plain(v.description ?? ''), t.id])
  await audit(req, 'update', `更新${TAX[t.taxonomy as Tax]}`, name, t.name !== name ? { name: { from: t.name, to: name } } : undefined)
  res.json({ message: '已儲存' })
})

/** 刪除：分類下的文章改歸「未分類」；媒體改成沒有分類；標籤直接移除 */
termsRouter.post('/terms/delete', need('term.manage'), async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0).slice(0, 200)
  if (!ids.length) throw badRequest('請先勾選項目')
  const out = await tx(async (conn) => {
    const rows = await q(conn, 'SELECT * FROM terms WHERE id IN (?) AND site_id = ?', [ids, req.site!.id])
    const skipped = rows.filter((r) => r.locked).map((r) => ({ id: r.id, title: r.name, reason: LOCK_REASON[Number(r.locked)] }))
    const del = rows.filter((r) => !r.locked)
    if (del.length) {
      const dids = del.map((r) => r.id)
      const tax = del[0].taxonomy as Tax
      if (tax === 'post_category') {
        const [un] = await q(conn, "SELECT id FROM terms WHERE site_id = ? AND taxonomy = 'post_category' AND slug = 'uncategorized'", [req.site!.id])
        await exec(conn, 'UPDATE contents SET category_id = ? WHERE category_id IN (?)', [un?.id ?? null, dids])
      }
      if (tax === 'media_category') await exec(conn, 'UPDATE media SET category_id = NULL WHERE category_id IN (?)', [dids])
      await exec(conn, 'DELETE FROM terms WHERE id IN (?)', [dids])
      await audit(req, 'delete', `刪除${TAX[tax]}`, del.map((r) => r.name).join('、'), undefined, conn)
    }
    let message = del.length ? `已刪除 ${del.length} 筆` : '沒有刪除任何項目'
    if (!del.length && skipped.length === 1) message = skipped[0].reason
    else if (skipped.length) message += `，略過 ${skipped.length} 筆（${skipped.map((s) => s.title).join('、')} 不能刪除）`
    return { message, skipped }
  })
  res.json(out)
})

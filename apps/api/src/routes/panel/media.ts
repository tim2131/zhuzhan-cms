// 媒體庫：上傳（依內容判斷格式、檢查副檔名）、列表、編輯、裁切另存、刪除（顯示使用位置）
import { createHash } from 'node:crypto'
import express, { Router, type Request } from 'express'
import { z } from 'zod'
import { mediaNameSchema, UPLOAD_MAX_BYTES, UPLOAD_TYPES } from '@zz/shared'
import { exec, pool, q, tx, type Row } from '../../db/pool'
import { checkUpload, imageSize } from '../../lib/filetype'
import { badRequest, forbidden, notFound } from '../../lib/errors'
import { plain } from '../../lib/sanitize'
import { has } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { iso, like, paging, str } from '../../services/util'

export const mediaRouter = Router()

export const mediaSrc = (m: Record<string, unknown>) => (m.src as string) || `/api/media/${m.id}/file`
const item = (m: Row) => ({
  id: m.id as number, name: m.name as string, mime: m.mime as string, size: Number(m.size), width: m.width as number | null, height: m.height as number | null,
  alt: m.alt as string, caption: m.caption as string, category: m.category_id ? { id: m.category_id as number, name: (m.category_name as string) ?? '' } : null,
  uploader: { id: m.uploader_id as number | null, name: m.uploader_id && !m.uploader_name ? '已刪除的使用者' : ((m.uploader_name as string) ?? '系統') },
  src: mediaSrc(m), createdAt: iso(m.created_at), group: UPLOAD_TYPES.find((t) => t.mime === m.mime)?.group ?? '其他',
})
const SELECT = 'SELECT m.id, m.name, m.mime, m.size, m.width, m.height, m.alt, m.caption, m.category_id, m.uploader_id, m.src, m.created_at, t.name AS category_name, u.name AS uploader_name FROM media m LEFT JOIN terms t ON t.id = m.category_id LEFT JOIN users u ON u.id = m.uploader_id'
const canEdit = (req: Request, m: Row) => (m.uploader_id === req.user!.id && has(req, 'media.upload')) || (has(req, 'media.edit') && has(req, 'content.others'))

mediaRouter.get('/media', async (req, res) => {
  // 媒體選擇器（編輯器、精選圖片）也用這支：有上傳權限就能讀
  if (!has(req, 'media.view') && !has(req, 'media.upload')) throw forbidden()
  const { page, per, offset } = paging(req.query, 60)
  const where = ['m.site_id = ?']; const params: unknown[] = [req.site!.id]
  const kw = str(req.query.q, 60); if (kw) { where.push('(m.name LIKE ? OR m.alt LIKE ?)'); params.push(like(kw), like(kw)) }
  const cat = str(req.query.category, 20)
  if (cat === 'none') where.push('m.category_id IS NULL')
  else if (Number(cat) > 0) { where.push('m.category_id = ?'); params.push(Number(cat)) }
  const group = str(req.query.group, 10)
  if (group) { const mimes = UPLOAD_TYPES.filter((t) => t.group === group).map((t) => t.mime); where.push('m.mime IN (?)'); params.push(mimes.length ? mimes : ['-']) }
  if (req.query.noalt === '1') where.push("m.mime LIKE 'image/%' AND m.alt = ''")
  if (req.query.mine === '1' || !has(req, 'media.view')) { where.push('m.uploader_id = ?'); params.push(req.user!.id) }
  const [{ n }] = await q(pool, `SELECT COUNT(*) AS n FROM media m WHERE ${where.join(' AND ')}`, params)
  const rows = await q(pool, `${SELECT} WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT ? OFFSET ?`, [...params, per, offset])
  res.json({ items: rows.map(item), total: Number(n), page, per, types: UPLOAD_TYPES, maxBytes: UPLOAD_MAX_BYTES })
})

/** 這個媒體被哪些內容用到（刪除前提醒） */
async function usage(req: Request, ids: number[]) {
  const out: Record<number, string[]> = {}
  for (const mid of ids) {
    const needle = like(`/api/media/${mid}/file`)
    const [m] = await q(pool, 'SELECT src FROM media WHERE id = ?', [mid])
    const srcNeedle = m?.src ? like(String(m.src)) : needle
    const rows = await q(pool, `SELECT title, kind FROM contents WHERE site_id = ? AND deleted_at IS NULL AND (featured_media_id = ? OR body LIKE ? OR body LIKE ?) LIMIT 20`, [req.site!.id, mid, needle, srcNeedle])
    const feeds = await q(pool, 'SELECT f.title FROM feed_items i JOIN feeds f ON f.id = i.feed_id WHERE f.site_id = ? AND i.media_id = ?', [req.site!.id, mid])
    const tpl = await q(pool, 'SELECT name FROM templates WHERE site_id = ? AND (body LIKE ? OR body LIKE ?)', [req.site!.id, needle, srcNeedle])
    const navs = await q(pool, 'SELECT title FROM navbars WHERE site_id = ? AND brand_media_id = ?', [req.site!.id, mid])
    const web = req.site!.settings.web as unknown as Record<string, unknown>
    const set = Object.entries({ logo: '網站 Logo', favicon: '網站圖示', shareImage: '分享圖片' }).filter(([k]) => Number(web[k] ?? 0) === mid).map(([, n]) => n)
    out[mid] = [...set.map((n) => `網站設定「${n}」`), ...rows.map((r) => `${r.kind === 'page' ? '頁面' : '文章'}「${r.title}」`), ...feeds.map((f) => `橫幅「${f.title}」`), ...navs.map((n) => `導覽列「${n.title}」`), ...tpl.map((t) => `版面／模板「${t.name}」`)]
  }
  return out
}

mediaRouter.get('/media/:id', async (req, res) => {
  const [m] = await q(pool, `${SELECT} WHERE m.id = ? AND m.site_id = ?`, [Number(req.params.id), req.site!.id])
  if (!m) throw notFound('找不到這個檔案')
  if (!has(req, 'media.view') && m.uploader_id !== req.user!.id) throw forbidden()
  res.json({ ...item(m), usage: (await usage(req, [m.id as number]))[m.id as number], canEdit: canEdit(req, m) })
})

/** 上傳：一次一個檔案，內容放在 request body，檔名放在 X-Filename 標頭（URL 編碼） */
mediaRouter.post('/media/upload', express.raw({ type: () => true, limit: UPLOAD_MAX_BYTES }), async (req, res) => {
  if (!has(req, 'media.upload')) throw forbidden()
  const buf = req.body as Buffer
  if (!Buffer.isBuffer(buf) || !buf.length) throw badRequest('沒有收到檔案內容')
  let filename = ''
  try { filename = decodeURIComponent(String(req.get('x-filename') ?? '')) } catch { throw badRequest('檔名格式不正確') }
  filename = filename.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 160)
  const nameCheck = mediaNameSchema.safeParse(filename)
  if (!nameCheck.success) throw badRequest(nameCheck.error.issues[0].message)
  const check = checkUpload(buf, filename)
  if (!check.ok) throw badRequest(check.message)
  const size = check.mime.startsWith('image/') ? imageSize(buf, check.mime) : null
  const replaceId = Number(req.get('x-replace-id')) || 0
  const catId = Number(req.get('x-category-id')) || null
  if (replaceId) {
    // 裁切後覆蓋原檔（「另存新檔」則走一般上傳）
    const [m] = await q(pool, 'SELECT * FROM media WHERE id = ? AND site_id = ?', [replaceId, req.site!.id])
    if (!m) throw notFound()
    if (!canEdit(req, m)) throw forbidden('只能修改自己上傳的檔案')
    if (m.mime !== check.mime) throw badRequest('覆蓋原檔時格式要和原檔相同，或改用「另存新檔」')
    await exec(pool, 'UPDATE media SET data = ?, size = ?, width = ?, height = ?, src = NULL WHERE id = ?', [buf, buf.length, size?.width ?? null, size?.height ?? null, m.id])
    await audit(req, 'update', '編輯圖片（覆蓋原檔）', m.name as string)
    const [fresh] = await q(pool, `${SELECT} WHERE m.id = ?`, [m.id])
    res.json({ item: item(fresh), message: '已覆蓋原圖' })
    return
  }
  if (catId) { const [t] = await q(pool, "SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'media_category'", [catId, req.site!.id]); if (!t) throw badRequest('分類不存在') }
  const alt = plain(decodeURIComponent(String(req.get('x-alt') ?? ''))).slice(0, 200)
  const r = await exec(pool, 'INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, category_id, uploader_id, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    req.sandbox!.id, req.site!.id, filename, check.mime, buf.length, size?.width ?? null, size?.height ?? null, alt, catId, req.user!.id, buf])
  await audit(req, 'create', '上傳媒體', filename)
  const [fresh] = await q(pool, `${SELECT} WHERE m.id = ?`, [r.insertId])
  res.status(201).json({ item: item(fresh), message: `已上傳「${filename}」` })
})

const editSchema = z.object({ name: mediaNameSchema, alt: z.string().trim().max(200).default(''), caption: z.string().trim().max(300).default(''), categoryId: z.number().int().positive().nullable().optional() })
mediaRouter.put('/media/:id', async (req, res) => {
  const v = body(req, editSchema)
  const [m] = await q(pool, 'SELECT * FROM media WHERE id = ? AND site_id = ?', [Number(req.params.id), req.site!.id])
  if (!m) throw notFound()
  if (!canEdit(req, m)) throw forbidden('只能修改自己上傳的檔案')
  // 改名不能換副檔名（避免把圖片改成 .html）
  const oldExt = String(m.name).split('.').pop()?.toLowerCase()
  if (String(v.name).split('.').pop()?.toLowerCase() !== oldExt) throw badRequest(`副檔名不能修改，請保留 .${oldExt}`, { name: '副檔名不能修改' })
  if (v.categoryId) { const [t] = await q(pool, "SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'media_category'", [v.categoryId, req.site!.id]); if (!t) throw badRequest('分類不存在', { categoryId: '分類不存在' }) }
  await exec(pool, 'UPDATE media SET name = ?, alt = ?, caption = ?, category_id = ? WHERE id = ?', [v.name, plain(v.alt), plain(v.caption), v.categoryId ?? null, m.id])
  await audit(req, 'update', '編輯媒體資訊', v.name)
  res.json({ message: '已儲存' })
})

/** 刪除：有被使用時先回傳使用位置，使用者確認後帶 force 再刪 */
mediaRouter.post('/media/delete', async (req, res) => {
  const ids: number[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0).slice(0, 100)
  if (!ids.length) throw badRequest('請先勾選檔案')
  const rows = await q(pool, 'SELECT * FROM media WHERE id IN (?) AND site_id = ?', [ids, req.site!.id])
  const ok = rows.filter((m) => canEdit(req, m))
  const used = await usage(req, ok.map((m) => m.id as number))
  const inUse = ok.filter((m) => used[m.id as number].length)
  if (inUse.length && !req.body?.force) {
    res.status(409).json({ error: { code: 'IN_USE', message: '有檔案正在使用中，刪除後這些地方的圖片會無法顯示', details: inUse.map((m) => ({ id: m.id, name: m.name, usage: used[m.id as number] })) } })
    return
  }
  if (ok.length) {
    await tx(async (conn) => {
      await exec(conn, 'UPDATE contents SET featured_media_id = NULL WHERE featured_media_id IN (?)', [ok.map((m) => m.id)])
      await exec(conn, 'UPDATE feed_items SET media_id = NULL WHERE media_id IN (?)', [ok.map((m) => m.id)])
      await exec(conn, 'DELETE FROM media WHERE id IN (?)', [ok.map((m) => m.id)])
      await audit(req, 'delete', '刪除媒體', ok.map((m) => m.name).join('、'), undefined, conn)
    })
  }
  res.json({ message: `已刪除 ${ok.length} 個檔案${rows.length > ok.length ? `，略過 ${rows.length - ok.length} 個不是你上傳的檔案` : ''}` })
})

/** 前台讀檔（不在 /panel 底下）：只給同一個沙盒；加 nosniff 與 sandbox CSP，即使內容有問題也不會執行。
 *  ?w= 縮小版由正式環境（Laravel＋GD）產生；這個對照用的 Node 版沒有影像函式庫，一律給原圖 */
export const mediaFileRouter = Router()
mediaFileRouter.get('/media/:id/file', async (req, res) => {
  const [m] = await q(pool, 'SELECT name, mime, data, created_at FROM media WHERE id = ? AND sandbox_id = ?', [Number(req.params.id), req.sandbox?.id ?? ''])
  if (!m || !m.data) throw notFound('找不到檔案')
  const inline = /^(image|audio|video)\/|application\/pdf/.test(m.mime as string)
  res.setHeader('Content-Type', m.mime as string)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox")
  const etag = `"${createHash('md5').update(m.data as Buffer).digest('hex')}"`
  res.setHeader('ETag', etag)
  res.setHeader('Cache-Control', 'private, max-age=3600, must-revalidate')
  if (req.headers['if-none-match'] === etag) { res.status(304).end(); return }
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(m.name as string)}`)
  res.end(m.data as Buffer)
})

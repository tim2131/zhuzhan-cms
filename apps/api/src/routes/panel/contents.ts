// 頁面、文章、外部連結：列表、新增、存檔、送審與審核、回收桶、修訂版本
import { Router, type Request } from 'express'
import bcrypt from 'bcryptjs'
import { bulkSchema, contentCreateSchema, contentSaveSchema, TRASH_DAYS, type ContentSave, type Permission } from '@zz/shared'
import { exec, json, pool, q, tx, type Db, type Row } from '../../db/pool'
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../lib/errors'
import { cleanBody, cleanHtml, plain, sameBody, type Body } from '../../lib/sanitize'
import { has } from '../../middleware/auth'
import { body as parse, parseData } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { bodyOf, contentUrl, isLive, LIST_SELECT, listItem, loadContent, navUsage, resolveSlug, statusOf, tagIdsOf, uncategorizedId, type Kind } from '../../services/content'
import { getRevision, listRevisions, saveRevision } from '../../services/revisions'
import { iso, like, paging, str, ymd } from '../../services/util'

export const contentsRouter = Router()

const P = {
  view: (k: Kind): Permission => (k === 'page' ? 'page.view' : 'post.view'),
  edit: (k: Kind): Permission => (k === 'page' ? 'page.edit' : 'post.edit'),
  publish: (k: Kind): Permission => (k === 'page' ? 'page.publish' : 'post.publish'),
  trash: (k: Kind): Permission => (k === 'page' ? 'page.trash' : 'post.trash'),
  delete: (k: Kind): Permission => (k === 'page' ? 'page.delete' : 'post.delete'),
}
const KIND_LABEL: Record<Kind, string> = { page: '頁面', post: '文章', link: '外部連結' }
const must = (req: Request, perm: Permission) => { if (!has(req, perm)) throw forbidden() }
const kindsOf = (k: string): Kind[] => (k === 'page' ? ['page'] : ['post', 'link'])
const siteInfo = (req: Request) => ({ code: req.site!.code, isMain: req.site!.isMain, homeId: req.site!.settings.web.homePageId })
const keepCount = (req: Request, kind: Kind) => req.site!.settings.web.revisions[kind === 'page' ? 'page' : 'post'] ?? 20
const id = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw notFound(); return n }

/** 修改稿（已上線的文章被沒有發布權限的人修改時，先存在 pending_body） */
interface Draft { title: string; body: Body; excerpt: string; categoryId: number | null; tagIds: number[]; featuredMediaId: number | null }

/** 回收桶超過 30 天的自動永久刪除（列表時順便清，不必排程） */
async function purgeTrash(req: Request) {
  const before = new Date(Date.now() - TRASH_DAYS * 86400e3)
  const old = await q<{ id: number }>(pool, 'SELECT id FROM contents WHERE site_id = ? AND deleted_at < ?', [req.site!.id, before])
  if (!old.length) return
  await exec(pool, 'DELETE FROM contents WHERE id IN (?)', [old.map((r) => r.id)])
  await exec(pool, "DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN (?)", [req.sandbox!.id, old.map((r) => r.id)])
}

/* ------------------------------------------------------------ 列表 */
contentsRouter.get('/contents', async (req, res) => {
  const kind = req.query.kind === 'page' ? 'page' : 'post'
  must(req, P.view(kind))
  await purgeTrash(req)
  const { page, per, offset } = paging(req.query)
  const where = ['c.site_id = ?', 'c.kind IN (?)']
  const params: unknown[] = [req.site!.id, kindsOf(kind)]
  // 沒有「管理他人內容」權限：只看得到自己的
  const mineOnly = !has(req, 'content.others') || req.query.mine === '1'
  if (mineOnly) { where.push('c.author_id = ?'); params.push(req.user!.id) }
  const keyword = str(req.query.q, 60)
  if (keyword) { where.push('(c.title LIKE ? OR c.slug LIKE ?)'); params.push(like(keyword), like(keyword)) }
  const cat = Number(req.query.category); if (cat > 0) { where.push('c.category_id = ?'); params.push(cat) }
  const tag = Number(req.query.tag); if (tag > 0) { where.push('c.id IN (SELECT content_id FROM content_tags WHERE term_id = ?)'); params.push(tag) }
  const author = Number(req.query.author); if (author > 0) { where.push('c.author_id = ?'); params.push(author) }

  // 各狀態的數量（頁籤用），回收桶另計
  const all = await q(pool, `SELECT c.id, c.visibility, c.review_status, c.reject_reason, c.published_at, c.show_from, c.show_to, c.deleted_at FROM contents c WHERE ${where.join(' AND ')}`, params)
  const counts: Record<string, number> = { all: 0 }
  for (const r of all) { const s = statusOf(r); counts[s] = (counts[s] ?? 0) + 1; if (s !== 'trash') counts.all++ }
  const status = str(req.query.status, 20) || 'all'
  const ids = all.filter((r) => (status === 'all' ? !r.deleted_at : statusOf(r) === status)).map((r) => r.id as number)
  // 排序：預設依日期新到舊（新建立的在最上面）
  const SORT: Record<string, string> = { date: 'COALESCE(c.published_at, c.created_at)', updated: 'c.updated_at', title: 'c.title', views: 'c.views' }
  const sort = SORT[str(req.query.sort, 10)] ?? SORT.date
  const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC'
  const rows = ids.length ? await q(pool, `${LIST_SELECT} WHERE c.id IN (?) ORDER BY ${sort} ${dir}, c.id DESC LIMIT ? OFFSET ?`, [ids, per, offset]) : []
  res.json({ items: rows.map((r) => listItem(r, siteInfo(req))), total: ids.length, page, per, counts, mineOnly })
})

/** 導覽列、站內連結選擇器：最新 50 筆已發布內容，其餘用關鍵字搜尋 */
contentsRouter.get('/contents/lookup', async (req, res) => {
  const kind = req.query.kind === 'page' ? 'page' : 'post'
  if (!has(req, 'nav.manage') && !has(req, P.edit(kind))) throw forbidden()
  const keyword = str(req.query.q, 60)
  const include = Number(req.query.include) || 0
  const rows = await q(pool, `SELECT id, kind, title, slug, url, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents
    WHERE site_id = ? AND kind = ? AND deleted_at IS NULL ${keyword ? 'AND title LIKE ?' : ''} ORDER BY COALESCE(published_at, created_at) DESC LIMIT 50`,
  [req.site!.id, kind, ...(keyword ? [like(keyword)] : [])])
  // 目前選到的目標一定在選項裡
  if (include && !rows.some((r) => r.id === include)) rows.unshift(...(await q(pool, 'SELECT id, kind, title, slug, url, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents WHERE id = ? AND site_id = ?', [include, req.site!.id])))
  res.json({ items: rows.map((r) => ({ id: r.id, title: r.title, status: statusOf(r), url: contentUrl(req.site!.code, req.site!.isMain, r, req.site!.settings.web.homePageId) })) })
})

/* ------------------------------------------------------------ 單筆 */
async function detail(db: Db, req: Request, r: Row) {
  const draft = json<Draft | null>(r.pending_body, null)
  const tagIds = await tagIdsOf(db, r.id as number)
  const [author] = await q(db, 'SELECT name FROM users WHERE id = ?', [r.author_id ?? 0])
  const [reviewer] = r.review_by ? await q(db, 'SELECT name FROM users WHERE id = ?', [r.review_by]) : []
  const live = { title: r.title as string, body: bodyOf(r) ?? { html: '', css: '' }, excerpt: r.excerpt as string, categoryId: (r.category_id as number) ?? null, tagIds, featuredMediaId: (r.featured_media_id as number) ?? null }
  const kind = r.kind as Kind
  return {
    ...listItem({ ...r, author_name: author?.name, pending_body: !!draft }, siteInfo(req)),
    slug: r.slug as string, url: r.kind === 'link' ? (r.url as string) : contentUrl(req.site!.code, req.site!.isMain, r, req.site!.settings.web.homePageId),
    // 編輯器載入的是「工作稿」：有修改稿就載修改稿
    working: draft ?? live, live: draft ? live : null,
    seo: json(r.seo, {}), options: json(r.options, {}), showFrom: ymd(r.show_from), showTo: ymd(r.show_to), hasPassword: !!r.password,
    review: { status: r.review_status as string, target: r.review_target as string | null, by: (reviewer?.name as string) ?? null, byMe: r.review_by === req.user!.id, at: iso(r.review_at), rejectReason: r.reject_reason as string | null },
    can: {
      edit: has(req, P.edit(kind)) && (r.author_id === req.user!.id || has(req, 'content.others')),
      publish: has(req, P.publish(kind)),
      // 不能審核自己送出的送審
      review: kind !== 'page' && has(req, 'post.review') && r.review_status === 'pending' && r.review_by !== req.user!.id,
      trash: has(req, P.trash(kind)),
      html: has(req, 'html.custom'),
    },
    navUsage: kind === 'link' ? [] : await navUsage(db, req.site!.id, kind, [r.id as number]),
    revisionCount: Number((await q(db, "SELECT COUNT(*) AS n FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id = ?", [req.sandbox!.id, r.id]))[0].n),
    updatedAt: iso(r.updated_at),
  }
}

contentsRouter.get('/contents/:id', async (req, res) => {
  const r = await loadContent(pool, req, id(req.params.id), ['page', 'post', 'link'])
  must(req, P.view(r.kind as Kind))
  if (r.author_id !== req.user!.id && !has(req, 'content.others')) throw forbidden('只能查看自己建立的內容')
  res.json(await detail(pool, req, r))
})

/* ------------------------------------------------------------ 新增：按下「新增」才建立 */
contentsRouter.post('/contents', async (req, res) => {
  const input = parse(req, contentCreateSchema)
  const kind = input.kind
  must(req, P.edit(kind))
  // 外部連結存檔即上線，需要直接發布權限
  if (kind === 'link') { must(req, 'post.publish'); if (!input.url) throw badRequest('請輸入外部連結網址', { url: '請輸入網址' }) }
  const out = await tx(async (conn) => {
    let body: Body = { html: '', css: '' }
    let options = {}
    if (input.templateId) {
      const [t] = await q(conn, "SELECT body, options, status FROM templates WHERE id = ? AND site_id = ? AND type = ?", [input.templateId, req.site!.id, kind === 'page' ? 'page' : 'post'])
      if (!t) throw badRequest('找不到這個模板')
      body = json(t.body, body); options = json(t.options, {})
    }
    const title = plain(input.title)
    const slug = await resolveSlug(conn, req.site!.id, kind, undefined, title)
    const cat = kind === 'page' ? null : await checkCategory(conn, req, input.categoryId)
    const r = await exec(conn, 'INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, url, category_id, options, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      req.sandbox!.id, req.site!.id, kind, title, slug, kind === 'link' ? 'publish' : 'draft', req.user!.id, JSON.stringify(cleanBody(body)), input.url ?? null, cat, JSON.stringify(options), kind === 'link' ? new Date() : null])
    await audit(req, 'create', `新增${KIND_LABEL[kind]}`, title, undefined, conn)
    return r.insertId
  })
  res.status(201).json({ id: out, message: `已建立${KIND_LABEL[kind]}` })
})

async function checkCategory(db: Db, req: Request, catId: number | null | undefined) {
  if (!catId) return uncategorizedId(db, req.site!.id)
  const [t] = await q(db, "SELECT id FROM terms WHERE id = ? AND site_id = ? AND taxonomy = 'post_category'", [catId, req.site!.id])
  if (!t) throw badRequest('分類不存在，請重新選擇', { categoryId: '分類不存在' })
  return catId
}
async function checkTags(db: Db, req: Request, ids: number[]) {
  const uniq = [...new Set(ids)]
  if (!uniq.length) return []
  const ok = await q<{ id: number }>(db, "SELECT id FROM terms WHERE id IN (?) AND site_id = ? AND taxonomy = 'post_tag'", [uniq, req.site!.id])
  if (ok.length !== uniq.length) throw badRequest('有標籤已被刪除，請重新選擇', { tagIds: '標籤不存在' })
  return uniq.sort((a, b) => a - b)
}
async function checkMedia(db: Db, req: Request, mid: number | null | undefined) {
  if (!mid) return null
  const [m] = await q(db, 'SELECT id FROM media WHERE id = ? AND site_id = ?', [mid, req.site!.id])
  if (!m) throw badRequest('精選圖片已被刪除，請重新選擇', { featuredMediaId: '圖片不存在' })
  return mid
}
/** 沒有「自訂 HTML」權限的人，不能新增自訂 HTML 元件（原本就有的可以保留） */
function guardCustomHtml(req: Request, before: Body | null, after: Body) {
  if (has(req, 'html.custom')) return
  const count = (b: Body | null) => (b?.html.match(/data-zz-c="html"/g) ?? []).length
  if (count(after) > count(before)) throw forbidden('你的帳號不能使用「自訂 HTML」元件，請改用其他元件或請管理者協助')
}

/* ------------------------------------------------------------ 存檔（含送審規則） */
type SaveResult = { message: string; notices: string[]; revision: boolean }

async function saveContent(conn: Db, req: Request, r: Row, input: ContentSave, opts: { note?: string; submit?: string | null } = {}): Promise<SaveResult> {
  const kind = r.kind as Kind
  const cid = r.id as number
  const canPub = has(req, P.publish(kind))
  const notices: string[] = []
  const homeId = req.site!.settings.web.homePageId
  const curTags = await tagIdsOf(conn, cid)
  const draftNow = json<Draft | null>(r.pending_body, null)
  const live: Draft = { title: r.title as string, body: bodyOf(r) ?? { html: '', css: '' }, excerpt: r.excerpt as string, categoryId: (r.category_id as number) ?? null, tagIds: curTags, featuredMediaId: (r.featured_media_id as number) ?? null }
  const working = draftNow ?? live

  // 別人同時改過：回 409，讓使用者選擇覆蓋或重新載入
  if (input.baseUpdatedAt && !input.force && iso(r.updated_at) !== input.baseUpdatedAt) {
    const [u] = await q(conn, "SELECT user_name, created_at FROM logs WHERE site_id = ? AND target = ? AND action = 'update' ORDER BY id DESC LIMIT 1", [req.site!.id, r.title])
    throw new HttpError(409, `這筆內容在你開啟後已被${u ? `「${u.user_name}」` : '其他人'}修改，要覆蓋對方的修改嗎？`, 'EDIT_CONFLICT')
  }

  const next: Draft = {
    title: input.title !== undefined ? plain(input.title) : working.title,
    body: input.body ? cleanBody(input.body) : working.body,
    excerpt: input.excerpt !== undefined ? plain(input.excerpt) : working.excerpt,
    categoryId: kind === 'page' ? null : input.categoryId !== undefined ? await checkCategory(conn, req, input.categoryId) : working.categoryId,
    tagIds: kind === 'page' ? [] : input.tagIds ? await checkTags(conn, req, input.tagIds) : working.tagIds,
    featuredMediaId: input.featuredMediaId !== undefined ? await checkMedia(conn, req, input.featuredMediaId) : working.featuredMediaId,
  }
  if (!next.title) throw badRequest('請輸入標題', { title: '請輸入標題' })
  guardCustomHtml(req, working.body, next.body)
  const changed = next.title !== working.title || !sameBody(next.body, working.body) || next.categoryId !== working.categoryId || next.tagIds.join() !== working.tagIds.join() || next.excerpt !== working.excerpt || next.featuredMediaId !== working.featuredMediaId

  const sets: Record<string, unknown> = {}
  const wasLive = !r.deleted_at && r.visibility !== 'draft'
  let visibility = (r.visibility as string)
  if (kind === 'link' && input.url !== undefined) sets.url = input.url
  if (kind === 'page') sets.slug = await resolveSlug(conn, req.site!.id, kind, input.slug, next.title, cid)
  if (input.seo) sets.seo = JSON.stringify({ title: plain(input.seo.title ?? ''), description: plain(input.seo.description ?? ''), noindex: !!input.seo.noindex })
  if (input.options) sets.options = JSON.stringify({ ...json(r.options, {}), ...input.options })
  if (input.showFrom !== undefined) sets.show_from = input.showFrom
  if (input.showTo !== undefined) sets.show_to = input.showTo

  let message = '已儲存'
  if (canPub) {
    // 有發布權限：直接寫入
    Object.assign(sets, { title: next.title, body: JSON.stringify(next.body), excerpt: next.excerpt, category_id: next.categoryId, featured_media_id: next.featuredMediaId })
    if (input.visibility) visibility = input.visibility
    if (kind === 'page' && cid === homeId && visibility !== 'publish') throw badRequest('這是網站首頁，必須維持發布。要下架請先到「網站設定」更換首頁')
    sets.visibility = visibility
    if (visibility === 'password') {
      if (input.password) sets.password = await bcrypt.hash(input.password, 10)
      else if (!r.password) throw badRequest('受密碼保護的內容請設定密碼', { password: '請設定密碼' })
    }
    if (input.publishedAt !== undefined) sets.published_at = input.publishedAt ? new Date(input.publishedAt) : null
    if (visibility !== 'draft' && !r.published_at && !sets.published_at) sets.published_at = new Date()
    if (r.review_status === 'pending' || draftNow) {
      Object.assign(sets, { review_status: 'none', review_target: null, review_by: null, review_at: null, pending_body: null })
      if (r.review_status === 'pending') notices.push('這篇原本在審核中，你的儲存已直接套用並結束審核。')
    }
    if (visibility !== 'draft') sets.reject_reason = null
    message = visibility === 'draft' ? '已儲存草稿' : wasLive ? '已儲存，前台已更新' : '已發布'
    if (wasLive && visibility === 'draft' && kind !== 'link') {
      const navs = await navUsage(conn, req.site!.id, kind, [cid])
      if (navs.length) notices.push(`導覽列「${navs.join('」、「')}」有連到這${KIND_LABEL[kind]}，前台會先隱藏該項目，重新發布後自動恢復。`)
    }
  } else {
    // 沒有發布權限：已上線的內容改存修改稿；草稿直接改
    const isLiveNow = r.visibility !== 'draft' && !draftNow ? true : !!draftNow
    if (isLiveNow) sets.pending_body = JSON.stringify(next)
    else Object.assign(sets, { title: next.title, body: JSON.stringify(next.body), excerpt: next.excerpt, category_id: next.categoryId, featured_media_id: next.featuredMediaId })
    if (r.review_status === 'pending') {
      if (changed && !opts.submit) {
        // 送審後又改內容：撤回送審，避免審核者通過的是沒看過的版本
        Object.assign(sets, { review_status: 'none', review_target: null, review_by: null, review_at: null })
        message = '內容有修改，已撤回送審並改回草稿，確認後請重新送審'
      } else message = '已儲存，仍在審核中'
    } else message = isLiveNow ? '已儲存修改稿，送審通過後才會更新前台' : '已儲存草稿'
    if (input.visibility && input.visibility !== 'draft' && !opts.submit && r.visibility === 'draft') notices.push('你的帳號需要送審才能發布，請按「送審」。')
  }
  if (opts.submit) {
    if (r.review_status === 'pending' && !changed) throw conflict('這篇已在審核中，不必重複送審')
    Object.assign(sets, { review_status: 'pending', review_target: opts.submit, review_by: req.user!.id, review_at: new Date(), reject_reason: null })
    message = '已送審，管理者審核通過後就會發布'
  }

  sets.updated_at = new Date()
  const keys = Object.keys(sets)
  await exec(conn, `UPDATE contents SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => sets[k]), cid])
  if (kind !== 'page' && (canPub || r.visibility === 'draft') && next.tagIds.join() !== curTags.join()) {
    await exec(conn, 'DELETE FROM content_tags WHERE content_id = ?', [cid])
    if (next.tagIds.length) await exec(conn, 'INSERT INTO content_tags (content_id, term_id) VALUES ?', [next.tagIds.map((t) => [cid, t])])
  }
  const note = opts.note ?? input.note ?? (opts.submit ? '送審' : !canPub && sets.pending_body ? '修改稿' : '')
  const revision = await saveRevision(conn, req, 'content', cid, next.title, next.body, note, keepCount(req, kind))
  if (changed || input.visibility || opts.submit) await audit(req, 'update', opts.submit ? `送審${KIND_LABEL[kind]}` : `更新${KIND_LABEL[kind]}`, next.title, undefined, conn)
  return { message, notices, revision }
}

contentsRouter.put('/contents/:id', async (req, res) => {
  const input = parse(req, contentSaveSchema)
  const out = await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['page', 'post', 'link'], { write: true })
    must(req, P.edit(r.kind as Kind))
    if (r.deleted_at) throw badRequest('回收桶裡的內容要先還原才能編輯')
    const result = await saveContent(conn, req, r, input)
    const [fresh] = await q(conn, 'SELECT * FROM contents WHERE id = ?', [r.id])
    return { ...result, item: await detail(conn, req, fresh) }
  })
  res.json(out)
})

/* ------------------------------------------------------------ 送審與審核（文章） */
contentsRouter.post('/contents/:id/submit', async (req, res) => {
  const target = ['publish', 'private', 'password'].includes(req.body?.target) ? (req.body.target as string) : 'publish'
  const out = await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['post'], { write: true })
    must(req, 'post.edit')
    if (r.review_status === 'pending') throw conflict('這篇已在審核中，不必重複送審')
    const input = req.body?.content ? parseData(req.body.content, contentSaveSchema) : ({ title: r.title } as ContentSave)
    return saveContent(conn, req, r, input, { submit: target })
  })
  res.json(out)
})

contentsRouter.post('/contents/:id/approve', async (req, res) => {
  must(req, 'post.review')
  const out = await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['post'])
    if (r.review_status !== 'pending') throw conflict('這篇已不在審核中（可能作者撤回或已有人審核）')
    if (r.review_by === req.user!.id) throw forbidden('不能審核自己送出的送審，請由其他管理者審核')
    const draft = json<Draft | null>(r.pending_body, null)
    const sets: Record<string, unknown> = { visibility: r.review_target ?? 'publish', review_status: 'none', review_target: null, review_by: null, review_at: null, reject_reason: null, pending_body: null, updated_at: new Date() }
    if (!r.published_at) sets.published_at = new Date()
    if (draft) {
      Object.assign(sets, { title: draft.title, body: JSON.stringify(draft.body), excerpt: draft.excerpt, category_id: draft.categoryId, featured_media_id: draft.featuredMediaId })
      await exec(conn, 'DELETE FROM content_tags WHERE content_id = ?', [r.id])
      if (draft.tagIds.length) await exec(conn, 'INSERT INTO content_tags (content_id, term_id) VALUES ?', [draft.tagIds.map((t) => [r.id, t])])
    }
    const keys = Object.keys(sets)
    await exec(conn, `UPDATE contents SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => sets[k]), r.id])
    await saveRevision(conn, req, 'content', r.id as number, (draft?.title ?? r.title) as string, draft?.body ?? bodyOf(r)!, '審核通過', keepCount(req, 'post'))
    await audit(req, 'update', '審核通過', (draft?.title ?? r.title) as string, undefined, conn)
    return { message: '已通過，文章已發布' }
  })
  res.json(out)
})

contentsRouter.post('/contents/:id/reject', async (req, res) => {
  must(req, 'post.review')
  const reason = plain(str(req.body?.reason, 300))
  if (!reason) throw badRequest('請寫下退回原因，作者才知道要改哪裡', { reason: '請輸入退回原因' })
  await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['post'])
    if (r.review_status !== 'pending') throw conflict('這篇已不在審核中')
    if (r.review_by === req.user!.id) throw forbidden('不能審核自己送出的送審')
    // 修改稿保留，作者可以接著改
    await exec(conn, "UPDATE contents SET review_status = 'none', review_target = NULL, review_at = NULL, reject_reason = ?, updated_at = ? WHERE id = ?", [reason, new Date(), r.id])
    await audit(req, 'update', '退回文章', r.title as string, { reason }, conn)
  })
  res.json({ message: '已退回，作者會在文章列表看到退回原因' })
})

/* ------------------------------------------------------------ 複製 */
contentsRouter.post('/contents/:id/duplicate', async (req, res) => {
  const out = await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['page', 'post'])
    must(req, P.edit(r.kind as Kind))
    const title = `${r.title}（複本）`.slice(0, 200)
    const slug = await resolveSlug(conn, req.site!.id, r.kind as Kind, undefined, `${r.slug || r.title}-copy`)
    const ins = await exec(conn, 'INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, excerpt, category_id, featured_media_id, seo, options) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      req.sandbox!.id, req.site!.id, r.kind, title, slug, 'draft', req.user!.id, r.body, r.excerpt, r.category_id, r.featured_media_id, r.seo, r.options])
    const tags = await tagIdsOf(conn, r.id as number)
    if (tags.length) await exec(conn, 'INSERT INTO content_tags (content_id, term_id) VALUES ?', [tags.map((t) => [ins.insertId, t])])
    await audit(req, 'create', `複製${KIND_LABEL[r.kind as Kind]}`, title, { from: r.id }, conn)
    return ins.insertId
  })
  res.status(201).json({ id: out, message: '已複製成草稿' })
})

/* ------------------------------------------------------------ 批次：回收桶、還原、永久刪除、發布 */
contentsRouter.post('/contents/bulk', async (req, res) => {
  const { ids, action } = parse(req, bulkSchema)
  const kind: Kind = req.body?.kind === 'page' ? 'page' : 'post'
  const perm = action === 'delete' ? P.delete(kind) : action === 'trash' || action === 'restore' ? P.trash(kind) : P.publish(kind)
  must(req, perm)
  const out = await tx(async (conn) => {
    const rows = await q(conn, 'SELECT * FROM contents WHERE id IN (?) AND site_id = ? AND kind IN (?)', [ids, req.site!.id, kindsOf(kind)])
    const skipped: { id: number; title: string; reason: string }[] = []
    const done: Row[] = []
    const homeId = req.site!.settings.web.homePageId
    for (const r of rows) {
      const skip = (reason: string) => skipped.push({ id: r.id as number, title: r.title as string, reason })
      if (r.author_id !== req.user!.id && !has(req, 'content.others')) { skip('不是你建立的內容'); continue }
      if (kind === 'page' && r.id === homeId && (action === 'trash' || action === 'delete' || action === 'draft')) { skip('網站首頁不能移至回收桶或下架，請先到網站設定更換首頁'); continue }
      if (action === 'delete' && !r.deleted_at) { skip('要先移至回收桶才能永久刪除'); continue }
      if (action === 'restore' && !r.deleted_at) { skip('不在回收桶裡'); continue }
      if ((action === 'publish' || action === 'draft') && r.deleted_at) { skip('在回收桶裡，請先還原'); continue }
      done.push(r)
    }
    const dids = done.map((r) => r.id as number)
    const notices: string[] = []
    if (dids.length) {
      if (action === 'trash') await exec(conn, 'UPDATE contents SET deleted_at = ? WHERE id IN (?)', [new Date(), dids])
      if (action === 'restore') await exec(conn, 'UPDATE contents SET deleted_at = NULL WHERE id IN (?)', [dids])
      if (action === 'publish') await exec(conn, "UPDATE contents SET visibility = 'publish', published_at = COALESCE(published_at, ?), review_status = 'none', reject_reason = NULL, updated_at = ? WHERE id IN (?)", [new Date(), new Date(), dids])
      if (action === 'draft') await exec(conn, "UPDATE contents SET visibility = 'draft', updated_at = ? WHERE id IN (?)", [new Date(), dids])
      if (action === 'delete') {
        await exec(conn, 'DELETE FROM contents WHERE id IN (?)', [dids])
        await exec(conn, "DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN (?)", [req.sandbox!.id, dids])
      }
      if (['trash', 'delete', 'draft'].includes(action)) {
        const navs = await navUsage(conn, req.site!.id, kind === 'page' ? 'page' : 'post', dids)
        if (navs.length) notices.push(`導覽列「${navs.join('」、「')}」有連到這些${KIND_LABEL[kind]}，前台已先隱藏這些項目${action === 'delete' ? '，建議到導覽列移除' : '，還原或重新發布後自動恢復'}。`)
      }
      const label = { trash: '移至回收桶', restore: '從回收桶還原', delete: '永久刪除', publish: '發布', draft: '改為草稿' }[action]
      await audit(req, action === 'delete' || action === 'trash' ? 'delete' : action === 'restore' ? 'restore' : 'update', `${label}${KIND_LABEL[kind]}`, done.map((r) => r.title).join('、').slice(0, 200), { ids: dids }, conn)
    }
    const label = { trash: '移至回收桶', restore: '還原', delete: '永久刪除', publish: '發布', draft: '改為草稿' }[action]
    let message = dids.length ? `已${label} ${dids.length} 筆` : '沒有可處理的項目'
    if (skipped.length) message += `，略過 ${skipped.length} 筆`
    if (dids.length === 0 && skipped.length === 1) message = skipped[0].reason
    return { done: dids, skipped, message, notices }
  })
  res.json(out)
})

contentsRouter.post('/contents/empty-trash', async (req, res) => {
  const kind: Kind = req.body?.kind === 'page' ? 'page' : 'post'
  must(req, P.delete(kind))
  const mine = has(req, 'content.others') ? '' : ' AND author_id = ?'
  const rows = await q<{ id: number }>(pool, `SELECT id FROM contents WHERE site_id = ? AND kind IN (?) AND deleted_at IS NOT NULL${mine}`, [req.site!.id, kindsOf(kind), ...(mine ? [req.user!.id] : [])])
  if (rows.length) {
    await exec(pool, 'DELETE FROM contents WHERE id IN (?)', [rows.map((r) => r.id)])
    await exec(pool, "DELETE FROM revisions WHERE sandbox_id = ? AND entity = 'content' AND entity_id IN (?)", [req.sandbox!.id, rows.map((r) => r.id)])
    await audit(req, 'delete', `清空${KIND_LABEL[kind]}回收桶`, `${rows.length} 筆`)
  }
  res.json({ message: rows.length ? `已永久刪除 ${rows.length} 筆` : '回收桶是空的' })
})

/* ------------------------------------------------------------ 修訂版本 */
contentsRouter.get('/contents/:id/revisions', async (req, res) => {
  const r = await loadContent(pool, req, id(req.params.id), ['page', 'post'])
  must(req, P.view(r.kind as Kind))
  const list = await listRevisions(pool, req.sandbox!.id, 'content', r.id as number)
  // 標出「目前版本」：和工作稿內容相同的最新一版
  const draft = json<Draft | null>(r.pending_body, null)
  const cur = draft ? draft.body : bodyOf(r)
  let currentId: number | null = null
  for (const v of list) { const full = await getRevision(pool, req.sandbox!.id, 'content', r.id as number, v.id); if (full && sameBody(full.body, cur) && full.title === (draft?.title ?? r.title)) { currentId = v.id; break } }
  res.json({ title: r.title, kind: r.kind, status: statusOf(r), isLive: isLive(r), items: list, currentId, keep: keepCount(req, r.kind as Kind), canRestore: has(req, P.edit(r.kind as Kind)) && (r.author_id === req.user!.id || has(req, 'content.others')) && !r.deleted_at })
})

contentsRouter.get('/contents/:id/revisions/:rid', async (req, res) => {
  const r = await loadContent(pool, req, id(req.params.id), ['page', 'post'])
  must(req, P.view(r.kind as Kind))
  const v = await getRevision(pool, req.sandbox!.id, 'content', r.id as number, id(req.params.rid))
  if (!v) throw notFound('找不到這個版本，可能超過保留份數已被清除')
  res.json(v)
})

contentsRouter.post('/contents/:id/revisions/:rid/restore', async (req, res) => {
  const out = await tx(async (conn) => {
    const r = await loadContent(conn, req, id(req.params.id), ['page', 'post'], { write: true })
    must(req, P.edit(r.kind as Kind))
    if (r.deleted_at) throw badRequest('回收桶裡的內容要先還原才能使用修訂版本')
    const v = await getRevision(conn, req.sandbox!.id, 'content', r.id as number, id(req.params.rid))
    if (!v) throw notFound('找不到這個版本')
    const list = await listRevisions(conn, req.sandbox!.id, 'content', r.id as number)
    const no = list.find((x) => x.id === v.id)?.no
    // 還原 = 用舊版內容存一次（同樣遵守送審規則），並留下一筆「還原自第 N 版」的新版本
    const result = await saveContent(conn, req, r, { title: v.title, body: v.body }, { note: `還原自第 ${no ?? '?'} 版` })
    const [fresh] = await q(conn, 'SELECT * FROM contents WHERE id = ?', [r.id])
    const live = fresh.visibility !== 'draft' && !fresh.pending_body
    await audit(req, 'restore', '還原修訂版本', `${r.title}（第 ${no} 版）`, undefined, conn)
    return { ...result, message: live ? '已還原，前台已更新' : fresh.pending_body ? '已還原成修改稿，送審通過後才會更新前台' : '已還原（草稿，尚未公開）' }
  })
  res.json(out)
})

export { cleanHtml }

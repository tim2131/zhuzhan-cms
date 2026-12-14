// 導覽列（三層樹狀）、橫幅與跑馬燈
import { Router, type Request } from 'express'
import { z } from 'zod'
import { exec, pool, q, tx, type Db } from '../../db/pool'
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors'
import { plain } from '../../lib/sanitize'
import { need } from '../../middleware/auth'
import { body } from '../../middleware/validate'
import { audit } from '../../services/audit'
import { contentUrl, statusOf } from '../../services/content'
import { mediaSrc } from './media'
import { iso, ymd } from '../../services/util'

export const navfeedsRouter = Router()

/** 這個導覽列／橫幅被哪些頁首、頁尾、頁面放進去（刪除前提醒） */
async function usedIn(db: Db, req: Request, key: 'nav' | 'feed', id: number) {
  const re = `&quot;${key}&quot;:${id}[,&]`
  const c = await q(db, 'SELECT title, kind FROM contents WHERE site_id = ? AND deleted_at IS NULL AND body REGEXP ?', [req.site!.id, re])
  const t = await q(db, 'SELECT name FROM templates WHERE site_id = ? AND body REGEXP ?', [req.site!.id, re])
  return [...t.map((x) => `「${x.name}」`), ...c.map((x) => `${x.kind === 'page' ? '頁面' : '文章'}「${x.title}」`)]
}

/* ------------------------------------------------------------ 導覽列 */
navfeedsRouter.get('/navbars', need('nav.manage'), async (req, res) => {
  const rows = await q(pool, 'SELECT n.*, (SELECT COUNT(*) FROM nav_items i WHERE i.navbar_id = n.id) AS n_items FROM navbars n WHERE n.site_id = ? ORDER BY n.id', [req.site!.id])
  res.json({ items: await Promise.all(rows.map(async (r) => ({ id: r.id, title: r.title, status: r.status, items: Number(r.n_items), createdAt: iso(r.created_at), usedIn: await usedIn(pool, req, 'nav', r.id as number) }))) })
})

navfeedsRouter.get('/navbars/:id', need('nav.manage'), async (req, res) => {
  const [n] = await q(pool, 'SELECT * FROM navbars WHERE id = ? AND site_id = ?', [Number(req.params.id), req.site!.id])
  if (!n) throw notFound('找不到這個導覽列')
  const items = await q(pool, 'SELECT * FROM nav_items WHERE navbar_id = ? ORDER BY parent_id IS NOT NULL, sort, id', [n.id])
  const refIds = items.filter((i) => i.ref_id && (i.type === 'page' || i.type === 'post')).map((i) => i.ref_id)
  const refs = refIds.length ? await q(pool, 'SELECT id, kind, title, slug, url, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents WHERE id IN (?) AND site_id = ?', [refIds, req.site!.id]) : []
  const cats = await q(pool, "SELECT id, name, slug FROM terms WHERE site_id = ? AND taxonomy = 'post_category'", [req.site!.id])
  const node = (i: Record<string, unknown>): Record<string, unknown> => {
    let target: Record<string, unknown> | null = null
    if (i.type === 'page' || i.type === 'post') {
      const c = refs.find((r) => r.id === i.ref_id)
      const st = c ? statusOf(c) : 'deleted'
      // 前台會隱藏的原因：給管理者看
      const hidden = !c ? '連到的內容已刪除' : st === 'trash' ? '連到的內容在回收桶' : ['draft', 'private', 'pending', 'rejected', 'scheduled', 'expired'].includes(st) ? `連到的內容目前是「${{ draft: '草稿', private: '私密', pending: '待審核', rejected: '已退回', scheduled: '尚未上架', expired: '已下架' }[st as 'draft']}」` : null
      target = { id: i.ref_id, title: c?.title ?? '（已刪除）', status: st, hidden, url: c ? contentUrl(req.site!.code, req.site!.isMain, c, req.site!.settings.web.homePageId) : null }
    }
    if (i.type === 'category') {
      const c = cats.find((x) => x.id === i.ref_id)
      target = { id: i.ref_id, title: c?.name ?? '（已刪除）', hidden: c ? null : '連到的分類已刪除', url: c ? `${req.site!.isMain ? '' : `/t/${req.site!.code}`}/news?category=${c.slug}` : null }
    }
    return { id: i.id, title: i.title, type: i.type, refId: i.ref_id, url: i.url, target, children: items.filter((c) => c.parent_id === i.id).map(node) }
  }
  res.json({
    id: n.id, title: n.title, status: n.status, brandMode: n.brand_mode, brandText: n.brand_text, brandMediaId: n.brand_media_id,
    items: items.filter((i) => !i.parent_id).map(node), usedIn: await usedIn(pool, req, 'nav', n.id as number),
  })
})

navfeedsRouter.post('/navbars', need('nav.manage'), async (req, res) => {
  const title = plain(String(typeof req.body?.title === 'string' ? req.body.title : '')).slice(0, 80)
  if (!title) throw badRequest('請輸入導覽列名稱', { title: '請輸入名稱' })
  const r = await exec(pool, 'INSERT INTO navbars (sandbox_id, site_id, title, brand_text) VALUES (?, ?, ?, ?)', [req.sandbox!.id, req.site!.id, title, req.site!.name])
  await audit(req, 'create', '新增導覽列', title)
  res.status(201).json({ id: r.insertId, message: '已建立導覽列' })
})

type NavNode = { title: string; type: 'page' | 'post' | 'category' | 'url' | 'heading'; refId?: number | null; url?: string | null; children?: NavNode[] }
const nodeSchema: z.ZodType<NavNode> = z.lazy(() => z.object({
  title: z.string({ error: '名稱必須是文字' }).trim().min(1, '請輸入選單名稱').max(80, '選單名稱最多 80 個字'),
  type: z.enum(['page', 'post', 'category', 'url', 'heading']),
  refId: z.number().int().positive().nullable().optional(),
  url: z.string().trim().max(500).nullable().optional(),
  children: z.array(nodeSchema).max(30).optional(),
}).superRefine((v, ctx) => {
  if (v.type === 'url' && !/^(https?:\/\/\S+|\/\S*|#\S*|mailto:\S+|tel:[\d+\-()#\s]+)$/i.test(v.url ?? '')) ctx.addIssue({ code: 'custom', path: ['url'], message: '網址要以 https://、/、#、mailto: 或 tel: 開頭' })
  if ((v.type === 'page' || v.type === 'post' || v.type === 'category') && !v.refId) ctx.addIssue({ code: 'custom', path: ['refId'], message: '請選擇要連到的目標' })
}))
const navSchema = z.object({
  title: z.string({ error: '名稱必須是文字' }).trim().min(1, '請輸入導覽列名稱').max(80),
  status: z.enum(['active', 'disabled']),
  brandMode: z.enum(['none', 'text', 'image']),
  brandText: z.string({ error: '品牌文字必須是文字' }).trim().max(60).default(''),
  brandMediaId: z.number().int().positive().nullable().optional(),
  items: z.array(nodeSchema).max(30),
})

navfeedsRouter.put('/navbars/:id', need('nav.manage'), async (req, res) => {
  const v = body(req, navSchema)
  const depth = (ns: NavNode[], d = 1): number => Math.max(d, ...ns.map((n) => (n.children?.length ? depth(n.children, d + 1) : d)))
  if (v.items.length && depth(v.items) > 3) throw badRequest('導覽列最多 3 層')
  await tx(async (conn) => {
    const [n] = await q(conn, 'SELECT * FROM navbars WHERE id = ? AND site_id = ?', [Number(req.params.id), req.site!.id])
    if (!n) throw notFound()
    // 檢查連結目標都屬於這個站台
    const all: NavNode[] = []; const walk = (ns: NavNode[]) => ns.forEach((x) => { all.push(x); walk(x.children ?? []) }); walk(v.items)
    const contentIds = all.filter((x) => x.type === 'page' || x.type === 'post').map((x) => x.refId!)
    if (contentIds.length) {
      const ok = await q(conn, 'SELECT id FROM contents WHERE id IN (?) AND site_id = ?', [contentIds, req.site!.id])
      if (ok.length !== new Set(contentIds).size) throw badRequest('有選單項目連到的內容已被刪除，請重新選擇')
    }
    if (v.brandMediaId && !(await q(conn, 'SELECT id FROM media WHERE id = ? AND site_id = ?', [v.brandMediaId, req.site!.id])).length) throw badRequest('品牌圖片已被刪除，請重新選擇', { brandMediaId: '圖片不存在' })
    await exec(conn, 'UPDATE navbars SET title = ?, status = ?, brand_mode = ?, brand_text = ?, brand_media_id = ? WHERE id = ?', [plain(v.title), v.status, v.brandMode, plain(v.brandText), v.brandMediaId ?? null, n.id])
    await exec(conn, 'DELETE FROM nav_items WHERE navbar_id = ?', [n.id])
    const insert = async (ns: NavNode[], parent: number | null) => {
      for (const [i, x] of ns.entries()) {
        const r = await exec(conn, 'INSERT INTO nav_items (navbar_id, parent_id, sort, title, type, ref_id, url) VALUES (?, ?, ?, ?, ?, ?, ?)', [n.id, parent, i + 1, plain(x.title), x.type, x.type === 'url' || x.type === 'heading' ? null : x.refId, x.type === 'url' ? x.url : null])
        if (x.children?.length) await insert(x.children, r.insertId)
      }
    }
    await insert(v.items, null)
    await audit(req, 'update', '更新導覽列', v.title, undefined, conn)
  })
  res.json({ message: '已儲存，前台導覽列已更新' })
})

navfeedsRouter.post('/navbars/delete', need('nav.manage'), async (req, res) => {
  const ids: number[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0)
  const rows = ids.length ? await q(pool, 'SELECT * FROM navbars WHERE id IN (?) AND site_id = ?', [ids, req.site!.id]) : []
  if (!req.body?.force) for (const r of rows) {
    const used = await usedIn(pool, req, 'nav', r.id as number)
    if (used.length) throw conflict(`導覽列「${r.title}」正在 ${used.join('、')} 使用，刪除後那裡的選單會消失。確定要刪除嗎？`, { usedIn: used })
  }
  if (rows.length) {
    await exec(pool, 'DELETE FROM navbars WHERE id IN (?)', [rows.map((r) => r.id)])
    await audit(req, 'delete', '刪除導覽列', rows.map((r) => r.title).join('、'))
  }
  res.json({ message: `已刪除 ${rows.length} 個導覽列` })
})

/* ------------------------------------------------------------ 橫幅、跑馬燈 */
const FEED = { banner: '橫幅', marquee: '跑馬燈' } as const
type FeedType = keyof typeof FEED
const permOf = (t: FeedType) => (t === 'banner' ? 'banner.manage' : 'marquee.manage') as 'banner.manage' | 'marquee.manage'
const feedType = (v: unknown): FeedType => (v === 'marquee' ? 'marquee' : 'banner')

async function loadFeed(req: Request, id: number) {
  const [f] = await q(pool, 'SELECT * FROM feeds WHERE id = ? AND site_id = ?', [id, req.site!.id])
  if (!f) throw notFound()
  if (!req.perms?.has(permOf(f.type as FeedType))) throw forbidden()
  return f
}

navfeedsRouter.get('/feeds', async (req, res) => {
  const type = feedType(req.query.type)
  if (!req.perms?.has(permOf(type))) throw forbidden()
  const rows = await q(pool, 'SELECT f.*, (SELECT COUNT(*) FROM feed_items i WHERE i.feed_id = f.id) AS n_items FROM feeds f WHERE f.site_id = ? AND f.type = ? ORDER BY f.id DESC', [req.site!.id, type])
  res.json({ items: await Promise.all(rows.map(async (r) => ({ id: r.id, title: r.title, status: r.status, items: Number(r.n_items), createdAt: iso(r.created_at), usedIn: await usedIn(pool, req, 'feed', r.id as number) }))) })
})

navfeedsRouter.get('/feeds/:id', async (req, res) => {
  const f = await loadFeed(req, Number(req.params.id))
  const items = await q(pool, 'SELECT i.*, m.src, m.name AS media_name, m.id AS mid FROM feed_items i LEFT JOIN media m ON m.id = i.media_id WHERE i.feed_id = ? ORDER BY i.sort, i.id', [f.id])
  res.json({
    id: f.id, type: f.type, title: f.title, status: f.status, usedIn: await usedIn(pool, req, 'feed', f.id as number),
    items: items.map((i) => ({ id: i.id, text: i.text, preText: i.pre_text, alt: i.alt, linkType: i.link_type, refId: i.ref_id, url: i.url, startAt: ymd(i.start_at), endAt: ymd(i.end_at), media: i.mid ? { id: i.mid, src: mediaSrc({ id: i.mid, src: i.src }), name: i.media_name } : null })),
  })
})

navfeedsRouter.post('/feeds', async (req, res) => {
  const type = feedType(req.body?.type)
  if (!req.perms?.has(permOf(type))) throw forbidden()
  const title = typeof req.body?.title === 'string' ? plain(req.body.title).slice(0, 80) : ''
  if (!title) throw badRequest(`請輸入${FEED[type]}名稱`, { title: '請輸入名稱' })
  const r = await exec(pool, 'INSERT INTO feeds (sandbox_id, site_id, type, title) VALUES (?, ?, ?, ?)', [req.sandbox!.id, req.site!.id, type, title])
  await audit(req, 'create', `新增${FEED[type]}`, title)
  res.status(201).json({ id: r.insertId, message: `已建立${FEED[type]}` })
})

const feedItem = z.object({
  text: z.string({ error: '文字必須是文字' }).trim().max(300, '最多 300 個字').default(''),
  preText: z.string({ error: '標題必須是文字' }).trim().max(120, '最多 120 個字').default(''),
  alt: z.string().trim().max(200).default(''),
  mediaId: z.number().int().positive().nullable().optional(),
  linkType: z.enum(['none', 'url', 'page', 'post']),
  refId: z.number().int().positive().nullable().optional(),
  url: z.string().trim().max(500).nullable().optional(),
  startAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  endAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).superRefine((v, ctx) => {
  if (v.linkType === 'url' && !/^(https?:\/\/\S+|\/\S*)$/i.test(v.url ?? '')) ctx.addIssue({ code: 'custom', path: ['url'], message: '網址要以 https:// 或 / 開頭' })
  if ((v.linkType === 'page' || v.linkType === 'post') && !v.refId) ctx.addIssue({ code: 'custom', path: ['refId'], message: '請選擇要連到的頁面或文章' })
  if (v.startAt && v.endAt && v.startAt > v.endAt) ctx.addIssue({ code: 'custom', path: ['endAt'], message: '結束日期不能早於開始日期' })
})
const feedSchema = z.object({ title: z.string({ error: '名稱必須是文字' }).trim().min(1, '請輸入名稱').max(80), status: z.enum(['active', 'disabled']), items: z.array(feedItem).max(20, '最多 20 個項目') })

navfeedsRouter.put('/feeds/:id', async (req, res) => {
  const f = await loadFeed(req, Number(req.params.id))
  const v = body(req, feedSchema)
  // 每個項目的必填欄位：錯誤標在該項目的欄位上（items.2.mediaId）
  const errors: Record<string, string> = {}
  v.items.forEach((it, i) => {
    if (f.type === 'banner' && !it.mediaId) errors[`items.${i}.mediaId`] = `第 ${i + 1} 張：請選擇圖片`
    if (f.type === 'banner' && it.mediaId && !it.alt) errors[`items.${i}.alt`] = `第 ${i + 1} 張：請填寫替代文字（無障礙需要）`
    if (f.type === 'marquee' && !it.text) errors[`items.${i}.text`] = `第 ${i + 1} 則：請輸入跑馬燈文字`
  })
  if (Object.keys(errors).length) throw badRequest(Object.values(errors).join('；'), errors)
  const changed = await tx(async (conn) => {
    const before = JSON.stringify(await q(conn, 'SELECT sort, media_id, text, pre_text, alt, link_type, ref_id, url, start_at, end_at FROM feed_items WHERE feed_id = ? ORDER BY sort', [f.id]))
    const rows = v.items.map((it, i) => [f.id, i + 1, it.mediaId ?? null, plain(it.text), plain(it.preText), plain(it.alt), it.linkType, it.linkType === 'page' || it.linkType === 'post' ? it.refId : null, it.linkType === 'url' ? it.url : null, it.startAt ?? null, it.endAt ?? null])
    await exec(conn, 'DELETE FROM feed_items WHERE feed_id = ?', [f.id])
    if (rows.length) await exec(conn, 'INSERT INTO feed_items (feed_id, sort, media_id, text, pre_text, alt, link_type, ref_id, url, start_at, end_at) VALUES ?', [rows])
    await exec(conn, 'UPDATE feeds SET title = ?, status = ? WHERE id = ?', [plain(v.title), v.status, f.id])
    const after = JSON.stringify(await q(conn, 'SELECT sort, media_id, text, pre_text, alt, link_type, ref_id, url, start_at, end_at FROM feed_items WHERE feed_id = ? ORDER BY sort', [f.id]))
    // 沒有變動就不寫操作記錄
    const diff = before !== after || f.title !== plain(v.title) || f.status !== v.status
    if (diff) await audit(req, 'update', `更新${FEED[f.type as FeedType]}`, v.title, undefined, conn)
    return diff
  })
  res.json({ message: changed ? '已儲存，前台已更新' : '沒有變更' })
})

navfeedsRouter.post('/feeds/delete', async (req, res) => {
  const ids: number[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => n > 0)
  const rows = ids.length ? await q(pool, 'SELECT * FROM feeds WHERE id IN (?) AND site_id = ?', [ids, req.site!.id]) : []
  const ok = rows.filter((r) => req.perms?.has(permOf(r.type as FeedType)))
  if (!req.body?.force) for (const r of ok) {
    const used = await usedIn(pool, req, 'feed', r.id as number)
    if (used.length) throw conflict(`「${r.title}」正在 ${used.join('、')} 使用，刪除後那裡會變成空白。確定要刪除嗎？`, { usedIn: used })
  }
  if (ok.length) {
    await exec(pool, 'DELETE FROM feeds WHERE id IN (?)', [ok.map((r) => r.id)])
    await audit(req, 'delete', `刪除${FEED[ok[0].type as FeedType]}`, ok.map((r) => r.title).join('、'))
  }
  res.json({ message: `已刪除 ${ok.length} 筆` })
})

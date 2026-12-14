// 前台：頁面、文章、列表、搜尋、動態元件資料、密碼解鎖、瀏覽計數、sitemap
// 只回傳「看得到」的內容：已發布、在上下架期間內；受密碼保護的先回標題，解鎖後才給內容
import { Router, type Request } from 'express'
import bcrypt from 'bcryptjs'
import { loginLimiter } from '../middleware/rateLimit'
import { exec, json, pool, q, type Row } from '../db/pool'
import { badRequest, HttpError, notFound } from '../lib/errors'
import type { Body } from '../lib/sanitize'
import { contentUrl, isLive, statusOf } from '../services/content'
import { getSite, type SiteRow } from '../services/site'
import { iso, like, paging, str, taipeiToday } from '../services/util'
import { mediaSrc } from './panel/media'

export const publicRouter = Router()

async function siteOf(req: Request): Promise<SiteRow> {
  const code = String(req.params.site ?? 'main').slice(0, 40)
  const s = await getSite(pool, req.sandbox!.id, { code })
  if (!s) throw notFound('找不到這個網站')
  if (s.status !== 'active') throw new HttpError(503, '網站暫停服務中', 'SITE_DISABLED')
  return s
}
const base = (s: SiteRow) => (s.isMain ? '' : `/t/${s.code}`)
const homeOf = (s: SiteRow) => s.settings.web.homePageId
const LIVE_SQL = `deleted_at IS NULL AND visibility IN ('publish','password') AND (published_at IS NULL OR published_at <= ?) AND (show_from IS NULL OR show_from <= ?) AND (show_to IS NULL OR show_to >= ?)`
const liveParams = () => [new Date(), taipeiToday(), taipeiToday()]

/** 網站設定裡的圖片（Logo、網站圖示、分享圖片）：只接受這個站台自己的圖片 */
async function siteImage(s: { id: number; settings: { web: Record<string, unknown> } }, key: 'logo' | 'favicon' | 'shareImage') {
  const id = s.settings.web[key]
  if (!id) return null
  const [m] = await q(pool, "SELECT id, src, alt, mime FROM media WHERE id = ? AND site_id = ? AND mime LIKE 'image/%'", [id, s.id])
  return m ?? null
}

/** 網站外框：名稱、樣式、頁首頁尾、停用的元件 */
publicRouter.get('/pub/:site/site', async (req, res) => {
  const s = await siteOf(req)
  const parts = await q(pool, "SELECT type, body FROM templates WHERE site_id = ? AND type IN ('header','footer') AND status = 'active' ORDER BY id", [s.id])
  const off = s.isMain ? [] : (await q(pool, 'SELECT component FROM site_components WHERE site_id = ? AND (enabled = 0 OR render = 0)', [s.id])).map((r) => r.component)
  const share = await siteImage(s, 'shareImage'), logo = await siteImage(s, 'logo'), icon = await siteImage(s, 'favicon')
  res.json({
    code: s.code, name: s.settings.web.siteName || s.name, description: s.settings.web.description, lang: s.settings.web.lang, isMain: s.isMain, base: base(s),
    theme: s.settings.theme, backToTop: s.settings.web.backToTop, noindex: s.settings.web.noindex, shareImage: share ? mediaSrc(share) : null,
    logo: logo ? { src: mediaSrc(logo), alt: logo.alt || s.settings.web.siteName || s.name } : null,
    favicon: icon ? { src: mediaSrc(icon), mime: icon.mime } : null,
    header: json<Body>(parts.find((p) => p.type === 'header')?.body, { html: '', css: '' }),
    footer: json<Body>(parts.find((p) => p.type === 'footer')?.body, { html: '', css: '' }),
    disabledComponents: off,
  })
})

function publicContent(s: SiteRow, r: Row, unlocked: boolean) {
  const locked = r.visibility === 'password' && !unlocked
  const seo = json<{ title?: string; description?: string; noindex?: boolean }>(r.seo, {})
  return {
    id: r.id, kind: r.kind, title: r.title, url: contentUrl(s.code, s.isMain, r, homeOf(s)), locked,
    body: locked ? null : json<Body>(r.body, { html: '', css: '' }), excerpt: r.excerpt, options: json(r.options, {}),
    // 沒有 SEO 標題時用內容標題，再沒有就用站名（不會出現字面的 Title）
    seo: { title: seo.title || r.title || s.settings.web.siteName || s.name, description: seo.description || r.excerpt || s.settings.web.description, noindex: !!seo.noindex || s.settings.web.noindex },
    publishedAt: iso(r.published_at), updatedAt: iso(r.updated_at), views: Number(r.views ?? 0),
  }
}

publicRouter.get('/pub/:site/page', async (req, res) => {
  const s = await siteOf(req)
  const slug = str(req.query.slug, 200)
  const [r] = slug
    ? await q(pool, `SELECT * FROM contents WHERE site_id = ? AND kind = 'page' AND slug = ? AND ${LIVE_SQL}`, [s.id, slug, ...liveParams()])
    : await q(pool, `SELECT * FROM contents WHERE id = ? AND site_id = ? AND ${LIVE_SQL}`, [homeOf(s) ?? 0, s.id, ...liveParams()])
  if (!r) throw notFound('找不到這個頁面，可能已移除或尚未公開')
  res.json(publicContent(s, r, false))
})

publicRouter.get('/pub/:site/post/:id', async (req, res) => {
  const s = await siteOf(req)
  const [r] = await q(pool, `SELECT c.*, t.name AS category_name, t.slug AS category_slug, u.name AS author_name, m.src AS fsrc, m.id AS fid, m.alt AS falt FROM contents c
    LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN users u ON u.id = c.author_id LEFT JOIN media m ON m.id = c.featured_media_id
    WHERE c.id = ? AND c.site_id = ? AND c.kind = 'post' AND ${LIVE_SQL.replace(/(deleted_at|visibility|published_at|show_from|show_to)/g, 'c.$1')}`, [Number(req.params.id), s.id, ...liveParams()])
  if (!r) throw notFound('找不到這篇文章，可能已下架')
  const tags = await q(pool, 'SELECT t.name, t.slug FROM content_tags ct JOIN terms t ON t.id = ct.term_id WHERE ct.content_id = ?', [r.id])
  const near = async (op: '<' | '>') => (await q(pool, `SELECT id, title FROM contents WHERE site_id = ? AND kind = 'post' AND ${LIVE_SQL} AND COALESCE(published_at, created_at) ${op} ? ORDER BY COALESCE(published_at, created_at) ${op === '<' ? 'DESC' : 'ASC'} LIMIT 1`, [s.id, ...liveParams(), r.published_at ?? r.created_at]))[0]
  const opts = json<{ hideAuthor?: boolean }>(r.options, {})
  res.json({
    ...publicContent(s, r, false),
    category: r.category_name ? { name: r.category_name, slug: r.category_slug } : null, tags,
    author: opts.hideAuthor ? null : r.author_name ?? null,
    featured: r.fid ? { src: mediaSrc({ id: r.fid, src: r.fsrc }), alt: r.falt } : null,
    prev: (await near('<')) ?? null, next: (await near('>')) ?? null,
  })
})

/** 受密碼保護的內容：驗證後回傳內容（不發 cookie，重新整理要再輸入） */
publicRouter.post('/pub/:site/unlock/:id', loginLimiter, async (req, res) => {
  const s = await siteOf(req)
  const [r] = await q(pool, `SELECT * FROM contents WHERE id = ? AND site_id = ? AND visibility = 'password' AND ${LIVE_SQL}`, [Number(req.params.id), s.id, ...liveParams()])
  if (!r) throw notFound()
  if (typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, String(r.password ?? '')))) throw badRequest('密碼不正確', { password: '密碼不正確' })
  res.json(publicContent(s, r, true))
})

/** 瀏覽計數：前端同一個分頁只送一次 */
publicRouter.post('/pub/:site/view/:id', async (req, res) => {
  const s = await siteOf(req)
  await exec(pool, `UPDATE contents SET views = views + 1 WHERE id = ? AND site_id = ? AND ${LIVE_SQL}`, [Number(req.params.id), s.id, ...liveParams()])
  res.json({ ok: true })
})

/** 文章列表（分類頁、標籤頁、最新消息、文章卡片元件） */
publicRouter.get('/pub/:site/posts', async (req, res) => {
  const s = await siteOf(req)
  const { page, per, offset } = paging(req.query, 24)
  const where = [`c.site_id = ?`, `c.kind IN ('post','link')`, LIVE_SQL.replace(/(deleted_at|visibility|published_at|show_from|show_to)/g, 'c.$1')]
  const params: unknown[] = [s.id, ...liveParams()]
  const cat = str(req.query.category, 80); if (cat) { where.push('t.slug = ?'); params.push(cat) }
  const tag = str(req.query.tag, 80); if (tag) { where.push("c.id IN (SELECT ct.content_id FROM content_tags ct JOIN terms tg ON tg.id = ct.term_id WHERE tg.slug = ? AND tg.taxonomy = 'post_tag')"); params.push(tag) }
  const kw = str(req.query.q, 60); if (kw) { where.push('(c.title LIKE ? OR c.excerpt LIKE ?)'); params.push(like(kw), like(kw)) }
  const from = `FROM contents c LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN media m ON m.id = c.featured_media_id WHERE ${where.join(' AND ')}`
  const [{ n }] = await q(pool, `SELECT COUNT(*) AS n ${from}`, params)
  const rows = await q(pool, `SELECT c.id, c.kind, c.title, c.excerpt, c.url, c.published_at, c.created_at, c.slug, t.name AS category_name, t.slug AS category_slug, m.id AS mid, m.src AS msrc, m.alt AS malt ${from} ORDER BY COALESCE(c.published_at, c.created_at) DESC, c.id DESC LIMIT ? OFFSET ?`, [...params, per, offset])
  const [term] = cat ? await q(pool, "SELECT name, description FROM terms WHERE site_id = ? AND taxonomy = 'post_category' AND slug = ?", [s.id, cat]) : tag ? await q(pool, "SELECT name, description FROM terms WHERE site_id = ? AND taxonomy = 'post_tag' AND slug = ?", [s.id, tag]) : []
  res.json({
    term: term ?? null, total: Number(n), page, per,
    items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, excerpt: r.excerpt, url: contentUrl(s.code, s.isMain, r), external: r.kind === 'link', publishedAt: iso(r.published_at ?? r.created_at), category: r.category_name ? { name: r.category_name, slug: r.category_slug } : null, image: r.mid ? { src: mediaSrc({ id: r.mid, src: r.msrc }), alt: r.malt } : null })),
  })
})

/** 站內搜尋：頁面與文章 */
publicRouter.get('/pub/:site/search', async (req, res) => {
  const s = await siteOf(req)
  const kw = str(req.query.q, 60)
  if (!kw) { res.json({ items: [], q: '' }); return }
  const rows = await q(pool, `SELECT id, kind, title, slug, excerpt, url, body, published_at FROM contents WHERE site_id = ? AND kind IN ('page','post','link') AND visibility = 'publish' AND ${LIVE_SQL} AND (title LIKE ? OR excerpt LIKE ? OR body LIKE ?) ORDER BY kind = 'page' DESC, COALESCE(published_at, created_at) DESC LIMIT 30`, [s.id, ...liveParams(), like(kw), like(kw), like(kw)])
  const text = (b: unknown) => json<Body>(b, { html: '', css: '' }).html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ')
  res.json({ q: kw, items: rows.map((r) => { const t = text(r.body); const i = t.indexOf(kw); return { id: r.id, kind: r.kind, title: r.title, url: contentUrl(s.code, s.isMain, r, homeOf(s)), snippet: r.excerpt || (i >= 0 ? `…${t.slice(Math.max(0, i - 40), i + 80)}…` : t.slice(0, 120)), publishedAt: iso(r.published_at) } }) })
})

/* ------------------------------------------------------------ 動態元件資料 */
publicRouter.get('/pub/:site/nav/:id', async (req, res) => {
  const s = await siteOf(req)
  const [n] = await q(pool, "SELECT * FROM navbars WHERE id = ? AND site_id = ? AND status = 'active'", [Number(req.params.id), s.id])
  if (!n) { res.json(null); return }
  const items = await q(pool, 'SELECT * FROM nav_items WHERE navbar_id = ? ORDER BY sort, id', [n.id])
  const refIds = items.filter((i) => i.ref_id && (i.type === 'page' || i.type === 'post')).map((i) => i.ref_id)
  const refs = refIds.length ? await q(pool, 'SELECT * FROM contents WHERE id IN (?) AND site_id = ?', [refIds, s.id]) : []
  const cats = await q(pool, "SELECT id, slug FROM terms WHERE site_id = ? AND taxonomy = 'post_category'", [s.id])
  // 圖片標誌：導覽列自己選的圖片優先；沒選就用「網站設定」裡的網站 Logo
  const [own] = n.brand_mode === 'image' && n.brand_media_id ? await q(pool, 'SELECT id, src, alt FROM media WHERE id = ? AND site_id = ?', [n.brand_media_id, s.id]) : []
  const logo = own ?? (n.brand_mode === 'image' ? await siteImage(s, 'logo') : null)
  type Node = { title: string; href: string | null; children: Node[] }
  const build = (parent: unknown): Node[] => items.filter((i) => (i.parent_id ?? null) === parent).flatMap((i): Node[] => {
    const children = build(i.id)
    let href: string | null = null
    if (i.type === 'url') href = i.url as string
    if (i.type === 'page' || i.type === 'post') {
      const c = refs.find((r) => r.id === i.ref_id)
      // 連到的內容沒公開：有子選單的改成純標題，沒有就整個隱藏
      if (c && isLive(c)) href = contentUrl(s.code, s.isMain, c, homeOf(s))
      else if (!children.length) return []
    }
    if (i.type === 'category') {
      const c = cats.find((x) => x.id === i.ref_id)
      if (c) href = `${base(s)}/news?category=${encodeURIComponent(c.slug as string)}`
      else if (!children.length) return []
    }
    if (i.type === 'heading' && !children.length) return []
    return [{ title: i.title as string, href, children }]
  })
  res.json({ brand: { mode: n.brand_mode, text: n.brand_text, image: logo ? { src: mediaSrc(logo), alt: logo.alt || n.brand_text } : null, href: base(s) + '/' }, items: build(null) })
})

publicRouter.get('/pub/:site/feed/:id', async (req, res) => {
  const s = await siteOf(req)
  const [f] = await q(pool, "SELECT * FROM feeds WHERE id = ? AND site_id = ? AND status = 'active'", [Number(req.params.id), s.id])
  if (!f) { res.json(null); return }
  const today = taipeiToday()
  const items = await q(pool, `SELECT i.*, m.src, m.id AS mid, m.width, m.height FROM feed_items i LEFT JOIN media m ON m.id = i.media_id WHERE i.feed_id = ? AND (i.start_at IS NULL OR i.start_at <= ?) AND (i.end_at IS NULL OR i.end_at >= ?) ORDER BY i.sort`, [f.id, today, today])
  const refIds = items.filter((i) => i.ref_id).map((i) => i.ref_id)
  const refs = refIds.length ? await q(pool, 'SELECT * FROM contents WHERE id IN (?) AND site_id = ?', [refIds, s.id]) : []
  res.json({
    type: f.type, items: items.filter((i) => f.type === 'marquee' || i.mid).map((i) => {
      let href: string | null = i.link_type === 'url' ? (i.url as string) : null
      if (i.link_type === 'page' || i.link_type === 'post') { const c = refs.find((r) => r.id === i.ref_id); href = c && isLive(c) ? contentUrl(s.code, s.isMain, c, homeOf(s)) : null }
      return { text: i.text, preText: i.pre_text, alt: i.alt, href, image: i.mid ? { src: mediaSrc({ id: i.mid, src: i.src }), width: i.width, height: i.height } : null }
    }),
  })
})

/** 其他站台最新消息：彙整同語系其他站台的「最新消息」分類 */
publicRouter.get('/pub/:site/site-news', async (req, res) => {
  const s = await siteOf(req)
  const count = Math.min(12, Math.max(1, Number(req.query.count) || 6))
  const rows = await q(pool, `SELECT c.id, c.title, c.excerpt, c.published_at, c.created_at, c.kind, c.url, st.code, st.name AS site_name FROM contents c JOIN sites st ON st.id = c.site_id JOIN terms t ON t.id = c.category_id
    WHERE st.sandbox_id = ? AND st.id <> ? AND st.lang = (SELECT lang FROM sites WHERE id = ?) AND st.status = 'active' AND t.slug = 'latest-news' AND c.kind IN ('post','link') AND ${LIVE_SQL.replace(/(deleted_at|visibility|published_at|show_from|show_to)/g, 'c.$1')}
    ORDER BY COALESCE(c.published_at, c.created_at) DESC LIMIT ?`, [req.sandbox!.id, s.id, s.id, ...liveParams(), count])
  res.json({ items: rows.map((r) => ({ id: r.id, title: r.title, excerpt: r.excerpt, site: r.site_name, url: contentUrl(r.code as string, false, r), publishedAt: iso(r.published_at ?? r.created_at) })) })
})

/** sitemap.xml：已發布、沒設不收錄的頁面與文章 */
publicRouter.get('/pub/:site/sitemap.xml', async (req, res) => {
  const s = await siteOf(req)
  const origin = `${req.protocol}://${req.get('host')}`
  const rows = s.settings.web.noindex ? [] : await q(pool, `SELECT id, kind, slug, url, seo, updated_at, visibility, review_status, reject_reason, published_at, show_from, show_to, deleted_at FROM contents WHERE site_id = ? AND kind IN ('page','post') AND visibility = 'publish' AND ${LIVE_SQL}`, [s.id, ...liveParams()])
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const urls = rows.filter((r) => statusOf(r) === 'publish' && !json<{ noindex?: boolean }>(r.seo, {}).noindex)
    .map((r) => `<url><loc>${esc(origin + contentUrl(s.code, s.isMain, r, homeOf(s)))}</loc><lastmod>${iso(r.updated_at)!.slice(0, 10)}</lastmod></url>`)
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`)
})

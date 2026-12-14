// 頁面、文章共用：狀態判斷、網址、導覽列反查
import type { Request } from 'express'
import { toSlug, type ContentStatus } from '@zz/shared'
import { json, q, type Db, type Row } from '../db/pool'
import { conflict, forbidden, notFound } from '../lib/errors'
import type { Body } from '../lib/sanitize'
import { has } from '../middleware/auth'
import { dt, iso, taipeiToday, ymd } from './util'

export type Kind = 'page' | 'post' | 'link'

/** 前台網址：主站台 /代稱；子站台用路徑模式 /t/站台代號/代稱 */
export function contentUrl(siteCode: string, isMain: boolean, r: Record<string, unknown>, homeId?: number | null) {
  const base = isMain ? '' : `/t/${siteCode}`
  if (r.kind === 'link') return String(r.url ?? '')
  if (r.kind === 'page') return Number(r.id) === homeId ? base + '/' : `${base}/${encodeURIComponent(String(r.slug || r.id))}`
  return `${base}/post/${r.id}`
}

export function statusOf(r: Row): ContentStatus {
  if (r.deleted_at) return 'trash'
  if (r.review_status === 'pending') return 'pending'
  if (r.visibility === 'draft' && r.reject_reason) return 'rejected'
  if (r.visibility === 'publish') {
    if (r.published_at && dt(r.published_at).getTime() > Date.now()) return 'scheduled'
    if (r.show_to && ymd(r.show_to)! < taipeiToday()) return 'expired'
    if (r.show_from && ymd(r.show_from)! > taipeiToday()) return 'scheduled'
  }
  return r.visibility as ContentStatus
}

/** 前台看得到嗎（導覽列、站內連結、sitemap 共用） */
export const isLive = (r: Row) => statusOf(r) === 'publish' || statusOf(r) === 'password'

export function listItem(r: Row, site: { code: string; isMain: boolean; homeId: number | null }) {
  return {
    id: r.id as number, kind: r.kind as Kind, title: r.title as string, slug: r.slug as string, status: statusOf(r), visibility: r.visibility as string,
    author: { id: r.author_id as number | null, name: r.author_id && !r.author_name ? '已刪除的使用者' : ((r.author_name as string) ?? '') },
    category: r.category_id ? { id: r.category_id as number, name: (r.category_name as string) ?? '' } : null,
    excerpt: r.excerpt as string, views: Number(r.views ?? 0), isHome: r.kind === 'page' && r.id === site.homeId,
    hasPending: !!r.pending_body, rejectReason: (r.reject_reason as string) ?? null,
    featured: r.featured_src ? { id: r.featured_media_id as number, src: r.featured_src as string } : null,
    publishedAt: iso(r.published_at), updatedAt: iso(r.updated_at), deletedAt: iso(r.deleted_at), createdAt: iso(r.created_at),
    url: contentUrl(site.code, site.isMain, r, site.homeId),
  }
}

export const LIST_SELECT = `SELECT c.id, c.kind, c.title, c.slug, c.visibility, c.author_id, c.excerpt, c.url, c.category_id, c.featured_media_id, c.views,
  c.show_from, c.show_to, c.review_status, c.review_target, c.reject_reason, c.pending_body IS NOT NULL AS pending_body, c.published_at, c.deleted_at, c.created_at, c.updated_at,
  u.name AS author_name, t.name AS category_name, COALESCE(m.src, IF(m.id IS NULL, NULL, CONCAT('/api/media/', m.id, '/file'))) AS featured_src
  FROM contents c LEFT JOIN users u ON u.id = c.author_id LEFT JOIN terms t ON t.id = c.category_id LEFT JOIN media m ON m.id = c.featured_media_id`

/** 取一筆內容並檢查：同站台、種類對得上、是自己的或有「管理他人內容」權限 */
export async function loadContent(db: Db, req: Request, id: number, kinds: Kind[], opts: { write?: boolean } = {}) {
  const [r] = await q(db, 'SELECT * FROM contents WHERE id = ? AND site_id = ? AND sandbox_id = ?', [id, req.site!.id, req.sandbox!.id])
  if (!r || !kinds.includes(r.kind as Kind)) throw notFound('找不到這筆資料，可能已被刪除')
  if (opts.write && r.author_id !== req.user!.id && !has(req, 'content.others')) throw forbidden('只能修改自己建立的內容')
  return r
}

export const bodyOf = (r: Row, key: 'body' | 'pending_body' = 'body') => json<Body | null>(r[key], null)

/** 哪些導覽列連到這筆內容（下架、回收、刪除時提醒） */
export async function navUsage(db: Db, siteId: number, kind: 'page' | 'post', ids: number[]) {
  if (!ids.length) return []
  const rows = await q(db, `SELECT DISTINCT n.title FROM nav_items i JOIN navbars n ON n.id = i.navbar_id WHERE n.site_id = ? AND i.type = ? AND i.ref_id IN (?)`, [siteId, kind, ids])
  return rows.map((r) => r.title as string)
}

const RESERVED = new Set(['panel', 'api', 'post', 'news', 'search', 't', 'preview', 'category', 'tag', 'sitemap.xml', 'robots.txt', 'feed', 'seed', 'assets'])

/** 代稱：沒填用標題；不可重複、不可用系統保留字 */
export async function resolveSlug(db: Db, siteId: number, kind: Kind, wanted: string | undefined, title: string, selfId?: number) {
  if (kind !== 'page') return ''
  let slug = toSlug(wanted || title) || 'page'
  if (RESERVED.has(slug)) throw conflict(`代稱「${slug}」是系統保留字，請換一個`, { slug: '這是系統保留字' })
  const taken = async (s: string) => (await q(db, "SELECT id FROM contents WHERE site_id = ? AND kind = 'page' AND slug = ? AND id <> ? AND deleted_at IS NULL", [siteId, s, selfId ?? 0])).length > 0
  if (wanted && (await taken(slug))) throw conflict(`代稱「${slug}」已被其他頁面使用`, { slug: '代稱已被使用' })
  // 沒指定代稱時自動加序號
  for (let i = 2; (await taken(slug)) && i < 100; i++) slug = `${toSlug(wanted || title) || 'page'}-${i}`
  return slug
}

export async function tagIdsOf(db: Db, id: number) {
  return (await q<{ term_id: number }>(db, 'SELECT term_id FROM content_tags WHERE content_id = ? ORDER BY term_id', [id])).map((r) => r.term_id)
}

/** 沒選分類的文章歸到「未分類」 */
export async function uncategorizedId(db: Db, siteId: number) {
  const [r] = await q<{ id: number }>(db, "SELECT id FROM terms WHERE site_id = ? AND taxonomy = 'post_category' AND slug = 'uncategorized'", [siteId])
  return r?.id ?? null
}

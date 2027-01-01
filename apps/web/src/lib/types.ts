import type { ContentStatus, Role, ThemeSettings } from '@zz/shared'

export interface SiteBrief { id: number; code: string; name: string; isMain: boolean; status?: string; /** 等你審核的篇數 */ pending?: number }
export interface Me {
  id: number; account: string; name: string; email: string; role: Role; roleLabel: string; mustChange: boolean; perms: string[]
  site: SiteBrief & { homePageId: number | null; theme: ThemeSettings }; homeSiteId: number; sites: SiteBrief[]; idleMinutes: number; pendingReviews: number
}
export interface Demo { password: string; accounts: readonly { role: string; account: string; name: string; title: string; hint: string }[]; sites: { code: string; name: string; isMain: boolean }[]; expiresAt: string | null; mode?: 'demo' | 'owner'; ownerLogin?: boolean }
export interface Body { html: string; css: string }
export interface ListItem {
  id: number; kind: 'page' | 'post' | 'link'; title: string; slug: string; status: ContentStatus; visibility: string; author: { id: number | null; name: string }
  category: { id: number; name: string } | null; excerpt: string; views: number; isHome: boolean; hasPending: boolean; rejectReason: string | null
  featured: { id: number; src: string } | null; publishedAt: string | null; updatedAt: string | null; deletedAt: string | null; createdAt: string | null; url: string
}
export interface Draft { title: string; body: Body; excerpt: string; categoryId: number | null; tagIds: number[]; featuredMediaId: number | null }
export interface ContentDetail extends ListItem {
  working: Draft; live: Draft | null; seo: { title?: string; description?: string; noindex?: boolean }; options: Record<string, unknown>
  showFrom: string | null; showTo: string | null; hasPassword: boolean
  review: { status: string; target: string | null; by: string | null; byMe: boolean; at: string | null; rejectReason: string | null }
  can: { edit: boolean; publish: boolean; review: boolean; trash: boolean; html: boolean }
  navUsage: string[]; revisionCount: number
}
export interface Term { id: number; name: string; slug: string; description: string; count: number; locked: number; lockReason: string | null }
export interface Media { id: number; name: string; mime: string; size: number; width: number | null; height: number | null; alt: string; caption: string; category: { id: number; name: string } | null; uploader: { id: number | null; name: string }; src: string; createdAt: string; group: string }
export interface Revision { id: number; no: number; title: string; note: string; createdAt: string; author: string }
/** AI 助手 */
export interface AiUsage { hour: number; day: number; perHour: number; perDay: number }
export interface AiCatalog { enabled: boolean; canUse: boolean; configured: boolean; providers: { key: string; label: string; vision: boolean; models: string[] }[]; default: { provider: string; model: string | null } | null; usage: AiUsage; limits: { promptMax: number; attachMax: number; imageMaxBytes: number; textMaxChars: number } }
export type AiAction = import('@zz/shared').AiAction
export interface AiReply { reply: string; summary: string[]; actions: AiAction[]; dropped: number; provider: string; model: string; usage: AiUsage }

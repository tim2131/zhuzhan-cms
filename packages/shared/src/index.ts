// 前後端共用：品牌、角色、權限表、元件清單、預設設定、驗證規則
import { z } from 'zod'

/* ------------------------------------------------------------ 品牌與示範帳號 */
export const BRAND = { name: '築站', en: 'ZHUZHAN CMS', tagline: '什麼網站都能自己蓋的管理平台', version: '1.0.0' } as const
export const DEMO_PASSWORD = 'Demo-Pass-2026!'

export const ROLES = ['rescue', 'super', 'admin', 'user'] as const
export type Role = (typeof ROLES)[number]
export const ROLE_LABEL: Record<Role, string> = { rescue: '救援帳號', super: '最高管理者', admin: '一般管理者', user: '投稿者' }
export const ROLE_RANK: Record<Role, number> = { rescue: 4, super: 3, admin: 2, user: 1 }

export const DEMO_ACCOUNTS = [
  { role: 'super', account: 'super', name: '陳淑芬', title: '數位推廣組 組長', hint: '全部功能：多站台、元件管理、權限總覽、帳號安全設定' },
  { role: 'admin', account: 'editor', name: '林冠宇', title: '網站編輯', hint: '頁面、文章、媒體、頁首頁尾、導覽列、橫幅、審核文章' },
  { role: 'user', account: 'writer', name: '黃詩涵', title: '教育推廣專員', hint: '撰寫文章並送審，只看得到儀表板、個人專區與文章' },
] as const

/* ------------------------------------------------------------ 內容狀態 */
export const VISIBILITY = { publish: '發布', draft: '草稿', private: '私密', password: '受密碼保護' } as const
export type Visibility = keyof typeof VISIBILITY
export const TRASH_DAYS = 30

/* ------------------------------------------------------------ 權限表（權限代碼 × 角色），對應手冊「權限總覽」 */
export const MODULES = {
  Banner: '橫幅', ComponentHub: '多站台元件管理', Logger: '操作記錄、網站統計、佇列失敗', Marquee: '跑馬燈', Media: '媒體',
  NavigationBar: '導覽列', Page: '頁面、版面配置、頁面模板', Permission: '權限總覽', Plugins: 'AI 使用紀錄', Post: '文章、文章模板',
  Setting: '系統設定、網站設定', Tenant: '多站台管理', Term: '文章分類、文章標籤、媒體分類', User: '使用者',
} as const
export type Module = keyof typeof MODULES
const ALL: Role[] = ['rescue', 'super', 'admin', 'user']
const MGR: Role[] = ['rescue', 'super', 'admin']
const TOP: Role[] = ['rescue', 'super']
/**
 * [代碼, 說明, 模組, 預設角色, 選項]
 * - requires：勾選時一併勾選的權限（例如「編輯」需要「查看」）
 * - fixed：所有角色固定擁有，權限總覽不能取消
 * - superOnly：只有最高管理者（與救援帳號）能有，不能分給其他角色
 * - mainOnly：只在主站台作用，子站台的權限總覽不顯示
 */
export type PermOpt = { requires?: readonly string[]; fixed?: boolean; superOnly?: boolean; mainOnly?: boolean }
export const PERMISSIONS = [
  ['dashboard.view', '查看儀表板', 'Setting', ALL, { fixed: true }],
  ['profile.update', '修改自己的姓名與密碼', 'User', ALL, { fixed: true }],
  ['page.view', '查看頁面清單', 'Page', MGR, {}],
  ['page.edit', '新增、編輯、複製頁面', 'Page', MGR, { requires: ['page.view'] }],
  ['page.publish', '發布頁面', 'Page', MGR, { requires: ['page.edit'] }],
  ['page.trash', '頁面移至回收桶、還原', 'Page', MGR, { requires: ['page.view'] }],
  ['page.delete', '永久刪除頁面、清空回收桶', 'Page', MGR, { requires: ['page.trash'] }],
  ['page.template', '管理頁面模板', 'Page', MGR, { requires: ['page.view'] }],
  ['theme.edit', '編輯版面配置（頁首、頁尾）', 'Page', MGR, {}],
  ['content.others', '管理他人的頁面、文章、媒體與模板', 'Page', MGR, {}],
  ['post.view', '查看文章清單', 'Post', ALL, {}],
  ['post.edit', '新增、編輯文章', 'Post', ALL, { requires: ['post.view'] }],
  ['post.publish', '直接發布文章（免送審）', 'Post', MGR, { requires: ['post.edit'] }],
  ['post.review', '審核文章（通過、退回）', 'Post', MGR, { requires: ['post.view'] }],
  ['post.trash', '文章移至回收桶、還原', 'Post', MGR, { requires: ['post.view'] }],
  ['post.delete', '永久刪除文章、清空回收桶', 'Post', MGR, { requires: ['post.trash'] }],
  ['post.template', '管理文章模板', 'Post', MGR, { requires: ['post.view'] }],
  ['term.manage', '管理文章分類、標籤與媒體分類', 'Term', MGR, {}],
  ['media.view', '查看媒體庫', 'Media', MGR, {}],
  ['media.upload', '上傳媒體（含編輯器內上傳）', 'Media', ALL, {}],
  ['media.edit', '編輯、裁切、刪除媒體', 'Media', MGR, { requires: ['media.view'] }],
  ['nav.manage', '管理導覽列', 'NavigationBar', MGR, {}],
  ['banner.manage', '管理橫幅', 'Banner', MGR, { requires: ['media.upload'] }],
  ['marquee.manage', '管理跑馬燈', 'Marquee', MGR, {}],
  ['user.view', '查看使用者', 'User', MGR, {}],
  ['user.manage', '新增、編輯、停用、刪除使用者', 'User', MGR, { requires: ['user.view'] }],
  ['user.io', '匯入、匯出使用者', 'User', MGR, { requires: ['user.manage'] }],
  ['user.setting', '設定密碼、登入與兩步驟驗證規則', 'User', TOP, { superOnly: true }],
  ['permission.view', '查看權限總覽', 'Permission', TOP, {}],
  ['permission.edit', '編輯一般管理者與投稿者的權限', 'Permission', TOP, { superOnly: true, requires: ['permission.view'] }],
  ['log.view', '查看操作記錄', 'Logger', MGR, {}],
  ['log.export', '匯出操作記錄與網站統計', 'Logger', MGR, { requires: ['log.view'] }],
  ['setting.web', '網站設定', 'Setting', MGR, {}],
  ['setting.style', '全站樣式與進階 CSS', 'Setting', MGR, {}],
  ['setting.cache', '清除本站快取', 'Setting', MGR, {}],
  ['html.custom', '使用「自訂 HTML」元件', 'Page', MGR, {}],
  ['ai.use', '使用編輯器的 AI 助手', 'Plugins', MGR, {}],
  ['tenant.manage', '多站台管理（新增、停用、刪除站台）', 'Tenant', ['super'], { superOnly: true, mainOnly: true }],
  ['component.manage', '多站台元件管理', 'ComponentHub', ['super'], { superOnly: true, mainOnly: true }],
] as const satisfies readonly (readonly [string, string, Module, readonly Role[], PermOpt])[]
export type Permission = (typeof PERMISSIONS)[number][0]
/** 型別寬鬆的權限清單（選項欄位都可讀） */
export const PERMISSION_LIST: readonly (readonly [Permission, string, Module, readonly Role[], PermOpt])[] = PERMISSIONS
const PERM_MAP = new Map<string, { roles: readonly Role[]; opt: PermOpt }>(PERMISSION_LIST.map((p) => [p[0], { roles: p[3], opt: p[4] }]))
export const permOpt = (perm: string): PermOpt => PERM_MAP.get(perm)?.opt ?? {}
/** 各站台在權限總覽改過的角色權限（沒改過就用預設值） */
export type RoleOverrides = Partial<Record<'admin' | 'user', string[]>>
export const defaultPerms = (role: Role) => PERMISSION_LIST.filter((p) => p[3].includes(role)).map((p) => p[0] as string)
/** 角色實際擁有的權限：最高管理者全部、救援帳號照預設、其他角色看站台設定 */
export function rolePerms(role: Role, overrides?: RoleOverrides | null, isMain = true): Set<string> {
  const avail = PERMISSION_LIST.filter((p) => isMain || !p[4].mainOnly)
  if (role === 'super') return new Set(avail.map((p) => p[0]))
  const base = role === 'rescue' ? defaultPerms(role) : overrides?.[role] ?? defaultPerms(role)
  const out = new Set(base.filter((c) => avail.some((p) => p[0] === c) && (role === 'rescue' || !permOpt(c).superOnly)))
  for (const p of avail) if (p[4].fixed) out.add(p[0])
  return out
}
export const can = (role: Role | undefined | null, perm: Permission, overrides?: RoleOverrides | null, isMain = true) => !!role && rolePerms(role, overrides, isMain).has(perm)
/** 勾選一項權限時，連同它需要的權限一起勾（遞迴） */
export function withRequired(perms: Iterable<string>): string[] {
  const out = new Set(perms)
  const add = (c: string) => { for (const r of permOpt(c).requires ?? []) if (!out.has(r)) { out.add(r); add(r) } }
  for (const c of [...out]) add(c)
  return [...out]
}
/** 取消勾選時，連同依賴它的權限一起取消 */
export function withoutDependents(perms: Iterable<string>, removed: string): string[] {
  const out = new Set(perms); out.delete(removed)
  let changed = true
  while (changed) { changed = false; for (const c of [...out]) if ((permOpt(c).requires ?? []).some((r) => !out.has(r))) { out.delete(c); changed = true } }
  return [...out]
}

/* ------------------------------------------------------------ 元件清單（編輯器、多站台元件管理共用） */
export const COMPONENT_CATEGORIES = { layout: '版面結構', text: '文字', media: '媒體', interactive: '互動', nav: '導覽與公告', data: '資料列表' } as const
export type ComponentCategory = keyof typeof COMPONENT_CATEGORIES
export const COMPONENTS = [
  ['col-1', '1 欄', 'layout'], ['col-2', '2 欄', 'layout'], ['col-3', '3 欄', 'layout'], ['col-37', '2 欄 (3/7)', 'layout'],
  ['section', '獨立內容', 'layout'], ['container', '版面容器', 'layout'], ['theme-section', '主題區段', 'layout'],
  ['text', '文字', 'text'], ['link', '超連結', 'text'], ['link-block', '超連結區塊', 'text'], ['quote', '引用', 'text'],
  ['heading', '標題與段落', 'text'], ['html', '自訂 HTML', 'text'], ['code', '程式碼區塊', 'text'],
  ['video', '影片', 'media'], ['map', '地圖', 'media'], ['audio', '音訊', 'media'], ['file', '附件', 'media'],
  ['hero', '背景圖文', 'media'], ['gallery', '圖庫', 'media'], ['figure', '圖片（含說明）', 'media'], ['media-text', '圖文區塊', 'media'],
  ['accordion', '可展開內容', 'interactive'], ['button', '按鈕', 'interactive'], ['tabs', '分頁', 'interactive'], ['search', '搜尋', 'interactive'],
  ['banner', '輪播橫幅', 'nav'], ['marquee', '跑馬燈', 'nav'], ['navbar', '導覽列', 'nav'],
  ['post-cards', '文章卡片', 'data'], ['site-news', '子站台最新消息', 'data'], ['view-counter', '瀏覽計數器', 'data'],
] as const satisfies readonly (readonly [string, string, ComponentCategory])[]
export type ComponentKey = (typeof COMPONENTS)[number][0]

/* ------------------------------------------------------------ 預設設定 */
export const DEFAULT_USER_SETTINGS = {
  password: { maxAgeDays: 90, historyCount: 3, changeIntervalDays: 1, resetIntervalHours: 24, forceChangeOnExpire: true, logoutAfterChange: true },
  login: { maxFailures: 3, lockMinutes: 5, idleLogoutMinutes: 30, idleDisableDays: 180 },
  twofa: { enabled: false },
}
export type UserSettings = typeof DEFAULT_USER_SETTINGS
export const USER_SETTING_LIMITS = {
  password: { maxAgeDays: [1, 90], historyCount: [0, 3], changeIntervalDays: [0, 1], resetIntervalHours: [0, 24] },
  login: { maxFailures: [0, 3], lockMinutes: [0, 5], idleLogoutMinutes: [0, 120], idleDisableDays: [0, 180] },
} as const

export const DEFAULT_WEB_SETTINGS = {
  favicon: null as number | null, logo: null as number | null, homePageId: null as number | null, lang: 'zh-TW', panelLang: '', backToTop: false,
  siteName: '', description: '', shareImage: null as number | null, googleVerify: '', noindex: false,
  revisions: { post: 20, page: 20 }, cache: { page: 30, post: 30 }, alertEmail: '',
  ai: { enabled: false, provider: '', model: '' },
}
export type WebSettings = typeof DEFAULT_WEB_SETTINGS

/** 全站樣式：用表單調整，不必寫 CSS（進階 CSS 另外存） */
export const DEFAULT_THEME = {
  colors: { primary: '#1f6feb', secondary: '#0f766e', accent: '#c2410c', text: '#1f2937', muted: '#6b7280', bg: '#ffffff', surface: '#f5f7fa', border: '#e5e7eb' },
  font: { body: 'Noto Sans TC', heading: 'Noto Sans TC', baseSize: 16, lineHeight: 1.75 },
  heading: { weight: 700, h1: 2.25, h2: 1.75, h3: 1.375 },
  button: { radius: 8, paddingY: 0.6, paddingX: 1.25, weight: 600 },
  link: { underline: 'hover' as 'always' | 'hover' | 'none' },
  container: 1200,
  /** 卡片、圖片的圓角（0 是方角，看起來比較正式） */
  radius: 14,
  /** 進場動畫：元件可在外觀覆寫；訪客開啟「減少動態效果」時一律不播放 */
  motion: { preset: 'fade-up' as MotionPreset, speed: 'normal' as 'fast' | 'normal' | 'slow', onScroll: true },
  css: '',
}
export type ThemeSettings = typeof DEFAULT_THEME
/** 全站樣式的風格預設：一鍵套用整組顏色與字型，再用表單微調 */
export const THEME_PRESETS: { key: string; name: string; desc: string; theme: Partial<ThemeSettings> }[] = [
  { key: 'civic', name: '沉穩機構', desc: '公部門、學校、協會：藍色、無襯線、清楚好讀', theme: { colors: { primary: '#1f5fbf', secondary: '#0f766e', accent: '#c2410c', text: '#1f2937', muted: '#5b6472', bg: '#ffffff', surface: '#f3f6fa', border: '#e3e8ef' }, font: { body: 'Noto Sans TC', heading: 'Noto Sans TC', baseSize: 16, lineHeight: 1.75 }, heading: { weight: 700, h1: 2.25, h2: 1.75, h3: 1.3 }, button: { radius: 8, paddingY: 0.6, paddingX: 1.25, weight: 600 }, radius: 12 } },
  { key: 'editorial', name: '編輯雜誌', desc: '美術館、出版、品牌故事：襯線大標、黑白加一個強調色', theme: { colors: { primary: '#d9472b', secondary: '#1f3a5f', accent: '#d9472b', text: '#141414', muted: '#6b6760', bg: '#ffffff', surface: '#f4efe6', border: '#e4ddd0' }, font: { body: 'Noto Sans TC', heading: 'Noto Serif TC', baseSize: 17, lineHeight: 1.8 }, heading: { weight: 700, h1: 3, h2: 2.2, h3: 1.4 }, button: { radius: 0, paddingY: 0.75, paddingX: 1.6, weight: 600 }, radius: 0 } },
  { key: 'tech', name: '清爽科技', desc: '新創、軟體、顧問：大量留白、圓角、亮色點綴', theme: { colors: { primary: '#4f46e5', secondary: '#0ea5e9', accent: '#10b981', text: '#0f172a', muted: '#64748b', bg: '#ffffff', surface: '#f5f7ff', border: '#e2e8f0' }, font: { body: 'Noto Sans TC', heading: 'Noto Sans TC', baseSize: 16, lineHeight: 1.7 }, heading: { weight: 700, h1: 2.6, h2: 2, h3: 1.3 }, button: { radius: 999, paddingY: 0.65, paddingX: 1.4, weight: 600 }, radius: 20 } },
  { key: 'warm', name: '溫暖生活', desc: '咖啡、選物、餐飲：米白、深棕、手寫感', theme: { colors: { primary: '#6b4226', secondary: '#7d9a84', accent: '#c8873a', text: '#2b2118', muted: '#7a6a5c', bg: '#fbf8f3', surface: '#f2ebe0', border: '#e6dccd' }, font: { body: 'Noto Sans TC', heading: 'LXGW WenKai TC', baseSize: 16, lineHeight: 1.85 }, heading: { weight: 700, h1: 2.4, h2: 1.9, h3: 1.3 }, button: { radius: 6, paddingY: 0.7, paddingX: 1.5, weight: 600 }, radius: 8 } },
  { key: 'stage', name: '夜間展演', desc: '表演、活動、音樂：深色背景、大膽字級', theme: { colors: { primary: '#e9c46a', secondary: '#e76f51', accent: '#e76f51', text: '#f3efe6', muted: '#a9a39a', bg: '#121212', surface: '#1d1c1a', border: '#34322e' }, font: { body: 'Noto Sans TC', heading: 'Noto Sans TC', baseSize: 16, lineHeight: 1.75 }, heading: { weight: 900, h1: 3.2, h2: 2.3, h3: 1.4 }, button: { radius: 4, paddingY: 0.75, paddingX: 1.6, weight: 700 }, radius: 6 } },
]
export const MOTION_PRESETS = { none: '無動畫', fade: '淡入', 'fade-up': '向上淡入', zoom: '縮放淡入', 'slide-left': '由右滑入', 'slide-right': '由左滑入' } as const
export type MotionPreset = keyof typeof MOTION_PRESETS
export const MOTION_SPEED = { fast: 300, normal: 600, slow: 900 } as const
export const LANGS = { 'zh-TW': '繁體中文', en: 'English' } as const

/* ------------------------------------------------------------ 驗證規則 */
/** 密碼：12 字元以上，數字、大寫、小寫、特殊符號其中三種（對應手冊與 ISO 27001 A.5.17） */
export function passwordProblems(pw: string): string[] {
  const out: string[] = []
  if (pw.length < 12) out.push('至少 12 個字元')
  if (pw.length > 72) out.push('最多 72 個字元')
  const kinds = [/\d/, /[A-Z]/, /[a-z]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  if (kinds < 3) out.push('需包含數字、英文大寫、小寫及特殊符號其中三種')
  return out
}
export const passwordSchema = z.string().superRefine((v, ctx) => { for (const m of passwordProblems(v)) ctx.addIssue({ code: 'custom', message: '密碼' + m }) })
export const accountSchema = z.string().trim().min(3, '帳號至少 3 個字元').max(40).regex(/^[A-Za-z0-9._-]+$/, '帳號只能使用英數字、點、底線、連字號')
export const emailSchema = z.string().trim().toLowerCase().email('電子信箱格式不正確').max(120)
export const nameSchema = z.string().trim().min(1, '請輸入姓名').max(40)
const RESERVED_SUBDOMAINS = ['www', 'mail', 'api', 'admin', 'panel', 'ftp', 'smtp', 'main', 'static', 'assets', 'cdn']
export const siteCodeSchema = z.string({ error: '請輸入站台代號' }).trim().min(2, '站台代號至少 2 個字元').max(40)
  .regex(/^[a-z0-9-]+$/, '站台代號只能包含小寫字母、數字和連字號')
  .refine((v) => !/^-|-$/.test(v), '站台代號不能用連字號開頭或結尾')
  .refine((v) => !RESERVED_SUBDOMAINS.includes(v), '這個代號保留給系統使用，請換一個')
/** 代稱：沒填用標題，空白換成連字號；不可含 / ? # 等網址保留字 */
export function toSlug(s: string) {
  return s.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[/?#%\\"'<>]+/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 120)
}
export const slugSchema = z.string().trim().max(120).refine((v) => v === '' || toSlug(v) === v.toLowerCase(), '代稱只能使用文字、數字與連字號')
export const urlSchema = z.string().trim().max(500).regex(/^https?:\/\/[^\s]+$/i, '必須是完整的 http 或 https 網址')
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式不正確')

/** 產生 16 碼亂數密碼（使用者管理「產生密碼」） */
export function generatePassword(rand: (n: number) => number = (n) => Math.floor(Math.random() * n)) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?-_']
  const all = sets.join('')
  const chars = sets.map((s) => s[rand(s.length)])
  while (chars.length < 16) chars.push(all[rand(all.length)])
  for (let i = chars.length - 1; i > 0; i--) { const j = rand(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]] }
  return chars.join('')
}

/** 信箱遮罩（清單顯示用，ISO 27001 A.8.11） */
export const maskEmail = (e: string) => e.replace(/^(.{2})[^@]*(@.*)$/, (_, a, b) => a + '***' + b)
export * from './blocks'
export * from './schemas'
export * from './theme'
export * from './snippets'
export * from './ai'

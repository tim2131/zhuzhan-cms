import type { Role } from '@zz/shared'

declare global {
  namespace Express {
    interface Request {
      sandbox?: { id: string; lastSeenAt: Date }
      user?: {
        id: number; account: string; name: string; email: string; role: Role
        /** 帳號所屬的站台；最高管理者可切換到其他站台操作 */
        homeSiteId: number
        mustChange: boolean
      }
      /** 目前操作的站台 */
      site?: { id: number; code: string; name: string; isMain: boolean; settings: SiteSettings }
      /** 分頁指定的站台（X-Site）不存在或進不去 */
      siteGone?: boolean
      perms?: Set<string>
    }
  }
}
export interface SiteSettings {
  web: import('@zz/shared').WebSettings
  users: import('@zz/shared').UserSettings
  theme: import('@zz/shared').ThemeSettings
  permissions?: import('@zz/shared').RoleOverrides
  cssHistory?: { css: string; at: string; by: string }[]
}
export {}

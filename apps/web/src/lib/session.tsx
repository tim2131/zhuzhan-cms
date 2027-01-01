// 進站資料：CSRF、目前登入者、示範帳號；權限判斷 can()
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Permission } from '@zz/shared'
import { api, setCsrf } from './api'
import { setTabSite, tabSite } from './site'
import type { Demo, Me } from './types'

interface SessionCtx { me: Me | null; demo: Demo | null; ready: boolean; error: string | null; refresh: () => Promise<Me | null>; can: (...p: Permission[]) => boolean }
const Ctx = createContext<SessionCtx>(null!)
let inflight: Promise<{ csrf: string; me: Me | null; demo: Demo; mode?: 'demo' | 'owner'; ownerLogin?: boolean }> | null = null
export const useSession = () => useContext(Ctx)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [demo, setDemo] = useState<Demo | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    try {
      // 同時多個請求共用同一次（第一次進站才不會建立兩份示範環境）
      inflight ??= api.get<{ csrf: string; me: Me | null; demo: Demo; mode?: 'demo' | 'owner'; ownerLogin?: boolean }>('/session').finally(() => { setTimeout(() => { inflight = null }, 0) })
      const s = await inflight
      // 以後端認定的站台為準（沒有權限或站台已刪除時，後端會回到帳號自己的站台）
      if (s.me && s.me.site.code !== tabSite()) setTabSite(s.me.site.code)
      setCsrf(s.csrf); setMe(s.me); setDemo({ ...s.demo, mode: s.mode ?? 'demo', ownerLogin: !!s.ownerLogin }); setError(null)
      return s.me
    } catch (e) {
      setError(e instanceof Error ? e.message : '無法連線'); return null
    } finally { setReady(true) }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  const can = useCallback((...p: Permission[]) => !!me && p.some((x) => me.perms.includes(x)), [me])
  return <Ctx.Provider value={{ me, demo, ready, error, refresh, can }}>{children}</Ctx.Provider>
}

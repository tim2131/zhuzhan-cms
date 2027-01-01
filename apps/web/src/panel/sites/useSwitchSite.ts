// 切換站台：留在同一個功能（在 A 站看文章，換到 B 站就是 B 站的文章），不用每次從儀表板重新找
import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from '../../lib/api'
import { hasUnsaved } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { setTabSite, tabSite } from '../../lib/site'
import type { SiteBrief } from '../../lib/types'
import { useUI } from '../../ui/ui'
import { MAIN_ONLY } from './mainOnly'

/** 換站台後要去的頁面：同一個功能的列表；那個功能只有主站台才有就回儀表板 */
export function samePlace(pathname: string, to: SiteBrief) {
  const section = /^\/panel\/([a-z-]+)/.exec(pathname)?.[1]
  if (!section || (!to.isMain && MAIN_ONLY.includes(section))) return '/panel'
  return `/panel/${section}`
}

/** 站台對應的後台網址：直接點是原地切換，Ctrl＋點或另開分頁也會進到對的站台 */
export const siteHref = (path: string, code: string) => `${path}${path.includes('?') ? '&' : '?'}site=${code}`

export function useSwitchSite() {
  const { me, refresh } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  const { pathname } = useLocation()
  return useCallback(async (to: SiteBrief, path = samePlace(pathname, to)) => {
    if (!me || to.id === me.site.id) { nav(path); return }
    if (hasUnsaved() && !(await ui.confirm({ title: '還有修改沒儲存', body: `現在切換到「${to.name}」，這一頁剛才的修改會不見。`, confirm: '不儲存，直接切換', cancel: '留在這一頁', tone: 'warn' }))) return
    const from = tabSite()
    try {
      await api.post('/auth/switch-site', { siteId: to.id })
      // 先記住新站台、換好網址，再更新登入資料：中間這一小段版面會顯示讀取中，不會用新站台去讀舊站台的內容
      setTabSite(to.code)
      nav(path)
      if (!(await refresh())) { setTabSite(from); ui.toast('error', '切換沒有完成，請再試一次'); return }
      ui.ok(`已切換到「${to.name}」`)
    } catch (e) { ui.fail(e) }
  }, [me, nav, pathname, refresh, ui])
}

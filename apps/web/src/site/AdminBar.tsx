// 登入後看網站時，最上面的工具列：換站台、回後台、寫文章、編輯這一頁。
// 放在 shadow root 裡：每個站台都有自己的全站樣式，工具列不受影響，也不會影響網站。
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import { ChevronDown, Gauge, Network, PenLine, Plus, SquarePen } from 'lucide-react'
import { useSession } from '../lib/session'
import type { SiteBrief } from '../lib/types'
import { SiteMark } from '../panel/brand'
import { SiteMenu } from '../panel/sites/SiteMenu'
import { siteHref } from '../panel/sites/useSwitchSite'
import type { Viewing } from './SiteApp'
import menuCss from '../panel/sites/site-menu.css?inline'
import barCss from './admin-bar.css?inline'

const front = (s: SiteBrief) => (s.isMain ? '/' : `/t/${s.code}/`)

export default function AdminBar({ code, viewing }: { code: string; viewing: Viewing | null }) {
  const host = useRef<HTMLDivElement>(null)
  const [root, setRoot] = useState<ShadowRoot | null>(null)
  useLayoutEffect(() => { setRoot(host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })) }, [])
  return <div ref={host} className="zz-bar" lang="zh-Hant-TW">{root && createPortal(<><style>{menuCss}{barCss}</style><Bar code={code} viewing={viewing} root={root} /></>, root)}</div>
}

function Bar({ code, viewing, root }: { code: string; viewing: Viewing | null; root: ShadowRoot }) {
  const { me, can } = useSession()
  const nav = useNavigate()
  const [at, setAt] = useState<HTMLElement | null>(null)
  useEffect(() => setAt(null), [code])
  if (!me) return null
  const sites: SiteBrief[] = me.sites.length ? me.sites : [me.site]
  const site = sites.find((s) => s.code === code) ?? me.site
  const main = me.sites.find((s) => s.isMain)
  const waiting = can('post.review') ? site.pending ?? (me.site.code === code ? me.pendingReviews : 0) : 0
  const canEdit = viewing && (viewing.kind === 'page' ? can('page.edit') : can('post.edit') && can('content.others'))
  const go = (path: string, s: SiteBrief): { href: string; go: () => void } => ({ href: siteHref(path, s.code), go: () => nav(siteHref(path, s.code)) })
  const item = (to: string, icon: ReactNode, text: string, cls = '') => <Link className={`it ${cls}`} to={siteHref(to, code)} title={text}>{icon}<span>{text}</span></Link>
  return (
    <div className="bar" role="navigation" aria-label="網站管理工具列">
      {sites.length > 1 ? (
        <button type="button" className="it site" aria-haspopup="dialog" aria-expanded={!!at} onClick={(e) => setAt(e.currentTarget)}><SiteMark code={site.code} size={24} /><b>{site.name}</b><ChevronDown /></button>
      ) : <span className="it site"><SiteMark code={site.code} size={24} /><b>{site.name}</b></span>}
      {item('/panel', <Gauge />, '後台')}
      {can('post.edit') && item('/panel/posts?new=1', <Plus />, '寫文章')}
      {canEdit && item(`/panel/${viewing.kind === 'page' ? 'pages' : 'posts'}/${viewing.id}`, <SquarePen />, viewing.kind === 'page' ? '編輯這一頁' : '編輯這篇文章', 'edit')}
      <span className="gap" />
      {waiting > 0 && <Link className="it wait" to={siteHref('/panel/posts?status=pending', code)}><i>{waiting}</i><span>篇待審核</span></Link>}
      <Link className="it who" to="/panel/profile"><span>{me.name}</span></Link>
      {at && (
        <SiteMenu root={root} anchor={at} title="換個網站看" current={code} onClose={() => setAt(null)}
          rows={sites.map((s) => ({
            site: s, href: front(s), go: () => nav(front(s)),
            actions: [{ label: '進後台', icon: <Gauge />, ...go('/panel', s) }, { label: '寫文章', icon: <PenLine />, ...go('/panel/posts?new=1', s) }],
          }))}
          foot={main && [{ label: '管理所有站台', icon: <Network />, ...go('/panel/sites', main) }, { label: '新增站台', icon: <Plus />, ...go('/panel/sites?new=1', main) }]} />
      )}
    </div>
  )
}

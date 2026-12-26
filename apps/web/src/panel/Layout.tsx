// 後台外框：側邊欄（分組、可收合）、站台切換、麵包屑、⌘K 搜尋、閒置登出提醒
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import {
  Bell, ChevronRight, ChevronsUpDown, Check, ExternalLink, FileText, FolderTree, Gauge, History, Image, KeyRound, Layers, LayoutTemplate, LogOut, Megaphone, Menu as MenuIcon,
  Moon, Navigation, Network, Newspaper, Palette, PanelLeftClose, PanelLeftOpen, Puzzle, RotateCcw, Search, Settings, ShieldCheck, SlidersHorizontal, Sun, User, Users, GalleryHorizontal, BookOpen,
} from 'lucide-react'
import type { Permission } from '@zz/shared'
import { api, onAuthError } from '../lib/api'
import { useSession } from '../lib/session'
import { Button, Menu, Modal, useUI } from '../ui/ui'
import { Logo, SiteMark } from './brand'

/* ------------------------------------------------------------ 麵包屑：各頁設定 */
type Crumb = { label: string; to?: string }
const CrumbCtx = createContext<(c: Crumb[]) => void>(() => {})
export function useCrumbs(c: Crumb[]) {
  const set = useContext(CrumbCtx)
  const key = JSON.stringify(c)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { set(c); document.title = `${c[c.length - 1]?.label ?? '後台'}｜築站` }, [key])
}

interface NavDef { to: string; label: string; icon: ReactNode; perm?: Permission[]; mainOnly?: boolean; count?: 'reviews' }
const GROUPS: { title: string; items: NavDef[] }[] = [
  { title: '', items: [{ to: '/panel', label: '儀表板', icon: <Gauge /> }] },
  { title: '內容', items: [
    { to: '/panel/pages', label: '頁面', icon: <FileText />, perm: ['page.view'] },
    { to: '/panel/posts', label: '文章', icon: <Newspaper />, perm: ['post.view'], count: 'reviews' },
    { to: '/panel/media', label: '媒體庫', icon: <Image />, perm: ['media.view'] },
    { to: '/panel/terms', label: '分類與標籤', icon: <FolderTree />, perm: ['term.manage'] },
  ] },
  { title: '外觀', items: [
    { to: '/panel/layout', label: '頁首與頁尾', icon: <LayoutTemplate />, perm: ['theme.edit'] },
    { to: '/panel/navbars', label: '導覽列', icon: <Navigation />, perm: ['nav.manage'] },
    { to: '/panel/banners', label: '橫幅', icon: <GalleryHorizontal />, perm: ['banner.manage'] },
    { to: '/panel/marquees', label: '跑馬燈', icon: <Megaphone />, perm: ['marquee.manage'] },
    { to: '/panel/templates', label: '模板', icon: <Layers />, perm: ['page.template', 'post.template'] },
    { to: '/panel/style', label: '全站樣式', icon: <Palette />, perm: ['setting.style'] },
  ] },
  { title: '網站', items: [
    { to: '/panel/settings', label: '網站設定', icon: <Settings />, perm: ['setting.web'] },
    { to: '/panel/users', label: '使用者', icon: <Users />, perm: ['user.view'] },
    { to: '/panel/user-settings', label: '帳號安全設定', icon: <KeyRound />, perm: ['user.setting'] },
  ] },
  { title: '系統', items: [
    { to: '/panel/permissions', label: '權限總覽', icon: <ShieldCheck />, perm: ['permission.view'] },
    { to: '/panel/logs', label: '操作記錄', icon: <History />, perm: ['log.view'] },
    { to: '/panel/sites', label: '多站台', icon: <Network />, perm: ['tenant.manage'], mainOnly: true },
    { to: '/panel/components', label: '元件管理', icon: <Puzzle />, perm: ['component.manage'], mainOnly: true },
  ] },
]
export const ALL_NAV = GROUPS.flatMap((g) => g.items)

function useTheme(): [string, (t: string) => void] {
  const [t, setT] = useState(() => { try { return localStorage.getItem('zz:theme') ?? 'auto' } catch { return 'auto' } })
  useEffect(() => {
    const root = document.documentElement
    if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t)
    try { localStorage.setItem('zz:theme', t) } catch { /* 略過 */ }
  }, [t])
  return [t, setT]
}

export default function PanelLayout() {
  const { me, can, refresh, demo } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  const loc = useLocation()
  const [crumbs, setCrumbs] = useState<Crumb[]>([])
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('zz:mini') === '1' } catch { return false } })
  const [drawer, setDrawer] = useState(false)
  const [cmdk, setCmdk] = useState(false)
  const [theme, setTheme] = useTheme()

  useEffect(() => { setDrawer(false) }, [loc.pathname])
  useEffect(() => { try { localStorage.setItem('zz:mini', mini ? '1' : '0') } catch { /* 略過 */ } }, [mini])
  // 後端回 401：登入已過期，導回登入頁並記住原本要去的頁面
  useEffect(() => onAuthError(() => { void refresh().then(() => nav(`/panel/login?next=${encodeURIComponent(loc.pathname + loc.search)}&expired=1`)) }), [nav, refresh, loc])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmdk(true) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])

  // 側欄選單比畫面高時可以滾動，但不顯示第二條捲軸；上下還有項目時用淡出提示
  const sideNav = useRef<HTMLElement>(null)
  const [edge, setEdge] = useState({ up: false, down: false })
  useEffect(() => {
    const el = sideNav.current; if (!el) return
    const upd = () => setEdge({ up: el.scrollTop > 2, down: el.scrollTop + el.clientHeight < el.scrollHeight - 2 })
    upd(); el.addEventListener('scroll', upd, { passive: true }); addEventListener('resize', upd)
    const ro = new ResizeObserver(upd); ro.observe(el)
    return () => { el.removeEventListener('scroll', upd); removeEventListener('resize', upd); ro.disconnect() }
  }, [!!me]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!me) return null
  const visible = (i: NavDef) => (!i.perm || can(...i.perm)) && (!i.mainOnly || me.site.isMain)
  const switchSite = async (id: number) => {
    try { const r = await api.post<{ message: string }>('/auth/switch-site', { siteId: id }); await refresh(); ui.ok(r.message); nav('/panel') } catch (e) { ui.fail(e) }
  }
  const logout = async () => { await api.post('/auth/logout'); await refresh(); nav('/panel/login') }
  const resetDemo = async () => {
    if (await ui.confirm({ title: '重設示範資料？', body: '你在這個示範環境做的所有修改都會清除，回到初始狀態，並且需要重新登入。', confirm: '重設', tone: 'warn', icon: <RotateCcw /> })) {
      await api.post('/sandbox/reset'); await refresh(); nav('/panel/login'); ui.ok('示範資料已重設')
    }
  }
  const siteUrl = me.site.isMain ? '/' : `/t/${me.site.code}/`

  return (
    <CrumbCtx.Provider value={setCrumbs}>
      {demo?.mode === 'owner' ? (
        <div className="demo-band is-owner"><span>正式資料：所有修改都會永久保存，訪客的示範資料不會影響這裡。</span></div>
      ) : (
        <div className="demo-band">
          <span>作品集示範環境：資料只屬於你這個瀏覽器，{demo?.expiresAt ? new Date(demo.expiresAt).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '一段時間'} 後自動清除</span>
          <button type="button" onClick={resetDemo}>重設示範資料</button>
        </div>
      )}
      <div className={`shell${mini ? ' is-mini' : ''}${drawer ? ' is-drawer' : ''}`}>
        <aside className="side" aria-label="後台選單">
          <div className="side-brand">
            <Logo className="logo" /><div className="side-brand-t"><b>築站</b><br /><small>ZHUZHAN CMS</small></div>
            <button type="button" className="side-toggle desktop-only" onClick={() => setMini(!mini)} aria-label={mini ? '展開側邊欄' : '收合側邊欄'} title={mini ? '展開側邊欄' : '收合側邊欄'} aria-expanded={!mini}>
              {mini ? <PanelLeftOpen /> : <PanelLeftClose />}
            </button>
          </div>
          {me.sites.length > 1 ? (
            <Menu align="left" inset={mini ? 10 : 12} trigger={(p) => (
              <button type="button" className="site-switch" {...p} title={`目前站台：${me.site.name}`}>
                <SiteMark code={me.site.code} />
                <span className="meta" style={{ flex: 1, minWidth: 0 }}><span className="t truncate" style={{ display: 'block' }}>{me.site.name}</span><span className="s">{me.site.isMain ? '主站台' : '子站台'}・切換站台</span></span>
                <ChevronsUpDown size={16} className="meta faint" />
              </button>
            )}>
              {(close) => (<>
                <div className="menu-label">切換要管理的站台</div>
                {me.sites.map((s) => (
                  <button key={s.id} type="button" role="menuitem" className="menu-item" onClick={() => { close(); if (s.id !== me.site.id) void switchSite(s.id) }}>
                    <SiteMark code={s.code} size={24} /><span style={{ flex: 1 }}>{s.name}<span className="faint" style={{ display: 'block', fontSize: 11.5 }}>{s.isMain ? '主站台' : `/t/${s.code}`}{s.status === 'disabled' ? '・已停用' : ''}</span></span>{s.id === me.site.id && <Check />}
                  </button>
                ))}
              </>)}
            </Menu>
          ) : (
            <div className="site-switch" style={{ cursor: 'default' }}><SiteMark code={me.site.code} /><span className="meta" style={{ minWidth: 0 }}><span className="t truncate" style={{ display: 'block' }}>{me.site.name}</span><span className="s">{me.site.isMain ? '主站台' : '子站台'}</span></span></div>
          )}
          <nav className="side-nav" ref={sideNav} data-up={edge.up || undefined} data-down={edge.down || undefined}>
            {GROUPS.map((g) => {
              const items = g.items.filter(visible)
              if (!items.length) return null
              return (
                <div className="nav-group" key={g.title || 'home'}>
                  {g.title && <div className="nav-group-t">{g.title}</div>}
                  {items.map((i) => (
                    <NavLink key={i.to} to={i.to} end={i.to === '/panel'} className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`} title={mini ? i.label : undefined}>
                      {i.icon}<span>{i.label}</span>{i.count === 'reviews' && me.pendingReviews > 0 && <span className="count" aria-label={`${me.pendingReviews} 篇待審核`}>{me.pendingReviews}</span>}
                    </NavLink>
                  ))}
                </div>
              )
            })}
          </nav>
          <div className="side-foot">
            <NavLink to="/panel/help" className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`} title={mini ? '操作說明' : undefined}><BookOpen /><span>操作說明</span></NavLink>
          </div>
        </aside>
        {drawer && <div className="side-scrim" onClick={() => setDrawer(false)} />}
        <div className="main">
          <header className="top">
            <Button variant="ghost" className="mobile-only" icon={<MenuIcon />} aria-label="開啟選單" onClick={() => setDrawer(true)} />
            <nav className="crumbs" aria-label="目前位置">
              {crumbs.map((c, i) => (
                <span key={i} className="row" style={{ gap: 6, minWidth: 0 }}>
                  {i > 0 && <ChevronRight />}
                  {c.to && i < crumbs.length - 1 ? <Link to={c.to}>{c.label}</Link> : <b className="truncate">{c.label}</b>}
                </span>
              ))}
            </nav>
            <div className="spacer" />
            <button type="button" className="cmdk-btn" onClick={() => setCmdk(true)} aria-label="搜尋（Ctrl+K）"><Search /><span>搜尋頁面、文章或功能</span><span className="kbd">⌘K</span></button>
            <a className="btn btn-ghost desktop-only" href={siteUrl} target="_blank" rel="noopener"><ExternalLink /><span>檢視網站</span></a>
            {me.pendingReviews > 0 && can('post.review') && (
              <Link className="btn btn-ghost btn-icon" to="/panel/posts?status=pending" aria-label={`${me.pendingReviews} 篇文章待審核`} style={{ position: 'relative' }}>
                <Bell /><span style={{ position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: '50%', background: 'var(--warn)' }} />
              </Link>
            )}
            <Menu trigger={(p) => <button type="button" {...p} className="btn btn-ghost" style={{ paddingLeft: 6 }} aria-label="帳號選單"><span className="avatar">{me.name.slice(-2)}</span><span className="desktop-only" style={{ fontWeight: 600 }}>{me.name}</span></button>}>
              {(close) => (<>
                <div style={{ padding: '8px 10px 10px' }}><b>{me.name}</b><div className="muted" style={{ fontSize: 12.5 }}>{me.account}・{me.roleLabel}</div></div>
                <div className="menu-sep" />
                <Link to="/panel/profile" className="menu-item" role="menuitem" onClick={close}><User />個人專區</Link>
                <div className="menu-label">外觀</div>
                {([['light', '淺色', <Sun key="s" />], ['dark', '深色', <Moon key="m" />], ['auto', '跟隨系統', <SlidersHorizontal key="a" />]] as const).map(([v, l, ic]) => (
                  <button key={v} type="button" role="menuitemradio" aria-checked={theme === v} className="menu-item" onClick={() => setTheme(v)}>{ic}{l}{theme === v && <Check style={{ marginLeft: 'auto', color: 'var(--brand)' }} />}</button>
                ))}
                <div className="menu-sep" />
                <button type="button" className="menu-item" role="menuitem" onClick={() => { close(); void logout() }}><LogOut />登出</button>
              </>)}
            </Menu>
          </header>
          <main className="content" id="main" key={me.site.id}><Outlet /></main>
          <footer className="panel-foot"><span>築站 ZHUZHAN CMS</span><span>作品集示範網站：單位、人物與資料皆為虛構</span><span>© {new Date().getFullYear()}</span></footer>
        </div>
      </div>
      {cmdk && <CommandK onClose={() => setCmdk(false)} visible={visible} />}
      <IdleGuard minutes={me.idleMinutes} onLogout={async () => { await api.post('/auth/logout', { idle: true }).catch(() => {}); await refresh(); nav(`/panel/login?idle=1&next=${encodeURIComponent(loc.pathname)}`) }} />
    </CrumbCtx.Provider>
  )
}

/* ------------------------------------------------------------ ⌘K：搜尋功能、頁面與文章 */
function CommandK({ onClose, visible }: { onClose: () => void; visible: (i: NavDef) => boolean }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ id: number; title: string; kind: string }[]>([])
  const [idx, setIdx] = useState(0)
  const { can } = useSession()
  const nav = useNavigate()
  const features = useMemo(() => ALL_NAV.filter(visible).filter((i) => !q || i.label.includes(q)), [q, visible])
  useEffect(() => {
    if (!q.trim()) { setHits([]); return }
    const t = setTimeout(async () => {
      const out: { id: number; title: string; kind: string }[] = []
      if (can('page.view')) out.push(...(await api.get<{ items: { id: number; title: string; kind: string }[] }>('/panel/contents', { kind: 'page', q, per: 5 }).catch(() => ({ items: [] }))).items)
      if (can('post.view')) out.push(...(await api.get<{ items: { id: number; title: string; kind: string }[] }>('/panel/contents', { kind: 'post', q, per: 5 }).catch(() => ({ items: [] }))).items)
      setHits(out)
    }, 220)
    return () => clearTimeout(t)
  }, [q, can])
  const all = [...features.map((f) => ({ key: f.to, label: f.label, icon: f.icon, go: f.to, sub: '功能' })), ...hits.map((h) => ({ key: `c${h.id}`, label: h.title, icon: h.kind === 'page' ? <FileText /> : <Newspaper />, go: `/panel/${h.kind === 'page' ? 'pages' : 'posts'}/${h.id}`, sub: h.kind === 'page' ? '頁面' : '文章' }))]
  useEffect(() => setIdx(0), [q])
  const pick = (i: number) => { const r = all[i]; if (r) { onClose(); nav(r.go) } }
  return (
    <Modal onClose={onClose} labelledBy="cmdk-l">
      <div className="search" style={{ margin: '-1px' }}>
        <Search />
        <label id="cmdk-l" className="sr-only" htmlFor="cmdk-q">搜尋</label>
        <input id="cmdk-q" className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="輸入頁面、文章標題或功能名稱" style={{ height: 52, border: 0, borderBottom: '1px solid var(--line)', borderRadius: 0, boxShadow: 'none', paddingLeft: 40 }}
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(all.length - 1, i + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) } if (e.key === 'Enter') pick(idx) }} role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={all[idx] ? `cmdk-${all[idx].key}` : undefined} />
      </div>
      <div className="dialog-b" style={{ padding: 6, maxHeight: '50vh' }} id="cmdk-list" role="listbox">
        {all.length === 0 && <div className="empty" style={{ padding: 24 }}>找不到「{q}」</div>}
        {all.map((r, i) => (
          <button key={r.key} id={`cmdk-${r.key}`} type="button" role="option" aria-selected={i === idx} className="menu-item" onMouseEnter={() => setIdx(i)} onClick={() => pick(i)}>
            {r.icon}<span style={{ flex: 1 }} className="truncate">{r.label}</span><span className="faint" style={{ fontSize: 12 }}>{r.sub}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------ 閒置登出：剩 1 分鐘提醒，可以選擇繼續 */
function IdleGuard({ minutes, onLogout }: { minutes: number; onLogout: () => void }) {
  const last = useRef(Date.now())
  const [warn, setWarn] = useState(false)
  const [left, setLeft] = useState(60)
  useEffect(() => {
    if (!minutes) return
    const bump = () => { if (!warn) last.current = Date.now() }
    const evs = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const t = setInterval(() => {
      const remain = minutes * 60e3 - (Date.now() - last.current)
      if (remain <= 0) { clearInterval(t); onLogout() }
      else if (remain <= 60e3) { setWarn(true); setLeft(Math.ceil(remain / 1000)) }
    }, 1000)
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t) }
  }, [minutes, warn, onLogout])
  if (!warn) return null
  const stay = async () => { await api.get('/auth/me').catch(() => {}); last.current = Date.now(); setWarn(false) }
  return (
    <Modal onClose={stay} labelledBy="idle-t">
      <div className="dialog-h"><div className="icon-wrap warn"><History /></div><div><h2 id="idle-t">即將自動登出</h2></div></div>
      <div className="dialog-b" style={{ paddingLeft: 72 }}>你已經 {minutes} 分鐘沒有操作，為了帳號安全，<b className="num">{left}</b> 秒後會自動登出。還沒儲存的內容請先儲存。</div>
      <div className="dialog-f"><Button onClick={onLogout}>立即登出</Button><Button variant="primary" autoFocus onClick={stay}>繼續使用</Button></div>
    </Modal>
  )
}

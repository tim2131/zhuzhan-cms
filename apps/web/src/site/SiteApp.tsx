import { wfetch } from '../lib/api'
// 前台：主站台與子站台（/t/站台代號）共用。頁首頁尾、頁面、文章、分類列表、搜尋
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { fontHref, themeVars, type ThemeSettings } from '@zz/shared'
import { useSession } from '../lib/session'
import { load, primeOnce } from '../lib/prime'
import { makeRoom } from '../lib/makeRoom'
import { barOn } from './barPref'
import { getJson, hydrate, initMotion } from './widgets'
import { dateFmt, dict } from './i18n'
import './site.css'

export interface SiteInfo { code: string; name: string; description: string; lang: string; isMain: boolean; base: string; theme: ThemeSettings; backToTop: boolean; noindex: boolean; shareImage: string | null; logo: { src: string; alt: string } | null; favicon: { src: string; mime: string } | null; header: { html: string; css: string }; footer: { html: string; css: string }; disabledComponents: string[] }

/** 把一段（已淨化的）HTML 放進頁面，接上動態元件、動畫，並讓站內連結不整頁重新載入 */
export function Html({ html, css, site, motion = true, className, views }: { html: string; css?: string; site: SiteInfo; motion?: boolean; className?: string; views?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<string | null>(null)
  const nav = useNavigate()
  useLayoutEffect(() => {
    const el = ref.current!
    // 內容沒變就不重設（React 重新渲染、開發模式重跑時，不會清掉已經載入的動態元件）
    if (last.current === html && el.childElementCount) return
    last.current = html
    el.innerHTML = html
    void hydrate(el, { site: site.code, base: site.base, lang: site.lang }, site.disabledComponents)
    initMotion(el, motion ? site.theme.motion.preset : 'none', site.theme.motion.onScroll)
  }, [html, site, motion])
  useEffect(() => {
    const el = ref.current!
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a')
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return
      const href = a.getAttribute('href') ?? ''
      if (href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/')) { e.preventDefault(); nav(href) }
    }
    el.addEventListener('click', click)
    return () => el.removeEventListener('click', click)
  }, [nav])
  return <><div ref={ref} className={className} data-views={views} />{css ? <style>{css}</style> : null}</>
}

const siteCache = new Map<string, Promise<SiteInfo | { error: string }>>()
function useSite(code: string) {
  const [site, setSite] = useState<SiteInfo | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    if (!siteCache.has(code)) siteCache.set(code, load(`/api/pub/${code}/site`).then(async (r) => (r.ok ? r.json() : { error: r.status === 503 ? '這個網站暫停服務中' : r.status === 429 ? '現在瀏覽的人比較多，請等幾秒再重新整理' : '找不到這個網站' })).catch(() => ({ error: '網路連線中斷，請稍後再試' })))
    void siteCache.get(code)!.then((d) => { if (!alive) return; if ('error' in d) { setErr(d.error); siteCache.delete(code) } else setSite(d) })
    return () => { alive = false }
  }, [code])
  return { site, err }
}

/** 套用全站樣式：變數、字型、全站 CSS（排在最後） */
function ThemeStyles({ site }: { site: SiteInfo }) {
  const href = fontHref(site.theme)
  useEffect(() => {
    document.documentElement.lang = site.lang === 'en' ? 'en' : 'zh-Hant-TW'
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (site.noindex) { if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots) } robots.content = 'noindex' } else robots?.remove()
  }, [site])
  // 網站圖示（favicon）：用這個站台在「網站設定」選的圖，沒設定就用預設圖示；離開網站（例如回後台）時還原
  useEffect(() => setFavicon(site.favicon), [site.favicon])
  useEffect(() => () => setFavicon(null), [])
  return <>{href && <link rel="stylesheet" href={href} />}<style>{themeVars(site.theme)}</style></>
}

export function Shell({ site, children, banner }: { site: SiteInfo; children: ReactNode; banner?: ReactNode }) {
  const [top, setTop] = useState(false)
  useEffect(() => {
    if (!site.backToTop) return
    const s = () => setTop(scrollY > 600); addEventListener('scroll', s, { passive: true }); return () => removeEventListener('scroll', s)
  }, [site.backToTop])
  useEffect(() => makeRoom('.zz-totop'), []) // 不壓到頁尾的字和按鈕
  return (
    <div className="zz-site" style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <ThemeStyles site={site} />
      {banner}
      <a className="zz-skip" href="#zz-main">{dict(site.lang).skip}</a>
      <header><Html html={site.header.html} css={site.header.css} site={site} motion={false} /></header>
      <main id="zz-main" tabIndex={-1} style={{ flex: 1, outline: 'none' }}>{children}</main>
      <footer><Html html={site.footer.html} css={site.footer.css} site={site} motion={false} /></footer>
      <style>{site.theme.css}</style>
      {top && <button type="button" className="zz-totop" aria-label={dict(site.lang).toTop} onClick={() => { scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); document.getElementById('zz-main')?.focus({ preventScroll: true }) }} />}
    </div>
  )
}

const DEFAULT_ICON = { src: '/favicon.svg?v=2', mime: 'image/svg+xml' }
function setFavicon(icon: SiteInfo['favicon']) {
  const i = icon ?? DEFAULT_ICON
  for (const rel of ['icon', 'apple-touch-icon']) {
    document.querySelectorAll(`link[rel="${rel}"]`).forEach((l, n) => { if (n) l.remove() })
    let l = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
    if (!l) { l = document.createElement('link'); l.rel = rel; document.head.appendChild(l) }
    l.href = i.src
    if (rel === 'icon') l.type = i.mime
  }
}

function setMeta(title: string, site: SiteInfo, desc?: string) {
  document.title = title && title !== site.name ? `${title}｜${site.name}` : site.name
  let m = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.appendChild(m) }
  m.content = desc || site.description
}

interface Content { id: number; kind: string; title: string; url: string; locked: boolean; body: { html: string; css: string } | null; excerpt: string; options: { hideTitle?: boolean; hideAuthor?: boolean; hideDate?: boolean }; seo: { title: string; description: string }; publishedAt: string | null; views: number
  category?: { name: string; slug: string } | null; tags?: { name: string; slug: string }[]; author?: string | null; featured?: { src: string; alt: string } | null; prev?: { id: number; title: string } | null; next?: { id: number; title: string } | null }

function useContent(url: string) {
  const [data, setData] = useState<Content | null>(null)
  const [status, setStatus] = useState<'loading' | 'ok' | 'missing'>('loading')
  useEffect(() => {
    setStatus('loading')
    load(url).then(async (r) => { if (r.ok) { setData(await r.json()); setStatus('ok') } else setStatus('missing') }).catch(() => setStatus('missing'))
  }, [url])
  return { data, setData, status }
}
/** 同一個分頁只計一次瀏覽 */
function countView(site: SiteInfo, id: number) {
  const k = `zz:viewed:${site.code}:${id}`
  try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1') } catch { /* 無法記錄時照樣計一次 */ }
  const csrf = document.cookie.match(/(?:^|;\s*)zz_csrf=([^;]+)/)?.[1] ?? ''
  void wfetch(`/api/pub/${site.code}/view/${id}`, { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrf } })
}

function Locked({ site, c, onOpen }: { site: SiteInfo; c: Content; onOpen: (c: Content) => void }) {
  const t = dict(site.lang)
  const [pw, setPw] = useState(''), [err, setErr] = useState('')
  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    const csrf = document.cookie.match(/(?:^|;\s*)zz_csrf=([^;]+)/)?.[1] ?? ''
    const r = await wfetch(`/api/pub/${site.code}/unlock/${c.id}`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ password: pw }) })
    if (r.ok) onOpen(await r.json()); else setErr(r.status === 429 ? t.tooMany : t.wrongPw)
  }
  return (
    <div className="zz-container zz-section"><div className="zz-lock">
      <h1>{c.title}</h1><p>{t.locked(c.kind)}</p>
      <form onSubmit={go}><label className="zz-sr" htmlFor="zz-lock-pw">{t.password}</label><input id="zz-lock-pw" type="password" value={pw} onChange={(e) => { setPw(e.target.value); setErr('') }} aria-invalid={!!err} aria-describedby="zz-lock-err" autoFocus /><button type="submit" className="zz-btn zz-btn-primary">{t.view}</button></form>
      <p id="zz-lock-err" role="alert" style={{ color: '#b42318', marginTop: 8 }}>{err}</p>
    </div></div>
  )
}

export function PageView({ site, preview }: { site: SiteInfo; preview?: Content }) {
  const { slug } = useParams()
  const { data, setData, status } = useContent(`/api/pub/${site.code}/page${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`)
  const c = preview ?? data
  useEffect(() => { if (c) { setMeta(slug || preview ? c.seo.title : '', site, c.seo.description); if (!preview) countView(site, c.id) } }, [c, site, slug, preview])
  useViewing('page', c?.id)
  if (!preview && status === 'missing') return <NotFound site={site} />
  if (!c) return <div style={{ minHeight: '60vh' }} />
  if (c.locked) return <Locked site={site} c={c} onOpen={setData} />
  const isHome = !slug && !preview
  return (<>
    {!isHome && !c.options.hideTitle && <div className="zz-container zz-page-title"><h1>{c.title}</h1></div>}
    <Html html={c.body!.html} css={c.body!.css} site={site} views={c.views} />
  </>)
}

export function PostView({ site, preview }: { site: SiteInfo; preview?: Content }) {
  const { id } = useParams()
  const { data, setData, status } = useContent(`/api/pub/${site.code}/post/${id}`)
  const c = preview ?? data
  useEffect(() => { if (c) { setMeta(c.seo.title, site, c.seo.description); if (!preview) countView(site, c.id) } }, [c, site, preview])
  useViewing('post', c?.id)
  if (!preview && status === 'missing') return <NotFound site={site} />
  if (!c) return <div style={{ minHeight: '60vh' }} />
  if (c.locked) return <Locked site={site} c={c} onOpen={setData} />
  const t = dict(site.lang)
  return (
    <article className="zz-container zz-section zz-article" style={{ paddingTop: 'clamp(28px,5vw,56px)' }}>
      {c.category && <Link to={`${site.base}/news?category=${c.category.slug}`} style={{ fontWeight: 700, fontSize: '.9em' }}>{c.category.name}</Link>}
      {!c.options.hideTitle && <h1 style={{ marginTop: 8 }}>{c.title}</h1>}
      <div className="zz-article-meta">{!c.options.hideDate && c.publishedAt && <time dateTime={c.publishedAt}>{dateFmt(site.lang, c.publishedAt, true)}</time>}{c.author && <span>{c.author}</span>}<span>{t.views(c.views.toLocaleString(site.lang === 'en' ? 'en-US' : 'zh-TW'))}</span></div>
      {c.featured && <img src={c.featured.src} alt={c.featured.alt} style={{ width: '100%', borderRadius: 14, marginBottom: 24, aspectRatio: '16/9', objectFit: 'cover' }} />}
      <Html html={c.body!.html} css={c.body!.css} site={site} views={c.views} />
      {!!c.tags?.length && <div className="zz-tags" aria-label={t.tags}>{c.tags.map((t) => <Link key={t.slug} to={`${site.base}/news?tag=${encodeURIComponent(t.slug)}`}>#{t.name}</Link>)}</div>}
      {(c.prev || c.next) && (
        <nav className="zz-prevnext" aria-label={t.prevNext}>
          {c.prev ? <Link to={`${site.base}/post/${c.prev.id}`}><small>{t.prev}</small>{c.prev.title}</Link> : <span />}
          {c.next ? <Link className="next" to={`${site.base}/post/${c.next.id}`}><small>{t.next}</small>{c.next.title}</Link> : <span />}
        </nav>
      )}
    </article>
  )
}

function NewsList({ site }: { site: SiteInfo }) {
  const [sp] = useSearchParams()
  const page = Number(sp.get('page')) || 1
  const qs = new URLSearchParams({ per: '9', page: String(page) })
  for (const k of ['category', 'tag']) { const v = sp.get(k); if (v) qs.set(k, v) }
  const [d, setD] = useState<{ term: { name: string; description: string } | null; total: number; per: number; items: { id: number; title: string; excerpt: string; url: string; external: boolean; publishedAt: string; category: { name: string } | null; image: { src: string } | null }[] } | null>(null)
  useEffect(() => { void getJson<typeof d>(`/api/pub/${site.code}/posts?${qs}`, true).then(setD) }, [site.code, qs.toString()]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = dict(site.lang)
  const title = d?.term?.name ?? (sp.get('tag') ? `#${sp.get('tag')}` : t.news)
  useEffect(() => setMeta(title, site, d?.term?.description), [title, site, d])
  const pages = d ? Math.ceil(d.total / d.per) : 1
  const link = (p: number) => { const n = new URLSearchParams(sp); n.set('page', String(p)); return `?${n}` }
  return (
    <div className="zz-container zz-section" style={{ paddingTop: 'clamp(28px,5vw,56px)' }}>
      <h1>{title}</h1>{d?.term?.description && <p style={{ color: 'var(--zz-muted)' }}>{d.term.description}</p>}
      <div className="zz-cards zz-cols-3" style={{ marginTop: 24, ['--cols' as string]: 3 }}>
        {d?.items.map((it) => (
          <a key={it.id} className="zz-post" href={it.url} {...(it.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            <div className="zz-post-img">{it.image && <img src={it.image.src} alt="" loading="lazy" />}</div>
            <div className="zz-post-body"><div className="zz-post-meta">{it.category && <span className="cat">{it.category.name}</span>}<time dateTime={it.publishedAt}>{dateFmt(site.lang, it.publishedAt)}</time>{it.external && <span>{t.external}<span className="zz-sr">{t.newWin}</span></span>}</div><div className="zz-post-title">{it.title}</div>{it.excerpt && <div className="zz-post-ex">{it.excerpt}</div>}</div>
          </a>
        ))}
      </div>
      {d && !d.items.length && <div className="zz-empty">{t.noPosts}</div>}
      {pages > 1 && <nav className="zz-pager" aria-label={t.pages}>{Array.from({ length: pages }, (_, i) => i + 1).map((p) => p === page ? <span key={p} aria-current="page">{p}</span> : <Link key={p} to={link(p)} aria-label={t.page(p)}>{p}</Link>)}</nav>}
    </div>
  )
}

function SearchPage({ site }: { site: SiteInfo }) {
  const [sp, setSp] = useSearchParams()
  const q = sp.get('q') ?? ''
  const [v, setV] = useState(q)
  const t = dict(site.lang)
  const [d, setD] = useState<{ items: { id: number; kind: string; title: string; url: string; snippet: string }[] } | null>(null)
  useEffect(() => { setV(q); if (q) void getJson<typeof d>(`/api/pub/${site.code}/search?q=${encodeURIComponent(q)}`, true).then(setD); else setD(null) }, [q, site.code]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setMeta(q ? t.searchFor(q) : t.search, site), [q, site]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="zz-container zz-section" style={{ paddingTop: 'clamp(28px,5vw,56px)', maxWidth: 860 }}>
      <h1>{t.search}</h1>
      <form className="zz-search" role="search" onSubmit={(e) => { e.preventDefault(); setSp(v.trim() ? { q: v.trim() } : {}) }} style={{ margin: '16px 0 28px' }}>
        <label className="zz-sr" htmlFor="zz-sq">{t.searchKw}</label><input id="zz-sq" type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder={t.searchPh} /><button type="submit">{t.search}</button>
      </form>
      {d && <p role="status" style={{ color: 'var(--zz-muted)' }}>{d.items.length ? t.found(d.items.length, q) : t.none(q)}</p>}
      <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {d?.items.map((r) => <li key={`${r.kind}${r.id}`} style={{ padding: '18px 0', borderBottom: '1px solid var(--zz-border)' }}><Link to={r.url} style={{ fontWeight: 700, fontSize: '1.1em' }}>{r.title}</Link><span style={{ marginLeft: 8, fontSize: '.8em', color: 'var(--zz-muted)' }}>{r.kind === 'page' ? t.pageKind : t.postKind}</span><p style={{ color: 'var(--zz-muted)', margin: '6px 0 0' }}>{r.snippet}</p></li>)}
      </ol>
    </div>
  )
}

function NotFound({ site }: { site: SiteInfo }) {
  const t = dict(site.lang)
  useEffect(() => setMeta(t.notFound, site), [site]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="zz-container zz-section" style={{ textAlign: 'center', minHeight: '50vh' }}><h1>{t.notFound}</h1><p style={{ color: 'var(--zz-muted)' }}>{t.notFoundDesc}</p><div className="zz-btns zz-center"><Link className="zz-btn zz-btn-primary" to={`${site.base}/`}>{t.home}</Link><Link className="zz-btn zz-btn-outline" to={`${site.base}/search`}>{t.searchSite}</Link></div></div>
}

/* ------------------------------------------------------------ 登入後看網站：最上面的工具列（換站台、回後台、編輯這一頁） */
const AdminBar = lazy(() => import('./AdminBar'))
export interface Viewing { kind: 'page' | 'post'; id: number }
/** 頁面、文章讀到內容後告訴工具列「現在看的是哪一篇」 */
const ViewingCtx = createContext<(v: Viewing | null) => void>(() => {})
function useViewing(kind: Viewing['kind'], id?: number) {
  const tell = useContext(ViewingCtx)
  useEffect(() => { if (!id) return; tell({ kind, id }); return () => tell(null) }, [tell, kind, id])
}

/** 第一次進站要先建立示範環境（session），再讀前台資料 */
export default function SiteApp() {
  const { site: code = 'main' } = useParams()
  const { ready } = useSession()
  const loc = useLocation()
  if (!ready) return null
  primeOnce(loc.pathname)
  return <SiteRoutes key={code} code={code} path={loc.pathname} />
}
function SiteRoutes({ code }: { code: string; path: string }) {
  const { site, err } = useSite(code)
  const loc = useLocation()
  const { me } = useSession()
  const [viewing, setViewing] = useState<Viewing | null>(null)
  // 只有管得到這個站台的人才看得到工具列
  const bar = !!me && !me.mustChange && barOn() && (me.site.code === code || me.sites.some((s) => s.code === code))
  useEffect(() => { if (!loc.hash) scrollTo(0, 0) }, [loc.pathname, loc.hash])
  if (err) return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', fontFamily: 'system-ui', padding: 24, textAlign: 'center' }}><div><h1 style={{ fontSize: 22 }}>{err}</h1><p><a href="/">回到首頁</a></p></div></div>
  if (!site) return null
  return (
    <ViewingCtx.Provider value={setViewing}>
    <Shell site={site} banner={bar && <Suspense fallback={<div className="zz-bar-space" />}><AdminBar code={code} viewing={viewing} /></Suspense>}>
      <Routes>
        <Route index element={<PageView site={site} />} />
        <Route path="post/:id" element={<PostView site={site} />} />
        <Route path="news" element={<NewsList site={site} />} />
        <Route path="search" element={<SearchPage site={site} />} />
        <Route path=":slug" element={<PageView site={site} />} />
        <Route path="*" element={<NotFound site={site} />} />
      </Routes>
    </Shell>
    </ViewingCtx.Provider>
  )
}

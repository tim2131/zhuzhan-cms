// 版型編輯器：頁面、文章、頁面模板、文章模板、頁首頁尾共用
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import type { Editor as GE } from 'grapesjs'
import {
  ArrowLeft, Check, CheckCircle2, ChevronDown, Eraser, Eye, History, Layers3, Monitor, PanelLeft, PanelRight, Redo2, Save, Send, ShieldAlert, Smartphone, Sparkles, Star, Tablet, Undo2, X, XCircle, AlertTriangle, Info, GitCompare,
} from 'lucide-react'
import type { ThemeSettings } from '@zz/shared'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/session'
import type { AiCatalog, Body, ContentDetail, Media, Term } from '../../lib/types'
import { Button, DialogHead, Field, Menu, Modal, StatusBadge, useUI } from '../../ui/ui'
import { SiteMark } from '../brand'
import MediaPicker from '../shared/MediaPicker'
import RenderFrame from '../../site/RenderFrame'
import { runChecks, type Check as Chk } from './checks'
import { createEditor, exportBody, LAYOUT_ICON, MINE_ICON, type Option } from './gjs'
import StylePanel, { MotionPanel } from './StylePanel'
import DocPanel, { type DocState } from './DocPanel'
import AiPanel from './AiPanel'
import './editor.css'

type Kind = 'page' | 'post' | 'template'
interface Config { components: { key: string; label: string; category: string }[]; categories: Record<string, string>; layouts: { key: string; name: string; category: string; desc: string; html: string }[]; theme: ThemeSettings; site: { code: string; isMain: boolean; name: string } }
interface TemplateDetail { id: number; type: 'page' | 'post' | 'header' | 'footer'; name: string; description: string; status: string; body: Body; options: Record<string, unknown>; revisionCount: number; canEdit: boolean; updatedAt: string }
interface Block { id: number; scope: 'site' | 'mine' | 'style'; name: string; category: string; mine: boolean; body: Body }

export default function EditorPage({ kind }: { kind: Kind }) {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const ui = useUI()
  const { can, me, refresh } = useSession()
  const host = useRef<HTMLDivElement>(null), blocksEl = useRef<HTMLDivElement>(null), layersEl = useRef<HTMLDivElement>(null), traitsEl = useRef<HTMLDivElement>(null)
  const [ed, setEd] = useState<GE | null>(null)
  const [cfg, setCfg] = useState<Config | null>(null)
  const [content, setContent] = useState<ContentDetail | null>(null)
  const [tpl, setTpl] = useState<TemplateDetail | null>(null)
  const [doc, setDoc] = useState<DocState | null>(null)
  const [blocks, setBlocks] = useState<Block[]>([])
  const [cats, setCats] = useState<Term[]>([]), [tags, setTags] = useState<Term[]>([])
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [device, setDevice] = useState('desktop')
  const [leftTab, setLeftTab] = useState<'blocks' | 'layouts' | 'layers'>('blocks')
  const [rightTab, setRightTab] = useState<'style' | 'traits' | 'motion' | 'doc'>('doc')
  const [panes, setPanes] = useState<'' | 'left' | 'right'>('')
  const [globalCss, setGlobalCss] = useState('')
  const [picker, setPicker] = useState<null | { accept: 'image' | 'any'; done: (m: Media) => void }>(null)
  const [htmlEdit, setHtmlEdit] = useState<null | { value: string; done: (h: string) => void }>(null)
  const [publish, setPublish] = useState<null | { mode: 'publish' | 'submit'; checks: Chk[] }>(null)
  const [reject, setReject] = useState(false)
  const [compare, setCompare] = useState(false)
  const [ai, setAi] = useState<AiCatalog | null>(null)
  const [aiOpen, setAiOpenRaw] = useState(false)
  const [aiPrefill, setAiPrefill] = useState<{ text: string; n: number } | undefined>()
  const [empty, setEmpty] = useState(false)
  // 記住使用者有沒有收合 AI 側欄：沒收合過的話，桌機進編輯器就直接打開
  const setAiOpen = (v: boolean) => { setAiOpenRaw(v); try { localStorage.setItem('zz:ai:open', v ? '1' : '0') } catch { /* 無痕模式 */ } }
  const [, setTick] = useState(0)
  const baseRef = useRef<string | null>(null)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const isTpl = kind === 'template'
  const part = tpl && (tpl.type === 'header' || tpl.type === 'footer') ? tpl.type : undefined
  const listUrl = isTpl ? (part ? '/panel/layout' : '/panel/templates') : `/panel/${kind === 'page' ? 'pages' : 'posts'}`
  const revUrl = isTpl ? `/panel/templates/${id}/revisions` : `/panel/${kind === 'page' ? 'pages' : 'posts'}/${id}/revisions`

  /* ---------------------------------------------------------- 載入 */
  const load = useCallback(async () => {
    try {
      const [c, b] = await Promise.all([api.get<Config>('/panel/editor/config'), api.get<{ items: Block[] }>('/panel/blocks').catch(() => ({ items: [] }))])
      setCfg(c); setBlocks(b.items); setGlobalCss(c.theme.css)
      void api.get<AiCatalog>('/panel/ai/catalog').then(setAi).catch(() => setAi(null))
      if (isTpl) {
        const t = await api.get<TemplateDetail>(`/panel/templates/${id}`)
        setTpl(t); baseRef.current = t.updatedAt
        setDoc({ title: t.name, description: t.description } as DocState)
      } else {
        const d = await api.get<ContentDetail>(`/panel/contents/${id}`)
        if (d.kind === 'link') { nav(`/panel/posts?status=all`, { replace: true }); return }
        setContent(d); baseRef.current = d.updatedAt
        setDoc({ title: d.working.title, slug: d.slug, excerpt: d.working.excerpt, categoryId: d.working.categoryId, tagIds: d.working.tagIds, featuredMediaId: d.working.featuredMediaId, featuredSrc: d.featured?.src ?? null, visibility: d.visibility as DocState['visibility'], password: '', hasPassword: d.hasPassword, publishedAt: d.publishedAt, showFrom: d.showFrom, showTo: d.showTo, seo: { title: d.seo.title ?? '', description: d.seo.description ?? '', noindex: !!d.seo.noindex }, options: d.options as DocState['options'], description: '' })
        if (kind === 'post') {
          const [ct, tg] = await Promise.all([api.get<{ items: Term[] }>('/panel/terms', { taxonomy: 'post_category' }), api.get<{ items: Term[] }>('/panel/terms', { taxonomy: 'post_tag' })])
          setCats(ct.items); setTags(tg.items)
        }
      }
    } catch (e) { setLoadErr(e instanceof ApiError ? e.message : '載入失敗') }
  }, [id, isTpl, kind, nav])
  useEffect(() => { void load() }, [load])

  /* ---------------------------------------------------------- 建立 GrapesJS（資料都到齊後只建一次） */
  const body = content?.working.body ?? tpl?.body ?? null
  useEffect(() => {
    if (!cfg || !body || !host.current || ed) return
    let alive = true
    ;(async () => {
      const opt = (r: { items: { id: number; title: string }[] } | null) => (r?.items ?? []).map((x) => ({ id: x.id, label: x.title }))
      // 沒有管理權限的人用不到這些選單，不用去問
      const [navs, banners, marquees, catList] = await Promise.all([
        can('nav.manage') ? api.get<{ items: { id: number; title: string }[] }>('/panel/navbars').catch(() => null) : null,
        can('banner.manage') ? api.get<{ items: { id: number; title: string }[] }>('/panel/feeds', { type: 'banner' }).catch(() => null) : null,
        can('marquee.manage') ? api.get<{ items: { id: number; title: string }[] }>('/panel/feeds', { type: 'marquee' }).catch(() => null) : null,
        api.get<{ items: Term[] }>('/panel/terms', { taxonomy: 'post_category' }).catch(() => ({ items: [] as Term[] })),
      ])
      if (!alive) return
      const lists = { navs: opt(navs), banners: opt(banners), marquees: opt(marquees), categories: catList.items.map((c) => ({ id: c.slug, label: c.name })) as Option[] }
      const e = createEditor({
        container: host.current!, blocksEl: blocksEl.current!, layersEl: layersEl.current!, traitsEl: traitsEl.current!,
        components: cfg.components, categories: cfg.categories, theme: cfg.theme, site: cfg.site.code, base: cfg.site.isMain ? '' : `/t/${cfg.site.code}`,
        lists, html: body.html, css: body.css, part: part,
        pickMedia: (accept, done) => setPicker({ accept, done: (m) => done({ src: m.src, alt: m.alt, name: m.name, size: m.size }) }),
        editHtml: (value, done) => setHtmlEdit({ value, done }),
        notify: (msg) => ui.toast('info', msg),
      })
      e.on('load', () => {
        setTimeout(() => setDirty(false), 300)
        e.on('update', () => setDirty(true))
        e.on('component:selected', () => setRightTab((t) => (t === 'doc' ? 'style' : t)))
        e.on('component:deselected', () => setTick((x) => x + 1))
        e.on('change:changesCount', () => setTick((x) => x + 1))
        // 畫布裡也能按 Ctrl+S
        e.Canvas.getWindow()?.addEventListener('keydown', (ev: KeyboardEvent) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); window.dispatchEvent(new CustomEvent('zz-save')) } })
      })
      setEd(e)
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, body])
  useEffect(() => () => { ed?.destroy() }, [ed])
  const canEdit = isTpl ? !!tpl?.canEdit : !!content?.can.edit
  const reviewing = !!content?.can.review
  const aiUsable = !!(ai?.enabled && ai.canUse && ai.configured && canEdit)
  useEffect(() => {
    if (!aiUsable || !ed) return
    let pref: string | null = null
    try { pref = localStorage.getItem('zz:ai:open') } catch { /* 無痕模式 */ }
    // 從儀表板「用 AI 建立頁面」進來（?ai=1）一律打開；其他情況桌機預設打開，使用者收合過就記住
    if (sp.get('ai') === '1' || (pref !== '0' && window.innerWidth > 1100)) setAiOpenRaw(true)
  }, [aiUsable, ed, sp])
  // 空白頁：畫布中間顯示「用 AI 開始這一頁」
  useEffect(() => {
    if (!ed) return
    const upd = () => setEmpty((ed.getWrapper()?.components().length ?? 0) === 0)
    upd()
    ed.on('component:add component:remove load', upd)
    return () => { ed.off('component:add component:remove load', upd) }
  }, [ed])
  const startWithAi = (text: string) => { setAiOpen(true); setAiPrefill({ text, n: Date.now() }) }
  useEffect(() => { if (sp.get('preview') && ed) { preview(); } /* 從列表點「預覽」直接開 */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed])

  // 離開前提醒
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h)
  }, [])
  const setDocDirty = (patch: Partial<DocState>) => { setDoc((d) => ({ ...d!, ...patch })); setDirty(true) }
  // 分頁標題：編輯中的標題（沒有標題時寫種類），不沿用上一頁的標題
  useEffect(() => { document.title = `編輯：${doc?.title || (isTpl ? '模板' : kind === 'page' ? '頁面' : '文章')}｜築站` }, [doc?.title, isTpl, kind])

  /* ---------------------------------------------------------- 儲存 */
  const save = useCallback(async (opts: { visibility?: string; force?: boolean; silent?: boolean } = {}): Promise<boolean> => {
    if (!ed || !doc) return false
    const b = exportBody(ed)
    try {
      // 全站同類的樣式：一併存進全站樣式
      if (cfg && globalCss !== cfg.theme.css && can('setting.style')) {
        const { css: _c, ...rest } = cfg.theme
        await api.put('/panel/settings/style', { ...rest, css: globalCss, note: '從編輯器調整' })
        setCfg({ ...cfg, theme: { ...cfg.theme, css: globalCss } })
      }
      if (isTpl) {
        const r = await api.put<{ message: string; updatedAt: string }>(`/panel/templates/${id}`, { name: doc.title, description: doc.description ?? '', body: b, baseUpdatedAt: baseRef.current, force: opts.force })
        baseRef.current = r.updatedAt
        if (!opts.silent) ui.ok(r.message)
      } else {
        const payload = {
          title: doc.title, slug: kind === 'page' ? doc.slug : undefined, body: b, excerpt: doc.excerpt, categoryId: kind === 'post' ? doc.categoryId : undefined, tagIds: kind === 'post' ? doc.tagIds : undefined,
          featuredMediaId: doc.featuredMediaId, seo: doc.seo, options: doc.options, showFrom: doc.showFrom || null, showTo: doc.showTo || null,
          visibility: opts.visibility ?? (content?.can.publish ? doc.visibility : undefined), password: doc.password || undefined,
          publishedAt: content?.can.publish ? doc.publishedAt : undefined, baseUpdatedAt: baseRef.current, force: opts.force,
        }
        const r = await api.put<{ message: string; notices: string[]; item: ContentDetail }>(`/panel/contents/${id}`, payload)
        baseRef.current = r.item.updatedAt; setContent(r.item)
        setDoc((d) => ({ ...d!, visibility: r.item.visibility as DocState['visibility'], slug: r.item.slug, password: '', hasPassword: r.item.hasPassword, publishedAt: r.item.publishedAt }))
        if (!opts.silent) ui.ok(r.message, r.notices)
      }
      setDirty(false); setSavedAt(new Date().toISOString())
      return true
    } catch (e) {
      if (e instanceof ApiError && e.code === 'EDIT_CONFLICT') {
        const choice = await ui.confirm({ title: '有人同時修改了這份內容', body: <>{e.message}<br />選「覆蓋」會用你的版本取代；對方的修改仍保留在修訂版本裡，之後可以找回。</>, confirm: '覆蓋', alt: '重新載入（放棄我的修改）', tone: 'warn' })
        if (choice === true) return save({ ...opts, force: true })
        if (choice === 'alt') { setDirty(false); location.reload() }
        return false
      }
      ui.fail(e); return false
    }
  }, [ed, doc, cfg, globalCss, can, isTpl, id, kind, content, ui])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save() } }
    const z = () => void save()
    window.addEventListener('keydown', k); window.addEventListener('zz-save', z)
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('zz-save', z) }
  }, [save])

  /** 有未儲存修改時：儲存並繼續／放棄修改／取消 */
  const leaveTo = async (to: string) => {
    if (dirty) {
      const c = await ui.confirm({ title: '有修改還沒儲存', body: '要先儲存再離開嗎？', confirm: '儲存並繼續', alt: '放棄修改', tone: 'warn' })
      if (c === false) return
      if (c === true && !(await save())) return
    }
    setDirty(false); dirtyRef.current = false; nav(to)
  }

  /* ---------------------------------------------------------- 預覽：沒儲存的內容也能看 */
  const preview = () => {
    if (!ed || !cfg) return
    const key = Math.random().toString(36).slice(2, 10)
    const b = exportBody(ed)
    try {
      localStorage.setItem(`zz:preview:${key}`, JSON.stringify({ at: Date.now(), kind: isTpl ? tpl?.type : kind, title: doc?.title, body: b, site: cfg.site.code, css: globalCss, options: doc?.options ?? {}, part }))
      window.open(`/preview/${key}`, '_blank')
    } catch { ui.toast('error', '瀏覽器無法暫存預覽內容，請先儲存後再從前台檢視') }
  }

  /* ---------------------------------------------------------- 發布、送審、審核 */
  const startPublish = (mode: 'publish' | 'submit') => {
    if (!ed || !doc) return
    const checks = runChecks(exportBody(ed).html, { title: doc.title, seoDescription: doc.seo?.description, kind, hasFeatured: !!doc.featuredMediaId })
    setPublish({ mode, checks })
  }
  const doPublish = async () => {
    if (!publish) return
    if (publish.mode === 'publish') { if (await save({ visibility: doc!.visibility === 'draft' ? 'publish' : doc!.visibility })) setPublish(null); return }
    if (!(await save({ silent: true }))) return
    try {
      const r = await api.post<{ message: string }>(`/panel/contents/${id}/submit`, { target: doc!.visibility === 'draft' ? 'publish' : doc!.visibility })
      ui.ok(r.message); setPublish(null); await load()
    } catch (e) { ui.fail(e) }
  }
  const approve = async () => {
    if (!(await ui.confirm({ title: '通過這篇文章？', body: content?.live ? '通過後，修改稿會取代目前網站上的版本。' : '通過後文章會立即發布。', confirm: '通過並發布', icon: <CheckCircle2 /> }))) return
    try { const r = await api.post<{ message: string }>(`/panel/contents/${id}/approve`); ui.ok(r.message); await refresh(); setDirty(false); nav('/panel/posts?status=pending') } catch (e) { ui.fail(e) }
  }

  /* ---------------------------------------------------------- 版型與我的元件 */
  const insertHtml = (html: string, css = '') => {
    if (!ed) return
    const sel = ed.getSelected()
    const wrap = ed.getWrapper()!
    const target = sel && sel !== wrap ? sel.parent() ?? wrap : wrap
    const at = sel && sel !== wrap ? sel.index() + 1 : undefined
    const added = target.append(html, { at })
    if (css) ed.addComponents(`<style>${css}</style>`)
    if (added[0]) { ed.select(added[0]); added[0].getEl()?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }
  }
  const saveAsMine = async () => {
    const c = ed?.getSelected()
    if (!c || c === ed?.getWrapper()) { ui.toast('info', '先在畫布上選取一個元件，再存成「我的元件」'); return }
    const name = window.prompt('幫這個元件取個名字', String(c.getName()))?.trim()
    if (!name) return
    try {
      const css = ed!.CodeManager.getCode(c, 'css', { cssc: ed!.Css }) as string
      await api.post('/panel/blocks', { scope: 'mine', name, category: '我的元件', body: { html: c.toHTML(), css } })
      const b = await api.get<{ items: Block[] }>('/panel/blocks'); setBlocks(b.items); ui.ok(`已存成「${name}」，在左側「版型」可以找到`); setLeftTab('layouts')
    } catch (e) { ui.fail(e) }
  }
  const deleteBlock = async (b: Block) => {
    if (!(await ui.confirm({ title: `刪除「${b.name}」？`, body: '只會刪除這個收藏，已經用在頁面上的內容不受影響。', confirm: '刪除', tone: 'danger' }))) return
    try { await api.post(`/panel/blocks/${b.id}/delete`); setBlocks(blocks.filter((x) => x.id !== b.id)) } catch (e) { ui.fail(e) }
  }
  const clearCanvas = async () => {
    if (await ui.confirm({ title: '清除畫布上的所有內容？', body: '清除後，在離開編輯器之前都可以按上方的「復原」找回來。', confirm: '清除', tone: 'warn', icon: <Eraser /> })) ed?.DomComponents.clear()
  }

  const changeDevice = (d: string) => { setDevice(d); ed?.setDevice(d) }
  const um = ed?.UndoManager
  const status = content?.status
  const primary = useMemo(() => {
    if (isTpl || !content) return null
    if (content.can.publish) return content.visibility === 'draft' ? { label: '發布', mode: 'publish' as const } : { label: '更新', mode: 'publish' as const }
    if (content.review.status === 'pending') return null
    return { label: '送審', mode: 'submit' as const }
  }, [isTpl, content])

  if (loadErr) return <div className="content"><div className="notice danger"><XCircle />{loadErr}　<Link to={listUrl}>回到列表</Link></div></div>

  return (
    <div className={`ed${panes ? ` show-${panes}` : ''}${aiOpen ? ' has-ai' : ''}`}>
      <header className="ed-top">
        <Button icon={<ArrowLeft />} aria-label="回到列表" onClick={() => leaveTo(listUrl)} />
        {!!me && me.sites.length > 1 && <span className="ed-site hide-sm" title={`目前站台：${me.site.name}`}><SiteMark code={me.site.code} size={24} /><span className="hide-md">{me.site.name}</span></span>}
        <Button className="mobile-only" icon={<PanelLeft />} aria-label="元件面板" onClick={() => setPanes(panes === 'left' ? '' : 'left')} />
        <label className="sr-only" htmlFor="ed-title">{isTpl ? '名稱' : '標題'}</label>
        <input id="ed-title" className="ed-title" value={doc?.title ?? ''} onChange={(e) => setDocDirty({ title: e.target.value })} placeholder={isTpl ? '模板名稱' : '標題'} disabled={!canEdit || !!part} />
        {status && <span className="hide-sm"><StatusBadge status={status} /></span>}
        {content?.hasPending && <span className="badge warn no-dot hide-sm">修改稿</span>}
        <span className="ed-status hide-sm" aria-live="polite"><span className={`dot${dirty ? '' : ' saved'}`} />{dirty ? '有修改未儲存' : savedAt ? '已儲存' : '沒有修改'}</span>
        <span className="spacer" />
        <div className="seg hide-sm" role="group" aria-label="裝置寬度">
          {([['desktop', <Monitor key="d" />, '桌機'], ['tablet', <Tablet key="t" />, '平板 834px'], ['mobile', <Smartphone key="m" />, '手機 390px']] as const).map(([d, ic, l]) => (
            <button key={d} type="button" title={l} aria-label={l} aria-pressed={device === d} onClick={() => changeDevice(d)}>{ic}</button>
          ))}
        </div>
        <span className="ed-sep hide-sm" />
        <Button icon={<Undo2 />} aria-label="復原（Ctrl+Z）" title="復原（Ctrl+Z）" disabled={!um?.hasUndo()} onClick={() => um?.undo()} />
        <Button className="hide-sm" icon={<Redo2 />} aria-label="重做（Ctrl+Shift+Z）" title="重做" disabled={!um?.hasRedo()} onClick={() => um?.redo()} />
        <Menu trigger={(p) => <button type="button" className="btn btn-icon hide-sm" {...p} aria-label="更多"><ChevronDown /></button>}>
          {(close) => (<>
            <button className="menu-item" role="menuitem" onClick={() => { close(); void saveAsMine() }}><Star />把選取的元件存成「我的元件」</button>
            <button className="menu-item" role="menuitem" onClick={() => { close(); ed?.runCommand('core:component-outline'); ed?.Commands.isActive('core:component-outline') ? ed?.stopCommand('core:component-outline') : ed?.runCommand('core:component-outline') }}><Layers3 />顯示／隱藏元件框線</button>
            <div className="menu-sep" />
            <button className="menu-item danger" role="menuitem" onClick={() => { close(); void clearCanvas() }}><Eraser />清除畫布</button>
          </>)}
        </Menu>
        <span className="ed-sep hide-sm" />
        {aiUsable && <Button icon={<Sparkles />} className={`ed-ai-btn${aiOpen ? ' is-on' : ''}`} aria-pressed={aiOpen} onClick={() => setAiOpen(!aiOpen)} title="AI 助手：用一句話產生或修改內容"><span className="hide-xs">AI 助手</span></Button>}
        <Button icon={<History />} className="hide-sm" onClick={() => leaveTo(revUrl)} title="修訂版本" aria-label="修訂版本"><span className="hide-md">修訂版本{(content?.revisionCount ?? tpl?.revisionCount) ? <span className="num" style={{ opacity: .6 }}>　{content?.revisionCount ?? tpl?.revisionCount}</span> : null}</span></Button>
        <Button icon={<Eye />} onClick={preview} title="預覽" aria-label="預覽"><span className="hide-md">預覽</span></Button>
        {canEdit && <Button className="btn-outline" icon={<Save />} disabled={!ed} onClick={() => save()} title="儲存（Ctrl+S）" aria-label="儲存"><span className="hide-md">儲存</span></Button>}
        {canEdit && primary && <Button variant="primary" icon={primary.mode === 'submit' ? <Send /> : <Check />} onClick={() => startPublish(primary.mode)}>{primary.label}</Button>}
        <Button className="mobile-only" icon={<PanelRight />} aria-label="設定面板" onClick={() => setPanes(panes === 'right' ? '' : 'right')} />
      </header>
      <div className="ed-body">
        <aside className="ed-side left" aria-label="元件與圖層">
          <div className="ed-tabs" role="tablist">
            {([['blocks', '元件'], ['layouts', '版型'], ['layers', '圖層']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={leftTab === k} onClick={() => setLeftTab(k)}>{l}</button>)}
          </div>
          <div className="ed-pane" hidden={leftTab !== 'blocks'}><div className="ed-hint" style={{ padding: '10px 14px 0' }}>拖曳元件到畫布上，或拖到圖層裡調整順序。</div><div ref={blocksEl} /></div>
          <div className="ed-pane" hidden={leftTab !== 'layouts'}>
            <div className="ed-blocks-extra">
              <div className="ed-hint">點一下插入到選取元件的下方（沒有選取就放在最後）。</div>
              {cfg?.layouts.map((l) => (
                <button key={l.key} type="button" className="ed-layout-card" onClick={() => insertHtml(l.html)}><span dangerouslySetInnerHTML={{ __html: LAYOUT_ICON }} /><span><b>{l.name}</b><small>{l.desc}</small></span></button>
              ))}
              {blocks.filter((b) => b.scope === 'site').map((b) => (
                <button key={b.id} type="button" className="ed-layout-card" onClick={() => insertHtml(b.body.html, b.body.css)}><span dangerouslySetInnerHTML={{ __html: LAYOUT_ICON }} /><span><b>{b.name}</b><small>站台共用版型</small></span></button>
              ))}
              <div className="ed-hint" style={{ marginTop: 10, fontWeight: 700, color: '#fff' }}>我的元件</div>
              {blocks.filter((b) => b.scope === 'mine').length === 0 && <div className="ed-hint">在畫布選取元件後，從上方「▾」選單「存成我的元件」，之後就能重複使用。</div>}
              {blocks.filter((b) => b.scope === 'mine').map((b) => (
                <div key={b.id} className="ed-layout-card" role="button" tabIndex={0} onClick={() => insertHtml(b.body.html, b.body.css)} onKeyDown={(e) => { if (e.key === 'Enter') insertHtml(b.body.html, b.body.css) }}>
                  <span dangerouslySetInnerHTML={{ __html: MINE_ICON }} /><span style={{ flex: 1 }}><b>{b.name}</b></span>
                  <button type="button" className="x" aria-label={`刪除「${b.name}」`} onClick={(e) => { e.stopPropagation(); void deleteBlock(b) }}><X size={14} /></button>
                </div>
              ))}
            </div>
          </div>
          <div className="ed-pane" hidden={leftTab !== 'layers'}><div ref={layersEl} /></div>
        </aside>
        <div className="ed-canvas">
          {reviewing && (
            <div className="ed-review" role="region" aria-label="審核">
              <ShieldAlert size={16} /><span style={{ flex: 1 }}><b>{content?.review.by}</b> 送審了{content?.live ? '這篇文章的修改稿' : '這篇文章'}，請確認內容後通過或退回。</span>
              {content?.live && <Button size="sm" icon={<GitCompare />} onClick={() => setCompare(true)}>比對線上版</Button>}
              <Button size="sm" onClick={() => setReject(true)}>退回</Button>
              <Button size="sm" variant="primary" icon={<Check />} onClick={approve}>通過並發布</Button>
            </div>
          )}
          {!reviewing && content?.review.status === 'pending' && (
            <div className="ed-review" style={{ background: '#1f2b3a', color: '#cfe0f5' }}><Info size={16} />{content.review.byMe ? '已送審，等待其他管理者審核。這時修改內容會自動撤回送審。' : `這篇由 ${content.review.by} 送審中。`}</div>
          )}
          {!reviewing && content?.status === 'rejected' && content.rejectReason && (
            <div className="ed-review" style={{ background: '#3a1714', color: '#ffc4bd' }}><XCircle size={16} />被退回：{content.rejectReason}　修改後請再按「送審」。</div>
          )}
          {aiUsable && empty && !reviewing && (
            <div className="ed-ai-start" role="region" aria-label="用 AI 開始">
              <div className="ed-ai-start-card">
                <span className="ed-ai-start-ic" aria-hidden="true"><Sparkles size={22} /></span>
                <h2>用 AI 開始這{isTpl ? '個模板' : kind === 'post' ? '篇文章' : '一頁'}</h2>
                <p>說一句想要的內容，AI 會排好版面放進畫布，套用前會列出改了什麼，也能一鍵復原。也可以從左側拖曳元件自己排。</p>
                <div className="ed-ai-start-eg">
                  {(part === 'header' ? ['做一個有 Logo、主選單和「聯絡我們」按鈕的頁首', '做一個置中的 Logo 頁首，選單放在下方']
                    : part === 'footer' ? ['做一個三欄頁尾：聯絡資訊、快速連結、社群', '做一個簡單的頁尾：版權與隱私權連結']
                    : kind === 'post' ? ['寫一篇 300 字的活動回顧，分成三個小標題', '寫一篇新品上市公告，最後放報名按鈕']
                    : ['做一個活動介紹頁：主視覺、三個亮點、報名按鈕', '做一個常見問題頁，列出 6 題問答', '做一個聯絡我們頁：地址、電話、營業時間']).map((t) => (
                    <button key={t} type="button" onClick={() => startWithAi(t)}>{t}</button>
                  ))}
                </div>
                <button type="button" className="ed-ai-start-go" onClick={() => startWithAi('')}><Sparkles size={16} />自己輸入需求</button>
              </div>
            </div>
          )}
          <div ref={host} style={{ height: '100%', paddingTop: reviewing || content?.review.status === 'pending' || content?.status === 'rejected' ? 44 : 0 }} />
        </div>
        <aside className="ed-side right" aria-label="設定">
          <div className="ed-tabs" role="tablist">
            {([['doc', isTpl ? '模板' : kind === 'page' ? '頁面' : '文章'], ['style', '樣式'], ['traits', '設定'], ['motion', '動畫']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={rightTab === k} onClick={() => setRightTab(k)}>{l}</button>)}
          </div>
          <div className="ed-pane" hidden={rightTab !== 'style'}>{ed && cfg && <StylePanel ed={ed} theme={cfg.theme} canSite={can('setting.style')} globalCss={globalCss} setGlobalCss={(c) => { setGlobalCss(c); setDirty(true) }} />}</div>
          <div className="ed-pane" hidden={rightTab !== 'traits'}>{!ed?.getSelected() && <div className="ed-empty">點選畫布上的元件，這裡會出現它的設定，例如連結網址、要顯示哪一組橫幅。</div>}<div ref={traitsEl} /></div>
          <div className="ed-pane" hidden={rightTab !== 'motion'}>{ed && cfg && <MotionPanel ed={ed} theme={cfg.theme} />}</div>
          <div className="ed-pane" hidden={rightTab !== 'doc'}>
            {doc && <DocPanel kind={isTpl ? 'template' : kind} part={part} doc={doc} set={setDocDirty} content={content} tpl={tpl} cats={cats} tags={tags} canPublish={!!content?.can.publish} siteBase={cfg && !cfg.site.isMain ? `/t/${cfg.site.code}` : ''}
              pickFeatured={() => setPicker({ accept: 'image', done: (m) => setDocDirty({ featuredMediaId: m.id, featuredSrc: m.src }) })}
              saveAsTemplate={can(kind === 'page' ? 'page.template' : 'post.template') && !isTpl ? async () => {
                const name = window.prompt('模板名稱', `${doc.title} 模板`)?.trim(); if (!name) return
                if (dirty && !(await save({ silent: true }))) return
                try { const r = await api.post<{ message: string }>('/panel/templates', { type: kind, name, fromContentId: Number(id) }); ui.ok(r.message) } catch (e) { ui.fail(e) }
              } : undefined} />}
          </div>
        </aside>
        {aiOpen && ed && ai && <AiPanel ed={ed} catalog={ai} kind={kind} part={part} savedAt={savedAt} canUpload={can('media.upload')} doc={doc} setDoc={setDocDirty} markDirty={() => setDirty(true)} onUsage={(u) => setAi((x) => (x ? { ...x, usage: u } : x))} onClose={() => setAiOpen(false)} prefill={aiPrefill} />}
      </div>

      {picker && <MediaPicker accept={picker.accept} title={picker.accept === 'image' ? '選擇圖片' : '選擇檔案'} onPick={picker.done} onClose={() => setPicker(null)} />}
      {htmlEdit && <HtmlDialog value={htmlEdit.value} onClose={() => setHtmlEdit(null)} onSave={(h) => { htmlEdit.done(h); setHtmlEdit(null) }} />}
      {publish && <PublishDialog mode={publish.mode} checks={publish.checks} kind={kind} doc={doc!} navUsage={content?.navUsage ?? []} onClose={() => setPublish(null)} onConfirm={doPublish} />}
      {reject && <RejectDialog id={Number(id)} onClose={() => setReject(false)} onDone={async () => { setReject(false); await refresh(); nav('/panel/posts?status=pending') }} />}
      {compare && content?.live && cfg && (
        <Modal onClose={() => setCompare(false)} size="xl" labelledBy="cmp-t">
          <DialogHead id="cmp-t" title="比對線上版與修改稿" desc="左邊是目前網站上的版本，右邊是送審的修改稿。" onClose={() => setCompare(false)} />
          <div className="compare">
            <div><div className="cap">線上版：{content.live.title}</div><RenderFrame title="線上版" html={content.live.body.html} css={content.live.body.css} theme={cfg.theme} site={cfg.site.code} height={520} /></div>
            <div><div className="cap">修改稿：{content.working.title}</div><RenderFrame title="修改稿" html={content.working.body.html} css={content.working.body.css} theme={cfg.theme} site={cfg.site.code} height={520} /></div>
          </div>
          <div className="dialog-f"><Button onClick={() => setCompare(false)}>關閉</Button><Link className="btn" to={revUrl}>看文字差異</Link></div>
        </Modal>
      )}
      {me && null}
    </div>
  )
}

function HtmlDialog({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (h: string) => void }) {
  const [v, setV] = useState(value)
  return (
    <Modal onClose={onClose} size="lg" labelledBy="hd-t">
      <DialogHead id="hd-t" title="編輯自訂 HTML" desc="script、事件屬性（onclick 等）與 javascript: 網址會在儲存時自動移除。" onClose={onClose} />
      <div className="dialog-b"><label className="sr-only" htmlFor="hd-v">HTML</label><textarea id="hd-v" className="textarea code-editor" style={{ minHeight: 320 }} value={v} onChange={(e) => setV(e.target.value)} spellCheck={false} /></div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={() => onSave(v)}>套用</Button></div>
    </Modal>
  )
}

/** 發布前檢查清單：有錯誤不能發布，警告可以略過 */
function PublishDialog({ mode, checks, kind, doc, navUsage, onClose, onConfirm }: { mode: 'publish' | 'submit'; checks: Chk[]; kind: Kind; doc: DocState; navUsage: string[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const errors = checks.filter((c) => c.level === 'error')
  const L = kind === 'page' ? '頁面' : '文章'
  const target = doc.visibility === 'draft' ? 'publish' : doc.visibility
  return (
    <Modal onClose={onClose} labelledBy="pd-t">
      <DialogHead id="pd-t" title={mode === 'submit' ? `送審這篇${L}` : doc.visibility === 'draft' ? `發布這個${L}` : `更新${L}`} desc={mode === 'submit' ? '管理者審核通過後才會出現在網站上。送審後再修改內容會自動撤回送審。' : `發布後訪客就看得到。${target === 'private' ? '（私密：只有登入後台的人看得到）' : target === 'password' ? '（需要輸入密碼才能看）' : ''}`} onClose={onClose} />
      <div className="dialog-b stack" style={{ gap: 10 }}>
        <div className="section-title" style={{ margin: 0 }}>發布前檢查</div>
        {checks.length === 0 && <div className="notice ok"><CheckCircle2 />沒有發現問題。</div>}
        {checks.map((c, i) => (
          <div key={i} className={`notice ${c.level === 'error' ? 'danger' : c.level === 'warn' ? 'warn' : ''}`}>{c.level === 'error' ? <XCircle /> : c.level === 'warn' ? <AlertTriangle /> : <Info />}{c.text}</div>
        ))}
        {doc.publishedAt && new Date(doc.publishedAt) > new Date() && <div className="notice"><Info />排程在 {new Date(doc.publishedAt).toLocaleString('zh-TW', { hour12: false })} 自動上線。</div>}
        {navUsage.length > 0 && <div className="help">導覽列「{navUsage.join('」、「')}」有連到這{L}。</div>}
      </div>
      <div className="dialog-f">
        <Button onClick={onClose}>回去修改</Button>
        <Button variant="primary" disabled={errors.length > 0} title={errors.length ? '請先修正紅色的問題' : undefined} onClick={onConfirm}>{errors.length ? `還有 ${errors.length} 個問題要修正` : mode === 'submit' ? '確定送審' : doc.visibility === 'draft' ? '確定發布' : '確定更新'}</Button>
      </div>
    </Modal>
  )
}

function RejectDialog({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const go = async () => {
    if (!reason.trim()) { setErr('請寫下退回原因，作者才知道要改哪裡'); return }
    try { const r = await api.post<{ message: string }>(`/panel/contents/${id}/reject`, { reason }); ui.ok(r.message); onDone() } catch (e) { ui.fail(e) }
  }
  return (
    <Modal onClose={onClose} labelledBy="rj-t">
      <DialogHead id="rj-t" title="退回文章" desc="作者會在文章列表與編輯器上方看到退回原因，修改後可以再送審。" onClose={onClose} />
      <div className="dialog-b"><Field label="退回原因" required htmlFor="rj-r" error={err}><textarea id="rj-r" className="textarea" autoFocus value={reason} onChange={(e) => { setReason(e.target.value); setErr('') }} placeholder="例如：請補上活動日期與報名方式" maxLength={300} aria-invalid={!!err || undefined} /></Field></div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="danger" onClick={go}>退回</Button></div>
    </Modal>
  )
}

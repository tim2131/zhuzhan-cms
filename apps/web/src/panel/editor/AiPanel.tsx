// 編輯器的 AI 助手：描述需求 → AI 用築站的元件排版 → 套用到畫布（可以一鍵復原）
// - 作用範圍：整頁（AI 可以指定「第幾區」），或畫布上選取的元件
// - 附件：圖片先縮小成 JPEG 存進媒體庫（AI 可以把它放進頁面；捨棄或復原時一併刪除），文字檔直接附上
// - 生成期間手動改了畫布：回來時先問要不要套用；整頁取代或刪除元件：套用後問要保留還是復原
// - 只套用了一部分就失敗：整批還原；只能復原最近一次 AI 修改；離開編輯器時取消進行中的生成
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import type { Component, Editor as GE, ProjectData } from 'grapesjs'
import { Check, ChevronsRight, FileText, Image as ImageIcon, Paperclip, RotateCcw, Send, Sparkles, Square, X } from 'lucide-react'
import { api, ApiError, getCsrf } from '../../lib/api'
import { siteHeader } from '../../lib/site'
import type { AiAction, AiCatalog, AiReply, AiUsage } from '../../lib/types'
import { uploadFile } from '../shared/MediaPicker'
import { exportBody } from './gjs'
import type { DocState } from './DocPanel'

type Att = { id: string; type: 'media'; name: string; mediaId: number; thumb: string } | { id: string; type: 'text'; name: string; text: string }
type Turn = { id: string; role: 'assistant'; text: string; summary: string[]; state: 'applied' | 'review' | 'kept' | 'undone' | 'none' | 'discarded'; snapshot: ProjectData | null; docBefore: Partial<DocState> | null; afterCount: number; model: string; dropped: number; media: number[]; savedAt: string | null; risky: string }
type Msg = { id: string; role: 'user'; text: string; atts: { type: 'media' | 'text'; name: string; thumb?: string }[]; scope: string } | Turn | { id: string; role: 'error'; text: string }

const uid = () => Math.random().toString(36).slice(2, 10)
const PREF = 'zz:ai:pref'
const readPref = (): { provider?: string; model?: string } => { try { return JSON.parse(localStorage.getItem(PREF) ?? '{}') } catch { return {} } }
const savePref = (p: { provider: string; model: string }) => { try { localStorage.setItem(PREF, JSON.stringify(p)) } catch { /* 私密瀏覽等情況：不記也沒關係 */ } }
const textOf = (c: Component) => (c.getEl()?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 50)

/** 圖片縮到長邊 1280px、轉成 JPEG（品質 0.82），太大就再縮一次 */
async function shrinkImage(file: File, maxBytes: number): Promise<{ blob: Blob; thumb: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('讀不到這張圖片')); i.src = url })
    for (const max of [1280, 960, 720]) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s)
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.82))
      if (blob && blob.size <= maxBytes) return { blob, thumb: c.toDataURL('image/jpeg', 0.5) }
    }
    throw new Error('圖片太大，請換一張小一點的')
  } finally { URL.revokeObjectURL(url) }
}

interface Props {
  ed: GE; catalog: AiCatalog; kind: 'page' | 'post' | 'template'; part?: 'header' | 'footer'; savedAt: string | null; canUpload: boolean
  doc: DocState | null; setDoc: (p: Partial<DocState>) => void; markDirty: () => void; onUsage: (u: AiUsage) => void; onClose: () => void
  /** 從畫布的「用 AI 開始」帶入需求（n 每次不同，才會重新帶入） */
  prefill?: { text: string; n: number }
}

export default function AiPanel({ ed, catalog, kind, part, savedAt, canUpload, doc, setDoc, markDirty, onUsage, onClose, prefill }: Props) {
  const pref = readPref()
  const firstProvider = catalog.providers.find((p) => p.key === pref.provider) ?? catalog.providers.find((p) => p.key === catalog.default?.provider) ?? catalog.providers[0]
  const [provider, setProvider] = useState(firstProvider?.key ?? '')
  const prov = catalog.providers.find((p) => p.key === provider)
  const [model, setModel] = useState(() => (prov?.models.includes(pref.model ?? '') ? pref.model! : prov?.key === catalog.default?.provider && catalog.default?.model ? catalog.default.model : prov?.models[0] ?? ''))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [atts, setAtts] = useState<Att[]>([])
  const [uploading, setUploading] = useState(0)
  const [busy, setBusy] = useState<{ at: number; ctrl: AbortController; job: string } | null>(null)
  // 排隊與進度（每秒向伺服器查一次）：前面還有幾人、已產生約幾字、目前用哪個模型
  const [prog, setProg] = useState<{ status: string; ahead: number; running: number; chars: number; model: string } | null>(null)
  const [, setTick] = useState(0)
  const [pending, setPending] = useState<null | { r: AiReply; sel: Component | null; target: 'page' | 'selected'; blocks: Component[]; media: number[] }>(null)
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null)
  const [sel, setSel] = useState<Component | null>(() => { const s = ed.getSelected(); return s && s !== ed.getWrapper() ? s : null })
  const [pageMode, setPageMode] = useState(false)
  const [drag, setDrag] = useState(false)
  const [usage, setUsage] = useState<AiUsage>(catalog.usage)
  const changes = useRef(0)
  const busyRef = useRef(busy); busyRef.current = busy
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!prefill) return
    setInput(prefill.text)
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } })
  }, [prefill])
  const fileRef = useRef<HTMLInputElement>(null)
  const L = catalog.limits

  // 畫布有任何修改都記一次：用來判斷「生成期間有沒有手動修改」「復原會不會蓋掉之後的修改」
  useEffect(() => {
    const up = () => { changes.current++ }
    const s = () => { const c = ed.getSelected(); setSel(c && c !== ed.getWrapper() ? c : null); setPageMode(false) }
    ed.on('update', up); ed.on('component:selected', s); ed.on('component:deselected', s)
    return () => { ed.off('update', up); ed.off('component:selected', s); ed.off('component:deselected', s) }
  }, [ed])
  // 離開編輯器（或收合面板）時取消進行中的生成；等待確認的結果視同捨棄
  useEffect(() => () => { busyRef.current?.ctrl.abort() }, [])
  useEffect(() => { inputRef.current?.focus() }, [])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [msgs, busy, pending])
  useEffect(() => { if (!busy) return; const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t) }, [busy])
  useEffect(() => {
    if (!busy) { setProg(null); return }
    let stop = false
    const poll = async () => {
      try {
        const r = await fetch(`/api/panel/ai/jobs/${busy.job}`, { credentials: 'include', headers: { ...siteHeader(), 'x-panel-path': location.pathname } })
        if (r.ok && !stop) setProg(await r.json())
      } catch { /* 查不到進度不影響產生本身 */ }
    }
    const t = setInterval(() => { void poll() }, 1000)
    void poll()
    return () => { stop = true; clearInterval(t) }
  }, [busy])
  useEffect(() => { if (prov && !prov.models.includes(model)) setModel(prov.models[0] ?? '') }, [provider]) // eslint-disable-line react-hooks/exhaustive-deps

  const target: 'page' | 'selected' = sel && !pageMode ? 'selected' : 'page'
  const selName = sel ? String(sel.getName?.() ?? '元件') : ''
  const pushError = (text: string) => setMsgs((m) => [...m, { id: uid(), role: 'error', text }])
  const removeMedia = (ids: number[]) => { if (ids.length) void api.post('/panel/media/delete', { ids }).catch(() => {}) }

  /* ---------------------------------------------------------- 附件 */
  const addFiles = useCallback(async (files: File[]) => {
    let count = atts.length
    for (const f of files) {
      if (count >= L.attachMax) { pushError(`附件最多 ${L.attachMax} 個`); break }
      try {
        if (/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) {
          if (!canUpload) throw new Error('你的帳號沒有上傳媒體的權限，不能附加圖片')
          count++; setUploading((n) => n + 1)
          try {
            const { blob, thumb } = await shrinkImage(f, L.imageMaxBytes)
            const name = `AI 附件 ${(f.name || '貼上的圖片').replace(/\.[^.]+$/, '').slice(0, 40)}.jpg`
            const r = await uploadFile(new File([blob], name, { type: 'image/jpeg' }), { alt: '' })
            setAtts((a) => [...a, { id: uid(), type: 'media', name, mediaId: r.item.id, thumb }])
          } finally { setUploading((n) => n - 1) }
        } else if (f.type.startsWith('text/') || /\.(txt|md|csv|json|html?)$/i.test(f.name)) {
          if (f.size > 2_000_000) throw new Error(`「${f.name}」太大，文字檔請在 2 MB 以內`)
          const text = (await f.text()).slice(0, L.textMaxChars)
          count++; setAtts((a) => [...a, { id: uid(), type: 'text', name: f.name, text }])
        } else throw new Error(`「${f.name}」的格式不支援。可以附 PNG、JPEG、WebP 圖片，或 TXT、MD、CSV 文字檔`)
      } catch (e) { pushError(e instanceof Error ? e.message : '讀取附件失敗') }
    }
  }, [atts.length, L, canUpload]) // eslint-disable-line react-hooks/exhaustive-deps
  const dropAtt = (a: Att) => { setAtts((x) => x.filter((y) => y.id !== a.id)); if (a.type === 'media') removeMedia([a.mediaId]) }
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void addFiles(files) } }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void addFiles([...e.dataTransfer.files]) }

  /** 等待「保留或復原」的那一輪：送出新需求就當作保留 */
  const keepReviewing = () => setMsgs((list) => list.map((x) => (x.role === 'assistant' && x.state === 'review' ? { ...x, state: 'kept' } : x)))

  /* ---------------------------------------------------------- 送出 */
  const send = async () => {
    const prompt = input.trim()
    if (!prompt || busy || uploading) return
    if (!provider || !model) { pushError('請先選擇 AI 供應商與模型'); return }
    savePref({ provider, model })
    keepReviewing()
    if (pending) { removeMedia(pending.media); setPending(null) }
    const t = target, s = sel
    const blocks = ed.getWrapper()!.components().models.slice()
    const scope = t === 'selected' ? `針對：${selName}` : '針對：整頁'
    const history = msgs.filter((m): m is Extract<Msg, { role: 'user' | 'assistant' }> => m.role === 'user' || m.role === 'assistant').slice(-4).map((m) => ({ role: m.role, text: m.text }))
    setMsgs((m) => [...m, { id: uid(), role: 'user', text: prompt, atts: atts.map((a) => ({ type: a.type, name: a.name, thumb: a.type === 'media' ? a.thumb : undefined })), scope }])
    setInput(''); const sentAtts = atts; setAtts([])
    const media = sentAtts.flatMap((a) => (a.type === 'media' ? [a.mediaId] : []))
    const ctrl = new AbortController()
    const job = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
    setBusy({ at: Date.now(), ctrl, job })
    const startCount = changes.current
    try {
      const body = {
        jobId: job, provider, model, prompt, kind: part ?? kind, title: doc?.title ?? '', target: t,
        pageHtml: exportBody(ed).html, selectedHtml: t === 'selected' && s ? s.toHTML() : '',
        outline: blocks.map((c) => `${c.getName()}：${textOf(c) || '（沒有文字）'}`),
        attachments: sentAtts.map((a) => (a.type === 'media' ? { type: 'media', mediaId: a.mediaId } : { type: 'text', name: a.name, text: a.text })), history,
      }
      // 不經過「伺服器喚醒」的自動重試：AI 本來就要等一陣子，也不能重送（會重複扣次數）
      const r = await fetch('/api/panel/ai/assist', { method: 'POST', credentials: 'include', signal: ctrl.signal, headers: { ...siteHeader(), 'content-type': 'application/json', 'x-csrf-token': getCsrf(), 'x-panel-path': location.pathname }, body: JSON.stringify(body) })
      const text = await r.text()
      let data: unknown = null
      try { data = text ? JSON.parse(text) : null } catch { data = null }
      if (!r.ok) {
        const e = (data as { error?: { message?: string; code?: string; details?: { model?: string; upstream?: number; reason?: string } } } | null)?.error
        // 供應商給的原因（例如模型忙碌）附在後面，方便判斷要不要換模型
        const d = e?.details && typeof e.details === 'object' && 'model' in e.details ? e.details : null
        const why = d ? `（${[d.model, d.upstream, d.reason].filter(Boolean).join(' ')}）` : ''
        throw new ApiError(r.status, (e?.message ?? (r.status === 503 || r.status === 504 ? 'AI 服務或伺服器暫時沒有回應，請稍後再試' : '連線發生問題，請稍後再試')) + why, e?.code)
      }
      const res = data as AiReply
      setUsage(res.usage); onUsage(res.usage)
      if (!res.actions.length) { setMsgs((m) => [...m, turn(res, 'none', null, null, 0, media)]); return }
      if (changes.current !== startCount) { setPending({ r: res, sel: s, target: t, blocks, media }); return }
      apply(res, s, t, blocks, media)
    } catch (e) {
      removeMedia(media)
      if ((e as Error)?.name === 'AbortError') pushError('已取消。這次不會套用任何修改。')
      else pushError(e instanceof Error ? e.message : '發生錯誤，請稍後再試')
    } finally { setBusy(null) }
  }

  const turn = (res: AiReply, state: Turn['state'], snapshot: ProjectData | null, docBefore: Partial<DocState> | null, afterCount: number, media: number[], risky = ''): Turn =>
    ({ id: uid(), role: 'assistant', text: res.reply, summary: res.summary, state, snapshot, docBefore, afterCount, model: res.model, dropped: res.dropped, media, savedAt, risky })

  /** 套用 AI 的動作（全部成功才算數，任何一個失敗就整批還原）：先存一份目前的畫布，之後可以「復原這次」 */
  const apply = (res: AiReply, s: Component | null, t: 'page' | 'selected', blocks: Component[], media: number[]) => {
    const snapshot = ed.getProjectData()
    const docBefore: Partial<DocState> = { title: doc?.title, seo: doc?.seo, excerpt: doc?.excerpt }
    const wrap = ed.getWrapper()!
    const alive = (c: Component | null | undefined): c is Component => !!c && !!c.parent()
    const resolve = (tg: string): Component | null => tg === 'selected' ? (t === 'selected' && alive(s) ? s : null) : tg.startsWith('block:') ? (alive(blocks[Number(tg.slice(6)) - 1]) ? blocks[Number(tg.slice(6)) - 1] : null) : null
    let first: Component | null = null
    const add = (arr: Component[]) => { if (!first && arr[0]) first = arr[0] }
    const docPatch: Partial<DocState> = {}
    let removed = 0, replacedPage = false
    try {
      for (const a of res.actions as AiAction[]) {
        if (a.type === 'replace_page') { wrap.components(a.html); replacedPage = true; add(wrap.components().models) }
        else if (a.type === 'insert') {
          const c = a.target === 'page' ? null : resolve(a.target)
          if (c) add(c.parent()!.append(a.html, { at: c.index() + (a.position === 'before' ? 0 : 1) }))
          else if (a.target === 'page') add(wrap.append(a.html, a.position === 'start' ? { at: 0 } : {}))
          else throw new Error('找不到要加入的位置')
        } else if (a.type === 'replace') {
          const c = resolve(a.target); if (!c) throw new Error('找不到要取代的元件')
          add(c.parent()!.append(a.html, { at: c.index() })); c.remove()
        } else if (a.type === 'remove') {
          const c = resolve(a.target); if (!c) throw new Error('找不到要刪除的元件')
          c.remove(); removed++
        } else if (a.type === 'set_doc') {
          if (a.title) docPatch.title = a.title
          if (a.excerpt && kind === 'post') docPatch.excerpt = a.excerpt
          if (a.seoDescription && doc?.seo) docPatch.seo = { ...doc.seo, description: a.seoDescription }
        }
      }
    } catch (e) {
      ed.loadProjectData(snapshot); removeMedia(media)
      pushError(`AI 的修改無法套用，已還原：${e instanceof Error ? e.message : '未知錯誤'}`)
      return
    }
    if (Object.keys(docPatch).length) setDoc(docPatch)
    markDirty()
    // 選取第一個改動的元件讓使用者看到位置；原本針對整頁的話維持「整頁」，下一句需求不會只改到這個元件
    if (first) { ed.select(first); (first as Component).getEl()?.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (t === 'page') setPageMode(true) }
    const risky = replacedPage ? '這次取代了整頁內容' : removed ? `這次刪除了 ${removed} 個元件` : ''
    // 套用本身也會觸發 update：等事件跑完再記下「套用後」的計數
    setTimeout(() => setMsgs((m) => [...m, turn(res, risky ? 'review' : 'applied', snapshot, docBefore, changes.current, media, risky)]), 0)
  }

  const lastApplied = [...msgs].reverse().find((m): m is Turn => m.role === 'assistant' && !!m.snapshot && (m.state === 'applied' || m.state === 'review' || m.state === 'kept'))
  const undo = (id: string, force = false) => {
    const m = msgs.find((x) => x.id === id)
    if (!m || m.role !== 'assistant' || !m.snapshot || m.state === 'undone') return
    if (lastApplied?.id !== id) { pushError('只能復原最近一次 AI 修改；更早的修改請用編輯器上方的「復原」或修訂版本'); return }
    if (!force && changes.current !== m.afterCount) { setConfirmUndo(id); return }
    ed.loadProjectData(m.snapshot)
    if (m.docBefore) setDoc(Object.fromEntries(Object.entries(m.docBefore).filter(([, v]) => v !== undefined)) as Partial<DocState>)
    // 這一輪存進媒體庫的附件：復原前還沒存檔過，就一併刪除
    if (savedAt === m.savedAt) removeMedia(m.media)
    markDirty(); setConfirmUndo(null)
    setMsgs((list) => list.map((x) => (x.id === id && x.role === 'assistant' ? { ...x, state: 'undone' } : x)))
  }
  const keep = (id: string) => setMsgs((list) => list.map((x) => (x.id === id && x.role === 'assistant' ? { ...x, state: 'kept' } : x)))

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && busy) { e.preventDefault(); busy.ctrl.abort() } }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [busy])

  const left = Math.max(0, Math.min(usage.perHour - usage.hour, usage.perDay - usage.day))
  const elapsed = busy ? Math.round((Date.now() - busy.at) / 1000) : 0
  const examples = target === 'selected'
    ? ['把這一區改寫得更吸引人', '改成三欄並排', '在下面加一個常見問題']
    : kind === 'post' ? ['幫我寫一篇春季講座的活動公告，含時間、地點、報名方式', '整理成重點條列，再補一段結語', '幫這篇寫 SEO 描述']
      : ['做一個春季講座的活動頁：主視覺、亮點、時程、常見問題、報名按鈕', '把第 2 區改成三欄並排', '在最後加上聯絡資訊與地圖']

  return (
    <aside className={`ed-ai${drag ? ' is-drag' : ''}`} aria-label="AI 助手" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
      <header className="ed-ai-h">
        <Sparkles size={16} /><b>AI 助手</b>
        <span className="ed-ai-left" title={`這小時還能用 ${Math.max(0, usage.perHour - usage.hour)} 次、今天還能用 ${Math.max(0, usage.perDay - usage.day)} 次`}>剩 {left} 次</span>
        <button type="button" className="ed-ai-x" onClick={onClose} aria-label="收合 AI 助手" title="收合 AI 助手"><ChevronsRight size={18} /></button>
      </header>
      <div className="ed-ai-list" ref={listRef} aria-live="polite">
        {msgs.length === 0 && (
          <div className="ed-ai-intro">
            <p>描述你想要的內容，AI 會用築站的元件排版，套用後每一塊都能再拖拉修改。可以說「第 2 區」指定頁面上的某一區。</p>
            <div className="ed-ai-eg">{examples.map((t) => <button key={t} type="button" onClick={() => { setInput(t); inputRef.current?.focus() }}>{t}</button>)}</div>
            <p className="ed-ai-note">使用免費的 AI 服務：輸入的內容可能會被供應商用來改進服務，請勿輸入個資。AI 可能出錯，套用後請檢查內容。</p>
          </div>
        )}
        {msgs.map((m) => m.role === 'user' ? (
          <div key={m.id} className="ed-ai-msg is-user">
            <div className="ed-ai-scope">{m.scope}</div>
            {m.atts.length > 0 && <div className="ed-ai-atts">{m.atts.map((a, i) => a.thumb ? <img key={i} src={a.thumb} alt={a.name} /> : <span key={i} className="ed-ai-file"><FileText size={13} />{a.name}</span>)}</div>}
            <div className="ed-ai-text">{m.text}</div>
          </div>
        ) : m.role === 'error' ? (
          <div key={m.id} className="ed-ai-msg is-error" role="alert">{m.text}</div>
        ) : (
          <div key={m.id} className="ed-ai-msg is-ai">
            <div className="ed-ai-text">{m.text}</div>
            {m.summary.length > 0 && <ul className="ed-ai-sum">{m.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>}
            {m.dropped > 0 && <div className="ed-ai-meta">有 {m.dropped} 個不符合規則的動作已略過。</div>}
            {m.state === 'review' && confirmUndo !== m.id && (
              <div className="ed-ai-confirm is-review"><span>{m.risky}，看過畫面後要保留嗎？</span>
                <button type="button" onClick={() => keep(m.id)}><Check size={13} />保留</button>
                <button type="button" onClick={() => undo(m.id)}><RotateCcw size={13} />復原</button>
              </div>
            )}
            {(m.state === 'applied' || m.state === 'kept') && confirmUndo !== m.id && lastApplied?.id === m.id && <button type="button" className="ed-ai-undo" onClick={() => undo(m.id)}><RotateCcw size={13} />復原這次</button>}
            {confirmUndo === m.id && (
              <div className="ed-ai-confirm"><span>之後又有修改，會連同之後的手動修改一起復原。</span><button type="button" onClick={() => undo(m.id, true)}>確定復原</button><button type="button" onClick={() => setConfirmUndo(null)}>取消</button></div>
            )}
            {m.state === 'undone' && <div className="ed-ai-meta">已復原</div>}
            {m.state === 'kept' && <div className="ed-ai-meta">已保留</div>}
            <div className="ed-ai-meta">{m.model}</div>
          </div>
        ))}
        {pending && (
          <div className="ed-ai-msg is-ai">
            <div className="ed-ai-text">{pending.r.reply}</div>
            <div className="ed-ai-confirm"><span>生成期間頁面有修改，仍要套用？</span>
              <button type="button" onClick={() => { const p = pending; setPending(null); apply(p.r, p.sel, p.target, p.blocks, p.media) }}>套用</button>
              <button type="button" onClick={() => { removeMedia(pending.media); setPending(null); setMsgs((m) => [...m, { id: uid(), role: 'error', text: '已捨棄這次的結果。' }]) }}>捨棄</button>
            </div>
          </div>
        )}
        {busy && (
          <div className="ed-ai-msg is-thinking" role="status" aria-live="polite">
            <span className="ed-ai-dots" aria-hidden><i /><i /><i /></span>
            <span>
              {prog?.status === 'queued'
                ? <>排隊中，前面還有 {prog.ahead + Math.max(1, prog.running)} 人</>
                : <>AI 生成中…{prog && prog.chars > 0 ? ` 已產生約 ${prog.chars.toLocaleString()} 字` : ''}</>}
              <span className="ed-ai-wait">已等待 {elapsed} 秒{prog?.model && prog.status !== 'queued' ? `・${prog.model}` : ''}</span>
            </span>
          </div>
        )}
      </div>
      <div className="ed-ai-foot">
        <div className="ed-ai-target">
          <span>{target === 'selected' ? <>針對：選取的「<b>{selName}</b>」</> : '針對：整頁'}</span>
          {target === 'selected' && <button type="button" aria-label="改為針對整頁" title="改為針對整頁" onClick={() => setPageMode(true)}><X size={13} /></button>}
          {target === 'page' && sel && <button type="button" className="txt" onClick={() => setPageMode(false)}>改成選取的元件</button>}
        </div>
        {(atts.length > 0 || uploading > 0) && (
          <div className="ed-ai-atts is-draft">
            {atts.map((a) => (
              <span key={a.id} className="ed-ai-chip">
                {a.type === 'media' ? <img src={a.thumb} alt="" /> : <FileText size={13} />}<span>{a.name}</span>
                <button type="button" aria-label={`移除附件「${a.name}」`} onClick={() => dropAtt(a)}><X size={12} /></button>
              </span>
            ))}
            {uploading > 0 && <span className="ed-ai-chip is-busy">上傳中…</span>}
          </div>
        )}
        <label className="sr-only" htmlFor="ed-ai-in">輸入需求</label>
        <textarea id="ed-ai-in" ref={inputRef} className="ed-ai-in" rows={3} value={input} maxLength={L.promptMax} disabled={!!busy}
          placeholder="輸入需求，可貼上或拖曳圖片與文字檔，Enter 送出，Shift+Enter 換行" onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} onPaste={onPaste} />
        <div className="ed-ai-bar">
          <button type="button" className="ed-ai-icon" onClick={() => fileRef.current?.click()} disabled={!!busy || atts.length >= L.attachMax} aria-label="附加圖片或文字檔" title="附加圖片或文字檔（圖片會存進媒體庫）"><Paperclip size={16} /></button>
          <input ref={fileRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,.txt,.md,.csv,text/plain,text/markdown,text/csv" onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
          <label className="sr-only" htmlFor="ed-ai-p">AI 供應商</label>
          <select id="ed-ai-p" className="ed-ai-sel" value={provider} onChange={(e) => setProvider(e.target.value)} disabled={!!busy}>{catalog.providers.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
          <label className="sr-only" htmlFor="ed-ai-m">AI 模型</label>
          <select id="ed-ai-m" className="ed-ai-sel" value={model} onChange={(e) => setModel(e.target.value)} disabled={!!busy}>{prov?.models.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          {busy
            ? <button type="button" className="ed-ai-send is-stop" onClick={() => busy.ctrl.abort()} aria-label="取消生成（Esc）" title="取消生成（Esc）"><Square size={14} /></button>
            : <button type="button" className="ed-ai-send" onClick={() => void send()} disabled={!input.trim() || left === 0 || uploading > 0} aria-label="送出" title={left === 0 ? '這段時間的次數用完了' : '送出（Enter）'}><Send size={15} /></button>}
        </div>
        {atts.some((a) => a.type === 'media') && !prov?.vision && <div className="ed-ai-meta warn"><ImageIcon size={12} />這個供應商看不到圖片內容，但仍可以把圖片放進頁面。</div>}
        {busy && <div className="ed-ai-meta">按 Esc 取消</div>}
      </div>
    </aside>
  )
}

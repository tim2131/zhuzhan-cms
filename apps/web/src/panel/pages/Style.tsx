// 全站樣式：風格預設一鍵套用 → 表單微調（顏色、字型、按鈕、圓角、動畫）→ 右邊即時預覽；進階 CSS 有版本可以比對與還原
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertTriangle, Code2, CreditCard, Heading, History, Layers, MousePointerClick, Palette, X as XIcon, PanelTop, RotateCcw, Search, Sparkles, Type, Wand2 } from 'lucide-react'
import { addSnippet, B, contrast, hasSnippet, MOTION_PRESETS, removeSnippet, SNIPPET_GROUPS, SNIPPETS, THEME_PRESETS, X, type SnippetGroup, type ThemeSettings } from '@zz/shared'
import { api } from '../../lib/api'
import { useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { Button, DialogHead, Field, fmt, FormErrors, Modal, Seg, Switch, useUI } from '../../ui/ui'
import RenderFrame from '../../site/RenderFrame'
import { diffHtml } from '../shared/diff'
import { useCrumbs } from '../Layout'

const COLOR_LABEL: Record<keyof ThemeSettings['colors'], string> = { primary: '主色（按鈕、連結）', secondary: '輔助色', accent: '強調色', text: '文字', muted: '次要文字', bg: '背景', surface: '淡色區塊', border: '框線' }
// 預覽範例涵蓋片段會影響的元件：大標題、文章卡片、數據、淡色區塊、圖說、步驟、評語、主色區塊、頁尾
const SAMPLE = [
  X.display('PREVIEW', '大標題長這樣', '一段引言文字，示範內文的字型、大小與行高。'),
  B.section(B.postCards({ count: 3, title: '文章卡片', subtitle: 'POSTS', more: '看更多' })),
  X.stats([['30', '數字'], ['12', '數字'], ['8', '數字']]),
  B.section(B.cols([`<div class="zz-card">${B.heading('卡片標題', '卡片的說明文字。', 3)}${B.link('文字連結 →', '#')}</div>`, `<div class="zz-card">${B.heading('第二張卡片', '圓角、框線與背景都會跟著設定變。', 3)}${B.buttons([B.button('主要按鈕', '#'), B.button('次要', '#', 'outline')])}</div>`, `<div class="zz-card">${B.heading('第三張', '片段可以讓卡片換造型。', 3)}</div>`]), { tone: 'soft' }),
  B.section(B.cols([B.figure('/seed/news-1.jpg', '示範圖片', '圖片說明文字'), X.steps('步驟', [['01', '第一步', '說明'], ['02', '第二步', '說明']])], '2')),
  X.quotes([['評語區塊的文字。', '王小姐', '使用者']]),
  X.cta('主色區塊', '行動呼籲的說明文字。', '按鈕'),
].join('')
const SAMPLE_FOOTER = `<footer class="zz-footer"><div class="zz-container">${B.cols([`<h3>網站名稱</h3><p>地址與電話</p>`, `<h3>連結</h3><p><a href="#">頁尾連結</a></p>`, `<h3>資訊</h3><p><a href="#">隱私權政策</a></p>`])}<p class="zz-copy">© 版權宣告</p></div></footer>`

const GROUP_ICON: Record<SnippetGroup, typeof Heading> = { 標題: Heading, 卡片: CreditCard, 背景與分隔: Layers, 文字: Type, 按鈕與圖片: MousePointerClick, 選單與頁尾: PanelTop }
// 常用 class 速查：點一下就在 CSS 最後加上空的規則
const CLASSES: [string, string][] = [
  ['.zz-site', '整個網站（背景、字型）'], ['.zz-nav', '選單列'], ['.zz-brand', '選單上的網站名稱'], ['.zz-hero', '全幅主視覺'], ['.zz-hero-split', '左右分欄主視覺'],
  ['.zz-display', '大標題'], ['.zz-eyebrow', '大標題上方的小標'], ['.zz-heading h2', '區塊標題'], ['.zz-section', '每一個區塊'], ['.zz-tone-soft', '淡色區塊'], ['.zz-tone-brand', '主色區塊'],
  ['.zz-card', '卡片'], ['.zz-post', '文章卡片'], ['.zz-post-title', '文章卡片標題'], ['.zz-stat strong', '數據的數字'], ['.zz-btn', '所有按鈕'], ['.zz-btn-primary', '主要按鈕'],
  ['.zz-figure figcaption', '圖片說明'], ['.zz-say', '評語框'], ['.zz-product', '商品卡片'], ['.zz-marquee', '跑馬燈'], ['.zz-footer', '頁尾'],
]

export default function StylePage() {
  useCrumbs([{ label: '全站樣式' }])
  const { me, refresh } = useSession()
  const ui = useUI()
  const { data, reload } = useLoad(() => api.get<{ theme: ThemeSettings; defaults: ThemeSettings; fonts: string[]; history: { index: number; at: string; by: string; length: number }[] }>('/panel/settings/style'), [])
  const [t, setT] = useState<ThemeSettings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [hist, setHist] = useState<number | null>(null)
  const [params, setParams] = useSearchParams()
  const mode = params.get('tab') === 'css' ? 'css' : 'basic'
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useEffect(() => { if (data) { setT(data.theme); setDirty(false) } }, [data])
  const [frameKey, setFrameKey] = useState(0)
  useEffect(() => { const id = setTimeout(() => setFrameKey((k) => k + 1), 250); return () => clearTimeout(id) }, [t])
  const preview = useMemo(() => t, [frameKey]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!t || !data) return null
  const set = (p: Partial<ThemeSettings>) => { setT({ ...t, ...p }); setDirty(true) }
  const applyPreset = async (key: string) => {
    const p = THEME_PRESETS.find((x) => x.key === key)!
    if (dirty && !(await ui.confirm({ title: `套用「${p.name}」？`, body: '目前還沒儲存的調整會被這組風格取代。進階 CSS 不會變動。', confirm: '套用', tone: 'warn' }))) return
    setT({ ...t, ...p.theme, colors: { ...t.colors, ...p.theme.colors }, font: { ...t.font, ...p.theme.font }, heading: { ...t.heading, ...p.theme.heading }, button: { ...t.button, ...p.theme.button } } as ThemeSettings); setDirty(true)
  }
  const save = async () => {
    clear()
    try { const r = await api.put<{ message: string; removed: string | null }>('/panel/settings/style', t); ui.ok(r.message, r.removed ? [r.removed] : undefined); await reload(); await refresh() } catch (e) { take(e); ui.fail(e) }
  }
  const textContrast = contrast(t.colors.text, t.colors.bg), btnContrast = contrast(t.colors.primary, t.colors.bg)
  return (
    <>
      <div className="page-head">
        <div><h1>全站樣式</h1><p className="desc">{mode === 'css' ? '讓網站有自己的個性：開關設計片段，或直接寫 CSS。右邊會即時預覽，儲存前網站不會變。' : '整個網站的顏色、字型與按鈕外觀。先選一組風格，再微調。不用寫 CSS，右邊會即時預覽。'}</p></div>
        <div className="actions"><Button disabled={!dirty} onClick={() => { setT(data.theme); setDirty(false) }} icon={<RotateCcw />}>放棄修改</Button><Button variant="primary" disabled={!dirty} onClick={save}>儲存並套用到全站</Button></div>
      </div>
      <FormErrors errors={errors} />
      <div className="style-tabs" role="tablist" aria-label="樣式設定">
        <button type="button" role="tab" aria-selected={mode === 'basic'} onClick={() => setParams({}, { replace: true })}><Palette size={16} /><span><b>基本設定</b><small>風格、顏色、字型、按鈕、動畫</small></span></button>
        <button type="button" role="tab" aria-selected={mode === 'css'} onClick={() => setParams({ tab: 'css' }, { replace: true })}><Wand2 size={16} /><span><b>自訂 CSS <em>{SNIPPETS.filter((x) => hasSnippet(t.css, x.key)).length} 個片段</em></b><small>網站的獨特造型：開關設計片段，或自己寫</small></span></button>
      </div>
      {mode === 'basic' && <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-h"><Sparkles size={18} className="faint" /><h2>風格預設</h2><span className="help">各種網站都有適合的起點</span></div>
        <div className="card-b" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10 }}>
          {THEME_PRESETS.map((p) => (
            <Button plain key={p.key} className="demo-acc" onClick={() => applyPreset(p.key)} aria-label={`套用「${p.name}」`}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', textAlign: 'left' }}>
                <span className="row" style={{ gap: 4 }}>{(['primary', 'text', 'surface', 'accent'] as const).map((c) => <span key={c} style={{ width: 22, height: 22, borderRadius: 6, background: p.theme.colors![c], border: '1px solid var(--line)' }} />)}</span>
                <b style={{ fontFamily: p.theme.font?.heading?.includes('Serif') ? 'serif' : undefined }}>{p.name}</b>
                <span className="help">{p.desc}</span>
              </span>
            </Button>
          ))}
        </div>
      </section>}
      <div className={`style-layout${mode === 'css' ? ' is-css' : ''}`}>
        <div className="stack">
          {mode === 'css' ? <CssStudio css={t.css} onChange={(css) => set({ css })} history={data.history.length} onHistory={() => setHist(0)} /> : <>
          <section className="card"><div className="card-h"><h2>顏色</h2></div><div className="card-b stack" style={{ gap: 10 }}>
            {(Object.keys(COLOR_LABEL) as (keyof ThemeSettings['colors'])[]).map((k) => (
              <div key={k} className="color" style={{ justifyContent: 'space-between' }}>
                <label htmlFor={`c-${k}`} style={{ flex: 1 }}>{COLOR_LABEL[k]}</label>
                <input id={`c-${k}`} type="color" value={t.colors[k]} onChange={(e) => set({ colors: { ...t.colors, [k]: e.target.value } })} />
                <input className="input input-sm mono" style={{ width: 96 }} aria-label={`${COLOR_LABEL[k]}色碼`} value={t.colors[k]} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && set({ colors: { ...t.colors, [k]: e.target.value } })} />
              </div>
            ))}
            {(textContrast < 4.5 || btnContrast < 3) && <div className="notice warn"><AlertTriangle /><span>{textContrast < 4.5 && `文字與背景的對比只有 ${textContrast.toFixed(1)}:1，低於無障礙標準 4.5:1。`}{btnContrast < 3 && `主色與背景的對比只有 ${btnContrast.toFixed(1)}:1，按鈕可能不夠明顯。`}</span></div>}
          </div></section>
          <section className="card"><div className="card-h"><h2>文字</h2></div><div className="card-b stack">
            <div className="grid-2">
              <Field label="內文字型" htmlFor="f-b"><select id="f-b" className="select" value={t.font.body} onChange={(e) => set({ font: { ...t.font, body: e.target.value } })}>{data.fonts.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
              <Field label="標題字型" htmlFor="f-h"><select id="f-h" className="select" value={t.font.heading} onChange={(e) => set({ font: { ...t.font, heading: e.target.value } })}>{data.fonts.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
            </div>
            <Field label="內文大小"><div className="range"><input type="range" min={14} max={20} value={t.font.baseSize} aria-label="內文大小" onChange={(e) => set({ font: { ...t.font, baseSize: +e.target.value } })} /><output>{t.font.baseSize}px</output></div></Field>
            <Field label="行高"><div className="range"><input type="range" min={1.4} max={2.1} step={0.05} value={t.font.lineHeight} aria-label="行高" onChange={(e) => set({ font: { ...t.font, lineHeight: +e.target.value } })} /><output>{t.font.lineHeight}</output></div></Field>
            <Field label="大標題大小"><div className="range"><input type="range" min={1.8} max={4} step={0.1} value={t.heading.h1} aria-label="大標題大小" onChange={(e) => set({ heading: { ...t.heading, h1: +e.target.value } })} /><output>{t.heading.h1}rem</output></div></Field>
            <Field label="標題粗細"><Seg label="標題粗細" value={String(t.heading.weight)} onChange={(v) => set({ heading: { ...t.heading, weight: +v } })} options={[{ value: '500', label: '中等' }, { value: '700', label: '粗' }, { value: '900', label: '特粗' }]} /></Field>
            <Field label="連結底線"><Seg label="連結底線" value={t.link.underline} onChange={(v) => set({ link: { underline: v } })} options={[{ value: 'always', label: '一直顯示' }, { value: 'hover', label: '滑過才顯示' }, { value: 'none', label: '不顯示' }]} /></Field>
          </div></section>
          <section className="card"><div className="card-h"><h2>按鈕與形狀</h2></div><div className="card-b stack">
            <Field label="按鈕圓角"><div className="range"><input type="range" min={0} max={40} value={Math.min(40, t.button.radius)} aria-label="按鈕圓角" onChange={(e) => set({ button: { ...t.button, radius: +e.target.value } })} /><output>{t.button.radius >= 40 ? '膠囊' : `${t.button.radius}px`}</output></div></Field>
            <Field label="卡片與圖片圓角"><div className="range"><input type="range" min={0} max={32} value={t.radius ?? 14} aria-label="卡片與圖片圓角" onChange={(e) => set({ radius: +e.target.value })} /><output>{t.radius ?? 14}px</output></div></Field>
            <Field label="按鈕大小"><div className="range"><input type="range" min={0.4} max={1.2} step={0.05} value={t.button.paddingY} aria-label="按鈕大小" onChange={(e) => set({ button: { ...t.button, paddingY: +e.target.value, paddingX: +(+e.target.value * 2.1).toFixed(2) } })} /><output>{t.button.paddingY}</output></div></Field>
            <Field label="內容最大寬度"><div className="range"><input type="range" min={960} max={1600} step={20} value={t.container} aria-label="內容最大寬度" onChange={(e) => set({ container: +e.target.value })} /><output>{t.container}px</output></div></Field>
          </div></section>
          <section className="card"><div className="card-h"><h2>進場動畫</h2></div><div className="card-b stack">
            <Field label="預設動畫" help="每個元件也可以在編輯器的「動畫」個別設定。訪客開啟「減少動態效果」時一律不播放。"><select className="select" aria-label="預設動畫" value={t.motion.preset} onChange={(e) => set({ motion: { ...t.motion, preset: e.target.value as ThemeSettings['motion']['preset'] } })}>{Object.entries(MOTION_PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {t.motion.preset !== 'none' && <Field label="速度"><Seg label="速度" value={t.motion.speed} onChange={(v) => set({ motion: { ...t.motion, speed: v } })} options={[{ value: 'fast', label: '快' }, { value: 'normal', label: '一般' }, { value: 'slow', label: '慢' }]} /></Field>}
            {t.motion.preset !== 'none' && <Switch checked={t.motion.onScroll} onChange={(v) => set({ motion: { ...t.motion, onScroll: v } })} label="捲動到才播放（關閉則載入時全部播放）" />}
          </div></section>
          </>}
        </div>
        <div className="style-preview card">
          <div className="card-h"><h2>即時預覽</h2><span className="help">{dirty ? '還沒儲存，網站上還是舊的樣式' : '和網站上一樣'}</span></div>
          {me && preview && <RenderFrame key={frameKey} title="樣式預覽" html={SAMPLE} footer={SAMPLE_FOOTER} theme={preview} site={me.site.code} height={720} />}
        </div>
      </div>
      {hist !== null && <CssHistory history={data.history} current={t.css} onClose={() => setHist(null)} onRestore={(css) => { set({ css }); setHist(null); ui.ok('已還原到編輯區，按「儲存」後才會生效') }} />}
    </>
  )
}

/** 自訂 CSS 工作室：設計片段（開關就好）→ 自己寫（片段也在裡面，可以改）→ class 速查 */
function CssStudio({ css, onChange, history, onHistory }: { css: string; onChange: (css: string) => void; history: number; onHistory: () => void }) {
  const [tab, setTab] = useState<'snippets' | 'code' | 'classes'>('snippets')
  const [q, setQ] = useState('')
  const on = SNIPPETS.filter((s) => hasSnippet(css, s.key))
  const lines = css ? css.split('\n').length : 0
  const own = useMemo(() => SNIPPETS.reduce((c, s) => removeSnippet(c, s.key), css).trim(), [css])
  const insert = (sel: string) => { onChange(`${css.trimEnd()}${css.trim() ? '\n\n' : ''}${sel} {\n  \n}\n`); setTab('code') }
  return (
    <section className="card css-studio">
      <div className="card-h"><Wand2 size={18} className="faint" /><h2>自訂 CSS</h2><span className="spacer" />{history > 0 && <Button size="sm" icon={<History />} onClick={onHistory}>版本（{history}）</Button>}</div>
      <div className="card-b stack">
        <div className="css-summary">
          <span><b>{on.length}</b> 個設計片段</span><span><b>{own ? own.split('\n').length : 0}</b> 行本站專屬 CSS</span>
          <span className="help">網站的獨特造型都在這裡。不會寫 CSS 也可以直接開關片段。</span>
        </div>
        <Seg label="自訂 CSS 的方式" value={tab} onChange={setTab} options={[{ value: 'snippets', label: '設計片段', icon: <Sparkles size={14} /> }, { value: 'code', label: '自己寫', title: `目前 ${lines} 行`, icon: <Code2 size={14} /> }, { value: 'classes', label: 'Class 速查', icon: <Search size={14} /> }]} />
        {tab === 'snippets' && (
          <div className="stack" style={{ gap: 14 }}>
            <div className="help">打開就會加到 CSS 裡，右邊預覽馬上看得到。片段都用網站的主題色寫成，換顏色或換風格會跟著變。</div>
            {on.length > 0 && <div className="snip-on" aria-label="已開啟的片段">{on.map((s) => <button key={s.key} type="button" title={`關掉「${s.name}」`} onClick={() => onChange(removeSnippet(css, s.key))}>{s.name}<XIcon size={12} /></button>)}</div>}
            {SNIPPET_GROUPS.map((g) => { const Icon = GROUP_ICON[g]; return (
              <div key={g} className="snip-group">
                <h3><Icon size={15} />{g}</h3>
                {SNIPPETS.filter((s) => s.group === g).map((s) => { const active = hasSnippet(css, s.key); return (
                  <label key={s.key} className={`snip${active ? ' is-on' : ''}`}>
                    <input type="checkbox" role="switch" checked={active} onChange={(e) => onChange(e.target.checked ? addSnippet(css, s.key) : removeSnippet(css, s.key))} />
                    <span className="snip-t"><b>{s.name}</b><span>{s.desc}</span></span>
                  </label>
                ) })}
              </div>
            ) })}
          </div>
        )}
        {tab === 'code' && (
          <div className="stack">
            <div className="help">寫在這裡的樣式排在最後，會蓋過上面的設定。開啟的片段會用「▼ 片段／▲ 片段結束」註解包起來，中間可以改；在編輯器用「全站同類」調的樣式也會出現在這裡。@import、javascript: 等不安全的寫法儲存時會自動移除。</div>
            <textarea className="textarea code-editor" aria-label="自訂 CSS" spellCheck={false} value={css} onChange={(e) => onChange(e.target.value)} placeholder={'.zz-btn { letter-spacing: .05em; }'} />
          </div>
        )}
        {tab === 'classes' && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" placeholder="找元件，例如：卡片、按鈕、頁尾" aria-label="搜尋 class" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="help">點「插入」會在 CSS 最後加一條空的規則，切到「自己寫」繼續填。</div>
            <ul className="class-list">
              {CLASSES.filter(([c, d]) => !q || c.includes(q) || d.includes(q)).map(([c, d]) => (
                <li key={c}><code>{c}</code><span>{d}</span><Button size="sm" onClick={() => insert(c)}>插入</Button></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

function CssHistory({ history, current, onClose, onRestore }: { history: { index: number; at: string; by: string }[]; current: string; onClose: () => void; onRestore: (css: string) => void }) {
  const [i, setI] = useState(0)
  const { data } = useLoad(() => api.get<{ css: string; at: string; by: string }>(`/panel/settings/style/history/${i}`), [i])
  const diff = useMemo(() => (data ? diffHtml(data.css.split('\n').map((l) => `<p>${l.replace(/</g, '&lt;')}</p>`).join(''), current.split('\n').map((l) => `<p>${l.replace(/</g, '&lt;')}</p>`).join('')) : []), [data, current])
  return (
    <Modal onClose={onClose} size="lg" labelledBy="ch-t">
      <DialogHead id="ch-t" title="進階 CSS 的版本" desc="每次儲存前的內容都會留下來（最多 10 版）。選一版看和目前的差異。" onClose={onClose} />
      <div className="dialog-b split-list">
        <ol className="timeline">{history.map((h) => <li key={h.index}><button type="button" aria-current={h.index === i} onClick={() => setI(h.index)}><span className="dot" /><span><span className="t">{fmt(h.at, true)}</span><span className="s" style={{ display: 'block' }}>{h.by}</span></span></button></li>)}</ol>
        <div className="diff mono" style={{ fontSize: 12.5, background: 'var(--surface-2)', borderRadius: 8, maxHeight: 420, overflow: 'auto' }}>
          {diff.length === 0 && <span className="muted">（沒有內容）</span>}
          {diff.map((d, k) => <div key={k}>{d.parts.map((p, j) => (p.t === 'add' ? <ins key={j}>{p.v}</ins> : p.t === 'del' ? <del key={j}>{p.v}</del> : <span key={j}>{p.v}</span>))}</div>)}
        </div>
      </div>
      <div className="dialog-f"><Button onClick={onClose}>關閉</Button><Button variant="primary" disabled={!data} onClick={() => data && onRestore(data.css)}>還原這一版到編輯區</Button></div>
    </Modal>
  )
}

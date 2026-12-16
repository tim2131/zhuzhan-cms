// 視覺化樣式：不用寫 CSS。選範圍（這個元件／這一頁同類／全站同類）、依目前裝置分開設定
import { useEffect, useReducer, useState } from 'react'
import type { Component, Editor } from 'grapesjs'
import { AlignCenter, AlignLeft, AlignRight, Monitor, Play, RotateCcw, Smartphone, Tablet } from 'lucide-react'
import { contrast, MOTION_PRESETS, type ThemeSettings } from '@zz/shared'
import { Seg } from '../../ui/ui'

type Scope = 'self' | 'page' | 'site'
const MEDIA: Record<string, string> = { tablet: '(max-width: 1024px)', mobile: '(max-width: 640px)' }
const DEVICE_LABEL: Record<string, string> = { desktop: '桌機', tablet: '平板（1024px 以下）', mobile: '手機（640px 以下）' }
const num = (v: unknown) => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : null }

/** 全站同類：寫進全站進階 CSS（用註解標記，之後可以再改或移除） */
export function upsertGlobalRule(css: string, selector: string, media: string | null, decls: Record<string, string>) {
  const key = `${selector}${media ? `@${media}` : ''}`
  const mark = `/* zz:${key} */`
  const end = `/* /zz:${key} */`
  const body = Object.entries(decls).filter(([, v]) => v !== '').map(([k, v]) => `${k}:${v}`).join(';')
  const rule = body ? `${mark}\n${media ? `@media ${media}{` : ''}${selector}{${body}}${media ? '}' : ''}\n${end}` : ''
  const re = new RegExp(`${mark.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\n?`)
  return re.test(css) ? css.replace(re, rule ? rule + '\n' : '') : rule ? `${css.trimEnd()}\n${rule}\n` : css
}
export function readGlobalRule(css: string, selector: string, media: string | null): Record<string, string> {
  const key = `${selector}${media ? `@${media}` : ''}`
  const m = css.match(new RegExp(`/\\* zz:${key.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} \\*/[\\s\\S]*?\\{([^{}]*)\\}`))
  if (!m) return {}
  return Object.fromEntries(m[1].split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d.length === 2 && d[0]) as [string, string][])
}

export default function StylePanel({ ed, theme, canSite, globalCss, setGlobalCss }: { ed: Editor; theme: ThemeSettings; canSite: boolean; globalCss: string; setGlobalCss: (css: string) => void }) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  const [scope, setScope] = useState<Scope>('self')
  useEffect(() => {
    const evs = 'component:toggled component:styleUpdate device:select style:target'
    ed.on(evs, force)
    return () => { ed.off(evs, force) }
  }, [ed])
  const c: Component | undefined = ed.getSelected()
  const device = (ed.getDevice() as string) || 'desktop'
  const media = MEDIA[device] ?? null
  if (!c) return <div className="ed-empty">在畫布上點選一個元件，就可以調整它的顏色、文字大小與間距。</div>
  const zzClass = c.getClasses().find((x: string) => /^zz-[a-z-]+$/.test(x) && !/^zz-(tone|row-|btn-|center|reverse)/.test(x)) as string | undefined
  const selector = zzClass ? `.${zzClass}` : null
  const name = String(c.getName())

  const read = (): Record<string, string> => {
    if (scope === 'self') return (ed.StyleManager.getSelected()?.getStyle() ?? {}) as Record<string, string>
    if (!selector) return {}
    if (scope === 'page') return (ed.Css.getRule(selector, media ? { atRuleType: 'media', atRuleParams: media } : {})?.getStyle() ?? {}) as Record<string, string>
    return readGlobalRule(globalCss, selector, media)
  }
  const style = read()
  const apply = (patch: Record<string, string>) => {
    if (scope === 'self') { ed.StyleManager.addStyleTargets(patch, {}); force(); return }
    if (!selector) return
    if (scope === 'page') {
      const opts = media ? { atRuleType: 'media', atRuleParams: media } : {}
      const cur = (ed.Css.getRule(selector, opts)?.getStyle() ?? {}) as Record<string, string>
      const next = { ...cur, ...patch }
      for (const k of Object.keys(next)) if (next[k] === '') delete next[k]
      ed.Css.setRule(selector, next, opts)
      force(); return
    }
    const next = { ...readGlobalRule(globalCss, selector, media), ...patch }
    const css = upsertGlobalRule(globalCss, selector, media, next)
    setGlobalCss(css)
    const g = ed.Canvas.getDocument()?.getElementById('zz-global'); if (g) g.textContent = css
  }
  const reset = () => {
    const keys = ['color', 'font-size', 'font-weight', 'text-align', 'line-height', 'background-color', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right', 'margin-top', 'margin-bottom', 'border-radius', 'border-width', 'border-style', 'border-color', 'max-width', 'box-shadow']
    apply(Object.fromEntries(keys.map((k) => [k, ''])))
  }
  // 主題色可能有重複（例如強調色與主色相同），去掉重複才不會出現兩個一樣的色塊
  const swatches = [...new Set([theme.colors.primary, theme.colors.secondary, theme.colors.accent, theme.colors.text, theme.colors.muted, theme.colors.surface, '#ffffff'].map((c) => c.toLowerCase()))]
  const fg = style.color, bg = style['background-color']
  const lowContrast = fg && bg && /^#[0-9a-f]{6}$/i.test(fg) && /^#[0-9a-f]{6}$/i.test(bg) && contrast(fg, bg) < 4.5

  const Slider = ({ prop, label, min, max, step = 1, unit = 'px' }: { prop: string; label: string; min: number; max: number; step?: number; unit?: string }) => {
    const v = num(style[prop])
    return (
      <div className="ed-field">
        <div className="ed-label"><span>{label}</span>{v !== null && <button type="button" className="ed-clear" onClick={() => apply({ [prop]: '' })} aria-label={`清除${label}`}>清除</button>}</div>
        <div className="range"><input type="range" min={min} max={max} step={step} value={v ?? min} aria-label={label} onChange={(e) => apply({ [prop]: `${e.target.value}${unit}` })} /><output>{v === null ? '預設' : `${v}${unit}`}</output></div>
      </div>
    )
  }
  const Colors = ({ prop, label, allowNone }: { prop: string; label: string; allowNone?: boolean }) => (
    <div className="ed-field">
      <div className="ed-label"><span>{label}</span>{style[prop] && <button type="button" className="ed-clear" onClick={() => apply({ [prop]: '' })}>清除</button>}</div>
      <div className="ed-swatches">
        {allowNone && <button type="button" className={`sw none${style[prop] === 'transparent' ? ' on' : ''}`} title="透明" aria-label="透明" onClick={() => apply({ [prop]: 'transparent' })} />}
        {swatches.map((s) => <button key={s} type="button" className={`sw${style[prop]?.toLowerCase() === s.toLowerCase() ? ' on' : ''}`} style={{ background: s }} title={s} aria-label={`顏色 ${s}`} onClick={() => apply({ [prop]: s })} />)}
        <label className="sw custom" title="自訂顏色"><input type="color" value={/^#[0-9a-f]{6}$/i.test(style[prop] ?? '') ? style[prop] : '#000000'} onChange={(e) => apply({ [prop]: e.target.value })} aria-label={`自訂${label}`} /></label>
      </div>
    </div>
  )

  return (
    <div className="ed-style">
      <div className="ed-sel"><b>{name}</b>{selector && <code>{selector}</code>}</div>
      <div className="ed-field">
        <div className="ed-label"><span>套用範圍</span></div>
        <div className="ed-scope" role="radiogroup" aria-label="套用範圍">
          {([['self', '只有這個元件', true], ['page', `這一頁的所有「${name}」`, !!selector], ['site', `全站的所有「${name}」`, !!selector && canSite]] as const).map(([v, l, ok]) => (
            <label key={v} className={`ed-radio${ok ? '' : ' is-off'}`}><input type="radio" name="scope" checked={scope === v} disabled={!ok} onChange={() => setScope(v)} />{l}</label>
          ))}
        </div>
        {scope === 'site' && <div className="ed-hint">會寫進「全站樣式」的進階 CSS，儲存後所有頁面都會套用。</div>}
      </div>
      <div className="ed-device">
        {device === 'desktop' ? <Monitor size={14} /> : device === 'tablet' ? <Tablet size={14} /> : <Smartphone size={14} />}
        正在調整：<b>{DEVICE_LABEL[device]}</b>
        {device !== 'desktop' && <span>（只影響這個寬度以下）</span>}
      </div>

      <details open className="ed-group"><summary>文字</summary>
        <Colors prop="color" label="文字顏色" />
        {lowContrast && <div className="ed-warn">文字和背景的對比不足（{contrast(fg!, bg!).toFixed(1)}:1），不符合無障礙 4.5:1 的標準，可能看不清楚。</div>}
        <Slider prop="font-size" label="字級" min={12} max={72} />
        <div className="ed-field"><div className="ed-label"><span>粗細</span></div><Seg label="粗細" value={style['font-weight'] ?? ''} onChange={(v) => apply({ 'font-weight': v })} options={[{ value: '', label: '預設' }, { value: '400', label: '一般' }, { value: '500', label: '中等' }, { value: '700', label: '粗體' }]} /></div>
        <div className="ed-field"><div className="ed-label"><span>對齊</span></div><Seg label="對齊" value={style['text-align'] ?? ''} onChange={(v) => apply({ 'text-align': v })} options={[{ value: '', label: '預設' }, { value: 'left', label: '', icon: <AlignLeft />, title: '靠左' }, { value: 'center', label: '', icon: <AlignCenter />, title: '置中' }, { value: 'right', label: '', icon: <AlignRight />, title: '靠右' }]} /></div>
        <Slider prop="line-height" label="行高" min={1} max={2.4} step={0.05} unit="" />
      </details>
      <details open className="ed-group"><summary>背景</summary><Colors prop="background-color" label="背景顏色" allowNone /></details>
      <details open className="ed-group"><summary>間距</summary>
        <Slider prop="padding-top" label="上方內距" min={0} max={160} step={4} />
        <Slider prop="padding-bottom" label="下方內距" min={0} max={160} step={4} />
        <Slider prop="padding-left" label="左右內距" min={0} max={80} step={4} />
        <Slider prop="margin-top" label="與上一塊的距離" min={0} max={160} step={4} />
        <Slider prop="margin-bottom" label="與下一塊的距離" min={0} max={160} step={4} />
      </details>
      <details className="ed-group"><summary>外框與陰影</summary>
        <Slider prop="border-radius" label="圓角" min={0} max={40} />
        <Slider prop="border-width" label="外框粗細" min={0} max={8} />
        {num(style['border-width']) ? <Colors prop="border-color" label="外框顏色" /> : null}
        <div className="ed-field"><div className="ed-label"><span>陰影</span></div><Seg label="陰影" value={style['box-shadow'] ? (style['box-shadow'].includes('32px') ? 'strong' : 'soft') : ''} onChange={(v) => apply({ 'box-shadow': v === 'soft' ? '0 4px 16px -6px rgba(0,0,0,.18)' : v === 'strong' ? '0 16px 32px -12px rgba(0,0,0,.3)' : '' })} options={[{ value: '', label: '無' }, { value: 'soft', label: '淡' }, { value: 'strong', label: '明顯' }]} /></div>
      </details>
      <details className="ed-group"><summary>寬度</summary><Slider prop="max-width" label="最大寬度" min={200} max={1600} step={20} /></details>
      <button type="button" className="ed-reset" onClick={reset}><RotateCcw size={14} />清除這個範圍的樣式</button>
      {/* 同步 padding-left 到右邊，維持左右對稱 */}
      {style['padding-left'] && style['padding-right'] !== style['padding-left'] && scope === 'self' ? <SyncPad ed={ed} v={style['padding-left']} /> : null}
    </div>
  )
}
function SyncPad({ ed, v }: { ed: Editor; v: string }) { useEffect(() => { ed.StyleManager.addStyleTargets({ 'padding-right': v }, {}) }, [ed, v]); return null }

/* ------------------------------------------------------------ 動畫 */
const PREVIEW_CSS = `@keyframes zzp-fade{from{opacity:0}}@keyframes zzp-fade-up{from{opacity:0;transform:translateY(28px)}}@keyframes zzp-zoom{from{opacity:0;transform:scale(.94)}}@keyframes zzp-slide-left{from{opacity:0;transform:translateX(40px)}}@keyframes zzp-slide-right{from{opacity:0;transform:translateX(-40px)}}`
export function MotionPanel({ ed, theme }: { ed: Editor; theme: ThemeSettings }) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => { ed.on('component:toggled component:update:attributes', force); return () => { ed.off('component:toggled component:update:attributes', force) } }, [ed])
  const c = ed.getSelected()
  if (!c) return <div className="ed-empty">點選一個元件，可以設定它出現在畫面時的動畫。沒有設定的元件會用全站預設（{MOTION_PRESETS[theme.motion.preset]}）。</div>
  const cur = String(c.getAttributes()['data-zz-motion'] ?? '')
  const set = (v: string) => { if (v) c.addAttributes({ 'data-zz-motion': v }); else c.removeAttributes('data-zz-motion'); force() }
  const play = () => {
    const doc = ed.Canvas.getDocument(); const el = c.getEl(); if (!doc || !el) return
    if (!doc.getElementById('zz-motion-preview')) { const s = doc.createElement('style'); s.id = 'zz-motion-preview'; s.textContent = PREVIEW_CSS; doc.head.appendChild(s) }
    const p = cur || theme.motion.preset
    if (p === 'none') return
    const ms = { fast: 300, normal: 600, slow: 900 }[theme.motion.speed]
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = `zzp-${p} ${ms}ms cubic-bezier(.2,.7,.2,1)`
    setTimeout(() => { el.style.animation = '' }, ms + 50)
  }
  return (
    <div className="ed-style">
      <div className="ed-sel"><b>{String(c.getName())}</b></div>
      <div className="ed-field">
        <div className="ed-label"><span>進場動畫</span></div>
        <div className="ed-scope" role="radiogroup" aria-label="進場動畫">
          <label className="ed-radio"><input type="radio" name="motion" checked={!cur} onChange={() => set('')} />跟隨全站（{MOTION_PRESETS[theme.motion.preset]}）</label>
          {Object.entries(MOTION_PRESETS).map(([k, l]) => <label key={k} className="ed-radio"><input type="radio" name="motion" checked={cur === k} onChange={() => set(k)} />{l}</label>)}
        </div>
      </div>
      <button type="button" className="ed-reset" onClick={play}><Play size={14} />在畫布上播放一次</button>
      <div className="ed-hint">訪客如果在系統開啟「減少動態效果」，網站會自動不播放動畫。全站預設與速度在「全站樣式」設定。</div>
    </div>
  )
}

// 後台共用元件：按鈕（處理中原地轉圈、不會重送）、表單欄位、確認視窗、提示訊息、狀態標籤、分頁
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Trash2, X, XCircle } from 'lucide-react'
import { CONTENT_STATUS, type ContentStatus } from '@zz/shared'
import { ApiError } from '../lib/api'

/* ------------------------------------------------------------ 按鈕 */
type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: 'primary' | 'danger' | 'ghost' | 'soft' | 'default'; size?: 'sm' | 'lg'; icon?: ReactNode; busy?: boolean; block?: boolean
  /** 不套按鈕外觀（自訂樣式的卡片按鈕），仍有轉圈與防重送 */
  plain?: boolean
  /** 回傳 Promise 時自動轉圈，完成前不能再按 */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => unknown
}
export function Button({ variant = 'default', size, icon, busy, block, plain, className = '', children, onClick, type = 'button', ...rest }: BtnProps) {
  const [running, setRunning] = useState(false)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const cls = plain ? [className, (busy || running) && 'is-busy-plain'].filter(Boolean).join(' ') : ['btn', variant !== 'default' && `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon', block && 'btn-block', (busy || running) && 'is-busy', className].filter(Boolean).join(' ')
  return (
    <button type={type} className={cls} aria-busy={busy || running || undefined} {...rest}
      onClick={async (e) => {
        if (busy || running) return
        const r = onClick?.(e)
        if (r instanceof Promise) { setRunning(true); try { await r } finally { if (alive.current) setRunning(false) } }
      }}>
      {plain ? children : <>{icon}{children && <span>{children}</span>}</>}
    </button>
  )
}

/* ------------------------------------------------------------ 表單 */
export function Field({ label, required, help, error, children, htmlFor }: { label?: ReactNode; required?: boolean; help?: ReactNode; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      {label && <label className="label" htmlFor={htmlFor}>{label}{required && <span className="req" aria-hidden>*</span>}</label>}
      {children}
      {error ? <div className="err" role="alert"><XCircle size={14} style={{ marginTop: 2, flex: 'none' }} />{error}</div> : help ? <div className="help">{help}</div> : null}
    </div>
  )
}
/** 有錯誤時把欄位標紅；搜尋框這類沒有名稱的不標 */
export const invalid = (errors: Record<string, string>, key: string) => (errors[key] ? { 'aria-invalid': true as const } : {})

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label && <span>{label}</span>}</label>
}
export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode; title?: string }[]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" title={o.title} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.icon}{o.label}</button>)}</div>
}

/* ------------------------------------------------------------ 狀態標籤 */
const STATUS_TONE: Record<ContentStatus, string> = { publish: 'ok', scheduled: 'info', expired: '', draft: '', private: 'violet', password: 'violet', pending: 'warn', rejected: 'danger', trash: 'danger' }
export const StatusBadge = ({ status }: { status: ContentStatus }) => <span className={`badge ${STATUS_TONE[status]}`}>{CONTENT_STATUS[status]}</span>

/* ------------------------------------------------------------ 提示訊息與確認視窗 */
interface Toast { id: number; tone: 'ok' | 'error' | 'warn' | 'info'; text: string; list?: string[] }
interface ConfirmOpts { title: string; body?: ReactNode; confirm?: string; cancel?: string; tone?: 'danger' | 'warn' | 'default'; icon?: ReactNode; /** 第三個按鈕（例如「放棄修改」） */ alt?: string }
interface UICtx {
  toast: (tone: Toast['tone'], text: string, list?: string[]) => void
  ok: (text: string, notices?: string[]) => void
  fail: (e: unknown) => void
  confirm: (o: ConfirmOpts) => Promise<boolean | 'alt'>
}
const Ctx = createContext<UICtx>(null!)
export const useUI = () => useContext(Ctx)

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean | 'alt') => void }) | null>(null)
  const seq = useRef(0)
  const toast = useCallback((tone: Toast['tone'], text: string, list?: string[]) => {
    const id = ++seq.current
    setToasts((t) => [...t.slice(-3), { id, tone, text, list }])
    // 成功訊息 3 秒後消失；錯誤留著，讓人看完再關
    if (tone === 'ok' || tone === 'info') setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), list?.length ? 7000 : 3200)
  }, [])
  const ok = useCallback((text: string, notices?: string[]) => { toast('ok', text); notices?.forEach((n) => toast('warn', n)) }, [toast])
  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError) {
      const list = Object.values(e.fields)
      // 一則提示列出全部錯誤
      toast('error', list.length > 1 ? `有 ${list.length} 個地方需要修正` : e.message, list.length > 1 ? list : undefined)
    } else toast('error', '發生非預期的錯誤，請重新整理後再試')
  }, [toast])
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean | 'alt'>((resolve) => setDlg({ ...o, resolve })), [])
  const close = (v: boolean | 'alt') => { dlg?.resolve(v); setDlg(null) }
  return (
    <Ctx.Provider value={{ toast, ok, fail, confirm }}>
      {children}
      {createPortal(
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.tone}`}>
              {t.tone === 'ok' ? <CheckCircle2 /> : t.tone === 'error' ? <XCircle /> : t.tone === 'warn' ? <AlertTriangle /> : <Info />}
              <div>{t.text}{t.list && <ul>{t.list.map((x, i) => <li key={i}>{x}</li>)}</ul>}</div>
              <button className="x" aria-label="關閉" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}><X size={16} /></button>
            </div>
          ))}
        </div>, document.body)}
      {dlg && (
        <Modal onClose={() => close(false)} labelledBy="zz-confirm-t">
          <div className="dialog-h">
            <div className={`icon-wrap ${dlg.tone === 'danger' ? 'danger' : dlg.tone === 'warn' ? 'warn' : ''}`}>{dlg.icon ?? (dlg.tone === 'danger' ? <Trash2 /> : dlg.tone === 'warn' ? <AlertTriangle /> : <Info />)}</div>
            <div><h2 id="zz-confirm-t">{dlg.title}</h2></div>
          </div>
          {dlg.body && <div className="dialog-b" style={{ paddingLeft: 72 }}>{dlg.body}</div>}
          <div className="dialog-f">
            {/* 起始焦點在「取消」，避免誤按 Enter 就執行 */}
            <Button autoFocus onClick={() => close(false)}>{dlg.cancel ?? '取消'}</Button>
            {dlg.alt && <Button variant="ghost" onClick={() => close('alt')}>{dlg.alt}</Button>}
            <Button variant={dlg.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)}>{dlg.confirm ?? '確定'}</Button>
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  )
}

/** 對話框：Esc 關閉、焦點留在框內、關閉後回到原本的按鈕 */
export function Modal({ children, onClose, size, labelledBy }: { children: ReactNode; onClose: () => void; size?: 'lg' | 'xl'; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = ref.current!
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus], input, select, textarea, button') ?? el).focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null)
        if (!f.length) return
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
      }
    }
    document.addEventListener('keydown', key, true)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key, true); document.body.style.overflow = ''; prev?.focus?.() }
  }, [onClose])
  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} className={`dialog ${size ?? ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>{children}</div>
    </div>, document.body)
}
export function DialogHead({ title, desc, onClose, id }: { title: ReactNode; desc?: ReactNode; onClose: () => void; id?: string }) {
  return <div className="dialog-h"><div style={{ flex: 1, minWidth: 0 }}><h2 id={id}>{title}</h2>{desc && <p className="muted" style={{ marginTop: 4, fontSize: 13.5 }}>{desc}</p>}</div><Button variant="ghost" size="sm" icon={<X />} aria-label="關閉" onClick={onClose} /></div>
}

/* ------------------------------------------------------------ 其他 */
export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">{icon}<h3>{title}</h3>{children && <p>{children}</p>}{action}</div>
}
export function Pager({ page, per, total, onPage }: { page: number; per: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / per))
  if (total === 0) return null
  return (
    <div className="pager">
      <span className="num">第 {(page - 1) * per + 1}–{Math.min(total, page * per)} 筆，共 {total} 筆</span>
      <div className="row">
        <Button size="sm" icon={<ChevronLeft />} aria-label="上一頁" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <span className="num">{page} / {pages}</span>
        <Button size="sm" icon={<ChevronRight />} aria-label="下一頁" disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
    </div>
  )
}
export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return <>{Array.from({ length: rows }, (_, i) => <tr key={i}>{Array.from({ length: cols }, (_, k) => <td key={k}><div className="skeleton" style={{ width: k === 1 ? '70%' : '50%' }} /></td>)}</tr>)}</>
}
export function FormErrors({ errors }: { errors: Record<string, string> }) {
  const list = Object.values(errors)
  if (!list.length) return null
  return <div className="form-errors" role="alert"><b>有 {list.length} 個地方需要修正</b><ul>{list.map((e, i) => <li key={i}>{e}</li>)}</ul></div>
}

/** 下拉選單：點外面或 Esc 關閉 */
export function Menu({ trigger, children, align = 'right', inset = 0 }: { trigger: (p: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu'; id: string }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; /** 觸發按鈕有外距時，讓選單對齊按鈕邊緣 */ inset?: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu', id })}
      {open && <div className="menu" role="menu" aria-labelledby={id} style={{ top: 'calc(100% + 6px)', [align]: inset }}>{children(() => setOpen(false))}</div>}
    </div>
  )
}

/** 時間顯示：今天顯示時間，其他顯示日期 */
export function fmt(iso: string | null | undefined, withTime = false) {
  if (!iso) return '—'
  const d = new Date(iso)
  const opts: Intl.DateTimeFormatOptions = { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }
  return new Intl.DateTimeFormat('zh-TW', opts).format(d)
}
export function ago(iso: string | null | undefined) {
  if (!iso) return '—'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return '剛剛'
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} 天前`
  return fmt(iso)
}
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

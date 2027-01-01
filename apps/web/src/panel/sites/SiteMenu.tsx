// 站台清單：後台側欄、手機頂部列、前台工具列共用。
// 桌機與平板從按鈕下方展開；手機從畫面底部滑出，每一列都夠大、好按。
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search, X } from 'lucide-react'
import type { SiteBrief } from '../../lib/types'
import { SiteMark } from '../brand'

export interface SiteAction { label: string; icon: ReactNode; href: string; /** 沒有就是一般連結（另開分頁） */ go?: () => void }
export interface SiteRow { site: SiteBrief; href: string; go: () => void; actions: SiteAction[] }

const WIDTH = 380
/** 站台多於這個數量才出現搜尋框 */
const SEARCH_FROM = 6
/** Ctrl、⌘、中鍵：交給瀏覽器另開分頁 */
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

export function SiteMenu({ anchor, rows, current, title, foot, onClose, root }: {
  anchor: HTMLElement; rows: SiteRow[]; current: string; title: string; foot?: SiteAction[]; onClose: () => void
  /** 要放進哪裡：前台工具列在自己的 shadow root 裡，預設是整頁的 body */
  root?: Element | DocumentFragment
}) {
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' })
  const kw = q.trim().toLowerCase()
  const shown = rows.filter(({ site }) => !kw || site.name.toLowerCase().includes(kw) || site.code.includes(kw))

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect()
      const top = r.bottom + 6
      setAt({ '--x': `${Math.max(12, Math.min(r.left, innerWidth - WIDTH - 12))}px`, '--y': `${top}px`, '--h': `${Math.max(240, innerHeight - top - 12)}px` } as CSSProperties)
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, { passive: true })
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place) }
  }, [anchor])

  useEffect(() => {
    const el = box.current!
    ;(el.querySelector<HTMLElement>('[aria-current]') ?? el.querySelector<HTMLElement>('.sm-go'))?.focus({ preventScroll: true })
    // 手機是蓋住整個畫面的清單，後面的頁面不要跟著捲
    const page = document.documentElement.style
    const was = page.overflow
    if (matchMedia('(max-width: 640px)').matches) page.overflow = 'hidden'
    return () => { page.overflow = was; anchor.focus({ preventScroll: true }) }
  }, [anchor])

  // 點到清單裡的空白處時焦點會離開，所以 Esc 聽整個頁面
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', esc, true)
    return () => document.removeEventListener('keydown', esc, true)
  }, [onClose])

  const keys = (e: React.KeyboardEvent) => {
    const el = box.current!
    const active = (el.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const list = [...el.querySelectorAll<HTMLElement>('.sm-go')]
      const i = list.indexOf(active?.closest('.sm-row')?.querySelector('.sm-go') as HTMLElement)
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
    }
    if (e.key === 'Tab') {
      // 焦點留在清單裡
      const all = [...el.querySelectorAll<HTMLElement>('a, button, input')].filter((x) => x.offsetParent !== null)
      const edge = e.shiftKey ? all[0] : all[all.length - 1]
      if (active === edge) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0]).focus() }
    }
  }
  const run = (a: { go?: () => void }) => (e: MouseEvent) => { if (!a.go || !plain(e)) { onClose(); return } e.preventDefault(); onClose(); a.go() }
  const link = (a: SiteAction, cls: string, text?: boolean, about?: string) => (
    <a key={a.label} className={cls} href={a.href} onClick={run(a)} {...(a.go ? {} : { target: '_blank', rel: 'noopener' })} {...(text ? {} : { 'aria-label': `${a.label}：${about}`, title: a.label })}>{a.icon}{text && <span>{a.label}</span>}</a>
  )

  return createPortal(
    <div className="sm-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} className="sm" role="dialog" aria-modal="true" aria-label={title} style={at} onKeyDown={keys}>
        <div className="sm-head"><b>{title}</b><span>{rows.length} 個站台</span><button type="button" className="sm-x" aria-label="關閉" onClick={onClose}><X /></button></div>
        {rows.length >= SEARCH_FROM && (
          <label className="sm-find"><Search /><span className="sm-sr">搜尋站台</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="輸入站台名稱或代號" autoComplete="off"
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { onClose(); shown[0].go() } }} /></label>
        )}
        <ul className="sm-list">
          {shown.map((r) => {
            const here = r.site.code === current
            return (
              <li key={r.site.id} className={`sm-row${here ? ' is-here' : ''}`}>
                <a className="sm-go" href={r.href} aria-current={here || undefined} onClick={run(r)}>
                  <SiteMark code={r.site.code} size={34} />
                  <span className="sm-t"><b>{r.site.name}</b><small>{r.site.isMain ? '主站台' : `/t/${r.site.code}`}{r.site.status === 'disabled' && '・已停用'}</small></span>
                  {!!r.site.pending && <span className="sm-wait">{r.site.pending} 待審</span>}
                  {here && <Check className="sm-ok" aria-label="目前的站台" />}
                </a>
                <span className="sm-acts">{r.actions.map((a) => link(a, 'sm-act', false, r.site.name))}</span>
              </li>
            )
          })}
          {!shown.length && <li className="sm-none">找不到「{q}」</li>}
        </ul>
        {!!foot?.length && <div className="sm-foot">{foot.map((a) => link(a, 'sm-more', true))}</div>}
      </div>
    </div>, root ?? document.body)
}

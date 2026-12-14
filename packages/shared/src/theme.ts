// 全站樣式 → CSS 變數。前台、預覽、編輯器畫布都用這一份，畫面才會一致
import type { ThemeSettings } from './index'

const FONT_STACK: Record<string, string> = {
  'Noto Sans TC': "'Noto Sans TC', system-ui, -apple-system, 'PingFang TC', 'Microsoft JhengHei', sans-serif",
  'Noto Serif TC': "'Noto Serif TC', 'Songti TC', 'PMingLiU', serif",
  'LXGW WenKai TC': "'LXGW WenKai TC', 'Noto Sans TC', sans-serif",
  'Taipei Sans TC': "'Taipei Sans TC Beta', 'Noto Sans TC', sans-serif",
  'system-ui': "system-ui, -apple-system, 'PingFang TC', 'Microsoft JhengHei', sans-serif",
}
export const fontStack = (f: string) => FONT_STACK[f] ?? FONT_STACK['Noto Sans TC']
/** Google Fonts 網址（只載入用到的字型） */
export function fontHref(t: ThemeSettings) {
  const fams = [...new Set([t.font.body, t.font.heading])].filter((f) => ['Noto Sans TC', 'Noto Serif TC', 'LXGW WenKai TC'].includes(f))
  if (!fams.length) return null
  return `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${f.replace(/ /g, '+')}:wght@400;500;700${f === 'Noto Sans TC' ? ';900' : ''}`).join('&')}&display=swap`
}

/** 顏色加深或變淡（hover、淡底用） */
export function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (s: number) => { const v = (n >> s) & 255; return Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt) }
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')
}
/** 文字放在這個底色上要用黑字還是白字（WCAG 對比） */
export function onColor(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return L > 0.4 ? '#111827' : '#ffffff'
}
/** 兩個顏色的對比值（全站樣式頁用來提醒對比不足） */
export function contrast(a: string, b: string) {
  const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) }
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

export function themeVars(t: ThemeSettings, scope = ':root') {
  const c = t.colors
  return `${scope}{--zz-primary:${c.primary};--zz-primary-hover:${shade(c.primary, -0.14)};--zz-primary-soft:${shade(c.primary, 0.9)};--zz-on-primary:${onColor(c.primary)};--zz-secondary:${c.secondary};--zz-accent:${c.accent};--zz-text:${c.text};--zz-muted:${c.muted};--zz-bg:${c.bg};--zz-surface:${c.surface};--zz-border:${c.border};--zz-font:${fontStack(t.font.body)};--zz-font-heading:${fontStack(t.font.heading)};--zz-size:${t.font.baseSize}px;--zz-lh:${t.font.lineHeight};--zz-h-weight:${t.heading.weight};--zz-h1:${t.heading.h1}rem;--zz-h2:${t.heading.h2}rem;--zz-h3:${t.heading.h3}rem;--zz-btn-radius:${t.button.radius}px;--zz-btn-py:${t.button.paddingY}rem;--zz-btn-px:${t.button.paddingX}rem;--zz-btn-weight:${t.button.weight};--zz-container:${t.container}px;--zz-radius:${t.radius ?? 14}px;--zz-link-deco:${t.link.underline === 'always' ? 'underline' : 'none'};--zz-link-hover-deco:${t.link.underline === 'none' ? 'none' : 'underline'};--zz-motion-ms:${({ fast: 300, normal: 600, slow: 900 } as const)[t.motion.speed]}ms}`
}

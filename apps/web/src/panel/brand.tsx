// 築站標誌：三層錯開的方塊（像一層一層往上築），與站台代號色塊
export function Logo({ className, size = 28, inverse }: { className?: string; size?: number; inverse?: boolean }) {
  const fg = inverse ? 'var(--brand)' : '#fff'
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill={inverse ? '#fff' : 'var(--brand)'} />
      <rect x="7" y="20" width="18" height="5" rx="1.5" fill={fg} />
      <rect x="10" y="13.5" width="15" height="5" rx="1.5" fill={fg} opacity=".82" />
      <rect x="13" y="7" width="12" height="5" rx="1.5" fill={fg} opacity=".6" />
    </svg>
  )
}
const PALETTE = ['#0e5a6b', '#c2410c', '#0f766e', '#6d28d9', '#b45309', '#1d4ed8', '#be123c', '#4d7c0f']
export const siteColor = (code: string) => (code === 'main' ? PALETTE[0] : PALETTE[1 + ([...code].reduce((a, c) => a + c.charCodeAt(0), 0) % (PALETTE.length - 1))])
export function SiteMark({ code, size = 30 }: { code: string; size?: number }) {
  const label = code === 'main' ? '主' : code.replace(/^demo-/, '').slice(0, 2)
  return <span className="site-mark" style={{ background: siteColor(code), width: size, height: size, fontSize: size < 28 ? 10.5 : 12 }} aria-hidden="true">{label}</span>
}

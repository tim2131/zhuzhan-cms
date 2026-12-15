// 築站標誌：盾牌與書本（public/logo.svg，與網站圖示同一個檔案）
export function Logo({ className, size = 28 }: { className?: string; size?: number; inverse?: boolean }) {
  return <img className={className} src="/logo.svg" alt="" width={Math.round(size * 754 / 917)} height={size} style={{ height: size, width: 'auto', flex: 'none' }} />
}
const PALETTE = ['#0e5a6b', '#c2410c', '#0f766e', '#6d28d9', '#b45309', '#1d4ed8', '#be123c', '#4d7c0f']
export const siteColor = (code: string) => (code === 'main' ? PALETTE[0] : PALETTE[1 + ([...code].reduce((a, c) => a + c.charCodeAt(0), 0) % (PALETTE.length - 1))])
export function SiteMark({ code, size = 30 }: { code: string; size?: number }) {
  const label = code === 'main' ? '主' : code.replace(/^demo-/, '').slice(0, 2)
  return <span className="site-mark" style={{ background: siteColor(code), width: size, height: size, fontSize: size < 28 ? 10.5 : 12 }} aria-hidden="true">{label}</span>
}

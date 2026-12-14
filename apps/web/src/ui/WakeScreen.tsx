// 伺服器啟動中：免費主機休眠後第一次連線約 1 分鐘，這段時間顯示進度與說明，醒了自動消失
import { useEffect, useState } from 'react'
import { onWake, type WakeState } from '../lib/api'

const EXPECT = 60 // 秒，Render 免費方案冷啟動大約的時間

export default function WakeScreen() {
  const [w, setW] = useState<WakeState>({ waking: false, since: 0 })
  const [now, setNow] = useState(Date.now())
  useEffect(() => onWake(setW), [])
  useEffect(() => {
    if (!w.waking) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [w.waking])
  if (!w.waking) return null
  const sec = Math.max(0, Math.round((now - w.since) / 1000))
  // 進度用緩和曲線：前段走得快，接近預估時間時放慢，不會卡在 100%
  const pct = Math.min(96, Math.round(100 * (1 - Math.exp(-sec / (EXPECT * 0.6)))))
  return (
    <div className="zz-wake" role="status" aria-live="polite">
      <style>{CSS}</style>
      <div className="zz-wake-card">
        <svg className="zz-wake-ico" viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="20" width="36" height="22" rx="3" /><path d="M14 20V12h20v8" /><path d="M20 30h8" /></svg>
        <h2>正在喚醒示範伺服器</h2>
        <p>這個作品集示範站放在免費主機上，閒置一陣子會休眠。第一次開啟大約需要 1 分鐘，醒來之後就會很快。</p>
        <div className="zz-wake-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="啟動進度"><span style={{ width: `${pct}%` }} /></div>
        <p className="zz-wake-meta">{sec < EXPECT ? `已等待 ${sec} 秒，預計再 ${Math.max(5, EXPECT - sec)} 秒` : `已等待 ${sec} 秒，快好了…`}</p>
      </div>
    </div>
  )
}

const CSS = `
.zz-wake { position: fixed; inset: 0; z-index: 9999; display: grid; place-items: center; padding: 16px; background: color-mix(in srgb, #0b1416 55%, transparent); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: zz-wake-in .3s ease; }
.zz-wake-card { width: min(420px, 100%); background: #fff; color: #1c1d1f; border-radius: 16px; padding: 28px 24px 22px; text-align: center; box-shadow: 0 24px 60px -20px rgba(0,0,0,.45); font: 15px/1.7 'Noto Sans TC', system-ui, sans-serif; }
.zz-wake-card h2 { margin: 6px 0 6px; font-size: 19px; }
.zz-wake-card p { margin: 0; color: #45464b; }
.zz-wake-ico { width: 44px; height: 44px; fill: none; stroke: #0e5a6b; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; animation: zz-wake-pulse 1.6s ease-in-out infinite; }
.zz-wake-bar { margin: 18px 0 8px; height: 6px; border-radius: 999px; background: #e7e5e0; overflow: hidden; }
.zz-wake-bar span { display: block; height: 100%; background: linear-gradient(90deg, #0e5a6b, #4fb3c4); border-radius: inherit; transition: width .5s ease; }
.zz-wake-card .zz-wake-meta { font-size: 13px; color: #6f7076; font-variant-numeric: tabular-nums; }
@keyframes zz-wake-in { from { opacity: 0 } }
@keyframes zz-wake-pulse { 50% { transform: translateY(-3px); opacity: .7 } }
@media (prefers-reduced-motion: reduce) { .zz-wake, .zz-wake-ico { animation: none } .zz-wake-bar span { transition: none } }
@media (prefers-color-scheme: dark) { .zz-wake-card { background: #1a1b1e; color: #ececee; } .zz-wake-card p { color: #b5b6bb; } .zz-wake-bar { background: #2b2d31; } .zz-wake-ico { stroke: #4fb3c4; } }
`

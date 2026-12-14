// 在 iframe 裡用前台樣式畫出一段內容（修訂比對、模板預覽、送審比對共用），和前台看起來一樣
import { useEffect, useRef } from 'react'
import { themeVars, type ThemeSettings } from '@zz/shared'
import siteCss from './site.css?raw'
import { hydrate } from './widgets'

export interface FrameProps { html: string; css?: string; theme: ThemeSettings; site: string; base?: string; header?: string; footer?: string; height?: number | 'auto'; title: string; width?: number }

export default function RenderFrame({ html, css = '', theme, site, base = '', header = '', footer = '', height = 560, title, width }: FrameProps) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const f = ref.current!
    const doc = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>${siteCss}${themeVars(theme)}body{margin:0}</style></head><body class="zz-site">${header}<main>${html}</main>${footer}<style>${css}</style><style>${theme.css}</style></body></html>`
    f.srcdoc = doc
    const onLoad = () => {
      const d = f.contentDocument
      if (!d) return
      // 預覽不能點連結跳走、不能送表單
      d.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a,form button')) e.preventDefault() }, true)
      d.addEventListener('submit', (e) => e.preventDefault(), true)
      void hydrate(d.body, { site, base, editor: true }).then(() => { if (height === 'auto') f.style.height = `${d.documentElement.scrollHeight}px` })
    }
    f.addEventListener('load', onLoad)
    return () => f.removeEventListener('load', onLoad)
  }, [html, css, theme, site, base, header, footer, height])
  return (
    <div style={{ width: '100%', overflow: 'auto', background: 'var(--surface-2)' }}>
      <iframe ref={ref} title={title} className="preview-frame" style={{ height: height === 'auto' ? 400 : height, width: width ? `${width}px` : '100%', margin: width ? '0 auto' : undefined }} />
    </div>
  )
}

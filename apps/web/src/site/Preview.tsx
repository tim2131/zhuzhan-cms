import { wfetch } from '../lib/api'
// 預覽：編輯器還沒儲存的內容（或某個修訂版本）先放在瀏覽器暫存，用真的前台外框顯示
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useSession } from '../lib/session'
import { PageView, PostView, Shell, type SiteInfo } from './SiteApp'

interface Draft { at: number; kind: string; title: string; body: { html: string; css: string }; site: string; css?: string; options?: Record<string, boolean>; part?: 'header' | 'footer'; revision?: number }

export default function Preview() {
  const { key } = useParams()
  const { ready } = useSession()
  const [draft, setDraft] = useState<Draft | null | 'missing'>(null)
  const [site, setSite] = useState<SiteInfo | null>(null)
  useEffect(() => {
    try { const raw = localStorage.getItem(`zz:preview:${key}`); setDraft(raw ? JSON.parse(raw) : 'missing') } catch { setDraft('missing') }
    // 清掉超過一天的舊預覽
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('zz:preview:')) { const v = JSON.parse(localStorage.getItem(k) ?? '{}'); if (Date.now() - (v.at ?? 0) > 86400e3) localStorage.removeItem(k) } } catch { /* 略過 */ }
  }, [key])
  useEffect(() => {
    if (!ready || !draft || draft === 'missing') return
    wfetch(`/api/pub/${draft.site}/site`, { credentials: 'include' }).then((r) => r.json()).then((s: SiteInfo) => {
      setSite({ ...s, theme: { ...s.theme, css: draft.css ?? s.theme.css }, ...(draft.part ? { [draft.part]: draft.body } : {}) })
    })
  }, [ready, draft])
  useEffect(() => { if (draft && draft !== 'missing') document.title = `預覽：${draft.title}` }, [draft])
  if (draft === 'missing') return <div style={{ padding: 40, fontFamily: 'system-ui', textAlign: 'center' }}><h1 style={{ fontSize: 20 }}>預覽已失效</h1><p>請回到編輯器再按一次「預覽」。</p></div>
  if (!draft || !site) return null
  const content = { id: 0, kind: draft.kind, title: draft.title, url: '', locked: false, body: draft.body, excerpt: '', options: draft.options ?? {}, seo: { title: draft.title, description: '' }, publishedAt: new Date().toISOString(), views: 0, category: null, tags: [], author: null, featured: null }
  const banner = (
    <div className="zz-preview-band" role="status">
      <span>{draft.revision ? `這是第 ${draft.revision} 版的預覽，不是目前網站上的內容` : '這是預覽，尚未儲存'}</span>
      <button type="button" onClick={() => window.close()}>關閉預覽</button>
    </div>
  )
  return (
    <Shell site={site} banner={banner}>
      {draft.part ? <PageView site={site} /> : draft.kind === 'post' ? <PostView site={site} preview={content} /> : <PageView site={site} preview={content} />}
    </Shell>
  )
}

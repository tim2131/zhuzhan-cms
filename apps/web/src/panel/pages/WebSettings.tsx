// 網站設定：名稱、首頁、語言、SEO、分享圖、修訂保留份數、快取
import { useEffect, useState } from 'react'
import { ImagePlus, RefreshCw } from 'lucide-react'
import type { WebSettings as WS } from '@zz/shared'
import { api } from '../../lib/api'
import { useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Media } from '../../lib/types'
import { Button, Field, FormErrors, invalid, Switch, useUI } from '../../ui/ui'
import MediaPicker from '../shared/MediaPicker'
import { useCrumbs } from '../Layout'

export default function WebSettings() {
  useCrumbs([{ label: '網站設定' }])
  const { me, can, refresh } = useSession()
  const ui = useUI()
  const { data } = useLoad(() => api.get<{ settings: WS; homeOptions: { id: number; title: string }[] }>('/panel/settings/web'), [])
  const [s, setS] = useState<WS | null>(null)
  const [img, setImg] = useState<{ share?: string; favicon?: string }>({})
  const [pick, setPick] = useState<'share' | 'favicon' | null>(null)
  const [dirty, setDirty] = useState(false)
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useEffect(() => { if (data) setS(data.settings) }, [data])
  if (!s || !data) return null
  const set = (p: Partial<WS>) => { setS({ ...s, ...p }); setDirty(true) }
  const save = async () => {
    clear()
    try { const r = await api.put<{ message: string }>('/panel/settings/web', { siteName: s.siteName, description: s.description, homePageId: s.homePageId, favicon: s.favicon, shareImage: s.shareImage, lang: s.lang, backToTop: s.backToTop, noindex: s.noindex, googleVerify: s.googleVerify, revisions: s.revisions, cache: s.cache, alertEmail: s.alertEmail }); ui.ok(r.message); setDirty(false); await refresh() }
    catch (e) { take(e); ui.fail(e) }
  }
  const clearCache = async (scope: 'site' | 'all') => {
    if (scope === 'all' && !(await ui.confirm({ title: '清除所有站台的快取？', body: '主站台與每個子站台的頁面快取都會清掉，各站下一次開啟時會比較慢一點。只想讓這個站台的修改馬上生效，用「清除本站快取」就好。', confirm: '清除全站快取', tone: 'warn' }))) return
    try { const r = await api.post<{ message: string }>('/panel/cache/clear', { scope }); ui.ok(r.message) } catch (e) { ui.fail(e) }
  }
  return (
    <>
      <div className="page-head"><div><h1>網站設定</h1><p className="desc">{me!.site.name} 的基本資料。</p></div><div className="actions"><Button variant="primary" disabled={!dirty} onClick={save}>儲存</Button></div></div>
      <FormErrors errors={errors} />
      <div className="grid-2" style={{ alignItems: 'start', marginTop: Object.keys(errors).length ? 16 : 0 }}>
        <div className="stack">
          <section className="card"><div className="card-h"><h2>基本資料</h2></div><div className="card-b stack">
            <Field label="網站名稱" required htmlFor="ws-n" error={errors.siteName} help="瀏覽器分頁標題、搜尋結果會顯示。"><input id="ws-n" className="input" value={s.siteName} onChange={(e) => set({ siteName: e.target.value })} maxLength={80} {...invalid(errors, 'siteName')} /></Field>
            <Field label="網站描述" htmlFor="ws-d" help="沒有填 SEO 描述的頁面會用這段。"><textarea id="ws-d" className="textarea" value={s.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} /></Field>
            <Field label="首頁" htmlFor="ws-h" error={errors.homePageId} help="只能選已發布的頁面。"><select id="ws-h" className="select" value={s.homePageId ?? ''} onChange={(e) => set({ homePageId: Number(e.target.value) })} {...invalid(errors, 'homePageId')}>{data.homeOptions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
            <Field label="網站語言" htmlFor="ws-l"><select id="ws-l" className="select" value={s.lang} onChange={(e) => set({ lang: e.target.value })}><option value="zh-TW">繁體中文</option><option value="en">English</option></select></Field>
            <Switch checked={s.backToTop} onChange={(v) => set({ backToTop: v })} label="顯示「回到頁首」按鈕" />
          </div></section>
          <section className="card"><div className="card-h"><h2>圖示與分享</h2></div><div className="card-b grid-2">
            <Field label="分享圖片" help="分享到 LINE、Facebook 時顯示，建議 1200×630。"><button type="button" className="media-tile" onClick={() => setPick('share')} aria-label="選擇分享圖片"><div className="thumb">{img.share ? <img src={img.share} alt="" /> : s.shareImage ? <span className="muted">已設定（#{s.shareImage}）</span> : <ImagePlus />}</div></button></Field>
            <Field label="網站圖示（favicon）" help="正方形 PNG。"><button type="button" className="media-tile" onClick={() => setPick('favicon')} aria-label="選擇網站圖示"><div className="thumb">{img.favicon ? <img src={img.favicon} alt="" /> : s.favicon ? <span className="muted">已設定</span> : <ImagePlus />}</div></button></Field>
          </div></section>
        </div>
        <div className="stack">
          <section className="card"><div className="card-h"><h2>搜尋引擎</h2></div><div className="card-b stack">
            <Switch checked={s.noindex} onChange={(v) => set({ noindex: v })} label="不讓搜尋引擎收錄整個網站（測試站、內部網站用）" />
            <Field label="Google Search Console 驗證碼" htmlFor="ws-g" error={errors.googleVerify}><input id="ws-g" className="input mono" value={s.googleVerify} onChange={(e) => set({ googleVerify: e.target.value })} {...invalid(errors, 'googleVerify')} /></Field>
            <div className="help">網站地圖：<a href={`/api/pub/${me!.site.code}/sitemap.xml`} target="_blank" rel="noopener">sitemap.xml</a></div>
          </div></section>
          <section className="card"><div className="card-h"><h2>修訂版本與快取</h2></div><div className="card-b stack">
            <div className="grid-2">
              <Field label="頁面保留幾個版本" htmlFor="ws-rp"><input id="ws-rp" className="input" type="number" min={1} max={50} value={s.revisions.page} onChange={(e) => set({ revisions: { ...s.revisions, page: +e.target.value } })} /></Field>
              <Field label="文章保留幾個版本" htmlFor="ws-rs"><input id="ws-rs" className="input" type="number" min={1} max={50} value={s.revisions.post} onChange={(e) => set({ revisions: { ...s.revisions, post: +e.target.value } })} /></Field>
            </div>
            <div className="help">模板、頁首頁尾沿用頁面的份數。超過時刪除最舊的版本。</div>
            <div className="row wrap">
              {can('setting.cache') && <Button icon={<RefreshCw />} onClick={() => clearCache('site')}>清除本站快取</Button>}
              {me!.site.isMain && can('tenant.manage') && <Button icon={<RefreshCw />} onClick={() => clearCache('all')}>清除全站快取</Button>}
            </div>
          </div></section>
          <section className="card"><div className="card-h"><h2>系統通知</h2></div><div className="card-b">
            <Field label="系統錯誤通知信箱" htmlFor="ws-m" error={errors.alertEmail} help="排程或背景工作失敗時寄到這裡（同一件事 10 分鐘內只寄一次，不附錯誤細節）。"><input id="ws-m" className="input" type="email" value={s.alertEmail} onChange={(e) => set({ alertEmail: e.target.value })} {...invalid(errors, 'alertEmail')} /></Field>
          </div></section>
        </div>
      </div>
      {pick && <MediaPicker onClose={() => setPick(null)} onPick={(m: Media) => { if (pick === 'share') { set({ shareImage: m.id }); setImg({ ...img, share: m.src }) } else { set({ favicon: m.id }); setImg({ ...img, favicon: m.src }) } }} />}
    </>
  )
}

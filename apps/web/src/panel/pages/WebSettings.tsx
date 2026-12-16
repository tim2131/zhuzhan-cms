// 網站設定：名稱、首頁、語言、品牌識別（Logo、網站圖示）、SEO、分享圖、修訂保留份數、快取
import { useEffect, useState, type ReactNode } from 'react'
import { ImagePlus, RefreshCw, Sparkles, X } from 'lucide-react'
import type { WebSettings as WS } from '@zz/shared'
import { api } from '../../lib/api'
import { useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { AiCatalog, Media } from '../../lib/types'
import { ago, Button, Field, FormErrors, invalid, Switch, useUI } from '../../ui/ui'
import MediaPicker from '../shared/MediaPicker'
import { useCrumbs } from '../Layout'

export default function WebSettings() {
  useCrumbs([{ label: '網站設定' }])
  const { me, can, refresh } = useSession()
  const ui = useUI()
  const { data } = useLoad(() => api.get<{ settings: WS; images: Record<ImgKey, string | null>; homeOptions: { id: number; title: string }[] }>('/panel/settings/web'), [])
  const { data: ai } = useLoad(() => api.get<AiCatalog>('/panel/ai/catalog').catch(() => null), [])
  const { data: recent } = useLoad(() => api.get<{ items: { at: string; user: string; provider: string; model: string; promptVersion: string; ok: boolean; ms: number }[] }>('/panel/ai/recent').catch(() => null), [])
  const [s, setS] = useState<WS | null>(null)
  const [img, setImg] = useState<Partial<Record<ImgKey, string | null>>>({})
  const [pick, setPick] = useState<ImgKey | null>(null)
  const [dirty, setDirty] = useState(false)
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useEffect(() => { if (data) { setS(data.settings); setImg(data.images ?? {}) } }, [data])
  // 從導覽列「網站設定」連結過來（#brand）時，捲到品牌識別區
  useEffect(() => { if (s && location.hash === '#brand') document.getElementById('brand')?.scrollIntoView({ block: 'start' }) }, [!!s]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s || !data) return null
  const set = (p: Partial<WS>) => { setS({ ...s, ...p }); setDirty(true) }
  const save = async () => {
    clear()
    try { const r = await api.put<{ message: string }>('/panel/settings/web', { siteName: s.siteName, description: s.description, homePageId: s.homePageId, favicon: s.favicon, logo: s.logo ?? null, shareImage: s.shareImage, lang: s.lang, backToTop: s.backToTop, noindex: s.noindex, googleVerify: s.googleVerify, revisions: s.revisions, cache: s.cache, alertEmail: s.alertEmail, ai: { enabled: !!s.ai?.enabled, provider: s.ai?.provider ?? '', model: s.ai?.model ?? '' } }); ui.ok(r.message); setDirty(false); await refresh() }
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
          <section className="card" id="brand"><div className="card-h"><h2>品牌識別</h2></div><div className="card-b stack">
            <ImageSlot label="網站 Logo" help="導覽列的品牌標誌設為「圖片」時顯示（導覽列可另選圖片）。建議透明背景的 PNG，高度 80px 以上。" src={img.logo} set={!!s.logo} wide onPick={() => setPick('logo')} onClear={() => { set({ logo: null }); setImg({ ...img, logo: null }) }} />
            <ImageSlot label="網站圖示（favicon）" help="顯示在瀏覽器分頁、書籤與手機主畫面。正方形 PNG，建議 512×512。" src={img.favicon} set={!!s.favicon} onPick={() => setPick('favicon')} onClear={() => { set({ favicon: null }); setImg({ ...img, favicon: null }) }}>
              <div className="tab-preview" aria-hidden><span className="tab-ico">{img.favicon ? <img src={img.favicon} alt="" /> : <img src="/favicon.svg?v=2" alt="" />}</span><span className="tab-t">{s.siteName || me!.site.name}</span><X /></div>
            </ImageSlot>
          </div></section>
          <section className="card"><div className="card-h"><h2>分享</h2></div><div className="card-b">
            <ImageSlot label="分享圖片" help="分享到 LINE、Facebook 時顯示，建議 1200×630。" src={img.shareImage} set={!!s.shareImage} wide onPick={() => setPick('shareImage')} onClear={() => { set({ shareImage: null }); setImg({ ...img, shareImage: null }) }} />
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
          <section className="card" id="ai"><div className="card-h"><h2><Sparkles size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />AI 助手</h2></div><div className="card-b stack">
            <Switch checked={!!s.ai?.enabled} onChange={(v) => set({ ai: { provider: s.ai?.provider ?? '', model: s.ai?.model ?? '', enabled: v } })} label="在編輯器開啟 AI 助手" />
            <div className="help">開啟後，有「使用編輯器的 AI 助手」權限的人可以在版型編輯器請 AI 排版、改寫內容。AI 產生的內容一律經過安全過濾，套用前會列出改了什麼，也能一鍵復原。</div>
            {ai && !ai.configured && <div className="notice warn">伺服器還沒有設定任何 AI 供應商的金鑰（例如 Google Gemini 的 AI_GEMINI_KEY），設定之後這裡就能選擇。</div>}
            {ai && ai.configured && <div className="grid-2">
              <Field label="預設供應商" htmlFor="ws-ap"><select id="ws-ap" className="select" value={s.ai?.provider || ai.default?.provider || ''} onChange={(e) => set({ ai: { enabled: !!s.ai?.enabled, provider: e.target.value, model: '' } })}>{ai.providers.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></Field>
              <Field label="預設模型" htmlFor="ws-am"><select id="ws-am" className="select" value={s.ai?.model || ''} onChange={(e) => set({ ai: { enabled: !!s.ai?.enabled, provider: s.ai?.provider || ai.default?.provider || '', model: e.target.value } })}><option value="">自動選擇</option>{(ai.providers.find((p) => p.key === (s.ai?.provider || ai.default?.provider))?.models ?? []).map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
            </div>}
            {recent && recent.items.length > 0 && <details className="ai-recent"><summary>最近的使用紀錄（{recent.items.length}）</summary>
              <div className="table-wrap"><table className="table t-ai"><thead><tr><th>時間</th><th>使用者</th><th>模型</th><th>結果</th></tr></thead><tbody>
                {recent.items.map((r, i) => <tr key={i}><td className="num">{ago(r.at)}</td><td>{r.user}</td><td className="mono" title={`提示詞版本 ${r.promptVersion}`}>{r.model}</td><td>{r.ok ? <span className="badge ok">成功 {(r.ms / 1000).toFixed(1)} 秒</span> : <span className="badge danger">失敗</span>}</td></tr>)}
              </tbody></table></div>
              <div className="help">只記錄時間、使用者、模型與結果，不保存輸入的內容。</div>
            </details>}
            {ai && <div className="help">使用免費方案：每位使用者每小時 {ai.usage.perHour} 次、每天 {ai.usage.perDay} 次；輸入的內容可能會被 AI 供應商用來改進服務，請勿輸入個資。</div>}
          </div></section>
          <section className="card"><div className="card-h"><h2>系統通知</h2></div><div className="card-b">
            <Field label="系統錯誤通知信箱" htmlFor="ws-m" error={errors.alertEmail} help="排程或背景工作失敗時寄到這裡（同一件事 10 分鐘內只寄一次，不附錯誤細節）。"><input id="ws-m" className="input" type="email" value={s.alertEmail} onChange={(e) => set({ alertEmail: e.target.value })} {...invalid(errors, 'alertEmail')} /></Field>
          </div></section>
        </div>
      </div>
      {pick && <MediaPicker onClose={() => setPick(null)} onPick={(m: Media) => { if (!m.mime.startsWith('image/')) { ui.fail(new Error('請選擇圖片檔')); return } set({ [pick]: m.id } as Partial<WS>); setImg({ ...img, [pick]: m.src }) }} />}
    </>
  )
}

type ImgKey = 'logo' | 'favicon' | 'shareImage'

/** 一張設定用圖片：預覽、更換、移除 */
function ImageSlot({ label, help, src, set, wide, onPick, onClear, children }: { label: string; help: string; src?: string | null; set: boolean; wide?: boolean; onPick: () => void; onClear: () => void; children?: ReactNode }) {
  return (
    <Field label={label} help={help}>
      <div className={`img-slot${wide ? ' is-wide' : ''}`}>
        <button type="button" className="media-tile" onClick={onPick} aria-label={`${set ? '更換' : '選擇'}${label}`}>
          <div className="thumb">{src ? <img src={src} alt="" /> : set ? <span className="muted">圖片已被刪除，請重新選擇</span> : <ImagePlus />}</div>
        </button>
        <div className="img-slot-side">
          {children}
          <div className="row wrap">
            <Button size="sm" onClick={onPick}>{set ? '更換圖片' : '選擇圖片'}</Button>
            {set && <Button size="sm" variant="ghost" onClick={onClear}>移除</Button>}
          </div>
        </div>
      </div>
    </Field>
  )
}

// 編輯器右側「頁面／文章／模板」設定：網址、公開狀態、排程、上下架、分類標籤、精選圖片、SEO
import { ImagePlus, LayoutTemplate, X } from 'lucide-react'
import { toSlug } from '@zz/shared'
import type { ContentDetail, Term } from '../../lib/types'
import { Field } from '../../ui/ui'

export interface DocState {
  title: string; slug?: string; excerpt?: string; categoryId?: number | null; tagIds?: number[]; featuredMediaId?: number | null; featuredSrc?: string | null
  visibility?: 'publish' | 'draft' | 'private' | 'password'; password?: string; hasPassword?: boolean; publishedAt?: string | null
  showFrom?: string | null; showTo?: string | null; seo?: { title: string; description: string; noindex: boolean }; options?: { hideTitle?: boolean; hideAuthor?: boolean; hideDate?: boolean }
  description?: string
}
const VIS: [DocState['visibility'], string, string][] = [
  ['publish', '公開', '所有人都看得到'], ['draft', '草稿', '只有後台看得到'], ['private', '私密', '登入後台的人才看得到'], ['password', '密碼保護', '輸入密碼才看得到'],
]
// datetime-local 用台灣時間
const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(`${v}:00+08:00`).toISOString() : null)

export default function DocPanel({ kind, part, doc, set, content, tpl, cats, tags, canPublish, siteBase, pickFeatured, saveAsTemplate }: {
  kind: 'page' | 'post' | 'template'; part?: 'header' | 'footer'; doc: DocState; set: (p: Partial<DocState>) => void; content: ContentDetail | null
  tpl: { type: string; status: string } | null; cats: Term[]; tags: Term[]; canPublish: boolean; siteBase: string; pickFeatured: () => void; saveAsTemplate?: () => void
}) {
  if (kind === 'template') {
    return (
      <div className="ed-doc">
        {part ? (<>
          <h3>{part === 'header' ? '頁首' : '頁尾'}</h3>
          <div className="ed-warn" style={{ margin: 0 }}>這是全站共用的{part === 'header' ? '頁首' : '頁尾'}，儲存後所有頁面與文章都會更新。不確定時先按「預覽」。</div>
          <div className="help">導覽列的選單項目在「導覽列」管理；這裡放的是導覽列的位置與外觀。</div>
        </>) : (<>
          <h3>模板資訊</h3>
          <Field label="說明" htmlFor="dp-desc" help="新增頁面或文章時，選模板的地方會顯示這段說明。"><textarea id="dp-desc" className="textarea" style={{ minHeight: 72 }} value={doc.description ?? ''} onChange={(e) => set({ description: e.target.value })} maxLength={300} /></Field>
          <div className="help">模板狀態：{tpl?.status === 'active' ? '啟用中（新增內容時可以選）' : '停用中，到模板列表啟用後才會出現在新增的選單'}</div>
        </>)}
      </div>
    )
  }
  const seoT = doc.seo?.title ?? '', seoD = doc.seo?.description ?? ''
  const url = kind === 'page' ? (content?.isHome ? `${siteBase}/` : `${siteBase}/${doc.slug || toSlug(doc.title)}`) : `${siteBase}/post/${content?.id}`
  return (
    <div className="ed-doc">
      <h3>網址與公開</h3>
      {kind === 'page' && (
        <Field label="代稱（網址）" htmlFor="dp-slug" help={content?.isHome ? '這是網站首頁，網址固定是「/」。' : <>網址會是 <code style={{ wordBreak: 'break-all' }}>{url}</code></>}>
          <input id="dp-slug" className="input" value={doc.slug ?? ''} disabled={content?.isHome} placeholder={toSlug(doc.title)} onChange={(e) => set({ slug: e.target.value })} onBlur={(e) => set({ slug: toSlug(e.target.value) })} />
        </Field>
      )}
      {canPublish ? (
        <div className="field" role="radiogroup" aria-label="公開狀態">
          <span className="label">公開狀態</span>
          {VIS.map(([v, l, d]) => (
            <label key={v} className="ed-radio"><input type="radio" name="vis" checked={doc.visibility === v} disabled={content?.isHome && v !== 'publish'} onChange={() => set({ visibility: v })} /><span><b style={{ fontWeight: 600 }}>{l}</b><span className="help" style={{ display: 'block' }}>{d}</span></span></label>
          ))}
          {content?.isHome && <div className="help">網站首頁必須公開。要換首頁請到「網站設定」。</div>}
        </div>
      ) : (
        <div className="help">你的帳號需要送審。送審時會以「公開」送出，管理者通過後才會上線。</div>
      )}
      {doc.visibility === 'password' && canPublish && (
        <Field label={doc.hasPassword ? '更換密碼（留空表示不變）' : '設定密碼'} htmlFor="dp-pw" help="至少 4 個字元。訪客輸入後才看得到內容。">
          <input id="dp-pw" className="input" type="text" autoComplete="off" value={doc.password ?? ''} onChange={(e) => set({ password: e.target.value })} maxLength={60} />
        </Field>
      )}
      {canPublish && doc.visibility !== 'draft' && (
        <Field label="發布時間" htmlFor="dp-at" help="選未來的時間就會排程，時間到自動上線。">
          <input id="dp-at" className="input" type="datetime-local" value={toLocal(doc.publishedAt)} onChange={(e) => set({ publishedAt: fromLocal(e.target.value) })} />
        </Field>
      )}
      <div className="grid-2" style={{ gap: 8 }}>
        <Field label="上架日期" htmlFor="dp-from"><input id="dp-from" className="input" type="date" value={doc.showFrom ?? ''} max={doc.showTo ?? undefined} onChange={(e) => set({ showFrom: e.target.value || null })} /></Field>
        <Field label="下架日期" htmlFor="dp-to"><input id="dp-to" className="input" type="date" value={doc.showTo ?? ''} min={doc.showFrom ?? undefined} onChange={(e) => set({ showTo: e.target.value || null })} /></Field>
      </div>
      <div className="help" style={{ marginTop: -8 }}>限期公告用。留空代表一直顯示；下架日期不能早於上架日期。</div>

      {kind === 'post' && (<>
        <h3>分類與標籤</h3>
        <Field label="分類" htmlFor="dp-cat">
          <select id="dp-cat" className="select" value={doc.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value ? Number(e.target.value) : null })}>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="field"><span className="label">標籤</span>
          <div className="chips">{tags.map((t) => { const on = doc.tagIds?.includes(t.id); return <button key={t.id} type="button" className="chip" aria-pressed={on} onClick={() => set({ tagIds: on ? doc.tagIds!.filter((x) => x !== t.id) : [...(doc.tagIds ?? []), t.id] })}>{t.name}</button> })}</div>
        </div>
        <div className="field"><span className="label">精選圖片</span>
          <button type="button" className="ed-feat" onClick={pickFeatured} aria-label={doc.featuredSrc ? '更換精選圖片' : '選擇精選圖片'}>{doc.featuredSrc ? <img src={doc.featuredSrc} alt="" /> : <span className="row"><ImagePlus size={18} />選擇圖片</span>}</button>
          {doc.featuredSrc && <button type="button" className="ed-clear" style={{ alignSelf: 'flex-start' }} onClick={() => set({ featuredMediaId: null, featuredSrc: null })}><X size={12} /> 移除精選圖片</button>}
          <div className="help">顯示在文章卡片與分享到社群時。</div>
        </div>
        <Field label="摘要" htmlFor="dp-ex" help="顯示在文章卡片與列表。留空會用內文開頭。"><textarea id="dp-ex" className="textarea" style={{ minHeight: 80 }} value={doc.excerpt ?? ''} onChange={(e) => set({ excerpt: e.target.value })} maxLength={500} /></Field>
      </>)}

      <h3>搜尋引擎（SEO）</h3>
      <Field label="SEO 標題" htmlFor="dp-st" help="留空會用標題。"><input id="dp-st" className="input" value={seoT} onChange={(e) => set({ seo: { ...doc.seo!, title: e.target.value } })} maxLength={70} /></Field>
      <div className={`ed-count${seoT.length > 60 ? ' over' : ''}`} style={{ marginTop: -10 }}>{seoT.length} / 60</div>
      <Field label="SEO 描述" htmlFor="dp-sd" help="搜尋結果標題下方的說明，建議 80～120 字。"><textarea id="dp-sd" className="textarea" style={{ minHeight: 80 }} value={seoD} onChange={(e) => set({ seo: { ...doc.seo!, description: e.target.value } })} maxLength={160} /></Field>
      <div className={`ed-count${seoD.length > 120 ? ' over' : ''}`} style={{ marginTop: -10 }}>{seoD.length} / 120</div>
      <label className="check"><input type="checkbox" checked={!!doc.seo?.noindex} onChange={(e) => set({ seo: { ...doc.seo!, noindex: e.target.checked } })} />不讓搜尋引擎收錄這{kind === 'page' ? '頁' : '篇'}</label>

      <h3>顯示</h3>
      <label className="check"><input type="checkbox" checked={!!doc.options?.hideTitle} onChange={(e) => set({ options: { ...doc.options, hideTitle: e.target.checked } })} />不顯示標題（內容裡已經有大標題時）</label>
      {kind === 'post' && <label className="check"><input type="checkbox" checked={!!doc.options?.hideAuthor} onChange={(e) => set({ options: { ...doc.options, hideAuthor: e.target.checked } })} />不顯示作者</label>}
      {kind === 'post' && <label className="check"><input type="checkbox" checked={!!doc.options?.hideDate} onChange={(e) => set({ options: { ...doc.options, hideDate: e.target.checked } })} />不顯示發布日期</label>}
      {saveAsTemplate && (<><h3>重複使用</h3><button type="button" className="ed-reset" onClick={saveAsTemplate}><LayoutTemplate size={14} />另存為{kind === 'page' ? '頁面' : '文章'}模板</button></>)}
    </div>
  )
}

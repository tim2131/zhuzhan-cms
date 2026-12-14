// 橫幅／跑馬燈項目：錯誤標在該項目的欄位上
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import type { Media } from '../../lib/types'
import { Button, Field, FormErrors, invalid, Seg, useUI } from '../../ui/ui'
import MediaPicker from '../shared/MediaPicker'
import { useCrumbs } from '../Layout'

interface Item { text: string; preText: string; alt: string; linkType: 'none' | 'url' | 'page' | 'post'; refId: number | null; url: string | null; startAt: string | null; endAt: string | null; media: { id: number; src: string } | null }
const blank = (): Item => ({ text: '', preText: '', alt: '', linkType: 'none', refId: null, url: null, startAt: null, endAt: null, media: null })

export default function FeedEdit({ type }: { type: 'banner' | 'marquee' }) {
  const { id } = useParams()
  const ui = useUI()
  const nav = useNavigate()
  const L = type === 'banner' ? '橫幅' : '跑馬燈'
  const base = type === 'banner' ? '/panel/banners' : '/panel/marquees'
  const { data } = useLoad(() => api.get<{ title: string; status: string; items: Item[]; usedIn: string[] }>(`/panel/feeds/${id}`), [id])
  const pages = useLoad(() => api.get<{ items: { id: number; title: string; status: string }[] }>('/panel/contents/lookup', { kind: 'page' }).catch(() => ({ items: [] })), [])
  const posts = useLoad(() => api.get<{ items: { id: number; title: string; status: string }[] }>('/panel/contents/lookup', { kind: 'post' }).catch(() => ({ items: [] })), [])
  const [title, setTitle] = useState(''), [status, setStatus] = useState('active')
  const [items, setItems] = useState<Item[]>([])
  const [dirty, setDirty] = useState(false)
  const [pick, setPick] = useState<number | null>(null)
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useCrumbs([{ label: L, to: base }, { label: data?.title ?? '…' }])
  useEffect(() => { if (data) { setTitle(data.title); setStatus(data.status); setItems(data.items); setDirty(false) } }, [data])
  const set = (i: number, p: Partial<Item>) => { setItems(items.map((x, k) => (k === i ? { ...x, ...p } : x))); setDirty(true) }
  const move = (i: number, d: -1 | 1) => { const n = [...items]; [n[i], n[i + d]] = [n[i + d], n[i]]; setItems(n); setDirty(true) }
  const save = async () => {
    clear()
    try {
      const r = await api.put<{ message: string }>(`/panel/feeds/${id}`, { title, status, items: items.map((i) => ({ ...i, mediaId: i.media?.id ?? null })) })
      ui.ok(r.message); setDirty(false)
    } catch (e) { take(e); ui.fail(e) }
  }
  const err = (i: number, f: string) => errors[`items.${i}.${f}`]
  return (
    <>
      <div className="page-head">
        <div><h1>{title || L}</h1><p className="desc">{data?.usedIn.length ? `正在 ${data.usedIn.join('、')} 使用。` : '還沒有放進任何頁面。'}依順序輪播，可以拖上下箭頭調整。</p></div>
        <div className="actions"><Button onClick={() => nav(base)}>返回</Button><Button variant="primary" disabled={!dirty} onClick={save}>儲存</Button></div>
      </div>
      <FormErrors errors={errors} />
      <div className="split-side" style={{ ['--side' as string]: '300px', marginTop: Object.keys(errors).length ? 16 : 0 }}>
        <div className="stack">
          {items.map((it, i) => (
            <section key={i} className="card" aria-label={`第 ${i + 1} ${type === 'banner' ? '張' : '則'}`}>
              <div className="card-h"><h3>第 {i + 1} {type === 'banner' ? '張' : '則'}</h3><span className="spacer" />
                <Button size="sm" variant="ghost" icon={<ArrowUp />} aria-label="上移" disabled={i === 0} onClick={() => move(i, -1)} />
                <Button size="sm" variant="ghost" icon={<ArrowDown />} aria-label="下移" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="刪除這一項" onClick={() => { setItems(items.filter((_, k) => k !== i)); setDirty(true) }} />
              </div>
              <div className="card-b" style={{ display: 'grid', gridTemplateColumns: type === 'banner' ? '220px minmax(0,1fr)' : '1fr', gap: 16 }}>
                {type === 'banner' && (
                  <div className="field">
                    <button type="button" className="media-tile" style={{ width: '100%', borderColor: err(i, 'mediaId') ? 'var(--danger)' : undefined }} onClick={() => setPick(i)} aria-label={it.media ? '更換圖片' : '選擇圖片'}>
                      <div className="thumb" style={{ aspectRatio: '16/7' }}>{it.media ? <img src={it.media.src} alt="" /> : <ImagePlus />}</div>
                    </button>
                    {err(i, 'mediaId') ? <div className="err">{err(i, 'mediaId')}</div> : <div className="help">建議 1920 × 720 以上</div>}
                  </div>
                )}
                <div className="stack" style={{ gap: 12 }}>
                  {type === 'banner' ? (<>
                    <Field label="替代文字" required htmlFor={`fi-a${i}`} error={err(i, 'alt')}><input id={`fi-a${i}`} className="input" value={it.alt} onChange={(e) => set(i, { alt: e.target.value })} placeholder="描述圖片內容" {...invalid(errors, `items.${i}.alt`)} /></Field>
                    <Field label="圖上文字" htmlFor={`fi-p${i}`} help="顯示在圖片下方的標題，可以留空。"><input id={`fi-p${i}`} className="input" value={it.preText} onChange={(e) => set(i, { preText: e.target.value })} maxLength={120} /></Field>
                  </>) : <Field label="公告文字" required htmlFor={`fi-t${i}`} error={err(i, 'text')}><input id={`fi-t${i}`} className="input" value={it.text} onChange={(e) => set(i, { text: e.target.value })} maxLength={300} {...invalid(errors, `items.${i}.text`)} /></Field>}
                  <Field label="點了連到"><Seg label="連結" value={it.linkType} onChange={(v) => set(i, { linkType: v, refId: null })} options={[{ value: 'none', label: '不連結' }, { value: 'page', label: '頁面' }, { value: 'post', label: '文章' }, { value: 'url', label: '網址' }]} /></Field>
                  {it.linkType === 'url' && <Field htmlFor={`fi-u${i}`} error={err(i, 'url')}><input id={`fi-u${i}`} className="input" aria-label="網址" value={it.url ?? ''} onChange={(e) => set(i, { url: e.target.value })} placeholder="https:// 或 /頁面代稱" {...invalid(errors, `items.${i}.url`)} /></Field>}
                  {(it.linkType === 'page' || it.linkType === 'post') && (
                    <Field htmlFor={`fi-r${i}`} error={err(i, 'refId')}>
                      <select id={`fi-r${i}`} className="select" aria-label={`選擇${it.linkType === 'page' ? '頁面' : '文章'}`} value={it.refId ?? ''} onChange={(e) => set(i, { refId: Number(e.target.value) || null })} {...invalid(errors, `items.${i}.refId`)}>
                        <option value="">請選擇</option>{(it.linkType === 'page' ? pages : posts).data?.items.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
                      </select>
                    </Field>
                  )}
                  <div className="grid-2" style={{ gap: 8 }}>
                    <Field label="開始日期" htmlFor={`fi-s${i}`}><input id={`fi-s${i}`} className="input" type="date" value={it.startAt ?? ''} max={it.endAt ?? undefined} onChange={(e) => set(i, { startAt: e.target.value || null })} /></Field>
                    <Field label="結束日期" htmlFor={`fi-e${i}`} error={err(i, 'endAt')}><input id={`fi-e${i}`} className="input" type="date" value={it.endAt ?? ''} min={it.startAt ?? undefined} onChange={(e) => set(i, { endAt: e.target.value || null })} /></Field>
                  </div>
                </div>
              </div>
            </section>
          ))}
          <Button icon={<Plus />} onClick={() => { setItems([...items, blank()]); setDirty(true) }} disabled={items.length >= 20}>新增一{type === 'banner' ? '張' : '則'}</Button>
        </div>
        <section className="card">
          <div className="card-h"><h2>設定</h2></div>
          <div className="card-b stack">
            <Field label="名稱" htmlFor="fd-t" error={errors.title}><input id="fd-t" className="input" value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true) }} {...invalid(errors, 'title')} /></Field>
            <Field label="狀態"><Seg label="狀態" value={status} onChange={(v) => { setStatus(v); setDirty(true) }} options={[{ value: 'active', label: '啟用' }, { value: 'disabled', label: '停用' }]} /></Field>
            <div className="help">沒變動時按儲存不會留下操作記錄。設定了日期的項目只在期間內顯示。</div>
          </div>
        </section>
      </div>
      {pick !== null && <MediaPicker onClose={() => setPick(null)} onPick={(m: Media) => set(pick, { media: { id: m.id, src: m.src }, alt: items[pick].alt || m.alt })} />}
    </>
  )
}

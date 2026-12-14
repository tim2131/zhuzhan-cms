// 媒體庫：拖曳上傳（列出可上傳格式）、篩選、詳細資料、裁切（另存或覆蓋）、刪除前顯示使用位置
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Copy, Crop, FileAudio, FileText, FileVideo, ImageIcon, ImageOff, Search, Trash2, Upload, X } from 'lucide-react'
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES } from '@zz/shared'
import { api, ApiError } from '../../lib/api'
import { useDebounced, useErrors, useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Media, Term } from '../../lib/types'
import { Button, bytes, DialogHead, Empty, Field, fmt, invalid, Modal, Pager, Seg, useUI } from '../../ui/ui'
import { uploadFile } from '../shared/MediaPicker'
import { useCrumbs } from '../Layout'

const GROUP_ICON: Record<string, React.ReactNode> = { 文件: <FileText />, 文字: <FileText />, 音訊: <FileAudio />, 影片: <FileVideo /> }

export default function MediaPage() {
  useCrumbs([{ label: '媒體庫' }])
  const { can } = useSession()
  const ui = useUI()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [group, setGroup] = useState('')
  const [category, setCategory] = useState('')
  const [noalt, setNoalt] = useState(sp.get('noalt') === '1')
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState<number[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [uploading, setUploading] = useState(sp.get('upload') === '1')
  useEffect(() => { setPage(1) }, [dq, group, category, noalt])
  const { data, reload } = useLoad(() => api.get<{ items: Media[]; total: number; page: number; per: number }>('/panel/media', { q: dq, group, category, noalt: noalt ? 1 : undefined, page, per: 40 }), [dq, group, category, noalt, page])
  const cats = useLoad(() => api.get<{ items: Term[] }>('/panel/terms', { taxonomy: 'media_category' }), [])

  const del = async (ids: number[], force = false): Promise<void> => {
    if (!force && !(await ui.confirm({ title: `刪除 ${ids.length} 個檔案？`, body: '刪除後無法復原。', confirm: '刪除', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/media/delete', { ids, force }); ui.ok(r.message); setSel([]); setOpen(null); await reload() }
    catch (e) {
      if (e instanceof ApiError && e.code === 'IN_USE') {
        const list = e.details as { name: string; usage: string[] }[]
        if (await ui.confirm({ title: '檔案正在使用中', body: <><p>{e.message}：</p><ul>{list.map((x) => <li key={x.name}><b>{x.name}</b>：{x.usage.join('、')}</li>)}</ul></>, confirm: '仍要刪除', tone: 'danger' })) return del(ids, true)
      } else ui.fail(e)
    }
  }
  return (
    <>
      <div className="page-head">
        <div><h1>媒體庫</h1><p className="desc">網站用到的圖片與檔案。圖片請填寫替代文字，視障朋友才知道圖片在說什麼。</p></div>
        <div className="actions">{can('media.upload') && <Button variant="primary" icon={<Upload />} onClick={() => setUploading(true)}>上傳檔案</Button>}</div>
      </div>
      <div className="card">
        <div className="toolbar">
          <div className="search"><Search /><label className="sr-only" htmlFor="md-q">搜尋</label><input id="md-q" className="input input-sm" placeholder="搜尋檔名或替代文字" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Seg label="類型" value={group} onChange={setGroup} options={[{ value: '', label: '全部' }, { value: '圖片', label: '圖片' }, { value: '文件', label: '文件' }, { value: '音訊', label: '音訊' }, { value: '影片', label: '影片' }]} />
          <label className="sr-only" htmlFor="md-cat">分類</label>
          <select id="md-cat" className="select input-sm" style={{ width: 'auto' }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">所有分類</option><option value="none">未分類</option>{cats.data?.items.filter((c) => c.slug !== 'uncategorized').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label className="check" style={{ fontSize: 13 }}><input type="checkbox" checked={noalt} onChange={(e) => { setNoalt(e.target.checked); setSp(e.target.checked ? { noalt: '1' } : {}) }} />只看缺替代文字的圖片</label>
        </div>
        {data && !data.items.length ? <Empty icon={<ImageOff />} title={noalt ? '每張圖片都有替代文字了' : dq ? `找不到「${dq}」` : '還沒有檔案'} /> : (
          <div className="media-grid">
            {data?.items.map((m) => (
              <div key={m.id} className={`media-tile${sel.includes(m.id) ? ' is-selected' : ''}`}>
                <button type="button" style={{ all: 'unset', display: 'block', cursor: 'pointer', width: '100%' }} onClick={() => setOpen(m.id)} aria-label={`查看「${m.name}」`}>
                  <div className="thumb">{m.mime.startsWith('image/') ? <img src={m.src} alt="" loading="lazy" /> : GROUP_ICON[m.group] ?? <FileText />}</div>
                  <div className="meta"><div className="n truncate">{m.name}</div><div className="muted num" style={{ fontSize: 11.5 }}>{m.width ? `${m.width}×${m.height}・` : ''}{bytes(m.size)}</div></div>
                </button>
                <label className="pick check" style={{ background: 'var(--surface)', borderRadius: 4, padding: 2 }}><input type="checkbox" aria-label={`選取「${m.name}」`} checked={sel.includes(m.id)} onChange={(e) => setSel(e.target.checked ? [...sel, m.id] : sel.filter((x) => x !== m.id))} /></label>
                {m.mime.startsWith('image/') && !m.alt && <span className="flag badge warn no-dot">缺替代文字</span>}
              </div>
            ))}
          </div>
        )}
        {data && <Pager page={data.page} per={data.per} total={data.total} onPage={setPage} />}
      </div>
      <div className={`bulkbar${sel.length ? ' is-open' : ''}`} role="region" aria-label="批次操作"><span className="count">已選 {sel.length} 個</span><Button size="sm" className="danger" icon={<Trash2 />} onClick={() => del(sel)}>刪除</Button><Button size="sm" onClick={() => setSel([])}>取消選取</Button></div>
      {uploading && <UploadDialog cats={cats.data?.items ?? []} onClose={() => { setUploading(false); setSp({}) }} onDone={reload} />}
      {open && <Detail id={open} cats={cats.data?.items ?? []} onClose={() => setOpen(null)} onChanged={reload} onDelete={(id) => del([id])} />}
    </>
  )
}

/** 上傳：可以一次拖很多個；成功的列在清單，失敗的用提示列說明原因 */
function UploadDialog({ cats, onClose, onDone }: { cats: Term[]; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const [over, setOver] = useState(false)
  const [cat, setCat] = useState<number | ''>('')
  const [done, setDone] = useState<Media[]>([])
  const [fails, setFails] = useState<{ name: string; msg: string }[]>([])
  const [busy, setBusy] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const go = async (files: FileList | File[]) => {
    const list = [...files]
    setBusy((b) => b + list.length)
    for (const f of list) {
      try { const r = await uploadFile(f, { categoryId: cat || null }); setDone((d) => [r.item, ...d]) }
      catch (e) { setFails((x) => [...x, { name: f.name, msg: e instanceof Error ? e.message : '上傳失敗' }]) }
      finally { setBusy((b) => b - 1) }
    }
    onDone()
  }
  const groups = [...new Set(UPLOAD_TYPES.map((t) => t.group))]
  return (
    <Modal onClose={onClose} size="lg" labelledBy="up-t">
      <DialogHead id="up-t" title="上傳檔案" desc={`單檔上限 ${UPLOAD_MAX_BYTES / 1024 / 1024} MB。系統會依檔案內容判斷格式，副檔名和內容不符的檔案會被拒收。`} onClose={onClose} />
      <div className="dialog-b stack">
        <div className="row wrap"><label className="label" htmlFor="up-cat">上傳到分類</label><select id="up-cat" className="select input-sm" style={{ width: 'auto' }} value={cat} onChange={(e) => setCat(e.target.value ? +e.target.value : '')}><option value="">未分類</option>{cats.filter((c) => c.slug !== 'uncategorized').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className={`dropzone${over ? ' is-over' : ''}`} role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click() }}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void go(e.dataTransfer.files) }}>
          <Upload /><p style={{ marginTop: 8 }}><b>把檔案拖到這裡</b>，或點一下選擇檔案</p>{busy > 0 && <p className="num">上傳中…還有 {busy} 個</p>}
          <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files) void go(e.target.files); e.target.value = '' }} />
        </div>
        {fails.map((f, i) => <div key={i} className="notice danger" role="alert"><X /><span><b>{f.name}</b>：{f.msg}</span></div>)}
        {done.length > 0 && <div><div className="section-title">已上傳 {done.length} 個</div>{done.map((m) => <div key={m.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>{m.mime.startsWith('image/') ? <img src={m.src} alt="" style={{ width: 40, height: 30, objectFit: 'cover', borderRadius: 4 }} /> : <FileText size={18} />}<span className="truncate" style={{ flex: 1 }}>{m.name}</span>{m.mime.startsWith('image/') && <span className="badge warn no-dot">記得補替代文字</span>}</div>)}</div>}
        <details><summary style={{ cursor: 'pointer', fontWeight: 600 }}>可以上傳的格式</summary>
          <div className="table-wrap" style={{ marginTop: 8 }}><table className="table"><thead><tr><th>類別</th><th>副檔名</th><th>MIME 類型</th></tr></thead><tbody>
            {groups.map((g) => UPLOAD_TYPES.filter((t) => t.group === g).map((t, i) => <tr key={t.mime}><td>{i === 0 ? g : ''}</td><td className="mono">{t.ext.map((e) => `.${e}`).join(' ')}</td><td className="mono muted" style={{ fontSize: 12 }}>{t.mime}</td></tr>))}
          </tbody></table></div>
          <p className="help" style={{ marginTop: 8 }}>不收 BMP（檔案大、不能線上編輯）與 SVG（可能夾帶程式碼）。BMP 請轉成 PNG 或 JPG。</p>
        </details>
      </div>
      <div className="dialog-f"><Button variant="primary" onClick={onClose} disabled={busy > 0}>{busy > 0 ? '上傳中…' : '完成'}</Button></div>
    </Modal>
  )
}

function Detail({ id, cats, onClose, onChanged, onDelete }: { id: number; cats: Term[]; onClose: () => void; onChanged: () => void; onDelete: (id: number) => void }) {
  const ui = useUI()
  const { data, reload } = useLoad(() => api.get<Media & { usage: string[]; canEdit: boolean }>(`/panel/media/${id}`), [id])
  const [f, setF] = useState<{ name: string; alt: string; caption: string; categoryId: number | null } | null>(null)
  const [crop, setCrop] = useState(false)
  const { errors, take, clear } = useErrors()
  useEffect(() => { if (data) setF({ name: data.name, alt: data.alt, caption: data.caption, categoryId: data.category?.id ?? null }) }, [data])
  if (!data || !f) return null
  const img = data.mime.startsWith('image/')
  const save = async () => { clear(); try { const r = await api.put<{ message: string }>(`/panel/media/${id}`, f); ui.ok(r.message); onChanged(); await reload() } catch (e) { take(e); ui.fail(e) } }
  return (
    <Modal onClose={onClose} size="lg" labelledBy="md-t">
      <DialogHead id="md-t" title="檔案資訊" onClose={onClose} />
      <div className="dialog-b split-2">
        <div className="stack">
          <div style={{ background: 'var(--surface-2)', borderRadius: 10, display: 'grid', placeItems: 'center', minHeight: 200, overflow: 'hidden' }}>
            {img ? <img src={data.src} alt={data.alt} style={{ maxHeight: 320, objectFit: 'contain' }} /> : data.mime.startsWith('audio/') ? <audio controls src={data.src} style={{ width: '90%' }} /> : data.mime.startsWith('video/') ? <video controls src={data.src} style={{ maxHeight: 300 }} /> : <FileText size={48} className="faint" />}
          </div>
          <dl className="muted" style={{ margin: 0, fontSize: 13, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
            <dt>格式</dt><dd className="mono" style={{ margin: 0 }}>{data.mime}</dd><dt>大小</dt><dd className="num" style={{ margin: 0 }}>{bytes(data.size)}{data.width ? `・${data.width}×${data.height}` : ''}</dd>
            <dt>上傳者</dt><dd style={{ margin: 0 }}>{data.uploader.name}</dd><dt>上傳時間</dt><dd className="num" style={{ margin: 0 }}>{fmt(data.createdAt, true)}</dd>
          </dl>
          <div className="row wrap">
            <Button size="sm" icon={<Copy />} onClick={async () => { try { await navigator.clipboard.writeText(location.origin + data.src); ui.ok('已複製網址') } catch { ui.toast('error', '無法複製，請手動選取網址') } }}>複製網址</Button>
            {img && data.canEdit && /jpeg|png|webp/.test(data.mime) && <Button size="sm" icon={<Crop />} onClick={() => setCrop(true)}>裁切</Button>}
          </div>
          <div><div className="section-title">使用位置</div>{data.usage.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{data.usage.map((u) => <li key={u}>{u}</li>)}</ul> : <p className="muted">目前沒有內容用到這個檔案。</p>}</div>
        </div>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Field label="檔名" htmlFor="md-name" error={errors.name} help="會成為下載時的檔名。不能改副檔名，也不能有斜線。"><input id="md-name" className="input" value={f.name} disabled={!data.canEdit} onChange={(e) => setF({ ...f, name: e.target.value })} {...invalid(errors, 'name')} /></Field>
          {img && <Field label="替代文字" htmlFor="md-alt" help="描述圖片的內容與目的，例如「學生在操場種樹」。純裝飾的圖片可以留空。"><textarea id="md-alt" className="textarea" style={{ minHeight: 72 }} value={f.alt} disabled={!data.canEdit} onChange={(e) => setF({ ...f, alt: e.target.value })} maxLength={200} /></Field>}
          <Field label="說明" htmlFor="md-cap"><textarea id="md-cap" className="textarea" style={{ minHeight: 60 }} value={f.caption} disabled={!data.canEdit} onChange={(e) => setF({ ...f, caption: e.target.value })} maxLength={300} /></Field>
          <Field label="分類" htmlFor="md-c"><select id="md-c" className="select" value={f.categoryId ?? ''} disabled={!data.canEdit} onChange={(e) => setF({ ...f, categoryId: e.target.value ? +e.target.value : null })}><option value="">未分類</option>{cats.filter((c) => c.slug !== 'uncategorized').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {!data.canEdit && <div className="help">這是其他人上傳的檔案，你只能查看。</div>}
          <button type="submit" hidden />
        </form>
      </div>
      <div className="dialog-f">
        {data.canEdit && <Button variant="ghost" icon={<Trash2 />} style={{ marginRight: 'auto', color: 'var(--danger)' }} onClick={() => onDelete(id)}>刪除</Button>}
        <Button onClick={onClose}>關閉</Button>{data.canEdit && <Button variant="primary" onClick={save}>儲存</Button>}
      </div>
      {crop && <Cropper media={data} onClose={() => setCrop(false)} onDone={async () => { setCrop(false); onChanged(); await reload() }} />}
    </Modal>
  )
}

/** 裁切：拖曳選框、選比例，存成新檔或覆蓋原檔 */
function Cropper({ media, onClose, onDone }: { media: Media; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const imgRef = useRef<HTMLImageElement>(null)
  const [ratio, setRatio] = useState<string>('free')
  const [box, setBox] = useState({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }) // 0～1 的相對座標
  const drag = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; b: typeof box } | null>(null)
  const nat = { w: media.width ?? 1, h: media.height ?? 1 }
  const applyRatio = (r: string, b = box) => {
    if (r === 'free') return b
    const [a, c] = r.split(':').map(Number)
    const target = (a / c) * (nat.h / nat.w) // 相對座標下的寬高比
    let w = b.w, h = w / target
    if (h > 1 - b.y) { h = 1 - b.y; w = h * target }
    return { ...b, w: Math.min(w, 1 - b.x), h }
  }
  useEffect(() => { setBox((b) => applyRatio(ratio, b)) }, [ratio]) // eslint-disable-line react-hooks/exhaustive-deps
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; const img = imgRef.current; if (!d || !img) return
    const r = img.getBoundingClientRect(); const dx = (e.clientX - d.sx) / r.width, dy = (e.clientY - d.sy) / r.height
    if (d.mode === 'move') setBox({ ...d.b, x: Math.min(Math.max(0, d.b.x + dx), 1 - d.b.w), y: Math.min(Math.max(0, d.b.y + dy), 1 - d.b.h) })
    else setBox(applyRatio(ratio, { ...d.b, w: Math.min(Math.max(0.05, d.b.w + dx), 1 - d.b.x), h: Math.min(Math.max(0.05, d.b.h + dy), 1 - d.b.y) }))
  }
  const out = async (replace: boolean) => {
    const img = imgRef.current!
    const c = document.createElement('canvas')
    c.width = Math.round(box.w * img.naturalWidth); c.height = Math.round(box.h * img.naturalHeight)
    c.getContext('2d')!.drawImage(img, box.x * img.naturalWidth, box.y * img.naturalHeight, c.width, c.height, 0, 0, c.width, c.height)
    const mime = media.mime === 'image/png' ? 'image/png' : media.mime === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), mime, 0.9))
    const base = media.name.replace(/\.[^.]+$/, ''), ext = media.name.split('.').pop()
    const file = new File([blob], replace ? media.name : `${base}-裁切.${ext}`, { type: mime })
    try { const r = await uploadFile(file, replace ? { replaceId: media.id } : { categoryId: media.category?.id ?? null, alt: media.alt }); ui.ok(replace ? r.message : `已另存為「${file.name}」`); onDone() } catch (e) { e instanceof ApiError ? ui.fail(e) : ui.toast('error', String(e)) }
  }
  const px = (v: number) => `${(v * 100).toFixed(2)}%`
  return (
    <Modal onClose={onClose} size="lg" labelledBy="cr-t">
      <DialogHead id="cr-t" title="裁切圖片" desc="拖曳框框移動位置，拖右下角調整大小。" onClose={onClose} />
      <div className="dialog-b stack">
        <Seg label="比例" value={ratio} onChange={setRatio} options={[{ value: 'free', label: '自由' }, { value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: '1:1', label: '1:1' }]} />
        <div style={{ position: 'relative', alignSelf: 'center', touchAction: 'none', userSelect: 'none' }} onPointerMove={onMove} onPointerUp={() => { drag.current = null }} onPointerLeave={() => { drag.current = null }}>
          <img ref={imgRef} src={media.src} alt={media.alt} style={{ display: 'block', maxHeight: 420, maxWidth: '100%' }} draggable={false} />
          <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.5)', clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${px(box.x)} ${px(box.y)},${px(box.x)} ${px(box.y + box.h)},${px(box.x + box.w)} ${px(box.y + box.h)},${px(box.x + box.w)} ${px(box.y)},${px(box.x)} ${px(box.y)})` }} />
          <div role="presentation" style={{ position: 'absolute', left: px(box.x), top: px(box.y), width: px(box.w), height: px(box.h), border: '2px solid #fff', boxShadow: '0 0 0 1px rgba(0,0,0,.4)', cursor: 'move' }} onPointerDown={(e) => { drag.current = { mode: 'move', sx: e.clientX, sy: e.clientY, b: box }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId) }}>
            <span style={{ position: 'absolute', right: -7, bottom: -7, width: 14, height: 14, background: '#fff', borderRadius: 3, cursor: 'nwse-resize' }} onPointerDown={(e) => { e.stopPropagation(); drag.current = { mode: 'size', sx: e.clientX, sy: e.clientY, b: box } }} />
          </div>
        </div>
        <div className="help num" style={{ textAlign: 'center' }}>裁切後 {Math.round(box.w * nat.w)} × {Math.round(box.h * nat.h)} px</div>
      </div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button onClick={() => out(true)}>覆蓋原圖</Button><Button variant="primary" icon={<ImageIcon />} onClick={() => out(false)}>另存新檔</Button></div>
    </Modal>
  )
}

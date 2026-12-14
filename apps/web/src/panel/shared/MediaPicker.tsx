// 媒體選擇器：編輯器換圖、精選圖片、橫幅共用；可以直接上傳，以最新的查詢為準
import { useRef, useState } from 'react'
import { FileText, ImagePlus, Search, Upload } from 'lucide-react'
import { UPLOAD_MAX_BYTES } from '@zz/shared'
import { api } from '../../lib/api'
import { useDebounced, useLoad } from '../../lib/hooks'
import type { Media } from '../../lib/types'
import { Button, DialogHead, Empty, Modal, useUI } from '../../ui/ui'

export async function uploadFile(file: File, opts: { categoryId?: number | null; replaceId?: number; alt?: string } = {}) {
  if (file.size > UPLOAD_MAX_BYTES) throw new Error(`「${file.name}」超過 ${UPLOAD_MAX_BYTES / 1024 / 1024} MB，請壓縮後再上傳`)
  const h: Record<string, string> = { 'x-filename': encodeURIComponent(file.name) }
  if (opts.categoryId) h['x-category-id'] = String(opts.categoryId)
  if (opts.replaceId) h['x-replace-id'] = String(opts.replaceId)
  if (opts.alt) h['x-alt'] = encodeURIComponent(opts.alt)
  return api.upload<{ item: Media; message: string }>('/panel/media/upload', file, h)
}

export default function MediaPicker({ onPick, onClose, accept = 'image', title = '選擇圖片' }: { onPick: (m: Media) => void; onClose: () => void; accept?: 'image' | 'any'; title?: string }) {
  const ui = useUI()
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [sel, setSel] = useState<Media | null>(null)
  const [alt, setAlt] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const { data, reload } = useLoad(() => api.get<{ items: Media[] }>('/panel/media', { q: dq, group: accept === 'image' ? '圖片' : undefined, per: 60 }), [dq, accept])
  const upload = async (f: File) => {
    try { const r = await uploadFile(f); ui.ok(r.message); await reload(); setSel(r.item); setAlt(r.item.alt) } catch (e) { e instanceof Error && !('status' in e) ? ui.toast('error', e.message) : ui.fail(e) }
  }
  const pick = async () => {
    if (!sel) return
    // 替代文字有改就順便存回媒體庫
    if (sel.mime.startsWith('image/') && alt !== sel.alt) { try { await api.put(`/panel/media/${sel.id}`, { name: sel.name, alt, caption: sel.caption, categoryId: sel.category?.id ?? null }) } catch { /* 沒有編輯權限時只用在這裡 */ } }
    onPick({ ...sel, alt }); onClose()
  }
  return (
    <Modal onClose={onClose} size="xl" labelledBy="mp-t">
      <DialogHead id="mp-t" title={title} onClose={onClose} />
      <div className="toolbar" style={{ borderTop: '1px solid var(--line)' }}>
        <div className="search"><Search /><label className="sr-only" htmlFor="mp-q">搜尋檔名</label><input id="mp-q" className="input input-sm" placeholder="搜尋檔名或替代文字" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="spacer" />
        <input ref={file} type="file" hidden accept={accept === 'image' ? 'image/jpeg,image/png,image/gif,image/webp' : undefined} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }} />
        <Button size="sm" icon={<Upload />} onClick={() => file.current?.click()}>上傳新檔案</Button>
      </div>
      <div className="dialog-b" style={{ padding: 0, display: 'grid', gridTemplateColumns: sel ? 'minmax(0,1fr) 280px' : '1fr', minHeight: 360 }}>
        <div style={{ overflowY: 'auto', maxHeight: '60vh' }}>
          {data && !data.items.length ? <Empty icon={<ImagePlus />} title="沒有符合的檔案">可以直接上傳新檔案。</Empty> : (
            <div className="media-grid">
              {data?.items.map((m) => (
                <button key={m.id} type="button" className={`media-tile${sel?.id === m.id ? ' is-selected' : ''}`} aria-pressed={sel?.id === m.id} onClick={() => { setSel(m); setAlt(m.alt) }} onDoubleClick={() => { setSel(m); setAlt(m.alt); void pick() }}>
                  <div className="thumb">{m.mime.startsWith('image/') ? <img src={m.src} alt="" loading="lazy" /> : <FileText />}</div>
                  <div className="meta"><div className="n truncate">{m.name}</div>{m.mime.startsWith('image/') && !m.alt && <div style={{ color: 'var(--warn)', fontSize: 11.5 }}>缺替代文字</div>}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        {sel && (
          <aside style={{ borderLeft: '1px solid var(--line)', padding: 16 }} className="stack">
            {sel.mime.startsWith('image/') && <img src={sel.src} alt="" style={{ borderRadius: 8, maxHeight: 180, objectFit: 'contain', background: 'var(--surface-2)' }} />}
            <div><b style={{ wordBreak: 'break-all' }}>{sel.name}</b><div className="help num">{sel.width && sel.height ? `${sel.width} × ${sel.height}・` : ''}{Math.round(sel.size / 1024)} KB</div></div>
            {sel.mime.startsWith('image/') && (
              <div className="field">
                <label className="label" htmlFor="mp-alt">替代文字</label>
                <textarea id="mp-alt" className="textarea" style={{ minHeight: 72 }} value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="描述圖片內容，例如「學生在操場植樹」" />
                <div className="help">視障朋友用報讀軟體時會聽到這段文字。純裝飾的圖片可以留空。</div>
              </div>
            )}
          </aside>
        )}
      </div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!sel} onClick={pick}>使用這個檔案</Button></div>
    </Modal>
  )
}

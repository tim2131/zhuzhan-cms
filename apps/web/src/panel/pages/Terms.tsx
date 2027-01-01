// 文章分類、文章標籤、媒體分類（「未分類」「最新消息」不能刪除、代稱不能改）
import { useState } from 'react'
import { Link } from 'react-router'
import { FolderTree, Lock, PenLine, Plus, Search, Trash2 } from 'lucide-react'
import { toSlug } from '@zz/shared'
import { api } from '../../lib/api'
import { useDebounced, useErrors, useLoad } from '../../lib/hooks'
import type { Term } from '../../lib/types'
import { Button, DialogHead, Empty, Field, FormErrors, invalid, Modal, SkeletonRows, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

type Tax = 'post_category' | 'post_tag' | 'media_category'
const LABEL: Record<Tax, string> = { post_category: '文章分類', post_tag: '文章標籤', media_category: '媒體分類' }

export default function Terms() {
  const ui = useUI()
  const [tax, setTax] = useState<Tax>('post_category')
  useCrumbs([{ label: '分類與標籤' }, { label: LABEL[tax] }])
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [sel, setSel] = useState<number[]>([])
  const [edit, setEdit] = useState<Term | 'new' | null>(null)
  const { data, loading, reload } = useLoad(() => api.get<{ items: Term[] }>('/panel/terms', { taxonomy: tax, q: dq }), [tax, dq])
  const items = data?.items ?? []
  const del = async (ids: number[]) => {
    const names = items.filter((i) => ids.includes(i.id))
    const movable = tax === 'post_category' ? '分類裡的文章會改歸到「未分類」。' : tax === 'media_category' ? '分類裡的檔案會變成未分類。' : '文章上的這個標籤會一併移除。'
    if (!(await ui.confirm({ title: `刪除 ${ids.length} 個${LABEL[tax]}？`, body: <>{names.map((n) => `「${n.name}」`).join('')}<br />{movable}</>, confirm: '刪除', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/terms/delete', { ids }); ui.ok(r.message); setSel([]); await reload() } catch (e) { ui.fail(e) }
  }
  const listUrl = (t: Term) => (tax === 'media_category' ? `/panel/media?category=${t.id}` : tax === 'post_tag' ? `/panel/posts?tag=${t.id}` : `/panel/posts?category=${t.id}`)
  return (
    <>
      <div className="page-head">
        <div><h1>分類與標籤</h1><p className="desc">分類決定文章出現在哪個列表（例如「最新消息」）；標籤是補充的關鍵字，方便訪客找相關文章。</p></div>
        <div className="actions"><Button variant="primary" icon={<Plus />} onClick={() => setEdit('new')}>新增{LABEL[tax]}</Button></div>
      </div>
      <div className="card">
        <div className="tabs" role="tablist" style={{ padding: '0 10px' }}>{(Object.keys(LABEL) as Tax[]).map((t) => <button key={t} role="tab" className="tab" aria-selected={tax === t} onClick={() => { setTax(t); setSel([]); setQ('') }}>{LABEL[t]}</button>)}</div>
        <div className="toolbar"><div className="search"><Search /><label className="sr-only" htmlFor="tm-q">搜尋</label><input id="tm-q" className="input input-sm" placeholder="搜尋名稱或代稱" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        <div className="table-wrap"><table className="table as-list">
          <thead><tr><th className="col-check"><input type="checkbox" aria-label="全選" checked={!!items.length && items.filter((i) => !i.locked).every((i) => sel.includes(i.id))} onChange={(e) => setSel(e.target.checked ? items.filter((i) => !i.locked).map((i) => i.id) : [])} /></th><th className="cell-main">名稱</th><th className="hide-sm">代稱</th><th className="hide-sm">說明</th><th className="cell-sub" style={{ textAlign: 'right' }}>數量</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
          <tbody>
            {loading && !data ? <SkeletonRows cols={6} /> : items.map((t) => (
              <tr key={t.id} className={sel.includes(t.id) ? 'is-selected' : ''}>
                <td className="col-check">{t.locked ? <Lock size={14} className="faint" aria-label="系統保留，不能刪除" /> : <input type="checkbox" aria-label={`選取「${t.name}」`} checked={sel.includes(t.id)} onChange={(e) => setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} />}</td>
                <td className="title-cell cell-main">{t.name}{t.locked ? <span className="badge no-dot" style={{ marginLeft: 8, height: 20 }} title={t.lockReason ?? ''}>系統保留</span> : null}</td>
                <td className="mono muted hide-sm">{t.slug}</td>
                <td className="muted hide-sm" style={{ maxWidth: 320 }}><span className="truncate" style={{ display: 'block' }}>{t.description || '—'}</span></td>
                <td style={{ textAlign: 'right' }} className="num cell-sub"><Link to={listUrl(t)}>{t.count}<span className="only-sm"> 筆內容</span></Link></td>
                <td className="col-actions"><div className="row-actions">
                  <Button size="sm" variant="ghost" icon={<PenLine />} onClick={() => setEdit(t)}>編輯</Button>
                  {!t.locked && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`刪除「${t.name}」`} onClick={() => del([t.id])} />}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !items.length && <Empty icon={<FolderTree />} title={dq ? `找不到「${dq}」` : `還沒有${LABEL[tax]}`} />}
        </div>
      </div>
      <div className={`bulkbar${sel.length ? ' is-open' : ''}`} role="region" aria-label="批次操作"><span className="count">已選 {sel.length} 個</span><Button size="sm" className="danger" icon={<Trash2 />} onClick={() => del(sel)}>刪除</Button><Button size="sm" onClick={() => setSel([])}>取消選取</Button></div>
      {edit && <TermDialog tax={tax} term={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await reload() }} />}
    </>
  )
}

function TermDialog({ tax, term, onClose, onDone }: { tax: Tax; term: Term | null; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const [name, setName] = useState(term?.name ?? ''), [slug, setSlug] = useState(term?.slug ?? ''), [desc, setDesc] = useState(term?.description ?? '')
  const { errors, setErrors, take } = useErrors()
  const go = async () => {
    if (!name.trim()) { setErrors({ name: '請輸入名稱' }); return }
    try {
      const body = { taxonomy: tax, name, slug: term?.locked ? undefined : slug || undefined, description: desc }
      const r = term ? await api.put<{ message: string }>(`/panel/terms/${term.id}`, body) : await api.post<{ message: string }>('/panel/terms', body)
      ui.ok(r.message); onDone()
    } catch (e) { take(e); ui.fail(e) }
  }
  return (
    <Modal onClose={onClose} labelledBy="te-t">
      <DialogHead id="te-t" title={term ? `編輯${LABEL[tax]}` : `新增${LABEL[tax]}`} onClose={onClose} />
      <form className="dialog-b stack" onSubmit={(e) => { e.preventDefault(); void go() }} noValidate>
        <FormErrors errors={Object.keys(errors).length > 1 ? errors : {}} />
        <Field label="名稱" required htmlFor="te-n" error={errors.name}><input id="te-n" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} {...invalid(errors, 'name')} /></Field>
        <Field label="代稱" htmlFor="te-s" error={errors.slug} help={term?.locked ? term.lockReason : `用在網址，例如 /news?category=${slug || toSlug(name) || 'example'}。留空會用名稱。`}>
          <input id="te-s" className="input" value={slug} disabled={!!term?.locked} placeholder={toSlug(name)} onChange={(e) => setSlug(e.target.value)} onBlur={(e) => setSlug(toSlug(e.target.value))} {...invalid(errors, 'slug')} />
        </Field>
        <Field label="內容說明" htmlFor="te-d" help="選填。分類頁的標題下方會顯示這段說明。"><textarea id="te-d" className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={200} /></Field>
        <button type="submit" hidden />
      </form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go}>{term ? '儲存' : '新增'}</Button></div>
    </Modal>
  )
}

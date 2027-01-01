// 頁面模板、文章模板：新增頁面或文章時可以從模板開始
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Copy, Eye, History, Layers, MoreHorizontal, PenLine, Plus, Search, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useDebounced, useErrors, useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Body } from '../../lib/types'
import { ago, Button, DialogHead, Empty, Field, invalid, Menu, Modal, SkeletonRows, useUI } from '../../ui/ui'
import RenderFrame from '../../site/RenderFrame'
import { useCrumbs } from '../Layout'

interface Tpl { id: number; type: 'page' | 'post'; name: string; description: string; status: string; author: string; authorId: number | null; updatedAt: string }

export default function Templates() {
  const { can, me } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  const [type, setType] = useState<'page' | 'post'>(can('page.template') ? 'page' : 'post')
  useCrumbs([{ label: '模板' }])
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [sel, setSel] = useState<number[]>([])
  const [creating, setCreating] = useState(false)
  const [preview, setPreview] = useState<Tpl | null>(null)
  const { data, loading, reload } = useLoad(() => api.get<{ items: Tpl[] }>('/panel/templates', { type, q: dq }), [type, dq])
  const items = data?.items ?? []
  const mineOk = (t: Tpl) => t.authorId === me!.id || can('content.others')
  const status = async (ids: number[], s: 'active' | 'disabled') => { try { const r = await api.post<{ message: string }>('/panel/templates/status', { ids, status: s }); ui.ok(r.message); setSel([]); await reload() } catch (e) { ui.fail(e) } }
  const del = async (ids: number[]) => {
    if (!(await ui.confirm({ title: `刪除 ${ids.length} 個模板？`, body: '已經用模板建立的頁面與文章不受影響。模板的修訂版本會一併刪除，無法復原。', confirm: '刪除', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/templates/delete', { ids }); ui.ok(r.message); setSel([]); await reload() } catch (e) { ui.fail(e) }
  }
  const dup = async (t: Tpl) => { try { const r = await api.post<{ message: string }>(`/panel/templates/${t.id}/duplicate`); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) } }
  return (
    <>
      <div className="page-head">
        <div><h1>模板</h1><p className="desc">預先排好的版面。新增頁面或文章時選擇模板，就不用每次從空白開始。只有「啟用」的模板會出現在選單裡。</p></div>
        <div className="actions"><Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>新增{type === 'page' ? '頁面' : '文章'}模板</Button></div>
      </div>
      <div className="card">
        <div className="tabs" role="tablist" style={{ padding: '0 10px' }}>
          {can('page.template') && <button role="tab" className="tab" aria-selected={type === 'page'} onClick={() => { setType('page'); setSel([]) }}>頁面模板</button>}
          {can('post.template') && <button role="tab" className="tab" aria-selected={type === 'post'} onClick={() => { setType('post'); setSel([]) }}>文章模板</button>}
        </div>
        <div className="toolbar"><div className="search"><Search /><label className="sr-only" htmlFor="tp-q">搜尋模板</label><input id="tp-q" className="input input-sm" placeholder="搜尋模板名稱（可以含括號等符號）" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        <div className="table-wrap"><table className="table as-list t-tpl">
          <thead><tr><th className="col-check"><input type="checkbox" aria-label="全選" checked={!!items.length && items.every((i) => sel.includes(i.id))} onChange={(e) => setSel(e.target.checked ? items.map((i) => i.id) : [])} /></th><th className="cell-main">名稱</th><th className="cell-sub">狀態</th><th className="hide-sm">建立者</th><th className="hide-sm">更新</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
          <tbody>
            {loading && !data ? <SkeletonRows cols={6} /> : items.map((t) => (
              <tr key={t.id} className={sel.includes(t.id) ? 'is-selected' : ''}>
                <td className="col-check"><input type="checkbox" aria-label={`選取「${t.name}」`} checked={sel.includes(t.id)} onChange={(e) => setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} /></td>
                <td className="cell-main"><div className="title-cell">{mineOk(t) ? <Link to={`/panel/templates/${t.id}`}>{t.name}</Link> : t.name}</div>{t.description && <div className="sub">{t.description}</div>}</td>
                <td className="cell-sub"><span className={`badge ${t.status === 'active' ? 'ok' : ''}`}>{t.status === 'active' ? '啟用' : '停用'}</span></td>
                <td className="muted hide-sm">{t.author || '—'}</td>
                <td className="muted num hide-sm">{ago(t.updatedAt)}</td>
                <td className="col-actions"><div className="row-actions">
                  {mineOk(t) && <Link className="btn btn-ghost btn-sm" to={`/panel/templates/${t.id}`}><PenLine /><span>編輯</span></Link>}
                  <Button size="sm" variant="ghost" icon={<Eye />} aria-label="預覽" onClick={() => setPreview(t)} />
                  <Menu trigger={(p) => <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="更多操作" {...p}><MoreHorizontal /></button>}>
                    {(close) => (<>
                      <Link className="menu-item" role="menuitem" to={`/panel/templates/${t.id}/revisions`} onClick={close}><History />修訂版本</Link>
                      <button className="menu-item" role="menuitem" onClick={() => { close(); void dup(t) }}><Copy />複製一份</button>
                      {mineOk(t) && <button className="menu-item" role="menuitem" onClick={() => { close(); void status([t.id], t.status === 'active' ? 'disabled' : 'active') }}><Layers />{t.status === 'active' ? '停用' : '啟用'}</button>}
                      {mineOk(t) && <><div className="menu-sep" /><button className="menu-item danger" role="menuitem" onClick={() => { close(); void del([t.id]) }}><Trash2 />刪除</button></>}
                    </>)}
                  </Menu>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !items.length && <Empty icon={<Layers />} title={dq ? `找不到「${dq}」` : '還沒有模板'} action={!dq ? <Button variant="primary" onClick={() => setCreating(true)}>新增模板</Button> : undefined}>在編輯器的「頁面」設定裡，也可以把排好的頁面另存為模板。</Empty>}
        </div>
      </div>
      <div className={`bulkbar${sel.length ? ' is-open' : ''}`} role="region" aria-label="批次操作">
        <span className="count">已選 {sel.length} 個</span>
        <Button size="sm" onClick={() => status(sel, 'active')}>啟用</Button><Button size="sm" onClick={() => status(sel, 'disabled')}>停用</Button>
        <Button size="sm" className="danger" icon={<Trash2 />} onClick={() => del(sel)}>刪除</Button><Button size="sm" onClick={() => setSel([])}>取消選取</Button>
      </div>
      {creating && <CreateTpl type={type} onClose={() => setCreating(false)} onDone={(id) => nav(`/panel/templates/${id}`)} />}
      {preview && <PreviewTpl t={preview} onClose={() => setPreview(null)} />}
    </>
  )
}

function CreateTpl({ type, onClose, onDone }: { type: 'page' | 'post'; onClose: () => void; onDone: (id: number) => void }) {
  const ui = useUI()
  const [name, setName] = useState(''), [desc, setDesc] = useState('')
  const { errors, setErrors, take } = useErrors()
  const go = async () => {
    if (!name.trim()) { setErrors({ name: '請輸入模板名稱' }); return }
    try { const r = await api.post<{ id: number; message: string }>('/panel/templates', { type, name, description: desc }); ui.ok(r.message); onDone(r.id) } catch (e) { take(e); ui.fail(e) }
  }
  return (
    <Modal onClose={onClose} labelledBy="ct-t">
      <DialogHead id="ct-t" title={`新增${type === 'page' ? '頁面' : '文章'}模板`} desc="建立後會進入編輯器排版。新模板預設停用，確認內容後再啟用。" onClose={onClose} />
      <form className="dialog-b stack" onSubmit={(e) => { e.preventDefault(); void go() }}>
        <Field label="模板名稱" required htmlFor="ct-n" error={errors.name}><input id="ct-n" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} {...invalid(errors, 'name')} /></Field>
        <Field label="說明" htmlFor="ct-d" help="選模板時會看到，例如「適合活動介紹：主視覺＋重點＋報名按鈕」。"><textarea id="ct-d" className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={300} /></Field>
        <button type="submit" hidden />
      </form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go}>建立並開始編輯</Button></div>
    </Modal>
  )
}

export function PreviewTpl({ t, onClose }: { t: { id: number; name: string }; onClose: () => void }) {
  const { me } = useSession()
  const { data } = useLoad(() => api.get<{ body: Body }>(`/panel/templates/${t.id}`), [t.id])
  return (
    <Modal onClose={onClose} size="xl" labelledBy="pt-t">
      <DialogHead id="pt-t" title={`預覽：${t.name}`} onClose={onClose} />
      {data && me && <RenderFrame title={t.name} html={data.body.html} css={data.body.css} theme={me.site.theme} site={me.site.code} height={600} />}
      <div className="dialog-f"><Button onClick={onClose}>關閉</Button></div>
    </Modal>
  )
}

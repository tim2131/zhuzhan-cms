// 橫幅、跑馬燈列表
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { GalleryHorizontal, Megaphone, PenLine, Plus, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { ago, Button, DialogHead, Empty, Field, Modal, SkeletonRows, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface Feed { id: number; title: string; status: string; items: number; createdAt: string; usedIn: string[] }
export default function Feeds({ type }: { type: 'banner' | 'marquee' }) {
  const L = type === 'banner' ? '橫幅' : '跑馬燈'
  const base = type === 'banner' ? '/panel/banners' : '/panel/marquees'
  useCrumbs([{ label: L }])
  const ui = useUI()
  const nav = useNavigate()
  const { data, loading, reload } = useLoad(() => api.get<{ items: Feed[] }>('/panel/feeds', { type }), [type])
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState(''), [err, setErr] = useState('')
  const create = async () => {
    if (!title.trim()) { setErr('請輸入名稱'); return }
    try { const r = await api.post<{ id: number }>('/panel/feeds', { type, title }); nav(`${base}/${r.id}`) } catch (e) { ui.fail(e) }
  }
  const del = async (f: Feed) => {
    if (!(await ui.confirm({ title: `刪除「${f.title}」？`, body: f.usedIn.length ? `正在 ${f.usedIn.join('、')} 使用，刪除後那裡會變成空白。` : '刪除後無法復原。', confirm: '刪除', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/feeds/delete', { ids: [f.id], force: true }); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) }
  }
  return (
    <>
      <div className="page-head">
        <div><h1>{L}</h1><p className="desc">{type === 'banner' ? '首頁或頁面上方的輪播大圖。一組橫幅可以有多張，各自設定連結與上下架日期。' : '一行一行輪流跑的公告文字，滑過或按「暫停」會停下來。'}建立後在編輯器放進「{type === 'banner' ? '輪播橫幅' : '跑馬燈'}」元件並選擇這一組。</p></div>
        <div className="actions"><Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>新增{L}</Button></div>
      </div>
      <div className="card"><div className="table-wrap"><table className="table as-list">
        <thead><tr><th className="cell-main">名稱</th><th className="cell-sub">狀態</th><th className="hide-sm">{type === 'banner' ? '張數' : '則數'}</th><th className="hide-sm">使用位置</th><th className="hide-sm">建立</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
        <tbody>{loading && !data ? <SkeletonRows cols={6} rows={2} /> : data?.items.map((f) => (
          <tr key={f.id}>
            <td className="title-cell cell-main"><Link to={`${base}/${f.id}`}>{f.title}</Link></td>
            <td className="cell-sub"><span className={`badge ${f.status === 'active' ? 'ok' : ''}`}>{f.status === 'active' ? '啟用' : '停用'}</span></td>
            <td className="num hide-sm">{f.items}</td><td className="muted hide-sm">{f.usedIn.join('、') || <span className="faint">沒有使用</span>}</td><td className="muted num hide-sm">{ago(f.createdAt)}</td>
            <td className="col-actions"><div className="row-actions"><Link className="btn btn-ghost btn-sm" to={`${base}/${f.id}`}><PenLine /><span>編輯</span></Link><Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`刪除「${f.title}」`} onClick={() => del(f)} /></div></td>
          </tr>
        ))}</tbody>
      </table>{data && !data.items.length && <Empty icon={type === 'banner' ? <GalleryHorizontal /> : <Megaphone />} title={`還沒有${L}`} />}</div></div>
      {creating && (
        <Modal onClose={() => setCreating(false)} labelledBy="nf-t">
          <DialogHead id="nf-t" title={`新增${L}`} onClose={() => setCreating(false)} />
          <form className="dialog-b" onSubmit={(e) => { e.preventDefault(); void create() }}><Field label="名稱" required htmlFor="nf-n" error={err} help="只在後台辨識用，例如「首頁主視覺」。"><input id="nf-n" className="input" autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setErr('') }} maxLength={80} aria-invalid={!!err || undefined} /></Field></form>
          <div className="dialog-f"><Button onClick={() => setCreating(false)}>取消</Button><Button variant="primary" onClick={create}>建立</Button></div>
        </Modal>
      )}
    </>
  )
}

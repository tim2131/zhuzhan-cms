// 導覽列列表
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Navigation, PenLine, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { ago, Button, DialogHead, Empty, Field, Modal, SkeletonRows, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface Nav { id: number; title: string; status: string; items: number; createdAt: string; usedIn: string[] }

export default function Navbars() {
  useCrumbs([{ label: '導覽列' }])
  const ui = useUI()
  const nav = useNavigate()
  const { data, loading, reload } = useLoad(() => api.get<{ items: Nav[] }>('/panel/navbars'), [])
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState(''), [err, setErr] = useState('')
  const create = async () => {
    if (!title.trim()) { setErr('請輸入導覽列名稱'); return }
    try { const r = await api.post<{ id: number }>('/panel/navbars', { title }); nav(`/panel/navbars/${r.id}`) } catch (e) { ui.fail(e) }
  }
  const del = async (n: Nav, force = false): Promise<void> => {
    if (!force && !(await ui.confirm({ title: `刪除「${n.title}」？`, body: n.usedIn.length ? `這個導覽列正在 ${n.usedIn.join('、')} 使用，刪除後那裡的選單會消失。` : '刪除後無法復原。', confirm: '刪除', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/navbars/delete', { ids: [n.id], force: true }); ui.ok(r.message); await reload() } catch (e) { if (e instanceof ApiError) ui.fail(e) }
  }
  return (
    <>
      <div className="page-head">
        <div><h1>導覽列</h1><p className="desc">網站上方的選單。這裡管理選單項目，頁首放哪一組導覽列在「頁首與頁尾」設定。</p></div>
        <div className="actions"><Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>新增導覽列</Button></div>
      </div>
      <div className="card"><div className="table-wrap"><table className="table as-list">
        <thead><tr><th className="cell-main">名稱</th><th className="cell-sub">狀態</th><th className="hide-sm">項目</th><th className="hide-sm">使用位置</th><th className="hide-sm">建立</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
        <tbody>
          {loading && !data ? <SkeletonRows cols={6} rows={2} /> : data?.items.map((n) => (
            <tr key={n.id}>
              <td className="title-cell cell-main"><Link to={`/panel/navbars/${n.id}`}>{n.title}</Link></td>
              <td className="cell-sub"><span className={`badge ${n.status === 'active' ? 'ok' : ''}`}>{n.status === 'active' ? '啟用' : '停用'}</span></td>
              <td className="num hide-sm">{n.items}</td>
              <td className="muted hide-sm">{n.usedIn.length ? n.usedIn.join('、') : <span className="faint">沒有使用</span>}</td>
              <td className="muted num hide-sm">{ago(n.createdAt)}</td>
              <td className="col-actions"><div className="row-actions"><Link className="btn btn-ghost btn-sm" to={`/panel/navbars/${n.id}`}><PenLine /><span>編輯</span></Link><Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`刪除「${n.title}」`} onClick={() => del(n)} /></div></td>
            </tr>
          ))}
        </tbody>
      </table>{data && !data.items.length && <Empty icon={<Navigation />} title="還沒有導覽列" />}</div></div>
      {creating && (
        <Modal onClose={() => setCreating(false)} labelledBy="nn-t">
          <DialogHead id="nn-t" title="新增導覽列" onClose={() => setCreating(false)} />
          <form className="dialog-b" onSubmit={(e) => { e.preventDefault(); void create() }}><Field label="名稱" required htmlFor="nn-n" error={err} help="只在後台辨識用，例如「主選單」「頁尾連結」。"><input id="nn-n" className="input" autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setErr('') }} maxLength={80} aria-invalid={!!err || undefined} /></Field></form>
          <div className="dialog-f"><Button onClick={() => setCreating(false)}>取消</Button><Button variant="primary" onClick={create}>建立並編輯項目</Button></div>
        </Modal>
      )}
    </>
  )
}

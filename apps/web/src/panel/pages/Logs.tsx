// 操作記錄：只能查詢與匯出，不能修改或刪除
import { useEffect, useState } from 'react'
import { Download, History, Search } from 'lucide-react'
import { api, download, qs } from '../../lib/api'
import { useDebounced, useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { Button, Empty, fmt, Modal, DialogHead, Pager, Seg, SkeletonRows } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface L { id: number; action: string; actionLabel: string; user: string; ip: string; url: string; target: string; message: string; detail: unknown; createdAt: string }
const TONE: Record<string, string> = { auth: 'info', delete: 'danger', create: 'ok', update: '', restore: 'violet', io: 'brand', other: '' }

export default function Logs() {
  useCrumbs([{ label: '操作記錄' }])
  const { can } = useSession()
  const [type, setType] = useState<'web' | 'system'>('web')
  const [q, setQ] = useState(''), dq = useDebounced(q)
  const [action, setAction] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<L | null>(null)
  useEffect(() => setPage(1), [type, dq, action, from, to])
  const { data, loading } = useLoad(() => api.get<{ items: L[]; total: number; page: number; per: number; actions: Record<string, string> }>('/panel/logs', { type, q: dq, action, from, to, page, per: 30 }), [type, dq, action, from, to, page])
  return (
    <>
      <div className="page-head">
        <div><h1>操作記錄</h1><p className="desc">誰在什麼時候做了什麼。記錄只會新增，任何人都不能修改或刪除；IP 只保留前三段。</p></div>
        <div className="actions">{can('log.export') && <Button icon={<Download />} onClick={() => download(`/panel/logs-export${qs({ type, q: dq, action, from, to })}`, '操作記錄.csv')}>匯出目前篩選結果</Button>}</div>
      </div>
      <div className="card">
        <div className="toolbar">
          <Seg label="類型" value={type} onChange={setType} options={[{ value: 'web', label: '人員操作' }, { value: 'system', label: '系統排程' }]} />
          <div className="search"><Search /><label className="sr-only" htmlFor="lg-q">搜尋</label><input id="lg-q" className="input input-sm" placeholder="搜尋操作者、對象或動作" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <label className="sr-only" htmlFor="lg-a">動作類型</label><select id="lg-a" className="select input-sm" style={{ width: 'auto' }} value={action} onChange={(e) => setAction(e.target.value)}><option value="">所有動作</option>{Object.entries(data?.actions ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="date-range">
            <label className="sr-only" htmlFor="lg-f">開始日期</label><input id="lg-f" type="date" className="input input-sm" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            <span className="muted">～</span>
            <label className="sr-only" htmlFor="lg-t">結束日期</label><input id="lg-t" type="date" className="input input-sm" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="table-wrap"><table className="table t-logs">
          <thead><tr><th>時間</th><th>操作者</th><th>動作</th><th>對象</th><th>IP</th></tr></thead>
          <tbody>{loading && !data ? <SkeletonRows cols={5} rows={8} /> : data?.items.map((l) => (
            <tr key={l.id} onClick={() => l.detail ? setOpen(l) : undefined} style={{ cursor: l.detail ? 'pointer' : undefined }}>
              <td className="num muted" style={{ whiteSpace: 'nowrap' }}>{fmt(l.createdAt, true)}</td>
              <td>{l.user}</td>
              <td><span className={`badge no-dot ${TONE[l.action]}`} style={{ marginRight: 8 }}>{l.actionLabel}</span>{l.message}{l.detail ? <button type="button" className="link-btn" style={{ marginLeft: 8, fontSize: 12.5 }} onClick={(e) => { e.stopPropagation(); setOpen(l) }}>詳細</button> : null}</td>
              <td className="muted" style={{ maxWidth: 280 }}><span className="truncate" style={{ display: 'block' }}>{l.target}</span></td>
              <td className="mono muted" style={{ fontSize: 12.5 }}>{l.ip}</td>
            </tr>
          ))}</tbody>
        </table>{data && !data.items.length && <Empty icon={<History />} title="沒有符合的記錄" />}</div>
        {data && <Pager page={data.page} per={data.per} total={data.total} onPage={setPage} />}
      </div>
      {open && <Modal onClose={() => setOpen(null)} labelledBy="ld-t"><DialogHead id="ld-t" title={open.message} desc={`${fmt(open.createdAt, true)}・${open.user}・${open.url}`} onClose={() => setOpen(null)} /><div className="dialog-b"><pre className="mono" style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{JSON.stringify(open.detail, null, 2)}</pre></div></Modal>}
    </>
  )
}

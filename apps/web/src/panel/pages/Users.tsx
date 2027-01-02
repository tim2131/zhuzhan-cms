// 使用者：列表（信箱遮罩）、新增編輯、重設密碼、批次、刪除並轉移內容、匯入匯出
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Copy, Download, KeyRound, Lock, MoreHorizontal, PenLine, Search, Trash2, Upload, UserPlus, Users as UsersIcon } from 'lucide-react'
import { ROLE_LABEL, type Role } from '@zz/shared'
import { api, ApiError, download } from '../../lib/api'
import { useDebounced, useErrors, useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { ago, Button, DialogHead, Empty, Field, FormErrors, invalid, Menu, Modal, Pager, SkeletonRows, Switch, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface U { id: number; account: string; name: string; email: string; role: Role; roleLabel: string; status: string; locked: boolean; expired: boolean; twofa: boolean; mustChange: boolean; expiresAt: string | null; lastLoginAt: string | null }

export default function Users() {
  useCrumbs([{ label: '使用者' }])
  const { can, me } = useSession()
  const ui = useUI()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState(''), dq = useDebounced(q)
  const [role, setRole] = useState(''), [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState<number[]>([])
  const [edit, setEdit] = useState<number | 'new' | null>(sp.get('new') ? 'new' : null)
  const [delIds, setDelIds] = useState<number[] | null>(null)
  const [importing, setImporting] = useState(false)
  const [secret, setSecret] = useState<{ title: string; rows: { account: string; password: string }[] } | null>(null)
  useEffect(() => setPage(1), [dq, role, status])
  const { data, loading, reload } = useLoad(() => api.get<{ items: U[]; total: number; page: number; per: number }>('/panel/users', { q: dq, role, status, page }), [dq, role, status, page])
  const items = data?.items ?? []
  const batch = async (action: 'unlock' | 'logout' | 'enable' | 'disable', ids = sel) => {
    if (action === 'disable' && !(await ui.confirm({ title: `停用 ${ids.length} 個帳號？`, body: '停用後無法登入，已登入的會被登出。之後可以再啟用。', confirm: '停用', tone: 'warn' }))) return
    try { const r = await api.post<{ message: string }>('/panel/users/batch', { ids, action }); ui.ok(r.message); setSel([]); await reload() } catch (e) { ui.fail(e) }
  }
  const resetPw = async (u: U) => {
    if (!(await ui.confirm({ title: `重設「${u.name}」的密碼？`, body: '系統會產生一組新密碼（只顯示一次），對方會被登出，下次登入時要再設定自己的密碼。', confirm: '重設密碼', tone: 'warn', icon: <KeyRound /> }))) return
    try { const r = await api.post<{ password: string }>(`/panel/users/${u.id}/reset-password`); setSecret({ title: `「${u.name}」的新密碼`, rows: [{ account: u.account, password: r.password }] }); await reload() } catch (e) { ui.fail(e) }
  }
  return (
    <>
      <div className="page-head">
        <div><h1>使用者</h1><p className="desc">管理可以登入這個站台後台的帳號。清單中的信箱會遮罩，點進去才看得到完整信箱。</p></div>
        <div className="actions">
          {can('user.io') && <Button icon={<Download />} onClick={() => download('/panel/users-export', '使用者.csv')}>匯出</Button>}
          {can('user.io') && <Button icon={<Upload />} onClick={() => setImporting(true)}>匯入</Button>}
          {can('user.manage') && <Button variant="primary" icon={<UserPlus />} onClick={() => setEdit('new')}>新增帳號</Button>}
        </div>
      </div>
      <div className="card">
        <div className="toolbar">
          <div className="search"><Search /><label className="sr-only" htmlFor="us-q">搜尋</label><input id="us-q" className="input input-sm" placeholder="搜尋帳號、姓名或信箱" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <label className="sr-only" htmlFor="us-r">角色</label><select id="us-r" className="select input-sm" style={{ width: 'auto' }} value={role} onChange={(e) => setRole(e.target.value)}><option value="">所有角色</option>{(['super', 'admin', 'user', 'rescue'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          <div className="chips">{[['', '全部'], ['active', '啟用'], ['disabled', '停用'], ['locked', '鎖定中']].map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{l}</button>)}</div>
        </div>
        <div className="table-wrap"><table className="table as-list">
          <thead><tr><th className="col-check"><input type="checkbox" aria-label="全選" checked={!!items.length && items.every((i) => sel.includes(i.id))} onChange={(e) => setSel(e.target.checked ? items.map((i) => i.id) : [])} /></th><th className="cell-main">姓名／帳號</th><th className="hide-sm">電子信箱</th><th className="hide-sm">角色</th><th className="cell-sub">狀態</th><th className="hide-sm">最後登入</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
          <tbody>{loading && !data ? <SkeletonRows cols={7} /> : items.map((u) => (
            <tr key={u.id} className={sel.includes(u.id) ? 'is-selected' : ''}>
              <td className="col-check"><input type="checkbox" aria-label={`選取「${u.name}」`} checked={sel.includes(u.id)} onChange={(e) => setSel(e.target.checked ? [...sel, u.id] : sel.filter((x) => x !== u.id))} /></td>
              <td className="cell-main"><div className="row"><span className="avatar">{u.name.slice(-2)}</span><div style={{ minWidth: 0 }}><div className="title-cell">{u.name}{u.id === me!.id && <span className="badge brand no-dot" style={{ marginLeft: 6, height: 20 }}>我</span>}</div><div className="sub mono">{u.account}</div></div></div></td>
              <td className="muted mono hide-sm" style={{ fontSize: 13 }}>{u.email}</td>
              <td className="hide-sm"><span className={`badge no-dot ${u.role === 'super' || u.role === 'rescue' ? 'brand' : ''}`}>{u.roleLabel}</span></td>
              <td className="cell-sub"><div className="row wrap" style={{ gap: 4 }}>
                <span className="only-sm badge no-dot">{u.roleLabel}</span>
                {u.status === 'disabled' ? <span className="badge">停用</span> : u.expired ? <span className="badge danger">已過期</span> : <span className="badge ok">啟用</span>}
                {u.locked && <span className="badge warn"><Lock size={11} />鎖定中</span>}
                {u.mustChange && <span className="badge info no-dot">待改密碼</span>}
              </div></td>
              <td className="muted num hide-sm">{u.lastLoginAt ? ago(u.lastLoginAt) : '從未登入'}</td>
              <td className="col-actions"><div className="row-actions">
                {can('user.manage') && <Button size="sm" variant="ghost" icon={<PenLine />} onClick={() => setEdit(u.id)}>編輯</Button>}
                {can('user.manage') && (
                  <Menu trigger={(p) => <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`「${u.name}」的更多操作`} {...p}><MoreHorizontal /></button>}>
                    {(close) => (<>
                      <button className="menu-item" role="menuitem" onClick={() => { close(); void resetPw(u) }}><KeyRound />重設密碼</button>
                      {u.locked && <button className="menu-item" role="menuitem" onClick={() => { close(); void batch('unlock', [u.id]) }}><Lock />解除鎖定</button>}
                      {u.id !== me!.id && <button className="menu-item" role="menuitem" onClick={() => { close(); void batch('logout', [u.id]) }}><UsersIcon />強制登出</button>}
                      {u.id !== me!.id && u.role !== 'rescue' && <><div className="menu-sep" /><button className="menu-item danger" role="menuitem" onClick={() => { close(); setDelIds([u.id]) }}><Trash2 />刪除帳號</button></>}
                    </>)}
                  </Menu>
                )}
              </div></td>
            </tr>
          ))}</tbody>
        </table>{data && !items.length && <Empty icon={<UsersIcon />} title="沒有符合的帳號" />}</div>
        {data && <Pager page={data.page} per={data.per} total={data.total} onPage={setPage} />}
      </div>
      <div className={`bulkbar${sel.length ? ' is-open' : ''}`} role="region" aria-label="批次操作">
        <span className="count">已選 {sel.length} 位</span>
        <Button size="sm" onClick={() => batch('unlock')}>解除鎖定</Button><Button size="sm" onClick={() => batch('logout')}>強制登出</Button>
        <Button size="sm" onClick={() => batch('enable')}>啟用</Button><Button size="sm" onClick={() => batch('disable')}>停用</Button>
        <Button size="sm" className="danger" icon={<Trash2 />} onClick={() => setDelIds(sel)}>刪除</Button><Button size="sm" onClick={() => setSel([])}>取消選取</Button>
      </div>
      {edit && <UserDialog id={edit} onClose={() => { setEdit(null); setSp({}) }} onCreated={(acc, pw) => setSecret({ title: '帳號已建立', rows: [{ account: acc, password: pw }] })} onDone={reload} />}
      {delIds && <DeleteDialog ids={delIds} users={items} onClose={() => setDelIds(null)} onDone={async () => { setDelIds(null); setSel([]); await reload() }} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={async (rows) => { setImporting(false); setSecret({ title: `已匯入 ${rows.length} 個帳號`, rows }); await reload() }} />}
      {secret && (
        <Modal onClose={() => setSecret(null)} labelledBy="sc-t">
          <DialogHead id="sc-t" title={secret.title} desc="初始密碼只會顯示這一次，關閉後就看不到了。請交給本人，對方第一次登入時會被要求改密碼。" onClose={() => setSecret(null)} />
          <div className="dialog-b"><table className="table"><thead><tr><th>帳號</th><th>初始密碼</th></tr></thead><tbody>{secret.rows.map((r) => <tr key={r.account}><td className="mono">{r.account}</td><td className="mono">{r.password}</td></tr>)}</tbody></table></div>
          <div className="dialog-f"><Button icon={<Copy />} onClick={async () => { try { await navigator.clipboard.writeText(secret.rows.map((r) => `${r.account}\t${r.password}`).join('\n')); ui.ok('已複製') } catch { ui.toast('error', '無法複製，請手動選取') } }}>複製</Button><Button variant="primary" onClick={() => setSecret(null)}>我已經記下來了</Button></div>
        </Modal>
      )}
    </>
  )
}

function UserDialog({ id, onClose, onCreated, onDone }: { id: number | 'new'; onClose: () => void; onCreated: (acc: string, pw: string) => void; onDone: () => void }) {
  const ui = useUI()
  const { me } = useSession()
  const isNew = id === 'new'
  const { data } = useLoad(() => (isNew ? Promise.resolve(null) : api.get<U & { counts: Record<string, number>; editable: boolean }>(`/panel/users/${id}`)), [id])
  const [f, setF] = useState({ account: '', name: '', email: '', role: 'user' as Role, status: 'active', twofa: true, mustChange: false, expiresAt: '' })
  const { errors, setErrors, take } = useErrors()
  useEffect(() => { if (data) setF({ account: data.account, name: data.name, email: data.email, role: data.role, status: data.status, twofa: data.twofa, mustChange: data.mustChange, expiresAt: data.expiresAt ?? '' }) }, [data])
  const locked = !!data && !data.editable // 比自己高的角色、救援帳號：只能看
  const roles: Role[] = locked ? [f.role] : (['super', 'admin', 'user'] as Role[]).filter((r) => me!.role === 'rescue' || me!.role === 'super' || r !== 'super')
  const go = async () => {
    const e: Record<string, string> = {}
    if (isNew && !/^[A-Za-z0-9._-]{3,40}$/.test(f.account)) e.account = '帳號 3～40 個字，只能用英數字、點、底線、連字號'
    if (!f.name.trim()) e.name = '請輸入姓名'
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = '電子信箱格式不正確'
    setErrors(e); if (Object.keys(e).length) return
    try {
      const body = { ...f, expiresAt: f.expiresAt || null }
      if (isNew) { const r = await api.post<{ password: string }>('/panel/users', body); onDone(); onClose(); onCreated(f.account, r.password) }
      else { const r = await api.put<{ message: string }>(`/panel/users/${id}`, body); ui.ok(r.message); onDone(); onClose() }
    } catch (err) { take(err); ui.fail(err) }
  }
  const self = !isNew && data?.id === me!.id
  return (
    <Modal onClose={onClose} labelledBy="ud-t">
      <DialogHead id="ud-t" title={isNew ? '新增帳號' : `${locked ? '' : '編輯'}「${data?.name ?? ''}」`} desc={isNew ? '建立後系統會產生 16 碼初始密碼，只顯示一次。' : locked ? (data.role === 'rescue' ? '救援帳號只能由它自己修改，這裡只能看。' : '只有最高管理者能修改這個帳號，這裡只能看。') : undefined} onClose={onClose} />
      <form className="dialog-b" onSubmit={(e) => { e.preventDefault(); void go() }} noValidate>
        <fieldset className="stack" disabled={locked}>
        <FormErrors errors={Object.keys(errors).length > 1 ? errors : {}} />
        <div className="grid-2">
          <Field label="帳號" required htmlFor="ud-a" error={errors.account} help={isNew ? undefined : '帳號建立後不能修改'}><input id="ud-a" className="input mono" value={f.account} disabled={!isNew} onChange={(e) => setF({ ...f, account: e.target.value })} autoComplete="off" {...invalid(errors, 'account')} /></Field>
          <Field label="姓名" required htmlFor="ud-n" error={errors.name}><input id="ud-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={40} {...invalid(errors, 'name')} /></Field>
        </div>
        <Field label="電子信箱" required htmlFor="ud-e" error={errors.email}><input id="ud-e" className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} {...invalid(errors, 'email')} /></Field>
        {data?.role !== 'rescue' && (
          <Field label="角色" htmlFor="ud-r" help={self ? '不能修改自己的角色' : f.role === 'user' ? '投稿者只能寫文章並送審，看不到其他功能。' : f.role === 'admin' ? '一般管理者可以管理內容與外觀，詳細權限在「權限總覽」。' : '最高管理者擁有全部權限。'}>
            <select id="ud-r" className="select" value={f.role} disabled={self} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          </Field>
        )}
        {!isNew && <Field label="狀態"><Switch checked={f.status === 'active'} disabled={self} onChange={(v) => setF({ ...f, status: v ? 'active' : 'disabled' })} label={f.status === 'active' ? '啟用' : '停用（無法登入）'} /></Field>}
        <Field label="使用期限" htmlFor="ud-x" help="到期日當天整天都可以登入，隔天起無法登入。留空代表不限。"><input id="ud-x" className="input" type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field>
        <Switch checked={f.twofa} onChange={(v) => setF({ ...f, twofa: v })} label="這個帳號要兩步驟驗證（站台也要開啟才會生效）" />
        {!isNew && <Switch checked={f.mustChange} onChange={(v) => setF({ ...f, mustChange: v })} label="下次登入時強制改密碼" />}
        <button type="submit" hidden />
        </fieldset>
      </form>
      <div className="dialog-f">{locked ? <Button onClick={onClose}>關閉</Button> : <><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go}>{isNew ? '建立帳號' : '儲存'}</Button></>}</div>
    </Modal>
  )
}

function DeleteDialog({ ids, users, onClose, onDone }: { ids: number[]; users: U[]; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const [to, setTo] = useState<number | ''>('')
  const [err, setErr] = useState('')
  const all = useLoad(() => api.get<{ items: U[] }>('/panel/users', { status: 'active', per: 100 }), [])
  const counts = useLoad(async () => Promise.all(ids.map((id) => api.get<{ name: string; counts: Record<string, number> }>(`/panel/users/${id}`))), [ids.join()])
  const names = users.filter((u) => ids.includes(u.id)).map((u) => u.name)
  const go = async () => {
    try { const r = await api.post<{ message: string }>('/panel/users/delete', { ids, transferTo: to || null }); ui.ok(r.message); onDone() }
    catch (e) { if (e instanceof ApiError && e.fields.transferTo) setErr(e.message); else ui.fail(e) }
  }
  return (
    <Modal onClose={onClose} labelledBy="dl-t">
      <DialogHead id="dl-t" title={`刪除 ${names.join('、') || `${ids.length} 位使用者`}？`} desc="刪除後無法復原。這些人建立的內容需要轉給其他人，不然就沒有人能管理。" onClose={onClose} />
      <div className="dialog-b stack">
        {counts.data?.map((c) => <div key={c.name} className="muted">「{c.name}」：頁面與文章 {c.counts.contents} 篇、媒體 {c.counts.media} 個、模板 {c.counts.templates} 個、我的元件 {c.counts.blocks} 個</div>)}
        <Field label="內容轉給" htmlFor="dl-to" error={err}><select id="dl-to" className="select" value={to} onChange={(e) => { setTo(e.target.value ? +e.target.value : ''); setErr('') }} aria-invalid={!!err || undefined}><option value="">（沒有內容時可以不選）</option>{all.data?.items.filter((u) => !ids.includes(u.id) && u.role !== 'rescue').map((u) => <option key={u.id} value={u.id}>{u.name}（{u.account}）</option>)}</select></Field>
      </div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="danger" onClick={go}>刪除</Button></div>
    </Modal>
  )
}

/** 匯入：CSV（帳號,姓名,電子信箱,角色），一次最多 100 筆，有錯誤時整批不建立 */
function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (rows: { account: string; password: string }[]) => void }) {
  const ui = useUI()
  const [rows, setRows] = useState<Record<string, string>[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const parse = async (file: File) => {
    const text = (await file.text()).replace(/^﻿/, '')
    const lines = text.split(/\r?\n/).filter((l) => l.trim())
    const cells = (l: string) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()).slice(0, 4)
    const body = lines.slice(/帳號|account/i.test(lines[0] ?? '') ? 1 : 0).map(cells).map(([account, name, email, role]) => ({ account, name, email, role }))
    setRows(body); setErrors(body.length > 100 ? { file: `一次最多 100 筆，這個檔案有 ${body.length} 筆，請分批匯入` } : {})
  }
  const go = async () => {
    try { const r = await api.post<{ created: { account: string; password: string }[] }>('/panel/users-import', { rows }); onDone(r.created) }
    catch (e) { if (e instanceof ApiError) { setErrors(e.fields); ui.fail(e) } }
  }
  return (
    <Modal onClose={onClose} size="lg" labelledBy="im-t">
      <DialogHead id="im-t" title="匯入帳號" desc="CSV 檔，欄位依序是：帳號、姓名、電子信箱、角色（最高管理者／一般管理者／投稿者）。第一列可以是標題。" onClose={onClose} />
      <div className="dialog-b stack">
        <Field label="CSV 檔案" htmlFor="im-f" error={errors.file}><input id="im-f" type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void parse(f) }} /></Field>
        {Object.keys(errors).filter((k) => k !== 'file').length > 0 && <FormErrors errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k !== 'file'))} />}
        {rows && <div className="help">讀到 {rows.length} 筆。有任何一筆錯誤時，整批都不會建立。</div>}
        {rows && rows.length <= 100 && <div className="table-wrap" style={{ maxHeight: 260 }}><table className="table"><thead><tr><th>#</th><th>帳號</th><th>姓名</th><th>信箱</th><th>角色</th></tr></thead><tbody>{rows.slice(0, 100).map((r, i) => <tr key={i} style={Object.keys(errors).some((k) => k.startsWith(`rows.${i}.`)) ? { background: 'var(--danger-soft)' } : undefined}><td className="num">{i + 2}</td><td className="mono">{r.account}</td><td>{r.name}</td><td>{r.email}</td><td>{r.role}</td></tr>)}</tbody></table></div>}
      </div>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!rows?.length || !!errors.file} onClick={go}>建立 {rows?.length ?? 0} 個帳號</Button></div>
    </Modal>
  )
}

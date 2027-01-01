// 多站台管理：新增站台（救援帳號密碼只顯示一次）、編輯、停用、刪除（要再輸入密碼）
import { useEffect, useState } from 'react'
import { Copy, ExternalLink, LogIn, Network, PenLine, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useErrors, useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { ago, Button, DialogHead, Empty, Field, FormErrors, invalid, Modal, Switch, useUI } from '../../ui/ui'
import { SiteMark } from '../brand'
import { useCrumbs } from '../Layout'
import { useSearchParams } from 'react-router'
import { useSwitchSite } from '../sites/useSwitchSite'

interface S { id: number; code: string; name: string; isMain: boolean; status: string; ownerEmail: string; users: number; contents: number; url: string; createdAt: string }

export default function Sites() {
  useCrumbs([{ label: '多站台' }])
  const ui = useUI()
  const switchSite = useSwitchSite()
  const [sp, setSp] = useSearchParams()
  const { me, refresh } = useSession()
  const { data, reload } = useLoad(() => api.get<{ items: S[] }>('/panel/sites'), [])
  const [edit, setEdit] = useState<S | 'new' | null>(null)
  const [del, setDel] = useState<S | null>(null)
  const [secret, setSecret] = useState<{ site: string; email: string; password: string } | null>(null)
  useEffect(() => { if (sp.get('new')) { setEdit('new'); setSp({}, { replace: true }) } }, [sp, setSp])
  return (
    <>
      <div className="page-head">
        <div><h1>多站台</h1><p className="desc">一個後台管理好幾個網站。每個子站台有自己的帳號、內容與樣式；網址是 /t/站台代號。</p></div>
        <div className="actions"><Button variant="primary" icon={<Plus />} onClick={() => setEdit('new')}>新增站台</Button></div>
      </div>
      <div className="card"><div className="table-wrap"><table className="table as-list t-sites">
        <thead><tr><th className="cell-main">站台</th><th className="hide-sm">網址</th><th className="cell-sub">狀態</th><th className="hide-sm" style={{ textAlign: 'right' }}>帳號</th><th className="hide-sm" style={{ textAlign: 'right' }}>內容</th><th className="hide-sm">負責人</th><th className="hide-sm">建立</th><th className="col-actions"><span className="sr-only">操作</span></th></tr></thead>
        <tbody>{data?.items.map((s) => (
          <tr key={s.id}>
            <td className="cell-main"><div className="row"><SiteMark code={s.code} /><div><div className="title-cell">{s.name}</div><div className="sub">{s.isMain ? '主站台' : `代號 ${s.code}`}</div></div></div></td>
            <td className="hide-sm"><a href={s.url} target="_blank" rel="noopener" className="mono" style={{ fontSize: 13 }}>{s.url}<ExternalLink size={12} style={{ marginLeft: 4 }} /></a></td>
            <td className="cell-sub"><span className={`badge ${s.status === 'active' ? 'ok' : ''}`}>{s.status === 'active' ? '啟用' : '停用'}</span></td>
            <td className="num hide-sm" style={{ textAlign: 'right' }}>{s.users}</td><td className="num hide-sm" style={{ textAlign: 'right' }}>{s.contents}</td>
            <td className="muted hide-sm" style={{ fontSize: 13 }}>{s.ownerEmail}</td><td className="muted num hide-sm">{ago(s.createdAt)}</td>
            <td className="col-actions"><div className="row-actions">
              <Button size="sm" variant="ghost" icon={<LogIn />} disabled={s.id === me?.site.id} onClick={() => void switchSite(s, '/panel')}>{s.id === me?.site.id ? '目前的站台' : '進入管理'}</Button>
              <Button size="sm" variant="ghost" icon={<PenLine />} aria-label={`編輯「${s.name}」`} onClick={() => setEdit(s)} />
              {!s.isMain && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`刪除「${s.name}」`} onClick={() => setDel(s)} />}
            </div></td>
          </tr>
        ))}</tbody>
      </table>{data && !data.items.length && <Empty icon={<Network />} title="還沒有站台" />}</div></div>
      {edit && <SiteDialog site={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async (r) => { setEdit(null); await reload(); await refresh(); if (r) setSecret(r) }} />}
      {del && <DeleteSite site={del} onClose={() => setDel(null)} onDone={async () => { setDel(null); await reload(); await refresh() }} />}
      {secret && (
        <Modal onClose={() => setSecret(null)} labelledBy="ss-t">
          <DialogHead id="ss-t" title={`「${secret.site}」已建立`} desc="已經幫這個站台建立首頁、頁首頁尾、導覽列與「未分類」「最新消息」分類。救援帳號的初始密碼只會顯示這一次。" onClose={() => setSecret(null)} />
          <div className="dialog-b"><table className="table"><tbody><tr><th>帳號</th><td className="mono">rescue</td></tr><tr><th>初始密碼</th><td className="mono">{secret.password}</td></tr><tr><th>負責人信箱</th><td>{secret.email}</td></tr></tbody></table></div>
          <div className="dialog-f"><Button icon={<Copy />} onClick={async () => { try { await navigator.clipboard.writeText(secret.password); ui.ok('已複製密碼') } catch { ui.toast('error', '無法複製') } }}>複製密碼</Button><Button variant="primary" onClick={() => setSecret(null)}>我已經記下來了</Button></div>
        </Modal>
      )}
    </>
  )
}

function SiteDialog({ site, onClose, onDone }: { site: S | null; onClose: () => void; onDone: (r?: { site: string; email: string; password: string }) => void }) {
  const ui = useUI()
  const [f, setF] = useState({ code: site?.code ?? '', name: site?.name ?? '', ownerEmail: site?.ownerEmail ?? '', status: site?.status ?? 'active' })
  const { errors, setErrors, take } = useErrors()
  const go = async () => {
    const e: Record<string, string> = {}
    if (!site && !f.code) e.code = '請輸入站台代號'
    else if (!site && !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(f.code)) e.code = '只能用小寫英文、數字與連字號，而且不能用連字號開頭或結尾'
    if (!f.name.trim()) e.name = '請輸入站台名稱'
    if (!/^\S+@\S+\.\S+$/.test(f.ownerEmail)) e.ownerEmail = '負責人信箱格式不正確'
    setErrors(e); if (Object.keys(e).length) return
    try {
      if (site) { const r = await api.put<{ message: string }>(`/panel/sites/${site.id}`, f); ui.ok(r.message); onDone() }
      else { const r = await api.post<{ password: string }>('/panel/sites', f); onDone({ site: f.name, email: f.ownerEmail, password: r.password }) }
    } catch (err) { take(err); ui.fail(err) }
  }
  return (
    <Modal onClose={onClose} labelledBy="sd-t">
      <DialogHead id="sd-t" title={site ? `編輯「${site.name}」` : '新增站台'} onClose={onClose} />
      <form className="dialog-b stack" onSubmit={(e) => { e.preventDefault(); void go() }} noValidate>
        <FormErrors errors={Object.keys(errors).length > 1 ? errors : {}} />
        <Field label="站台代號" required={!site} htmlFor="sd-c" error={errors.code} help={site ? '代號建立後不能修改' : `網址會是 /t/${f.code || '代號'}；www、api、mail 等保留名稱不能用。`}><input id="sd-c" className="input mono" value={f.code} disabled={!!site} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} maxLength={40} {...invalid(errors, 'code')} /></Field>
        <Field label="站台名稱" required htmlFor="sd-n" error={errors.name}><input id="sd-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} {...invalid(errors, 'name')} /></Field>
        <Field label="負責人信箱" required htmlFor="sd-e" error={errors.ownerEmail} help="救援帳號的信箱。變更時會寫進操作記錄（新舊信箱都會記）。"><input id="sd-e" className="input" type="email" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} {...invalid(errors, 'ownerEmail')} /></Field>
        {site && !site.isMain && <Switch checked={f.status === 'active'} onChange={(v) => setF({ ...f, status: v ? 'active' : 'disabled' })} label={f.status === 'active' ? '啟用' : '停用（前台顯示「網站暫停服務」）'} />}
        <button type="submit" hidden />
      </form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go}>{site ? '儲存' : '建立站台'}</Button></div>
    </Modal>
  )
}

/** 刪除站台：再輸入一次自己的密碼；錯了視窗不關，標出錯誤 */
function DeleteSite({ site, onClose, onDone }: { site: S; onClose: () => void; onDone: () => void }) {
  const ui = useUI()
  const [pw, setPw] = useState(''), [err, setErr] = useState('')
  const go = async () => {
    if (!pw) { setErr('請輸入你的登入密碼'); return }
    try { const r = await api.post<{ message: string }>('/panel/sites/delete', { ids: [site.id], password: pw }); ui.ok(r.message); onDone() }
    catch (e) { if (e instanceof ApiError && (e.fields.password || e.status === 429)) setErr(e.message); else ui.fail(e) }
  }
  return (
    <Modal onClose={onClose} labelledBy="ds-t">
      <DialogHead id="ds-t" title={`刪除「${site.name}」？`} desc={`站台裡的 ${site.contents} 筆內容、${site.users} 個帳號、所有媒體與記錄都會永久刪除，無法復原。`} onClose={onClose} />
      <form className="dialog-b" onSubmit={(e) => { e.preventDefault(); void go() }}><Field label="為了安全，請輸入你的登入密碼" htmlFor="ds-p" error={err}><input id="ds-p" className="input" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setErr('') }} aria-invalid={!!err || undefined} /></Field></form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="danger" onClick={go}>永久刪除站台</Button></div>
    </Modal>
  )
}

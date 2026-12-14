// 權限總覽：各角色可以做什麼；有「編輯權限」的人可以勾選一般管理者與投稿者
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Check, Lock, Minus, RotateCcw } from 'lucide-react'
import { MODULES, withoutDependents, withRequired } from '@zz/shared'
import { api } from '../../lib/api'
import { useLoad, useUnsavedGuard } from '../../lib/hooks'
import { Button, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface P { code: string; desc: string; module: keyof typeof MODULES; fixed: boolean; superOnly: boolean; requires: string[] }
interface R { role: string; label: string; editable: boolean; perms: string[] }

export default function Permissions() {
  useCrumbs([{ label: '權限總覽' }])
  const ui = useUI()
  const { data, reload } = useLoad(() => api.get<{ items: P[]; roles: R[]; canEdit: boolean; customized: boolean }>('/panel/permissions'), [])
  const [edit, setEdit] = useState<Record<string, string[]>>({})
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  useEffect(() => { if (data) { setEdit(Object.fromEntries(data.roles.map((r) => [r.role, r.perms]))); setDirty(false) } }, [data])
  const groups = useMemo(() => { const m = new Map<string, P[]>(); data?.items.forEach((p) => m.set(p.module, [...(m.get(p.module) ?? []), p])); return [...m] }, [data])
  if (!data) return null
  const toggle = (role: string, code: string, on: boolean) => {
    const cur = edit[role] ?? []
    // 勾選時一併勾需要的權限；取消時一併取消依賴它的權限
    setEdit({ ...edit, [role]: on ? withRequired([...cur, code]) : withoutDependents(cur, code) }); setDirty(true)
  }
  const save = async () => { try { const r = await api.put<{ message: string }>('/panel/permissions', { admin: edit.admin, user: edit.user }); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) } }
  const reset = async () => { if (await ui.confirm({ title: '恢復預設的權限設定？', body: '一般管理者與投稿者的權限會回到系統預設。', confirm: '恢復預設', tone: 'warn' })) { try { const r = await api.post<{ message: string }>('/panel/permissions/reset'); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) } } }
  const desc = (code: string) => data.items.find((x) => x.code === code)?.desc ?? code
  return (
    <>
      <div className="page-head">
        <div><h1>權限總覽</h1><p className="desc">每個角色在這個站台能做的事。{data.canEdit ? '可以勾選一般管理者與投稿者的權限，勾選時會自動帶入它需要的權限（例如「編輯」需要「查看」）。' : '你可以查看，但不能修改。'}</p></div>
        {data.canEdit && <div className="actions">{data.customized && <Button icon={<RotateCcw />} onClick={reset}>恢復預設</Button>}<Button variant="primary" disabled={!dirty} onClick={save}>儲存</Button></div>}
      </div>
      <div className="card"><div className="table-wrap"><table className="table matrix">
        <thead><tr><th>權限</th>{data.roles.map((r) => <th key={r.role} style={{ textAlign: 'center' }}>{r.label}</th>)}</tr></thead>
        <tbody>{groups.map(([mod, ps]) => (<Fragment key={mod}>
          <tr className="mod"><td colSpan={data.roles.length + 1}>{MODULES[mod as keyof typeof MODULES]}</td></tr>
          {ps.map((p) => (
            <tr key={p.code}>
              <td><div>{p.desc}</div>{p.requires.length > 0 && <div className="sub">需要：{p.requires.map(desc).join('、')}</div>}</td>
              {data.roles.map((r) => {
                const on = (edit[r.role] ?? r.perms).includes(p.code)
                const can = data.canEdit && r.editable && !p.fixed && !p.superOnly
                return <td key={r.role}>{can
                  ? <input type="checkbox" checked={on} onChange={(e) => toggle(r.role, p.code, e.target.checked)} aria-label={`${r.label}：${p.desc}`} style={{ width: 18, height: 18, accentColor: 'var(--brand)' }} />
                  : on ? <Check size={18} style={{ color: 'var(--ok)' }} aria-label="有" /> : p.superOnly && r.editable ? <Lock size={14} className="faint" aria-label="只有最高管理者" /> : <Minus size={16} className="faint" aria-label="沒有" />}</td>
              })}
            </tr>
          ))}
        </Fragment>))}</tbody>
      </table></div></div>
      <p className="help" style={{ marginTop: 12 }}>最高管理者一律擁有全部權限；儀表板與個人資料是每個角色固定有的。鎖頭代表只有最高管理者能有的權限。修改會寫進操作記錄。</p>
    </>
  )
}

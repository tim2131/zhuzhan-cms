// 帳號安全設定：密碼規則、登入鎖定、閒置登出、兩步驟驗證
import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { UserSettings as US } from '@zz/shared'
import { api } from '../../lib/api'
import { useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { Button, Field, FormErrors, Switch, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

type Lim = { password: Record<string, [number, number]>; login: Record<string, [number, number]> }
export default function UserSettings() {
  useCrumbs([{ label: '帳號安全設定' }])
  const { me } = useSession()
  const ui = useUI()
  const { data } = useLoad(() => api.get<{ settings: US; limits: Lim }>('/panel/settings/users'), [])
  const [s, setS] = useState<US | null>(null)
  const [dirty, setDirty] = useState(false)
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useEffect(() => { if (data) setS(data.settings) }, [data])
  if (!s || !data) return null
  const num = (sec: 'password' | 'login', key: string, label: string, unit: string, help: string) => {
    const [min, max] = data.limits[sec][key]
    const v = (s[sec] as Record<string, number>)[key]
    return (
      <Field label={label} htmlFor={`us-${key}`} help={`${help}（${min}～${max} ${unit}${min === 0 ? '，0 代表不限制' : ''}）`} error={errors[`${sec}.${key}`]}>
        <div className="range"><input id={`us-${key}`} type="range" min={min} max={max} value={v} onChange={(e) => { setS({ ...s, [sec]: { ...s[sec], [key]: +e.target.value } }); setDirty(true) }} /><output>{v === 0 && min === 0 ? '不限制' : `${v} ${unit}`}</output></div>
      </Field>
    )
  }
  const save = async () => { clear(); try { const r = await api.put<{ message: string }>('/panel/settings/users', s); ui.ok(r.message); setDirty(false) } catch (e) { take(e); ui.fail(e) } }
  return (
    <>
      <div className="page-head"><div><h1>帳號安全設定</h1><p className="desc">這個站台所有帳號的密碼與登入規則。上限依資安規範設定，只能調得更嚴格。</p></div><div className="actions"><Button variant="primary" disabled={!dirty} onClick={save}>儲存</Button></div></div>
      <FormErrors errors={errors} />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card"><div className="card-h"><h2>密碼</h2></div><div className="card-b stack">
          {num('password', 'maxAgeDays', '密碼有效天數', '天', '超過天數要改密碼')}
          {num('password', 'historyCount', '不能重複使用最近幾次的密碼', '次', '')}
          {num('password', 'changeIntervalDays', '兩次改密碼至少間隔', '天', '避免連改好幾次繞過歷史限制')}
          {num('password', 'resetIntervalHours', '忘記密碼信的有效時間', '小時', '')}
          <Switch checked={s.password.forceChangeOnExpire} onChange={(v) => { setS({ ...s, password: { ...s.password, forceChangeOnExpire: v } }); setDirty(true) }} label="密碼過期時強制變更才能繼續使用" />
          <Switch checked={s.password.logoutAfterChange} onChange={(v) => { setS({ ...s, password: { ...s.password, logoutAfterChange: v } }); setDirty(true) }} label="改密碼後，其他裝置自動登出" />
          <div className="help">密碼一律至少 12 個字元，包含數字、大寫、小寫、符號其中三種。</div>
        </div></section>
        <div className="stack">
          <section className="card"><div className="card-h"><h2>登入</h2></div><div className="card-b stack">
            {num('login', 'maxFailures', '密碼連續錯誤幾次就鎖定', '次', '')}
            {num('login', 'lockMinutes', '鎖定時間', '分鐘', '鎖定期間管理者可以手動解除')}
            {num('login', 'idleLogoutMinutes', '閒置多久自動登出', '分鐘', '登出前 1 分鐘會跳出提醒')}
            {num('login', 'idleDisableDays', '多久沒登入就自動停用帳號', '天', '救援帳號不受影響')}
          </div></section>
          <section className="card"><div className="card-h"><ShieldCheck size={18} className="faint" /><h2>兩步驟驗證</h2></div><div className="card-b stack">
            <Switch checked={s.twofa.enabled} disabled={!me!.site.isMain} onChange={(v) => { setS({ ...s, twofa: { enabled: v } }); setDirty(true) }} label="開啟兩步驟驗證" />
            <div className="help">登入時要再輸入寄到信箱的 6 位數驗證碼。<b>帳號本身也開啟的使用者才需要驗證</b>，可以在使用者編輯頁個別設定。{!me!.site.isMain && '這個設定由主站台統一管理。'}</div>
          </div></section>
        </div>
      </div>
    </>
  )
}

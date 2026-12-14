// 個人專區：姓名、信箱、變更密碼（強制改密碼時只能先做這件事）
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Check, Circle, KeyRound, ShieldAlert } from 'lucide-react'
import { passwordProblems } from '@zz/shared'
import { api } from '../../lib/api'
import { useErrors } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import { Button, Field, FormErrors, invalid, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

export default function Profile() {
  const { me, refresh } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  const [sp] = useSearchParams()
  useCrumbs([{ label: '個人專區' }])
  const [name, setName] = useState(me!.name), [email, setEmail] = useState(me!.email)
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const p1 = useErrors(), p2 = useErrors()
  const force = me!.mustChange || !!sp.get('force')
  const rules = [
    { ok: pw.next.length >= 12, text: '至少 12 個字元' },
    { ok: [/\d/, /[A-Z]/, /[a-z]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw.next)).length >= 3, text: '數字、大寫、小寫、符號其中三種' },
    { ok: !!pw.next && pw.next === pw.confirm, text: '兩次輸入一樣' },
    { ok: !!pw.next && pw.next !== pw.current, text: '和目前的密碼不同' },
  ]
  const saveProfile = async () => {
    p1.clear()
    try { const r = await api.put<{ message: string }>('/auth/profile', { name, email }); ui.ok(r.message); await refresh() } catch (e) { p1.take(e); ui.fail(e) }
  }
  const savePw = async () => {
    p2.clear()
    const local: Record<string, string> = {}
    if (!pw.current) local.current = '請輸入目前的密碼'
    const probs = passwordProblems(pw.next); if (probs.length) local.next = '新密碼' + probs.join('、')
    if (pw.next !== pw.confirm) local.confirm = '兩次輸入的新密碼不一樣'
    if (Object.keys(local).length) { p2.setErrors(local); return }
    try {
      const r = await api.put<{ message: string }>('/auth/password', pw)
      ui.ok(r.message); setPw({ current: '', next: '', confirm: '' })
      await refresh(); if (force) nav('/panel')
    } catch (e) { p2.take(e); ui.fail(e) }
  }
  return (
    <>
      <div className="page-head"><div><h1>個人專區</h1><p className="desc">帳號 <span className="mono">{me!.account}</span>・{me!.roleLabel}</p></div></div>
      {force && <div className="notice warn" style={{ marginBottom: 16 }}><ShieldAlert />{me!.mustChange ? '為了帳號安全，請先設定新的密碼（第一次登入、管理者重設過，或密碼已超過有效期限）。改完才能使用其他功能。' : '請設定新密碼。'}</div>}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="pf-t">
          <div className="card-h"><h2 id="pf-t">基本資料</h2></div>
          <form className="card-b stack" onSubmit={(e) => { e.preventDefault(); void saveProfile() }} noValidate>
            <FormErrors errors={Object.keys(p1.errors).length > 1 ? p1.errors : {}} />
            <Field label="姓名" required htmlFor="pf-name" error={p1.errors.name}><input id="pf-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} disabled={force} {...invalid(p1.errors, 'name')} /></Field>
            <Field label="電子信箱" required htmlFor="pf-email" error={p1.errors.email} help="忘記密碼與系統通知會寄到這裡。"><input id="pf-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={force} {...invalid(p1.errors, 'email')} /></Field>
            <div className="row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary" disabled={force} onClick={saveProfile}>儲存</Button></div>
          </form>
        </section>
        <section className="card" aria-labelledby="pw-t">
          <div className="card-h"><KeyRound size={18} className="faint" /><h2 id="pw-t">變更密碼</h2></div>
          <form className="card-b stack" onSubmit={(e) => { e.preventDefault(); void savePw() }} noValidate>
            <FormErrors errors={Object.keys(p2.errors).length > 1 ? p2.errors : {}} />
            <Field label="目前的密碼" required htmlFor="pw-c" error={p2.errors.current}><input id="pw-c" className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} {...invalid(p2.errors, 'current')} /></Field>
            <Field label="新密碼" required htmlFor="pw-n" error={p2.errors.next}><input id="pw-n" className="input" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} aria-describedby="pw-rules" {...invalid(p2.errors, 'next')} /></Field>
            <ul id="pw-rules" style={{ listStyle: 'none', padding: 0, margin: '-6px 0 0', display: 'grid', gap: 4, fontSize: 13 }} aria-label="密碼規則">
              {rules.map((r) => <li key={r.text} className="row" style={{ color: r.ok ? 'var(--ok)' : 'var(--muted)' }}>{r.ok ? <Check size={14} /> : <Circle size={14} />}{r.text}<span className="sr-only">{r.ok ? '（符合）' : '（尚未符合）'}</span></li>)}
            </ul>
            <Field label="再輸入一次新密碼" required htmlFor="pw-r" error={p2.errors.confirm}><input id="pw-r" className="input" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} {...invalid(p2.errors, 'confirm')} /></Field>
            <div className="help">也不能和最近用過的密碼相同。變更後，其他裝置上的登入會自動登出。</div>
            <div className="row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary" onClick={savePw}>變更密碼</Button></div>
          </form>
        </section>
      </div>
    </>
  )
}

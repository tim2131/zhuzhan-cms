// 登入：站台、帳號密碼、兩步驟驗證；登入後回到原本要開的頁面（只接受本站網址）
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { ArrowRight, Eye, EyeOff, Globe, Info, ShieldCheck } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/session'
import { Button, Field, invalid, Seg } from '../../ui/ui'
import { Logo } from '../brand'

const safeNext = (n: string | null) => (n && /^\/panel(\/|$)/.test(n) && !n.startsWith('//') && n !== '/panel/login' ? n : '/panel')

export default function Login() {
  const { me, demo, refresh, ready } = useSession()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const [site, setSite] = useState('main')
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState<{ msg: string; fields: Record<string, string> } | null>(null)
  const [otp, setOtp] = useState<{ email: string; demoCode: string } | null>(null)
  const [code, setCode] = useState('')
  // 站長登入：用正式資料（永久保存）的站長帳號；示範帳號的資料會到期清除
  const [owner, setOwner] = useState(false)
  useEffect(() => { document.title = '登入｜築站' }, [])
  if (!ready) return null
  if (me && !otp) return <Navigate to={me.mustChange ? '/panel/profile?force=1' : safeNext(sp.get('next'))} replace />

  const done = async (mustChange: boolean) => { await refresh(); nav(mustChange ? '/panel/profile?force=1' : safeNext(sp.get('next')), { replace: true }) }
  const submit = async (acc = account, pw = password) => {
    setErr(null)
    const fields: Record<string, string> = {}
    if (!acc.trim()) fields.account = '請輸入帳號'
    if (!pw) fields.password = '請輸入密碼'
    if (Object.keys(fields).length) { setErr({ msg: Object.values(fields).join('；'), fields }); return }
    try {
      const r = await api.post<{ otp: boolean; email?: string; demoCode?: string; mustChange?: boolean }>('/auth/login', owner ? { site, account: acc, password: pw, owner: true } : { site, account: acc, password: pw })
      if (r.otp) { setOtp({ email: r.email!, demoCode: r.demoCode! }); return }
      await done(!!r.mustChange)
    } catch (e) { setErr({ msg: e instanceof ApiError ? e.message : '登入失敗', fields: e instanceof ApiError ? e.fields : {} }) }
  }
  const verify = async () => {
    setErr(null)
    try { const r = await api.post<{ mustChange: boolean }>('/auth/otp', { code }); await done(r.mustChange) }
    catch (e) { if (e instanceof ApiError && e.code === 'OTP_EXPIRED') { setOtp(null); setCode('') } setErr({ msg: e instanceof ApiError ? e.message : '驗證失敗', fields: {} }) }
  }
  const notice = sp.get('expired') ? '登入已過期，請重新登入，登入後會回到原本的頁面' : sp.get('idle') ? '閒置太久，已自動登出。重新登入後會回到原本的頁面' : sp.get('next') ? '請先登入' : null

  return (
    <div className="auth-page">
    <header className="auth-top">
      <Link to="/panel/login" className="auth-brand" aria-label="築站 ZHUZHAN CMS"><Logo className="logo" /><span><b>築站</b><small>ZHUZHAN CMS</small></span></Link>
      <a className="btn btn-ghost btn-sm" href="/"><Globe /><span>回到前台網站</span></a>
    </header>
    <div className="auth">
      <div className="auth-art">
        <Blocks />
        <h1>一個後台，<br />什麼網站都蓋得出來</h1>
        <p>美術館、表演廳、選物店，三個風格完全不同的示範網站，都是用同一個後台拖拉做出來的。</p>
      </div>
      <div className="auth-form">
        <div className="auth-card">
          {!otp ? (<>
            <div><h2>登入後台</h2><p className="muted" style={{ marginTop: 4 }}>{owner ? '用站長帳號登入，修改的內容會永久保存。' : '這是作品集示範，可以直接用下方的示範帳號登入。'}</p></div>
            {demo?.ownerLogin && <Seg label="登入方式" value={owner ? 'owner' : 'demo'} onChange={(v) => { setOwner(v === 'owner'); setErr(null); setAccount(''); setPassword('') }} options={[{ value: 'demo', label: '示範帳號' }, { value: 'owner', label: '站長登入（正式資料）' }]} />}
            {notice && <div className="notice"><Info />{notice}</div>}
            {err && <div className="notice danger" role="alert"><Info />{err.msg}</div>}
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
              <Field label="站台" htmlFor="l-site">
                <select id="l-site" className="select" value={site} onChange={(e) => setSite(e.target.value)}>
                  {(demo?.sites ?? [{ code: 'main', name: '主站台', isMain: true }]).map((s) => <option key={s.code} value={s.code}>{s.name}{s.isMain ? '（主站台）' : ''}</option>)}
                </select>
              </Field>
              <Field label="帳號或電子信箱" htmlFor="l-acc" error={err?.fields.account}>
                <input id="l-acc" className="input" autoComplete="username" value={account} onChange={(e) => setAccount(e.target.value)} {...invalid(err?.fields ?? {}, 'account')} />
              </Field>
              <Field label="密碼" htmlFor="l-pw" error={err?.fields.password}>
                <div className="input-group">
                  <input id="l-pw" className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid(err?.fields ?? {}, 'password')} />
                  <Button icon={show ? <EyeOff /> : <Eye />} aria-label={show ? '隱藏密碼' : '顯示密碼'} aria-pressed={show} onClick={() => setShow(!show)} />
                </div>
              </Field>
              <Button type="submit" variant="primary" size="lg" block onClick={() => submit()}>登入</Button>
            </form>
            {!owner && site === 'main' && demo && demo.accounts.length > 0 && (
              <div>
                <div className="section-title">示範帳號（密碼都是 <span className="mono">{demo.password}</span>）</div>
                <div className="demo-accounts">
                  {demo.accounts.map((a) => (
                    <Button plain key={a.account} className="demo-acc" onClick={async () => { setAccount(a.account); setPassword(demo.password); await submit(a.account, demo.password) }}>
                      <span className="avatar" aria-hidden>{a.name.slice(-2)}</span>
                      <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}><span className="who">{a.name}・{a.role === 'super' ? '最高管理者' : a.role === 'admin' ? '一般管理者' : '投稿者'}</span><span className="hint" style={{ display: 'block' }}>{a.hint}</span></span>
                      <ArrowRight size={16} className="faint" />
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {!owner && site !== 'main' && demo && demo.accounts.length > 0 && <div className="notice"><Info />這個站台的管理者帳號：{site}-info，密碼同上。</div>}
          </>) : (<>
            <div><div className="icon-wrap" style={{ width: 44, height: 44, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--brand-soft)', color: 'var(--brand)', marginBottom: 12 }}><ShieldCheck /></div><h2>兩步驟驗證</h2><p className="muted" style={{ marginTop: 4 }}>驗證碼已寄到 {otp.email}，5 分鐘內有效。</p></div>
            <div className="notice"><Info /><span>示範版不寄信，驗證碼是 <b className="mono" style={{ letterSpacing: '.2em' }}>{otp.demoCode}</b></span></div>
            {err && <div className="notice danger" role="alert"><Info />{err.msg}</div>}
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void verify() }}>
              <Field label="6 位數驗證碼" htmlFor="l-otp">
                <input id="l-otp" className="input otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <Button type="submit" variant="primary" size="lg" block disabled={code.length !== 6} onClick={verify}>驗證並登入</Button>
              <Button variant="ghost" onClick={() => { setOtp(null); setCode(''); setErr(null) }}>回上一步</Button>
            </form>
          </>)}
        </div>
      </div>
    </div>
    <footer className="panel-foot"><span>築站 ZHUZHAN CMS</span><span>作品集示範網站：單位、人物與資料皆為虛構</span><span>© {new Date().getFullYear()}</span></footer>
    </div>
  )
}

/** 登入頁插畫：一層一層往上疊的方塊 */
function Blocks() {
  return (
    <svg viewBox="0 0 420 300" role="img" aria-label="層層堆疊的方塊插畫" style={{ width: '100%', maxWidth: 460, margin: '40px 0 0', alignSelf: 'center' }}>
      <defs><linearGradient id="g1" x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity=".75" /></linearGradient></defs>
      {[[40, 230, 340, '#fff', 1], [80, 178, 290, '#9fd6df', 1], [120, 126, 230, '#fff', .75], [160, 74, 170, '#f3b37a', 1]].map(([x, y, w, c, o], i) => (
        <g key={i} opacity={o as number}>
          <rect x={x as number} y={y as number} width={w as number} height={40} rx={8} fill={c as string} />
          {Array.from({ length: Math.floor((w as number) / 46) }, (_, k) => <rect key={k} x={(x as number) + 14 + k * 46} y={(y as number) + 12} width={30} height={16} rx={3} fill="#0e5a6b" opacity={.14} />)}
        </g>
      ))}
      <circle cx="350" cy="60" r="22" fill="#f3b37a" opacity=".9" />
      <path d="M40 270h340" stroke="#fff" strokeOpacity=".4" strokeWidth="2" strokeDasharray="4 6" />
    </svg>
  )
}

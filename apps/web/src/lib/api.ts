// 與後端溝通：自動帶 CSRF 標頭與目前的站台、統一錯誤格式（所有欄位錯誤一次帶回）
import { siteHeader } from './site'

let csrf = ''
export const setCsrf = (t: string) => { csrf = t }
/** 以 cookie 裡的值為準（同時開多個請求時，回應的先後順序不會造成不一致） */
export const getCsrf = () => document.cookie.match(/(?:^|;\s*)zz_csrf=([^;]+)/)?.[1] ?? csrf

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR', public fields: Record<string, string> = {}, public details: unknown = null) { super(message) }
}

type Q = Record<string, string | number | boolean | undefined | null>
export const qs = (q: Q = {}) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** 未登入、閒置過久（401）或正在管理的站台不見了（SITE_GONE）時通知版面處理 */
type Listener = (e: ApiError) => void
const listeners = new Set<Listener>()
export const onAuthError = (fn: Listener) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/* ------------------------------------------------------------ 伺服器喚醒
 * 示範站的 API 放在免費主機，閒置 15 分鐘會休眠，第一次連線約要 1 分鐘。
 * 請求超過 3 秒還沒回來就顯示「伺服器啟動中」畫面；休眠中常見的閘道錯誤（502/503/504）與斷線，
 * 讀取類請求（GET）會自動重試，最多等 100 秒，訪客不會看到錯誤頁。 */
export type WakeState = { waking: boolean; since: number }
let wake: WakeState = { waking: false, since: 0 }
let pending = 0
const wakeListeners = new Set<(w: WakeState) => void>()
export const onWake = (fn: (w: WakeState) => void) => { wakeListeners.add(fn); fn(wake); return () => { wakeListeners.delete(fn) } }
const setWake = (waking: boolean, from = Date.now()) => {
  if (waking === wake.waking) return
  wake = { waking, since: waking ? from : 0 }
  wakeListeners.forEach((fn) => fn(wake))
}
const WAKE_AFTER = 3000, WAKE_MAX = 100_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** 先叫醒 API（不等結果），例如一進網站就呼叫 */
export const wakeUp = () => { void fetch('/api/health', { cache: 'no-store' }).catch(() => {}) }

/** 和 fetch 一樣，但伺服器休眠時會顯示啟動畫面並自動重試（前台元件也用這個） */
export const wfetch = (url: string, init: RequestInit = {}) => send((init.method ?? 'GET').toUpperCase(), url, init)

async function send(method: string, url: string, init: RequestInit): Promise<Response> {
  const start = Date.now()
  pending++
  const timer = setTimeout(() => setWake(true, start), WAKE_AFTER)
  try {
    for (let attempt = 0; ; attempt++) {
      let r: Response | null = null
      try { r = await fetch(url, init) } catch { r = null }
      // 我們的 API 回的錯誤一定是 JSON；502/503/504 且不是 JSON，代表主機還沒醒（或閘道逾時）
      const asleep = !r || ([502, 503, 504].includes(r.status) && !(r.headers.get('content-type') ?? '').includes('json'))
      if (!asleep) return r!
      if (method !== 'GET' || Date.now() - start > WAKE_MAX) {
        if (!r) throw new ApiError(0, '網路連線中斷，請確認網路後再試一次', 'NETWORK')
        return r
      }
      setWake(true, start)
      await sleep(Math.min(8000, 1500 * 2 ** Math.min(attempt, 3)))
    }
  } finally {
    clearTimeout(timer)
    if (--pending === 0) setWake(false)
  }
}

async function req<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const raw = body instanceof Blob || body instanceof ArrayBuffer
  const r = await send(method, `/api${url}`, {
    method, credentials: 'include',
    headers: { ...siteHeader(), ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-csrf-token': getCsrf(), 'x-panel-path': location.pathname } : {}), ...headers },
    body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
  })
  const text = await r.text()
  let data: unknown = {}
  try { data = text ? JSON.parse(text) : {} } catch { data = {} }
  if (!r.ok) {
    const e = (data as { error?: { message?: string; code?: string; details?: unknown } })?.error ?? {}
    const fields = e.details && typeof e.details === 'object' && !Array.isArray(e.details) ? Object.fromEntries(Object.entries(e.details as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {}
    const msg = r.status === 503 && !e.message ? '系統暫時無法使用，請稍後再試' : e.message ?? '連線發生問題，請稍後再試'
    const err = new ApiError(r.status, msg, e.code, fields, e.details ?? null)
    if ((r.status === 401 || e.code === 'SITE_GONE') && url.startsWith('/panel')) listeners.forEach((fn) => fn(err))
    throw err
  }
  return data as T
}

export const api = {
  get: <T>(url: string, q?: Q) => req<T>('GET', url + qs(q)),
  post: <T>(url: string, body: unknown = {}) => req<T>('POST', url, body),
  put: <T>(url: string, body: unknown = {}) => req<T>('PUT', url, body),
  upload: <T>(url: string, file: Blob, headers: Record<string, string>) => req<T>('POST', url, file, { 'content-type': 'application/octet-stream', ...headers }),
}

/** 下載（匯出 CSV）：用 fetch 帶 cookie，再交給瀏覽器存檔 */
export async function download(url: string, fallbackName: string) {
  const r = await fetch(`/api${url}`, { credentials: 'include', headers: siteHeader() })
  if (!r.ok) throw new ApiError(r.status, '匯出失敗，請稍後再試')
  const cd = r.headers.get('content-disposition') ?? ''
  const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? fallbackName)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

// Vercel 邊緣轉送：前台與後台放在 Vercel（不會休眠、開啟最快），/api 轉送到 Render 上的 Laravel
// - 前後端同網域：登入 cookie 不會被瀏覽器當成第三方 cookie 擋掉
// - 帶上訪客真實 IP 與用共用密鑰（EDGE_SECRET）算出的簽章，Laravel 才能正確依訪客限流；簽章不對的請求不會被採信
// 需要在 Vercel 專案設定環境變數：API_ORIGIN（例如 https://zhuzhan-api.onrender.com）、EDGE_SECRET（與 Render 相同）
//
// 轉送原則（避免連線卡住）：
// - 只轉送白名單標頭，不把 Vercel 內部標頭、壓縮協商、連線控制標頭帶過去
// - 要求後端不壓縮（identity），整包讀完再回給瀏覽器，長度與編碼不會對不上
// - 最多等 75 秒（Render 冷啟動約 1 分鐘）；逾時回 503，前端會顯示「正在喚醒」並自動重試
export const config = { matcher: '/api/:path*' }

const PASS_REQ = [
  'accept', 'accept-language', 'content-type', 'cookie', 'origin', 'referer', 'user-agent', 'x-csrf-token', 'x-requested-with', 'if-none-match', 'range',
  // 後台自己的標頭（要和 apps/server/config/cors.php 的 allowed_headers 一致，少一個功能就會壞：例如少了 x-filename 就不能上傳檔案）
  'x-site', 'x-panel-path', 'x-filename', 'x-replace-id', 'x-category-id', 'x-alt',
]
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']
const TIMEOUT_MS = 75_000

/**
 * 不直接送出共用密鑰：改送「時間.簽章」（HMAC-SHA256，內容是時間與訪客 IP）。
 * 就算標頭被記進紀錄，也只能在 2 分鐘內、同一個 IP 使用，無法拿來偽造其他訪客的 IP
 */
async function sign(secret, ip) {
  const ts = String(Math.floor(Date.now() / 1000))
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}|${ip}`)))
  return `${ts}.${[...mac].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

const waking = () => new Response('API waking up', { status: 503, headers: { 'content-type': 'text/plain', 'retry-after': '5', 'cache-control': 'no-store' } })

export default async function middleware(request) {
  const origin = process.env.API_ORIGIN
  if (!origin) return new Response(JSON.stringify({ error: { code: 'NOT_CONFIGURED', message: '尚未設定 API 位址' } }), { status: 503, headers: { 'content-type': 'application/json' } })
  const url = new URL(request.url)
  const headers = new Headers()
  for (const h of PASS_REQ) {
    const v = request.headers.get(h)
    if (v) headers.set(h, v)
  }
  headers.set('accept-encoding', 'identity')
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
  if (ip) headers.set('x-zz-client-ip', ip)
  if (process.env.EDGE_SECRET) headers.set('x-zz-edge-sig', await sign(process.env.EDGE_SECRET, ip))
  headers.set('x-forwarded-proto', 'https')
  const hasBody = !['GET', 'HEAD'].includes(request.method)
  try {
    const body = hasBody ? await request.arrayBuffer() : undefined
    const res = await fetch(origin.replace(/\/$/, '') + url.pathname + url.search, {
      method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const buf = request.method === 'HEAD' ? null : await res.arrayBuffer()
    const out = new Headers(res.headers)
    for (const h of DROP_RES) out.delete(h)
    return new Response(buf, { status: res.status, statusText: res.statusText, headers: out })
  } catch {
    // 伺服器休眠中、還在啟動或逾時：回 503（純文字），前端會顯示「正在喚醒」並自動重試
    return waking()
  }
}

// Vercel 邊緣轉送：前台與後台放在 Vercel（不會休眠、開啟最快），/api 轉送到 Render 上的 Laravel
// - 前後端同網域：登入 cookie 不會被瀏覽器當成第三方 cookie 擋掉
// - 帶上訪客真實 IP 與共用密鑰（EDGE_SECRET），Laravel 才能正確依訪客限流；沒有密鑰的請求不會被採信
// 需要在 Vercel 專案設定環境變數：API_ORIGIN（例如 https://zhuzhan-api.onrender.com）、EDGE_SECRET（與 Render 相同）
export const config = { matcher: '/api/:path*' }

const HOP = ['host', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'x-zz-edge-secret', 'x-zz-client-ip']

export default async function middleware(request) {
  const origin = process.env.API_ORIGIN
  if (!origin) return new Response(JSON.stringify({ error: { code: 'NOT_CONFIGURED', message: '尚未設定 API 位址' } }), { status: 503, headers: { 'content-type': 'application/json' } })
  const url = new URL(request.url)
  const headers = new Headers(request.headers)
  for (const h of HOP) headers.delete(h)
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
  if (ip) headers.set('x-zz-client-ip', ip)
  if (process.env.EDGE_SECRET) headers.set('x-zz-edge-secret', process.env.EDGE_SECRET)
  headers.set('x-forwarded-proto', 'https')
  const hasBody = !['GET', 'HEAD'].includes(request.method)
  try {
    return await fetch(origin.replace(/\/$/, '') + url.pathname + url.search, {
      method: request.method, headers, body: hasBody ? request.body : undefined, redirect: 'manual', ...(hasBody ? { duplex: 'half' } : {}),
    })
  } catch {
    // 伺服器休眠中、還在啟動：回 503（純文字），前端會顯示「正在喚醒」並自動重試
    return new Response('API waking up', { status: 503, headers: { 'content-type': 'text/plain', 'retry-after': '5' } })
  }
}

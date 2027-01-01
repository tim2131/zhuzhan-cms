// 前台開場加速：登入狀態、站台、頁面內容同時要，不用一個等一個；導覽列與輪播也先拿好
// 只用在「剛打開網站」的那一次；之後換頁照原本的方式讀取
import { wfetch } from './api'

const primed = new Map<string, Promise<Response>>()
const get = (url: string) => wfetch(url, { credentials: 'include' })

/** 從網址算出這一頁需要哪些資料（規則和 SiteApp 的路由相同） */
function urls(path: string) {
  const m = /^\/t\/([^/]+)(\/.*)?$/.exec(path)
  const base = `/api/pub/${m ? decodeURIComponent(m[1]) : 'main'}`
  const rest = (m ? m[2] ?? '' : path).replace(/^\/|\/$/g, '')
  const post = /^post\/(\d+)$/.exec(rest)
  const list = rest === 'news' || rest === 'search' || (!post && rest.includes('/'))
  return { base, site: `${base}/site`, body: list ? null : post ? `${base}/post/${post[1]}` : `${base}/page${rest ? `?slug=${encodeURIComponent(decodeURIComponent(rest))}` : ''}` }
}

function start(url: string, base: string) {
  if (primed.has(url)) return
  const p = get(url)
  primed.set(url, p)
  // 內容一到，裡面用到的導覽列與輪播就先拿（放進元件共用的快取）
  p.then(async (r) => {
    if (!r.ok) return
    const ids = [...(await r.clone().text()).matchAll(/(nav|feed)(?:&quot;|\\")\s*:\s*(\d+)/g)]
    if (!ids.length) return
    const { getJson } = await import('../site/widgets')
    ids.forEach(([, kind, id]) => void getJson(`${base}/${kind}/${id}`))
  }).catch(() => {})
}

/** 開場先送出請求；第一次進站還沒有示範環境，要等 session 建好才能呼叫 */
export function prime(path = location.pathname) {
  if (/^\/(panel|preview)(\/|$)/.test(path)) return
  const u = urls(path)
  start(u.site, u.base)
  if (u.body) start(u.body, u.base)
}
let opened = false
/** 第一次進站：示範環境剛建好，站台與頁面內容一起要（之後換頁照原本的方式讀取） */
export function primeOnce(path: string) {
  if (opened) return
  opened = true
  prime(path)
}

/** 以前來過（已經有示範環境）：一打開就可以先要資料 */
export const returning = () => /(?:^|;\s*)zz_csrf=/.test(document.cookie)

/** 讀資料：有先送出的就用那一份；示範環境過期（401）或斷線就重新要一次 */
export async function load(url: string): Promise<Response> {
  const p = primed.get(url)
  if (p) {
    primed.delete(url)
    const r = await p.catch(() => null)
    if (r && r.status !== 401) return r
  }
  return get(url)
}

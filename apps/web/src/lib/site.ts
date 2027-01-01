// 這個分頁正在管理哪個站台。
// 每個分頁各自記（sessionStorage），所以同時開兩個分頁管兩個站台，不會互相影響；
// 新開的分頁沿用最後操作的那個分頁（localStorage）；網址帶 ?site=代號 時以網址為準，方便從前台或另開分頁直接進到某個站台。
const KEY = 'zz:site'
const CODE = /^[a-z0-9-]{1,40}$/

const inPanel = () => /^\/panel(\/(?!login)|$)/.test(location.pathname)
const ask = () => { const v = inPanel() ? new URLSearchParams(location.search).get('site') : null; return v && CODE.test(v) ? v : null }
const read = (box: () => Storage) => { try { const v = box().getItem(KEY); return v && CODE.test(v) ? v : null } catch { return null } }
const write = (box: () => Storage, v: string | null) => { try { if (v) box().setItem(KEY, v); else box().removeItem(KEY) } catch { /* 瀏覽器不給存就只記在這個分頁的記憶體 */ } }

let current = ask() ?? read(() => sessionStorage) ?? read(() => localStorage)
// 一打開就記進這個分頁：之後別的分頁換了站台，這裡重新整理也不會跟著換
if (inPanel() && current) write(() => sessionStorage, current)

export const tabSite = () => current
export function setTabSite(code: string | null) {
  current = code
  write(() => sessionStorage, code)
  write(() => localStorage, code)
}
/** 每個後台請求都帶上：後端以它決定要讀寫哪個站台 */
export const siteHeader = (): Record<string, string> => (current ? { 'x-site': current } : {})

// 回到這個分頁時記成「最後操作的站台」，從這裡另開的分頁才會是同一個站台
addEventListener('focus', () => { if (current && inPanel()) write(() => localStorage, current) })

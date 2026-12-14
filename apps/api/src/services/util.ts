// 共用小工具：日期格式、LIKE 跳脫
/** 資料庫的 DATETIME（UTC 字串）→ ISO */
export const iso = (v: unknown) => (v ? new Date(String(v).replace(' ', 'T') + 'Z').toISOString() : null)
/** 資料庫的 DATE → YYYY-MM-DD */
export const ymd = (v: unknown) => (v ? String(v).slice(0, 10) : null)
export const like = (s: string) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%'
/** 台灣時間的今天 YYYY-MM-DD */
export const taipeiToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
export const dt = (v: unknown) => new Date(String(v).replace(' ', 'T') + 'Z')
/** 分頁參數 */
export function paging(query: Record<string, unknown>, maxPer = 100) {
  const page = Math.max(1, Math.min(10000, parseInt(String(query.page ?? '1'), 10) || 1))
  const per = Math.max(1, Math.min(maxPer, parseInt(String(query.per ?? '20'), 10) || 20))
  return { page, per, offset: (page - 1) * per }
}
export const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
export const int = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null }

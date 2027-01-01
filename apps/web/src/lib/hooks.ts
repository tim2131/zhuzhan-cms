import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'

/** 讀資料：以最新的查詢為準（前一次還沒回來就換條件，舊結果丟掉） */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)
  const load = useCallback(async () => {
    const my = ++seq.current
    setLoading(true)
    try { const d = await fn(); if (my === seq.current) { setData(d); setError(null) } }
    catch (e) { if (my === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, '讀取失敗')) }
    finally { if (my === seq.current) setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { void load() }, [load])
  return { data, error, loading, reload: load, setData }
}

/** 列表排序記一小時：持續使用的人沿用自己的排序，超過一小時沒開就回到預設 */
export function useRemembered<T>(key: string, initial: T): [T, (v: T) => void] {
  const read = (): T => {
    try { const raw = localStorage.getItem(`zz:${key}`); if (raw) { const { v, at } = JSON.parse(raw); if (Date.now() - at < 3600e3) return v } } catch { /* 無法使用 localStorage 時用預設值 */ }
    return initial
  }
  const [v, setV] = useState<T>(read)
  const set = (nv: T) => { setV(nv); try { localStorage.setItem(`zz:${key}`, JSON.stringify({ v: nv, at: Date.now() })) } catch { /* 略過 */ } }
  return [v, set]
}

/** 防抖（搜尋框） */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

/** 表單：欄位錯誤（含伺服器回傳的） */
export function useErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const take = (e: unknown) => { if (e instanceof ApiError) setErrors(e.fields) }
  return { errors, setErrors, take, clear: () => setErrors({}) }
}

/** 離開頁面前提醒還沒儲存；切換站台前也用 hasUnsaved() 先問一次 */
let unsaved = 0
export const hasUnsaved = () => unsaved > 0
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    unsaved++
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => { unsaved--; window.removeEventListener('beforeunload', h) }
  }, [dirty])
}

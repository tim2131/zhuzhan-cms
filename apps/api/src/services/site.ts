// 站台與站台設定：設定存成 JSON，讀取時與預設值合併（新增的設定項目不必改資料）
import { DEFAULT_THEME, DEFAULT_USER_SETTINGS, DEFAULT_WEB_SETTINGS } from '@zz/shared'
import { exec, json, q, type Db } from '../db/pool'
import type { SiteSettings } from '../types'

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export function merge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : (over as T))
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? merge((base as Record<string, unknown>)[k], v) : v
  return out as T
}

export const normalizeSettings = (raw: unknown): SiteSettings => {
  const s = json<Partial<SiteSettings>>(raw, {})
  return {
    web: merge(DEFAULT_WEB_SETTINGS, s.web),
    users: merge(DEFAULT_USER_SETTINGS, s.users),
    theme: merge(DEFAULT_THEME, s.theme),
    permissions: s.permissions,
    cssHistory: s.cssHistory ?? [],
  }
}

export interface SiteRow { id: number; code: string; name: string; isMain: boolean; status: string; settings: SiteSettings }

export async function getSite(db: Db, sbx: string, by: { id?: number; code?: string }): Promise<SiteRow | null> {
  const [r] = by.id != null
    ? await q(db, 'SELECT * FROM sites WHERE sandbox_id = ? AND id = ?', [sbx, by.id])
    : await q(db, 'SELECT * FROM sites WHERE sandbox_id = ? AND code = ?', [sbx, by.code ?? 'main'])
  if (!r) return null
  return { id: r.id as number, code: r.code as string, name: r.name as string, isMain: !!r.is_main, status: r.status as string, settings: normalizeSettings(r.settings) }
}

export async function mainSiteId(db: Db, sbx: string) {
  const [r] = await q<{ id: number }>(db, 'SELECT id FROM sites WHERE sandbox_id = ? AND is_main = 1', [sbx])
  return r?.id
}

/** 更新設定的某一段（web / users / theme / permissions） */
export async function saveSettings<K extends keyof SiteSettings>(db: Db, siteId: number, key: K, value: SiteSettings[K]) {
  const [r] = await q(db, 'SELECT settings FROM sites WHERE id = ?', [siteId])
  const s = json<Record<string, unknown>>(r?.settings, {})
  s[key] = value
  await exec(db, 'UPDATE sites SET settings = ?, updated_at = ? WHERE id = ?', [JSON.stringify(s), new Date(), siteId])
}

// 匯出給 Laravel 後端用的資料（單一來源：TypeScript 的 @zz/shared 與示範資料）
//  1. resources/shared/constants.json：權限表、預設設定、上傳格式…（前後端共用，避免兩邊寫死不一致）
//  2. database/demo/snapshot.json：一份完整的示範網站資料；建立訪客沙盒時複製一份並重新對應 ID
// 用法：npx tsx --env-file=../../.env scripts-export.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import * as S from '@zz/shared'
import { pool, q } from './src/db/pool'
import { createSandbox } from './src/services/sandbox'

const OUT = resolve(import.meta.dirname, '../server')
const write = (rel: string, data: unknown) => {
  const p = resolve(OUT, rel); mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(data, null, 1) + '\n'); console.log('寫入', rel)
}

write('resources/shared/constants.json', {
  brand: S.BRAND, demoPassword: S.DEMO_PASSWORD, roles: S.ROLES, roleLabel: S.ROLE_LABEL, roleRank: S.ROLE_RANK, demoAccounts: S.DEMO_ACCOUNTS,
  visibility: S.VISIBILITY, trashDays: S.TRASH_DAYS, modules: S.MODULES,
  permissions: S.PERMISSION_LIST.map(([code, desc, module, roles, opt]) => ({ code, desc, module, roles, ...opt })),
  componentCategories: S.COMPONENT_CATEGORIES, components: S.COMPONENTS,
  defaultUserSettings: S.DEFAULT_USER_SETTINGS, userSettingLimits: S.USER_SETTING_LIMITS, defaultWebSettings: S.DEFAULT_WEB_SETTINGS,
  defaultTheme: S.DEFAULT_THEME, motionPresets: S.MOTION_PRESETS, langs: S.LANGS,
  bulkActions: S.BULK_ACTIONS, contentStatus: S.CONTENT_STATUS, uploadTypes: S.UPLOAD_TYPES, uploadMaxBytes: S.UPLOAD_MAX_BYTES, imageWidths: S.IMAGE_WIDTHS,
  builtinLayouts: S.BUILTIN_LAYOUTS, pageStarters: S.PAGE_STARTERS, motionSpeed: S.MOTION_SPEED,
  ai: { promptVersion: S.AI_PROMPT_VERSION, providers: S.AI_PROVIDERS, limits: S.AI_LIMITS, actionTypes: S.AI_ACTION_TYPES, systemPrompt: S.AI_SYSTEM_PROMPT, examples: S.aiExamples(), layouts: S.aiLayouts(), kindLabel: S.AI_KIND_LABEL },
  fonts: ['Noto Sans TC', 'Noto Serif TC', 'LXGW WenKai TC', 'Taipei Sans TC', 'system-ui'],
  // 新增站台時的起始內容（{{NAME}} 換成站台名稱、987654321 換成導覽列 ID）
  newSite: {
    home: S.B.hero('/seed/banner-2.jpg', '{{NAME}}', '歡迎來到我們的網站', '', { align: 'center' }) + S.B.section(S.B.postCards({ category: 'latest-news', count: 3, title: '最新消息' })),
    header: S.B.navbar(987654321),
    footer: '<footer class="zz-footer"><div class="zz-container"><p>© {{YEAR}} {{NAME}}</p></div></footer>',
  },
})

// ---- 示範資料快照：日期存成「距離匯出當下幾秒／幾天」，複製時以當下時間重新換算，資料永遠是新的
const now = Date.now()
const DT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, D = /^\d{4}-\d{2}-\d{2}$/
const rel = (v: unknown) => {
  if (typeof v !== 'string') return v
  if (DT.test(v)) return { $t: Math.round((Date.parse(v.replace(' ', 'T') + 'Z') - now) / 1000) }
  if (D.test(v)) return { $d: Math.round((Date.parse(v + 'T00:00:00Z') - Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z')) / 86400e3) }
  return v
}
const clean = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'sandbox_id').map(([k, v]) => [k, rel(v)])))

const sbx = await createSandbox('127.0.0.1')
const id = sbx.id
const T = async (sql: string) => clean(await q(pool, sql, [id]) as Record<string, unknown>[])
const snapshot = {
  generatedAt: new Date(now).toISOString(),
  sites: await T('SELECT * FROM sites WHERE sandbox_id = ? ORDER BY id'),
  users: await T('SELECT * FROM users WHERE sandbox_id = ? ORDER BY id'),
  terms: await T('SELECT * FROM terms WHERE sandbox_id = ? ORDER BY id'),
  media: await T('SELECT id, site_id, name, mime, size, width, height, alt, caption, category_id, uploader_id, src, created_at FROM media WHERE sandbox_id = ? ORDER BY id'),
  contents: await T('SELECT * FROM contents WHERE sandbox_id = ? ORDER BY id'),
  content_tags: await T('SELECT ct.* FROM content_tags ct JOIN contents c ON c.id = ct.content_id WHERE c.sandbox_id = ? ORDER BY ct.content_id, ct.term_id'),
  templates: await T('SELECT * FROM templates WHERE sandbox_id = ? ORDER BY id'),
  revisions: await T('SELECT * FROM revisions WHERE sandbox_id = ? ORDER BY id'),
  blocks: await T('SELECT * FROM blocks WHERE sandbox_id = ? ORDER BY id'),
  navbars: await T('SELECT * FROM navbars WHERE sandbox_id = ? ORDER BY id'),
  nav_items: await T('SELECT ni.* FROM nav_items ni JOIN navbars n ON n.id = ni.navbar_id WHERE n.sandbox_id = ? ORDER BY ni.id'),
  feeds: await T('SELECT * FROM feeds WHERE sandbox_id = ? ORDER BY id'),
  feed_items: await T('SELECT fi.* FROM feed_items fi JOIN feeds f ON f.id = fi.feed_id WHERE f.sandbox_id = ? ORDER BY fi.id'),
  site_components: await T('SELECT sc.* FROM site_components sc JOIN sites s ON s.id = sc.site_id WHERE s.sandbox_id = ? ORDER BY sc.site_id, sc.component'),
  logs: await T('SELECT * FROM logs WHERE sandbox_id = ? ORDER BY id'),
}
await pool.query('DELETE FROM sandboxes WHERE id = ?', [id])
write('database/demo/snapshot.json', snapshot)
console.log(Object.entries(snapshot).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k}:${(v as unknown[]).length}`).join(' '))
await pool.end()

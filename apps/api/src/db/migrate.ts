// 依序執行 migrations/ 內尚未套用的 SQL；可重複執行
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { config } from '../config'
import { exec, pool, q } from './pool'
import { logger } from '../lib/logger'

const here = dirname(fileURLToPath(import.meta.url))
// 開發時在 src/db/migrations，打包後 SQL 會複製到 dist/migrations
const dirs = [join(here, 'migrations')]

async function findDir() {
  for (const d of dirs) {
    try {
      await readdir(d)
      return d
    } catch {
      /* 試下一個 */
    }
  }
  throw new Error('找不到 migrations 資料夾')
}

/** 資料庫不存在時自動建立（可沿用同一個 TiDB 叢集，只要把連線網址最後的資料庫名稱換掉） */
async function ensureDatabase() {
  const url = new URL(config.DATABASE_URL)
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!/^[A-Za-z0-9_]{1,64}$/.test(name)) return
  try {
    await pool.query('SELECT 1')
  } catch (e) {
    if (!['ER_BAD_DB_ERROR', 'ER_DBACCESS_DENIED_ERROR'].includes((e as { code?: string }).code ?? '')) throw e
    url.pathname = '/'
    const conn = await mysql.createConnection({
      uri: url.toString(),
      ssl: config.DB_SSL ? { ca: config.DB_SSL_CA?.replace(/\\n/g, '\n'), rejectUnauthorized: true } : undefined,
      allowPublicKeyRetrieval: !!config.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
    })
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    await conn.end()
    logger.info({ database: name }, '已建立資料庫')
  }
}

const MIGRATIONS = 'zz_schema_migrations'

/** 安全檢查：這個資料庫如果已經有別的系統的資料表，拒絕啟動，避免寫進別人的資料庫 */
async function guardForeignDatabase() {
  const tables = new Set((await q<{ t: string }>(pool, 'SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()')).map((r) => String(r.t).toLowerCase()))
  if (tables.size && !tables.has(MIGRATIONS) && !tables.has('contents')) {
    throw new Error(`資料庫「${new URL(config.DATABASE_URL).pathname.slice(1)}」裡已經有其他系統的資料表（例如 ${[...tables].slice(0, 3).join('、')}），為了安全拒絕啟動。請把 DATABASE_URL 最後的資料庫名稱改成專用的名稱（例如 zhuzhan）。`)
  }
}

export async function migrate() {
  await ensureDatabase()
  await guardForeignDatabase()
  await exec(
    pool,
    `CREATE TABLE IF NOT EXISTS ${MIGRATIONS} (
       version VARCHAR(64) NOT NULL PRIMARY KEY,
       applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  )
  const done = new Set(
    (await q<{ version: string }>(pool, `SELECT version FROM ${MIGRATIONS}`)).map((r) => r.version),
  )
  const dir = await findDir()
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  for (const f of files) {
    if (done.has(f)) continue
    const sql = await readFile(join(dir, f), 'utf8')
    // 去掉註解後依分號切成單句執行（連線關閉了 multipleStatements）
    const statements = sql
      .replace(/^\s*--.*$/gm, '')
      .split(/;\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean)
    // 中途失敗或兩個實例同時啟動時可重跑：已存在的欄位、資料表、索引直接略過
    const SKIP = ['ER_DUP_FIELDNAME', 'ER_TABLE_EXISTS_ERROR', 'ER_DUP_KEYNAME']
    for (const s of statements) {
      try {
        await exec(pool, s)
      } catch (e) {
        if (!SKIP.includes((e as { code?: string }).code ?? '')) throw e
      }
    }
    await exec(pool, `INSERT IGNORE INTO ${MIGRATIONS} (version) VALUES (?)`, [f])
    logger.info({ migration: f }, '已套用資料庫遷移')
  }
}

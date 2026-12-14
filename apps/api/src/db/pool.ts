import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise'
import { config } from '../config'

export const pool: Pool = mysql.createPool({
  uri: config.DATABASE_URL,
  connectionLimit: 10,
  waitForConnections: true,
  charset: 'utf8mb4',
  timezone: 'Z',
  dateStrings: true,
  // 一律使用參數化查詢；關閉一次送多句 SQL，降低注入風險
  multipleStatements: false,
  // 雲端資料庫：加密連線並驗證憑證
  ssl: config.DB_SSL ? { ca: config.DB_SSL_CA?.replace(/\\n/g, '\n'), rejectUnauthorized: true } : undefined,
  allowPublicKeyRetrieval: !!config.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
  // 雲端資料庫可能主動斷掉閒置太久的連線：定期送 keep-alive，閒置連線 60 秒後釋放
  enableKeepAlive: true,
  idleTimeout: 60_000,
  // JSON 欄位一律以字串取回再自行解析：MySQL 回報 JSON 型別、MariaDB 回報 BLOB（LONGTEXT），
  // 兩者自動解析的行為不同，統一處理才不會出錯
  // 例外：media.data 是真正的二進位檔案，保留 Buffer
  typeCast: (field, next) => (field.name === 'data' ? next() : field.type === 'JSON' || field.type === 'BLOB' ? field.string('utf8') : next()),
})

export type Db = Pool | PoolConnection
export type Row = RowDataPacket & Record<string, unknown>

export async function q<T = Row>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params)
  return rows as T[]
}
export async function exec(db: Db, sql: string, params: unknown[] = []) {
  const [res] = await db.query<ResultSetHeader>(sql, params)
  return res
}

/** 在交易中執行，出錯自動 rollback */
export async function tx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const out = await fn(conn)
    await conn.commit()
    return out
  } catch (e) {
    await conn.rollback()
    throw e
  } finally {
    conn.release()
  }
}

/** 解析 JSON 欄位（見上方 typeCast） */
export const json = <T>(v: unknown, fallback: T): T => {
  if (v === null || v === undefined) return fallback
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T
    } catch {
      return fallback
    }
  }
  return v as T
}

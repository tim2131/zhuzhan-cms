// 修訂版本：頁面、文章、頁首頁尾、兩種模板共用
// 規則：內容有變才存一版（重新開啟沒改就存檔不會多一版）；保留份數依網站設定，超過刪最舊的
import type { Request } from 'express'
import { exec, json, q, type Db } from '../db/pool'
import { sameBody, type Body } from '../lib/sanitize'
import { iso } from './util'

export type Entity = 'content' | 'template'

export async function latestRevision(db: Db, sbx: string, entity: Entity, id: number) {
  const [r] = await q(db, 'SELECT id, title, body FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1', [sbx, entity, id])
  return r ? { id: r.id as number, title: r.title as string, body: json<Body | null>(r.body, null) } : null
}

/** 存一版；內容與標題都沒變就略過，回傳是否有存 */
export async function saveRevision(db: Db, req: Request, entity: Entity, id: number, title: string, body: Body, note = '', keep = 20) {
  const sbx = req.sandbox!.id
  const last = await latestRevision(db, sbx, entity, id)
  if (last && last.title === title && sameBody(last.body, body)) return false
  await exec(db, 'INSERT INTO revisions (sandbox_id, entity, entity_id, title, body, author_id, author_name, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    sbx, entity, id, title.slice(0, 200), JSON.stringify(body), req.user?.id ?? null, req.user?.name ?? '', note.slice(0, 120),
  ])
  const extra = await q<{ id: number }>(db, 'SELECT id FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1000 OFFSET ?', [sbx, entity, id, Math.max(1, keep)])
  if (extra.length) await exec(db, 'DELETE FROM revisions WHERE id IN (?)', [extra.map((r) => r.id)])
  return true
}

/** 版本清單（不含內容），由新到舊編號：最舊的是第 1 版 */
export async function listRevisions(db: Db, sbx: string, entity: Entity, id: number) {
  const rows = await q(db, `SELECT r.id, r.title, r.author_id, r.author_name, r.note, r.created_at, u.id AS uid
    FROM revisions r LEFT JOIN users u ON u.id = r.author_id WHERE r.sandbox_id = ? AND r.entity = ? AND r.entity_id = ? ORDER BY r.id DESC`, [sbx, entity, id])
  return rows.map((r, i) => ({
    id: r.id as number, no: rows.length - i, title: r.title as string, note: r.note as string, createdAt: iso(r.created_at),
    // 作者帳號已刪除時顯示「已刪除的使用者」
    author: r.author_id && !r.uid ? '已刪除的使用者' : (r.author_name as string) || '系統',
  }))
}

export async function getRevision(db: Db, sbx: string, entity: Entity, entityId: number, revId: number) {
  const [r] = await q(db, 'SELECT * FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id = ? AND id = ?', [sbx, entity, entityId, revId])
  return r ? { id: r.id as number, title: r.title as string, body: json<Body>(r.body, { html: '', css: '' }), note: r.note as string, createdAt: iso(r.created_at), author: r.author_name as string } : null
}

export const deleteRevisions = (db: Db, sbx: string, entity: Entity, ids: number[]) =>
  ids.length ? exec(db, 'DELETE FROM revisions WHERE sandbox_id = ? AND entity = ? AND entity_id IN (?)', [sbx, entity, ids]) : Promise.resolve()

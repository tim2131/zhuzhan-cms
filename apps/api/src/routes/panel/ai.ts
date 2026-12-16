// 編輯器的 AI 助手：目錄（可用的供應商與模型、用量）與產生內容（和 Laravel 版 AiController 相同的規則與訊息）
import express, { Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { AI_LIMITS } from '@zz/shared'
import { config } from '../../config'
import { pool, q } from '../../db/pool'
import { badRequest, forbidden, HttpError, notFound } from '../../lib/errors'
import { clientIp } from '../../lib/ip'
import { audit } from '../../services/audit'
import { iso } from '../../services/util'
import { has } from '../../middleware/auth'
import * as Ai from '../../services/ai'

export const aiRouter = Router()

/** 每個 IP 每小時 30 次（訪客與全站的次數另外計算） */
const aiLimiter = rateLimit({ windowMs: 3600e3, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(clientIp(req)), message: { error: { code: 'RATE_LIMIT', message: 'AI 助手使用太頻繁，請稍後再試' } }, skip: () => config.isTest })

aiRouter.get('/ai/catalog', async (req, res) => { res.json(await Ai.catalog(req)) })

/** 最近 20 次 AI 使用紀錄（不含提示詞內容）：網站設定的「AI 助手」卡片顯示 */
aiRouter.get('/ai/recent', async (req, res) => {
  if (!has(req, 'setting.web') && !has(req, 'log.view')) throw forbidden()
  const rows = await q(pool, 'SELECT a.created_at, a.provider, a.model, a.prompt_version, a.ok, a.ms, u.name FROM ai_usage a LEFT JOIN users u ON u.id = a.user_id WHERE a.site_id = ? ORDER BY a.id DESC LIMIT 20', [req.site!.id])
  res.json({ items: rows.map((r) => ({ at: iso(r.created_at), user: r.name ?? '已刪除的使用者', provider: r.provider, model: r.model, promptVersion: r.prompt_version, ok: !!Number(r.ok), ms: Number(r.ms) })) })
})

/** 排隊與產生進度（前端每秒查一次）：只看得到自己沙盒的項目 */
aiRouter.get('/ai/jobs/:id', async (req, res) => {
  const st = Ai.validJobId(req.params.id) ? await Ai.jobStatus(req.sandbox!.id, req.params.id) : null
  if (!st) throw notFound('找不到這次的 AI 請求')
  res.json(st)
})

aiRouter.post('/ai/assist', aiLimiter, express.json({ limit: '5mb' }), async (req, res) => {
  if (!Ai.canUse(req)) throw forbidden()
  const web = (req.site!.settings.web as unknown as { ai?: { enabled?: boolean } }).ai
  if (!web?.enabled) throw new HttpError(403, '這個站台沒有開啟 AI 助手，請到「網站設定」開啟', 'AI_DISABLED')
  const L = AI_LIMITS
  const d = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
  const errors: Record<string, string> = {}
  const fail = (k: string, m: string) => { errors[k] ??= m }
  const providers = Ai.providers()
  const pk = typeof d.provider === 'string' ? d.provider : ''
  if (!providers[pk]) fail('provider', Object.keys(providers).length ? '請選擇 AI 供應商' : '伺服器還沒有設定任何 AI 供應商的金鑰')
  let model = typeof d.model === 'string' ? d.model.trim() : ''
  if (providers[pk] && !(await Ai.models(providers[pk])).includes(model)) fail('model', '請選擇清單裡的模型')
  const prompt = typeof d.prompt === 'string' ? d.prompt.trim() : ''
  if (!prompt) fail('prompt', '請輸入需求'); else if (prompt.length > L.promptMax) fail('prompt', `需求最多 ${L.promptMax} 個字`)
  const kind = d.kind as Ai.AiInput['kind']
  if (!['page', 'post', 'template', 'header', 'footer'].includes(String(kind))) fail('kind', '選項不正確')
  const title = typeof d.title === 'string' ? d.title.trim().slice(0, 120) : ''
  const target = d.target as 'page' | 'selected'
  if (target !== 'page' && target !== 'selected') fail('target', '選項不正確')
  const pageHtml = typeof d.pageHtml === 'string' ? d.pageHtml.slice(0, L.pageHtmlMax) : ''
  const selectedHtml = typeof d.selectedHtml === 'string' ? d.selectedHtml.slice(0, L.selectedHtmlMax) : ''
  if (target === 'selected' && !selectedHtml.trim()) fail('selectedHtml', '請先在畫布上選取一個元件')
  const atts: Ai.AiInput['attachments'] = []
  const raw = Array.isArray(d.attachments) ? d.attachments : []
  if (raw.length > L.attachMax) fail('attachments', `附件最多 ${L.attachMax} 個`)
  let budget: number = L.textMaxChars
  for (const a of raw.slice(0, L.attachMax) as Record<string, unknown>[]) {
    if (!a || typeof a !== 'object') { fail('attachments', '附件格式不正確'); continue }
    if (a.type === 'image') {
      const b64 = typeof a.data === 'string' ? a.data.replace(/\s+/g, '') : ''
      const bin = b64 && b64.length <= Math.floor(L.imageMaxBytes * 4 / 3) + 8 && /^[A-Za-z0-9+/]+=*$/.test(b64) ? Buffer.from(b64, 'base64') : null
      const mime = !bin ? null : bin.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : bin[0] === 0xff && bin[1] === 0xd8 && bin[2] === 0xff ? 'image/jpeg' : bin.subarray(0, 4).toString('latin1') === 'RIFF' && bin.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null
      if (!mime || !bin) { fail('attachments', `圖片只接受 PNG、JPEG、WebP，且每張不超過 ${Math.round(L.imageMaxBytes / 1e5) / 10} MB`); continue }
      atts.push({ type: 'image', mime, data: bin.toString('base64') })
    } else if (a.type === 'media') {
      const mid = Number(a.mediaId)
      const [m] = Number.isInteger(mid) && mid > 0 ? await q(pool, "SELECT id, name, mime, size, data FROM media WHERE id = ? AND site_id = ? AND mime IN ('image/jpeg', 'image/png', 'image/webp')", [mid, req.site!.id]) : []
      if (!m || !m.data) { fail('attachments', '附件圖片已被刪除，請重新附加'); continue }
      atts.push({ type: 'image', mime: String(m.mime), data: Number(m.size) <= L.imageMaxBytes * 2 ? (m.data as Buffer).toString('base64') : '', src: `/api/media/${m.id}/file`, name: String(m.name).slice(0, 60) })
    } else if (a.type === 'text') {
      const name = String(a.name ?? '附件').replace(/[\x00-\x1f/\\]/gu, '').slice(0, 100) || '附件'
      const text = typeof a.text === 'string' ? a.text.slice(0, Math.max(0, budget)) : ''
      budget -= text.length
      if (text) atts.push({ type: 'text', name, text })
    } else fail('attachments', '附件格式不正確')
  }
  const outline = (Array.isArray(d.outline) ? d.outline : []).slice(0, 60).map((o) => (typeof o === 'string' ? o.replace(/\s+/gu, ' ').slice(0, 120) : ''))
  const history = (Array.isArray(d.history) ? d.history : []).slice(-L.historyMax)
    .filter((h): h is { role: 'user' | 'assistant'; text: string } => !!h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string' && !!h.text.trim())
    .map((h) => ({ role: h.role, text: h.text.slice(0, 1000) }))
  if (Object.keys(errors).length) throw badRequest(Object.values(errors).join('；'), errors)
  await Ai.checkQuota(req)

  const p = providers[pk]
  const deadline = Date.now() + L.requestSec * 1000
  // 排隊：同時產生的人數有上限，前端用 jobId 輪詢顯示排隊與進度
  const job = await Ai.jobCreate(req.sandbox!.id, d.jobId)
  const release = await Ai.jobAcquire(job, L.queueWaitSec)
  const media = (await q(pool, "SELECT id, name, alt FROM media WHERE site_id = ? AND mime LIKE 'image/%' ORDER BY id DESC LIMIT 24", [req.site!.id]))
    .map((m) => ({ src: `/api/media/${m.id}/file`, alt: String(m.alt || m.name).replace(/\s+/gu, ' ').slice(0, 60) }))
  const input: Ai.AiInput = { prompt, kind, title, target, pageHtml, selectedHtml, attachments: atts, history, outline, siteName: req.site!.name }
  const t0 = Date.now()
  let out
  try {
    let text: string
    ;[text, model] = await Ai.completeWithFallback(p, model, Ai.messages(input, Ai.systemPrompt(input, media), p.vision), deadline, (chars, m) => { void Ai.jobProgress(job, chars, m) })
    out = Ai.clean(Ai.parse(text), target === 'selected', outline.length)
  } catch (e) { await Ai.record(req, pk, model, false, Date.now() - t0); throw e } finally { release(); await Ai.jobDone(job) }
  const ms = Date.now() - t0
  await Ai.record(req, pk, model, true, ms)
  await audit(req, 'other', 'AI 助手產生內容', title.slice(0, 60), { provider: pk, model, actions: out.actions.length, ms })
  res.json({ ...out, provider: pk, model, usage: await Ai.usage(req) })
})

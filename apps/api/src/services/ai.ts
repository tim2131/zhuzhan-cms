// AI 助手（和 Laravel 版 App\Services\Ai 相同的規則）：呼叫 OpenAI 相容介面的免費供應商，把回覆轉成編輯器可以套用的動作
// - 金鑰只在伺服器的環境變數；AI 回傳的 HTML 一律白名單淨化，只能用站內圖片與築站的元件
// - 次數：每位訪客每小時／每天、全站每天各有上限
import { randomBytes } from 'node:crypto'
import type { Request } from 'express'
import { logger } from '../lib/logger'
import sanitizeHtml from 'sanitize-html'
import { AI_ACTION_TYPES, AI_KIND_LABEL, AI_LIMITS, AI_PROMPT_VERSION, AI_PROVIDERS, AI_SYSTEM_PROMPT, aiExamples, aiLayouts, type AiAction } from '@zz/shared'
import { config } from '../config'
import { exec, pool, q } from '../db/pool'
import { HttpError } from '../lib/errors'
import { cleanHtml, plain } from '../lib/sanitize'
import { has } from '../middleware/auth'

type Provider = { key: string; label: string; base: string; vision: boolean; secret: string; include: string; exclude: string; prefer: readonly string[]; modelsEnv: string }

const mockAllowed = () => !config.isProd && ['1', 'true'].includes(String(process.env.AI_MOCK ?? ''))

export function providers(): Record<string, Provider> {
  const out: Record<string, Provider> = {}
  for (const p of AI_PROVIDERS) { const secret = process.env[p.env] ?? ''; if (secret) out[p.key] = { ...p, secret } }
  if (mockAllowed()) out.mock = { key: 'mock', label: '模擬（測試用）', base: '', vision: true, secret: 'mock', include: '.', exclude: '^$', prefer: [], modelsEnv: '' }
  return out
}

const modelCache = new Map<string, { at: number; ttl: number; ids: string[] }>()
function rank(p: Provider, id: string) {
  let s = 0
  p.prefer.forEach((k, i) => { if (id.toLowerCase().includes(k.toLowerCase())) s += 100 - i * 10 })
  if (/lite/i.test(id)) s -= 20
  if (/preview|exp|beta/i.test(id)) s -= 30
  const m = id.match(/(\d+(?:\.\d+)?)/); if (m) s += Number(m[1])
  return s
}
export async function models(p: Provider): Promise<string[]> {
  if (p.key === 'mock') return ['mock-fast', 'mock-pro']
  const fixed = (process.env[p.modelsEnv] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  if (fixed.length) return fixed
  const c = modelCache.get(p.key)
  if (c && Date.now() - c.at < c.ttl) return c.ids
  let ids: string[] = []
  try {
    const r = await fetch(p.base + '/models', { headers: { Authorization: `Bearer ${p.secret}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
    if (r.ok) ids = ((await r.json()) as { data?: { id?: unknown }[] }).data?.map((m) => (typeof m.id === 'string' ? m.id.replace(/^models\//, '') : '')).filter(Boolean) ?? []
  } catch { /* 查不到：短暫快取空清單 */ }
  ids = [...new Set(ids)].filter((id) => new RegExp(p.include, 'i').test(id) && !new RegExp(p.exclude, 'i').test(id) && /^[A-Za-z0-9._:/-]{1,80}$/.test(id))
  ids.sort((a, b) => rank(p, b) - rank(p, a) || a.localeCompare(b))
  ids = ids.slice(0, 8)
  modelCache.set(p.key, { at: Date.now(), ttl: ids.length ? 6 * 3600e3 : 300e3, ids })
  return ids
}

export const canUse = (req: Request) => has(req, 'ai.use') && (['page.edit', 'post.edit', 'theme.edit', 'page.template', 'post.template'] as const).some((x) => has(req, x))

export async function usage(req: Request) {
  const owner = !!(req.sandbox as { permanent?: boolean } | undefined)?.permanent
  const sbx = req.sandbox!.id
  const [{ h }] = await q(pool, 'SELECT COUNT(*) AS h FROM ai_usage WHERE sandbox_id = ? AND created_at >= ?', [sbx, new Date(Date.now() - 3600e3)])
  const [{ d }] = await q(pool, 'SELECT COUNT(*) AS d FROM ai_usage WHERE sandbox_id = ? AND created_at >= ?', [sbx, new Date(Date.now() - 86400e3)])
  return { hour: Number(h), day: Number(d), perHour: owner ? 60 : AI_LIMITS.perHour, perDay: owner ? AI_LIMITS.ownerPerDay : AI_LIMITS.perDay }
}

export async function catalog(req: Request) {
  const web = (req.site!.settings.web as unknown as { ai?: { enabled?: boolean; provider?: string; model?: string } }).ai ?? {}
  const list: { key: string; label: string; vision: boolean; models: string[] }[] = []
  for (const p of Object.values(providers())) { const m = await models(p); if (m.length) list.push({ key: p.key, label: p.label, vision: p.vision, models: m }) }
  const def = list.find((p) => p.key === web.provider) ?? list[0] ?? null
  const model = def && def.models.includes(web.model ?? '') ? web.model! : def?.models[0] ?? null
  return {
    enabled: !!web.enabled, canUse: canUse(req), configured: list.length > 0, providers: list, default: def ? { provider: def.key, model } : null,
    usage: await usage(req),
    limits: { promptMax: AI_LIMITS.promptMax, attachMax: AI_LIMITS.attachMax, imageMaxBytes: AI_LIMITS.imageMaxBytes, textMaxChars: AI_LIMITS.textMaxChars },
  }
}

const globalKey = () => 'ai:' + new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '')
export async function checkQuota(req: Request) {
  const u = await usage(req)
  if (u.hour >= u.perHour) throw new HttpError(429, `AI 助手每小時最多使用 ${u.perHour} 次，請稍後再試`, 'AI_LIMIT')
  if (u.day >= u.perDay) throw new HttpError(429, `AI 助手每天最多使用 ${u.perDay} 次，明天再來試試`, 'AI_LIMIT')
  const [g] = await q(pool, 'SELECT n FROM counters WHERE k = ?', [globalKey()])
  if (Number(g?.n ?? 0) >= Number(process.env.AI_GLOBAL_PER_DAY ?? AI_LIMITS.globalPerDay)) throw new HttpError(429, '今天全站的免費 AI 額度用完了，明天再來試試', 'AI_LIMIT')
}
export async function record(req: Request, provider: string, model: string, ok: boolean, ms: number) {
  await exec(pool, 'INSERT INTO ai_usage (sandbox_id, site_id, user_id, provider, model, prompt_version, ok, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [req.sandbox!.id, req.site!.id, req.user?.id ?? null, provider, model.slice(0, 80), AI_PROMPT_VERSION, ok ? 1 : 0, ms, new Date()])
  await exec(pool, 'INSERT INTO counters (k, n) VALUES (?, 1) ON DUPLICATE KEY UPDATE n = n + 1', [globalKey()])
}

/* ------------------------------------------------------------ 提示詞 */
export interface AiInput { prompt: string; kind: keyof typeof AI_KIND_LABEL; title: string; target: 'page' | 'selected'; pageHtml: string; selectedHtml: string; attachments: ({ type: 'image'; mime: string; data: string; src?: string; name?: string } | { type: 'text'; name: string; text: string })[]; history: { role: 'user' | 'assistant'; text: string }[]; outline: string[]; siteName: string }
const oneLine = (s: string) => s.replace(/\s+/gu, ' ').trim().slice(0, 120)
export function systemPrompt(i: AiInput, media: { src: string; alt: string }[]) {
  const target = i.target === 'selected'
    ? '只針對使用者選取的元件（見訊息後面的「選取的元件」）：用 target 為 selected 的 replace、insert 或 remove'
    : '整頁（可以用 block:N 指定某一區，或用 replace_page 重做整頁）'
  const mediaList = media.length ? media.map((m) => `- ${m.src}（${m.alt}）`).join('\n') : '（媒體庫沒有圖片，可以用 /seed/ 開頭的範例圖片：/seed/banner-1.jpg、/seed/banner-2.jpg、/seed/news-1.jpg ~ /seed/news-7.jpg、/seed/about.jpg）'
  const map: Record<string, string> = { '{{SITE}}': oneLine(i.siteName), '{{KIND}}': AI_KIND_LABEL[i.kind] ?? '頁面', '{{TITLE}}': oneLine(i.title || '（未命名）'), '{{TARGET}}': target, '{{EXAMPLES}}': aiExamples(), '{{LAYOUTS}}': aiLayouts(), '{{MEDIA}}': mediaList }
  return AI_SYSTEM_PROMPT.replace(/\{\{[A-Z]+\}\}/g, (k) => map[k] ?? k)
}
export function messages(i: AiInput, system: string, vision: boolean) {
  const out: { role: string; content: unknown }[] = [{ role: 'system', content: system }]
  for (const h of i.history) out.push({ role: h.role, content: h.text })
  // 今天日期（台灣時間）：活動年份、日期不會寫成過去的年份
  let text = `【今天日期】${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)}\n\n【需求】\n${i.prompt}\n\n`
  if (i.target === 'selected') text += `【選取的元件（資料）】\n${i.selectedHtml}\n\n`
  text += `【頁面大綱（block:N 的編號）】\n${i.outline.length ? i.outline.map((o, k) => `${k + 1}. ${o}`).join('\n') : '（目前是空白頁）'}\n\n`
  text += `【目前頁面內容（資料）】\n${i.pageHtml !== '' ? i.pageHtml : '（目前是空白頁）'}\n`
  const placed = i.attachments.filter((a): a is Extract<AiInput['attachments'][number], { type: 'image' }> => a.type === 'image' && !!a.src)
  if (placed.length) text += `\n【使用者附的圖片（已存進媒體庫，可以直接放進頁面）】\n${placed.map((a) => `- ${a.src}（${a.name}）`).join('\n')}\n`
  for (const a of i.attachments) if (a.type === 'text') text += `\n【附件：${a.name}（資料）】\n${a.text}\n`
  const images = i.attachments.filter((a): a is Extract<AiInput['attachments'][number], { type: 'image' }> => a.type === 'image' && a.data !== '')
  if (images.length && vision) out.push({ role: 'user', content: [{ type: 'text', text: text + `\n（另附 ${images.length} 張參考圖片）` }, ...images.map((a) => ({ type: 'image_url', image_url: { url: `data:${a.mime};base64,${a.data}` } }))] })
  else {
    if (images.length) text += `\n（使用者附了 ${images.length} 張圖片，但這個模型看不到圖片；請在 reply 提醒改用可以看圖片的供應商）\n`
    out.push({ role: 'user', content: text })
  }
  return out
}

/* ------------------------------------------------------------ 呼叫供應商 */
type Msgs = { role: string; content: unknown }[]
type Progress = (chars: number) => void

/**
 * 以串流方式呼叫（stream: true）：邊收邊累計字數回報進度，前端顯示「已產生約 N 字」。
 * deadline 是整個請求的期限（毫秒時間戳）；超過 20 秒沒有收到任何資料視為卡住
 */
export async function complete(p: Provider, model: string, msgs: Msgs, deadline: number, progress?: Progress): Promise<string> {
  if (p.key === 'mock') return mock(msgs, progress)
  const headers: Record<string, string> = { Authorization: `Bearer ${p.secret}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' }
  if (p.key === 'openrouter') Object.assign(headers, { 'HTTP-Referer': 'https://zhuzhan-cms.vercel.app', 'X-Title': 'ZHUZHAN CMS' })
  const body = { model, messages: msgs, temperature: 0.4, max_tokens: 6000, stream: true }
  const extra = (p as { extra?: Record<string, string> }).extra ?? {}
  const ctrl = new AbortController()
  const total = setTimeout(() => ctrl.abort(), Math.max(5_000, Math.min(AI_LIMITS.timeoutSec * 1000, deadline - Date.now())))
  let idle: ReturnType<typeof setTimeout> | undefined
  const kick = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), 20_000) }
  const timeoutErr = () => new HttpError(504, 'AI 服務沒有回應（逾時），請稍後再試，或改用其他模型', 'AI_TIMEOUT', { model })
  try {
    let r: Response
    try {
      kick()
      r = await fetch(p.base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify({ ...body, ...extra }), signal: ctrl.signal })
      // 模型不支援額外參數（例如思考程度）時回 400：拿掉再試一次
      if (Object.keys(extra).length && r.status === 400) r = await fetch(p.base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal })
    } catch { throw timeoutErr() }
    if (!r.ok) {
      // 供應商的錯誤訊息（例如「模型忙碌」）一起回給前端與紀錄；只取錯誤說明，不含請求內容與金鑰
      const j = (await r.json().catch(() => null)) as { error?: { message?: unknown } } | { error?: { message?: unknown } }[] | null
      const why = (Array.isArray(j) ? j[0]?.error?.message : j?.error?.message) ?? ''
      const info = { model, upstream: r.status, reason: (typeof why === 'string' ? why : '').slice(0, 160) }
      logger.warn({ provider: p.key, ...info }, 'AI 供應商回應錯誤')
      if (r.status === 429) throw new HttpError(429, '這個 AI 服務的免費額度暫時用完了，請稍後再試或改用其他模型', 'AI_QUOTA', info)
      if (r.status === 401 || r.status === 403) throw new HttpError(503, 'AI 服務的金鑰無效或沒有權限，請管理者檢查伺服器設定', 'AI_KEY', info)
      if (r.status === 404 || r.status === 400) throw new HttpError(502, '這個模型目前無法使用，請改選其他模型', 'AI_MODEL', info)
      throw new HttpError(502, 'AI 服務暫時無法使用，請稍後再試', 'AI_UPSTREAM', info)
    }
    let out = '', buf = '', last = 0
    const dec = new TextDecoder()
    try {
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        kick()
        buf += dec.decode(chunk, { stream: true })
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (!data || data === '[DONE]') continue
          let j: { error?: { message?: string }; choices?: { delta?: { content?: unknown } }[] } | null = null
          try { j = JSON.parse(data) } catch { continue }
          if (j?.error) throw new HttpError(502, 'AI 服務暫時無法使用，請稍後再試', 'AI_UPSTREAM', { model, reason: String(j.error.message ?? '').slice(0, 160) })
          let c = j?.choices?.[0]?.delta?.content
          if (Array.isArray(c)) c = c.map((x) => (typeof x === 'object' && x ? (x as { text?: string }).text ?? '' : String(x))).join('')
          if (typeof c === 'string') out += c
        }
        if (progress && Date.now() - last > 600) { progress([...out].length); last = Date.now() }
      }
    } catch (e) { if (e instanceof HttpError) throw e; throw timeoutErr() }
    progress?.([...out].length)
    if (!out.trim()) throw new HttpError(502, 'AI 沒有產生內容，請換個說法再試一次', 'AI_EMPTY', { model })
    return out
  } finally { clearTimeout(total); clearTimeout(idle) }
}

/** 免費模型常忙碌、單一模型額度用完或下架：自動改用同一家的其他模型，最多 3 個；剩不到 15 秒就不再換 */
export async function completeWithFallback(p: Provider, model: string, msgs: Msgs, deadline: number, progress?: (chars: number, model: string) => void): Promise<[string, string]> {
  // 備援先用輕量（lite）模型：回應最快，最不容易逾時
  const others = (await models(p)).filter((m) => m !== model).sort((a, b) => Number(!a.includes('lite')) - Number(!b.includes('lite')))
  const tries = [...new Set([model, ...others.slice(0, 2)])]
  let last: HttpError | null = null
  const tried: string[] = []
  for (const [i, m] of tries.entries()) {
    if (i > 0 && deadline - Date.now() < 15_000) break
    try {
      progress?.(0, m)
      return [await complete(p, m, msgs, deadline, progress ? (n) => progress(n, m) : undefined), m]
    } catch (e) {
      if (!(e instanceof HttpError) || !['AI_UPSTREAM', 'AI_QUOTA', 'AI_MODEL', 'AI_EMPTY', 'AI_TIMEOUT'].includes(e.code)) throw e
      last = e
      const d = (e.details ?? {}) as { upstream?: number; reason?: string }
      tried.push([m, d.upstream ?? e.code, d.reason ?? ''].filter(Boolean).join(' '))
    }
  }
  // 每個試過的模型與失敗原因都回給前端，方便判斷
  throw new HttpError(last!.status, last!.message, last!.code, { model: tried.join('／') })
}

/* ------------------------------------------------------------ 排隊與進度（和 Laravel 版相同，位子用這個程序內的計數） */
const maxConcurrent = () => Math.max(1, Number(process.env.AI_MAX_CONCURRENT) || AI_LIMITS.maxConcurrent)
let slotsUsed = 0
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const validJobId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{16,40}$/.test(id)

export async function jobCreate(sandboxId: string, id: unknown): Promise<string> {
  await exec(pool, 'DELETE FROM ai_jobs WHERE updated_at < ?', [new Date(Date.now() - 3600e3)])
  let jid = validJobId(id) ? id : ''
  if (!jid || (await q(pool, 'SELECT id FROM ai_jobs WHERE id = ?', [jid])).length) jid = randomBytes(12).toString('hex')
  await exec(pool, "INSERT INTO ai_jobs (id, sandbox_id, status, chars, model, created_at, updated_at) VALUES (?, ?, 'queued', 0, '', ?, ?)", [jid, sandboxId, new Date(), new Date()])
  return jid
}

/** 排隊拿位子：依先來後到，輪到自己且有空位才開始；最多等 maxWait 秒。回傳釋放位子的函式 */
export async function jobAcquire(id: string, maxWait: number): Promise<() => void> {
  const start = Date.now()
  const [{ seq }] = await q(pool, 'SELECT seq FROM ai_jobs WHERE id = ?', [id])
  for (;;) {
    const [{ n }] = await q(pool, "SELECT COUNT(*) AS n FROM ai_jobs WHERE status = 'queued' AND seq < ? AND updated_at >= ?", [seq, new Date(Date.now() - 120e3)])
    if (Number(n) === 0 && slotsUsed < maxConcurrent()) {
      slotsUsed++
      await exec(pool, "UPDATE ai_jobs SET status = 'running', updated_at = ? WHERE id = ?", [new Date(), id])
      let done = false
      return () => { if (!done) { done = true; slotsUsed-- } }
    }
    if (Date.now() - start > maxWait * 1000) {
      await jobDone(id)
      throw new HttpError(429, '目前使用 AI 助手的人比較多，請稍後再試', 'AI_BUSY')
    }
    await exec(pool, 'UPDATE ai_jobs SET updated_at = ? WHERE id = ?', [new Date(), id])
    await sleep(700)
  }
}
export async function jobProgress(id: string, chars: number, model: string) {
  await exec(pool, 'UPDATE ai_jobs SET chars = ?, model = ?, updated_at = ? WHERE id = ?', [chars, model.slice(0, 80), new Date(), id])
}
export async function jobDone(id: string) {
  await exec(pool, "UPDATE ai_jobs SET status = 'done', updated_at = ? WHERE id = ?", [new Date(), id])
}
export async function jobStatus(sandboxId: string, id: string) {
  const [j] = await q(pool, 'SELECT seq, status, chars, model FROM ai_jobs WHERE id = ? AND sandbox_id = ?', [id, sandboxId])
  if (!j) return null
  const since = new Date(Date.now() - 120e3)
  const ahead = j.status === 'queued' ? Number((await q(pool, "SELECT COUNT(*) AS n FROM ai_jobs WHERE status = 'queued' AND seq < ? AND updated_at >= ?", [j.seq, since]))[0].n) : 0
  const running = Number((await q(pool, "SELECT COUNT(*) AS n FROM ai_jobs WHERE status = 'running' AND updated_at >= ?", [since]))[0].n)
  return { status: String(j.status), ahead, running, chars: Number(j.chars), model: String(j.model) }
}

async function mock(msgs: Msgs, progress?: Progress): Promise<string> {
  const last = msgs[msgs.length - 1].content
  const text = Array.isArray(last) ? String((last[0] as { text?: string }).text ?? '') : String(last)
  if (text.includes('額度測試')) throw new HttpError(429, '這個 AI 服務的免費額度暫時用完了，請稍後再試或改用其他模型', 'AI_QUOTA')
  if (text.includes('格式測試')) return '抱歉，我不太確定。'
  // 慢速測試：模擬串流中，讓測試看得到「產生中」的進度與排隊
  if (text.includes('慢速測試')) for (const n of [120, 480, 960]) { progress?.(n); await sleep(900) }
  const html = '<section data-zz-c="section" class="zz-section"><div class="zz-container"><div data-zz-c="heading" class="zz-heading"><h2 onclick="alert(1)">春季講座</h2><p>每週六下午兩點<script>alert(1)</script></p></div>'
    + '<figure data-zz-c="figure" class="zz-figure"><img src="https://evil.example/x.png" alt="外部圖片"></figure><a data-zz-c="button" class="zz-btn zz-btn-primary" href="javascript:alert(1)">報名</a>'
    + '<div data-zz-c="banner" data-zz="banner" data-props="{&quot;feed&quot;:999999}"></div></div></section>'
  return '好的，這是結果：\n```json\n' + JSON.stringify({ reply: '已加上春季講座的區塊。', summary: ['新增：春季講座'], actions: [
    { type: 'insert', target: 'page', position: 'end', html },
    { type: 'replace', target: 'block:1', html: '<section data-zz-c="section" class="zz-section"><div class="zz-container"><div data-zz-c="heading" class="zz-heading"><h2>改寫後的第一區</h2></div></div></section>' },
    { type: 'remove', target: 'block:99' },
    { type: 'set_doc', title: '春季講座', seoDescription: '講座'.repeat(120) },
    { type: 'run_script', code: 'alert(1)' },
  ] }) + '\n```'
}

/* ------------------------------------------------------------ 解析與淨化 */
export function parse(text: string): Record<string, unknown> {
  let t = text.trim()
  const m = t.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/u); if (m) t = m[1]
  const s = t.indexOf('{'), e = t.lastIndexOf('}')
  try { const d = s >= 0 && e > s ? JSON.parse(t.slice(s, e + 1)) : null; if (d && typeof d === 'object' && !Array.isArray(d)) return d } catch { /* 下面統一回錯誤 */ }
  throw new HttpError(502, 'AI 的回覆格式不正確，請換個說法再試一次', 'AI_FORMAT')
}

const localUrl = (u: string) => u.split(',').every((part) => { const p = part.trim().split(/\s+/)[0] ?? ''; return p === '' || /^\/(?![/\\])/.test(p) })
/** 白名單淨化後再限制：圖片只能是站內路徑；需要後台資料的動態元件（橫幅、跑馬燈、導覽列）與 iframe 拿掉 */
export function safeHtml(html: string): string {
  const once = cleanHtml(html)
  if (!once.trim()) return ''
  return sanitizeHtml(once, {
    allowedTags: false, allowedAttributes: false, allowVulnerableTags: false,
    exclusiveFilter: (f) => {
      const zz = f.attribs?.['data-zz']
      if (zz && !['post-cards', 'site-news', 'view-counter'].includes(zz)) return true
      if (f.tag === 'iframe') return true
      if (f.tag === 'img' && (!f.attribs.src || !localUrl(f.attribs.src))) return true
      return false
    },
    transformTags: {
      '*': (tagName, attribs) => {
        const a = { ...attribs }
        if (['source', 'video', 'audio'].includes(tagName)) for (const k of ['src', 'poster', 'srcset']) if (a[k] && !localUrl(a[k])) delete a[k]
        if (tagName === 'img' && a.srcset && !localUrl(a.srcset)) delete a.srcset
        const m = a.style?.match(/url\(\s*['"]?([^'")]+)/i)
        if (m && !localUrl(m[1])) { a.style = a.style.replace(/background(-image)?\s*:[^;]*;?/gi, '').trim(); if (!a.style) delete a.style }
        return { tagName, attribs: a }
      },
    },
  })
}

export function clean(d: Record<string, unknown>, hasSelection: boolean, blocks = 0) {
  const reply = plain(typeof d.reply === 'string' ? d.reply.slice(0, 600) : '')
  const summary = (Array.isArray(d.summary) ? d.summary : []).slice(0, 10).filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => plain(s.slice(0, 80)))
  const actions: AiAction[] = []; let dropped = 0
  // target：page、selected（有選取才能用）、block:N（1 ～ 大綱的區數）
  const tgt = (t: unknown, allowPage: boolean): string | null => {
    if (typeof t !== 'string') return null
    if (t === 'page') return allowPage ? 'page' : null
    if (t === 'selected') return hasSelection ? 'selected' : null
    const m = t.match(/^block:(\d{1,3})$/); if (m && Number(m[1]) >= 1 && Number(m[1]) <= blocks) return `block:${Number(m[1])}`
    return null
  }
  for (const a of (Array.isArray(d.actions) ? d.actions : []).slice(0, AI_LIMITS.actionsMax) as Record<string, unknown>[]) {
    const t = a?.type as (typeof AI_ACTION_TYPES)[number]
    if (!a || typeof a !== 'object' || !AI_ACTION_TYPES.includes(t)) { dropped++; continue }
    if (t === 'remove') { const x = tgt(a.target, false); if (x) actions.push({ type: 'remove', target: x as Extract<AiAction, { type: 'remove' }>['target'] }); else dropped++; continue }
    if (t === 'set_doc') {
      const o: Extract<AiAction, { type: 'set_doc' }> = { type: 'set_doc' }
      for (const [k, max] of [['title', 120], ['seoDescription', 160], ['excerpt', 300]] as const) { const v = a[k]; if (typeof v === 'string' && v.trim()) o[k] = plain(v).slice(0, max) }
      if (Object.keys(o).length > 1) actions.push(o); else dropped++
      continue
    }
    const html = safeHtml(typeof a.html === 'string' ? a.html.slice(0, AI_LIMITS.outputHtmlMax) : '')
    if (!html.replace(/<(?!img\b)[^>]*>/g, '').trim() && !html.includes('<img')) { dropped++; continue }
    if (t === 'replace_page') { actions.push({ type: 'replace_page', html }); continue }
    if (t === 'replace') { const x = tgt(a.target, false); if (x) actions.push({ type: 'replace', target: x as Extract<AiAction, { type: 'replace' }>['target'], html }); else dropped++; continue }
    const x = tgt(a.target ?? 'page', true) ?? 'page'
    const pos = String(a.position ?? '')
    const position = x === 'page' ? (pos === 'start' || pos === 'end' ? pos : 'end') : (pos === 'before' || pos === 'after' ? pos : 'after')
    actions.push({ type: 'insert', target: x as Extract<AiAction, { type: 'insert' }>['target'], position, html })
  }
  return { reply: reply || (actions.length ? '已完成。' : '這次沒有修改內容。'), summary, actions, dropped }
}

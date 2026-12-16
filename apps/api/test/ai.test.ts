// AI 助手與圖片縮小版（黑箱）：權限、站台開關、驗證、淨化、無效動作丟棄、額度、錯誤對應；媒體 ETag／304
// 需要模擬供應商：Node 版在測試環境設 AI_MOCK=1；Laravel 版的伺服器也要帶 AI_MOCK=1（APP_ENV 不是 production）與 AI_MAX_CONCURRENT=1
// 對 Node 版與 Laravel 版都跑同一組（設 API_BASE 指到 Laravel 伺服器）
import request from 'supertest'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEMO_PASSWORD } from '@zz/shared'
import { createApp } from '../src/app'

process.env.AI_MOCK = '1'
process.env.AI_MAX_CONCURRENT = '1'
const BASE = process.env.API_BASE
const app = BASE ?? createApp()
type Agent = ReturnType<typeof request.agent>
interface Client { agent: Agent; csrf: string }

async function visitor(): Promise<Client> {
  const agent = request.agent(app)
  const r = await agent.get('/api/session').expect(200)
  return { agent, csrf: r.body.csrf }
}
const send = (c: Client, method: 'post' | 'put', url: string, body: unknown = {}) => c.agent[method](url).set('x-csrf-token', c.csrf).send(body as object)
async function signedIn(account = 'super'): Promise<Client> {
  const c = await visitor()
  const r = await send(c, 'post', '/api/auth/login', { site: 'main', account, password: DEMO_PASSWORD })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return c
}
const OUTLINE = ['區段：歡迎來到港灣博物館', '區段：最新消息']
const ask = (c: Client, patch: Record<string, unknown> = {}) => send(c, 'post', '/api/panel/ai/assist', {
  provider: 'mock', model: 'mock-fast', prompt: '加一個春季講座的區塊', kind: 'page', title: '首頁', target: 'page',
  pageHtml: '<section class="zz-section"><h2>歡迎</h2></section>', selectedHtml: '', attachments: [], outline: OUTLINE, history: [], ...patch,
})

describe('AI 助手：目錄與權限', () => {
  it('管理者看得到模擬供應商與模型、次數；一般使用者預設沒有 ai.use，呼叫會被拒絕', async () => {
    const c = await signedIn()
    const cat = await c.agent.get('/api/panel/ai/catalog')
    expect(cat.status, JSON.stringify(cat.body)).toBe(200)
    expect(cat.body.enabled).toBe(true)
    expect(cat.body.canUse).toBe(true)
    expect(cat.body.configured).toBe(true)
    expect(cat.body.providers.find((p: { key: string }) => p.key === 'mock')?.models).toContain('mock-fast')
    expect(cat.body.usage.perHour).toBeGreaterThan(0)
    // 回應不能帶出金鑰
    expect(JSON.stringify(cat.body)).not.toMatch(/secret|AIza|sk-|gsk_/)

    const w = await signedIn('writer')
    const wc = await w.agent.get('/api/panel/ai/catalog')
    expect(wc.body.canUse).toBe(false)
    const r = await ask(w)
    expect(r.status).toBe(403)
  })

  it('未登入、沒有 CSRF token 都不能呼叫', async () => {
    const v = await visitor()
    expect((await ask(v)).status).toBe(401)
    const c = await signedIn()
    const noCsrf = await c.agent.post('/api/panel/ai/assist').send({ prompt: 'x' })
    expect(noCsrf.status).toBe(403)
  })
})

describe('AI 助手：淨化與動作檢查', () => {
  let c: Client
  beforeAll(async () => { c = await signedIn() })

  it('拿掉 script、事件屬性、javascript: 連結、外部圖片與不允許的動態元件；無效動作直接丟掉', async () => {
    const r = await ask(c)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const html = JSON.stringify(r.body.actions)
    expect(html).toContain('春季講座')
    expect(html).not.toMatch(/<script|onclick|javascript:|evil\.example|data-zz=\\"banner/i)
    const types = r.body.actions.map((a: { type: string }) => a.type)
    expect(types).not.toContain('run_script')
    // block:1 在大綱範圍內保留；block:99 超出範圍丟掉
    expect(r.body.actions.some((a: { target?: string }) => a.target === 'block:1')).toBe(true)
    expect(r.body.actions.some((a: { target?: string }) => a.target === 'block:99')).toBe(false)
    const doc = r.body.actions.find((a: { type: string }) => a.type === 'set_doc')
    expect(doc.title).toBe('春季講座')
    expect(doc.seoDescription.length).toBeLessThanOrEqual(160)
    expect(r.body.reply).toBeTruthy()
    expect(Array.isArray(r.body.summary)).toBe(true)
    expect(r.body.usage.hour).toBeGreaterThan(0)
  })

  it('大綱是空的（空白頁）時，block:N 一律無效', async () => {
    const r = await ask(c, { outline: [] })
    expect(r.status).toBe(200)
    expect(r.body.actions.some((a: { target?: string }) => String(a.target ?? '').startsWith('block:'))).toBe(false)
  })

  it('驗證錯誤：沒有需求、供應商或模型不在清單、選取模式沒有元件、偽裝成圖片的附件', async () => {
    const empty = await ask(c, { prompt: '  ' })
    expect(empty.status).toBe(400)
    expect(empty.body.error.details.prompt).toBeTruthy()
    expect((await ask(c, { provider: 'nope' })).body.error.details.provider).toBeTruthy()
    expect((await ask(c, { model: 'gpt-x' })).body.error.details.model).toBeTruthy()
    expect((await ask(c, { target: 'selected', selectedHtml: '' })).body.error.details.selectedHtml).toBeTruthy()
    const gif = Buffer.from('474946383961010001000000002c00000000010001000002', 'hex').toString('base64')
    const fake = await ask(c, { attachments: [{ type: 'image', data: gif }] })
    expect(fake.status).toBe(400)
    expect(fake.body.error.details.attachments).toBeTruthy()
    const tooMany = await ask(c, { attachments: [1, 2, 3, 4].map(() => ({ type: 'text', name: 'a.txt', text: 'x' })) })
    expect(tooMany.body.error.details.attachments).toBeTruthy()
    const other = await ask(c, { attachments: [{ type: 'media', mediaId: 999999 }] })
    expect(other.body.error.details.attachments).toBeTruthy()
  })

  it('供應商額度用完回 429 AI_QUOTA；回覆不是 JSON 回 502 AI_FORMAT，都不會改到頁面', async () => {
    const q = await ask(c, { prompt: '額度測試' })
    expect(q.status).toBe(429)
    expect(q.body.error.code).toBe('AI_QUOTA')
    const f = await ask(c, { prompt: '格式測試' })
    expect(f.status).toBe(502)
    expect(f.body.error.code).toBe('AI_FORMAT')
  })

  it('使用紀錄只給有權限的人看，不含提示詞內容', async () => {
    const r = await c.agent.get('/api/panel/ai/recent')
    expect(r.status).toBe(200)
    expect(r.body.items.length).toBeGreaterThan(0)
    expect(JSON.stringify(r.body)).not.toContain('春季講座')
    const w = await signedIn('writer')
    expect((await w.agent.get('/api/panel/ai/recent')).status).toBe(403)
  })
})

describe('AI 助手：站台開關與次數上限', () => {
  it('網站設定關閉後回 403 AI_DISABLED；重新開啟可以用；每小時次數用完回 429 AI_LIMIT', async () => {
    const c = await signedIn()
    const s = (await c.agent.get('/api/panel/settings/web').expect(200)).body.settings
    const body = { siteName: s.siteName, description: s.description, homePageId: s.homePageId, favicon: s.favicon, shareImage: s.shareImage, lang: s.lang, backToTop: s.backToTop, noindex: s.noindex, googleVerify: s.googleVerify, revisions: s.revisions, cache: s.cache, alertEmail: s.alertEmail, logo: s.logo ?? null }
    const off = await send(c, 'put', '/api/panel/settings/web', { ...body, ai: { enabled: false, provider: 'mock', model: 'mock-pro' } })
    expect(off.status, JSON.stringify(off.body)).toBe(200)
    const r = await ask(c)
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('AI_DISABLED')
    expect((await c.agent.get('/api/panel/ai/catalog')).body.default).toEqual({ provider: 'mock', model: 'mock-pro' })
    // 格式不對的設定會被拒絕
    expect((await send(c, 'put', '/api/panel/settings/web', { ...body, ai: { enabled: 'yes' } })).status).toBe(400)
    await send(c, 'put', '/api/panel/settings/web', { ...body, ai: { enabled: true, provider: '', model: '' } }).expect(200)
    // 沒送 ai 欄位（舊版表單）不會把設定清掉
    await send(c, 'put', '/api/panel/settings/web', body).expect(200)
    expect((await c.agent.get('/api/panel/ai/catalog')).body.enabled).toBe(true)

    let last = 0, code = ''
    for (let i = 0; i < 12; i++) {
      const x = await ask(c)
      last = x.status; code = x.body?.error?.code ?? ''
      if (last === 429) break
      expect(last).toBe(200)
    }
    expect(last).toBe(429)
    expect(code).toBe('AI_LIMIT')
  })
})

describe('AI 助手：排隊與產生進度', () => {
  it('產生中查得到進度（已產生字數、模型）；同時只能一人時第二人排隊；只能查自己沙盒的項目', async () => {
    const a = await signedIn(), b = await signedIn()
    const idA = 'jobA' + Math.random().toString(36).slice(2, 14).padEnd(12, 'x'), idB = 'jobB' + Math.random().toString(36).slice(2, 14).padEnd(12, 'x')
    const reqA = ask(a, { prompt: '慢速測試：加一個區塊', jobId: idA }).then((r) => r)
    // 等 A 開始產生
    let seenRunning = false, seenChars = 0
    for (let i = 0; i < 20 && !seenRunning; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const s = await a.agent.get(`/api/panel/ai/jobs/${idA}`)
      if (s.status === 200 && s.body.status === 'running') { seenRunning = true; seenChars = s.body.chars; expect(s.body.model).toBe('mock-fast') }
    }
    expect(seenRunning).toBe(true)
    const reqB = ask(b, { prompt: '慢速測試：再加一個', jobId: idB }).then((r) => r)
    let seenQueued = false
    for (let i = 0; i < 12 && !seenQueued; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const s = await b.agent.get(`/api/panel/ai/jobs/${idB}`)
      if (s.status === 200 && s.body.status === 'queued') { seenQueued = true; expect(s.body.running).toBeGreaterThanOrEqual(1) }
    }
    expect(seenQueued).toBe(true)
    // 別的訪客、亂填的代號都查不到
    expect((await b.agent.get(`/api/panel/ai/jobs/${idA}`)).status).toBe(404)
    expect((await a.agent.get('/api/panel/ai/jobs/x')).status).toBe(404)
    const [ra, rb] = await Promise.all([reqA, reqB])
    expect(ra.status, JSON.stringify(ra.body)).toBe(200)
    expect(rb.status, JSON.stringify(rb.body)).toBe(200)
    const done = await a.agent.get(`/api/panel/ai/jobs/${idA}`)
    expect(done.body.status).toBe('done')
    expect(done.body.chars).toBeGreaterThanOrEqual(seenChars)
  })
})

describe('媒體檔案快取與縮小版', () => {
  it('回 ETag，帶 If-None-Match 回 304；?w= 只接受清單內寬度，縮小版不會比原圖大', async () => {
    const c = await signedIn()
    // 2400×1200 的 PNG（只有表頭＋內容由伺服器判斷尺寸；實際像素用 zlib 壓縮的空白資料）
    const { deflateSync } = await import('node:zlib')
    const W = 2400, H = 1200
    const raw = Buffer.alloc((W * 3 + 1) * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = (x * 7) & 255; raw[o + 1] = (y * 5) & 255; raw[o + 2] = ((x ^ y) * 3) & 255 }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c2 = n; for (let k = 0; k < 8; k++) c2 = c2 & 1 ? 0xedb88320 ^ (c2 >>> 1) : c2 >>> 1; return c2 >>> 0 })
    const crc = (b: Buffer) => { let c2 = 0xffffffff; for (const v of b) c2 = crcTable[(c2 ^ v) & 255] ^ (c2 >>> 8); return (c2 ^ 0xffffffff) >>> 0 }
    const chunk = (t: string, d: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]) }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
    const up = await c.agent.post('/api/panel/media/upload').set('x-csrf-token', c.csrf).set('x-filename', 'wide.png').set('content-type', 'application/octet-stream').send(png)
    expect(up.status, JSON.stringify(up.body)).toBe(201)
    const src = up.body.item.src as string

    const a = await c.agent.get(src).buffer(true)
    expect(a.status).toBe(200)
    expect(a.headers.etag).toMatch(/^"[a-f0-9]{32}"$/)
    expect(a.headers['cache-control']).toMatch(/must-revalidate/)
    const b = await c.agent.get(src).set('If-None-Match', a.headers.etag)
    expect(b.status).toBe(304)

    const v = await c.agent.get(`${src}?w=640`).buffer(true).parse((res, cb) => { const parts: Buffer[] = []; res.on('data', (d: Buffer) => parts.push(d)); res.on('end', () => cb(null, Buffer.concat(parts))) })
    expect(v.status).toBe(200)
    expect(['image/webp', 'image/png']).toContain(String(v.headers['content-type']).split(';')[0])
    expect((v.body as Buffer).length).toBeLessThanOrEqual(png.length)
    if (String(v.headers['content-type']).startsWith('image/webp')) {
      const body = v.body as Buffer
      expect(body.subarray(0, 4).toString('latin1')).toBe('RIFF')
      expect(body.subarray(8, 12).toString('latin1')).toBe('WEBP')
      expect(v.headers.etag).not.toBe(a.headers.etag)
      const again = await c.agent.get(`${src}?w=640`).set('If-None-Match', v.headers.etag)
      expect(again.status).toBe(304)
    }
    // 不在清單內的寬度給原圖
    const odd = await c.agent.get(`${src}?w=333`)
    expect(odd.headers.etag).toBe(a.headers.etag)
    expect(odd.headers['x-content-type-options']).toBe('nosniff')
  })
})

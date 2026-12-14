// 品牌識別（黑箱）：每個站台可以換網站 Logo 與網站圖示（favicon），前台會用到、刪除前會提醒
// 對 Node 版與 Laravel 版都跑同一組（設 API_BASE 指到 Laravel 伺服器）
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { DEMO_PASSWORD } from '@zz/shared'
import { createApp } from '../src/app'

const BASE = process.env.API_BASE
const app = BASE ?? createApp()
type Agent = ReturnType<typeof request.agent>
interface Client { agent: Agent; csrf: string }

async function signedIn(account = 'super'): Promise<Client> {
  const agent = request.agent(app)
  const csrf = (await agent.get('/api/session').expect(200)).body.csrf
  const r = await agent.post('/api/auth/login').set('x-csrf-token', csrf).send({ site: 'main', account, password: DEMO_PASSWORD })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return { agent, csrf }
}
const send = (c: Client, method: 'post' | 'put', url: string, body: unknown = {}) => c.agent[method](url).set('x-csrf-token', c.csrf).send(body as object)
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
const upload = async (c: Client, name: string) => {
  const r = await c.agent.post('/api/panel/media/upload').set('x-csrf-token', c.csrf).set('x-filename', name).set('content-type', 'application/octet-stream').send(PNG)
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body.item as { id: number; src: string }
}
/** 網站設定表單會送出的欄位（沿用目前的值，再覆寫要改的） */
async function saveWeb(c: Client, patch: Record<string, unknown>, withLogo = true) {
  const s = (await c.agent.get('/api/panel/settings/web').expect(200)).body.settings
  const body: Record<string, unknown> = { siteName: s.siteName, description: s.description, homePageId: s.homePageId, favicon: s.favicon, shareImage: s.shareImage, lang: s.lang, backToTop: s.backToTop, noindex: s.noindex, googleVerify: s.googleVerify, revisions: s.revisions, cache: s.cache, alertEmail: s.alertEmail }
  if (withLogo) body.logo = s.logo ?? null
  return send(c, 'put', '/api/panel/settings/web', { ...body, ...patch })
}

describe('品牌識別：網站 Logo 與網站圖示', () => {
  it('設定後前台拿得到 Logo 與 favicon，後台有預覽網址；舊版表單沒送 Logo 不會被清掉', async () => {
    const c = await signedIn()
    const logo = await upload(c, 'logo.png')
    const icon = await upload(c, 'icon.png')
    const r = await saveWeb(c, { logo: logo.id, favicon: icon.id })
    expect(r.status, JSON.stringify(r.body)).toBe(200)

    const site = (await c.agent.get('/api/pub/main/site').expect(200)).body
    expect(site.logo.src).toBe(logo.src)
    expect(site.logo.alt).toBeTruthy()
    expect(site.favicon).toEqual({ src: icon.src, mime: 'image/png' })

    const web = (await c.agent.get('/api/panel/settings/web')).body
    expect(web.images.logo).toBe(logo.src)
    expect(web.images.favicon).toBe(icon.src)

    expect((await saveWeb(c, { siteName: '港町美術館' }, false)).status).toBe(200)
    expect((await c.agent.get('/api/pub/main/site')).body.logo.src).toBe(logo.src)

    expect((await saveWeb(c, { logo: null, favicon: null })).status).toBe(200)
    const cleared = (await c.agent.get('/api/pub/main/site')).body
    expect(cleared.logo).toBeNull()
    expect(cleared.favicon).toBeNull()
  })

  it('導覽列設成「圖片」但沒另選圖片時，用網站 Logo；另選圖片時用導覽列自己的', async () => {
    const c = await signedIn()
    const logo = await upload(c, 'logo.png')
    expect((await saveWeb(c, { logo: logo.id })).status).toBe(200)
    const nav = (await c.agent.get('/api/panel/navbars')).body.items[0]
    const full = (await c.agent.get(`/api/panel/navbars/${nav.id}`)).body
    const put = (brandMediaId: number | null) => send(c, 'put', `/api/panel/navbars/${nav.id}`, { title: full.title, status: 'active', brandMode: 'image', brandText: full.brandText, brandMediaId, items: [{ title: '首頁', type: 'url', url: '/' }] })
    let r = await put(null)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect((await c.agent.get(`/api/pub/main/nav/${nav.id}`)).body.brand.image.src).toBe(logo.src)
    const own = await upload(c, 'nav.png')
    r = await put(own.id)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect((await c.agent.get(`/api/pub/main/nav/${nav.id}`)).body.brand.image.src).toBe(own.src)
  })

  it('Logo、網站圖示正在使用時，刪除前會提醒用在哪裡', async () => {
    const c = await signedIn()
    const logo = await upload(c, 'logo.png')
    expect((await saveWeb(c, { logo: logo.id, favicon: logo.id })).status).toBe(200)
    const usage = (await c.agent.get(`/api/panel/media/${logo.id}`)).body.usage as string[]
    expect(usage).toContain('網站設定「網站 Logo」')
    expect(usage).toContain('網站設定「網站圖示」')
  })

  it('不能把別的訪客沙盒、或不是圖片的檔案設成 Logo', async () => {
    const a = await signedIn()
    const b = await signedIn()
    const theirs = await upload(a, 'logo.png')
    const r = await saveWeb(b, { logo: theirs.id })
    expect(r.status).toBe(400)
    expect(r.body.error.details.logo).toBeTruthy()
    expect((await saveWeb(b, { logo: 'x' })).status).toBe(400)
  })
})

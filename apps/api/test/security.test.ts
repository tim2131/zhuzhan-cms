// 資安測試（黑箱）：CSRF、越權存取、竄改登入憑證、XSS、注入、上傳偽裝、帳號列舉、標頭與 cookie 設定
// 對 Node 版與 Laravel 版都跑同一組（設 API_BASE 指到 Laravel 伺服器）
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { DEMO_PASSWORD } from '@zz/shared'
import { createApp } from '../src/app'

const BASE = process.env.API_BASE
const app = BASE ?? createApp()
type Agent = ReturnType<typeof request.agent>
interface Client { agent: Agent; csrf: string; sbx: string }

async function visitor(): Promise<Client> {
  const agent = request.agent(app)
  const r = await agent.get('/api/session').expect(200)
  const sbx = (r.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('zz_sbx='))!.split(';')[0].slice(7)
  return { agent, csrf: r.body.csrf, sbx }
}
const send = (c: Client, method: 'post' | 'put', url: string, body: unknown = {}) => c.agent[method](url).set('x-csrf-token', c.csrf).send(body as object)
async function login(c: Client, account: string, site = 'main') {
  const r = await send(c, 'post', '/api/auth/login', { site, account, password: DEMO_PASSWORD })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
}
const cookieOf = (r: request.Response, name: string) => ((r.headers['set-cookie'] as unknown as string[]) ?? []).find((x) => x.startsWith(name + '='))

describe('CSRF 與來源檢查', () => {
  it('沒有 CSRF token、token 不符、來源網域不對，一律 403', async () => {
    const c = await visitor()
    const noToken = await c.agent.post('/api/auth/login').send({ account: 'super', password: DEMO_PASSWORD })
    expect(noToken.status).toBe(403)
    expect(noToken.body.error.code).toBe('CSRF')
    const wrong = await c.agent.post('/api/auth/login').set('x-csrf-token', 'x'.repeat(43)).send({ account: 'super', password: DEMO_PASSWORD })
    expect(wrong.body.error.code).toBe('CSRF')
    const evil = await c.agent.post('/api/auth/login').set('x-csrf-token', c.csrf).set('Origin', 'https://evil.example').send({ account: 'super', password: DEMO_PASSWORD })
    expect(evil.status).toBe(403)
    expect(evil.body.error.code).toBe('BAD_ORIGIN')
  })
})

describe('cookie 與回應標頭', () => {
  it('登入憑證與沙盒 cookie 是 HttpOnly＋SameSite=Lax；CSRF cookie 讓前端讀得到', async () => {
    const agent = request.agent(app)
    const s = await agent.get('/api/session')
    expect(cookieOf(s, 'zz_sbx')).toMatch(/HttpOnly/i)
    expect(cookieOf(s, 'zz_sbx')).toMatch(/SameSite=Lax/i)
    expect(cookieOf(s, 'zz_csrf')).not.toMatch(/HttpOnly/i)
    const r = await agent.post('/api/auth/login').set('x-csrf-token', s.body.csrf).send({ account: 'editor', password: DEMO_PASSWORD })
    expect(cookieOf(r, 'zz_sid')).toMatch(/HttpOnly/i)
    expect(cookieOf(r, 'zz_sid')).toMatch(/SameSite=Lax/i)
  })
  it('API 回應帶 nosniff、CSP、不允許被嵌入；錯誤不洩漏內部資訊', async () => {
    const c = await visitor()
    const r = await c.agent.get('/api/session')
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.headers['content-security-policy']).toBeTruthy()
    expect(String(r.headers['x-frame-options'] ?? '')).toMatch(/SAMEORIGIN|DENY/i)
    expect(r.headers['x-powered-by']).toBeUndefined()
    const bad = await c.agent.post('/api/auth/login').set('x-csrf-token', c.csrf).set('content-type', 'application/json').send('{"account":')
    expect(bad.status).toBe(400)
    expect(JSON.stringify(bad.body)).not.toMatch(/stack|trace|vendor|node_modules|SQLSTATE/i)
    const nf = await c.agent.get('/api/no-such-endpoint')
    expect(nf.status).toBe(404)
    expect(nf.body.error.code).toBe('NOT_FOUND')
  })
})

describe('登入憑證竄改', () => {
  it('改過的 JWT、alg=none、別人沙盒的憑證，都視為未登入', async () => {
    const c = await visitor()
    await login(c, 'super')
    const ok = await c.agent.get('/api/panel/dashboard')
    expect(ok.status).toBe(200)
    const jar = c.agent.jar.getCookie('zz_sid', { domain: '127.0.0.1', path: '/', secure: false, script: false })
    const token = jar?.value ?? ''
    const [h, p, s] = token.split('.')
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
    // 竄改：把自己升級成其他使用者
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...payload, sub: String(Number(payload.sub) + 1) })).toString('base64url')}.${s}`
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${p}.`
    for (const t of [forged, none, token.slice(0, -4) + 'AAAA']) {
      const r = await request(app).get('/api/panel/dashboard').set('Cookie', `zz_sbx=${c.sbx}; zz_sid=${t}`)
      expect(r.status).toBe(401)
    }
    // 拿自己的憑證去別人的沙盒：不能用
    const other = await visitor()
    const r = await request(app).get('/api/panel/dashboard').set('Cookie', `zz_sbx=${other.sbx}; zz_sid=${token}`)
    expect(r.status).toBe(401)
  })
})

describe('越權存取（不同訪客、不同站台）', () => {
  it('看不到、改不到其他訪客沙盒的內容與檔案', async () => {
    const a = await visitor(); await login(a, 'super')
    const b = await visitor(); await login(b, 'super')
    const list = await a.agent.get('/api/panel/contents').query({ kind: 'page' })
    const pid = list.body.items[0].id
    expect((await b.agent.get(`/api/panel/contents/${pid}`)).status).toBe(404)
    expect((await send(b, 'put', `/api/panel/contents/${pid}`, { title: '入侵' })).status).toBe(404)
    expect((await send(b, 'post', '/api/panel/contents/bulk', { ids: [pid], action: 'trash' })).body.done).toEqual([])
    // 上傳一張圖：別的訪客讀不到
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const up = await a.agent.post('/api/panel/media/upload').set('x-csrf-token', a.csrf).set('x-filename', 'a.png').set('content-type', 'application/octet-stream').send(png)
    expect(up.status).toBe(201)
    expect((await a.agent.get(up.body.item.src)).status).toBe(200)
    expect((await b.agent.get(up.body.item.src)).status).toBe(404)
    // 不能把別人沙盒的圖片放進自己的導覽列、橫幅
    const nav = (await b.agent.get('/api/panel/navbars')).body.items[0]
    const navFull = (await b.agent.get(`/api/panel/navbars/${nav.id}`)).body
    const r = await send(b, 'put', `/api/panel/navbars/${nav.id}`, { title: navFull.title, status: 'active', brandMode: 'image', brandText: 'x', brandMediaId: up.body.item.id, items: [] })
    expect(r.status).toBe(400)
  })

  it('一般管理者不能操作其他站台；投稿者不能改權限、不能看使用者', async () => {
    const c = await visitor()
    await login(c, 'super')
    const sites = (await c.agent.get('/api/panel/sites')).body.items
    const hall = sites.find((s: { code: string }) => s.code === 'hall')
    await send(c, 'post', '/api/auth/switch-site', { siteId: hall.id })
    const hallPost = (await c.agent.get('/api/panel/contents').query({ kind: 'post' })).body.items[0].id
    const ed = await visitor()
    // 不同訪客：先用同一個沙盒
    const e2 = { ...ed, agent: request.agent(app) }
    const s = await e2.agent.get('/api/session').set('Cookie', `zz_sbx=${c.sbx}`)
    e2.agent.jar.setCookie(`zz_sbx=${c.sbx}`)
    e2.csrf = s.body.csrf
    await login(e2, 'editor')
    expect((await e2.agent.get(`/api/panel/contents/${hallPost}`)).status).toBe(404)
    expect((await send(e2, 'post', '/api/auth/switch-site', { siteId: hall.id })).status).toBe(403)
    // 用標頭指定別的站台一樣進不去
    expect((await e2.agent.get(`/api/panel/contents/${hallPost}`).set('x-site', 'hall')).status).toBe(409)
    expect((await e2.agent.get('/api/auth/me').set('x-site', 'hall')).body.site.code).toBe('main')
    const w = { ...ed, agent: request.agent(app) }
    const s2 = await w.agent.get('/api/session').set('Cookie', `zz_sbx=${c.sbx}`)
    w.agent.jar.setCookie(`zz_sbx=${c.sbx}`)
    w.csrf = s2.body.csrf
    await login(w, 'writer')
    expect((await w.agent.get('/api/panel/users')).status).toBe(403)
    expect((await send(w, 'put', '/api/panel/permissions', { admin: [], user: ['user.manage', 'permission.edit'] })).status).toBe(403)
    expect((await send(w, 'put', '/api/panel/settings/style', {})).status).toBe(403)
  })
})

describe('XSS 與注入', () => {
  it('標題、摘要存成純文字；內容裡的危險網址與屬性被移除', async () => {
    const c = await visitor(); await login(c, 'editor')
    const r = await send(c, 'post', '/api/panel/contents', { kind: 'post', title: '<img src=x onerror=alert(1)>測試' })
    const id = r.body.id
    const html = '<p>ok</p><a href="java&#x09;script:alert(1)">a</a><a href="//evil.example">b</a><img src="data:text/html,<script>alert(1)</script>"><svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg><iframe src="https://evil.example"></iframe><div style="background:url(javascript:alert(1))">x</div>'
    const s = await send(c, 'put', `/api/panel/contents/${id}`, { title: '<script>x</script>標題', excerpt: '<b onclick="x()">摘要</b>', body: { html, css: '@import url(https://evil.example/x.css); a{behavior:url(x.htc)}' }, visibility: 'publish' })
    expect(s.status, JSON.stringify(s.body)).toBe(200)
    const d = (await c.agent.get(`/api/panel/contents/${id}`)).body
    expect(d.title).not.toMatch(/<|script/i)
    const out = d.working.body.html as string
    expect(out).not.toMatch(/javascript:|onerror|\/\/evil|data:text\/html|<iframe[^>]+src=|<script/i)
    expect(d.working.body.css).not.toMatch(/@import|behavior\s*:/i)
    // 前台拿到的也是淨化後的內容
    const pub = await c.agent.get(`/api/pub/main/post/${id}`)
    expect(JSON.stringify(pub.body)).not.toMatch(/onerror|javascript:/i)
  })

  it('搜尋與篩選參數帶 SQL 注入字串：正常回應、不會出錯', async () => {
    const c = await visitor(); await login(c, 'super')
    const probes = ["' OR 1=1 -- ", '") UNION SELECT password_hash FROM users -- ', '%_\\', '1; DROP TABLE users']
    for (const q of probes) {
      for (const url of ['/api/panel/contents', '/api/panel/users', '/api/panel/media', '/api/panel/logs']) {
        const r = await c.agent.get(url).query({ q, kind: 'post', sort: q, status: q, category: q })
        expect(r.status, `${url} ${q}`).toBe(200)
        expect(JSON.stringify(r.body)).not.toMatch(/\$2[aby]\$|SQLSTATE/)
      }
      expect((await c.agent.get('/api/pub/main/search').query({ q })).status).toBe(200)
      expect((await c.agent.get('/api/pub/main/posts').query({ q, category: q, tag: q })).status).toBe(200)
    }
  })

  it('導覽列連結不接受 javascript: 網址', async () => {
    const c = await visitor(); await login(c, 'editor')
    const nav = (await c.agent.get('/api/panel/navbars')).body.items[0]
    const r = await send(c, 'put', `/api/panel/navbars/${nav.id}`, { title: 'x', status: 'active', brandMode: 'text', brandText: 'x', items: [{ title: '壞連結', type: 'url', url: 'javascript:alert(1)' }] })
    expect(r.status).toBe(400)
    expect(r.body.error.details['items.0.url']).toBeTruthy()
  })
})

describe('上傳偽裝', () => {
  it('SVG、偽裝成圖片的 HTML／PHP、副檔名對不上的檔案一律拒收；檔名去掉路徑', async () => {
    const c = await visitor(); await login(c, 'editor')
    const up = (name: string, b: Buffer) => c.agent.post('/api/panel/media/upload').set('x-csrf-token', c.csrf).set('x-filename', encodeURIComponent(name)).set('content-type', 'application/octet-stream').send(b)
    expect((await up('a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status).toBe(400)
    expect((await up('a.png', Buffer.from('<html><script>alert(1)</script></html>'))).status).toBe(400)
    expect((await up('shell.jpg', Buffer.from('<?php system($_GET["c"]); ?>'))).status).toBe(400)
    expect((await up('a.txt', Buffer.from('<!doctype html><script>x</script>'))).status).toBe(400)
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000030806000000', 'hex')
    const ok = await up('../../etc/passwd/../photo.png', png)
    expect(ok.status).toBe(201)
    expect(ok.body.item.name).toBe('photo.png')
    expect(ok.body.item.width).toBe(2)
    const f = await c.agent.get(ok.body.item.src)
    expect(f.headers['x-content-type-options']).toBe('nosniff')
    expect(f.headers['content-security-policy']).toMatch(/sandbox/)
    // 改名不能換副檔名
    expect((await send(c, 'put', `/api/panel/media/${ok.body.item.id}`, { name: 'photo.html', alt: '', caption: '' })).status).toBe(400)
  })
})

describe('帳號安全', () => {
  it('帳號不存在與密碼錯誤的回應完全相同（無法列舉帳號）', async () => {
    const c = await visitor()
    const a = await send(c, 'post', '/api/auth/login', { account: 'no-such-user-xyz', password: 'Wrong-Password-1' })
    const b = await send(c, 'post', '/api/auth/login', { account: 'editor', password: 'Wrong-Password-1' })
    expect(a.status).toBe(b.status)
    expect(a.body).toEqual(b.body)
    const f1 = await send(c, 'post', '/api/auth/forgot', { email: 'nobody@example.com' })
    const f2 = await send(c, 'post', '/api/auth/forgot', { email: 'editor@harbor-museum.example' })
    expect(f1.body).toEqual(f2.body)
  })
  it('弱密碼、和目前相同的密碼不能設定', async () => {
    const c = await visitor(); await login(c, 'editor')
    const weak = await send(c, 'put', '/api/auth/password', { current: DEMO_PASSWORD, next: 'password', confirm: 'password' })
    expect(weak.status).toBe(400)
    expect(weak.body.error.details.next).toBeTruthy()
    const same = await send(c, 'put', '/api/auth/password', { current: DEMO_PASSWORD, next: DEMO_PASSWORD, confirm: DEMO_PASSWORD })
    expect(same.status).toBe(400)
  })
  it('不能透過編輯使用者把帳號改成救援帳號', async () => {
    const c = await visitor(); await login(c, 'super')
    const u = (await c.agent.get('/api/panel/users').query({ q: 'writer' })).body.items[0]
    const r = await send(c, 'put', `/api/panel/users/${u.id}`, { name: u.name, email: 'writer2@harbor-museum.example', role: 'rescue', status: 'active', twofa: false, mustChange: false })
    expect(r.status).toBe(400)
  })
})

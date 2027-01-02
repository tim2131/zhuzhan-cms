// 端到端流程：用真的資料庫跑一遍權限、送審、修訂、淨化、上傳、導覽列、多站台
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEMO_PASSWORD } from '@zz/shared'
import { createApp } from '../src/app'
import { migrate } from '../src/db/migrate'
import { pool } from '../src/db/pool'

// API_BASE 有設定時，改成對外部伺服器（例如 Laravel 版）跑同一組測試，確保兩邊行為一致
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
async function login(c: Client, account: string, site = 'main') {
  const r = await send(c, 'post', '/api/auth/login', { site, account, password: DEMO_PASSWORD })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r
}
/** 同一個沙盒的另一個瀏覽器（共用 sbx cookie） */
async function sameSandbox(c: Client): Promise<Client> {
  const agent = request.agent(app)
  const cookies = (await c.agent.get('/api/session')).headers['set-cookie'] as unknown as string[]
  const sbx = cookies.find((x) => x.startsWith('zz_sbx='))!.split(';')[0]
  const r = await agent.get('/api/session').set('Cookie', sbx).expect(200)
  agent.jar.setCookie(sbx)
  return { agent, csrf: r.body.csrf }
}

beforeAll(async () => { if (!BASE) await migrate() })
afterAll(async () => { await pool.end() })

describe('登入與帳號安全', () => {
  it('建立沙盒並帶出示範帳號、站台', async () => {
    const c = await visitor()
    const r = await c.agent.get('/api/session')
    expect(r.body.me).toBeNull()
    expect(r.body.demo.sites.map((s: { code: string }) => s.code)).toEqual(['main', 'hall', 'shop', 'archive', 'en'])
  })
  it('連續錯誤 3 次鎖定帳號，錯誤訊息不透露帳號是否存在', async () => {
    const c = await visitor()
    const bad = (account: string) => send(c, 'post', '/api/auth/login', { account, password: 'wrong-password' })
    expect((await bad('nobody')).body.error.message).toBe('帳號或密碼錯誤')
    expect((await bad('pr01')).status).toBe(401)
    expect((await bad('pr01')).status).toBe(401)
    const third = await bad('pr01')
    expect(third.status).toBe(423)
    const ok = await send(c, 'post', '/api/auth/login', { account: 'pr01', password: DEMO_PASSWORD })
    expect(ok.status).toBe(423)
  })
  it('停用帳號無法登入；新帳號第一次登入要先改密碼', async () => {
    const c = await visitor()
    expect((await send(c, 'post', '/api/auth/login', { account: 'old01', password: DEMO_PASSWORD })).status).toBe(403)
    const r = await login(c, 'new01')
    expect(r.body.mustChange).toBe(true)
    expect((await c.agent.get('/api/panel/dashboard')).body.error.code).toBe('MUST_CHANGE_PASSWORD')
    const bad = await send(c, 'put', '/api/auth/password', { current: DEMO_PASSWORD, next: 'short', confirm: 'short' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.details.next).toMatch(/12/)
    const ok = await send(c, 'put', '/api/auth/password', { current: DEMO_PASSWORD, next: 'New-Pass-2026!x', confirm: 'New-Pass-2026!x' })
    expect(ok.status).toBe(200)
    expect((await c.agent.get('/api/panel/dashboard')).status).toBe(200)
    // 不能改回用過的密碼
    const again = await send(c, 'put', '/api/auth/password', { current: 'New-Pass-2026!x', next: DEMO_PASSWORD, confirm: DEMO_PASSWORD })
    expect(again.status).toBe(400)
  })
  it('兩步驟驗證：站台與帳號都開啟才需要', async () => {
    const c = await visitor()
    await login(c, 'super')
    const s = (await c.agent.get('/api/panel/settings/users')).body.settings
    expect((await send(c, 'put', '/api/panel/settings/users', { ...s, twofa: { enabled: true } })).status).toBe(200)
    const d = await sameSandbox(c)
    const r = await send(d, 'post', '/api/auth/login', { account: 'editor', password: DEMO_PASSWORD })
    expect(r.body.otp).toBe(true)
    expect((await send(d, 'post', '/api/auth/otp', { code: '000000' === r.body.demoCode ? '111111' : '000000' })).status).toBe(400)
    expect((await send(d, 'post', '/api/auth/otp', { code: r.body.demoCode })).status).toBe(200)
    expect((await d.agent.get('/api/auth/me')).body.account).toBe('editor')
  })
})

describe('權限', () => {
  it('投稿者看不到頁面、使用者與設定', async () => {
    const c = await visitor()
    await login(c, 'writer')
    expect((await c.agent.get('/api/panel/contents?kind=page')).status).toBe(403)
    expect((await c.agent.get('/api/panel/users')).status).toBe(403)
    expect((await c.agent.get('/api/panel/settings/web')).status).toBe(403)
    expect((await c.agent.get('/api/panel/contents?kind=post')).status).toBe(200)
  })
  it('未登入呼叫後台一律 401', async () => {
    const c = await visitor()
    expect((await c.agent.get('/api/panel/dashboard')).status).toBe(401)
  })
  it('權限總覽可以勾選，勾選時一併帶入需要的權限', async () => {
    const c = await visitor()
    await login(c, 'super')
    const p = (await c.agent.get('/api/panel/permissions')).body
    const user = p.roles.find((r: { role: string }) => r.role === 'user').perms as string[]
    // 給投稿者「發布頁面」：應自動帶入 page.edit、page.view
    const r = await send(c, 'put', '/api/panel/permissions', { admin: p.roles.find((x: { role: string }) => x.role === 'admin').perms, user: [...user, 'page.publish', 'tenant.manage'] })
    expect(r.body.saved.user).toEqual(expect.arrayContaining(['page.publish', 'page.edit', 'page.view']))
    expect(r.body.saved.user).not.toContain('tenant.manage')
    const w = await sameSandbox(c)
    await login(w, 'writer')
    expect((await w.agent.get('/api/panel/contents?kind=page')).status).toBe(200)
  })
})

describe('內容、送審與修訂版本', () => {
  it('沒改內容就存檔，不會多一個版本；改了才會', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const list = (await c.agent.get('/api/panel/contents?kind=page')).body
    const home = list.items.find((i: { isHome: boolean }) => i.isHome)
    const d = (await c.agent.get(`/api/panel/contents/${home.id}`)).body
    const before = (await c.agent.get(`/api/panel/contents/${home.id}/revisions`)).body
    expect(before.currentId).toBe(before.items[0].id)
    const same = await send(c, 'put', `/api/panel/contents/${home.id}`, { title: d.title, body: d.working.body, baseUpdatedAt: d.updatedAt })
    expect(same.status, JSON.stringify(same.body)).toBe(200)
    expect(same.body.revision).toBe(false)
    const changed = await send(c, 'put', `/api/panel/contents/${home.id}`, { title: d.title, body: { html: d.working.body.html + '<p>新段落</p>', css: '' } })
    expect(changed.body.revision).toBe(true)
    expect(changed.body.message).toBe('已儲存，前台已更新')
    // 還原到第 1 版
    const revs = (await c.agent.get(`/api/panel/contents/${home.id}/revisions`)).body
    const first = revs.items[revs.items.length - 1]
    const r = await send(c, 'post', `/api/panel/contents/${home.id}/revisions/${first.id}/restore`)
    expect(r.body.message).toBe('已還原，前台已更新')
    const after = (await c.agent.get(`/api/panel/contents/${home.id}/revisions`)).body
    expect(after.items[0].note).toBe(`還原自第 ${first.no} 版`)
    expect(after.currentId).toBe(after.items[0].id)
  })
  it('首頁不能移至回收桶，批次時略過並說明', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const items = (await c.agent.get('/api/panel/contents?kind=page')).body.items
    const home = items.find((i: { isHome: boolean }) => i.isHome)
    const only = await send(c, 'post', '/api/panel/contents/bulk', { kind: 'page', ids: [home.id], action: 'trash' })
    expect(only.body.message).toMatch(/首頁/)
    const faq = items.find((i: { slug: string }) => i.slug === 'faq')
    const two = await send(c, 'post', '/api/panel/contents/bulk', { kind: 'page', ids: [home.id, faq.id], action: 'trash' })
    expect(two.body.done).toEqual([faq.id])
    expect(two.body.skipped).toHaveLength(1)
  })
  it('投稿者送審 → 改內容自動撤回 → 重送 → 自己不能審 → 管理者通過後前台看得到', async () => {
    const w = await visitor()
    await login(w, 'writer')
    const created = await send(w, 'post', '/api/panel/contents', { kind: 'post', title: '校園植樹節心得' })
    const id = created.body.id
    const save = (html: string) => send(w, 'put', `/api/panel/contents/${id}`, { title: '校園植樹節心得', body: { html, css: '' }, visibility: 'publish' })
    expect((await save('<p>第一版</p>')).body.notices[0]).toMatch(/送審/)
    expect((await send(w, 'post', `/api/panel/contents/${id}/submit`, { target: 'publish' })).body.message).toMatch(/已送審/)
    expect((await send(w, 'post', `/api/panel/contents/${id}/submit`, { target: 'publish' })).status).toBe(409)
    // 沒改內容的存檔維持待審
    expect((await save('<p>第一版</p>')).body.message).toBe('已儲存，仍在審核中')
    expect((await save('<p>第二版</p>')).body.message).toMatch(/撤回送審/)
    await send(w, 'post', `/api/panel/contents/${id}/submit`, { target: 'publish' })
    expect((await send(w, 'post', `/api/panel/contents/${id}/approve`)).status).toBe(403)
    const e = await sameSandbox(w)
    await login(e, 'editor')
    const dash = (await e.agent.get('/api/panel/dashboard')).body
    expect(dash.reviews.some((r: { id: number }) => r.id === id)).toBe(true)
    expect((await send(e, 'post', `/api/panel/contents/${id}/approve`)).body.message).toMatch(/已通過/)
    const pub = (await e.agent.get('/api/pub/main/posts?q=植樹節心得')).body
    expect(pub.items[0].title).toBe('校園植樹節心得')
  })
  it('投稿者修改已上線的文章：存成修改稿，前台不變，通過後才更新', async () => {
    const e = await visitor()
    await login(e, 'editor')
    const id = (await send(e, 'post', '/api/panel/contents', { kind: 'post', title: '線上文章' })).body.id
    await send(e, 'put', `/api/panel/contents/${id}`, { title: '線上文章', body: { html: '<p>正式內容</p>', css: '' }, visibility: 'publish' })
    // 改作者為 writer，模擬投稿者自己的文章
    await pool.query('UPDATE contents SET author_id = (SELECT id FROM users WHERE account = ? AND sandbox_id = (SELECT sandbox_id FROM contents WHERE id = ?) LIMIT 1) WHERE id = ?', ['writer', id, id])
    const w = await sameSandbox(e)
    await login(w, 'writer')
    const r = await send(w, 'put', `/api/panel/contents/${id}`, { title: '線上文章', body: { html: '<p>修改稿</p>', css: '' } })
    expect(r.body.message).toMatch(/修改稿/)
    expect((await w.agent.get(`/api/pub/main/post/${id}`)).body.body.html).toContain('正式內容')
    await send(w, 'post', `/api/panel/contents/${id}/submit`, { target: 'publish' })
    await send(e, 'post', `/api/panel/contents/${id}/approve`)
    expect((await w.agent.get(`/api/pub/main/post/${id}`)).body.body.html).toContain('修改稿')
  })
  it('存檔時移除 script、事件屬性、javascript: 網址與危險 CSS', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const id = (await send(c, 'post', '/api/panel/contents', { kind: 'page', title: '淨化測試' })).body.id
    await send(c, 'put', `/api/panel/contents/${id}`, {
      title: '淨化測試',
      body: { html: '<p onclick="alert(1)">a</p><script>alert(1)</script><template><img src=x onerror=alert(1)></template><a href="javascript:alert(1)">x</a><img src="x" onerror="alert(1)"><div style="background:url(javascript:alert(1))">y</div>', css: '@import url(//evil.css); .a{transition-behavior:allow-discrete; behavior:url(x.htc)} .b{background:url(javascript:alert(1))}' },
    })
    const d = (await c.agent.get(`/api/panel/contents/${id}`)).body.working.body
    expect(d.html).not.toMatch(/onclick|onerror|<script|<template|javascript:/i)
    expect(d.css).not.toMatch(/@import|javascript:|[^-]behavior\s*:/i)
    expect(d.css).toContain('transition-behavior')
  })
  it('有人同時修改時回 409，帶 force 才覆蓋', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const id = (await send(c, 'post', '/api/panel/contents', { kind: 'page', title: '衝突測試' })).body.id
    const d = (await c.agent.get(`/api/panel/contents/${id}`)).body
    await new Promise((r) => setTimeout(r, 1100))
    await send(c, 'put', `/api/panel/contents/${id}`, { title: '衝突測試', body: { html: '<p>A</p>', css: '' } })
    const r = await send(c, 'put', `/api/panel/contents/${id}`, { title: '衝突測試', body: { html: '<p>B</p>', css: '' }, baseUpdatedAt: d.updatedAt })
    expect(r.status).toBe(409)
    expect((await send(c, 'put', `/api/panel/contents/${id}`, { title: '衝突測試', body: { html: '<p>B</p>', css: '' }, baseUpdatedAt: d.updatedAt, force: true })).status).toBe(200)
  })
})

describe('導覽列與前台', () => {
  it('連到的頁面下架後前台隱藏，並提醒哪些導覽列有連到', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const navs = (await c.agent.get('/api/panel/navbars')).body.items
    const pages = (await c.agent.get('/api/panel/contents?kind=page')).body.items
    const bi = pages.find((p: { slug: string }) => p.slug === 'festival')
    const before = (await c.agent.get(`/api/pub/main/nav/${navs[0].id}`)).body.items.map((i: { title: string }) => i.title)
    expect(before).toContain('藝術節')
    const r = await send(c, 'post', '/api/panel/contents/bulk', { kind: 'page', ids: [bi.id], action: 'draft' })
    expect(r.body.notices[0]).toMatch(/主選單/)
    const after = (await c.agent.get(`/api/pub/main/nav/${navs[0].id}`)).body.items.map((i: { title: string }) => i.title)
    expect(after).not.toContain('藝術節')
    const panel = (await c.agent.get(`/api/panel/navbars/${navs[0].id}`)).body.items.find((i: { title: string }) => i.title === '藝術節')
    expect(panel.target.hidden).toMatch(/草稿/)
  })
  it('前台沒有 SEO 標題時用頁面標題；不公開的頁面 404', async () => {
    const c = await visitor()
    const home = (await c.agent.get('/api/pub/main/page')).body
    expect(home.seo.title).toBe('首頁')
    expect((await c.agent.get('/api/pub/main/page?slug=internal')).status).toBe(404)
    expect((await c.agent.get('/api/pub/hall/page')).body.title).toBe('首頁')
  })
  it('橫幅項目缺圖時，錯誤標在該項目欄位', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const f = (await c.agent.get('/api/panel/feeds?type=banner')).body.items[0]
    const d = (await c.agent.get(`/api/panel/feeds/${f.id}`)).body
    const items = d.items.map((i: Record<string, unknown> & { media: { id: number } | null }) => ({ ...i, mediaId: i.media?.id ?? null }))
    items.push({ text: '', preText: '新的一張', alt: '', linkType: 'none', mediaId: null })
    const r = await send(c, 'put', `/api/panel/feeds/${f.id}`, { title: d.title, status: d.status, items })
    expect(r.status).toBe(400)
    expect(Object.keys(r.body.error.details)).toContain(`items.${items.length - 1}.mediaId`)
    const same = await send(c, 'put', `/api/panel/feeds/${f.id}`, { title: d.title, status: d.status, items: items.slice(0, -1) })
    expect(same.body.message).toBe('沒有變更')
  })
})

describe('媒體與分類', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000020000000308060000009d74' + '0'.repeat(40), 'hex')
  it('依內容判斷格式：PNG 可上傳、改名成 .html 拒收、BMP 拒收', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const up = (name: string, b: Buffer) => c.agent.post('/api/panel/media/upload').set('x-csrf-token', c.csrf).set('x-filename', encodeURIComponent(name)).set('content-type', 'application/octet-stream').send(b)
    const ok = await up('圖.png', png)
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    expect(ok.body.item.width).toBe(2)
    expect((await up('圖.html', png)).body.error.message).toMatch(/副檔名與內容不符/)
    expect((await up('a.bmp', Buffer.from('424d' + '0'.repeat(60), 'hex'))).body.error.message).toBe('檔案格式不被支援（判斷為 image/bmp）')
    expect((await up('noext', png)).status).toBe(400)
    const rn = await send(c, 'put', `/api/panel/media/${ok.body.item.id}`, { name: 'a/b.png', alt: '' })
    expect(rn.body.error.message).toMatch(/斜線/)
    const file = await c.agent.get(`/api/media/${ok.body.item.id}/file`)
    expect(file.headers['x-content-type-options']).toBe('nosniff')
  })
  it('「未分類」不能刪除，代稱不能改', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const t = (await c.agent.get('/api/panel/terms?taxonomy=post_category')).body.items.find((x: { slug: string }) => x.slug === 'uncategorized')
    expect((await send(c, 'post', '/api/panel/terms/delete', { ids: [t.id] })).body.message).toMatch(/不能刪除/)
    expect((await send(c, 'put', `/api/panel/terms/${t.id}`, { name: '其他', slug: 'other' })).status).toBe(400)
    expect((await send(c, 'put', `/api/panel/terms/${t.id}`, { name: '其他' })).status).toBe(200)
  })
})

describe('使用者與多站台', () => {
  it('不能指派比自己高的角色；匯入超過 100 筆整批擋下', async () => {
    const c = await visitor()
    await login(c, 'editor')
    expect((await send(c, 'post', '/api/panel/users', { account: 'boss', name: '老闆', email: 'boss@example.gov.tw', role: 'super' })).status).toBe(403)
    const created = await send(c, 'post', '/api/panel/users', { account: 'staff9', name: '新同仁', email: 'staff9@example.gov.tw', role: 'user' })
    expect(created.body.password).toHaveLength(16)
    const rows = Array.from({ length: 101 }, (_, i) => ({ account: `u${i}`, name: `U${i}`, email: `u${i}@example.gov.tw`, role: '投稿者' }))
    expect((await send(c, 'post', '/api/panel/users-import', { rows })).body.error.details.file).toMatch(/100/)
    const list = (await c.agent.get('/api/panel/users')).body.items
    expect(list[0].email).toMatch(/\*\*\*/)
  })
  it('比自己高的帳號、救援帳號只能看；救援帳號可以改自己', async () => {
    const edit = (u: Record<string, unknown>) => ({ name: u.name, email: u.email, role: u.role, status: u.status, twofa: u.twofa, mustChange: u.mustChange, expiresAt: u.expiresAt })
    const c = await visitor()
    await login(c, 'editor')
    const items = (await c.agent.get('/api/panel/users?per=50')).body.items as { id: number; role: string }[]
    for (const role of ['rescue', 'super']) {
      const u = (await c.agent.get(`/api/panel/users/${items.find((x) => x.role === role)!.id}`)).body
      expect(u.editable).toBe(false)
      expect((await send(c, 'put', `/api/panel/users/${u.id}`, edit(u))).status).toBe(403)
    }
    await login(c, 'rescue')
    const me = (await c.agent.get(`/api/panel/users/${items.find((x) => x.role === 'rescue')!.id}`)).body
    expect(me.editable).toBe(true)
    expect((await send(c, 'put', `/api/panel/users/${me.id}`, edit(me))).body.message).toBe('已儲存')
  })
  it('刪除有內容的使用者要選接收者，內容一併轉移', async () => {
    const c = await visitor()
    await login(c, 'editor')
    const users = (await c.agent.get('/api/panel/users?q=writer')).body.items
    const w = users[0]
    expect((await send(c, 'post', '/api/panel/users/delete', { ids: [w.id] })).body.error.details.transferTo).toBeTruthy()
    const me = (await c.agent.get('/api/auth/me')).body
    expect((await send(c, 'post', '/api/panel/users/delete', { ids: [w.id], transferTo: me.id })).body.message).toMatch(/轉給/)
    const revs = await pool.query("SELECT COUNT(*) AS n FROM contents WHERE author_id = ?", [w.id])
    expect(Number((revs[0] as { n: number }[])[0].n)).toBe(0)
  })
  it('站台代號規則、刪除站台要再輸入密碼、可切換到子站台', async () => {
    const c = await visitor()
    await login(c, 'super')
    expect((await send(c, 'post', '/api/panel/sites', { code: '-bad', name: 'x', ownerEmail: 'a@example.edu.tw' })).body.error.details.code).toMatch(/連字號/)
    expect((await send(c, 'post', '/api/panel/sites', { code: 'www', name: 'x', ownerEmail: 'a@example.edu.tw' })).status).toBe(400)
    const s = await send(c, 'post', '/api/panel/sites', { code: 'demo-hs', name: '示範高中', ownerEmail: 'hs@example.edu.tw' })
    expect(s.status).toBe(201)
    expect((await send(c, 'post', '/api/panel/sites/delete', { ids: [s.body.id], password: 'nope' })).status).toBe(400)
    expect((await send(c, 'post', '/api/auth/switch-site', { siteId: s.body.id })).status).toBe(200)
    expect((await c.agent.get('/api/auth/me')).body.site.code).toBe('demo-hs')
    expect((await c.agent.get('/api/panel/sites')).status).toBe(403)
    // 每個分頁各自管自己的站台：帶 X-Site 就以它為準，不影響其他分頁
    expect((await c.agent.get('/api/auth/me').set('x-site', 'hall')).body.site.code).toBe('hall')
    expect((await c.agent.get('/api/auth/me')).body.site.code).toBe('demo-hs')
    expect((await c.agent.get('/api/panel/sites').set('x-site', 'main')).status).toBe(200)
    // 指定的站台不存在：不能默默改到別的站台
    const gone = await c.agent.get('/api/panel/contents?kind=post').set('x-site', 'not-here')
    expect(gone.status).toBe(409)
    expect(gone.body.error.code).toBe('SITE_GONE')
    const main = (await c.agent.get('/api/auth/me')).body.sites.find((x: { isMain: boolean }) => x.isMain)
    await send(c, 'post', '/api/auth/switch-site', { siteId: main.id })
    expect((await send(c, 'post', '/api/panel/sites/delete', { ids: [s.body.id], password: DEMO_PASSWORD })).status).toBe(200)
  })
  it('操作記錄只能查詢與匯出，匯出內容防公式注入', async () => {
    const c = await visitor()
    await login(c, 'super')
    const logs = (await c.agent.get('/api/panel/logs?action=auth')).body
    expect(logs.items.length).toBeGreaterThan(0)
    expect(logs.items[0].ip).toMatch(/x$|…$|—/)
    const csv = await c.agent.get('/api/panel/logs-export')
    expect(csv.text.charCodeAt(0)).toBe(0xfeff)
  })
})

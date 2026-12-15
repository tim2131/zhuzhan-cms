// 正式模式（站長）：資料永久保存、示範密碼無效、不能重設、訪客改不到（只有 Laravel 版有這個功能，需設 API_BASE 與 OWNER_TEST_PASSWORD）
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { DEMO_PASSWORD } from '@zz/shared'

const BASE = process.env.API_BASE
const PW = process.env.OWNER_TEST_PASSWORD
type Agent = ReturnType<typeof request.agent>
interface Client { agent: Agent; csrf: string }

async function visitor(): Promise<Client> {
  const agent = request.agent(BASE!)
  const csrf = (await agent.get('/api/session').expect(200)).body.csrf
  return { agent, csrf }
}
const send = (c: Client, method: 'post' | 'put', url: string, body: unknown = {}) => c.agent[method](url).set('x-csrf-token', c.csrf).send(body as object)
const cookieOf = (r: request.Response, name: string) => ((r.headers['set-cookie'] as unknown as string[]) ?? []).find((x) => x.startsWith(name + '='))
async function ownerLogin(c: Client, password = PW!, account = 'owner') { return send(c, 'post', '/api/auth/login', { site: 'main', account, password, owner: true }) }

describe.skipIf(!BASE || !PW)('正式模式（站長）', () => {
  it('站長帳號只能用「站長登入」；示範密碼與其他示範帳號在正式資料裡一律無效', async () => {
    const s = (await (await visitor()).agent.get('/api/session')).body
    expect(s.ownerLogin).toBe(true)
    expect(s.mode).toBe('demo')
    // 沒有勾站長登入：示範資料裡沒有 owner 這個帳號
    const v = await visitor()
    expect((await send(v, 'post', '/api/auth/login', { site: 'main', account: 'owner', password: PW })).status).toBe(401)
    // 站長登入用示範密碼、用其他示範帳號：都不行
    expect((await ownerLogin(await visitor(), DEMO_PASSWORD)).status).toBe(401)
    for (const acc of ['super', 'editor', 'writer']) expect([401, 403, 423]).toContain((await ownerLogin(await visitor(), DEMO_PASSWORD, acc)).status)
    // 正確的站長密碼
    const o = await visitor()
    const r = await ownerLogin(o)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const sess = (await o.agent.get('/api/session')).body
    expect(sess.mode).toBe('owner')
    expect(sess.demo.accounts).toEqual([])
    expect(sess.demo.expiresAt).toBeNull()
    expect(sess.me.account).toBe('owner')
  })

  it('站長新增的內容永久保存：換一個瀏覽器重新登入還在；訪客的示範資料看不到', async () => {
    const o = await visitor(); expect((await ownerLogin(o)).status).toBe(200)
    const title = '站長的頁面 ' + Date.now()
    const created = await send(o, 'post', '/api/panel/contents', { kind: 'page', title })
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    // 另一個瀏覽器（新的 cookie）用站長登入，看得到同一份資料
    const o2 = await visitor(); expect((await ownerLogin(o2)).status).toBe(200)
    const list = (await o2.agent.get('/api/panel/contents').query({ kind: 'page', q: title })).body.items as { title: string }[]
    expect(list.map((x) => x.title)).toContain(title)
    // 訪客用示範帳號登入：自己那份示範資料裡沒有
    const v = await visitor()
    expect((await send(v, 'post', '/api/auth/login', { site: 'main', account: 'super', password: DEMO_PASSWORD })).status).toBe(200)
    const vlist = (await v.agent.get('/api/panel/contents').query({ kind: 'page', q: title })).body.items as { title: string }[]
    expect(vlist.map((x) => x.title)).not.toContain(title)
  })

  it('正式資料不能重設；站長密碼只能在主機設定修改；登出後瀏覽器回到示範資料', async () => {
    const o = await visitor(); expect((await ownerLogin(o)).status).toBe(200)
    expect((await send(o, 'post', '/api/sandbox/reset')).status).toBe(403)
    const pw = await send(o, 'put', '/api/auth/password', { current: PW, next: 'Another-Strong-Pass-99!', confirm: 'Another-Strong-Pass-99!' })
    expect(pw.status).toBe(400)
    const out = await send(o, 'post', '/api/auth/logout')
    expect(out.status).toBe(200)
    expect(cookieOf(out, 'zz_sbx')).toMatch(/expires=Thu, 01 Jan 1970|Max-Age=0|expires=.*1970/i)
    const after = await o.agent.get('/api/session')
    expect(after.body.mode).toBe('demo')
    expect(after.body.me).toBeNull()
  })

  it('在正式資料的瀏覽器改用示範帳號登入：換成一份新的示範資料，不會動到正式資料', async () => {
    const o = await visitor(); expect((await ownerLogin(o)).status).toBe(200)
    // 不登出，直接用示範帳號（不勾站長登入）
    const r = await send(o, 'post', '/api/auth/login', { site: 'main', account: 'super', password: DEMO_PASSWORD })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const s = (await o.agent.get('/api/session')).body
    expect(s.mode).toBe('demo')
    expect(s.me.account).toBe('super')
  })
})

// 築站 ZHUZHAN CMS：用 Playwright 開網站（前台不登入、後台用示範的最高管理者登入）逐頁擷取，轉成 Figma 外掛用的節點樹
// 用法：APP=http://127.0.0.1:5173 DEVS=p,t,d ROLES=guest,admin node grab.js [id,id]
// 輸出 out/<id>[@t|@d].json ＋ 同名 png（比對用）
const { chromium } = require('playwright')
const fs = require('fs'), path = require('path')
const STATES = require('./states.js')
const fontRoute = require('./fontroute.js')
const route = STATES.route
const ALL = new Set(STATES.map((s) => s.id))
const APP = process.env.APP || 'http://127.0.0.1:5173'
const LIB = fs.readFileSync(path.join(__dirname, 'extract-lib.js'), 'utf8')
// 字型照網站原本的設定（Figma 端用同名 Google 字型重建）；只關掉動畫與游標
const CALM = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}.zz-skip{display:none!important}.gjs-cv-canvas__tools,.gjs-tools,.gjs-badge,.gjs-toolbar,.gjs-resizer-c,.gjs-offset-v,.gjs-offset-fixed-v{display:none!important}'
const DEV = {
  p: { w: 390, h: 844, suffix: '', label: '手機' },
  t: { w: 834, h: 1112, suffix: '@t', label: '平板' },
  d: { w: 1440, h: 900, suffix: '@d', label: '桌機' },
}
const only = process.argv[2] ? process.argv[2].split(',') : null
const devs = (process.env.DEVS || 'p,t,d').split(',')
const roles = (process.env.ROLES || 'guest,admin').split(',')
const NEED = new Set()
const ARROW = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>'

async function session(b, role, dv) {
  const D = DEV[dv]
  const ctx = await b.newContext({ viewport: { width: D.w, height: D.h }, reducedMotion: 'reduce', colorScheme: 'light', locale: 'zh-TW' })
  await fontRoute(ctx)
  const p = await ctx.newPage()
  p.on('pageerror', (e) => console.error('  pageerror', e.message.slice(0, 120)))
  // AI 助手：作品集畫面不連到真的 AI 服務，回傳固定的示範結果（ai-demo.json，內容與正式站實測的產生結果同類型）
  const AI_DEMO = fs.readFileSync(path.join(__dirname, 'ai-demo.json'), 'utf8')
  await p.route('**/api/panel/ai/assist', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ status: 200, contentType: 'application/json', body: AI_DEMO }) })
  await p.route('**/api/panel/ai/jobs/*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'running', ahead: 0, running: 1, chars: 1820, model: 'gemini-3.5-flash-lite' }) }))
  if (role === 'admin') {
    await p.goto(APP + '/panel/login', { waitUntil: 'domcontentloaded' })
    await p.getByText('陳淑芬・最高管理者').click({ timeout: 30000 })
    await p.waitForURL(/\/panel$/, { timeout: 30000 })
    await p.waitForTimeout(800)
  } else {
    await p.goto(APP + '/', { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(1500)
  }
  return { ctx, p }
}

async function settle(p) {
  await p.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
  await p.waitForFunction(() => !document.querySelector('.skeleton, .spinner, .wake'), null, { timeout: 10000 }).catch(() => {})
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(600)
}

async function load(p, st, D) {
  await p.setViewportSize({ width: D.w, height: D.h })
  if (st.from) {
    await p.goto(APP + st.from, { waitUntil: 'domcontentloaded' }); await settle(p)
    await p.waitForSelector(st.click, { timeout: 10000 })
    await p.click(st.click)
  } else await p.goto(APP + st.path, { waitUntil: 'domcontentloaded' })
  await settle(p)
  // 互動步驟（例如在 AI 助手輸入需求並送出）：做完再擷取
  for (const a of st.act || []) {
    if (a.fill) await p.fill(a.fill[0], a.fill[1])
    if (a.press) await p.press(a.press[0], a.press[1])
    if (a.click) await p.click(a.click)
    if (a.wait) await p.waitForTimeout(a.wait)
  }
  if (st.act) await settle(p)
  await p.addStyleTag({ content: CALM })
  for (const fr of p.frames()) if (fr !== p.mainFrame()) await fr.addStyleTag({ content: CALM }).catch(() => {})
  await p.evaluate(() => window.scrollTo(0, 0))
  await p.waitForTimeout(250)
}


// ::before／::after（徽章的小圓點、輪播箭頭、區塊編號、裝飾線）在 DOM 裡沒有節點：換成真的元素，Figma 才畫得出來
async function materialize(frame) {
  await frame.evaluate(() => {
    if (window.__pz) return; window.__pz = 1
    const counters = {}
    const bump = (spec, reset) => {
      if (!spec || spec === 'none') return
      const parts = spec.trim().split(/\s+/)
      for (let i = 0; i < parts.length; i++) {
        const name = parts[i], num = /^-?\d+$/.test(parts[i + 1] || '') ? +parts[++i] : (reset ? 0 : 1)
        counters[name] = reset ? num : (counters[name] || 0) + num
      }
    }
    const fmt = (n, style) => style === 'decimal-leading-zero' ? String(n).padStart(2, '0') : style === 'upper-roman' || style === 'lower-roman' ? String(n) : String(n)
    const text = (content) => {
      let out = '', ok = false
      const re = /"((?:[^"\\]|\\.)*)"|counter\(\s*([\w-]+)\s*(?:,\s*([\w-]+))?\s*\)/g
      let m
      while ((m = re.exec(content))) { ok = true; out += m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : fmt(counters[m[2]] || 0, m[3] || 'decimal') }
      return ok ? out : null
    }
    const PROPS = ['display', 'position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
      'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
      'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'opacity', 'color',
      'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'white-space', 'z-index', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-self', 'order', 'box-shadow', '-webkit-text-stroke-width', '-webkit-text-stroke-color', 'text-transform', 'vertical-align']
    const made = []
    const els = [...document.querySelectorAll('body *')]
    for (const el of els) {
      const cs0 = getComputedStyle(el)
      bump(cs0.counterReset, true); bump(cs0.counterIncrement, false)
      if (/^(svg|path|g|circle|rect|line|polyline|polygon|use|img|input|select|textarea|iframe|br)$/i.test(el.tagName)) continue
      for (const ps of ['::before', '::after']) {
        const cs = getComputedStyle(el, ps)
        if (!cs.content || cs.content === 'none' || cs.content === 'normal' || cs.display === 'none' || cs.visibility === 'hidden') continue
        bump(cs.counterReset, true); bump(cs.counterIncrement, false)
        const str = text(cs.content); if (str === null) continue
        const w = parseFloat(cs.width) || 0, h = parseFloat(cs.height) || 0
        const boxy = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(cs['border' + k + 'Width']) > 0) || cs.boxShadow !== 'none'
        if (!str.trim() && !boxy) continue
        const sp = document.createElement('span'); sp.dataset.fname = ps === '::before' ? '裝飾（前）' : '裝飾（後）'
        if (cs.transform && cs.transform !== 'none' && !str.trim()) {
          // 旋轉過的線條（箭頭）：畫成 SVG
          const bt = parseFloat(cs.borderTopWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0, bb = parseFloat(cs.borderBottomWidth) || 0, bl = parseFloat(cs.borderLeftWidth) || 0
          const bbx = cs.boxSizing === 'border-box', W = bbx ? w : w + bl + br, H = bbx ? h : h + bt + bb
          const col = (k) => cs['border' + k + 'Color']
          let body = ''
          if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') body += `<rect x="0" y="0" width="${W}" height="${H}" fill="${cs.backgroundColor}"/>`
          if (bt) body += `<rect x="0" y="0" width="${W}" height="${bt}" fill="${col('Top')}"/>`
          if (bb) body += `<rect x="0" y="${H - bb}" width="${W}" height="${bb}" fill="${col('Bottom')}"/>`
          if (bl) body += `<rect x="0" y="0" width="${bl}" height="${H}" fill="${col('Left')}"/>`
          if (br) body += `<rect x="${W - br}" y="0" width="${br}" height="${H}" fill="${col('Right')}"/>`
          const ns = 'http://www.w3.org/2000/svg'
          const svg = document.createElementNS(ns, 'svg')
          // 旋轉後的實際範圍：SVG 的大小就是畫出來的範圍，Figma 匯入後不會被縮小
          const mm = (cs.transform.match(/matrix\(([^)]+)\)/) || [0, '1,0,0,1,0,0'])[1].split(',').map(Number)
          const pt = (x, y) => [mm[0] * (x - W / 2) + mm[2] * (y - H / 2) + mm[4] + W / 2, mm[1] * (x - W / 2) + mm[3] * (y - H / 2) + mm[5] + H / 2]
          const cs4 = [pt(0, 0), pt(W, 0), pt(0, H), pt(W, H)]
          const bx = Math.min(...cs4.map((q) => q[0])), by = Math.min(...cs4.map((q) => q[1])), bw = Math.max(...cs4.map((q) => q[0])) - bx, bh = Math.max(...cs4.map((q) => q[1])) - by
          svg.setAttribute('width', bw); svg.setAttribute('height', bh); svg.setAttribute('viewBox', `${bx} ${by} ${bw} ${bh}`)
          svg.innerHTML = `<g transform="translate(${W / 2} ${H / 2}) matrix(${mm.join(' ')}) translate(${-W / 2} ${-H / 2})">${body}</g>`
          sp.appendChild(svg)
          for (const k of ['display', 'position', 'top', 'right', 'bottom', 'left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'z-index', 'align-self', 'flex-shrink', 'opacity']) sp.style.setProperty(k, cs.getPropertyValue(k))
          if (sp.style.display === 'inline') sp.style.display = 'inline-block'
          sp.style.width = W + 'px'; sp.style.height = H + 'px'; sp.style.lineHeight = '0'
          if (sp.style.position === 'static' || !sp.style.position) sp.style.position = 'relative'
          svg.style.cssText = `display:block;position:absolute;left:${bx}px;top:${by}px;overflow:visible`
        } else {
          for (const k of PROPS) sp.style.setProperty(k, cs.getPropertyValue(k))
          sp.style.boxSizing = cs.boxSizing
          if (cs.transform && cs.transform !== 'none') sp.style.transform = cs.transform
          sp.textContent = str
        }
        made.push([el, ps, sp])
      }
    }
    // 清單項目符號（•、1.）：::marker 讀不到，換成真的文字
    for (const li of document.querySelectorAll('li')) {
      const cs = getComputedStyle(li)
      if (cs.display !== 'list-item' || cs.listStyleType === 'none' || cs.listStyleImage !== 'none') continue
      const t = cs.listStyleType
      const idx = [...li.parentElement.children].filter((x) => x.tagName === 'LI').indexOf(li) + (parseInt(li.parentElement.getAttribute('start') || '1', 10))
      const mk = t === 'disc' ? '•' : t === 'circle' ? '◦' : t === 'square' ? '▪' : t === 'decimal' ? idx + '.' : t === 'decimal-leading-zero' ? String(idx).padStart(2, '0') + '.' : '•'
      const sp = document.createElement('span'); sp.dataset.fname = '項目符號'; sp.textContent = mk
      const mc = getComputedStyle(li, '::marker').color || cs.color
      if (cs.listStylePosition === 'inside') sp.style.cssText = `margin-right:.4em;white-space:nowrap;color:${mc}`
      else { sp.style.cssText = `position:absolute;right:100%;top:0;padding-right:.5em;white-space:nowrap;color:${mc}`; if (cs.position === 'static') li.style.position = 'relative' }
      li.style.listStyleType = 'none'
      li.insertBefore(sp, li.firstChild)
    }
    for (const [el, ps, sp] of made) { if (ps === '::before') el.insertBefore(sp, el.firstChild); else el.appendChild(sp); el.setAttribute(ps === '::before' ? 'data-pzb' : 'data-pza', '') }
    const st = document.createElement('style'); st.textContent = '[data-pzb]::before{content:none!important;display:none!important}[data-pza]::after{content:none!important;display:none!important}'; document.head.appendChild(st)
  })
}

// 圖片／canvas → data URI（2 倍解析度），依 object-fit: cover 裁切；主頁面與預覽框（iframe）裡都要做
async function inlineImages(frame) {
  await frame.evaluate(async () => {
    document.querySelectorAll('picture source').forEach((x) => x.remove())
    // 多行截斷（line-clamp）在 Figma 沒有對應：把文字裁到放得下並加上「…」
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el)
      const lc = cs.webkitLineClamp || cs.lineClamp
      if (!lc || lc === 'none' || el.children.length) continue
      if (el.scrollHeight <= el.clientHeight + 1) continue
      const full = el.textContent; let lo = 0, hi = full.length
      while (lo < hi) { const m = (lo + hi + 1) >> 1; el.textContent = full.slice(0, m) + '…'; if (el.scrollHeight <= el.clientHeight + 1) lo = m; else hi = m - 1 }
      el.textContent = full.slice(0, lo).trimEnd() + '…'
    }
    // 原圖（JPEG／PNG）直接用原始檔案：Figma 的「填滿／符合」就是 object-fit 的 cover／contain，同一張圖在各頁、各尺寸共用一份
    const ORIG = (window.__orig ||= {})
    const original = async (url) => {
      if (url in ORIG) return ORIG[url]
      let out = null
      try {
        const res = await fetch(url); const type = res.headers.get('content-type') || ''
        if (res.ok && /image\/(jpeg|png|gif)/.test(type)) {
          const blob = await res.blob()
          if (blob.size < 3e6) out = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(blob) })
        }
      } catch (e) {}
      ORIG[url] = out
      return out
    }
    const centered = (pos) => !pos || /^(50% 50%|center( center)?)$/.test(pos.trim())
    for (const img of document.querySelectorAll('img')) {
      try {
        if (!img.complete || !img.naturalWidth) await new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 4000) })
        const r = img.getBoundingClientRect(); if (!r.width || !img.naturalWidth) continue
        {
          const cs = getComputedStyle(img), fit = cs.objectFit
          const sameAspect = Math.abs(img.naturalWidth / img.naturalHeight - r.width / r.height) < 0.02
          const src = img.currentSrc || img.src
          if (!src.startsWith('data:') && ((fit === 'cover' && centered(cs.objectPosition)) || fit === 'contain' || sameAspect)) {
            const uri = await original(src)
            if (uri) { img.removeAttribute('srcset'); img.src = uri; img.style.objectFit = fit === 'contain' ? 'contain' : 'cover'; await new Promise((res) => (img.complete ? res() : (img.onload = res))); continue }
          }
        }
        const scale = Math.min(2, 2400 / r.width)
        const c = document.createElement('canvas'); c.width = Math.round(r.width * scale); c.height = Math.round(r.height * scale)
        const g = c.getContext('2d')
        const nw = img.naturalWidth, nh = img.naturalHeight
        const fit = getComputedStyle(img).objectFit
        if ((fit === 'cover' || fit === 'contain') && nw && nh) {
          const k = fit === 'cover' ? Math.max(c.width / nw, c.height / nh) : Math.min(c.width / nw, c.height / nh)
          if (fit === 'cover') {
            const sw = c.width / k, sh = c.height / k
            const pos = (getComputedStyle(img).objectPosition || '50% 50%').split(' ').map((v) => parseFloat(v) / 100)
            g.drawImage(img, (nw - sw) * (isNaN(pos[0]) ? 0.5 : pos[0]), (nh - sh) * (isNaN(pos[1]) ? 0.5 : pos[1]), sw, sh, 0, 0, c.width, c.height)
          } else { const dw = nw * k, dh = nh * k; g.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh) }
        } else g.drawImage(img, 0, 0, c.width, c.height)
        const big = c.width * c.height > 400000
        img.removeAttribute('srcset'); img.src = c.toDataURL(big ? 'image/jpeg' : 'image/png', 0.86); img.style.objectFit = 'fill'
        await new Promise((res) => (img.complete ? res() : (img.onload = res)))
      } catch (e) {}
    }
    // 放射／圓錐漸層（點點花紋、光暈）：Figma 沒有對應，畫成圖片；小尺寸重複的花紋只畫一格，Figma 用「並排」填滿
    const raster = async (bg, w, h, scale) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}"><foreignObject width="${w}" height="${h}" transform="scale(${scale})"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;background:${bg.replace(/"/g, "'")}"></div></foreignObject></svg>`
      const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await new Promise((r) => { im.onload = r; im.onerror = r; setTimeout(r, 3000) })
      const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale)
      try { c.getContext('2d').drawImage(im, 0, 0); return c.toDataURL('image/png') } catch (e) { return null }
    }
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); const bi = cs.backgroundImage
      if (!bi || !/(radial|conic)-gradient/.test(bi) || el.dataset.bgdone) continue
      const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue
      const sz = cs.backgroundSize.split(' ').map((v) => parseFloat(v))
      if (sz.length === 2 && sz[0] > 0 && sz[1] > 0 && sz[0] <= 200 && sz[1] <= 200 && cs.backgroundRepeat.startsWith('repeat')) {
        const uri = await raster(`${bi} 0 0/${sz[0]}px ${sz[1]}px`, sz[0], sz[1], 4)
        if (uri) { el.dataset.tile = JSON.stringify({ src: uri, w: sz[0], h: sz[1], s: 4 }); el.style.backgroundImage = 'none'; el.dataset.bgdone = '1' }
        continue
      }
      const uri = await raster(`${bi}`.replace(/;/g, ''), r.width, r.height, Math.min(2, 2400 / r.width))
      if (!uri) continue
      const img = document.createElement('img'); img.src = uri; img.alt = ''; img.dataset.fname = '漸層背景'
      img.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill;z-index:-2;pointer-events:none;border-radius:inherit'
      if (cs.position === 'static') el.style.position = 'relative'
      el.style.isolation = 'isolate'; el.style.backgroundImage = 'none'; el.dataset.bgdone = '1'
      el.insertBefore(img, el.firstChild)
      await new Promise((res) => (img.complete ? res() : (img.onload = res)))
    }
    // CSS 背景圖（url）：換成一張真的圖片放在最底層
    for (const el of document.querySelectorAll('body *')) {
      const bi = getComputedStyle(el).backgroundImage
      if (!bi || bi.indexOf('url(') < 0 || el.dataset.bgdone || el.matches('input, select, textarea')) continue
      const m = bi.match(/url\(["']?([^"')]+)["']?\)/); if (!m) continue
      const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue
      const im = new Image(); im.crossOrigin = 'anonymous'; im.src = m[1]
      await new Promise((res) => { im.onload = res; im.onerror = res; setTimeout(res, 4000) })
      if (!im.naturalWidth) continue
      const cs = getComputedStyle(el)
      if ((cs.backgroundSize === 'cover' || cs.backgroundSize === 'contain') && centered(cs.backgroundPosition) && cs.backgroundRepeat !== 'repeat') {
        const uri = await original(im.src)
        if (uri) {
          const img = document.createElement('img'); img.src = uri; img.alt = ''; img.dataset.fname = '背景圖'
          img.style.cssText = `position:absolute;left:0;top:0;width:100%;height:100%;object-fit:${cs.backgroundSize};z-index:-2;pointer-events:none;border-radius:inherit`
          if (cs.position === 'static') el.style.position = 'relative'
          el.style.isolation = 'isolate'; el.style.backgroundImage = 'none'; el.dataset.bgdone = '1'
          el.insertBefore(img, el.firstChild)
          await new Promise((res) => (img.complete ? res() : (img.onload = res)))
          continue
        }
      }
      // 一般背景圖（小圖示、花紋、不置中的圖）：照 background-size／position／repeat 畫在透明底上
      const c = document.createElement('canvas'); const sc = Math.min(2, 2400 / r.width); c.width = Math.round(r.width * sc); c.height = Math.round(r.height * sc)
      const g = c.getContext('2d'); const nw = im.naturalWidth, nh = im.naturalHeight
      const W = r.width, H = r.height
      const sz = (cs.backgroundSize || 'auto').split(' ')
      let dw, dh
      if (sz[0] === 'cover' || sz[0] === 'contain') { const k = sz[0] === 'cover' ? Math.max(W / nw, H / nh) : Math.min(W / nw, H / nh); dw = nw * k; dh = nh * k }
      else {
        const one = (v, full) => (v === 'auto' || v === undefined ? null : /%$/.test(v) ? parseFloat(v) / 100 * full : parseFloat(v))
        dw = one(sz[0], W); dh = one(sz[1], H)
        if (dw == null && dh == null) { dw = nw; dh = nh } else if (dw == null) dw = nw * dh / nh; else if (dh == null) dh = nh * dw / nw
      }
      const ps = (cs.backgroundPosition || '0% 0%').split(' ')
      const at = (v, free) => (/%$/.test(v) ? parseFloat(v) / 100 * free : parseFloat(v) || 0)
      const x0 = at(ps[0] || '0%', W - dw), y0 = at(ps[1] || '50%', H - dh)
      const rep = cs.backgroundRepeat || 'repeat'
      const rx = /^(repeat|repeat-x|round|space)/.test(rep), ry = /^(repeat|repeat-y|round|space)( |$)/.test(rep) || rep === 'repeat'
      try {
        g.scale(sc, sc)
        const xs = rx ? (() => { const a = []; for (let x = x0 - Math.ceil(x0 / dw) * dw; x < W; x += dw) a.push(x); return a })() : [x0]
        const ys = ry ? (() => { const a = []; for (let y = y0 - Math.ceil(y0 / dh) * dh; y < H; y += dh) a.push(y); return a })() : [y0]
        for (const x of xs) for (const y of ys) g.drawImage(im, x, y, dw, dh)
      } catch (e) { continue }
      let url; try { url = c.toDataURL(sz[0] === 'cover' ? 'image/jpeg' : 'image/png', 0.86) } catch (e) { continue }
      const img = document.createElement('img'); img.src = url; img.alt = ''; img.dataset.fname = '背景圖'
      img.style.cssText = `position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill;z-index:-2;pointer-events:none;border-radius:inherit`
      if (cs.position === 'static') el.style.position = 'relative'
      el.style.isolation = 'isolate'
      el.style.backgroundImage = 'none'; el.dataset.bgdone = '1'
      el.insertBefore(img, el.firstChild)
      await new Promise((res) => (img.complete ? res() : (img.onload = res)))
    }
    for (const cv of document.querySelectorAll('canvas')) {
      try {
        const r = cv.getBoundingClientRect(); if (!r.width) continue
        const img = document.createElement('img'); img.src = cv.toDataURL('image/png')
        img.style.position = getComputedStyle(cv).position; img.style.width = r.width + 'px'; img.style.height = r.height + 'px'
        img.className = cv.className; img.dataset.fname = '圖表'
        cv.replaceWith(img)
        await new Promise((res) => (img.complete ? res() : (img.onload = res)))
      } catch (e) {}
    }
    document.body.normalize()
  })
}

// 預覽框（iframe）：把框裡的網頁也轉成圖層，放回原本的位置（裁切在框內）
async function grabFrames(p) {
  const out = {}
  const els = await p.$$('iframe')
  let i = 0
  for (const el of els) {
    const box = await el.boundingBox(); if (!box || box.width < 10) continue
    // 外部內容（Google 地圖等）：這裡連不到，改用從線上網站截下來的圖（ext/），沒有圖就記下尺寸待補
    const src = await el.getAttribute('src')
    if (src && /^https?:/.test(src) && new URL(src).origin !== new URL(APP).origin) {
      const q = new URL(src).searchParams.get('q') || 'ext'
      const key = 'map-' + q.replace(/\s+/g, '_') + '-' + Math.round(box.width) + 'x' + Math.round(box.height)
      const file = path.join(__dirname, 'ext', key + '.png')
      const uri = fs.existsSync(file) ? 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') : null
      if (!uri) NEED.add(key)
      await el.evaluate((node, [uri, title]) => {
        const r = node.getBoundingClientRect(), cs = getComputedStyle(node)
        const d = document.createElement('div'); d.dataset.fname = '地圖 · ' + (title || '')
        d.style.cssText = `position:relative;display:block;width:${r.width}px;height:${r.height}px;overflow:hidden;border-radius:${cs.borderRadius};background:#e5e3df`
        if (uri) { const im = document.createElement('img'); im.src = uri; im.alt = ''; im.dataset.fname = 'Google 地圖'; im.style.cssText = 'display:block;width:100%;height:100%;object-fit:fill'; d.appendChild(im) }
        node.replaceWith(d)
      }, [uri, await el.getAttribute('title')])
      continue
    }
    const fr = await el.contentFrame(); if (!fr) continue
    await materialize(fr).catch(() => {}); await inlineImages(fr)
    await fr.addScriptTag({ content: LIB })
    const tree = await fr.evaluate(() => window.__X.grab(document.body))
    const key = '__iframe' + (i++)
    await el.evaluate((node, key) => {
      const r = node.getBoundingClientRect(), cs = getComputedStyle(node)
      const d = document.createElement('div'); d.dataset.fname = key
      d.style.cssText = `display:${cs.display === 'inline' ? 'inline-block' : cs.display};width:${r.width}px;height:${r.height}px;overflow:hidden;margin:${cs.margin};border:${cs.border};border-radius:${cs.borderRadius};background:${cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? '#fff' : cs.backgroundColor};box-sizing:border-box`
      node.replaceWith(d)
    }, key)
    out[key] = tree
  }
  return out
}
function attachFrames(n, frames) {
  if (frames[n.n]) { const t = frames[n.n]; t.x = 0; t.y = 0; t.n = '預覽內容'; n.c = [t]; n.clip = 1; n.n = '預覽框'; return }
  for (const k of n.c || []) attachFrames(k, frames)
}

;(async () => {
  const b = await chromium.launch({ args: ['--lang=zh-TW'], env: { ...process.env, LANG: 'zh_TW.UTF-8', LANGUAGE: 'zh_TW' } })
  for (const role of roles) for (const dv of devs) {
    const list = STATES.filter((s) => s.role === role && (!only || only.includes(s.id)) && (!s.devs || s.devs.includes(dv)))
    if (!list.length) continue
    const D = DEV[dv]
    const { ctx, p } = await session(b, role, dv)
    for (const st of list) {
      const id = st.id + D.suffix
      try { await load(p, st, D) } catch (e) { console.log(id.padEnd(22), '✗ 載入失敗', e.message.split('\n')[0]); continue }
      const fixed = !!st.fixed
      const T0 = Date.now(); const dbg = (m) => process.env.DEBUG && console.log('   ', m, Date.now() - T0)
      dbg('loaded')
      // 熱區：會換畫面的連結與按鈕（網址交給 Node 端換成畫面 id）
      const hrefs = await p.evaluate(() => {
        const out = []
        document.querySelectorAll('#root a[href]').forEach((el, k) => { const h = el.getAttribute('href'); if (h && h.startsWith('/')) { el.dataset.hk = String(k); out.push([String(k), h]) } })
        return out
      })
      const hk = {}
      for (const [k, h] of hrefs) { const to = route(h); if (to && ALL.has(to)) hk[k] = to }
      const links = await p.evaluate(([sid, hk]) => {
        let i = 0; const out = []
        const base = sid.replace(/@[td]$/, '')
        const mark = (el, to, kind) => { if (!el || !to || el.dataset.hot) return; const h = sid + '#' + (i++); el.dataset.hot = h; out.push(to === base ? { hot: h, self: true, kind } : { hot: h, to, kind }) }
        document.querySelectorAll('#root a[data-hk]').forEach((el) => {
          const to = hk[el.dataset.hk]; if (!to) return
          mark(el, to, el.closest('header nav, nav, .side, .side-nav, .tabs, .seg') ? 'tab' : 'fwd')
        })
        // 後台登入：按示範帳號進儀表板
        if (base === 'login') document.querySelectorAll('.demo-acc, form button[type=submit], .login-demo button').forEach((el) => mark(el, 'pDash', 'fwd'))
        // AI 助手：儀表板 →「用 AI 開始」→ 產生結果；編輯器的 AI 按鈕、範例需求 → 產生結果；收合 → 回編輯器
        const btn = (sel, to) => document.querySelectorAll(sel).forEach((el) => mark(el, to, 'fwd'))
        if (base === 'pDash') btn('.quick-ai', 'pAiStart')
        if (base === 'pAiStart') btn('.ed-ai-start-eg button, .ed-ai-start-go, .ed-ai-eg button', 'pEditorAi')
        if (base === 'pEditor') btn('.ed-ai-btn, .ed-ai-eg button', 'pEditorAi')
        if (base === 'pEditorAi') btn('.ed-ai-x, .ed-ai-btn', 'pEditor')
        return out
      }, [id, hk])
      // 回到頂端按鈕：捲動後才會出現；先捲一下把它複製下來，放回內容結尾右下方
      let toTop = null
      if (!fixed && role === 'guest') {
        await p.evaluate(() => window.scrollTo(0, 900)); await p.waitForTimeout(500)
        toTop = await p.evaluate(() => { const t = document.querySelector('.zz-totop'); return t ? t.outerHTML : null })
        await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(300)
      }
      dbg('links'); await materialize(p.mainFrame()); await inlineImages(p.mainFrame()); dbg('images')
      const frames = await grabFrames(p); dbg('frames')
      // 整頁擷取：把視窗拉到整頁高度（量到高度不再變為止）；全螢幕工具維持一個螢幕高
      if (!fixed) {
        let H = await p.evaluate(() => Math.ceil(document.documentElement.scrollHeight))
        for (let k = 0; k < 4; k++) {
          await p.setViewportSize({ width: D.w, height: Math.max(D.h, H) })
          await p.waitForTimeout(400)
          const H2 = await p.evaluate(() => Math.ceil(document.documentElement.scrollHeight))
          if (Math.abs(H2 - Math.max(D.h, H)) <= 1) break
          H = H2
        }
      } else await p.addStyleTag({ content: `#root{height:${D.h}px;overflow:hidden}` })
      await p.evaluate(() => { document.querySelectorAll('.toast-wrap, .toasts, .toast, .zz-totop').forEach((e) => e.remove()) })
      if (toTop) await p.evaluate(([html, arrow]) => {
        const root = document.querySelector('#root'), ft = document.querySelector('.zz-site > footer')
        if (!ft) return
        const box = document.createElement('div'); box.innerHTML = html; const b = box.firstElementChild
        const t = document.createElement('template'); t.innerHTML = arrow.trim(); b.appendChild(t.content.firstElementChild)
        const st = document.createElement('style'); st.textContent = '.zz-totop::before{display:none!important}'; document.head.appendChild(st)
        b.dataset.fname = '回到頂端'
        b.style.cssText = `position:absolute;right:20px;top:${Math.round(ft.getBoundingClientRect().bottom + scrollY - 46 - 20)}px`
        root.style.position = 'relative'; root.appendChild(b)
      }, [toTop, ARROW])
      await p.addScriptTag({ content: LIB })
      const root = await p.evaluate(() => window.__X.grab(document.querySelector('#root')))
      // 畫面底色：#root 沒有底色時用 body／html 的背景色（後台的暖灰底），Figma 畫面框才不會是白的
      if (!root.bg) root.bg = await p.evaluate(() => { for (const el of [document.querySelector('#root'), document.body, document.documentElement]) { const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/); if (!m) continue; const v = m[1].split(',').map(Number); const a = v.length > 3 ? v[3] : 1; if (a > 0) return [v[0] / 255, v[1] / 255, v[2] / 255, a] } return null })
      attachFrames(root, frames)
      root.n = '畫面'
      await p.screenshot({ path: path.join(__dirname, 'out', id + '.png'), fullPage: !fixed })
      fs.writeFileSync(path.join(__dirname, 'out', id + '.json'), JSON.stringify({ id, base: st.id, dev: dv, name: st.name + '（' + D.label + '版）', group: st.group, root, links, widgets: [] }))
      const kb = (fs.statSync(path.join(__dirname, 'out', id + '.json')).size / 1024).toFixed(0)
      console.log(id.padEnd(22), String(Math.round(root.h)).padStart(5) + 'px', 'links', String(links.length).padStart(3), 'iframes', Object.keys(frames).length, kb + 'KB')
    }
    await ctx.close()
  }
  await b.close()
  if (NEED.size) { fs.writeFileSync(path.join(__dirname, 'ext', 'need.json'), JSON.stringify([...NEED], null, 1)); console.log('待補外部內容截圖', [...NEED].join(' ')) }
})()

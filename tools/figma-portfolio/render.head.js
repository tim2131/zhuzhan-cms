/* 築站 ZHUZHAN CMS 作品集整備 — 從網站擷取的畫面重建成 Figma 圖層與原型連線（桌機、平板、手機各一頁） */
const BATCH = /*BATCH*/{}
const PAGE_NAME = '作品集版'
figma.showUI(__html__, { width: 380, height: 460 })
const out = []
const say = s => { out.push(s); figma.ui.postMessage({ type: 'log', text: out.join('\n') }) }
const FONT = {}
const WARN = new Set()
// 字型：網站用到哪些字型家族、粗細就載入哪些；Figma 沒有的粗細改用最接近的，整個家族都沒有才退回 Noto Sans TC
const STYLE_TRY = { r: ['Regular'], m: ['Medium', 'Regular'], b: ['Bold', 'SemiBold', 'Medium', 'Regular'], x: ['Black', 'ExtraBold', 'Bold'] }
const fk = f => (f.ff || 'Noto Sans TC') + '|' + (f.w || 'r')
const fontOf = f => FONT[fk(f)] || FONT[(f.w || 'r')] || FONT.r
async function tryLoad(family, w) {
  for (const st of STYLE_TRY[w] || ['Regular']) {
    try { const fn = { family, style: st }; await figma.loadFontAsync(fn); return fn } catch (e) {}
  }
  return null
}
async function loadFonts() {
  for (const w of ['r', 'm', 'b', 'x']) FONT[w] = await tryLoad('Noto Sans TC', w)
  // 符號（✿ ✽ ★ → 等）Noto Sans TC 沒有的字形：改用 Noto Sans Symbols 2／Noto Sans Symbols，跟瀏覽器的備用字型一樣
  FONT.sym = await tryLoad('Noto Sans Symbols 2', 'r') || await tryLoad('Noto Sans Symbols', 'r')
  const need = new Set()
  const walk = n => { for (const s of n.g || []) need.add(fk(s.f)); if (n.f) need.add(fk(n.f)); (n.c || []).forEach(walk) }
  for (const st of BATCH.states || []) walk(st.root)
  for (const k of need) {
    if (FONT[k]) continue
    const [family, w] = k.split('|')
    const fn = await tryLoad(family, w)
    if (fn) FONT[k] = fn
    else { FONT[k] = FONT[w] || FONT.r; WARN.add('Figma 找不到字型 ' + family + '，改用 Noto Sans TC') }
  }
}
const C = c => ({ r: c[0], g: c[1], b: c[2] })
const paint = c => ({ type: 'SOLID', color: C(c), opacity: c[3] === undefined ? 1 : c[3] })

function gradient(gr) {
  // CSS 角度：0deg 向上、90deg 向右、180deg 向下
  const th = gr.a * Math.PI / 180
  const dx = Math.sin(th), dy = -Math.cos(th)
  const t = [[dx, dy, 0.5 - 0.5 * dx - 0.5 * dy], [-dy, dx, 0.5 + 0.5 * dy - 0.5 * dx]]
  return { type: 'GRADIENT_LINEAR', gradientTransform: t, gradientStops: gr.s.map(s => ({ position: Math.min(1, Math.max(0, s.p)), color: { r: s.c[0], g: s.c[1], b: s.c[2], a: s.c[3] } })) }
}

const IMAGES = {}
let LOGO = null; function logoLockup() { const f = figma.createFrame(); f.fills = []; return f }
/* CSS repeating-linear-gradient → 斜紋 SVG（Figma 沒有重複漸層） */
function stripes(rg, w, h) {
  const th = rg.a * Math.PI / 180
  const dx = Math.sin(th), dy = -Math.cos(th)
  const ex = -dy, ey = dx
  const len = Math.abs(w * dx) + Math.abs(h * dy)       // 漸層線長度
  const cx = w / 2, cy = h / 2
  const L = Math.hypot(w, h)
  const sx = cx - dx * len / 2, sy = cy - dy * len / 2  // 漸層起點
  let polys = ''
  for (let base = 0; base < len + rg.p; base += rg.p) {
    for (const st of rg.s) {
      const a = base + st.a, b = base + st.b
      const p = [[a, -L], [a, L], [b, L], [b, -L]].map(([t, u]) => (sx + dx * t + ex * u).toFixed(2) + ',' + (sy + dy * t + ey * u).toFixed(2)).join(' ')
      const c = st.c
      polys += '<polygon points="' + p + '" fill="rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')" fill-opacity="' + (c[3] === undefined ? 1 : c[3]) + '"/>'
    }
  }
  const v = figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + polys + '</svg>')
  v.name = '斜紋'
  v.clipsContent = true
  return v
}

function setStrokes(f, n) {
  if (!n.bw) return
  f.strokes = [paint(n.bc)]
  f.strokeAlign = 'INSIDE'
  const [t, r, b, l] = n.bw
  if (t === r && r === b && b === l) f.strokeWeight = t
  else { f.strokeTopWeight = t; f.strokeRightWeight = r; f.strokeBottomWeight = b; f.strokeLeftWeight = l }
  if (n.bd) f.dashPattern = [5, 4]
  // 框線不能佔排版空間（CSS 的 border 已經算在 DOM 量到的內距裡）
  try { f.strokesIncludedInLayout = false } catch (e) {}
}
function setRadius(f, n) {
  if (!n.r) return
  const [a, b, c, d] = n.r
  if (a === b && b === c && c === d) f.cornerRadius = a
  else { f.topLeftRadius = a; f.topRightRadius = b; f.bottomRightRadius = c; f.bottomLeftRadius = d }
}
function textStyle(t, f, from, to) {
  t.setRangeFontName(from, to, fontOf(f))
  t.setRangeFontSize(from, to, Math.max(1, f.z))
  if (f.gr) t.setRangeFills(from, to, [gradient(f.gr)])
  else if (f.c) t.setRangeFills(from, to, [paint(f.c)])
  if (f.k) t.setRangeLetterSpacing(from, to, { value: f.k, unit: 'PIXELS' })
  if (f.u) t.setRangeTextDecoration(from, to, 'UNDERLINE')
}
const lum = c => c ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : 1
function buildText(n, parentL) {
  const t = figma.createText()
  const all = n.g.map(s => s.s).join('')
  t.fontName = fontOf(n.g[0].f)
  t.characters = all
  let i = 0
  for (const s of n.g) { if (s.s.length) textStyle(t, s.f, i, i + s.s.length); i += s.s.length }
  t.name = all.replace(/\n/g, ' ').slice(0, 30)
  if (FONT.sym) { const re = /[\u2600-\u27BF\u2B00-\u2BFF\u2190-\u21FF\u25A0-\u25FF]/g; let m; while ((m = re.exec(all))) { try { t.setRangeFontName(m.index, m.index + 1, FONT.sym) } catch (e) {} } }
  // 空心字（-webkit-text-stroke、文字本身透明）
  const st = n.g[0].f.st
  if (st && st.c) { if (!n.g[0].f.c) t.fills = []; t.strokes = [paint(st.c)]; t.strokeWeight = st.w; t.strokeAlign = 'CENTER' }
  if (n.ell) {
    // DEMO 用 text-overflow: ellipsis 截斷 → 固定寬度、單行、結尾「…」
    if (n.h > 1) t.lineHeight = { value: Math.round(n.h * 100) / 100, unit: 'PIXELS' }
    t.textAutoResize = 'HEIGHT'
    t.resize(Math.max(1, n.w), Math.max(1, n.h))
    try { t.textTruncation = 'ENDING'; t.maxLines = 1 } catch (e) {}
    return t
  }
  if (n.wr) {
    t.lineHeight = { value: n.lh, unit: 'PIXELS' }
    const hard = all.split('\n').length
    if (hard >= (n.nl || 1)) {
      // 只有 <br> 造成的換行：不讓 Figma 自己折行
      t.textAutoResize = 'WIDTH_AND_HEIGHT'
      if (t.width < n.w - 0.3) { t.textAutoResize = 'HEIGHT'; t.resize(n.w, t.height) }
    } else {
      // 段落自動換行：用 DEMO 的可用寬度，折行位置才一樣
      const w = (parentL !== 'H' && n.aw) ? (n.bal ? Math.max(n.w + 0.5, Math.min(n.w + 2, n.aw)) : Math.max(n.w + 2, n.aw)) : n.w + 2
      t.textAutoResize = 'HEIGHT'
      t.resize(Math.max(1, w), Math.max(1, n.h))
    }
    if (n.ta === 'center') t.textAlignHorizontal = 'CENTER'
    if (n.ta === 'right') t.textAlignHorizontal = 'RIGHT'
  } else {
    // 單行：行高鎖成 DOM 量到的高度，排列時才不會一行多出一兩 px、越往下越歪
    if (n.h > 1) t.lineHeight = { value: Math.round(n.h * 100) / 100, unit: 'PIXELS' }
    t.textAutoResize = 'WIDTH_AND_HEIGHT'
    // 比 DOM 窄（尾端空白、字寬差）→ 框寬補到跟 DOM 一樣，後面的元件才不會往前縮
    if (t.width < n.w - 0.3) {
      t.textAutoResize = 'HEIGHT'
      t.resize(n.w, t.height)
      const a = n.g[0].f.a
      if (a === 'center') t.textAlignHorizontal = 'CENTER'
      else if (a === 'right') t.textAlignHorizontal = 'RIGHT'
    }
  }
  return t
}
function chevron() {
  // 後台下拉選單的箭頭：16×16、灰色線條，距右 10px
  const v = figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="#6f7076" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>')
  v.name = '下拉箭頭'
  return v
}
function calendar(c) {
  const v = figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' + c + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>')
  v.name = '日曆圖示'
  return v
}
function buildRange(f, n) {
  // 原生滑桿：4px 軌道（已選的部分是主色）＋ 16px 圓形把手
  f.fills = []; f.resize(Math.max(1, n.w), Math.max(1, n.h))
  const ac = n.ac || [0, 0.459, 1, 1]
  const tw = n.w, th = 4, ty = (n.h - th) / 2, tx = n.pct * (tw - 16) + 8
  const bg = figma.createRectangle(); bg.name = '軌道'; bg.resize(tw, th); bg.x = 0; bg.y = ty; bg.cornerRadius = 2; bg.fills = [paint([0.85, 0.85, 0.86, 1])]; f.appendChild(bg)
  const on = figma.createRectangle(); on.name = '已選'; on.resize(Math.max(0.01, tx), th); on.x = 0; on.y = ty; on.cornerRadius = 2; on.fills = [paint(ac)]; f.appendChild(on)
  const k = figma.createEllipse(); k.name = '把手'; k.resize(16, 16); k.x = tx - 8; k.y = (n.h - 16) / 2; k.fills = [paint(ac)]; f.appendChild(k)
}
function buildColor(f, n) {
  // 顏色選擇器：外框照 CSS，裡面一塊目前的顏色
  const hex = (n.sw || '#000000').replace('#', '')
  const c = [parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255, 1]
  const inset = Math.max(n.pl || 3, n.pt || 3) + 1
  const sw = figma.createRectangle(); sw.name = '顏色 ' + n.sw
  sw.resize(Math.max(1, n.w - inset * 2), Math.max(1, n.h - inset * 2)); sw.x = inset; sw.y = inset; sw.cornerRadius = 2
  sw.fills = [paint(c)]; sw.strokes = [paint([0, 0, 0, 0.18])]; sw.strokeWeight = 1; sw.strokeAlign = 'INSIDE'
  f.appendChild(sw)
}
function buildControl(f, n) {
  if (n.k === 'range') return buildRange(f, n)
  if (n.k === 'color') return buildColor(f, n)
  if (n.k === 'checkbox' || n.k === 'radio') {
    f.fills = n.on ? [paint([0.157, 0.451, 0.49, 1])] : [paint([1, 1, 1, 1])]
    if (!n.on) { f.strokes = [paint([0.55, 0.58, 0.62, 1])]; f.strokeWeight = 1.5; f.strokeAlign = 'INSIDE' } else f.strokes = []
    f.cornerRadius = n.k === 'radio' ? n.w / 2 : 3
    if (n.on) {
      const svg = n.k === 'radio'
        ? '<svg xmlns="http://www.w3.org/2000/svg" width="' + n.w + '" height="' + n.h + '"><circle cx="' + n.w / 2 + '" cy="' + n.h / 2 + '" r="' + n.w / 5 + '" fill="#fff"/></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="' + n.w + '" height="' + n.h + '" viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      const v = figma.createNodeFromSvg(svg); v.name = '勾'; f.appendChild(v); v.x = 0; v.y = 0
    }
    if (n.dis) f.opacity = 0.5
    return
  }
  // 文字輸入框／下拉選單
  f.layoutMode = 'HORIZONTAL'
  f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED'
  f.counterAxisAlignItems = 'CENTER'; f.itemSpacing = 6
  f.paddingLeft = n.pl || 10; f.paddingRight = n.pr || 10
  f.resize(Math.max(1, n.w), Math.max(1, n.h))
  if (n.v) {
    const t = figma.createText()
    t.fontName = fontOf(n.f)
    t.characters = n.v
    t.fontSize = n.f.z
    if (n.f.c) t.fills = [paint(n.f.c)]
    t.name = n.v.slice(0, 30)
    f.appendChild(t)
    t.layoutGrow = 1
    t.textAutoResize = 'HEIGHT'
    try { t.textTruncation = 'ENDING'; t.maxLines = 1 } catch (e) {}
  } else {
    const sp = figma.createFrame(); sp.fills = []; sp.name = 'spacer'; sp.resize(1, 1); f.appendChild(sp); sp.layoutGrow = 1
  }
  if (n.k === 'select') {
    const v = chevron(); f.appendChild(v)
    v.layoutPositioning = 'ABSOLUTE'
    // 量 DEMO 截圖：箭頭（16×8 背景圖）右緣距框右邊約 14px
    v.x = Math.round((n.w - 26) * 10) / 10; v.y = Math.round((n.h - 16) / 2 * 10) / 10
  }
  if (n.dt) { const v = calendar('#1c1d1f'); f.appendChild(v) }
  if (n.dis) f.opacity = 0.75
}
let IXMAP = {}, IXSKIP = null
function build(n, parentL) {
  if (n.ixk && n.ixk !== IXSKIP && IXMAP[n.ixk]) {
    const set = IXMAP[n.ixk], v = set.getPluginData('cur')
    const comp = set.children.find(c => c.getPluginData('v') === v) || set.defaultVariant
    const inst = comp.createInstance(); inst.name = set.getPluginData('label') || n.ixk
    inst.setPluginData('ixk', n.ixk)
    return inst
  }
  if (n.t === 'S') {
    if (n.neg) return null
    const s = figma.createFrame(); s.name = 'spacer'; s.fills = []
    s.resize(Math.max(0.01, n.w), Math.max(0.01, n.h)); return s
  }
  if (n.t === 'T') return buildText(n, parentL)
  if (n.t === 'V') {
    let v
    try { v = figma.createNodeFromSvg(n.svg) } catch (e) { v = figma.createFrame(); v.fills = [] }
    v.name = '圖示'
    try {
      if (v.width > 0.01 && Math.abs(v.width - n.w) > 0.3) v.rescale(n.w / v.width)
      if (Math.abs(v.height - n.h) > 0.5 || Math.abs(v.width - n.w) > 0.5) v.resize(Math.max(0.01, n.w), Math.max(0.01, n.h))
      v.clipsContent = true
    } catch (e) {}
    if (n.o !== undefined) v.opacity = n.o
    return v
  }
  if (n.k === 'skip' || n.k === 'img') return null
  if (n.k === 'photo') {
    // 照片：圖片填色，object-fit: cover → FILL
    const f = figma.createFrame(); f.name = '照片'; f.resize(Math.max(0.01, n.w), Math.max(0.01, n.h))
    const hash = IMAGES[n.src]
    f.fills = hash ? [{ type: 'IMAGE', scaleMode: n.fit === 'contain' ? 'FIT' : 'FILL', imageHash: hash }] : [paint([0.9, 0.94, 0.98, 1])]
    setRadius(f, n)
    return f
  }
  if (n.k === 'logo') return logoLockup(n, false)
  const f = figma.createFrame()
  f.name = n.n || 'frame'
  f.fills = []
  if (n.gr) f.fills = [gradient(n.gr)]
  else if (n.bg) f.fills = [paint(n.bg)]
  if (n.tile && IMAGES[n.tile.src]) f.fills = f.fills.concat([{ type: 'IMAGE', scaleMode: 'TILE', scalingFactor: 1 / (n.tile.s || 1), imageHash: IMAGES[n.tile.src] }])
  f.clipsContent = !!n.clip
  f.resize(Math.max(0.01, n.w), Math.max(0.01, n.h))
  setStrokes(f, n); setRadius(f, n)
  {
    const fx = []
    if (n.sh && !n.bg && !n.gr) { /* 透明框的陰影：CSS 只畫在框外，用框外的形狀表示（Figma 的陰影會連文字一起投影） */ }
    else if (n.sh) fx.push({ type: 'DROP_SHADOW', color: { r: n.sh.c[0], g: n.sh.c[1], b: n.sh.c[2], a: n.sh.c[3] }, offset: { x: n.sh.x, y: n.sh.y }, radius: n.sh.b, spread: n.sh.s, visible: true, blendMode: 'NORMAL' })
    if (n.bb) fx.push({ type: 'BACKGROUND_BLUR', radius: n.bb * 2, visible: true })
    if (fx.length) {
      try { f.effects = fx } catch (e) {
        try { f.effects = fx.map(x => x.type === 'BACKGROUND_BLUR' ? Object.assign({ blurType: 'NORMAL' }, x) : x) } catch (e2) { f.effects = fx.filter(x => x.type !== 'BACKGROUND_BLUR'); WARN.add('背景模糊：' + e2.message) }
      }
    }
  }
  if (n.sh && !n.bg && !n.gr && n.sh.c && n.sh.c[3] > 0.05) {
    const sh = n.sh, sp = sh.s || 0, rr = (n.r && n.r[0]) || 0
    const ox = sh.x - sp, oy = sh.y - sp, ow = n.w + sp * 2, oh = n.h + sp * 2
    const L = Math.min(0, ox), T = Math.min(0, oy), R = Math.max(n.w, ox + ow), B = Math.max(n.h, oy + oh)
    const rect = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); return 'M' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w) + ' ' + (y + r) + 'V' + (y + h - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w - r) + ' ' + (y + h) + 'H' + (x + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + x + ' ' + (y + h - r) + 'V' + (y + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + r) + ' ' + y + 'Z' }
    const c = sh.c
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (R - L) + '" height="' + (B - T) + '" viewBox="' + L + ' ' + T + ' ' + (R - L) + ' ' + (B - T) + '"><path fill-rule="evenodd" d="' + rect(ox, oy, ow, oh, rr + sp) + rect(0, 0, n.w, n.h, rr) + '" fill="rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')" fill-opacity="' + (c[3] === undefined ? 1 : c[3]) + '"/></svg>'
    try {
      const v = figma.createNodeFromSvg(svg); v.name = '陰影'
      if (sh.b) v.effects = [{ type: 'LAYER_BLUR', radius: sh.b, visible: true }]
      f.insertChild(0, v); f.setPluginData('shadowRing', '1')
      f.clipsContent = false
      v.setPluginData('ring', JSON.stringify([L, T]))
    } catch (e) { WARN.add('陰影：' + e.message) }
  }
  if (n.o !== undefined) f.opacity = n.o
  if (n.hot) f.setPluginData('hot', n.hot)
  if (n.dis) f.setPluginData('dis', '1')
  if (n.rg) {
    const v = stripes(n.rg, n.w, n.h)
    f.appendChild(v)
    f.clipsContent = true
    f.setPluginData('stripe', '1')
  }
  if (n.k) { buildControl(f, n); if (f.layoutMode && f.layoutMode !== 'NONE') { try { f.strokesIncludedInLayout = false } catch (e) {} } return f }
  if (n.L) {
    f.layoutMode = n.L === 'H' ? 'HORIZONTAL' : 'VERTICAL'
    f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED'
    f.resize(Math.max(0.01, n.w), Math.max(0.01, n.h))
    const [t, r, b, l] = n.pd || [0, 0, 0, 0]
    f.paddingTop = t; f.paddingRight = r; f.paddingBottom = b; f.paddingLeft = l
    f.itemSpacing = n.sp || 0
    f.counterAxisAlignItems = n.al || 'MIN'
    f.primaryAxisAlignItems = n.pal || 'MIN'
  }
  if (n.rg && f.layoutMode && f.layoutMode !== 'NONE') { const v = f.children[0]; v.layoutPositioning = 'ABSOLUTE'; v.x = 0; v.y = 0 }
  for (const c of (n.c || [])) {
    const k = build(c, n.L)
    if (!k) continue
    f.appendChild(k)
    if (!n.L) { k.x = c.x; k.y = c.y }
    else if (c.abs) { k.layoutPositioning = 'ABSOLUTE'; k.x = c.x; k.y = c.y }
  }
  // 按鈕與標籤：內容一律水平＋垂直置中，圖示跟文字同一條中線
  const flowKids = (n.c || []).filter(c => !c.abs && c.t !== 'S')
  let hCentered = false
  if (flowKids.length) {
    const L = Math.min(...flowKids.map(c => c.x)), R = Math.max(...flowKids.map(c => c.x + c.w))
    hCentered = Math.abs((L + R) / 2 - n.w / 2) <= 3
    // 兩端對齊（例如選單項目右邊的數字徽章用 margin-left:auto 推到右邊）不是置中
    if ((n.c || []).some(c => c.t === 'S' && (n.L === 'H' ? c.w : c.h) >= 24)) hCentered = false
  }
  if (/^(按鈕|標籤)/.test(n.n || '') && f.children.length && !n.k && !hCentered && n.L === 'H') {
    // 靠左的按鈕（選單連結）：保持靠左，但圖示與文字垂直置中
    f.counterAxisAlignItems = 'CENTER'; f.paddingTop = 0; f.paddingBottom = 0
  }
  if (/^(按鈕|標籤)/.test(n.n || '') && f.children.length && !n.k && hCentered && (n.L === 'H' || (!n.L && flowKids.length === 1))) {
    const kids = f.children.filter(k => !(k.type === 'FRAME' && k.name === 'spacer'))
    const sp = f.children.find(k => k.type === 'FRAME' && k.name === 'spacer' && k.width < 40)
    const gap = sp ? sp.width : (n.L === 'H' ? (n.sp || 0) : 6)
    for (const k of f.children.slice()) if (k.type === 'FRAME' && k.name === 'spacer') k.remove()
    const w = f.width, h = f.height
    f.layoutMode = 'HORIZONTAL'
    f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED'
    f.resize(w, h)
    f.paddingTop = 0; f.paddingBottom = 0
    f.paddingLeft = 2; f.paddingRight = 2
    f.primaryAxisAlignItems = 'CENTER'; f.counterAxisAlignItems = 'CENTER'
    f.itemSpacing = Math.round(gap * 10) / 10
    for (const k of kids) if (k.layoutPositioning !== 'ABSOLUTE') { try { k.layoutAlign = 'INHERIT'; k.layoutGrow = 0 } catch (e) {} }
    // 圖示外框也置中
    for (const k of kids) if (k.type === 'FRAME' && k.layoutMode && k.layoutMode !== 'NONE' && k.width <= 48 && k.height <= 48) { k.primaryAxisAlignItems = 'CENTER'; k.counterAxisAlignItems = 'CENTER' }
  }
  if (/^(按鈕|標籤)/.test(n.n || '') && n.L === 'V' && hCentered && !n.k) {
    f.primaryAxisAlignItems = 'CENTER'; f.counterAxisAlignItems = 'CENTER'
    const w = f.width, h = f.height; f.paddingTop = 0; f.paddingBottom = 0; f.paddingLeft = 0; f.paddingRight = 0; f.resize(w, h)
  }
  if (f.layoutMode && f.layoutMode !== 'NONE' && n.bw) { try { f.strokesIncludedInLayout = false } catch (e) { WARN.add('strokesIncludedInLayout: ' + e.message) } }
  if (n.sy || n.sx) { try { f.overflowDirection = n.sx && n.sy ? 'BOTH' : n.sx ? 'HORIZONTAL' : 'VERTICAL' } catch (e) {} ; f.setPluginData('scroll', '1') }
  const ring = f.children.find(k => k.getPluginData('ring'))
  if (ring) { const [L, T] = JSON.parse(ring.getPluginData('ring')); if (f.layoutMode && f.layoutMode !== 'NONE') ring.layoutPositioning = 'ABSOLUTE'; ring.x = L; ring.y = T }
  return f
}

/* 檢查：文字有沒有超出自己的框、或被會裁切的外框切掉 */
function auditFrame(root) {
  const bad = []
  const texts = root.findAll(k => k.type === 'TEXT')
  for (const t of texts) {
    const tb = t.absoluteBoundingBox; if (!tb) continue
    let p = t.parent
    // 直接外框
    if (p && p.type === 'FRAME' && p !== root) {
      const over = () => { const pb = p.absoluteBoundingBox, b = t.absoluteBoundingBox; return Math.max(pb.x - b.x, b.x + b.width - (pb.x + pb.width)) }
      const seen = () => p.clipsContent || (p.strokes && p.strokes.length) || (p.fills && p.fills.some(f => f.visible !== false && (f.opacity === undefined || f.opacity > 0)))
      let o = over()
      if (o > 0.6) {
        if (p.layoutMode === 'HORIZONTAL' && p.paddingLeft + p.paddingRight >= 2 * o + 2) {
          // 先吃內距，外框寬度不變，旁邊的元件就不會被推動
          const d = Math.ceil(o) / 2 + 0.5
          p.paddingLeft = Math.max(0, p.paddingLeft - d); p.paddingRight = Math.max(0, p.paddingRight - d)
        } else if (p.layoutMode === 'HORIZONTAL' && p.primaryAxisSizingMode === 'FIXED') { p.primaryAxisSizingMode = 'AUTO'; p.clipsContent = false }
        else if (o <= 14) { try { p.resize(p.width + o + 1, p.height) } catch (e) {} }
        o = over()
        if (o > 0.6 && seen()) bad.push(root.name + ' › ' + (p.name || '') + ' › ' + t.characters.slice(0, 14))
      }
    }
    // 任何一層會裁切的外框
    while (p && p !== root.parent) {
      // 捲動區裡的內容本來就會超出外層，不算被裁切（正式網頁擷取的畫面，捲動區外面還包了一層會裁切的容器）
      if (p.type === 'FRAME' && (p.getPluginData('scroll') === '1' || p.name === '預覽框')) break  // 預覽框（iframe）裡的內容在網頁上也一樣被框裁切
      if (p.type === 'FRAME' && p.clipsContent && p !== root) {
        const pb = p.absoluteBoundingBox
        if (tb.x + tb.width > pb.x + pb.width + 0.6 || tb.y + tb.height > pb.y + pb.height + 0.6) { bad.push(root.name + ' › 被裁切：' + t.characters.slice(0, 14)); break }
      }
      p = p.parent
    }
  }
  return bad
}


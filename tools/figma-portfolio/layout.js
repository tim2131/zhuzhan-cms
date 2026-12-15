// 依子層的幾何位置推回 auto layout：單列→橫向、單欄→縱向、多列→縱向包橫列，重疊→絕對定位
const EPS = 0.6
const box = n => ({ l: n.x, t: n.y, r: n.x + n.w, b: n.y + n.h })
const overlapArea = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t))

function anyOverlap(ks) {
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++)
    if (overlapArea(box(ks[i]), box(ks[j])) > 4) return true
  return false
}
function align(vals, inner0, innerSize, sizes) {
  // vals = 子層起點；判斷 MIN / CENTER / MAX 哪一種能同時解釋全部
  const starts = vals.map(v => v - inner0)
  const ok = f => starts.every((s, i) => Math.abs(f(i) - s) <= EPS)
  const s0 = Math.min(...starts)
  const centers = starts.map((s, i) => s + sizes[i] / 2)
  const c0 = centers[0]
  const centersOk = centers.every(c => Math.abs(c - c0) <= EPS)
  // 子層比容器大（捲動區、被截斷的文字）→ 靠起點，不能置中
  const bigger = sizes.some(sz => sz > innerSize + 0.5)
  if (bigger && ok(() => s0) && s0 >= -0.3) return ['MIN', s0]
  // 子層中線一致 → 用置中＋內距把中線放回原位（精準，也允許子層比容器高）
  if (centersOk) return ['CENTER', c0]
  if (ok(() => s0) && s0 >= -0.3) return ['MIN', s0]
  const ends = starts.map((s, i) => s + sizes[i])
  const e0 = ends[0]
  if (ends.every(e => Math.abs(e - e0) <= EPS) && e0 <= innerSize + 0.3) return ['MAX', e0]
  return null
}
function seq(ks, axis) {
  // 依主軸排序，回傳間距；若有重疊回 null
  const P = axis === 'H' ? 'x' : 'y', S = axis === 'H' ? 'w' : 'h'
  const s = ks.slice().sort((a, b) => a[P] - b[P])
  const gaps = []
  for (let i = 1; i < s.length; i++) {
    const g = s[i][P] - (s[i - 1][P] + s[i - 1][S])
    if (g < -1.5) return null
    gaps.push(g)
  }
  return { s, gaps }
}
function tryAxis(n, ks, axis) {
  const q = seq(ks, axis); if (!q) return null
  const cross = axis === 'H' ? 'y' : 'x', CS = axis === 'H' ? 'h' : 'w'
  const P = axis === 'H' ? 'x' : 'y'
  const W = axis === 'H' ? n.w : n.h, H = axis === 'H' ? n.h : n.w
  const a = align(q.s.map(k => k[cross]), 0, H, q.s.map(k => k[CS]))
  if (!a) return null
  const [mode, off] = a
  const first = q.s[0][P], last = q.s[q.s.length - 1]
  const padA = first, padB = W - (last[P] + last[axis === 'H' ? 'w' : 'h'])
  let padC, padD
  if (mode === 'MIN') { padC = off; padD = 0 }
  else if (mode === 'MAX') { padC = 0; padD = H - off }
  else { padC = Math.max(0, 2 * off - H); padD = Math.max(0, H - 2 * off) }   // 讓置中線對到原本的位置
  // 間距：一致就用 itemSpacing，不一致就插 spacer
  const mean = q.gaps.length ? q.gaps.reduce((x, y) => x + y, 0) / q.gaps.length : 0
  const g0 = mean
  const uniform = q.gaps.every(g => Math.abs(g - mean) <= 0.3)
  const out = []
  let sp = 0
  if (!uniform && q.gaps.some(g => g < -0.3)) return null   // 不一致又有重疊 → 用絕對定位比較準
  if (uniform) { out.push(...q.s); sp = +mean.toFixed(2) }
  else {
    q.s.forEach((k, i) => {
      if (i > 0) { const g = q.gaps[i - 1]; if (g > 0.05) out.push(axis === 'H' ? { t: 'S', w: +g.toFixed(2), h: 1 } : { t: 'S', w: 1, h: +g.toFixed(2) }) }
      out.push(k)
    })
  }
  if (padC < -0.3 || padD < -0.3) return null
  // 主軸起點是負的（子層往上／往左凸出）→ 主軸置中＋尾端內距，把起點放回原位
  let pA = padA, pB = Math.max(0, padB), pal = 'MIN'
  if (padA < -0.05) {
    const Lc = (last[P] + last[axis === 'H' ? 'w' : 'h']) - first
    pal = 'CENTER'; pA = 0; pB = W - Lc - 2 * padA
    if (pB < 0) return null
  }
  return { L: axis, sp, al: mode, pal, kids: out, pad: axis === 'H' ? [padC, pB, padD, pA] : [pA, padD, pB, padC] }
}
function rows(ks) {
  // 依 y 重疊分群，群與群之間不重疊才算「多列」
  const s = ks.slice().sort((a, b) => a.y - b.y)
  const groups = []
  for (const k of s) {
    const g = groups[groups.length - 1]
    if (g && k.y < g.b - 2) { g.k.push(k); g.b = Math.max(g.b, k.y + k.h); g.t = Math.min(g.t, k.y) }
    else groups.push({ k: [k], t: k.y, b: k.y + k.h })
  }
  if (groups.length < 2) return null
  return groups
}
function layout(n) {
  if (n.t !== 'F' || !n.c || !n.c.length) return n
  n.c.forEach(layout)
  if (n.k) return n
  // 子層原本的順序就是網頁的繪製順序（擷取時已依 CSS 疊放規則排好）
  // 一般子層推回 auto layout（順序依位置）；絕對定位的子層不參與排列，插回「繪製順序」對應的位置：
  // 要畫在某個一般子層下面（例如背景圖、壓暗漸層）就放在它前面，否則疊在上面（例如輸入框裡的放大鏡）
  const paint = new Map(n.c.map((k, i) => [k, i]))
  const absK = n.c.filter(k => k.abs)
  const flow = n.c.filter(k => !k.abs)
  if (!flow.length) return n
  n.c = flow
  inferLayout(n)
  const idx = e => { if (paint.has(e)) return paint.get(e); if (e.syn && e.c) { const v = e.c.map(k => (k.__src && paint.has(k.__src) ? paint.get(k.__src) : Infinity)); return Math.min(...v) } return -1 }
  const out = n.c.slice()
  for (const a of absK) {
    const ia = paint.get(a)
    const pos = out.findIndex(e => !e.abs && e.t !== 'S' && idx(e) > ia && overlapArea(box(a), box(e)) > 0)
    if (pos < 0) out.push(a); else out.splice(pos, 0, a)
  }
  n.c = out
  for (const e of n.c) if (e.syn) for (const k of e.c) delete k.__src
  return n
}
function inferLayout(n) {
  const ks = n.c
  if (ks.length === 1) {
    const r = tryAxis(n, ks, 'H') || tryAxis(n, ks, 'V')
    if (r) { Object.assign(n, { L: r.L, sp: 0, al: r.al, pal: r.pal, pd: r.pad.map(v => Math.max(0, +v.toFixed(1))) }); n.c = r.kids; return n }
    return n
  }
  if (anyOverlap(ks)) return n
  for (const ax of ['H', 'V']) {
    const r = tryAxis(n, ks, ax)
    if (r) { Object.assign(n, { L: r.L, sp: r.sp, al: r.al, pal: r.pal, pd: r.pad.map(v => Math.max(0, +v.toFixed(1))) }); n.c = r.kids; return n }
  }
  // 多列：每一列包成一個橫向 frame
  const gs = rows(ks)
  if (gs) {
    const L = Math.min(...ks.map(k => k.x)), R = Math.max(...ks.map(k => k.x + k.w))
    const synth = gs.map((g, i) => {
      const f = { t: 'F', n: '列', syn: 1, x: L, y: g.t, w: +(R - L).toFixed(1), h: +(g.b - g.t).toFixed(1), c: g.k.map(k => ({ ...k, __src: k, x: k.x - L, y: k.y - g.t })) }
      return layout(f)
    })
    const r = tryAxis(n, synth, 'V')
    if (r) { Object.assign(n, { L: 'V', sp: r.sp, al: r.al, pal: r.pal, pd: r.pad.map(v => Math.max(0, +v.toFixed(1))) }); n.c = r.kids; return n }
  }
  return n
}
module.exports = layout

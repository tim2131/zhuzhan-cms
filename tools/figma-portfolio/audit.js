// 檢查：依 Figma 的繪製順序（父層先、子層照順序），有沒有不透明的圖層（圖片、實色底）畫在文字上面、把字擋住
const fs = require('fs'), path = require('path')
const layout = require('./layout.js')
const only = process.argv[2] ? new RegExp(process.argv[2]) : null
const files = fs.readdirSync(path.join(__dirname, 'out')).filter(f => f.endsWith('.json') && (!only || only.test(f)))
const opaque = n => n.k === 'photo' || (n.bg && (n.bg[3] === undefined || n.bg[3] >= 0.85))
const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
let bad = 0
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', f), 'utf8'))
  if (/\+/.test(d.base)) continue    // 彈窗畫面：面板本來就疊在頁面上
  const root = layout(d.root)
  const texts = [], covers = [], icons = []
  let seq = 0
  const walk = (n, ox, oy, anc) => {
    const box = { x: ox + (n.x || 0), y: oy + (n.y || 0), w: n.w || 0, h: n.h || 0 }
    const me = { n, box, seq: seq++, anc }
    if (n.t === 'V' && n.w > 4) icons.push(me)
    if (n.t === 'T' && (n.g || []).some(s => s.s.trim()) && !(n.g[0].f && n.g[0].f.c && n.g[0].f.c[3] < 0.2)) texts.push(me)
    const alpha = anc.reduce((a, x) => a * (x.n.o === undefined ? 1 : x.n.o), n.o === undefined ? 1 : n.o)
    if (n !== root && opaque(n) && alpha >= 0.5) covers.push(me)
    for (const k of n.c || []) walk(k, box.x, box.y, anc.concat(me))
  }
  walk(root, -(root.x || 0), -(root.y || 0), [])
  const out = []
  for (const t of texts) for (const c of covers) {
    if (c.seq < t.seq || t.anc.includes(c)) continue          // 文字在後面畫、或圖層是文字的外框 → 不會被擋
    const a = area(t.box, c.box)
    if (a > 0.3 * t.box.w * t.box.h) out.push((c.n.n || '?') + ' 擋住「' + t.n.g.map(s => s.s).join('').slice(0, 10) + '」')
  }
  for (const t of icons) for (const c of covers) {
    if (c.seq < t.seq || t.anc.includes(c)) continue
    if (area(t.box, c.box) > 0.5 * t.box.w * t.box.h) out.push((c.n.n || '?') + ' 擋住圖示')
  }
  // 兩段文字互相重疊（換行位置不同造成）
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i].box, b = texts[j].box, ov = area(a, b)
    if (ov > 0.25 * Math.min(a.w * a.h, b.w * b.h)) out.push('文字重疊「' + texts[i].n.g.map(s => s.s).join('').slice(0, 8) + '」×「' + texts[j].n.g.map(s => s.s).join('').slice(0, 8) + '」')
  }
  if (out.length) { bad++; console.log(f, out.length, [...new Set(out)].slice(0, 3).join('；')) }
}
console.log('有文字被擋住的畫面', bad, '/', files.length)

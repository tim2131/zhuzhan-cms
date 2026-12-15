// 檢查：文字框有沒有超出會裁切或有底色的外框（Figma 不會裁切文字，會溢出去）
const fs = require('fs'), path = require('path')
const layout = require('./layout.js')
let bad = 0
for (const f of fs.readdirSync(path.join(__dirname, 'out')).filter(f => f.endsWith('.json'))) {
  const root = layout(JSON.parse(fs.readFileSync(path.join(__dirname, 'out', f), 'utf8')).root)
  const out = []
  const walk = (n, ox, oy, par) => {
    const x = ox + (n.x || 0), y = oy + (n.y || 0)
    if (n.t === 'T' && par && n.h > 2 && (n.g || []).some(s => s.s.trim())) {
      const over = (y + n.h) - (par.y + par.h)
      if (over > 6) out.push('「' + n.g.map(s => s.s).join('').slice(0, 12) + '」超出 ' + Math.round(over) + 'px')
    }
    const me = (n.bg || n.k === 'photo' || n.clip) ? { y, h: n.h } : par
    for (const k of n.c || []) walk(k, x, y, me)
  }
  walk(root, -(root.x || 0), -(root.y || 0), null)
  if (out.length) { bad++; console.log(f, out.slice(0, 3).join('；')) }
}
console.log('文字溢出的畫面', bad)

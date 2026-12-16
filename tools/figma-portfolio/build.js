// 讀 out/*.json → 推 auto layout → 產生外掛 code.js
// 用法：node build.js build <guest|student|admin|all|id,id> [d,t,p]   node build.js links   node build.js cover   node build.js export [id,id]
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const layout = require('./layout.js')
const STATES = require('./states.js')
const SRC = fs.readFileSync(path.join(__dirname, 'render.head.js'), 'utf8') + fs.readFileSync(path.join(__dirname, 'render.main.js'), 'utf8')
const [mode, arg, devArg] = process.argv.slice(2)
const SUF = { p: '', t: '@t', d: '@d' }
const ROLE = { guest: '前台', admin: '後台' }
let batch
if (mode === 'build') {
  const devs = (devArg || 'd,t,p').split(',')
  const ids = arg.split(',')
  const pick = STATES.map((s, i) => [s, i]).filter(([s]) => arg === 'all' || ids.includes(s.id) || ids.includes(s.role))
  const states = [], images = {}
  // exact:home@d,post（只重建指定的畫面＋尺寸）
  const exact = arg.startsWith('exact:') ? new Set(arg.slice(6).split(',')) : null
  const pick2 = exact ? STATES.map((s, i) => [s, i]) : pick
  for (const dv of devs) for (const [s, i] of pick2) {
    if (exact && !exact.has(s.id + SUF[dv])) continue
    const f = path.join(__dirname, 'out', s.id + SUF[dv] + '.json')
    if (!fs.existsSync(f)) continue
    const d = JSON.parse(fs.readFileSync(f, 'utf8'))
    d.root = layout(d.root); d.seq = i
    // 看不到的元素（收起的手機選單等）沒有被擷取：連線也拿掉
    const hs = new Set(); const hw = n => { if (n.hot) hs.add(n.hot); (n.c || []).forEach(hw) }; hw(d.root)
    d.links = d.links.filter(l => hs.has(l.hot))
    states.push(d)
  }
  // 圖片 data URI 抽出來共用（LOGO 在每張畫面都有）
  const imgKey = (src) => { const key = 'img' + crypto.createHash('md5').update(src).digest('hex').slice(0, 10); images[key] = src.split(',')[1]; return key }
  const walk = n => { if (n.src && n.src.startsWith('data:')) n.src = imgKey(n.src); if (n.tile && n.tile.src && n.tile.src.startsWith("data:")) n.tile.src = imgKey(n.tile.src); (n.c || []).forEach(walk) }
  states.forEach(d => walk(d.root))
  const what = ROLE[arg] || (arg === 'all' ? '全部' : arg.startsWith('exact:') ? '有變動的畫面' : arg)
  batch = { label: what + ' · ' + devs.map(d => ({ d: '桌機', t: '平板', p: '手機' })[d]).join('／') + ' ' + states.length + ' 張', states, images }
} else if (mode === 'links') batch = { label: '原型連線＋流程起點', links: true }
else if (mode === 'cover') batch = { label: '封面說明', cover: true }
else if (mode === 'rootbg') {
  // out/*.json 的畫面底色（root.bg）→ 只更新 Figma 畫面框的底色
  const map = {}
  for (const f of fs.readdirSync(path.join(__dirname, 'out'))) if (f.endsWith('.json')) { const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', f), 'utf8')); if (d.root && d.root.bg) map[d.id] = d.root.bg }
  batch = { label: '補畫面底色 ' + Object.keys(map).length + ' 張', rootbg: map }
}
else if (mode === 'export') batch = { label: '匯出比對', export: true, exportIds: arg ? arg.split(',') : null }
else { console.log('用法見檔頭'); process.exit(1) }
if (process.env.AUTORUN) batch.autorun = process.env.AUTORUN
const code = SRC.replace('/*BATCH*/{}', JSON.stringify(batch))
fs.writeFileSync(path.join(__dirname, process.env.OUT || 'code.js'), code)
console.log(process.env.OUT || 'code.js', (code.length / 1024).toFixed(0) + 'KB', batch.label)

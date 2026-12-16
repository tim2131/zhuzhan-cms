/* ------------------------------------------------------------ 擺放：桌機、平板、手機 × 前台、子站台、後台 */
const GROUPS = ['01 前台・港町美術館', '02 前台・子站台', '03 後台・網站管理']
const DEVS = ['d', 't', 'p']
const DEVNAME = { p: '手機版', t: '平板版', d: '桌機版' }
// 照其他作品集檔的結構：每種裝置一頁，頁內依身分分區
const PAGES = { d: '築站 · 桌機', t: '築站 · 平板', p: '築站 · 手機' }
const FLOWS = [['home', '01 前台：港町美術館'], ['hall', '02 子站台：表演廳・選物・典藏・英文版'], ['login', '03 後台：登入與網站管理']]
const GAP = 120
const KEY = 'zz'
const devOf = sid => (sid.match(/@([td])$/) || [0, 'p'])[1]

async function devPage(dev) {
  let p = figma.root.children.find(x => x.name === PAGES[dev])
  if (!p) {
    // 新檔案只有一個空白頁：直接改名使用
    const blank = figma.root.children.find(x => /^Page 1$/.test(x.name) && x.children.length === 0)
    p = blank || figma.createPage(); p.name = PAGES[dev]
    // 頁面順序：桌機、平板、手機，架構圖放最後
    const order = DEVS.map(d => figma.root.children.find(x => x.name === PAGES[d])).filter(Boolean)
    order.forEach((pg, i) => figma.root.insertChild(i, pg))
  }
  try { await p.loadAsync() } catch (e) {}
  return p
}
// 上一版把三種裝置放在同一頁「作品集版」：搬到各自的裝置頁
async function migrate() {
  const old = figma.root.children.find(x => x.name === '作品集版')
  if (!old) return
  try { await old.loadAsync() } catch (e) {}
  for (const s of old.children.slice()) {
    if (s.type === 'SECTION' && s.getPluginData(KEY) === '1') {
      const m = s.name.match(/^(桌機版|平板版|手機版) · (.+)$/)
      if (!m) continue
      const dev = { 桌機版: 'd', 平板版: 't', 手機版: 'p' }[m[1]]
      const pg = await devPage(dev)
      let dst = pg.children.find(n => n.type === 'SECTION' && n.getPluginData(KEY) === '1' && n.name === m[2])
      if (!dst) { s.name = m[2]; pg.appendChild(s) } else { for (const k of s.children.slice()) dst.appendChild(k); s.remove() }
    } else if (s.getPluginData('cover') === '1') s.remove()
  }
  if (old.children.length === 0 && figma.root.children.length > 1) {
    // 目前所在的頁面不能刪：先切到桌機頁
    if (figma.currentPage === old) await figma.setCurrentPageAsync(await devPage('d'))
    try { old.remove() } catch (e) { say('⚠ 舊頁「作品集版」已清空，可以手動刪除') }
  }
  say('✓ 已把上一版的畫面搬到桌機、平板、手機三個頁面')
}
const isOurs = n => n.getPluginData(KEY) === '1'
function sectionFor(page, g) {
  let s = page.children.find(n => n.type === 'SECTION' && isOurs(n) && n.name === g)
  if (!s) { s = figma.createSection(); s.name = g; s.setPluginData(KEY, '1'); page.appendChild(s) }
  return s
}
function framesOf(page) {
  const out = []
  for (const s of page.children) if (s.type === 'SECTION' && isOurs(s)) for (const k of s.children) if (k.type === 'FRAME' && k.getPluginData('sid')) out.push(k)
  return out
}
async function allFrames() {
  const out = []
  for (const d of DEVS) { const pg = figma.root.children.find(x => x.name === PAGES[d]); if (pg) { try { await pg.loadAsync() } catch (e) {} out.push(...framesOf(pg)) } }
  return out
}
function relayout(page) {
  const cover = page.children.find(n => n.getPluginData('cover') === '1')
  let y = cover ? cover.y + cover.height + 200 : 0
  for (const g of GROUPS) {
    const s = page.children.find(n => n.type === 'SECTION' && isOurs(n) && n.name === g)
    if (!s) continue
    const kids = s.children.filter(k => k.type === 'FRAME').sort((a, b) => (+a.getPluginData('seq')) - (+b.getPluginData('seq')))
    let x = 100, h = 0
    for (const k of kids) { k.x = x; k.y = 160; x += k.width + GAP; h = Math.max(h, k.height) }
    s.resizeWithoutConstraints(Math.max(x - GAP + 100, 1600), h + 260)
    s.x = 0; s.y = y
    y += s.height + 200
  }
}

/* ------------------------------------------------------------ 封面說明 */
function makeCover(page, dev) {
  for (const k of page.children.slice()) if (k.getPluginData('cover') === '1') k.remove()
  const f = figma.createFrame(); f.name = '說明 · 築站 ZHUZHAN CMS（作品集版）'; f.setPluginData('cover', '1')
  f.layoutMode = 'VERTICAL'; f.itemSpacing = 18; f.paddingTop = f.paddingBottom = 64; f.paddingLeft = f.paddingRight = 72
  f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'FIXED'; f.resize(1440, 100)
  f.fills = [paint([0.11, 0.114, 0.122])]; f.cornerRadius = 24
  const T = (s, z, w, c) => { const t = figma.createText(); t.fontName = FONT[w]; t.characters = s; t.fontSize = z; t.fills = [paint(c)]; t.layoutAlign = 'STRETCH'; t.textAutoResize = 'HEIGHT'; f.appendChild(t); return t }
  T('築站 ZHUZHAN CMS　' + { d: '桌機版 1440', t: '平板版 834', p: '手機版 390' }[dev], 52, 'b', [1, 1, 1])
  T('多站台網站管理系統 — 作品集版（示範站台「港町美術館」與人物皆為虛構）', 22, 'm', [0.561, 0.827, 0.875])
  T('畫面直接擷取自線上網站（React + Laravel + TiDB）。桌機、平板、手機各一頁，頁內分成三區：主站台前台、四個子站台前台、後台。圖層保留可編輯的文字、色塊與圖示，字型與網站相同。', 20, 'r', [0.91, 0.92, 0.92])
  T('原型：右上角 ▶ Present 後，左側流程可切換「前台／子站台／後台」；點選單、連結、按鈕會換到對應畫面。', 20, 'r', [0.91, 0.92, 0.92])
  T('後台配色：品牌青 #0E5A6B　底色 #F6F5F2　文字 #1C1D1F　線條 #E7E5E0　字體：Noto Sans TC、JetBrains Mono；前台各站台的配色與字型依「全站樣式」設定', 18, 'r', [0.75, 0.78, 0.8])
  page.appendChild(f); f.x = 0; f.y = 0
}

/* ------------------------------------------------------------ 原型連線 */
const T_TAB = { type: 'DISSOLVE', easing: { type: 'EASE_OUT' }, duration: 0.2 }
const T_FWD = { type: 'DISSOLVE', easing: { type: 'EASE_OUT' }, duration: 0.25 }
const T_OPEN = { type: 'DISSOLVE', easing: { type: 'EASE_OUT' }, duration: 0.2 }
const nav = (dest, tr) => ({ type: 'NODE', destinationId: dest, navigation: 'NAVIGATE', transition: tr, preserveScrollPosition: false, resetVideoPosition: false, resetScrollPosition: true, resetInteractiveComponents: false })
async function wireLinks() {
  const frames = {}
  for (const f of await allFrames()) frames[f.getPluginData('sid')] = f
  let n = 0; const miss = []
  for (const [sid, f] of Object.entries(frames)) {
    const suf = (sid.match(/@[td]$/) || [''])[0]
    const links = JSON.parse(f.getPluginData('links') || '[]')
    const hot = new Map()
    for (const k of f.findAll(k => !!k.getPluginData('hot'))) hot.set(k.getPluginData('hot'), k)
    const top = f.children[0]
    for (const L of links) {
      const node = hot.get(L.hot); if (!node) { miss.push(sid + ' 缺熱區 ' + L.hot); continue }
      let act
      if (L.self) { if (!top) continue; act = { type: 'NODE', destinationId: top.id, navigation: 'SCROLL_TO', transition: { type: 'SCROLL_ANIMATE', easing: { type: 'EASE_OUT' }, duration: 0.3 }, preserveScrollPosition: false, resetVideoPosition: false } }
      else {
        const dst = frames[L.to + suf]
        if (!dst) { miss.push(sid + ' 缺目標 ' + L.to + suf); continue }
        act = nav(dst.id, L.kind === 'tab' ? T_TAB : L.kind === 'open' ? T_OPEN : T_FWD)
      }
      try { await node.setReactionsAsync([{ trigger: { type: 'ON_CLICK' }, actions: [act] }]); n++ } catch (e) {
        if (L.self) continue
        miss.push(sid + ' › ' + (node.name || '') + '：' + String(e.message || e).slice(0, 160))
      }
    }
  }
  // 每個裝置頁各自的流程起點（Figma 原型只能在同一頁裡切換）
  let starts = 0
  for (const d of DEVS) {
    const pg = figma.root.children.find(x => x.name === PAGES[d]); if (!pg) continue
    const list = []
    for (const [id, name] of FLOWS) { const fr = frames[id + (d === 't' ? '@t' : d === 'd' ? '@d' : '')]; if (fr) list.push({ nodeId: fr.id, name }) }
    try { pg.flowStartingPoints = list; starts += list.length } catch (e) { miss.push('流程起點：' + e.message) }
  }
  say('✓ 原型連線 ' + n + ' 條、流程起點 ' + starts + ' 個（每個裝置頁 3 個）')
  if (miss.length) say('⚠ 沒接上 ' + miss.length + ' 條：' + miss.slice(0, 10).join('；'))
}

/* ------------------------------------------------------------ 建立畫面 */
async function runBuild() {
  const old = {}
  for (const f of await allFrames()) old[f.getPluginData('sid')] = f
  let made = 0
  const touched = new Set()
  for (const st of BATCH.states) {
    const page = await devPage(st.dev)
    let f
    try { f = build(st.root) } catch (e) { say('✗ ' + st.name + '：' + String(e.message || e)); continue }
    if (old[st.id]) old[st.id].remove()
    f.name = st.name
    f.setPluginData('sid', st.id); f.setPluginData('seq', String(st.seq)); f.setPluginData('links', JSON.stringify(st.links || []))
    f.clipsContent = true
    if (!f.fills || !f.fills.length) f.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }]
    sectionFor(page, st.group).appendChild(f)
    touched.add(st.dev)
    made++
    if (made % 5 === 0) { say('… ' + made + ' / ' + BATCH.states.length); await new Promise(r => setTimeout(r, 0)) }
  }
  for (const d of touched) { const pg = await devPage(d); if (!pg.children.find(n => n.getPluginData('cover') === '1')) makeCover(pg, d); relayout(pg) }
  say('✓ 建好 ' + made + ' 張（' + BATCH.label + '）')
  for (const w of WARN) say('⚠ ' + w)
  let bad = []
  const all = await allFrames()
  for (const st of BATCH.states) { const f = all.find(k => k.getPluginData('sid') === st.id); if (f) bad = bad.concat(auditFrame(f)) }
  say(bad.length ? '⚠ 文字超框 ' + bad.length + ' 處（多半是卡片內的短標籤，畫面看起來正常）' : '✓ 檢查：沒有文字超框或被裁切')
  const tally = {}; for (const b of bad) { const k = b.split(' › ').slice(1).join(' › '); tally[k] = (tally[k] || 0) + 1 }
  for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 14)) say('  · ' + v + '× ' + k)
}
async function runExport() {
  const all = await allFrames()
  const fr = all.filter(f => !BATCH.exportIds || BATCH.exportIds.indexOf(f.getPluginData('sid')) >= 0)
  for (const f of fr) {
    const bytes = await f.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: Math.min(720, Math.round(f.width)) } })
    figma.ui.postMessage({ type: 'collect', name: f.getPluginData('sid'), bytes })
  }
  figma.ui.postMessage({ type: 'flush', name: 'zz-figma-export.json' })
  say('✓ 匯出 ' + fr.length + ' 張到「下載」資料夾（比對用）')
}
async function loadImages() {
  for (const [k, b64] of Object.entries(BATCH.images || {})) {
    try { IMAGES[k] = figma.createImage(figma.base64Decode(b64)).hash } catch (e) { WARN.add('圖片 ' + k + '：' + e.message) }
  }
}
async function main() {
  if (figma.root.name.indexOf('築站') < 0) { say('✗ 檔名需包含「築站」，為避免改到其他檔案（例如原稿），沒有做任何變更。'); say('完成。'); return }
  await loadFonts()
  await loadImages()
  await migrate()
  if (BATCH.states) await runBuild()
  if (BATCH.export) { await runExport(); say('完成。'); return }
  // 只補畫面底色（body 的背景色）：不重建畫面
  if (BATCH.rootbg) {
    let n = 0
    for (const k of await allFrames()) { const c = BATCH.rootbg[k.getPluginData('sid')]; if (c) { k.fills = [paint(c)]; n++ } }
    say('✓ 補上畫面底色 ' + n + ' 張'); say('完成。'); return
  }
  if (BATCH.links) {
    await wireLinks()
    for (const d of DEVS) { const pg = figma.root.children.find(x => x.name === PAGES[d]); if (pg) { const c = pg.children.find(n => n.getPluginData('cover') === '1'); if (c) c.remove(); makeCover(pg, d); relayout(pg) } }
  }
  const first = figma.root.children.find(x => x.name === PAGES.d)
  if (first) { await figma.setCurrentPageAsync(first); const secs = first.children.filter(k => k.type === 'SECTION' && isOurs(k)); if (secs.length) figma.viewport.scrollAndZoomIntoView(secs) }
  say('完成。')
}
figma.ui.onmessage = async m => {
  if (m.type === 'run') { try { await main() } catch (e) { say('✗ ' + String(e.stack || e.message || e)) } }
}
figma.ui.postMessage({ type: 'info', text: BATCH.label || '' })
// 自動執行（AUTORUN=1 產生的批次）：外掛重新載入後直接執行，完成後在「下載」資料夾留一個 zz-done-<代號>.txt，
// 不必操作畫面也能知道這一批做完了（重建大量畫面時不用一直佔用使用者的螢幕）
if (BATCH.autorun) setTimeout(async () => {
  try { await main() } catch (e) { say('✗ ' + String(e.stack || e.message || e)) }
  figma.ui.postMessage({ type: 'file', name: 'zz-done-' + BATCH.autorun + '.txt', text: out.join('\n'), mime: 'text/plain' })
}, 800)

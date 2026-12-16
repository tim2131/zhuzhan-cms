// 在 DEMO 頁面裡執行：把一個 DOM 子樹轉成給 Figma 外掛用的節點樹（幾何＋樣式）
window.__X = (function () {
  const DEID = [
    [/國立成功大學華語中心/g, '示範大學華語中心'], [/國立成功大學/g, '示範大學'], [/成功大學/g, '示範大學'],
    [/成大/g, '示範'], [/NCKU|Ncku/g, 'DEMO'], [/National Cheng Kung University/g, 'Demo University'],
    [/em52040@email\.ncku\.edu\.tw/g, 'clc@example.edu.tw'], [/ncku\.edu\.tw/g, 'example.edu.tw'],
    [/06-275-7575/g, '06-000-0000'], [/ext52040/g, 'ext1234'], [/06-274-0715/g, '06-000-0001'], [/06-2742516/g, '06-000-0002'],
    [/臺南市大學路1號光復校區修齊大樓3F/g, '示範市大學路 1 號 教學大樓 3F'], [/光復校區/g, '本部校區'], [/修齊大樓/g, '教學大樓'],
    [/臺南市/g, '示範市']
  ]
  const deid = s => { for (const [a, b] of DEID) s = s.replace(a, b); return s }
  const px = v => parseFloat(v) || 0
  let Z = 1   // DEMO 依視窗寬度對 html 設 zoom；computed style 是未縮放的值
  const zp = v => (parseFloat(v) || 0) * Z
  function col(c) {
    if (!c || c === 'transparent') return null
    // color-mix() 之類算出來的是 color(srgb r g b / a)，數值 0～1
    const cm = c.match(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\)/)
    if (cm) { let a = cm[4] === undefined ? 1 : /%$/.test(cm[4]) ? parseFloat(cm[4]) / 100 : +cm[4]; if (a <= 0.01) return null; return [+(+cm[1]).toFixed(4), +(+cm[2]).toFixed(4), +(+cm[3]).toFixed(4), +a.toFixed(3)] }
    const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number)
    const a = p.length > 3 ? p[3] : 1
    if (a <= 0.01) return null
    return [+(p[0] / 255).toFixed(4), +(p[1] / 255).toFixed(4), +(p[2] / 255).toFixed(4), +a.toFixed(3)]
  }
  function shadow(s) {
    if (!s || s === 'none') return null
    const first = s.split(/,(?![^(]*\))/)[0]
    const c = first.match(/rgba?\([^)]+\)/); const nums = first.replace(/rgba?\([^)]+\)/, '').trim().split(/\s+/).map(zp)
    if (first.indexOf('inset') >= 0) return null
    return { c: col(c && c[0]), x: nums[0] || 0, y: nums[1] || 0, b: nums[2] || 0, s: nums[3] || 0 }
  }
  function vis(el) {
    // 收合的 <details> 內容、content-visibility 隱藏的元素：瀏覽器沒畫出來就不要
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false
    // 只給螢幕報讀器的文字（sr-only：裁成 1px）畫面上看不到，不要
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return false
    const r = el.getBoundingClientRect()
    if (r.width <= 1.5 && r.height <= 1.5 && !(cs.overflow === 'visible' && el.children.length)) return false
    // 高度 0 但裡面有絕對定位內容的容器（例如編輯器的畫布外框）也要往下找
    return (r.width > 0.5 && r.height > 0.5) || (cs.overflow === 'visible' && el.children.length > 0)
  }
  // 字型：照網站實際用的字型家族（Figma 端用同名的 Google 字型重建，換行才會一樣）
  const FAMS = ['Noto Sans TC', 'Noto Serif TC', 'LXGW WenKai TC', 'Inter', 'JetBrains Mono']
  function fam(list) {
    for (const raw of String(list).split(',')) {
      const f = raw.trim().replace(/^['"]|['"]$/g, '')
      if (FAMS.indexOf(f) >= 0) return f
      if (/^Taipei Sans/.test(f)) return 'Noto Sans TC'
      if (/mono/i.test(f)) return 'JetBrains Mono'
      if (/^(Georgia|serif|Songti TC|PMingLiU)$/i.test(f)) return 'Noto Serif TC'
    }
    return 'Noto Sans TC'
  }
  function font(cs) {
    const w = +cs.fontWeight
    const f = { z: +zp(cs.fontSize).toFixed(2), w: w >= 800 ? 'x' : w >= 600 ? 'b' : w >= 500 ? 'm' : 'r', c: col(cs.color) }
    const ff = fam(cs.fontFamily); if (ff !== 'Noto Sans TC') f.ff = ff
    const sw = zp(cs.webkitTextStrokeWidth); if (sw > 0) f.st = { w: +sw.toFixed(2), c: col(cs.webkitTextStrokeColor) }
    const lh = cs.lineHeight === 'normal' ? null : zp(cs.lineHeight); if (lh) f.l = +lh.toFixed(2)
    const ls = zp(cs.letterSpacing); if (ls) f.k = +ls.toFixed(2)
    if (cs.textAlign === 'center' || cs.textAlign === 'right' || cs.textAlign === 'end') f.a = cs.textAlign === 'end' ? 'right' : cs.textAlign
    if (cs.textDecorationLine && cs.textDecorationLine.indexOf('underline') >= 0) f.u = 1
    if (cs.fontStyle === 'italic') f.i = 1
    return f
  }
  const INLINE = new Set(['inline', 'inline-block'])
  // 只有文字的行內元素（b、span、a…，沒有底色框線）→ 可以併進同一段文字
  function plainInline(el) {
    if (el.nodeType === 3) return true
    if (el.nodeType !== 1) return false
    const cs = getComputedStyle(el)
    if (el.tagName === 'BR') return true
    if (cs.display !== 'inline') return false
    if (col(cs.backgroundColor) || px(cs.borderTopWidth) || px(cs.borderBottomWidth) || px(cs.paddingLeft) > 1) return false
    if (/^(SVG|IMG|INPUT|SELECT|TEXTAREA|BUTTON)$/i.test(el.tagName)) return false
    for (const k of el.childNodes) if (!plainInline(k)) return false
    return true
  }
  // 段落換行位置：逐字量瀏覽器把它排在第幾行，換行處插入「\n」，Figma 端照同樣的位置斷行（字寬略有差異也不會多一個字或少一個字）
  function brokenText(k, cs, tr, out) {
    const raw = k.nodeValue, pre = /pre/.test(cs.whiteSpace)
    let buf = ''
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i], code = raw.charCodeAt(i)
      if (!pre && /[ \t\n\r\f]/.test(ch)) { if (buf.endsWith(' ') || buf.endsWith('\n') || (buf === '' && tr.sp)) continue; buf += ' '; tr.sp = true; continue }
      if (code >= 0xDC00 && code <= 0xDFFF) { buf += ch; continue }
      const rg = document.createRange(); rg.setStart(k, i); rg.setEnd(k, Math.min(raw.length, i + (code >= 0xD800 && code <= 0xDBFF ? 2 : 1)))
      const rr = [...rg.getClientRects()].find(r => r.width > 0.1)
      if (rr) {
        const cy = (rr.top + rr.bottom) / 2
        let li = tr.groups.findIndex(g => cy >= g.t - 1 && cy <= g.b + 1)
        if (li < 0) li = tr.cur
        if (tr.cur >= 0 && li > tr.cur) {
          buf = buf.replace(/ $/, '')
          if (!buf && out.length) out[out.length - 1].s = out[out.length - 1].s.replace(/ $/, '')
          if (pre) buf = buf.replace(/\n$/, '')
          buf += '\n'
        }
        if (li > tr.cur) tr.cur = li
      }
      buf += ch; tr.sp = false
    }
    return buf
  }
  function lineGroups(rects) {
    const rs = [...rects].filter(r => r.width > 0.1).sort((p, q) => p.top - q.top)
    const groups = []
    // 行高比字體內容區小（例如襯線體大標題 line-height 1.3）時，上下兩行的框會重疊，所以改看「整個框都往下移超過自己高度的六成」才算新的一行
    for (const r of rs) { const g = groups[groups.length - 1], k = 0.6 * r.height; if (g && !(r.top > g.t + k && r.bottom > g.b + k)) { g.b = Math.max(g.b, r.bottom) } else groups.push({ t: r.top, b: r.bottom }) }
    return groups
  }
  function segs(el, out, tr) {
    for (const k of el.childNodes) {
      if (k.nodeType === 3) {
        const cs = getComputedStyle(k.parentElement)
        let s = k.nodeValue
        if (tr) s = brokenText(k, cs, tr, out)
        else if (!/pre/.test(cs.whiteSpace)) s = s.replace(/[ \t\n\r\f]+/g, ' ')
        // text-transform（大寫、小寫、字首大寫）：照畫面上顯示的字
        if (cs.textTransform === 'uppercase') s = s.toUpperCase(); else if (cs.textTransform === 'lowercase') s = s.toLowerCase(); else if (cs.textTransform === 'capitalize') s = s.replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
        if (s) out.push({ s: deid(s), f: font(cs) })
      } else if (k.nodeType === 1) {
        if (k.tagName === 'BR') { out.push({ s: '\n', f: font(getComputedStyle(k.parentElement)) }); if (tr) { tr.cur++; tr.sp = false } }
        else if (vis(k) || getComputedStyle(k).display === 'inline') segs(k, out, tr)
      }
    }
    return out
  }
  function parseRG(str) {
      const g = str.match(/repeating-linear-gradient\((.*)\)/)
      if (g) {
        const parts = g[1].split(/,(?![^(]*\))/).map(x => x.trim())
        let ang = 180
        if (/deg/.test(parts[0])) ang = parseFloat(parts.shift())
        else if (/^to /.test(parts[0])) { const d = parts.shift(); ang = { 'to bottom': 180, 'to top': 0, 'to right': 90, 'to left': 270 }[d] || 180 }
        // 瀏覽器會把「顏色 0 40px」拆成兩個單點的色標：先攤平成 [顏色, 位置]，再把相鄰兩點之間當成一段色帶
        const pts = []
        for (const p0 of parts) {
          const cre = /rgba?\([^)]+\)|color\([^)]+\)|transparent/; const cm = p0.match(cre)
          const pos = p0.replace(cre, '').trim().split(/\s+/).filter(Boolean).map(v => parseFloat(v) * Z)
          const c = cm && cm[0] === 'transparent' ? [0, 0, 0, 0] : col(cm && cm[0])
          if (!pos.length) pos.push(pts.length ? pts[pts.length - 1][1] : 0)
          for (const v of pos) pts.push([c, v])
        }
        const stops = []
        for (let i = 0; i + 1 < pts.length; i++) { const [c, a] = pts[i], b = pts[i + 1][1]; if (b > a && c) stops.push({ c, a, b }) }
        const period = Math.max(...stops.map(x => x.b))
        if (period > 0) return { a: ang, s: stops.filter(x => x.c && x.b > x.a), p: +period.toFixed(2) }
      }
    return null
  }
  function textNode(el, rects, ox, oy, segList, src) {
    // 多行文字：重新收集片段，在瀏覽器實際換行的位置插入換行（單行、截斷的文字不用）
    if (src) { const gs = lineGroups(rects); if (gs.length > 1 && getComputedStyle(el).textOverflow !== 'ellipsis') segList = segs(src, [], { groups: gs, cur: -1, sp: false }) }
    // 合併相同樣式的片段、修剪頭尾空白
    const out = []
    for (const s of segList) {
      const last = out[out.length - 1]
      if (last && JSON.stringify(last.f) === JSON.stringify(s.f)) last.s += s.s
      else out.push({ s: s.s, f: s.f })
    }
    if (!out.length) return null
    // 頭尾空白保留：DOM 量到的寬度含這個空白，拿掉的話後面的元件會往左偏
    out.forEach(s => { s.s = s.s.replace(/ *\n */g, '\n') })
    const all = out.map(s => s.s).join('')
    if (!all.trim()) return null
    let L = 1e9, T = 1e9, R = -1e9, B = -1e9
    for (const r of rects) { if (r.width < 0.1) continue; L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom) }
    if (L > R) return null
    // 行數：依垂直範圍分群（同一行裡大小字的 top 不同，不能用 top 判斷）
    const rs = [...rects].filter(r => r.width > 0.1).sort((p, q) => p.top - q.top)
    const groups = []
    // 行高比字體內容區小（例如襯線體大標題 line-height 1.3）時，上下兩行的框會重疊，所以改看「整個框都往下移超過自己高度的六成」才算新的一行
    for (const r of rs) { const g = groups[groups.length - 1], k = 0.6 * r.height; if (g && !(r.top > g.t + k && r.bottom > g.b + k)) { g.b = Math.max(g.b, r.bottom) } else groups.push({ t: r.top, b: r.bottom }) }
    const lines = { size: groups.length }
    const n = { t: 'T', x: +(L - ox).toFixed(1), y: +(T - oy).toFixed(1), w: +(R - L).toFixed(1), h: +(B - T).toFixed(1), g: out }
    // CSS 截斷（text-overflow: ellipsis）：寬度只到容器內緣，Figma 端用「…」截斷
    {
      const cs0 = getComputedStyle(el)
      if (cs0.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        const er = el.getBoundingClientRect()
        const contentRight = er.right - zp(cs0.paddingRight) - zp(cs0.borderRightWidth)
        n.ell = 1; n.w = +Math.max(1, Math.min(n.w, contentRight - (ox + n.x))).toFixed(1)
        return n
      }
    }
    if (lines.size > 1 || all.indexOf('\n') >= 0) {
      n.wr = 1
      const cs = getComputedStyle(el)
      let lh = cs.lineHeight === 'normal' ? zp(cs.fontSize) * 1.448 : zp(cs.lineHeight)
      const first = [...rects].find(r => r.width > 0.1)
      const ch = first ? first.height : zp(cs.fontSize) * 1.448
      const nl = Math.max(lines.size, all.split('\n').length)
      n.lh = +lh.toFixed(2)
      // 可用寬度（文字起點到容器內緣）：Figma 端用它當換行寬度，換行位置才會跟 DEMO 一樣
      { const er = el.getBoundingClientRect(); let blk = el; while (blk && getComputedStyle(blk).display === 'inline') blk = blk.parentElement
        const br = blk.getBoundingClientRect(), bcs = getComputedStyle(blk)
        n.aw = +((br.right - zp(bcs.paddingRight) - zp(bcs.borderRightWidth)) - (ox + n.x)).toFixed(1)
        // 平均斷行（text-wrap: balance／pretty）：每行比可用寬度短，Figma 端要用實際寬度換行
        const tw = (getComputedStyle(blk).textWrapStyle || getComputedStyle(blk).textWrap || ''); if (/balance|pretty/.test(tw)) n.bal = 1 }
      n.y = +(T - oy - (lh - ch) / 2).toFixed(1)
      n.h = +(nl * lh).toFixed(1)
      n.nl = nl
      if (cs.textAlign === 'center' || cs.textAlign === 'right') n.ta = cs.textAlign
    }
    return n
  }
  function svgNode(el, ox, oy) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
    const c = el.cloneNode(true)
    c.setAttribute('width', r.width); c.setAttribute('height', r.height)
    if (!c.getAttribute('viewBox') && el.viewBox && el.viewBox.baseVal && el.viewBox.baseVal.width) {
      const v = el.viewBox.baseVal; c.setAttribute('viewBox', [v.x, v.y, v.width, v.height].join(' '))
    }
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    // CSS 變數（var(--key)）與樣式表蓋過的顏色，Figma 讀不到：逐個圖形寫回實際計算出來的顏色
    const os = [...el.querySelectorAll('*')], cl = [...c.querySelectorAll('*')]
    os.forEach((o, i) => {
      const k = cl[i]; if (!k) return
      const st = getComputedStyle(o)
      const hasVar = a => (o.getAttribute(a) || '').indexOf('var(') >= 0
      // rgba() 拆成顏色＋透明度屬性，Figma 的 SVG 匯入才會正確
      const put = (name, v) => {
        const m = /rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)/.exec(v)
        if (m) { k.setAttribute(name, 'rgb(' + m[1] + ',' + m[2] + ',' + m[3] + ')'); k.setAttribute(name + '-opacity', m[4].trim()) }
        else k.setAttribute(name, v)
      }
      if (['circle', 'rect', 'path', 'polygon', 'ellipse', 'line', 'polyline', 'text'].includes(o.tagName)) {
        if (hasVar('fill') || o.getAttribute('fill') !== null || st.fill !== 'rgb(0, 0, 0)') put('fill', st.fill === 'none' ? 'none' : st.fill)
        if (hasVar('stroke') || st.stroke !== 'none') put('stroke', st.stroke)
        if (st.stroke !== 'none' && st.strokeWidth) k.setAttribute('stroke-width', parseFloat(st.strokeWidth))
        if (st.opacity !== '1') k.setAttribute('opacity', st.opacity)
        if (o.tagName === 'text') k.setAttribute('font-family', 'Noto Sans TC')
      }
    })
    let s = c.outerHTML.replace(/currentColor/g, cs.color)
    if (!/fill=/.test(c.outerHTML.slice(0, 200)) && cs.fill && cs.fill !== 'rgb(0, 0, 0)') s = s.replace('<svg', '<svg fill="' + cs.fill + '"')
    if (cs.stroke && cs.stroke !== 'none' && !/stroke=/.test(c.outerHTML.slice(0, 200))) s = s.replace('<svg', '<svg stroke="' + cs.stroke + '"')
    const v = { t: 'V', x: +(r.left - ox).toFixed(1), y: +(r.top - oy).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), svg: s }
    // 絕對定位的圖示（輸入框裡的放大鏡等）：不參與排列、依 CSS 疊放規則畫在上面
    if (cs.position === 'absolute' || cs.position === 'fixed') v.abs = 1
    if (cs.position !== 'static') { const z = parseInt(cs.zIndex, 10); v.zo = isNaN(z) || z === 0 ? 2 : z < 0 ? 0 : 3 + Math.min(z, 9999) }
    if (+cs.opacity < 1) v.o = +(+cs.opacity).toFixed(2)
    return v
  }
  function label(el) {
    const t = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ')
    return deid(t).slice(0, 24)
  }
  function nameOf(el) {
    if (el.dataset && el.dataset.fname) return el.dataset.fname
    const tag = el.tagName
    if (tag === 'BUTTON' || (tag === 'A' && el.getAttribute('href'))) return '按鈕 · ' + (label(el) || el.id || 'icon')
    if (tag === 'INPUT') return (el.type === 'checkbox' ? '勾選框' : el.type === 'radio' ? '單選' : '輸入框') + (el.id ? ' · ' + el.id : '')
    if (tag === 'SELECT') return '下拉選單 · ' + label(el).slice(0, 12)
    if (tag === 'TABLE') return '表格'
    if (tag === 'TR') return '列'
    if (tag === 'TH' || tag === 'TD') return tag.toLowerCase()
    if (tag === 'HEADER') return '頁首'
    if (tag === 'FOOTER') return '頁尾'
    if (tag === 'NAV') return '導覽'
    if (tag === 'MAIN') return '主內容'
    const c = (el.className && typeof el.className === 'string') ? el.className.trim().split(/\s+/)[0] : ''
    const MAP = { brandbar: '頂部品牌列', tabbar: '底部導覽', statusbar: '狀態列', homebar: 'Home 指示條', body: '內容', pcard: '題本卡', bcover: '封面', pb: '卡片內容', acts: '按鈕組', sitefoot: '頁尾', lockup: '品牌標誌', secbar: '區塊標題', sechead: '段落標題', hero: '主視覺', chips: '標籤組', list: '清單', tiles: '功能磚', dark: '資訊卡', appbar: '標題列', footbar: '底部操作列', qopt: '選項', qbox: '選項組', fi: '輸入框', fl: '欄位標籤', sq: '勾選框', authhead: '品牌區', track: '進度條', sheet: '內容卡', 'sheet-wrap': '內容區', 'sheet-hd': '頁面標題', 'site-hd': '頁首', 'hd-top': '品牌列', 'hd-nav': '主選單', 'ft-main': '頁尾', 'ft-copy': '版權列', 'sec-title': '區塊標題', 'hero-carousel': '主視覺輪播', 'news-split': '最新消息', otable: '表格', dtable: '表格', 'course-sec': '課程專區', 'tab-pills': '分類頁籤', 'seg-tabs': '狀態頁籤', 'search-box': '搜尋列', 'f-select': '下拉選單', 'dash-wrap': '學員專區', dash: '學員專區', 'dash-side': '側欄', 'admin-wrap': '後台', 'admin-dash': '後台', 'admin-side': '後台側欄', 'admin-side-in': '側欄選單', 'admin-crumb': '麵包屑', 'admin-main': '後台內容', 'admin-mtab': '底部頁籤', who: '使用者', 'side-foot': '側欄底部', 'table-card': '表格卡', panel: '面板', 'demo-bar': '示範提示列', pnav: '分頁', 'mega': '下拉選單', scrim: '遮罩', dlg: '對話框', modal: '對話框', mb: '內容', mf: '按鈕列', card: '卡片', box: '區塊', note: '提示', chip: '標籤', pill: '標籤', btn: '按鈕', fld: '欄位', row: '列', grid2: '兩欄', kpi: 'KPI', tbl: '表格', zone: '放置區', seg: '分段切換', tabs: '頁籤', cb: '勾選項', in: '輸入框' }
    return MAP[c] || (c ? c : tag.toLowerCase())
  }
  function frameOf(el, ox, oy, depth) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
    const n = { t: 'F', n: nameOf(el), x: +(r.left - ox).toFixed(1), y: +(r.top - oy).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }
    if (el.dataset && el.dataset.hot) n.hot = el.dataset.hot
    if (el.dataset && el.dataset.ixk) n.ixk = el.dataset.ixk
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') n.dis = 1
    const bg = col(cs.backgroundColor); if (bg) n.bg = bg
    if (cs.backgroundImage && cs.backgroundImage.indexOf('repeating-linear-gradient') >= 0) {
      // 斜紋（衝堂標記等）：記下角度與每一段顏色的起訖 px，Figma 端畫成斜紋圖層
      const rg = parseRG(cs.backgroundImage); if (rg) n.rg = rg
    } else if (cs.backgroundImage && cs.backgroundImage.indexOf('linear-gradient') >= 0) {
      const g = cs.backgroundImage.match(/linear-gradient\((.*)\)/)
      if (g) {
        const parts = g[1].split(/,(?![^(]*\))/).map(x => x.trim())
        let ang = 180
        if (/deg/.test(parts[0])) ang = parseFloat(parts.shift())
        else if (/^to /.test(parts[0])) { const d = parts.shift(); ang = { 'to bottom': 180, 'to top': 0, 'to right': 90, 'to left': 270 }[d] || 180 }
        // 透明色標（transparent → rgba(0,0,0,0)）：用相鄰色標的顏色、透明度 0，漸層才會像瀏覽器一樣從透明淡入（例如輪播文字底下的暗色漸層）
        const raw = parts.map((p0, i) => { const cm = p0.match(/rgba?\([^)]+\)/); const pos = p0.replace(/rgba?\([^)]+\)/, '').trim(); const v = cm ? cm[0].replace(/rgba?\(|\)/g, '').split(',').map(Number) : null; return { c: col(cm && cm[0]), clear: !!(v && v.length > 3 && v[3] === 0), p: pos ? parseFloat(pos) / 100 : i / Math.max(parts.length - 1, 1) } })
        raw.forEach((x, i) => { if (!x.c && x.clear) { const nb = raw.slice(i + 1).concat(raw.slice(0, i).reverse()).find(y => y.c); if (nb) x.c = [nb.c[0], nb.c[1], nb.c[2], 0] } })
        const stops = raw.filter(x => x.c).map(x => ({ c: x.c, p: x.p }))
        if (stops.length >= 2) n.gr = { a: ang, s: stops }
      }
    }
    if (el.dataset && el.dataset.tile) { const t = JSON.parse(el.dataset.tile); n.tile = t }
    const bw = [zp(cs.borderTopWidth), zp(cs.borderRightWidth), zp(cs.borderBottomWidth), zp(cs.borderLeftWidth)].map(v => +v.toFixed(2))
    // 斜紋框線（border-image: repeating-linear-gradient）：每一邊畫成一條斜紋色帶
    let bands = null
    if (cs.borderImageSource && cs.borderImageSource.indexOf('repeating-linear-gradient') >= 0 && bw.some(v => v > 0)) {
      const rg = parseRG(cs.borderImageSource)
      if (rg) {
        const W = n.w, H = n.h, [t, rr, bb, l] = bw
        bands = [[0, 0, W, t], [W - rr, 0, rr, H], [0, H - bb, W, bb], [0, 0, l, H]].filter(b => b[2] > 0 && b[3] > 0)
          .map(([x, y, w, h]) => ({ t: 'F', n: '斜紋框線', x: +x.toFixed(1), y: +y.toFixed(1), w: +w.toFixed(1), h: +h.toFixed(1), abs: 1, rg }))
      }
    }
    if (bands) { /* 框線已經畫成色帶 */ } else if (bw.some(v => v > 0)) {
      const bc = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].map(col)
      const ci = bw.findIndex(v => v > 0)
      if (bc[ci]) { n.bw = bw; n.bc = bc[ci]; if (/dash/.test(cs.borderTopStyle + cs.borderLeftStyle)) n.bd = 1 }
    }
    const rad = [zp(cs.borderTopLeftRadius), zp(cs.borderTopRightRadius), zp(cs.borderBottomRightRadius), zp(cs.borderBottomLeftRadius)].map(v => +v.toFixed(2))
    if (rad.some(v => v > 0)) n.r = rad.map(v => Math.min(v, Math.min(r.width, r.height) / 2))
    const sh = shadow(cs.boxShadow); if (sh && sh.c) n.sh = sh
    const bf = (cs.backdropFilter || cs.webkitBackdropFilter || '').match(/blur\(([\d.]+)px\)/); if (bf) n.bb = +bf[1]
    if (+cs.opacity < 1) n.o = +(+cs.opacity).toFixed(2)
    if (cs.overflow !== 'visible' || cs.overflowX !== 'visible') n.clip = 1
    if (depth > 0 && (cs.position === 'absolute' || cs.position === 'fixed')) n.abs = 1
    // 疊放順序（CSS 規則）：負 z-index 最底、一般元素、有定位的元素（依 DOM 順序）、正 z-index 最上
    if (depth > 0 && cs.position !== 'static') { const z = parseInt(cs.zIndex, 10); n.zo = isNaN(z) || z === 0 ? 2 : z < 0 ? 0 : 3 + Math.min(z, 9999) }
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2) n.sy = 1
    if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) n.sx = 1
    const tag = el.tagName
    // 原生表單元件
    // 自訂樣式的開關（appearance: none 的 checkbox，圓點用 ::after 畫）：照實際的底色、圓角與圓點位置畫
    if (tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio') && (cs.appearance === 'none' || cs.webkitAppearance === 'none')) {
      const kids = []
      for (const ps of ['::before', '::after']) {
        const p = getComputedStyle(el, ps)
        if (!p.content || p.content === 'none' || p.display === 'none') continue
        const w = zp(p.width), h = zp(p.height); if (!w || !h) continue
        let tx = 0, ty = 0; const m = (p.transform || '').match(/matrix\(([^)]+)\)/); if (m) { const v = m[1].split(',').map(Number); tx = v[4]; ty = v[5] }
        const k = { t: 'F', n: '開關圓點', x: +(zp(p.left) + zp(cs.borderLeftWidth) + tx).toFixed(1), y: +(zp(p.top) + zp(cs.borderTopWidth) + ty).toFixed(1), w: +w.toFixed(1), h: +h.toFixed(1), abs: 1 }
        const b = col(p.backgroundColor); if (b) k.bg = b
        const rr = zp(p.borderTopLeftRadius); if (rr) k.r = [rr, rr, rr, rr].map(v => Math.min(v, w / 2))
        const sh = shadow(p.boxShadow); if (sh && sh.c) k.sh = sh
        kids.push(k)
      }
      if (kids.length) n.c = kids
      n.n = el.type === 'checkbox' ? '開關' : '選項'
      return n
    }
    if (tag === 'INPUT' && el.type === 'range') {
      const min = +el.min || 0, max = el.max === '' ? 100 : +el.max, v = +el.value
      n.k = 'range'; n.pct = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0
      n.ac = col(cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : 'rgb(0, 117, 255)')
      return n
    }
    if (tag === 'INPUT' && el.type === 'color') {
      n.k = 'color'; n.sw = el.value
      n.pl = +zp(cs.paddingLeft).toFixed(1); n.pt = +zp(cs.paddingTop).toFixed(1)
      return n
    }
    if (tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
      n.k = el.type; if (el.checked) n.on = 1; if (el.disabled) n.dis = 1
      return n
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      n.k = tag === 'SELECT' ? 'select' : 'input'
      let v = tag === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].text : '') : (el.type === 'password' ? (el.value ? '•'.repeat(Math.min(el.value.length, 16)) : '') : el.value)
      let ph = false
      if (!v && el.placeholder) { v = el.placeholder; ph = true }
      if (tag === 'INPUT' && (el.type === 'datetime-local' || el.type === 'time')) {
        n.dt = 1; ph = false
        const fmtT = (t) => { const [h, m] = t.split(':').map(Number); return (h < 12 ? '上午 ' : '下午 ') + String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0') + ':' + String(m).padStart(2, '0') }
        if (el.type === 'time') v = el.value ? fmtT(el.value) : '-- --:--'
        else if (el.value) { const [d0, t0] = el.value.split('T'); v = d0.replace(/-/g, '/') + ' ' + fmtT(t0) } else v = '年/月/日 -- --:--'
      }
      if (tag === 'INPUT' && el.type === 'date') {
        // 日期欄：照台灣使用者的瀏覽器（繁體中文）顯示「年/月/日」與日曆圖示
        n.dt = 1
        if (el.value) { const [Y, M, D] = el.value.split('-'); v = Y + '/' + M + '/' + D; ph = false } else { v = '年/月/日'; ph = false }
      }
      const f = font(cs)
      if (ph) f.c = col(getComputedStyle(el, '::placeholder').color) || [0.55, 0.58, 0.62, 1]
      n.v = deid(v || ''); n.f = f
      n.pl = +zp(cs.paddingLeft).toFixed(1); n.pr = +zp(cs.paddingRight).toFixed(1)
      if (el.disabled || el.readOnly) n.dis = 1
      return n
    }
    if (tag === 'IMG') {
      n.k = 'photo'; n.src = el.currentSrc || el.src; n.fit = getComputedStyle(el).objectFit || 'fill'
      return n
    }
    if (depth > 60) return n
    // 子節點
    const kids = []
    const childNodes = [...el.childNodes]
    // 一段文字中間夾著連結（「……在「導覽列」管理」）：整段當成一個文字圖層，換行才會跟網頁一樣（連結的熱區併入整段）
    // 絕對定位的子層（提示框左邊的圖示等）不算在段落裡，另外擺
    const isAbs = k => k.nodeType === 1 && /absolute|fixed/.test(getComputedStyle(k).position)
    const absNodes = childNodes.filter(isAbs), flowNodes = childNodes.filter(k => !isAbs(k))
    const mixed = flowNodes.some(k => k.nodeType === 3 && k.nodeValue.trim())
    let allPlain = flowNodes.length && flowNodes.every(k => plainInline(k) && (mixed || !(k.dataset && k.dataset.hot))) && flowNodes.some(k => k.nodeType === 3 ? k.nodeValue.trim() : (k.innerText || '').trim())
    // 同一行混了不同字級（例如 137 / 200）→ 不合併，各自照實際位置擺
    if (allPlain) { const sz = new Set(segs({ childNodes: flowNodes }, []).filter(x => x.s.trim()).map(x => x.f.z)); if (sz.size > 1) allPlain = false }
    if (allPlain) {
      const range = document.createRange()
      if (absNodes.length) { range.setStartBefore(flowNodes[0]); range.setEndAfter(flowNodes[flowNodes.length - 1]) } else range.selectNodeContents(el)
      const tn = textNode(el, range.getClientRects(), r.left, r.top, segs({ childNodes: flowNodes }, []), { childNodes: flowNodes })
      if (tn) kids.push(tn)
      for (const k of absNodes) {
        if (k.dataset && k.dataset.skip) continue
        if (k.tagName === 'svg' || k.tagName === 'SVG') { if (vis(k)) kids.push(svgNode(k, r.left, r.top)); continue }
        if (vis(k)) kids.push(frameOf(k, r.left, r.top, depth + 1))
      }
    } else {
      for (const k of childNodes) {
        if (k.nodeType === 3) {
          if (!k.nodeValue.trim()) continue
          const range = document.createRange(); range.selectNodeContents(k)
          const tn = textNode(el, range.getClientRects(), r.left, r.top, segs({ childNodes: [k] }, []), { childNodes: [k] })
          if (tn) kids.push(tn)
        } else if (k.nodeType === 1) {
          if (k.dataset && k.dataset.skip) continue
          if (k.tagName === 'svg' || k.tagName === 'SVG') { if (vis(k)) kids.push(svgNode(k, r.left, r.top)); continue }
          if (!vis(k)) continue
          const cks = getComputedStyle(k)
          if (cks.display === 'inline' && plainInline(k) && !k.dataset.hot) {
            const range = document.createRange(); range.selectNodeContents(k)
            const tn = textNode(k, range.getClientRects(), r.left, r.top, segs(k, []), k)
            if (tn) kids.push(tn)
          } else kids.push(frameOf(k, r.left, r.top, depth + 1))
        }
      }
    }
    if (bands) kids.unshift(...bands)
    // 疊放順序：排在所有一般元素前面的絕對定位元素（背景圖、遮罩）放最底層，其餘絕對定位元素放最上層
    if (kids.length) {
      const key = k => (k.zo === undefined ? 1 : k.zo)
      n.c = kids.map((k, i) => [k, i]).sort((a, b) => key(a[0]) - key(b[0]) || a[1] - b[1]).map(x => x[0])
      for (const k of n.c) { if (key(k) === 0) k.under = 1; delete k.zo }
    }
    // 漸層字（background-clip: text）：漸層畫在文字上，不是外框的底色
    if (n.gr && /text/.test(cs.webkitBackgroundClip || cs.backgroundClip || '')) {
      const tg = n.gr; delete n.gr
      const walk = k => { if (k.t === 'T') k.g.forEach(s => { s.f = { ...s.f, gr: tg } }); (k.c || []).forEach(walk) }
      ;(n.c || []).forEach(walk)
    }
    return n
  }
  return {
    deid,
    grab(el, opts) {
      opts = opts || {}
      Z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1
      const r = el.getBoundingClientRect()
      const root = frameOf(el, r.left, r.top, 0)
      root.x = 0; root.y = 0
      return root
    }
  }
})()

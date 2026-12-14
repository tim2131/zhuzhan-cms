// 修訂比較：把 HTML 轉成文字段落（div、圖說、連結裡的字也算），再逐字比對
const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,figcaption,blockquote,summary,td,th,dt,dd,pre,button,a,span.zz-kicker,.zz-file-name,cite,label'

export function htmlToLines(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out: string[] = []
  const seen = new Set<Element>()
  doc.body.querySelectorAll(`${BLOCK},div`).forEach((el) => {
    // 只取最內層有文字的區塊，避免同一段字算兩次
    if ([...el.querySelectorAll(`${BLOCK},div`)].some((c) => c.textContent?.trim())) {
      // div 本身直接含文字節點（不在子元素裡）也要算
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim()
      if (own) out.push(own)
      return
    }
    if (seen.has(el)) return
    seen.add(el)
    const t = el.textContent?.replace(/\s+/g, ' ').trim()
    if (t) out.push(t)
  })
  doc.body.querySelectorAll('img[alt]').forEach((img) => { const a = img.getAttribute('alt')?.trim(); if (a) out.push(`［圖片：${a}］`) })
  return out
}

type Op = { t: 'eq' | 'add' | 'del'; v: string }
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): Op[] & { _?: never } {
  const n = a.length, m = b.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: Op[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (eq(a[i], b[j])) { out.push({ t: 'eq', v: String(a[i]) }); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', v: String(a[i]) }); i++ }
    else { out.push({ t: 'add', v: String(b[j]) }); j++ }
  }
  while (i < n) out.push({ t: 'del', v: String(a[i++]) })
  while (j < m) out.push({ t: 'add', v: String(b[j++]) })
  return out
}
const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh-Hant', { granularity: 'word' }) : null
const words = (s: string) => (seg ? [...seg.segment(s)].map((x) => x.segment) : [...s])

export interface DiffLine { kind: 'eq' | 'add' | 'del' | 'mod'; parts: Op[] }
/** 先比段落，被改的段落（刪一段、加一段相鄰）再逐字比 */
export function diffHtml(oldHtml: string, newHtml: string): DiffLine[] {
  const ops = lcs(htmlToLines(oldHtml), htmlToLines(newHtml), (x, y) => x === y)
  const out: DiffLine[] = []
  for (let k = 0; k < ops.length; k++) {
    const o = ops[k], n = ops[k + 1]
    if (o.t === 'del' && n?.t === 'add') {
      const a = words(o.v), b = words(n.v)
      out.push({ kind: 'mod', parts: a.length * b.length > 400_000 ? [{ t: 'del', v: o.v }, { t: 'add', v: n.v }] : merge(lcs(a, b, (x, y) => x === y)) })
      k++
    } else out.push({ kind: o.t, parts: [o] })
  }
  return out
}
const merge = (ops: Op[]) => ops.reduce<Op[]>((acc, o) => { const l = acc[acc.length - 1]; if (l && l.t === o.t) l.v += o.v; else acc.push({ ...o }); return acc }, [])

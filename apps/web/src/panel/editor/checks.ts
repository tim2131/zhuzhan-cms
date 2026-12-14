// 發布前檢查：無障礙（WCAG 2.1 AA 常見問題）與內容完整度。用和瀏覽器相同的 HTML5 解析
export interface Check { level: 'error' | 'warn' | 'info'; text: string; selector?: string }

export function runChecks(html: string, opts: { title: string; seoDescription?: string; kind: string; hasFeatured?: boolean }): Check[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out: Check[] = []
  const imgs = [...doc.querySelectorAll('img')]
  const noAlt = imgs.filter((i) => !i.hasAttribute('alt'))
  if (noAlt.length) out.push({ level: 'error', text: `有 ${noAlt.length} 張圖片沒有替代文字。請描述圖片內容；純裝飾的圖片可以在替代文字填空白。` })
  const bgHero = [...doc.querySelectorAll<HTMLElement>('[data-zz-c="hero"]')].filter((h) => !h.querySelector('h1,h2,h3'))
  if (bgHero.length) out.push({ level: 'warn', text: '背景圖文區塊沒有標題，報讀軟體的使用者會不知道這一區在講什麼。' })
  // 標題層級：頁面標題是 h1，內容從 h2 開始，不能跳級
  const hs = [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => Number(h.tagName[1]))
  if (hs.includes(1)) out.push({ level: 'warn', text: '內容裡有「標題 1」。頁面標題已經是標題 1，內容請從標題 2 開始。' })
  for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 1) { out.push({ level: 'warn', text: `標題層級跳級（標題 ${hs[i - 1]} 後面直接接標題 ${hs[i]}），請改成依序排列。` }); break }
  const links = [...doc.querySelectorAll('a')]
  const empty = links.filter((a) => !a.textContent?.trim() && !a.querySelector('img[alt]:not([alt=""])') && !a.getAttribute('aria-label'))
  if (empty.length) out.push({ level: 'error', text: `有 ${empty.length} 個連結沒有文字，報讀軟體會念不出要連去哪裡。` })
  const vague = links.filter((a) => /^(點這裡|按這裡|點此|請點|更多|click here|more)$/i.test(a.textContent?.trim() ?? ''))
  if (vague.length) out.push({ level: 'warn', text: `有 ${vague.length} 個連結文字是「點這裡」「更多」這類說不清楚的字，建議寫出連結目的，例如「下載報名表」。` })
  const placeholder = links.filter((a) => a.getAttribute('href') === '#' && a.matches('.zz-btn,.zz-link,.zz-file'))
  if (placeholder.length) out.push({ level: 'warn', text: `有 ${placeholder.length} 個按鈕或連結還沒設定網址（連到 #）。` })
  const frames = [...doc.querySelectorAll('iframe')].filter((f) => !f.getAttribute('title'))
  if (frames.length) out.push({ level: 'warn', text: '有影片或嵌入內容沒有標題。' })
  const videos = [...doc.querySelectorAll('video')].filter((v) => !v.querySelector('track[kind="captions"],track[kind="subtitles"]'))
  if (videos.length) out.push({ level: 'info', text: '影片沒有字幕檔；有對白的影片建議加上字幕。' })
  const tables = [...doc.querySelectorAll('table')].filter((t) => !t.querySelector('th'))
  if (tables.length) out.push({ level: 'warn', text: '表格沒有標題列，報讀軟體無法對應欄位名稱。' })
  const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id)
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
  if (dup.length) out.push({ level: 'warn', text: `有重複的 ID（${[...new Set(dup)].slice(0, 3).join('、')}），可能影響錨點連結與無障礙。` })
  if (!doc.body.textContent?.trim() && !imgs.length && !doc.querySelector('[data-zz]')) out.push({ level: 'error', text: '內容是空的。' })
  if (opts.kind !== 'template' && !opts.seoDescription) out.push({ level: 'info', text: '還沒有填 SEO 描述，搜尋結果會自動擷取內文開頭。' })
  if (opts.kind === 'post' && !opts.hasFeatured) out.push({ level: 'info', text: '沒有精選圖片，文章卡片會顯示空白底色。' })
  if (opts.title.length > 60) out.push({ level: 'info', text: '標題超過 60 字，在搜尋結果和卡片上會被截斷。' })
  return out
}

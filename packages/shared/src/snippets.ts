// 設計片段：不用會寫 CSS 也能一鍵加上的造型。全部用主題變數（--zz-primary 等）寫，換顏色、換風格都會跟著變。
// 片段在「進階 CSS」裡用註解標記頭尾，後台才認得出哪些已經加了、可以再一鍵拿掉；標記中間的內容仍然可以手動改。

export type SnippetGroup = '標題' | '卡片' | '背景與分隔' | '文字' | '按鈕與圖片' | '選單與頁尾'
export interface Snippet { key: string; name: string; group: SnippetGroup; desc: string; css: string }

export const SNIPPET_GROUPS: SnippetGroup[] = ['標題', '卡片', '背景與分隔', '文字', '按鈕與圖片', '選單與頁尾']

export const SNIPPETS: Snippet[] = [
  // ---------------------------------------------------------------- 標題
  { key: 'section-number', name: '區塊編號', group: '標題', desc: '大標題區塊自動編上 01、02…，加一條細線，像雜誌的章節。', css: `
main { counter-reset: zz-sec; }
.zz-display-block { position: relative; padding-top: 28px; border-top: 1px solid var(--zz-text); }
.zz-display-block::before { counter-increment: zz-sec; content: counter(zz-sec, decimal-leading-zero); position: absolute; top: 12px; right: 0; font-family: var(--zz-font-heading); font-size: clamp(3rem, 9vw, 7rem); line-height: 1; color: transparent; -webkit-text-stroke: 1px var(--zz-text); opacity: .28; pointer-events: none; }` },
  { key: 'heading-bar', name: '標題色條', group: '標題', desc: '每個區塊標題下面加一小段主色短線。', css: `
.zz-cards-head h2::after, .zz-heading h2::after { content: ''; display: block; width: 40px; height: 3px; background: var(--zz-primary); margin-top: 14px; }
.zz-heading.zz-center h2::after { margin-inline: auto; }
.zz-cta .zz-heading h2::after { background: currentColor; }` },
  { key: 'eyebrow-chip', name: '色塊小標', group: '標題', desc: '標題上方的英文小標改成實心色塊，像演出海報的標籤。', css: `
.zz-eyebrow, .zz-cards-head .zz-kick { display: inline-block; background: var(--zz-primary); color: var(--zz-on-primary); padding: 3px 9px; letter-spacing: .12em; }` },
  { key: 'poster-title', name: '海報大字', group: '標題', desc: '主視覺標題放大到海報尺寸，字距收緊。', css: `
.zz-hero h2, .zz-hero h1 { font-size: clamp(2.8rem, 9vw, 6.5rem); line-height: .95; letter-spacing: -.03em; }` },

  // ---------------------------------------------------------------- 卡片
  { key: 'card-rule', name: '雜誌卡片', group: '卡片', desc: '文章卡片拿掉外框與圓角，只留上方粗線，滑過時標題加底線。', css: `
.zz-post { border: 0; border-top: 3px solid var(--zz-text); border-radius: 0; background: transparent; }
.zz-post:hover { box-shadow: none; transform: none; }
.zz-post:hover .zz-post-title { text-decoration: underline; text-underline-offset: 4px; }
.zz-post-body { padding: 16px 0 0; }
.zz-post-img { border-radius: 0; }` },
  { key: 'card-ticket', name: '票根卡片', group: '卡片', desc: '文章卡片做成票根：圖片和文字之間有撕線與半圓缺口。', css: `
.zz-post { overflow: visible; }
.zz-post-img { border-radius: var(--zz-radius) var(--zz-radius) 0 0; }
.zz-post-body { position: relative; border-top: 2px dashed var(--zz-border); padding-top: 20px; }
.zz-post-body::before, .zz-post-body::after { content: ''; position: absolute; top: -11px; width: 20px; height: 20px; border-radius: 50%; background: var(--zz-bg); }
.zz-post-body::before { left: -11px; } .zz-post-body::after { right: -11px; }` },
  { key: 'card-dashed', name: '手作虛線框', group: '卡片', desc: '卡片、評語框改成虛線，帶一點手作感。', css: `
.zz-post, .zz-say, .zz-card { border-style: dashed; border-width: 1.5px; }` },
  { key: 'card-lift', name: '滑過浮起', group: '卡片', desc: '卡片滑過時往上浮、出現柔和陰影。', css: `
.zz-post, .zz-card, .zz-plan { transition: transform .25s ease, box-shadow .25s ease; }
.zz-post:hover, .zz-card:hover, .zz-plan:hover { transform: translateY(-4px); box-shadow: 0 18px 40px -22px rgba(0,0,0,.35); }` },

  // ---------------------------------------------------------------- 背景與分隔
  { key: 'bg-dots', name: '點陣格線背景', group: '背景與分隔', desc: '整個網站鋪上淡淡的主色點陣，像方格紙。', css: `
.zz-site { background-image: radial-gradient(color-mix(in srgb, var(--zz-primary) 16%, transparent) 1px, transparent 1px); background-size: 22px 22px; }` },
  { key: 'bg-paper', name: '紙張紋理', group: '背景與分隔', desc: '背景加上細密的紙纖維點紋。', css: `
.zz-site { background-image: radial-gradient(color-mix(in srgb, var(--zz-text) 7%, transparent) 1px, transparent 1px); background-size: 6px 6px; }` },
  { key: 'hero-glow', name: '主視覺光暈', group: '背景與分隔', desc: '左右分欄主視覺的後面加一團主色漸層光。', css: `
.zz-hero-split { position: relative; isolation: isolate; }
.zz-hero-split::before { content: ''; position: absolute; inset: -12% 35% 6% -18%; background: radial-gradient(closest-side, color-mix(in srgb, var(--zz-primary) 30%, transparent), transparent); z-index: -1; pointer-events: none; }` },
  { key: 'divider-wave', name: '波浪分隔', group: '背景與分隔', desc: '淡色區塊的上緣變成圓弧波浪。', css: `
.zz-tone-soft { position: relative; }
.zz-tone-soft::before { content: ''; position: absolute; left: 0; right: 0; top: -12px; height: 12px; background: radial-gradient(circle at 12px 12px, var(--zz-surface) 11px, transparent 12px) 0 0 / 24px 12px repeat-x; }` },
  { key: 'divider-hazard', name: '斜紋警示條', group: '背景與分隔', desc: '全幅主視覺的底部加一條主色斜紋，像舞台邊的警示線。', css: `
.zz-hero::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 14px; background: repeating-linear-gradient(-45deg, var(--zz-primary) 0 14px, var(--zz-bg) 14px 28px); }` },
  { key: 'brand-stripes', name: '品牌色斜紋區塊', group: '背景與分隔', desc: '主色區塊（行動呼籲等）鋪上同色系的寬斜紋。', css: `
.zz-tone-brand { background: repeating-linear-gradient(-45deg, var(--zz-primary) 0 40px, color-mix(in srgb, var(--zz-primary) 88%, #000) 40px 80px); }` },

  // ---------------------------------------------------------------- 文字
  { key: 'text-gradient', name: '漸層大標', group: '文字', desc: '主視覺大標題用主色到輔助色的漸層。', css: `
.zz-hero-split .zz-display, .zz-display-block .zz-display { background: linear-gradient(90deg, var(--zz-text), var(--zz-primary) 60%, var(--zz-secondary)); -webkit-background-clip: text; background-clip: text; color: transparent !important; }` },
  { key: 'mono-numbers', name: '等寬數字', group: '文字', desc: '數據區的數字改成等寬字並加上漸層，看起來像儀表板。', css: `
.zz-stat strong { font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; background: linear-gradient(90deg, var(--zz-primary), var(--zz-accent)); -webkit-background-clip: text; background-clip: text; color: transparent; }` },
  { key: 'caption-label', name: '展籤式圖說', group: '文字', desc: '圖片說明改成斜體小字，左邊一條主色線，像美術館的展籤。', css: `
.zz-figure figcaption, .zz-gallery figcaption { font-style: italic; font-size: .82em; border-left: 2px solid var(--zz-primary); padding-left: 8px; }` },

  // ---------------------------------------------------------------- 按鈕與圖片
  { key: 'btn-offset', name: '錯位陰影按鈕', group: '按鈕與圖片', desc: '按鈕右下多一層實心陰影，按下去會往下沉。', css: `
.zz-btn { box-shadow: 3px 3px 0 var(--zz-text); }
.zz-btn:hover { transform: translate(-1px, -1px); box-shadow: 4px 4px 0 var(--zz-text); }
.zz-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--zz-text); }` },
  { key: 'img-arch', name: '拱窗形圖片', group: '按鈕與圖片', desc: '主視覺與商品圖片的上緣變成拱窗。', css: `
.zz-hero-img { border-radius: 240px 240px var(--zz-radius) var(--zz-radius); aspect-ratio: 4 / 5; }
.zz-product img { border-radius: 999px 999px var(--zz-radius) var(--zz-radius); }` },
  { key: 'price-tag', name: '價格吊牌', group: '按鈕與圖片', desc: '商品價格做成歪一點的膠囊吊牌。', css: `
.zz-product strong { display: inline-block; font-family: var(--zz-font-heading); background: var(--zz-accent); color: #fff; padding: 2px 12px; border-radius: 999px; transform: rotate(-3deg); }` },

  // ---------------------------------------------------------------- 選單與頁尾
  { key: 'nav-rule', name: '選單粗底線', group: '選單與頁尾', desc: '選單下緣改成文字色的粗線，品牌名用標題字型。', css: `
.zz-nav { border-bottom: 2px solid var(--zz-text); }
.zz-brand { font-family: var(--zz-font-heading); font-size: 1.35em; letter-spacing: .04em; }` },
  { key: 'nav-glass', name: '毛玻璃選單', group: '選單與頁尾', desc: '選單半透明、背後模糊，捲動時看得到後面的內容。', css: `
/* 模糊效果放在 ::before，避免手機版側邊選單被限制在選單列裡 */
.zz-nav { background: transparent !important; isolation: isolate; }
.zz-nav:not(.is-sticky) { position: relative; }
.zz-nav::before { content: ''; position: absolute; inset: 0; z-index: -1; background: color-mix(in srgb, var(--zz-bg) 72%, transparent); -webkit-backdrop-filter: saturate(1.6) blur(14px); backdrop-filter: saturate(1.6) blur(14px); }` },
  { key: 'footer-brand', name: '主色頁尾', group: '選單與頁尾', desc: '頁尾改用網站的文字色當底，和整體配色一致。', css: `
.zz-footer { background: var(--zz-text); color: color-mix(in srgb, var(--zz-bg) 78%, transparent); }
.zz-footer h3 { color: var(--zz-bg); }
.zz-footer a { color: color-mix(in srgb, var(--zz-bg) 78%, transparent) !important; }` },
]

const open = (k: string) => `/* ▼ 片段：${k}`
const close = (k: string) => `/* ▲ 片段結束：${k} */`
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const blockRe = (k: string) => new RegExp(`\\n?${esc(open(k))}[^\\n]*\\*/[\\s\\S]*?${esc(close(k))}\\n?`)

/** 一個片段寫進 CSS 的樣子（頭尾有標記，中間可以手動改） */
export function snippetBlock(s: Snippet) {
  return `${open(s.key)}｜${s.name}（可以改，整段刪掉或在後台關掉都可以） */\n${s.css.trim()}\n${close(s.key)}`
}
export const hasSnippet = (css: string, key: string) => css.includes(open(key))
export function addSnippet(css: string, key: string) {
  const s = SNIPPETS.find((x) => x.key === key)
  if (!s || hasSnippet(css, key)) return css
  // 片段放在最前面一段，使用者自己寫的 CSS 留在後面，才蓋得過片段
  const head = css.match(/^(?:\/\* ▼ 片段：[\s\S]*?\/\* ▲ 片段結束：[^*]*\*\/\n*)*/)?.[0] ?? ''
  return (head.trimEnd() + (head ? '\n\n' : '') + snippetBlock(s) + '\n\n' + css.slice(head.length).trimStart()).trimEnd() + '\n'
}
export function removeSnippet(css: string, key: string) {
  return css.replace(blockRe(key), '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '')
}
/** 組合：多個片段＋本站專屬 CSS */
export function composeCss(keys: string[], own = '') {
  let css = own.trim() ? own.trim() + '\n' : ''
  for (const k of keys) css = addSnippet(css, k)
  return css
}

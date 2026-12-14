// 元件的 HTML 結構：編輯器（元件管理、區塊版型）、示範資料、前台共用同一份，確保編輯器看到的就是前台
// 約定：每個元件最外層有 data-zz-c="元件代碼"；動態元件（資料由後台帶入）另有 data-zz="代碼" 與 data-props（JSON）

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const props = (o: Record<string, unknown>) => esc(JSON.stringify(o))

export const B = {
  section: (inner: string, o: { tone?: 'plain' | 'soft' | 'brand'; id?: string } = {}) =>
    `<section data-zz-c="section" class="zz-section${o.tone && o.tone !== 'plain' ? ' zz-tone-' + o.tone : ''}"${o.id ? ` id="${o.id}"` : ''}><div class="zz-container">${inner}</div></section>`,
  container: (inner: string) => `<div data-zz-c="container" class="zz-container">${inner}</div>`,
  themeSection: (inner: string) => `<section data-zz-c="theme-section" class="zz-section zz-tone-brand"><div class="zz-container">${inner}</div></section>`,
  cols: (cells: string[], ratio: '1' | '2' | '3' | '37' = cells.length === 3 ? '3' : cells.length === 2 ? '2' : '1') =>
    `<div data-zz-c="col-${ratio}" class="zz-row zz-row-${ratio}">${cells.map((c) => `<div class="zz-col">${c}</div>`).join('')}</div>`,
  heading: (title: string, text = '', level: 2 | 3 = 2, align: 'left' | 'center' = 'left') =>
    `<div data-zz-c="heading" class="zz-heading${align === 'center' ? ' zz-center' : ''}"><h${level}>${title}</h${level}>${text ? `<p>${text}</p>` : ''}</div>`,
  text: (html: string) => `<div data-zz-c="text" class="zz-text">${html}</div>`,
  link: (label: string, href = '#') => `<a data-zz-c="link" class="zz-link" href="${href}">${label}</a>`,
  linkBlock: (inner: string, href = '#') => `<a data-zz-c="link-block" class="zz-link-block" href="${href}">${inner}</a>`,
  quote: (text: string, cite = '') => `<blockquote data-zz-c="quote" class="zz-quote"><p>${text}</p>${cite ? `<cite>${cite}</cite>` : ''}</blockquote>`,
  code: (code: string) => `<pre data-zz-c="code" class="zz-code"><code>${esc(code)}</code></pre>`,
  html: (html: string) => `<div data-zz-c="html" class="zz-html">${html}</div>`,
  button: (label: string, href = '#', style: 'primary' | 'outline' | 'light' = 'primary') => `<a data-zz-c="button" class="zz-btn zz-btn-${style}" href="${href}">${label}</a>`,
  buttons: (btns: string[]) => `<div class="zz-btns">${btns.join('')}</div>`,
  figure: (src: string, alt: string, caption = '') => `<figure data-zz-c="figure" class="zz-figure"><img src="${src}" alt="${esc(alt)}">${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`,
  mediaText: (src: string, alt: string, title: string, text: string, o: { reverse?: boolean; btn?: string } = {}) =>
    `<div data-zz-c="media-text" class="zz-media-text${o.reverse ? ' zz-reverse' : ''}"><div class="zz-mt-media"><img src="${src}" alt="${esc(alt)}"></div><div class="zz-mt-body"><h2>${title}</h2><p>${text}</p>${o.btn ?? ''}</div></div>`,
  hero: (src: string, title: string, text: string, btns = '', o: { kicker?: string; align?: 'left' | 'center' } = {}) =>
    `<section data-zz-c="hero" class="zz-hero${o.align === 'center' ? ' zz-center' : ''}" style="background-image:url(${src})"><div class="zz-hero-inner zz-container">${o.kicker ? `<span class="zz-kicker">${o.kicker}</span>` : ''}<h2>${title}</h2><p>${text}</p>${btns}</div></section>`,
  gallery: (imgs: [string, string][]) => `<div data-zz-c="gallery" class="zz-gallery">${imgs.map(([s, a]) => `<figure><img src="${s}" alt="${esc(a)}"><figcaption>${a}</figcaption></figure>`).join('')}</div>`,
  video: (url: string, title: string) => `<div data-zz-c="video" class="zz-video"><iframe src="${url}" title="${esc(title)}" loading="lazy" allowfullscreen></iframe></div>`,
  map: (q: string, title: string) => `<div data-zz-c="map" class="zz-map" data-q="${esc(q)}" title="${esc(title)}"><div class="zz-map-ph"><span class="zz-map-pin"></span><strong>${esc(title)}</strong><span>${esc(q)}</span></div></div>`,
  audio: (src: string, title: string) => `<figure data-zz-c="audio" class="zz-audio"><figcaption>${title}</figcaption><audio controls src="${src}"></audio></figure>`,
  file: (name: string, href: string, size: string) => `<a data-zz-c="file" class="zz-file" href="${href}" download><span class="zz-file-ico">PDF</span><span class="zz-file-name">${name}</span><span class="zz-file-size">${size}</span></a>`,
  accordion: (items: [string, string][]) => `<div data-zz-c="accordion" class="zz-accordion">${items.map(([q, a]) => `<details><summary>${q}</summary><div class="zz-acc-body"><p>${a}</p></div></details>`).join('')}</div>`,
  tabs: (items: [string, string][]) => `<div data-zz-c="tabs" class="zz-tabs"><div class="zz-tab-list" role="tablist">${items.map(([t], i) => `<button type="button" role="tab" aria-selected="${i === 0}" class="zz-tab${i === 0 ? ' is-active' : ''}">${t}</button>`).join('')}</div>${items.map(([, c], i) => `<div role="tabpanel" class="zz-tab-panel"${i === 0 ? '' : ' hidden'}>${c}</div>`).join('')}</div>`,
  /* 動態元件：前台依 data-props 取資料渲染 */
  postCards: (o: { category?: string; count?: number; title?: string; subtitle?: string; more?: string; moreHref?: string; cols?: number } = {}) =>
    `<div data-zz-c="post-cards" data-zz="post-cards" data-props="${props({ category: o.category ?? '', count: o.count ?? 6, title: o.title ?? '最新文章', subtitle: o.subtitle ?? 'LATEST POSTS', more: o.more ?? '看更多', moreHref: o.moreHref ?? '#', cols: o.cols ?? 3 })}"></div>`,
  banner: (feedId: number | null, o: { height?: number } = {}) => `<div data-zz-c="banner" data-zz="banner" data-props="${props({ feed: feedId, autoplay: true, height: o.height ?? 420, dots: 'line', arrows: true })}"></div>`,
  marquee: (feedId: number | null) => `<div data-zz-c="marquee" data-zz="marquee" data-props="${props({ feed: feedId, pause: true, seconds: 24, direction: 'left' })}"></div>`,
  navbar: (navId: number | null, o: { theme?: 'dark' | 'light' | 'transparent'; search?: boolean; sticky?: boolean } = {}) =>
    `<div data-zz-c="navbar" data-zz="navbar" data-props="${props({ nav: navId, theme: o.theme ?? 'light', sticky: o.sticky ?? true, align: 'right', mobile: 'drawer', search: o.search ?? true })}"></div>`,
  siteNews: (o: { count?: number } = {}) => `<div data-zz-c="site-news" data-zz="site-news" data-props="${props({ title: '各館最新消息', count: o.count ?? 6, cols: 3 })}"></div>`,
  viewCounter: () => `<div data-zz-c="view-counter" data-zz="view-counter" data-props="${props({ prefix: '瀏覽', suffix: '次' })}"></div>`,
  search: () => `<form data-zz-c="search" class="zz-search" role="search" action="/search"><label class="zz-sr" for="zz-q">搜尋</label><input id="zz-q" name="q" type="search" placeholder="搜尋關鍵字"><button type="submit">搜尋</button></form>`,
}

/* ------------------------------------------------------------ 組合區塊：用基本元件組成，在編輯器裡每一塊都能改 */
const box = (cls: string, inner: string) => `<div class="${cls}">${inner}</div>`
export const X = {
  /** 左右分割主視覺：左文右圖 */
  heroSplit: (src: string, alt: string, kicker: string, title: string, text: string, btns = '') =>
    B.section(`<div data-zz-c="col-2" class="zz-row zz-row-2 zz-hero-split"><div class="zz-col"><span class="zz-eyebrow">${kicker}</span><h1 class="zz-display">${title}</h1><p class="zz-lead">${text}</p>${btns}</div><div class="zz-col"><img class="zz-hero-img" src="${src}" alt="${esc(alt)}"></div></div>`),
  /** 大字標題（雜誌風） */
  display: (kicker: string, title: string, text = '') => B.section(`<div class="zz-display-block"><span class="zz-eyebrow">${kicker}</span><h2 class="zz-display">${title}</h2>${text ? `<p class="zz-lead">${text}</p>` : ''}</div>`),
  stats: (items: [string, string][], tone?: 'soft' | 'brand') => B.section(`<div class="zz-stats">${items.map(([n, l]) => box('zz-stat', `<strong>${n}</strong><span>${l}</span>`)).join('')}</div>`, { tone }),
  steps: (title: string, items: [string, string, string][]) => B.section(B.heading(title, '', 2) + `<ol class="zz-steps">${items.map(([when, t, d]) => `<li><span class="zz-step-when">${when}</span><h3>${t}</h3><p>${d}</p></li>`).join('')}</ol>`),
  team: (title: string, items: [string, string, string, string][]) => B.section(B.heading(title, '', 2, 'center') + `<div class="zz-team">${items.map(([src, n, r, d]) => box('zz-person', `<img src="${src}" alt="${esc(n)}"><h3>${n}</h3><span>${r}</span><p>${d}</p>`)).join('')}</div>`),
  pricing: (title: string, items: [string, string, string, string[], boolean?][]) => B.section(B.heading(title, '', 2, 'center') + `<div class="zz-pricing">${items.map(([n, price, unit, feats, em]) => box(`zz-plan${em ? ' zz-plan-em' : ''}`, `<h3>${n}</h3><p class="zz-price"><strong>${price}</strong><span>${unit}</span></p><ul>${feats.map((f) => `<li>${f}</li>`).join('')}</ul>${B.button('選擇方案', '#', em ? 'primary' : 'outline')}`)).join('')}</div>`, { tone: 'soft' }),
  logos: (title: string, names: string[]) => B.section(`<p class="zz-logos-title">${title}</p><div class="zz-logos">${names.map((n) => `<span>${n}</span>`).join('')}</div>`),
  quotes: (items: [string, string, string][]) => B.section(`<div class="zz-quotes">${items.map(([q, n, r]) => `<figure class="zz-say"><blockquote>${q}</blockquote><figcaption><b>${n}</b><span>${r}</span></figcaption></figure>`).join('')}</div>`, { tone: 'soft' }),
  cta: (title: string, text: string, btn: string, href = '#') => B.themeSection(`<div class="zz-cta">${B.heading(title, text, 2)}${B.buttons([B.button(btn, href, 'light')])}</div>`),
  contact: (rows: [string, string][], mapQ: string) => B.section(B.cols([`<div class="zz-contact">${B.heading('聯絡資訊', '', 2)}<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`, B.map(mapQ, '位置地圖')], '2')),
  products: (title: string, items: [string, string, string, string][]) => B.section(B.heading(title, '', 2) + `<div class="zz-products">${items.map(([src, n, price, d]) => `<a class="zz-product" href="#"><img src="${src}" alt="${esc(n)}"><h3>${n}</h3><p>${d}</p><strong>${price}</strong></a>`).join('')}</div>`),
}

/** 區塊版型庫（內建）：各種網站都用得到的組合 */
export const BUILTIN_LAYOUTS: { key: string; name: string; category: string; desc: string; html: string }[] = [
  { key: 'hero', name: '主視覺：滿版背景圖', category: '主視覺', desc: '背景大圖、標題、說明與按鈕', html: B.hero('/seed/banner-1.jpg', '把重要的事放在第一眼', '一句話說明這一頁要做什麼，再給訪客下一步。', B.buttons([B.button('立即了解', '#'), B.button('聯絡我們', '#', 'light')]), { kicker: 'WELCOME' }) },
  { key: 'hero-split', name: '主視覺：左右分割', category: '主視覺', desc: '左邊大標題、右邊圖片，適合品牌與產品', html: X.heroSplit('/seed/news-1.jpg', '主視覺圖片', 'NEW', '一句有力量的主標題', '用兩三行說清楚你提供什麼、給誰用。', B.buttons([B.button('開始使用', '#'), B.button('了解更多', '#', 'outline')])) },
  { key: 'display', name: '大字標題', category: '主視覺', desc: '雜誌風的大標與引言', html: X.display('CHAPTER 01', '大字標題，<br>讓版面有節奏', '一段引言，帶出這一區的主題。') },
  { key: 'features', name: '三欄重點', category: '內容', desc: '三個重點並排', html: B.section(B.heading('提供的服務', '用三個重點說清楚。', 2, 'center') + B.cols([B.heading('重點一', '一句話說明。', 3), B.heading('重點二', '一句話說明。', 3), B.heading('重點三', '一句話說明。', 3)])) },
  { key: 'stats', name: '數據亮點', category: '內容', desc: '三到四個大數字', html: X.stats([['30', '天展期'], ['12', '位藝術家'], ['8', '處展點'], ['免費', '入場']]) },
  { key: 'steps', name: '時間軸／步驟', category: '內容', desc: '依序排列的流程或時程', html: X.steps('活動時程', [['STEP 1', '線上報名', '填寫表單並收到確認信。'], ['STEP 2', '現場報到', '活動當天出示確認信。'], ['STEP 3', '開始參加', '依照指示入場。']]) },
  { key: 'team', name: '團隊介紹', category: '內容', desc: '成員照片、職稱與介紹', html: X.team('我們的團隊', [['/seed/news-5.jpg', '成員姓名', '職稱', '一句話介紹。'], ['/seed/news-6.jpg', '成員姓名', '職稱', '一句話介紹。'], ['/seed/news-7.jpg', '成員姓名', '職稱', '一句話介紹。']]) },
  { key: 'faq', name: '常見問題', category: '內容', desc: '可展開的問答清單', html: B.section(B.heading('常見問題', '', 2, 'center') + B.accordion([['如何申請？', '請填寫線上表單並上傳文件。'], ['多久會有結果？', '一般於 7 個工作天內回覆。'], ['可以修改已送出的申請嗎？', '審核前可以撤回後重新送出。']])) },
  { key: 'pricing', name: '方案價格', category: '商業', desc: '三欄方案比較', html: X.pricing('選擇適合的方案', [['基本', 'NT$0', '／月', ['1 個網站', '基本元件', 'Email 支援']], ['專業', 'NT$990', '／月', ['3 個網站', '全部元件', '修訂版本 50 份'], true], ['企業', '洽詢', '', ['不限網站數', '專人導入', 'SLA 保證']]]) },
  { key: 'products', name: '商品卡片', category: '商業', desc: '圖片、名稱、價格', html: X.products('精選商品', [['/seed/news-2.jpg', '商品名稱', 'NT$480', '一句話介紹。'], ['/seed/news-4.jpg', '商品名稱', 'NT$680', '一句話介紹。'], ['/seed/news-6.jpg', '商品名稱', 'NT$320', '一句話介紹。']]) },
  { key: 'logos', name: '合作夥伴', category: '商業', desc: '一排合作單位名稱', html: X.logos('合作夥伴', ['甲山設計', '乙川文化', '丙海基金會', '丁原科技', '戊林出版']) },
  { key: 'quotes', name: '使用者回饋', category: '商業', desc: '兩到三則引言', html: X.quotes([['這裡放一段使用者的回饋。', '姓名', '身分'], ['這裡放另一段回饋。', '姓名', '身分']]) },
  { key: 'cta', name: '行動呼籲', category: '行銷', desc: '一句話加一個按鈕', html: X.cta('準備好開始了嗎？', '有任何問題都可以和我們聯繫。', '聯絡我們') },
  { key: 'contact', name: '聯絡資訊＋地圖', category: '行銷', desc: '地址、電話、時間與地圖', html: X.contact([['地址', '請輸入地址'], ['電話', '(02) 0000-0000'], ['時間', '週二至週日 10:00–18:00']], '台北車站') },
  { key: 'post-row', name: '最新文章', category: '文章', desc: '三張最新文章卡片，自動帶入', html: B.section(B.postCards({ count: 3 })) },
]

/** 整頁範本：新增頁面時可以直接套用，再拖拉修改 */
export const PAGE_STARTERS: { key: string; name: string; desc: string; html: string }[] = [
  { key: 'company', name: '企業首頁', desc: '主視覺、服務、數據、回饋、行動呼籲', html: X.heroSplit('/seed/news-1.jpg', '主視覺', 'SINCE 2016', '把複雜的事，做得簡單', '我們協助團隊建立好用、好維護的數位服務。', B.buttons([B.button('預約諮詢', '#'), B.button('看看案例', '#', 'outline')])) + BUILTIN_LAYOUTS[3].html + X.stats([['120+', '合作客戶'], ['98%', '續約率'], ['24h', '回覆時間']], 'soft') + BUILTIN_LAYOUTS[11].html + BUILTIN_LAYOUTS[12].html },
  { key: 'event', name: '活動頁', desc: '主視覺、亮點、時程、常見問題、報名', html: BUILTIN_LAYOUTS[0].html + BUILTIN_LAYOUTS[4].html + BUILTIN_LAYOUTS[5].html + BUILTIN_LAYOUTS[7].html + X.cta('名額有限，現在就報名', '報名後會收到確認信。', '立即報名') },
  { key: 'product', name: '產品介紹', desc: '分割主視覺、特色、方案、問答', html: BUILTIN_LAYOUTS[1].html + BUILTIN_LAYOUTS[3].html + BUILTIN_LAYOUTS[8].html + BUILTIN_LAYOUTS[7].html },
  { key: 'portfolio', name: '作品集', desc: '大字標題、作品圖庫、聯絡', html: X.display('SELECTED WORKS', '近期作品') + B.section(B.gallery([['/seed/news-1.jpg', '作品一'], ['/seed/news-4.jpg', '作品二'], ['/seed/news-5.jpg', '作品三'], ['/seed/news-6.jpg', '作品四'], ['/seed/news-7.jpg', '作品五'], ['/seed/news-2.jpg', '作品六']])) + BUILTIN_LAYOUTS[12].html },
  { key: 'about', name: '關於我們', desc: '大字標題、圖文、時間軸、團隊', html: X.display('ABOUT', '關於我們') + B.section(B.mediaText('/seed/about.jpg', '辦公室', '我們是誰', '用一段話介紹你們的起源與想做的事。')) + X.steps('一路走來', [['2016', '成立', '從三個人的小團隊開始。'], ['2020', '擴編', '搬到現在的辦公室。'], ['2026', '下一步', '持續把事情做好。']]) + BUILTIN_LAYOUTS[6].html },
  { key: 'contact', name: '聯絡我們', desc: '標題、聯絡資訊、地圖、常見問題', html: X.display('CONTACT', '聯絡我們', '歡迎來信或來電。') + BUILTIN_LAYOUTS[13].html + BUILTIN_LAYOUTS[7].html },
]

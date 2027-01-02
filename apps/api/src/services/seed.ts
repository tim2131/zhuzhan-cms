// 每個訪客沙盒的示範資料：同一個後台做出三種不同類型與風格的網站
// 主站台「港町美術館」（文化機構・編輯雜誌風）＋子站台「港町表演廳」（活動售票・夜間展演）＋「港町選物」（生活品牌・溫暖生活）
// 機構、人物、作品、獎項全部虛構
import bcrypt from 'bcryptjs'
import type { PoolConnection } from 'mysql2/promise'
import { B, composeCss, COMPONENTS, DEFAULT_THEME, DEFAULT_USER_SETTINGS, DEFAULT_WEB_SETTINGS, DEMO_PASSWORD, PAGE_STARTERS, THEME_PRESETS, X, type ThemeSettings } from '@zz/shared'
import { config } from '../config'
import { exec, q } from '../db/pool'
import { cleanBody, cleanCss } from '../lib/sanitize'

export const BCRYPT_COST = config.isTest ? 4 : 12
let demoHash: Promise<string> | null = null
export const getDemoHash = () => (demoHash ??= bcrypt.hash(DEMO_PASSWORD, BCRYPT_COST))

const DAY = 86400e3
const rand = (n: number, s: number) => { const x = Math.sin(n * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x) }
/** 過去的時間：offset 天前的 h 點，若在未來則改成幾分鐘前 */
const past = (offset: number, h = 10, k = 0) => { const d = new Date(Date.now() - offset * DAY); d.setUTCHours(h - 8, Math.floor(rand(offset, h) * 59), 0, 0); return new Date(Math.min(+d, Date.now() - (k + 1) * 4 * 60e3)) }
const ymd = (d: Date) => d.toISOString().slice(0, 10)
// 示範內容也經過同一套淨化，和使用者存檔的結果一致（重新存檔不會多出版本）
const body = (html: string, css = '') => JSON.stringify(cleanBody({ html, css }))
const preset = (key: string, extra: Partial<ThemeSettings> = {}): ThemeSettings => {
  const p = THEME_PRESETS.find((x) => x.key === key)!.theme
  return { ...DEFAULT_THEME, ...p, colors: { ...DEFAULT_THEME.colors, ...p.colors }, font: { ...DEFAULT_THEME.font, ...p.font }, heading: { ...DEFAULT_THEME.heading, ...p.heading }, button: { ...DEFAULT_THEME.button, ...p.button }, ...extra } as ThemeSettings
}

/* ------------------------------------------------------------ 每個站台的專屬設計（寫在「全站樣式」的進階 CSS，後台可以改） */
const CSS = {
  editorial: composeCss(['section-number', 'heading-bar', 'card-rule', 'caption-label', 'nav-rule'], "/* ── 本站專屬：雜誌編排（片段之外，只有這個網站用的樣式） ── */\n.zz-post-title { font-family: var(--zz-font-heading); font-size: 1.2em; }\n.zz-slide-cap { font-family: var(--zz-font-heading); font-size: clamp(1.3rem, 3vw, 2.2rem); background: linear-gradient(transparent, rgba(20,20,20,.78)); }\n.zz-marquee { background: var(--zz-text); border: 0; }\n.zz-marquee .zz-marquee-run span, .zz-marquee .zz-marquee-run a { color: var(--zz-surface); }\n.zz-marquee-btn { background: transparent; color: var(--zz-surface); border-color: #555; }\n.zz-stats { border-top: 3px solid var(--zz-text); }\n.zz-stat strong { font-family: var(--zz-font-heading); font-weight: 400; }\n.zz-news-list .src { font-family: var(--zz-font-heading); }\n.zz-steps li::before { border-radius: 0; background: var(--zz-primary); }\n/* 頁尾：米色紙底、上方粗線，像雜誌的版權頁 */\n.zz-footer { background: var(--zz-surface); color: var(--zz-text); border-top: 3px solid var(--zz-text); }\n.zz-footer h3 { color: var(--zz-text); font-family: var(--zz-font-heading); font-size: 1.15em; }\n.zz-footer a { color: var(--zz-text) !important; }\n.zz-footer a:hover { color: var(--zz-primary) !important; }\n.zz-copy { border-top-color: var(--zz-border); opacity: .8; }\n"),
  stage: composeCss(['poster-title', 'eyebrow-chip', 'divider-hazard', 'card-ticket', 'brand-stripes'], "/* ── 本站專屬：演出海報 ── */\n.zz-hero::before { background: linear-gradient(180deg, rgba(10,10,10,.3), rgba(10,10,10,.9)); }\n.zz-kicker { border-color: var(--zz-primary); color: var(--zz-primary); letter-spacing: .3em; }\n.zz-cards-head h2 { font-size: clamp(2rem, 5vw, 3.4rem); letter-spacing: -.02em; }\n.zz-post { background: #24221e; border: 0; }\n.zz-post-body { border-top-color: #57524a; }\n.zz-post-body::before, .zz-post-body::after { width: 22px; height: 22px; top: -12px; }\n.zz-post-title { font-size: 1.25em; font-weight: 900; }\n.zz-post-meta .cat { color: var(--zz-primary); }\n.zz-post:hover { box-shadow: 0 0 0 2px var(--zz-primary); }\n.zz-stat strong { color: var(--zz-primary); font-weight: 900; font-size: clamp(2.6rem, 6vw, 4.2rem); }\n.zz-steps li::before { border-radius: 0; transform: rotate(45deg); }\n.zz-plan-em { box-shadow: 0 0 0 4px color-mix(in srgb, var(--zz-primary) 20%, transparent), 0 24px 48px -20px color-mix(in srgb, var(--zz-primary) 45%, transparent); }\n.zz-cta .zz-heading h2 { color: #121212; } .zz-cta .zz-heading p { color: #121212cc; }\n/* 頁尾：黑底，上緣一條斜紋 */\n.zz-footer { background: #0a0a0a; border-top: 10px solid transparent; border-image: repeating-linear-gradient(-45deg, var(--zz-primary) 0 10px, #0a0a0a 10px 20px) 10; }\n"),
  warm: composeCss(['bg-paper', 'divider-wave', 'img-arch', 'price-tag', 'btn-offset', 'card-dashed'], "/* ── 本站專屬：手作溫度 ── */\n.zz-eyebrow::before { content: '✿ '; }\n.zz-display, .zz-heading h2, .zz-cards-head h2 { color: var(--zz-primary); }\n.zz-say { background: var(--zz-bg); }\n.zz-say blockquote::before { color: var(--zz-accent); }\n/* 頁尾：深棕底，上緣波浪 */\n.zz-footer { position: relative; background: var(--zz-primary); margin-top: 24px; }\n.zz-footer::before { content: ''; position: absolute; left: 0; right: 0; top: -12px; height: 12px; background: radial-gradient(circle at 12px 12px, var(--zz-primary) 11px, transparent 12px) 0 0 / 24px 12px repeat-x; }\n"),
  tech: composeCss(['bg-dots', 'hero-glow', 'text-gradient', 'mono-numbers', 'nav-glass', 'card-lift'], "/* ── 本站專屬：科技產品 ── */\n.zz-eyebrow { font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; letter-spacing: .06em; background: var(--zz-surface); color: var(--zz-primary); padding: 4px 12px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--zz-primary) 25%, transparent); }\n.zz-card { background: var(--zz-bg); box-shadow: 0 1px 2px rgba(15,23,42,.06), 0 16px 32px -20px rgba(15,23,42,.25); }\n/* Bento 方格：第一張卡片放大、填滿漸層 */\n@media (min-width: 901px) { .zz-tone-soft .zz-row-3 { grid-template-columns: 2fr 1fr 1fr; } }\n.zz-tone-soft .zz-row-3 .zz-col:first-child .zz-card { background: linear-gradient(135deg, var(--zz-primary), var(--zz-secondary)); border: 0; }\n.zz-tone-soft .zz-row-3 .zz-col:first-child .zz-card :is(h3, p) { color: #fff; }\n.zz-stats { border-top: 0; gap: 16px; }\n.zz-stat { border: 1px solid var(--zz-border); border-radius: var(--zz-radius); padding: 20px; background: var(--zz-bg); }\n.zz-logos span { font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-weight: 500; }\n.zz-plan-em { background: linear-gradient(180deg, var(--zz-surface), var(--zz-bg)); }\n/* 頁尾：深藍黑，上緣一條漸層光 */\n.zz-footer { background: #0b1020; border-top: 2px solid transparent; border-image: linear-gradient(90deg, var(--zz-primary), var(--zz-secondary), var(--zz-accent)) 1; }\n"),
}

/* ------------------------------------------------------------ 站台 */
const SITES = [
  { code: 'main', name: '港町美術館', desc: '港町美術館官方網站：展覽、活動、參觀資訊與教育推廣', main: 1, owner: 'rescue@harbor-museum.example', theme: preset('editorial', { css: CSS.editorial }) },
  { code: 'hall', name: '港町表演廳', desc: '港町表演廳：音樂、戲劇與舞蹈節目，線上購票資訊', main: 0, owner: 'hall@harbor-museum.example', theme: preset('stage', { motion: { preset: 'zoom', speed: 'normal', onScroll: true }, css: CSS.stage }) },
  { code: 'shop', name: '港町選物', desc: '港町選物：美術館商店與咖啡，把展覽帶回家', main: 0, owner: 'shop@harbor-museum.example', theme: preset('warm', { motion: { preset: 'fade', speed: 'slow', onScroll: true }, css: CSS.warm }) },
  { code: 'archive', name: '港町數位典藏', desc: '港町數位典藏：4,200 件館藏的線上資料庫，開放研究與教學使用', main: 0, owner: 'archive@harbor-museum.example', theme: preset('tech', { motion: { preset: 'fade-up', speed: 'fast', onScroll: true }, css: CSS.tech }) },
  { code: 'en', name: 'Harbor Museum of Art', desc: 'Harbor Museum of Art: exhibitions, events and visitor information', main: 0, owner: 'en@harbor-museum.example', theme: preset('editorial', { css: CSS.editorial }), lang: 'en' },
] as { code: string; name: string; desc: string; main: number; owner: string; theme: ThemeSettings; lang?: string }[]

/* ------------------------------------------------------------ 主站台文章 */
const POSTS: [string, string, string, number, number, string[]][] = [
  // 分類代稱, 標題, 摘要, 幾天前, 圖片編號, 標籤
  ['exhibition', '「海與光：港町當代藝術特展」正式開幕', '十二位藝術家以港口的光線、潮汐與航道為題，展出繪畫、裝置與聲音作品。', 1, 1, ['特展']],
  ['latest-news', '連續假期開館時間調整', '連假期間延長開放至晚上 8 點，週一照常開館。', 3, 2, ['公告']],
  ['activity', '2027 港町光影藝術節　志工招募中', '藝術節期間需要導覽、引導與活動協助志工，完成培訓可獲服務證明。', 4, 3, ['藝術節']],
  ['education', '週末親子工作坊：用色塊畫一座港口', '從館藏作品出發，帶孩子用剪紙與色塊拼出自己的港口，適合 5–10 歲。', 6, 5, ['親子', '工作坊']],
  ['exhibition', '「線的日常」館藏素描展　延長展期', '因觀眾反應熱烈，素描收藏展延長三個月。', 8, 8, ['常設展']],
  ['activity', '策展人導覽：「海與光」的幕後', '策展人帶你看展覽從提案、選件到布展的過程，限額 40 名。', 10, 4, ['導覽', '講座']],
  ['latest-news', '港町美術館獲「年度公共建築設計獎」', '修復後的倉庫群與新展廳獲年度公共建築設計獎（虛構獎項），評審肯定其友善動線。', 13, 6, ['公告']],
  ['announcement', '無障礙服務升級：口述影像導覽上線', '常設展新增口述影像導覽與觸摸展件，視障朋友可免費預約。', 15, 7, ['無障礙', '導覽']],
  ['education', '教師研習：美術館裡的跨領域課程', '帶老師設計結合藝術、歷史與科學的參觀課程，提供教案下載。', 19, 2, ['講座']],
  ['exhibition', '「港口的一百種藍」館藏特選展', '從館藏中挑出一百件以藍色為主的作品，看港口在不同年代的樣子。', 2, 4, ['常設展']],
  ['latest-news', '館藏數位典藏　線上免費開放', '首批 1,200 件館藏高解析圖像上線，可在網站上放大觀看。', 22, 3, ['免費']],
]

/* ------------------------------------------------------------ 主站台頁面 HTML */
const HOME = (bannerId: number, marqueeId: number) => [
  B.banner(bannerId, { height: 520 }),
  B.marquee(marqueeId),
  X.display('ON VIEW', '這個月，<br>在港町看展', '從港口的光線到日常的線條，三檔展覽同時展出。週三全天免費入館。'),
  B.section(B.postCards({ category: 'exhibition', count: 3, title: '正在展出', subtitle: 'EXHIBITIONS', more: '全部展覽', moreHref: '/news?category=exhibition' })),
  X.stats([['1987', '年開館'], ['4,200', '件典藏'], ['18', '檔年度展覽'], ['週三', '免費入館']]),
  B.section(B.mediaText('/seed/about.jpg', '港町美術館的長型建築外觀插畫，入口是一道朱紅色的門', '一座倉庫改建的美術館', '1920 年代的港口倉庫群，在 1987 年改建成美術館。保留磚牆與鋸齒屋頂，讓自然光照進展廳。', { btn: B.button('規劃你的參觀', '/visit') }), { tone: 'soft' }),
  B.section(B.postCards({ category: 'latest-news', count: 3, title: '最新消息', subtitle: 'NEWS', more: '更多消息', moreHref: '/news' })),
  B.section(B.siteNews({ count: 4 })),
  X.cta('2027 港町光影藝術節', '三十個夜晚，八處展點，港邊整排倉庫都會亮起來。', '看藝術節', '/festival'),
].join('')

const ABOUT = [
  X.display('ABOUT', '一座港口的記憶，<br>成為大家的美術館', '港町美術館是虛構的示範美術館，用來展示築站可以做出什麼樣的網站。'),
  B.section(B.mediaText('/seed/about.jpg', '美術館建築外觀插畫', '建築', '保留原本倉庫的磚牆與木構，新增的玻璃展廳讓展覽與港景連在一起。全館動線無階梯，所有展廳都有無障礙座椅。'), { tone: 'soft' }),
  X.steps('館史', [['1923', '港口倉庫落成', '作為貨運倉庫使用將近六十年。'], ['1987', '改建開館', '市民連署保留倉庫，改建為美術館。'], ['2019', '新展廳啟用', '玻璃展廳與親子藝術教室完工。'], ['2026', '數位典藏上線', '首批館藏高解析圖像開放線上觀看。']]),
  X.team('館員', [['/seed/news-5.jpg', '許明哲', '館長', '在港町長大，相信美術館是城市的客廳。'], ['/seed/news-7.jpg', '邱雅琳', '策展人', '「海與光」特展策展人。'], ['/seed/news-6.jpg', '鄭以安', '教育推廣', '設計親子工作坊與校外教學。']]),
  B.section(B.quote('美術館不是把作品關起來的地方，而是讓人重新看見城市的地方。', '館長 許明哲')),
].join('')

const VISIT = [
  X.display('VISIT', '參觀資訊'),
  B.section(B.cols([
    `<div class="zz-card">${B.heading('開放時間', '', 3)}${B.text('<p>週二至週日 10:00–18:00<br>週五、週六延長至 21:00<br>週一休館（國定假日照常開放）</p>')}</div>`,
    `<div class="zz-card">${B.heading('票價', '', 3)}${B.text('<ul><li>全票 NT$150</li><li>優待票 NT$80（學生、65 歲以上）</li><li>身心障礙者與一位陪同者免費</li><li>每週三全天免費</li></ul>')}</div>`,
    `<div class="zz-card">${B.heading('導覽', '', 3)}${B.text('<p>每天 11:00、15:00 有定時導覽，在一樓服務台集合。團體導覽請提前兩週預約。</p>')}</div>`,
  ])),
  B.section(B.cols([B.heading('交通', '捷運港町站 2 號出口步行 5 分鐘。<br>公車 12、36 路「美術館」站下車。<br>館內設有 40 個汽車位與自行車停車架。', 2), B.map('港町美術館', '美術館位置地圖')]), { tone: 'soft' }),
  B.section(B.heading('無障礙服務', '', 2) + B.accordion([['行動不便', '全館無階梯，服務台可借輪椅與助行器。'], ['視覺障礙', '提供口述影像導覽與觸摸展件，請提前三天預約。'], ['聽覺障礙', '定時導覽可預約手語翻譯；影片作品皆有字幕。'], ['導盲犬與服務犬', '歡迎陪同入館。']])),
].join('')

const FAQ = B.section(B.heading('常見問題', '找不到答案時，歡迎來電或寫信給我們', 2, 'center') + B.accordion([
  ['可以拍照嗎？', '大部分展品可以拍照，請不要使用閃光燈與自拍棒；標示禁止拍攝的作品除外。'],
  ['可以帶飲料進展廳嗎？', '展廳內不能飲食，一樓咖啡廳與戶外座位區可以。'],
  ['有寄物服務嗎？', '一樓有免費置物櫃，大型行李可以寄放在服務台。'],
  ['校外教學怎麼預約？', '請在參觀日兩週前填寫線上預約表單，我們會安排導覽員。'],
]))
const CONTACT = X.display('CONTACT', '聯絡我們', '有任何問題都歡迎聯繫，我們會在兩個工作天內回覆。') + X.contact([['地址', '港町市港濱路 1 號'], ['電話', '(07) 000-1987'], ['信箱', 'hello@harbor-museum.example'], ['服務時間', '週二至週日 10:00–18:00']], '港町美術館')

/** 頁尾「網站資訊」的三個頁面：大標＋逐條說明 */
const policy = (kicker: string, title: string, lead: string, items: [string, string][], tail: string) =>
  X.display(kicker, title, lead) + B.section(B.text(items.map(([t, d]) => `<h3>${t}</h3>${d}`).join(''))) + B.section(B.text(tail), { tone: 'soft' })
const POLICY_TAIL = '<p>有任何疑問，請寫信到 hello@harbor-museum.example，或在開館時間來電 (07) 000-1987。</p><p>最後更新：2026 年 12 月</p>'
const PRIVACY = policy('PRIVACY', '隱私權政策', '我們只留下提供服務需要的資料，並說清楚用在哪裡、留多久。', [
  ['我們蒐集哪些資料', '<ul><li>預約導覽、報名活動時填寫的姓名、電話與信箱</li><li>來信詢問的內容</li><li>瀏覽網站時的一般連線記錄，不含可以辨識個人的資訊</li></ul>'],
  ['資料用在哪裡', '<p>用來處理預約、回覆詢問、通知活動異動，以及統計參觀人次。我們不會出售或交換您的資料。</p>'],
  ['保存多久', '<p>預約與報名資料在活動結束後保存六個月，之後刪除；來信保存一年。</p>'],
  ['Cookie', '<p>網站只使用維持瀏覽功能所需的 Cookie，不放廣告追蹤。</p>'],
  ['您的權利', '<p>您可以隨時要求查詢、更正或刪除自己的資料，我們會在十個工作天內處理。</p>'],
], POLICY_TAIL)
const SECURITY = policy('SECURITY', '資訊安全政策', '保護觀眾資料與館藏數位檔案，是美術館日常工作的一部分。', [
  ['傳輸與儲存', '<p>全站使用加密連線，密碼以不可還原的方式儲存，備份檔案另行加密保存。</p>'],
  ['權限管理', '<p>館員依工作需要取得權限，管理者帳號需要兩步驟驗證；離職當天停用帳號。</p>'],
  ['記錄與檢查', '<p>後台的登入與異動都會留下記錄，每季檢查一次帳號與權限。</p>'],
  ['發現問題時', '<p>如果您發現網站有安全疑慮，請寫信告訴我們，我們會在三個工作天內回覆處理進度。</p>'],
], POLICY_TAIL)
const ACCESSIBILITY = policy('ACCESSIBILITY', '無障礙聲明', '我們希望每個人都能順利查到展覽資訊、安排參觀。', [
  ['我們做了什麼', '<ul><li>所有功能都可以只用鍵盤操作，並有「跳到主要內容」連結</li><li>圖片附有替代文字，標題依層級編排</li><li>文字與背景的對比符合 WCAG 2.1 AA</li><li>輪播可以暫停；系統設定減少動態時，不播放轉場動畫</li></ul>'],
  ['還在改善的部分', '<p>部分早期影片只有中文字幕，正在陸續補上文字稿。</p>'],
  ['到館協助', '<p>輪椅借用、口述影像導覽與手語翻譯，請看<a href="/visit">參觀資訊</a>的無障礙服務。</p>'],
  ['回報問題', '<p>使用上遇到困難時，請告訴我們網址與您使用的瀏覽器或輔助工具，我們會盡快修正。</p>'],
], POLICY_TAIL)

/** 元件範例裡的「#」依序換成實際網址 */
const withLinks = (html: string, hrefs: string[]) => { let i = 0; return html.replace(/href="#"/g, (m) => (hrefs[i] ? `href="${hrefs[i++]}"` : m)) }

/** 展示頁：2027 港町光影藝術節（用後台現成的元件組成，每一塊都能在編輯器裡改） */
const FESTIVAL = [
  B.hero('/seed/festival.jpg', '2027 港町光影藝術節', '三十個夜晚，八處展點。從日落到午夜，港邊整排倉庫都會亮起來。', B.buttons([B.button('預約導覽', '#book'), B.button('看節目表', '#schedule', 'light')]), { kicker: 'HARBOR LIGHTS 2027', align: 'center' }),
  X.stats([['30', '個夜晚'], ['12', '組藝術家'], ['8', '處展點'], ['免費', '入場']]),
  X.display('THE IDEA', '讓光，<br>重新說一次港口的故事', '藝術節以港口的燈塔、貨櫃與倉庫為畫布，用投影、燈光裝置與聲音，讓每個人都能在散步時遇見作品。'),
  B.section(B.cols([
    `<div class="zz-card">${B.figure('/seed/news-3.jpg', '黑底上排列的圓點與幾條朱紅色光點')}${B.heading('倉庫投影', '五棟倉庫外牆輪流播放委託創作的投影作品。', 3)}</div>`,
    `<div class="zz-card">${B.figure('/seed/banner-1.jpg', '朱紅色的太陽落在藍色海面上')}${B.heading('碼頭聲景', '沿著碼頭的喇叭，播放錄自港口的聲音。', 3)}</div>`,
    `<div class="zz-card">${B.figure('/seed/news-6.jpg', '直條紋背景上的圓形與黑色圓心')}${B.heading('親子光影工作坊', '週末下午，用手電筒和剪紙做自己的燈。', 3)}</div>`,
  ]), { tone: 'soft' }),
  `<div id="schedule">${X.steps('節目表', [['3/1–3/7', '開幕週', '開幕夜遊行與藝術家座談。'], ['3/8–3/21', '倉庫投影季', '每晚 18:30 起，每 30 分鐘一輪。'], ['3/22–3/30', '碼頭聲景', '沿著步道邊走邊聽，結束在燈塔下。']])}</div>`,
  B.section(B.gallery([['/seed/news-1.jpg', '藝術家工作照（插畫）'], ['/seed/news-4.jpg', '倉庫外牆投影預覽'], ['/seed/news-7.jpg', '碼頭聲景路線示意']])),
  X.quotes([['去年帶孩子來，他到現在還在講那面會呼吸的牆。', '陳小姐', '去年觀眾'], ['第一次發現我們每天經過的倉庫，晚上可以這麼美。', '林先生', '在地居民']]),
  B.section(B.heading('常見問題', '', 2) + B.accordion([['需要買票嗎？', '戶外展點全部免費；導覽需要預約。'], ['下雨會停辦嗎？', '小雨照常，大雨或颱風會在官網與社群公告。'], ['可以帶寵物嗎？', '戶外展點可以，請繫好牽繩。']]), { id: 'faq' }),
  `<div id="book">${X.cta('跟著導覽員走一圈', '每晚 19:00、20:30 兩梯次，每梯 25 人。', '預約導覽', '/contact')}</div>`,
].join('')

export async function seedSandbox(conn: PoolConnection, sbx: string) {
  const hash = await getDemoHash()
  const siteIds: Record<string, number> = {}
  for (const s of SITES) {
    const settings = { web: { ...DEFAULT_WEB_SETTINGS, siteName: s.name, description: s.desc, backToTop: s.main === 1, lang: s.lang ?? 'zh-TW', ai: { enabled: true, provider: '', model: '' } }, users: DEFAULT_USER_SETTINGS, theme: { ...s.theme, css: cleanCss(s.theme.css) } }
    const r = await exec(conn, 'INSERT INTO sites (sandbox_id, code, name, description, is_main, lang, owner_email, settings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, s.code, s.name, s.desc, s.main, s.lang ?? 'zh-TW', s.owner, JSON.stringify(settings), past(s.main ? 400 : 120)])
    siteIds[s.code] = r.insertId
  }
  const main = siteIds.main

  // ---- 帳號：主站台四種角色＋其他同仁；子站台各有救援帳號與管理者
  const U = (site: number, account: string, email: string, name: string, role: string, o: { status?: string; created?: number; login?: number | null; must?: number; locked?: Date | null; failed?: number } = {}) =>
    [sbx, site, account, email, name, role, hash, o.status ?? 'active', o.created != null ? past(o.created) : past(300), o.login === null ? null : past(o.login ?? 1, 9 + (account.length % 8)), o.must ?? 0, o.locked ?? null, o.failed ?? 0, past(Math.min(o.created ?? 300, 12 + (account.length * 7) % 30))]
  const M = '@harbor-museum.example'
  const users = [
    U(main, 'rescue', `rescue${M}`, '系統救援帳號', 'rescue', { created: 400, login: 60 }),
    U(main, 'super', `super${M}`, '陳淑芬', 'super', { created: 380, login: 0 }),
    U(main, 'editor', `editor${M}`, '林冠宇', 'admin', { created: 260, login: 0 }),
    U(main, 'writer', `writer${M}`, '黃詩涵', 'user', { created: 120, login: 1 }),
    U(main, 'curator', `curator${M}`, '邱雅琳', 'user', { created: 90, login: 4 }),
    U(main, 'pr02', `pr02${M}`, '吳佩珊', 'user', { created: 60, login: 12, locked: new Date(Date.now() + 3 * 60e3), failed: 3 }),
    U(main, 'pr01', `pr01${M}`, '張家豪', 'user', { created: 50, login: 6 }),
    U(main, 'it01', `it01${M}`, '劉承恩', 'admin', { created: 200, login: 7 }),
    U(main, 'old01', `old01${M}`, '鄭俊宏', 'user', { status: 'disabled', created: 330, login: 190 }),
    U(main, 'new01', `new01${M}`, '謝欣怡', 'user', { created: 2, login: null, must: 1 }),
    U(siteIds.hall, 'rescue', `hall${M}`, '表演廳救援帳號', 'rescue', { created: 120, login: 30 }),
    U(siteIds.hall, 'hall-info', `hall-info${M}`, '周彥廷', 'admin', { created: 110, login: 2 }),
    U(siteIds.shop, 'rescue', `shop${M}`, '選物救援帳號', 'rescue', { created: 118, login: 40 }),
    U(siteIds.shop, 'shop-info', `shop-info${M}`, '蔡雅筑', 'admin', { created: 100, login: 3 }),
    U(siteIds.archive, 'rescue', `archive${M}`, '典藏救援帳號', 'rescue', { created: 90, login: 20 }),
    U(siteIds.archive, 'archive-info', `archive-info${M}`, '王思穎', 'admin', { created: 80, login: 1 }),
    U(siteIds.en, 'rescue', `en${M}`, 'Rescue account', 'rescue', { created: 70, login: 15 }),
    U(siteIds.en, 'en-info', `en-info${M}`, 'Grace Lin', 'admin', { created: 60, login: 2 }),
  ]
  await exec(conn, 'INSERT INTO users (sandbox_id, site_id, account, email, name, role, password_hash, status, created_at, last_login_at, must_change_password, locked_until, failed_count, password_changed_at) VALUES ?', [users])
  const uid = Object.fromEntries((await q<{ id: number; account: string; site_id: number }>(conn, 'SELECT id, account, site_id FROM users WHERE sandbox_id = ?', [sbx])).map((u) => [`${u.site_id}:${u.account}`, u.id]))
  const SUPER = uid[`${main}:super`], EDITOR = uid[`${main}:editor`], WRITER = uid[`${main}:writer`]

  // ---- 媒體（示範圖片放在前端 /seed/，都是程式產生的抽象作品，沒有真實照片）
  const MEDIA: [string, string, number, number][] = [
    ['banner-1.jpg', '朱紅色的太陽落在藍色海面上，海面有一道道波紋', 1920, 720], ['banner-2.jpg', '米白底上排列的細黑線條與一個朱紅色圓圈', 1920, 720], ['banner-3.jpg', '夜空中交錯的彩色光束', 1920, 720],
    ['news-1.jpg', '藍色長方形、朱紅半圓與黃色圓形組成的幾何構圖', 1200, 675], ['news-2.jpg', '朱紅與深藍兩塊色塊上下排列', 1200, 675], ['news-3.jpg', '黑底上大小不一的米白圓點，其中幾個是朱紅色', 1200, 675],
    ['news-4.jpg', '五層彩色半圓弧由大到小疊在一起', 1200, 675], ['news-5.jpg', '粉色底上五個不規則的剪紙色塊', 1200, 675], ['news-6.jpg', '藍黃紅直條紋背景上的米白圓形與黑色圓心', 1200, 675],
    ['news-7.jpg', '米白紙上用墨點排成的圓圈', 1200, 675], ['news-8.jpg', '米白底上的細線與朱紅圓圈', 1200, 675], ['about.jpg', '港町美術館的長型建築外觀插畫，入口是一道朱紅色的門', 1200, 800],
    ['festival.jpg', '夜晚港邊倉庫上方交錯的光束', 1920, 800], ['share.jpg', '', 1200, 630],
  ]
  await exec(conn, 'INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, uploader_id, src, created_at) VALUES ?', [
    MEDIA.map(([n, alt, w, h], i) => [sbx, main, n, 'image/jpeg', 120000 + i * 9100, w, h, alt, EDITOR, `/seed/${n}`, past(40 - i)]),
  ])
  for (const [code, file, alt] of [['hall', 'venue-hall.jpg', '表演廳建築插畫，藍色拱窗與朱紅色三角屋頂'], ['shop', 'venue-warehouse.jpg', '紅磚倉庫插畫，黑色鋸齒屋頂']] as const) {
    await exec(conn, 'INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, src, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, siteIds[code], file, 'image/jpeg', 180000, 1920, 720, alt, `/seed/${file}`, past(100)])
  }
  const mediaId = Object.fromEntries((await q<{ id: number; name: string }>(conn, 'SELECT id, name FROM media WHERE site_id = ?', [main])).map((m) => [m.name, m.id]))

  // ---- 分類與標籤（未分類、最新消息為系統保留）
  const CATS: Record<string, [string, string, string, number][]> = {
    main: [['未分類', 'uncategorized', '', 2], ['最新消息', 'latest-news', '首頁「最新消息」與各館消息彙整使用', 1], ['展覽', 'exhibition', '正在展出與即將開幕的展覽', 0], ['活動', 'activity', '講座、導覽與藝術節活動', 0], ['教育推廣', 'education', '工作坊、校外教學與教師研習', 0], ['公告', 'announcement', '開館時間與服務異動', 0]],
    hall: [['未分類', 'uncategorized', '', 2], ['最新消息', 'latest-news', '節目與售票公告', 1], ['節目', 'show', '音樂、戲劇與舞蹈節目', 0]],
    shop: [['未分類', 'uncategorized', '', 2], ['最新消息', 'latest-news', '新品與活動消息', 1], ['選物', 'goods', '商品故事', 0]],
    archive: [['未分類', 'uncategorized', '', 2], ['最新消息', 'latest-news', '服務公告', 1], ['更新紀錄', 'release', '新功能與版本更新', 0]],
    en: [['Uncategorized', 'uncategorized', '', 2], ['News', 'latest-news', 'Museum news and announcements', 1], ['Exhibitions', 'exhibitions', 'Current and upcoming exhibitions', 0]],
  }
  for (const [code, cats] of Object.entries(CATS)) {
    await exec(conn, 'INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description, locked) VALUES ?', [cats.map(([n, s, d, l]) => [sbx, siteIds[code], 'post_category', n, s, d, l])])
    await exec(conn, 'INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description, locked) VALUES (?, ?, ?, ?, ?, ?, ?)', [sbx, siteIds[code], 'media_category', code === 'en' ? 'Uncategorized' : '未分類', 'uncategorized', '', 2])
  }
  const TAGS = ['特展', '常設展', '講座', '工作坊', '親子', '免費', '導覽', '無障礙', '藝術節', '公告']
  await exec(conn, 'INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description) VALUES ?', [TAGS.map((t) => [sbx, main, 'post_tag', t, t, ''])])
  await exec(conn, 'INSERT INTO terms (sandbox_id, site_id, taxonomy, name, slug, description) VALUES ?', [[[sbx, main, 'media_category', '主視覺', 'hero', '首頁輪播與頁面主視覺'], [sbx, main, 'media_category', '展覽與活動', 'events', '文章精選圖片']]])
  const termId = async (site: number, tax: string, slug: string) => (await q<{ id: number }>(conn, 'SELECT id FROM terms WHERE site_id = ? AND taxonomy = ? AND slug = ?', [site, tax, slug]))[0]?.id

  // ---- 導覽列、橫幅、跑馬燈（先建好，頁面才能引用）
  const navRes = await exec(conn, 'INSERT INTO navbars (sandbox_id, site_id, title, brand_mode, brand_text, created_at) VALUES (?, ?, ?, ?, ?, ?)', [sbx, main, '主選單', 'text', '港町美術館', past(400)])
  const bannerRes = await exec(conn, 'INSERT INTO feeds (sandbox_id, site_id, type, title, created_at) VALUES (?, ?, ?, ?, ?)', [sbx, main, 'banner', '首頁主視覺', past(60)])
  const marqRes = await exec(conn, 'INSERT INTO feeds (sandbox_id, site_id, type, title, created_at) VALUES (?, ?, ?, ?, ?)', [sbx, main, 'marquee', '首頁公告', past(30)])
  await exec(conn, 'INSERT INTO feed_items (feed_id, sort, text, link_type, url) VALUES ?', [[
    [marqRes.insertId, 1, '連續假期：延長開放至 20:00，週一照常開館。', 'none', null],
    [marqRes.insertId, 2, '每週三全天免費入館。', 'url', '/visit'],
    [marqRes.insertId, 3, '2027 港町光影藝術節　導覽預約開放中。', 'url', '/festival'],
  ]])

  // ---- 頁面
  const P = async (title: string, slug: string, html: string, o: { vis?: string; author?: number; days?: number; seo?: object; featured?: string; deleted?: number; options?: object } = {}) => {
    const r = await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, featured_media_id, seo, options, published_at, deleted_at, created_at, updated_at) VALUES (?, ?, 'page', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      sbx, main, title, slug, o.vis ?? 'publish', o.author ?? EDITOR, body(html), o.featured ? mediaId[o.featured] : null, JSON.stringify(o.seo ?? {}), JSON.stringify(o.options ?? {}), (o.vis ?? 'publish') === 'publish' ? past(o.days ?? 30) : null, o.deleted != null ? past(o.deleted) : null, past((o.days ?? 30) + 5), past(o.days ?? 30, 15)])
    return r.insertId
  }
  const home = await P('首頁', 'home', HOME(bannerRes.insertId, marqRes.insertId), { days: 3, featured: 'share.jpg', seo: { description: '港町美術館：倉庫改建的美術館，展覽、活動、參觀資訊與教育推廣。' } })
  const about = await P('關於美術館', 'about', ABOUT, { days: 120, featured: 'about.jpg', options: { hideTitle: true } })
  const visit = await P('參觀資訊', 'visit', VISIT, { days: 60, options: { hideTitle: true }, seo: { description: '開放時間、票價、交通與無障礙服務。' } })
  const faq = await P('常見問題', 'faq', FAQ, { days: 80, options: { hideTitle: true } })
  const contact = await P('聯絡我們', 'contact', CONTACT, { days: 200, options: { hideTitle: true } })
  const festival = await P('2027 港町光影藝術節', 'festival', FESTIVAL, { days: 5, featured: 'festival.jpg', options: { hideTitle: true }, seo: { title: '2027 港町光影藝術節｜三十個夜晚，八處展點', description: '港邊整排倉庫都會亮起來：倉庫投影、碼頭聲景與親子光影工作坊，戶外展點免費。' } })
  await P('隱私權政策', 'privacy', PRIVACY, { days: 210, options: { hideTitle: true }, seo: { description: '港町美術館網站蒐集哪些資料、用在哪裡、保存多久。' } })
  await P('資訊安全政策', 'security', SECURITY, { days: 210, options: { hideTitle: true }, seo: { description: '港町美術館如何保護觀眾資料與館藏數位檔案。' } })
  await P('無障礙聲明', 'accessibility', ACCESSIBILITY, { days: 210, options: { hideTitle: true }, seo: { description: '港町美術館網站的無障礙設計與到館協助。' } })
  await P('2027 年度展覽預告（規劃中）', 'season-2027', X.display('2027', '年度展覽預告', '內容規劃中，近期公開。'), { vis: 'draft', days: 2 })
  await P('館員內部作業說明', 'internal', B.section(B.heading('網站維護內部作業說明', '只供館內同仁參考。', 2)), { vis: 'private', days: 40 })
  await P('舊版活動頁（已下架）', 'old-event', B.section(B.heading('2025 夏日夜間開館', '活動已結束。', 2)), { vis: 'draft', days: 300, deleted: 6 })

  // ---- 橫幅項目（連到文章或頁面）
  await exec(conn, 'INSERT INTO feed_items (feed_id, sort, media_id, pre_text, alt, link_type, ref_id, url, start_at, end_at) VALUES ?', [[
    [bannerRes.insertId, 1, mediaId['banner-1.jpg'], '海與光：港町當代藝術特展　即日起展出', '朱紅色的太陽落在藍色海面上，海面有一道道波紋', 'url', null, '/news?category=exhibition', null, null],
    [bannerRes.insertId, 2, mediaId['banner-2.jpg'], '線的日常：館藏素描展　延長展期', '米白底上排列的細黑線條與一個朱紅色圓圈', 'none', null, null, null, null],
    [bannerRes.insertId, 3, mediaId['banner-3.jpg'], '2027 港町光影藝術節　導覽預約開放', '夜空中交錯的彩色光束', 'page', festival, null, ymd(past(5)), ymd(new Date(Date.now() + 90 * DAY))],
  ]])

  // ---- 文章
  for (const [i, [cat, title, excerpt, ago, img, tags]] of POSTS.entries()) {
    const html = B.section(B.text(`<p>${excerpt}</p><p>詳細資訊請參考下方說明，或來電 (07) 000-1987 洽詢。</p><ul><li>地點：港町美術館</li><li>費用：依展覽與活動公告</li></ul>`) + B.figure(`/seed/news-${img}.jpg`, MEDIA[3 + img - 1][1]))
    const r = await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, excerpt, category_id, featured_media_id, views, published_at, created_at, updated_at) VALUES (?, ?, 'post', ?, '', 'publish', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      sbx, main, title, i % 3 === 0 ? EDITOR : i % 3 === 1 ? WRITER : SUPER, body(html), excerpt, await termId(main, 'post_category', cat), mediaId[`news-${img}.jpg`], 80 + Math.round(rand(i, 3) * 900), past(ago, 9 + (i % 7)), past(ago + 1), past(ago, 10 + (i % 6))])
    for (const t of tags) await exec(conn, 'INSERT INTO content_tags (content_id, term_id) VALUES (?, ?)', [r.insertId, await termId(main, 'post_tag', t)])
    if (title.startsWith('「線的日常」')) await exec(conn, "UPDATE feed_items SET link_type = 'post', ref_id = ? WHERE feed_id = ? AND sort = 2", [r.insertId, bannerRes.insertId]) // 輪播第二張點了要看得到這篇
  }
  // 限期公告（已過期）、待審核、退回、草稿、外部連結、回收桶
  const extra: [string, string, string, number, Record<string, unknown>][] = [
    ['announcement', '中秋連假開館時間（已過期）', '中秋連假期間開館時間異動，顯示期間已結束。', 70, { show_from: ymd(past(75)), show_to: ymd(past(66)) }],
    ['education', '校外教學預約開放（待審核）', '下學期校外教學開放預約，由教育推廣專員撰寫、等待管理者審核。', 0, { visibility: 'draft', review_status: 'pending', review_target: 'publish', review_by: WRITER, author_id: WRITER }],
    ['activity', '觀眾滿意度調查結果（退回修改）', '去年觀眾問卷的統計結果，被退回補充數據來源。', 2, { visibility: 'draft', reject_reason: '請補上調查期間與有效問卷數，並附上資料來源。', author_id: WRITER }],
    ['activity', '春季講座系列（草稿）', '講座日期與講者確認中。', 1, { visibility: 'draft', author_id: EDITOR }],
  ]
  for (const [cat, title, excerpt, ago, v] of extra) {
    await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, visibility, author_id, body, excerpt, category_id, show_from, show_to, review_status, review_target, review_by, review_at, reject_reason, published_at, created_at, updated_at) VALUES (?, ?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      sbx, main, title, v.visibility ?? 'publish', v.author_id ?? EDITOR, body(B.section(B.text(`<p>${excerpt}</p>`))), excerpt, await termId(main, 'post_category', cat), v.show_from ?? null, v.show_to ?? null, v.review_status ?? 'none', v.review_target ?? null, v.review_by ?? null, v.review_by ? past(0, 9, 3) : null, v.reject_reason ?? null, (v.visibility ?? 'publish') === 'publish' ? past(ago) : null, past(ago + 1), past(ago, 16)])
  }
  await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, visibility, author_id, url, excerpt, category_id, featured_media_id, published_at, created_at) VALUES (?, ?, 'link', ?, 'publish', ?, ?, ?, ?, ?, ?, ?)`, [sbx, main, '港町市文化資源地圖', EDITOR, 'https://www.example.org/culture-map', '連到市政府整理的文化場館與藝文活動地圖（示範用網址）。', await termId(main, 'post_category', 'latest-news'), mediaId['news-4.jpg'], past(5), past(5)])
  await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, visibility, author_id, body, excerpt, category_id, published_at, deleted_at, created_at) VALUES (?, ?, 'post', ?, 'draft', ?, ?, ?, ?, NULL, ?, ?)`, [sbx, main, '重複發布的導覽公告', EDITOR, body(B.section(B.text('<p>與另一篇重複，已移至回收桶。</p>'))), '重複的公告', await termId(main, 'post_category', 'activity'), past(4), past(9)])

  // ---- 修訂版本（首頁、藝術節頁有歷史版本）
  const cur = async (id: number) => (await q<{ body: string }>(conn, 'SELECT body FROM contents WHERE id = ?', [id]))[0].body
  const homeBody = await cur(home)
  const older = (from: RegExp, to: string) => JSON.stringify({ ...JSON.parse(homeBody), html: JSON.parse(homeBody).html.replace(from, to) })
  await exec(conn, 'INSERT INTO revisions (sandbox_id, entity, entity_id, title, body, author_id, author_name, note, created_at) VALUES ?', [[
    [sbx, 'content', home, '首頁', older(/這個月，<br \/?>在港町看展/, '本月展覽'), EDITOR, '林冠宇', '首頁改版初稿', past(12, 14)],
    [sbx, 'content', home, '首頁', older(/這個月，<br \/?>在港町看展/, '這個月，在港町看展'), EDITOR, '林冠宇', '標題改成兩行前', past(8, 11)],
    [sbx, 'content', home, '首頁', homeBody, SUPER, '陳淑芬', '加入藝術節行動呼籲', past(3, 16)],
    [sbx, 'content', festival, '2027 港町光影藝術節', body(FESTIVAL.replace('三十個夜晚，八處展點。', '二十個夜晚，六處展點。')), EDITOR, '林冠宇', '初稿', past(9, 10)],
    [sbx, 'content', festival, '2027 港町光影藝術節', await cur(festival), EDITOR, '林冠宇', '更新展點數量', past(5, 15)],
  ]])

  // ---- 頁首、頁尾、模板（都有第一版修訂紀錄）
  const T = async (site: number, type: string, name: string, html: string, o: { status?: string; desc?: string; author?: number | null; options?: object; ago?: number } = {}) => {
    const author = o.author === undefined ? EDITOR : o.author
    const r = await exec(conn, 'INSERT INTO templates (sandbox_id, site_id, type, name, description, status, author_id, body, options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, site, type, name, o.desc ?? '', o.status ?? 'active', author, body(html), JSON.stringify(o.options ?? {}), past(100), past(o.ago ?? 10)])
    await exec(conn, 'INSERT INTO revisions (sandbox_id, entity, entity_id, title, body, author_id, author_name, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, 'template', r.insertId, name, body(html), author, author === EDITOR ? '林冠宇' : author ? '站台管理者' : '系統', '建立', past(o.ago ?? 10)])
    return r.insertId
  }
  await T(main, 'header', '頁首', `<div class="zz-topbar"><div class="zz-container"><span>今日開館 10:00–18:00・週一休館</span><span><a href="/visit">參觀資訊</a> · <a href="/contact">聯絡我們</a></span></div></div>` + B.navbar(navRes.insertId, { theme: 'light', search: true }))
  await T(main, 'footer', '頁尾', `<footer class="zz-footer"><div class="zz-container">${B.cols([`<h3>港町美術館</h3><p>港町市港濱路 1 號<br>(07) 000-1987<br>週二至週日 10:00–18:00</p>`, `<h3>參觀</h3><p><a href="/visit">開放時間與票價</a><br><a href="/festival">2027 光影藝術節</a><br><a href="/faq">常見問題</a></p>`, `<h3>網站資訊</h3><p><a href="/privacy">隱私權政策</a><br><a href="/security">資訊安全政策</a><br><a href="/accessibility">無障礙聲明</a></p>`])}<p class="zz-copy">© 2026 港町美術館（作品集示範網站，機構與內容皆為虛構）</p></div></footer>`)
  for (const s of PAGE_STARTERS) await T(main, 'page', `${s.name} — 範本`, s.html, { desc: s.desc, author: null, ago: 30 })
  await T(main, 'post', '展覽新聞稿 — 模版', B.section(B.text('<p><strong>展期：</strong>　</p><p><strong>地點：</strong>　</p><p><strong>參展藝術家：</strong>　</p>') + B.figure('/seed/news-1.jpg', '展覽主視覺')), { desc: '展期、地點、藝術家欄位都預先排好', options: { hideAuthor: true } })
  await T(main, 'post', '活動公告 — 模版', B.section(B.text('<p><strong>活動日期：</strong>　</p><p><strong>活動地點：</strong>　</p><p><strong>報名方式：</strong>　</p>') + B.button('立即報名', '#')), { desc: '固定的日期、地點、報名方式欄位', status: 'disabled' })

  // ---- 導覽列項目（3 層）
  const N = async (nav: number, title: string, type: string, o: { parent?: number; ref?: number; url?: string; sort?: number } = {}) =>
    (await exec(conn, 'INSERT INTO nav_items (navbar_id, parent_id, sort, title, type, ref_id, url) VALUES (?, ?, ?, ?, ?, ?, ?)', [nav, o.parent ?? null, o.sort ?? 0, title, type, o.ref ?? null, o.url ?? null])).insertId
  const nv = navRes.insertId
  await N(nv, '首頁', 'page', { ref: home, sort: 1 })
  await N(nv, '展覽', 'category', { ref: await termId(main, 'post_category', 'exhibition'), sort: 2 })
  await N(nv, '參觀資訊', 'page', { ref: visit, sort: 3 })
  await N(nv, '藝術節', 'page', { ref: festival, sort: 4 })
  const ab = await N(nv, '關於我們', 'heading', { sort: 5 })
  await N(nv, '關於美術館', 'page', { parent: ab, ref: about, sort: 1 })
  await N(nv, '常見問題', 'page', { parent: ab, ref: faq, sort: 2 })
  const venues = await N(nv, '館舍', 'heading', { parent: ab, sort: 3 })
  await N(nv, '港町表演廳', 'url', { parent: venues, url: '/t/hall/', sort: 1 })
  await N(nv, '港町選物', 'url', { parent: venues, url: '/t/shop/', sort: 2 })
  await N(nv, '最新消息', 'url', { url: '/news', sort: 6 })
  await N(nv, '聯絡我們', 'page', { ref: contact, sort: 7 })
  await N(nv, 'EN', 'url', { url: '/t/en/', sort: 8 })

  // ---- 子站台：表演廳（活動售票・夜間展演）、選物（生活品牌・溫暖生活）
  const SUB = {
    hall: {
      admin: uid[`${siteIds.hall}:hall-info`], brand: '港町表演廳', sub: 'show',
      posts: [['latest-news', '「潮間帶」現代舞首演　加演一場', '首演兩場售罄，加開一場晚場，會員優先購票。', 2], ['show', '港町室內樂團：冬日巴洛克', '以古樂器演出巴洛克時期的協奏曲，演出後有樂手座談。', 5], ['show', '劇團「長堤」：夜航', '一齣關於守燈人的獨角戲，全長 80 分鐘。', 7], ['latest-news', '售票系統維護公告', '本週日凌晨 0:00–4:00 暫停線上購票。', 9], ['show', '港町青年管樂團：港口進行曲', '每年冬天的固定演出，曲目從進行曲到電影配樂。', 10]] as [string, string, string, number][],
      home: (cat: string) => [
        B.hero('/seed/venue-hall.jpg', '今晚，<br>港町表演廳', '音樂、戲劇與舞蹈，每週四到週日都有演出。', B.buttons([B.button('近期節目', '#shows'), B.button('購票說明', '#tickets', 'light')]), { kicker: 'TONIGHT', align: 'center' }),
        `<div id="shows">${B.section(B.postCards({ category: cat, count: 3, title: '近期節目', subtitle: 'ON STAGE', more: '全部節目', moreHref: '/news' }))}</div>`,
        X.stats([['520', '個座位'], ['180+', '場年度演出'], ['7', '天前開賣']]),
        `<div id="tickets">${withLinks(X.pricing('票價', [['一般席', 'NT$600', '起', ['二樓座位', '開演前 30 分鐘入場']], ['會員席', 'NT$480', '起', ['優先購票', '會員專屬座位區', '演後座談保留席'], true], ['學生席', 'NT$300', '', ['憑學生證', '每場限量 60 張']]]), ['/t/hall/tickets', '/t/hall/member', '/t/hall/tickets'])}</div>`,
        X.steps('購票三步驟', [['STEP 1', '選場次', '在節目頁選擇日期與場次。'], ['STEP 2', '選座位', '線上選位，保留 10 分鐘。'], ['STEP 3', '取票', '電子票券寄到信箱，入場出示即可。']]),
        X.cta('想第一個知道新節目？', '加入會員，開賣前 3 天優先購票。', '加入會員', '/t/hall/member'),
      ].join(''),
      pages: [
        ['購票說明', 'tickets', X.display('TICKETS', '購票說明', '演出前 7 天開賣，線上與現場都可以買。') + X.steps('購票三步驟', [['STEP 1', '選場次', '在節目頁選擇日期與場次。'], ['STEP 2', '選座位', '線上選位，保留 10 分鐘。'], ['STEP 3', '取票', '電子票券寄到信箱，入場出示即可。']])
          + B.section(B.heading('退換票', '', 2) + B.accordion([['可以退票嗎？', '演出前 10 天可以全額退票，前 3 天退八成，之後不受理退票。'], ['可以換場次嗎？', '同一檔節目可以換一次場次，請在演出前 5 天辦理。'], ['演出取消怎麼辦？', '我們會主動通知並全額退費，不收手續費。']]), { tone: 'soft' })
          + X.contact([['售票處', '港町表演廳一樓大廳'], ['時間', '週四至週日 13:00–20:00'], ['電話', '(07) 000-1520']], '港町表演廳')],
        ['加入會員', 'member', X.display('MEMBERSHIP', '加入會員', '一年 NT$800，開賣前 3 天優先購票，每張票八折。') + B.section(B.cols([
          `<div class="zz-card">${B.heading('優先購票', '每檔節目比一般觀眾早 3 天開放選位。', 3)}</div>`,
          `<div class="zz-card">${B.heading('專屬座位', '保留中央前段座位，票價以會員席計算。', 3)}</div>`,
          `<div class="zz-card">${B.heading('演後座談', '不用另外報名，座談保留會員席次。', 3)}</div>`,
        ])) + X.steps('怎麼加入', [['STEP 1', '到售票處', '填寫會員資料，出示有效證件。'], ['STEP 2', '繳交年費', '可以使用現金或行動支付。'], ['STEP 3', '領取會員卡', '當天就能使用，效期一年。']])],
      ] as [string, string, string][],
    },
    shop: {
      admin: uid[`${siteIds.shop}:shop-info`], brand: '港町選物', sub: 'goods',
      posts: [['latest-news', '「海與光」特展聯名商品上架', '與參展藝術家合作的明信片、帆布袋與限量版畫。', 3], ['goods', '一只杯子的旅程：港町陶杯', '和在地窯場合作，每一只都有不同的釉色。', 7], ['goods', '咖啡講座：從生豆到一杯手沖', '週六下午在咖啡區，限額 16 位。', 12], ['goods', '手染帆布的藍，從哪裡來', '帆布袋上的藍，是港町染坊用植物染料一批一批染出來的。', 15]] as [string, string, string, number][],
      home: (cat: string) => [
        X.heroSplit('/seed/news-2.jpg', '朱紅與深藍兩塊色塊', 'MUSEUM SHOP & CAFÉ', '把美術館，<br>帶回家', '展覽聯名商品、在地職人選物，和一杯慢慢喝的咖啡。', B.buttons([B.button('看看選物', '#goods'), B.button('咖啡', '#cafe', 'outline')])),
        `<div id="goods">${withLinks(X.products('本月選物', [['/seed/news-1.jpg', '「海與光」明信片組', 'NT$180', '六張一組，特展主視覺。'], ['/seed/news-4.jpg', '弧線帆布袋', 'NT$480', '厚磅帆布，可以裝下 A4 畫冊。'], ['/seed/news-7.jpg', '墨點筆記本', 'NT$260', '手工裝幀，無印格紙。'], ['/seed/news-5.jpg', '剪紙拼圖', 'NT$350', '親子工作坊同款。']]), ['/t/shop/postcards', '/t/shop/tote', '/t/shop/notebook', '/t/shop/puzzle'])}</div>`,
        `<div id="cafe">${B.section(B.mediaText('/seed/venue-warehouse.jpg', '紅磚倉庫插畫，黑色鋸齒屋頂', '倉庫裡的咖啡', '用港町烘豆所的豆子，每天現烤司康。看完展覽，坐下來喝一杯。', { reverse: true }), { tone: 'soft' })}</div>`,
        X.quotes([['帆布袋真的很耐用，裝畫冊剛好。', '王小姐', '常客'], ['看完展覽一定會來喝一杯手沖。', '李先生', '美術館會員']]),
        B.section(B.postCards({ category: cat, count: 3, title: '選物故事', subtitle: 'STORIES', moreHref: '/news' })),
        X.contact([['地點', '港町美術館一樓（不用買票也能進來）'], ['營業時間', '週二至週日 10:00–18:00'], ['電話', '(07) 000-2026']], '港町美術館'),
      ].join(''),
      pages: ([
        ['「海與光」明信片組', 'postcards', '/seed/news-1.jpg', '藍色長方形、朱紅半圓與黃色圓形組成的幾何構圖', 'NT$180', '六張一組，收錄特展的六件主要作品。背面印有作品名稱與年代，適合寄給朋友，也適合裱框。', [['尺寸', '10 × 15 公分'], ['材質', '300 磅美術紙'], ['內容', '六款各一張，附信封']]],
        ['弧線帆布袋', 'tote', '/seed/news-4.jpg', '五層彩色半圓弧由大到小疊在一起', 'NT$480', '厚磅帆布，袋口有磁釦，內側有一個可以放手機的口袋。A4 畫冊與筆電都裝得下。', [['尺寸', '寬 38 × 高 42 公分'], ['材質', '16 盎司純棉帆布'], ['清潔', '冷水手洗，陰乾']]],
        ['墨點筆記本', 'notebook', '/seed/news-7.jpg', '米白紙上用墨點排成的圓圈', 'NT$260', '手工線裝，可以完全攤平。內頁是無印格紙，鋼筆書寫不容易透墨。', [['尺寸', '14.8 × 21 公分'], ['頁數', '128 頁'], ['裝幀', '線裝，附書籤繩']]],
        ['剪紙拼圖', 'puzzle', '/seed/news-5.jpg', '粉色底上五個不規則的剪紙色塊', 'NT$350', '和親子工作坊同款，把圓形、弧線與方塊拼成自己的港口。沒有標準答案。', [['片數', '48 片'], ['材質', '厚紙板，附收納布袋'], ['適合年齡', '4 歲以上']]],
      ] as [string, string, string, string, string, string, [string, string][]][]).map(([name, slug, src, alt, price, text, spec]) => [name, slug,
        X.heroSplit(src, alt, price, name, text, B.buttons([B.button('回到選物', '/t/shop/'), B.button('看選物故事', '/t/shop/news', 'outline')]))
        + X.contact([...spec, ['購買方式', '館內選物店現場購買，或來電預留三天'], ['電話', '(07) 000-2026']], '港町美術館').replace('聯絡資訊', '商品資訊')] as [string, string, string]),
    },
  }
  const ARCHIVE = {
    admin: uid[`${siteIds.archive}:archive-info`], brand: '港町數位典藏', sub: 'release',
    posts: [['release', '新功能：用顏色找作品', '選一個顏色，就能找出主色相近的館藏。', 4], ['release', '開放 IIIF 影像服務', '研究者可以用 IIIF 標準把館藏影像放進自己的研究工具。', 11], ['latest-news', '連假期間客服時間調整', '連假期間，線上客服改為上午 10 點到下午 4 點。', 16]] as [string, string, string, number][],
    home: () => [
      X.heroSplit('/seed/news-3.jpg', '黑底上排列的米白圓點', 'HARBOR ARCHIVE', '4,200 件館藏，<br>一個搜尋框就找得到', '高解析影像、完整的作品資料與開放授權，給研究、教學與創作使用。', B.buttons([B.button('開始搜尋', '/t/archive/search'), B.button('看方案', '#plans', 'outline')])),
      X.logos('已經在使用的單位', ['港町大學', '海岸研究室', '燈塔出版', '藍色工作室', '長堤基金會']),
      B.section(B.heading('為研究而設計', '從找資料到引用，一路都幫你想好了。', 2, 'center') + B.cols([
        `<div class="zz-card">${B.heading('放大到筆觸', '每件作品都有 4K 以上的高解析影像，可以放大看每一道筆觸與紙張纖維。', 3)}</div>`,
        `<div class="zz-card">${B.heading('開放授權', '標示 CC BY 的作品可以直接用在教材與出版品。', 3)}</div>`,
        `<div class="zz-card">${B.heading('API 串接', '用 REST 與 IIIF 標準，把館藏接進自己的系統。', 3)}</div>`,
      ]), { tone: 'soft' }),
      X.stats([['4,200', '件館藏'], ['1.2TB', '高解析影像'], ['38', '個合作單位'], ['99.9%', '服務可用率']]),
      `<div id="plans">${withLinks(X.pricing('使用方案', [['個人', '免費', '', ['瀏覽與搜尋全部館藏', '下載網頁尺寸影像', '收藏清單']], ['學術', 'NT$0', '申請制', ['原始解析度下載', 'API 每日 10,000 次', '引用格式匯出'], true], ['機構', '洽詢', '', ['大量授權', '專屬 API 額度', '技術支援']]]), ['/t/archive/search', '/t/archive/apply', '/t/archive/apply'])}</div>`,
      X.quotes([['以前要調閱一件作品要等兩週，現在幾秒鐘就找到了。', '陳博士', '港町大學藝術史研究所'], ['API 文件寫得很清楚，一個下午就串好了。', '林工程師', '燈塔出版']]),
      B.section(B.heading('常見問題', '', 2) + B.accordion([['影像可以商業使用嗎？', '依每件作品的授權標示；CC BY 可以，其他請先申請。'], ['學術方案怎麼申請？', '用學校或研究單位的信箱註冊，上傳在職或在學證明即可。'], ['資料多久更新一次？', '每月新增一批數位化館藏，更新紀錄會公告在網站上。']])),
      X.cta('現在就開始找', '不用註冊也能瀏覽全部館藏。', '開始搜尋', '/t/archive/search'),
    ].join(''),
    pages: [
      ['申請學術與機構方案', 'apply', X.display('APPLY', '申請學術與機構方案', '學術方案免費，審核約三個工作天；機構方案依使用量報價。') + X.steps('申請流程', [['STEP 1', '準備文件', '學術方案附在職或在學證明，機構方案附單位名稱與用途說明。'], ['STEP 2', '寄出申請', '把文件寄到 archive@harbor-museum.example。'], ['STEP 3', '開通', '審核通過後，會收到開通通知與 API 說明文件。']])
        + X.contact([['信箱', 'archive@harbor-museum.example'], ['客服時間', '週一至週五 9:00–18:00'], ['電話', '(07) 000-4200']], '港町美術館')],
    ] as [string, string, string][],
  }
  for (const code of ['hall', 'shop', 'archive'] as const) {
    const sid = siteIds[code]; const cfg = code === 'archive' ? ARCHIVE : SUB[code]
    const nav = await exec(conn, 'INSERT INTO navbars (sandbox_id, site_id, title, brand_text) VALUES (?, ?, ?, ?)', [sbx, sid, '主選單', cfg.brand])
    const cat = await termId(sid, 'post_category', 'latest-news')
    const sub = await termId(sid, 'post_category', cfg.sub)
    const img = code === 'hall' ? ['news-3', 'news-6', 'banner-3', 'news-8', 'news-1'] : code === 'shop' ? ['news-1', 'news-7', 'news-4', 'news-6'] : ['news-2', 'news-5', 'news-6']
    for (const [i, [c, t, e, ago]] of cfg.posts.entries()) {
      const m = await exec(conn, 'INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, src, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, sid, `${img[i]}.jpg`, 'image/jpeg', 130000, 1200, 675, MEDIA.find((x) => x[0] === `${img[i]}.jpg`)?.[1] ?? '', `/seed/${img[i]}.jpg`, past(100)])
      await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, visibility, author_id, body, excerpt, category_id, featured_media_id, published_at, created_at) VALUES (?, ?, 'post', ?, 'publish', ?, ?, ?, ?, ?, ?, ?)`, [sbx, sid, t, cfg.admin, body(B.section(B.text(`<p>${e}</p>`))), e, c === 'latest-news' ? cat : sub, m.insertId, past(ago, 10 + i), past(ago)])
    }
    const h = await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, published_at) VALUES (?, ?, 'page', '首頁', 'home', 'publish', ?, ?, ?)`, [sbx, sid, cfg.admin, body(cfg.home(cfg.sub as never)), past(90)])
    for (const [title, slug, html] of cfg.pages) await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, options, published_at) VALUES (?, ?, 'page', ?, ?, 'publish', ?, ?, ?, ?)`, [sbx, sid, title, slug, cfg.admin, body(html), JSON.stringify({ hideTitle: true }), past(60)])
    await exec(conn, 'INSERT INTO nav_items (navbar_id, sort, title, type, ref_id, url) VALUES ?', [[[nav.insertId, 1, '首頁', 'page', h.insertId, null], [nav.insertId, 2, code === 'hall' ? '節目' : code === 'shop' ? '選物故事' : '更新紀錄', 'category', sub, null], [nav.insertId, 3, '最新消息', 'url', null, `/t/${code}/news`], [nav.insertId, 4, '回美術館', 'url', null, '/']]])
    await T(sid, 'header', '頁首', B.navbar(nav.insertId, { theme: code === 'hall' ? 'dark' : 'light', search: false }), { author: cfg.admin })
    await T(sid, 'footer', '頁尾', `<footer class="zz-footer"><div class="zz-container"><p>${cfg.brand}・港町美術館館舍（作品集示範，內容皆為虛構）</p></div></footer>`, { author: cfg.admin })
  }

  // ---- 英文站：和主站同一套品牌（editorial），內容獨立維護，語系 en
  {
    const sid = siteIds.en; const admin = uid[`${sid}:en-info`]
    const u = (path = '') => `/t/en/${path}`
    const cat = await termId(sid, 'post_category', 'latest-news')
    const exh = await termId(sid, 'post_category', 'exhibitions')
    const M: Record<string, number> = {}
    for (const [file, alt] of [['banner-1.jpg', 'A vermilion sun setting over a blue sea with rippling lines'], ['banner-2.jpg', 'Fine black lines and a vermilion circle on an off-white ground'], ['about.jpg', 'Illustration of the long museum building with a vermilion door'], ['news-1.jpg', 'Abstract composition of overlapping paper shapes'], ['news-7.jpg', 'Ink dots scattered across a cream page'], ['news-4.jpg', 'Curved bands of ochre and teal'], ['venue-warehouse.jpg', 'Red-brick warehouse with a black saw-tooth roof']] as const) {
      M[file] = (await exec(conn, 'INSERT INTO media (sandbox_id, site_id, name, mime, size, width, height, alt, src, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [sbx, sid, file, 'image/jpeg', 150000, 1600, 900, alt, `/seed/${file}`, past(60)])).insertId
    }
    const nav = (await exec(conn, 'INSERT INTO navbars (sandbox_id, site_id, title, brand_mode, brand_text, created_at) VALUES (?, ?, ?, ?, ?, ?)', [sbx, sid, 'Main menu', 'text', 'Harbor Museum of Art', past(60)])).insertId
    const banner = (await exec(conn, 'INSERT INTO feeds (sandbox_id, site_id, type, title, created_at) VALUES (?, ?, ?, ?, ?)', [sbx, sid, 'banner', 'Home hero', past(40)])).insertId
    const marq = (await exec(conn, 'INSERT INTO feeds (sandbox_id, site_id, type, title, created_at) VALUES (?, ?, ?, ?, ?)', [sbx, sid, 'marquee', 'Home notices', past(20)])).insertId
    await exec(conn, 'INSERT INTO feed_items (feed_id, sort, text, link_type, url) VALUES ?', [[
      [marq, 1, 'Free admission every Wednesday.', 'url', u('visit')],
      [marq, 2, 'Long weekend: open until 8 pm, and on Monday as usual.', 'none', null],
    ]])
    const EP = async (title: string, slug: string, html: string, days: number, o: { hide?: boolean; desc?: string } = {}) =>
      (await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, slug, visibility, author_id, body, seo, options, published_at, created_at, updated_at) VALUES (?, ?, 'page', ?, ?, 'publish', ?, ?, ?, ?, ?, ?, ?)`, [
        sbx, sid, title, slug, admin, body(html), JSON.stringify(o.desc ? { description: o.desc } : {}), JSON.stringify(o.hide ? { hideTitle: true } : {}), past(days), past(days + 3), past(days, 15)])).insertId
    const home = await EP('Home', 'home', [
      B.banner(banner, { height: 520 }),
      B.marquee(marq),
      X.display('ON VIEW', 'This month<br>at the Harbor', 'Three exhibitions, from harbour light to everyday lines. Free admission all day on Wednesdays.'),
      B.section(B.postCards({ category: 'exhibitions', count: 3, title: 'Now on view', subtitle: 'EXHIBITIONS', more: 'All exhibitions', moreHref: u('news?category=exhibitions') })),
      X.stats([['1987', 'Opened'], ['4,200', 'Works in the collection'], ['18', 'Exhibitions a year'], ['Wed', 'Free admission']]),
      B.section(B.mediaText('/seed/about.jpg', 'Illustration of the long museum building with a vermilion door', 'A museum in a harbour warehouse', 'Built in the 1920s as cargo warehouses, the buildings became a museum in 1987. The brick walls and saw-tooth roofs still let daylight into the galleries.', { btn: B.button('Plan your visit', u('visit')) }), { tone: 'soft' }),
      B.section(B.postCards({ category: 'latest-news', count: 3, title: 'News', subtitle: 'LATEST', more: 'More news', moreHref: u('news') })),
      X.cta('Read this site in Chinese', 'Programmes, workshops and school visits are listed in full on the Chinese site.', '中文版', '/'),
    ].join(''), 3, { desc: 'Harbor Museum of Art: a warehouse turned museum. Exhibitions, events and visitor information.' })
    const visit = await EP('Visit', 'visit', [
      X.display('VISIT', 'Plan your visit'),
      B.section(B.cols([
        `<div class="zz-card">${B.heading('Opening hours', '', 3)}${B.text('<p>Tue–Sun 10:00–18:00<br>Fri and Sat until 21:00<br>Closed on Mondays (open on public holidays)</p>')}</div>`,
        `<div class="zz-card">${B.heading('Admission', '', 3)}${B.text('<ul><li>Adults NT$150</li><li>Concessions NT$80 (students, 65+)</li><li>Free for visitors with disabilities and one companion</li><li>Free for everyone on Wednesdays</li></ul>')}</div>`,
        `<div class="zz-card">${B.heading('Guided tours', '', 3)}${B.text('<p>Daily tours in English at 11:00. Meet at the front desk on the ground floor. Groups please book two weeks ahead.</p>')}</div>`,
      ])),
      B.section(B.cols([B.heading('Getting here', 'Harbor MRT Station, Exit 2, then a 5-minute walk.<br>Bus 12 or 36 to “Museum”.<br>40 car spaces and bicycle racks on site.', 2), B.map('Harbor Museum of Art', 'Map showing the museum location')]), { tone: 'soft' }),
      B.section(B.heading('Accessibility', '', 2) + B.accordion([['Step-free access', 'Every gallery is step-free. Wheelchairs and walkers can be borrowed at the front desk.'], ['Blind and partially sighted visitors', 'Audio-described tours and touch objects are available. Please book three days ahead.'], ['Deaf and hard of hearing visitors', 'Sign language interpretation can be booked for tours. All video works are captioned.'], ['Assistance dogs', 'Assistance dogs are welcome.']])),
    ].join(''), 40, { hide: true, desc: 'Opening hours, admission, directions and accessibility.' })
    const about = await EP('About', 'about', [
      X.display('ABOUT', 'A harbour’s memory,<br>open to everyone', 'Harbor Museum of Art is a fictional museum, made to show what you can build with Zhuzhan.'),
      X.steps('History', [['1923', 'Warehouses built', 'Used for cargo for almost sixty years.'], ['1987', 'Museum opens', 'Residents petitioned to keep the warehouses and turn them into a museum.'], ['2019', 'New galleries', 'A glass gallery and a family art studio open.'], ['2026', 'Digital collection', 'The first high-resolution images go online.']]),
      B.section(B.quote('A museum is not a place to lock art away. It is where a city learns to see itself again.', 'Director Hsu Ming-che')),
    ].join(''), 90, { hide: true })
    const posts: [number, string, string, string, number][] = [
      [exh, 'Sea and Light: Contemporary Art from the Harbor', 'Twelve artists respond to the changing light over the port. Now on show.', 'news-1.jpg', 6],
      [exh, 'Everyday Lines: Drawings from the Collection', 'Over 80 drawings from the collection, extended by popular demand.', 'news-7.jpg', 14],
      [exh, 'Paper Tides: Family Workshop Show', 'Collages made by families in our weekend workshops.', 'news-4.jpg', 22],
      [cat, 'Wednesday evenings: free late opening', 'The museum stays open until 21:00 on Wednesdays this spring.', 'venue-warehouse.jpg', 4],
      [cat, 'Long weekend opening hours', 'Open until 20:00 over the long weekend, and on Monday as usual.', 'banner-2.jpg', 9],
      [cat, 'English tours now every day', 'Our volunteer guides now lead an English tour at 11:00 every day.', 'about.jpg', 18],
    ]
    let everyday = 0
    for (const [i, [c, t, e, img, ago]] of posts.entries()) {
      const r = await exec(conn, `INSERT INTO contents (sandbox_id, site_id, kind, title, visibility, author_id, body, excerpt, category_id, featured_media_id, published_at, created_at) VALUES (?, ?, 'post', ?, 'publish', ?, ?, ?, ?, ?, ?, ?)`, [sbx, sid, t, admin, body(B.section(B.text(`<p>${e}</p><p>For more information, call +886 7 000 1987 or write to hello@harbor-museum.example.</p>`) + B.figure(`/seed/${img}`, ''))), e, c, M[img], past(ago, 10 + i), past(ago)])
      if (t.startsWith('Everyday Lines')) everyday = r.insertId
    }
    await exec(conn, 'INSERT INTO feed_items (feed_id, sort, media_id, pre_text, alt, link_type, ref_id, url, start_at, end_at) VALUES ?', [[
      [banner, 1, M['banner-1.jpg'], 'Sea and Light — now on show', 'A vermilion sun setting over a blue sea with rippling lines', 'url', null, u('news?category=exhibitions'), null, null],
      [banner, 2, M['banner-2.jpg'], 'Everyday Lines — extended', 'Fine black lines and a vermilion circle on an off-white ground', 'post', everyday, null, null, null],
    ]])
    await exec(conn, 'INSERT INTO nav_items (navbar_id, sort, title, type, ref_id, url) VALUES ?', [[
      [nav, 1, 'Home', 'page', home, null], [nav, 2, 'Exhibitions', 'category', exh, null], [nav, 3, 'Visit', 'page', visit, null], [nav, 4, 'About', 'page', about, null], [nav, 5, 'News', 'url', null, u('news')], [nav, 6, '中文', 'url', null, '/'],
    ]])
    await T(sid, 'header', 'Header', `<div class="zz-topbar"><div class="zz-container"><span>Open today 10:00–18:00 · Closed Mondays</span><span><a href="${u('visit')}">Visit</a> · <a href="/">中文</a></span></div></div>` + B.navbar(nav, { theme: 'light', search: true }), { author: admin })
    await T(sid, 'footer', 'Footer', `<footer class="zz-footer"><div class="zz-container">${B.cols([`<h3>Harbor Museum of Art</h3><p>1 Harbor Road, Harbor City<br>+886 7 000 1987<br>Tue–Sun 10:00–18:00</p>`, `<h3>Visit</h3><p><a href="${u('visit')}">Hours and admission</a><br><a href="${u('news?category=exhibitions')}">Exhibitions</a><br><a href="${u('about')}">About the museum</a></p>`, `<h3>Other sites</h3><p><a href="/">中文網站</a><br><a href="/t/hall/">Harbor Hall (Chinese)</a><br><a href="/t/archive/">Digital Archive (Chinese)</a></p>`])}<p class="zz-copy">© 2026 Harbor Museum of Art (a fictional museum for a portfolio demo)</p></div></footer>`, { author: admin })
  }

  // ---- 首頁設定、元件設定
  for (const [code, sid] of Object.entries(siteIds)) {
    const [h] = await q<{ id: number }>(conn, `SELECT id FROM contents WHERE site_id = ? AND kind = 'page' AND slug = 'home'`, [sid])
    await exec(conn, "UPDATE sites SET settings = JSON_SET(settings, '$.web.homePageId', ?, '$.web.shareImage', ?) WHERE id = ?", [h.id, code === 'main' ? mediaId['share.jpg'] : null, sid])
    if (code === 'main') continue
    // 選物關掉兩個用不到的元件，展示「多站台元件管理」
    await exec(conn, 'INSERT INTO site_components (site_id, component, enabled, editor, render, synced_at) VALUES ?', [COMPONENTS.map(([k]) => {
      const off = code === 'shop' && (k === 'html' || k === 'site-news')
      return [sid, k, off ? 0 : 1, off ? 0 : 1, off ? 0 : 1, past(code === 'shop' ? 3 : 20)]
    })])
  }

  // ---- 操作記錄
  const L: [number, string, string, string, string, number][] = [
    [30, 'create', '新增頁面', '2027 港町光影藝術節', '/panel/pages', EDITOR], [5, 'update', '發布頁面', '2027 港町光影藝術節', '/panel/pages', EDITOR],
    [12, 'update', '更新頁面', '首頁', '/panel/pages', EDITOR], [8, 'update', '更新導覽列', '主選單', '/panel/navbars', EDITOR],
    [6, 'delete', '移至回收桶', '舊版活動頁（已下架）', '/panel/pages', EDITOR], [5, 'create', '新增外部連結', '港町市文化資源地圖', '/panel/posts', EDITOR],
    [4, 'update', '停用使用者', 'old01（鄭俊宏）', '/panel/users', SUPER], [3, 'update', '更新頁面', '首頁', '/panel/pages', SUPER],
    [2, 'update', '退回文章', '觀眾滿意度調查結果', '/panel/posts', EDITOR], [1, 'io', '匯出操作記錄', '最近 30 天', '/panel/logs', SUPER],
    [0, 'update', '送審文章', '校外教學預約開放', '/panel/posts', WRITER],
  ]
  const names: Record<number, string> = { [SUPER]: '陳淑芬', [EDITOR]: '林冠宇', [WRITER]: '黃詩涵' }
  const logs: unknown[][] = L.map(([ago, action, msg, target, url, u], i) => [sbx, main, 'web', action, u, names[u], '203.0.113.x', url, target, msg, past(ago, 9 + (i % 8), L.length - i)])
  for (let d = 14; d >= 0; d -= 2) for (const u of [SUPER, EDITOR]) logs.push([sbx, main, 'web', 'auth', u, names[u], '203.0.113.x', '/panel/login', names[u], '登入成功', past(d, u === SUPER ? 9 : 8, 30)])
  logs.push([sbx, main, 'web', 'auth', uid[`${main}:pr02`], '吳佩珊', '198.51.100.x', '/panel/login', 'pr02', '登入失敗（密碼錯誤）', past(0, 9, 3)])
  logs.push([sbx, main, 'web', 'auth', uid[`${main}:pr02`], '吳佩珊', '198.51.100.x', '/panel/login', 'pr02', '帳號已鎖定（連續錯誤 3 次）', past(0, 9, 2)])
  await exec(conn, 'INSERT INTO logs (sandbox_id, site_id, type, action, user_id, user_name, ip, url, target, message, created_at) VALUES ?', [logs])
  await exec(conn, 'INSERT INTO logs (sandbox_id, site_id, type, action, user_name, message, created_at) VALUES ?', [[[sbx, main, 'system', 'other', '系統', '清除過期回收桶（0 筆）', past(1, 3)], [sbx, main, 'system', 'other', '系統', '產生網站地圖 sitemap.xml', past(1, 3)]]])
}

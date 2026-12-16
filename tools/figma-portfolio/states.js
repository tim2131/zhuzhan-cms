// 築站 ZHUZHAN CMS：要擷取成 Figma 畫面的頁面（手機 390、平板 834、桌機 1440 各一套）
// path：網址；from＋click：先開清單再點第一筆進明細；fixed：整個畫面就是一個螢幕高（編輯器這類全螢幕工具）
const G = { site: '01 前台・港町美術館', sub: '02 前台・子站台', panel: '03 後台・網站管理' }
const S = (role, group) => (id, name, path, extra) => Object.assign({ id, name, role, group: G[group], path }, extra || {})
const m = S('guest', 'site'), sub = S('guest', 'sub'), lg = S('guest', 'panel'), a = S('admin', 'panel')
module.exports = [
  m('home', '首頁', '/'),
  m('news', '展覽與最新消息', '/news'),
  m('post', '文章內頁', null, { from: '/news', click: 'main a[href^="/post/"]' }),
  m('festival', '藝術節', '/festival'),
  m('visit', '參觀資訊', '/visit'),
  m('about', '關於美術館', '/about'),
  m('faq', '常見問題', '/faq'),
  m('contact', '聯絡我們', '/contact'),

  sub('hall', '子站台・港町表演廳', '/t/hall'),
  sub('hallNews', '子站台・表演廳節目', '/t/hall/news'),
  sub('shop', '子站台・港町選物', '/t/shop'),
  sub('archive', '子站台・港町數位典藏', '/t/archive'),
  sub('en', '子站台・英文版 Harbor Museum of Art', '/t/en'),

  lg('login', '後台登入', '/panel/login'),
  a('pDash', '儀表板', '/panel'),
  a('pPages', '頁面管理', '/panel/pages'),
  a('pEditor', '頁面編輯器', null, { from: '/panel/pages', click: '.content a[href^="/panel/pages/"]:not([href$="revisions"])', fixed: true }),
  a('pPosts', '文章管理', '/panel/posts'),
  a('pTemplates', '模板', '/panel/templates'),
  a('pLayout', '頁首與頁尾', '/panel/layout'),
  a('pRevisions', '修訂版本', null, { from: '/panel/layout', click: 'a[href$="/revisions"]' }),
  a('pMedia', '媒體庫', '/panel/media'),
  a('pTerms', '分類與標籤', '/panel/terms'),
  a('pNavbars', '導覽列', '/panel/navbars'),
  a('pNavbar', '導覽列・編輯', null, { from: '/panel/navbars', click: 'td.title-cell a' }),
  a('pBanners', '橫幅', '/panel/banners'),
  a('pBanner', '橫幅・編輯', null, { from: '/panel/banners', click: 'a[href^="/panel/banners/"]' }),
  a('pMarquees', '跑馬燈', '/panel/marquees'),
  a('pStyle', '全站樣式', '/panel/style'),
  a('pCss', '全站樣式・自訂 CSS', '/panel/style?tab=css'),
  a('pSettings', '網站設定', '/panel/settings'),
  a('pUsers', '使用者', '/panel/users'),
  a('pUserSettings', '帳號安全設定', '/panel/user-settings'),
  a('pPerms', '權限總覽', '/panel/permissions'),
  a('pLogs', '操作記錄', '/panel/logs'),
  a('pSites', '多站台', '/panel/sites'),
  a('pComponents', '元件管理', '/panel/components'),
  a('pHelp', '操作說明', '/panel/help'),
  a('pProfile', '個人專區', '/panel/profile'),
  // AI 助手：儀表板「用 AI 建立頁面」→ 空白頁的「用 AI 開始」→ 產生結果（放在最後擷取，建立的頁面不會影響前面的畫面）
  a('pAiStart', '頁面編輯器・用 AI 開始', null, { from: '/panel', click: '.quick-ai', fixed: true }),
  a('pEditorAi', '頁面編輯器・AI 產生結果', null, { from: '/panel', click: '.quick-ai', fixed: true, act: [
    { fill: ['#ed-ai-in', '做一個春季講座的活動頁：主視覺、亮點、時程、常見問題、報名按鈕'] }, { press: ['#ed-ai-in', 'Enter'] }, { wait: 3000 },
  ] }),
]
// 網址 → 畫面 id
module.exports.route = function (path) {
  const p = path.replace(/[?#].*$/, '').replace(/\/$/, '') || '/'
  const q = path.includes('tab=css')
  const R = [
    [/^\/$/, 'home'], [/^\/news$/, 'news'], [/^\/post\/\d+$/, 'post'], [/^\/festival$/, 'festival'], [/^\/visit$/, 'visit'], [/^\/about$/, 'about'], [/^\/faq$/, 'faq'], [/^\/contact$/, 'contact'],
    [/^\/t\/hall$/, 'hall'], [/^\/t\/hall\/news$/, 'hallNews'], [/^\/t\/shop$/, 'shop'], [/^\/t\/archive$/, 'archive'], [/^\/t\/en$/, 'en'],
    [/^\/panel\/login$/, 'login'], [/^\/panel$/, 'pDash'], [/^\/panel\/pages$/, 'pPages'], [/^\/panel\/pages\/\d+$/, 'pEditor'], [/^\/panel\/posts$/, 'pPosts'],
    [/^\/panel\/templates$/, 'pTemplates'], [/^\/panel\/layout$/, 'pLayout'], [/^\/panel\/templates\/\d+\/revisions$/, 'pRevisions'], [/^\/panel\/media$/, 'pMedia'], [/^\/panel\/terms$/, 'pTerms'],
    [/^\/panel\/navbars$/, 'pNavbars'], [/^\/panel\/navbars\/\d+$/, 'pNavbar'], [/^\/panel\/banners$/, 'pBanners'], [/^\/panel\/banners\/\d+$/, 'pBanner'], [/^\/panel\/marquees$/, 'pMarquees'],
    [/^\/panel\/style$/, q ? 'pCss' : 'pStyle'], [/^\/panel\/settings$/, 'pSettings'], [/^\/panel\/users$/, 'pUsers'], [/^\/panel\/user-settings$/, 'pUserSettings'], [/^\/panel\/permissions$/, 'pPerms'],
    [/^\/panel\/logs$/, 'pLogs'], [/^\/panel\/sites$/, 'pSites'], [/^\/panel\/components$/, 'pComponents'], [/^\/panel\/help$/, 'pHelp'], [/^\/panel\/profile$/, 'pProfile'],
  ]
  for (const [re, id] of R) if (re.test(p)) return id
  return null
}

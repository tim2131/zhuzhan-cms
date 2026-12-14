// 前台介面文字：依站台的語言設定（網站設定 → 網站語言）切換
const zh = {
  skip: '跳到主要內容', toTop: '回到頁首', notFound: '找不到這個頁面', notFoundDesc: '可能已經移除、改了網址，或還沒公開。', home: '回到首頁', searchSite: '搜尋網站',
  prev: '上一篇', next: '下一篇', prevNext: '上一篇與下一篇', views: (n: string) => `瀏覽 ${n} 次`, tags: '標籤', news: '最新消息', noPosts: '這裡還沒有文章', pages: '分頁', page: (n: number) => `第 ${n} 頁`,
  search: '搜尋', searchKw: '搜尋關鍵字', searchPh: '輸入關鍵字', found: (n: number, q: string) => `找到 ${n} 筆「${q}」的結果`, none: (q: string) => `找不到「${q}」，換個關鍵字試試。`, searchFor: (q: string) => `搜尋「${q}」`, pageKind: '頁面', postKind: '文章',
  locked: (k: string) => `這${k === 'page' ? '個頁面' : '篇文章'}受密碼保護，請輸入密碼。`, password: '密碼', view: '查看', wrongPw: '密碼不正確', tooMany: '嘗試太多次，請稍後再試',
  external: '外部連結', newWin: '（另開新視窗）', more: '看更多', notice: '公告', pause: '暫停', play: '播放', pauseSlides: '暫停輪播', playSlides: '播放輪播', prevSlide: '上一張', nextSlide: '下一張',
  slide: (i: number, n: number) => `第 ${i} 張，共 ${n} 張`, slides: '主視覺輪播', carousel: '輪播', slideRole: '投影片', menu: '主選單', openMenu: '開啟選單', closeMenu: '關閉選單', noVenueNews: '各館目前沒有最新消息', disabled: '這個網站暫停服務中', missing: '找不到這個網站',
}
type Dict = typeof zh
const en: Dict = {
  skip: 'Skip to main content', toTop: 'Back to top', notFound: 'Page not found', notFoundDesc: 'It may have been moved, renamed, or not published yet.', home: 'Back to home', searchSite: 'Search the site',
  prev: 'Previous', next: 'Next', prevNext: 'Previous and next posts', views: (n) => `${n} views`, tags: 'Tags', news: 'News', noPosts: 'No posts yet', pages: 'Pagination', page: (n) => `Page ${n}`,
  search: 'Search', searchKw: 'Search keywords', searchPh: 'Type a keyword', found: (n, q) => `${n} result${n === 1 ? '' : 's'} for “${q}”`, none: (q) => `Nothing found for “${q}”. Try another keyword.`, searchFor: (q) => `Search: ${q}`, pageKind: 'Page', postKind: 'Post',
  locked: (k) => `This ${k === 'page' ? 'page' : 'post'} is password protected.`, password: 'Password', view: 'View', wrongPw: 'Incorrect password', tooMany: 'Too many attempts. Please try again later.',
  external: 'External link', newWin: ' (opens in a new window)', more: 'More', notice: 'Notice', pause: 'Pause', play: 'Play', pauseSlides: 'Pause slideshow', playSlides: 'Play slideshow', prevSlide: 'Previous slide', nextSlide: 'Next slide',
  slide: (i, n) => `Slide ${i} of ${n}`, slides: 'Featured slideshow', carousel: 'carousel', slideRole: 'slide', menu: 'Main menu', openMenu: 'Open menu', closeMenu: 'Close menu', noVenueNews: 'No venue news yet', disabled: 'This site is temporarily unavailable', missing: 'Site not found',
}
export const dict = (lang?: string): Dict => (lang === 'en' ? en : zh)
export const dateFmt = (lang: string | undefined, iso: string | null, long = false) => (iso ? new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: long ? 'long' : '2-digit', day: '2-digit' }).format(new Date(iso)) : '')

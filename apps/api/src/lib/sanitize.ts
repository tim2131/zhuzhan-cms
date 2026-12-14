// 內容淨化（ISO 27001 A.8.28 安全程式設計）：編輯器送來的 HTML、CSS 一律在伺服器端白名單過濾
// - 移除 script、template、noscript、on* 事件屬性、javascript: 網址
// - iframe 只允許影片與地圖服務
// - CSS 擋 @import、expression()、javascript:、-moz-binding、單獨的 behavior（transition-behavior、scroll-behavior 可用）
import sanitizeHtml from 'sanitize-html'

const IFRAME_HOSTS = ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'www.google.com', 'maps.google.com']

const TAGS = [
  'section', 'article', 'header', 'footer', 'nav', 'aside', 'main', 'div', 'span', 'p', 'br', 'hr', 'wbr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'mark', 'sub', 'sup', 'abbr', 'cite', 'q', 'time',
  'blockquote', 'pre', 'code', 'kbd', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'picture', 'source', 'figure', 'figcaption', 'video', 'audio', 'track', 'iframe',
  'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'details', 'summary', 'button', 'form', 'label', 'input', 'select', 'option', 'svg', 'path', 'circle', 'rect', 'g', 'line', 'polyline', 'polygon',
]
const COMMON = ['class', 'id', 'style', 'title', 'role', 'lang', 'dir', 'hidden', 'tabindex', 'data-*', 'aria-*']

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: TAGS,
  // 這些元素連同內容一起移除（template、noscript 的內容不在節點樹裡，檢查不到屬性）
  nonTextTags: ['script', 'style', 'template', 'noscript', 'textarea', 'title', 'object', 'embed'],
  allowedAttributes: {
    '*': COMMON,
    a: ['href', 'target', 'rel', 'download', 'hreflang'],
    img: ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding'],
    source: ['src', 'srcset', 'sizes', 'type', 'media'],
    video: ['src', 'poster', 'controls', 'muted', 'loop', 'playsinline', 'preload', 'width', 'height'],
    audio: ['src', 'controls', 'preload', 'loop'],
    track: ['src', 'kind', 'srclang', 'label', 'default'],
    iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'loading', 'referrerpolicy'],
    td: ['colspan', 'rowspan', 'headers'], th: ['colspan', 'rowspan', 'scope', 'headers'], col: ['span'],
    details: ['open'], button: ['type', 'name', 'value'], form: ['action', 'method'], label: ['for'],
    input: ['type', 'name', 'placeholder', 'value', 'required', 'autocomplete'], select: ['name'], option: ['value', 'selected'],
    time: ['datetime'], ol: ['start', 'reversed', 'type'],
    svg: ['viewbox', 'xmlns', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'aria-hidden', 'focusable'],
    path: ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'], circle: ['cx', 'cy', 'r', 'fill', 'stroke'],
    rect: ['x', 'y', 'width', 'height', 'rx', 'fill', 'stroke'], g: ['fill', 'stroke'], line: ['x1', 'y1', 'x2', 'y2', 'stroke'],
    polyline: ['points', 'fill', 'stroke'], polygon: ['points', 'fill', 'stroke'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'], source: ['http', 'https'] },
  allowedSchemesAppliedToAttributes: ['href', 'src', 'cite', 'action', 'poster', 'srcset', 'data', 'background', 'formaction'],
  allowProtocolRelative: false,
  allowedIframeHostnames: IFRAME_HOSTS,
  allowIframeRelativeUrls: false,
  parseStyleAttributes: false,
  transformTags: {
    '*': (tagName, attribs) => ({ tagName, attribs: transformStyle(attribs) }),
    // img 的 data: 網址只允許一般圖片（png、jpeg、gif、webp），其他類型移除
    img: (tagName, attribs) => {
      if (attribs.src && /^\s*data:/i.test(attribs.src) && !/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(attribs.src.trim())) delete attribs.src
      const out = transformStyle(attribs)
      return { tagName, attribs: out }
    },
    // 另開視窗的連結補上 rel，避免被開啟的頁面操控原頁（reverse tabnabbing）
    a: (tagName, attribs) => {
      if (attribs.target === '_blank') attribs.rel = 'noopener noreferrer'
      // 有專屬轉換的標籤不會再套用 '*'，樣式要在這裡一併淨化
      return { tagName, attribs: transformStyle(attribs) }
    },
  },
}

function transformStyle(attribs: sanitizeHtml.Attributes) {
  if (attribs.style) {
    const s = cleanInlineStyle(attribs.style)
    if (s) attribs.style = s
    else delete attribs.style
  }
  return attribs
}

const DANGEROUS_CSS = [
  /@import/gi,
  /expression\s*\(/gi,
  /javascript\s*:/gi,
  /vbscript\s*:/gi,
  /-moz-binding/gi,
  /(^|[;{\s])behavior\s*:/gi,
  /<\/?style/gi,
  /<!--|-->/g,
]

/** url() 只允許 http(s)、站內相對路徑與 data:image（非 SVG） */
const cleanUrls = (css: string) =>
  css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (all, _q, u: string) => {
    const v = u.trim()
    if (/^(https?:)?\/\//i.test(v) || /^\/(?!\/)/.test(v) || /^[\w.-]+\.(png|jpe?g|gif|webp|woff2?)$/i.test(v)) return all
    if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(v)) return all
    return 'none'
  })

export function cleanCss(css: string) {
  let out = css.slice(0, 100_000)
  for (const re of DANGEROUS_CSS) out = out.replace(re, (m, pre: string | undefined) => (typeof pre === 'string' && /behavior/i.test(m) ? pre : ''))
  return cleanUrls(out)
}

function cleanInlineStyle(style: string) {
  return cleanCss(style).replace(/[<>]/g, '').trim()
}

export function cleanHtml(html: string) {
  return sanitizeHtml(html, OPTIONS)
}

/** 純文字欄位（標題、摘要等）去掉所有標籤 */
export const plain = (s: string) => sanitizeHtml(s, { allowedTags: [], allowedAttributes: {} }).trim()

export interface Body { html: string; css: string }
export const cleanBody = (b: Body): Body => ({ html: cleanHtml(b.html ?? ''), css: cleanCss(b.css ?? '') })

/** 比對內容是否有變（忽略空白差異），用來決定要不要多存一個修訂版本 */
export const sameBody = (a: Body | null, b: Body | null) => !!a && !!b && norm(a.html) === norm(b.html) && norm(a.css) === norm(b.css)
const norm = (s: string) => (s ?? '').replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim()

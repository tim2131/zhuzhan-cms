import { wfetch } from '../lib/api'
import { IMAGE_WIDTHS } from '@zz/shared'
import SEED_WIDTHS from './seed-widths.json'
// 動態元件：前台、預覽與編輯器畫布共用同一份程式（畫面才會一模一樣）
// 內容 HTML 已在伺服器淨化；這裡由 API 資料組 HTML 時一律跳脫
export interface WidgetCtx {
  site: string
  /** 站台語言（介面文字） */
  lang?: string
  /** 子站台路徑前綴，例如 /t/demo-es */
  base: string
  /** 編輯器畫布：連結不跳頁、輪播不自動播放 */
  editor?: boolean
  doc?: Document
}

import { dateFmt, dict } from './i18n'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const safeHref = (u: unknown) => { const s = String(u ?? ''); return /^(https?:|\/|#|mailto:|tel:)/i.test(s) ? s : '#' }

const cache = new Map<string, Promise<unknown>>()
export function getJson<T>(url: string, fresh = false): Promise<T> {
  if (fresh || !cache.has(url)) cache.set(url, wfetch(url, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null))
  return cache.get(url) as Promise<T>
}
export const clearWidgetCache = () => cache.clear()

type Props = Record<string, unknown>
const props = (el: HTMLElement): Props => { try { return JSON.parse(el.getAttribute('data-props') || '{}') } catch { return {} } }

/* ------------------------------------------------------------ 導覽列 */
interface NavNode { title: string; href: string | null; children: NavNode[] }
interface NavData { brand: { mode: string; text: string; image: { src: string; alt: string } | null; href: string }; items: NavNode[] }
function navHtml(n: NavNode, depth: number, t: ReturnType<typeof dict>): string {
  const sub = n.children.length ? `<ul class="zz-sub">${n.children.map((c) => navHtml(c, depth + 1, t)).join('')}</ul>` : ''
  if (n.children.length && depth === 0) return `<li><button type="button" aria-expanded="false">${esc(n.title)}<span aria-hidden="true">▾</span></button>${sub}</li>`
  const ext = n.href && /^https?:/i.test(n.href) && !n.href.startsWith(location.origin)
  const link = n.href ? `<a href="${esc(safeHref(n.href))}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(n.title)}${ext ? `<span class="zz-sr">${t.newWin}</span>` : ''}</a>` : `<span>${esc(n.title)}</span>`
  return `<li>${link}${sub}</li>`
}
async function navbar(el: HTMLElement, p: Props, ctx: WidgetCtx) {
  const t = dict(ctx.lang)
  const d = p.nav ? await getJson<NavData>(`/api/pub/${ctx.site}/nav/${p.nav}`) : null
  const theme = p.theme === 'dark' ? ' is-dark' : ''
  if (!d) { el.innerHTML = ctx.editor ? '<div class="zz-empty">請在右側設定選擇導覽列</div>' : ''; return }
  const brand = d.brand.mode === 'none' ? '' : `<a class="zz-brand" href="${esc(d.brand.href)}">${d.brand.image ? `<img src="${esc(d.brand.image.src)}" alt="${esc(d.brand.image.alt)}">` : esc(d.brand.text)}</a>`
  const search = p.search ? `<form class="zz-search zz-nav-search" role="search" action="${esc(ctx.base)}/search"><label class="zz-sr" for="zz-nav-q">${t.search}</label><input id="zz-nav-q" name="q" type="search" placeholder="${t.search}"><button type="submit">${t.search}</button></form>` : ''
  el.innerHTML = `<nav class="zz-nav${theme}${p.sticky ? ' is-sticky' : ''}" aria-label="${t.menu}"><div class="zz-container zz-nav-inner">${brand}<button type="button" class="zz-nav-toggle" aria-expanded="false" aria-controls="zz-nav-panel"><span></span><b class="zz-sr">${t.openMenu}</b></button><div class="zz-nav-panel" id="zz-nav-panel"><button type="button" class="zz-nav-toggle zz-nav-close" aria-label="${t.closeMenu}"><span style="background:transparent"></span>✕</button><ul class="zz-menu">${d.items.map((i) => navHtml(i, 0, t)).join('')}</ul>${search}</div></div></nav>`
  const nav = el.querySelector('.zz-nav')!
  el.querySelectorAll<HTMLButtonElement>('.zz-nav-toggle').forEach((b) => b.addEventListener('click', () => {
    const open = !nav.classList.contains('is-open'); nav.classList.toggle('is-open', open)
    el.querySelector('.zz-nav-toggle')!.setAttribute('aria-expanded', String(open))
  }))
  el.querySelectorAll<HTMLButtonElement>('.zz-menu > li > button').forEach((b) => b.addEventListener('click', () => {
    const li = b.parentElement!; const open = !li.classList.contains('is-open'); li.classList.toggle('is-open', open); b.setAttribute('aria-expanded', String(open))
  }))
  // Esc 關閉手機選單（鍵盤操作）
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') nav.classList.remove('is-open') })
}

/* ------------------------------------------------------------ 輪播橫幅 */
interface FeedData { type: string; items: { text: string; preText: string; alt: string; href: string | null; image: { src: string } | null }[] }
async function banner(el: HTMLElement, p: Props, ctx: WidgetCtx) {
  const t = dict(ctx.lang)
  const d = p.feed ? await getJson<FeedData>(`/api/pub/${ctx.site}/feed/${p.feed}`) : null
  if (!d || !d.items.length) { el.innerHTML = ctx.editor ? '<div class="zz-empty">請在右側設定選擇橫幅，或到「橫幅」新增圖片</div>' : ''; return }
  const h = Number(p.height) || 420
  el.innerHTML = `<div class="zz-banner" role="region" aria-roledescription="${t.carousel}" aria-label="${t.slides}" style="--h:${h}px"><div class="zz-banner-track" tabindex="0">${d.items.map((it, i) => {
    const img = `<img src="${esc(it.image!.src)}"${srcsetAttr(it.image!.src, '100vw')} alt="${esc(it.alt)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>${it.preText ? `<div class="zz-slide-cap"><div class="zz-container">${esc(it.preText)}</div></div>` : ''}`
    return `<div class="zz-slide" role="group" aria-roledescription="${t.slideRole}" aria-label="${t.slide(i + 1, d.items.length)}">${it.href ? `<a href="${esc(safeHref(it.href))}">${img}</a>` : img}</div>`
  }).join('')}</div>${d.items.length > 1 ? `${p.arrows !== false ? '<button type="button" class="zz-banner-arrow prev" aria-label="${t.prevSlide}"></button><button type="button" class="zz-banner-arrow next" aria-label="${t.nextSlide}"></button>' : ''}<div class="zz-banner-dots">${d.items.map((_, i) => `<button type="button" aria-label="${t.slide(i + 1, d.items.length)}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div>${p.autoplay ? `<button type="button" class="zz-banner-pause">${t.pauseSlides}</button>` : ''}` : ''}</div>`
  const track = el.querySelector<HTMLElement>('.zz-banner-track')!
  const dots = [...el.querySelectorAll<HTMLButtonElement>('.zz-banner-dots button')]
  let idx = 0
  const go = (i: number) => { idx = (i + d.items.length) % d.items.length; track.scrollTo({ left: idx * track.clientWidth }) ; dots.forEach((b, k) => b.setAttribute('aria-current', String(k === idx))) }
  track.addEventListener('scroll', () => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i !== idx) { idx = i; dots.forEach((b, k) => b.setAttribute('aria-current', String(k === idx))) } }, { passive: true })
  el.querySelector('.prev')?.addEventListener('click', () => go(idx - 1))
  el.querySelector('.next')?.addEventListener('click', () => go(idx + 1))
  dots.forEach((b, i) => b.addEventListener('click', () => go(i)))
  track.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(idx - 1); if (e.key === 'ArrowRight') go(idx + 1) })
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (p.autoplay && !ctx.editor && !reduce && d.items.length > 1) {
    let paused = false
    const timer = setInterval(() => { if (!paused && !document.hidden && el.isConnected) go(idx + 1); if (!el.isConnected) clearInterval(timer) }, 6000)
    const btn = el.querySelector<HTMLButtonElement>('.zz-banner-pause')!
    btn.addEventListener('click', () => { paused = !paused; btn.textContent = paused ? t.playSlides : t.pauseSlides })
    el.addEventListener('mouseenter', () => { paused = true }); el.addEventListener('mouseleave', () => { paused = btn.textContent === t.playSlides })
    el.addEventListener('focusin', () => { paused = true })
  } else el.querySelector('.zz-banner-pause')?.remove()
}

/* ------------------------------------------------------------ 跑馬燈 */
async function marquee(el: HTMLElement, p: Props, ctx: WidgetCtx) {
  const t = dict(ctx.lang)
  const d = p.feed ? await getJson<FeedData>(`/api/pub/${ctx.site}/feed/${p.feed}`) : null
  if (!d || !d.items.length) { el.innerHTML = ctx.editor ? '<div class="zz-empty">請在右側設定選擇跑馬燈</div>' : ''; return }
  const items = d.items.map((it) => (it.href ? `<a href="${esc(safeHref(it.href))}">${esc(it.text)}</a>` : `<span>${esc(it.text)}</span>`)).join('')
  el.innerHTML = `<div class="zz-marquee" role="region" aria-label="${t.notice}"><div class="zz-container"><span class="zz-marquee-label">${t.notice}</span><div class="zz-marquee-view"><div class="zz-marquee-run" style="--sec:${Number(p.seconds) || 24}s">${items}</div></div><button type="button" class="zz-marquee-btn" aria-pressed="false">${t.pause}</button></div></div>`
  const box = el.querySelector('.zz-marquee')!; const btn = el.querySelector<HTMLButtonElement>('.zz-marquee-btn')!
  btn.addEventListener('click', () => { const on = !box.classList.contains('is-paused'); box.classList.toggle('is-paused', on); btn.textContent = on ? t.play : t.pause; btn.setAttribute('aria-pressed', String(on)) })
}

/* ------------------------------------------------------------ 文章卡片、子站台消息、瀏覽計數 */
interface PostsData { items: { id: number; title: string; excerpt: string; url: string; external: boolean; publishedAt: string; category: { name: string } | null; image: { src: string; alt: string } | null }[] }
async function postCards(el: HTMLElement, p: Props, ctx: WidgetCtx) {
  const t = dict(ctx.lang)
  const qs = new URLSearchParams({ per: String(Number(p.count) || 6) }); if (p.category) qs.set('category', String(p.category))
  const d = await getJson<PostsData>(`/api/pub/${ctx.site}/posts?${qs}`)
  const head = p.title ? `<div class="zz-cards-head"><div>${p.subtitle ? `<span class="zz-kick">${esc(p.subtitle)}</span>` : ''}<h2>${esc(p.title)}</h2></div>${p.moreHref && p.moreHref !== '#' ? `<a href="${esc(ctx.base + String(p.moreHref).replace(/^\/t\/[^/]+/, ''))}">${esc(p.more || t.more)} →</a>` : ''}</div>` : ''
  const cards = d?.items.length ? `<div class="zz-cards zz-cols-${Number(p.cols) || 3}" style="--cols:${Number(p.cols) || 3}">${d.items.map((it) => `<a class="zz-post" href="${esc(safeHref(it.url))}"${it.external ? ' target="_blank" rel="noopener noreferrer"' : ''}><div class="zz-post-img">${it.image ? `<img src="${esc(it.image.src)}"${srcsetAttr(it.image.src, '(max-width: 600px) 100vw, (max-width: 1024px) 50vw, 400px')} alt="" loading="lazy">` : ''}</div><div class="zz-post-body"><div class="zz-post-meta">${it.category ? `<span class="cat">${esc(it.category.name)}</span>` : ''}<time datetime="${esc(it.publishedAt)}">${dateFmt(ctx.lang, it.publishedAt)}</time>${it.external ? `<span>${t.external}<span class="zz-sr">${t.newWin}</span></span>` : ''}</div><div class="zz-post-title">${esc(it.title)}</div>${it.excerpt ? `<div class="zz-post-ex">${esc(it.excerpt)}</div>` : ''}</div></a>`).join('')}</div>` : `<div class="zz-empty">${t.noPosts}</div>`
  el.innerHTML = head + cards
}
async function siteNews(el: HTMLElement, p: Props, ctx: WidgetCtx) {
  const d = await getJson<{ items: { title: string; site: string; url: string; publishedAt: string }[] }>(`/api/pub/${ctx.site}/site-news?count=${Number(p.count) || 6}`)
  el.innerHTML = `${p.title ? `<div class="zz-cards-head"><div><span class="zz-kick">VENUES</span><h2>${esc(p.title)}</h2></div></div>` : ''}${d?.items.length ? `<ul class="zz-news-list">${d.items.map((i) => `<li><a href="${esc(safeHref(i.url))}"><time>${dateFmt(ctx.lang, i.publishedAt)}</time><span class="src">${esc(i.site)}</span><span>${esc(i.title)}</span></a></li>`).join('')}</ul>` : `<div class="zz-empty">${dict(ctx.lang).noVenueNews}</div>`}`
}
function viewCounter(el: HTMLElement, p: Props) {
  const n = Number((el.closest('[data-views]') as HTMLElement | null)?.dataset.views ?? 0)
  el.innerHTML = `<div class="zz-counter">${esc(p.prefix ?? '瀏覽')}<b>${n.toLocaleString('zh-TW')}</b>${esc(p.suffix ?? '次')}</div>`
}

const MOUNT: Record<string, (el: HTMLElement, p: Props, ctx: WidgetCtx) => void | Promise<void>> = {
  navbar, banner, marquee, 'post-cards': postCards, 'site-news': siteNews, 'view-counter': viewCounter,
}

export async function mountWidget(el: HTMLElement, ctx: WidgetCtx) {
  const fn = MOUNT[el.getAttribute('data-zz') ?? '']
  if (fn) await fn(el, props(el), ctx)
}

/** 分頁元件（靜態 HTML 也要能切換）：方向鍵、Home/End 也能操作 */
export function initTabs(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('.zz-tabs').forEach((box) => {
    if (box.dataset.ready) return
    box.dataset.ready = '1'
    const tabs = [...box.querySelectorAll<HTMLButtonElement>('.zz-tab')]
    const panels = [...box.querySelectorAll<HTMLElement>('.zz-tab-panel')]
    const pick = (i: number) => tabs.forEach((t, k) => { t.classList.toggle('is-active', k === i); t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; if (panels[k]) panels[k].hidden = k !== i })
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => pick(i))
      t.addEventListener('keydown', (e) => { const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1; if (n >= 0 || e.key === 'ArrowLeft') { e.preventDefault(); const k = (n + tabs.length) % tabs.length; pick(k); tabs[k].focus() } })
    })
  })
}

/** 地圖：前台才載入 Google 地圖（編輯器顯示預覽圖，避免畫布一直重新載入） */
export function initMaps(root: ParentNode, editor = false) {
  if (editor) return
  root.querySelectorAll<HTMLElement>('.zz-map[data-q]').forEach((m) => {
    if (m.querySelector('iframe')) return
    const q = m.dataset.q ?? ''
    m.innerHTML = `<iframe title="${esc(m.getAttribute('title') ?? '地圖')}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed"></iframe>`
  })
}

/** 進場動畫：頂層區塊套用全站預設；元件可以用 data-zz-motion 覆寫（none 代表這塊不要動畫） */
export function initMotion(root: HTMLElement, preset: string, onScroll: boolean) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const blocks = [...root.children, ...root.querySelectorAll('[data-zz-motion]')] as HTMLElement[]
  const targets = [...new Set(blocks)].filter((el) => { const m = el.getAttribute('data-zz-motion') ?? preset; return m && m !== 'none' })
  if (reduce || !targets.length) return
  targets.forEach((el) => { if (!el.hasAttribute('data-zz-motion')) el.setAttribute('data-zz-motion', preset); el.classList.add('zz-anim') })
  if (!onScroll || !('IntersectionObserver' in window)) { requestAnimationFrame(() => targets.forEach((el) => el.classList.add('is-in'))); return }
  const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target) } }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' })
  targets.forEach((el) => io.observe(el))
}

const MEDIA_SRC = /^\/api\/media\/\d+\/file$/
const SEED_SRC = /^\/seed\/([a-z0-9-]+)\.jpg$/
/** 圖片的候選清單：媒體庫圖片由伺服器產生 WebP 縮小版（原圖較小就給原圖）；範例圖片用建置時產生好的檔案（tools/seed-webp.py） */
function candidates(src: string): string | null {
  if (MEDIA_SRC.test(src)) return [...IMAGE_WIDTHS.map((n) => `${src}?w=${n} ${n}w`), `${src} 2560w`].join(', ')
  const m = SEED_SRC.exec(src)
  const seed = m ? (SEED_WIDTHS as Record<string, { w: number; v: number[] }>)[m[1]] : undefined
  if (!seed?.v.length) return null
  return [...seed.v.map((n) => `/seed/${m![1]}-${n}.webp ${n}w`), `${src} ${seed.w}w`].join(', ')
}
/** 動態元件產生 HTML 時直接帶 srcset（在插入前就決定好，瀏覽器不會先抓一次原圖） */
const srcsetAttr = (src: string, sizes: string) => { const set = candidates(src); return set ? ` srcset="${esc(set)}" sizes="${sizes}"` : '' }
/**
 * 圖片加上 srcset：依顯示寬度載入 640／1280／1920 的 WebP 縮小版。
 * sizes 用圖片目前的版面寬度，看不到的圖（輪播其他張、收合的分頁）以螢幕寬度計
 */
export function responsiveImages(root: ParentNode) {
  const vw = window.innerWidth || 1280
  for (const img of root.querySelectorAll<HTMLImageElement>('img[src]:not([srcset])')) {
    const set = candidates(img.getAttribute('src') ?? '')
    if (!set) continue
    const w = Math.ceil(img.getBoundingClientRect().width)
    img.sizes = w > 0 ? `${Math.min(w, vw)}px` : '100vw'
    img.srcset = set
    if (!img.hasAttribute('decoding')) img.decoding = 'async'
  }
}

export async function hydrate(root: HTMLElement, ctx: WidgetCtx, disabled: string[] = []) {
  // 子站台關閉的元件：前台不顯示
  for (const k of disabled) root.querySelectorAll(`[data-zz-c="${k}"]`).forEach((el) => el.remove())
  if (!ctx.editor) responsiveImages(root) // 編輯器畫布不改：元件的 src 會被使用者換掉，多出來的 srcset 會讓畫面停在舊圖
  initTabs(root)
  initMaps(root, ctx.editor)
  await Promise.all([...root.querySelectorAll<HTMLElement>('[data-zz]')].map((el) => mountWidget(el, ctx)))
}

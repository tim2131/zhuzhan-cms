// GrapesJS 設定：32 種元件、元件設定（traits）、元件庫、三種裝置寬度、畫布樣式與前台一致
import grapesjs, { type Component, type Editor } from 'grapesjs'
import 'grapesjs/dist/css/grapes.min.css'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement, type ComponentType } from 'react'
import * as I from 'lucide-react'
import { B, fontHref, themeVars, type ThemeSettings } from '@zz/shared'
import siteCssUrl from '../../site/site.css?url'
import { initTabs, mountWidget } from '../../site/widgets'

export interface Option { id: string | number; label: string }
export interface GjsOpts {
  container: HTMLElement; blocksEl: HTMLElement; layersEl: HTMLElement; traitsEl: HTMLElement
  components: { key: string; label: string; category: string }[]
  categories: Record<string, string>
  theme: ThemeSettings; site: string; base: string
  lists: { navs: Option[]; banners: Option[]; marquees: Option[]; categories: Option[] }
  pickMedia: (accept: 'image' | 'any', done: (m: { src: string; alt: string; name: string; size: number }) => void) => void
  editHtml: (current: string, done: (html: string) => void) => void
  /** 編輯器內的提示（例如貼上的位置不對） */
  notify?: (msg: string) => void
  html: string; css: string
  /** 只畫頁首或頁尾時，畫布不需要整頁高度 */
  part?: 'header' | 'footer'
}

const icon = (C: ComponentType<{ size?: number; strokeWidth?: number }>) => renderToStaticMarkup(createElement(C, { size: 22, strokeWidth: 1.6 }))
const ICONS: Record<string, string> = {
  'col-1': icon(I.Square), 'col-2': icon(I.Columns2), 'col-3': icon(I.Columns3), 'col-37': icon(I.PanelLeft), section: icon(I.RectangleHorizontal), container: icon(I.Box), 'theme-section': icon(I.PaintBucket),
  text: icon(I.Pilcrow), link: icon(I.Link), 'link-block': icon(I.SquareMousePointer), quote: icon(I.Quote), heading: icon(I.Heading), html: icon(I.CodeXml), code: icon(I.Code),
  video: icon(I.SquarePlay), map: icon(I.MapPin), audio: icon(I.AudioLines), file: icon(I.Paperclip), hero: icon(I.Image), gallery: icon(I.LayoutGrid), figure: icon(I.ImageIcon), 'media-text': icon(I.LayoutPanelLeft),
  accordion: icon(I.ListCollapse), button: icon(I.RectangleEllipsis), tabs: icon(I.PanelTop), search: icon(I.Search),
  banner: icon(I.GalleryHorizontal), marquee: icon(I.Megaphone), navbar: icon(I.Menu), 'post-cards': icon(I.Newspaper), 'site-news': icon(I.Building2), 'view-counter': icon(I.Eye),
}
export const LAYOUT_ICON = icon(I.LayoutTemplate)
export const MINE_ICON = icon(I.Star)

/** 新拖進來的元件預設內容（示範文字，使用者再改） */
function defaults(key: string, l: GjsOpts['lists']): string {
  const cell = (t: string) => B.text(`<p>${t}</p>`)
  const map: Record<string, () => string> = {
    'col-1': () => B.cols([cell('單欄內容')], '1'), 'col-2': () => B.cols([cell('左欄內容'), cell('右欄內容')], '2'),
    'col-3': () => B.cols([cell('第一欄'), cell('第二欄'), cell('第三欄')], '3'), 'col-37': () => B.cols([cell('窄欄'), cell('寬欄內容')], '37'),
    section: () => B.section(B.heading('區塊標題', '用一句話說明這個區塊。')), container: () => B.container(cell('放進容器的內容')),
    'theme-section': () => B.themeSection(B.heading('重點訊息', '用主題色強調的區段。', 2, 'center')),
    text: () => B.text('<p>在這裡輸入文字。選取文字後可以設定粗體、斜體與連結。</p>'), link: () => B.link('連結文字', '#'),
    'link-block': () => B.linkBlock('<div class="zz-card"><h3>卡片標題</h3><p>整張卡片都可以點。</p></div>'), quote: () => B.quote('引用的一段話。', '出處'),
    heading: () => B.heading('標題', '副標或說明文字'), html: () => B.html('<p>自訂 HTML 內容</p>'), code: () => B.code('const hello = "world"'),
    video: () => B.video('', '影片標題'), map: () => B.map('示範縣示範市府前路 1 號', '位置地圖'), audio: () => B.audio('', '音訊標題'), file: () => B.file('附件名稱.pdf', '#', '—'),
    hero: () => B.hero('/seed/banner-1.jpg', '大標題', '一句話說明這一頁。', B.buttons([B.button('了解更多', '#')]), { kicker: 'WELCOME' }),
    gallery: () => B.gallery([['/seed/news-1.jpg', '圖片說明一'], ['/seed/news-3.jpg', '圖片說明二'], ['/seed/news-8.jpg', '圖片說明三']]),
    figure: () => B.figure('/seed/news-3.jpg', '請描述圖片內容', '圖說文字'),
    'media-text': () => B.mediaText('/seed/about.jpg', '請描述圖片內容', '標題', '說明文字，介紹這個主題。', { btn: B.button('了解更多', '#') }),
    accordion: () => B.accordion([['第一個問題', '回答內容。'], ['第二個問題', '回答內容。']]), button: () => B.button('按鈕文字', '#'),
    tabs: () => B.tabs([['分頁一', '<p>第一個分頁的內容。</p>'], ['分頁二', '<p>第二個分頁的內容。</p>']]), search: () => B.search(),
    banner: () => B.banner(Number(l.banners[0]?.id) || null), marquee: () => B.marquee(Number(l.marquees[0]?.id) || null), navbar: () => B.navbar(Number(l.navs[0]?.id) || null),
    'post-cards': () => B.postCards({ category: 'latest-news', count: 3, title: '最新消息', subtitle: 'NEWS' }), 'site-news': () => B.siteNews(), 'view-counter': () => B.viewCounter(),
  }
  return map[key]?.() ?? ''
}

/* ------------------------------------------------------------ 元件型別 */
type TraitDef = { name: string; label: string; type: 'text' | 'number' | 'checkbox' | 'select'; options?: Option[]; def?: unknown; min?: number; max?: number }

function registerTypes(ed: Editor, o: GjsOpts) {
  const dc = ed.Components
  const ctx = { site: o.site, base: o.base, editor: true }
  const L = o.lists

  // 動態元件：內容由 API 產生，存檔只存外層與設定（data-props）
  const dyn = (key: string, name: string, traits: TraitDef[]) => {
    dc.addType(key, {
      isComponent: (el) => (el?.getAttribute?.('data-zz') === key ? { type: key } : false),
      model: {
        defaults: { name, droppable: false, editable: false, traits: traits.map((t) => ({ ...t, options: t.options?.map((x) => ({ id: String(x.id), label: x.label })), name: `p_${t.name}`, changeProp: true })) },
        init(this: Component) {
          let p: Record<string, unknown> = {}
          try { p = JSON.parse(String(this.getAttributes()['data-props'] ?? '{}')) } catch { /* 格式錯了就用預設值 */ }
          traits.forEach((t) => this.set(`p_${t.name}`, p[t.name] ?? t.def, { silent: true }))
          this.components('')
          this.on(traits.map((t) => `change:p_${t.name}`).join(' '), () => {
            const next = Object.fromEntries(traits.map((t) => { const v = this.get(`p_${t.name}`); return [t.name, t.type === 'number' ? Number(v) : t.name === 'feed' || t.name === 'nav' ? (Number(v) || null) : v] }))
            this.addAttributes({ 'data-props': JSON.stringify(next) })
            ;(this.view as unknown as { mountZz?: () => void })?.mountZz?.()
          })
        },
      },
      view: {
        onRender(this: { el: HTMLElement; mountZz: () => void }) { this.mountZz() },
        mountZz(this: { el: HTMLElement }) { void mountWidget(this.el, ctx) },
      },
    })
  }
  const yes = { id: 'true', label: '是' }
  dyn('navbar', '導覽列', [
    { name: 'nav', label: '導覽列', type: 'select', options: L.navs },
    { name: 'theme', label: '底色', type: 'select', options: [{ id: 'light', label: '淺色' }, { id: 'dark', label: '深色' }], def: 'light' },
    { name: 'sticky', label: '捲動時固定在上方', type: 'checkbox', def: true }, { name: 'search', label: '顯示搜尋框', type: 'checkbox', def: true },
  ])
  dyn('banner', '輪播橫幅', [{ name: 'feed', label: '橫幅', type: 'select', options: L.banners }, { name: 'height', label: '高度（px）', type: 'number', def: 420, min: 200, max: 800 }, { name: 'autoplay', label: '自動播放', type: 'checkbox', def: true }, { name: 'arrows', label: '顯示左右箭頭', type: 'checkbox', def: true }])
  dyn('marquee', '跑馬燈', [{ name: 'feed', label: '跑馬燈', type: 'select', options: L.marquees }, { name: 'seconds', label: '跑完一輪的秒數', type: 'number', def: 24, min: 8, max: 90 }])
  dyn('post-cards', '文章卡片', [
    { name: 'category', label: '分類', type: 'select', options: [{ id: '', label: '全部分類' }, ...L.categories] }, { name: 'count', label: '顯示幾篇', type: 'number', def: 6, min: 1, max: 12 },
    { name: 'cols', label: '每列幾張', type: 'select', options: [{ id: '2', label: '2 張' }, { id: '3', label: '3 張' }, { id: '4', label: '4 張' }], def: '3' },
    { name: 'title', label: '標題', type: 'text', def: '最新文章' }, { name: 'subtitle', label: '英文小標', type: 'text', def: 'LATEST POSTS' },
    { name: 'more', label: '「看更多」文字', type: 'text', def: '看更多' }, { name: 'moreHref', label: '「看更多」連到', type: 'text', def: '/news' },
  ])
  dyn('site-news', '子站台最新消息', [{ name: 'title', label: '標題', type: 'text', def: '各館最新消息' }, { name: 'count', label: '顯示幾則', type: 'number', def: 6, min: 1, max: 12 }])
  dyn('view-counter', '瀏覽計數器', [{ name: 'prefix', label: '前面文字', type: 'text', def: '瀏覽' }, { name: 'suffix', label: '後面文字', type: 'text', def: '次' }])
  void yes

  // 靜態元件：用 data-zz-c 辨識，設定用 class 切換
  const classTrait = (key: string, name: string, label: string, choices: { id: string; label: string; cls: string }[], extra: Record<string, unknown> = {}) => {
    dc.addType(key, {
      extend: (extra.extend as string) ?? 'default',
      isComponent: (el) => (el?.getAttribute?.('data-zz-c') === key ? { type: key } : false),
      model: {
        defaults: { name, traits: [{ type: 'select', name: 'zzVariant', label, changeProp: true, options: choices.map((c) => ({ id: c.id, label: c.label })) }, ...((extra.traits as never[]) ?? [])], ...((extra.defaults as object) ?? {}) },
        init(this: Component) {
          const cur = choices.find((c) => c.cls && this.getClasses().includes(c.cls)) ?? choices[0]
          this.set('zzVariant', cur.id, { silent: true })
          this.on('change:zzVariant', () => {
            choices.forEach((c) => c.cls && this.removeClass(c.cls))
            const next = choices.find((c) => c.id === this.get('zzVariant'))
            if (next?.cls) this.addClass(next.cls)
            if (key.startsWith('col-') || key === 'cols') this.addAttributes({ 'data-zz-c': `col-${next?.id}` })
          })
        },
      },
    })
  }
  classTrait('section', '獨立內容', '背景', [{ id: 'plain', label: '無（白底）', cls: '' }, { id: 'soft', label: '淡色底', cls: 'zz-tone-soft' }, { id: 'brand', label: '主題色底', cls: 'zz-tone-brand' }], { traits: [{ type: 'text', name: 'id', label: '錨點名稱（可讓連結跳到這裡）' }] })
  classTrait('theme-section', '主題區段', '背景', [{ id: 'brand', label: '主題色底', cls: 'zz-tone-brand' }, { id: 'soft', label: '淡色底', cls: 'zz-tone-soft' }])
  for (const r of ['1', '2', '3', '37']) {
    dc.addType(`col-${r}`, {
      isComponent: (el) => (el?.getAttribute?.('data-zz-c') === `col-${r}` ? { type: `col-${r}` } : false),
      model: { defaults: { name: { '1': '1 欄', '2': '2 欄', '3': '3 欄', '37': '2 欄 (3/7)' }[r], traits: [] } },
    })
  }
  classTrait('heading', '標題與段落', '對齊', [{ id: 'left', label: '靠左', cls: '' }, { id: 'center', label: '置中', cls: 'zz-center' }])
  classTrait('button', '按鈕', '樣式', [{ id: 'primary', label: '主要（實心）', cls: 'zz-btn-primary' }, { id: 'outline', label: '次要（外框）', cls: 'zz-btn-outline' }, { id: 'light', label: '淺色（深色背景用）', cls: 'zz-btn-light' }], { extend: 'link', traits: [{ type: 'text', name: 'href', label: '連結網址' }, { type: 'checkbox', name: 'target', label: '另開新視窗', valueTrue: '_blank', valueFalse: '' }] })
  classTrait('media-text', '圖文區塊', '圖片位置', [{ id: 'left', label: '圖片在左', cls: '' }, { id: 'right', label: '圖片在右', cls: 'zz-reverse' }])
  classTrait('hero', '背景圖文', '文字對齊', [{ id: 'left', label: '靠左', cls: '' }, { id: 'center', label: '置中', cls: 'zz-center' }], { traits: [{ type: 'button', name: 'pickbg', label: '背景圖片', text: '更換背景圖片', full: true, command: (e: Editor) => { const c = e.getSelected(); if (c) o.pickMedia('image', (m) => c.addStyle({ 'background-image': `url(${m.src})` })) } }] })

  const simple = (key: string, name: string, extra: Record<string, unknown> = {}) => dc.addType(key, {
    extend: (extra.extend as string) ?? 'default',
    isComponent: (el) => (el?.getAttribute?.('data-zz-c') === key ? { type: key } : false),
    model: { defaults: { name, ...((extra.defaults as object) ?? {}) }, ...((extra.model as object) ?? {}) },
  })
  simple('container', '版面容器'); simple('text', '文字', { extend: 'text' }); simple('quote', '引用'); simple('code', '程式碼區塊', { extend: 'text' })
  simple('link', '超連結', { extend: 'link', defaults: { traits: [{ type: 'text', name: 'href', label: '連結網址' }, { type: 'checkbox', name: 'target', label: '另開新視窗', valueTrue: '_blank', valueFalse: '' }] } })
  simple('link-block', '超連結區塊', { extend: 'link', defaults: { editable: false, traits: [{ type: 'text', name: 'href', label: '連結網址' }, { type: 'checkbox', name: 'target', label: '另開新視窗', valueTrue: '_blank', valueFalse: '' }] } })
  simple('figure', '圖片（含說明）'); simple('gallery', '圖庫')
  simple('search', '搜尋', { defaults: { droppable: false, editable: false } })
  simple('html', '自訂 HTML', { defaults: { traits: [{ type: 'button', name: 'edit', label: '內容', text: '編輯 HTML', full: true, command: (e: Editor) => { const c = e.getSelected(); if (c) o.editHtml(c.getInnerHTML(), (h) => c.components(h)) } }] } })
  simple('video', '影片', { defaults: { droppable: false, traits: [{ type: 'text', name: 'zzUrl', label: 'YouTube 或 Vimeo 網址', changeProp: true, placeholder: 'https://www.youtube.com/watch?v=…' }, { type: 'text', name: 'zzTitle', label: '影片標題（無障礙）', changeProp: true }] },
    model: { init(this: Component) {
      const f = this.find('iframe')[0]
      this.set({ zzUrl: f?.getAttributes().src ?? '', zzTitle: f?.getAttributes().title ?? '' }, { silent: true })
      this.on('change:zzUrl change:zzTitle', () => {
        const raw = String(this.get('zzUrl') ?? '')
        const yt = raw.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/)?.[1]
        const vm = raw.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1]
        const src = yt ? `https://www.youtube-nocookie.com/embed/${yt}` : vm ? `https://player.vimeo.com/video/${vm}` : ''
        this.components(`<iframe src="${src}" title="${String(this.get('zzTitle') ?? '影片').replace(/"/g, '')}" loading="lazy" allowfullscreen></iframe>`)
      })
    } } })
  simple('map', '地圖', { defaults: { droppable: false, editable: false, traits: [{ type: 'text', name: 'data-q', label: '地址或地標' }, { type: 'text', name: 'title', label: '地圖名稱（無障礙）' }] },
    model: { init(this: Component) { this.on('change:attributes', () => { const a = this.getAttributes(); this.components(`<div class="zz-map-ph"><span class="zz-map-pin"></span><strong>${String(a.title ?? '').replace(/</g, '&lt;')}</strong><span>${String(a['data-q'] ?? '').replace(/</g, '&lt;')}</span></div>`) }) } } })
  simple('audio', '音訊', { defaults: { traits: [{ type: 'button', name: 'pick', label: '音訊檔', text: '選擇音訊檔', full: true, command: (e: Editor) => { const c = e.getSelected(); if (c) o.pickMedia('any', (m) => c.find('audio')[0]?.addAttributes({ src: m.src })) } }] } })
  simple('file', '附件', { extend: 'link', defaults: { traits: [{ type: 'button', name: 'pick', label: '檔案', text: '從媒體庫選擇檔案', full: true, command: (e: Editor) => { const c = e.getSelected(); if (c) o.pickMedia('any', (m) => { c.addAttributes({ href: m.src }); c.find('.zz-file-name')[0]?.components(m.name.replace(/</g, '&lt;')); c.find('.zz-file-size')[0]?.components(`${Math.max(1, Math.round(m.size / 1024))} KB`); c.find('.zz-file-ico')[0]?.components((m.name.split('.').pop() ?? '').toUpperCase().slice(0, 4)) }) } }] } })
  simple('accordion', '可展開內容', { defaults: { traits: [{ type: 'button', name: 'add', label: '題目', text: '新增一題', full: true, command: (e: Editor) => { e.getSelected()?.append('<details><summary>新的問題</summary><div class="zz-acc-body"><p>回答內容。</p></div></details>') } }] } })
  simple('tabs', '分頁', { defaults: { traits: [{ type: 'button', name: 'add', label: '分頁', text: '新增分頁', full: true, command: (e: Editor) => {
    const c = e.getSelected(); if (!c) return
    const n = c.find('.zz-tab').length + 1
    c.find('.zz-tab-list')[0]?.append(`<button type="button" role="tab" aria-selected="false" class="zz-tab">分頁${n}</button>`)
    c.append(`<div role="tabpanel" class="zz-tab-panel" hidden><p>分頁${n}的內容。</p></div>`)
  } }] } })

  // 圖片：雙擊開媒體庫；替代文字放在設定的第一個
  dc.addType('image', { extend: 'image', model: { defaults: { traits: [{ type: 'text', name: 'alt', label: '替代文字（描述圖片內容）' }, { type: 'button', name: 'pick', label: '圖片', text: '更換圖片', full: true, command: 'zz-open-assets' }] } } })
}

/** 中文介面文字 */
const messages = {
  'zh-tw': {
    domComponents: { names: { '': '區塊', wrapper: '頁面', text: '文字', image: '圖片', link: '連結', video: '影片', map: '地圖', table: '表格', row: '表格列', cell: '儲存格', textnode: '文字' } },
    traitManager: { empty: '選取元件後，這裡會出現它的設定', label: '元件設定', traits: { labels: { id: 'ID', alt: '替代文字', title: '標題', href: '連結網址', target: '另開新視窗' }, options: { target: { false: '同一個視窗', _blank: '另開新視窗' } } } },
    layerManager: { layers: '圖層' },
    blockManager: { labels: {}, categories: {} },
    deviceManager: { device: '裝置' },
    selectorManager: { label: '樣式類別', selected: '已選取', emptyState: '一般狀態', states: { hover: '滑過時', active: '按下時' } },
    styleManager: { empty: '選取元件後才能設定樣式' },
    assetManager: { addButton: '新增圖片', modalTitle: '選擇圖片', uploadTitle: '拖曳檔案到這裡或點一下上傳' },
    canvas: { frameTitle: '編輯畫布' },
  },
}

export function createEditor(o: GjsOpts): Editor {
  const ed = grapesjs.init({
    container: o.container, height: '100%', width: 'auto', fromElement: false, storageManager: false,
    // 不連外：不載入 Font Awesome、不送使用統計
    cssIcons: '', telemetry: false,
    i18n: { locale: 'zh-tw', localeFallback: 'en', messages },
    panels: { defaults: [] },
    blockManager: { appendTo: o.blocksEl },
    layerManager: { appendTo: o.layersEl },
    traitManager: { appendTo: o.traitsEl },
    selectorManager: { componentFirst: true },
    styleManager: { sectors: [] },
    assetManager: { custom: true },
    deviceManager: { devices: [
      { id: 'desktop', name: '桌機', width: '' },
      { id: 'tablet', name: '平板', width: '834px', widthMedia: '1024px' },
      { id: 'mobile', name: '手機', width: '390px', widthMedia: '640px' },
    ] },
    canvas: { styles: [siteCssUrl, ...(fontHref(o.theme) ? [fontHref(o.theme)!] : [])] },
    protectedCss: '* { box-sizing: border-box; } body { margin: 0; }',
    // 編輯器才看得到的輔助線：空的欄、動態元件不能點進內部
    canvasCss: `.zz-col:empty,[data-zz-c="container"]:empty{min-height:64px;outline:1px dashed #9aa5b1;outline-offset:-4px}[data-zz] *{pointer-events:none}[data-zz]{min-height:24px}.zz-anim{opacity:1!important;transform:none!important}.gjs-dashed .zz-section{outline:1px dashed rgba(14,90,107,.25);outline-offset:-1px}`,
    richTextEditor: { actions: ['bold', 'italic', 'underline', 'strikethrough', 'link'] },
    undoManager: { trackSelection: false },
    avoidInlineStyle: true,
    parser: { optionsHtml: { allowScripts: false, allowUnsafeAttr: false, allowUnsafeAttrValue: false } },
  })
  registerTypes(ed, o)

  // 元件庫：只列這個站台開放的元件
  for (const c of o.components) {
    const content = defaults(c.key, o.lists)
    if (!content) continue
    ed.Blocks.add(`zz-${c.key}`, { label: c.label, category: o.categories[c.category] ?? c.category, media: ICONS[c.key] ?? '', content, attributes: { title: `拖到畫布加入「${c.label}」` } })
  }

  // 雙擊圖片 → 媒體庫
  ed.Commands.add('zz-open-assets', { run(e, _s, opts: { target?: Component } = {}) {
    const target = opts.target ?? e.getSelected()
    o.pickMedia('image', (m) => { target?.set({ src: m.src }); target?.addAttributes({ alt: m.alt }) })
  } })
  // 圖片雙擊預設會開內建素材庫，改成我們的媒體庫
  ed.Commands.add('open-assets', { run: (e: Editor, s: unknown, opts: { target?: Component }) => { e.runCommand('zz-open-assets', opts); return undefined as never } } as never)

  // Ctrl+V 貼上：放不進目前位置時說明原因（預設是什麼都不發生）
  const paste = ed.Commands.get('core:paste')
  if (paste) ed.Commands.add('core:paste', { ...paste, run(e: Editor, sender: unknown, opts: Record<string, unknown> = {}) {
    const clip = (e.getModel().get('clipboard') as Component[] | null) ?? []
    const sel = e.getSelected()
    if (clip.length && sel) {
      const parent = sel.parent() ?? e.getWrapper()!
      const bad = clip.find((c) => !e.Components.canMove(parent, c, sel.index() + 1).result)
      if (bad) { o.notify?.(`「${bad.getName()}」不能放在「${parent.getName()}」裡。請先選取可以放的位置（例如區段或欄位裡的元件），再貼上。`); return undefined as never }
    }
    return (paste as unknown as { run: (...a: unknown[]) => never }).run.call(this, e, sender, opts)
  } } as never)

  // 畫布：套用全站樣式變數、字型與全站 CSS（全站 CSS 排在頁面樣式之後，和前台順序相同）
  const injectTheme = () => {
    const d = ed.Canvas.getDocument()
    if (!d || d.getElementById('zz-vars')) return
    d.body.classList.add('zz-site')
    const vars = d.createElement('style'); vars.id = 'zz-vars'; vars.textContent = themeVars(o.theme); d.head.appendChild(vars)
    const g = d.createElement('style'); g.id = 'zz-global'; g.textContent = o.theme.css; d.body.appendChild(g)
    if (o.part) d.body.style.minHeight = '0'
  }
  ed.on('canvas:frame:load', injectTheme)
  ed.on('load', () => {
    injectTheme()
    ed.setComponents(stripUnsafe(o.html))
    ed.setStyle(o.css)
    ed.UndoManager.clear()
    const doc = ed.Canvas.getDocument()
    if (doc) initTabs(doc)
  })
  ed.on('component:add', () => { const doc = ed.Canvas.getDocument(); if (doc) setTimeout(() => initTabs(doc), 50) })
  return ed
}

/** 載入與存檔前：去掉 script、template、noscript 與事件屬性（伺服器也會再淨化一次） */
export function stripUnsafe(html: string) {
  return html.replace(/<(script|template|noscript)\b[\s\S]*?<\/\1>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
}

/** 存檔用的 HTML 與 CSS */
export function exportBody(ed: Editor) {
  const html = stripUnsafe(ed.getHtml({ cleanId: true } as never).replace(/^<body[^>]*>|<\/body>$/g, ''))
  const css = ed.getCss({ avoidProtected: true, keepUnusedStyles: false }) ?? ''
  return { html, css }
}

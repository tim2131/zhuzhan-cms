// 浮在右下角的按鈕（回到頂端、小幫手）不能壓到內容：捲動停下來時，底下有按鈕、連結或文字，就往上挪到空的地方；
// 真的沒有空位就先收起來，再捲一下會回來。原本的位置寫在 CSS 的 bottom／right，這裡只加 translate。
const STEP = 8
const GAP = 8
const CONTROL = 'button, a, input, select, textarea, summary, label, [role=button], [role=tab]'

type Box = { left: number; top: number; width: number; height: number }

/** 這一塊底下是空的（大圖、底色可以，按鈕、連結、文字、小圖示不行） */
function isFree(box: Box, floats: HTMLElement[]) {
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const x = box.left + (box.width * i) / 4
      const y = box.top + (box.height * j) / 4
      const el = document.elementsFromPoint(x, y).find((e) => !floats.some((f) => f.contains(e)))
      if (!el) continue
      // 整張卡片都是連結的不算，不然商品列表永遠找不到地方
      const control = el.closest<HTMLElement>(CONTROL)
      if (control && !(control.tagName === 'A' && control.offsetHeight > 90)) return false
      const icon = el.closest('svg, img')
      if (icon && icon.getBoundingClientRect().height < 80) return false
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const r of range.getClientRects()) {
          if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2) return false
        }
      }
    }
  }
  return true
}

const touch = (a: Box, b: Box) =>
  a.top < b.top + b.height + GAP && b.top < a.top + a.height + GAP && a.left < b.left + b.width && b.left < a.left + a.width

/** selectors：浮動按鈕，先寫的先選位置，後面的會避開前面的。回傳取消函式 */
export function makeRoom(...selectors: string[]) {
  let timer = 0

  const place = () => {
    const floats = selectors
      .flatMap((s) => [...document.querySelectorAll<HTMLElement>(s)])
      .filter((el) => getComputedStyle(el).position === 'fixed')
    const taken: Box[] = []
    for (const el of floats) {
      const css = getComputedStyle(el)
      // 還沒出現的「回到頂端」先不管
      if (!el.offsetWidth || (Number(css.opacity) < 0.05 && !el.classList.contains('no-room'))) continue
      const box = { left: parseFloat(css.left), top: parseFloat(css.top), width: el.offsetWidth, height: el.offsetHeight }
      const highest = Math.max(72, window.innerHeight * 0.3) // 再往上就擋到主要內容了
      let spot: Box | null = null
      for (let top = box.top; top >= highest && !spot; top -= STEP) {
        const next = { ...box, top }
        if (!taken.some((t) => touch(next, t)) && isFree(next, floats)) spot = next
      }
      el.classList.toggle('no-room', !spot)
      el.style.translate = spot && spot.top < box.top ? `0 ${spot.top - box.top}px` : ''
      if (spot) taken.push(spot)
    }
  }

  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(place, 140)
  }
  const size = new ResizeObserver(later) // 換頁、資料載入後頁面高度會變
  size.observe(document.body)
  window.addEventListener('scroll', later, { passive: true })
  window.addEventListener('resize', later)
  document.addEventListener('click', later)
  later()

  return () => {
    clearTimeout(timer)
    size.disconnect()
    window.removeEventListener('scroll', later)
    window.removeEventListener('resize', later)
    document.removeEventListener('click', later)
  }
}

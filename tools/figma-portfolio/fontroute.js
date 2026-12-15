// Google Fonts 在這個環境被擋：把 fonts.googleapis.com 的 CSS 換成本機 fontsource 的同款字型
const fs = require('fs'), path = require('path')
const ROOT = '/tmp/claude-0/fonts/node_modules/@fontsource'
const slug = (f) => f.toLowerCase().replace(/\+/g, ' ').trim().replace(/\s+/g, '-')
module.exports = async function fontRoute(ctx) {
  await ctx.route(/fonts\.googleapis\.com\/css2?/, async (route) => {
    const u = new URL(route.request().url())
    let css = ''
    for (const fam of u.searchParams.getAll('family')) {
      const [name, spec] = fam.split(':')
      const pkg = slug(name)
      if (!fs.existsSync(path.join(ROOT, pkg))) continue
      let weights = (spec?.split('@')[1] || '400').split(';').flatMap((w) => w.split(',')).map((w) => w.split('..')[0]).filter((w) => /^\d+$/.test(w))
      if (!weights.length) weights = ['400']
      for (const w of new Set(weights)) {
        const f = path.join(ROOT, pkg, `${w}.css`)
        const alt = fs.existsSync(f) ? f : path.join(ROOT, pkg, 'index.css')
        css += fs.readFileSync(alt, 'utf8').replace(/url\(\.\/files\//g, `url(https://fonts.gstatic.com/fs/${pkg}/files/`)
      }
    }
    await route.fulfill({ status: 200, contentType: 'text/css', body: css })
  })
  await ctx.route(/fonts\.gstatic\.com\/fs\//, async (route) => {
    const p = new URL(route.request().url()).pathname.replace('/fs/', '')
    const file = path.join(ROOT, p)
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' })
    await route.fulfill({ status: 200, contentType: 'font/woff2', body: fs.readFileSync(file), headers: { 'access-control-allow-origin': '*' } })
  })
  await ctx.route(/fonts\.gstatic\.com\/(?!fs\/)/, (r) => r.fulfill({ status: 404, body: '' }))
}

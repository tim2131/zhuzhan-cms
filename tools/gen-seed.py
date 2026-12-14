# 產生示範圖片（港町美術館）：抽象藝術作品風格的構圖，不使用任何真實照片或他人作品
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = 'apps/web/public/seed/'
INK, PAPER, VERM, BLUE, OCHRE, SAGE, ROSE = '#141414', '#f4efe6', '#d9472b', '#1f3a5f', '#d9a441', '#7d9a84', '#e7b8a8'
def rgb(h): return tuple(int(h[i:i+2], 16) for i in (1, 3, 5))
def canvas(w, h, c): return Image.new('RGB', (w, h), rgb(c))
def grain(im, amt=10, seed=1):
    rng = np.random.default_rng(seed); a = np.asarray(im).astype(np.int16)
    a = np.clip(a + rng.normal(0, amt, a.shape[:2])[..., None], 0, 255).astype(np.uint8)
    return Image.fromarray(a)
def vgrad(w, h, c1, c2):
    t = np.linspace(0, 1, h)[:, None, None]; a = np.array(rgb(c1)) * (1 - t) + np.array(rgb(c2)) * t
    return Image.fromarray(np.repeat(a, w, axis=1).astype(np.uint8))
def save(im, name, q=86): grain(im).save(OUT + name + '.jpg', quality=q, optimize=True)

# 1. 海與光：地平線、朱紅太陽、波紋
def sea(w, h, name):
    im = vgrad(w, h, '#efe6d6', '#e6d3b8'); d = ImageDraw.Draw(im, 'RGBA')
    hy = h * .58; r = h * .26; cx = w * .68
    d.ellipse([cx - r, hy - r * 1.35, cx + r, hy + r * .65], fill=rgb(VERM))
    d.rectangle([0, hy, w, h], fill=rgb(BLUE))
    for k in range(14):
        y = hy + 14 + k * (h - hy) / 14; amp = 6 + k * .8
        pts = [(x, y + math.sin(x / (40 + k * 6) + k) * amp) for x in range(0, w + 20, 20)]
        d.line(pts, fill=(244, 239, 230, 40 + k * 7), width=2 + k // 5)
    d.rectangle([cx - r, hy, cx + r, hy + h * .12], fill=(217, 71, 43, 90))
    save(im, name)
# 2. 線的日常：細線構圖
def lines(w, h, name, seed=3):
    random.seed(seed); im = canvas(w, h, PAPER); d = ImageDraw.Draw(im, 'RGBA')
    for k in range(38):
        x = w * .08 + k * w * .022; d.line([(x, h * .14), (x + w * .12 * math.sin(k / 5), h * .86)], fill=rgb(INK), width=2)
    d.ellipse([w * .62, h * .2, w * .62 + h * .52, h * .72], outline=rgb(VERM), width=6)
    d.rectangle([w * .74, h * .52, w * .9, h * .58], fill=rgb(INK))
    save(im, name)
# 3. 光影藝術節：夜色裡的光束
def light(w, h, name, seed=5):
    random.seed(seed); im = vgrad(w, h, '#0d1424', '#1b2440'); ov = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    cols = [(217, 71, 43), (233, 196, 106), (125, 190, 210), (231, 184, 168)]
    for k in range(9):
        x0 = w * (.1 + k * .1); c = cols[k % 4]
        d.polygon([(x0, h), (x0 + w * .02, h), (w * (.45 + random.random() * .25), 0), (w * (.42 + random.random() * .25), 0)], fill=(*c, 46))
    ov = ov.filter(ImageFilter.GaussianBlur(18)); im = Image.alpha_composite(im.convert('RGBA'), ov).convert('RGB')
    d = ImageDraw.Draw(im, 'RGBA')
    for k in range(260):
        x, y, r = random.random() * w, random.random() * h * .7, random.random() * 2.2; d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 245, 220, random.randint(60, 200)))
    d.rectangle([0, h * .86, w, h], fill=(8, 10, 18))
    save(im, name)
# 作品：幾何、色塊、網點、弧線、剪紙、條紋
def bauhaus(w, h, name, seed):
    random.seed(seed); im = canvas(w, h, PAPER); d = ImageDraw.Draw(im)
    d.rectangle([w * .08, h * .12, w * .46, h * .88], fill=rgb(BLUE))
    d.pieslice([w * .3, h * .2, w * .3 + h * .6, h * .8], 90, 270, fill=rgb(VERM))
    d.rectangle([w * .56, h * .54, w * .92, h * .62], fill=rgb(INK))
    d.ellipse([w * .66, h * .16, w * .66 + h * .3, h * .46], fill=rgb(OCHRE))
    save(im, name)
def field(w, h, name, c1, c2, c3):
    im = canvas(w, h, c1); d = ImageDraw.Draw(im)
    d.rectangle([w * .1, h * .1, w * .9, h * .55], fill=rgb(c2)); d.rectangle([w * .1, h * .6, w * .9, h * .9], fill=rgb(c3))
    im = im.filter(ImageFilter.GaussianBlur(6)); save(im, name)
def dots(w, h, name, seed):
    random.seed(seed); im = canvas(w, h, INK); d = ImageDraw.Draw(im)
    for gy in range(12):
        for gx in range(22):
            x = w * .06 + gx * w * .042; y = h * .1 + gy * h * .07; r = 3 + 9 * abs(math.sin(gx / 3 + gy / 4))
            d.ellipse([x - r, y - r, x + r, y + r], fill=rgb(VERM) if (gx + gy * 2) % 11 == 0 else rgb(PAPER))
    save(im, name)
def arcs(w, h, name):
    im = canvas(w, h, '#e9e2d4'); d = ImageDraw.Draw(im)
    for k, c in enumerate([BLUE, SAGE, OCHRE, VERM, INK]):
        r = h * (.9 - k * .16); d.pieslice([w * .5 - r, h - r, w * .5 + r, h + r], 180, 360, fill=rgb(c))
    save(im, name)
def cutout(w, h, name, seed):
    random.seed(seed); im = canvas(w, h, ROSE); d = ImageDraw.Draw(im)
    for k in range(5):
        x, y, s = w * (.12 + k * .16), h * (.25 + .35 * random.random()), h * (.22 + .15 * random.random())
        pts = [(x + s * math.cos(a) * (0.7 + .5 * random.random()), y + s * math.sin(a) * (0.7 + .5 * random.random())) for a in np.linspace(0, 2 * math.pi, 9)]
        d.polygon(pts, fill=rgb([BLUE, INK, VERM, SAGE, OCHRE][k]))
    save(im, name)
def stripes(w, h, name):
    im = canvas(w, h, PAPER); d = ImageDraw.Draw(im)
    for k in range(18): d.rectangle([w * (k / 18), 0, w * (k / 18) + w / 36, h], fill=rgb([BLUE, OCHRE, VERM][k % 3]))
    d.ellipse([w * .35, h * .15, w * .35 + h * .7, h * .85], fill=rgb(PAPER)); d.ellipse([w * .42, h * .3, w * .42 + h * .4, h * .7], fill=rgb(INK))
    save(im, name)
def ink(w, h, name, seed):
    random.seed(seed); im = canvas(w, h, '#f6f1e8'); d = ImageDraw.Draw(im, 'RGBA'); cx, cy, r = w * .5, h * .5, h * .32
    for k in range(900):
        a = k / 900 * 2 * math.pi * 1.04; rr = r + 10 * math.sin(k / 12) + random.random() * 6
        x, y = cx + math.cos(a) * rr, cy + math.sin(a) * rr; s = 10 + 14 * math.sin(a / 2) ** 2
        d.ellipse([x - s, y - s, x + s, y + s], fill=(20, 20, 20, 26))
    d.ellipse([w * .78, h * .16, w * .78 + 28, h * .16 + 28], fill=rgb(VERM))
    save(im, name)
# 館舍插畫：美術館（長型建築）、倉庫（鋸齒屋頂）、表演廳（拱窗）
def building(w, h, name, kind):
    im = vgrad(w, h, '#efe7da', '#e4d8c4'); d = ImageDraw.Draw(im, 'RGBA'); g = h * .82
    d.rectangle([0, g, w, h], fill=rgb('#cfc2ab'))
    if kind == 'museum':
        d.rectangle([w * .12, h * .42, w * .88, g], fill=rgb('#f7f3ec')); d.rectangle([w * .12, h * .38, w * .88, h * .42], fill=rgb(INK))
        for k in range(9): d.rectangle([w * (.16 + k * .08), h * .5, w * (.16 + k * .08) + w * .045, g], fill=rgb('#d5dde3') if k != 4 else rgb(VERM))
        d.rectangle([w * .62, h * .22, w * .8, h * .38], fill=rgb(BLUE))
    elif kind == 'warehouse':
        for k in range(5):
            x = w * (.1 + k * .16); d.polygon([(x, h * .45), (x + w * .16, h * .3), (x + w * .16, h * .45)], fill=rgb(INK))
        d.rectangle([w * .1, h * .45, w * .9, g], fill=rgb('#b5583c'))
        for k in range(6): d.rectangle([w * (.14 + k * .13), h * .55, w * (.14 + k * .13) + w * .07, h * .72], fill=rgb('#f2e6cf'))
    else:
        d.rectangle([w * .2, h * .35, w * .8, g], fill=rgb('#f7f3ec'))
        for k in range(5):
            x = w * (.25 + k * .11); d.rectangle([x, h * .52, x + w * .07, g], fill=rgb(BLUE)); d.pieslice([x, h * .45, x + w * .07, h * .59], 180, 360, fill=rgb(BLUE))
        d.polygon([(w * .17, h * .35), (w * .5, h * .18), (w * .83, h * .35)], fill=rgb(VERM))
    for k in range(3):
        x = w * (.04 + k * .03); d.ellipse([x, g - h * .14, x + w * .05, g - h * .02], fill=rgb(SAGE)); d.rectangle([x + w * .023, g - h * .03, x + w * .027, g], fill=rgb('#5a4a3a'))
    save(im, name)
def share(w, h, name):
    im = canvas(w, h, INK); d = ImageDraw.Draw(im)
    d.ellipse([w * .62, h * .18, w * .62 + h * .64, h * .82], fill=rgb(VERM)); d.rectangle([w * .08, h * .62, w * .5, h * .66], fill=rgb(PAPER))
    for k in range(5): d.rectangle([w * .08, h * (.3 + k * .05), w * (.2 + k * .05), h * (.32 + k * .05)], fill=rgb(PAPER))
    save(im, name)

sea(1920, 720, 'banner-1'); lines(1920, 720, 'banner-2'); light(1920, 720, 'banner-3')
bauhaus(1200, 675, 'news-1', 1); field(1200, 675, 'news-2', '#f4efe6', '#d9472b', '#1f3a5f'); dots(1200, 675, 'news-3', 2); arcs(1200, 675, 'news-4')
cutout(1200, 675, 'news-5', 4); stripes(1200, 675, 'news-6'); ink(1200, 675, 'news-7', 7); lines(1200, 675, 'news-8', 9)
building(1200, 800, 'about', 'museum'); light(1920, 800, 'festival', 11)
building(1920, 720, 'venue-warehouse', 'warehouse'); building(1920, 720, 'venue-hall', 'hall'); share(1200, 630, 'share')
print('ok')

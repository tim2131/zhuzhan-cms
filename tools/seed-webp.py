"""範例圖片（apps/web/public/seed/*.jpg）的縮小版：依原圖寬度產生比原圖窄的 -640／-1280／-1920.webp（不放大），
並寫出 apps/web/src/site/seed-widths.json 讓前台組 srcset。
用法：python3 tools/seed-webp.py（需要 Pillow）。換了範例圖片後重跑一次。"""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SEED = ROOT / 'apps/web/public/seed'
manifest = {}
for old in SEED.glob('*-[0-9]*.webp'):
    old.unlink()
for src in sorted(SEED.glob('*.jpg')):
    im = Image.open(src).convert('RGB')
    # 640／1280／1920 中比原圖窄的（原寸直接用原本的 JPEG：轉 WebP 只省一兩成，不值得多放一份）
    widths = [w for w in (640, 1280, 1920) if w < im.width]
    for w in widths:
        out = src.with_name(f'{src.stem}-{w}.webp')
        r = im if w == im.width else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        r.save(out, 'WEBP', quality=80, method=6)
        print(out.name, r.size, out.stat().st_size // 1024, 'KB')
    manifest[src.stem] = {'w': im.width, 'v': widths}
(ROOT / 'apps/web/src/site/seed-widths.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')

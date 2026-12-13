"""Đóng gói 36 VFX Blender (4 frame/hiệu ứng) thành atlas WebP + contact sheet.
Chạy: python3 tools/pack-vfx-atlas.py [/tmp/vfx-frames]
Atlas: lưới 12x12 ô 160px (thứ tự EFFECTS trong blender-vfx.py, mỗi hiệu ứng 4 ô liên tiếp).
"""
import os, sys
from PIL import Image, ImageDraw, ImageEnhance

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/vfx-frames"
ROOT = os.path.join(os.path.dirname(__file__), "..")
IDS = """fire ice lightning wind shockwave explosion smoke lightbeam magic-circle aura
levelup money heart star bubble leaves rain snow rainbow poison heal shield sword punch
combo-sss boss-aoe gift fireworks dust splash electric dark holy vortex flower pet-spark""".split()
assert len(IDS) == 36
TILE, COLS = 160, 12
atlas = Image.new("RGBA", (COLS * TILE, COLS * TILE), (0, 0, 0, 0))
for i, name in enumerate(IDS):
    for f in range(4):
        im = Image.open(os.path.join(SRC, f"{name}-{f}.png")).convert("RGBA")
        rgb = ImageEnhance.Color(im.convert("RGB")).enhance(1.75)
        rgb = ImageEnhance.Contrast(rgb).enhance(1.08)
        im = rgb.convert("RGBA"); im.putalpha(Image.open(os.path.join(SRC, f"{name}-{f}.png")).convert("RGBA").split()[3])
        idx = i * 4 + f
        atlas.paste(im, ((idx % COLS) * TILE, (idx // COLS) * TILE))
out = os.path.join(ROOT, "assets/img/vfx-blender-atlas.webp")
atlas.save(out, "WEBP", quality=84, method=6)
print("atlas", out, os.path.getsize(out), "bytes", atlas.size)

# contact sheet: frame 2 của mỗi hiệu ứng + tên, nền tối
sheet = Image.new("RGB", (6 * 190, 6 * 215), (24, 26, 38))
d = ImageDraw.Draw(sheet)
for i, name in enumerate(IDS):
    _src = Image.open(os.path.join(SRC, f"{name}-2.png")).convert("RGBA")
    im = ImageEnhance.Color(_src.convert("RGB")).enhance(1.75).convert("RGBA")
    im.putalpha(_src.split()[3])
    x, y = (i % 6) * 190 + 15, (i // 6) * 215 + 8
    sheet.paste(im, (x, y), im)
    d.text((x + 4, y + 168), f"{i+1}. {name}", fill=(255, 220, 130))
sp = os.path.join(ROOT, "shots/vfx-blender-contact-sheet.png")
os.makedirs(os.path.dirname(sp), exist_ok=True)
sheet.save(sp)
print("sheet", sp, os.path.getsize(sp))

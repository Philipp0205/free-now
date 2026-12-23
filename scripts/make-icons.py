"""Regenerate public/icons from the Noto taco mascot on plum. Needs cairosvg and Pillow."""
import io
import cairosvg
from PIL import Image

PLUM = (0x4A, 0x14, 0x5A)
SVG = "public/mascots/emoji_u1f32e.svg"
# (file, size, fraction of canvas: width for normal, bbox diagonal for maskable)
ICONS = [
    ("icon-32", 32, 0.76, False),
    ("icon-180", 180, 0.76, False),
    ("icon-192", 192, 0.76, False),
    ("icon-512", 512, 0.76, False),
    ("icon-maskable-192", 192, 0.76, True),
    ("icon-maskable-512", 512, 0.76, True),
]


def taco(px):
    png = cairosvg.svg2png(url=SVG, output_width=px * 4, output_height=px * 4)
    im = Image.open(io.BytesIO(png)).convert("RGBA")
    return im.crop(im.getbbox())


def main():
    art = taco(512)
    for name, size, frac, maskable in ICONS:
        w, h = art.size
        target = frac * size
        scale = target / (w * w + h * h) ** 0.5 if maskable else target / w
        tw, th = max(1, round(w * scale)), max(1, round(h * scale))
        t = art.resize((tw, th), Image.LANCZOS)
        bg = Image.new("RGB", (size, size), PLUM)
        bg.paste(t, ((size - tw) // 2, (size - th) // 2), t)
        bg.save(f"public/icons/{name}.png", optimize=True)


main()

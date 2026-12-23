"""Regenerate public/icons from the Noto taco mascot on plum. Needs cairosvg and Pillow."""
import io
import re
import cairosvg
from PIL import Image

PLUM = (0x4A, 0x14, 0x5A)
SVG = "public/mascots/emoji_u1f32e.svg"
SHELL_JS = "public/js/home/taco-shell.js"
# (file, size, fraction of canvas: width for normal, bbox diagonal for maskable)
ICONS = [
    ("icon-32", 32, 0.76, False),
    ("icon-180", 180, 0.76, False),
    ("icon-192", 192, 0.76, False),
    ("icon-512", 512, 0.76, False),
    ("icon-maskable-192", 192, 0.76, True),
    ("icon-maskable-512", 512, 0.76, True),
]


def js_const(src, name):
    """Value of `const NAME = <string literal>;` from taco-shell.js (quotes stripped, ${INK} resolved)."""
    m = re.search(rf"const {name} =\s*(['`])(.*?)\1;", src, re.S)
    return m.group(2)


def neutral_face():
    """The app's neutral mood face (cheeks, dot eyes, smile) from taco-shell.js."""
    src = open(SHELL_JS).read()
    ink = js_const(src, "INK")
    eyes = js_const(src, "EYES_DOTS").replace("${EYE_HL}", js_const(src, "EYE_HL"))
    smile = re.search(r"`(<path class=\"t-mouth t-m-smile\".*?/>)`", src).group(1).replace("${INK}", ink)
    transform = re.search(r'<g class="t-face" transform="([^"]+)"', src).group(1)
    return f'<g transform="{transform}">{js_const(src, "CHEEKS")}{eyes}{smile}</g>'


def taco(px):
    base = open(SVG).read()
    full = base.replace("</svg>", neutral_face() + "</svg>")

    def render(svg):
        png = cairosvg.svg2png(bytestring=svg.encode(), output_width=px * 4, output_height=px * 4)
        return Image.open(io.BytesIO(png)).convert("RGBA")

    return render(full).crop(render(base).getbbox())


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

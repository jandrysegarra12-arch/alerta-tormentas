"""Dibuja los iconos de la app."""
from pathlib import Path

from PIL import Image, ImageDraw
D = str(Path(__file__).parent.parent / "app" / "public") + "/"
def dib(n, fondo=True):
    k = 4 * n / 512
    im = Image.new("RGBA", (4 * n, 4 * n), (15, 23, 34, 255) if fondo else (0, 0, 0, 0))
    d = ImageDraw.Draw(im); b = (238, 243, 248) if fondo else (255, 255, 255)
    e = lambda x, y, r: d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=b)
    e(180, 232, 62); e(256, 190, 84); e(338, 236, 58)
    d.rounded_rectangle([118 * k, 220 * k, 396 * k, 294 * k], 37 * k, fill=b)
    r = [(276, 250), (200, 358), (248, 358), (226, 440), (318, 322), (266, 322), (296, 250)]
    d.polygon([(x * k, y * k) for x, y in r], fill=(255, 190, 60) if fondo else (255, 255, 255))
    return im.resize((n, n), Image.LANCZOS)
for n in (180, 192, 512): dib(n).convert("RGB").save(f"{D}icono-{n}.png")
dib(96, False).save(D + "insignia.png")

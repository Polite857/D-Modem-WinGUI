from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pathlib import Path
import math

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "dmodem.ico"
OUT.parent.mkdir(parents=True, exist_ok=True)
S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
# Diagonal brand gradient (deep blue -> teal).
grad = Image.new("RGBA", (S, S), (0, 0, 0, 0))
px = grad.load()
for y in range(S):
    for x in range(S):
        t = (x + y) / (2 * (S - 1))
        r = int(13 + 4 * t)
        g = int(92 + 78 * t)
        b = int(235 + 7 * t)
        px[x, y] = (r, g, b, 255)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((16, 16, S - 16, S - 16), radius=104, fill=255)
img.paste(grad, (0, 0), mask)
d = ImageDraw.Draw(img)
# Soft highlight ring.
d.rounded_rectangle((34, 34, S - 34, S - 34), radius=88, outline=(255, 255, 255, 38), width=8)
font_path = r"C:\Windows\Fonts\segoeuib.ttf"
if not Path(font_path).exists():
    font_path = r"C:\Windows\Fonts\arialbd.ttf"
font = ImageFont.truetype(font_path, 300)
bbox = d.textbbox((0, 0), "D", font=font)
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
d.text(((S - tw) / 2 - bbox[0] - 16, (S - th) / 2 - bbox[1] - 26), "D", font=font, fill=(255, 255, 255, 255))
# Three small dial-up signal arcs at the lower right.
for i, radius in enumerate((30, 58, 86)):
    box = (S - 84 - radius, S - 84 - radius, S - 84 + radius, S - 84 + radius)
    d.arc(box, start=270, end=360, fill=(255, 255, 255, 235), width=15)
d.ellipse((S - 106, S - 106, S - 62, S - 62), fill=(255, 255, 255, 255))
# Save multi-resolution Windows icon.
img.resize((256, 256), Image.Resampling.LANCZOS).save(OUT, format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print(str(OUT), OUT.stat().st_size)

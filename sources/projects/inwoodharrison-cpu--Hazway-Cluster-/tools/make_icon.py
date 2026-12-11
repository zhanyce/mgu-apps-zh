"""Hazway app icon: the H monogram as the cluster draws it (shaders.js hzdash): two slanted white uprights and a
rising Portimao Blue crossbar, on black with a soft blue glow. 140 x 140 (the car's app list size).

    python3 tools/make_icon.py apps/hazway_cluster/icon.png [--note]
"""
import sys
from PIL import Image, ImageDraw, ImageFilter

S = 560                      # drawn at 4x, scaled down
BLUE = (41, 115, 224)        # Portimao Blue, bright (the cluster's colA)
WHITE = (240, 243, 248)


def para(d, cx, cy, hw, hh, sk, col):
    # an upright: a box slanted by sk (x shift per y), as the shader's k = (x + y * 0.2, y)
    pts = [(cx - hw - (-hh) * sk, cy - hh), (cx + hw - (-hh) * sk, cy - hh),
           (cx + hw - hh * sk, cy + hh), (cx - hw - hh * sk, cy + hh)]
    d.polygon(pts, fill=col)


def main(out, note=False):
    img = Image.new('RGB', (S, S), (4, 6, 10))
    glow = Image.new('RGB', (S, S), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([S * 0.18, S * 0.2, S * 0.82, S * 0.84], fill=(10, 36, 82))
    img = Image.blend(img, glow.filter(ImageFilter.GaussianBlur(70)), 0.9)
    d = ImageDraw.Draw(img)
    cx, cy = S / 2, S / 2 + (-14 if note else 0)
    H = S * 0.30 if not note else S * 0.26        # half height
    sk = 0.2
    sw, gx = H * 0.17, H * 0.46
    para(d, cx - gx, cy, sw, H, sk, WHITE)
    para(d, cx + gx, cy, sw, H, sk, WHITE)
    # the crossbar: rises left to right (shader: kb.y = k.y + k.x * 0.16), between the uprights' inner edges
    bh, rise, half = H * 0.15, 0.16, gx - sw
    def P(x, y):  # unslanted frame -> picture (k.x = x + y * sk)
        return (cx + x - y * sk, cy + y)
    pts = [P(-half, -bh - (-half) * rise), P(half, -bh - half * rise), P(half, bh - half * rise), P(-half, bh - (-half) * rise)]
    d.polygon(pts, fill=BLUE)
    if note:
        # Hazway Music: a small note under the H
        y0 = cy + H + S * 0.07
        d.rounded_rectangle([cx - S * 0.13, y0, cx + S * 0.13, y0 + S * 0.022], radius=6, fill=BLUE)
        for i, h in enumerate((0.05, 0.09, 0.065, 0.11, 0.07, 0.045)):
            x = cx - S * 0.12 + i * S * 0.048
            d.rounded_rectangle([x, y0 - S * h, x + S * 0.022, y0 - S * 0.012], radius=5, fill=(150, 185, 240))
    img.resize((140, 140), Image.LANCZOS).save(out)


if __name__ == '__main__':
    main(sys.argv[1], '--note' in sys.argv)

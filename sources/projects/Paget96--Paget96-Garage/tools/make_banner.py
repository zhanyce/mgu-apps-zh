#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Draw the Paget96 Garage banner for the README (docs/brand/banner.png).

The brand (owner, 2026-11-26 17:25: "promeni repo name u Paget96 Garage ... i brendiraj sve"):
the brand mark from tools/make_icon.py ('garage' glyph) next to the wordmark PAGET96 GARAGE in
the apps' light blue accent with a soft glow and a glowing line under it, on the page gradient of lib/ui.js:
the look of BMW Operating System X, like the apps and their icons (owner, 2026-12-01, D30 and D31).
Development tool, needs Pillow.

  python tools/make_banner.py
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
import make_icon  # noqa: E402

W, H, SS = 1600, 360, 2
ACCENT, TEXT, DIM = (134, 227, 244), (242, 248, 255), (168, 240, 234)   # lib/ui.js THEMES.dark accent, text, sub (OS X)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def font(size, bold=False):
    for name in (['DejaVuSans-Bold.ttf'] if bold else ['DejaVuSans.ttf']):
        for d in ('/usr/share/fonts/truetype/dejavu', 'C:/Windows/Fonts', '/Library/Fonts'):
            p = os.path.join(d, name)
            if os.path.exists(p):
                return ImageFont.truetype(p, size * SS)
    return ImageFont.load_default()


def main():
    w, h = W * SS, H * SS
    im = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):
        t = y / (h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip((18, 98, 182), (10, 63, 134))) + (255,))
    mark = make_icon.icon(make_icon.glyph_layer('garage')).resize((220 * SS, 220 * SS), Image.LANCZOS)
    im.alpha_composite(mark, (120 * SS, 70 * SS))
    lay = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lay)
    ld.text((400 * SS, 150 * SS), 'PAGET96 GARAGE', font=font(88, True), fill=(255, 255, 255, 255), anchor='lm')
    glow = lay.getchannel('A').filter(ImageFilter.GaussianBlur(14 * SS)).point(lambda v: int(v * 0.6))
    gl = Image.new('RGBA', (w, h), ACCENT + (0,))
    gl.putalpha(glow)
    im = Image.alpha_composite(Image.alpha_composite(im, gl), lay)
    d = ImageDraw.Draw(im)
    d.text((404 * SS, 240 * SS), 'Modern apps for BMW iDrive 7 and 8', font=font(34), fill=TEXT, anchor='lm')
    d.text((404 * SS, 288 * SS), 'Live data, the car in 3D, its lights and sound. From the MGU Store.', font=font(24), fill=DIM, anchor='lm')
    # the chosen tab's line: the accent with its glow under it
    line = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(line).rounded_rectangle([402 * SS, 200 * SS, 562 * SS, 205 * SS], 3 * SS, fill=ACCENT + (255,))
    halo = line.getchannel('A').filter(ImageFilter.GaussianBlur(8 * SS)).point(lambda v: int(v * 0.8))
    hl = Image.new('RGBA', (w, h), ACCENT + (0,))
    hl.putalpha(halo)
    im = Image.alpha_composite(Image.alpha_composite(im, hl), line)
    out = os.path.join(ROOT, 'docs', 'brand', 'banner.png')
    im.resize((W, H), Image.LANCZOS).convert('RGB').save(out, optimize=True)
    print(out)


if __name__ == '__main__':
    main()

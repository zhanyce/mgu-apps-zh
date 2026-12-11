#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Draw the repository's social preview (docs/brand/social-preview.png, 1280 x 640, GitHub's size).

The banner of tools/make_banner.py on top, four app screens from docs/media below, on the apps' page
gradient: the look of BMW Operating System X (D30, D31). Run make_banner.py and the screenshot tools first.
Development tool, needs Pillow. GitHub takes the picture by hand: Settings, Social preview.

  python tools/make_social_preview.py
"""
import os

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1280, 640
SHOTS = ['p96_lights/ambient.png', 'p96_datalog/cockpit.png', 'p96_exhaust/home.png', 'p96_health/overview.png']
# the screens come from docs/media, or the folder given (media drawn elsewhere first)
import sys
MEDIA = sys.argv[1] if len(sys.argv) > 1 else None


def main():
    im = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / (H - 1)
        d.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip((18, 98, 182), (10, 63, 134))))
    banner = Image.open(os.path.join(ROOT, 'docs', 'brand', 'banner.png')).convert('RGB')
    # the banner's empty margin above and below the mark goes, so the screens get the room
    banner = banner.crop((0, int(banner.height * 0.17), banner.width, int(banner.height * 0.86)))
    bh = int(banner.height * W / banner.width)
    im.paste(banner.resize((W, bh), Image.LANCZOS), (0, 0))
    gap, top = 14, bh + 12
    cw = (W - 3 * gap) // 2
    ch = (H - top - 2 * gap) // 2
    for i, name in enumerate(SHOTS):
        shot = Image.open(os.path.join(MEDIA, name.replace('/', '_')) if MEDIA else os.path.join(ROOT, 'docs', 'media', name)).convert('RGB')
        # the empty page above the content (the room the car's own title bar takes) goes: the screens get the space
        g = shot.convert('L').filter(ImageFilter.FIND_EDGES)
        cut = 0
        for yy in range(0, shot.height // 2, 4):
            if g.crop((40, yy, shot.width - 40, yy + 4)).getextrema()[1] > 60:
                cut = max(0, yy - 16); break
        shot = shot.crop((0, cut, shot.width, shot.height))
        k = min(cw / shot.width, ch / shot.height)
        shot = shot.resize((int(shot.width * k), int(shot.height * k)), Image.LANCZOS)
        x = gap + (i % 2) * (cw + gap) + (cw - shot.width) // 2
        y = top + (i // 2) * (ch + gap) + (ch - shot.height) // 2
        im.paste(shot, (x, y))
    out = os.path.join(ROOT, 'docs', 'brand', 'social-preview.png')
    im.save(out, optimize=True)
    print(out)


if __name__ == '__main__':
    main()

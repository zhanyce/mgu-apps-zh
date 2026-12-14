#!/usr/bin/env python3
"""Bake the dials' number font: Manrope (variable, SIL OFL 1.1) at one weight, slanted and narrowed like the figures on
a sport cluster, into kit/runtime/fonts/<family>.json (the atlas format kit/runtime/fonts.js reads). Only the
characters a dial shows: digits, comma, point, minus, degree.

Dev-time only (Pillow with FreeType variation support):
    python3 -I tools/bake_dial_font.py tools/fonts/Manrope-wght.ttf kit/runtime/fonts/dial.json [weight shear xscale]
shear: how far the top leans right, as a fraction of the height (0.2 ~ 11 degrees); xscale: width factor (0.88 = narrower).
"""
import base64
import json
import sys
import zlib

from PIL import Image, ImageDraw, ImageFont

SIZES = [48, 60, 76, 96]
CHARS = '0123456789,.-–°'
ATLAS_W, PAD = 1024, 2
# leaned figures leave a gap after a comma / point (the next digit's foot does not lean in): their advance is tightened
TIGHT = {',': 0.62, '.': 0.62}


def bake(path, weight, size, shear, xs):
    font = ImageFont.truetype(path, size)
    font.set_variation_by_axes([weight])
    ascent, descent = font.getmetrics()
    glyphs, tiles = {}, []
    for ch in CHARS:
        adv = font.getlength(ch) * xs * TIGHT.get(ch, 1)
        l, t, r, b = font.getbbox(ch, anchor='ls')
        w, h = r - l, b - t
        if w <= 0 or h <= 0:
            glyphs[str(ord(ch))] = [0, 0, 0, 0, 0, 0, round(adv, 2)]
            continue
        # render big enough, then lean (x' = x * xs + shear * (baseline - y)) and narrow it
        im = Image.new('L', (w, h), 0)
        ImageDraw.Draw(im).text((-l, -t), ch, font=font, anchor='ls', fill=255)
        lean = int(round(shear * -t)) + 1                      # the top's shift at the glyph's top (t < 0: above the baseline)
        ow = int(round(w * xs)) + lean + 1
        # output (x, y) samples input ((x - shear * (base - y) - ...) / xs, y); base = -t (the baseline inside the tile)
        base = -t
        out = im.transform((ow, h), Image.AFFINE, (1 / xs, shear / xs, -shear * base / xs, 0, 1, 0), resample=Image.BICUBIC)
        nl = l * xs                                            # the left bearing, narrowed; the lean goes to the right
        tiles.append((ch, out, int(round(nl)), t, adv))
    x = y = row = 0
    places = []
    for ch, im, l, t, adv in tiles:
        if x + im.width + PAD > ATLAS_W:
            x, y, row = 0, y + row + PAD, 0
        places.append((ch, im, x, y, l, t, adv))
        x += im.width + PAD
        row = max(row, im.height)
    atlas = Image.new('L', (ATLAS_W, y + row + PAD), 0)
    for ch, im, gx, gy, l, t, adv in places:
        atlas.paste(im, (gx, gy))
        glyphs[str(ord(ch))] = [gx, gy, im.width, im.height, l, t, round(adv, 2)]
    return {'size': size, 'ascent': ascent, 'descent': descent, 'atlasW': ATLAS_W, 'atlasH': atlas.height, 'glyphs': glyphs,
            'alpha': base64.b64encode(zlib.compress(atlas.tobytes(), 9)).decode('ascii')}


def main():
    path, out = sys.argv[1], sys.argv[2]
    weight = int(sys.argv[3]) if len(sys.argv) > 3 else 800
    shear = float(sys.argv[4]) if len(sys.argv) > 4 else 0.2
    xs = float(sys.argv[5]) if len(sys.argv) > 5 else 0.88
    fam = out.rsplit('/', 1)[-1][:-5]
    data = {'family': fam, 'source': 'Manrope[wght].ttf @ %d, lean %.2f, width %.2f' % (weight, shear, xs),
            'cacheKey': 'manrope-dial-%d-%.2f-%.2f-v2' % (weight, shear, xs), 'sizes': [bake(path, weight, s, shear, xs) for s in SIZES]}
    with open(out, 'w') as f:
        json.dump(data, f, separators=(',', ':'))
    print(fam, data['source'])


if __name__ == '__main__':
    main()

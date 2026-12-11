#!/usr/bin/env python3
"""tools/m-logo.png -> apps/szs_mlogo/logo_px.js: the logo the renderer draws, as one rgba8 asset.

The logo is scaled to LOGO_H px high (the largest size the app draws, so the shader only ever scales it down),
its colour bled into the transparent pixels around it (bilinear sampling of straight alpha then never pulls in
black at the edges), and stored as deflated RGBA in base64 (Node 8's zlib inflates it at start).
Run it again after changing tools/m-logo.png:  python3 tools/make-logo.py
"""
import base64
import os
import zlib

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'm-logo.png')
OUT = os.path.join(HERE, '..', 'apps', 'szs_mlogo', 'logo_px.js')
LOGO_H = 128
PAD = 2   # transparent px around the drawn logo, so its edge is never clamped by the texture's border
HALO_PAD = 48   # the shadow masks reach this far past the logo asset on every side (asset px)
# the shadow masks (r8, the logo's alpha blurred, then made denser and clamped): Light a soft drop shadow,
# Strong a dark halo all round as BMW's eDrive badge; (gaussian radius in asset px, density gain)
HALOS = (('light', 4.0, 1.4), ('strong', 15.0, 2.6))


def main():
    im = Image.open(SRC).convert('RGBA')
    bb = im.split()[3].getbbox()
    im = im.crop(bb)
    w = round(im.width * (LOGO_H - 2 * PAD) / im.height)
    im = im.resize((w, LOGO_H - 2 * PAD), Image.LANCZOS)
    canvas = Image.new('RGBA', (w + 2 * PAD, LOGO_H), (0, 0, 0, 0))
    canvas.paste(im, (PAD, PAD))
    # bleed: each transparent pixel takes the colour of the nearest drawn one (a few max-filter passes on the
    # alpha-weighted colour), alpha unchanged
    px = canvas.load()
    W, H = canvas.size
    rgb = Image.new('RGB', (W, H))
    rp = rgb.load()
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            rp[x, y] = (r, g, b) if a > 0 else (0, 0, 0)
    mask = canvas.split()[3].point(lambda a: 255 if a > 0 else 0)
    for _ in range(6):
        grown = rgb.filter(ImageFilter.MaxFilter(3))
        rgb = Image.composite(rgb, grown, mask)
        mask = mask.filter(ImageFilter.MaxFilter(3))
    rp = rgb.load()
    raw = bytearray()
    for y in range(H):
        for x in range(W):
            a = px[x, y][3]
            r, g, b = px[x, y][:3] if a > 0 else rp[x, y]
            raw += bytes((r, g, b, a))
    halos = []
    alpha = canvas.split()[3]
    for name, radius, gain in HALOS:
        m = Image.new('L', (W + 2 * HALO_PAD, H + 2 * HALO_PAD), 0)
        m.paste(alpha, (HALO_PAD, HALO_PAD))
        m = m.filter(ImageFilter.GaussianBlur(radius)).point(lambda a: min(255, round(a * gain)))
        halos.append((name, m.tobytes()))
    b64 = lambda b: base64.b64encode(zlib.compress(b, 9)).decode('ascii')
    def js(b):
        t = b64(b)
        return '[\n' + ',\n'.join("        '%s'" % t[i:i + 120] for i in range(0, len(t), 120)) + ",\n    ].join('')"
    with open(OUT, 'w', newline='\n') as f:
        f.write("'use strict';\n")
        f.write('/**\n * The M logo, rgba8 %d x %d, straight alpha, deflated (tools/make-logo.py from tools/m-logo.png), and its\n'
                ' * shadow masks: r8 %d x %d each, the logo asset at (haloPad, haloPad), its alpha blurred (light, strong).\n */\n'
                % (W, H, W + 2 * HALO_PAD, H + 2 * HALO_PAD))
        f.write('module.exports = {\n    w: %d, h: %d, pad: %d, haloPad: %d,\n' % (W, H, PAD, HALO_PAD))
        f.write('    deflated: %s,\n' % js(bytes(raw)))
        for name, b in halos:
            f.write('    %s: %s,\n' % (name, js(b)))
        f.write('};\n')
    print('logo %d x %d + 2 masks %d x %d -> %s (%d B)' % (W, H, W + 2 * HALO_PAD, H + 2 * HALO_PAD, os.path.relpath(OUT), os.path.getsize(OUT)))


if __name__ == '__main__':
    main()

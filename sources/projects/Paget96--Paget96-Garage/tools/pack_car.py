#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Pack the rendered car turntable into renderer/prebuilt/garage_car.bin (read by lib/car3d.js).

    python tools/pack_car.py <render dir> [--out renderer/prebuilt/garage_car.bin]

<render dir> holds side/ (14 degrees up) and top/ (from above) from tools/car/render.py (Blender): PNG frames with a transparent
background and meta.json (where lamps, wheels and the exhaust land on each frame).

Every set (a camera height) is cut to the box that holds the car in all of its frames, so each frame
of a set has the same size: the renderer then only overwrites the picture as the car turns. Two sizes
per set, L and S; pixels are premultiplied RGBA (the renderer blends GL_ONE, 1 - alpha), each frame
Sub filtered (as PNG) and deflated on its own.

File: b'G20CAR04', uint32 LE index length, index JSON (utf-8), then the deflated frames.
"""
import json
import math
import os
import sys
import zlib

import numpy as np

from PIL import Image, ImageChops

SIZES = {'L': 840, 'S': 420}       # frame width before the cut, in screen pixels
# the tall pictures (nose up: the car from above, its cabin) are narrower
SIZES_TALL = {'L': 420, 'S': 240}
# from above across (the cabin, the car's state): one frame each, so bigger
SIZES_TOP = {'L': 960, 'S': 560}


def load_set(d, elev=None):
    meta = json.load(open(os.path.join(d, 'meta.json'), encoding='utf-8'))
    if elev is not None:
        # one camera height of a folder that holds several (cabin3d: 30, 45, 60 and 75 degrees up)
        meta = dict(meta, frames=[f for f in meta['frames'] if round(f['elev']) == elev])
    # points worked out without rendering (render.py PTSONLY: the two tail pipes apart) join each frame's own
    extra = os.path.join(d, 'meta_pts.json')
    if os.path.isfile(extra):
        more = {f['name']: f['pts'] for f in json.load(open(extra, encoding='utf-8'))['frames']}
        for f in meta['frames']:
            for k, v in more.get(f['name'], {}).items():
                f['pts'].setdefault(k, v)
    frames = []
    for fr in meta['frames']:
        im = Image.open(os.path.join(d, fr['name'] + '.png')).convert('RGBA')
        frames.append((fr, im))
    return meta, frames


def subfilter(a, clip=False, hard=False):
    """Each byte less the one left of it in its row (PNG's Sub filter): the frames deflate about a quarter smaller.
    clip: the faintest of the floor's shadow (alpha under 24) goes, it only spreads the picture wide."""
    a = a.copy()
    if clip:
        # the faintest of the floor's shadow fades out to nothing by alpha 16 (a hard cut showed as a ragged edge)
        al = a[..., 3].astype(np.float32)
        k = np.clip((al - 16) / 40, 0, 1)
        k = np.where(al >= 56, 1, k)
        if hard:
            # from above the floor's shadow is a wide dark field that the picture's edge cuts: none at all there
            k = np.where(al >= 200, 1, 0)
        a = (a.astype(np.float32) * k[..., None]).astype(np.uint8)
        # colours in steps of 4 (64 levels): the frames deflate to two thirds, and nobody sees the steps on a car
        a[..., :3] = (a[..., :3] // 4) * 4
    if a.ndim == 2:
        a = a[..., None]
    d = a.astype(np.int16)
    d[:, 1:] -= a[:, :-1].astype(np.int16)
    return (d % 256).astype(np.uint8).tobytes()


def pack_set(meta, frames, d, size_name, blobs, off):
    W = (SIZES_TALL if meta['h'] > meta['w'] else SIZES_TOP if frames[0][0]['elev'] >= 80 else SIZES)[size_name]
    k = W / meta['w']
    H = round(meta['h'] * k)
    groups = meta.get('groups', [])
    small = []
    box = None
    for fr, im in frames:
        s = im.convert('RGBa').resize((W, H), Image.LANCZOS)      # premultiplied while it is scaled
        a = s.getchannel('a').point((lambda v: 255 if v >= 200 else 0) if fr['elev'] >= 80 else (lambda v: 255 if v >= 17 else 0))
        b = a.getbbox()
        if b:
            box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
        small.append((fr, s))
    x0, y0, x1, y1 = box
    pad = 2 if frames[0][0]['elev'] >= 80 else 30   # room for the shadow's fade (below)
    x0, y0, x1, y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    pxm = max(meta['w'], meta['h']) / (36 / 70 * 13.5) * k          # screen px per metre at the car (camera 70 mm, 13.5 m away)
    out = {'w': x1 - x0, 'h': y1 - y0, 'cx': W / 2 - x0, 'cy': H / 2 - y0, 'pxm': round(pxm, 2), 'groups': groups, 'frames': []}

    def put(raw):
        nonlocal off
        z = zlib.compress(raw, 9)
        blobs.append(z)
        o = [off, len(z)]
        off += len(z)
        return o

    def gray(path):
        # one byte a pixel: the brightest of its channels (the mask is white, a lamp's light white)
        if not os.path.isfile(path):
            return None
        g = Image.open(path).convert('RGB').resize((W, H), Image.LANCZOS)
        r, gg, b = g.split()
        m = np.asarray(ImageChops.lighter(ImageChops.lighter(r, gg), b).crop((x0, y0, x1, y1))).copy()
        # the faint spill (render noise on the body) goes, the rest in steps of 8: a few KB a frame instead of a hundred
        m[m < 10] = 0
        m = (m // 8) * 8
        gray.last = m
        return subfilter(m)

    for fr, s in small:
        rec = {'yaw': fr['yaw']}
        body = np.asarray(s.crop((x0, y0, x1, y1)))
        if fr['elev'] < 80:
            # the floor's faint shadow reaches the picture's edge on some frames: it fades out over the last 28 px, so
            # no renderer shows the edge as a cut (owner 2026-12-02 01:42, the slanted cabin's shadow cut off)
            hh, ww = body.shape[:2], 28
            ey = np.minimum(np.arange(hh[0]), np.arange(hh[0])[::-1])[:, None]
            ex = np.minimum(np.arange(hh[1]), np.arange(hh[1])[::-1])[None, :]
            f = np.clip(np.minimum(ey, ex) / ww, 0, 1)
            body = (body.astype(np.float32) * (f * f * (3 - 2 * f))[..., None]).astype(np.uint8)
        rec['b'] = put(subfilter(body, clip=True, hard=fr['elev'] >= 80))   # RGBa: premultiplied bytes
        m = gray(os.path.join(d, fr['name'] + '_paint.png'))
        if m is not None:
            rec['m'] = put(m)
        ov, lamp_pts = {}, {}
        for g in groups:
            o = gray(os.path.join(d, fr['name'] + '_' + g + '.png'))
            if o is not None and max(o) > 8:
                ov[g] = put(o)
                # where the lamp's light is brightest on this frame: its bloom goes there (the lamp units' own points
                # are the middle of a whole mesh and sit beside the lamp)
                m = gray.last.astype(np.float32)
                if m.max() >= 64:
                    w = np.where(m >= m.max() * 0.6, m, 0)
                    ys, xs = np.nonzero(w)
                    ww = w[ys, xs]
                    lamp_pts[g] = [round(float((xs * ww).sum() / ww.sum()), 1), round(float((ys * ww).sum() / ww.sum()), 1), 1]
        if ov:
            rec['o'] = ov
        pts = {n: [round(p[0] * k - x0, 1), round(p[1] * k - y0, 1), 1 if p[2] else 0] for n, p in fr['pts'].items()}
        hubs = [pts[h] for h in ('hub_lf', 'hub_rf', 'hub_lr', 'hub_rr') if h in pts]
        if hubs:
            # the ground under the middle of the car (hubs are 0.33 m up): where the floor glow goes
            gx = sum(h[0] for h in hubs) / len(hubs)
            gy = sum(h[1] for h in hubs) / len(hubs) + 0.33 * math.cos(math.radians(fr['elev'])) * pxm
            pts['ground'] = [round(gx, 1), round(gy, 1), 1]
        for g, q in lamp_pts.items():
            pts['L:' + g] = q
        rec['p'] = pts
        out['frames'].append(rec)
    return out, off


def main(argv):
    if not argv:
        sys.exit(__doc__)
    src = argv[0]
    dst = argv[argv.index('--out') + 1] if '--out' in argv else os.path.join(os.path.dirname(__file__), '..', 'renderer', 'prebuilt', 'garage_car.bin')
    index = {'v': 4, 'sets': {}}
    blobs, off = [], 0
    # the cabin from four heights all the way round, its roof cut away (render.py CUTZ): Ambient turns it up and down
    # as well as round (owner 2026-12-01 23:20)
    jobs = [('side', 'side', 14, None), ('top', 'top', 90, None), ('topv', 'topv', 90, None), ('cabin', 'cabin', 90, None)]
    jobs += [('cab%d' % e, 'cabin3d', e, e) for e in (30, 45, 60, 75)]
    for name, folder, elev, only in jobs:
        d = os.path.join(src, folder)
        if not os.path.isfile(os.path.join(d, 'meta.json')):
            continue
        meta, frames = load_set(d, only)
        if not frames:
            continue
        index['sets'][name] = {'elev': elev, 'step': (frames[1][0]['yaw'] - frames[0][0]['yaw']) if len(frames) > 1 else 360}
        for sz in SIZES:
            index['sets'][name][sz], off = pack_set(meta, frames, d, sz, blobs, off)
            print('%s %s: %d frames %dx%d, %.2f MB so far' % (name, sz, len(frames), index['sets'][name][sz]['w'], index['sets'][name][sz]['h'], off / 1e6))
    ib = json.dumps(index, separators=(',', ':')).encode('utf-8')
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    with open(dst, 'wb') as f:
        f.write(b'G20CAR04')
        f.write(len(ib).to_bytes(4, 'little'))
        f.write(ib)
        for z in blobs:
            f.write(z)
    print('wrote %s (%.2f MB)' % (dst, os.path.getsize(dst) / 1e6))


if __name__ == '__main__':
    main(sys.argv[1:])

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Pack what render_drift.py made into renderer/prebuilt/garage_drift.bin (read by apps/p96_datalog/driftcar.js).

    python tools/car/pack_drift.py <render dir> [--out file] [--keep old pack]

--keep: the render has only the wheels (render_drift.py --wheels); everything else comes from that pack.

Every picture is cut to what it holds and deflated on its own after the Sub filter (each byte less the one a pixel to the
left). File: b'G20DRV01', uint32 LE index length, the index (JSON), then the pictures. The index: the camera (elev, dist,
target, pxm), w and h of the whole picture, step, steers, where the wheels are (axles, track, hub) and per yaw { b, m, t, k, r, w: [...] },
each [offset, length, x, y, w, h] (b, r and w: premultiplied RGBA; m, t, k: one byte a pixel, m in b's own box). rim: the wheel's
spokes { r: radius in metres, deep: how far out the face lies at 17 radii, n: spokes, p: a picture, one spoke's angle wide and
the radius high, how bright }.
"""
import json
import os
import sys
import zlib

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
src = sys.argv[1]
out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(ROOT, 'renderer', 'prebuilt', 'garage_drift.bin')
meta = json.load(open(os.path.join(src, 'meta.json'), encoding='utf-8'))
blobs, off = [], 0
keep = None
if '--keep' in sys.argv:
    raw = open(sys.argv[sys.argv.index('--keep') + 1], 'rb').read()
    size = int.from_bytes(raw[8:12], 'little')
    keep = (json.loads(raw[12:12 + size]), raw[12 + size:])


def again(q):
    """A picture of the kept pack, as it is."""
    global off
    if not q:
        return None
    blobs.append(keep[1][q[0]:q[0] + q[1]])
    off += q[1]
    return [off - q[1]] + q[1:]


def wheel(name, at):
    """The wheels of one axle: only what is near its two hubs (at), without the hairlines between the body's parts."""
    w = rgba(name)
    ys, xs = np.mgrid[0:w.shape[0], 0:w.shape[1]]
    near = np.zeros(w.shape[:2], bool)
    for p in at:
        near |= (np.abs(xs - p[0]) < 64) & (np.abs(ys - p[1]) < 64)
    w[(w[..., 3] < 40) | ~near] = 0
    w = w.astype(np.uint8)
    w[..., :3] = w[..., :3] // 4 * 4
    bx = box(w[..., 3] > 0)
    return put(w[bx[1]:bx[3], bx[0]:bx[2]], bx[0], bx[1]) if bx else None


def rim():
    """rim.png unrolled: one spoke wide (the five laid over each other), from the middle out, in linear light."""
    n, A, R = meta['spokes'], 144, 40
    a = np.asarray(Image.open(os.path.join(src, 'rim.png')).convert('RGBA')).astype(np.float64) / 255
    lum = (a[..., :3] ** 2.2 @ np.array([0.2126, 0.7152, 0.0722])) * a[..., 3] + 0.004
    px, mid, out = a.shape[0] / meta['side'], a.shape[0] / 2, np.zeros((R, A))
    for i in range(R):
        r = (i + 0.5) / R * meta['rim'] * px
        for s in range(n):
            g = (np.arange(A) + 0.5) / A * 2 * np.pi / n + s * 2 * np.pi / n
            # seen from the car's left the front is on the picture's left: the angle from ahead, up
            x, y = mid - r * np.cos(g) - 0.5, mid - r * np.sin(g) - 0.5
            x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
            fx, fy = x - x0, y - y0
            out[i] += (lum[y0, x0] * (1 - fx) * (1 - fy) + lum[y0, x0 + 1] * fx * (1 - fy) + lum[y0 + 1, x0] * (1 - fx) * fy + lum[y0 + 1, x0 + 1] * fx * fy) / n
        if (i + 0.5) / R * meta['rim'] < 0.038:
            out[i] = 0.02            # the cap
    return put((np.sqrt(np.clip(out, 0, 1)) * 255).round().astype(np.uint8)[..., None], 0, 0)


def put(a, x, y):
    """a: h x w x c bytes."""
    global off
    h, w, c = a.shape
    d = a.astype(np.int16)
    d[:, 1:] -= a[:, :-1].astype(np.int16)
    z = zlib.compress((d % 256).astype(np.uint8).tobytes(), 9)
    blobs.append(z)
    off += len(z)
    return [off - len(z), len(z), int(x), int(y), w, h]


def box(mask, pad=1):
    ys, xs = np.nonzero(mask)
    if not len(ys):
        return None
    return max(0, xs.min() - pad), max(0, ys.min() - pad), min(mask.shape[1], xs.max() + 1 + pad), min(mask.shape[0], ys.max() + 1 + pad)


def rgba(name):
    a = np.asarray(Image.open(os.path.join(src, name + '.png')).convert('RGBA')).astype(np.float32)
    a = np.concatenate([a[..., :3] * a[..., 3:] / 255, a[..., 3:]], axis=2)
    return a


def gray(name, floor):
    a = np.asarray(Image.open(os.path.join(src, name + '.png')).convert('RGBA')).astype(np.float32)
    g = (a[..., :3].max(axis=2) * a[..., 3] / 255)
    g[g < floor] = 0
    return (g // 4 * 4).astype(np.uint8)


index = {k: meta[k] for k in ('w', 'h', 'elev', 'dist', 'target', 'pxm', 'step', 'steers', 'axles', 'track', 'hub')}
index['frames'] = []
for yi, yaw in enumerate(meta['yaws']):
    n = '%04d' % round(yaw * 10)
    if keep:
        f = {q: again(keep[0]['frames'][yi][q]) for q in ('b', 'm', 't', 'k')}
        index['frames'].append(f)
        continue
    b = rgba('b_' + n)
    # the shadow's faint outer part fades to nothing, or it would spread the picture wide
    al = b[..., 3]
    k = np.where(al >= 110, 1, np.clip((al - 30) / 80, 0, 1))
    b = (b * k[..., None]).astype(np.uint8)
    b[..., :3] = b[..., :3] // 4 * 4
    x0, y0, x1, y1 = box(b[..., 3] > 2)
    f = {'b': put(b[y0:y1, x0:x1], x0, y0), 'm': put(gray('m_' + n, 16)[y0:y1, x0:x1, None], x0, y0)}
    for q in ('t', 'k'):
        g = gray(q + '_' + n, 10)
        bx = box(g)
        f[q] = put(g[bx[1]:bx[3], bx[0]:bx[2], None], bx[0], bx[1]) if bx else None
    index['frames'].append(f)
for f, yaw in zip(index['frames'], meta['yaws']):
    n = '%04d' % round(yaw * 10)
    p = meta['pts'][n]
    f['r'] = wheel('r_' + n, (p['rear_l'], p['rear_r']))
    f['w'] = [wheel('w_%s_%02d' % (n, i), (p['hub_l'], p['hub_r'])) for i in range(len(meta['steers']))]
index['rim'] = {'r': meta['rim'], 'deep': meta['depth'], 'n': meta['spokes'], 'p': rim()}
ib = json.dumps(index, separators=(',', ':')).encode()
with open(out, 'wb') as fh:
    fh.write(b'G20DRV01' + len(ib).to_bytes(4, 'little') + ib)
    for z in blobs:
        fh.write(z)
print('wrote %s: %d angles, %.2f MB' % (out, len(index['frames']), os.path.getsize(out) / 1e6))

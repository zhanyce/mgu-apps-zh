#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Turn a folder of PNG frames into a README GIF: 960 px wide, under 3 MB.

    python tools/frames_to_gif.py <frames-dir> <out.gif> [fps] [--steady]

--steady: for a page whose background drifts all the time. One palette with room kept for the small bright colours (amber, red,
green, light blue), and a pixel changes only when it really moved away from what is shown, so the size goes to what moves (numpy).

A developer tool (Pillow). It lowers the colours until the GIF is under 3 MB.
"""
import glob
import os
import struct
import sys

from PIL import Image

MAX = 3 * 1024 * 1024
STILL = 22


def write(images, out, fps):
    """The frames as they are, colour 255 see-through (Pillow's own save works the changes out again and makes them bigger)."""
    from PIL import ImageFile
    w, h = images[0].size
    with open(out, 'wb') as f:
        f.write(b'GIF89a' + struct.pack('<HHBBB', w, h, 0xF7, 0, 0) + bytes(images[0].getpalette()[:768]).ljust(768, bytes(1)))
        f.write(bytes([0x21, 0xFF, 11]) + b'NETSCAPE2.0' + bytes([3, 1, 0, 0, 0]))
        for im in images:
            f.write(bytes([0x21, 0xF9, 4]) + struct.pack('<BHBB', 5, round(100 / fps), 255, 0))
            f.write(bytes([0x2C]) + struct.pack('<HHHHBB', 0, 0, w, h, 0, 8))
            im.encoderconfig = (8, False)
            ImageFile._save(im, f, [ImageFile._Tile('gif', (0, 0, w, h), 0, 'P')])
            f.write(bytes(1))
        f.write(bytes([0x3B]))


def steady(frames, out, fps):
    import numpy as np
    px = [np.asarray(f) for f in frames]
    # the page as it is without what moves; where a frame is almost that, it is exactly that, so nothing that went by
    # (smoke, a glow) leaves a trace behind
    still = np.median(np.stack(px[::max(1, len(px) // 40)]), axis=0).astype(np.int16)
    rest = [np.abs(a.astype(np.int16) - still).max(axis=2) <= STILL for a in px]
    px = [np.where(q[..., None], still, a).astype(np.uint8) for a, q in zip(px, rest)]
    some = np.concatenate([a[::3, ::3].reshape(-1, 3) for a in px[::4]])

    def colours(a, n):
        side = int(len(a) ** 0.5)
        q = Image.fromarray(a[:side * side].astype(np.uint8).reshape(side, side, 3)).quantize(colors=n, method=Image.MEDIANCUT)
        return np.array(q.getpalette()[:3 * n]).reshape(-1, 3)

    # half the palette for what fills the page, then one colour at a time for what is still shown worst, however small it is:
    # a light blue dot, a red line round a wheel
    pal = colours(np.random.RandomState(1).permutation(some), 128)
    every = np.concatenate([a.reshape(-1, 3) >> 2 for a in px[::2]]).astype(np.int32)
    num, many = np.unique(every[:, 0] << 12 | every[:, 1] << 6 | every[:, 2], return_counts=True)
    num = num[many >= 12]
    seen = np.stack([num >> 12, num >> 6 & 63, num & 63], axis=1) * 4 + 2
    off = np.min([((seen - c) ** 2).sum(axis=1) for c in pal], axis=0)
    while len(pal) < 255 and off.max() > 0:
        c = seen[off.argmax()]
        pal = np.concatenate([pal, c[None]])
        off = np.minimum(off, ((seen - c) ** 2).sum(axis=1))
    # the nearest of them for every colour there is (Pillow's own match is a rough one)
    cube = np.stack(np.meshgrid(*[np.arange(64)] * 3, indexing='ij'), axis=-1).reshape(-1, 3) * 4 + 2
    near = np.concatenate([((c[:, None] - pal[None]) ** 2).sum(axis=2).argmin(axis=1) for c in np.array_split(cube, 64)])
    flat = [int(v) for v in pal.reshape(-1)]
    flat += [0] * (768 - len(flat))
    for hold in (6, 10, 14, 18, 24, 32):
        shown, res = px[0].astype(np.int16), []
        for a, q in zip(px, rest):
            d = np.abs(a.astype(np.int16) - shown).max(axis=2)
            move = np.where(q, d > 0, d > hold)
            shown = np.where(move[..., None], a, shown).astype(np.int16)
            k = shown.astype(np.int32) >> 2
            ix = near[k[..., 0] << 12 | k[..., 1] << 6 | k[..., 2]]
            # what did not move is see-through: long runs of one number, which a GIF packs to almost nothing
            im = Image.fromarray((np.where(move, ix, 255) if res else ix).astype(np.uint8), 'P')
            im.putpalette(flat)
            res.append(im)
        write(res, out, fps)
        size = os.path.getsize(out)
        print('%s: %d frames, steady %d, %.2f MB' % (out, len(res), hold, size / 1048576))
        if size <= MAX:
            return 0
    return 1


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__)
    frames_dir, out = argv[0], argv[1]
    fps = float(argv[2]) if len(argv) > 2 else 12.5
    files = sorted(glob.glob(os.path.join(frames_dir, '*.png')))
    if not files:
        sys.exit('no frames in ' + frames_dir)
    frames = []
    for f in files:
        im = Image.open(f).convert('RGB')
        h = round(im.height * 960 / im.width)
        frames.append(im.resize((960, h), Image.LANCZOS))
    if '--steady' in argv:
        return steady(frames, out, fps)
    for colours in (256, 192, 128, 96, 64):
        # each frame its own palette: the orange and green stay true (a shared one made them brown)
        q = [f.quantize(colors=colours, method=Image.MEDIANCUT, dither=Image.NONE) for f in frames]
        q[0].save(out, save_all=True, append_images=q[1:], duration=round(1000 / fps), loop=0, optimize=True, disposal=1)
        size = os.path.getsize(out)
        print('%s: %d frames, %d colours, %.2f MB' % (out, len(q), colours, size / 1048576))
        if size <= MAX:
            return 0
    # still too big: one palette for every frame, made from several frames laid together so each page's colours are in
    # it; then a frame stores only what changed (the per-frame palettes above make every frame whole)
    k = min(6, len(frames))
    mosaic = Image.new('RGB', (960, frames[0].height * k))
    for i in range(k):
        mosaic.paste(frames[i * len(frames) // k], (0, i * frames[0].height))
    for colours in (256, 192, 128):
        pal = mosaic.quantize(colors=colours, method=Image.MEDIANCUT)
        q = [f.quantize(palette=pal, dither=Image.NONE) for f in frames]
        q[0].save(out, save_all=True, append_images=q[1:], duration=round(1000 / fps), loop=0, optimize=True)
        size = os.path.getsize(out)
        print('%s: %d frames, one palette of %d colours, %.2f MB' % (out, len(q), colours, size / 1048576))
        if size <= MAX:
            return 0
    sys.exit('still over 3 MB: use fewer frames')


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

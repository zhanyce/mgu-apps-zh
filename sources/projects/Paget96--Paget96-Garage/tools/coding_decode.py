#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Join the QR codes of a Lights coding read (apps/p96_lights/coding.js) back into its text.

    python tools/coding_decode.py <photo or text file> [...] [--out read.txt]

Each code holds "P96COD <i>/<n> <crc32>" and a piece of the read, deflated and in base 64. Photos are read with
OpenCV's QR detector (pip install opencv-python-headless); a .txt file holds one code's text as a phone reader
copied it. All n pieces of one read (the same crc) are needed; the crc checks the joined whole.
"""
import base64
import os
import re
import sys
import zlib

HEAD = re.compile(r'^P96COD (\d+)/(\d+) ([0-9A-F]{8})$')


def texts_of(path):
    if path.lower().endswith('.txt'):
        yield open(path, encoding='utf-8').read()
        return
    import cv2
    img = cv2.imread(path)
    if img is None:
        print('%s: not an image' % path, file=sys.stderr)
        return
    det = cv2.QRCodeDetector()
    ok, decoded, _, _ = det.detectAndDecodeMulti(img)
    found = [d for d in (decoded if ok else []) if d]
    if not found:
        d, _, _ = det.detectAndDecode(img)
        found = [d] if d else []
    if not found:
        print('%s: no code found' % path, file=sys.stderr)
    for d in found:
        yield d


def main(argv):
    out = None
    if '--out' in argv:
        i = argv.index('--out'); out = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
    if not argv:
        sys.exit(__doc__)
    reads = {}
    for p in argv:
        for t in texts_of(p):
            head, _, body = t.partition('\n')
            m = HEAD.match(head.strip())
            if not m:
                print('%s: not a coding code' % p, file=sys.stderr)
                continue
            i, n, crc = int(m.group(1)), int(m.group(2)), m.group(3)
            reads.setdefault(crc, {'n': n, 'parts': {}})['parts'][i] = body.strip()
    if not reads:
        sys.exit('no codes')
    for crc, r in reads.items():
        missing = [i for i in range(1, r['n'] + 1) if i not in r['parts']]
        if missing:
            print('read %s: missing codes %s of %d' % (crc, ', '.join(map(str, missing)), r['n']), file=sys.stderr)
            continue
        z = base64.b64decode(''.join(r['parts'][i] for i in range(1, r['n'] + 1)))
        if '%08X' % zlib.crc32(z) != crc:
            print('read %s: the joined codes do not check (crc)' % crc, file=sys.stderr)
            continue
        text = zlib.decompress(z, -15).decode('utf-8')
        if out:
            name = out if len(reads) == 1 else os.path.splitext(out)[0] + '-' + crc + '.txt'
            open(name, 'w', encoding='utf-8').write(text)
            print('read %s: %d lines -> %s' % (crc, text.count('\n'), name))
        else:
            sys.stdout.write(text)


if __name__ == '__main__':
    main(sys.argv[1:])

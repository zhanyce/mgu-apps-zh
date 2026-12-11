#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""The tiles' pictures (assets/tile-art/*.svg) as alpha masks for lib/tile_art_data.js.

    python tools/make_tile_art.py

Each SVG is drawn white on clear at SIZE px (rsvg-convert), its alpha kept, deflated and base64'd. lib/ui.js tints a
mask in the theme's colour and draws it as a picture, sharp at any tile size up to SIZE.
"""
import base64, os, subprocess, sys, zlib, json
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SRC = os.path.join(ROOT, 'assets', 'tile-art')
SIZE = 192
out = {}
for f in sorted(os.listdir(SRC)):
    if not f.endswith('.svg'): continue
    png = subprocess.run(['rsvg-convert', '-w', str(SIZE), '-h', str(SIZE), os.path.join(SRC, f)], check=True, capture_output=True).stdout
    tmp = os.path.join('/tmp', 'tileart.png'); open(tmp, 'wb').write(png)
    a = Image.open(tmp).convert('RGBA').getchannel('A')
    out[f[:-4]] = base64.b64encode(zlib.compress(a.tobytes(), 9)).decode()
js = ('// SPDX-License-Identifier: GPL-3.0-only\n// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.\n'
      '// Made by tools/make_tile_art.py from assets/tile-art/*.svg: do not edit. Alpha masks, %d x %d, deflated.\n'
      "'use strict';\nmodule.exports = { size: %d, masks: %s };\n" % (SIZE, SIZE, SIZE, json.dumps(out, indent=1)))
open(os.path.join(ROOT, 'lib', 'tile_art_data.js'), 'w').write(js)
print('lib/tile_art_data.js:', ', '.join(out), len(js), 'bytes')

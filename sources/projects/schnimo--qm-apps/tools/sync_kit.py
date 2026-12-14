#!/usr/bin/env python3
"""Copy the MGU App Kit (cauliflowermossgrape/idrive7-apps, MIT) into ./kit.

    python3 tools/sync_kit.py <path-to-idrive7-apps-clone>

Left out: kit/renderd and kit/emu (GPL-3.0; the car already runs the renderer from MGU Store),
upstream icons, upstream tests/fixtures and the large ru/zh-CN fault-text databases.
"""
import os, shutil, subprocess, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
DEST = os.path.join(ROOT, 'kit')
SKIP_DIRS = {'renderd', 'emu', 'icons', 'fixtures', '__pycache__', '.font-cache'}
SKIP_FILES = {'diagnostic-full.ru.json', 'diagnostic-full.zh-CN.json'}

def skip(rel):
    parts = rel.split(os.sep); name = parts[-1]
    if any(p in SKIP_DIRS for p in parts): return True
    if name in SKIP_FILES or name.endswith('.pyc'): return True
    if parts[0] == 'tools' and name.startswith('test_'): return True
    return False

def main():
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    src = os.path.join(os.path.abspath(sys.argv[1]), 'kit')
    if os.path.isdir(DEST): shutil.rmtree(DEST)
    n = 0
    for d, _, files in os.walk(src):
        for f in files:
            rel = os.path.relpath(os.path.join(d, f), src)
            if skip(rel): continue
            out = os.path.join(DEST, rel); os.makedirs(os.path.dirname(out), exist_ok=True)
            shutil.copy2(os.path.join(d, f), out); n += 1
    shutil.copy2(os.path.join(os.path.abspath(sys.argv[1]), 'LICENSE'), os.path.join(DEST, 'LICENSE'))
    commit = subprocess.run(['git', '-C', sys.argv[1], 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
    with open(os.path.join(DEST, 'UPSTREAM.md'), 'w') as fh:
        fh.write(f'# Vendored MGU App Kit\n\nCopy of `kit/` from https://github.com/cauliflowermossgrape/idrive7-apps '
                 f'(MIT, see LICENSE here) at commit `{commit}`, {n} files.\nDon\'t edit here: re-run tools/sync_kit.py.\n')
    print(n, 'files', commit)

if __name__ == '__main__': main()

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Every Paget96 Garage app in the upstream emulator (the car's own draw engine as WebAssembly, in the browser).

    python tools/emu.py <idrive7-apps checkout> <emu dir> [--port 8099] [--app p96_exhaust] [--full] [--setup-only]

The checkout gives kit/tools/emu.js and kit/emu/web; use the commit in kit/ORIGIN.json (Windows works from there:
a named pipe for the renderer). The emu dir is rebuilt each time:
  - kit:      the checkout's kit, with this repository's vendored kit paths over it (what the apps are built with)
  - apps/:    all five apps, each with lib/*.js as garage_*.js, as tools/build.py ships them
  - oap-sdk/: a stub (the emulator's stubbed head unit never loads it)
then emu.js starts on http://localhost:<port> with --app first; its app picker opens the others.
The emulator itself (kit/tools/emu.js, kit/emu/web) is vendored here too: it adds the whole-screen page of mgu-store
PR 382 (--full, as p96-renderd offers it: the HMI's back column claimed by an app that asks for it) and shows the
page's title in the HMI's strip, right of the home cell, as the car's title bar does.
Demo data is off by default in every app: turn it on in the app's Settings, Display, to see values without a car.
"""
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import LIB  # one list: the emulator ships what a build ships
PACKS = [os.path.join(ROOT, 'renderer', 'prebuilt', n) for n in ('garage_car.bin', 'garage_drift.bin')]


def copy_over(src, dst):
    if os.path.isdir(src):
        shutil.copytree(src, dst, dirs_exist_ok=True)
    else:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy(src, dst)


def setup(upstream, emu):
    if os.path.exists(emu):
        shutil.rmtree(emu)
    os.makedirs(os.path.join(emu, 'apps'))
    shutil.copytree(os.path.join(upstream, 'kit'), os.path.join(emu, 'kit'))
    shutil.copy(os.path.join(upstream, 'LICENSE'), os.path.join(emu, 'LICENSE'))
    origin = json.load(open(os.path.join(ROOT, 'kit', 'ORIGIN.json'), encoding='utf-8'))
    for p in origin['paths']:
        if p.startswith('kit/') and os.path.exists(os.path.join(ROOT, p)):
            copy_over(os.path.join(ROOT, p), os.path.join(emu, p))
    ids = sorted(d for d in os.listdir(os.path.join(ROOT, 'apps')) if os.path.isfile(os.path.join(ROOT, 'apps', d, 'app.json')))
    for app_id in ids:
        app = os.path.join(emu, 'apps', app_id)
        shutil.copytree(os.path.join(ROOT, 'apps', app_id), app, ignore=shutil.ignore_patterns('README.md'))
        for name, as_name in LIB.items():
            shutil.copy(os.path.join(ROOT, 'lib', name), os.path.join(app, as_name))
        for pack in PACKS:
            if os.path.isfile(pack):
                shutil.copy(pack, app)
    os.makedirs(os.path.join(emu, 'oap-sdk'))
    open(os.path.join(emu, 'oap-sdk', 'index.js'), 'w').write('module.exports = {};\n')
    open(os.path.join(emu, 'oap-sdk', 'package.json'), 'w').write('{"name": "oap-sdk", "version": "0.0.0"}\n')
    return ids


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('upstream')
    ap.add_argument('emu')
    ap.add_argument('--port', default='8099')
    ap.add_argument('--app', default='p96_exhaust')
    ap.add_argument('--full', action='store_true', help="offer the whole-screen page (an app's screen with embed 'full')")
    ap.add_argument('--setup-only', action='store_true')
    a = ap.parse_args(argv)
    emu = os.path.abspath(a.emu)
    ids = setup(os.path.abspath(a.upstream), emu)
    print('emulator in %s with %s' % (emu, ', '.join(ids)))
    if a.setup_only:
        return
    print('open http://localhost:%s' % a.port)
    env = dict(os.environ, EMU_FULL='1') if a.full else None
    sys.exit(subprocess.call(['node', os.path.join(emu, 'kit', 'tools', 'emu.js'), a.app, '--port', a.port], cwd=emu, env=env))


if __name__ == '__main__':
    main(sys.argv[1:])

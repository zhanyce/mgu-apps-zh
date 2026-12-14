#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Build the MGU Store catalog of Paget96 Garage and, with --publish, put it on GitHub.

    python tools/publish_catalog.py --mgu-store <checkout of mgu-store> [--out dist/catalog] [--publish]

The MGU Store reads a GitHub source on Releases from the release named `catalog`
(mgu-store docs/PUBLISHING.md, "2. Catalog"): one catalog.json (schema 2) beside the
packages and icons. A car then needs no build and no GitHub API, and checks every
download against the size and sha256 listed here.

- Apps: built with tools/build.py, then repacked as source packages without BMW's oap-sdk, which is not
  redistributable; the head unit links its own into the app at install, on iDrive 7 and iDrive 8 (build_app).
  When oap-sdk/ is empty a stand-in index.js and package.json are put there for the build
  only (build.py copies them into node_modules/oap-sdk, which is then dropped) and removed.
- The renderer: the tool kit of renderer/prebuilt, packed by mgu-store's `deploy/hu artifact`
  so it is byte for byte what the Store's own tools are.
- Offers: the apps still being built (app.json "draft") are listed as offers with a status, so a car sees what is
  coming as Pending; they carry no download until they leave draft.
- --publish: the release `catalog` (tag `catalog`) is created if missing; the packages are uploaded
  first and catalog.json last, and every component keeps its previous version beside the new one, so a
  car mid-update still finds what its catalog named. Needs `gh` signed in with write access.
- --if-changed: publish only when what a car sees differs from the live catalog. The release workflow runs
  this on every push to main, so the catalog never falls behind main again (it was five days behind on
  2026-12-08 and still said iDrive 7 only).
"""
import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
REPO = 'Paget96/Paget96-Garage'
TAG = 'catalog'
BASE_URL = 'https://github.com/%s/releases/download/%s/' % (REPO, TAG)
SDK = os.path.join(ROOT, 'oap-sdk')


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for block in iter(lambda: fh.read(1 << 16), b''):
            h.update(block)
    return h.hexdigest()


def specs():
    out = []
    for name in sorted(os.listdir(os.path.join(ROOT, 'apps'))):
        f = os.path.join(ROOT, 'apps', name, 'app.json')
        if os.path.isfile(f):
            out.append(json.load(open(f, encoding='utf-8')))
    return out


def hmi(app):
    """The head units an app is for, as its app.json says (mgu-repo.json reads the same field for a branch source).
    The catalog used to say ID7 for every app, so on an iDrive 8 the Store hid them all on Releases and showed only the
    renderer (Instagram report, G20 on iDrive 8, 2026-12-08); a branch source showed them, from app.json."""
    v = app.get('mguHmi') or ['ID7']
    if not isinstance(v, list) or not v or any(x not in ('ID7', 'ID8') for x in v):
        sys.exit('%s: mguHmi must list "ID7" and/or "ID8"' % app['id'])
    return v


def apps():
    return [s for s in specs() if not s.get('draft')]   # an app still being built never reaches the Store as a download


# What an offer's page says while the app is still being built (mgu-store docs/PUBLISHING.md, "Offers and codes"): an
# offer with a status shows only that status, no buy link and no code entry. Garage apps are free, so there is no buyUrl.
OFFER_STATUS = 'In development. Free when it is ready.'


def offers(out):
    """The apps still being built (app.json "draft"), listed as offers: a car sees them as Pending with OFFER_STATUS,
    and an updater that does not know offers ignores them. The icon goes beside the catalog like a component's."""
    res = []
    for app in specs():
        if not app.get('draft'):
            continue
        icon_src = os.path.join(ROOT, 'apps', app['id'], 'icon.png')
        o = {'id': app['id'], 'kind': 'app', 'title': app['title'], 'description': app.get('description', ''),
             'author': app.get('author', 'Danijel Markov (Paget96)'), 'mguHmi': hmi(app), 'status': OFFER_STATUS}
        if os.path.isfile(icon_src) and os.path.getsize(icon_src) <= 128 * 1024:
            icon = '%s.png' % app['id']
            shutil.copy(icon_src, os.path.join(out, icon))
            o['icon'] = icon
            o['iconSha256'] = sha256(os.path.join(out, icon))
        res.append(o)
    return res


# The one module the head unit links against its own oap-sdk (mgu-app.json "modules"). Everything else of the app stays
# plain files beside it: this module hands the two SDK parts the kit uses to node_modules/oap-sdk (SDK_SHIM) and starts
# the app's own entry file. The name is in a variable on purpose: the linker resolves only literal requires, and this
# one is Node's, beside javascript/app.js.
LINK_ENTRY = """'use strict';
/* Paget96 Garage: the head unit links this file with its own oap-sdk into javascript/app.js, then the app starts. */
var pick = function (m, name) { return m && m[name] ? m[name] : m; };
global.p96OapSdk = {
    OnlineApp: pick(require('oap-sdk/src/core/OnlineApp.js'), 'OnlineApp'),
    logging: pick(require('oap-sdk/src/logging/logging'), 'logging')
};
var entry = './garage_app.js';
require(entry);
"""
SDK_NAMES = ['oap-sdk/src/core/OnlineApp.js', 'oap-sdk/src/logging/logging']
SDK_SHIM = """'use strict';
/* Paget96 Garage, no BMW code: the SDK the head unit linked into javascript/app.js (link_entry.js). */
module.exports = global.p96OapSdk;
"""


def build_app(app, out, mgu_store):
    """dist/<id>@<version>.tgz from tools/build.py, rewritten into out/ as a source package (mgu-app.json, "build": "unit").

    BMW's oap-sdk never ships; the head unit adds its own. For a ready package the Store's deploy tool does that on
    iDrive 7 only: on iDrive 8 it installed the app without it, so the app died at its first line and the car showed
    "Loading app" for ever (G20 on iDrive 8, 2026-12-08). A source package is linked with the SDK on both, the way the
    Store itself is installed."""
    stand_in = not os.path.isfile(os.path.join(SDK, 'index.js'))
    if stand_in:
        os.makedirs(SDK, exist_ok=True)
        open(os.path.join(SDK, 'index.js'), 'w').write("throw new Error('stand-in: the head unit provides oap-sdk');\n")
        json.dump({'name': 'oap-sdk', 'version': '0.0.0'}, open(os.path.join(SDK, 'package.json'), 'w'))
    try:
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'build.py'), app['id']], check=True, cwd=ROOT)
    finally:
        if stand_in:
            for n in ('index.js', 'package.json'):
                os.remove(os.path.join(SDK, n))
    name = '%s@%s.tgz' % (app['id'], app['version'])
    dst = os.path.join(out, name)
    work = tempfile.mkdtemp(prefix='garage-src-')
    try:
        source_package(app, os.path.join(ROOT, 'dist', name), work)
        subprocess.run(['node', '-e', 'require(process.argv[1]).packSource(process.argv[2], process.argv[3])',
                        os.path.join(mgu_store, 'tools', 'oap_link.js'), work, dst], check=True)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return dst


def source_package(app, built, work):
    """The built package as the source folder the head unit links: mgu-app.json, link_entry.js and package/."""
    tree = os.path.join(work, 'package')
    with tarfile.open(built, 'r:gz') as t:
        for m in t.getmembers():
            if not m.isfile() or m.name.startswith('package/node_modules/'):
                continue
            rel = m.name.split('/')
            if rel[0] != 'package' or '..' in rel:
                sys.exit('%s: unexpected path %s' % (app['id'], m.name))
            p = os.path.join(work, *rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'wb') as fh:
                fh.write(t.extractfile(m).read())
    js = os.path.join(tree, 'javascript')
    if os.path.exists(os.path.join(js, 'garage_app.js')):
        sys.exit('%s: has a garage_app.js of its own' % app['id'])
    os.rename(os.path.join(js, 'app.js'), os.path.join(js, 'garage_app.js'))   # javascript/app.js is what the unit links
    shim = os.path.join(tree, 'node_modules', 'oap-sdk')
    os.makedirs(shim)
    write(os.path.join(shim, 'index.js'), SDK_SHIM)
    write(os.path.join(shim, 'package.json'), json.dumps({'name': 'oap-sdk', 'version': '0.0.0', 'main': 'index.js'}, indent=2) + '\n')
    f = os.path.join(tree, 'package.json')
    pkg = json.load(open(f, encoding='utf-8'))
    pkg['mguLocalOnly'] = True
    pkg['mguHmi'] = hmi(app)
    # app.json "internet": true: the app gets the internet through the Store's mgu-uplink (Health's fault words, D68)
    if app.get('internet') is True:
        pkg['mguInternet'] = True
    pkg['files'] = sorted(os.listdir(tree))
    write(f, json.dumps(pkg, indent=2, ensure_ascii=False) + '\n')
    write(os.path.join(work, 'link_entry.js'), LINK_ENTRY)
    write(os.path.join(work, 'mgu-app.json'), json.dumps({
        'schema': 1, 'id': app['id'], 'version': app['version'], 'tree': 'package', 'modules': ['link_entry.js'],
        'sdk': SDK_NAMES, 'mguHmi': hmi(app), 'internet': app.get('internet') is True}, indent=2) + '\n')


def write(path, text):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(text)


def build_renderer(mgu_store, out):
    # the rendered car goes with the renderer, one copy for every app; it lives in renderer/prebuilt itself, because
    # the Store's repo source installs that folder as it is in git (owner 2026-12-03 22:07: "file garage_car.bin is
    # missing" while it was gitignored there)
    for n in ('garage_car.bin', 'garage_drift.bin'):
        if not os.path.isfile(os.path.join(ROOT, 'renderer', 'prebuilt', n)):
            sys.exit('renderer/prebuilt/%s missing: the renderer carries the car for every app' % n)
    r = subprocess.run(['node', os.path.join(mgu_store, 'deploy', 'hu'), 'artifact', os.path.join(ROOT, 'renderer', 'prebuilt'),
                        '--out', out], check=True, capture_output=True, text=True, cwd=mgu_store)
    comp = json.load(open(os.path.join(ROOT, 'renderer', 'prebuilt', 'component.json'), encoding='utf-8'))
    path = os.path.join(out, '%s@%s.tgz' % (comp['id'], comp['version']))
    if not os.path.isfile(path):
        sys.exit('renderer artifact missing: %s\n%s' % (path, r.stderr))
    return comp, path


def entry(path, extra):
    name = os.path.basename(path)
    e = {'artifact': {'name': name, 'size': os.path.getsize(path), 'sha256': sha256(path), 'url': BASE_URL + name}}
    e.update(extra)
    return e


def build(mgu_store, out):
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    components = []
    comp, rpath = build_renderer(mgu_store, out)
    r = {'id': comp['id'], 'kind': 'tool', 'version': comp['version'], 'title': comp['title'],
         'description': comp['description'], 'author': 'Danijel Markov (Paget96)', 'mguHmi': comp['mguHmi'],
         'uninstallable': bool(comp.get('uninstallable')), 'requires': comp.get('requires', {})}
    if comp.get('mguProvides'):
        r['mguProvides'] = comp['mguProvides']
    components.append(dict(entry(rpath, {}), **r))
    for app in apps():
        path = build_app(app, out, mgu_store)
        icon_src = os.path.join(ROOT, 'apps', app['id'], 'icon.png')
        icon = '%s.png' % app['id']
        shutil.copy(icon_src, os.path.join(out, icon))
        if os.path.getsize(icon_src) > 128 * 1024:
            sys.exit('%s: icon over 128 KiB' % app['id'])
        e = {'id': app['id'], 'kind': 'app', 'version': app['version'], 'title': app['title'],
             'description': app.get('description', ''), 'author': app.get('author', 'Danijel Markov (Paget96)'),
             'icon': icon, 'iconSha256': sha256(os.path.join(out, icon)), 'uninstallable': True, 'build': 'unit',
             'mguHmi': hmi(app), 'requires': app.get('requires', {})}
        components.append(dict(entry(path, {}), **e))
    # every app linked and started the way the head unit does it, before anything is published
    subprocess.run(['node', os.path.join(ROOT, 'tools', 'check_package.js'), mgu_store]
                   + [os.path.join(out, '%s@%s.tgz' % (a['id'], a['version'])) for a in apps()], check=True)
    for c in components:  # artifact last, so the catalog reads id, kind, version first
        c['artifact'] = c.pop('artifact')
    catalog = {'schema': 2, 'components': components}
    off = offers(out)
    if off:
        catalog['offers'] = off
    with open(os.path.join(out, 'catalog.json'), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(catalog, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    return catalog


def gh(*args, **kw):
    return subprocess.run(['gh', 'api'] + list(args), check=True, capture_output=True, text=True, **kw).stdout


def publish(out):
    try:
        rel = json.loads(gh('repos/%s/releases/tags/%s' % (REPO, TAG)))
    except subprocess.CalledProcessError:
        rel = json.loads(gh('repos/%s/releases' % REPO, '-X', 'POST', '-f', 'tag_name=' + TAG, '-f', 'target_commitish=main',
                            '-f', 'name=MGU Store catalog', '-f', 'make_latest=false',
                            '-f', 'body=The MGU Store reads Paget96 Garage from this release: catalog.json lists every app '
                                  'and the renderer with its size and sha256. Rebuilt by tools/publish_catalog.py.'))
    # A car that read the catalog a minute ago downloads the versions it names: the packages go up first, the catalog
    # last, and the previous version of every package stays, so a publish never fails an update in flight (owner
    # 2026-12-03 21:59: every update "Failed" after four publishes in a row deleted what the car's catalog named).
    have = {a['name']: a for a in rel.get('assets', [])}
    upload = rel['upload_url'].split('{')[0]
    names = sorted(n for n in os.listdir(out) if n != 'catalog.json') + ['catalog.json']
    for name in names:
        if name in have:
            gh('repos/%s/releases/assets/%d' % (REPO, have[name]['id']), '-X', 'DELETE')
        ctype = 'application/json' if name.endswith('.json') else 'image/png' if name.endswith('.png') else 'application/gzip'
        gh(upload + '?name=' + name, '-X', 'POST', '-H', 'Content-Type: ' + ctype, '--input', os.path.join(out, name))
        print('uploaded', name)
    # older packages: each component keeps the one just published and the one before it
    def vkey(n):
        v = n.split('@', 1)[1][:-len('.tgz')]
        return tuple(int(x) if x.isdigit() else 0 for x in v.split('.'))
    pkgs = {}
    for n in list(have) + names:
        if n.endswith('.tgz') and '@' in n:
            pkgs.setdefault(n.split('@', 1)[0], set()).add(n)
    for comp, ns in pkgs.items():
        for n in sorted(ns, key=vkey, reverse=True)[2:]:
            if n in have:
                gh('repos/%s/releases/assets/%d' % (REPO, have[n]['id']), '-X', 'DELETE')
                print('removed', n)
    print('release:', rel['html_url'])


# What a car sees of a component; the packages themselves are rebuilt with new timestamps each time, so their sha256
# never matches the live one and cannot tell whether anything changed.
SEEN = ('kind', 'version', 'title', 'description', 'author', 'mguHmi', 'requires', 'uninstallable', 'mguProvides', 'status', 'build')


def summary(cat):
    rows = {}
    for kind in ('components', 'offers'):
        for c in cat.get(kind, []):
            rows[(kind, c['id'])] = {k: c.get(k) for k in SEEN}
    return rows


def live():
    """The catalog cars read now, or None when there is none yet."""
    try:
        rel = json.loads(gh('repos/%s/releases/tags/%s' % (REPO, TAG)))
    except subprocess.CalledProcessError:
        return None
    for a in rel.get('assets', []):
        if a['name'] == 'catalog.json':
            return json.loads(gh(a['url'], '-H', 'Accept: application/octet-stream'))
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mgu-store', required=True, help='a checkout of robertnisipeanu/mgu-store (for deploy/hu artifact)')
    ap.add_argument('--out', default=os.path.join(ROOT, 'dist', 'catalog'))
    ap.add_argument('--publish', action='store_true')
    ap.add_argument('--if-changed', action='store_true',
                    help='with --publish: publish only when a version, head unit, text or requirement differs from the live '
                         'catalog (the release workflow runs it on every push to main)')
    a = ap.parse_args()
    cat = build(os.path.abspath(a.mgu_store), os.path.abspath(a.out))
    for c in cat['components']:
        print('%-12s %-8s %8d %s' % (c['id'], c['version'], c['artifact']['size'], c['artifact']['sha256'][:16]))
    for o in cat.get('offers', []):
        print('%-12s offer    %s' % (o['id'], o['status']))
    if a.publish and a.if_changed:
        now = live()
        if now is not None and summary(now) == summary(cat):
            print('the live catalog already lists these versions: nothing published')
            return
    if a.publish:
        publish(os.path.abspath(a.out))


if __name__ == '__main__':
    main()

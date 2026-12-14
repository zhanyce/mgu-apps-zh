#!/usr/bin/env python3
"""The MGU Store's build step for this repo (mgu-repo.json "build"), run on the head unit:

    python3 tools/store_build.py <app id>

For Blitzer it first looks for the car's own position. Which SOME/IP field carries it is not documented and may
differ between firmware versions, so the unit's interface catalog (/etc/oap/someip/someip-interfaces.json) is
searched for fields and events whose data type holds a latitude and a longitude; the likeliest few go into the app's
app.json: "signals" (each "_optional", read-only) and config.position (where in the value the pair sits). Blitzer
watches them all and uses the one that keeps sending fresh positions (apps/blitzer/position.js). Off the car (no
catalog) nothing is added. Then, for every app, the App Kit's build (kit/tools/build.py) as always.

    python3 tools/store_build.py --scan [catalog.json]   # only print what the search finds, best first
"""
import json, os, re, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
CATALOG = os.environ.get('MGU_SOMEIP_CATALOG', '/etc/oap/someip/someip-interfaces.json')
POSITION_APPS = {'blitzer'}
KEEP = 6

# member names: a latitude / a longitude, not "lateral", "relative", "longitudinal" ...
LAT = re.compile(r'^(lat|latitude|wgs84lat\w*|latitude\w*|\w*latitude)$', re.I)
LON = re.compile(r'^(lon|lng|long|longitude|wgs84lon\w*|longitude\w*|\w*longitude)$', re.I)
# words that say "where the car is" and words that say "some other place"
CAR = re.compile(r'position|location|gnss|gps|wgs84|ccp|current|vehicle|ownpos|carpos|matched|geo(?!fence)', re.I)
OTHER = re.compile(r'dest|poi|route|guid|waypoint|stopover|address|search|favou?r|home|work|histor|last|previous|'
                   r'tile|traffic|weather|charg|parking|contact|photo|picture|camera|hazard|incident|warn|share|'
                   r'target|import|export|request|calendar|message|sms|geofence|map(?!match)', re.I)


def members(types, ref, path, depth, out, seen):
    """Every (path, member name) reachable from the data type ref."""
    d = types.get(ref) if isinstance(ref, str) else None
    if not isinstance(d, dict) or depth > 6 or (ref, path) in seen:
        return
    seen.add((ref, path))
    t = d.get('type')
    if t in ('struct', 'union'):
        mem, dd, n = [], d, 0
        while isinstance(dd, dict) and n < 8:
            mem = list(dd.get('members') or []) + mem
            dd = types.get(dd.get('extends')) if dd.get('extends') else None
            n += 1
        for m in mem:
            if isinstance(m, dict) and m.get('name'):
                out.append((path, m['name']))
                members(types, m.get('dataRef'), (path + '.' if path else '') + m['name'], depth + 1, out, seen)
    elif t == 'typedef':
        members(types, d.get('dataRef') or d.get('baseType'), path, depth, out, seen)
    elif t == 'array':
        members(types, d.get('elementDataRef'), path + '[]', depth + 1, out, seen)


def value_refs(entry):
    """(path prefix, data ref) of a field's value or an event's arguments."""
    if isinstance(entry.get('dataRef'), str):
        return [('', entry['dataRef'])]
    found = []
    for key in ('arguments', 'args', 'outArgs', 'parameters'):
        for a in entry.get(key) or []:
            if isinstance(a, dict) and isinstance(a.get('dataRef'), str):
                found.append((a.get('name') or '', a['dataRef']))
    return found


def named(part):
    if isinstance(part, dict):
        return [(k, v) for k, v in part.items() if isinstance(v, dict)]
    if isinstance(part, list):
        return [(e['name'], e) for e in part if isinstance(e, dict) and e.get('name')]
    return []


def present(x):
    return isinstance(x, dict) and x.get('id', 1) not in (0, None)


def scan(db):
    """The fields and events that carry a latitude and a longitude, best first."""
    types = db.get('datatypes') or {}
    ids = db.get('instanceIDs') or {}
    found = []
    for iface, d in (db.get('interfaces') or {}).items():
        if not isinstance(d, dict):
            continue
        insts = [k for k, v in (ids.get(iface) or {}).items() if v is not None] if isinstance(ids.get(iface), dict) else []
        if not insts:
            continue
        inst = next((n for n in ('1', 'Main_Instance', 'Inst1') if n in insts), insts[0])
        for kind, part in (('field', 'fields'), ('event', 'events'), ('event', 'broadcasts')):
            for name, e in named(d.get(part)):
                mode = ''
                if kind == 'field':
                    mode = ('r' if present(e.get('getter')) else '') + ('s' if present(e.get('notifier')) else '')
                    if not mode:
                        continue
                lv = []
                for prefix, ref in value_refs(e):
                    members(types, ref, prefix, 0, lv, set())
                at = {}
                for p, m in lv:
                    s = at.setdefault(p, [None, None])
                    if s[0] is None and LAT.match(m):
                        s[0] = m
                    if s[1] is None and LON.match(m):
                        s[1] = m
                pairs = [(p, s) for p, s in at.items() if s[0] and s[1]]
                if not pairs:
                    continue
                pairs.sort(key=lambda x: (OTHER.search(x[0]) is not None, '[]' in x[0], len(x[0])))
                p, (la, lo) = pairs[0]
                text = ' '.join((iface.split('.')[-1], name, p))
                score = 0
                score += 30 if CAR.search(text) else 0
                score += 20 if re.search(r'current|ccp|ownpos|carpos|vehicleposition|matched', text, re.I) else 0
                score += 10 if re.search(r'navi|position|gnss|location', iface, re.I) else 0
                score -= 100 if OTHER.search(name) or OTHER.search(p) else 0
                score -= 60 if '[]' in p else 0
                score += 15 if 's' in mode or kind == 'event' else 0
                score -= 2 * p.count('.')
                join = lambda m: (p + '.' if p else '') + m
                found.append({'score': score, 'iface': iface, 'inst': inst, 'name': name, 'event': kind == 'event',
                              'mode': mode, 'lat': join(la), 'lon': join(lo)})
    found.sort(key=lambda c: -c['score'])
    return found


def add_position(app_id):
    if not os.path.isfile(CATALOG):
        print('position: no catalog at %s, built without the car\'s position sources' % CATALOG)
        return
    with open(CATALOG, encoding='utf-8') as f:
        db = json.load(f)
    found = [c for c in scan(db) if c['score'] > -40][:KEEP]
    spec_path = os.path.join(ROOT, 'apps', app_id, 'app.json')
    with open(spec_path, encoding='utf-8') as f:
        spec = json.load(f)
    signals = spec.setdefault('signals', {})
    sources = []
    for c in found:
        s = signals.get(c['iface'])
        if s is None:
            s = signals[c['iface']] = {'_optional': 'the car\'s position (one of the candidates)', '_instances': c['inst']}
        elif not isinstance(s, dict) or s.get('_instances', '1') != c['inst']:
            continue
        if c['event']:
            s.setdefault('_broadcasts', [])
            if c['name'] not in s['_broadcasts']:
                s['_broadcasts'].append(c['name'])
        else:
            s[c['name']] = c['mode']
        sources.append({'iface': c['iface'], 'inst': c['inst'], 'name': c['name'], 'event': c['event'],
                        'poll': not c['event'] and 's' not in c['mode'], 'lat': c['lat'], 'lon': c['lon']})
        print('position: %4d  %s.%s [%s] at %s / %s' % (c['score'], c['iface'], c['name'], c['mode'] or 'event', c['lat'], c['lon']))
    spec.setdefault('config', {})['position'] = sources
    with open(spec_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(spec, f, ensure_ascii=False, indent=2)
    print('position: %d sources for %s' % (len(sources), app_id))


def main(argv):
    if argv and argv[0] == '--scan':
        global CATALOG
        if len(argv) > 1:
            CATALOG = argv[1]
        with open(CATALOG, encoding='utf-8') as f:
            found = scan(json.load(f))
        for c in found[:40]:
            print('%4d  %s.%s [%s] inst %s at %s / %s' % (c['score'], c['iface'], c['name'], c['mode'] or 'event', c['inst'], c['lat'], c['lon']))
        print('%d found' % len(found))
        return 0
    app_id = argv[0] if argv else ''
    if app_id in POSITION_APPS:
        try:
            add_position(app_id)
        except Exception as e:  # the app still builds, without the car's position
            print('position: search failed: %r' % (e,))
    sys.stdout.flush()
    return subprocess.call([sys.executable, os.path.join(ROOT, 'kit', 'tools', 'build.py')] + argv)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

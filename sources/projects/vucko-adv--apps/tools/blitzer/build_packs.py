#!/usr/bin/env python3
"""Blitzer: builds the camera packs the app ships, apps/blitzer/packs/<cc>.json, from OpenStreetMap and our own list.

    python tools/blitzer/build_packs.py               # every country in COUNTRIES
    python tools/blitzer/build_packs.py rs hr         # some

Sources
    OpenStreetMap (Overpass): nodes highway=speed_camera, and the relations type=enforcement with
        enforcement=maxspeed / average_speed / traffic_signals (their device, from and to nodes).
        (c) OpenStreetMap contributors, ODbL 1.0: the packs are under the ODbL too, and the app says so.
    data/blitzer/<cc>_extra.json: what we add by hand (cameras and average-speed sections OSM lacks), see its README.

A pack:
    { "cc": "rs", "name": "Srbija", "built": "2026-12-03", "source": "...",
      "cams": [[lat, lon, limit|null, dir|null, kind, axis|null, road|null], ...],      kind: "fixed", "red" (red light), "mobile",
                                                                       (0.8.0) "bump" (a speed bump), "school" (a school zone)
      "sections": [[lat1, lon1, lat2, lon2, limit|null], ...] }   average speed: from (lat1, lon1) to (lat2, lon2)
    dir: the heading in degrees (0 north, clockwise) of the traffic the camera checks, null when not known.
    axis: (0.6.2) the camera's road, 0-179 degrees either way along it, null when not known (add_axes).
    road: (0.8.0) the camera's road itself, ROAD_LINE_M each way along it from the camera (through the next ways where
        the road goes on), as [lat1, lon1, lat2, lon2, ...]; null when not known (add_roads). The app warns only while the
        car is on it, so a camera on a street beside the car's is not warned about.
A failed query keeps the pack that is there. Python 3, no packages.
"""
import datetime, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'apps', 'blitzer', 'packs')
EXTRA = os.path.join(ROOT, 'data', 'blitzer')
SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
           'https://overpass.private.coffee/api/interpreter']
AGENT = 'blitzer-packs/0.1 (BMW iDrive app; OpenStreetMap camera packs)'
# Serbia, its neighbours and the roads to the coast and to the west
COUNTRIES = {
    'rs': 'Srbija', 'ba': 'Bosna i Hercegovina', 'me': 'Crna Gora', 'mk': 'Severna Makedonija', 'xk': 'Kosovo',
    'hr': 'Hrvatska', 'si': 'Slovenija', 'hu': 'Mađarska', 'ro': 'Rumunija', 'bg': 'Bugarska', 'gr': 'Grčka',
    'al': 'Albanija', 'at': 'Austrija',
}
ROUND = 5          # 5 decimals: about 1 m
# (Blitzer 0.5.1) where warnings of speed cameras are not allowed: the index marks them "legal": "banned" and the app
# stays quiet there unless the setting "banned" (warn there too, at your own risk) is on. North Macedonia: such
# services are not permitted (TomTom offers none there)
BANNED = {'mk'}


def query(cc):
    area = 'area["ISO3166-1"="%s"][admin_level=2]->.a;' % cc.upper()
    if cc == 'xk':
        area = 'area["ISO3166-1"="XK"]->.a;'
    return ('[out:json][timeout:300];' + area +
            '(node["highway"="speed_camera"](area.a);'
            'relation["type"="enforcement"]["enforcement"~"^(maxspeed|average_speed|traffic_signals)$"](area.a);'
            # (0.8.0) speed bumps and school zones (the app warns about them only when asked, 300 m ahead)
            'node["traffic_calming"~"^(bump|hump|table|cushion)$"](area.a);node["hazard"~"^(school_zone|children)$"](area.a););'
            'out body;>;out body qt;')


def fetch(cc, q=None):
    body = urllib.parse.urlencode({'data': q or query(cc)}).encode()
    last = None
    for attempt in range(6):
        url = SERVERS[attempt % len(SERVERS)]
        try:
            req = urllib.request.Request(url, data=body, headers={'User-Agent': AGENT})
            with urllib.request.urlopen(req, timeout=330) as r:
                raw = r.read()
            if not raw.startswith(b'{'):
                raise ValueError('not JSON (%s)' % raw[:60])
            return json.loads(raw)
        except Exception as e:      # busy, rate limited, timed out: the next server, a little later
            last = e
            print('  %s: %s, trying again' % (url.split('/')[2], e), flush=True)
            time.sleep(10 + 10 * attempt)
    raise RuntimeError('every Overpass server failed: %s' % last)


def num_kmh(v):
    """maxspeed tag -> km/h (an int), or None: '50', '50 km/h', '30 mph'; 'signals', 'none' and the like -> None."""
    if not v:
        return None
    m = re.match(r'^\s*(\d+(?:\.\d+)?)\s*(km/h|kmh|mph)?\s*$', v.split(';')[0])
    if not m:
        return None
    x = float(m.group(1)) * (1.609344 if m.group(2) == 'mph' else 1)
    return int(round(x)) if 5 <= x <= 200 else None


def heading(tags):
    """The direction tag as degrees: '90', 'E'; 'forward'/'backward' stay words until add_axes finds the way; else None."""
    v = (tags.get('direction') or tags.get('camera:direction') or '').strip()
    if v.lower() in ('forward', 'backward'):
        return v.lower()
    names = {'N': 0, 'NNE': 22, 'NE': 45, 'ENE': 67, 'E': 90, 'ESE': 112, 'SE': 135, 'SSE': 157, 'S': 180,
             'SSW': 202, 'SW': 225, 'WSW': 247, 'W': 270, 'WNW': 292, 'NW': 315, 'NNW': 337}
    if v.upper() in names:
        return names[v.upper()]
    try:
        return int(round(float(v))) % 360
    except ValueError:
        return None


def build(cc, data):
    nodes = {e['id']: e for e in data['elements'] if e['type'] == 'node'}
    rels = [e for e in data['elements'] if e['type'] == 'relation']
    cams, seen, sections = [], set(), []

    def cam(n, limit, kind):
        if n['id'] in seen or 'lat' not in n:
            return
        seen.add(n['id'])
        t = n.get('tags', {})
        lim = limit if limit is not None else num_kmh(t.get('maxspeed'))
        cams.append([round(n['lat'], ROUND), round(n['lon'], ROUND), lim, heading(t), kind])

    for r in rels:
        t = r.get('tags', {})
        kind = {'traffic_signals': 'red'}.get(t.get('enforcement'), 'fixed')
        limit = num_kmh(t.get('maxspeed'))
        role = {}
        for m in r.get('members', []):
            if m['type'] == 'node' and m['ref'] in nodes:
                role.setdefault(m['role'], []).append(nodes[m['ref']])
        if t.get('enforcement') == 'average_speed' and role.get('from') and role.get('to'):
            a, b = role['from'][0], role['to'][0]
            if 'lat' in a and 'lat' in b:
                sections.append([round(a['lat'], ROUND), round(a['lon'], ROUND), round(b['lat'], ROUND), round(b['lon'], ROUND), limit])
            continue
        for n in role.get('device', []):
            cam(n, limit, kind)
    for n in nodes.values():
        t = n.get('tags', {})
        if t.get('highway') == 'speed_camera':
            cam(n, None, 'mobile' if t.get('speed_camera') == 'mobile' else 'fixed')
        elif t.get('traffic_calming') in ('bump', 'hump', 'table', 'cushion'):
            cam(n, None, 'bump')
        elif t.get('hazard') in ('school_zone', 'children'):
            cam(n, None, 'school')
    return cams, sections


ROADS = {'rs'}     # countries whose motorways go in as junction-to-junction sections (Serbia measures them so)
SIMPLIFY_M = 8     # a carriageway's points: the ones within this of the line through their neighbours are left out


def roads_query(cc):
    return ('[out:json][timeout:300];area["ISO3166-1"="%s"][admin_level=2]->.a;'
            'way["highway"="motorway"]["ref"~"^[AА] ?[0-9]"](area.a)->.m;(.m;node(w.m)["highway"="motorway_junction"];);out body geom;' % cc.upper())


def _dist(a, b):
    import math
    R, ra = 6371008.8, math.pi / 180
    dla, dlo = (b[0] - a[0]) * ra, (b[1] - a[1]) * ra
    h = math.sin(dla / 2) ** 2 + math.cos(a[0] * ra) * math.cos(b[0] * ra) * math.sin(dlo / 2) ** 2
    return 2 * R * math.asin(min(1, math.sqrt(h)))


def _off(p, a, b):
    """metres from p to the segment a-b (flat, fine at these lengths)"""
    import math
    kx, ky = math.cos(a[0] * math.pi / 180) * 111320, 110540
    bx, by, px, py = (b[1] - a[1]) * kx, (b[0] - a[0]) * ky, (p[1] - a[1]) * kx, (p[0] - a[0]) * ky
    L2 = bx * bx + by * by
    t = max(0, min(1, (px * bx + py * by) / L2)) if L2 else 0
    return math.hypot(px - bx * t, py - by * t)


CYR = dict(zip('АБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШабвгдђежзијклљмнњопрстћуфхцчџш',
               ['A','B','V','G','D','Đ','E','Ž','Z','I','J','K','L','Lj','M','N','Nj','O','P','R','S','T','Ć','U','F','H','C','Č','Dž','Š',
                'a','b','v','g','d','đ','e','ž','z','i','j','k','l','lj','m','n','nj','o','p','r','s','t','ć','u','f','h','c','č','dž','š']))


def latin(s):
    return ''.join(CYR.get(ch, ch) for ch in s or '')


def junction_name(tg):
    """a junction's name in Latin letters: name:sr-Latn, else name written over"""
    return (tg.get('name:sr-Latn') or latin(tg.get('name', ''))).strip()


def build_roads(data):
    """Motorway carriageways, each one way, joined way to way by ref; junctions named; simplified.
    -> [{ ref, pts, km, j: [[point index, name]], lim: [[point index, km/h]] }]"""
    ways = [e for e in data['elements'] if e['type'] == 'way']
    junc = {e['id']: e.get('tags', {}) for e in data['elements'] if e['type'] == 'node' and e.get('tags', {}).get('highway') == 'motorway_junction'}
    # a ref in Cyrillic too (the A2 from Ljig to Preljina is "А2")
    norm = lambda r: re.sub(r'\s+', '', (r or '').split(';')[0]).upper().replace('А', 'A')
    segs = []
    for w in ways:
        t = w.get('tags', {})
        ids, geom = list(w['nodes']), [(g['lat'], g['lon']) for g in w.get('geometry', [])]
        if len(ids) != len(geom) or len(ids) < 2:
            continue
        if t.get('oneway') == '-1':
            ids.reverse(); geom.reverse()
        segs.append({'ref': norm(t.get('ref')), 'ids': ids, 'geom': geom, 'lim': num_kmh(t.get('maxspeed'))})
    starts = {}
    for i, s in enumerate(segs):
        starts.setdefault((s['ref'], s['ids'][0]), []).append(i)
    ends = {(s['ref'], s['ids'][-1]) for s in segs}
    used, roads = set(), []
    heads = [i for i, s in enumerate(segs) if (s['ref'], s['ids'][0]) not in ends] + list(range(len(segs)))
    for h in heads:
        if h in used:
            continue
        chain, i = [], h
        while i is not None and i not in used:
            used.add(i); chain.append(segs[i])
            nxt = [k for k in starts.get((segs[i]['ref'], segs[i]['ids'][-1]), []) if k not in used]
            i = nxt[0] if nxt else None
        ids, pts, lims = [], [], []
        for s in chain:
            k0 = 1 if ids else 0
            ids += s['ids'][k0:]; pts += s['geom'][k0:]; lims += [s['lim']] * (len(s['ids']) - k0)
        if len(pts) < 2:
            continue
        # simplified, keeping the ends, the junctions and where the limit changes
        keep = [0] + [k for k in range(1, len(pts) - 1) if ids[k] in junc or lims[k] != lims[k - 1]] + [len(pts) - 1]
        keep = sorted(set(keep))
        out = []
        for a, b in zip(keep, keep[1:]):
            out.append(a)
            stack = [(a, b)]
            mids = []
            while stack:
                x, y = stack.pop()
                if y - x < 2:
                    continue
                k, d = max(((k, _off(pts[k], pts[x], pts[y])) for k in range(x + 1, y)), key=lambda z: z[1])
                if d > SIMPLIFY_M:
                    mids.append(k); stack += [(x, k), (k, y)]
            out += sorted(mids)
        out.append(len(pts) - 1)
        km, acc = [0], 0.0
        for a, b in zip(out, out[1:]):
            acc += sum(_dist(pts[k], pts[k + 1]) for k in range(a, b)); km.append(int(round(acc)))
        j, lim = [], []
        for n, k in enumerate(out):
            # a junction with a name is a section's end; the nameless ones (rest areas, mostly) are not
            nm = junction_name(junc[ids[k]]) if ids[k] in junc else ''
            if nm and 0 < n < len(out) - 1:
                j.append([n, nm])
            if lims[min(k, len(lims) - 1)] is not None and (not lim or lim[-1][1] != lims[k]):
                lim.append([n, lims[k]])
        if km[-1] < 2000:
            continue      # a stub: a slip road piece or a bit across a border
        roads.append({'ref': chain[0]['ref'], 'pts': [[round(pts[k][0], ROUND), round(pts[k][1], ROUND)] for k in out],
                      'km': km, 'j': j, 'lim': lim})
    return roads


MAJOR_KINDS = '^(motorway|trunk|primary|secondary|tertiary)(_link)?$'   # (0.8.0) followed ROAD_LINE_M round each camera
ROAD_KINDS = '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|service)(_link)?$'
AXIS_NEAR_M = 20     # a camera's road: a highway way within this
AXIS_AGREE_DEG = 30  # several roads that close (a junction): an axis only when they all run within this of each other


def ways_query(cc):
    """(Blitzer 0.6.2) the roads round every camera, for its road's axis; (0.8.0) and every road joining them, so a
    camera's road can be followed on past the end of its own way (add_roads), and the main roads within ROAD_LINE_M
    (a minor road is followed one way on only: all of them that far round every camera is too much for Overpass)"""
    area = 'area["ISO3166-1"="%s"][admin_level=2]->.a;' % cc.upper() if cc != 'xk' else 'area["ISO3166-1"="XK"]->.a;'
    return ('[out:json][timeout:600];' + area +
            'relation["type"="enforcement"]["enforcement"~"^(maxspeed|traffic_signals)$"](area.a)->.r;'
            '(node["highway"="speed_camera"](area.a);node(r.r:"device");'
            'node["traffic_calming"~"^(bump|hump|table|cushion)$"](area.a);node["hazard"~"^(school_zone|children)$"](area.a);)->.c;'
            'way(around.c:%d)["highway"~"%s"]->.w;node(w.w)->.n;'
            '(.w;way(bn.n)["highway"~"%s"];way(around.c:%d)["highway"~"%s"];);out body geom;'
            % (AXIS_NEAR_M, ROAD_KINDS, ROAD_KINDS, ROAD_LINE_M, MAJOR_KINDS))


def _bearing(a, b):
    import math
    ra = math.pi / 180
    y = math.sin((b[1] - a[1]) * ra) * math.cos(b[0] * ra)
    x = math.cos(a[0] * ra) * math.sin(b[0] * ra) - math.sin(a[0] * ra) * math.cos(b[0] * ra) * math.cos((b[1] - a[1]) * ra)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def add_axes(cams, data):
    """(Blitzer 0.6.2, the user: a 50 camera on Bulevar oslobodjenja, 150 m beside the Belgrade motorway, warned on it)
    Each camera gets its road's axis, 0-179 degrees, as its 6th field (null: no road within AXIS_NEAR_M, or a junction
    of roads running different ways); the app skips a camera whose road crosses the car's way. A camera whose direction
    is 'forward'/'backward' gets it in degrees from its road too."""
    import math
    segs = []      # (a, b, bearing a->b, way id)
    for w in data.get('elements', []):
        g = [(p['lat'], p['lon']) for p in w.get('geometry', []) if p]
        for a, b in zip(g, g[1:]):
            if a != b:
                segs.append((a, b, _bearing(a, b), w['id']))
    # a coarse grid, 0.002 deg (about 200 m), so each camera looks only at the segments round it
    grid = {}
    for s in segs:
        for la in range(int(min(s[0][0], s[1][0]) / 0.002), int(max(s[0][0], s[1][0]) / 0.002) + 1):
            for lo in range(int(min(s[0][1], s[1][1]) / 0.002), int(max(s[0][1], s[1][1]) / 0.002) + 1):
                grid.setdefault((la, lo), []).append(s)
    n = 0
    for c in cams:
        p, cand = (c[0], c[1]), {}
        for dla in (-1, 0, 1):
            for dlo in (-1, 0, 1):
                for s in grid.get((int(c[0] / 0.002) + dla, int(c[1] / 0.002) + dlo), []):
                    d = _off(p, s[0], s[1])
                    if d <= AXIS_NEAR_M and (s[3] not in cand or d < cand[s[3]][0]):
                        cand[s[3]] = (d, s[2])
        axis = None
        if cand:
            best = min(v[0] for v in cand.values())
            near = [v[1] % 180 for v in cand.values() if v[0] <= best + 8]
            spread = max(min(abs(x - y), 180 - abs(x - y)) for x in near for y in near)
            if spread <= AXIS_AGREE_DEG:
                axis = int(round(near[0])) % 180
                n += 1
        c.append(axis)
        if c[3] in ('forward', 'backward'):
            back, c[3] = c[3] == 'backward', None
            if axis is not None and len(cand) == 1:
                c[3] = int(round(list(cand.values())[0][1] + (180 if back else 0))) % 360
    return n


ROAD_LINE_M = 1500     # (0.8.0) a camera's road: this far each way along it from the camera (the app warns 1.5 km ahead at most)
ROAD_TURN_DEG = 50     # the road goes on into the next way only if it turns less than this there
ROAD_SIMPLIFY_M = 4    # its points within this of the line through their neighbours are left out
# a camera beside a road and a service road (a car park, a petrol station): the service road counts as this much further
ROAD_PENALTY_M = {'service': 12, 'living_street': 6}


SPOT_LINE_M = 400      # a speed bump's or school zone's road: this far each way (the app warns 300 m ahead of them)


def _simplify(pts, tol):
    """Douglas-Peucker on (lat, lon) points, tol in metres"""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        best, bi = 0, -1
        for i in range(a + 1, b):
            d = _off(pts[i], pts[a], pts[b])
            if d > best:
                best, bi = d, i
        if bi >= 0 and best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [q for q, k in zip(pts, keep) if k]


def add_roads(cams, data):
    """(Blitzer 0.8.0, the user: a camera on a street beside the one driven must not warn) Each camera gets its road as
    a line, ROAD_LINE_M each way from the camera, as its 7th field (null: no road found). The road is the camera's
    nearest way (a service road counts ROAD_PENALTY_M further; a camera with a direction prefers a way running that
    way); at a way's end the line goes on into the joining way that turns least, if under ROAD_TURN_DEG, the one with
    the same name or ref first."""
    import math
    ways, at_node = {}, {}
    for w in data.get('elements', []):
        if w.get('type') != 'way' or not w.get('geometry') or not w.get('nodes'):
            continue
        g = [(p['lat'], p['lon']) if p else None for p in w['geometry']]
        if None in g or len(g) != len(w['nodes']) or len(g) < 2:
            continue
        t = w.get('tags', {})
        ways[w['id']] = {'nodes': w['nodes'], 'g': g, 'kind': (t.get('highway') or '').replace('_link', ''),
                         'name': t.get('name') or t.get('ref') or ''}
        for i, n in enumerate(w['nodes']):
            at_node.setdefault(n, []).append((w['id'], i))

    def turn(a, b):
        x = abs(a - b) % 360
        return min(x, 360 - x)

    def walk(wid, i, step, length, name):
        """points from way wid's point i on, step +1 or -1, up to length metres, then on into the next way"""
        out, w, seen = [], ways[wid], {wid}
        while length > 0:
            j = i + step
            if 0 <= j < len(w['g']):
                d = _dist(w['g'][i], w['g'][j])
                out.append(w['g'][j]); length -= d; i = j
                continue
            # the way's end: the joining way that goes on most straight
            n, last = w['nodes'][i], _bearing(w['g'][i - step], w['g'][i])
            best = None
            for (vid, k) in at_node.get(n, []):
                if vid in seen:
                    continue
                v = ways[vid]
                for st in (1, -1):
                    if 0 <= k + st < len(v['g']):
                        tt = turn(last, _bearing(v['g'][k], v['g'][k + st]))
                        score = tt - (15 if name and v['name'] == name else 0)
                        if tt < ROAD_TURN_DEG and (best is None or score < best[0]):
                            best = (score, vid, k, st)
            if not best:
                break
            _, wid, i, step = best
            w = ways[wid]; seen.add(wid)
        return out

    # the segments for finding a camera's way, on a coarse grid
    grid = {}
    for wid, w in ways.items():
        for i in range(len(w['g']) - 1):
            a, b = w['g'][i], w['g'][i + 1]
            for la in range(int(min(a[0], b[0]) / 0.002), int(max(a[0], b[0]) / 0.002) + 1):
                for lo in range(int(min(a[1], b[1]) / 0.002), int(max(a[1], b[1]) / 0.002) + 1):
                    grid.setdefault((la, lo), []).append((wid, i))
    n = 0
    for c in cams:
        p, best = (c[0], c[1]), None
        for dla in (-1, 0, 1):
            for dlo in (-1, 0, 1):
                for (wid, i) in grid.get((int(c[0] / 0.002) + dla, int(c[1] / 0.002) + dlo), []):
                    w = ways[wid]
                    d = _off(p, w['g'][i], w['g'][i + 1])
                    if d > AXIS_NEAR_M:
                        continue
                    score = d + ROAD_PENALTY_M.get(w['kind'], 0)
                    if isinstance(c[3], int):
                        b = _bearing(w['g'][i], w['g'][i + 1])
                        if min(turn(b, c[3]), turn(b + 180, c[3])) > 45:
                            score += 15
                    if best is None or score < best[0]:
                        best = (score, wid, i)
        road = None
        if best:
            _, wid, i = best
            w = ways[wid]
            far = SPOT_LINE_M if c[4] in ('bump', 'school') else ROAD_LINE_M
            back = walk(wid, i + 1, -1, far, w['name'])                  # from the segment's end back past its start
            fwd = walk(wid, i, 1, far, w['name'])                        # from its start on past its end
            line = list(reversed(back)) + fwd
            line = _simplify(line, ROAD_SIMPLIFY_M)
            if len(line) >= 2:
                road = [v for q in line for v in (round(q[0], ROUND), round(q[1], ROUND))]
                n += 1
        while len(c) < 6:
            c.append(None)
        c[6:] = [road]
    return n


def trim_spots(cams):
    """(0.8.0) cut a speed bump's or school zone's road line to SPOT_LINE_M each way from it (a pack built before)"""
    for c in cams:
        if len(c) < 7 or not c[6] or c[4] not in ('bump', 'school'):
            continue
        pts = [(c[6][i], c[6][i + 1]) for i in range(0, len(c[6]), 2)]
        k = min(range(len(pts) - 1), key=lambda i: _off((c[0], c[1]), pts[i], pts[i + 1]))
        keep, d = [pts[k], pts[k + 1]], 0
        for i in range(k, 0, -1):
            if d > SPOT_LINE_M: break
            d += _dist(pts[i], pts[i - 1]); keep.insert(0, pts[i - 1])
        d = 0
        for i in range(k + 1, len(pts) - 1):
            if d > SPOT_LINE_M: break
            d += _dist(pts[i], pts[i + 1]); keep.append(pts[i + 1])
        c[6] = [v for q in keep for v in q]


def add_extra(cc, cams, sections):
    """data/blitzer/<cc>_extra.json: { cams: [[lat, lon, limit, dir, kind, note]], sections: [[lat1, lon1, lat2, lon2, limit, note]],
    remove: [[lat, lon, note]] } (OSM cameras that are not there: dropped within about 30 m)"""
    f = os.path.join(EXTRA, cc + '_extra.json')
    if not os.path.exists(f):
        return 0, 0
    x = json.load(open(f, encoding='utf-8'))
    near = lambda a, b: abs(a[0] - b[0]) < 0.0003 and abs(a[1] - b[1]) < 0.0004      # about 30 m
    gone = [c for c in cams if any(near(c, r) for r in x.get('remove', []))]
    for c in gone:
        cams.remove(c)
    if gone:
        print('  %d cameras removed (%s_extra.json remove)' % (len(gone), cc), flush=True)
    nc = ns = 0
    for c in x.get('cams', []):
        if not any(near(c, o) for o in cams):
            cams.append([c[0], c[1], c[2], c[3], c[4] if len(c) > 4 else 'fixed']); nc += 1
    for s in x.get('sections', []):
        sections.append(s[:5]); ns += 1
    return nc, ns


def main():
    global OUT
    args = sys.argv[1:]
    if '--out' in args:     # the weekly GitHub build writes data/blitzer/packs (0.7.1), the cars' download
        i = args.index('--out'); OUT = os.path.abspath(args[i + 1]); del args[i:i + 2]
    want = [a.lower() for a in args] or list(COUNTRIES)
    os.makedirs(OUT, exist_ok=True)
    today = datetime.date.today().isoformat()
    for cc in want:
        print('%s %s ...' % (cc, COUNTRIES.get(cc, '')), flush=True)
        try:
            cams, sections = build(cc, fetch(cc))
        except Exception as e:
            print('  FAILED, the pack there stays: %s' % e, flush=True)
            continue
        nc, ns = add_extra(cc, cams, sections)
        old = os.path.join(OUT, cc + '.json')
        was = json.load(open(old, encoding='utf-8')) if os.path.exists(old) else {}
        # (0.7.0, the weekly build on GitHub) an Overpass answer cut short must not shrink a pack the cars download
        if len(was.get('cams', [])) > 20 and len(cams) < len(was['cams']) * 0.5:
            print('  only %d cameras, %d in the pack there: it stays' % (len(cams), len(was['cams'])), flush=True)
            continue
        try:
            ways = fetch(cc, ways_query(cc))
            print('  %d cameras with their road\'s axis' % add_axes(cams, ways), flush=True)
            print('  %d cameras with their road\'s line' % add_roads(cams, ways), flush=True)
        except Exception as e:
            if any(len(c) > 5 and c[5] is not None for c in was.get('cams', [])):
                print('  roads round the cameras FAILED; the pack there has axes, it stays: %s' % e, flush=True)
                continue
            print('  roads round the cameras FAILED, no axes: %s' % e, flush=True)
            for c in cams:
                c[5:] = [None, None]
                if c[3] in ('forward', 'backward'):
                    c[3] = None
        cams.sort(key=lambda c: (c[0], c[1])); sections.sort(key=lambda s: (s[0], s[1], s[2], s[3]))
        pack = {'cc': cc, 'name': COUNTRIES.get(cc, cc), 'built': today,
                'source': 'OpenStreetMap contributors, ODbL 1.0' + (' + Blitzer list' if nc or ns else ''),
                'cams': cams, 'sections': sections}
        if cc in ROADS:
            # the motorways, junction to junction (apps/blitzer/roads.js); a failed query keeps the pack's roads
            try:
                pack['roads'] = build_roads(fetch(cc, roads_query(cc)))
            except Exception as e:
                print('  motorways FAILED, the ones there stay: %s' % e, flush=True)
                pack['roads'] = was.get('roads', [])
            print('  %d motorway carriageways, %d junctions' % (len(pack['roads']), sum(len(r['j']) for r in pack['roads'])), flush=True)
        # nothing new: the pack keeps its date, so the cars do not download it again (0.7.0)
        same = lambda k: json.loads(json.dumps(pack.get(k, []))) == was.get(k, [])
        if was and same('cams') and same('sections') and same('roads'):
            print('  unchanged since %s' % was.get('built'), flush=True)
            continue
        with open(os.path.join(OUT, cc + '.json'), 'w', encoding='utf-8', newline='\n') as f:
            json.dump(pack, f, ensure_ascii=False, separators=(',', ':'))
        print('  %d cameras (%d with a limit, %d with a direction), %d average-speed sections; ours: +%d, +%d'
              % (len(cams), sum(1 for c in cams if c[2]), sum(1 for c in cams if c[3] is not None), len(sections), nc, ns), flush=True)
        time.sleep(5)
    # the index the app reads first: each pack's box, so only the packs around the car are loaded
    idx = []
    for f in sorted(os.listdir(OUT)):
        if f.endswith('.json') and f != 'index.json':
            p = json.load(open(os.path.join(OUT, f), encoding='utf-8'))
            pts = [(c[0], c[1]) for c in p['cams']] + [(s[0], s[1]) for s in p['sections']] + [(s[2], s[3]) for s in p['sections']]
            if not pts:
                continue
            # (0.8.0) "cams": the cameras only; the speed bumps and school zones as "spots"
            spots = sum(1 for c in p['cams'] if len(c) > 4 and c[4] in ('bump', 'school'))
            e = {'cc': p['cc'], 'name': p['name'], 'built': p['built'], 'cams': len(p['cams']) - spots, 'sections': len(p['sections']),
                 'box': [min(a for a, b in pts), min(b for a, b in pts), max(a for a, b in pts), max(b for a, b in pts)]}
            if spots:
                e['spots'] = spots
            if p['cc'] in BANNED:
                e['legal'] = 'banned'
            idx.append(e)
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    print('index: %d packs' % len(idx))


if __name__ == '__main__':
    main()

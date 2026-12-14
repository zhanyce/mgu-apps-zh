#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Streams the roads and settlements of an OpenStreetMap extract (.osm.pbf) as one JSON object per line, for
tools/speedpack.js. Nothing is kept in memory but the node locations pyosmium needs, so a whole country fits.

    pip install osmium
    python tools/osm_roads.py serbia-latest.osm.pbf | node tools/speedpack.js - out/rs.p96l --country RS

Lines: {"p": [lat, lon, radius_m]} for a settlement (written first: nodes come before ways in a .pbf),
       {"w": id, "t": {tags}, "c": [[lat, lon], ...]} for a drivable road.
No speed cameras: highway=speed_camera nodes and enforcement relations are never read.
"""
import json
import sys

import osmium

ROADS = {'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
         'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service'}
RADIUS = {'city': 3000, 'town': 1500, 'village': 600, 'suburb': 700, 'quarter': 400, 'neighbourhood': 300, 'hamlet': 250}
KEEP = ('highway', 'maxspeed', 'maxspeed:forward', 'maxspeed:backward', 'maxspeed:type', 'zone:maxspeed', 'source:maxspeed',
        'maxspeed:conditional', 'maxspeed:forward:conditional', 'maxspeed:backward:conditional', 'oneway', 'junction', 'tunnel', 'bridge', 'motorroad', 'area')


class Roads(osmium.SimpleHandler):
    def __init__(self, out):
        super().__init__()
        self.out = out
        self.ways = 0
        self.places = 0

    def node(self, n):
        r = RADIUS.get(n.tags.get('place'))
        if r:
            self.out.write(json.dumps({'p': [round(n.location.lat, 7), round(n.location.lon, 7), r]}) + '\n')
            self.places += 1

    def way(self, w):
        if w.tags.get('highway') not in ROADS or w.tags.get('area') == 'yes':
            return
        c = []
        for nd in w.nodes:
            if nd.location.valid():
                c.append([round(nd.location.lat, 7), round(nd.location.lon, 7)])
        if len(c) < 2:
            return
        t = {k: w.tags.get(k) for k in KEEP if w.tags.get(k) is not None}
        self.out.write(json.dumps({'w': w.id, 't': t, 'c': c}, separators=(',', ':')) + '\n')
        self.ways += 1


def main(argv):
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    out = sys.stdout
    h = Roads(out)
    # sparse_mem_array: the node index for a country or a big region, without a file on disk
    h.apply_file(argv[1], locations=True, idx='flex_mem')
    out.flush()
    print('%d roads, %d settlements' % (h.ways, h.places), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

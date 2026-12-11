#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * speedpack.js - builds the speed limit pack (lib/speedlimit.js) for one region on a PC, from an OpenStreetMap
 * extract in OSM XML. Make the extract small first, for example with osmium:
 *   osmium tags-filter serbia-latest.osm.pbf w/highway n/place -o roads.osm.pbf
 *   osmium cat roads.osm.pbf -o roads.osm
 *   node tools/speedpack.js roads.osm out/RS.p96l --country RS --urban 50 --rural 80 --motorway 130 --expressway 110
 * Map data (c) OpenStreetMap contributors, ODbL: the attribution goes into the pack and is shown with every limit.
 * No speed cameras are read or written (highway=speed_camera and enforcement relations are skipped).
 */
const fs = require('fs');
const S = require('../lib/speedlimit.js');

const ROADS = { motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1, primary: 2, primary_link: 2, secondary: 3, secondary_link: 3,
    tertiary: 4, tertiary_link: 4, unclassified: 5, residential: 6, living_street: 7, service: 8 };
const RADIUS = { city: 3000, town: 1500, village: 600, suburb: 700, quarter: 400, neighbourhood: 300, hamlet: 250 };
const PIECE_M = 500, SIMPLIFY_M = 1.5, CELL_DM = 4000;
// The country's limits where OSM has none, km/h. Only countries with a checked source; the options override them.
// RO: 50 in a settlement, 90 outside, 100 on a European road (trunk), 120 expressway, 130 motorway, 20 living street
// (I286, https://github.com/metil31/idrive7-speed-limit-romania).
// over the OSM wiki's table (wikiDefaults): RO (I286, the wiki has no trunk rule), ME (not in the wiki's table; the
// Montenegrin traffic safety law: 50 in towns, 80 outside, 100 on an expressway, 130 on a motorway)
const COUNTRIES = { RO: { urban: 50, rural: 90, trunk: 100, expressway: 120, motorway: 130, living: 20 },
    ME: { urban: 50, rural: 80, expressway: 100, motorway: 130 } };

/**
 * A country's usual limits from the OpenStreetMap wiki's "Default speed limits" table, as the JSON of the
 * osm-legal-default-speeds project (legal_default_speeds.json; the wiki's data, CC BY-SA 2.0, fetched at build time and
 * named in the pack, never kept in this repo). Returns { urban, rural, motorway, expressway, living } in km/h, or {}.
 */
function wikiDefaults(json, code) {
    const list = json && json.speedLimitsByCountryCode && json.speedLimitsByCountryCode[code];
    if (!list) return {};
    const types = json.roadTypesByName || {};
    // a road type's whole filter, the {names} it refers to written out (once each)
    const whole = (name, seen) => {
        const r = types[name];
        if (!r || seen[name]) return '';
        seen[name] = true;
        return [r.filter || '', r.fuzzyFilter || ''].join(' ').replace(/\{([^}]+)\}/g, (m, n) => ' ' + n + ' (' + whole(n, seen) + ') ');
    };
    const kindOf = (name) => {
        if (!name) return 'rural';                       // the unnamed row: the country's usual limit outside towns
        const f = name + ' ' + whole(name, {});
        if (/living street|living_street/.test(name)) return 'living';
        if (/pedestrian|footway|cycle|school|alley|zone/i.test(name)) return null;
        if (/^motorway$/.test(name) || /^\S+: /.test(name) && /highway~motorway/.test(f) && !/trunk/.test(f)) return 'motorway';
        if (/^motorroad$/.test(name) || /motorroad=yes/.test(f) && !/highway~motorway/.test(f)) return 'expressway';
        if (/^(urban|United Kingdom: restricted road)$/.test(name) || /^\S+: /.test(name) && /^\s*urban/.test(whole(name, {})) ) return 'urban';
        if (name === 'rural') return 'rural';
        return null;
    };
    const out = {}, kmh = (v) => { if (v === undefined || v === null) return null; const s = speed(v); return s.src === S.SRC.number ? s.kmh : 0; };
    list.forEach((r) => {
        const k = kindOf(r.name), v = kmh(r.tags && r.tags.maxspeed);
        if (!k || out[k]) return;
        if (v) out[k] = v;
        else if (k === 'motorway' && v === null) out[k] = 255;    // a motorway with no general limit (Germany)
    });
    return out;
}

/** A maxspeed tag to { kmh, src }: a number (mph too), 'none', a zone like 'RS:urban' (left to the default). */
function speed(v, zones) {
    if (!v) return { kmh: 0, src: S.SRC.none };
    v = String(v).trim();
    if (v === 'none') return { kmh: 255, src: S.SRC.number };
    if (v === 'signals' || v === 'variable') return { kmh: 0, src: S.SRC.variable };
    let m = /^(\d+)\s*mph$/.exec(v);
    if (m) return { kmh: Math.round(+m[1] * 1.609), src: S.SRC.number };
    m = /^(\d+)$/.exec(v);
    if (m && +m[1] > 0 && +m[1] < 255) return { kmh: +m[1], src: S.SRC.number };
    m = /^[A-Z]{2}:([a-z_]+)$/.exec(v);
    if (m && zones && zones[m[1]]) return { kmh: zones[m[1]], src: S.SRC.zone };
    return { kmh: 0, src: S.SRC.none };
}

/** Douglas-Peucker on [x, y] decimetres, tol in dm. */
function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Array(pts.length).fill(false);
    keep[0] = keep[pts.length - 1] = true;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
        const ab = stack.pop(), a = pts[ab[0]], b = pts[ab[1]];
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.sqrt(dx * dx + dy * dy) || 1;
        let far = -1, fd = 0;
        for (let i = ab[0] + 1; i < ab[1]; i++) {
            const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / L;
            if (d > fd) { fd = d; far = i; }
        }
        if (far >= 0 && fd > tol) { keep[far] = true; stack.push([ab[0], far], [far, ab[1]]); }
    }
    return pts.filter((p, i) => keep[i]);
}

/** Cut a line into pieces of at most maxDm; a longer straight segment gets a point where the cut falls. */
function cut(pts, maxDm) {
    const out = [];
    let cur = [pts[0]], len = 0, prev = pts[0];
    for (let i = 1; i < pts.length; i++) {
        let next = pts[i], d = Math.hypot(next[0] - prev[0], next[1] - prev[1]);
        while (len + d > maxDm) {
            const f = (maxDm - len) / d, q = [Math.round(prev[0] + (next[0] - prev[0]) * f), Math.round(prev[1] + (next[1] - prev[1]) * f)];
            cur.push(q); out.push(cur); cur = [q]; len = 0; prev = q;
            d = Math.hypot(next[0] - prev[0], next[1] - prev[1]);
        }
        cur.push(next); len += d; prev = next;
    }
    if (cur.length > 1) out.push(cur);
    return out;
}

/** Parses OSM XML text: { nodes: id -> [lat, lon], places: [{lat, lon, r}], ways: [{ id, refs, tags }] }. */
function parse(xml) {
    const nodes = {}, places = [], ways = [];
    const nodeRe = /<node\b([^>]*?)(\/>|>([\s\S]*?)<\/node>)/g, wayRe = /<way\b([^>]*)>([\s\S]*?)<\/way>/g;
    const attr = (s, k) => { const m = new RegExp('\\b' + k + '="([^"]*)"').exec(s); return m ? m[1] : null; };
    const tags = (s) => { const t = {}, re = /<tag\s+k="([^"]*)"\s+v="([^"]*)"/g; let m; while ((m = re.exec(s))) t[m[1]] = m[2].replace(/&amp;/g, '&'); return t; };
    let m;
    while ((m = nodeRe.exec(xml))) {
        const id = attr(m[1], 'id'), lat = +attr(m[1], 'lat'), lon = +attr(m[1], 'lon');
        nodes[id] = [lat, lon];
        if (m[3]) { const t = tags(m[3]); if (RADIUS[t.place]) places.push({ lat: lat, lon: lon, r: RADIUS[t.place] }); }
    }
    while ((m = wayRe.exec(xml))) {
        const refs = [], re = /<nd\s+ref="(\d+)"/g; let r;
        while ((r = re.exec(m[2]))) refs.push(r[1]);
        ways.push({ id: +attr(m[1], 'id'), refs: refs, tags: tags(m[2]) });
    }
    return { nodes: nodes, places: places, ways: ways };
}

/**
 * The pack's pieces, fed one settlement and one road at a time (a whole country streams through, only the pieces stay).
 * Settlements first (an .osm.pbf has its nodes before its ways). o: { zones: { urban, rural, motorway, living, ... } }
 */
class Builder {
    constructor(o) {
        this.zones = (o && o.zones) || {};
        this.out = [];
        this.grid = {};          // settlements in 1 km cells, for the urban test
    }
    place(lat, lon, r) {
        const c = S.toXY(lat, lon), k = Math.floor(c[0] / 10000) + ':' + Math.floor(c[1] / 10000);
        (this.grid[k] = this.grid[k] || []).push({ x: c[0], y: c[1], r: r });
    }
    urbanAt(x, y, lat) {
        const gx = Math.floor(x / 10000), gy = Math.floor(y / 10000), g = Math.cos(lat * Math.PI / 180);
        for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
            const list = this.grid[(gx + dx) + ':' + (gy + dy)];
            if (!list) continue;
            for (let i = 0; i < list.length; i++) if (Math.hypot(list[i].x - x, list[i].y - y) * g / 10 <= list[i].r) return true;
        }
        return false;
    }
    /** One road: id, tags, [[lat, lon], ...]. */
    way(id, t, ll) {
        const cls = ROADS[t.highway];
        if (cls === undefined || t.area === 'yes' || ll.length < 2) return;
        // driveways, car parks and yards: only with a limit of their own (they are most of the pieces and say nothing)
        if (t.highway === 'service' && !t.maxspeed && !t['maxspeed:forward'] && !t['maxspeed:backward']) return;
        const mid = ll[Math.floor(ll.length / 2)], g = Math.cos(mid[0] * Math.PI / 180);
        const pts = simplify(ll.map((p) => S.toXY(p[0], p[1])), SIMPLIFY_M * 10 / g);
        let flags = 0;
        const oneway = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || (t.highway === 'motorway' && t.oneway !== 'no');
        const reverse = t.oneway === '-1';
        if (oneway || reverse) flags |= S.FLAG.oneway;
        if (t.tunnel && t.tunnel !== 'no') flags |= S.FLAG.tunnel;
        if (t.bridge && t.bridge !== 'no') flags |= S.FLAG.bridge;
        if (/_link$/.test(t.highway)) flags |= S.FLAG.ramp;
        if (t.motorroad === 'yes' && cls !== 0) flags |= S.FLAG.expressway;
        if (t.junction === 'roundabout' || t.junction === 'circular') flags |= S.FLAG.roundabout;
        const zone = t['zone:maxspeed'] || t['maxspeed:type'] || t['source:maxspeed'] || '';
        // urban by the tag, else per piece by the nearest settlement
        const urban = (part) => {
            if (/:urban$/.test(zone)) return true;
            if (/:(rural|motorway|trunk)$/.test(zone)) return false;
            const q = part[Math.floor(part.length / 2)], a = part[Math.max(0, Math.floor(part.length / 2) - 1)];
            return this.urbanAt((q[0] + a[0]) / 2, (q[1] + a[1]) / 2, mid[0]);
        };
        const zs = this.zones, both = speed(t.maxspeed, zs);
        let f = t['maxspeed:forward'] ? speed(t['maxspeed:forward'], zs) : both,
            b = t['maxspeed:backward'] ? speed(t['maxspeed:backward'], zs) : both;
        // a limit that changes with the time or the weather (a school street, a night limit): the base number is not
        // certain, so the piece is variable and the sign shows it as not certain (F309)
        if (t['maxspeed:conditional'] || t['maxspeed:forward:conditional']) f = { kmh: f.kmh, src: S.SRC.variable };
        if (t['maxspeed:conditional'] || t['maxspeed:backward:conditional']) b = { kmh: b.kmh, src: S.SRC.variable };
        const line = reverse ? pts.slice().reverse() : pts;
        cut(line, PIECE_M * 10 / g).forEach((part) => this.out.push({ pts: part, cls: cls, flags: flags | (urban(part) ? S.FLAG.urban : 0),
            fwd: reverse ? b.kmh : f.kmh, back: reverse ? f.kmh : b.kmh, srcFwd: reverse ? b.src : f.src, srcBack: reverse ? f.src : b.src, way: id }));
    }
}

/** Road pieces from a parsed OSM XML extract (small files and the tests). */
function pieces(osm, o) {
    const b = new Builder(o);
    osm.places.forEach((p) => b.place(p.lat, p.lon, p.r));
    osm.ways.forEach((w) => b.way(w.id, w.tags, w.refs.map((r) => osm.nodes[r]).filter(Boolean)));
    return b.out;
}

/** Road pieces from tools/osm_roads.py's lines (a stream: a file or '-' for stdin). Resolves to the pieces. */
function fromLines(input, o) {
    const b = new Builder(o);
    const rl = require('readline').createInterface({ input: input, crlfDelay: Infinity });
    let n = 0;
    rl.on('line', (line) => {
        if (!line) return;
        const x = JSON.parse(line);
        if (x.p) b.place(x.p[0], x.p[1], x.p[2]);
        else if (x.w) { b.way(x.w, x.t || {}, x.c || []); if (++n % 200000 === 0) console.error(n + ' roads'); }
    });
    return new Promise((res, rej) => { rl.on('close', () => res(b.out)); input.on('error', rej); });
}

const USAGE = 'usage: python tools/osm_roads.py <extract.osm.pbf> | node tools/speedpack.js - <out.p96l> [--country RS] [--region name]\n' +
    '       node tools/speedpack.js <extract.osm> <out.p96l> [...]   (OSM XML, small extracts)\n' +
    '       [--defaults legal_default_speeds.json] the default limits table of the OSM wiki, for untagged roads\n' +
    '       [--urban 50 --rural 80 --trunk 100 --motorway 130 --expressway 110 --living 10] override the country table';

async function main(argv) {
    const args = argv.slice(2), opt = {};
    const files = [];
    for (let i = 0; i < args.length; i++) { if (/^--/.test(args[i])) opt[args[i].slice(2)] = args[++i]; else files.push(args[i]); }
    if (files.length !== 2) { console.error(USAGE); return 2; }
    const country = (opt.country || '').toUpperCase();
    let wiki = {};
    if (opt.defaults) { try { wiki = wikiDefaults(JSON.parse(fs.readFileSync(opt.defaults, 'utf8')), country); } catch (e) { console.error('defaults: ' + e.message); } }
    const defaults = Object.assign({}, wiki, COUNTRIES[country] || {});
    ['urban', 'rural', 'trunk', 'motorway', 'expressway', 'living'].forEach((k) => { if (opt[k]) defaults[k] = +opt[k]; });
    if (!Object.keys(defaults).length) console.error('note: no country defaults for "' + country + '", untagged roads will show no limit');
    const o = { zones: defaults };
    const list = files[0] === '-' ? await fromLines(process.stdin, o)
        : /\.(ndjson|jsonl)$/i.test(files[0]) ? await fromLines(fs.createReadStream(files[0]), o)
        : pieces(parse(fs.readFileSync(files[0], 'utf8')), o);
    const buf = S.build(list, { cell: CELL_DM, defaults: defaults, country: country, region: opt.region || '', built: new Date().toISOString().slice(0, 10),
        source: opt.source || (files[0] === '-' ? '' : require('path').basename(files[0])), attribution: '(c) OpenStreetMap contributors, ODbL' + (Object.keys(wiki).length ? '; default limits: OpenStreetMap wiki, CC BY-SA 2.0' : '') });
    new S.Pack(buf);
    fs.writeFileSync(files[1], buf);
    console.error(list.length + ' pieces, ' + (buf.length / 1048576).toFixed(2) + ' MB -> ' + files[1]);
    return 0;
}

if (require.main === module) main(process.argv).then((c) => process.exit(c), (e) => { console.error(e && e.stack || e); process.exit(1); });
module.exports = { speed, simplify, cut, parse, pieces, fromLines, Builder, COUNTRIES, wikiDefaults };

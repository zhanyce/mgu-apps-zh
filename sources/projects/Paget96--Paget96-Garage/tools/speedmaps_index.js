#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * speedmaps_index.js - maps.json, the list of speed limit map packs on the release `maps` (speedmaps.yml), read by the
 * car to offer the region it is in.
 *   node tools/speedmaps_index.js entry <pack.p96l> <id> <name>   one pack's entry (its .p96l.gz beside it), as JSON
 *   node tools/speedmaps_index.js merge <old maps.json> <dir>     the old list with the entries in <dir>/*.json put in
 * An entry: { id, name, country, region, built, file, bytes, gzBytes, sha256 (of the .gz), box: [south, west, north,
 *             east] degrees, version }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const S = require('../lib/speedlimit.js');

const ATTRIBUTION = 'Map data (c) OpenStreetMap contributors, ODbL. Default limits: OpenStreetMap wiki, CC BY-SA 2.0.';
const R = 6378137;
const lat = (y) => (2 * Math.atan(Math.exp(y / 10 / R)) - Math.PI / 2) * 180 / Math.PI;
const lon = (x) => x / 10 / R * 180 / Math.PI;
const r5 = (v) => Math.round(v * 1e5) / 1e5;

function entry(file, id, name) {
    const buf = fs.readFileSync(file), m = new S.Pack(buf).meta, gz = file + '.gz';
    const g = fs.existsSync(gz) ? fs.readFileSync(gz) : null;
    return { id: id, name: name, country: m.country, region: m.region || name, built: m.built, file: id + '.p96l.gz', bytes: buf.length,
        gzBytes: g ? g.length : null, sha256: g ? crypto.createHash('sha256').update(g).digest('hex') : null,
        box: [r5(lat(m.minY)), r5(lon(m.minX)), r5(lat(m.minY + m.rows * m.cell)), r5(lon(m.minX + m.cols * m.cell))], version: m.version };
}

function merge(oldFile, dir) {
    let old = { packs: [] };
    try { old = JSON.parse(fs.readFileSync(oldFile, 'utf8')); } catch (e) { /* first list */ }
    const by = {};
    (old.packs || []).forEach((p) => { by[p.id] = p; });
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /\.json$/.test(n)); } catch (e) { /* none built */ }
    names.forEach((n) => { const e = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); by[e.id] = e; });
    const packs = Object.keys(by).sort().map((k) => by[k]);
    return { version: 1, updated: new Date().toISOString().slice(0, 10), attribution: ATTRIBUTION, packs: packs };
}

function main(argv) {
    if (argv[2] === 'entry' && argv.length === 6) { console.log(JSON.stringify(entry(argv[3], argv[4], argv[5]))); return 0; }
    if (argv[2] === 'merge' && argv.length === 5) { console.log(JSON.stringify(merge(argv[3], argv[4]), null, 1)); return 0; }
    console.error('usage: speedmaps_index.js entry <pack.p96l> <id> <name> | merge <old maps.json> <dir>');
    return 2;
}

if (require.main === module) process.exit(main(process.argv));
module.exports = { entry, merge, ATTRIBUTION };

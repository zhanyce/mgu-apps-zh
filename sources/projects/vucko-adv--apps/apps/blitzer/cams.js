'use strict';
/**
 * cams.js - the camera packs (packs/<cc>.json, tools/blitzer/build_packs.py) and a grid to find the ones near the car.
 *
 *   const db = new Cams(store, log);   store.json(name): a file of the packs folder (kit/runtime/pack.js), {} when missing
 *   db.around(lat, lon)        loads the packs whose box is within MARGIN of the point (once each), true if any
 *   db.near(lat, lon, m)       cameras and average-speed section starts within m metres, nearest first:
 *                              [{ key, lat, lon, limit, dir, kind, d, cc }]; a section's start has kind "section"
 *                              and end: [lat, lon]
 * A pack's index entry may say "legal": "banned" (0.5.1): its items carry legal, alerts.js skips them unless allowed.
 * A camera row in a pack: [lat, lon, limit|null, dir|null, kind, axis|null, road|null] (axis: its road, 0-179 deg, 0.6.2;
 * road: its road as a line [lat1, lon1, lat2, lon2, ...], 0.8.0); a section: [lat1, lon1, lat2, lon2, limit|null].
 */
const geo = require('./geo');
const Roads = require('./roads');

const CELL = 0.05;          // grid cell, degrees (about 5.5 x 3.7 km here)
const MARGIN = 0.3;         // a pack is loaded when the car is this close to its box, degrees

class Cams {
    constructor(store, log) {
        this.store = store;
        this.log = log;
        this.index = [];
        this.loaded = {};       // cc -> { cams, sections } counts
        this.grid = new Map();  // "i:j" -> [item]
        this.roads = new Roads();   // the loaded packs' motorways, junction to junction (roads.js)
        const idx = store.json('index.json');
        if (Array.isArray(idx)) this.index = idx;
        else if (log) log.error('no camera index');
    }

    /** Cameras in all the packs (the page's count). */
    total() { return this.index.reduce((n, p) => n + p.cams + p.sections, 0); }

    /** The names of the packs loaded so far. */
    names() { return Object.keys(this.loaded).map((cc) => this.loaded[cc].name); }

    around(lat, lon) {
        let any = false;
        this.index.forEach((p) => {
            const b = p.box;
            if (lat < b[0] - MARGIN || lat > b[2] + MARGIN || lon < b[1] - MARGIN || lon > b[3] + MARGIN) return;
            any = true;
            if (!this.loaded[p.cc]) this._load(p);
        });
        return any;
    }

    _load(p) {
        const pack = this.store.json(p.cc + '.json');
        if (!pack || !pack.cams) {
            if (this.log) this.log.error('pack ' + p.cc + ' missing');
            this.loaded[p.cc] = { name: p.name, cams: 0, sections: 0 };
            return;
        }
        const legal = p.legal || 'ok';
        (pack.cams || []).forEach((c, i) => this._put({ key: p.cc + 'c' + i, cc: p.cc, legal, lat: c[0], lon: c[1], limit: c[2], dir: c[3], kind: c[4] || 'fixed', axis: c[5] === undefined ? null : c[5],
            road: Array.isArray(c[6]) && c[6].length >= 4 ? c[6] : null }));
        (pack.sections || []).forEach((s, i) => this._put({ key: p.cc + 's' + i, cc: p.cc, legal, lat: s[0], lon: s[1], end: [s[2], s[3]], limit: s[4],
            dir: geo.bearing(s[0], s[1], s[2], s[3]), kind: 'section', len: geo.dist(s[0], s[1], s[2], s[3]) }));
        (pack.roads || []).forEach((r) => this.roads.add(r));
        this.loaded[p.cc] = { name: p.name, cams: (pack.cams || []).length, sections: (pack.sections || []).length, roads: (pack.roads || []).length };
        if (this.log) this.log.info('pack ' + p.cc + ' (' + p.name + ', ' + pack.built + '): ' + this.loaded[p.cc].cams + ' cameras, ' + this.loaded[p.cc].sections + ' sections');
    }

    _put(it) {
        const k = Math.floor(it.lat / CELL) + ':' + Math.floor(it.lon / CELL);
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(it);
    }

    near(lat, lon, m) {
        const out = [], dy = Math.ceil(m / 111000 / CELL), dx = Math.ceil(m / (111000 * Math.cos(lat * Math.PI / 180)) / CELL);
        const i0 = Math.floor(lat / CELL), j0 = Math.floor(lon / CELL);
        for (let i = i0 - dy; i <= i0 + dy; i++) {
            for (let j = j0 - dx; j <= j0 + dx; j++) {
                const cell = this.grid.get(i + ':' + j);
                if (!cell) continue;
                for (const it of cell) {
                    const d = geo.dist(lat, lon, it.lat, it.lon);
                    if (d <= m) out.push(Object.assign({ d }, it));
                }
            }
        }
        return out.sort((a, b) => a.d - b.d);
    }
}

module.exports = Cams;

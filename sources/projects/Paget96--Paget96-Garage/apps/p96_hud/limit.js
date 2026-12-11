// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * limit.js - the speed limit sign on the HUD (T303, I228, I286): the road's limit from an OpenStreetMap map pack in
 * the car (lib/speedlimit.js), off until the driver turns it on (setting Speed limit). No speed cameras. Reads only:
 * the car's own position from its navigation, kept in memory, never logged, never in a report.
 *
 * Packs: *.p96l files (tools/speedpack.js) in the app's maps/ folder or in its data folder's maps/. Only a pack's
 * header is read to know its area; the one the car is in is loaded whole (about 1 MB a region), the others not at all.
 * The matcher runs at most twice a second, and only while the car moves: parked, nothing is matched.
 *
 *   const s = new Limit({ dirs, log, now });
 *   s.fix(lat, lon, heading)       each position the navigation sends
 *   s.step(speedKmh)               every 500 ms while the setting is on
 *   s.view(speedKmh, margin)       { limit, inferred, over, variable, attribution } or null
 *   s.mapNow()                     { pack, pos, way } for the Map layout (hudmap.js), or null
 *
 * Node 8: no optional chaining, no object spread.
 */
const fs = require('fs');
const path = require('path');
const S = (function () { try { return require('./garage_speedlimit'); } catch (e) { return require('../../lib/speedlimit'); } })();

const STEP_MS = 500;           // twice a second at most
const MOVING_KMH = 1;          // under this the car stands: nothing is matched
const RESCAN_MS = 60000;       // off every pack's area: look again a minute later, not on every position
const STALE_MS = 15000;        // the hold of a road without a position (the matcher's own, longer in a tunnel)

/** A pack's header only: { file, meta, box: [minX, minY, maxX, maxY] dm } or null. */
function header(file) {
    let fd = null;
    try {
        fd = fs.openSync(file, 'r');
        const h = Buffer.alloc(8);
        if (fs.readSync(fd, h, 0, 8, 0) !== 8 || h.toString('latin1', 0, 4) !== S.MAGIC) return null;
        const ml = h.readUInt32LE(4);
        if (ml > 65536) return null;
        const mb = Buffer.alloc(ml);
        fs.readSync(fd, mb, 0, ml, 8);
        const m = JSON.parse(mb.toString('utf8'));
        return { file: file, meta: m, box: [m.minX, m.minY, m.minX + m.cols * m.cell, m.minY + m.rows * m.cell] };
    } catch (e) { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}

class Limit {
    constructor(o) {
        o = o || {};
        this.dirs = o.dirs || [];
        this.log = o.log || { info() {}, warn() {} };
        this.onMissing = o.onMissing || null;   // (lat, lon): the car is where no pack in the car reaches (mapget.js)
        this.now = o.now || (() => Date.now());
        this.packs = null;        // headers of every pack found
        this.packFile = null;     // the loaded one
        this.matcher = null;
        this.pos = null;          // { lat, lon, heading, t } the last position
        this.last = 0;            // when the matcher last ran
        this.missT = null;        // when the position was last off every pack's area
        this.shown = null;
    }
    /** Every pack's header, read once. */
    scan() {
        if (this.packs) return this.packs;
        const out = [];
        this.dirs.forEach((d) => {
            let names = [];
            try { names = fs.readdirSync(d); } catch (e) { return; }
            names.filter((n) => /\.p96l$/i.test(n)).sort().forEach((n) => { const h = header(path.join(d, n)); if (h) out.push(h); });
        });
        this.packs = out;
        this.log.info('speed limit: ' + out.length + ' map pack(s)' + (out.length ? ' (' + out.map((h) => h.meta.country || path.basename(h.file)).join(', ') + ')' : ''));
        return out;
    }
    has() { return this.scan().length > 0; }
    fix(lat, lon, heading) {
        if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon) || (!lat && !lon)) return;
        this.pos = { lat: lat, lon: lon, heading: typeof heading === 'number' && isFinite(heading) ? heading : null, t: this.now() };
    }
    /** The pack for a position, loaded when it is not the one in use. */
    _pack(lat, lon) {
        const p = S.toXY(lat, lon), inside = (h) => p[0] >= h.box[0] && p[0] < h.box[2] && p[1] >= h.box[1] && p[1] < h.box[3];
        if (this.matcher && this.packFile && this.scan().some((h) => h.file === this.packFile && inside(h))) return true;
        const t = this.now();
        if (this.missT !== null && t - this.missT < RESCAN_MS) return false;
        const h = this.scan().filter(inside)[0];
        if (!h) { this.missT = t; this.matcher = null; this.packFile = null; if (this.onMissing) this.onMissing(lat, lon); return false; }
        try {
            this.matcher = new S.Matcher(new S.Pack(fs.readFileSync(h.file)));
            this.packFile = h.file;
            this.log.info('speed limit: map ' + (h.meta.country || path.basename(h.file)) + ' built ' + (h.meta.built || '?'));
            return true;
        } catch (e) {
            this.log.warn('speed limit: ' + path.basename(h.file) + ': ' + (e && e.message || e));
            this.packs = this.packs.filter((x) => x !== h);
            this.matcher = null; this.packFile = null;
            return false;
        }
    }
    /** One matcher step, at most twice a second, only while moving. */
    step(speed) {
        const t = this.now();
        if (t - this.last < STEP_MS) return;
        if (typeof speed !== 'number' || speed < MOVING_KMH) return;
        this.last = t;
        const p = this.pos;
        if (!p || t - p.t > STALE_MS) { if (this.matcher) this.shown = this.matcher.update({ t: t }); return; }
        if (!this._pack(p.lat, p.lon)) { this.shown = null; return; }
        const f = { t: t, lat: p.lat, lon: p.lon, speed: speed };
        if (p.heading !== null) f.heading = p.heading;
        this.shown = this.matcher.update(f);
    }
    /** What the sign shows, or null when there is nothing to show. */
    view(speed, margin) {
        const v = this.shown;
        if (!v || !v.limit) return null;
        return { limit: v.limit, inferred: !!v.inferred, variable: !!v.variable, over: !v.variable && S.over(speed, v.limit, margin),
            attribution: (this.matcher && this.matcher.pack.meta.attribution) || '(c) OpenStreetMap contributors, ODbL' };
    }
    /**
     * For the Map layout (hudmap.js): the pack round the last position, loaded even while the car stands, with the
     * position and the way the matcher holds. { pack, pos, way } or null without a position or a pack there.
     */
    mapNow() {
        const p = this.pos;
        if (!p || !this._pack(p.lat, p.lon)) return null;
        return { pack: this.matcher.pack, pos: p, way: this.shown && this.shown.way !== undefined ? this.shown.way : null };
    }
    /** A new pack arrived: the folders are read again on the next step. */
    rescan() { this.packs = null; this.missT = null; }
    /** The pack in use: { country, region, built, attribution } or null. */
    map() { return this.matcher ? this.matcher.pack.meta : null; }
    /** Off: what was matched is dropped, the loaded map is let go. */
    reset() { this.matcher = null; this.packFile = null; this.shown = null; this.missT = null; }
}

module.exports = { Limit, header, STEP_MS };

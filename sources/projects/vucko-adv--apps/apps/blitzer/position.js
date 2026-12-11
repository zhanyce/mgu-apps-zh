'use strict';
/**
 * position.js - where the car is: { lat, lon, heading, kmh, t, src } fixes, from the car or from the demo drive.
 *
 * The car: which SOME/IP field carries the car's own position on iDrive 7 is not documented and may differ between
 * firmware versions. The Store builds the app on the car (tools/store_build.py): it searches the unit's interface
 * catalog for fields and events whose data type holds a latitude and a longitude and lists the likeliest few in
 * app.json "signals" and config.position ({ iface, inst, name, event, poll, lat, lon }, lat / lon paths into the
 * value, "pos.latitude"). All of them are watched; the one used is the one with a fresh fix that moved most. Raw
 * numbers get the scaling that puts them in the Balkans, else Europe, else anywhere (degrees, 1e-7, 1e-6, 2^31 per
 * 180 degrees, ms of arc). The heading comes from the way the car moved. scan() still lists every catalog name that
 * speaks of a position (data/position.txt and the page), for a car where none of the candidates gives a position.
 *
 * The demo drive (setting "posDemo"): the car drives at real cameras and sections of the loaded packs, over the
 * limit, then down to it, so the bench shows every kind of warning.
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const geo = require('./geo');
const Roads = require('./roads');

const CATALOG = [process.env.BLITZER_CATALOG, '/etc/oap/someip/someip-interfaces.json'].filter(Boolean);
const POS_WORDS = /latitude|longitude|wgs84|gnss|gps|geoposition|geo_position|coordinate/i;
const HEADING_MOVE_M = 8, SCREEN_LINES = 120, STALE_MS = 3000;
// (0.5.1) a source "moves" while it moved in the last MOVING_MS; the one in use is kept while it is fresh and moves
const MOVING_MS = 5000;     // lines of the list on the centre screen
const SCALES = [1, 1e-7, 1e-6, 180 / 2147483648, 1 / 3600000];

function pick(o, p) {
    if (!p) return undefined;
    let v = o;
    for (const k of String(p).split('.')) { if (v === null || v === undefined) return undefined; v = v[k]; }
    return v;
}

/** Every catalog interface whose field, event or argument names speak of a position: [{ iface, at }]. */
function scanCatalog(db) {
    const ifs = (db && db.interfaces) || {}, ids = Array.isArray(ifs) ? ifs.map((x, i) => (x && (x.id || x.name)) || String(i)) : Object.keys(ifs);
    const hits = [], seen = new Set();
    ids.forEach((id, i) => {
        const root = Array.isArray(ifs) ? ifs[i] : ifs[id];
        let n = 0;
        const walk = (o, at, depth) => {
            if (o === null || typeof o !== 'object' || depth > 14 || ++n > 200000) return;
            Object.keys(o).forEach((k) => {
                const v = o[k], here = Array.isArray(o) ? at : (at ? at + '.' + k : k);
                const name = Array.isArray(o) ? '' : k;
                if ((POS_WORDS.test(name) || (typeof v === 'string' && k === 'name' && POS_WORDS.test(v))) && !seen.has(id + ' ' + here)) {
                    seen.add(id + ' ' + here);
                    hits.push({ iface: id, at: typeof v === 'string' && k === 'name' ? here + ' = ' + v : here });
                }
                walk(v, here, depth + 1);
            });
        };
        walk(root, '', 0);
    });
    return { interfaces: ids.length, hits };
}

/** The first latitude / longitude pair inside v, found by its key names: [lat, lon] or null. */
function findPair(v, depth) {
    if (!v || typeof v !== 'object' || (depth || 0) > 6) return null;
    if (Array.isArray(v)) return v.length ? findPair(v[0], (depth || 0) + 1) : null;
    const ks = Object.keys(v), la = ks.find((k) => /^(lat|latitude)$|latitude$/i.test(k)), lo = ks.find((k) => /^(lon|lng|longitude)$|longitude$/i.test(k));
    if (la && lo && typeof v[la] === 'number' && typeof v[lo] === 'number') return [v[la], v[lo]];
    for (const k of ks) { const p = findPair(v[k], (depth || 0) + 1); if (p) return p; }
    return null;
}

class Position extends EventEmitter {
    constructor(ctx, sources) {
        super();
        this.ctx = ctx;
        this.log = ctx.log;
        this.sources = sources || [];
        this.fix = null;             // the latest fix
        this.anchor = null;          // where the heading from movement is measured from
        this.scanned = null;         // { interfaces, hits, ifaces: [names] } or { error }
        this.demo = null;
    }

    /** Reads the catalog and writes data/position.txt. Never throws. */
    scan(dataDir) {
        let db = null, err = '';
        for (const f of CATALOG) {
            try { db = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch (e) { err = f + ': ' + (e.code || e.message); }
        }
        if (!db) { this.scanned = { error: err || 'no catalog' }; this.log.info('position scan: ' + this.scanned.error); return this.scanned; }
        const r = scanCatalog(db), by = new Map();
        r.hits.forEach((h) => { if (!by.has(h.iface)) by.set(h.iface, []); by.get(h.iface).push(h.at); });
        const lines = ['Blitzer: position scan, ' + new Date().toISOString(), r.interfaces + ' interfaces in the catalog, ' + by.size + ' name a position:', ''];
        by.forEach((ats, iface) => { lines.push(iface); ats.slice(0, 60).forEach((a) => lines.push('    ' + a)); if (ats.length > 60) lines.push('    ... ' + (ats.length - 60) + ' more'); });
        try { fs.writeFileSync(path.join(dataDir, 'position.txt'), lines.join('\n') + '\n'); } catch (e) { this.log.warn('position.txt: ' + e); }
        this.log.info('position scan: ' + r.interfaces + ' interfaces, ' + by.size + ' name a position: ' + Array.from(by.keys()).slice(0, 12).join(', '));
        this.scanned = { interfaces: r.interfaces, hits: r.hits.length, ifaces: Array.from(by.keys()), text: lines.slice(3, 3 + SCREEN_LINES).join('\n') };
        return this.scanned;
    }

    /** Subscribes to the configured sources, one proxy per interface. */
    start() {
        const sig = this.ctx.signals;
        if (!sig || !sig.watch) return;
        this.sources.forEach((s) => Object.assign(s, { count: 0, last: null, error: null }));
        const groups = new Map();
        this.sources.forEach((s) => { const k = s.iface + '|' + (s.inst || '1'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
        groups.forEach((list) => {
            const s0 = list[0], fields = list.filter((s) => !s.event), events = list.filter((s) => s.event);
            const note = (s, m) => { s.error = m === 'subscribed' ? null : String(m); this.log.info('position source ' + s.iface + '.' + s.name + ': ' + m); };
            if (fields.length) {
                const handlers = {};
                fields.forEach((s) => { handlers[s.name] = (v) => this._raw(s, v); });
                Promise.resolve(sig.watch(s0.iface, s0.inst || '1', handlers, this.log, fields.some((s) => s.poll) ? { pollMs: 1000 } : undefined))
                    .then((r) => fields.forEach((s) => note(s, (r && r.error) || 'subscribed')), (e) => fields.forEach((s) => note(s, e)));
            }
            events.forEach((s) => Promise.resolve(sig.proxy(s.iface, s.inst || '1')).then((px) => sig.on(px, s.name, (v) => this._raw(s, v), this.log))
                .then(() => note(s, 'subscribed'), (e) => note(s, e)));
        });
    }

    /**
     * The scaling that puts a raw pair on earth: degrees, 1e-7, 1e-6, 2^31 per 180, ms of arc. The Balkans first, then
     * Europe, then anywhere: 1e-7 and 2^31 per 180 differ by only 1.19, and Serbia under the wrong one lands up north.
     */
    _scale(lat, lon) {
        const boxes = [[40, 47.5, 13, 24], [34, 72, -25, 45], [-90, 90, -180, 180]];
        for (const [a0, a1, o0, o1] of boxes) {
            const f = SCALES.find((k) => { const a = lat * k, o = lon * k; return a >= a0 && a <= a1 && o >= o0 && o <= o1 && (Math.abs(a) > 0.01 || Math.abs(o) > 0.01); });
            if (f) return f;
        }
        return null;
    }

    _raw(s, v) {
        let a = pick(v, s.lat), o = pick(v, s.lon);
        if (typeof a !== 'number' || typeof o !== 'number') { const p = findPair(v); if (!p) return; a = p[0]; o = p[1]; }
        if (!isFinite(a) || !isFinite(o) || (a === 0 && o === 0)) return;
        if (!s.scale || Math.abs(a * s.scale) > 90 || Math.abs(o * s.scale) > 180) {
            s.scale = this._scale(a, o);
            if (!s.scale) return;
            this.log.info('position: ' + s.iface + '.' + s.name + ' scaled by ' + s.scale);
        }
        const now = Date.now(), lat = a * s.scale, lon = o * s.scale;
        const moved = !!s.last && (s.last.lat !== lat || s.last.lon !== lon);
        s.moved = (s.moved || 0) + (moved ? 1 : 0);
        if (moved) s.movedAt = now;
        s.last = { lat, lon, t: now };
        s.count++;
        // (0.5.1) while the demo drive is on, the car's own fixes are only counted (the page): mixed in, they made the
        // car jump between the demo road and where it really is
        if (this._best(now) !== s || this.demo) return;
        const h = pick(v, s.heading);
        this.push({ lat, lon, heading: typeof h === 'number' ? h : null, kmh: null, src: s.iface.split('.').pop() + '.' + s.name });
    }

    /**
     * The source in use. (0.5.1, the car: the warning went and came back) Kept while it is fresh and moving: two
     * sources a few metres apart (the raw GNSS and the map-matched place) took turns before, each turn a sideways jump.
     * Else, of those with a fix in the last 3 s: one moving now first, then the one that moved most, then sent most.
     */
    _best(now) {
        const fresh = this.sources.filter((s) => s.last && now - s.last.t <= STALE_MS);
        const moving = (s) => now - (s.movedAt || 0) <= MOVING_MS;
        const u = this.using;
        if (u && fresh.indexOf(u) >= 0 && (moving(u) || !fresh.some(moving))) return u;
        fresh.sort((x, y) => (moving(y) ? 1 : 0) - (moving(x) ? 1 : 0) || (y.moved || 0) - (x.moved || 0) || y.count - x.count);
        const b = fresh[0] || null;
        if (b && b !== u) { this.log.info('position: using ' + b.iface + '.' + b.name); this.anchor = null; }
        this.using = b;
        return b;
    }

    /** For the page: one line per source. */
    sourceLines() {
        const now = Date.now();
        return this.sources.map((s) => (s === this.using ? '> ' : '  ') + s.iface.split('.').slice(-1)[0] + '.' + s.name + ': '
            + (s.error ? 'error ' + s.error : !s.last ? 'nothing yet' : now - s.last.t <= STALE_MS ? 'sending' + (s.moved ? ', moving' : '') : 'stopped'));
    }

    /** A fix from anywhere: fills in the heading from movement, emits 'fix'. */
    push(f) {
        f.t = f.t || Date.now();
        if (f.heading === null || f.heading === undefined) {
            if (!this.anchor) this.anchor = f;
            const d = geo.dist(this.anchor.lat, this.anchor.lon, f.lat, f.lon);
            if (d >= HEADING_MOVE_M) { f.heading = geo.bearing(this.anchor.lat, this.anchor.lon, f.lat, f.lon); this.anchor = f; }
            else f.heading = this.fix ? this.fix.heading : null;
            if (f.kmh === null && this.fix && f.t > this.fix.t) f.kmh = geo.dist(this.fix.lat, this.fix.lon, f.lat, f.lon) / ((f.t - this.fix.t) / 1000) * 3.6;
        }
        this.fix = f;
        this.emit('fix', f);
    }

    /** The demo drive on or off; db: the camera grid, around(): its packs loaded. */
    setDemo(on, db) {
        if (!!this.demo === !!on) return;
        if (this.demo) { clearInterval(this.demo.timer); this.demo = null; this.log.info('demo drive off'); return; }
        const plan = demoPlan(db);
        if (!plan.length) { this.log.warn('demo drive: no cameras to drive to'); return; }
        const d = this.demo = { plan, leg: 0, s: 0, t: Date.now() };
        this.log.info('demo drive on: ' + plan.length + ' legs');
        d.timer = setInterval(() => {
            const now = Date.now(), dt = (now - d.t) / 1000;
            d.t = now;
            let L = d.plan[d.leg];
            const kmh = L.speed(d.s);
            d.s += kmh / 3.6 * dt;
            if (d.s > L.len) { d.leg = (d.leg + 1) % d.plan.length; d.s = 0; L = d.plan[d.leg]; this.anchor = null; this.emit('jump'); }
            const p = L.at ? L.at(d.s) : geo.move(L.a[0], L.a[1], L.h, d.s);
            this.push({ lat: p[0], lon: p[1], heading: L.at ? p[2] : L.h, kmh, src: 'demo', t: now });
        }, 100);
    }
}

/**
 * The demo's legs: to a camera with a limit (fast, then down to the limit), to a red-light camera, through a
 * section (a bit fast), each a straight line from 1.6 km before to 300 m past, along its direction (0.6.2: or its road, the axis).
 */
function demoPlan(db) {
    db.around(44.8, 20.46);                     // Belgrade: the Serbian pack
    const all = [];
    db.grid.forEach((cell) => cell.forEach((c) => all.push(c)));
    const legs = [];
    // (0.6.0) shorter legs: the loop took over 11 minutes, minutes on end without a warning
    const toCam = (c, fast) => {
        const h = c.dir !== null && c.dir !== undefined ? c.dir : c.axis !== null && c.axis !== undefined ? c.axis : 90, lim = c.limit || 60, before = Math.max(600, Math.min(1300, lim / 3.6 * 34));
        const a = geo.move(c.lat, c.lon, h + 180, before);
        legs.push({ a, h, len: before + 250, speed: (s) => (s < before / 2 ? lim + fast : lim - 2) });
    };
    const cam = all.find((c) => c.kind === 'fixed' && c.limit && c.limit >= 80) || all.find((c) => c.kind === 'fixed');
    if (cam) toCam(cam, 22);
    const red = all.find((c) => c.kind === 'red');
    if (red) toCam(red, 5);
    const sec = all.find((c) => c.kind === 'section');
    if (sec) {
        const a = geo.move(sec.lat, sec.lon, sec.dir + 180, 1000), lim = sec.limit || 100, run = Math.min(sec.len, 3000);
        legs.push({ a, h: sec.dir, len: 1000 + run, speed: (s) => (s < 1000 + run / 2 ? lim + 12 : lim - 4) });
    }
    // the A2 through the Ub junction: a motorway section's average, too fast, then the next section from 0
    const A2 = (db.roads.roads || []).find((r) => r.ref === 'A2' && r.j.some((x) => x[1] === 'Obrenovac') && r.j.findIndex((x) => x[1] === 'Ub') > r.j.findIndex((x) => x[1] === 'Obrenovac'));
    if (A2) {
        // (0.5.1) from 4 km before Ub to 2 km past it (was the whole 29 km from Obrenovac: 13 minutes of the loop)
        const kmOf = (n) => A2.km[A2.j.find((x) => x[1] === n)[0]], s0 = kmOf('Ub') - 4000, s1 = kmOf('Ub') + 2000, mid = s0 + 2500;
        legs.push({ at: (s) => Roads.pointAt(A2, s0 + s), len: s1 - s0, speed: (s) => (s0 + s < mid ? 142 : 118) });
    }
    const city = all.find((c) => c.kind === 'fixed' && c.limit && c.limit <= 60 && c !== cam);
    if (city) toCam(city, 0);
    return legs;
}

module.exports = { Position, scanCatalog, pick, findPair };

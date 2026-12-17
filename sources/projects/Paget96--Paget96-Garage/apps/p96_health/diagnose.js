// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Diagnose (T5, the Diagnose app folded into Health): Health learns how this car usually behaves in each condition
 * (this gear, these revs, this coolant temperature) and keeps the moments something left its usual line, with what
 * moved first. Only what the car sends anyway; nothing is asked of a control unit and nothing is written to one. Every
 * number it judges by is learned from this car, so the first drives say "learning". An estimate, not a diagnosis.
 *
 *   const D = new Diag({ fs, dir, log, demo })
 *   D.sample(values)        10 a second: { t, rpm, speed, gLong, gLat, torque, boost, kW, oil, coolant, outside, soc12, steer, gear }
 *   D.freeze(t)             the last 30 s kept as an item of its own (a moment the driver noticed)
 *   D.testStart(o)/D.testStop()   a garage test: the response against the input, one value held steady; o = { x, y, hold, band }
 *   D.saveHealthy(t)        "this is the car when healthy"; drift() says how far each check moved from it since
 *   D.findings()            [{ text, level }] in plain words, most important first
 *   D.view(now)             what the Diagnose page draws
 *   demoDiag(now)           the same, learned on a made-up drive (Demo data on), built once
 *
 * The learning (Analyser): per check and condition a straight line y = a + b x from running sums with forgetting (each
 * new sample weighs as one of the last ~600, about a minute of that condition at 10 a second), and how far y usually
 * sits from it. z = (y - the line at x) / max(that spread, minSpread). An anomaly is |z| of Z_ODD or more for HOLD_MS;
 * it ends once |z| is below Z_OK. The third time in the same condition it "repeats". An odd sample is not learned (a
 * fault must not become the new normal while it lasts); one in between counts one time in ten.
 *
 * Files: diagnose.json (the learned lines, the healthy baseline, the tests; at most every 5 min while learning) and
 * diagnose-caught.json (the anomalies with their 30 s, only when one is added), both with a .bak (keep.js).
 */
const path = require('path');
const Keep = require('./keep');

const Z_ODD = 4, Z_OK = 2.5, HOLD_MS = 400, LEARN_N = 60, FORGET = 600, REPEAT_N = 2;
const CAPTURE_BACK = 25000, CAPTURE_AFTER = 5000, CAUGHT_MAX = 20, TESTS_MAX = 10, SAVE_MS = 5 * 60000;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/* ---------- the analyser ---------- */

/** Ring of [t, v] for one channel. */
class Ring {
    constructor(ms) { this.ms = ms; this.a = []; }
    push(t, v) { this.a.push([t, v]); const lim = t - this.ms; let i = 0; while (i < this.a.length && this.a[i][0] < lim) i++; if (i) this.a.splice(0, i); }
    last() { return this.a.length ? this.a[this.a.length - 1][1] : null; }
    range(t0, t1) { return this.a.filter((p) => p[0] >= t0 && p[0] <= t1); }
}

/** y = a + b x (least squares), and the spread of what is left, with forgetting. */
class Line {
    constructor() { this.n = 0; this.mx = 0; this.my = 0; this.cxx = 0; this.cxy = 0; this.rv = 0; this.skip = 0; }
    b() { return this.cxx > 1e-9 ? this.cxy / this.cxx : 0; }
    at(x) { return this.my + this.b() * (x - this.mx); }
    learn(x, y) {
        const k = this.n < FORGET ? 1 / (this.n + 1) : 1 / FORGET;
        const r = this.n ? y - this.at(x) : 0;
        this.rv += (r * r - this.rv) * (this.n ? k : 1);
        const dx = x - this.mx, dy = y - this.my;
        this.mx += dx * k; this.my += dy * k;
        this.cxx += (dx * (x - this.mx) - this.cxx) * k; this.cxy += (dx * (y - this.my) - this.cxy) * k;
        this.n++;
    }
    sd() { return Math.sqrt(Math.max(0, this.rv)); }
    toJSON() { return [this.n, this.mx, this.my, this.cxx, this.cxy, this.rv]; }
    static from(a) { const l = new Line(); if (Array.isArray(a) && a.length === 6 && a.every(isNum)) [l.n, l.mx, l.my, l.cxx, l.cxy, l.rv] = a; return l; }
}

class Analyser {
    constructor(o) {
        this.channels = o.channels; this.checks = o.checks; this.window = o.window || 60000;
        this.rings = {}; this.channels.forEach((c) => { this.rings[c.id] = new Ring(this.window); });
        this.lines = {};               // check id -> bucket -> Line
        this.now = {};                 // check id -> { bucket, expected, actual, z, level, t }
        this.events = []; this.open = {}; this.fired = {}; this.zr = {};   // fired: check|bucket -> count
        this.t = 0; this.learnt = 0;   // learnt: samples learned since the last save
    }

    push(t, v) {
        this.t = t;
        this.channels.forEach((c) => { const x = v[c.id]; if (isNum(x)) this.rings[c.id].push(t, x); });
        this.checks.forEach((ck) => this._check(ck, t, v));
    }

    _check(ck, t, v) {
        const x = v[ck.x], y = v[ck.y];
        const ok = isNum(x) && isNum(y) && (!ck.when || ck.when(v));
        const b = ok ? ck.bucket ? ck.bucket(v) : 'all' : null;
        if (b === null || b === undefined) { this.now[ck.id] = { level: 'off', t }; delete this.open[ck.id]; return; }
        const L = ((this.lines[ck.id] = this.lines[ck.id] || {})[b] = this.lines[ck.id][b] || new Line());
        const expected = L.at(x), sd = Math.max(L.sd(), ck.minSpread || 0), z = sd > 0 ? (y - expected) / sd : 0;
        const learned = L.n >= LEARN_N;
        const st = this.now[ck.id] = { bucket: b, expected, actual: y, x, z: learned ? z : null, level: learned ? Math.abs(z) >= Z_ODD ? 'odd' : 'ok' : 'learning', t, n: L.n, spread: sd };
        if (learned) { const zr = (this.zr[ck.id] = this.zr[ck.id] || []); zr.push([t, z]); while (zr.length && zr[0][0] < t - this.window) zr.shift(); }
        if (!learned || Math.abs(z) < Z_OK || (Math.abs(z) < Z_ODD && ++L.skip % 10 === 0)) { L.learn(x, y); this.learnt++; }
        if (!learned) return;
        const o = this.open[ck.id];
        if (Math.abs(z) >= Z_ODD) {
            if (!o) this.open[ck.id] = { since: t, peakZ: z, bucket: b };
            else if (Math.abs(z) > Math.abs(o.peakZ)) o.peakZ = z;
            const oo = this.open[ck.id];
            if (!oo.ev && t - oo.since >= HOLD_MS) {
                const key = ck.id + '|' + b, before = this.fired[key] || 0;
                this.fired[key] = before + 1;
                oo.ev = { id: (this.events.length ? this.events[this.events.length - 1].id : 0) + 1, check: ck.id, t0: oo.since, t1: t, peakZ: oo.peakZ, bucket: b, repeat: before >= REPEAT_N, times: before + 1 };
                this.events.push(oo.ev);
                if (this.events.length > 200) this.events.shift();
            }
            if (oo.ev) { oo.ev.t1 = t; oo.ev.peakZ = oo.peakZ; }
            st.level = oo.ev ? 'odd' : 'ok';
        } else if (o && Math.abs(z) < Z_OK) delete this.open[ck.id];
        else if (o && o.ev) st.level = 'odd';
    }

    state(id) { return this.now[id] || { level: 'off' }; }
    series(id, t0, t1) { return this.rings[id] ? this.rings[id].range(t0, t1) : []; }
    last(id) { return this.rings[id] ? this.rings[id].last() : null; }

    /**
     * What moved first before t, in time order: a check whose y went off its usual line (|z| of Z_OK or more and staying
     * there up to t), and a channel that moved over 4 of its spreads from where it sat 3 to 6 s before and stayed there.
     * Each: { kind, id, channel, at (ms, null = did not move) }. back: how far back a check may start (ms).
     */
    firstMovers(t, back) {
        back = back || 30000;
        const out = [];
        this.checks.forEach((ck) => {
            const zs = (this.zr[ck.id] || []).filter((p) => p[0] >= t - back && p[0] <= t);
            let at = null;
            for (let i = zs.length - 1; i >= 0; i--) { if (Math.abs(zs[i][1]) >= Z_OK) at = zs[i][0]; else break; }
            out.push({ kind: 'check', id: ck.id, channel: ck.y, at });
        });
        this.channels.forEach((c) => {
            const base = this.series(c.id, t - 6000, t - 3000).map((p) => p[1]), pts = this.series(c.id, t - 3000, t);
            if (base.length < 5 || !pts.length) { out.push({ kind: 'channel', id: c.id, channel: c.id, at: null }); return; }
            const m = base.reduce((a, b) => a + b, 0) / base.length;
            const sd = Math.sqrt(base.reduce((a, b) => a + (b - m) * (b - m), 0) / base.length), lim = 4 * Math.max(sd, c.minSpread || 0);
            let at = null;
            for (let i = pts.length - 1; i >= 0; i--) { if (Math.abs(pts[i][1] - m) > lim) at = pts[i][0]; else break; }
            out.push({ kind: 'channel', id: c.id, channel: c.id, at });
        });
        return out.sort((a, b) => (a.at === null) - (b.at === null) || (a.at || 0) - (b.at || 0) || (a.kind === 'check' ? -1 : 1));
    }

    /** Channels by how much they changed over the last ms, measured in their own spread over the window. */
    movers(now, ms) {
        ms = ms || 2000;
        return this.channels.map((c) => {
            const all = this.series(c.id, now - this.window, now), recent = all.filter((p) => p[0] >= now - ms);
            if (all.length < 10 || recent.length < 2) return { id: c.id, score: 0 };
            const vals = all.map((p) => p[1]), m = vals.reduce((a, b) => a + b, 0) / vals.length;
            const sd = Math.max(Math.sqrt(vals.reduce((a, b) => a + (b - m) * (b - m), 0) / vals.length), c.minSpread || 1e-6);
            const d = recent[recent.length - 1][1] - recent[0][1];
            return { id: c.id, score: Math.abs(d) / sd, delta: d };
        }).sort((a, b) => b.score - a.score);
    }

    /** The learned lines of every check and condition, for "this car when healthy". */
    healthy() {
        const out = {};
        Object.keys(this.lines).forEach((id) => {
            const bs = this.lines[id];
            out[id] = {};
            Object.keys(bs).forEach((b) => { if (bs[b].n >= LEARN_N) out[id][b] = { a: bs[b].at(0), b: bs[b].b(), sd: bs[b].sd(), n: bs[b].n }; });
        });
        return out;
    }

    /** Per check, how far its line moved from the healthy one at a typical x, in spreads of the healthy one (the mean over the conditions both know). */
    drift(healthy, typicalX) {
        const out = [];
        this.checks.forEach((ck) => {
            const h = healthy && healthy[ck.id], now = this.lines[ck.id];
            if (!h || !now) return;
            let sum = 0, n = 0;
            Object.keys(h).forEach((b) => {
                const L = now[b];
                if (!L || L.n < LEARN_N) return;
                const x = (typicalX && typicalX[ck.id]) || 1;
                const was = h[b].a + h[b].b * x, is = L.at(x), sd = Math.max(h[b].sd, ck.minSpread || 1e-6);
                sum += (is - was) / sd; n++;
            });
            if (n) out.push({ check: ck.id, spreads: sum / n, buckets: n });
        });
        return out;
    }

    snapshot() {
        const out = {};
        Object.keys(this.lines).forEach((id) => { out[id] = {}; Object.keys(this.lines[id]).forEach((b) => { out[id][b] = this.lines[id][b].toJSON(); }); });
        return { lines: out, fired: this.fired };
    }
    restore(s) {
        if (!s || !s.lines || typeof s.lines !== 'object') return;
        Object.keys(s.lines).forEach((id) => { const bs = s.lines[id] || {}; this.lines[id] = {}; Object.keys(bs).forEach((b) => { this.lines[id][b] = Line.from(bs[b]); }); });
        this.fired = s.fired && typeof s.fired === 'object' ? s.fired : {};
    }
}

/** Two saved tests compared: each averaged in bins of the input; a difference within the spread inside the bins is "same". */
function binTest(pts, lo, hi, bins) {
    const w = (hi - lo) / bins, out = [];
    for (let i = 0; i < bins; i++) out.push({ x: lo + (i + 0.5) * w, v: [] });
    pts.forEach((p) => { const i = Math.floor((p[0] - lo) / w); if (i >= 0 && i < bins) out[i].v.push(p[1]); });
    return out.map((b) => {
        if (b.v.length < 2) return { x: b.x, m: null, sd: null };
        const m = b.v.reduce((a, c) => a + c, 0) / b.v.length;
        return { x: b.x, m, sd: Math.sqrt(b.v.reduce((a, c) => a + (c - m) * (c - m), 0) / b.v.length), n: b.v.length };
    });
}
function compareTests(a, b, bins, higherIsBetter) {
    bins = bins || 8;
    const all = a.points.concat(b.points).map((p) => p[0]);
    if (!all.length) return { rows: [], verdict: 'no data' };
    const lo = Math.min.apply(null, all), hi = Math.max.apply(null, all) + 1e-9;
    const A = binTest(a.points, lo, hi, bins), B = binTest(b.points, lo, hi, bins);
    let better = 0, worse = 0, same = 0;
    const rows = A.map((r, i) => {
        const s = B[i];
        if (r.m === null || s.m === null) return { x: r.x, before: r.m, after: s.m, delta: null, verdict: 'no data' };
        const delta = s.m - r.m, spread = Math.max(r.sd, s.sd, 1e-9);
        const verdict = Math.abs(delta) <= spread ? 'same' : (delta > 0) === (higherIsBetter !== false) ? 'better' : 'worse';
        if (verdict === 'same') same++; else if (verdict === 'better') better++; else worse++;
        return { x: r.x, before: r.m, after: s.m, delta, spread, verdict };
    });
    const n = better + worse + same;
    const verdict = !n ? 'no data' : better > worse && better >= n / 3 ? 'better' : worse > better && worse >= n / 3 ? 'worse' : 'same';
    return { rows, verdict, better, worse, same };
}

/* ---------- what Health compares ---------- */

/* Channels: only what the car already sends to the head unit. role: command = what the driver or the engine asked
 * for, result = what came of it, state = the conditions around it. */
const CHANNELS = [
    { id: 'torque', name: 'Engine torque', unit: 'Nm', role: 'command', minSpread: 8 },
    { id: 'boost', name: 'Boost', unit: 'bar', role: 'command', minSpread: 0.03 },
    { id: 'steer', name: 'Steering wheel', unit: 'deg', role: 'command', minSpread: 3 },
    { id: 'gear', name: 'Gear', unit: '', role: 'command', minSpread: 0.5 },
    { id: 'gLong', name: 'Forward g', unit: 'g', role: 'result', minSpread: 0.03 },
    { id: 'speed', name: 'Speed', unit: 'km/h', role: 'result', minSpread: 1.5 },
    { id: 'rpm', name: 'Engine speed', unit: 'rpm', role: 'result', minSpread: 60 },
    { id: 'gLat', name: 'Sideways g', unit: 'g', role: 'result', minSpread: 0.03 },
    { id: 'kW', name: 'Power', unit: 'kW', role: 'result', minSpread: 4 },
    { id: 'oil', name: 'Engine oil', unit: '°C', role: 'state', minSpread: 1 },
    { id: 'coolant', name: 'Coolant', unit: '°C', role: 'state', minSpread: 1 },
    { id: 'soc12', name: '12 V charge', unit: '%', role: 'state', minSpread: 1 },
    { id: 'outside', name: 'Outside', unit: '°C', role: 'state', minSpread: 1 },
];
const CH = {}; CHANNELS.forEach((c) => { CH[c.id] = c; });

const band = (v, w) => String(Math.floor(v / w) * w);
/* What is compared with what: y should follow x in one condition (bucket). */
const CHECKS = [
    { id: 'pull', name: 'Torque against forward g', short: 'Pull', x: 'torque', y: 'gLong',
        bucket: (v) => (v.gear >= 1 ? 'gear ' + v.gear : null), when: (v) => v.speed > 20 && v.torque > 80, minSpread: 0.03,
        hint: 'The car pulls less or more than the torque the engine reports, in this gear: wheelspin, a slipping clutch or gearbox, or a torque figure that is off.' },
    { id: 'ratio', name: 'Engine speed against road speed', short: 'Ratio', x: 'speed', y: 'rpm',
        bucket: (v) => (v.gear >= 1 ? 'gear ' + v.gear : null), when: (v) => v.speed > 15, minSpread: 70,
        hint: 'The engine turns faster or slower than this gear usually gives at this speed: the converter or clutch slipping, or a shift caught half way.' },
    { id: 'boost', name: 'Torque against boost', short: 'Boost', x: 'torque', y: 'boost',
        bucket: (v) => (v.rpm > 1500 ? band(v.rpm, 1000) + ' rpm' : null), when: (v) => v.torque > 60, minSpread: 0.05,
        hint: 'The boost does not match the torque at these revs: a boost leak, a wastegate, a sensor, or a tune that runs it differently.' },
    { id: 'warm', name: 'Oil against coolant', short: 'Temps', x: 'coolant', y: 'oil',
        bucket: (v) => band(v.coolant, 10) + ' °C coolant', when: (v) => v.rpm > 500 && v.coolant > 0, minSpread: 2,
        hint: 'The oil is warmer or cooler than it usually is at this coolant temperature: the thermostat, the oil cooler, or a hard drive just before.' },
    { id: 'steer', name: 'Steering against sideways g', short: 'Steering', x: 'turn', y: 'gLat',
        bucket: (v) => (v.speed > 30 ? band(v.speed, 30) + ' km/h' : null), when: (v) => Math.abs(v.steer) < 120, minSpread: 0.03,
        hint: 'The car turns more or less than the steering says at this speed: tyre grip or pressure, alignment, or a slippery road.' },
];
const CK = {}; CHECKS.forEach((c) => { CK[c.id] = c; });
/* Health's garage test: the boost against the engine speed, the engine oil held within 5 °C. */
const TEST = { x: 'rpm', y: 'boost', hold: 'oil', band: 5 };
const TYPICAL_X = { pull: 250, ratio: 80, boost: 250, warm: 85, steer: 1 };

class Diag {
    constructor(o) {
        o = o || {};
        this.fs = o.fs; this.dir = o.dir; this.demo = !!o.demo; this.log = o.log || { info() {}, warn() {} };
        this.A = new Analyser({ channels: CHANNELS, checks: CHECKS, window: 60000 });
        this.pending = []; this.caught = [];
        this.test = null; this.tests = []; this.healthy = null; this.healthyAt = null; this.lastT = 0; this.savedAt = 0;
        if (!this.demo && this.fs && this.dir) this._load();
    }

    _file(n) { return path.join(this.dir, n); }
    _load() {
        const s = Keep.load(this.fs, this._file('diagnose.json'), Date.now()).data;
        if (s) {
            this.A.restore(s.analyser);
            this.healthy = s.healthy && typeof s.healthy === 'object' ? s.healthy : null;
            this.healthyAt = isNum(s.healthyAt) ? s.healthyAt : null;
            this.tests = Array.isArray(s.tests) ? s.tests.filter((x) => x && Array.isArray(x.points)) : [];
        }
        const c = Keep.load(this.fs, this._file('diagnose-caught.json'), Date.now()).data;
        this.caught = c && Array.isArray(c.caught) ? c.caught.filter((x) => x && x.data && Array.isArray(x.movers)) : [];
    }
    _write(n, o) {
        if (this.demo || !this.fs || !this.dir) return;
        try { Keep.write(this.fs, this._file(n), JSON.stringify(o)); } catch (e) { this.log.warn('diagnose: ' + n + ': ' + (e && e.message)); }
    }
    /** The learned lines, the healthy baseline and the tests. */
    save(now) {
        this._write('diagnose.json', { v: 1, analyser: this.A.snapshot(), healthy: this.healthy, healthyAt: this.healthyAt, tests: this.tests });
        this.A.learnt = 0; this.savedAt = now || this.lastT;
    }
    _saveCaught() { this._write('diagnose-caught.json', { v: 1, caught: this.caught }); }

    sample(v) {
        const t = v.t, s = Object.assign({}, v);
        if (isNum(v.steer) && isNum(v.speed)) s.turn = v.steer * v.speed * v.speed / 10000;   // what the steering asks for, at this speed
        const n0 = this.A.events.length, last = n0 ? this.A.events[n0 - 1] : null;
        this.A.push(t, s);
        // a new anomaly: its 30 s are taken 5 s after it began (what moved first needs the time before it)
        const evs = this.A.events, from = last ? evs.indexOf(last) + 1 : 0;
        for (let i = from; i < evs.length; i++) this.pending.push({ ev: evs[i], due: evs[i].t0 + CAPTURE_AFTER });
        this.pending = this.pending.filter((p) => { if (t < p.due) return true; this._capture(p.ev, t); return false; });
        if (this.test) this._testSample(s);
        this.lastT = t;
        // the lines: saved at most every 5 min, and only when something was learned
        if (!this.demo && this.A.learnt && t - this.savedAt >= SAVE_MS) this.save(t);
    }

    _capture(ev, now) {
        const t0 = ev.t0 - CAPTURE_BACK, t1 = Math.min(now, ev.t0 + CAPTURE_AFTER), data = {};
        CHANNELS.forEach((c) => { data[c.id] = this.A.series(c.id, t0, t1).filter((p, i) => i % 2 === 0).map((p) => [p[0] - ev.t0, Math.round(p[1] * 1000) / 1000]); });
        const movers = this.A.firstMovers(ev.t0 + 1000, CAPTURE_BACK).filter((m) => m.at !== null).map((m) => ({ kind: m.kind, id: m.id, at: m.at - ev.t0 }));
        const ck = CK[ev.check];
        const item = { id: ev.id, check: ev.check, name: ck ? ck.name : 'Freeze', t: ev.t0, peakZ: ev.peakZ, bucket: ev.bucket, repeat: ev.repeat, times: ev.times, data, movers };
        this.caught.push(item);
        while (this.caught.length > CAUGHT_MAX) this.caught.shift();
        const first = movers.find((m) => m.kind === 'check');
        this.log.info('diagnose: ' + item.name + ' (' + item.bucket + ', ' + ev.peakZ.toFixed(1) + ' spreads)' + (first ? ', first off: ' + first.id : '') + (ev.repeat ? ', repeats' : ''));
        this._saveCaught();
        return item;
    }

    /** Freeze: the last 30 s as an item of its own (a moment the driver noticed, not one Health found). */
    freeze(t) {
        const ev = { id: 'F' + t, check: 'freeze', t0: t - 1000, peakZ: 0, bucket: 'you pressed Freeze', repeat: false, times: 1 };
        const it = this._capture(ev, t);
        it.name = 'Freeze';
        return it;
    }

    /* ---------- garage tests ---------- */
    testStart(o) {
        const hold = o.hold && o.hold !== 'none' ? { id: o.hold, start: this.A.last(o.hold), band: o.band, broke: null } : null;
        const n = this.tests.reduce((m, x) => Math.max(m, isNum(x.n) ? x.n : 0), this.tests.length) + 1;   // never a number twice, also after the oldest went
        this.test = { x: o.x, y: o.y, hold, points: [], t0: this.lastT, n, name: 'Test ' + n };
    }
    _testSample(v) {
        const T = this.test, x = v[T.x], y = v[T.y];
        if (isNum(x) && isNum(y) && T.points.length < 3000) T.points.push([Math.round(x * 100) / 100, Math.round(y * 1000) / 1000]);
        if (T.hold && isNum(T.hold.start) && isNum(v[T.hold.id]) && Math.abs(v[T.hold.id] - T.hold.start) > T.hold.band && !T.hold.broke) {
            T.hold.broke = { at: v.t - T.t0, value: v[T.hold.id] };
            this.log.info('diagnose: test hold broken: ' + T.hold.id + ' ' + v[T.hold.id]);
        }
    }
    /** The test ends; kept when it has 10 points or more (returned), else dropped (null). */
    testStop(now) {
        const T = this.test;
        this.test = null;
        if (!T || T.points.length < 10) return null;
        T.ms = this.lastT - T.t0; T.at = now || Date.now();
        this.tests.push(T);
        while (this.tests.length > TESTS_MAX) this.tests.shift();
        this.save(now);
        return T;
    }
    /** The last test and the one before it of the same input and response, compared. */
    lastTwo() {
        const l = this.tests;
        if (l.length < 2) return null;
        const b = l[l.length - 1], a = l.slice(0, -1).reverse().find((x) => x.x === b.x && x.y === b.y);
        return a ? { a, b, cmp: compareTests(a, b, 8, true) } : null;
    }

    /* ---------- healthy baseline and drift ---------- */
    saveHealthy(now) { this.healthy = this.A.healthy(); this.healthyAt = now; this.save(now); }
    drift() { return this.healthy ? this.A.drift(this.healthy, TYPICAL_X) : []; }

    /** What Health says, most important first. */
    findings() {
        const out = [], seen = {};
        this.caught.slice().reverse().forEach((c) => {
            const key = c.check + '|' + c.bucket;
            if (c.check === 'freeze' || seen[key]) return;
            seen[key] = true;
            const ck = CK[c.check], m = c.movers.find((x) => x.kind === 'check');
            const n = this.caught.filter((x) => x.check === c.check && x.bucket === c.bucket).length;
            out.push({ level: n >= 3 ? 'bad' : 'warm', check: c.check,
                text: (ck ? ck.name : c.check) + ', ' + c.bucket + ': ' + (n >= 3 ? 'happened ' + n + ' times' : n === 2 ? 'happened twice' : 'happened once')
                    + (m && CK[m.id] ? '. First off its usual line: ' + CK[m.id].name.toLowerCase() : '') + '.' });
        });
        this.drift().filter((d) => Math.abs(d.spreads) >= 2).forEach((d) => {
            out.push({ level: 'warm', check: d.check, text: CK[d.check].name + ' moved ' + Math.abs(d.spreads).toFixed(1) + ' spreads from the healthy baseline (slow drift).' });
        });
        const lt = this.lastTwo();
        if (lt && CH[lt.b.x] && CH[lt.b.y]) out.push({ level: lt.cmp.verdict === 'worse' ? 'warm' : 'ok', text: lt.b.name + ' against ' + lt.a.name + ' (' + CH[lt.b.y].name.toLowerCase() + ' by ' + CH[lt.b.x].name.toLowerCase() + '): ' + lt.cmp.verdict + '.' });
        const rank = { bad: 0, warm: 1, ok: 2 };
        return out.sort((a, b) => rank[a.level] - rank[b.level]);
    }

    /** What the Diagnose page draws. */
    view(now) {
        const checks = CHECKS.map((c) => {
            const s = this.A.state(c.id);
            return { id: c.id, name: c.name, short: c.short, hint: c.hint, level: s.level, bucket: s.bucket || null, n: s.n || 0,
                expected: isNum(s.expected) ? s.expected : null, actual: isNum(s.actual) ? s.actual : null, z: isNum(s.z) ? s.z : null, unit: CH[c.y] ? CH[c.y].unit : '' };
        });
        const lt = this.lastTwo();
        return { at: now, checks, caught: this.caught.slice().reverse(), findings: this.findings(), drift: this.drift(),
            healthyAt: this.healthyAt, test: this.test ? { x: this.test.x, y: this.test.y, points: this.test.points.length, hold: this.test.hold } : null,
            tests: this.tests.length, lastTwo: lt ? { a: lt.a.name, b: lt.b.name, verdict: lt.cmp.verdict } : null,
            learning: checks.every((c) => c.level !== 'ok' && c.level !== 'odd'), demo: this.demo };
    }
}

/** A mover's name for the page: a check by its name, a channel by its own. */
function moverName(m) { return m.kind === 'check' ? (CK[m.id] ? CK[m.id].name : m.id) + ' off its line' : CH[m.id] ? CH[m.id].name : m.id; }

/* ---------- the made-up drive (Demo data on) ---------- */

/*
 * A 50 s loop from a fixed start, so the same seconds always look the same: cruise, a pull through the gears, lift, a
 * stop, corners. Every second loop the pull goes wrong on purpose: the boost falls away first, half a second later the
 * car pulls less (forward g) while the engine still reports the torque of a normal pull. That is what Diagnose is for.
 */
const RATIOS = [0, 4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67];
const FINAL = 3.15, R = 0.335, MASS = 1650, G0 = 9.80665, LOOP = 50;
const rpmFor = (kmh, g) => (kmh / 3.6) / (R * 2 * Math.PI) * 60 * RATIOS[g] * FINAL;
class Drive {
    constructor(t0) { this.t0 = t0; this.t = t0; this.v = 50; this.gear = 3; this.coolant = 22; this.oil = 14; this.soc = 84; }
    plan(s, v) {
        if (s < 8) return { acc: 0.6 * Math.sin(s * 0.8), steer: 4 * Math.sin(s), pull: false };
        if (s < 18) return { acc: Math.max(2, 12 - 0.07 * v), steer: 2, pull: true };
        if (s < 24) return { acc: -1.5, steer: 0, pull: false };
        if (s < 28) return { acc: -20, steer: 0, pull: false, brake: true };
        if (s < 44) return { acc: 0.3 * Math.sin(s), steer: 32 * Math.sin((s - 28) / 2.5), pull: false };
        return { acc: (50 - v) / Math.max(0.6, 50 - s), steer: 0, pull: false };
    }
    step(t) { let out = null; while (this.t < t) { this.t += 100; out = this._tick(); } return out || this._tick(true); }
    _tick(still) {
        const sec = (this.t - this.t0) / 1000, s = sec % LOOP, loop = Math.floor(sec / LOOP);
        const p = this.plan(s, this.v), dt = still ? 0 : 0.1;
        const bad = loop % 2 === 1 && s >= 10 && s < 14;
        const accOk = p.acc, acc = bad && s >= 10.5 ? accOk * 0.35 : accOk;
        this.v = Math.max(0, this.v + acc * dt);
        const rpm0 = rpmFor(this.v, this.gear);
        if (rpm0 > (p.pull ? 5600 : 2600) && this.gear < 8) this.gear++;
        else if (rpm0 < 1300 && this.gear > 1) this.gear--;
        const v = this.v / 3.6, need = accOk / 3.6 + 0.00042 * v * v + 0.12;
        const torque = p.brake ? 20 : Math.max(30, Math.min(460, need * MASS * R / (RATIOS[this.gear] * FINAL)));
        let boost = Math.max(0, (torque - 30) * 0.0034);
        if (bad) boost *= s < 10.4 ? 1 - (s - 10) * 1.1 : 0.55;
        const rpm = Math.max(780, rpmFor(this.v, this.gear));
        if (!still) {
            this.coolant += (90 - this.coolant) * 0.004; this.oil += (Math.min(this.coolant + 12, 104) - this.oil) * 0.003;
            this.soc += (85 - this.soc) * 0.001;
        }
        const gLat = (v * v) * (p.steer * Math.PI / 180 / 15) / 2.8 / G0;
        return { t: this.t, rpm, speed: this.v, gLong: acc / 3.6 / G0, gLat, torque, boost, kW: torque * rpm / 9549,
            oil: this.oil, coolant: this.coolant, outside: 6, soc12: this.soc, steer: p.steer, gear: this.gear };
    }
}

/* Learned once on 400 s of the made-up drive, then stepped to the time asked; a healthy baseline after 120 s and two
 * tests, so every part of the page has something. Never saved. */
let demoState = null;
function demoDiag(now) {
    if (!demoState || now < demoState.d.lastT) {
        const t0 = now - 400000, drive = new Drive(t0), d = new Diag({ demo: true });
        for (let t = t0; t < now; t += 100) { d.sample(drive.step(t)); if (t - t0 === 120000) d.saveHealthy(t); }
        const mk = (name, f, at) => { const T = { x: 'rpm', y: 'boost', name, points: [], ms: 20000, at, hold: { id: 'oil', start: 96, band: 5, broke: null } };
            for (let r = 1500; r <= 6000; r += 25) T.points.push([r, Math.max(0, Math.min(1.3, (r - 1300) / 2600 * 1.25 * f) + 0.04 * Math.sin(r / 97))]); return T; };
        d.tests = [mk('Test 1', 0.86, now - 3 * 86400000), mk('Test 2', 1, now - 3600000)];
        demoState = { d, drive };
    }
    // every 100 ms tick since the last frame, at most the last 30 s (a page left for long jumps ahead)
    const s = demoState;
    for (let t = Math.max(s.d.lastT + 100, now - 30000); t <= now; t += 100) s.d.sample(s.drive.step(t));
    return s.d;
}

module.exports = { Diag, Analyser, Ring, Line, compareTests, binTest, CHANNELS, CHECKS, CH, CK, TEST, Drive, demoDiag, moverName,
    Z_ODD, Z_OK, HOLD_MS, LEARN_N, CAUGHT_MAX };

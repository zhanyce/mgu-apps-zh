// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Compare, a developer page (off by default, Settings, Developer page): find what a switch, a button or a setting in
 * the car changes. Read only: it listens, and asks with service 22 only through Health's read path.
 *
 * Signal Hunter (T201, I141): every field Health already listens to, flattened to its leaves. Start, keep still for
 * 10 s (what changes then is noise), then do something in the car and tap Mark: the fields that changed from 25 s
 * before the mark to 15 s after it are listed, the noise left out.
 *
 * Body controller finder (T308, I233): 22 DA5F and 22 E3D1 (the two LIN buses' ambient modules) and every identifier
 * Learn found, read every 4 s while the page runs. Learn asks the body controller and the seat modules for every
 * identifier in 4000 to 4FFF and D000 to EFFF, eight a request; a request with a positive answer is asked again one
 * by one, and those that answer are kept. It is resumable and goes on where it stopped. Snapshot ON and OFF (two of
 * each) list the identifiers constant within each group and different between them. D071 is never asked.
 *
 *   new Hunter()                .run(now) .stop() .feed(id, value, now) .mark(now) .changes(mark, now) .noiseCount()
 *   compare({ on: [snap], off: [snap] })  -> [{ key, on, off }]   snap: { 'unit:did': 'hex' }
 *   learn: newLearn(), learnNext(state) -> { unit, ids } | null, learnBatch(state, unit, ids, reply, singles) -> state
 */

const QUIET_MS = 10000, BEFORE_MS = 25000, AFTER_MS = 15000;
const HIST_MAX = 120;           // changes kept per field
const FIELDS_MAX = 3000;        // fields kept at all
const MARKS_MAX = 10;
const LIST_MAX = 40;

/** A value as leaves: { 'a.b': v } for an object, { '': v } for a plain value. */
function leaves(v, pre, out, depth) {
    out = out || {}; pre = pre || ''; depth = depth || 0;
    if (v !== null && typeof v === 'object' && depth < 6) {
        const ks = Array.isArray(v) ? v.map((x, i) => i) : Object.keys(v);
        if (!ks.length) out[pre] = Array.isArray(v) ? '[]' : '{}';
        ks.slice(0, 64).forEach((k) => leaves(v[k], pre ? pre + '.' + k : String(k), out, depth + 1));
    } else out[pre] = v === undefined ? 'undefined' : typeof v === 'number' || typeof v === 'boolean' || v === null ? v : String(v).slice(0, 60);
    return out;
}

class Hunter {
    constructor() { this.reset(); }
    reset() { this.start = null; this.last = {}; this.hist = {}; this.noise = {}; this.marks = []; this.n = 0; }
    get running() { return this.start != null; }
    run(now) { this.reset(); this.start = now; }
    stop() { this.start = null; }
    /** One signal's value (id: its service and field). */
    feed(id, v, now) {
        if (!this.running) return;
        const l = leaves(v);
        Object.keys(l).forEach((k) => {
            const key = k ? id + '.' + k : id, x = l[k];
            if (!(key in this.last)) {
                if (this.n >= FIELDS_MAX) return;
                this.n++;
                this.last[key] = x;
                return;
            }
            if (this.last[key] === x) return;
            const h = this.hist[key] || (this.hist[key] = []);
            h.push([now, this.last[key], x]);
            if (h.length > HIST_MAX) h.shift();
            this.last[key] = x;
            if (now - this.start < QUIET_MS) this.noise[key] = true;
        });
    }
    quiet(now) { return this.running && now - this.start < QUIET_MS; }
    noiseCount() { return Object.keys(this.noise).length; }
    fields() { return this.n; }
    mark(now) {
        if (!this.running || this.quiet(now)) return false;
        this.marks.push(now);
        if (this.marks.length > MARKS_MAX) this.marks.shift();
        return true;
    }
    /** What changed around a mark, the noise left out: [{ key, from, to, at (ms from the mark), times }], nearest first. */
    changes(mark, now) {
        const out = [];
        Object.keys(this.hist).forEach((key) => {
            if (this.noise[key]) return;
            const inWin = this.hist[key].filter((c) => c[0] >= mark - BEFORE_MS && c[0] <= mark + AFTER_MS);
            if (!inWin.length) return;
            const first = inWin[0], lastC = inWin[inWin.length - 1];
            if (first[1] === lastC[2] && inWin.length > 1) return;         // went and came back: not what switched
            const near = inWin.reduce((b, c) => (Math.abs(c[0] - mark) < Math.abs(b[0] - mark) ? c : b), inWin[0]);
            out.push({ key: key, from: first[1], to: lastC[2], at: near[0] - mark, times: inWin.length });
        });
        out.sort((a, b) => Math.abs(a.at) - Math.abs(b.at) || (a.key < b.key ? -1 : 1));
        return { list: out.slice(0, LIST_MAX), more: Math.max(0, out.length - LIST_MAX), waiting: now < mark + AFTER_MS };
    }
}

/* ---------- the body controller finder (T308) ---------- */

const BDC = 0x40;
/** The two LIN buses' ambient light modules, read every 4 s (I233). */
const LIN_DIDS = [0xDA5F, 0xE3D1];
const POLL_MS = 4000;
const LEARN_UNITS = [0x40, 0x6D, 0x6E, 0x6F];
const LEARN_RANGES = [[0x4000, 0x4FFF], [0xD000, 0xEFFF]];
const BATCH = 8;
/** Never asked: the wheel heating's write identifier (I321). */
const NEVER = [0xD071];
const SILENT_MAX = 3;           // a unit that does not answer this many batches in a row is left out

const hex2 = (b) => ('0' + b.toString(16).toUpperCase()).slice(-2);
const hex4 = (d) => ('000' + d.toString(16).toUpperCase()).slice(-4);
const keyOf = (unit, did) => hex2(unit) + ':' + hex4(did);

function newLearn() { return { u: 0, next: LEARN_RANGES[0][0], found: {}, silent: 0, absent: [], asked: 0, done: false }; }
function rangeTotal() { return LEARN_RANGES.reduce((n, r) => n + r[1] - r[0] + 1, 0); }
/** The next batch to ask, or null when every unit was learned. */
function learnNext(st) {
    while (st.u < LEARN_UNITS.length) {
        const unit = LEARN_UNITS[st.u];
        if (st.absent.indexOf(unit) >= 0) { st.u++; st.next = LEARN_RANGES[0][0]; continue; }
        const ids = [];
        let d = st.next;
        while (ids.length < BATCH) {
            const r = LEARN_RANGES.find((x) => d >= x[0] && d <= x[1]);
            if (!r) {
                const nr = LEARN_RANGES.find((x) => x[0] > d);
                if (!nr) break;
                d = nr[0];
                continue;
            }
            if (NEVER.indexOf(d) < 0) ids.push(d);
            d++;
        }
        if (ids.length) return { unit: unit, ids: ids, after: d };
        st.u++; st.next = LEARN_RANGES[0][0];
    }
    st.done = true;
    return null;
}
/**
 * Takes in one batch: reply to the batch (62: some answered, 7F: none, null: no answer), singles: { did: reply } for
 * the batch's identifiers asked one by one after a 62 (or null when not asked). Returns the state.
 */
function learnBatch(st, b, reply, singles) {
    if (reply == null) {
        st.silent++;
        if (st.silent >= SILENT_MAX) { st.absent.push(b.unit); st.u++; st.next = LEARN_RANGES[0][0]; st.silent = 0; }
        return st;
    }
    st.silent = 0;
    st.asked += b.ids.length;
    if (reply[0] === 0x62 && singles) {
        b.ids.forEach((d) => {
            const r = singles[d];
            if (r && r[0] === 0x62 && r[1] === (d >> 8) && r[2] === (d & 0xFF)) {
                const f = st.found[b.unit] || (st.found[b.unit] = []);
                if (f.indexOf(d) < 0) f.push(d);
            }
        });
    }
    st.next = b.after;
    return st;
}
function learnProgress(st) {
    if (!st) return 0;
    if (st.done) return 1;
    const per = rangeTotal(), unit = Math.min(st.u, LEARN_UNITS.length);
    const inUnit = LEARN_RANGES.reduce((n, r) => n + Math.max(0, Math.min(st.next, r[1] + 1) - r[0]), 0);
    return Math.min(1, (unit * per + inUnit) / (LEARN_UNITS.length * per));
}
function learnedCount(st) { return st ? Object.keys(st.found).reduce((n, u) => n + st.found[u].length, 0) : 0; }
/** What the finder reads each round: [{ unit, dids }]: the LIN modules on the body controller, then what Learn found. */
function pollPlan(st) {
    const by = {};
    by[BDC] = LIN_DIDS.slice();
    if (st) Object.keys(st.found).forEach((u) => { const a = by[u] || (by[u] = []); st.found[u].forEach((d) => { if (a.indexOf(d) < 0 && NEVER.indexOf(d) < 0) a.push(d); }); });
    return Object.keys(by).map((u) => ({ unit: Number(u), dids: by[u] }));
}
/** A snapshot from { unit: { did: reply } }: { 'unit:did': 'hex' } of the answers only. */
function snapshot(got) {
    const out = {};
    Object.keys(got || {}).forEach((u) => Object.keys(got[u] || {}).forEach((d) => {
        const r = got[u][d];
        if (r && r[0] === 0x62 && r.length > 3) out[keyOf(Number(u), Number(d))] = r.slice(3).map(hex2).join(' ');
    }));
    return out;
}
/** The identifiers constant within ON, constant within OFF and different between them (two snapshots of each). */
function compare(s) {
    if (!s || !s.on || !s.off || s.on.length < 2 || s.off.length < 2) return null;
    const keys = Object.keys(s.on[0]);
    const same = (list, k) => list.every((x) => x[k] === list[0][k]);
    return keys.filter((k) => s.on.every((x) => k in x) && s.off.every((x) => k in x) && same(s.on, k) && same(s.off, k) && s.on[0][k] !== s.off[0][k])
        .map((k) => ({ key: k, on: s.on[0][k], off: s.off[0][k] }));
}

/** The demo's page: made up, shown only with Demo data on. */
function demo(now) {
    return { running: true, quiet: false, quietLeft: 0, fields: 412, noise: 37, mark: now - 6000, marks: 1, demo: true,
        changes: { list: [
            { key: 'ClimateMaster.statusSeatHeatingDriver.level', from: 0, to: 2, at: 400, times: 1 },
            { key: 'VehicleInformation.statusLightSwitch.positionLightSwitch', from: 'AUTO', to: 'OFF', at: -1800, times: 1 }], more: 0, waiting: true },
        lin: { '40:DA5F': '01 12 FF 80 40 00 00 00 00 00', '40:E3D1': '02 34 00 00 FF 40 00 00 00 00' }, at: now - 1000,
        learning: false, learn: 0.25, learned: 18, learnDone: false, absent: [], snaps: { on: 2, off: 2 },
        found: [{ key: '40:4A12', on: '01', off: '00' }, { key: '6D:D714', on: '02 22 37 1F 28 00 00 00', off: '00 12 00 12 00 00 00 00' }] };
}

module.exports = { Hunter, leaves, demo, QUIET_MS, BEFORE_MS, AFTER_MS, BDC, LIN_DIDS, POLL_MS, LEARN_UNITS, LEARN_RANGES, BATCH, NEVER,
    newLearn, learnNext, learnBatch, learnProgress, learnedCount, rangeTotal, pollPlan, snapshot, compare, keyOf };

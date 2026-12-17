// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Before and after (T546, I454): the drives before a change the driver marked (a new part, a tune, other oil) and the
 * drives after it, compared metric by metric. A change counts only when it is above the normal spread of the drives
 * before, so one hot day is not called a change. What depends on traffic (fuel use, average speed) only says Changed
 * or Same, never numbers that would look like a result of the change.
 *
 *   const d = new DriveLog({ file, log });   file null: in memory only (the demo)
 *   d.feed(t, v)        every tick: t ms, v the model's values (speed km/h, rpm, oil, coolant, intake, charge, boost, fuelRate)
 *   d.press(t)          the Mark a change button: 'again' (press again within 5 s) or 'marked'
 *   d.armed(t)          a first press waits for the second
 *   d.mark(t)           a change at t
 *   d.compare()         { reason, mark, before, after, rows } (rows null with a reason when there is not enough)
 *   d.stop()            the drive going on ends now
 *
 * A drive starts over 5 km/h and ends after the engine was off (rpm 0, or nothing came) for 2 minutes. Only the peaks
 * actually seen are kept, never a made up one; a drive with less than 3 minutes of driving is dropped. The newest 30
 * drives and the marks are kept in datalog_drives.json, written at a drive's end, on a mark, and while a long drive
 * stands with the engine off at most once in 5 minutes, so a drive cut short by the head unit going off is kept.
 *
 * Node 8. Only times and numbers, no car and no screen in here.
 */
const fs = require('fs');
const SV = require('./saver');   // never written while a measurement runs (T700)

const START_KMH = 5, RUN_RPM = 300, OFF_MS = 120000, MIN_MOVE_MS = 180000, KEEP = 30, MARKS = 10;
const PRESS_MS = 5000, BEFORE_N = 5, BEFORE_MIN = 3, AFTER_N = 5, OPEN_SAVE_MS = 300000, STEP_MAX = 1000;

/** The engine metrics, as a drive's peak: [key, label, floor of the normal spread, the range a reading must be in]. */
const ENGINE = [
    ['oil', 'Oil temperature, peak', 1, -40, 180],
    ['coolant', 'Coolant, peak', 1, -40, 150],
    ['intake', 'Intake air, peak', 1, -40, 120],
    ['charge', 'Charge air, peak', 1, -40, 150],
    ['boost', 'Boost, peak', 0.02, -1, 4],
];
/** What depends on traffic more than on the car: only Changed or Same. fuel l/100 km, speed km/h over the drive. */
const TRAFFIC = [
    ['fuel', 'Fuel use (depends on traffic)', 0.3],
    ['speed', 'Average speed (depends on traffic)', 2],
];

const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const round = (x, d) => Math.round(x * Math.pow(10, d)) / Math.pow(10, d);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

class DriveLog {
    constructor(o) {
        this.o = o || {};
        this.drives = []; this.marks = [];
        this.cur = null; this.lastT = null; this.offAt = null; this.armAt = null; this.savedAt = 0;
        if (this.o.file) {
            try {
                const j = JSON.parse(fs.readFileSync(this.o.file, 'utf8')) || {};
                this.drives = (j.drives || []).filter(ok);
                this.marks = (j.marks || []).filter((x) => num(x) !== null);
                // a drive the head unit cut short (saved while it stood): kept as it was
                if (ok(j.open)) this.drives.push(j.open);
                this.drives.sort((a, b) => a.start - b.start);
                this.drives = this.drives.slice(-KEEP);
            } catch (e) { /* none yet */ }
        }
    }

    feed(t, v) {
        v = v || {};
        // nothing came for 2 minutes, or the clock went back: the drive ended with its last sample
        if (this.lastT !== null && (t - this.lastT > OFF_MS || t < this.lastT)) { if (this.cur) this._end(); this.lastT = null; }
        const dt = this.lastT === null ? 0 : Math.min(STEP_MAX, t - this.lastT);
        this.lastT = t;
        const speed = num(v.speed), rpm = num(v.rpm);
        if (!this.cur) {
            if (speed === null || speed <= START_KMH) return;
            this.cur = { start: t, end: t, moveMs: 0, km: 0, kmF: 0, litres: 0, peak: {} };
            this.offAt = null;
        }
        const d = this.cur;
        // the engine runs when it turns; without revs, when the car rolls
        const running = rpm !== null ? rpm >= RUN_RPM : speed !== null && speed > 0.5;
        if (running) { this.offAt = null; d.end = t; }
        else if (this.offAt === null) {
            this.offAt = t;
            if (this.o.file && d.moveMs >= MIN_MOVE_MS && t - this.savedAt >= OPEN_SAVE_MS) this._save();
        }
        if (this.offAt !== null && t - this.offAt >= OFF_MS) { this._end(); return; }
        if (speed !== null && dt > 0) {
            d.km += speed * dt / 3600000;
            if (speed > START_KMH) d.moveMs += dt;
            const fr = num(v.fuelRate);
            if (fr !== null && fr >= 0) { d.kmF += speed * dt / 3600000; d.litres += fr * dt / 3600000; }
        }
        ENGINE.forEach((e) => {
            const x = num(v[e[0]]);
            if (x !== null && x >= e[3] && x <= e[4] && (d.peak[e[0]] === undefined || x > d.peak[e[0]])) d.peak[e[0]] = x;
        });
    }

    /** The drive going on as it would be kept (null: too short, or none). */
    _record(d) {
        if (!d || d.moveMs < MIN_MOVE_MS) return null;
        const r = { start: d.start, end: d.end, min: round(d.moveMs / 60000, 1), km: round(d.km, 1), peak: {} };
        Object.keys(d.peak).forEach((k) => { r.peak[k] = round(d.peak[k], k === 'boost' ? 3 : 1); });
        const h = (d.end - d.start) / 3600000;
        if (h > 0) r.speed = round(d.km / h, 1);
        // fuel per 100 km only over the stretch the fuel rate came, from 1 km on
        if (d.kmF >= 1) r.fuel = round(d.litres / d.kmF * 100, 2);
        return r;
    }
    _end() {
        const r = this._record(this.cur);
        this.cur = null; this.offAt = null;
        if (!r) return null;
        this.drives.push(r);
        while (this.drives.length > KEEP) this.drives.shift();
        this._save();
        return r;
    }
    /** The drive going on ends now (the app stops). */
    stop() { return this.cur ? this._end() : null; }

    /** The Mark a change button: a first press waits, a second within 5 s marks the change. */
    press(t) {
        if (this.armed(t)) { this.armAt = null; this.mark(t); return 'marked'; }
        this.armAt = t;
        return 'again';
    }
    armed(t) { return this.armAt !== null && t >= this.armAt && t - this.armAt <= PRESS_MS; }
    mark(t) {
        this.marks.push(t);
        while (this.marks.length > MARKS) this.marks.shift();
        this._save();
    }
    /** The newest mark, or null. */
    lastMark() { return this.marks.length ? this.marks[this.marks.length - 1] : null; }

    /**
     * The drives before the newest mark (the newest 5, at least 3) and after it (at least 1), metric by metric. A drive
     * still going on at the mark is on neither side. Engine rows: { key, label, before, after, spread, changed }, the
     * means of the peaks and half of the before drives' range (at least the metric's floor). Traffic rows: { key,
     * label, traffic: true, changed } and no numbers.
     */
    compare() {
        const mark = this.lastMark(), out = { reason: null, mark: mark, before: 0, after: 0, rows: null };
        if (mark === null) { out.reason = 'Mark a change first'; return out; }
        const before = this.drives.filter((d) => d.end <= mark).slice(-BEFORE_N), after = this.drives.filter((d) => d.start >= mark).slice(-AFTER_N);
        out.before = before.length; out.after = after.length;
        if (before.length < BEFORE_MIN) { out.reason = 'Needs ' + BEFORE_MIN + ' drives before the mark'; return out; }
        if (!after.length) { out.reason = 'Drive once after the mark'; return out; }
        const of = (ds, get) => ds.map(get).filter((x) => num(x) !== null);
        const judge = (get, floor) => {
            const b = of(before, get), a = of(after, get);
            if (b.length < BEFORE_MIN || !a.length) return null;
            const bm = mean(b), am = mean(a), spread = Math.max(floor, (Math.max.apply(null, b) - Math.min.apply(null, b)) / 2);
            return { before: bm, after: am, spread: spread, changed: Math.abs(am - bm) > spread + 1e-9 };
        };
        const rows = [];
        ENGINE.forEach((e) => {
            const j = judge((d) => d.peak && d.peak[e[0]], e[2]);
            if (j) rows.push(Object.assign({ key: e[0], label: e[1], traffic: false }, j));
        });
        TRAFFIC.forEach((e) => {
            const j = judge((d) => d[e[0]], e[2]);
            if (j) rows.push({ key: e[0], label: e[1], traffic: true, changed: j.changed });
        });
        if (!rows.length) { out.reason = 'No value seen on both sides of the mark'; return out; }
        out.rows = rows;
        return out;
    }

    _save() {
        if (!this.o.file) return;
        this.savedAt = this.lastT || 0;
        try {
            SV.saver.write(this.o.file, JSON.stringify({ v: 1, drives: this.drives, marks: this.marks, open: this._record(this.cur) }), { whole: true });
        } catch (e) { if (this.o.log) this.o.log.warn('drives: ' + e.message); }
    }
}
function ok(d) { return !!d && typeof d === 'object' && num(d.start) !== null && num(d.end) !== null && d.end >= d.start; }

/**
 * The demo's drives (in memory only, the demo is marked DEMO): five before a mark two days ago and two after it, the
 * boost peak higher after it as a new map would make it, the rest within their spread. An electric car: speed only.
 */
function seedDemo(log, t, car) {
    const day = 86400000, eng = !(car && car.engine === false), bo = car && num(car.boost) > 0.3 ? car.boost : 1.4;
    const mk = (i, oil, cool, intake, charge, boost, speed) => {
        const start = t - i * day, r = { start: start, end: start + 25 * 60000, min: 21, km: round(speed * 25 / 60, 1), peak: {}, speed: speed };
        if (eng) r.peak = { oil: oil, coolant: cool, intake: intake, charge: charge, boost: round(boost, 3) };
        return r;
    };
    log.drives = [mk(9, 107, 101, 31, 44, bo - 0.03, 52), mk(8, 111, 103, 34, 47, bo - 0.01, 61), mk(7, 104, 100, 28, 41, bo - 0.04, 48),
        mk(6, 109, 102, 33, 46, bo - 0.02, 57), mk(5, 112, 103, 35, 48, bo, 55), mk(1.5, 108, 102, 32, 45, bo + 0.15, 70), mk(0.5, 110, 101, 34, 46, bo + 0.14, 74)];
    log.marks = [t - 2 * day];
}

module.exports = { DriveLog, seedDemo, ENGINE, TRAFFIC, PRESS_MS, OFF_MS, MIN_MOVE_MS, KEEP };

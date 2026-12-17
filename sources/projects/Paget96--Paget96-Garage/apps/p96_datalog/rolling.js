// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Rolling times (T117, I101): 100 to 200 and 200 to 250 km/h (60 to 130 and 100 to 150 mph in miles) from any pull,
 * found by the car's speed alone; nothing to arm, no standing start. A try starts when the speed rises through the
 * window's start, and counts when it reaches the window's end within MAX_MS with the speed never falling more than
 * DROP_KMH below its highest (a lift or a brake ends it) and, when the accelerator is read, the pedal at full throttle
 * (a dip under FULL_PCT shorter than LIFT_MS, a gear change, is allowed). Both ends are placed between the two samples
 * around them, as the run timer does. A gap in the samples of a second or more ends the try.
 *
 *   const r = new RollLog({ file, windows: () => [[100, 200], [200, 250]] });
 *   r.sample(t, kmh, pedal, gLong)   every speed sample (t ms, km/h; pedal % and gLong g may be missing)
 *   r.times                          [{ at, from, to, time s, pedal (true: full throttle read all through, false: not
 *                                    read), grade, flatTime s }] newest last, kept in the file (KEEP of them); grade:
 *                                    the road (+ uphill, null unknown), flatTime: the same pull on a flat road (T283),
 *                                    null when the grade is unknown or under 0.3 %
 *   r.best(from, to, limit)          the quickest pull through that window, or null; limit %: a pull on a road falling
 *                                    more than that is no best (the hill pushed too)
 *
 * Node 8. Only numbers, no car and no screen in here. No position is kept.
 */
const fs = require('fs');
const SV = require('./saver');   // never written while a measurement runs (T700)
const M = require('./maths');

const MAX_MS = 30000;          // a pull slower than this through a window is not a rolling time
const DROP_KMH = 2;            // the speed falling this much below its highest ends the try
const FULL_PCT = 90;           // full throttle, as the dyno takes it (dyno.js full)
const LIFT_MS = 1500;          // a pedal under full throttle this long ends the try (a gear change is shorter)
const GAP_MS = 1000;           // samples further apart than this end the try
const KEEP = 50;
const MPH = 1.609344;
/** The windows in km/h: 100 to 200 and 200 to 250 km/h, or 60 to 130 and 100 to 150 mph. */
function windows(miles) { return miles ? [[60 * MPH, 130 * MPH], [100 * MPH, 150 * MPH]] : [[100, 200], [200, 250]]; }

class RollLog {
    constructor(o) {
        this.o = o || {};
        this.times = [];
        if (this.o.file) { try { this.times = (JSON.parse(fs.readFileSync(this.o.file, 'utf8')).times || []).filter((s) => s && typeof s.time === 'number'); } catch (e) { /* none yet */ } }
        this.prev = null; this.tries = {};
    }
    sample(t, kmh, pedal, gLong) {
        if (typeof kmh !== 'number' || !isFinite(kmh)) { this.prev = null; this.tries = {}; return; }
        const p = this.prev, ws = this.o.windows ? this.o.windows() : windows(false);
        this.prev = { t: t, v: kmh };
        if (!p || t <= p.t) return;
        if (t - p.t > GAP_MS) { this.tries = {}; return; }
        const ped = typeof pedal === 'number' && isFinite(pedal) ? pedal : null;
        const g = typeof gLong === 'number' && isFinite(gLong) ? gLong : null;
        ws.forEach((w) => {
            const from = w[0], to = w[1], key = Math.round(from * 10) + '-' + Math.round(to * 10);
            let tr = this.tries[key];
            // the speed rises through the window's start: a try starts between the two samples
            if (!tr && p.v < from && kmh >= from) {
                if (ped !== null && ped < FULL_PCT) return;
                const f = (from - p.v) / (kmh - p.v), t0 = p.t + f * (t - p.t);
                tr = this.tries[key] = { t0: t0, max: kmh, liftT: null, read: ped !== null, slope: new M.SlopeMeter() };
                tr.slope.start(t0, from); tr.slope.feed(t, kmh, g);
            } else if (tr) {
                tr.slope.feed(t, kmh, g);
            }
            if (!tr) return;
            if (kmh < tr.max - DROP_KMH || t - tr.t0 > MAX_MS) { delete this.tries[key]; return; }
            tr.max = Math.max(tr.max, kmh);
            if (ped !== null) {
                tr.read = true;
                if (ped < FULL_PCT) { if (tr.liftT === null) tr.liftT = t; if (t - tr.liftT >= LIFT_MS) { delete this.tries[key]; return; } }
                else tr.liftT = null;
            }
            if (kmh >= to) {
                const f = kmh > p.v ? (to - p.v) / (kmh - p.v) : 1, t1 = p.t + Math.max(0, Math.min(1, f)) * (t - p.t);
                // on a flat road with the grade as it changed along the pull where it is known (T283), else its mean grade
                const time = (t1 - tr.t0) / 1000, grade = tr.slope.grade(), along = flat(from, to, time, grade) === null ? null : tr.slope.flatAlong(from, to);
                const fl = along !== null ? along : flat(from, to, time, grade);
                if (time > 0) this._done({ at: Math.round(t1), from: from, to: to, time: Math.round(time * 100) / 100, pedal: tr.read,
                    grade: grade, flatTime: fl === null ? null : Math.round(fl * 100) / 100 });
                delete this.tries[key];
            }
        });
    }
    _done(s) {
        this.times.push(s);
        while (this.times.length > KEEP) this.times.shift();
        if (this.o.onTime) this.o.onTime(s);
        if (this.o.file) { try { SV.saver.write(this.o.file, JSON.stringify({ v: 1, times: this.times })); } catch (e) { if (this.o.log) this.o.log.warn('rolling: ' + e.message); } }
    }
    /** The quickest pull through a window (km/h, each end matched within 1 km/h), or null. */
    best(from, to, limit) {
        const down = (s) => limit > 0 && typeof s.grade === 'number' && s.grade < -limit / 100 - 1e-9;
        return this.times.filter((s) => Math.abs(s.from - from) < 1 && Math.abs(s.to - to) < 1 && !down(s)).reduce((a, s) => (!a || s.time < a.time ? s : a), null);
    }
}

/**
 * The pull on a flat road (T283): gravity's share along the road put back into the car's acceleration, the same speed
 * change at the flat road's acceleration (as maths.js flatTime does for a run's speed window). null when the grade is
 * unknown, under 0.3 % or the result is not plausible.
 */
function flat(from, to, time, grade) {
    if (typeof grade !== 'number' || !isFinite(grade) || Math.abs(grade) < 0.003 || !(time > 0)) return null;
    const dv = (to - from) / 3.6, af = dv / time + M.G * grade;
    return af > 0.2 ? dv / af : null;
}

module.exports = { RollLog, windows, flat, MAX_MS, DROP_KMH, FULL_PCT, LIFT_MS, GAP_MS, MPH };

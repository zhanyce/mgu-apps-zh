// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Brake tests (T116, I100): the time and the distance from 100 to 0 km/h and from 200 to 0 km/h (60 to 0 and 100 to 0
 * mph in miles), found in any stop by the car's speed alone; nothing to arm. A stop counts when the speed falls through
 * the start speed and reaches a standstill within MAX_MS without rising again on the way down (a lift and a later stop
 * is not a brake test). The start is placed between the two samples around it, as the run timer does.
 *
 *   const b = new BrakeLog({ file, starts: () => [100, 200] });
 *   b.sample(t, kmh, gLong)   every speed sample (t ms, km/h; gLong g, minus while braking, may be missing)
 *   b.press(bar)              the brake pressure now, when the DSC gives it (brakepress.js, T250)
 *   b.stops                   [{ at, from, time s, dist m, peakG, peakBar (the highest brake pressure, null not read),
 *                             grade, flatTime s, flatDist m }] newest last, kept in
 *                             the file (KEEP of them); grade: the road (+ uphill, null unknown), flat*: the same stop on a
 *                             flat road (T283), null when the grade is unknown or under 0.3 %
 *   b.best(from, limit)       the shortest stop from that start speed, or null; limit %: a stop on a road rising more
 *                             than that is no best (the hill braked too)
 *
 * Node 8. Only numbers, no car and no screen in here. No position is kept.
 */
const fs = require('fs');
const SV = require('./saver');   // never written while a measurement runs (T700)
const M = require('./maths');

const MAX_MS = 15000;          // a stop slower than this from the start speed is not a brake test
const STILL_KMH = 1;           // a standstill
const RISE_KMH = 3;            // the speed rising this much on the way down ends the try
const KEEP = 50;
const MPH = 1.609344;
/** The start speeds in km/h: 100 and 200 km/h, or 60 and 100 mph. */
function starts(miles) { return miles ? [60 * MPH, 100 * MPH] : [100, 200]; }

class BrakeLog {
    constructor(o) {
        this.o = o || {};
        this.stops = [];
        if (this.o.file) { try { this.stops = (JSON.parse(fs.readFileSync(this.o.file, 'utf8')).stops || []).filter((s) => s && typeof s.time === 'number'); } catch (e) { /* none yet */ } }
        this.prev = null; this.tries = {};
    }
    sample(t, kmh, gLong) {
        if (typeof kmh !== 'number' || !isFinite(kmh)) { this.prev = null; this.tries = {}; return; }
        const p = this.prev, from = (this.o.starts ? this.o.starts() : starts(false));
        this.prev = { t: t, v: kmh };
        if (!p || t <= p.t) return;
        const g = typeof gLong === 'number' && isFinite(gLong) ? gLong : null;
        from.forEach((s) => {
            const key = String(Math.round(s * 10));
            let tr = this.tries[key];
            // the speed falls through the start speed: a try starts between the two samples
            if (!tr && p.v >= s && kmh < s) {
                const f = (p.v - s) / (p.v - kmh), t0 = p.t + f * (t - p.t);
                tr = this.tries[key] = { from: s, t0: t0, dist: (s + kmh) / 2 / 3.6 * (t - t0) / 1000, min: kmh, peakG: g !== null ? -g : null, lastT: t,
                    slope: new M.SlopeMeter() };
                // the road's grade over the stop, as a run has it (T283, maths.js SlopeMeter)
                tr.slope.start(t0, s); tr.slope.feed(t, kmh, g);
                return;
            }
            if (!tr) return;
            if (kmh > tr.min + RISE_KMH || t - tr.t0 > MAX_MS) { delete this.tries[key]; return; }
            tr.dist += (p.v + kmh) / 2 / 3.6 * (t - p.t) / 1000;
            tr.slope.feed(t, kmh, g);
            tr.min = Math.min(tr.min, kmh);
            if (g !== null) tr.peakG = Math.max(tr.peakG === null ? 0 : tr.peakG, -g);
            if (kmh <= STILL_KMH) {
                // the standstill between the samples, at STILL_KMH
                const f = p.v > kmh ? (p.v - STILL_KMH) / (p.v - kmh) : 1, t1 = p.t + Math.max(0, Math.min(1, f)) * (t - p.t);
                const time = (t1 - tr.t0) / 1000, grade = tr.slope.grade(), fl = flat(s, time, tr.dist, grade);
                this._done({ at: Math.round(t1), from: s, time: Math.round(time * 100) / 100, dist: Math.round(tr.dist * 10) / 10,
                    peakG: tr.peakG === null ? null : Math.round(tr.peakG * 100) / 100,
                    peakBar: typeof tr.peakBar === 'number' ? Math.round(tr.peakBar) : null,
                    grade: grade, flatTime: fl ? Math.round(fl.time * 100) / 100 : null, flatDist: fl ? Math.round(fl.dist * 10) / 10 : null });
                delete this.tries[key];
            }
        });
    }
    /** The brake pressure now (bar, brakepress.js, T250): the highest during each stop going on is kept with it. */
    press(barNow) {
        if (typeof barNow !== 'number' || !isFinite(barNow)) return;
        Object.keys(this.tries).forEach((k) => { const tr = this.tries[k]; tr.peakBar = Math.max(typeof tr.peakBar === 'number' ? tr.peakBar : 0, barNow); });
    }
    _done(s) {
        this.stops.push(s);
        while (this.stops.length > KEEP) this.stops.shift();
        if (this.o.onStop) this.o.onStop(s);
        if (this.o.file) { try { SV.saver.write(this.o.file, JSON.stringify({ v: 1, stops: this.stops })); } catch (e) { if (this.o.log) this.o.log.warn('brakes: ' + e.message); } }
    }
    /** The shortest stop (by distance) from a start speed (km/h, matched within 1 km/h), or null. */
    best(from, limit) {
        const up = (s) => limit > 0 && typeof s.grade === 'number' && s.grade > limit / 100 + 1e-9;
        return this.stops.filter((s) => Math.abs(s.from - from) < 1 && !up(s)).reduce((a, s) => (!a || s.dist < a.dist ? s : a), null);
    }
}

/**
 * The stop on a flat road (T283): gravity's share along the road taken out of the braking. Uphill the hill brakes too,
 * so the flat stop is longer; downhill shorter. At an even braking: time and distance both scale with the braking.
 * null when the grade is unknown, under 0.3 % or the result is not plausible.
 */
function flat(from, time, dist, grade) {
    if (typeof grade !== 'number' || !isFinite(grade) || Math.abs(grade) < 0.003 || !(time > 0)) return null;
    const d = from / 3.6 / time, df = d - M.G * grade;
    return df > 1 ? { time: time * d / df, dist: dist * d / df } : null;
}

module.exports = { BrakeLog, starts, flat, MAX_MS, MPH };

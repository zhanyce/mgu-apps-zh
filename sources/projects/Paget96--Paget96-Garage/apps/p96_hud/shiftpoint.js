// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * shiftpoint.js - a shift point per gear from the torque the car reports (T118, I103). Read only, memory only: what a
 * drive teaches is gone when the app stops.
 *
 * On a full pedal pull (the pedal at FULL % or more, a forward gear held SETTLE_MS, the engine warm) the car's torque
 * is kept per BIN_RPM of revs, and each gear's ratio as revs per km/h. The best moment to shift up from gear g is the
 * first revs r where the pull in the next gear is stronger: torque(r) x ratio(g) < torque(r x ratio(g+1) / ratio(g)) x
 * ratio(g+1). On most engines that never happens before the shift point the app already uses, and nothing changes.
 *
 * It can only move the shift point earlier, never later, and by at most MAX_EARLY rpm. A gear whose next gear was not
 * seen, a gap in the torque curve where the comparison needs it, or too few samples give no point of its own: the
 * shift point the app already uses stands.
 *
 *   const s = new ShiftPoint();
 *   s.feed(t, { pedal, gear, rpm, speed, torque, warm })   each car sample
 *   s.at(gear, shift)   the shift point for this gear: shift, or an earlier rpm the torque supports
 *
 * Node 8.
 */
const FULL = 95;              // the pedal, %, as power.js counts a full pull
const SETTLE_MS = 500;        // a gear held this long before its samples count (the shift's own torque dip is left out)
const BIN_RPM = 250;
const MIN_BIN = 3;            // samples a revs bin needs
const MIN_RATIO = 5;          // samples a gear's ratio needs
const MIN_KMH = 15;           // under this the ratio is not read (clutch, converter)
const RATIO_SPREAD = 0.04;    // a gear's ratio samples further than this from their median are left out
const MAX_EARLY = 1000;       // never more than this under the shift point the app already uses
const STEP_RPM = 50;
const KEEP = 15;              // the newest samples kept per bin and per ratio

const isNum = (x) => typeof x === 'number' && isFinite(x);
const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const push = (a, v) => { a.push(v); if (a.length > KEEP) a.shift(); };

class ShiftPoint {
    constructor() { this.reset(); }
    reset() { this.bins = {}; this.ratios = {}; this.gear = null; this.since = 0; }
    feed(t, d) {
        const x = d || {};
        const full = isNum(t) && isNum(x.pedal) && x.pedal >= FULL && isNum(x.gear) && x.gear >= 1 && x.gear <= 10 &&
            Math.round(x.gear) === x.gear && isNum(x.rpm) && x.rpm > 0 && x.warm === true;
        if (!full) { this.gear = null; return; }
        if (x.gear !== this.gear) { this.gear = x.gear; this.since = t; return; }
        if (t - this.since < SETTLE_MS) return;
        if (isNum(x.torque) && x.torque > 0) push(this.bins[Math.round(x.rpm / BIN_RPM)] || (this.bins[Math.round(x.rpm / BIN_RPM)] = []), x.torque);
        if (isNum(x.speed) && x.speed >= MIN_KMH) push(this.ratios[x.gear] || (this.ratios[x.gear] = []), x.rpm / x.speed);
    }
    /** Revs per km/h in this gear, or null while not known well enough. */
    ratio(g) {
        const a = this.ratios[g];
        if (!a || a.length < MIN_RATIO) return null;
        const m = median(a), ok = a.filter((v) => Math.abs(v - m) <= m * RATIO_SPREAD);
        return ok.length >= MIN_RATIO ? median(ok) : null;
    }
    /** The torque at these revs, from the two nearest bins, or null where the curve has a gap. */
    torque(rpm) {
        const k = rpm / BIN_RPM, lo = Math.floor(k), hi = Math.ceil(k);
        const v = (i) => { const a = this.bins[i]; return a && a.length >= MIN_BIN ? median(a) : null; };
        const a = v(lo), b = lo === hi ? a : v(hi);
        if (a === null || b === null) return null;
        return a + (b - a) * (k - lo);
    }
    at(gear, shift) {
        if (!isNum(shift) || !isNum(gear)) return shift;
        const k1 = this.ratio(gear), k2 = this.ratio(gear + 1);
        if (k1 === null || k2 === null || !(k2 < k1 * (1 - RATIO_SPREAD))) return shift;
        const from = Math.ceil((shift - MAX_EARLY) / STEP_RPM) * STEP_RPM;
        for (let r = from; r < shift; r += STEP_RPM) {
            const here = this.torque(r), next = this.torque(r * k2 / k1);
            if (here === null || next === null) return shift;       // a gap: no point of its own
            if (here * k1 < next * k2) return r;
        }
        return shift;
    }
}

module.exports = { ShiftPoint, FULL, SETTLE_MS, BIN_RPM, MIN_BIN, MIN_RATIO, MIN_KMH, MAX_EARLY };

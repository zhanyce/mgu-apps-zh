// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * downshift.js - the gears to shift down to while braking (T118, I198). Read only, memory only: what a drive teaches
 * is gone when the app stops.
 *
 * Only while the driver shifts by hand (car.data().handShift: M held, or the paddles), never in D or S. While the car
 * slows by BRAKE km/h a second or more (held HOLD_MS after), the gears under the one engaged whose revs after the
 * shift stay MARGIN rpm under that gear's shift point, from the next one down, at most MAX_GEARS; the first gear that
 * would go over ends the list, as every gear under it would too.
 *
 * Each gear's ratio is learned as revs per km/h from the drive itself: a gear held SETTLE_MS at MIN_KMH or more, its
 * samples further than RATIO_SPREAD from their median left out. A gear not seen yet gives no arrow.
 *
 *   const s = new Downshift();
 *   s.feed(t, { gear, rpm, speed })            each car sample
 *   s.view(t, { gear, rpm, hand, shiftOf })    [4, 3] the gears to drop to, or null; shiftOf(g): that gear's shift point
 *
 * Node 8.
 */
const BRAKE = 6;              // km/h a second of slowing
const HOLD_MS = 700;          // the arrows stay this long after the braking eases
const WINDOW_MS = 500;        // the slowing over the last 500 ms of speed samples
const MIN_SPAN_MS = 200;
const STALE_MS = 1000;        // no sample this long: nothing shown
const MARGIN = 300;           // rpm under the lower gear's shift point
const MAX_GEARS = 3;
const SETTLE_MS = 500;
const MIN_KMH = 15;
const MIN_RATIO = 5;
const RATIO_SPREAD = 0.04;
const KEEP = 15;

const isNum = (x) => typeof x === 'number' && isFinite(x);
const isGear = (g) => isNum(g) && g >= 1 && g <= 10 && Math.round(g) === g;
const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

class Downshift {
    constructor() { this.reset(); }
    reset() { this.ratios = {}; this.gear = null; this.since = 0; this.speeds = []; this.until = -Infinity; this.lastT = null; }
    feed(t, d) {
        const x = d || {};
        if (!isNum(t)) return;
        this.lastT = t;
        if (isNum(x.speed)) {
            const h = this.speeds;
            if (h.length && t < h[h.length - 1].t) h.length = 0;
            h.push({ t: t, v: x.speed });
            while (h.length > 2 && t - h[1].t >= WINDOW_MS) h.shift();
            const a = h[0], span = t - a.t;
            if (span >= MIN_SPAN_MS && (a.v - x.speed) / span * 1000 >= BRAKE) this.until = t + HOLD_MS;
        }
        if (!isGear(x.gear)) { this.gear = null; return; }
        if (x.gear !== this.gear) { this.gear = x.gear; this.since = t; return; }
        if (t - this.since < SETTLE_MS || !isNum(x.rpm) || x.rpm <= 0 || !isNum(x.speed) || x.speed < MIN_KMH) return;
        const a = this.ratios[x.gear] || (this.ratios[x.gear] = []);
        a.push(x.rpm / x.speed);
        if (a.length > KEEP) a.shift();
    }
    /** Revs per km/h in this gear, or null while not known well enough. */
    ratio(g) {
        const a = this.ratios[g];
        if (!a || a.length < MIN_RATIO) return null;
        const m = median(a), ok = a.filter((v) => Math.abs(v - m) <= m * RATIO_SPREAD);
        return ok.length >= MIN_RATIO ? median(ok) : null;
    }
    braking(t) { return isNum(t) && this.lastT !== null && t - this.lastT <= STALE_MS && t <= this.until; }
    view(t, o) {
        const x = o || {};
        if (x.hand !== true || !isGear(x.gear) || x.gear < 2 || !isNum(x.rpm) || x.rpm <= 0 || !this.braking(t)) return null;
        const k1 = this.ratio(x.gear), out = [];
        if (k1 === null) return null;
        for (let g = x.gear - 1; g >= 1 && out.length < MAX_GEARS; g--) {
            const k = this.ratio(g), at = typeof x.shiftOf === 'function' ? x.shiftOf(g) : null;
            if (k === null || !(k > k1) || !isNum(at) || x.rpm * k / k1 > at - MARGIN) break;
            out.push(g);
        }
        return out.length ? out : null;
    }
}

module.exports = { Downshift, BRAKE, HOLD_MS, MARGIN, MAX_GEARS, SETTLE_MS, MIN_KMH, STALE_MS };

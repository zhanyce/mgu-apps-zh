// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The launch time on the HUD (T118, I103): from a standstill to 100 km/h (60 mph with miles), timed from the car's own
 * speed samples, shown SHOW_MS after it, with the difference to the best of this drive (kept in memory only).
 *   - the car must have stood still (at most STILL_KMH) for STAND_MS before it moves;
 *   - the car sends its speed only when it changes (I341: 47 to 50 a second while it changes, none while it stands), so
 *     the last standstill is one sample spacing before the first moving sample: the gap between the first two moving
 *     samples (DEFAULT_SPACING_MS until the second comes, at most MAX_SPACING_MS), never before the last 0 seen;
 *   - the end is where the speed crosses the target, between the two samples around it;
 *   - a lone 0 or a lone upward jump over GLITCH_MS2 is dropped (I341's glitch filter); a jump that the next sample
 *     confirms ends the run; a sample stamped under SAME_MS after the one before replaces it;
 *   - a run that slows by more than DROP_KMH on the way, or takes longer than MAX_MS, does not count.
 *
 *   const l = new Launch();
 *   l.feed(tMs, kmh, targetKmh)   every speed sample (targetKmh: 100, or 96.56 for 60 mph)
 *   l.view(tMs)                   -> null | { time (s), delta (s, to the best before it) | null }
 *   l.reset()                     the drive ended
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const STILL_KMH = 0.5, STAND_MS = 500, DROP_KMH = 3, MAX_MS = 20000, SHOW_MS = 5000;
const DEFAULT_SPACING_MS = 20, MAX_SPACING_MS = 200, GLITCH_MS2 = 25, SAME_MS = 2;
const num = (x) => typeof x === 'number' && isFinite(x);
// m/s2 from a to b (km/h over ms)
const accel = (a, b) => (b.t > a.t ? (b.v - a.v) / 3.6 / ((b.t - a.t) / 1000) : Infinity);

class Launch {
    constructor() { this.reset(); }
    reset() { this.stillFrom = null; this.lastStill = null; this.run = null; this.prev = null; this.before = null; this.held = null; this.best = null; this.shown = null; }
    feed(t, kmh, target) {
        if (!num(t) || !num(kmh)) return;
        const c = { t: t, v: kmh }, p = this.prev;
        if (p && t < p.t) { this.stillFrom = null; this.run = null; this.held = null; this.before = null; this.prev = c; return; }     // the clock went back
        // stamped right after the one before: this one replaces it (its pair gives no rate)
        if (this.held && t - this.held.t < SAME_MS) this.held = null;
        else if (p && t - p.t < SAME_MS) { this.prev = this.before; this.before = null; if (this.prev && t - this.prev.t < SAME_MS) this.prev = null; }
        const r = this.run, h = this.held;
        if (r && this.prev && !h) {
            // a lone 0 in a run, or a jump up no car makes: held until the next sample says which it was
            if ((kmh <= STILL_KMH && this.prev.v > STILL_KMH) || accel(this.prev, c) > GLITCH_MS2) { this.held = c; return; }
        }
        if (h) {
            this.held = null;
            const lone = h.v <= STILL_KMH ? kmh > STILL_KMH && accel(this.prev, c) <= GLITCH_MS2 : accel(this.prev, c) <= GLITCH_MS2;
            if (!lone) {
                if (h.v > STILL_KMH) this.run = null;       // a confirmed step: no time from this run
                this._step(h, target);
            }
        }
        this._step(c, target);
    }
    _step(c, target) {
        const prev = this.prev, t = c.t, kmh = c.v;
        this.before = prev; this.prev = c;
        if (kmh <= STILL_KMH) {
            if (this.stillFrom === null) this.stillFrom = t;
            this.lastStill = t; this.run = null;
            return;
        }
        if (this.stillFrom !== null && !this.run && prev && prev.v <= STILL_KMH && t - DEFAULT_SPACING_MS - this.stillFrom >= STAND_MS) {
            this.run = { first: t, start: Math.max(this.lastStill, t - DEFAULT_SPACING_MS), top: kmh, spaced: false };
        }
        this.stillFrom = null;
        const r = this.run;
        if (!r) return;
        if (!r.spaced && t - r.first >= SAME_MS) {
            r.spaced = true;
            r.start = Math.max(this.lastStill, r.first - Math.min(MAX_SPACING_MS, t - r.first));
        }
        if (kmh < r.top - DROP_KMH || t - r.start > MAX_MS) { this.run = null; return; }
        r.top = Math.max(r.top, kmh);
        if (kmh >= target && prev) {
            const k = prev.v < target && kmh > prev.v ? (target - prev.v) / (kmh - prev.v) : 1;
            const time = (prev.t + k * (t - prev.t) - r.start) / 1000;
            const delta = this.best === null ? null : time - this.best;
            if (this.best === null || time < this.best) this.best = time;
            this.shown = { time: time, delta: delta, at: t };
            this.run = null;
        }
    }
    view(t) {
        const s = this.shown;
        return s && t >= s.at && t - s.at < SHOW_MS ? { time: s.time, delta: s.delta } : null;
    }
}

module.exports = { Launch, STILL_KMH, STAND_MS, DROP_KMH, MAX_MS, SHOW_MS, DEFAULT_SPACING_MS, MAX_SPACING_MS, GLITCH_MS2, SAME_MS };

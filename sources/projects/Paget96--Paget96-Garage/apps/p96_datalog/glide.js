// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/*
 * Gauges that glide (T459, T352): the car sends rpm, boost and the rest only 10 to 20 times a second, so a needle
 * that jumps to each reading steps. What is drawn moves in a straight line from where it is to the newest reading
 * over 1.15 times the time since the reading before (at least 50 ms, at most 400 ms), so it gets there before the
 * next one comes. No spring and no guess past the last reading: the end of a glide is always what the car sent.
 * A value that was quiet for longer than MAX_MS glides over FRESH_MS (its old gap says nothing about the next).
 * A value the car stopped sending (not a number) shows as it is at once and the next one starts from there.
 *
 * Drawing only: view() gives a copy of the live values with the moving ones glided; runs, logs, peaks and warnings
 * keep using the real values.
 */
const KEYS = ['rpm', 'boost', 'speed', 'pedal', 'gLat', 'gLong', 'steer', 'torque', 'slip', 'power', 'wastegate', 'throttle'];
const MIN_MS = 50, MAX_MS = 400, FRESH_MS = 100, K = 1.15;

const isNum = (x) => typeof x === 'number' && isFinite(x);

class Glide {
    constructor(keys) { this.keys = keys || KEYS; this.s = {}; }
    /** One value at now: where it is drawn. */
    step(k, raw, now) {
        let g = this.s[k];
        if (!isNum(raw)) { delete this.s[k]; return raw; }
        if (!g) { this.s[k] = { from: raw, to: raw, t0: now, dur: 0, at: now }; return raw; }
        if (now < g.t0) { g.from = g.to = raw; g.t0 = g.at = now; g.dur = 0; return raw; }   // the clock was set back
        if (raw !== g.to) {
            const gap = now - g.at;
            g.from = this.at(g, now); g.to = raw; g.t0 = now; g.at = now;
            g.dur = gap > MAX_MS ? FRESH_MS : Math.max(MIN_MS, Math.min(MAX_MS, K * gap));
        }
        return this.at(g, now);
    }
    at(g, now) {
        if (!(g.dur > 0) || now - g.t0 >= g.dur) return g.to;
        return g.from + (g.to - g.from) * ((now - g.t0) / g.dur);
    }
    /** The live values to draw: the same object when nothing glides, else a copy with the glided ones. */
    view(v, now) {
        if (!v) return v;
        let out = null;
        for (const k of this.keys) {
            const raw = v[k], shown = this.step(k, raw, now);
            if (shown !== raw) { if (!out) out = Object.assign({}, v); out[k] = shown; }
        }
        return out || v;
    }
}

module.exports = { Glide, KEYS, MIN_MS, MAX_MS, FRESH_MS };

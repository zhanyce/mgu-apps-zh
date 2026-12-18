// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * frontgap.js - the gap to the car ahead and how fast it closes, from the car's two gap messages (T339, F147).
 * Read only: it only turns readings an app already has into metres and a closing speed, and keeps nothing.
 *
 *   const FG = require('./frontgap');
 *   const g = FG.create();
 *   g.feed('gap', FG.metres(raw, stepGap), objectId);   // GapVehicleDrivingAhead
 *   g.feed('front', FG.metres(raw, stepFront), id);     // DataFrontVehicle
 *   g.state();   // { source, metres, closingKmh }   closingKmh > 0: the gap gets smaller
 *
 * The two messages count in different steps (DataFrontVehicle in half the step of GapVehicleDrivingAhead, as read
 * upstream; the exact metres per step is not yet seen in our car), so the caller passes each step. Raw 253 and 254
 * mean nothing measured, 255 no data: both give null. The rule, from replayed drive logs upstream:
 *   - follow one source at a time; take the other only when the one followed has said nothing for STALE_MS and has
 *     given no gap for PIN_MS (F223, T760): the two count in other steps, so one silence never swaps the scale under
 *     the driver; a source that only ever said 253 to 255 is left after STALE_MS as before;
 *   - start the closing speed again on a change of source, another object ahead, a rate over MAX_KMH, or a rate that
 *     moves more than JUMP_KMH within a second. A false closing speed is worse than none, so these give null.
 */

const STALE_MS = 2000, PIN_MS = 35000, MAX_KMH = 100, JUMP_KMH = 50, MIN_DT_MS = 200;

/** A raw gap code -> metres, or null for 253 and 254 (nothing measured), 255 (no data) and anything not a count. */
function metres(raw, stepM) {
    const n = Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(n) || n < 0 || n >= 253) return null;
    if (!(stepM > 0)) return null;
    return n * stepM;
}

/** o: { now (ms clock, Date.now), staleMs, pinMs, maxKmh, jumpKmh }. Returns { feed(source, metres, object), state(), reset() }. */
function create(o) {
    o = o || {};
    const now = o.now || Date.now, stale = o.staleMs || STALE_MS, pin = o.pinMs || PIN_MS, maxKmh = o.maxKmh || MAX_KMH, jump = o.jumpKmh || JUMP_KMH;
    let source = null, lastT = 0, gaveT = null, object, gap = null, base = null, rate = null, rateT = 0;

    function restart(t, m) { base = m === null ? null : { t: t, m: m }; rate = null; rateT = 0; }
    function reset() { source = null; lastT = 0; gaveT = null; object = undefined; gap = null; restart(0, null); }

    /**
     * One reading: source 'gap' or 'front' (any name works), metres or null, the object ahead's id when the message has
     * one. A reading from the source not followed is ignored while the followed one is fresh, or gave a gap within
     * PIN_MS. Returns state().
     */
    function feed(src, m, obj) {
        const t = now(), real = m !== null && m !== undefined;
        if (source !== null && src !== source && (t - lastT < stale || (gaveT !== null && t - gaveT < pin))) return state();
        if (src !== source) gaveT = null;
        if (real) gaveT = t;
        if (src !== source || t - lastT >= stale) { source = src; object = obj; gap = m; lastT = t; restart(t, m); return state(); }
        lastT = t;
        if (m === null || m === undefined) { gap = null; restart(t, null); return state(); }
        if (obj !== undefined && object !== undefined && obj !== object) { object = obj; gap = m; restart(t, m); return state(); }
        if (obj !== undefined) object = obj;
        gap = m;
        if (base === null) { restart(t, m); return state(); }
        const dt = t - base.t;
        if (dt < MIN_DT_MS) return state();
        const r = (base.m - m) / dt * 3600;                  // m per ms -> km/h, closing positive
        if (Math.abs(r) > maxKmh || (rate !== null && t - rateT <= 1000 && Math.abs(r - rate) > jump)) { restart(t, m); return state(); }
        rate = r; rateT = t; base = { t: t, m: m };
        return state();
    }

    /** { source, metres, closingKmh }: closingKmh rounded to 0.1, null while not known. Nothing when the source went quiet. */
    function state() {
        if (source === null || now() - lastT >= stale) return { source: null, metres: null, closingKmh: null };
        return { source: source, metres: gap, closingKmh: rate === null || gap === null ? null : Math.round(rate * 10) / 10 };
    }

    return { feed: feed, state: state, reset: reset };
}

module.exports = { create, metres, STALE_MS, PIN_MS, MAX_KMH, JUMP_KMH };

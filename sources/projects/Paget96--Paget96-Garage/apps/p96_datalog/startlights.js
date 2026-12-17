// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Start lights for a standing start: five red lights come on one after another, stay on for a time nobody knows, then
 * all turn green. Measured from the green: when the driver pressed the accelerator (you) and when the car moved.
 *
 * Or a drag strip's tree (T478, I418): three ambers, 0.5 s apart with the green 0.5 s after the last (Sportsman), or all
 * three at once with the green 0.4 s later (Pro). A tree's times are fixed, as on the strip; the reds' hold is not.
 *
 *   const s = new StartLights({ rand });
 *   s.arm(t, kind)            the car stands READY: the lights start; kind 'reds' (default), 'sport' or 'pro'
 *   s.n, s.kind               how many lights this start shows (5 reds, 3 ambers), and which kind
 *   s.tick(t, ready, pedal, move)   every 50 ms; ready: the run timer is armed; pedal in % or undefined;
 *                             move: { dist m, speed km/h } of the run going on (a creep before the green waits for it)
 *   s.drawn(t)                the first frame that shows the green (the time counts from what the driver could see)
 *   s.launch(t)               the car moved at t -> the response in seconds, null when the lights were not used
 *   s.phase                   off, count, hold, go, done, early, missed     s.lit: red lights on, 0 to 5
 *   s.starts                  the last 20 starts' logs (T478): { at, kind, green (ms from the first light), result,
 *                             rows: [[ms from the first light, pedal %, km/h, m]] } every 40 ms up to 2 s after the result;
 *                             o.save(starts) after each one, o.starts the ones kept before, o.keep() false: not kept
 *   s.result                  { total, you, car, early, foot } in seconds (you and car null when the pedal tells nothing;
 *                             foot: the car crept before the green, so the time is to its first foot, as on a strip)
 *
 * Moving before the green is too early only once the car has gone one foot (30 cm, a strip's stage beam) or 5 km/h
 * (T478, I418): a creep less than that and back to a stop is no false start, the lights go on.
 *
 * Node 8. Only times, no car and no screen in here.
 */
// the lights go out (missed) 30 s after the green without a start (I418)
const N = 5, FIRST_MS = 700, STEP_MS = 800, HOLD_MIN = 900, HOLD_MAX = 2800, WAIT_MS = 30000;
const TREE = { sport: { step: 500, green: 500 }, pro: { step: 0, green: 400 } }, AMBERS = 3;
const KINDS = ['reds', 'sport', 'pro'];
const PRESSED = 12;          // % accelerator that counts as pressed
const DRAW_LATE_MS = 400;    // a green drawn later than this was not on the screen: the planned time counts
const FOOT_M = 0.3048, MOVED_KMH = 5;   // a start before the green counts from one foot or 5 km/h
const LOG_MS = 40, LOG_AFTER_MS = 2000, LOG_KEEP = 20;   // a start's log: a row every 40 ms, 2 s past the result, 20 kept

class StartLights {
    constructor(o) {
        this.o = o || {};
        this.rand = this.o.rand || Math.random; this.kind = 'reds'; this.n = N; this.cancel(); this.result = null;
        this.starts = Array.isArray(this.o.starts) ? this.o.starts.filter((x) => x && Array.isArray(x.rows)).slice(-LOG_KEEP) : [];
    }
    cancel() {
        if (this.rec && this.endAt !== null) this._keep();     // a start with a result is kept, closed early or not
        this.rec = null; this.endAt = null; this.phase = 'off'; this.lit = 0; this.greenAt = null; this.pedalAt = null; this.preload = false; this.seen = false; this.creepAt = null; }
    get busy() { return this.phase === 'count' || this.phase === 'hold' || this.phase === 'go'; }
    arm(t, kind) {
        this.cancel();
        this.result = null;
        this.phase = 'count'; this.t0 = t;
        this.rec = { last: null, rows: [] };
        this.kind = TREE[kind] ? kind : 'reds';
        const tr = TREE[this.kind];
        this.n = tr ? AMBERS : N;
        this.step = tr ? tr.step : STEP_MS;
        this.holdFrom = t + FIRST_MS + (this.n - 1) * this.step;
        this.green = this.holdFrom + (tr ? tr.green : HOLD_MIN + this.rand() * (HOLD_MAX - HOLD_MIN));
    }
    tick(t, ready, pedal, move) {
        this._rec(t, pedal, move);
        if (!this.busy) return;
        if (this.creepAt !== null) {
            // moved before the green: one foot or 5 km/h decides; back to a stop (the timer armed again) and it was a creep
            if (ready) this.creepAt = null;
            else if (move && ((move.dist >= FOOT_M) || (move.speed >= MOVED_KMH))) { this._moved(t, move); return; }
        } else if (!ready) { this.cancel(); return; }        // (a launch was already taken by launch())
        if (t >= this.green) {
            if (this.phase !== 'go') {
                this.phase = 'go'; this.lit = this.n; this.greenAt = this.green;
                this.preload = typeof pedal === 'number' && pedal >= PRESSED;      // already on the gas (launch control)
            } else if (!this.preload && this.pedalAt === null && typeof pedal === 'number' && pedal >= PRESSED) this.pedalAt = t;
            if (t - this.green > WAIT_MS) { this.phase = 'missed'; this.lit = 0; this.endAt = t; }
            return;
        }
        // all at once on a Pro tree (no step): every amber from the first one's time
        const k = t - this.t0 - FIRST_MS;
        this.lit = k < 0 ? 0 : this.step > 0 ? Math.min(this.n, 1 + Math.floor(k / this.step)) : this.n;
        this.phase = t >= this.holdFrom ? 'hold' : 'count';
    }
    drawn(t) {
        if (this.phase !== 'go' || this.seen) return;
        this.seen = true;
        if (t > this.green && t - this.green <= DRAW_LATE_MS) this.greenAt = t;
    }
    launch(t) {
        if (!this.busy) return null;
        const s = (t - (this.greenAt === null ? this.green : this.greenAt)) / 1000;
        if (s < 0) { if (this.creepAt === null) this.creepAt = t; return null; }   // tick() waits for one foot or 5 km/h
        return this._done(t, s, false);
    }
    _done(t, s, foot) {
        const you = this.pedalAt === null || this.pedalAt > t || this.greenAt === null ? null : Math.max(0, (this.pedalAt - this.greenAt) / 1000);
        this.phase = 'done'; this.endAt = t;
        this.result = { total: s, you: you, car: you === null ? null : Math.max(0, s - you), early: 0, foot: foot };
        return s;
    }
    /* A row of the start's log every 40 ms; 2 s after the result the log is kept (the last 20). */
    _rec(t, pedal, move) {
        const r = this.rec;
        if (!r) return;
        if (this.endAt !== null && t - this.endAt > LOG_AFTER_MS) { this._keep(); return; }
        if (r.last !== null && t - r.last < LOG_MS) return;
        r.last = t;
        const num = (x, k) => (typeof x === 'number' && isFinite(x) ? Math.round(x * k) / k : null);
        r.rows.push([Math.round(t - this.t0), num(pedal, 1), num(move && move.speed, 10), num(move && move.dist, 100)]);
    }
    _keep() {
        const r = this.rec;
        this.rec = null;
        if (this.o.keep && !this.o.keep()) return;
        this.starts.push({ at: Math.round(this.t0), kind: this.kind, green: Math.round((this.greenAt === null ? this.green : this.greenAt) - this.t0),
            result: this.result, rows: r.rows });
        if (this.starts.length > LOG_KEEP) this.starts.splice(0, this.starts.length - LOG_KEEP);
        if (this.o.save) this.o.save(this.starts);
    }
    /* A creep before the green went one foot or 5 km/h at t: when it passed the foot, back from t by the speed now. */
    _moved(t, move) {
        let tc = t;
        if (move.dist > FOOT_M && move.speed > 0.5) tc = t - ((move.dist - FOOT_M) / (move.speed / 3.6)) * 1000;
        tc = Math.min(t, Math.max(this.creepAt, tc));
        this.creepAt = null;
        const g = this.greenAt === null ? this.green : this.greenAt;
        if (tc < g) { this.phase = 'early'; this.endAt = t; this.result = { total: null, you: null, car: null, early: (g - tc) / 1000, foot: true }; return; }
        this._done(tc, (tc - g) / 1000, true);
    }
}

/*
 * Why the lights may not start now (T478, I418): they start only with the car standing (the run timer READY, asked by
 * the caller), the engine running and the selector in D. v = { rpm, stage: 'P' | 'R' | 'N' | 'D' (kit/runtime/car.js) };
 * a value the car did not send is no reason. The gear number is not used: a car standing in D may send no gear or 0.
 * Returns null, or the reason in a few words for the button.
 */
const RUN_RPM = 400;
function armWhy(v) {
    v = v || {};
    if (typeof v.rpm === 'number' && v.rpm < RUN_RPM) return 'start the engine';
    if (v.stage === 'P' || v.stage === 'R' || v.stage === 'N') return 'select D';
    return null;
}

module.exports = { StartLights, N, PRESSED, WAIT_MS, TREE, KINDS, armWhy, LOG_KEEP };

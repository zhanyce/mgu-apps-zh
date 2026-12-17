// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * A large engine warning on the HUD (T87, I65; the rules of I325, T384). Only from values the car really sends: a
 * value we do not read, or one older than STALE_MS, gives no warning and no number, never a guess.
 *
 *   const w = new EngineWarn();
 *   w.feed(t, { rpm, coolant, oil })   each car sample (°C, rpm); a missing value is not read
 *   w.view(t) -> null | { key, title, value (°C), unit, advice, flash, count }
 *
 * The rules: a warning comes at once over its limit and goes only after LEAVE_MS under its limit less its hysteresis;
 * nothing is judged until the engine has run steadily over IDLE_RPM for STEADY_MS (a cold start or a stall says
 * nothing); one warning at a time, two take turns every TURN_MS, three or more become one "check the engine" card; the
 * title flashes 0.625 times a second (I325: no faster than 1.25). The order: knock, fuel pressure, mixture, coolant,
 * oil, boost. Today the HUD reads the coolant and the engine oil only; knock, fuel pressure, mixture and boost wait
 * until a drive log confirms their values on a car (I325 lists candidates, none checked), so they never show.
 * The limits are our own figures, not BMW's: coolant 118 °C (I325's), engine oil 140 °C; both above the red the
 * Temperatures readouts already show at 115 and 130 °C (temps.js).
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const STALE_MS = 3000, LEAVE_MS = 2000, STEADY_MS = 5000, IDLE_RPM = 500, TURN_MS = 2000, FLASH_MS = 800;
const CHANNELS = [
    { key: 'coolant', title: 'COOLANT HOT', limit: 118, hyst: 3, unit: '°C', advice: 'Ease off and drive gently. Stop if it climbs' },
    { key: 'oil', title: 'OIL HOT', limit: 140, hyst: 5, unit: '°C', advice: 'Ease off: low revs until it falls' },
];
const isNum = (x) => typeof x === 'number' && isFinite(x);

class EngineWarn {
    constructor() { this.reset(); }
    reset() {
        this.last = {};        // key -> { v, t }
        this.on = {};          // key -> true while the warning stands
        this.under = {};       // key -> since when it is under its leave mark
        this.steadyFrom = null;
    }
    feed(t, d) {
        const x = d || {};
        if (isNum(x.rpm) && x.rpm >= IDLE_RPM) { if (this.steadyFrom === null || t < this.steadyFrom) this.steadyFrom = t; }
        else if (isNum(x.rpm)) this.steadyFrom = null;
        CHANNELS.forEach((c) => {
            if (isNum(x[c.key])) this.last[c.key] = { v: x[c.key], t: t };
        });
        this.judge(t);
    }
    judge(t) {
        const steady = this.steadyFrom !== null && t - this.steadyFrom >= STEADY_MS;
        CHANNELS.forEach((c) => {
            const l = this.last[c.key];
            const fresh = l && t - l.t <= STALE_MS && t >= l.t;
            // an unreadable or old value, or an engine not running steadily: no warning
            if (!fresh || (!steady && !this.on[c.key])) { this.on[c.key] = false; this.under[c.key] = null; return; }
            if (l.v >= c.limit) { this.on[c.key] = true; this.under[c.key] = null; return; }
            if (!this.on[c.key]) return;
            if (l.v > c.limit - c.hyst) { this.under[c.key] = null; return; }
            if (this.under[c.key] === null || this.under[c.key] === undefined) this.under[c.key] = t;
            if (t - this.under[c.key] >= LEAVE_MS) { this.on[c.key] = false; this.under[c.key] = null; }
        });
    }
    view(t) {
        this.judge(t);
        const act = CHANNELS.filter((c) => this.on[c.key]);
        if (!act.length) return null;
        const flash = Math.floor(t / FLASH_MS) % 2 === 0;
        if (act.length >= 3) return { key: 'many', title: 'CHECK THE ENGINE', value: null, unit: null, advice: 'Ease off and stop when you safely can', flash: flash, count: act.length };
        const c = act.length === 2 ? act[Math.floor(t / TURN_MS) % 2] : act[0];
        return { key: c.key, title: c.title, value: this.last[c.key].v, unit: c.unit, advice: c.advice, flash: flash, count: act.length };
    }
}

module.exports = { EngineWarn, CHANNELS, STALE_MS, LEAVE_MS, STEADY_MS, IDLE_RPM, TURN_MS, FLASH_MS };

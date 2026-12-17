// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD's cold engine guard (T42, D34): while the oil is cold, the red zone, the shift cue and the limiter flash
 * start at the safe rev limit of the one warm-up model (lib/warmup.js), not at the engine's redline. Datalog's
 * Warm-up page asks the same model, so both always show the same number. Warm, the rev scale is left as it is.
 *
 *   guard(rev, { oil, coolant, gearbox, settled }, fuel)
 *     rev: { redline, shift, max } (engine.js revScale or the learned limit); fuel: 'petrol' | 'diesel' | 'electric'
 *     -> { redline, shift, max, cold: null | { rpm, by, word, redline } }   (cold.redline: the engine's own, for the mark;
 *        shift and word from W.shift, the one rule Datalog's Warm-up page shows too, I54)
 *     settled: Warm.settled(), so a coolant or gearbox oil that stopped rising near its mark counts as warm (T621)
 *
 *   const w = new Warm();   w.feed(tMs, { oil, coolant, gearbox, rpm, torque })   each car sample (taken once a second)
 *   w.settled() -> { coolant, gearbox }   w.coolLeft() -> s of gentle running advised before switch-off (W.cooldown)
 *   coolReadout(s, kmh) -> the HUD readout { label, value 'm:ss', unit, tone } or null: only under 10 km/h, as the
 *     driver slows to park, so it says "let it idle a little" before the engine is switched off (T621, I166)
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const W = (function () {
    try { return require('./garage_warmup'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('../../lib/warmup'); }
})();

const SHIFT_GAP = W.SHIFT_GAP;   // the shift cue this far under the safe limit (lib/warmup.js shift)

function guard(rev, temps, fuel) {
    const t = temps || {};
    // an electric car has no engine oil to warm: its scale is left as it is
    if (fuel === 'electric') return { redline: rev.redline, shift: rev.shift, max: rev.max, cold: null };
    const st = W.state({ oil: t.oil, coolant: t.coolant, gearbox: t.gearbox, settled: t.settled, redline: rev.redline, fuel: fuel === 'diesel' ? 'diesel' : 'petrol' });
    if (!st.cold) return { redline: rev.redline, shift: rev.shift, max: rev.max, cold: null };
    const sh = W.shift(rev, st);
    return {
        redline: st.rpm,
        shift: sh.rpm,
        max: rev.max,
        cold: { rpm: st.rpm, by: st.by, word: sh.word, redline: rev.redline, known: st.known },
    };
}

const isNum = (x) => typeof x === 'number' && isFinite(x);
const FEED_MS = 1000, COOL_KMH = 10;

/** The warm-up tracker and the turbo cool-down of lib/warmup.js, fed about once a second from the car's samples. */
class Warm {
    constructor() { this.tr = W.tracker(); this.cd = W.cooldown(); this.last = null; }
    feed(t, v) {
        if (this.last !== null && t >= this.last && t - this.last < FEED_MS) return;
        this.last = t;
        const x = v || {};
        this.tr.feed(t, { oil: x.oil, coolant: x.coolant, gearbox: x.gearbox });
        // the engine's power from its torque (Nm) and revs; the boost is not read here
        const kw = isNum(x.torque) && isNum(x.rpm) ? x.torque * x.rpm / 9549 : null;
        this.cd.feed(t, { rpm: x.rpm, kw: kw, boost: null });
    }
    settled() { return this.tr.settled(); }
    coolLeft() { return this.cd.left(); }
    reset() { this.tr.reset(); this.cd.reset(); this.last = null; }
}

// READY on the HUD this long once the warm-up limit lifts in a drive (T387, I338): the engine is free now
const READY_MS = 4000;
/** step(cold, t) -> true while READY shows: the cold limit was on this drive and has just lifted; reset() for a new drive. */
class ReadyFlash {
    constructor() { this.reset(); }
    reset() { this.was = false; this.until = 0; }
    step(cold, t) {
        if (cold) { this.was = true; this.until = 0; return false; }
        if (this.was) { this.was = false; this.until = t + READY_MS; }
        return t < this.until;
    }
}

function coolReadout(s, kmh) {
    if (!isNum(s) || s <= 0 || (isNum(kmh) && kmh >= COOL_KMH)) return null;
    const m = Math.floor(s / 60), r = Math.round(s % 60);
    return { label: 'Cool down', value: m + ':' + (r < 10 ? '0' : '') + r, unit: '', tone: 'warm' };
}

module.exports = { guard, Warm, ReadyFlash, coolReadout, SHIFT_GAP, COOL_KMH, READY_MS };

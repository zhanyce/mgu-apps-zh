// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The shift cue a little early on a fast pull (T227). The car sends rpm only when it changes, 10 to 20 times a
 * second, so the last value is up to 100 ms old by the time the glass shows it. While the revs climb faster than
 * 1000 rpm a second (slope over the last 150 ms), the lights and the shift flash use the revs LEAD_MS ahead; a
 * slow climb or a steady hold gets no lead. Once the flash is on it stays on until the shift is done (T265, I198): the
 * revs DROP under their peak since the flash came (DROP_8 on a gearbox with eight gears or more), or falling for
 * FALL_MS without a rise; so a value that wobbles around the shift point does not flicker the flash, and a lift ends it.
 *
 *   const c = new ShiftCue();
 *   c.feed(tMs, rpm);                 // every car sample (only a changed rpm counts)
 *   c.cue(rpm, from, at, redline, gears)  -> { from, at, rpm, shift, limiter }   (rpm: the revs the lights count with;
 *                                            gears: the highest gear seen, for the 8-speed drop)
 */
const WINDOW_MS = 150;      // the slope over the last 150 ms of samples
const MIN_SPAN_MS = 40;     // two samples closer than this give no slope
const CLIMB = 1000;         // rpm per second: under this no lead
const LEAD_MS = 100;        // how far ahead (the read gives 20 to 150 ms)
const MAX_LEAD_RPM = 300;   // a jump in the samples never moves the lights more than this
const DROP = 0.12, DROP_8 = 0.18;   // the flash ends once the revs are this far under their peak (a shift)
const FALL_MS = 300;        // or once they fell this long without a rise (a lift)

const num = (x) => typeof x === 'number' && isFinite(x);

class ShiftCue {
    constructor() { this.h = []; this.lit = false; this.peak = null; this.fallFrom = null; this.lastT = null; this.spent = false; }
    feed(tMs, rpm) {
        if (!num(tMs) || !num(rpm)) return;
        const h = this.h, last = h[h.length - 1];
        if (last && (last.rpm === rpm || tMs < last.t)) return;
        // falling since when: the first sample of a fall, cleared by any rise
        if (last) this.fallFrom = rpm < last.rpm ? (this.fallFrom === null ? last.t : this.fallFrom) : null;
        this.lastT = tMs;
        h.push({ t: tMs, rpm: rpm });
        while (h.length > 2 && tMs - h[1].t >= WINDOW_MS) h.shift();
        if (h.length > 1 && tMs - h[0].t > WINDOW_MS) h.shift();
    }
    /** rpm per second over the window, or null when there is too little to say. */
    slope() {
        const h = this.h;
        if (h.length < 2) return null;
        const a = h[0], b = h[h.length - 1], span = b.t - a.t;
        return span >= MIN_SPAN_MS ? (b.rpm - a.rpm) / span * 1000 : null;
    }
    /** The revs ahead by the lead while climbing fast, else the revs as they are. */
    ahead(rpm) {
        if (!num(rpm)) return null;
        const s = this.slope();
        return s !== null && s > CLIMB ? rpm + Math.min(MAX_LEAD_RPM, s * LEAD_MS / 1000) : rpm;
    }
    cue(rpm, from, at, redline, gears) {
        const r = this.ahead(rpm);
        if (r === null) { this.lit = false; this.peak = null; this.spent = false; }
        else if (!this.lit) {
            // after a flash the revs go under the shift point once before the next one (a lift just over it flashes once)
            if (r < at) this.spent = false;
            this.lit = r >= at && !this.spent;
            if (this.lit) this.peak = rpm;
        } else {
            this.peak = Math.max(this.peak === null ? rpm : this.peak, rpm);
            const drop = (num(gears) && gears >= 8 ? DROP_8 : DROP) * this.peak;
            const fell = this.fallFrom !== null && this.lastT !== null && this.lastT - this.fallFrom >= FALL_MS;
            if (this.peak - rpm >= drop || fell) { this.lit = false; this.peak = null; this.spent = true; }
        }
        return { from: from, at: at, rpm: r, shift: this.lit, limiter: num(rpm) && rpm >= redline };
    }
}

module.exports = { ShiftCue, WINDOW_MS, CLIMB, LEAD_MS, MAX_LEAD_RPM, DROP, DROP_8, FALL_MS };

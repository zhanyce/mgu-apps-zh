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
 * The driver's own reaction (T118, I103): while the driver shifts by hand (car.data().handShift), each shift that ends
 * a flash (the drop, not a lift) counts the time from the flash to the revs' peak; from REACT_MIN shifts on, their
 * median (at most REACT_MAX ms) moves the flash that much earlier again, by the revs' slope, at most REACT_RPM. Learned
 * and used only with hand shifting, memory only.
 *
 *   const c = new ShiftCue();
 *   c.feed(tMs, rpm);                 // every car sample (only a changed rpm counts)
 *   c.cue(rpm, from, at, redline, gears, hand)  -> { from, at, rpm, shift, limiter }   (rpm: the revs the lights count
 *                                            with; gears: the highest gear seen, for the 8-speed drop; hand: the driver
 *                                            shifts by hand)
 *   c.reaction()                          the learned reaction in ms, 0 until REACT_MIN hand shifts
 */
const WINDOW_MS = 150;      // the slope over the last 150 ms of samples
const MIN_SPAN_MS = 40;     // two samples closer than this give no slope
const CLIMB = 1000;         // rpm per second: under this no lead
const LEAD_MS = 100;        // how far ahead (the read gives 20 to 150 ms)
const MAX_LEAD_RPM = 300;   // a jump in the samples never moves the lights more than this
const DROP = 0.12, DROP_8 = 0.18;   // the flash ends once the revs are this far under their peak (a shift)
const FALL_MS = 300;        // or once they fell this long without a rise (a lift)
const REACT_MIN = 3;        // hand shifts before the reaction counts
const REACT_MAX = 600;      // the reaction lead never more than this
const REACT_SEEN = 1000;    // a shift later than this after the flash was no reaction to it
const REACT_KEEP = 7;
const REACT_RPM = 1000;     // the reaction never moves the lights more than this

const num = (x) => typeof x === 'number' && isFinite(x);

class ShiftCue {
    constructor() {
        this.h = []; this.lit = false; this.peak = null; this.fallFrom = null; this.lastT = null; this.spent = false;
        this.litT = null; this.peakT = null; this.reacts = [];
    }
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
    /** The driver's reaction to the flash in ms, learned from hand shifts: 0 until REACT_MIN of them. */
    reaction() {
        const a = this.reacts;
        if (a.length < REACT_MIN) return 0;
        const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
        return Math.min(REACT_MAX, s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
    }
    /** The revs ahead by the lead while climbing fast (with hand shifting, also by the driver's reaction), else as they are. */
    ahead(rpm, hand) {
        if (!num(rpm)) return null;
        const s = this.slope();
        if (s === null || s <= CLIMB) return rpm;
        const react = hand === true ? Math.min(REACT_RPM, s * this.reaction() / 1000) : 0;
        return rpm + Math.min(MAX_LEAD_RPM, s * LEAD_MS / 1000) + react;
    }
    cue(rpm, from, at, redline, gears, hand) {
        const r = this.ahead(rpm, hand);
        if (r === null) { this.lit = false; this.peak = null; this.spent = false; }
        else if (!this.lit) {
            // after a flash the revs go under the shift point once before the next one (a lift just over it flashes once)
            if (r < at) this.spent = false;
            this.lit = r >= at && !this.spent;
            if (this.lit) { this.peak = rpm; this.litT = this.lastT; this.peakT = this.lastT; }
        } else {
            if (this.peak === null || rpm > this.peak) { this.peak = rpm; this.peakT = this.lastT; }
            const drop = (num(gears) && gears >= 8 ? DROP_8 : DROP) * this.peak;
            const fell = this.fallFrom !== null && this.lastT !== null && this.lastT - this.fallFrom >= FALL_MS;
            const shifted = this.peak - rpm >= drop;
            if (shifted && !fell && hand === true && num(this.litT) && num(this.peakT)) {
                const ms = this.peakT - this.litT;
                if (ms >= 0 && ms <= REACT_SEEN) { this.reacts.push(ms); if (this.reacts.length > REACT_KEEP) this.reacts.shift(); }
            }
            if (shifted || fell) { this.lit = false; this.peak = null; this.spent = true; this.litT = null; this.peakT = null; }
        }
        return { from: from, at: at, rpm: r, shift: this.lit, limiter: num(rpm) && rpm >= redline };
    }
}

module.exports = { ShiftCue, WINDOW_MS, CLIMB, LEAD_MS, MAX_LEAD_RPM, DROP, DROP_8, FALL_MS, REACT_MIN, REACT_MAX, REACT_SEEN, REACT_RPM };

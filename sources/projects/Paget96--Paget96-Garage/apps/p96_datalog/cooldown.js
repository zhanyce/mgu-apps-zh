// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Turbo cool-down (T92, I70): after hard driving, a hint to let the engine idle before switching off, with a count of
 * the seconds left. Only a hint on the screen: it never switches anything off and sends nothing to the car.
 *
 *   const c = new CoolDown();
 *   c.feed(t, { boost, rpm, speed })   every tick; boost bar over the air outside, rpm, speed km/h (undefined: unknown)
 *   c.state(t)                         null (nothing to show) or { left: seconds, done: bool, peak: bar or null }
 *
 * Hard driving: boost above 1.0 bar, or the engine above 5000 rpm, for 2 s in all since the last prompt ended. The
 * count is 90 s from the last hard moment, so a gentle drive home already cools the turbo and the count may be over
 * before the car stops. It shows only while the car stands with the engine running. Once the count is over it says
 * "fine to switch off" for 10 s, then goes away until the next hard drive.
 *
 * The oil temperature named in the idea (above 102 C) is not a trigger: a B48 or B58 runs its oil at 100 to 110 C on
 * an easy drive, so it would start the prompt after every drive.
 *
 * Node 8. Only times and numbers, no car and no screen in here.
 */
const BOOST_HARD = 1.0, RPM_HARD = 5000, HARD_MS = 2000, COOL_MS = 90000, DONE_MS = 10000;
const STAND_KMH = 3, RUNNING_RPM = 300, GAP_MS = 1000;

const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

class CoolDown {
    constructor() { this.reset(); }
    reset() { this.hardMs = 0; this.lastT = null; this.hardAt = null; this.peak = null; this.doneAt = null; this.over = false; }
    feed(t, v) {
        v = v || {};
        const boost = num(v.boost), rpm = num(v.rpm), dt = this.lastT === null ? 0 : Math.max(0, Math.min(GAP_MS, t - this.lastT));
        this.lastT = t;
        const hard = (boost !== null && boost > BOOST_HARD) || (rpm !== null && rpm > RPM_HARD);
        if (hard) {
            this.hardMs += dt;
            if (this.hardMs >= HARD_MS) {
                // a new hard drive after the last prompt ended starts a new prompt
                if (this.over) { this.over = false; this.doneAt = null; this.peak = null; }
                this.hardAt = t;
                if (boost !== null) this.peak = Math.max(this.peak === null ? 0 : this.peak, boost);
            }
        }
        // the engine off (or the car gone quiet): nothing to count down any more
        if (rpm !== null && rpm < RUNNING_RPM && this.hardAt !== null) { this.hardAt = null; this.hardMs = 0; this.peak = null; this.doneAt = null; this.over = false; }
        this.speed = num(v.speed); this.rpm = rpm;
        // the end of the count is followed here, every tick, so it holds whether or not a page asks for the state
        if (this.hardAt === null || this.over) return;
        if (t - this.hardAt < COOL_MS) { this.doneAt = null; return; }
        // the count is over: "fine to switch off" for 10 s while the car stands; over at once when it is driving
        if (!this._standing()) { this.over = true; this.hardMs = 0; return; }
        if (this.doneAt === null) this.doneAt = t;
        if (t - this.doneAt >= DONE_MS) { this.over = true; this.hardMs = 0; }
    }
    _standing() { return this.speed !== null && this.speed < STAND_KMH && this.rpm !== null && this.rpm >= RUNNING_RPM; }
    state(t) {
        if (this.hardAt === null || this.over || !this._standing()) return null;
        const left = Math.max(0, Math.ceil((COOL_MS - (t - this.hardAt)) / 1000));
        if (left > 0) return { left: left, done: false, peak: this.peak };
        return this.doneAt !== null ? { left: 0, done: true, peak: this.peak } : null;
    }
}

module.exports = { CoolDown, BOOST_HARD, RPM_HARD, COOL_MS, DONE_MS };

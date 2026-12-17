// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The car's own shift recommendation (T398, I351): CDS statusGearIndicator, field displayGearShiftIndicatorDrive,
 * 0 off, 1 down, 2 up, 3 invalid. Shown only while fresh (FRESH_MS; the getter is asked every 500 ms, so an unchanged
 * value stays fresh) and in a forward gear; never in P, N or R. Read only: nothing is sent to the car.
 *
 *   const a = new ShiftArrow();
 *   a.put(t, v)          v: the struct, or the number itself
 *   a.state(t, gear)     'up', 'down' or null
 *
 * Not built: the gate on the M sequential programme (S/M) named in the idea, as no row of ours names that field. The
 * arrow was not seen working on the car of the people who found it, so it is to be confirmed in a car.
 *
 * Node 8. Only numbers, no car and no screen in here.
 */
const FRESH_MS = 1500;
const WORD = { 1: 'down', 2: 'up' };

class ShiftArrow {
    constructor() { this.raw = null; this.at = 0; }
    put(t, v) {
        const x = v !== null && typeof v === 'object' ? v.displayGearShiftIndicatorDrive : v;
        this.raw = typeof x === 'number' && isFinite(x) ? x : null;
        this.at = t;
    }
    state(t, gear) {
        if (this.raw === null || t - this.at > FRESH_MS) return null;
        if (!(typeof gear === 'number' && gear >= 1 && gear <= 10)) return null;
        return WORD[this.raw] || null;
    }
}

module.exports = { ShiftArrow, FRESH_MS };

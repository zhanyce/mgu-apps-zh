// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The gear as the HUD shows it in D (T397, I350): the gear held through a shift, and the drive letter before it.
 *
 *   const g = new GearHold();
 *   g.step(stage, gear, now)   -> the gear to show: a gear the car loses for under HOLD_MS while in D (mid shift, the
 *                                  gearbox sends no gear) stays; anything else as the car sends it
 *   letterOf(stage, on)        -> 'D' with the setting on and the lever in D, else null
 *
 * The car's selector says P, R, N or D only (kit car.js): S and M have no signal we read yet, so only D gets a letter;
 * hud-draw.js has the colours for S and M ready (LETTER) for when one is found.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const HOLD_MS = 600;

class GearHold {
    constructor() { this.last = null; this.at = null; }
    step(stage, gear, now) {
        if (typeof gear === 'number' && gear > 0) { this.last = gear; this.at = now; return gear; }
        if (stage === 'D' && this.last !== null && now >= this.at && now - this.at < HOLD_MS) return this.last;
        if (stage !== 'D') this.last = null;
        return gear;
    }
}

const letterOf = (stage, on) => (on && stage === 'D' ? 'D' : null);

module.exports = { GearHold, letterOf, HOLD_MS };

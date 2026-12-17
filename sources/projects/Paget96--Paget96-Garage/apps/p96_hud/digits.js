// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Digits that hold still (T697, I226, as the kit gauges' g.hold): the rpm number on the HUD changes at most every
 * HOLD_MS, so it does not flicker at 60 fps; the rev bar and the shift lights still follow every value. A missing value
 * shows at once, and the first value after one too. A clock set back takes the new value.
 *
 *   const h = new DigitHold();
 *   h.of(rpm, nowMs)    the number to write
 */
const HOLD_MS = 200;
const isNum = (x) => typeof x === 'number' && isFinite(x);

class DigitHold {
    constructor(ms) { this.ms = isNum(ms) ? ms : HOLD_MS; this.v = null; this.at = 0; }
    of(v, now) {
        if (!isNum(v)) { this.v = null; return v; }
        if (this.v === null || now - this.at >= this.ms || now < this.at) { this.v = v; this.at = now; }
        return this.v;
    }
}

module.exports = { DigitHold, HOLD_MS };

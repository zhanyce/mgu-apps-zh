// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * A live mark on a full pedal pull when the engine gives clearly less torque than on an earlier pull of this drive in
 * the same gear and at the same revs (T588, I469). Only the car's own values: the accelerator ('pedal' group), the gear,
 * the revs and the engine torque; nothing is guessed when one is missing.
 *
 *   const p = new PullWatch();
 *   p.feed(t, { pedal, gear, rpm, torque, warm })   each car sample; warm: the warm-up model lets the full revs
 *   p.view(t) -> null | { pct }                     the torque this much under the earlier pulls', shown with the
 *                                                    pull and HOLD_MS after it
 *   p.reset()                                        the drive ended: the earlier pulls are forgotten
 *
 * A full pull: the pedal at FULL % or more, a forward gear, the revs at MIN_RPM or more and the engine warm (a cold
 * engine gives less on purpose). Its first SETTLE_MS are left out (the boost builds). The torque is kept per gear and
 * BIN_RPM of revs, the best of each earlier pull; the pull now is compared only with what earlier pulls gave, so it never
 * measures itself. The mark comes after LOW_MS of samples each more than DROP under the earlier best at their revs.
 * Why the engine gives less (heat soak, fuel, a fault) is not said: the HUD does not read the intake air yet.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const FULL = 95, MIN_RPM = 2000, SETTLE_MS = 500, BIN_RPM = 250, DROP = 0.15, LOW_MS = 1000, HOLD_MS = 3000, MIN_SEEN = 3;
const isNum = (x) => typeof x === 'number' && isFinite(x);

class PullWatch {
    constructor() { this.reset(); }
    reset() {
        this.ref = {};       // 'gear|bin' -> { best, n }: earlier pulls
        this.cur = null;     // the pull now: { from, bins: { key: { best, n } }, lowFrom, pct }
        this.shownTo = 0;
        this.lastPct = null;
    }
    feed(t, d) {
        const x = d || {};
        const full = isNum(x.pedal) && x.pedal >= FULL && isNum(x.gear) && x.gear >= 1 && x.gear <= 10 &&
            isNum(x.rpm) && x.rpm >= MIN_RPM && isNum(x.torque) && x.warm === true;
        if (!full) { this.end(t); return; }
        if (!this.cur) this.cur = { from: t, gear: x.gear, bins: {}, lowFrom: null, pct: null };
        // a shift ends one pull and starts the next
        if (x.gear !== this.cur.gear) { this.end(t); this.cur = { from: t, gear: x.gear, bins: {}, lowFrom: null, pct: null }; }
        if (t - this.cur.from < SETTLE_MS) return;
        const key = x.gear + '|' + Math.round(x.rpm / BIN_RPM);
        const b = this.cur.bins[key] || (this.cur.bins[key] = { best: -Infinity, n: 0 });
        b.best = Math.max(b.best, x.torque); b.n++;
        const r = this.ref[key];
        if (r && r.n >= MIN_SEEN && r.best > 0 && x.torque < r.best * (1 - DROP)) {
            if (this.cur.lowFrom === null) this.cur.lowFrom = t;
            const pct = Math.round((1 - x.torque / r.best) * 100);
            if (t - this.cur.lowFrom >= LOW_MS) { this.cur.pct = pct; this.lastPct = pct; this.shownTo = t + HOLD_MS; }
        } else this.cur.lowFrom = null;
        if (this.cur.pct !== null) this.shownTo = t + HOLD_MS;
    }
    /** The pull ended: what it gave joins the earlier pulls. */
    end(t) {
        if (!this.cur) return;
        const bins = this.cur.bins;
        Object.keys(bins).forEach((k) => {
            const r = this.ref[k] || (this.ref[k] = { best: -Infinity, n: 0 });
            r.best = Math.max(r.best, bins[k].best); r.n += bins[k].n;
        });
        this.cur = null;
    }
    view(t) {
        if (this.lastPct === null || t > this.shownTo) return null;
        return { pct: this.lastPct };
    }
}

module.exports = { PullWatch, FULL, MIN_RPM, SETTLE_MS, BIN_RPM, DROP, LOW_MS, HOLD_MS, MIN_SEEN };

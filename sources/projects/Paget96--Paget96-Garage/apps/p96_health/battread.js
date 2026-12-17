// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * battread.js - Health's battery reads (the 12 V voltage, the battery sensor's current and temperature) shared with our
 * other apps through lib/battshare.js (T709, I217). Read only: it asks the car nothing itself, the caller's own read does.
 *
 * A value another of our apps (or Health itself) read in the last 3 s is taken as it is. Only the values still missing
 * are asked of the car, and only when no other of our apps is asking the battery's unit at that moment; what was read
 * is then put there for the others. When another app is asking, the missing values stay missing this round.
 *
 *   const B = new BattRead();
 *   const r = await B.read(['volts', 'current'], async (missing) => ({ volts: 12.6, source: 'sensor' }));
 *   r.volts, r.current         numbers or null
 *   r.own                      the car was asked by Health this round
 *   r.busy                     another of our apps was asking, nothing was asked
 *   r.shared                   the names taken from a reading of our apps
 *
 * Every step is guarded: a failing share makes Health read for itself, as before. Node 8.
 */
const Share = (function () { try { return require('./garage_battshare'); } catch (e) { return require('../../lib/battshare'); } })();

const isNum = (n) => typeof n === 'number' && isFinite(n);

class BattRead {
    /** o: share (a BattShare, for tests), or tmp, fs, now passed on to a new one */
    constructor(o) {
        o = o || {};
        this.share = o.share || new Share.BattShare({ app: 'p96_health', tmp: o.tmp, fs: o.fs, now: o.now });
    }
    /** A fresh shared reading's numbers, {} when none. */
    taken() {
        let got = null;
        try { got = this.share.take(); } catch (e) { got = null; }
        return got && got.readings && typeof got.readings === 'object' ? got.readings : {};
    }
    claim() { try { return this.share.claim() !== false; } catch (e) { return true; } }
    release() { try { this.share.release(); } catch (e) { /* old after its time anyway */ } }
    put(r) { try { this.share.put(r); } catch (e) { /* the others read for themselves */ } }

    /**
     * want: the names wanted ('volts', 'current', 'temp'). own(missing): Health's own read of the missing names, a
     * Promise of { name: number, source: id }. Its error is thrown on, after the claim is let go.
     */
    async read(want, own) {
        const out = { own: false, busy: false, shared: [] }, shared = this.taken();
        want.forEach((k) => {
            if (isNum(shared[k])) { out[k] = shared[k]; out.shared.push(k); } else out[k] = null;
        });
        if (isNum(shared.volts) && typeof shared.source === 'string') out.source = shared.source;
        const missing = want.filter((k) => out[k] == null);
        if (!missing.length) return out;
        if (!this.claim()) { out.busy = true; return out; }
        try {
            const r = (await own(missing)) || {};
            out.own = true;
            const put = {};
            missing.forEach((k) => { if (isNum(r[k])) { out[k] = r[k]; put[k] = r[k]; } });
            if (isNum(put.volts) && typeof r.source === 'string') { out.source = r.source; put.source = r.source; }
            // (only what Health itself read now: a value taken from another app is never put again with a new time)
            if (Object.keys(put).some((k) => isNum(put[k]))) this.put(put);
        } finally { this.release(); }
        return out;
    }
    /** For a read that must be the car's own at this moment (the start dip): true when Health may ask now; release() after. */
    mayAsk() { return this.claim(); }
}

module.exports = { BattRead };

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * brakepress.js - the brake pressure for the Brakes view (T250, I185, I93). Reads only, from the DSC (0x29):
 *   22 DB E5   six s16 x 0.1 bar: the two master cylinder circuits, then the four wheels (DSC units)
 *   22 DB 29   two s16 x 0.1 bar: the master cylinder and the system (IB units), asked only when DB E5 gets no
 *              positive answer
 * 0x7FFF and 0x8000 are no value, and only -5 to 250 bar is taken. The identifier that answered is kept for the start;
 * when both answer with a refusal, neither is asked again this start. A read waits at most READ_MS.
 *
 * Asked only while the Brakes view is on the screen, the car moves and the accelerator is under 4 % (under it a hybrid
 * brakes by regeneration first, the pressure says how much the friction brakes add), at most every POLL_MS.
 *
 *   const p = new BrakePress({ link, now, log });
 *   p.poll(want)    one step (want: the conditions above)
 *   p.value()       { bar (the master cylinder, the higher circuit on DB E5), wheels: [FL, FR, RL, RR] bar or null, did }
 *                   while under HOLD_MS old, else null
 *
 * Node 8. From upstream notes (I93, I185), not seen on a car of ours.
 */
const DSC = 0x29, DID_DSC = 0xDBE5, DID_IB = 0xDB29;
const READ_MS = 700;
const POLL_MS = 500;
const HOLD_MS = 1500;
const MISSES = 5;                // this many reads in a row without any answer: not asked again this start
const s16 = (u, i) => { const r = (u[i] << 8) | u[i + 1]; return r & 0x8000 ? r - 0x10000 : r; };
/** One s16 x 0.1 bar at u[i], or null for 0x7FFF, 0x8000 and anything outside -5 to 250 bar. */
function bar(u, i) {
    if (u.length < i + 2) return null;
    const raw = (u[i] << 8) | u[i + 1];
    if (raw === 0x7FFF || raw === 0x8000) return null;
    const b = s16(u, i) / 10;
    return b >= -5 && b <= 250 ? b : null;
}
/** 62 DB E5 <12 bytes> -> { bar, wheels }, or null. bar: the higher of the two circuits. */
function decodeDsc(u) {
    if (!u || u.length < 15 || u[0] !== 0x62 || u[1] !== 0xDB || u[2] !== 0xE5) return null;
    const c = [bar(u, 3), bar(u, 5)].filter((x) => x !== null);
    if (!c.length) return null;
    return { bar: Math.max.apply(null, c), wheels: [bar(u, 7), bar(u, 9), bar(u, 11), bar(u, 13)] };
}
/** 62 DB 29 <4 bytes> -> { bar (the master cylinder), system }, or null. */
function decodeIb(u) {
    if (!u || u.length < 7 || u[0] !== 0x62 || u[1] !== 0xDB || u[2] !== 0x29) return null;
    const b = bar(u, 3);
    return b === null ? null : { bar: b, system: bar(u, 5), wheels: null };
}
const refused = (u) => !!(u && u[0] === 0x7F);

class BrakePress {
    /** opts: { link: () => Promise<{ available, read(target, did, timeoutMs) }>, now?, log? } */
    constructor(opts) {
        this.linkFn = opts.link;
        this.now = opts.now || (() => Date.now());
        this.log = opts.log || { info() {} };
        this.link = null;
        this.busy = false;
        this.did = null;          // the identifier that answered, kept for the start
        this.off = false;         // both refused, or nothing ever answered: not asked again this start
        this.no = {};             // did -> refused
        this.misses = 0;
        this.next = 0;
        this.last = null;
        this.lastAt = 0;
    }

    async _link() {
        if (!this.link) this.link = await this.linkFn();
        return this.link && this.link.available !== false ? this.link : null;
    }

    async _ask(l, did) {
        let u = null;
        try { u = await l.read(DSC, did, READ_MS); } catch (e) { u = null; }
        if (refused(u)) { this.no[did] = true; return null; }
        const v = did === DID_DSC ? decodeDsc(u) : decodeIb(u);
        if (v) { this.did = did; this.misses = 0; return v; }
        return null;
    }

    async poll(want) {
        if (!want || this.off || this.busy || this.now() < this.next) return;
        this.busy = true;
        this.next = this.now() + POLL_MS;
        try {
            const l = await this._link();
            if (!l) return;
            let v = null;
            if (this.did) v = await this._ask(l, this.did);
            else {
                if (!this.no[DID_DSC]) v = await this._ask(l, DID_DSC);
                if (!v && !this.no[DID_IB]) v = await this._ask(l, DID_IB);
            }
            if (v) { this.last = v; this.lastAt = this.now(); return; }
            if (this.no[DID_DSC] && this.no[DID_IB]) { this.off = true; this.log.info('brake pressure: the DSC refuses 22 DB E5 and 22 DB 29, not asked again this start'); }
            else if (!this.did && ++this.misses >= MISSES) { this.off = true; this.log.info('brake pressure: no answer from the DSC, not asked again this start'); }
        } catch (e) { /* asked again next round */ } finally { this.busy = false; }
    }

    value() {
        if (!this.last || this.now() - this.lastAt >= HOLD_MS) return null;
        return { bar: this.last.bar, wheels: this.last.wheels, did: this.did };
    }
}

module.exports = { BrakePress, decodeDsc, decodeIb, DSC, DID_DSC, DID_IB, READ_MS, POLL_MS, HOLD_MS, MISSES };

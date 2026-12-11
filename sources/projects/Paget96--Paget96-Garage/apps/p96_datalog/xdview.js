// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * xdview.js - the xDrive page's reads (owner 2026-12-10: an xDrive screen, shown only on a car with xDrive). Reads only:
 * nothing here writes (the one xDrive write stays in xdrive.js, behind its own switch and warning).
 *
 * Whether the car has xDrive: its transfer case (VTG, unit 0x19) is asked who it is (22 F1 50), once a start, a while
 * after the start. A positive answer is xDrive, and that is kept (xdview.json), so the page is there from the next
 * start on at once. NO_ANSWERS reads without an answer, a minute apart, are a car without one for this start (a rear
 * wheel drive car: the page stays hidden); a car that once answered is never taken back to "no" by a missed read.
 *
 * While the page is on the screen, every POLL_MS: the DSC's xDrive state (22 DB E1 to 0x29: 01 normal, 00 off) and,
 * once, the DSC's identity (22 F1 50). Nothing is read while the page is not shown, apart from the one check above.
 *
 *   const x = new XDriveView({ link, record, now, log });
 *   x.detect()          the check, call it now and then (it does nothing once settled for this start)
 *   x.poll(shown)       one step while the page is shown
 *   x.view()            { has: true | false | null, vtg, dsc, state: 'normal' | 'off' | null, stateAt }
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const VTG = 0x19, DSC = 0x29, DID_ID = 0xF150, DID_LMV = 0xDBE1;
const FIRST_MS = 20000;          // the first check this long after the start: the car's units are up by then
const AGAIN_MS = 60000;          // a check without an answer is asked again this much later
const NO_ANSWERS = 3;            // this many checks without an answer: no xDrive on this start
const POLL_MS = 2000;
const hex2 = (b) => (b < 16 ? '0' : '') + b.toString(16).toUpperCase();

/** 62 F1 50 <data> -> the SGBD index ('0F2850'), or '' when the reply is not one. */
function sgbdIndex(uds) {
    if (!uds || uds[0] !== 0x62 || uds[1] !== 0xF1 || uds[2] !== 0x50 || uds.length < 6) return '';
    return Array.prototype.slice.call(uds, 3).map(hex2).join('').replace(/^0+(?=.{6})/, '');
}
/** 62 DB E1 vv -> 'normal' (01) or 'off' (00); null for anything else. */
function lmvState(uds) {
    if (!uds || uds.length < 4 || uds[0] !== 0x62 || uds[1] !== 0xDB || uds[2] !== 0xE1) return null;
    return uds[3] ? 'normal' : 'off';
}

class XDriveView {
    /** opts: { link: () => Promise<{ available, read(target, did) }>, record: { get(), set(obj) }, now?, log?, start? } */
    constructor(opts) {
        this.linkFn = opts.link;
        this.record = opts.record || { get: () => null, set: () => {} };
        this.now = opts.now || (() => Date.now());
        this.log = opts.log || { info() {}, warn() {} };
        this.link = null;
        this.busy = false;
        this.start = typeof opts.start === 'number' ? opts.start : this.now();
        this.nextCheck = this.start + FIRST_MS;
        this.misses = 0;
        let rec = null;
        try { rec = this.record.get(); } catch (e) { rec = null; }
        this.has = rec && rec.has === true ? true : null;     // kept from an earlier start: only a yes is kept
        this.vtg = rec && typeof rec.vtg === 'string' ? rec.vtg : null;
        this.settled = false;                                  // this start's check is done
        this.dsc = null;
        this.state = null;
        this.stateAt = 0;
        this.nextPoll = 0;
    }

    async _link() {
        if (!this.link) this.link = await this.linkFn();
        return this.link && this.link.available !== false ? this.link : null;
    }

    /** The transfer case asked who it is, once a start (again after a miss); a yes is kept. */
    async detect() {
        if (this.settled || this.busy || this.now() < this.nextCheck) return;
        this.busy = true;
        try {
            const l = await this._link();
            if (!l) { this.nextCheck = this.now() + AGAIN_MS; return; }
            const r = await l.read(VTG, DID_ID);
            const idx = sgbdIndex(r);
            if (idx) {
                this.settled = true;
                if (this.has !== true || this.vtg !== idx) {
                    this.log.info('xdrive page: transfer case found (' + idx + ')');
                    try { this.record.set({ has: true, vtg: idx }); } catch (e) { /* not kept */ }
                }
                this.has = true; this.vtg = idx;
                return;
            }
            this.misses++;
            if (this.misses >= NO_ANSWERS) {
                this.settled = true;
                if (this.has !== true) { this.has = false; this.log.info('xdrive page: no transfer case answered, the page stays hidden'); }
                return;
            }
            this.nextCheck = this.now() + AGAIN_MS;
        } catch (e) {
            this.nextCheck = this.now() + AGAIN_MS;
        } finally { this.busy = false; }
    }

    /** One step while the page is on the screen: the DSC's identity once, then xDrive's state every POLL_MS. */
    async poll(shown) {
        if (!shown || this.has !== true || this.busy || this.now() < this.nextPoll) return;
        this.busy = true;
        this.nextPoll = this.now() + POLL_MS;
        try {
            const l = await this._link();
            if (!l) return;
            if (this.dsc === null) this.dsc = sgbdIndex(await l.read(DSC, DID_ID)) || null;
            const s = lmvState(await l.read(DSC, DID_LMV));
            if (s) { this.state = s; this.stateAt = this.now(); }
        } catch (e) { /* asked again next round */ } finally { this.busy = false; }
    }

    /** What the page shows; a state older than three rounds is no state. */
    view() {
        const fresh = this.state && this.now() - this.stateAt < POLL_MS * 3;
        return { has: this.has, vtg: this.vtg, dsc: this.dsc, state: fresh ? this.state : null, stateAt: this.stateAt };
    }
}

/**
 * The wheels as the page reads them: { front, rear, diff } in km/h (diff: front minus rear) once the car moves over
 * 10 km/h and all four came, else null. On xDrive the front axle turns a little faster through a bend; a steady
 * difference on a straight road at a steady speed is the transfer case working against a mismatched tyre.
 */
function axles(wheels, speed) {
    if (!wheels || typeof speed !== 'number' || speed < 10) return null;
    const ok = ['FL', 'FR', 'RL', 'RR'].every((k) => typeof wheels[k] === 'number' && isFinite(wheels[k]));
    if (!ok) return null;
    const front = (wheels.FL + wheels.FR) / 2, rear = (wheels.RL + wheels.RR) / 2;
    return { front, rear, diff: front - rear };
}

module.exports = { XDriveView, axles, sgbdIndex, lmvState, VTG, DSC, POLL_MS, FIRST_MS, AGAIN_MS, NO_ANSWERS };

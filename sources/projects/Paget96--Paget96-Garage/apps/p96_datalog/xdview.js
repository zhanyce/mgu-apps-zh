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
 * A car that sends no wheel speeds gets the brake unit's own (22 DB E4) on DSC_G30N and IB_G05, and on IB the mark for
 * "the car brakes by itself" from its pressures (22 DB 29) (T449).
 *
 *   const x = new XDriveView({ link, record, now, log });
 *   x.detect()          the check, call it now and then (it does nothing once settled for this start)
 *   x.poll(shown, wantFront)  one step while the page is shown (wantFront: also the transfer case's front torque)
 *   x.view()            { has: true | false | null, vtg, dsc, state: 'normal' | 'off' | null, stateAt, front, frontOpen }
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const VTG = 0x19, DSC = 0x29, DID_ID = 0xF150, DID_LMV = 0xDBE1;
const FIRST_MS = 20000;          // the first check this long after the start: the car's units are up by then
const AGAIN_MS = 60000;          // a check without an answer is asked again this much later
const NO_ANSWERS = 3;            // this many checks without an answer: no xDrive on this start
const POLL_MS = 2000;
const DID_FRONT = 0xDB32;        // the transfer case's front axle torque (T318), asked only when the car sends no split
const FRONT_MISSES = 3;          // this many reads in a row without a usable answer: not asked again this start
const FRONT_HOLD_MS = 6000;      // the last good front torque is shown this long
const FRONT_SMOOTH = 0.35;       // each new read moves the shown torque this share of the way
const CLUTCH_OPEN_NM = 5;        // this little or less to the front: the clutch is open, all to the rear
const hex2 = (b) => (b < 16 ? '0' : '') + b.toString(16).toUpperCase();
// the brake unit's own wheel speeds (T449, I396), asked only while the car sends none as a signal and only on the two
// variants they were seen on (a G07); from upstream notes, not seen on a car of ours
const DID_WHEELS = 0xDBE4;       // five s16 / 100 km/h (FL, FR, RL, RR, car), five u8 direction, four u8 quality %
const DID_PRESS = 0xDB29;        // IB only: two s16 / 10 bar, the master cylinder and the system
const BRAKE_VARIANTS = { '0F2850': 'DSC_G30N', '0F2500': 'IB_G05' };
const IB = '0F2500';
const WHEEL_MISSES = 3;          // this many reads in a row without a usable answer: not asked again this start
const WHEEL_HOLD_MS = 6000;      // the last good wheel speeds are shown this long
const SPIN_MS = 2000;            // a wheel that spun this recently gets the braking mark
const BRAKES_BAR = 3, PEDAL_BAR = 1.5;   // system this much or more with the pedal under that: the car brakes by itself
const s16 = (u, i) => { const r = (u[i] << 8) | u[i + 1]; return r & 0x8000 ? r - 0x10000 : r; };

/**
 * 62 DB E4 <19 bytes> -> { wheels: { FL, FR, RL, RR } km/h, car km/h, weak: [names], dir: { FL: 'stand' | 'forward' |
 * 'back' | null ... } }, or null. A wheel whose quality is under 10 % or over 100 % (invalid) has no value; 10 to 50 % is
 * weak. A speed is shown as its size, the direction beside it.
 */
function brakeWheels(uds) {
    if (!uds || uds.length < 22 || uds[0] !== 0x62 || uds[1] !== 0xDB || uds[2] !== 0xE4) return null;
    const names = ['FL', 'FR', 'RL', 'RR'], dirs = [null, 'forward', 'back', null];
    const out = { wheels: {}, car: s16(uds, 11) / 100, weak: [], dir: {} };
    let any = false;
    names.forEach((n, i) => {
        const q = uds[18 + i], kmh = Math.abs(s16(uds, 3 + 2 * i) / 100);
        out.dir[n] = uds[13 + i] === 0 ? 'stand' : dirs[uds[13 + i]] || null;
        if (q < 10 || q > 100 || kmh > 400) { out.wheels[n] = null; return; }
        out.wheels[n] = kmh; any = true;
        if (q <= 50) out.weak.push(n);
    });
    if (Math.abs(out.car) > 400) out.car = null;
    return any ? out : null;
}
/** 62 DB 29 <a b c d> (IB) -> { pedal, system } in bar, or null. */
function brakePress(uds) {
    if (!uds || uds.length < 7 || uds[0] !== 0x62 || uds[1] !== 0xDB || uds[2] !== 0x29) return null;
    const pedal = s16(uds, 3) / 10, system = s16(uds, 5) / 10;
    return pedal >= -10 && pedal <= 300 && system >= -10 && system <= 300 ? { pedal, system } : null;
}
/** The car brakes by itself (a traction or stability control at work): system 3 bar or more, the pedal under 1.5. */
function selfBraking(p) { return !!(p && p.system >= BRAKES_BAR && p.pedal < PEDAL_BAR); }
/** The wheels that spin now: at least 1 km/h and 5 % over the slowest, the slowest at 5 km/h or more. */
function spinning(wheels) {
    const ks = ['FL', 'FR', 'RL', 'RR'].filter((k) => wheels && typeof wheels[k] === 'number');
    if (ks.length < 2) return [];
    const slow = Math.min.apply(null, ks.map((k) => wheels[k]));
    if (slow < 5) return [];
    return ks.filter((k) => wheels[k] - slow >= 1 && wheels[k] >= slow * 1.05);
}

/** 62 F1 50 <data> -> the SGBD index ('0F2850'), or '' when the reply is not one. */
function sgbdIndex(uds) {
    if (!uds || uds[0] !== 0x62 || uds[1] !== 0xF1 || uds[2] !== 0x50 || uds.length < 6) return '';
    return Array.prototype.slice.call(uds, 3).map(hex2).join('').replace(/^0+(?=.{6})/, '');
}
/**
 * 62 DB 32 <a b ...> -> the torque the transfer case sends to the front axle in Nm: a and b signed 16 bit, Nm x 4
 * (T318, I242); null for anything else or a value out of -200 to 2500 Nm. From one upstream app on a G05 45e, not
 * seen on a car of ours.
 */
function frontTorque(uds) {
    if (!uds || uds.length < 5 || uds[0] !== 0x62 || uds[1] !== 0xDB || uds[2] !== 0x32) return null;
    let raw = (uds[3] << 8) | uds[4];
    if (raw & 0x8000) raw -= 0x10000;
    const nm = raw / 4;
    return nm >= -200 && nm <= 2500 ? nm : null;
}
/*
 * The split as an estimate (T745, I397): the front axle's torque against what the gearbox puts out, engine Nm times the
 * gear's ratio. The ratios are the 8-speed automatic's (ZF 8HP); from one upstream app, not seen on a car of ours, so
 * the page marks it as an estimate. Never on a hybrid (its motor adds torque the engine figure does not hold).
 */
const RATIOS_8HP = [5.0, 3.2, 2.143, 1.72, 1.313, 1.0, 0.823, 0.64];
const SPLIT_MIN_NM = 40;           // under this much engine torque the share says nothing
/** -> the rear axle's share in % (0 to 100), or null: front Nm, engine Nm, gear 1 to 8 (a known gear, not a guess). */
function splitEstimate(frontNm, engineNm, gear, hybrid) {
    if (hybrid || typeof frontNm !== 'number' || typeof engineNm !== 'number' || !isFinite(frontNm) || !isFinite(engineNm)) return null;
    if (engineNm < SPLIT_MIN_NM || !(gear >= 1 && gear <= 8 && gear === Math.floor(gear))) return null;
    const share = Math.max(0, frontNm) / (engineNm * RATIOS_8HP[gear - 1]);
    // more to the front than the gearbox gives: the figures do not belong together (a shift, an old read)
    if (share > 1.05) return null;
    return Math.round(100 * (1 - Math.min(1, share)));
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
        this.front = null;                                     // the transfer case's front axle torque, Nm (T318)
        this.frontAt = 0;
        this.frontMisses = 0;
        this.bw = null;                                        // the brake unit's wheel speeds (T449)
        this.bwAt = 0;
        this.bwMisses = 0;
        this.press = null;                                     // IB's brake pressures
        this.pressAt = 0;
        this.spunAt = {};                                      // wheel -> when it last spun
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

    /**
     * One step while the page is on the screen: the DSC's identity once, then xDrive's state every POLL_MS. wantFront:
     * the car sends no torque split of its own (BasicDataSet), so the transfer case's front axle torque (22 DB 32) is
     * asked too; a transfer case that gives no usable answer FRONT_MISSES times in a row is not asked again this start.
     */
    async poll(shown, wantFront, wantWheels) {
        if (!shown || this.has !== true || this.busy || this.now() < this.nextPoll) return;
        this.busy = true;
        this.nextPoll = this.now() + POLL_MS;
        try {
            const l = await this._link();
            if (!l) return;
            if (this.dsc === null) this.dsc = sgbdIndex(await l.read(DSC, DID_ID)) || null;
            const s = lmvState(await l.read(DSC, DID_LMV));
            if (s) { this.state = s; this.stateAt = this.now(); }
            if (wantFront && this.frontMisses < FRONT_MISSES) {
                let r = null;
                try { r = await l.read(VTG, DID_FRONT); } catch (e) { r = null; }
                const nm = frontTorque(r);
                // only a transfer case that never gave it is left alone: one that did is asked again after a quiet spell
                if (nm === null) { if (!this.frontSeen) this.frontMisses++; if (this.frontMisses === FRONT_MISSES) this.log.info('xdrive page: the transfer case gives no front axle torque (22 DB 32), not asked again this start'); }
                else {
                    this.frontMisses = 0; this.frontSeen = true;
                    const held = this.front !== null && this.now() - this.frontAt < FRONT_HOLD_MS;
                    this.front = held ? this.front + FRONT_SMOOTH * (nm - this.front) : nm;
                    this.frontAt = this.now();
                }
            }
            if (wantWheels) await this._wheels(l);
        } catch (e) { /* asked again next round */ } finally { this.busy = false; }
    }

    /**
     * The brake unit's wheel speeds (22 DB E4, T449) while the car sends none of its own, on DSC_G30N and IB_G05 only;
     * on IB also its pressures (22 DB 29) for the "the car brakes by itself" mark. A unit that never gave a usable
     * answer WHEEL_MISSES times in a row is not asked again this start.
     */
    async _wheels(l) {
        if (!this.dsc || !BRAKE_VARIANTS[this.dsc] || this.bwMisses >= WHEEL_MISSES) return;
        let r = null;
        try { r = brakeWheels(await l.read(DSC, DID_WHEELS)); } catch (e) { r = null; }
        if (!r) {
            if (!this.bwSeen && ++this.bwMisses === WHEEL_MISSES) this.log.info('xdrive page: the brake unit gives no wheel speeds (22 DB E4), not asked again this start');
            return;
        }
        this.bwMisses = 0; this.bwSeen = true;
        this.bw = r; this.bwAt = this.now();
        spinning(r.wheels).forEach((k) => { this.spunAt[k] = this.bwAt; });
        if (this.dsc === IB) {
            let p = null;
            try { p = brakePress(await l.read(DSC, DID_PRESS)); } catch (e) { p = null; }
            if (p) { this.press = p; this.pressAt = this.now(); }
        }
    }

    /**
     * What the page shows; a state older than three rounds is no state. front: the transfer case's front axle torque
     * in Nm (smoothed), held FRONT_HOLD_MS after the last good read, else null; frontOpen: the clutch is open (all to
     * the rear).
     */
    view() {
        const fresh = this.state && this.now() - this.stateAt < POLL_MS * 3;
        const fr = this.front !== null && this.now() - this.frontAt < FRONT_HOLD_MS ? this.front : null;
        const bw = this.bw && this.now() - this.bwAt < WHEEL_HOLD_MS ? this.bw : null;
        const p = this.press && this.now() - this.pressAt < WHEEL_HOLD_MS ? this.press : null;
        let braking = null;
        if (selfBraking(p)) {
            // the mark on the wheels that spun in the last 2 s, else on all four
            const spun = Object.keys(this.spunAt).filter((k) => this.now() - this.spunAt[k] <= SPIN_MS);
            braking = spun.length ? spun : ['FL', 'FR', 'RL', 'RR'];
        }
        return { has: this.has, vtg: this.vtg, dsc: this.dsc, state: fresh ? this.state : null, stateAt: this.stateAt,
            front: fr, frontOpen: fr === null ? null : fr <= CLUTCH_OPEN_NM,
            wheels: bw ? bw.wheels : null, weak: bw ? bw.weak : [], braking: braking };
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

/**
 * The car's own torque split (T121, I108): BasicDataSet valueDistributionLongitudinalTorqueRearAxisFrontAxis and its
 * qualifier -> the share to the rear axle in %, or null. Taken only when the qualifier says valid (2 or 10, or a name
 * starting SIGNALWERT_IST_GUELTIG, "with recalibration needed" included). Two upstream readings of the field differ:
 * the share in % (1 to 100) or in steps of 0.01 % (up to 10000). xDrive always drives the rear, so a share of 1 % or
 * less does not happen: 1 to 100 is read as %, 101 to 10000 as 0.01 %; 0, 65535 and anything else is no value.
 * Neither reading is proven on a car (from two upstream apps, both marked not seen on a car).
 */
const SPLIT_FRESH_MS = 10000;
/**
 * xDrive's mode as the car sends it (T121, I108): MDrive statusMSystem, a struct whose statusAllWheelSetup names the
 * setup (_4WD_STANDARD 4WD, _4WD_ALTERNATIV 4WD Sport, _2WD 2WD with all to the rear, AWDSAND Sand) and whose
 * qualifierFunctionAllWheel says FUNKTION_NICHT_VERFUEGBAR_FEHLER when xDrive is derated or off. Only these names
 * are taken (with or without the leading underscore); a number or any other name is no mode, never a guess.
 * -> { mode: the shown name or null, derated: true or false } or null when neither is known. Not seen on a car yet.
 * Asked every MODE_POLL_MS and shown while MODE_FRESH_MS old at most: the car may notify it only when it changes.
 */
const MODE_NAMES = { '4WD_STANDARD': '4WD', '4WD_ALTERNATIV': '4WD Sport', '2WD': '2WD', AWDSAND: 'Sand' };
const MODE_POLL_MS = 5000, MODE_FRESH_MS = 15000;
function mSystem(v) {
    if (!v || typeof v !== 'object') return null;
    const raw = typeof v.statusAllWheelSetup === 'string' ? v.statusAllWheelSetup.replace(/^_/, '') : null;
    const mode = raw && Object.prototype.hasOwnProperty.call(MODE_NAMES, raw) ? MODE_NAMES[raw] : null;
    const q = v.qualifierFunctionAllWheel, derated = typeof q === 'string' && /^FUNKTION_NICHT_VERFUEGBAR/.test(q);
    return mode === null && !derated ? null : { mode, derated };
}

function rearShare(raw, qual) {
    const valid = qual === 2 || qual === 10 || (typeof qual === 'string' && /^SIGNALWERT_IST_GUELTIG/.test(qual));
    if (!valid || typeof raw !== 'number' || !isFinite(raw) || raw !== Math.round(raw)) return null;
    if (raw >= 1 && raw <= 100) return raw;
    if (raw > 100 && raw <= 10000) return raw / 100;
    return null;
}

module.exports = { XDriveView, axles, splitEstimate, RATIOS_8HP, SPLIT_MIN_NM, sgbdIndex, lmvState, rearShare, mSystem, MODE_NAMES, MODE_POLL_MS, MODE_FRESH_MS, frontTorque, SPLIT_FRESH_MS, VTG, DSC, POLL_MS, FIRST_MS, AGAIN_MS, NO_ANSWERS,
    FRONT_MISSES, FRONT_HOLD_MS, CLUTCH_OPEN_NM, brakeWheels, brakePress, selfBraking, spinning, BRAKE_VARIANTS, DID_WHEELS, DID_PRESS,
    WHEEL_MISSES, WHEEL_HOLD_MS };

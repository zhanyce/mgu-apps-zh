// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * incline.js - the Incline page's reads (T447, I394): how steeply the car stands, pitch and roll in degrees, from the
 * airbag unit's own acceleration sensor. Reads only (the kit's readonly-diag.js through xdlink.js): nothing is written.
 *
 * Which car: the airbag unit (ACSM, 0x01) is asked who it is (22 F1 50), once a start, a while after the start. Only
 * the one variant this read is known on (0F2040) gets the page; that is kept (incline.json), so the page is there from
 * the next start on at once. Any other answer, or NO_ANSWERS reads without one, and the page stays hidden.
 *
 * While the page is on the screen, every POLL_MS: 22 41 01. The reply's data is exactly 30 bytes: six blocks of a u32
 * big endian and one qualifier byte, accX, accY, accZ (m/s2), rateX, rateY, rateZ (deg/s); value = raw x scale +
 * offset. A field counts only with qualifier 2 and raw not FFFFFFFF. Seen on a G07 in an upstream app; the axes and
 * their signs are not confirmed on a car of ours.
 *
 *   pitch = atan2(ax, sqrt(ay^2 + az^2))  + nose up      roll = atan2(ay, az)  + right side down
 * only when the whole vector is 7.5 to 12 m/s2 (else the car is being shaken). Moving: the car's own speeding up
 * (dv/dt, over 0.3 to 1.5 s) is taken off ax and v x the yaw rate off ay, both the other way round in reverse; nothing
 * over 40 km/h. Smoothed over 0.4 s. The last angle is held up to 15 s, marked old.
 *
 * Zero: on flat ground, standing (under 0.5 km/h), the mean of the last 4 s (2 readings at least) becomes the zero;
 * refused when they spread over 1.5 deg or the angle is over 15 deg. No "safe angle" warning: nobody knows it.
 *
 *   const x = new Incline({ link, record, now, log });
 *   x.detect()                       the check, now and then (nothing once settled for this start)
 *   x.poll(shown, car)               one step while the page is shown; car: { speed km/h, reverse: bool }
 *   x.view()                         { has, pitch, roll, old, at, zero: { pitch, roll } | null, why }
 *   x.zero()                         -> null when set, or why not in a few words
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const ACSM = 0x01, DID_ID = 0xF150, DID_ACC = 0x4101, VARIANT = '0F2040';
const FIRST_MS = 20000, AGAIN_MS = 60000, NO_ANSWERS = 3;
const POLL_MS = 200;
const SCALE = [0.02, 0.02, 0.02, 0.01, 0.05, 0.005], OFFSET = [-41, -41, -20.92, -328, -102.5, -163.84];
const G_MIN = 7.5, G_MAX = 12;
const MAX_KMH = 40, SMOOTH_S = 0.4, HOLD_MS = 15000;
const DV_MIN_MS = 300, DV_MAX_MS = 1500;
const ZERO_MS = 4000, ZERO_MIN = 2, ZERO_SPREAD = 1.5, ZERO_MAX = 15, STAND_KMH = 0.5;
const DEG = 180 / Math.PI;
const hex2 = (b) => (b < 16 ? '0' : '') + b.toString(16).toUpperCase();

/** 62 F1 50 <data> -> the SGBD index ('0F2040'), or '' when the reply is not one. */
function sgbdIndex(uds) {
    if (!uds || uds[0] !== 0x62 || uds[1] !== 0xF1 || uds[2] !== 0x50 || uds.length < 6) return '';
    return Array.prototype.slice.call(uds, 3).map(hex2).join('').replace(/^0+(?=.{6})/, '');
}

/** 62 41 01 <30 bytes> -> [accX, accY, accZ, rateX, rateY, rateZ], each a number or null; null for anything else. */
function decode(uds) {
    if (!uds || uds.length !== 33 || uds[0] !== 0x62 || uds[1] !== 0x41 || uds[2] !== 0x01) return null;
    const out = [];
    for (let i = 0; i < 6; i++) {
        const o = 3 + i * 5;
        const raw = ((uds[o] << 24) >>> 0) + (uds[o + 1] << 16) + (uds[o + 2] << 8) + uds[o + 3];
        out.push(uds[o + 4] === 2 && raw !== 0xFFFFFFFF ? raw * SCALE[i] + OFFSET[i] : null);
    }
    return out;
}

/** The angles of an acceleration vector in degrees { pitch, roll }, or null when it is no steady gravity (7.5 to 12 m/s2). */
function angles(ax, ay, az) {
    if (![ax, ay, az].every((x) => typeof x === 'number' && isFinite(x))) return null;
    const g = Math.sqrt(ax * ax + ay * ay + az * az);
    if (g < G_MIN || g > G_MAX) return null;
    return { pitch: Math.atan2(ax, Math.sqrt(ay * ay + az * az)) * DEG, roll: Math.atan2(ay, az) * DEG };
}

class Incline {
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
        this.zeroAt = rec && rec.zero && typeof rec.zero.pitch === 'number' && typeof rec.zero.roll === 'number' ? { pitch: rec.zero.pitch, roll: rec.zero.roll } : null;
        this.settled = false;
        this.nextPoll = 0;
        this.p = null; this.r = null; this.at = 0;              // smoothed raw angles (before the zero), when
        this.speeds = [];                                      // [t, km/h] for dv/dt
        this.raw = [];                                         // [t, pitch, roll] standing, for the zero
        this.why = null;
    }

    async _link() {
        if (!this.link) this.link = await this.linkFn();
        return this.link && this.link.available !== false ? this.link : null;
    }

    _keep() { try { this.record.set({ has: this.has === true, zero: this.zeroAt }); } catch (e) { /* not kept */ } }

    /** The airbag unit asked who it is, once a start (again after no answer); only 0F2040 gets the page. */
    async detect() {
        if (this.settled || this.busy || this.now() < this.nextCheck) return;
        this.busy = true;
        try {
            const l = await this._link();
            if (!l) { this.nextCheck = this.now() + AGAIN_MS; return; }
            const r = await l.read(ACSM, DID_ID);
            const idx = sgbdIndex(r);
            if (idx || (r && r[0] === 0x7F)) {
                this.settled = true;
                const yes = idx === VARIANT;
                if (yes && this.has !== true) { this.has = true; this.log.info('incline: airbag unit ' + idx + ', the Incline page is on'); this._keep(); }
                else if (!yes) {
                    this.log.info('incline: airbag unit ' + (idx || 'refused 22 F1 50') + ', not the one the read is known on, the page stays hidden');
                    if (this.has === true) { this.has = false; this._keep(); } else this.has = false;
                }
                return;
            }
            if (++this.misses >= NO_ANSWERS) { this.settled = true; if (this.has !== true) this.has = false; return; }
            this.nextCheck = this.now() + AGAIN_MS;
        } catch (e) {
            this.nextCheck = this.now() + AGAIN_MS;
        } finally { this.busy = false; }
    }

    /** One step while the page is shown: 22 41 01, every POLL_MS. car: { speed, reverse }. */
    async poll(shown, car) {
        const t = this.now();
        const c = car || {};
        if (typeof c.speed === 'number' && isFinite(c.speed)) {
            this.speeds.push([t, c.speed]);
            while (this.speeds.length && t - this.speeds[0][0] > DV_MAX_MS) this.speeds.shift();
        }
        if (!shown || this.has !== true || this.busy || t < this.nextPoll) return;
        this.busy = true;
        this.nextPoll = t + POLL_MS;
        try {
            const l = await this._link();
            if (!l) return;
            this.feed(this.now(), decode(await l.read(ACSM, DID_ACC)), c);
        } catch (e) { /* asked again next round */ } finally { this.busy = false; }
    }

    /** One decoded reply at t (exported for the tests through the class). */
    feed(t, v, car) {
        const c = car || {};
        if (!v) { this.why = 'no reading'; return; }
        const speed = typeof c.speed === 'number' && isFinite(c.speed) ? c.speed : null;
        if (speed !== null && speed > MAX_KMH) { this.why = 'over ' + MAX_KMH + ' km/h'; return; }
        let ax = v[0], ay = v[1];
        const az = v[2], yaw = v[5];
        const sign = c.reverse ? -1 : 1;
        if (speed !== null && speed >= STAND_KMH) {
            // the car's own speeding up and its turning are no slope: off the sensor's values
            const a = this.accel(t);
            if (a === null || typeof ax !== 'number') { this.why = 'moving, no steady speed'; return; }
            ax -= sign * a;
            if (typeof ay === 'number') ay -= typeof yaw === 'number' ? sign * (speed / 3.6) * (yaw / DEG) : 0;
        }
        const g = angles(ax, ay, az);
        if (!g) { this.why = 'the car is moving about'; return; }
        this.why = null;
        const dt = this.at ? Math.max(0, (t - this.at) / 1000) : Infinity;
        const k = dt === Infinity || t - this.at > HOLD_MS ? 1 : 1 - Math.exp(-dt / SMOOTH_S);
        this.p = this.p === null || k === 1 ? g.pitch : this.p + k * (g.pitch - this.p);
        this.r = this.r === null || k === 1 ? g.roll : this.r + k * (g.roll - this.r);
        this.at = t;
        if (speed !== null && speed < STAND_KMH) {
            this.raw.push([t, g.pitch, g.roll]);
            while (this.raw.length && t - this.raw[0][0] > ZERO_MS) this.raw.shift();
        } else this.raw = [];
    }

    /** dv/dt in m/s2 over 0.3 to 1.5 s of speeds, or null. */
    accel(t) {
        const s = this.speeds.filter((q) => t - q[0] <= DV_MAX_MS);
        if (s.length < 2) return null;
        const a = s[0], b = s[s.length - 1];
        if (b[0] - a[0] < DV_MIN_MS) return null;
        return ((b[1] - a[1]) / 3.6) / ((b[0] - a[0]) / 1000);
    }

    /** The zero from the last 4 s standing: null when set, or why not. */
    zero() {
        const t = this.now();
        const r = this.raw.filter((q) => t - q[0] <= ZERO_MS);
        if (r.length < ZERO_MIN) return 'Stand still a few seconds first';
        const mean = (i) => r.reduce((s, q) => s + q[i], 0) / r.length;
        const spread = (i) => Math.max.apply(null, r.map((q) => q[i])) - Math.min.apply(null, r.map((q) => q[i]));
        if (spread(1) > ZERO_SPREAD || spread(2) > ZERO_SPREAD) return 'The car is not standing steady';
        const p = mean(1), q = mean(2);
        if (Math.abs(p) > ZERO_MAX || Math.abs(q) > ZERO_MAX) return 'Over ' + ZERO_MAX + ' degrees: that is no flat ground';
        this.zeroAt = { pitch: p, roll: q };
        this.log.info('incline: zero set at pitch ' + p.toFixed(1) + ', roll ' + q.toFixed(1));
        this._keep();
        return null;
    }
    clearZero() { this.zeroAt = null; this._keep(); }

    /** What the page shows: angles after the zero; old: no fresh reading for a second, gone after 15 s. */
    view() {
        const t = this.now(), age = this.at ? t - this.at : Infinity;
        const z = this.zeroAt || { pitch: 0, roll: 0 };
        const ok = this.p !== null && age <= HOLD_MS;
        return { has: this.has, pitch: ok ? this.p - z.pitch : null, roll: ok ? this.r - z.roll : null, old: ok && age > 1000,
            at: this.at, zero: this.zeroAt, why: this.why };
    }
}

/** A pitch in degrees as a road grade in %. */
function grade(deg) { return typeof deg === 'number' && isFinite(deg) ? Math.tan(deg / DEG) * 100 : null; }

module.exports = { Incline, decode, angles, sgbdIndex, grade, ACSM, DID_ACC, VARIANT, POLL_MS, MAX_KMH, HOLD_MS, FIRST_MS, NO_ANSWERS };

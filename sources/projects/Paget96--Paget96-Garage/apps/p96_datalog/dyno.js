// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Datalog dyno: a dyno sheet from a full throttle pull in one gear (owner, 2026-11-26 18:15).
 *
 * While the car drives, every sample at full throttle (the accelerator pedal at 90 % or more; without the pedal: the
 * engine near the most torque seen), in one gear from 2nd up (1st is traction and launch control limited), with the
 * rpm climbing, is a piece of a pull. A pull ends when the gear changes, the torque drops (lift) or the rpm stops climbing; one that
 * covered 1 500 rpm or more is kept. Its torque is binned every 250 rpm and smoothed; power comes from torque and
 * rpm (hp = Nm x rpm / 7 121, mechanical hp). Both are corrected to standard air with the SAE J1349 factor of the
 * air at the pull, like the run times.
 *
 * Torque is the engine unit's own figure (clutch torque, or the car's torque signal): an estimate at the engine,
 * not a dyno measurement and not at the wheels.
 *
 *   const dyno = new PullLog({ file, air: () => ({ intake, kPa }) });
 *   dyno.feed(tMs, { rpm, torque, gear, pedal })     every sample (pedal %: optional)
 *   dyno.last                                 { at, gear, cf, rpm: [..], torque: [..] (Nm, measured), from, to }
 *   dyno.pin(pull | null)                     pins a pull as the baseline (T125, I111), kept in the file: dyno.base
 *   sheet(pull) -> { rpm, torque, power (corrected), peakPower: { v, rpm }, peakTorque: { v, rpm } }
 */
const fs = require('fs');
const SV = require('./saver');   // never written while a measurement runs (T700)
const M = require('./maths');

const HP = 7120.9;           // Nm x rpm / HP = mechanical hp (745.7 W)
const BIN = 250;             // rpm per point of the sheet
const MIN_SPAN = 1500;       // rpm a pull must cover
const STOPPED_RPM = 400, HYBRID_HOLD_MS = 2000;   // a hybrid's engine stopped, and the time after it starts again
const KEEP = 20;

/** hp from torque (Nm) and rpm. */
const power = (nm, rpm) => nm * rpm / HP;

/* ---------- the curve from the car's motion (T125, I111; done right per T548, I456) ---------- */

const BEFORE_MS = 3000;      // the cruise before a pull its grade comes from
const G = M.G;
const RHO_STD = 1.2;         // kg/m³, when the outside air or its pressure is not known
const ROLL = 0.013;          // rolling resistance coefficient
const TYRE_R = 0.33;         // m, the tyre's rolling radius for the overall ratio (spinning parts)
const ACC_WIN_MS = 500;      // the acceleration: the slope of the wheel speed over this window
const MIN_G = 0.12, MIN_KMH = 15, MIN_RPM = 1200, RATIO_TOL = 0.04;
const MBIN = 100;            // rpm per point of the motion curve, smoothed over 5
/** The body's drag area CdA, m² (I111). */
const BODY = { saloon: 0.62, touring: 0.72, suv: 0.95 };

/** The grade of the cruise in the ring (T548): 1.5 s or more of it, ending within a second of t; else null. */
function gradeBefore(ring, t) {
    if (ring.length < 3 || t - ring[ring.length - 1][0] > 1000 || ring[ring.length - 1][0] - ring[0][0] < 1500) return null;
    const s = new M.SlopeMeter();
    s.start(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) s.feed(ring[i][0], ring[i][1], ring[i][2]);
    return s.grade();
}

/** Air density, kg/m³, from the outside temperature (°C) and the air pressure (kPa); null when either is not known. */
function density(outside, kPa) {
    if (typeof outside !== 'number' || typeof kPa !== 'number' || !(kPa > 50) || outside < -50 || outside > 60) return null;
    return kPa * 1000 / (287.05 * (outside + 273.15));
}

/**
 * The curve from the car's motion (T125, T548): from the wheel speed's own change (a straight line over 0.5 s round
 * each sample, not the acceleration sensor, which tilts with the car), what moved the car: its mass with the spinning
 * parts of this gear (1.04 + 0.0025 x the overall ratio squared), the grade from the cruise before, rolling (0.013) and
 * the air (0.5 x density x CdA x speed squared), times the speed. car: { mass kg, cda m², loss 0..0.4 }. Only samples
 * over 0.12 g, 15 km/h and 1 200 rpm whose revs to speed stay within 4 % of the pull's (no slip, no clutch); 100 rpm
 * bins smoothed over five, corrected to standard air like the engine's sheet.
 * -> { rpm, wheel hp, power hp (at the engine), torque Nm (at the engine), peakPower, peakTorque, peakWheel, rho,
 *      rhoKnown, grade, gradeFrom } or { why } when it cannot be made.
 */
function motion(pull, car) {
    if (!car || !(car.mass > 0) || !(car.cda > 0)) return { why: 'weight' };
    if (!pull || !Array.isArray(pull.t) || !Array.isArray(pull.v) || pull.v.length !== pull.rpm.length) return { why: 'speed' };
    if (typeof pull.grade !== 'number' || !isFinite(pull.grade)) return { why: 'grade' };
    const n = pull.v.length, t = pull.t, v = pull.v;
    const ratios = [];
    for (let i = 0; i < n; i++) if (v[i] > MIN_KMH) ratios.push(pull.rpm[i] / v[i]);
    if (ratios.length < 10) return { why: 'speed' };
    ratios.sort((a, b) => a - b);
    const ratio = ratios[Math.floor(ratios.length / 2)];
    const rhoKnown = density(pull.outside, pull.kPa), rho = rhoKnown || RHO_STD;
    // the overall ratio (engine to wheel turns) for the spinning parts: rpm per km/h with the tyre's radius
    const overall = ratio * (2 * Math.PI * TYRE_R * 3.6) / 60;
    const delta = 1.04 + 0.0025 * overall * overall;
    const loss = typeof car.loss === 'number' && car.loss >= 0 && car.loss < 0.4 ? car.loss : 0.15;
    const bins = {};
    let j0 = 0;
    for (let i = 0; i < n; i++) {
        const vi = v[i], r = pull.rpm[i];
        while (j0 < i && t[j0] < t[i] - ACC_WIN_MS / 2) j0++;
        if (typeof vi !== 'number' || vi < MIN_KMH || r < MIN_RPM || Math.abs(r / vi / ratio - 1) > RATIO_TOL) continue;
        // the wheel speed's slope over the window round this sample (least squares)
        let sn = 0, st = 0, sv = 0, stt = 0, stv = 0;
        for (let j = j0; j < n && t[j] <= t[i] + ACC_WIN_MS / 2; j++) {
            if (typeof v[j] !== 'number') continue;
            const x = t[j] / 1000, y = v[j] / 3.6;
            sn++; st += x; sv += y; stt += x * x; stv += x * y;
        }
        const den = sn * stt - st * st;
        if (sn < 3 || !(den > 0)) continue;
        const a = (sn * stv - st * sv) / den;
        if (a < MIN_G * G) continue;
        const ms = vi / 3.6;
        const force = car.mass * delta * a + car.mass * G * (pull.grade + ROLL) + 0.5 * rho * car.cda * ms * ms;
        const wheelW = force * ms;
        const b = Math.round(r / MBIN) * MBIN;
        (bins[b] = bins[b] || []).push(wheelW);
    }
    const rpm = Object.keys(bins).map(Number).sort((a, b) => a - b);
    if (rpm.length < 5 || rpm[rpm.length - 1] - rpm[0] < MIN_SPAN - MBIN) return { why: 'pull' };
    const raw = rpm.map((r) => bins[r].reduce((s, x) => s + x, 0) / bins[r].length);
    const cf = typeof pull.cf === 'number' && pull.cf > 0 ? pull.cf : 1;
    const smooth = raw.map((x, i) => { const w = raw.slice(Math.max(0, i - 2), i + 3); return w.reduce((s, y) => s + y, 0) / w.length; });
    const wheel = smooth.map((w) => w * cf / 745.7);
    const pw = wheel.map((h) => h / (1 - loss));
    const torque = pw.map((h, i) => h * 745.7 / (rpm[i] * Math.PI / 30));
    const peak = (arr) => arr.reduce((k, x, i) => (x > arr[k] ? i : k), 0);
    const ip = peak(pw), it = peak(torque);
    return { rpm: rpm, wheel: wheel, power: pw, torque: torque, cf: cf, corrected: cf !== 1, loss: loss,
        peakPower: { v: pw[ip], rpm: rpm[ip] }, peakTorque: { v: torque[it], rpm: rpm[it] }, peakWheel: { v: wheel[ip], rpm: rpm[ip] },
        rho: rho, rhoKnown: rhoKnown !== null, grade: pull.grade, gradeFrom: pull.gradeFrom || null };
}

class PullLog {
    constructor(opts) {
        this.o = opts || {};
        this.pulls = [];
        this.file = this.o.file || null;
        if (this.file) {
            try {
                const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
                if (Array.isArray(j.pulls)) this.pulls = j.pulls;
                if (j.base && Array.isArray(j.base.rpm) && Array.isArray(j.base.torque)) this.base = j.base;
            } catch (e) { /* none yet */ }
        }
        this.base = this.base || null;
        this.maxTorque = 0;
        this.cur = null;
    }
    get last() { return this.pulls.length ? this.pulls[this.pulls.length - 1] : null; }

    /**
     * The baseline pull (T125, I111): a pull the driver pinned is drawn faint behind the one shown, with the gain at the
     * peaks. It is kept apart from the last 20 pulls, so it stays when newer ones push it out; null unpins.
     */
    pin(pull) {
        this.base = pull && Array.isArray(pull.rpm) && pull.rpm.length > 1 ? pull : null;
        this._save();
    }
    _save() {
        if (!this.file) return;
        const j = { v: 1, pulls: this.pulls };
        if (this.base) j.base = this.base;
        try { SV.saver.write(this.file, JSON.stringify(j)); } catch (e) { if (this.o.log) this.o.log.warn('dyno: ' + e.message); }
    }

    /** Full throttle now: the pedal at 90 % or more; without a pedal reading, at least 150 Nm and 60 % of the most torque seen. */
    full(nm, pedal) {
        if (typeof pedal === 'number' && isFinite(pedal)) return pedal >= 90 && nm >= 100;
        return nm >= 150 && nm >= 0.6 * this.maxTorque;
    }

    feed(t, d) {
        const rpm = d.rpm, nm = d.torque, gear = d.gear;
        if (typeof rpm !== 'number' || typeof nm !== 'number' || !isFinite(rpm) || !isFinite(nm)) return;
        if (nm > this.maxTorque) this.maxTorque = nm;
        const c = this.cur;
        // a plug-in hybrid (T47): its engine stops while driving and starts again with a jump of revs that is no pull. A
        // stopped engine ends a pull, and none starts in the HYBRID_HOLD_MS after it came on. Only on a car the engine
        // profile calls a hybrid (opts.hybrid()), so a petrol or diesel car's pulls are as before.
        if (this.o.hybrid && this.o.hybrid()) {
            if (rpm < STOPPED_RPM) { this.stoppedAt = t; if (c) this._end(t); return; }
            if (!c && this.stoppedAt != null && t - this.stoppedAt < HYBRID_HOLD_MS) return;
        }
        const going = typeof gear === 'number' && gear >= 2 && this.full(nm, d.pedal);
        if (c && (!going || gear !== c.gear || rpm < c.top - 80)) { this._end(t); }
        // the last seconds before a pull (T548): the road's grade from the cruise before it, when the car was not pulling
        if (!going) { this._before(t, d.speed, d.gLong); return; }
        if (!this.cur) {
            const a = this.o.air ? this.o.air() || {} : {};
            this.cur = { at: t, gear: gear, top: rpm, rpm: [], torque: [], intake: a.intake, kPa: a.kPa, outside: a.outside,
                grade: gradeBefore(this.ring || [], t), t0: t, t: [], v: [], slope: new M.SlopeMeter() };
            this.cur.slope.start(t, d.speed);
            this.ring = [];
        } else this.cur.slope.feed(t, d.speed, d.gLong);
        const p = this.cur;
        // a pull is a few seconds in one gear: one that never ends (held at the limiter, a stuck reading) is cut at 3 000
        // samples, so its arrays never grow without end
        if (p.rpm.length >= 3000) { this._end(t); return; }
        if (rpm >= p.top) p.top = rpm;
        p.rpm.push(Math.round(rpm)); p.torque.push(Math.round(nm * 10) / 10);
        // the speed with its time, for the curve from the car's motion (T125); null where the car sent none
        const v = d.speed;
        p.t.push(Math.round(t - p.t0)); p.v.push(typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : null);
    }
    /** Keeps BEFORE_MS of samples while no pull runs: [t, km/h, gLong]. */
    _before(t, kmh, g) {
        const r = this.ring || (this.ring = []);
        if (typeof kmh !== 'number' || !isFinite(kmh)) return;
        r.push([t, kmh, typeof g === 'number' && isFinite(g) ? g : null]);
        while (r.length && t - r[0][0] > BEFORE_MS) r.shift();
    }

    _end(t) {
        const p = this.cur;
        this.cur = null;
        if (!p || p.rpm.length < 10 || p.top - p.rpm[0] < MIN_SPAN) return;
        const cf = M.sae(p.intake, p.kPa);
        const pull = { at: Math.round(t), gear: p.gear, cf: cf === null ? null : Math.round(cf * 10000) / 10000, from: p.rpm[0], to: p.top, rpm: p.rpm, torque: p.torque,
            // for the curve from the car's motion (T125, T548): times (ms from the start), speeds, the grade before, the air
            // the grade from the cruise before; a pull straight after another (a shift) has none, then the pull's own
            t: p.t, v: p.v, grade: p.grade !== null ? p.grade : p.slope.grade(), gradeFrom: p.grade !== null ? 'before' : p.slope.grade() !== null ? 'pull' : null, outside: typeof p.outside === 'number' ? p.outside : null, kPa: typeof p.kPa === 'number' ? p.kPa : null };
        this.pulls.push(pull);
        if (this.pulls.length > KEEP) this.pulls.splice(0, this.pulls.length - KEEP);
        this._save();
        if (this.o.onPull) this.o.onPull(pull);
    }
}

/**
 * The sheet of a pull: torque averaged in 250 rpm bins and smoothed (three points), corrected by the pull's factor,
 * power from it; the peaks. null without a pull.
 */
function sheet(pull) {
    if (!pull || !pull.rpm || pull.rpm.length < 2) return null;
    const bins = {};
    pull.rpm.forEach((r, i) => {
        const b = Math.round(r / BIN) * BIN;
        (bins[b] = bins[b] || []).push(pull.torque[i]);
    });
    const rpm = Object.keys(bins).map(Number).sort((a, b) => a - b);
    const raw = rpm.map((r) => bins[r].reduce((a, x) => a + x, 0) / bins[r].length);
    const cf = typeof pull.cf === 'number' && pull.cf > 0 ? pull.cf : 1;
    const torque = raw.map((v, i) => {
        const a = raw[i - 1] == null ? v : raw[i - 1], b = raw[i + 1] == null ? v : raw[i + 1];
        return (a + 2 * v + b) / 4 * cf;
    });
    const pw = torque.map((nm, i) => power(nm, rpm[i]));
    let pp = 0, pt = 0;
    pw.forEach((v, i) => { if (v > pw[pp]) pp = i; });
    torque.forEach((v, i) => { if (v > torque[pt]) pt = i; });
    return { rpm: rpm, torque: torque, power: pw, cf: cf, corrected: cf !== 1,
        peakPower: { v: pw[pp], rpm: rpm[pp] }, peakTorque: { v: torque[pt], rpm: rpm[pt] } };
}

module.exports = { PullLog, sheet, power, motion, density, gradeBefore, BODY, HP, BIN, MIN_SPAN };

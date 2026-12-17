// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Datalog Shifts (T200, I140, with the shift part of T548, I456): upshift times, kickdown times, the same upshifts by
 * gearbox oil, and the pull in g per gear and 250 rpm, all from what the car sends anyway (revs, speed, gear, torque,
 * pedal, forward g). Nothing is asked of the gearbox.
 *
 * Gear ratios: each gear's revs per km/h, learned only under load (over LOAD_NM, or LOAD_G forward) in a gear held a
 * second or more, so a lift or a coast never teaches a wrong one (T548). A gear's ratio counts from RATIO_N samples.
 *
 * Upshift: under load in the second before the gear went up. The shift starts where the revs stop climbing in the old
 * gear (the highest revs from a second before the gear signal to UP_LOOK_MS after it) and ends where the revs match the
 * new gear's ratio at the speed (within MATCH). Counted from UP_MIN to UP_MAX s; a change whose end is not seen within
 * UP_WAIT_MS, or whose new gear has no ratio yet, is not counted.
 *
 * Kickdown: the pedal going to full throttle (FULL_PCT) from under FOOT_FROM_PCT within the second before, with the
 * gearbox oil warm (WARM_C; the engine oil WARM_ENGINE_C when the gearbox's is not read), never within NEAR_SHIFT_MS of
 * a gear change (a change already started is no kickdown, T548). The time runs from the foot to the torque at
 * KICK_SHARE of the most seen at those revs at full throttle, and at least KICK_NM over the torque at the foot, within KICK_WAIT_MS. A
 * gear lower at that moment: a kickdown, timed per driving mode; the same gear: "held the gear", counted only.
 *
 * Pull per gear: the forward g at full throttle per gear and 250 rpm (2 000 to 6 500), the newer samples weighing more.
 *
 *   const s = new ShiftLog({ file, log });
 *   s.feed(t, { rpm, speed, gear, torque, pedal, gLong, gearbox, oil, mode })   every car sample (mode: modeName())
 *   s.view(gearboxNow) -> { gearbox, ups: [{ ch, n, avg, best, last }], kick: [{ mode, n, avg, best, held }],
 *                           oil: [{ band, n, avg }], pull: [[g or null per 250 rpm] per gear] }
 *
 * Node 8. Only numbers, no car and no screen in here. No position is kept.
 */
const fs = require('fs');
const SV = require('./saver');   // never written while a measurement runs (T700)
const { modeClass } = (function () { try { return require('./garage_drivemode'); } catch (e) { return require('../../lib/drivemode'); } })();

const LOAD_NM = 150, LOAD_G = 0.08;        // under load
const RATIO_MIN_KMH = 20, RATIO_N = 20, RATIO_HOLD_MS = 1000;
const UP_LOOK_MS = 400, UP_WAIT_MS = 2500, MATCH = 0.03, UP_MIN = 0.05, UP_MAX = 1.5;
const FULL_PCT = 90, FOOT_FROM_PCT = 60, LIFT_PCT = 80;
const WARM_C = 60, WARM_ENGINE_C = 70;
const NEAR_SHIFT_MS = 1000, KICK_WAIT_MS = 2500, KICK_NM = 150, KICK_SHARE = 0.85;
const RPM0 = 2000, RPM_STEP = 250, COLS = 18;   // the pull grid: 2 000 to 6 500 rpm
const KEEP = 100;                                // shifts kept per change, kickdowns per mode
const MODES = ['Eco Pro', 'Comfort', 'Sport', 'Sport+'];
const BANDS = [['under 40 °C', -99, 40], ['40 to 70 °C', 40, 70], ['70 to 100 °C', 70, 100], ['over 100 °C', 100, 999]];
const SAVE_MS = 30000;

const num = (x) => typeof x === 'number' && isFinite(x);
const r2 = (x) => Math.round(x * 100) / 100;

/** The driving mode's name for the Kickdown table, from the car's raw value (FES actualValueModeDrivingExperience), or null. */
function modeName(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw), s = String(raw).toUpperCase();
    if (n === 2 || /SPORT_?PLUS|SPORTPLUS/.test(s)) return 'Sport+';
    const c = modeClass(raw);
    return c === 'sport' ? 'Sport' : c === 'comfort' ? 'Comfort' : c === 'eco' ? 'Eco Pro' : null;
}

/** The mean of a list, or null. */
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/** The mean of the quickest tenth, from ten on; else null. */
function bestTenth(a) {
    if (a.length < 10) return null;
    const s = a.slice().sort((x, y) => x - y);
    return mean(s.slice(0, Math.max(1, Math.floor(s.length / 10))));
}

class ShiftLog {
    constructor(o) {
        this.o = o || {};
        this.ratio = {}; this.ratioN = {};
        this.ups = {};          // '1>2': [[at, s, oil °C or null]]
        this.kick = {};         // mode: { t: [s], held: n }
        this.pull = {};         // gear: [g or null] x COLS
        this.tqMax = {};        // rpm bin: the most torque seen there
        this.maxTq = 0;
        if (this.o.file) {
            try {
                const j = JSON.parse(fs.readFileSync(this.o.file, 'utf8'));
                ['ratio', 'ratioN', 'ups', 'kick', 'pull', 'tqMax'].forEach((k) => { if (j[k] && typeof j[k] === 'object') this[k] = j[k]; });
                Object.keys(this.tqMax).forEach((b) => { if (num(this.tqMax[b])) this.maxTq = Math.max(this.maxTq, this.tqMax[b]); });
            } catch (e) { /* none yet */ }
        }
        this.buf = [];          // [t, rpm, speed, gear, torque, gLong] of the last 3 s
        this.gear = null; this.gearT = null; this.changeT = -1e12;
        this.up = null; this.foot = null; this.pedals = [];
        this.dirty = false; this.savedT = 0;
    }

    feed(t, d) {
        if (!d || !num(t)) return;
        const rpm = num(d.rpm) ? d.rpm : null, kmh = num(d.speed) ? d.speed : null, tq = num(d.torque) ? d.torque : null;
        const gear = num(d.gear) && d.gear >= 1 && d.gear <= 10 ? Math.round(d.gear) : null, g = num(d.gLong) ? d.gLong : null;
        const pedal = num(d.pedal) ? d.pedal : null;
        this.oilNow = num(d.gearbox) ? d.gearbox : null;
        this.buf.push([t, rpm, kmh, gear, tq, g]);
        while (this.buf.length && t - this.buf[0][0] > 3000) this.buf.shift();
        if (pedal !== null) { this.pedals.push([t, pedal]); while (this.pedals.length && t - this.pedals[0][0] > 1000) this.pedals.shift(); }

        // the gear signal: a change starts an upshift's check, any change is remembered (kickdowns stay clear of it)
        if (gear !== null && gear !== this.gear) {
            if (this.gear !== null) {
                this.changeT = t;
                if (gear > this.gear) {
                    // a jump of two within 0.6 s is one change, to the gear it ends in
                    if (this.up && this.up.from !== null && t - this.up.tg < 600) this.up.to = gear;
                    else this.up = { tg: t, from: this.gear, to: gear, load: this._loaded(t - 1000, t) };
                } else this.up = null;
            }
            this.gear = gear; this.gearT = t;
        }
        if (this.up) this._upshift(t);
        this._kickdown(t, d, rpm, tq, pedal, gear);
        // the most torque at these revs: learned at full throttle only (the pedal, or over LOAD_NM where it is not read), and
        // never from the rise a kickdown being timed is measured by
        if (rpm !== null && tq !== null && !this.foot && (pedal !== null ? pedal >= FULL_PCT : tq >= LOAD_NM)) {
            const b = String(Math.floor(rpm / RPM_STEP));
            if (!num(this.tqMax[b]) || tq > this.tqMax[b]) { this.tqMax[b] = Math.round(tq); this.dirty = true; }
            this.maxTq = Math.max(this.maxTq, tq);
        }
        // a gear's ratio, only under load, in a gear held a while, away from a change
        if (gear !== null && rpm !== null && kmh !== null && kmh >= RATIO_MIN_KMH && rpm >= 1000 && t - this.gearT >= RATIO_HOLD_MS &&
            !this.up && ((tq !== null && tq >= LOAD_NM) || (g !== null && g >= LOAD_G))) {
            const r = rpm / kmh, k = String(gear), was = this.ratio[k];
            this.ratio[k] = num(was) ? was * 0.95 + r * 0.05 : r;
            this.ratioN[k] = (this.ratioN[k] || 0) + 1;
            this.dirty = true;
        }
        // the pull grid: full throttle, a gear held, revs in the grid, forward g read
        if (pedal !== null && pedal >= FULL_PCT && gear !== null && rpm !== null && g !== null && g > 0 && t - this.changeT > 500) {
            const c = Math.floor((rpm - RPM0) / RPM_STEP);
            if (c >= 0 && c < COLS) {
                const row = this.pull[String(gear)] || (this.pull[String(gear)] = new Array(COLS).fill(null));
                row[c] = num(row[c]) ? r2(row[c] * 0.9 + g * 0.1) : r2(g);
                this.dirty = true;
            }
        }
        if (this.dirty && t - this.savedT >= SAVE_MS) this._save(t);
    }

    /** Under load somewhere between a and b: the torque over LOAD_NM or the forward g over LOAD_G. */
    _loaded(a, b) {
        return this.buf.some((s) => s[0] >= a && s[0] <= b && ((s[4] !== null && s[4] >= LOAD_NM) || (s[5] !== null && s[5] >= LOAD_G)));
    }
    /** The ratio of a gear once it is learned, or null. */
    ratioOf(gear) { const k = String(gear); return num(this.ratio[k]) && (this.ratioN[k] || 0) >= RATIO_N ? this.ratio[k] : null; }

    _upshift(t) {
        const u = this.up;
        if (!u.load || t - u.tg > UP_WAIT_MS) { this.up = null; return; }
        if (t - u.tg < UP_LOOK_MS) return;
        const ratio = this.ratioOf(u.to);
        if (ratio === null) { this.up = null; return; }
        if (u.t0 === undefined) {
            // where the revs stopped climbing: the highest revs around the gear signal
            let top = null;
            this.buf.forEach((s) => { if (s[1] !== null && s[0] >= u.tg - 1000 && s[0] <= u.tg + UP_LOOK_MS && (!top || s[1] >= top[1])) top = s; });
            if (!top) { this.up = null; return; }
            u.t0 = top[0];
        }
        // the revs match the new gear at the speed
        const hit = this.buf.filter((s) => s[0] > u.t0 && s[1] !== null && s[2] !== null && s[2] >= RATIO_MIN_KMH &&
            Math.abs(s[1] - ratio * s[2]) <= MATCH * ratio * s[2])[0];
        if (!hit) return;
        const s = (hit[0] - u.t0) / 1000;
        this.up = null;
        if (s < UP_MIN || s > UP_MAX) return;
        const k = u.from + '>' + u.to, list = this.ups[k] || (this.ups[k] = []);
        list.push([Math.round(hit[0]), r2(s), num(this.oilNow) ? Math.round(this.oilNow) : null]);
        while (list.length > KEEP) list.shift();
        this._save(t);
    }

    _kickdown(t, d, rpm, tq, pedal, gear) {
        const f = this.foot;
        if (f) {
            if (pedal !== null && pedal < LIFT_PCT) { this.foot = null; return; }
            if (t - f.t > KICK_WAIT_MS) { this.foot = null; return; }
            if (gear !== null) f.low = f.low === null ? gear : Math.min(f.low, gear);
            if (rpm === null || tq === null) return;
            const ref = num(this.tqMax[String(Math.floor(rpm / RPM_STEP))]) ? this.tqMax[String(Math.floor(rpm / RPM_STEP))] : this.maxTq;
            if (tq >= KICK_SHARE * ref && tq - f.tq >= KICK_NM) {
                const k = this.kick[f.mode] || (this.kick[f.mode] = { t: [], held: 0 });
                if (f.gear !== null && f.low !== null && f.low < f.gear) { k.t.push(r2((t - f.t) / 1000)); while (k.t.length > KEEP) k.t.shift(); }
                else k.held++;
                this.foot = null;
                this._save(t);
            }
            return;
        }
        // the foot goes down: full throttle now, under FOOT_FROM_PCT within the second before
        if (pedal === null || pedal < FULL_PCT || tq === null) return;
        const before = this.pedals.filter((p) => p[0] < t);
        if (!before.length || before[before.length - 1][1] >= FULL_PCT || !before.some((p) => p[1] < FOOT_FROM_PCT)) return;
        if (t - this.changeT < NEAR_SHIFT_MS || this.up) return;
        const warm = num(d.gearbox) ? d.gearbox >= WARM_C : num(d.oil) && d.oil >= WARM_ENGINE_C;
        if (!warm) return;
        this.foot = { t: t, tq: tq, gear: gear, low: gear, mode: modeName(d.mode) || 'Mode not known' };
    }

    _save(t) {
        this.dirty = false; this.savedT = t;
        if (!this.o.file) return;
        try { SV.saver.write(this.o.file, JSON.stringify({ v: 1, ratio: this.ratio, ratioN: this.ratioN, ups: this.ups, kick: this.kick, pull: this.pull, tqMax: this.tqMax }), { learned: true }); } catch (e) { if (this.o.log) this.o.log.warn('shifts: ' + e.message); }
    }

    /** What the Shifts page shows. gearboxNow: the gearbox oil now (°C) or null. */
    view(gearboxNow) {
        let top = 6;
        Object.keys(this.ratio).concat(Object.keys(this.pull)).forEach((k) => { const n = Number(k); if (n > top && n <= 10) top = n; });
        Object.keys(this.ups).forEach((k) => { const n = Number(k.split('>')[1]); if (n > top && n <= 10) top = n; });
        const ups = [];
        for (let a = 1; a < top; a++) {
            // a skip (2 > 4) shows under its own name only when it happened
            const ts = (this.ups[a + '>' + (a + 1)] || []).map((x) => x[1]);
            ups.push({ ch: a + ' > ' + (a + 1), n: ts.length, avg: ts.length ? r2(mean(ts)) : null, best: ts.length >= 10 ? r2(bestTenth(ts)) : null, last: ts.length ? ts[ts.length - 1] : null });
        }
        Object.keys(this.ups).filter((k) => { const p = k.split('>').map(Number); return p[1] - p[0] > 1 && this.ups[k].length; }).sort().forEach((k) => {
            const ts = this.ups[k].map((x) => x[1]), p = k.split('>');
            ups.push({ ch: p[0] + ' > ' + p[1], n: ts.length, avg: r2(mean(ts)), best: ts.length >= 10 ? r2(bestTenth(ts)) : null, last: ts[ts.length - 1] });
        });
        const modes = MODES.concat(Object.keys(this.kick).filter((k) => MODES.indexOf(k) < 0));
        const kick = modes.map((mo) => {
            const k = this.kick[mo] || { t: [], held: 0 };
            return { mode: mo, n: k.t.length, avg: k.t.length ? r2(mean(k.t)) : null, best: k.t.length ? Math.min.apply(null, k.t) : null, held: k.held || 0 };
        });
        const all = [];
        Object.keys(this.ups).forEach((k) => this.ups[k].forEach((x) => { if (num(x[2])) all.push(x); }));
        const oil = BANDS.map((b) => { const ts = all.filter((x) => x[2] >= b[1] && x[2] < b[2]).map((x) => x[1]); return { band: b[0], n: ts.length, avg: ts.length ? r2(mean(ts)) : null }; });
        const pull = [];
        for (let gear = 1; gear <= top; gear++) pull.push((this.pull[String(gear)] || new Array(COLS).fill(null)).slice());
        return { gearbox: num(gearboxNow) ? Math.round(gearboxNow) : null, ups: ups, kick: kick, oil: oil, pull: pull };
    }
}

/** Made up numbers in the shape a B58 with the 8 speed automatic gives, for the demo (marked DEMO). */
function demoView() {
    const pull = [];
    for (let gear = 1; gear <= 6; gear++) {
        const row = [];
        for (let i = 0; i < COLS; i++) {
            const rpm = RPM0 + i * RPM_STEP, shape = rpm < 2500 ? 0.65 + (rpm - 2000) / 1500 : rpm < 4800 ? 1 : 1 - (rpm - 4800) / 4500;
            const driven = !((gear >= 5 && rpm > 5200) || (gear === 6 && rpm < 2500) || (gear === 4 && rpm > 6000));
            row.push(driven ? r2([0.62, 0.48, 0.36, 0.27, 0.21, 0.16][gear - 1] * shape) : null);
        }
        pull.push(row);
    }
    return { gearbox: 84,
        ups: [['1 > 2', 41, 0.27, 0.21, 0.25], ['2 > 3', 38, 0.24, 0.19, 0.23], ['3 > 4', 30, 0.22, 0.18, 0.21], ['4 > 5', 19, 0.23, 0.19, 0.24],
            ['5 > 6', 9, 0.25, null, 0.26], ['6 > 7', 3, 0.31, null, 0.29], ['7 > 8', 0, null, null, null]].map((r) => ({ ch: r[0], n: r[1], avg: r[2], best: r[3], last: r[4] })),
        kick: [['Eco Pro', 4, 0.71, 0.64, 2], ['Comfort', 12, 0.58, 0.47, 3], ['Sport', 9, 0.41, 0.35, 0], ['Sport+', 0, null, null, 0]].map((r) => ({ mode: r[0], n: r[1], avg: r[2], best: r[3], held: r[4] })),
        oil: [['under 40 °C', 6, 0.38], ['40 to 70 °C', 27, 0.29], ['70 to 100 °C', 97, 0.23], ['over 100 °C', 0, null]].map((r) => ({ band: r[0], n: r[1], avg: r[2] })),
        pull: pull };
}

module.exports = { ShiftLog, modeName, bestTenth, demoView, MODES, BANDS, COLS, RPM0, RPM_STEP, LOAD_NM, LOAD_G, RATIO_N, MATCH, UP_MIN, UP_MAX,
    FULL_PCT, FOOT_FROM_PCT, WARM_C, WARM_ENGINE_C, NEAR_SHIFT_MS, KICK_WAIT_MS, KICK_NM, KICK_SHARE };

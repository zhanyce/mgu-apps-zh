// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Exhaust's model: the engine unit's values and what they mean. No car, no screen in here, so the tests run it.
 *
 *   CATALOG       the exhaust values the engine unit reports (BMW's DME8FF_R tables, the same Live Data reads)
 *   CATALOG_DIESEL the same for a diesel's engine unit, which has its own identifiers, a regeneration status and counters
 *   Regen         a regeneration: the diesel's own status, else seen from the outside (filter hot and soot falling)
 *   drives()      the drive lengths of a week and whether the filter gets the chance to clean itself
 *   ashFuture()   how fast ash grows and when the filter is full of it (an estimate)
 *   lightOff()    how long the catalyst took to warm up after a cold start
 *   sound()       how much each part of the exhaust damps the sound, from the Setup page
 *   tips()        a better sound without changing anything, each tip with a live check, and the sound score
 *   flapWeek()    how long the flap was open, closed or the car's, and per rule
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const R = require('./rules');
function need(local, repo) {
    try { return require(local); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require(repo); }
}
const E = need('./garage_engine', '../../lib/engine');
const CT = need('./garage_time', '../../lib/cartime');   // the car's time (the head unit keeps UTC)

const DAY = 86400000, WEEK = 7 * DAY, MIN = 60000, HOUR = 60 * MIN;

/**
 * The values, in the order they are tried: the first identifier that answers is used from then on. t: s16, u16, u8;
 * value = raw x k + o. min / max: a value outside is not believed (a unit that answers with a filler).
 * Load is the engine unit's adapted total load of the filter; we read 1.0 as full (unsure: no unit in BMW's table).
 */
const CATALOG = {
    soot: [{ did: 0x5774, t: 's16', k: 0.001, min: 0, max: 100 }, { did: 0x5444, t: 's16', k: 0.01, min: 0, max: 100 }],
    ash: [{ did: 0x558B, t: 's16', k: 0.001, min: 0, max: 300 }],
    load: [{ did: 0x558C, t: 's16', k: 0.1, min: 0, max: 150 }],
    pfTemp: [{ did: 0x579B, t: 's16', k: 0.1, o: -273.14, min: -40, max: 1200 }],
    egt: [{ did: 0x5896, t: 's16', k: 0.1, o: -273.14, min: -40, max: 1200 }, { did: 0x582F, t: 's16', k: 0.1, o: -273.14, min: -40, max: 1200 }],
    exVanos: [{ did: 0x452C, t: 's16', k: 0.1, min: -90, max: 90 }],
    engLoad: [{ did: 0x5813, t: 'u8', k: 0.75, min: 0, max: 192 }],
    catO2: [{ did: 0x5433, t: 'u16', k: 0.1, min: 1, max: 6000 }],
};
/**
 * A diesel's engine unit (DDE 7x, 8x, 9x) has other identifiers than a petrol one. None of these was read on a car of
 * ours yet (unsure). sinceKm: km since the last finished regeneration; gapKm: the car's own average between two;
 * regenState: 2 and 4 running (unsure: believed only with a hot filter, see Regen), any other but 0 asked for (the sources
 * disagree on the single numbers, F138). engLoad is the
 * standard calculated load (F4 04). What only a petrol unit has is not asked.
 */
const TEMP_A = { t: 'u16', k: 0.1, o: -3276.7, min: -40, max: 1200 }, TEMP_B = { t: 'u16', k: 0.03128099, o: -50, min: -40, max: 1200 };
const NOX = { t: 'u16', k: 0.03204395, o: -100, min: -50, max: 1999 };         // ppm, all ones (2000) while the sensor is cold
const CATALOG_DIESEL = {
    soot: [{ did: 0x44BE, t: 'u16', k: 0.01525902, min: 0, max: 200 }],
    ash: [{ did: 0x44BD, t: 'u16', k: 0.01525902, min: 0, max: 300 }],
    load: [{ did: 0x5371, t: 'u16', k: 0.39215686, o: -12849.8, min: -0.5, max: 250 }],
    pfTemp: [Object.assign({ did: 0x434A }, TEMP_A), Object.assign({ did: 0x44EF }, TEMP_B), Object.assign({ did: 0x4502 }, TEMP_B)],
    engLoad: [{ did: 0xF404, t: 'u8', k: 100 / 255, min: 0, max: 100 }],
    regenState: [{ did: 0x44BB, t: 'u8', k: 1, min: 0, max: 15 }],
    sinceKm: [{ did: 0x44BF, t: 'u32', k: 0.001, min: 0, max: 10000 }],
    gapKm: [{ did: 0x44C7, t: 'u16', k: 1, min: 1, max: 10000 }],
    // the SCR catalyst: how far the AdBlue lasts (0 is a car without it), the nitrogen oxides before and after, the car's own average
    adblueKm: [{ did: 0x4692, t: 'u16', k: 0.15259022, min: 1, max: 9999 }],
    noxIn: [Object.assign({ did: 0x450A }, NOX)],
    noxOut: [Object.assign({ did: 0x4508 }, NOX)],
    scrClean: [{ did: 0x4DF7, t: 'u16', k: 0.1, min: 1, max: 100 }],
    // the pressure across the filter, hPa (= mbar), where the car does not answer the standard OBD 01 7A (a B57 refuses
    // OBD 01 0B, 23, 2F; I243, one G05 40d, unsure on DDE 7 and 9). Shown as dp1 only then (main.js build)
    dpDde: [{ did: 0x44ED, t: 'u16', k: 0.04577707, o: -1000, min: -100, max: 1500 }],
    // the soot at the start and at the end of the last regeneration, as the engine unit keeps them, g (I243, one G05 40d,
    // unsure on DDE 7 and 9). Shown with the car's own Last one only (lastBurnt)
    lastSootFrom: [{ did: 0x4B52, t: 'u16', k: 0.01, o: -327.67, min: 0, max: 200 }],
    lastSootTo: [{ did: 0x4B53, t: 'u16', k: 0.01, o: -327.67, min: 0, max: 200 }],
    // the filter's life left as the engine unit counts it, km (raw x 10; I243, unsure on DDE 7 and 9). 0 is taken as a
    // unit that does not keep it, all ones as a filler. Shown on the ash card in place of the app's own estimate
    filterLeftKm: [{ did: 0x4C78, t: 'u16', k: 10, min: 10, max: 600000 }],
    // the litres in the AdBlue tank, from the SCR unit 0x0B and not the engine unit (unit: the address; I243, E439 on
    // SCR04, D4D1 on SCR03, unsure: not read on a car of ours yet). All ones (64 l) is a filler; no tank holds 40 l.
    // Shown on the AdBlue card's line only
    adblueL: [{ unit: 0x0B, did: 0xE439, t: 'u16', k: 0.00097656, min: 0, max: 40 }, { unit: 0x0B, did: 0xD4D1, t: 'u16', k: 0.00097656, min: 0, max: 40 }],
    /*
     * The diesel engine page (T103, I78): the same identifiers on DDE 7 and DDE 8.3, as the engine units' public SGBDs
     * name them (listed per unit in Hubert-Rybak/bmw-apps hr_diesel, read on one G05 40d there; not tried on a diesel of
     * ours yet). Rail pressure bar; boost and ambient hPa absolute; air mass mg a stroke; fuel since the last finished
     * regeneration l.
     */
    rail: [{ did: 0x4748, t: 'u16', k: 0.04577707, min: 0, max: 3000 }],
    railAsk: [{ did: 0x4715, t: 'u16', k: 0.04577707, min: 0, max: 3000 }],
    boost: [{ did: 0x4841, t: 'u16', k: 0.15259022, min: 300, max: 5000 }],
    boostAsk: [{ did: 0x42C8, t: 'u16', k: 0.09155413, min: 300, max: 5000 }],
    ambient: [{ did: 0x4CF0, t: 'u16', k: 0.03051804, min: 500, max: 1100 }],
    airMass: [{ did: 0x47DD, t: 'u16', k: 0.03891051, min: 0, max: 2000 }],
    airAsk: [{ did: 0x4872, t: 'u16', k: 0.03051804, min: 0, max: 2000 }],
    fuelSince: [{ did: 0x44BC, t: 'u16', k: 0.01, min: 0, max: 650 }],
};
/*
 * What differs between the engine units: the high pressure EGR valve and the injectors' quantity corrections (5570 to
 * 5575, in firing order) have their own identifier or scaling on DDE 7. The family comes from the unit's SGBD index
 * (22 F1 50, lib/engine.js facts.index); an index not listed here asks neither. DDE 9 has no public SGBD: read like DDE
 * 8.3 (unsure).
 */
const DDE83_INDEX = ['0F1FE8', '0F1FF0', '0F1FF4', '0F1FF8', '0F2670', '0F2674', '0F2678', '0F267C', '0F2C80'];
const DDE7_INDEX = ['0F1F70', '0F1F80', '0F1F90', '0F1FA0'];
function ddeFamily(index) {
    const i = String(index || '').toUpperCase();
    return DDE83_INDEX.indexOf(i) >= 0 ? 'dde83' : DDE7_INDEX.indexOf(i) >= 0 ? 'dde7' : null;
}
const INJ = ['inj1', 'inj2', 'inj3', 'inj4', 'inj5', 'inj6'];
function familyEntries(egr, egrAsk, egrK, egrO, injK, injO) {
    const o = { egr: [{ did: egr, t: 'u16', k: egrK, o: egrO, min: -2, max: 102 }], egrAsk: [{ did: egrAsk, t: 'u16', k: egrK, o: egrO, min: -2, max: 102 }] };
    INJ.forEach((k, i) => { o[k] = [{ did: 0x5570 + i, t: 'u16', k: injK, o: injO, min: -20, max: 20 }]; });
    return o;
}
const CATALOG_DDE83 = Object.assign({}, CATALOG_DIESEL, familyEntries(0x4D8C, 0x4D8A, 0.01220703, -399.98779297, 0.01, -327.67));
const CATALOG_DDE7 = Object.assign({}, CATALOG_DIESEL, familyEntries(0x4C97, 0x4C93, 0.004578, -100, 0.003052, -100));
/** The injectors' corrections come in firing order: the cylinder of each place (B47 1-3-4-2, B57 1-5-3-6-2-4). */
const FIRING = { 4: [1, 3, 4, 2], 6: [1, 5, 3, 6, 2, 4] };
/**
 * The largest correction of the injectors (list: mg a stroke in firing order, null where not read): { mg, cyl, n } or
 * null. cyl: the cylinder, by the firing order of a four or a six, else the place in the list.
 */
function injWorst(list, cylinders) {
    const order = FIRING[cylinders] || null;
    let best = null;
    (list || []).forEach((x, i) => {
        if (x == null || (order && i >= order.length)) return;
        if (!best || Math.abs(x) > Math.abs(best.mg)) best = { mg: x, cyl: order ? order[i] : i + 1 };
    });
    if (best) best.n = (list || []).filter((x, i) => x != null && !(order && i >= order.length)).length;
    return best;
}
/** Boost over the outside air, bar (both hPa absolute), or null. */
const boostBar = (abs, ambient) => (abs == null ? null : Math.round((abs - (ambient != null ? ambient : 1013)) / 10) / 100);
/** The car's own figures of its last regeneration as 'a g to b g of soot', or '' when they are not both there or burnt nothing. */
const lastBurnt = (from, to) => (from != null && to != null && from > to ? from.toFixed(1) + ' g to ' + to.toFixed(1) + ' g of soot' : '');
/** The values to ask this engine: a diesel's by its unit's family where the index says it (ddeFamily). */
const catalogFor = (fuel, index) => {
    if (fuel !== 'diesel') return CATALOG;
    const f = ddeFamily(index);
    return f === 'dde83' ? CATALOG_DDE83 : f === 'dde7' ? CATALOG_DDE7 : CATALOG_DIESEL;
};
const isDieselCatalog = (cat) => cat === CATALOG_DIESEL || cat === CATALOG_DDE83 || cat === CATALOG_DDE7;
/** Reads a value from a 22 reply (62 <did> <data>) with its entry, or null. */
function decode(e, reply) {
    if (!reply || reply[0] !== 0x62 || reply.length < 4 || ((reply[1] << 8) | reply[2]) !== e.did) return null;
    let raw;
    if (e.t === 'u8') raw = reply[3];
    else if (e.t === 'u32') {
        if (reply.length < 7) return null;
        raw = reply[3] * 0x1000000 + ((reply[4] << 16) | (reply[5] << 8) | reply[6]);
    } else {
        if (reply.length < 5) return null;
        raw = (reply[3] << 8) | reply[4];
        if (e.t === 's16' && raw & 0x8000) raw -= 0x10000;
    }
    const v = raw * e.k + (e.o || 0);
    return v < e.min || v > e.max ? null : v;
}

/* ---------- regeneration ---------- */

/** The filter temperature above which a falling soot mass counts as burning (unsure: from the regenerations BMW's
 * tables describe, 550 to 650 °C; checked on the car) and the temperature it ends below. */
const REGEN_HOT = 550, REGEN_COOL = 480;
/** Soot that must have gone from the run's highest point before it counts (filters out the sensor's wobble), g. */
const REGEN_DROP = 0.15;
/** The filter under the end temperature this long ends a regeneration seen from the outside (I215). */
const REGEN_COOL_HOLD = 30000;
/** A gap in the samples this long: the engine was off (or the screen was not shown). */
const REGEN_GAP = 2 * MIN;
/** The diesel's status away this long: the regeneration is over (a shorter pause goes on as the same one). */
const REGEN_PAUSE = 3 * MIN;
/**
 * A petrol filter burns by itself, whenever it is hot and air reaches it: in short stretches (a lift-off, a fast road),
 * slower than a diesel's burn with extra fuel, and seldom down to empty. So its fall is looked for over a longer time,
 * the heat may have come at any moment since the high, a break this long does not end it, and one that goes on within
 * REGEN_JOIN is the same one (figures.passive).
 */
const REGEN_WINDOW = 5 * MIN, PASSIVE_WINDOW = 15 * MIN, REGEN_STILL = 3 * MIN, PASSIVE_STILL = 5 * MIN, REGEN_JOIN = 15 * MIN;
/** The km counter may start again a little after the filter cooled: a regeneration that ended this recently is the one. */
const REGEN_LATE = 30 * MIN;
const regenRuns = (s) => s === 2 || s === 4;
const regenAsked = (s) => s > 0;             // asked where no regeneration runs: a 2 or 4 with a cold filter waits too

/**
 * Watches the filter for regenerations. feed(t, { pfTemp, soot, load, km }) with the values when they were read; a
 * regeneration starts when the filter is hot and the soot has fallen from its recent high, and ends when the filter
 * cools, the soot stops falling for 3 minutes, or the samples stop (cut short: the engine was switched off while it
 * still ran). history: the finished ones, newest first: { start, end, mins, loadBefore, loadAfter, sootBefore,
 * sootAfter, peak, km, cut }.
 *
 * A petrol filter (figures.passive) burns in stretches and seldom to empty: see PASSIVE_WINDOW. What it left is no sign of
 * one cut short there, only the samples stopping is; with more than half of the load left it is marked partial.
 *
 * A diesel says more (v.state, v.sinceKm). Its running status starts one once the filter is hot too, and ends it when
 * it is away for 3 minutes. Its km counter starting again is the proof that one finished; when that happened with the
 * app closed, it is kept as { start: when noticed, unseen: true, km } with nothing made up.
 */
class Regen {
    /**
     * figures: lib/engine.js filterFigures of this car's filter ({ hot, cool }), passive: true for a petrol filter
     * (regenFigures), or a function giving them (the engine
     * is known only after the car answered); a DPF's regeneration ends lower than an OPF's (F68).
     */
    constructor(history, figures, since) {
        this.since = since == null ? null : since;      // the diesel's km counter at its last reading, kept by the app
        this.history = history || [];
        this.figures = figures || null;
        this.cur = null;            // the regeneration under way
        this.recent = [];           // [t, soot, load, filter temperature] of the last 5 minutes (a petrol filter: 15)
        this.last = 0;
        this.loadNow = null;
    }
    /** No samples for 2 minutes (the engine off): the one under way is over, cut short. True when that ended it. */
    idle(t) {
        if (!this.cur || t - this.last <= REGEN_GAP) return false;
        this._end(this.last, true);
        return true;
    }
    feed(t, v) {
        this.idle(t);
        this.last = t;
        if (v.load != null) this.loadNow = v.load;
        if (v.sinceKm != null) {
            if (this.since != null && v.sinceKm < this.since - 1) this._finished(t, v);
            this.since = v.sinceKm;
        }
        if (v.pfTemp == null) return this.cur;
        const runs = regenRuns(v.state);
        if (v.soot == null && !runs && !(this.cur && this.cur.told)) return this.cur;
        const fg = (typeof this.figures === 'function' ? this.figures() : this.figures) || {};
        this.hot = fg.hot || REGEN_HOT; this.cool = fg.cool || REGEN_COOL; this.passive = !!fg.passive;
        if (v.soot != null) this.recent.push([t, v.soot, v.load, v.pfTemp]);
        while (this.recent.length && t - this.recent[0][0] > (this.passive ? PASSIVE_WINDOW : REGEN_WINDOW)) this.recent.shift();
        const hi = this.recent.reduce((m, s) => (s[1] >= m[1] ? s : m), this.recent[0]);     // the latest time at the high
        if (!this.cur) {
            if (runs && v.pfTemp >= this.cool) {
                this.cur = { start: t, sootBefore: v.soot, loadBefore: v.load, peak: v.pfTemp, km: v.km, low: v.soot, lowAt: t, told: true, ranAt: t,
                    now: v.soot, load: v.load, temp: v.pfTemp };
            } else if (v.soot != null && hi[1] - v.soot >= REGEN_DROP) {
                const since = this.recent.filter((s) => s[0] >= hi[0]), peak = this.passive ? since.reduce((m, s) => Math.max(m, s[3]), v.pfTemp) : v.pfTemp;
                if (peak >= this.hot) {
                    this.cur = { start: hi[0], sootBefore: hi[1], loadBefore: hi[2] != null ? hi[2] : v.load, peak: peak, km: v.km, low: v.soot, lowAt: t,
                        now: v.soot, load: v.load, temp: v.pfTemp };
                    const was = this.history[0];
                    if (this.passive && was && !was.cut && !was.unseen && hi[0] - was.end < REGEN_JOIN) {
                        Object.assign(this.cur, { start: was.start, loadBefore: was.loadBefore, sootBefore: was.sootBefore, km: was.km, peak: Math.max(peak, was.peak), joins: was });
                    }
                }
            }
            return this.cur;
        }
        const c = this.cur;
        c.peak = Math.max(c.peak, v.pfTemp);
        c.temp = v.pfTemp;
        if (v.load != null) c.load = v.load;
        if (v.odo != null) {
            if (c.odo0 == null) { c.odo0 = v.odo; c.odoAt = t; }
            c.odo = v.odo; c.odoT = t;
        }
        if (v.soot != null) {
            c.now = v.soot;
            c.pts = (c.pts || []).concat([[t, v.soot]]).filter((p) => t - p[0] <= RATE_SPAN);
            if (c.low == null) { c.low = v.soot; c.sootBefore = v.soot; }
            if (v.soot < c.low - 0.02) { c.low = v.soot; c.lowAt = t; }
        }
        if (runs) { c.told = true; c.ranAt = t; }
        if (c.told) {                                   // the car says it: heat and soot no longer decide
            if (t - c.ranAt > REGEN_PAUSE) this._end(t, false);
            return this.cur;
        }
        // cooled: only after 30 s under the end temperature, so a short dip (a lift-off, a sensor wobble) does not
        // split one regeneration in two (I215)
        if (v.pfTemp < this.cool) { if (c.coolAt == null) c.coolAt = t; } else c.coolAt = null;
        if ((c.coolAt != null && t - c.coolAt >= REGEN_COOL_HOLD) || t - c.lowAt > (this.passive ? PASSIVE_STILL : REGEN_STILL)) this._end(t, false);
        return this.cur;
    }
    /** The diesel's km counter started again: one finished, the one under way, the last one seen, or one not seen. */
    _finished(t, v) {
        this.recent = [];               // the filter is still hot and the soot just fell: not the start of another one
        if (this.cur) { this._end(t, false); this.history[0].cut = false; return; }
        const last = this.history[0];
        if (last && !last.unseen && t - last.end < REGEN_LATE) { last.cut = false; this.changed = true; return; }
        this.history.unshift({ start: t, end: t, unseen: true, km: v.km != null ? Math.max(0, Math.round(v.km - v.sinceKm)) : null, cut: false });
        this.history = this.history.slice(0, 20);
        this.changed = true;
    }
    _end(t, gap) {
        this.changed = true;
        const c = this.cur;
        this.cur = null;
        if (!c) return;
        this.recent = [];               // what fell until now is in this one: not the start of another
        const mins = Math.max(1, Math.round(((c.told ? c.ranAt : Math.min(t, c.lowAt + MIN)) - c.start) / MIN));
        const after = c.load != null ? c.load : this.loadNow;
        // cut short: the samples stopped while it still burnt, or it left more than half of the load it found
        // a diesel that counts its km since the last one has not finished while that counter runs on (_finished() clears it)
        const much = c.loadBefore != null && after != null && after > c.loadBefore * 0.5, self = this.passive && !c.told;
        const cut = gap || (c.told && this.since != null) || (much && !self);
        if (c.joins && this.history[0] === c.joins) this.history.shift();      // it went on: one entry, not two
        this.history.unshift({ start: c.start, end: t, mins: mins, loadBefore: c.loadBefore, loadAfter: after, sootBefore: c.sootBefore,
            sootAfter: c.low, peak: Math.round(c.peak), km: c.km, cut: !!cut });
        if (much && !cut) this.history[0].partial = true;
        this.history = this.history.slice(0, 20);
    }
    /**
     * The one under way: { mins, burnt, temp, from, to, rate, calibrating, target, progress, minsLeft, kmLeft } or null.
     * target: the soot it is taken to end at, g (a diesel's, I131; null: no progress or time left). rate: g burnt a
     * minute, from a straight line through the soot of the last 3 minutes; null while calibrating (under 6 samples or
     * under a minute of them) or when the soot is not falling. kmLeft from the speed driven since it started.
     */
    now(t, target) {
        const c = this.cur;
        if (!c) return null;
        const to = c.now != null ? c.now : c.low;
        const out = { start: c.start, mins: Math.max(0, Math.round((t - c.start) / MIN)), burnt: c.sootBefore == null ? null : Math.max(0, c.sootBefore - to),
            temp: c.temp != null ? c.temp : c.peak, from: c.sootBefore, to: to, rate: null, calibrating: true, target: null, progress: null, minsLeft: null, kmLeft: null };
        const pts = (c.pts || []).filter((p) => t - p[0] <= RATE_SPAN);
        const slope = pts.length >= RATE_MIN_N && pts[pts.length - 1][0] - pts[0][0] >= RATE_MIN_SPAN ? fitSlope(pts) : null;
        if (slope != null) {
            out.calibrating = false;
            const rate = -slope * MIN;
            out.rate = rate >= RATE_MIN ? rate : null;
        }
        if (target != null && target > 0 && to != null) {
            out.target = target;
            if (c.sootBefore != null && c.sootBefore > target) out.progress = Math.max(0, Math.min(1, (c.sootBefore - to) / (c.sootBefore - target)));
            else if (to <= target) out.progress = 1;
            if (out.rate != null) {
                out.minsLeft = Math.max(0, (to - target) / out.rate);
                const h = c.odo0 != null && c.odoT - c.odoAt >= MIN ? (c.odoT - c.odoAt) / HOUR : null, kmh = h ? (c.odo - c.odo0) / h : null;
                if (kmh != null && kmh >= 5) out.kmLeft = kmh * out.minsLeft / 60;
            }
        }
        return out;
    }
}
/** The figures Regen needs for this engine (p: engineFor): lib/engine.js filterFigures, and whether the filter burns by itself. */
function regenFigures(p) { return Object.assign({ passive: !(p && p.filter === 'dpf') }, E.filterFigures(p)); }
/*
 * The filter watched with the screen closed: regenerations come on the road, with another screen on the display, and a
 * petrol engine unit keeps no count of them, so one not seen is lost. WATCH_MS between two rounds.
 */
const WATCH_MS = 5000;
/**
 * The values asked then, or none: only with the engine running, the fuel known (which list to ask) or soot answered
 * before, and a filter the unit has not refused. o: { caps, fuel, running }.
 */
function watchKeys(o) {
    const c = o.caps || {};
    if (!o.running || !(o.fuel || has(c, 'soot'))) return [];
    if (c.soot === false && !has(c, 'regenState')) return [];
    return ['pfTemp', 'soot', 'load', 'egt'].concat(o.fuel === 'diesel' ? ['regenState', 'sinceKm'] : []);
}
/**
 * What the filter did on a drive, for Send a report: list (newest first, 3 drives) with this round added. id: the
 * drive's start; v: { pfTemp, soot, egt }; hidden: read with the screen closed. An entry: { id, n, hidden, hot (rounds at or above the
 * regeneration temperature), max, first, last, low, high, fall (the largest from a high, g) }.
 */
function filterTrace(list, id, v, hidden, hotAt) {
    if (!id || (v.soot == null && v.pfTemp == null)) return list || [];
    list = list || [];
    let d = list[0];
    if (!d || d.id !== id) { d = { id: id, n: 0, hidden: 0, hot: 0, max: null, first: null, last: null, high: null, fall: 0 }; list = [d].concat(list).slice(0, 3); }
    d.n++;
    if (hidden) d.hidden++;
    if (v.pfTemp != null) { d.max = Math.max(d.max == null ? -300 : d.max, Math.round(v.pfTemp)); if (v.pfTemp >= hotAt) d.hot++; }
    if (v.soot != null) {
        if (d.first == null) d.first = v.soot;
        d.last = v.soot;
        if (d.high == null || v.soot > d.high) d.high = v.soot;
        d.fall = Math.max(d.fall, Math.round((d.high - v.soot) * 1000) / 1000);
    }
    return list;
}
/** Those drives as report lines, with the last regeneration the app saw. */
function traceLines(list, regens, now) {
    const g = (x) => (x == null ? '--' : x.toFixed(2)), r = (regens || [])[0];
    return (list || []).map((d) => 'Filter ' + ago(d.id, now) + ': soot ' + g(d.first) + ' to ' + g(d.last) + ' g, fell ' + g(d.fall) + ', max ' + (d.max == null ? '--' : d.max) + ' C, hot ' + d.hot + ' of ' + d.n + ' reads')
        .concat(list && list.length ? ['Regenerations kept: ' + (regens || []).length + (r ? ', last ' + ago(r.start, now) + (r.unseen ? ' by the counter' : ', ' + r.mins + ' min, ' + burntText(r)) : '')] : []);
}
/** The burn rate: the soot of the last 3 minutes, at least 6 samples over at least 1 minute; under 0.01 g a minute is no burning. */
const RATE_SPAN = 3 * MIN, RATE_MIN_N = 6, RATE_MIN_SPAN = MIN, RATE_MIN = 0.01;
/** A diesel's regeneration is taken to end near this soot, g (I131; the setting "Regeneration ends near"). */
const REGEN_TARGET = 6;
/** Least squares slope of [[t, v]], v a ms. */
function fitSlope(pts) {
    const n = pts.length, t0 = pts[0][0];
    let st = 0, sv = 0, stt = 0, stv = 0;
    pts.forEach((p) => { const x = p[0] - t0; st += x; sv += p[1]; stt += x * x; stv += x * p[1]; });
    const den = n * stt - st * st;
    return den > 0 ? (n * stv - st * sv) / den : null;
}

/**
 * How long until the next regeneration: the load left to the mark (where the car regenerates, unsure: about 80 %),
 * and in km from how fast the load grew over the last weeks (loads: [[km, load %]], km from the app's own count).
 */
function untilNext(loadNow, loads, mark) {
    mark = mark || 80;
    if (loadNow == null) return null;
    const left = Math.max(0, mark - loadNow);
    // the growth between regenerations: only rising stretches count
    let km = 0, gain = 0;
    for (let i = 1; i < (loads || []).length; i++) {
        const dk = loads[i][0] - loads[i - 1][0], dl = loads[i][1] - loads[i - 1][1];
        if (dk > 0 && dl > 0) { km += dk; gain += dl; }
    }
    const perKm = km > 50 && gain > 0 ? gain / km : null;
    return { left: left, km: perKm ? Math.round(left / perKm / 10) * 10 : null, perKm: perKm };
}
/** A diesel's own figures: km to its average gap, never below 0, or null. */
const untilByAverage = (sinceKm, gapKm) => (sinceKm == null || gapKm == null ? null : Math.max(0, Math.round((gapKm - sinceKm) / 10) * 10));
/**
 * A diesel's next regeneration from its soot (T400, I355): the soot the last one started at (4B52) less the soot now,
 * over the soot gained a km since the last one ended (now less 4B53, over the km the car counted since). Only after
 * 10 km and 0.5 g gained, rounded to 10 km; 0 when the soot is already there; null otherwise. An estimate.
 */
function untilBySoot(soot, sinceKm, sootTo, sootFrom) {
    if (soot == null || sinceKm == null || sootTo == null || sootFrom == null || sinceKm < 10) return null;
    const gained = soot - sootTo;
    if (gained < 0.5 || sootFrom <= sootTo) return null;
    return Math.max(0, Math.round((sootFrom - soot) / (gained / sinceKm) / 10) * 10);
}
/** How long this car's finished regenerations took, the middle one of those the app saw whole, in min; null under two. */
function typicalRegenMins(history) {
    const m = (history || []).filter((r) => !r.cut && !r.unseen && r.mins > 0).slice(0, 10).map((r) => r.mins).sort((a, b) => a - b);
    return m.length >= 2 ? m[Math.floor(m.length / 2)] : null;
}
/** Of the last 10 regenerations the app saw, how many were cut short: { cut, of } or null with none. */
function interrupted(history) {
    const h = (history || []).slice(0, 10);
    return h.length ? { cut: h.filter((r) => r.cut).length, of: h.length } : null;
}
/**
 * The km since the last regeneration on a bar (T453): the car's average (orange mark) and the longest the app saw
 * (white mark). The scale is the largest of the three plus 10 %, rounded up to 50 km. null without the km.
 */
function sinceScale(sinceKm, gapKm, longest) {
    if (sinceKm == null) return null;
    const top = Math.max(sinceKm, gapKm || 0, longest || 0) * 1.1;
    return { km: sinceKm, avg: gapKm || null, longest: longest || null, max: Math.max(50, Math.ceil(top / 50) * 50) };
}
/**
 * The diesel filter's messages (T453, I401), each once: "a regeneration is near" once a drive, "regeneration started"
 * once a regeneration, shown for NOTICE_MS after it first came up. o: { dpf, driveId, regenStart, untilKm, typicalMins };
 * seen: what was shown, kept by the app (seen.changed says it should be saved). Advice only: nothing here says the
 * engine unit blocks a regeneration. The near mark is a first guess, to be set with the first diesel log.
 */
const NOTICE_MS = 20000, NEAR_KM = 150;
function dieselNotice(o, seen, now) {
    if (!o || !o.dpf || !seen) return null;
    const show = (key, id, n) => {
        if (seen[key] !== id) { seen[key] = id; seen[key + 'At'] = now; seen.changed = true; }
        return now - (seen[key + 'At'] || 0) < NOTICE_MS ? Object.assign({ key: key }, n) : null;
    };
    if (o.regenStart != null) {
        return show('regen', o.regenStart, { kind: 'started', title: 'Regeneration started',
            text: (o.typicalMins ? 'Usually about ' + o.typicalMins + ' min on this car (from its finished ones). ' : 'It needs about 15 minutes. ') + 'Keep driving steadily if you can.' });
    }
    if (o.driveId && o.untilKm != null && o.untilKm <= NEAR_KM) {
        return show('near', o.driveId, { kind: 'near', title: 'A regeneration is near', km: o.untilKm,
            text: 'A longer steady drive lets it finish (an estimate).' });
    }
    return null;
}
/** What a regeneration took off: '80 % to 20 %', in g where the car gives no load, '' when neither is known. */
function burntText(r) {
    if (r.loadBefore != null && r.loadAfter != null) return Math.round(r.loadBefore) + ' % to ' + Math.round(r.loadAfter) + ' %';
    if (r.sootBefore != null && r.sootAfter != null) return r.sootBefore.toFixed(1) + ' g to ' + r.sootAfter.toFixed(1) + ' g';
    return '';
}
/** The average gap between regenerations, in days and km: { days, km } or null. */
function averageGap(history) {
    const h = (history || []).filter((r) => !r.cut);
    if (h.length < 2) return null;
    let days = 0, km = 0, nk = 0;
    for (let i = 1; i < h.length; i++) {
        days += (h[i - 1].start - h[i].start) / DAY;
        if (h[i - 1].km != null && h[i].km != null) { km += h[i - 1].km - h[i].km; nk++; }
    }
    return { days: days / (h.length - 1), km: nk ? km / nk : null };
}

/* ---------- drives: does the filter get to clean itself? ---------- */

const BUCKETS = [[0, 5, '< 5 min'], [5, 10, '5 - 10'], [10, 20, '10 - 20'], [20, 40, '20 - 40'], [40, Infinity, '> 40']];
/**
 * The drives of the last 7 days (drives: [{ start, mins }]) in five lengths. short: the share under 10 minutes, too
 * short for the filter to get hot enough to clean itself. warn when most of them were short (at least 4 drives).
 */
function drives(list, now) {
    const week = (list || []).filter((d) => now - d.start <= WEEK && d.mins > 0.5);
    const counts = BUCKETS.map((b) => week.filter((d) => d.mins >= b[0] && d.mins < b[1]).length);
    const short = week.filter((d) => d.mins < 10).length;
    const share = week.length ? short / week.length : 0;
    return { counts: counts, labels: BUCKETS.map((b) => b[2]), total: week.length, short: short, share: share,
        warn: week.length >= 4 && share >= 0.6, ok: week.length >= 1 && share < 0.6 };
}

/* ---------- ash ---------- */

/** About how much ash a filter takes before a workshop cleans or replaces it, g (unsure: no figure from BMW found). */
const ASH_FULL = 45;
/**
 * The ash so far (samples [[km, g]], km from the app's own count) as a straight line: { now, per1000, kmLeft, full }
 * (kmLeft: about how many km more until full) or null with fewer than two points or no growth yet.
 */
function ashFuture(samples, full) {
    full = full || ASH_FULL;
    const s = (samples || []).filter((p) => p && p[0] != null && p[1] != null);
    if (s.length < 2) return s.length ? { now: s[s.length - 1][1], per1000: null, kmLeft: null, full: full } : null;
    const n = s.length, mx = s.reduce((a, p) => a + p[0], 0) / n, my = s.reduce((a, p) => a + p[1], 0) / n;
    let sxy = 0, sxx = 0;
    s.forEach((p) => { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); });
    const slope = sxx > 0 ? sxy / sxx : 0, now = s[n - 1][1];
    if (!(slope > 0)) return { now: now, per1000: 0, kmLeft: null, full: full };
    return { now: now, per1000: slope * 1000, kmLeft: Math.max(0, Math.round((full - now) / slope / 1000) * 1000), full: full };
}

/**
 * The Care page's checklist: what keeps the filter healthy, each with how it stands now from what the app saw.
 * o = { drives, regens, ash (samples), starts, now, withAsh }. Returns [{ key, title, state: 'ok' | 'watch' | 'none', word, detail }].
 * Only what the app measured is judged; the oil is advice (state 'tip'), never a verdict.
 */
function care(o) {
    const now = o.now, dv = drives(o.drives, now), week = (o.drives || []).filter((d) => now - d.start <= WEEK && d.mins > 0.5);
    const longest = week.reduce((m, d) => Math.max(m, d.mins), 0), out = [];
    out.push(!dv.total ? { key: 'drives', title: 'Long enough drives', state: 'none', word: 'no drives yet', detail: 'Every drive with the head unit on counts.' }
        : { key: 'drives', title: 'Long enough drives', state: dv.warn ? 'watch' : 'ok', word: dv.warn ? 'mostly short' : 'good',
            detail: dv.short + ' of ' + dv.total + ' drives this week were under 10 min' + (dv.warn ? ': it fills but cannot clean itself.' : '.') });
    out.push(!dv.total ? { key: 'steady', title: 'A steady drive a week', state: 'none', word: 'not known yet', detail: '15 to 20 min above 2 000 rpm lets it clean itself.' }
        : { key: 'steady', title: 'A steady drive a week', state: longest >= 15 ? 'ok' : 'watch', word: longest >= 15 ? 'done' : 'still to do',
            detail: 'The longest this week: ' + Math.round(longest) + ' min. 15 to 20 min above 2 000 rpm lets it clean itself.' });
    const seen = (o.regens || []).filter((r) => !r.unseen), last = (o.regens || [])[0];
    out.push(!last ? { key: 'regen', title: 'Regenerations finish', state: 'none', word: 'none seen yet', detail: 'The app keeps each one it sees, with its screen closed too.' }
        : last.cut ? { key: 'regen', title: 'Regenerations finish', state: 'watch', word: 'last one cut short', detail: 'The engine was switched off during it. Next time keep driving until it ends.' }
            : { key: 'regen', title: 'Regenerations finish', state: 'ok', word: 'good', detail: 'The last one finished, ' + ago(last.start, now) + '.' + (seen.length > 1 ? ' ' + seen.filter((r) => r.cut).length + ' of the last ' + Math.min(5, seen.length) + ' were cut short.' : '') });
    if (o.withAsh) {
        const af = ashFuture(o.ash, ASH_FULL);
        out.push(!af ? { key: 'ash', title: 'Ash', state: 'none', word: 'not known yet', detail: 'The engine unit counts it; the app keeps how it grows.' }
            : { key: 'ash', title: 'Ash', state: af.now >= ASH_FULL * 0.75 ? 'watch' : 'ok', word: Math.round(af.now / ASH_FULL * 100) + ' % of about ' + ASH_FULL + ' g',
                detail: af.now >= ASH_FULL * 0.75 ? 'Near full: a workshop cleans or replaces the filter.' : 'Ash never burns off. It grows slowly with the oil the engine burns.' });
    }
    const cw = coldWeek(o.starts, now);
    out.push({ key: 'cold', title: 'Short cold starts', state: cw.short >= 3 ? 'watch' : cw.count ? 'ok' : 'none', word: cw.short >= 3 ? cw.short + ' this week' : cw.count ? 'good' : 'none this week',
        detail: 'A cold engine switched off within 5 min makes the most soot and fuel in the oil.' });
    out.push({ key: 'oil', title: 'The right oil', state: 'tip', word: 'tip',
        detail: 'Ash comes from oil. The oil your manual names, kept between min and max, makes the least.' });
    return out;
}

/* ---------- cold start ---------- */

/** The catalyst works from about this exhaust temperature (light-off, unsure: 250 to 350 °C for a petrol catalyst). */
const LIGHT_OFF = 300;
/** Seconds from the start until the exhaust after the catalyst first reached the light-off temperature (curve:
 * [[seconds, °C]]), or null when it did not (yet). */
function lightOff(curve, temp) {
    temp = temp || LIGHT_OFF;
    for (let i = 0; i < (curve || []).length; i++) {
        const p = curve[i];
        if (p[1] >= temp) {
            if (!i) return p[0];
            const q = curve[i - 1];
            return Math.round(q[0] + (temp - q[1]) / (p[1] - q[1]) * (p[0] - q[0]));
        }
    }
    return null;
}
/*
 * The car's own broadcast values (F230, F280): each field read from its own name with its own scale, and the car's
 * no-value codes (65535 for the two 16 bit ones, 255 for the outside temperature) or anything not a number give null,
 * never 0, so a readout that was never sent stays empty. A standing car's 0 km/h is a real value and stays.
 */
const isNum = (r) => typeof r === 'number' && isFinite(r);
const CAR = {
    /** CDS statusEngineSpeed2.actualValueRPMEngineCrankshaft: 0.25 rpm a step. */
    rpm: (x) => { const r = x && x.actualValueRPMEngineCrankshaft; return isNum(r) && r >= 0 && r !== 65535 ? r * 0.25 : null; },
    /** Vehicle2 statusCarSpeed2.speedVehicleCentreOfGravity: 1/64 km/h a step. */
    speed: (x) => { const r = x && x.speedVehicleCentreOfGravity; return isNum(r) && r >= 0 && r !== 65535 ? r * 0.015625 : null; },
    /** EnvironmentalInformation ExteriorTemperature.temperatureExterior: 0.5 °C a step from -40. */
    outside: (x) => { const r = x && x.temperatureExterior; return isNum(r) && r >= 0 && r < 255 ? r * 0.5 - 40 : null; },
};
/** A cold start: the engine started with the coolant below this. */
const COLD_COOLANT = 40;
/** The cold starts of the last 7 days (starts: [{ t, coolant, mins }]): { count, short (drives under 5 min) }. */
/**
 * A drive kept in P.drives and P.starts (T47): d = { start, coolant, runMs }, the engine's running time over the drive.
 * The same drive going on after an engine stop (a hybrid, start-stop) updates its record instead of adding one.
 */
function keepDrive(P, d) {
    const mins = Math.round(d.runMs / MIN * 10) / 10;
    if (!(mins > 0.5)) return false;
    const rec = { start: d.start, mins: mins }, st = { t: d.start, coolant: d.coolant, mins: mins };
    if (P.drives[0] && P.drives[0].start === d.start) P.drives[0] = rec; else P.drives.unshift(rec);
    if (P.starts[0] && P.starts[0].t === d.start) P.starts[0] = st; else P.starts.unshift(st);
    P.drives = P.drives.slice(0, 60); P.starts = P.starts.slice(0, 40);
    return true;
}

function coldWeek(starts, now) {
    const w = (starts || []).filter((s) => now - s.t <= WEEK && s.coolant != null && s.coolant < COLD_COOLANT);
    return { count: w.length, short: w.filter((s) => s.mins != null && s.mins < 5).length };
}

/* ---------- the setup and the sound ---------- */

/** The Setup page: each part and its choices; found by itself where the car reports it. */
const SETUP = [
    // one part, not two (owner, 2026-11-26 23:41): on these engines the catalyst sits in the downpipe, so a catted
    // downpipe is the high flow catalyst and a decat downpipe has none
    { key: 'cat', name: 'Downpipe and catalyst', choices: [['stock', 'Stock'], ['highflow', 'Catted (high flow)'], ['none', 'Decat']] },
    { key: 'opf', name: 'OPF', choices: [['stock', 'Stock'], ['none', 'None']] },
    // there or not: many cars have none (the owner's G20 B48: the OPF sits in the middle of the car), and a resonator
    // delete or a straight pipe in its place is the same thing, a pipe (owner, 2026-11-26 23:42)
    { key: 'mid', name: 'Middle silencer', choices: [['stock', 'Stock'], ['none', 'None']] },
    { key: 'rear', name: 'Rear silencer', choices: [['stock', 'Stock'], ['aftermarket', 'Aftermarket'], ['valved', 'Valved aftermarket']] },
    // removed: some take the flap out and leave the rear silencer open for good (owner, 2026-11-26)
    // where the flap sits (owner, 2026-11-27 00:25 and 00:44): after the rear silencer on its tail pipe (a G20 B48: on the
    // right), or before it on the pipe in, a bypass round the silencer (a G80: each inlet splits, the flapped branch
    // straight to its tail pipes); it depends on the car's pipes
    { key: 'flapPos', name: 'Flap sits', choices: [['after', 'After the silencer'], ['before', 'Before it, on the pipe in']] },
    { key: 'flaps', name: 'Flaps', choices: [['0', 'None'], ['1', 'One'], ['2', 'Two'], ['removed', 'Removed, always open']] },
];
const SETUP_DEFAULT = { cat: 'stock', opf: 'stock', mid: 'stock', rear: 'stock', flaps: '1', flapPos: 'after' };
/** A saved setup from before the parts were merged: the downpipe's answer moves onto the catalyst, a resonator delete or
 * straight pipe becomes no middle silencer. */
function migrateSetup(s) {
    if (!s || (!s.downpipe && s.mid !== 'resdelete' && s.mid !== 'straight')) return s;
    const out = Object.assign({}, s);
    if (out.mid === 'resdelete' || out.mid === 'straight') out.mid = 'none';
    if (out.downpipe === 'decat') out.cat = 'none';
    else if (out.downpipe === 'catted' && out.cat === 'stock') out.cat = 'highflow';
    delete out.downpipe;
    return out;
}

/**
 * How much of the engine's sound is left after each part (1 = all of it), for the drawing on the Sound page. An
 * illustration of the idea, not a measurement: the turbo and the filters smooth the pulses, the silencers take most
 * of the loudness, a closed flap sends the gas the long way through the rear silencer. setup: the Setup page,
 * flap: 'OPEN', 'CLOSED' or 'OEM', fresh: the filter just regenerated (a little less damping).
 */
function sound(setup, flap, fresh, eng) {
    const s = Object.assign({}, SETUP_DEFAULT, setup || {});
    const parts = [];
    let level = 1;
    const add = (key, name, keep) => { level = Math.min(1, level * keep); parts.push({ key: key, name: name, level: level }); };
    parts.push({ key: 'engine', name: 'Engine', level: 1 });
    add('turbo', 'Turbo', 0.7);
    if (s.cat !== 'none') add('cat', 'Catalyst', s.cat === 'highflow' ? 0.95 : 0.886);
    if (s.opf !== 'none' && !(eng && eng.fuel && !eng.filter)) add('opf', E.filterName(eng && eng.fuel ? eng : { filter: 'opf' }), fresh ? 0.86 : 0.806);
    if (eng && eng.scr) add('scr', 'SCR (AdBlue)', 0.95);
    if (s.mid !== 'none') add('mid', 'Middle silencer', 0.6);
    // the flap sits in the rear silencer (owner, 2026-11-26 23:30): closed, the gas goes through the silencer and is
    // damped; open (or removed), it takes the shortest way out past it. So it changes the rear silencer's share,
    // it is not a damper of its own.
    const open = s.flaps === 'removed' || (s.flaps !== '0' && flap === 'OPEN'), shut = s.flaps !== 'removed' && s.flaps !== '0' && flap === 'CLOSED';
    const rearKeep = open ? (s.rear === 'stock' ? 0.85 : 0.92) : shut || s.flaps === '0' ? (s.rear === 'aftermarket' ? 0.75 : 0.6) : (s.rear === 'aftermarket' ? 0.82 : 0.72);
    add('rear', s.flaps === '0' ? 'Rear silencer' : s.flaps === 'removed' ? 'Rear silencer, flap removed' : 'Rear silencer and flap', rearKeep);
    return parts;
}

/** The sound level at a drawn part (art.js layout key): the flap shows what leaves the rear silencer it opens. */
function levelAt(lv, key) {
    const e = (lv || []).filter((q) => q.key === (key === 'flap' ? 'rear' : key))[0];
    return e ? e.level : null;
}

/**
 * A better sound without changing anything: only what really changes what you hear, each checked against the live
 * values (null: not known now), and the sound score (0 to 100, an estimate from those checks, not a measurement).
 * v = { flap, rpm, mode, hasFlap }. The exhaust's temperature and the filter's load are not here (owner 2026-12-11:
 * "sta je exhaust warm???"): neither is something you hear change in the car. Nothing here ever advises changing a part
 * of the exhaust.
 */
function tips(v) {
    const list = [];
    if (v.hasFlap) list.push({ key: 'flap', w: 40, title: 'Flap open', ok: v.flap == null ? null : v.flap === 'OPEN',
        text: (v.flap === 'OPEN' ? 'Open now. ' : 'Sport, or OPEN on Home, opens it. ') + 'Open, the gas skips the rear silencer: the biggest change you hear' });
    list.push({ key: 'revs', w: 35, title: 'Revs 3 000 to 5 000', ok: v.rpm == null ? null : v.rpm >= 3000 && v.rpm <= 5000,
        text: 'More revs and more throttle push stronger pulses through the pipes: most engines sound fullest under load here' });
    list.push({ key: 'sport', w: 25, title: 'Sport mode', ok: v.mode == null || R.modeClass(v.mode) === null ? null : R.modeClass(v.mode) === 'sport',
        text: (v.mode == null ? '' : 'Now ' + R.modeWords(v.mode) + '. ') + 'Sport opens the flap on most cars and holds the gears longer, so the engine revs higher' });
    const known = list.filter((t) => t.ok !== null);
    const wsum = list.reduce((a, t) => a + t.w, 0);
    const score = known.length ? Math.round(100 * list.reduce((a, t) => a + (t.ok ? t.w : 0), 0) / wsum) : null;
    return { list: list, score: score, ready: list.filter((t) => t.ok).length };
}

/* ---------- the flap log ---------- */

/**
 * The flap's last 7 days from its log (changes: [{ t, action, rule, reason, detail }], newest first): the time open,
 * closed and the car's, and the time each rule held it. now: the end.
 */
function flapWeek(changes, now) {
    const from = now - WEEK, ms = { OPEN: 0, CLOSED: 0, OEM: 0 }, byRule = {};
    const ch = (changes || []).slice().sort((a, b) => a.t - b.t);
    for (let i = 0; i < ch.length; i++) {
        const a = Math.max(from, ch[i].t), b = i + 1 < ch.length ? ch[i + 1].t : now;
        if (b <= a || ch[i].off) continue;
        ms[ch[i].action] = (ms[ch[i].action] || 0) + (b - a);
        if (ch[i].rule) byRule[ch[i].rule] = (byRule[ch[i].rule] || 0) + (b - a);
    }
    const total = ms.OPEN + ms.CLOSED + ms.OEM;
    const rules = Object.keys(byRule).map((k) => ({ name: k, ms: byRule[k] })).sort((a, b) => b.ms - a.ms);
    return { ms: ms, total: total, rules: rules };
}
/** "5 h 10 min", "35 min". */
function hm(ms) {
    const m = Math.round(ms / MIN), h = Math.floor(m / 60);
    return h ? h + ' h ' + (m % 60) + ' min' : m + ' min';
}
/** "5 days ago", "3 weeks ago", "today". */
function ago(t, now) {
    const d = Math.floor((now - t) / DAY);
    if (d < 1) return 'today';
    if (d === 1) return 'yesterday';
    if (d < 14) return d + ' days ago';
    return Math.round(d / 7) + ' weeks ago';
}
/** "18:42". */
const clock = (t) => { const d = CT.carTime(t); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
const fmtThousands = R.thousands;

/** The load of the last 8 weeks for the History chart: one value a day (the highest), null where none. */
function loadDays(samples, now, days) {
    days = days || 56;
    const out = new Array(days).fill(null);
    (samples || []).forEach((p) => {
        const i = days - 1 - Math.floor((now - p[0]) / DAY);
        if (i >= 0 && i < days) out[i] = out[i] == null ? p[1] : Math.max(out[i], p[1]);
    });
    return out;
}

/* ---------- what this car has ---------- */

/** What the car can report, found when it first answers and remembered per car. Demo shows everything. */
const CAPS = ['rpm', 'speed', 'gear', 'mode', 'coolant', 'outside', 'soot', 'ash', 'load', 'pfTemp', 'egt', 'exVanos', 'engLoad', 'catO2', 'flap', 'flap2', 'adblue', 'dp1', 'dp2', 'catT1', 'catT2', 'regenState', 'sinceKm', 'gapKm', 'adblueKm', 'noxIn', 'noxOut', 'scrClean', 'rail', 'boost', 'egr', 'airMass', 'fuelSince'];
const SCR_ONLY = ['adblueKm', 'noxIn', 'noxOut', 'scrClean'];
const DIESEL_ONLY = ['regenState', 'sinceKm', 'gapKm', 'rail', 'boost', 'egr', 'airMass', 'fuelSince'].concat(SCR_ONLY);
/** The diesel engine page's values (T103): any one of them shows the page. */
const ENGINE_KEYS = ['rail', 'boost', 'egr', 'airMass'];
const ALL_CAPS = (function () { const o = {}; CAPS.forEach((k) => { o[k] = true; }); return o; })();
const has = (caps, k) => !!(caps && caps[k] === true);
/** Notes a reply: sets caps[k], says whether it changed. A true is never taken back by a miss. */
function found(caps, k, yes) {
    const was = caps[k];
    if (yes) caps[k] = true; else if (was !== true) caps[k] = false;
    return was !== caps[k];
}
/**
 * T753: before T726 a "not now" or busy answer to the flap probe saved "no flap" (and Setup's found 0 flaps), and the
 * flap pages stayed hidden until Setup. Forgotten once (capsV 3) so the car is asked again; only an out of range answer
 * saves it again. A flap that was found stays. Returns true when anything was forgotten.
 */
function forgetFlapNo(P) {
    let any = false;
    Object.keys(P.caps || {}).forEach((car) => {
        const c = P.caps[car] || {};
        ['flap', 'flap2'].forEach((k) => { if (c[k] === false) { delete c[k]; any = true; } });
    });
    if (P.setupFound && P.setupFound.flaps === 0) { delete P.setupFound.flaps; any = true; }
    return any;
}
// page 10, Home, is the page the app opens on (owner 2026-11-27 22:20: open the flap from the first screen)
const TABS = ['Exhaust path', 'Rules', 'Flap log', 'OPF', 'Filter care', 'Cold start', 'Sound', 'Better sound', 'History', 'Setup', 'Home', 'Engine'];
const HOME = 10, ENGINE = 11;
/** The tab names for this engine: the filter page is OPF on a petrol and DPF on a diesel (lib/engine.js). */
// the filter pages say which filter (OPF on a petrol, DPF on a diesel): a car has about ten filters
function tabsFor(p) { const n = E.filterName(p); return TABS.map((t) => (t === 'OPF' ? (n === 'filter' ? 'Filter' : n) : t === 'Filter care' && n !== 'filter' ? n + ' care' : t)); }
/**
 * The pages this car has something for (indexes into TABS). An electric car (engine false) has no exhaust: only Now,
 * which says so (owner rule 2026-11-26 19:03: pages that make no sense hide).
 */
function pagesFor(caps, p) {
    if (p && p.engine === false) return [HOME];
    const out = [HOME, 0];
    if (has(caps, 'flap')) out.push(1, 2);
    if (has(caps, 'soot') || has(caps, 'load')) out.push(3);
    // a diesel's engine page, where its unit answers for one of its values (T103)
    if (p && (p.diesel || p.fuel === 'diesel') && ENGINE_KEYS.some((k) => has(caps, k))) out.push(ENGINE);
    if (has(caps, 'soot') || has(caps, 'ash') || has(caps, 'speed')) out.push(4);
    if (has(caps, 'egt') || has(caps, 'coolant')) out.push(5);
    out.push(6, 7);
    if (has(caps, 'load') || has(caps, 'soot')) out.push(8);
    out.push(9);
    return out;
}
/**
 * The side menu's groups (owner 2026-11-27 22:20: a shorter menu): Home, Flap, the filter, Sound, More; each with the
 * pages this car has, as [page, label, icon]. lib/ui.js groupMenu() draws them.
 */
function groupsFor(caps, p) {
    const pages = pagesFor(caps, p), on = (i) => pages.indexOf(i) >= 0, names = tabsFor(p);
    const g = (name, list, icon) => ({ name: name, icon: icon, pages: list.filter((q) => on(q[0])) });
    const filter = names[3];
    // every page straight in the menu, no group and no More (owner 2026-12-01 22:44: "sve ide na menu")
    const one = (q) => g(q[1], [q], q[2]);
    return [
        [HOME, 'Home', 'home'], [3, filter, 'filter'], [ENGINE, 'Engine', 'engine'], [4, 'Care', 'wrench'], [5, 'Cold start', 'snow'],
        [6, 'Sound', 'sound'], [7, 'Better sound', 'tune'], [0, 'Exhaust path', 'pipe'], [8, 'History', 'chart'], [9, 'Setup', 'parts'],
    ].map(one).filter((x) => x.pages.length);
}
/**
 * A demo car's caps (lib/engine.js DEMO_CARS): what such a car reports. An electric car reports no engine values;
 * a car without a flap has no Flap pages; only a diesel with SCR has the AdBlue tank.
 */
function capsForCar(p) {
    const o = {};
    CAPS.forEach((k) => { o[k] = true; });
    if (!p || !p.diesel) DIESEL_ONLY.forEach((k) => { o[k] = false; });
    if (!p || p.engine === false) { ['rpm', 'gear', 'coolant', 'soot', 'ash', 'load', 'pfTemp', 'egt', 'exVanos', 'engLoad', 'catO2', 'flap', 'flap2', 'dp1', 'dp2', 'catT1', 'catT2'].forEach((k) => { o[k] = false; }); return o; }
    if (!p.filter) ['soot', 'ash', 'load', 'pfTemp', 'dp1', 'dp2'].forEach((k) => { o[k] = false; });
    if (p.banks !== 2) ['dp2', 'catT2'].forEach((k) => { o[k] = false; });      // the second bank's values: a V8's
    if (p.diesel) ['exVanos', 'catO2', 'egt'].forEach((k) => { o[k] = false; });
    o.flap = p.flaps > 0; o.flap2 = p.flaps > 1;
    o.adblue = !!p.scr;
    if (!p.scr) SCR_ONLY.forEach((k) => { o[k] = false; });
    return o;
}
/**
 * The engine of a real car from what it answered (lib/engine.js facts) and what Exhaust found itself (caps): the
 * flaps from the flap probe, the filter from the soot read (OPF or DPF by the fuel type), else the Setup page.
 */
function engineFor(facts, caps, setup) {
    const f = Object.assign({}, facts || {});
    const s = Object.assign({}, SETUP_DEFAULT, setup || {});
    f.flaps = has(caps, 'flap2') ? 2 : has(caps, 'flap') ? 1 : 0;
    const diesel = f.fuel === 'diesel';
    if (has(caps, 'soot') || has(caps, 'load') || (s.opf !== 'none' && f.fuel)) f.filter = diesel ? 'dpf' : 'opf';
    else if (f.fuel) f.filter = null;
    if (has(caps, 'adblue')) f.scr = true;
    return E.profile(f);
}
/**
 * The AdBlue card's level from the tank % and the km it lasts (either may be null): 'now' under 1000 km, 'soon' under
 * 2400 km (where BMW's own message starts) or under 15 % in the tank, else 'ok' (I215).
 */
const ADBLUE_SOON_KM = 2400, ADBLUE_NOW_KM = 1000;
function adblueLevel(pct, km) {
    if (km != null && km < ADBLUE_NOW_KM) return 'now';
    return (km != null && km < ADBLUE_SOON_KM) || (pct != null && pct < 15) ? 'soon' : 'ok';
}
/** The rule conditions this car can check (the Add a rule dialog offers only these). */
function kindsFor(caps) {
    const need = { rpm: 'rpm', speed: 'speed', load: 'engLoad', gear: 'gear', mode: 'mode', coolant: 'coolant', time: null, egt: 'egt' };
    return R.KIND_ORDER.filter((k) => !need[k] || has(caps, need[k]));
}

module.exports = {
    levelAt, migrateSetup, CT, CATALOG, CATALOG_DIESEL, CATALOG_DDE83, CATALOG_DDE7, catalogFor, isDieselCatalog, ddeFamily, INJ, FIRING, injWorst, boostBar,
    untilBySoot, typicalRegenMins, interrupted, sinceScale, dieselNotice, NOTICE_MS, NEAR_KM, ENGINE_KEYS, ENGINE, regenAsked, untilByAverage, burntText, lastBurnt, decode, Regen, regenFigures, watchKeys, WATCH_MS, filterTrace, traceLines, untilNext, averageGap, REGEN_HOT, REGEN_COOL, REGEN_TARGET, drives, BUCKETS, care, ashFuture, ASH_FULL, lightOff,
    LIGHT_OFF, CAR, COLD_COOLANT, keepDrive, coldWeek, SETUP, SETUP_DEFAULT, sound, tips, flapWeek, hm, ago, clock, fmtThousands, loadDays,
    CAPS, ALL_CAPS, has, found, forgetFlapNo, TABS, HOME, tabsFor, pagesFor, groupsFor, kindsFor, capsForCar, engineFor, DAY, WEEK, MIN, adblueLevel };

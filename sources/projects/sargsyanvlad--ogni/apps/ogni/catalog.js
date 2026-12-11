'use strict';
/**
 * catalog.js - the light control units Ogni knows, the lamps each one offers, and where each lamp sits on the
 * car picture. Pure data and builders: no I/O.
 *
 * Protocol facts (identities, routine and data identifiers, function numbers) come from the MIT-licensed
 * idrive7-apps (apps/ambient_config/strobe.js) and Light Show (apps/light_show/protocol.js, flm-control.js,
 * rlm-control.js), which took them from BMW's own diagnostic descriptions; see NOTICE. The code is Ogni's own.
 *
 * A lamp: { id, kind, addr, item, side ('L' | 'R' | 'C'), zone ('front' | 'side' | 'rear'), label, unit,
 *           spots: [[x, y, w, h, colour]] in the car picture's 0..1 box (front at the top, the car's left on the left),
 *           step: the shortest time the unit can hold it on (ms), selfOff: the unit switches it off by itself }
 * kind:
 *   'fn'    body controller light function (BDC 0x40):  2E D542 00 <id> <time in 10 ms, 2 bytes>; 0 = off
 *   'flm'   headlamp LED channel (FLM2 family, 0x43 / 0x44): 31 01 A54B <channel> <PWM %> <seconds>; stop 31 02 A54B.
 *           Channel 0 is every LED of that headlamp.
 *   'rfn'   rear light function (RLM2, 0x17 / 0x1A / 0x1C / 0x1E): 2E A83B <function> <seconds>; 0 = off
 *   'rch'   rear light channel (RLM_1): 2E D6DA <channel> <seconds> <PWM %>; 0 seconds = off
 *
 * A headlamp held at its own lights (HOLD): on cars whose headlamps are FLM01 or FLE units (not driven channel by
 * channel here), the headlamp's channels are read (22 D667 / 22 D631: per channel the current in 10 mA and the PWM %)
 * and written back exactly as read (31 01 3000 <current, PWM> x channels): that headlamp then stays as it is, low beam
 * and all, while the body controller's high beam flashes; the flash shows on the other side only. 31 02 3000, or
 * leaving the session, gives it back to the car. Nothing brighter than the car's own: only values just read go back.
 * The way and the numbers are from idrive7-apps (apps/ambient_config/strobe.js, MIT, police on the high beam).
 */

const BDC = 0x40;
const FLM = { L: 0x43, R: 0x44 };
const RLM = { 0x17: { slot: '1L', side: 'L' }, 0x1A: { slot: '1R', side: 'R' }, 0x1C: { slot: '2L', side: 'L' }, 0x1E: { slot: '2R', side: 'R' } };
const LIGHT_ADDRESSES = [BDC, FLM.L, FLM.R, 0x17, 0x1A, 0x1C, 0x1E];

/* Identities (22 F1 50: the SGBD index, 3 bytes) of the units Ogni can drive, by address. */
const UNITS = {
    0x40: {
        '0F2680': { name: 'BDC_G05', kind: 'bdc', support: 'car', extra: ['locator', 'maneuver', 'welcome', 'goodbye'] },
        '0F2050': { name: 'BDC_G11', kind: 'bdc', support: 'data', extra: ['locator'] },
        '0F19C0': { name: 'BDC', kind: 'bdc', support: 'data', extra: [] },
    },
    0x43: {
        '0F26C0': { name: 'FLM02_L', kind: 'flm', support: 'car', channels: 15 },
        '0F26C8': { name: 'FLM02X_L', kind: 'flm', support: 'data', channels: 17 },
        '0F26CC': { name: 'FLM2_1_L', kind: 'flm', support: 'data', channels: 17 },
    },
    0x44: {
        '0F26D0': { name: 'FLM02_R', kind: 'flm', support: 'car', channels: 15 },
        '0F26D8': { name: 'FLM02X_R', kind: 'flm', support: 'data', channels: 17 },
        '0F26DC': { name: 'FLM2_1_R', kind: 'flm', support: 'data', channels: 17 },
    },
    0x17: { '0F2C10': { name: 'RLM2_1L', kind: 'rlm2', support: 'data' }, '0F23C0': { name: 'RLM_1L', kind: 'rlm1', support: 'data' } },
    0x1A: { '0F2C20': { name: 'RLM2_1R', kind: 'rlm2', support: 'data' }, '0F23D0': { name: 'RLM_1R', kind: 'rlm1', support: 'data' } },
    0x1C: { '0F2C30': { name: 'RLM2_2L', kind: 'rlm2', support: 'data' }, '0F23E0': { name: 'RLM_2L', kind: 'rlm1', support: 'data' } },
    0x1E: { '0F2C40': { name: 'RLM2_2R', kind: 'rlm2', support: 'data' }, '0F23F0': { name: 'RLM_2R', kind: 'rlm1', support: 'data' } },
};
/* Units at these addresses that are known but not driven (other headlamp generations). */
const KNOWN_OTHER = {
    0x43: { '0F2200': 'FLM01_L', '0F2E30': 'FLM03_L', '0F1B20': 'LHM2_L', '0F1E20': 'FLE_L', '0F1E28': 'FLE02_L' },
    0x44: { '0F2210': 'FLM01_R', '0F2E40': 'FLM03_R', '0F1B30': 'LHM2_R', '0F1E30': 'FLE_R', '0F1E38': 'FLE02_R' },
    0x40: { '0F1001': 'CAS4_2', '0F16B0': 'FEM_20' },
};

const AMBER = '#ffa01e', WHITE = '#f2f6ff', RED = '#ff2a2a', DRL = '#e8f1ff';

/* The body controller's light functions (D542 elements). spots in the car picture. */
const FN = {
    position: { id: 0x01, label: 'Side lights', zone: 'front', side: 'C', spots: [[0.17, 0.07, 0.12, 0.03, WHITE], [0.83, 0.07, 0.12, 0.03, WHITE], [0.2, 0.955, 0.14, 0.025, RED], [0.8, 0.955, 0.14, 0.025, RED]] },
    low: { id: 0x03, label: 'Low beam', zone: 'front', side: 'C', spots: [[0.2, 0.06, 0.14, 0.04, WHITE], [0.8, 0.06, 0.14, 0.04, WHITE]] },
    drl: { id: 0x04, label: 'Daytime lights', zone: 'front', side: 'C', spots: [[0.17, 0.05, 0.18, 0.02, DRL], [0.83, 0.05, 0.18, 0.02, DRL]] },
    high: { id: 0x05, label: 'High beam', zone: 'front', side: 'C', spots: [[0.24, 0.055, 0.09, 0.045, WHITE], [0.76, 0.055, 0.09, 0.045, WHITE]] },
    indLeft: { id: 0x06, label: 'Indicator left', zone: 'side', side: 'L', spots: [[0.08, 0.075, 0.07, 0.03, AMBER], [0.02, 0.33, 0.05, 0.03, AMBER], [0.1, 0.94, 0.08, 0.03, AMBER]] },
    indRight: { id: 0x07, label: 'Indicator right', zone: 'side', side: 'R', spots: [[0.92, 0.075, 0.07, 0.03, AMBER], [0.98, 0.33, 0.05, 0.03, AMBER], [0.9, 0.94, 0.08, 0.03, AMBER]] },
    fog: { id: 0x08, label: 'Front fog lights', zone: 'front', side: 'C', spots: [[0.16, 0.025, 0.1, 0.02, WHITE], [0.84, 0.025, 0.1, 0.02, WHITE]] },
    cornerLeft: { id: 0x09, label: 'Cornering light left', zone: 'front', side: 'L', spots: [[0.07, 0.04, 0.07, 0.025, WHITE]] },
    cornerRight: { id: 0x0A, label: 'Cornering light right', zone: 'front', side: 'R', spots: [[0.93, 0.04, 0.07, 0.025, WHITE]] },
    brake: { id: 0x0C, label: 'Brake lights', zone: 'rear', side: 'C', spots: [[0.18, 0.965, 0.16, 0.03, RED], [0.82, 0.965, 0.16, 0.03, RED], [0.5, 0.9, 0.18, 0.015, RED]] },
    rearFog: { id: 0x0E, label: 'Rear fog light', zone: 'rear', side: 'C', spots: [[0.3, 0.985, 0.08, 0.015, RED]] },
    reverse: { id: 0x0F, label: 'Reversing lights', zone: 'rear', side: 'C', spots: [[0.36, 0.975, 0.07, 0.02, WHITE], [0.64, 0.975, 0.07, 0.02, WHITE]] },
    parkLeft: { id: 0x10, label: 'Parking light left', zone: 'side', side: 'L', spots: [[0.15, 0.065, 0.1, 0.025, WHITE], [0.15, 0.955, 0.1, 0.025, RED]] },
    parkRight: { id: 0x11, label: 'Parking light right', zone: 'side', side: 'R', spots: [[0.85, 0.065, 0.1, 0.025, WHITE], [0.85, 0.955, 0.1, 0.025, RED]] },
    hazard: { id: 0x12, label: 'Hazard lights', zone: 'side', side: 'C', spots: [[0.08, 0.075, 0.07, 0.03, AMBER], [0.92, 0.075, 0.07, 0.03, AMBER], [0.1, 0.94, 0.08, 0.03, AMBER], [0.9, 0.94, 0.08, 0.03, AMBER]] },
    locator: { id: 0x15, label: 'Locator lighting', zone: 'side', side: 'C', spots: [[-0.05, 0.345, 0.05, 0.025, '#9fc8ff'], [1.05, 0.345, 0.05, 0.025, '#9fc8ff']] },
    maneuver: { id: 0x18, label: 'Manoeuvring light', zone: 'side', side: 'C', spots: [[-0.05, 0.36, 0.04, 0.02, WHITE], [1.05, 0.36, 0.04, 0.02, WHITE]] },
    welcome: { id: 0x1D, label: 'Welcome light (the car\'s own)', zone: 'front', side: 'C', spots: [[0.2, 0.06, 0.16, 0.04, DRL], [0.8, 0.06, 0.16, 0.04, DRL]] },
    goodbye: { id: 0x1E, label: 'Goodbye light (the car\'s own)', zone: 'front', side: 'C', spots: [[0.2, 0.06, 0.16, 0.04, DRL], [0.8, 0.06, 0.16, 0.04, DRL]] },
};
const FN_COMMON = ['position', 'low', 'drl', 'high', 'indLeft', 'indRight', 'fog', 'cornerLeft', 'cornerRight', 'brake', 'rearFog',
    'reverse', 'parkLeft', 'parkRight', 'hazard'];
/* Functions a show may use. The car's own welcome / goodbye light and the locator run their own sequences: test only. */
const FN_TEST_ONLY = ['locator', 'maneuver', 'welcome', 'goodbye'];
/*
 * Track mode (shows while driving, closed tracks only): only lights that come on top of the car's own driving lights.
 * Never the headlamps' LED channels (the low beam must stay the car's at speed), never the low beam, side lights or
 * daytime lights (a timed function ending could switch the car's own light off), never brake lights, indicators,
 * hazard, rear fog or reversing lights (those behind rely on them, on a track too).
 */
const TRACK_LAMPS = ['fn.high', 'fn.fog', 'fn.cornerLeft', 'fn.cornerRight'];

/* Headlamps that can be held at their own lights (see the top): the channel read, and how many channels. */
const HOLD = {
    flm01: { name: 'FLM01', read: [0xD6, 0x67], n: 12 },
    fle: { name: 'FLE', read: [0xD6, 0x31], n: 7 },
};
const HOLD_ORDER = ['flm01', 'fle'];
const HOLD_SET = [0x30, 0x00];
const MAX_CUR = 150;               // 1500 mA in 10 mA steps: the most any headlamp channel is described with

/* RLM2 functions (TAB_RLM_LICHTFUNKTIONEN). */
const RFN = {
    0x00: { key: 'tail', label: 'tail light', colour: RED },
    0x01: { key: 'fog', label: 'rear fog light', colour: RED },
    0x02: { key: 'brake', label: 'brake light', colour: RED },
    0x03: { key: 'ind', label: 'indicator', colour: AMBER },
    0x04: { key: 'rev', label: 'reversing light', colour: WHITE },
    0x08: { key: 'park', label: 'parking light', colour: RED },
};
const RCH = 8;

/* The longest time a request may keep a lamp on (the unit switches it off after that by itself). */
const MAX_FN_MS = 2000;            // D542: 10 ms steps
const MAX_SECONDS = 5;             // FLM / RLM: whole seconds

const hex2 = (n) => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();
const indexHex = (bytes) => bytes.slice(0, 3).map(hex2).join('');

/** The unit at addr with identity index (6 hex digits), or null. */
function unitFor(addr, index) {
    const u = UNITS[addr] && UNITS[addr][index];
    return u ? Object.assign({ addr: addr, index: index }, u) : null;
}
/** The name of a known unit Ogni does not drive, or null. */
function otherName(addr, index) { return (KNOWN_OTHER[addr] && KNOWN_OTHER[addr][index]) || null; }

/** Spots of a headlamp channel: the headlamp's strip, channel n of count, along it. */
function flmSpots(side, ch, count) {
    const x0 = side === 'L' ? 0.07 : 0.93, x1 = side === 'L' ? 0.33 : 0.67;
    if (ch === 0) return [[(x0 + x1) / 2, 0.06, Math.abs(x1 - x0), 0.05, WHITE]];
    const f = count > 1 ? (ch - 1) / (count - 1) : 0.5, x = x0 + (x1 - x0) * f;
    return [[x, 0.045 + 0.02 * Math.sin(f * Math.PI), 0.022, 0.03, WHITE]];
}
function rlmSpots(addr, colour) {
    const r = RLM[addr], outer = r.slot[0] === '1';
    const x = r.side === 'L' ? (outer ? 0.12 : 0.3) : (outer ? 0.88 : 0.7);
    return [[x, 0.955, outer ? 0.14 : 0.16, 0.03, colour]];
}

/**
 * Every lamp the found units offer. units: [{ addr, index, name, kind, support, channels }] (unitFor's results).
 */
function lampsFor(units) {
    const out = [];
    units.forEach((u) => {
        if (u.kind === 'bdc') {
            FN_COMMON.concat(u.extra || []).forEach((key) => {
                const f = FN[key];
                out.push({ id: 'fn.' + key, kind: 'fn', addr: u.addr, item: f.id, key: key, side: f.side, zone: f.zone, label: f.label,
                    unit: u.name, support: u.support, spots: f.spots, step: 30, selfOff: true, showable: FN_TEST_ONLY.indexOf(key) < 0 });
            });
        } else if (u.kind === 'flm') {
            const side = u.addr === FLM.L ? 'L' : 'R', n = u.channels || 15;
            for (let ch = 0; ch <= n; ch++) {
                out.push({ id: 'flm.' + side + '.' + ch, kind: 'flm', addr: u.addr, item: ch, side: side, zone: 'front',
                    label: (side === 'L' ? 'Left' : 'Right') + ' headlamp ' + (ch === 0 ? '(every LED)' : 'LED channel ' + ch),
                    unit: u.name, support: u.support, spots: flmSpots(side, ch, n), step: 1000, selfOff: true, showable: true, whole: ch === 0 });
            }
        } else if (u.kind === 'rlm2') {
            Object.keys(RFN).forEach((k) => {
                const f = RFN[k], fn = Number(k), r = RLM[u.addr];
                out.push({ id: 'rfn.' + r.slot + '.' + f.key, kind: 'rfn', addr: u.addr, item: fn, side: r.side, zone: 'rear',
                    label: 'Rear light ' + r.slot + ' ' + f.label, unit: u.name, support: u.support, spots: rlmSpots(u.addr, f.colour),
                    step: 1000, selfOff: true, showable: true, rkey: f.key });
            });
        } else if (u.kind === 'rlm1') {
            const r = RLM[u.addr];
            for (let ch = 1; ch <= RCH; ch++) {
                out.push({ id: 'rch.' + r.slot + '.' + ch, kind: 'rch', addr: u.addr, item: ch, side: r.side, zone: 'rear',
                    label: 'Rear light ' + r.slot + ' channel ' + ch, unit: u.name, support: u.support, spots: rlmSpots(u.addr, RED),
                    step: 1000, selfOff: true, showable: true });
            }
        }
    });
    return out;
}

/* ---------- requests ---------- */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const seconds = (ms) => clamp(Math.ceil(ms / 1000), 1, MAX_SECONDS);

/** The request that switches lamp on for ms (pwm % for LED channels): { addr, sid, data }. */
function onRequest(lamp, ms, pwm) {
    const p = clamp(Math.round(pwm || 60), 1, 100);
    if (lamp.kind === 'fn') {
        const ticks = clamp(Math.round(ms / 10), 3, MAX_FN_MS / 10);
        return { addr: lamp.addr, sid: 0x2E, data: [0xD5, 0x42, 0x00, lamp.item, ticks >> 8, ticks & 0xFF] };
    }
    if (lamp.kind === 'flm') return { addr: lamp.addr, sid: 0x31, data: [0x01, 0xA5, 0x4B, lamp.item, p, seconds(ms)] };
    if (lamp.kind === 'rfn') return { addr: lamp.addr, sid: 0x2E, data: [0xA8, 0x3B, lamp.item, seconds(ms)] };
    if (lamp.kind === 'rch') return { addr: lamp.addr, sid: 0x2E, data: [0xD6, 0xDA, lamp.item, seconds(ms), p] };
    throw new Error('unknown lamp kind ' + lamp.kind);
}
/** The request that switches lamp off before its time ends. */
function offRequest(lamp) {
    if (lamp.kind === 'fn') return { addr: lamp.addr, sid: 0x2E, data: [0xD5, 0x42, 0x00, lamp.item, 0, 0] };
    if (lamp.kind === 'flm') return { addr: lamp.addr, sid: 0x31, data: [0x02, 0xA5, 0x4B] };
    if (lamp.kind === 'rfn') return { addr: lamp.addr, sid: 0x2E, data: [0xA8, 0x3B, lamp.item, 0] };
    if (lamp.kind === 'rch') return { addr: lamp.addr, sid: 0x2E, data: [0xD6, 0xDA, lamp.item, 0, 60] };
    throw new Error('unknown lamp kind ' + lamp.kind);
}
/**
 * A held headlamp's channels from its read reply (62 <did> then current, PWM per channel), or null when the reply
 * is not one: [{ cur, pwm }] x n.
 */
function holdChannels(kind, uds) {
    const h = HOLD[kind];
    if (!h || !uds || uds[0] !== 0x62 || uds[1] !== h.read[0] || uds[2] !== h.read[1] || uds.length < 3 + 2 * h.n) return null;
    const out = [];
    for (let i = 0; i < h.n; i++) out.push({ cur: Math.min(uds[3 + 2 * i], MAX_CUR), pwm: Math.min(uds[4 + 2 * i], 100) });
    return out;
}
/** The request that holds a headlamp at these channels (as read): 31 01 3000 <current, PWM> x n. */
function holdRequest(addr, chans) {
    const data = [0x01].concat(HOLD_SET);
    chans.forEach((c) => data.push(Math.min(c.cur, MAX_CUR) & 0xFF, Math.min(c.pwm, 100) & 0xFF));
    return { addr: addr, sid: 0x31, data: data };
}
/** The request that gives a held headlamp back to the car. */
const releaseRequest = (addr) => ({ addr: addr, sid: 0x31, data: [0x02].concat(HOLD_SET) });

/** The positive reply's first byte for a request. */
const positive = (sid) => sid + 0x40;

/**
 * Whether Ogni may send this request at all: the only telegrams that ever leave the app (a second line behind
 * the builders above). Reads and sessions to the light units, and the lamp requests within their limits.
 */
function permitted(addr, sid, data) {
    const d = data || [], light = LIGHT_ADDRESSES.indexOf(addr) >= 0;
    const is = (a) => a.length === d.length && a.every((x, i) => x === null || x === d[i]);
    if (sid === 0x22) {
        if (is([0xF1, 0x50])) return light || addr === 0xDF;
        if (addr === BDC) return is([0xD5, 0x42]);
        // the headlamps' LED channel readings, and their welcome light coding records (reads only)
        // and the held headlamps' channels (FLM01, FLE)
        if (addr === FLM.L || addr === FLM.R) return is([0xD6, 0xDB]) || is([0x30, 0x09]) || is([0x30, 0x0A]) || HOLD_ORDER.some((k) => is(HOLD[k].read));
        return false;
    }
    if (!light) return false;
    if (sid === 0x10) return is([0x01]) || is([0x03]);
    if (sid === 0x3E) return is([0x00]);
    if (addr === BDC) {
        if (sid !== 0x2E || !is([0xD5, 0x42, 0x00, null, null, null])) return false;
        const known = Object.keys(FN).some((k) => FN[k].id === d[3]), ticks = (d[4] << 8) | d[5];
        return known && ticks <= MAX_FN_MS / 10;
    }
    if (addr === FLM.L || addr === FLM.R) {
        if (sid !== 0x31) return false;
        if (is([0x02, 0xA5, 0x4B])) return true;
        if (is([0x02].concat(HOLD_SET))) return true;
        // a hold: 7 or 12 channels of current (at most MAX_CUR) and PWM (at most 100 %)
        if (d[0] === 0x01 && d[1] === HOLD_SET[0] && d[2] === HOLD_SET[1]) {
            const pairs = d.slice(3);
            if (!HOLD_ORDER.some((k) => pairs.length === 2 * HOLD[k].n)) return false;
            for (let i = 0; i < pairs.length; i += 2) if (pairs[i] > MAX_CUR || pairs[i + 1] > 100) return false;
            return true;
        }
        return is([0x01, 0xA5, 0x4B, null, null, null]) && d[3] <= 17 && d[4] <= 100 && d[5] >= 1 && d[5] <= MAX_SECONDS;
    }
    if (RLM[addr]) {
        if (sid !== 0x2E) return false;
        if (is([0xA8, 0x3B, null, null])) return RFN[d[2]] !== undefined && d[3] <= MAX_SECONDS;
        if (is([0xD6, 0xDA, null, null, null])) return d[2] >= 1 && d[2] <= RCH && d[3] <= MAX_SECONDS && d[4] >= 1 && d[4] <= 100;
        return false;
    }
    return false;
}

module.exports = { BDC, FLM, RLM, LIGHT_ADDRESSES, UNITS, FN, FN_COMMON, FN_TEST_ONLY, TRACK_LAMPS, RFN, MAX_FN_MS, MAX_SECONDS,
    HOLD, HOLD_ORDER, MAX_CUR, unitFor, otherName, lampsFor, onRequest, offRequest, holdChannels, holdRequest, releaseRequest,
    positive, permitted, indexHex, hex2, seconds };

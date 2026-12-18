// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The Comfort page, read only (T380, T376): seat and wheel heating as the units report them, the engine unit's last
 * five DPF regenerations and whether the car shows remote start. Service 22 only, and only the identifiers in PLAN;
 * nothing here switches, writes, clears or starts anything. The page lists every unit and identifier before the
 * first request, and asks only after a tap on Read.
 *
 * Layouts from public descriptions of G-series units (seat modules FAS_G11 and BFS_G11, climate IHKA, BDC, diesel
 * engine unit), not yet confirmed on one of our cars. A reply of another length, or a byte the layout calls invalid,
 * is no value, never a guess. Where the byte layout is not known (the wheel's D074, the climate unit's E410, the
 * engine unit's 4162) the raw answer is shown as it came.
 *
 *   PLAN                       [{ addr, unit, dids: [did], what }]   what Read asks, shown before it asks
 *   seat(reply)                -> { level, cushion, cushionPwm, back, backPwm, partial } | null   22 D714 on 0x6D or 0x6E
 *   climateSeats(reply)        -> { left, right, ventLeft, ventRight, partial } | null           22 D8DB on 0x78
 *   wheel(reply, prev)         -> { raw, changed } | null                                         22 D074 on 0x40
 *   dpf(replies)               -> { km: [km | null] x5, any } | null                               22 44D1 to 44D5 on 0x12
 *   remote(got, units)         -> { verdict, color, lines: [string], codes: [{ addr, code }] }
 */

const SEAT_L = 0x6D, SEAT_R = 0x6E, CLIMATE = 0x78, BDC = 0x40, ENGINE = 0x12;
const SEAT_DID = 0xD714, CLIMATE_DID = 0xD8DB, WHEEL_DID = 0xD074, IDENT_DID = 0xF150, RES_DID = 0xE410, RES_HIST_DID = 0x4162;
const DPF_DIDS = [0x44D1, 0x44D2, 0x44D3, 0x44D4, 0x44D5];
/** Identifiers never asked by this page: D071 is the wheel heating's write identifier and must never be read (I321). */
const NEVER = [0xD071];

const PLAN = [
    { addr: SEAT_L, unit: 'Seat module, left', dids: [SEAT_DID], what: 'seat heating level, temperatures and power' },
    { addr: SEAT_R, unit: 'Seat module, right', dids: [SEAT_DID], what: 'seat heating level, temperatures and power' },
    { addr: CLIMATE, unit: 'Climate unit', dids: [CLIMATE_DID, IDENT_DID, RES_DID], what: 'seat heating and ventilation levels, identity, remote start request' },
    { addr: BDC, unit: 'Body controller', dids: [WHEEL_DID, IDENT_DID], what: 'steering wheel heating (raw), identity' },
    { addr: ENGINE, unit: 'Engine unit', dids: DPF_DIDS.concat([IDENT_DID, RES_HIST_DID]), what: 'km at the last five DPF regenerations, identity, remote start history (raw)' },
];

/** The data of a 62 answer to 22 <did>, or null. */
function data(r, did) {
    if (!r || r[0] !== 0x62 || r[1] !== (did >> 8) || r[2] !== (did & 0xFF)) return null;
    return r.slice(3);
}
const refusedWith = (r) => (r && r[0] === 0x7F ? r[2] : null);
const hex = (a) => a.map((b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join(' ');
const level = (b) => (b == null || b > 3 ? null : b);                        // 0 to 3, 255 invalid
const pwm = (b) => (b == null || b > 100 ? null : b);                         // 0 to 100 %, 255 invalid
const temp = (b) => { if (b == null) return null; const t = b > 127 ? b - 256 : b; return t < -40 ? null : t; };   // -40 to 127 C, -128 invalid

/** 22 D714 on a seat module: 8 bytes, byte 0 level, 1 cushion C, 2 cushion %, 3 backrest C, 4 backrest %. */
function seat(r) {
    const d = data(r, SEAT_DID);
    if (!d || !d.length) return null;
    return { level: level(d[0]), cushion: temp(d[1]), cushionPwm: pwm(d[2]), back: temp(d[3]), backPwm: pwm(d[4]), partial: d.length < 8 };
}
/** 22 D8DB on the climate unit: 28 bytes, bytes 19 and 20 the front seats' heating level, 21 and 22 ventilation. */
function climateSeats(r) {
    const d = data(r, CLIMATE_DID);
    if (!d || d.length < 21) return null;
    return { left: level(d[19]), right: level(d[20]), ventLeft: level(d[21]), ventRight: level(d[22]), partial: d.length < 28 };
}
/**
 * 22 D074 on the body controller: the wheel heating's own record. Its byte layout is not known to us, so the raw answer
 * is shown, and whether it changed since the last read (a single decoded 0 is no proof of off, I321).
 */
function wheel(r, prev) {
    const d = data(r, WHEEL_DID);
    if (!d || !d.length) return null;
    const raw = hex(d);
    return { raw: raw, changed: !!(prev && prev.raw && prev.raw !== raw) };
}
/** 22 44D1 to 44D5 on the engine unit: the odometer at the last five regenerations, 4 bytes of metres each. */
function dpf(got) {
    if (!got) return null;
    let any = false;
    const km = DPF_DIDS.map((did) => {
        const d = data(got[did], did);
        if (!d || d.length !== 4) return null;
        const m = d[0] * 16777216 + (d[1] << 16) + (d[2] << 8) + d[3];
        if (m === 0 || m === 0xFFFFFFFF || m > 2e9) return null;           // no value, or past any car's distance
        any = true;
        return Math.round(m / 1000);
    });
    return { km: km, any: any };
}
/** Every regeneration's distance from the one before it, newest first, where both are known. */
function dpfGaps(km) {
    const known = (km || []).filter((k) => k != null).sort((a, b) => b - a);
    const out = [];
    for (let i = 0; i + 1 < known.length; i++) out.push(known[i] - known[i + 1]);
    return out;
}

/** Stored faults that bear on remote start, by unit (I300): words ours. */
const RES_FAULTS = {
    0x12: { '340800': 'the remote start enabling code is not valid', '33C600': 'a safety shutdown during a remote start',
        'CD976E': 'the climate unit\'s parked climate message was not valid', 'CD976F': 'the climate unit\'s parked climate message did not come' },
    0x78: { '80132F': 'remote start was not possible or was stopped' },
    0x40: { '031181': 'a remote start request came while remote start was not enabled', '031182': 'a remote start request was refused',
        '8040DA': 'a triple press of the key was taken as a remote start request', '8040DB': 'a triple press of the key was taken as a remote start request' },
};
/** The faults that mean remote start is there but not enabled. */
const NOT_ENABLED = ['340800', '031181'];

/**
 * The remote start verdict from what the units answered. got: { addr: { did: reply } } from Read; units: the last fault
 * scan ([{ addr, dtcs: [{ code }] }]) or null. Never says supported: the best it can say is ADVERTISED, the climate
 * unit keeps a remote start request, a real start is not proven.
 */
function remote(got, units) {
    if (!got) return { verdict: 'NOT CHECKED', color: 'dim', lines: ['Tap Read: Health asks the units listed above.'], codes: [] };
    const codes = [];
    (units || []).forEach((u) => {
        const known = RES_FAULTS[u.addr];
        if (known) (u.dtcs || []).forEach((d) => { const c = String(d.code).toUpperCase(); if (known[c]) codes.push({ addr: u.addr, code: c, text: known[c] }); });
    });
    const g = (a, did) => (got[a] ? got[a][did] : null);
    const bdcId = g(BDC, IDENT_DID), climId = g(CLIMATE, IDENT_DID), res = g(CLIMATE, RES_DID), hist = g(ENGINE, RES_HIST_DID);
    const lines = [];
    const resData = data(res, RES_DID), histData = data(hist, RES_HIST_DID);
    if (resData) lines.push('Climate unit, remote start request (22 E410): ' + hex(resData));
    else if (refusedWith(res) != null) lines.push('Climate unit refused 22 E410 (code ' + refusedWith(res).toString(16).toUpperCase() + ')');
    if (histData) lines.push('Engine unit, remote start history (22 4162): ' + hex(histData));
    codes.forEach((c) => lines.push('Fault ' + c.code + ': ' + c.text));
    if (!data(bdcId, IDENT_DID) && !data(climId, IDENT_DID) && !refusedWith(bdcId) && !refusedWith(climId)) {
        return { verdict: 'COMMUNICATION ERROR', color: 'warn', lines: ['Neither the body controller nor the climate unit answered.'].concat(lines), codes: codes };
    }
    if (codes.some((c) => NOT_ENABLED.indexOf(c.code) >= 0)) {
        return { verdict: 'NOT ENABLED', color: 'warn', lines: ['A stored fault says remote start is not enabled on this car.'].concat(lines), codes: codes };
    }
    if (resData) return { verdict: 'ADVERTISED', color: 'ok', lines: ['The climate unit keeps a remote start request. That is not proof a remote start works.'].concat(lines), codes: codes };
    if (refusedWith(res) === 0x31) return { verdict: 'NOT SUPPORTED', color: 'dim', lines: ['The climate unit does not know the remote start request.'].concat(lines), codes: codes };
    return { verdict: 'NOT CHECKED', color: 'dim', lines: ['The climate unit did not say: no remote start answer yet.'].concat(lines), codes: codes };
}

/** True when PLAN holds only reads of allowed identifiers (for the tests). */
function planIsReadOnly() { return PLAN.every((p) => p.dids.every((d) => NEVER.indexOf(d) < 0 && Number.isInteger(d) && d >= 0 && d <= 0xFFFF)); }

/** The identifiers read every round while the page is shown; the rest once per Read. */
const LIVE = { [SEAT_L]: [SEAT_DID], [SEAT_R]: [SEAT_DID], [CLIMATE]: [CLIMATE_DID], [BDC]: [WHEEL_DID] };
/** What one round asks: all of PLAN on the first round after Read, else only LIVE. [{ addr, dids }] */
function round(first) { return PLAN.map((p) => ({ addr: p.addr, dids: first ? p.dids.slice() : (LIVE[p.addr] || []).slice() })).filter((p) => p.dids.length); }
/** Keeps the newest answer per unit and identifier: a reply that did not come (null) leaves the one before. */
function merge(got, addr, replies) {
    const out = got || {}, u = out[addr] || (out[addr] = {});
    Object.keys(replies || {}).forEach((k) => { if (replies[k] != null || !(k in u)) u[k] = replies[k]; });
    return out;
}
const g = (got, a, did) => (got && got[a] ? got[a][did] : null);
/** Everything the page shows. got: { addr: { did: reply } } or null; units: the last fault scan; wheelNow: wheel() of the last read. */
function summary(got, units, wheelNow) {
    const dpfNow = dpf(got && got[ENGINE]);
    return {
        asked: !!got,
        seats: { left: seat(g(got, SEAT_L, SEAT_DID)), right: seat(g(got, SEAT_R, SEAT_DID)) },
        climate: climateSeats(g(got, CLIMATE, CLIMATE_DID)),
        // a refusal (7F, for example 25 through the gateway) is an answer, not proof the unit is missing (T729, F268)
        refused: { left: refusedWith(g(got, SEAT_L, SEAT_DID)), right: refusedWith(g(got, SEAT_R, SEAT_DID)), climate: refusedWith(g(got, CLIMATE, CLIMATE_DID)) },
        wheel: wheelNow || null,
        dpf: dpfNow,
        dpfGaps: dpfNow ? dpfGaps(dpfNow.km) : [],
        dpfNone: !!(got && got[ENGINE] && DPF_DIDS.every((d) => refusedWith(g(got, ENGINE, d)) != null)),
        remote: remote(got, units),
    };
}
/** The demo's Comfort page: made up, shown only with Demo data on. */
function demo() {
    return { asked: true, demo: true,
        seats: { left: { level: 2, cushion: 34, cushionPwm: 55, back: 31, backPwm: 40, partial: false }, right: { level: 0, cushion: 18, cushionPwm: 0, back: 18, backPwm: 0, partial: false } },
        climate: { left: 2, right: 0, ventLeft: 0, ventRight: 0, partial: false },
        wheel: { raw: '01 01 2C 02 01', changed: false },
        dpf: { km: [84210, 83530, 82870, 82160, 81490], any: true }, dpfGaps: [680, 660, 710, 670], dpfNone: false,
        remote: { verdict: 'ADVERTISED', color: 'ok', lines: ['The climate unit keeps a remote start request. That is not proof a remote start works.', 'Climate unit, remote start request (22 E410): 01'], codes: [] } };
}

module.exports = { PLAN, LIVE, NEVER, SEAT_L, SEAT_R, CLIMATE, BDC, ENGINE, SEAT_DID, CLIMATE_DID, WHEEL_DID, IDENT_DID, RES_DID, RES_HIST_DID, DPF_DIDS, RES_FAULTS,
    seat, climateSeats, wheel, dpf, dpfGaps, remote, planIsReadOnly, round, merge, summary, demo };

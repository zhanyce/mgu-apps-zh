// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The rear M differential's lock, read only (I395, T448). The unit at 0x0F names its variant in 22 F150; only the two
 * variants below are read, every other one is left alone. Reads only: 22 with the identifiers of the variant.
 *
 *   variantOf(reply)        -> '0F2550' | null    from the 62 F1 50 answer (its first three bytes)
 *   plan(variant)           -> { name, dids } | null
 *   decode(variant, got)    -> { state, running, lock, target, position, slip, oil } (null where not sent or no value)
 *
 * No percent of lock: the clutch's capacity is not published, so the lock is said in Nm. A value the unit marks as
 * none (0xFFFF, 0xFF and the others below) or one out of its range is null, never a number.
 */

const UNIT = 0x0F;
const VARIANT_DID = 0xF150;

/** u16 and the others from a 62 answer to 22 <did>: the data starts at byte 3. */
const u8 = (r) => (r && r[0] === 0x62 && r.length >= 4 ? r[3] : null);
const u16 = (r) => (r && r[0] === 0x62 && r.length >= 5 ? (r[3] << 8) | r[4] : null);
const s8 = (b) => (b == null ? null : b > 127 ? b - 256 : b);
const s16 = (w) => (w == null ? null : w > 32767 ? w - 65536 : w);
const round1 = (x) => Math.round(x * 10) / 10;

const PLANS = {
    // GSD_F90, answered on a G07
    '0F2550': {
        name: 'GSD_F90', dids: [0x4013, 0x4005, 0x4012, 0x4007, 0x401B, 0xDC47],
        decode: (g) => {
            const st = u8(g[0x4013]);
            // raw 0 is -1.5 Nm by the scale: an open clutch, said as 0
            const nm = (w, none) => (w == null || w === 0xFFFF || w === none || w * 0.5 - 1.5 > 3000 ? null : round1(Math.max(0, w * 0.5 - 1.5)));
            const pos = u16(g[0x4007]), sp = u8(g[0x401B]), oil = s16(u16(g[0xDC47]));
            return {
                state: st, running: st == null ? null : st === 2,
                lock: nm(u16(g[0x4005])), target: nm(u16(g[0x4012]), 0x00FF),
                position: pos == null || pos === 0xFFFF ? null : pos - 3000,
                slip: sp == null || sp === 0xFF ? null : sp * 2 - 256,
                oil: oil == null || oil < -50 || oil > 250 ? null : oil,
            };
        },
    },
    // GHAS10, from its description file only
    '0F1720': {
        name: 'GHAS10', dids: [0xDC4C, 0x4012, 0x4007, 0x401B],
        decode: (g) => {
            const lk = u16(g[0xDC4C]), tg = u8(g[0x4012]), pos = u8(g[0x4007]), sp = u8(g[0x401B]);
            return {
                state: null, running: null,
                lock: lk == null || lk > 2500 ? null : lk,
                target: tg == null || tg === 0xFF ? null : tg * 10 - 10,
                position: pos == null || pos === 0xFF ? null : pos * 4 - 100,
                slip: sp == null || sp === 0xFF ? null : s8(sp) * 2,
                oil: null,
            };
        },
    },
};

function variantOf(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0xF1 || r[2] !== 0x50 || r.length < 6) return null;
    return r.slice(3, 6).map((b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join('');
}
function plan(variant) {
    const p = PLANS[variant];
    return p ? { name: p.name, dids: p.dids.slice() } : null;
}
function decode(variant, got) {
    const p = PLANS[variant];
    if (!p) return null;
    const v = p.decode(got || {});
    return Object.keys(v).some((k) => k !== 'running' && v[k] != null) ? v : null;
}

module.exports = { UNIT, VARIANT_DID, PLANS, variantOf, plan, decode };

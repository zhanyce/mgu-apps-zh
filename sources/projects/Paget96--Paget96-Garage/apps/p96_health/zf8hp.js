// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The ZF 8HP automatic gearbox, read only (T202, I142). The gearbox unit at 0x18 names its variant in 22 F150; only
 * the two variants below are read, every other one is left alone. Reads only: 22 with the identifiers of the variant,
 * nothing that resets, adapts, clears or drives anything.
 *
 * The identifiers, their layout and scaling are those the zf8hp page of github.com/cauliflowermossgrape/idrive7-apps
 * (MIT) reads, from the unit's own description (GSZFBCE): 0F25D0 is its reference, 0F21E0 the 330e hybrid, checked on
 * a G20 there; not yet on one of ours. A reply of another length than the layout says is no value, never a guess.
 *
 *   variantOf(reply)        -> '0F25D0' | null    from the 62 F1 50 answer (its first three bytes)
 *   plan(variant)           -> { name, live: [ids], slow: [ids] } | null
 *   decode(variant, got)    -> { oil, chip1, chip2, input, output, engine, tcc, gear, selector, oilWindow, rpmWindow,
 *                                hours, fill: { pressure, fast, evals }, bands } (null where not sent or no value)
 */

const UNIT = 0x18;
const VARIANT_DID = 0xF150;

/** The data of a 62 answer to 22 <did> (bytes after 62 hi lo), only when it is exactly len bytes long. */
function data(r, did, len) {
    if (!r || r[0] !== 0x62 || r[1] !== (did >> 8) || r[2] !== (did & 0xFF) || r.length !== 3 + len) return null;
    return r.slice(3);
}
const be16 = (d, i) => (d[i] << 8) | d[i + 1];
const le16 = (d, i) => d[i] | (d[i + 1] << 8);
const sgn16 = (w) => (w > 32767 ? w - 65536 : w);
const be32 = (d, i) => ((d[i] * 16777216) + (d[i + 1] << 16) + (d[i + 2] << 8) + d[i + 3]);
/** A temperature byte, raw - 40 in C; 0xFF is no value. */
const temp = (b) => (b == null || b === 0xFF ? null : b - 40);

/** The converter clutch's state, in words (the unit's own list). */
const TCC = { 0: 'open', 1: 'slipping, low', 2: 'slipping, high', 3: 'locked, low', 4: 'locked, high', 8: 'opening', 9: 'going to slip, low',
    10: 'going to slip, high', 11: 'locking, low', 12: 'locking, high' };
const GEARS = { 0: 'P', 1: 'R', 2: 'N', 3: '1', 4: '2', 5: '3', 6: '4', 7: '5', 8: '6', 9: '7', 16: '8' };
const SELECTOR = { 0: 'P', 1: 'R', 2: 'N', 3: 'D', 4: 'M' };
/** The 23 oil temperature bands the unit counts time in, in C. */
const BANDS = ['-40 to -20', '-19 to 0', '1 to 20', '21 to 40', '41 to 60', '61 to 70', '71 to 80', '81 to 90', '91 to 95', '96 to 100',
    '101 to 105', '106 to 110', '111 to 115', '116 to 120', '121 to 125', '126 to 130', '131 to 135', '136 to 140', '141 to 145',
    '146 to 150', '151 to 155', '156 to 160', 'over 160'];

const LIVE = [0x6000, 0x6005, 0x601D, 0xDA2A, 0xDA2E, 0xDA34, 0xDA22];
const SLOW = [0xDB03, 0xDB04, 0x6081, 0x413A, 0x4140, 0x4131];
const PLANS = {
    '0F25D0': { name: 'ZF 8HP (GSZFBCE)', live: LIVE, slow: SLOW.concat([0x4441]) },
    // the 330e's hybrid 8HP: its oil temperature bands come in another layout, so they are not read
    '0F21E0': { name: 'ZF 8HP hybrid', live: LIVE, slow: SLOW },
};

function variantOf(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0xF1 || r[2] !== 0x50 || r.length < 6) return null;
    return r.slice(3, 6).map((b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join('');
}
function plan(variant) {
    const p = PLANS[variant];
    return p ? { name: p.name, live: p.live.slice(), slow: p.slow.slice() } : null;
}

/** Five values, packs A to E, 16 bit little endian. */
function packs(r, did, signed) {
    const d = data(r, did, 10);
    if (!d) return null;
    const out = [];
    for (let i = 0; i < 5; i++) { const w = le16(d, i * 2); out.push(signed ? sgn16(w) : w); }
    return out;
}

function decode(variant, got) {
    const p = PLANS[variant];
    if (!p) return null;
    const g = got || {};
    const one = (did) => { const d = data(g[did], did, 1); return d ? d[0] : null; };
    const io = data(g[0xDA2A], 0xDA2A, 4), gs = data(g[0xDA2E], 0xDA2E, 2), en = data(g[0xDA34], 0xDA34, 2), tc = data(g[0xDA22], 0xDA22, 2);
    const ow = data(g[0xDB03], 0xDB03, 2), rw = data(g[0xDB04], 0xDB04, 4), hr = data(g[0x6081], 0x6081, 4);
    const speed = (w) => { const v = sgn16(w); return v === 32767 || v === -32768 || v < 0 || v > 10000 ? null : v; };
    const tcs = tc ? sgn16(be16(tc, 0)) : null;
    const v = {
        oil: temp(one(0x6000)), chip1: temp(one(0x6005)), chip2: temp(one(0x601D)),
        input: io ? speed(be16(io, 0)) : null, output: io ? speed(be16(io, 2)) : null,
        engine: en && be16(en, 0) !== 0xFFFF && be16(en, 0) <= 10000 ? be16(en, 0) : null,
        tcc: tcs != null && TCC[tcs] ? TCC[tcs] : null,
        gear: gs && GEARS[gs[0]] ? GEARS[gs[0]] : null, selector: gs && SELECTOR[gs[1]] ? SELECTOR[gs[1]] : null,
        oilWindow: ow && ow[0] !== 0xFF && ow[1] !== 0xFF ? [ow[0] - 40, ow[1] - 40] : null,
        rpmWindow: rw && be16(rw, 0) !== 0xFFFF && be16(rw, 2) !== 0xFFFF ? [be16(rw, 0), be16(rw, 2)] : null,
        // minutes the unit has worked, standby left out; a negative or full count is no value
        hours: hr && hr[0] < 0x80 && be32(hr, 0) !== 0x7FFFFFFF ? Math.round(be32(hr, 0) / 6) / 10 : null,
        fill: null, bands: null,
    };
    const pr = packs(g[0x413A], 0x413A, true), fa = packs(g[0x4140], 0x4140, true), ev = packs(g[0x4131], 0x4131, false);
    if (pr || fa || ev) v.fill = { pressure: pr, fast: fa, evals: ev };
    if (p.slow.indexOf(0x4441) >= 0) {
        const b = data(g[0x4441], 0x4441, 92);
        if (b) {
            const secs = BANDS.map((_, i) => be32(b, i * 4)), all = secs.reduce((a, x) => a + x, 0);
            if (all > 0) v.bands = secs.map((s, i) => ({ band: BANDS[i], hours: Math.round(s / 360) / 10, share: Math.round(s / all * 1000) / 10 }));
        }
    }
    return Object.keys(v).some((k) => v[k] != null) ? v : null;
}

/**
 * What the reading says, the problems first: [{ state: bad|watch|ok|tip, text }]. Oil over 120 C is hot for an 8HP,
 * over 130 C too hot; the unit's own oil level window is when the level may be checked.
 */
function says(z) {
    const out = [];
    if (!z) return out;
    if (z.oil != null && z.oil > 130) out.push({ state: 'bad', text: 'The gearbox oil is over 130 C: slow down and let it cool. Oil this hot ages fast.' });
    else if (z.oil != null && z.oil > 120) out.push({ state: 'watch', text: 'The gearbox oil is over 120 C: hot. Towing, a track or a long climb does this; it should come down when you ease off.' });
    else if (z.oil != null && z.oil < 20) out.push({ state: 'tip', text: 'The gearbox oil is still cold: shifts are firmer until it is warm.' });
    else if (z.oil != null) out.push({ state: 'ok', text: 'The gearbox oil temperature is normal.' });
    const hot = z.bands ? z.bands.slice(15).reduce((a, b) => a + b.share, 0) : 0;
    if (hot >= 5) out.push({ state: 'watch', text: Math.round(hot) + ' % of its time the oil was over 125 C: an oil change sooner than the book says is worth it.' });
    if (z.oilWindow) out.push({ state: 'tip', text: 'The unit checks the oil level only with the oil between ' + z.oilWindow[0] + ' and ' + z.oilWindow[1] + ' C' + (z.rpmWindow ? ' and the engine between ' + z.rpmWindow[0] + ' and ' + z.rpmWindow[1] + ' rpm' : '') + '.' });
    if (z.fill && z.fill.evals && z.fill.evals.every((n) => n === 0)) out.push({ state: 'tip', text: 'The clutch fill adaptations have not run since they were last reset: they learn over the next drives.' });
    return out;
}

module.exports = { UNIT, VARIANT_DID, PLANS, TCC, GEARS, SELECTOR, BANDS, variantOf, plan, decode, says };

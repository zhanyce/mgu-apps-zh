// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The Fuel mix page's maths (I49): the ethanol share the engine unit reports, and the E85 blend calculator.
 *
 * The share is read only when the engine unit says it has it: OBD service 01 PID 40 lists the PIDs 41 to 60 it
 * supports, and only when PID 52 (ethanol fuel %) is in that list is PID 52 asked. Most engines have no ethanol
 * sensor; then the page says so and offers the calculator. A share is never guessed.
 *
 *   blend({ tank, level, now, target, e85, petrol })   litres and percent; level is how full the tank is now (%)
 *     -> { add, e85, petrol, result, reach: 'ok' | 'low' | 'high' | 'full' }
 */

/** PID 52 in the reply to 01 40 (41 40 A B C D): bit 0x52 - 0x41 = 17 from the top, so byte C, mask 0x40. */
function ethanolListed(r) {
    if (!r || r[0] !== 0x41 || r[1] !== 0x40 || r.length < 6) return null;
    return (r[4] & 0x40) !== 0;
}
/** 41 52 A: ethanol share = A * 100 / 255 %. null for anything else. */
function parseEthanol(r) {
    if (!r || r[0] !== 0x41 || r[1] !== 0x52 || r.length < 3) return null;
    return Math.round(r[2] * 1000 / 255) / 10;
}

/**
 * The engine unit's knock based fuel quality history (T190, I130): 62 40 35 then at least 21 bytes, three u16 counters
 * (the order the unit sends them; named low, medium and high by others, not confirmed), then five entries of 3 bytes
 * each, a u16 mileage in units of 8 km and one quality byte. Which entry is newest and what a quality number means is
 * not known, so the page shows the raw numbers in the order sent. null for anything else.
 */
function parseQualityHistory(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0x40 || r[2] !== 0x35 || r.length < 3 + 21) return null;
    const d = r.slice(3), u16 = (i) => d[i] * 256 + d[i + 1], entries = [];
    for (let i = 0; i < 5; i++) entries.push({ km: u16(6 + 3 * i) * 8, q: d[8 + 3 * i] });
    return { counts: [u16(0), u16(2), u16(4)], entries: entries };
}
/**
 * The fuel quality the engine has adapted to (T607, I479): 62 57 76 A, the raw byte A (another app's note: 0 for 98
 * octane, 1 for 91, not confirmed). null for anything else.
 */
function parseAdapted(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0x57 || r[2] !== 0x76 || r.length < 4) return null;
    return r[3];
}

/**
 * Is a PID listed in an OBD "supported PIDs" reply (41 base A B C D, base 00, 20, 40 ...)? true, false, or null for a
 * reply of another shape. PID 5E in the reply to 01 40: bit 5E - 41 = 29 from the top, byte D, mask 0x04.
 */
function pidListed(r, base, pid) {
    if (!r || r[0] !== 0x41 || r[1] !== base || r.length < 6 || pid <= base || pid > base + 32) return null;
    const i = pid - base - 1;
    return (r[2 + (i >> 3)] & (0x80 >> (i & 7))) !== 0;
}
/** 41 5E A B: the engine's fuel rate (SAE J1979), (256 A + B) / 20 l/h. null for anything else or out of range. */
function parseFuelRate(r) {
    if (!r || r[0] !== 0x41 || r[1] !== 0x5E || r.length < 4) return null;
    const x = (r[2] * 256 + r[3]) / 20;
    return x >= 0 && x <= 300 ? x : null;
}
/** Litres per 100 km from a rate (l/h) and the speed (km/h); none at 5 km/h or less, where it means nothing (T225). */
function per100(lh, kmh) {
    return typeof lh === 'number' && typeof kmh === 'number' && isFinite(lh) && kmh > 5 ? lh / kmh * 100 : null;
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const r1 = (x) => Math.round(x * 10) / 10;
/**
 * 62 55 0D A, the engine unit's own ethanol value, the same scale: what a flex fuel kit feeds where PID 52 is not listed.
 * Without one it answers 0 %, so a 0 is no reading. null for anything else.
 */
function parseEthanolDid(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0x55 || r[2] !== 0x0D || r.length < 4 || !r[3]) return null;
    return Math.round(r[3] * 1000 / 255) / 10;
}

/**
 * Fill the tank with E85 and petrol, to full or to a level, so it holds the target share.
 * to: how full it is afterwards, % (none: full).
 * tank: litres; level, now, target, e85 (the pump's real ethanol share), petrol (the petrol's own share, E5 or E10): %.
 * reach: 'ok' the target is met; 'low' the tank already holds more ethanol than the target, so the best is petrol
 * only; 'high' even E85 only stays under the target; 'full' nothing to add (it is at that level already).
 */
function blend(o) {
    const tank = Math.max(0, +o.tank || 0), level = clamp(+o.level || 0, 0, 100) / 100;
    const now = clamp(+o.now || 0, 0, 100) / 100, target = clamp(+o.target || 0, 0, 100) / 100;
    const pump = clamp(o.e85 == null ? 85 : +o.e85, 0, 100) / 100, pet = clamp(+o.petrol || 0, 0, 100) / 100;
    const to = o.to == null ? 1 : clamp(+o.to || 0, 0, 100) / 100, end = tank * to;
    const add = tank * (to - level), has = tank * level * now;
    if (!(tank > 0) || add <= 0.05) return { add: 0, e85: 0, petrol: 0, result: r1(now * 100), reach: 'full' };
    let x = pump > pet ? (end * target - has - add * pet) / (pump - pet) : 0, reach = 'ok';
    if (x < 0) { x = 0; reach = 'low'; } else if (x > add) { x = add; reach = 'high'; }
    const result = (has + x * pump + (add - x) * pet) / end;
    return { add: r1(add), e85: r1(x), petrol: r1(add - x), result: r1(result * 100), reach: reach };
}

/** The (i) picture: a tank filling with E85 (green) over petrol (orange), the mix share counting up. */
function fuelArt(cv, x, y, w, h, t) {
    const UI = (function () { try { return require('./garage_ui'); } catch (e) { return require('../../lib/ui'); } })();
    const C = UI.C, tw = Math.min(220, w * 0.5), th = h - 120, tx = x + (w - tw) / 2, ty = y + 40;
    const f = 0.5 + 0.5 * Math.sin(t * 0.8), base = 0.35, top = base + 0.55 * f;
    cv.strokeRoundRect(tx, ty, tw, th, 18, 3, C.soft);
    const hb = th * base, ht = th * (top - base);
    cv.roundRect(tx + 6, ty + th - hb - 6, tw - 12, hb, 12, C.orange);
    if (ht > 2) cv.roundRect(tx + 6, ty + th - hb - ht - 6, tw - 12, ht, 12, C.green);
    const mix = Math.round((base * 10 + (top - base) * 85) / top);
    cv.text('petrol', tx - 14, ty + th - hb / 2, 15, C.orange, { align: 'right', font: 'label', literal: true });
    cv.text('E85', tx + tw + 14, ty + th - hb - ht / 2 + 6, 15, C.green, { font: 'label', literal: true });
    cv.text('mix about E' + mix, x + w / 2, y + h - 30, 17, C.text, { align: 'center', font: 'label', literal: true });
}

module.exports = { blend, ethanolListed, parseEthanol, parseEthanolDid, parseQualityHistory, parseAdapted, pidListed, parseFuelRate, per100, fuelArt };

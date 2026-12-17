// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * viewmask.js - what of the 1920 x 720 cluster the driver sees and what the car keeps for itself (T228, I168), in one
 * place, and the check of every picture of ours against it. Measured by others on their cars, not on ours:
 *   - clear: BMW's own places a picture of ours must leave free, else the car hides them or summons a fallback box: the
 *     gear on a G05 (x 1410, y 262), the Check Control window, and the gear window low on a G20 (x 1385 to 1462, y 665
 *     to 720: covering it brings BMW's fallback gear box);
 *   - under: where the car draws over anything (lamps, its bottom strip): ours there is not seen, so nothing that matters;
 *   - corners: the top corners are cut off diagonally, (0,190) to (325,0) and (1650,0) to (1920,200);
 *   - lamps: the tyre (40,260), parking brake (1840,245) and belt (630,700) telltales.
 *
 *   check(boxes, cuts) -> [warning]   boxes: [{ name, x, y, w, h }] our layers, black parts too; cuts: the cut-outs that
 *                                     show BMW's own through ours. A clear place under a layer is a warning unless a
 *                                     cut-out covers it whole. Warnings only: the app logs them at load.
 *   hidden(lit, step) -> [warning]    lit(x, y): ours draws something at that panel pixel; what of it the car would hide
 *                                     (under, lamps, corners). The tests keep the first empty and the second to the dial rims under the lamps.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const CLEAR = [
    { name: 'BMW\'s gear (G05)', x: 1410, y: 262, w: 252, h: 192 },
    { name: 'Check Control', x: 740, y: 570, w: 580, h: 150 },
    { name: 'BMW\'s gear window (G20)', x: 1385, y: 665, w: 77, h: 55 },
];
const UNDER = [
    { name: 'the left lamps', x: 0, y: 200, w: 120, h: 270 },
    { name: 'the bottom strip, left', x: 560, y: 660, w: 340, h: 60 },
    { name: 'the right lamps', x: 1790, y: 200, w: 130, h: 100 },
    { name: 'the bottom strip, gear', x: 1356, y: 640, w: 116, h: 80 },
];
const LAMPS = [{ name: 'tyre lamp', x: 40, y: 260 }, { name: 'parking brake lamp', x: 1840, y: 245 }, { name: 'belt lamp', x: 630, y: 700 }];

const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
/** Whether (x, y) is in a top corner the cluster cuts off. */
function cornerOff(x, y) {
    return (x < 325 && y < 190 - x * 190 / 325) || (x > 1650 && y < (x - 1650) * 200 / 270);
}

function check(boxes, cuts) {
    const out = [];
    (boxes || []).forEach((b) => CLEAR.forEach((c) => {
        if (hit(b, c) && !(cuts || []).some((k) => inside(c, k))) out.push(b.name + ' covers ' + c.name);
    }));
    return out;
}
/** Where our lit pixels would not be seen: lit(x, y) says whether ours draws something at a panel pixel; every step px. */
function hidden(lit, step) {
    const out = [], st = step || 4;
    const any = (b) => { for (let y = b.y; y < b.y + b.h; y += st) for (let x = b.x; x < b.x + b.w; x += st) if (lit(x, y)) return true; return false; };
    UNDER.forEach((u) => { if (any(u)) out.push('draws under ' + u.name); });
    LAMPS.forEach((l) => { if (any({ x: l.x - 12, y: l.y - 12, w: 24, h: 24 })) out.push('draws over the ' + l.name); });
    let corner = false;
    for (let y = 0; y < 200 && !corner; y += st) for (let x = 0; x < 1920 && !corner; x += st) if (cornerOff(x, y) && lit(x, y)) corner = true;
    if (corner) out.push('draws in a cut off top corner');
    return out;
}

module.exports = { check, hidden, cornerOff, CLEAR, UNDER, LAMPS };

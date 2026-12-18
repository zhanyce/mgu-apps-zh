'use strict';
/**
 * dme.js - is the engine unit one this app's identifiers are for?
 *
 * The engine unit answers 22 F1 50 with its SGBD index (3 bytes). These are the indexes idrive7-apps' Live Data
 * (apps/live_data/builtin/sgbd_index.json) maps to DME8FF_R, the SGBD of the B58 / B48 / B38 engine units in the
 * G series (MDG1, DME 8.x), whose identifiers app.json uses.
 */
const DME8FF_R = new Set([0x0F2422, 0x0F2424, 0x0F2426, 0x0F2427, 0x0F2428, 0x0F2429, 0x0F242A, 0x0F242C, 0x0F242E,
    0x0F2460, 0x0F25A0, 0x0F25A2, 0x0F26B4, 0x0F26B8, 0x0F26BC, 0x0F26E0, 0x0F26E4, 0x0F26E8, 0x0F2930]);

const hex6 = (v) => v.toString(16).toUpperCase().padStart(6, '0');

/** { known, text } for an F150 value (a number), or null while it has not answered. */
function dmeInfo(variant) {
    if (!Number.isInteger(variant)) return null;
    return DME8FF_R.has(variant) ? { known: true, text: 'DME8FF_R (' + hex6(variant) + ')' }
        : { known: false, text: hex6(variant) + ' - not a known DME8FF_R' };
}

module.exports = { dmeInfo, DME8FF_R };

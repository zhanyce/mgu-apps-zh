// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The temperatures on the HUD's Drive layout (T196, I136; the "until warm" choice of T367, I292). The setting
 * Temperatures:
 *   always  oil and water always, as before (blue while under 60 °C, red when hot)
 *   matter  each one only while it needs attention: cold (blue), warming (yellow), hot (red); the outside air too,
 *           in blue, at 3 °C and under (ice). Warm and normal: not shown, its place stays empty
 *   warm    as matter, but a value once warm stays hidden for the rest of the drive unless it gets hot
 *
 *   const t = new Temps();
 *   t.readouts(mode, { oil, coolant, outside, oilCold })   -> [{ label, value, unit, tone }]   (°C; pages.js converts)
 *     oilCold: the warm-up model (cold.js) still holds the revs down
 *   t.reset()   the drive ended: "until warm" starts over
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const COLD = 60, COOL_WARM = 75, OIL_HOT = 130, COOL_HOT = 115, ICE = 3;
const n = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const MODES = ['always', 'matter', 'warm'];

/** The tone of one value: 'hot' | 'cold' | 'warm' (warming) | null (normal), and whether it needs attention. */
function toneOf(kind, v, oilCold) {
    if (v === null) return { tone: null, attention: false };
    if (kind === 'oil') {
        if (v >= OIL_HOT) return { tone: 'hot', attention: true };
        if (v < COLD) return { tone: 'cold', attention: true };
        return oilCold ? { tone: 'warm', attention: true } : { tone: null, attention: false };
    }
    if (v >= COOL_HOT) return { tone: 'hot', attention: true };
    if (v < COLD) return { tone: 'cold', attention: true };
    return v < COOL_WARM ? { tone: 'warm', attention: true } : { tone: null, attention: false };
}

class Temps {
    constructor() { this.warmSeen = {}; }
    reset() { this.warmSeen = {}; }
    readouts(mode, v) {
        const m = MODES.indexOf(mode) >= 0 ? mode : 'always', x = v || {}, out = [];
        const row = (label, val, tone) => ({ label: label, value: val === null ? null : String(Math.round(val)), unit: '°C', tone: tone });
        [['oil', 'Oil', n(x.oil)], ['coolant', 'Water', n(x.coolant)]].forEach((k) => {
            const t = toneOf(k[0], k[2], !!x.oilCold);
            if (m === 'always') { out.push(row(k[1], k[2], t.tone === 'warm' ? null : t.tone)); return; }
            if (k[2] !== null && !t.attention) this.warmSeen[k[0]] = true;
            const show = t.tone === 'hot' || (t.attention && !(m === 'warm' && this.warmSeen[k[0]]));
            if (show) out.push(row(k[1], k[2], t.tone));
        });
        const o = n(x.outside);
        if (m !== 'always' && o !== null && o <= ICE) out.push(row('Outside', o, 'cold'));
        return out;
    }
}

module.exports = { Temps, toneOf, MODES, COLD, COOL_WARM, OIL_HOT, COOL_HOT, ICE };

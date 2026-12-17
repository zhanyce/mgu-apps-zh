// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The driver's own warnings (T590, I472): a limit set in Settings on a value Datalog shows, above (temperatures, boost)
 * or below (the lowest tyre). Only a mark on the screen: nothing is sent to the car.
 *
 *   const w = new Warnings();
 *   w.feed(t, values, limits, old)   every tick; values { key: number }, limits { key: number, 0 or none: Off },
 *                                    old { key: true } for a value the car stopped sending (never a warning on it)
 *   w.active()                       [{ key, label, value, limit, below, muted }] the warnings on now
 *   w.mute(key)                      silent until the value is back inside the limit; then it arms again
 *
 * A warning comes on after the value stays past the limit for HOLD_MS (one stray reading never sets it off) and ends
 * once the value is back past the limit by the margin (MARGIN), so it does not flicker at the limit. A value that is
 * missing or old ends it too.
 *
 * Node 8. Only numbers, no car and no screen in here.
 */
const ROWS = [
    // key, the value it watches, label, below (true: warn under the limit), margin, the setting's stops
    { key: 'warnOil', value: 'oil', label: 'Engine oil', margin: 3, stops: [110, 115, 120, 125, 130, 135, 140, 145, 150], temp: true },
    { key: 'warnCoolant', value: 'coolant', label: 'Coolant', margin: 3, stops: [100, 105, 110, 115, 120, 125], temp: true },
    { key: 'warnGearbox', value: 'gearbox', label: 'Gearbox oil', margin: 3, stops: [100, 105, 110, 115, 120, 125, 130, 135, 140], temp: true },
    { key: 'warnCharge', value: 'charge', label: 'Charge air', margin: 3, stops: [40, 45, 50, 55, 60, 65, 70, 75, 80], temp: true },
    { key: 'warnBoost', value: 'boost', label: 'Boost', margin: 0.05, stops: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2, 2.4, 2.6, 2.8, 3], press: true },
    { key: 'warnTyre', value: 'tyreLow', label: 'Lowest tyre', below: true, margin: 0.05, stops: [1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6], press: true },
];
const HOLD_MS = 1000;
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

class Warnings {
    constructor() { this.s = {}; }
    feed(t, values, limits, old) {
        values = values || {}; limits = limits || {}; old = old || {};
        ROWS.forEach((r) => {
            const lim = num(limits[r.key]), v = num(values[r.value]), s = this.s[r.key] || (this.s[r.key] = { on: false, since: null, muted: false });
            if (!(lim > 0) || v === null || old[r.value]) { s.on = false; s.since = null; s.muted = false; s.v = v; return; }
            const past = r.below ? v < lim : v > lim, back = r.below ? v >= lim + r.margin : v <= lim - r.margin;
            s.v = v; s.lim = lim;
            if (s.on) { if (back) { s.on = false; s.since = null; s.muted = false; } return; }
            if (!past) { s.since = null; return; }
            if (s.since === null) s.since = t;
            if (t - s.since >= HOLD_MS) s.on = true;
        });
    }
    active() {
        return ROWS.filter((r) => this.s[r.key] && this.s[r.key].on).map((r) => {
            const s = this.s[r.key];
            return { key: r.key, value: r.value, label: r.label, v: s.v, limit: s.lim, below: !!r.below, muted: s.muted, temp: !!r.temp, press: !!r.press };
        });
    }
    mute(key) { if (this.s[key] && this.s[key].on) this.s[key].muted = true; }
}

/**
 * The fixed marks of the fuel and air tiles (T119, I106), only with the engine running (400 rpm and up), values in bar
 * and °C: the low side fuel pressure under 3 bar red, 3 to 4 amber; the rail under 20 bar red; the intake air 50 to
 * 65 °C amber, over 65 red, and the intake air over the outside air by 25 to 40 °C amber, over 40 red (the worse of
 * the two). 'red', 'amber' or null (no mark). v: { rpm, fuelLow, rail, intake, outside }.
 */
function tone(key, v) {
    v = v || {};
    if (!(num(v.rpm) >= 400)) return null;
    const x = num(v[key]);
    if (x === null) return null;
    if (key === 'fuelLow') return x < 3 ? 'red' : x < 4 ? 'amber' : null;
    if (key === 'rail') return x < 20 ? 'red' : null;
    if (key === 'intake') {
        const out = num(v.outside), rise = out === null ? null : x - out;
        if (x > 65 || rise > 40) return 'red';
        if (x >= 50 || rise >= 25) return 'amber';
    }
    return null;
}

/** The Settings rows, Off (0) then the stops; stored metric (°C, bar), named in the driver's units by the page. */
function settingRows() {
    return ROWS.map((r) => ({
        key: r.key, group: 'My warnings', label: 'Warn: ' + r.label.toLowerCase() + (r.below ? ' under' : ' over'), type: 'choice', default: 0,
        hint: 'A mark on the Now page and WARNING in the header when ' + r.label.toLowerCase() + (r.below ? ' falls under' : ' goes over') + ' this. Off: none',
        options: [[0, 'Off']].concat(r.stops.map((s) => [s, r.temp ? s + ' °C' : s.toFixed(r.press ? 1 : 0) + ' bar'])),
        measure: r.press ? 'press' : undefined, warnTemp: r.temp || undefined,
    }));
}

module.exports = { Warnings, ROWS, HOLD_MS, settingRows, tone };

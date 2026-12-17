// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Rules (T5, the Watchdog app folded into Health): up to 8 rules that watch the car in the background, while
 * navigation, music or any other screen is in front. A rule: a value Health already has from the car's own
 * broadcasts, above or below a threshold, held for 0, 2, 5 or 10 s. It fires once, then again only after the value
 * came back and the cooldown since its last firing passed. A firing is kept in Health (the Rules page, a NEW count);
 * apps have no popup over another screen. Nothing is asked of a control unit for it.
 *
 *   VALUES                    the values a rule can watch: { key, name, unit, steps, decimals, temp }
 *   DEFAULTS                  the 8 rules a new install starts with
 *   normalize(list)           a saved list made safe (8 rules, known values, a threshold on its value's steps)
 *   text(rule, U)             "Engine oil above 120 °C for 5 s" (U: lib/units of() for the temperatures and speed)
 *   edit(rules, i, what)      one tap of the Rules page: 'on', 'value', 'cmp', 'lower', 'higher', 'hold'
 *   new Engine()              .step(rules, values, now, cooldownMs) -> the rules that fired now; .state(i, rule, values,
 *                             now, cooldownMs) -> { state: 'off' | 'no value' | 'armed' | 'waiting' | 'firing' | 'cooldown' }
 *   addEvent(list, ev)        the newest first, at most EVENTS_MAX
 */

const range = (a, b, s) => { const out = []; for (let v = a; v <= b + 1e-9; v += s) out.push(Math.round(v * 100) / 100); return out; };
const VALUES = [
    { key: 'oil', name: 'Engine oil', unit: 'C', steps: range(40, 150, 5), decimals: 0, temp: true },
    { key: 'coolant', name: 'Coolant', unit: 'C', steps: range(40, 130, 5), decimals: 0, temp: true },
    { key: 'gearbox', name: 'Gearbox oil', unit: 'C', steps: range(40, 140, 5), decimals: 0, temp: true },
    { key: 'outside', name: 'Outside', unit: 'C', steps: range(-20, 45, 1), decimals: 0, temp: true },
    { key: 'speed', name: 'Speed', unit: 'km/h', steps: range(20, 250, 10), decimals: 0, speed: true },
    { key: 'rpm', name: 'Engine speed', unit: 'rpm', steps: range(1000, 7500, 250), decimals: 0 },
    { key: 'volts', name: '12 V battery', unit: 'V', steps: range(11, 15.5, 0.1), decimals: 1 },
    { key: 'soc12', name: '12 V charge', unit: '%', steps: range(10, 100, 5), decimals: 0 },
    { key: 'brake', name: 'Braking', unit: 'g', steps: range(0.2, 1.2, 0.05), decimals: 2 },
];
const HOLDS = [0, 2, 5, 10];
const N = 8;
const COOLDOWN_MS = 60000;
const EVENTS_MAX = 200;
const byKey = (k) => VALUES.find((v) => v.key === k) || VALUES[0];
const DEFAULTS = [
    { on: true, value: 'oil', cmp: 'above', thr: 120, hold: 5 },
    { on: true, value: 'coolant', cmp: 'above', thr: 110, hold: 5 },
    { on: true, value: 'volts', cmp: 'below', thr: 11.8, hold: 10 },
    { on: false, value: 'speed', cmp: 'above', thr: 130, hold: 2 },
    { on: true, value: 'gearbox', cmp: 'above', thr: 115, hold: 5 },
    { on: true, value: 'outside', cmp: 'below', thr: 3, hold: 0 },
    { on: false, value: 'brake', cmp: 'above', thr: 0.8, hold: 0 },
    { on: false, value: 'soc12', cmp: 'below', thr: 60, hold: 10 },
];

/** The step of `steps` nearest to v. */
function snap(steps, v) {
    let best = steps[0];
    steps.forEach((s) => { if (Math.abs(s - v) < Math.abs(best - v)) best = s; });
    return best;
}
function normalize(list) {
    const out = [];
    for (let i = 0; i < N; i++) {
        const r = (Array.isArray(list) && list[i] && typeof list[i] === 'object' && list[i]) || DEFAULTS[i], d = DEFAULTS[i];
        const val = VALUES.some((v) => v.key === r.value) ? r.value : d.value;
        out.push({
            on: typeof r.on === 'boolean' ? r.on : d.on,
            value: val,
            cmp: r.cmp === 'below' ? 'below' : 'above',
            thr: snap(byKey(val).steps, typeof r.thr === 'number' && isFinite(r.thr) ? r.thr : byKey(val).steps[0]),
            hold: HOLDS.indexOf(r.hold) >= 0 ? r.hold : 0,
        });
    }
    return out;
}

const isNum = (v) => typeof v === 'number' && isFinite(v);
/** A value in the driver's units: U from lib/units of(); null U keeps it metric. */
function shown(key, v, U) {
    const d = byKey(key);
    if (!isNum(v)) return '--';
    let x = v, unit = d.unit === 'C' ? '°C' : d.unit;
    if (U && d.temp) { x = U.temp(v); unit = U.tempU; }
    if (U && d.speed) { x = U.speed(v); unit = U.speedU; }
    return (d.decimals ? x.toFixed(d.decimals) : String(Math.round(x))) + ' ' + unit;
}
function text(r, U) {
    const v = byKey(r.value);
    return v.name + ' ' + r.cmp + ' ' + shown(r.value, r.thr, U) + (r.hold ? ' for ' + r.hold + ' s' : '');
}
/** One tap on the Rules page; returns the new list (the old one is not changed). */
function edit(rules, i, what) {
    const out = normalize(rules), r = out[i];
    if (!r) return out;
    const d = byKey(r.value), k = d.steps.indexOf(r.thr);
    if (what === 'on') r.on = !r.on;
    else if (what === 'cmp') r.cmp = r.cmp === 'above' ? 'below' : 'above';
    else if (what === 'lower') r.thr = d.steps[Math.max(0, k - 1)];
    else if (what === 'higher') r.thr = d.steps[Math.min(d.steps.length - 1, k + 1)];
    else if (what === 'hold') r.hold = HOLDS[(HOLDS.indexOf(r.hold) + 1) % HOLDS.length];
    else if (what === 'value') {
        const nv = VALUES[(VALUES.indexOf(d) + 1) % VALUES.length], dd = DEFAULTS.find((x) => x.value === nv.key);
        r.value = nv.key;
        r.thr = snap(nv.steps, dd ? dd.thr : nv.steps[Math.floor(nv.steps.length / 2)]);
        if (dd) r.cmp = dd.cmp;
    }
    return out;
}

class Engine {
    constructor() { this.s = []; for (let i = 0; i < N; i++) this.s.push({ since: 0, firing: false, last: 0, count: 0 }); }
    step(rules, values, now, cooldownMs) {
        const fired = [];
        rules.forEach((r, i) => {
            const s = this.s[i], v = values[r.value];
            if (!r.on || !isNum(v)) { s.since = 0; s.firing = false; return; }
            const past = r.cmp === 'above' ? v > r.thr : v < r.thr;
            if (!past) { s.since = 0; s.firing = false; return; }
            if (!s.since) s.since = now;
            if (s.firing || now - s.since < r.hold * 1000) return;
            if (s.last && now - s.last < cooldownMs) return;
            s.firing = true; s.last = now; s.count++;
            fired.push({ i: i, value: v, at: now });
        });
        return fired;
    }
    state(i, r, values, now, cooldownMs) {
        const s = this.s[i], v = values[r.value];
        if (!r.on) return { state: 'off' };
        if (!isNum(v)) return { state: 'no value' };
        if (s.firing) return { state: 'firing' };
        if (s.since) return s.last && now - s.last < cooldownMs ? { state: 'cooldown', left: (cooldownMs - (now - s.last)) / 1000 } : { state: 'waiting', held: (now - s.since) / 1000 };
        return { state: 'armed' };
    }
    /** Edited rule i: its timing starts over. */
    reset(i) { if (this.s[i]) this.s[i] = { since: 0, firing: false, last: 0, count: this.s[i].count }; }
}

/** A firing for the list: { at, i, value, key, text } (the text in metric: the page redraws it in the driver's units). */
function addEvent(list, rules, f) {
    const r = rules[f.i], out = (Array.isArray(list) ? list : []).slice();
    out.unshift({ at: f.at, i: f.i, value: f.value, key: r.value, cmp: r.cmp, thr: r.thr, hold: r.hold });
    return out.slice(0, EVENTS_MAX);
}

/** The demo's rules page: made up, shown only with Demo data on. */
function demo(now) {
    const rules = normalize(null);
    const ev = [[-2, 5, 2], [-6, 0, 122], [-19, 1, 112], [-31, 5, 1]].map((a) => ({ at: now + a[0] * 60000, i: a[1], value: a[2], key: rules[a[1]].value, cmp: rules[a[1]].cmp, thr: rules[a[1]].thr, hold: rules[a[1]].hold }));
    const values = { oil: 104, coolant: 92, gearbox: 81, outside: 2, speed: 88, rpm: 2100, volts: 14.3, soc12: 78, brake: 0 };
    return { rules: rules, events: ev, unseen: 1, values: values, states: rules.map((r, i) => ({ state: !r.on ? 'off' : i === 5 ? 'firing' : 'armed' })), demo: true };
}

module.exports = { VALUES, HOLDS, DEFAULTS, N, COOLDOWN_MS, EVENTS_MAX, byKey, snap, normalize, shown, text, edit, Engine, addEvent, demo };

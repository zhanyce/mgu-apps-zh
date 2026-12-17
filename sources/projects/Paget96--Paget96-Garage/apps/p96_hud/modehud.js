// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD's own layout per drive mode (T199, I139): Comfort, Eco Pro, Sport and Sport plus each as set (the default:
 * the same for every mode), Drive, Track, Minimal or hidden. The mode from the car (lib/drivemode.js, as the cluster
 * picture uses it). A new mode counts after SETTLE_MS, and the layout changes at most once in GAP_MS, so a quick turn of
 * the switch through the modes does not flicker the glass; a mode the car stops sending (at switch-off) keeps the last.
 *
 *   groupOf(raw)                   -> 'comfort' | 'eco' | 'sport' | 'sportplus' | null
 *   const m = new ModeHud();
 *   m.step(group, now)             -> the settled group, or null before the car said one
 *   layoutFor(group, settings)     -> null (as set) | 'drive' | 'track' | 'minimal' | 'hidden'
 *
 * The place per drive mode (setting Place per drive mode, off): each mode keeps its own size and position, set on the
 * Position tab while the car is in that mode; a mode never set takes the place as set. Kept in the app's data folder.
 *   const p = new ModePlace(file, fs);
 *   p.of(group, { hudSize, hudX, hudY }) -> that mode's place, or the one given
 *   p.set(group, { hudSize, hudX, hudY })
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const durable = (function () { try { return require('./kit/durable'); } catch (e) { return require('../../kit/runtime/durable'); } })();
const { modeClass } = (function () { try { return require('./garage_drivemode'); } catch (e) { return require('../../lib/drivemode'); } })();

const SETTLE_MS = 6000, GAP_MS = 20000;
const KEYS = { comfort: 'modeComfort', eco: 'modeEco', sport: 'modeSport', sportplus: 'modeSportPlus' };
const CHOICES = ['drive', 'track', 'minimal', 'hidden'];

function groupOf(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    // Sport plus: 2 in the usual signal (M Drive's Sport plus is written as 2 too, lib/drivemode.js), or its name
    if (Number(raw) === 2 || /SPORT_?PLUS/i.test(String(raw))) return 'sportplus';
    return modeClass(raw);
}

class ModeHud {
    constructor() { this.cur = null; this.cand = null; this.candAt = null; this.changedAt = null; }
    step(group, now) {
        if (group === null || group === undefined || group === this.cur) { if (group === this.cur) this.cand = null; return this.cur; }
        // the first mode the car says counts at once: the HUD starts as the driver set it for that mode
        if (this.cur === null) { this.cur = group; this.changedAt = now; return group; }
        if (this.cand !== group) { this.cand = group; this.candAt = now; }
        if (now - this.candAt >= SETTLE_MS && (this.changedAt === null || now - this.changedAt >= GAP_MS || now < this.changedAt)) {
            this.cur = group; this.changedAt = now; this.cand = null;
        }
        return this.cur;
    }
}

function layoutFor(group, settings) {
    const k = KEYS[group], v = k && settings ? settings[k] : null;
    return CHOICES.indexOf(v) >= 0 ? v : null;
}

const NAMES = { comfort: 'Comfort', eco: 'Eco Pro', sport: 'Sport', sportplus: 'Sport plus' };
const PLACE_KEYS = ['hudSize', 'hudX', 'hudY'];
const isNum = (x) => typeof x === 'number' && isFinite(x);

class ModePlace {
    constructor(file, fsx) {
        this.file = file; this.fs = fsx; this.m = {};
        try {
            const j = JSON.parse(fsx.readFileSync(file, 'utf8'));
            if (j && typeof j === 'object') Object.keys(KEYS).forEach((g) => { if (j[g] && typeof j[g] === 'object') this.m[g] = j[g]; });
        } catch (e) { /* none saved yet, or unreadable: the place as set */ }
    }
    of(group, base) {
        const b = base || {}, o = { hudSize: b.hudSize, hudX: b.hudX, hudY: b.hudY }, p = group ? this.m[group] : null;
        if (p) PLACE_KEYS.forEach((k) => { if (isNum(p[k])) o[k] = p[k]; });
        return o;
    }
    set(group, v) {
        if (!KEYS[group] || !v) return;
        const o = {};
        PLACE_KEYS.forEach((k) => { if (isNum(Number(v[k]))) o[k] = Number(v[k]); });
        this.m[group] = o;
        try { durable.writeWhole(this.file, JSON.stringify(this.m), { fs: this.fs }); } catch (e) { /* kept in memory for this run */ }
    }
}

module.exports = { ModeHud, ModePlace, groupOf, layoutFor, KEYS, NAMES, SETTLE_MS, GAP_MS };

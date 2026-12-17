// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The turn signal for the HUD's arrows (T213, I150; choices T440, I386), read only. The car's light service
 * (de.bmw.body.Light, instance 1) says which side flashes in StatusFunctionsIndicators and sends the same with a pulse at
 * the start of every lamp-on phase in StatusFunctionsIndicators2 (two other projects read them on a G06 and a G05; nobody
 * has read them on a car for us yet). So:
 *   - the side from a name in the value (LEFT, RIGHT, a hazard or BOTH, OFF), or the number 8 in a control field
 *     (hazards, as one project reads it); any other number is not guessed: logged only, until a drive shows its meaning
 *   - the flashes in step with the car: each StatusFunctionsIndicators2 starts an on phase, a CYCLE_MS timer between them
 *   - once pulses came, none for STALE_MS puts the arrows out (a lost event never leaves one lit)
 * Every new raw value is logged (at most MAX_LINES a run), so the numbers can be learned from one drive.
 *
 *   const ind = new Indicator(log);
 *   ind.feed('side' | 'pulse', value, now)
 *   ind.view(now)   -> null (off) | { side: 'left' | 'right' | 'both', lit }
 *   sideOf(value)   -> 'left' | 'right' | 'both' | 'none' | null (not understood)
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const CYCLE_MS = 640, DUTY = 0.5, STALE_MS = 1500, MAX_LINES = 200, MAX_CHARS = 300;

/** Every [key, value] of a value, nested up to a few levels. */
function leaves(v, key, out, depth) {
    if (v === null || v === undefined || depth > 4) return out;
    if (typeof v !== 'object') { out.push([key, v]); return out; }
    Object.keys(v).forEach((k) => leaves(v[k], k, out, depth + 1));
    return out;
}

function sideOf(v) {
    let left = false, right = false, both = false, none = false;
    leaves(v, '', [], 0).forEach((kv) => {
        const k = String(kv[0]), x = kv[1];
        if (typeof x === 'string') {
            const s = x.toUpperCase();
            if (/HAZARD|WARNBLINK|BOTH|BEIDE|EMERGENCY/.test(s)) both = true;
            else if (/LEFT|LINKS/.test(s)) left = true;
            else if (/RIGHT|RECHTS/.test(s)) right = true;
            else if (/^(OFF|AUS|NONE|INACTIVE|NICHT_AKTIV|IDLE)$/.test(s)) none = true;
        } else if (typeof x === 'number' && /control/i.test(k)) {
            if (x === 8) both = true; else if (x === 0) none = true;
        }
    });
    if (both || (left && right)) return 'both';
    if (left) return 'left';
    if (right) return 'right';
    return none ? 'none' : null;
}

class Indicator {
    constructor(log) { this.log = log; this.side = 'none'; this.anchor = null; this.pulses = false; this.last = null; this.said = {}; this.lines = 0; }
    feed(src, v, now) {
        this._log(src, v);
        this.last = now;
        const s = sideOf(v);
        if (s !== null) {
            if (s !== 'none' && this.side === 'none') this.anchor = now;      // a new signal starts lit
            this.side = s;
            if (s === 'none') this.anchor = null;
        }
        if (src === 'pulse' && this.side !== 'none') { this.pulses = true; this.anchor = now; }
    }
    view(now) {
        if (this.side === 'none' || this.anchor === null) return null;
        if (this.pulses && (now - this.last > STALE_MS || now < this.last)) return null;
        const ph = ((now - this.anchor) % CYCLE_MS + CYCLE_MS) % CYCLE_MS;
        return { side: this.side, lit: ph < CYCLE_MS * DUTY };
    }
    _log(src, v) {
        let text;
        try { text = JSON.stringify(v); } catch (e) { return; }
        // the pulse's own byte changes every flash: its value logged once per side reading, not per flash
        const key = src + ':' + text;
        if (text === undefined || this.said[key] || this.lines >= MAX_LINES || !this.log) return;
        this.said[key] = true; this.lines++;
        this.log.info('turn signal: ' + src + ' ' + (text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '...' : text) + ' -> ' + (sideOf(v) || 'not understood'));
    }
}

// the arrows' colours (I386) and the other arrow's look while one flashes
const COLORS = { green: [60, 230, 110], white: [242, 248, 255], yellow: [255, 220, 80], orange: [255, 150, 50], blue: [134, 227, 244] };
const OTHER = { gray: [70, 70, 70], white: [110, 112, 115], off: null };
const PREVIEW_MS = 15000, PREVIEW_KMH = 5;

/**
 * What hud-draw.js draws (its f.arrows), or null. v: view(); s: the settings { turnArrows, arrowColor, arrowOther, arrowY,
 * arrowGap, arrowSize, arrowBright }; preview: both lit to place them (after a change, standing). A real signal wins.
 */
function arrowsOf(v, s, preview) {
    if (!s || s.turnArrows === false) return null;
    const look = { color: COLORS[s.arrowColor] || COLORS.green, dim: s.arrowOther in OTHER ? OTHER[s.arrowOther] : OTHER.gray,
        bright: (Number(s.arrowBright) || 70) / 100, dy: Number(s.arrowY) || 0, gap: Number(s.arrowGap) || 0, size: Number(s.arrowSize) || 100 };
    if (v) {
        const on = (side) => (v.side === side || v.side === 'both' ? (v.lit ? 'lit' : 'dim') : 'dim');
        return Object.assign(look, { left: on('left'), right: on('right') });
    }
    return preview ? Object.assign(look, { left: 'lit', right: 'lit' }) : null;
}

module.exports = { Indicator, sideOf, arrowsOf, COLORS, OTHER, CYCLE_MS, DUTY, STALE_MS, PREVIEW_MS, PREVIEW_KMH };

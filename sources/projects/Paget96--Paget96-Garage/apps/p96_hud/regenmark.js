// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * regenmark.js - the diesel filter's regeneration on BMW's own instrument cluster (T400, I355): a card at the lower left
 * of the cluster's middle (the map slot), over the phone's or BMW's map, from the state Exhaust shares (its
 * regenshare.js, T755). This app never asks the car about the filter; it only shows what Exhaust read.
 *
 *   running   "Filter cleaning", the minutes left (or how long it runs) and a bar of its progress
 *   asked     "Filter cleaning due", a steady drive helps (the engine unit wants one, none runs yet)
 *   off       only when Exhaust's estimate of the next one is NEAR_KM or less: "next in about N km", an estimate
 *
 * Exhaust's note: p96-regen-p96_exhaust.json in /tmp { v: 1, t, app, state, start, mins, soot, progress, minsLeft,
 * untilKm }; written only while Exhaust reads the filter on a DPF, never from its demo, removed when unknown. A note
 * older than FRESH_MS (or from the future) is nothing, so the card goes when Exhaust stops.
 *
 * When it shows (wanted()): the setting is on, our own cluster picture is not up, and the note says something to show.
 * The HUD always wins, as for the cold mark (coldmark.js Mark, F214).
 *
 * Its place: the map slot's lower left, left of the turn card (from x 744), above BMW's Check Control window (from
 * y 570) and the lamps. Text 24 px and lines 3 px at least (D71).
 *
 *   const r = new RegenMark(log);
 *   r.show(on, view(note, units), now)
 *   take({ tmp, fs, now }) -> the fresh note or null
 *   wanted({ setting, panel, held, note }) -> true | false
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const { Mark } = require('./coldmark');

const FRESH_MS = 15000, SKEW_MS = 2000, V = 1, APP = 'p96_exhaust', NAME = 'p96-regen-' + APP + '.json';
const STATES = ['running', 'asked', 'off'];
const NEAR_KM = 150;                     // as Exhaust's own "a regeneration is near" (model.js NEAR_KM)
const CARD = { x: 424, y: 440, w: 304, h: 120 };
const GROUND = [16, 22, 30, 255];        // a dark grey: pure black lights the cluster's backlight (turnmark.js)
const ORANGE = [255, 154, 60, 255], AMBER = [255, 200, 90, 255], TEAL = [134, 227, 244, 255];
const TEXT = [242, 248, 255, 255], FAINT = [52, 64, 82, 255];
const lit = (o) => Object.assign({ literal: true }, o || {});
const isNum = (n) => typeof n === 'number' && isFinite(n);

// /tmp in the car; on a Windows PC the user's temp folder (as Exhaust's regenshare.js writes it)
const tmpDir = () => {
    if (process.env.P96_TMP) return process.env.P96_TMP;
    if (process.platform !== 'win32') return '/tmp';
    return require('path').join(require('os').tmpdir(), 'p96-garage');
};

/** Exhaust's note when it is fresh and whole, else null. o: tmp, fs, now (for tests). */
function take(o) {
    o = o || {};
    const fs = o.fs || require('fs'), now = (o.now || Date.now)();
    try {
        const j = JSON.parse(fs.readFileSync(require('path').join(o.tmp || tmpDir(), NAME), 'utf8'));
        if (!j || j.v !== V || j.app !== APP || STATES.indexOf(j.state) < 0 || !isNum(j.t)) return null;
        if (j.t - now > SKEW_MS || now - j.t > FRESH_MS) return null;
        return j;
    } catch (e) { return null; }
}

/** What the card shows from a note, in the driver's units (lib/units.js), or null when there is nothing to show. */
function view(n, u) {
    if (!n) return null;
    if (n.state === 'running') {
        return { state: 'running', minsLeft: isNum(n.minsLeft) ? Math.max(0, Math.round(n.minsLeft)) : null,
            mins: isNum(n.mins) ? Math.max(0, Math.round(n.mins)) : null,
            progress: isNum(n.progress) ? Math.round(Math.max(0, Math.min(1, n.progress)) * 20) / 20 : null };
    }
    if (n.state === 'asked') return { state: 'asked' };
    if (n.state === 'off' && isNum(n.untilKm) && n.untilKm >= 0 && n.untilKm <= NEAR_KM) {
        const d = u && u.dist ? u.dist(n.untilKm) : n.untilKm;
        return { state: 'near', dist: Math.max(10, Math.round(d / 10) * 10), unit: u && u.distU ? u.distU : 'km' };
    }
    return null;
}

function wanted(s) {
    return !!s && s.setting === true && !s.panel && !s.held && !!s.view;
}

/** The card: an accent bar at the left, the title, one line under it, and the progress while it runs. */
function draw(cv, v) {
    cv.clear(GROUND);
    v = v || {};
    const c = v.state === 'running' ? ORANGE : v.state === 'asked' ? AMBER : TEAL;
    cv.fillRect(0, 0, 6, CARD.h, c);
    const title = v.state === 'asked' ? 'Filter cleaning due' : 'Filter cleaning';
    cv.text(title, 22, 44, 28, c, lit({ font: 'bold' }));
    let sub;
    if (v.state === 'running') sub = v.minsLeft != null ? 'about ' + v.minsLeft + ' min left' : v.mins != null ? 'running ' + v.mins + ' min' : 'keep driving';
    else if (v.state === 'asked') sub = 'a steady drive helps';
    else sub = 'next in about ' + (v.dist == null ? '--' : v.dist) + ' ' + (v.unit || 'km');
    cv.text(sub, 22, 82, 24, TEXT, lit());
    if (v.state === 'running' && v.progress != null) {
        const w = CARD.w - 44;
        cv.fillRect(22, 98, w, 8, FAINT);
        if (v.progress > 0) cv.fillRect(22, 98, Math.max(3, Math.round(w * v.progress)), 8, c);
    }
    return cv;
}

class RegenMark extends Mark {
    constructor(log) {
        super(log, { name: 'filter cleaning on the cluster', client: 'p96_hud_regen', box: CARD, paint: draw,
            key: (v) => JSON.stringify(v ? [v.state, v.minsLeft, v.mins, v.progress, v.dist, v.unit] : null) });
    }
}

module.exports = { RegenMark, take, view, wanted, draw, CARD, NEAR_KM, FRESH_MS, NAME };

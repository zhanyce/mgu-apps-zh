// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * regenshare.js - the diesel filter's regeneration state, shared with our other apps (T755, T400, I355), as
 * lib/battshare.js shares a battery reading: Exhaust reads the filter, the HUD and the cluster only show what it read.
 * Read only: this file never asks the car anything.
 *
 * One file, written whole (beside, then renamed), readable by the other apps (0644):
 *   p96-regen-p96_exhaust.json  { v: 1, t: ms, app: 'p96_exhaust', state, start, mins, soot, progress, minsLeft, untilKm }
 * state: 'running' (a regeneration under way, as Exhaust's own page shows it), 'asked' (the engine unit wants one, none
 * runs yet) or 'off' (none runs and none is asked). t: when the values in it were read; a reader takes nothing older
 * than FRESH_MS. The file is written only while the filter is read, on a diesel filter (a DPF), never from the demo; it
 * is removed when the state is unknown, so nothing is shown from an old reading. start: when the running one began
 * (ms), mins how long it runs; soot g now; progress 0..1 and minsLeft down to the soot it ends near; untilKm the
 * estimate of km to the next one (Exhaust's own, an estimate). Each is null when not known.
 *
 *   const share = new RegenShare();
 *   share.put({ state: 'running', start, mins, soot, progress, minsLeft, untilKm });   after each read of the filter
 *   share.clear();                                                                  not known now
 *   RegenShare.take()                                                               another app: the fresh note or null
 *
 * Node 8. Every call is guarded: a folder that cannot be written only means nothing is shared.
 */
const FRESH_MS = 15000, SKEW_MS = 2000, MIN_GAP_MS = 2000, V = 1, APP = 'p96_exhaust', NAME = 'p96-regen-' + APP + '.json';
const STATES = ['running', 'asked', 'off'];
const NUMS = ['start', 'mins', 'soot', 'progress', 'minsLeft', 'untilKm'];

// /tmp in the car; on a Windows PC the user's temp folder, never a folder at the root of the drive (as lib/battshare.js)
let winTmp = null;
const tmpDir = () => {
    if (process.env.P96_TMP) return process.env.P96_TMP;
    if (process.platform !== 'win32') return '/tmp';
    if (!winTmp) { winTmp = require('path').join(require('os').tmpdir(), 'p96-garage'); try { require('fs').mkdirSync(winTmp); } catch (e) { /* there already */ } }
    return winTmp;
};
const isNum = (n) => typeof n === 'number' && isFinite(n);
const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };

/** The note for state s and values o, or null when s is not one of the three. */
function note(s, o, t) {
    if (STATES.indexOf(s) < 0 || !isNum(t)) return null;
    o = o || {};
    const n = { v: V, t: t, app: APP, state: s };
    NUMS.forEach((k) => { n[k] = isNum(o[k]) ? o[k] : null; });
    if (s !== 'running') { n.start = null; n.mins = null; n.progress = null; n.minsLeft = null; }
    if (n.soot != null) n.soot = round(n.soot, 1);
    if (n.progress != null) n.progress = round(Math.max(0, Math.min(1, n.progress)), 2);
    if (n.minsLeft != null) n.minsLeft = Math.max(0, Math.round(n.minsLeft));
    if (n.mins != null) n.mins = Math.max(0, Math.round(n.mins));
    if (n.untilKm != null) n.untilKm = Math.max(0, Math.round(n.untilKm / 10) * 10);
    return n;
}

/**
 * The state from what Exhaust knows now: 'running' while its Regen has one under way, 'asked' while the engine unit's
 * fresh regeneration state asks for one (model.js regenAsked), 'off' on a fresh state of 0 or a fresh filter reading
 * with none under way, null when none of these was read (nothing is shared then).
 */
function stateOf(o) {
    if (!o || !o.dpf) return null;
    if (o.running) return 'running';
    if (isNum(o.regenState)) return o.regenState > 0 ? 'asked' : 'off';
    if (isNum(o.pfTemp) || isNum(o.soot)) return 'off';
    return null;
}

class RegenShare {
    /** o: tmp (folder), fs, now (for tests) */
    constructor(o) {
        o = o || {};
        this.fs = o.fs || require('fs');
        this.dir = o.tmp || tmpDir();
        this.now = o.now || Date.now;
        this.file = require('path').join(this.dir, NAME);
        this.lastAt = 0;
        this.last = null;
        this.written = false;
    }
    /** Writes the state and its values, at most once in MIN_GAP_MS unless the state changed. True when written. */
    put(state, o) {
        const t = this.now(), n = note(state, o, t);
        if (!n) return this.clear();
        if (this.written && this.last === n.state && t - this.lastAt < MIN_GAP_MS && t >= this.lastAt) return false;
        const tmp = this.file + '.' + process.pid + '.tmp';
        try {
            this.fs.writeFileSync(tmp, JSON.stringify(n), { mode: 0o644 });
            try { this.fs.chmodSync(tmp, 0o644); } catch (e) { /* the umask's mode stays */ }
            this.fs.renameSync(tmp, this.file);
            this.written = true; this.last = n.state; this.lastAt = t;
            return true;
        } catch (e) {
            try { this.fs.unlinkSync(tmp); } catch (e2) { /* not there */ }
            return false;
        }
    }
    /** Nothing known now: the note goes, so no app shows an old state. */
    clear() {
        if (!this.written) return false;
        this.written = false; this.last = null;
        try { this.fs.unlinkSync(this.file); } catch (e) { /* gone already */ }
        return true;
    }
}

/** For the other apps: the note when it is fresh and whole, else null. o: tmp, fs, now (for tests). */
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

module.exports = { RegenShare, take, stateOf, note, FRESH_MS, MIN_GAP_MS, NAME };

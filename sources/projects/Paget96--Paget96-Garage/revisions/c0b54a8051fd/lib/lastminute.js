// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * lastminute.js - what the app did in the last minute, kept in memory only, and written to the app's log when
 * something breaks (T587, I468): a lost display, a refused renderer, a stalled frame. Send a report already carries the
 * log's warnings, so the lines reach a report without a file of their own.
 *
 *   const LM = require('./garage_lastminute');      // in a package; lib/lastminute in the repo
 *   const lm = LM.create({ log: ctx.log });
 *   lm.note('renderer: hello sent');                // the app's own states only, never a value read from the car
 *   lm.dump('renderer refused');                    // the newest lines into the log as warnings, once per minute per reason
 *
 * Only the app's own states belong here (a page opened, a renderer answer, a frame time): no reading of the car, no
 * position (T261). As a guard, a VIN is masked and a number with four or more decimals (a coordinate) is cut out.
 * Nothing is written to the disk by this module; a head unit restart forgets it.
 */

const KEEP_MS = 60000, MAX = 200, DUMP_MAX = 20, TEXT_MAX = 120;
const VIN_RE = /\b[A-HJ-NPR-Z0-9]{17}\b/g;
const COORD_RE = /-?\d{1,3}\.\d{4,}/g;

/** One state as it may be kept: no control characters, a VIN and a coordinate masked, cut to TEXT_MAX. */
function clean(s) {
    let t = String(s == null ? '' : s).replace(/[\x00-\x1f\x7f]/g, ' ').replace(VIN_RE, '<VIN>').replace(COORD_RE, '<#>').replace(/\s+/g, ' ').trim();
    if (t.length > TEXT_MAX) t = t.slice(0, TEXT_MAX - 3) + '...';
    return t;
}

/**
 * o: { log ({ warn }), now (ms clock, Date.now), keepMs, max, dumpMax }. Returns { note(text), dump(reason), lines() }.
 */
function create(o) {
    o = o || {};
    const now = o.now || Date.now, keep = o.keepMs || KEEP_MS, max = o.max || MAX, dumpMax = o.dumpMax || DUMP_MAX;
    const ring = [], told = {};
    const log = o.log || { warn() {} };
    const trim = (t) => { while (ring.length && (t - ring[0].t > keep || ring.length > max)) ring.shift(); };

    /** Keeps one state; the same text again right after is counted, not kept twice. */
    function note(text) {
        const t = now(), s = clean(text);
        if (!s) return;
        const last = ring[ring.length - 1];
        if (last && last.s === s) { last.n++; last.t = t; } else ring.push({ t: t, s: s, n: 1 });
        trim(t);
    }
    /** The kept states, oldest first, as 'seconds before: text (xN)'. */
    function lines() {
        const t = now();
        trim(t);
        return ring.slice(-dumpMax).map((e) => '-' + Math.max(0, Math.round((t - e.t) / 1000)) + ' s ' + e.s + (e.n > 1 ? ' (x' + e.n + ')' : ''));
    }
    /**
     * Writes the last minute into the log as warnings under one heading, at most once a minute for the same reason (a
     * renderer that refuses every second does not fill the log). Returns the lines written, or [] when held back.
     */
    function dump(reason) {
        const t = now(), r = clean(reason) || 'something broke';
        if (told[r] && t - told[r] < keep) return [];
        told[r] = t;
        const out = lines();
        try {
            log.warn('last minute before "' + r + '": ' + (out.length ? out.length + ' states' : 'nothing kept'));
            out.forEach((l) => log.warn('  ' + l));
        } catch (e) { /* no log: nothing to do */ }
        return out;
    }
    return { note: note, dump: dump, lines: lines };
}

module.exports = { create, clean, KEEP_MS };

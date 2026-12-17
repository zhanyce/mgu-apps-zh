// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * driver.js - which BMW driver profile is in the car, for the settings marked "perDriver": true (T175).
 *
 * Read from SessionManager.currentUserAccountReference (named by an upstream app that reads it on its car; not yet
 * seen on ours): asked every 5 s and taken as it comes. A new profile counts only once two readings in a row agree,
 * so one stray value switches nothing; a reading with no profile changes nothing. Started by mgu.js only when the
 * app has a per driver setting and lists the interface in its app.json "signals"; without it every setting is
 * shared, as before. Each new profile is logged once by a short mark, never its name. The 5 s re-reads pause while the
 * app is hidden (signals.js hiddenPoll false, T714).
 *
 *   follow(signals, settings, log) -> the watch (its shutdown() stops it), or null when nothing to follow
 *   refOf(value) -> a profile mark (string) or null
 */
const IFACE = 'de.bmw.infotainment.personalization.SessionManager';
const FIELD = 'currentUserAccountReference';
const POLL_MS = 5000;

/** The profile in a reading: a number or text as it is, a struct by its fields in order; empty, 0 or -1 is none. */
function refOf(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) && v > 0 ? String(v) : null;
    if (typeof v === 'string') return v.trim() ? v.trim() : null;
    if (typeof v === 'object') {
        const keys = Object.keys(v).sort();
        if (!keys.length) return null;
        const parts = keys.map((k) => refOf(v[k]));
        return parts.some((x) => x !== null) ? parts.map((x) => (x === null ? '' : x)).join('|') : null;
    }
    return null;
}

/** A short mark for the log: the profile itself may be a name. */
function mark(ref) {
    let h = 0;
    for (let i = 0; i < ref.length; i++) h = (h * 31 + ref.charCodeAt(i)) >>> 0;
    return 'p' + (h % 100000);
}

function follow(signals, settings, log, opts) {
    const per = (settings && settings.schema || []).some((s) => s.perDriver);
    const listed = !!(opts && opts.listed);
    if (!per || !listed || !signals || typeof signals.watch !== 'function') return null;
    let last = null;
    const seen = [];
    const take = (v) => {
        const ref = refOf(v);
        if (ref === null) { last = null; return; }
        if (ref !== last) { last = ref; return; }       // the first of two readings
        if (ref === settings.driver) return;
        if (log && seen.indexOf(ref) < 0 && seen.length < 8) { seen.push(ref); log.info('driver profile ' + mark(ref)); }
        settings.setDriver(ref);
    };
    const h = {};
    h[FIELD] = take;
    // its re-reads pause while the app is hidden (T714, I364): the profile changes as the driver gets in, the car's own
    // notifications still come, and one read when the app is shown again picks up a change (opts.hiddenPoll true keeps them)
    const w = { pollMs: (opts && opts.pollMs) || POLL_MS, hiddenPoll: !!(opts && opts.hiddenPoll) };
    return Promise.resolve().then(() => signals.watch(IFACE, '1', h, log, w))
        .then((w) => { if (w && w.error && log) log.info('driver profile: ' + w.error + ' (every setting shared)'); return w; })
        .catch((e) => { if (log) log.info('driver profile: ' + e + ' (every setting shared)'); return null; });
}

module.exports = { follow, refOf, IFACE, FIELD, POLL_MS };

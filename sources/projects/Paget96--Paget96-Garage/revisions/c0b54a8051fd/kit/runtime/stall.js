// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * stall.js - the stutter meter of a car app (T744, I391).
 *
 * A timer every 100 ms. When it fires 400 ms or more late the app stood that long (its own work, a garbage collection,
 * the head unit busy): one "stall:" line in the app's log says how long, the longest garbage collection seen in that
 * time (where this Node reports them) and the memory, at most one line per 5 s; the stalls held back in between are
 * counted on the next line. Nothing is drawn and nothing is sent: it only tells a report where a stutter came from.
 *
 *   const stall = require('./stall').start({ proc: process, note: (lvl, msg) => fileLog(lvl, msg) });
 *   stall.stop()                on the way out
 *
 * Never throws.
 */
const EVERY_MS = 100;           // the timer
const LATE_MS = 400;            // this late is a stall
const QUIET_MS = 5000;          // at most one line this often

const mb = (n) => (typeof n === 'number' ? Math.round(n / 1048576 * 10) / 10 : null);

/** The log line for one stall of ms, gcMs the longest collection in it (null: not known), held: stalls not logged before. */
function line(ms, gcMs, mem, held) {
    return 'stall: the app stood ' + Math.round(ms) + ' ms' +
        (gcMs === null || gcMs === undefined ? '' : ', longest garbage collection ' + Math.round(gcMs) + ' ms') +
        (mem ? ', rss ' + mb(mem.rss) + ' MB, heap ' + mb(mem.heapUsed) + ' MB' : '') +
        (held ? ' (' + held + ' more since the last line)' : '');
}

/* The longest garbage collection since the last ask, from perf_hooks where this Node has its gc entries; null without. */
function gcWatch(hooks) {
    let longest = 0, obs = null;
    try {
        const ph = hooks === undefined ? require('perf_hooks') : hooks;
        if (ph && typeof ph.PerformanceObserver === 'function') {
            obs = new ph.PerformanceObserver((list) => {
                try { list.getEntries().forEach((e) => { if (e.duration > longest) longest = e.duration; }); } catch (e) { /* none */ }
            });
            obs.observe({ entryTypes: ['gc'] });
        }
    } catch (e) { obs = null; }
    return {
        take() { if (!obs) return null; const v = longest; longest = 0; return v; },
        stop() { try { if (obs) obs.disconnect(); } catch (e) { /* gone */ } },
    };
}

/**
 * o.proc: process (memoryUsage); o.note(level, msg); o.hooks: perf_hooks or null (tests); o.now, o.setInterval,
 * o.clearInterval: for tests; o.everyMs, o.lateMs, o.quietMs.
 */
function start(o) {
    const note = (lvl, msg) => { try { o.note(lvl, msg); } catch (e) { /* best effort */ } };
    const now = o.now || Date.now;
    const every = o.everyMs || EVERY_MS, late = o.lateMs || LATE_MS, quiet = o.quietMs || QUIET_MS;
    const si = o.setInterval || setInterval, ci = o.clearInterval || clearInterval;
    const gc = gcWatch(o.hooks);
    let last = now(), lastLine = -Infinity, held = 0, count = 0, worst = 0;
    const tick = () => {
        try {
            const t = now(), stood = t - last - every;
            last = t;
            const g = gc.take();
            if (stood < late) return;
            count++; if (stood > worst) worst = stood;
            if (t - lastLine < quiet) { held++; return; }
            let mem = null;
            try { mem = o.proc && o.proc.memoryUsage ? o.proc.memoryUsage() : null; } catch (e) { mem = null; }
            note('WARN', line(stood, g, mem, held));
            lastLine = t; held = 0;
        } catch (e) { /* never from a timer */ }
    };
    const timer = si(tick, every);
    if (timer && timer.unref) timer.unref();          // never keeps the app alive
    return {
        tick,
        /** stalls seen and the longest, for a report */
        stats: () => ({ count, worstMs: Math.round(worst) }),
        stop() { ci(timer); gc.stop(); },
    };
}

module.exports = { start, line, gcWatch, EVERY_MS, LATE_MS, QUIET_MS };

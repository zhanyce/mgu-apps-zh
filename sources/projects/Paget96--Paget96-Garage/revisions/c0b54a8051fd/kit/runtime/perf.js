// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * perf.js - speed work on a running car app (T434, I378).
 *
 * Once a minute one "perf:" line in the app's log: the share of one CPU core the app used in that minute, its memory
 * (rss, the JavaScript heap, memory outside JavaScript such as buffers). The frame rate has its own line (display.js).
 *
 * A CPU profile only when asked: `kill -USR2 <pid>` records 60 s into <data>/perf-<time>.cpuprofile (open it in Chrome's
 * DevTools) and writes a memory report beside it (perf-<time>.json). The last three of each are kept. Nothing runs
 * until a signal asks for it; a second signal while one records is ignored. No forced garbage collection (it stalled up
 * to 0.15 s).
 *
 *   const perf = require('./perf').start({ proc: process, dataDir, note: (lvl, msg) => fileLog(lvl, msg) });
 *   perf.stop()                 on the way out
 *
 * Never throws: a Node without the inspector or a data folder that cannot be written gives one log line, no profile.
 */
const fs = require('fs');
const path = require('path');

const EVERY_MS = 60 * 1000;             // one perf line a minute
const PROFILE_MS = 60 * 1000;           // a profile records this long
const KEEP = 3;                         // profiles and memory reports kept

const mb = (n) => (typeof n === 'number' ? Math.round(n / 1048576 * 10) / 10 : null);

/** One memory snapshot as plain numbers (MB). */
function memory(proc) {
    const m = proc.memoryUsage();
    const out = { rss: mb(m.rss), heapUsed: mb(m.heapUsed), heapTotal: mb(m.heapTotal), external: mb(m.external) };
    if (typeof m.arrayBuffers === 'number') out.arrayBuffers = mb(m.arrayBuffers);      // (not on Node 8)
    return out;
}

/** The perf line for a minute: cpu (process.cpuUsage() difference, microseconds) over ms of wall time. */
function line(cpu, ms, mem) {
    const share = ms > 0 ? Math.round((cpu.user + cpu.system) / 1000 / ms * 1000) / 10 : 0;
    return 'perf: cpu ' + share + '% (user ' + Math.round(cpu.user / 1000) + ' ms, system ' + Math.round(cpu.system / 1000) + ' ms in ' +
        Math.round(ms / 1000) + ' s), rss ' + mem.rss + ' MB, heap ' + mem.heapUsed + '/' + mem.heapTotal + ' MB, outside JS ' + mem.external + ' MB' +
        (mem.arrayBuffers !== undefined ? ' (buffers ' + mem.arrayBuffers + ' MB)' : '');
}

/** Keep only the newest KEEP files of dir named prefix*suffix (the names carry the time, so they sort by it). */
function prune(dir, prefix, suffix, keep) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => n.indexOf(prefix) === 0 && n.slice(-suffix.length) === suffix).sort(); } catch (e) { return; }
    names.slice(0, Math.max(0, names.length - keep)).forEach((n) => { try { fs.unlinkSync(path.join(dir, n)); } catch (e) { /* gone */ } });
}

/** A time stamp for a file name that sorts by time: 20261216-231500. */
function stamp(t) {
    const d = new Date(t), p = (n) => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

/**
 * o.proc: process (or a stand in with on, removeListener, cpuUsage, memoryUsage, uptime); o.dataDir; o.note(level, msg);
 * o.inspector: the inspector module (default require('inspector')); o.now, o.setInterval, o.setTimeout,
 * o.clearInterval, o.clearTimeout: for tests; o.everyMs, o.profileMs.
 */
function start(o) {
    const proc = o.proc, note = (lvl, msg) => { try { o.note(lvl, msg); } catch (e) { /* best effort */ } };
    const now = o.now || Date.now;
    const every = o.everyMs || EVERY_MS, profileMs = o.profileMs || PROFILE_MS;
    const si = o.setInterval || setInterval, ci = o.clearInterval || clearInterval;
    const st = o.setTimeout || setTimeout, ct = o.clearTimeout || clearTimeout;
    let lastCpu = null, lastT = now(), recording = null;

    try { lastCpu = proc.cpuUsage(); } catch (e) { lastCpu = null; }
    const tick = () => {
        try {
            const t = now();
            const cpu = lastCpu ? proc.cpuUsage(lastCpu) : { user: 0, system: 0 };
            lastCpu = proc.cpuUsage();
            note('INFO', line(cpu, t - lastT, memory(proc)));
            lastT = t;
        } catch (e) { note('WARN', 'perf: no numbers (' + (e && e.message || e) + ')'); }
    };
    const timer = si(tick, every);
    if (timer && timer.unref) timer.unref();          // never keeps the app alive

    const onSignal = () => {
        if (recording) { note('INFO', 'perf: a profile is already recording'); return; }
        let insp = o.inspector;
        if (insp === undefined) { try { insp = require('inspector'); } catch (e) { insp = null; } }
        if (!insp || typeof insp.Session !== 'function') { note('WARN', 'perf: no CPU profile on this Node (no inspector)'); return; }
        const base = 'perf-' + stamp(now());
        let session;
        try { session = new insp.Session(); session.connect(); } catch (e) { note('WARN', 'perf: no CPU profile (' + (e && e.message || e) + ')'); return; }
        const done = (why) => {
            try { session.disconnect(); } catch (e) { /* gone */ }
            recording = null;
            if (why) note('WARN', 'perf: no CPU profile (' + why + ')');
        };
        recording = { base };
        session.post('Profiler.enable', (e1) => {
            if (e1) return done(e1.message || String(e1));
            session.post('Profiler.start', (e2) => {
                if (e2) return done(e2.message || String(e2));
                const memBefore = memory(proc);
                note('INFO', 'perf: recording a CPU profile for ' + Math.round(profileMs / 1000) + ' s (' + base + ')');
                const t = st(() => {
                    session.post('Profiler.stop', (e3, res) => {
                        if (e3 || !res || !res.profile) return done(e3 ? (e3.message || String(e3)) : 'empty');
                        try {
                            fs.writeFileSync(path.join(o.dataDir, base + '.cpuprofile'), JSON.stringify(res.profile));
                            fs.writeFileSync(path.join(o.dataDir, base + '.json'), JSON.stringify({
                                seconds: Math.round(profileMs / 1000), uptime: Math.round(proc.uptime()), before: memBefore, after: memory(proc),
                            }, null, 1));
                            prune(o.dataDir, 'perf-', '.cpuprofile', KEEP);
                            prune(o.dataDir, 'perf-', '.json', KEEP);
                            note('INFO', 'perf: CPU profile written (' + base + '.cpuprofile, ' + base + '.json)');
                            done(null);
                        } catch (e) { done(e && e.message || String(e)); }
                    });
                }, profileMs);
                recording.timer = t;
            });
        });
    };
    try { proc.on('SIGUSR2', onSignal); } catch (e) { /* a platform without this signal */ }

    return {
        tick, onSignal,
        recording: () => !!recording,
        stop() {
            ci(timer);
            if (recording && recording.timer) ct(recording.timer);
            try { proc.removeListener('SIGUSR2', onSignal); } catch (e) { /* not there */ }
        },
    };
}

module.exports = { start, line, memory, prune, stamp, EVERY_MS, PROFILE_MS, KEEP };

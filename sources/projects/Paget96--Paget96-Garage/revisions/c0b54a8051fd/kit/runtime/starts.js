// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * starts.js - a record of the app's starts and stops (I339, I364), shown on the kit's "Starts and stops" page.
 *
 * Two copies of one list, the last 30 runs: one in RAM (/dev/shm/mgu-starts/<id>.json, cleared only by a head unit
 * start) and one in the app's data folder (starts.json, flushed to the disk). The RAM copy tells a restart from a
 * stop: at a start,
 *   - the RAM copy there, its last run ended with a word: "started again" (MainApp, the driver, the Store)
 *   - the RAM copy there, its last run never said it ended: "restarted after an unexpected end" (a kill, a crash the
 *     app could not write, the platform's watchdog)
 *   - no RAM copy, but the data copy has runs: "first start since the head unit started" (the last run then ended
 *     with the head unit, as far as can be told)
 *   - neither: "first start"
 *   - a RAM folder that cannot be written: "started" (cannot be told)
 * A run's length counts on the process's own clock, never the wall clock (the head unit's is set late and jumps).
 * The wall time of each start is kept for the page as it is.
 *
 *   const s = Starts.begin(id, dataDir, opts)   opts: { ramDir, now(), uptime(), fs } for tests
 *   s.reason(r)                                 the SDK's start reason (ENTRY_POINT, AUTOSTART ...)
 *   s.end(why)                                  once per run: 'stopped by MainApp', 'stopped by SIGTERM', 'crash: ...'
 *   s.mark(step)                                how far the start is, once each: 'sdk' (the platform's part), 'draw' (the
 *                                               app can draw), 'init' (ready for the HMI), 'pic' (the first picture)
 *   s.tap(), s.picture()                        a tap on the tile and the first picture after it: how long an open took
 *   s.line()                                    the start and the opens in one line, for the report
 *   s.list()                                    newest first: { n, at, hu, kind, reason, t: { node, sdk, draw, init, pic },
 *                                               open: { n, last, max }, end: { why, run } }; t in ms since the process began
 */
const nodeFs = require('fs');
const path = require('path');
const os = require('os');
const { writeWhole } = require('./durable');

const KEEP = 30;
const RAM_DIR = process.env.MGU_STARTS_RAM || '/dev/shm/mgu-starts';
const KINDS = {
    first: 'first start',
    boot: 'first start since the head unit started',
    again: 'started again',
    crash: 'restarted after an unexpected end',
    unknown: 'started',
};

function readList(fs, file) {
    try {
        const v = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(v) ? v.filter((e) => e && typeof e === 'object' && Number.isFinite(e.n)) : null;
    } catch (e) { return null; }
}
const lastN = (list) => (list && list.length ? list[list.length - 1].n : -1);

class Starts {
    constructor(id, dataDir, opts) {
        const o = opts || {};
        this.fs = o.fs || nodeFs;
        this.now = o.now || Date.now;
        this.up = o.uptime || (() => process.uptime());
        this.ramDir = o.ramDir || RAM_DIR;
        this.ramFile = path.join(this.ramDir, String(id).replace(/[^\w.-]/g, '_') + '.json');
        this.dataFile = dataDir ? path.join(dataDir, 'starts.json') : null;
        this.ended = false;
        this.runs = [];
        this.mine = null;
        this.tapAt = null;
    }

    static begin(id, dataDir, opts) {
        const s = new Starts(id, dataDir, opts);
        try { s._begin((opts && opts.huUptime) || (() => os.uptime())); } catch (e) { /* a record is never worth a failed start */ }
        return s;
    }

    _begin(huUptime) {
        const fs = this.fs;
        let ramOk = true;
        try { fs.mkdirSync(this.ramDir); } catch (e) { if (e.code !== 'EEXIST') ramOk = false; }
        if (ramOk) try { fs.chmodSync(this.ramDir, 0o1777); } catch (e) { /* another app's folder */ }
        const ram = readList(fs, this.ramFile);
        const data = this.dataFile ? readList(fs, this.dataFile) || [] : [];
        // the copy with the newer last run is the list (a write of the other may have been cut)
        const list = ram && lastN(ram) >= lastN(data) ? ram : data;
        const prev = list.length ? list[list.length - 1] : null;
        let kind;
        if (!ramOk) kind = 'unknown';
        else if (ram) kind = prev && !prev.end ? 'crash' : 'again';
        else if (list.length) {
            kind = 'boot';
            if (prev && !prev.end) prev.end = { why: 'with the head unit, as far as can be told' };
        } else kind = 'first';
        let hu = null;
        try { hu = Math.round(huUptime()); } catch (e) { /* not known */ }
        this.mine = { n: lastN(list) + 1, at: this.now(), hu, kind: KINDS[kind], t: { node: this._ms() } };
        this.runs = list.concat([this.mine]).slice(-KEEP);
        this.kind = kind;
        this._save(true);
    }

    reason(r) {
        if (!this.mine || this.ended || r === undefined || r === null) return;
        this.mine.reason = String(r);
        this._save(false);
    }

    _ms() { return Math.round(this.up() * 1000); }

    mark(step) {
        if (!this.mine || this.ended || this.mine.t[step] !== undefined) return;
        this.mine.t[step] = this._ms();
        // the picture is the last step: kept over a switch-off too (no end is written then)
        this._save(step === 'pic');
    }

    tap() { this.tapAt = this.up(); }

    /** The first picture on the screen after it was opened. A tap over 30 s ago opened something else. */
    picture() {
        if (!this.mine || this.ended) return;
        const s = this.tapAt === null ? null : this.up() - this.tapAt;
        this.tapAt = null;
        if (s !== null && s <= 30) {
            const ms = Math.round(s * 1000), o = this.mine.open || (this.mine.open = { n: 0, last: 0, max: 0 });
            o.n++; o.last = ms; o.max = Math.max(o.max, ms);
        }
        if (this.mine.t.pic === undefined) this.mark('pic');
        else if (s !== null) this._save(false);
    }

    line(run) {
        const e = run || this.mine;
        if (!e) return null;
        const t = e.t || {}, o = e.open, bits = [];
        ['node', 'sdk', 'draw', 'init', 'pic'].forEach((k) => { if (t[k] !== undefined) bits.push(k + ' ' + t[k]); });
        return (e.reason || 'start') + (Number.isFinite(e.hu) ? ' ' + e.hu + ' s after the unit' : '') +
            (bits.length ? ', ' + bits.join(' ') + ' ms' : '') + (o ? ', ' + o.n + ' opened, last ' + o.last + ' max ' + o.max + ' ms' : '');
    }

    end(why) {
        if (!this.mine || this.ended) return;
        this.ended = true;
        let run = null;
        try { run = Math.round(this.up()); } catch (e) { /* not known */ }
        this.mine.end = { why: String(why || 'ended'), run };
        this._save(true);
    }

    list() { return this.runs.slice().reverse(); }

    // RAM always; the data folder at a start and an end (each flushed), not for the start reason alone
    _save(toData) {
        const text = JSON.stringify(this.runs);
        try { writeWhole(this.ramFile, text, { fs: this.fs }); } catch (e) { /* RAM gone: the data copy still has it */ }
        if (toData && this.dataFile) try { writeWhole(this.dataFile, text, { fs: this.fs }); } catch (e) { /* read-only */ }
    }
}

/** A run's length in words: 45 s, 12 min, 3 h 05 min. */
function runText(s) {
    if (!Number.isFinite(s)) return '';
    if (s < 90) return Math.max(0, Math.round(s)) + ' s';
    const m = Math.round(s / 60);
    if (m < 60) return m + ' min';
    return Math.floor(m / 60) + ' h ' + (m % 60 < 10 ? '0' : '') + (m % 60) + ' min';
}

module.exports = { Starts, KINDS, KEEP, RAM_DIR, runText };

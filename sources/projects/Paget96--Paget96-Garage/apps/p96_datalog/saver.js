// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * saver.js - Datalog's own files are never written while a measurement runs or may begin (T700, I364). A run timed or
 * waiting at a standstill, a dyno pull, a lap, a braking or a rolling pull: a write to the head unit's flash can stall
 * the app for a moment, and that moment would be in the measurement.
 *
 * Every tracker writes through saver.write(file, text, opts). Until main.js calls hold(busy) the write is made at once,
 * as before (the tests, the demo). After it each file's newest text waits in a queue: tick(now), once a second, writes
 * them while busy() is false; a learned value (opts.learned: the shift table, the car file) at most every 20 s. flush()
 * writes everything, at the app's end. Every file is written whole through kit durable writeWhole (F402).
 */
const fs = require('fs');
const durable = (function () { try { return require('./kit/durable'); } catch (e) { return require('../../kit/runtime/durable'); } })();   // flushed to the disk before the swap (F402)

const LEARNED_MS = 20000;

class Saver {
    constructor() { this.busy = null; this.q = new Map(); this.at = {}; this.log = null; }

    /** busy() -> true while a measurement runs or may begin; log: where a failed write is told. */
    hold(busy, log) { this.busy = typeof busy === 'function' ? busy : null; this.log = log || null; }

    /** text null: the file removed. Written at once (a failure throws to the caller) unless held. */
    write(file, text, opts) {
        if (!file) return;
        const o = opts || {};
        if (!this.busy) { put(file, text, o); this.at[file] = Date.now(); return; }
        this.q.set(file, { text: text, o: o });
    }

    /** How many files wait. */
    get waiting() { return this.q.size; }

    /** Writes what waits, unless a measurement runs; a learned value at most every 20 s. Returns how many were written. */
    tick(now) {
        if (!this.q.size) return 0;
        let busy = true;
        try { busy = !!(this.busy && this.busy()); } catch (e) { busy = true; }
        if (busy) return 0;
        return this._out((file, e) => !e.o.learned || !(now - (this.at[file] || 0) < LEARNED_MS), now);
    }

    /** Everything that waits, now (the app's end). */
    flush() { return this._out(() => true, Date.now()); }

    _out(due, now) {
        let n = 0;
        Array.from(this.q.keys()).forEach((file) => {
            const e = this.q.get(file);
            if (!due(file, e)) return;
            this.q.delete(file);
            this.at[file] = now;
            try { put(file, e.text, e.o); n++; } catch (err) { if (this.log) this.log.warn('save ' + file + ': ' + err.message); }
        });
        return n;
    }
}

function put(file, text, o) {
    if (text === null) { try { fs.unlinkSync(file); } catch (e) { /* none */ } return; }
    durable.writeWhole(file, text, { fs });   // every save whole and on the disk: a power cut keeps the old or the new file
}

// one for the app: every tracker's file goes through it
const saver = new Saver();

module.exports = { Saver, saver, LEARNED_MS };

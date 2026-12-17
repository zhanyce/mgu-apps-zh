// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * enginestart.js - what kind of engine start this is (T713, I338): the first of a trip or a restart.
 *
 *   'first'    the engine starts after it was off for 3 min or more, or after an off the app never saw (the head unit
 *              itself started, the app's first run): a new trip
 *   'restart'  the engine starts within 3 min of stopping (a stall, the auto start/stop at a light, a quick stop),
 *              or while the car moves (a hybrid's engine coming in): never a new trip
 *
 * Fed the engine speed (rpm, 0 for an engine at rest; car.js gives values under 400 rpm as 0). Only a start seen
 * here counts: an app that starts with the engine already running tells nothing, so a restart of the app in a drive
 * never looks like a new trip. The time the engine stopped is kept in RAM (/dev/shm/mgu-engine/<id>.json) on the head
 * unit's own clock (its uptime), so an app restarted between the stop and the start still knows it; the RAM copy is
 * gone after a head unit start, and an unknown stop counts as a new trip. Written only when the engine stops or starts.
 *
 *   const es = new EngineStart(id, opts)   opts: { ramDir, uptime() (s), fs, offMs } for tests
 *   es.feed(rpm, kmh) -> 'first' | 'restart' | null (no start now)
 *   es.on(fn)         -> fn(kind) at each start
 *   es.last           -> the kind of the last start seen, or null
 */
const nodeFs = require('fs');
const path = require('path');
const os = require('os');
const { writeWhole } = require('./durable');

const OFF_MS = 3 * 60 * 1000;
const RAM_DIR = process.env.MGU_ENGINE_RAM || '/dev/shm/mgu-engine';
const MOVING_KMH = 5;

class EngineStart {
    constructor(id, opts) {
        const o = opts || {};
        this.fs = o.fs || nodeFs;
        this.up = o.uptime || (() => os.uptime());
        this.offMs = o.offMs || OFF_MS;
        this.ramDir = o.ramDir || RAM_DIR;
        this.file = path.join(this.ramDir, String(id || 'app').replace(/[^\w.-]/g, '_') + '.json');
        this.running = null;        // null until the first value
        this.offAt = null;          // head unit uptime (s) the engine stopped at, null when not known
        this.last = null;
        this.fns = [];
    }

    on(fn) { if (typeof fn === 'function') this.fns.push(fn); }

    feed(rpm, kmh) {
        if (typeof rpm !== 'number' || !isFinite(rpm)) return null;
        const run = rpm > 0;
        if (run === this.running) return null;
        const was = this.running;
        this.running = run;
        let now = null;
        try { now = this.up(); } catch (e) { /* not known */ }
        if (!run) {
            // stopped: in this run, or (the first value) at some time a RAM copy may know
            this.offAt = was === null ? this._read() : now;
            if (was !== null) this._write({ off: now });
            return null;
        }
        this._write({ on: now });
        if (was === null) return null;                  // already running when the app started: tells nothing
        const off = this.offAt;
        this.offAt = null;
        const moving = typeof kmh === 'number' && kmh > MOVING_KMH;
        const kind = !moving && (off === null || now === null || !isFinite(off) || (now - off) * 1000 >= this.offMs || now < off) ? 'first' : 'restart';
        this.last = kind;
        this.fns.forEach((fn) => { try { fn(kind); } catch (e) { /* one listener never stops the rest */ } });
        return kind;
    }

    _read() {
        try {
            const v = JSON.parse(this.fs.readFileSync(this.file, 'utf8'));
            return v && typeof v.off === 'number' && isFinite(v.off) ? v.off : null;
        } catch (e) { return null; }
    }

    _write(v) {
        try {
            try { this.fs.mkdirSync(this.ramDir); } catch (e) { if (e.code !== 'EEXIST') return; }
            try { this.fs.chmodSync(this.ramDir, 0o1777); } catch (e) { /* another app's folder */ }
            writeWhole(this.file, JSON.stringify(v), { fs: this.fs });
        } catch (e) { /* RAM not there: this run still knows */ }
    }
}

module.exports = { EngineStart, OFF_MS, RAM_DIR, MOVING_KMH };

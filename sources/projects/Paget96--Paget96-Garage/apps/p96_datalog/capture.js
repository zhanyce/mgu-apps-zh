// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Capture (T353, I274): one button on the Engine page, 30 s on a standing car, then a plain list of every value the
 * car sent in that time, raw as it came: first, least, most and how many times it came. It reads what the kit already
 * keeps (kit/runtime/support.js: each field's last raw value, the hidden support sheet), so nothing new is asked of
 * the car. A value the binding hands over as an enum name is listed by that name. Kept in memory only, never saved
 * or sent (no value logging, T261).
 *
 *   const c = new Capture(() => support.list(), (fn) => support.capture(fn));
 *   c.start(now, speed)   false when the car moves (over STAND_KMH), or when its speed is not known (null: none, or
 *                         older than the car's own 1.5 s, T758): a capture starts only on a car known to stand
 *
 * With the second argument (the kit's support.capture, T682, T684) every value that comes while it runs is counted as
 * it comes, so a car with more fields than the kit's last-value list keeps (80) is captured whole, and a field sent
 * twice between two ticks counts twice. Without it, or when the kit has no room for one more capture, it reads the
 * list every tick as before.
 *   c.tick(now, speed)    every 200 ms or so while it runs; it ends itself after CAPTURE_MS, or when the car moves
 *   c.view(now)           { state: 'idle' | 'running' | 'done' | 'moved' | 'nospeed', left s, rows: [{ key, first, min, max, count, text }] }
 */
const CAPTURE_MS = 30000;
const STAND_KMH = 3;
/** At most this many values a capture: a whole car's signals stay a short list in memory. */
const MAX_ROWS = 200;
/** How deep an object value is opened, and how many leaves one field gives at most. */
const DEPTH = 4, LEAVES = 24;

/** A raw value -> { 'path': number or string } leaves (bytes and arrays as one hex or joined text). */
function leaves(raw, out, path, depth) {
    out = out || {}; path = path || ''; depth = depth || 0;
    if (Object.keys(out).length >= LEAVES) return out;
    const put = (v) => { out[path || 'value'] = v; };
    if (typeof raw === 'number') { if (isFinite(raw)) put(raw); }
    else if (typeof raw === 'string') put(raw.length > 40 ? raw.slice(0, 40) + '...' : raw);
    else if (typeof raw === 'boolean') put(raw ? 'true' : 'false');
    else if (raw && (Array.isArray(raw) || (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) || raw instanceof Uint8Array)) {
        const a = Array.prototype.slice.call(raw, 0, 16);
        put(a.every((b) => typeof b === 'number' && b >= 0 && b < 256 && b % 1 === 0) ? a.map((b) => ('0' + b.toString(16)).slice(-2).toUpperCase()).join(' ') + (raw.length > 16 ? ' ...' : '') : String(a.length) + ' items');
    } else if (raw && typeof raw === 'object' && depth < DEPTH) {
        Object.keys(raw).sort().forEach((k) => leaves(raw[k], out, path ? path + '.' + k : k, depth + 1));
    }
    return out;
}

class Capture {
    constructor(list, tap) {
        this.list = list;
        this.tap = typeof tap === 'function' ? tap : null;
        this.untap = null;
        this.state = 'idle';
        this.rows = {};
        this.t0 = 0;
        this.lastAt = {};
    }
    start(now, speed) {
        if (typeof speed !== 'number' || !isFinite(speed)) { this.release(); this.state = 'nospeed'; return false; }
        if (speed > STAND_KMH) { this.release(); this.state = 'moved'; return false; }
        this.state = 'running'; this.t0 = now; this.rows = {}; this.lastAt = {};
        // what was there before: its value at the start, counted only once it comes again
        this.read(true);
        this.release();
        if (this.tap) {
            let off = null;
            try { off = this.tap((key, raw) => { if (this.state === 'running') this.take(key, raw, true); }); } catch (e) { off = null; }
            this.untap = typeof off === 'function' ? off : null;
        }
        return true;
    }
    /** The kit's capture let go of (once the capture ends, however it ends). */
    release() {
        const off = this.untap;
        this.untap = null;
        if (off) { try { off(); } catch (e) { /* gone already */ } }
    }
    stop() { if (this.state === 'running') this.state = 'done'; this.release(); }
    tick(now, speed) {
        if (this.state !== 'running') { this.release(); return; }
        if (typeof speed === 'number' && speed > STAND_KMH) { this.state = 'moved'; this.release(); return; }
        if (!this.untap) this.read(false);
        if (now - this.t0 >= CAPTURE_MS) { this.state = 'done'; this.release(); }
    }
    read(first) {
        let list = [];
        try { list = this.list() || []; } catch (e) { list = []; }
        list.forEach((e) => {
            if (!e || typeof e.key !== 'string') return;
            const fresh = !first && e.at !== this.lastAt[e.key];
            if (!first && !fresh) return;
            this.lastAt[e.key] = e.at;
            this.take(e.key, e.raw, fresh);
        });
    }
    /** One value of field `field` into the rows; counted when fresh (it came while the capture ran). */
    take(field, raw, fresh) {
        if (typeof field !== 'string') return;
        const lv = leaves(raw);
        Object.keys(lv).forEach((p) => {
            const key = field + (p === 'value' ? '' : '.' + p), v = lv[p];
            let r = this.rows[key];
            if (!r) {
                if (Object.keys(this.rows).length >= MAX_ROWS) return;
                r = this.rows[key] = { key: key, first: v, min: null, max: null, count: 0, texts: [] };
            }
            if (fresh) r.count++;
            if (typeof v === 'number') { r.min = r.min == null ? v : Math.min(r.min, v); r.max = r.max == null ? v : Math.max(r.max, v); }
            else if (r.texts.indexOf(v) < 0 && r.texts.length < 4) r.texts.push(v);
        });
    }
    view(now) {
        const rows = Object.keys(this.rows).sort().map((k) => this.rows[k]);
        return { state: this.state, left: this.state === 'running' ? Math.max(0, Math.ceil((CAPTURE_MS - (now - this.t0)) / 1000)) : 0, rows: rows };
    }
}

module.exports = { Capture, leaves, CAPTURE_MS, STAND_KMH, MAX_ROWS };

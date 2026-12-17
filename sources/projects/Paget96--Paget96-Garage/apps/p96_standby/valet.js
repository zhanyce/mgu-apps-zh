// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The valet log (T188): before the car goes to a valet or a garage, the owner switches it on with a 4 digit PIN. While it
 * is on, Standby notes the top speed, the top engine speed, the distance driven and every time a limit was passed, with
 * its peak and how long it lasted. The log shows only after the PIN is typed again, which also switches it off.
 *
 *   PIN       kept as a salted SHA-256 hash, never as digits; 5 wrong tries, then 60 s before the next. The count
 *             and the wait are saved too (F455), so a restart of the app gives no fresh tries: a wait cut short by a
 *             restart starts again in full, since the steady clock does not survive it
 *   limits    taken when it is switched on, so a change in Settings meanwhile does not change the running log
 *   distance  driven, from the speed: no position is read or kept
 *
 * Kept in Standby's data folder on this head unit only, never in the log or a report, and nothing is sent.
 * Plain logic with no drawing and no car wiring, so the tests run it on a PC. Node 8: no optional chaining, no
 * object spread, no class fields.
 */
const crypto = require('crypto');

const isNum = (v) => typeof v === 'number' && isFinite(v);
/** The limits: their Settings key, default and choices (km/h, rpm, metres). */
const LIMITS = {
    speed: { key: 'valetSpeed', def: 45, min: 20, max: 140, options: [20, 30, 45, 60, 80, 100, 120, 140] },
    rpm: { key: 'valetRpm', def: 3500, min: 2000, max: 7000, options: [2000, 2500, 3000, 3500, 4000, 5000, 6000, 7000] },
    dist: { key: 'valetDist', def: 500, min: 100, max: 10000, options: [100, 250, 500, 1000, 2000, 5000, 10000] },
};
const TRIES = 5;              // wrong PINs in a row before the wait
const LOCK_MS = 60000;        // the wait
const GAP_MS = 10000;         // speed samples further apart than this are not added up (no data in between)
const MAX_EVENTS = 60;        // the newest are kept

const validPin = (p) => /^[0-9]{4}$/.test(String(p));
const hashPin = (pin, salt) => crypto.createHash('sha256').update(salt + ':' + pin).digest('hex');
/** A limit from Settings, kept inside its range; anything else is its default. */
function limitOf(kind, v) {
    const L = LIMITS[kind], n = Number(v);
    return isNum(n) && n >= L.min && n <= L.max ? n : L.def;
}

class Valet {
    /** saved: what toJSON() gave; random(n): n random bytes as hex (for the tests), else crypto's. */
    constructor(saved, random) {
        const s = saved && typeof saved === 'object' ? saved : {};
        this.random = random || ((n) => crypto.randomBytes(n).toString('hex'));
        this.salt = typeof s.salt === 'string' ? s.salt : null;
        this.hash = typeof s.hash === 'string' ? s.hash : null;
        this.on = !!s.on && !!this.salt && !!this.hash;
        this.since = isNum(s.since) ? s.since : null;
        this.until = isNum(s.until) ? s.until : null;
        this.limits = { speed: limitOf('speed', s.limits && s.limits.speed), rpm: limitOf('rpm', s.limits && s.limits.rpm), dist: limitOf('dist', s.limits && s.limits.dist) };
        this.top = { speed: s.top && isNum(s.top.speed) ? s.top.speed : null, rpm: s.top && isNum(s.top.rpm) ? s.top.rpm : null };
        this.km = isNum(s.km) ? s.km : 0;
        this.events = Array.isArray(s.events) ? s.events.filter((e) => e && LIMITS[e.kind] && isNum(e.at) && isNum(e.peak)) : [];
        this.tries = this.on && isNum(s.tries) && s.tries > 0 && s.tries < TRIES ? Math.floor(s.tries) : 0;
        this.lockUntil = 0;
        this.lockAgain = this.on && s.locked === true;   // saved during a wait: it runs again in full from the next look
        this.last = null;             // [t, speed] of the last sample
        this.lastT = null;            // the time of the last sample of any kind
        this.dirty = false;           // a change worth writing at once (on, off, a new or ended excess, cleared)
    }
    /** Is there a log to show (switched off after a session)? */
    hasLog() { return !this.on && isNum(this.since); }
    /** Switches it on with a new PIN and the limits of now. t: ms. Returns true when it did. */
    start(pin, limits, t) {
        if (this.on || !validPin(pin)) return false;
        this.salt = this.random(16); this.hash = hashPin(String(pin), this.salt);
        this.on = true; this.since = t; this.until = null;
        const l = limits || {};
        this.limits = { speed: limitOf('speed', l.speed), rpm: limitOf('rpm', l.rpm), dist: limitOf('dist', l.dist) };
        this.top = { speed: null, rpm: null }; this.km = 0; this.events = []; this.last = null; this.tries = 0; this.lockUntil = 0; this.lockAgain = false;
        this.dirty = true;
        return true;
    }
    /** Seconds still to wait after 5 wrong PINs, at m (a steady clock, ms); 0 when a PIN may be typed. */
    waitS(m) {
        if (this.lockAgain) { this.lockAgain = false; this.lockUntil = m + LOCK_MS; }
        if (this.lockUntil && m >= this.lockUntil) { this.lockUntil = 0; this.dirty = true; }
        return this.lockUntil ? Math.ceil((this.lockUntil - m) / 1000) : 0;
    }
    /** Tries left before the wait. */
    triesLeft() { return TRIES - this.tries; }
    /** Checks a PIN at m (steady clock): 'ok', 'wrong' or 'wait' (5 wrong in a row: 60 s before the next try). */
    check(pin, m) {
        if (!this.on) return 'wrong';
        if (this.waitS(m) > 0) return 'wait';
        if (validPin(pin) && hashPin(String(pin), this.salt) === this.hash) { if (this.tries) this.dirty = true; this.tries = 0; return 'ok'; }
        this.tries++; this.dirty = true;
        if (this.tries >= TRIES) { this.tries = 0; this.lockUntil = m + LOCK_MS; }
        return 'wrong';
    }
    /** Switches it off with the PIN (t: the time, m: steady clock): what check() says; on 'ok' the log shows. */
    stop(pin, t, m) {
        const r = this.check(pin, m);
        if (r !== 'ok') return r;
        this.events.forEach((e) => { if (e.end === null) e.end = this.lastT || t; });
        this.on = false; this.until = t; this.salt = null; this.hash = null; this.last = null; this.lockUntil = 0; this.lockAgain = false;
        this.dirty = true;
        return 'ok';
    }
    /** Clears the log, only while it is off. */
    clear() {
        if (this.on) return false;
        this.since = null; this.until = null; this.top = { speed: null, rpm: null }; this.km = 0; this.events = [];
        this.dirty = true;
        return true;
    }
    /** One sample at t (ms): speed in km/h and engine speed in rpm, either null when the car does not say. */
    feed(t, speed, rpm) {
        if (!this.on || !isNum(t)) return;
        const prev = this.last;
        if (isNum(speed) && speed >= 0) {
            this.last = [t, speed];
            if (prev && t > prev[0] && t - prev[0] <= GAP_MS) this.km += (prev[1] + speed) / 2 * (t - prev[0]) / 3600000;
            if (this.top.speed === null || speed > this.top.speed) this.top.speed = speed;
            this.over('speed', speed > this.limits.speed, speed, t);
        } else this.last = null;
        if (isNum(rpm) && rpm >= 0) {
            if (this.top.rpm === null || rpm > this.top.rpm) this.top.rpm = rpm;
            this.over('rpm', rpm > this.limits.rpm, rpm, t);
        }
        // the distance stays passed once passed: its excess runs to the end, its peak the farthest driven
        const m = this.km * 1000;
        if (m > this.limits.dist || this.openOf('dist')) this.over('dist', true, m, t);
        this.lastT = t;
    }
    openOf(kind) {
        for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i].kind === kind && this.events[i].end === null) return this.events[i];
        return null;
    }
    over(kind, is, value, t) {
        const e = this.openOf(kind);
        if (is) {
            if (e) { if (value > e.peak) e.peak = value; return; }
            this.events.push({ kind: kind, at: t, end: null, peak: value });
            if (this.events.length > MAX_EVENTS) this.events.shift();
            this.dirty = true;
        } else if (e) { e.end = t; this.dirty = true; }
    }
    /** The log as the page shows it. */
    report() {
        return { on: this.on, since: this.since, until: this.until, limits: this.limits, top: this.top, km: this.km,
            events: this.events.map((e) => ({ kind: e.kind, at: e.at, end: e.end, peak: e.peak, ms: (e.end !== null ? e.end : this.lastT || e.at) - e.at })) };
    }
    /** What changes the page: for the frame signature. */
    sig() { return [this.on, this.since, this.events.length, Math.round(this.km * 10), this.top.speed && Math.round(this.top.speed), this.top.rpm && Math.round(this.top.rpm / 50)].join('|'); }
    toJSON() {
        return { on: this.on, salt: this.salt, hash: this.hash, since: this.since, until: this.until, limits: this.limits, top: this.top,
            km: Math.round(this.km * 1000) / 1000, events: this.events, tries: this.tries, locked: this.lockUntil > 0 || this.lockAgain };
    }
}

/** A finished log for the demo: an afternoon at a garage, two limits passed. */
function demo(now) {
    const t0 = now - 3 * 3600000, min = 60000;
    return new Valet({ on: false, since: t0, until: t0 + 97 * min, limits: { speed: 45, rpm: 3500, dist: 500 }, top: { speed: 68, rpm: 3100 }, km: 6.8,
        events: [{ kind: 'dist', at: t0 + 14 * min, end: t0 + 86 * min, peak: 6800 }, { kind: 'speed', at: t0 + 16 * min, end: t0 + 16 * min + 70000, peak: 68 }] });
}

module.exports = { Valet, LIMITS, TRIES, LOCK_MS, validPin, limitOf, demo };

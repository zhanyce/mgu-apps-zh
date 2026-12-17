// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * sleep.js - lets a parked car sleep: once it is locked and left, no app asks or tells its control units anything.
 *
 * The car says what it is doing in VehicleCondition.statusConditionVehicle, as a name or a number:
 *   1 to 3   parked, nobody in it       5  someone in it, ignition off      7  ignition on
 *   8        getting ready to drive     10 ready to drive                   12 drive ended
 * It comes in two fields, VehicleCondition and vehicleConditionNoCrc, and a car may send only one of them, so both
 * are watched; the newest known state counts.
 *
 *   const g = Sleep.of(ctx.signals, log);     // one for the app, however many diagnostic links it opens
 *   g.held()       true when the car has said "parked" for GRACE_MS without a break: nothing may be sent
 *   g.parked()     true as soon as it says so
 *   g.ignition()   true from 7 up, false below, null when the car has not said
 *   g.onWake(fn)   called when the car is no longer parked after it was held
 *
 * The head unit's own power mode holds too (F406): a car that never sends VehicleCondition is still left alone once
 * the head unit says it is off (Lifecycle.powerStateDetailed, instance Front, which every app declares through
 * kit/tools/build.py PLATFORM_PROXIES) for GRACE_MS, unless the car says its ignition is on. It comes as a name or a
 * number, alone or in an object; 255 and a name not known change nothing.
 *
 * The grace is for handing things back (lights, the flap) after the car is left. A car that never says anything is
 * never held: the app then works as it did without this. kit/runtime/diag.js asks held() before every request.
 * An app with a diagnostic link lists both fields in its app.json (tests/signals.test.js checks it).
 */
const IFACE = 'de.bmw.infrastructure.VehicleCondition';
const FIELDS = ['VehicleCondition', 'vehicleConditionNoCrc'];
const POWER_IFACE = 'de.bmw.infotainment.lifecycle.lifecycle.Lifecycle';
const POWER_FIELD = 'powerStateDetailed';
const GRACE_MS = 60000;
const STATES = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7,
    FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
// The head unit's power modes: true is on (someone may use it), false is off.
const POWER = { SLEEP_MODE_ALL_OFF: [0, false], POWERDOWN_MODE_USER_OFF: [7, false], FLASH_MODE_USER_OFF: [8, false],
    SLEEPDELAY_MODE_USER_OFF: [9, false], RESET_MODE_USER_OFF: [15, false], SHUTDOWN_MODE_USER_OFF: [34, false],
    TEMPSHUTDOWN_USER_OFF: [47, false], COMMUNICATION_MODE_USER_OFF: [50, false], ICONIC_EXPERIENCE_MODE: [60, true],
    FETRAWE_USER_OFF: [70, false], FOND_LOCK: [80, true], WELCOME_SCREEN: [90, true], GOODBYE_SCREEN: [92, true],
    FULL_ON_USER_ON: [99, true], ENTERTAINMENT_MODE_USER_ON: [100, true] };
const POWER_BY_NUMBER = {};
Object.keys(POWER).forEach((k) => { POWER_BY_NUMBER[POWER[k][0]] = [k, POWER[k][1]]; });

/** The state 1 to 12 in a field's value, or null ("no value", a name not known). */
function stateOf(v) {
    const raw = v && typeof v === 'object' ? v.statusConditionVehicle : undefined;
    const n = typeof raw === 'number' ? raw : STATES[raw];
    return n >= 1 && n <= 12 ? n : null;
}

/** The head unit's power mode in a value: { name, on }, or null (no value, 255, a name or number not known). */
function powerOf(v) {
    let raw = v;
    if (v && typeof v === 'object') raw = v[POWER_FIELD] !== undefined ? v[POWER_FIELD] : v.value;
    if (typeof raw === 'string' && /^\d+$/.test(raw)) raw = Number(raw);
    if (typeof raw === 'number') { const p = POWER_BY_NUMBER[raw]; return p ? { name: p[0], on: p[1] } : null; }
    if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(POWER, raw)) return { name: raw, on: POWER[raw][1] };
    return null;
}

class Guard {
    constructor(log, now) {
        this.log = log; this.now = now || Date.now;
        this.state = null; this.since = 0;      // since: when the car began to say parked
        this.offSince = null; this.power = null; // offSince: when the head unit began to say off
        this.kept = 0;                          // requests not sent while held
        this.told = false; this.waiting = [];
    }
    feed(v) {
        const n = stateOf(v);
        if (n === null) return;
        const was = this.parked(), held = this.held();
        this.state = n;
        if (this.parked()) { if (!was) this.since = this.now(); return; }
        this.since = 0;
        this._woke(held, 'the car is in use again (' + n + ')');
    }
    /** The head unit's power mode, Lifecycle.powerStateDetailed. */
    feedPower(v) {
        const p = powerOf(v);
        if (!p) return;
        const held = this.held();
        this.power = p.name;
        if (!p.on) { if (this.offSince === null) this.offSince = this.now(); return; }
        this.offSince = null;
        this._woke(held, 'the head unit is on again (' + p.name + ')');
    }
    _woke(held, why) {
        if (!held || this.held()) return;
        if (this.log) this.log.info(why + ': ' + this.kept + ' requests were not sent while it was parked');
        this.kept = 0; this.told = false;
        this.waiting.forEach((fn) => { try { fn(); } catch (e) { if (this.log) this.log.warn('after parking: ' + e); } });
    }
    parked() { return this.state !== null && this.state <= 3; }
    /** The head unit has said off for the grace, and the car does not say its ignition is on. */
    headUnitOff() { return this.offSince !== null && this.ignition() !== true && this.now() - this.offSince >= GRACE_MS; }
    held() { return (this.parked() && this.now() - this.since >= GRACE_MS) || this.headUnitOff(); }
    ignition() { return this.state === null ? null : this.state >= 7; }
    onWake(fn) { this.waiting.push(fn); }
    /** A request that was not sent; the log says once which of the two held it. */
    skip() {
        this.kept++;
        if (this.told || !this.log) { this.told = true; return; }
        this.told = true;
        this.log.info(this.parked() && this.now() - this.since >= GRACE_MS ? 'the car is parked and left: nothing is sent to it'
            : 'the head unit is off (' + this.power + '): nothing is sent to the car');
    }
}

const GUARDS = new WeakMap();      // the app's signals -> its Guard
function of(signals, log) {
    let g = GUARDS.get(signals);
    if (g) return g;
    g = new Guard(log);
    GUARDS.set(signals, g);
    if (signals && typeof signals.watch === 'function') {
        const h = {};
        FIELDS.forEach((f) => { h[f] = (v) => g.feed(v); });
        Promise.resolve().then(() => signals.watch(IFACE, '1', h, log)).catch(() => { /* not on this car: never held */ });
        const ph = {};
        ph[POWER_FIELD] = (v) => g.feedPower(v);
        Promise.resolve().then(() => signals.watch(POWER_IFACE, 'Front', ph, log)).catch(() => { /* no power mode: the car state alone */ });
    }
    return g;
}

/** The app's guard if one was made, without making one (signals.js asks it before a read, F451). */
const existing = (signals) => GUARDS.get(signals) || null;

module.exports = { of, existing, Guard, stateOf, powerOf, IFACE, FIELDS, POWER_IFACE, POWER_FIELD, GRACE_MS };

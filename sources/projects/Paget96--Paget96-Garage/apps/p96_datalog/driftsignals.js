// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/*
 * Extra drift signals, only looked at (T417, I363). Four values one M8 catalogue lists and no car of ours has sent
 * yet: the front wheels' own steering angle (right even with a variable steering ratio), the handbrake, and the
 * car's own last and best drift result. Their scale and codes are not known, so nothing is shown and nothing is
 * worked out from them: each is written to Datalog's log as it came, the first value and then a change at most
 * every 5 s, so a log from a car says whether it sends them and what they look like. Read only: the drift control
 * field next to them writes to the car and is never declared. A car without them drops them at install (app.json
 * "_optional"), and a watch that fails says so once.
 */

const SIGNALS = [
    ['de.bmw.chassis.SteeringAngle', 'SteeringAngleFrontAxleEffective', 'front wheel angle'],
    ['de.bmw.infotainment.vehicle.CDS', 'statusHandBrake', 'handbrake'],
    ['de.bmw.infotainment.misc.MDrive', 'statusDriftLast', 'car drift last'],
    ['de.bmw.infotainment.misc.MDrive', 'statusDriftBest', 'car drift best'],
];
const GAP_MS = 5000;     // one line per signal at most this often
const MAX_TEXT = 200;    // a struct is cut to this many characters

function text(v) {
    let s;
    try { s = JSON.stringify(v); } catch (e) { s = String(v); }
    if (s === undefined) s = String(v);
    return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '...' : s;
}

// One logger per signal: the first value at once, a changed value once GAP_MS has passed since the last line.
class RawLog {
    constructor(log, now) { this.log = log; this.now = now || Date.now; this.last = {}; }
    put(name, v) {
        const s = text(v), t = this.now(), l = this.last[name];
        if (l && (l.s === s || t - l.t < GAP_MS)) { if (l.s !== s) l.pending = s; else delete l.pending; return false; }
        this.last[name] = { s, t };
        this.log.info('drift signal ' + name + ': ' + s);
        return true;
    }
    // a change held back by the gap is written once the gap has passed, so the last value of a burst is not lost
    tick() {
        const t = this.now();
        for (const name of Object.keys(this.last)) {
            const l = this.last[name];
            if (l.pending !== undefined && t - l.t >= GAP_MS) { const s = l.pending; delete l.pending; if (s !== l.s) { l.s = s; l.t = t; this.log.info('drift signal ' + name + ': ' + s); } }
        }
    }
}

// Watches every signal above on signals (the kit's ctx.signals), each interface once.
function watch(signals, log, now) {
    const raw = new RawLog(log, now);
    const by = {};
    for (const [iface, field, name] of SIGNALS) (by[iface] = by[iface] || {})[field] = (v) => raw.put(name, v);
    for (const iface of Object.keys(by)) {
        Promise.resolve(signals.watch(iface, '1', by[iface], log))
            .then((s) => log.info('signal ' + iface.split('.').pop() + ' drift extras ' + (s && s.error ? 'not sent: ' + s.error : 'subscribed')))
            .catch((e) => log.info('signal ' + iface.split('.').pop() + ' drift extras not sent: ' + (e && e.message)));
    }
    return raw;
}

module.exports = { SIGNALS, GAP_MS, RawLog, watch, text };

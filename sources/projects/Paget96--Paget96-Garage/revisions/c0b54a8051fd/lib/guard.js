// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * An app's own timers and callbacks, guarded (F286, T653), for every app. An error thrown in a timer ends the app, and
 * on the head unit an app's first crash wipes its data folder and the second uninstalls it. The kit guards its own
 * signals, samples, demo step and display ticks; the setInterval and setTimeout bodies an app starts itself are not.
 * The HUD's apps/p96_hud/guard.js is the same idea with the HUD's own words; this one is for the others.
 *
 * An error is logged with its place the first time, then at most one line a minute per name with the count. Errors
 * of the callbacks wrapped with stop set count: TRIP_N of them in TRIP_MS turn what they drive off (tripped() is true)
 * until reset(); the app keeps running. Optional kill file: while a file of that path is there, tripped() is true too,
 * looked for at most every KILL_EVERY_MS.
 *
 *   let G; try { G = require('./garage_guard'); } catch (e) { G = require('../../lib/guard'); }   (built app, repo)
 *   const g = new G.Guard(log, { tag: 'lights' });
 *   setInterval(g.wrap('poll', poll), 1000)          poll guarded, its errors only logged
 *   const draw = g.wrap('show', show, true)          its errors count towards stopping
 *   g.tripped()                                      true while what the counted callbacks drive stays off
 *   g.reset()                                        the driver turned it off and on: the next try starts clean
 */
const LOG_EVERY_MS = 60000, TRIP_N = 5, TRIP_MS = 10000, KILL_EVERY_MS = 2000;
const clock = () => { const h = process.hrtime(); return h[0] * 1e3 + h[1] / 1e6; };

/** The error in one line, with the first place in the app's files (as the crash report does). */
function words(e) {
    const m = String(e && e.message || e);
    const at = /([A-Za-z0-9_.-]+\.js):(\d+)/.exec(String(e && e.stack || ''));
    return at ? m + ' (' + at[1] + ':' + at[2] + ')' : m;
}

class Guard {
    /**
     * @param log the app's log (warn is used)
     * @param opts tag: the app's word at the start of each line; killFile: a path whose presence keeps tripped() true;
     *             now, exists: for tests
     */
    constructor(log, opts) {
        const o = opts || {};
        this.log = log && typeof log.warn === 'function' ? log : { warn() {} };
        this.tag = o.tag || 'app';
        this.now = o.now || clock;
        this.killFile = o.killFile || null;
        this.exists = o.exists || ((f) => require('fs').existsSync(f));
        this.kill = { at: null, on: false };
        this.seen = {};          // name -> { n, loggedAt, quiet }
        this.recent = [];        // times of the errors that count towards stopping
        this.stop = false;
    }
    /** fn guarded: a throw or a rejected promise is logged, never thrown on; stop: its errors count towards tripped(). */
    wrap(name, fn, stop) {
        const self = this;
        return function () {
            let r;
            try { r = fn.apply(this, arguments); } catch (e) { self.fail(name, e, stop); return undefined; }
            // an async body: its rejection is caught the same way (unhandled, a newer node ends the app)
            if (r && typeof r.then === 'function') r.then(null, (e) => self.fail(name, e, stop));
            return r;
        };
    }
    /** errors so far under a name */
    count(name) { return this.seen[name] ? this.seen[name].n : 0; }
    fail(name, e, stop) {
        const t = this.now(), s = this.seen[name] || (this.seen[name] = { n: 0, loggedAt: null, quiet: 0 });
        s.n++;
        try {
            if (s.loggedAt === null || t - s.loggedAt >= LOG_EVERY_MS || t < s.loggedAt) {
                this.log.warn(this.tag + ': ' + name + ' failed' + (s.quiet ? ' (' + s.quiet + ' more since the last line)' : '') + ': ' + words(e));
                s.loggedAt = t; s.quiet = 0;
            } else s.quiet++;
        } catch (e2) { /* a log that throws must not end the app either */ }
        if (!stop || this.stop) return;
        this.recent = this.recent.filter((x) => t - x < TRIP_MS && x <= t);
        this.recent.push(t);
        if (this.recent.length >= TRIP_N) {
            this.stop = true;
            try { this.log.warn(this.tag + ': ' + TRIP_N + ' errors in ' + TRIP_MS / 1000 + ' s, stopped until turned off and on'); } catch (e2) { /* as above */ }
        }
    }
    killed() {
        if (!this.killFile) return false;
        const t = this.now(), k = this.kill;
        if (k.at === null || t - k.at >= KILL_EVERY_MS || t < k.at) {
            k.at = t;
            let on = false;
            try { on = !!this.exists(this.killFile); } catch (e) { on = false; }
            if (on !== k.on) { try { this.log.warn(this.tag + ': ' + (on ? 'the kill file is there, stopped while it is' : 'the kill file is gone')); } catch (e) { /* as above */ } }
            k.on = on;
        }
        return k.on;
    }
    tripped() { return this.stop || this.killed(); }
    reset() {
        if (this.stop) { try { this.log.warn(this.tag + ': turned off and on, the next try starts clean'); } catch (e) { /* as above */ } }
        this.stop = false; this.recent = [];
    }
}

module.exports = { Guard, words, TRIP_N, TRIP_MS, LOG_EVERY_MS, KILL_EVERY_MS };

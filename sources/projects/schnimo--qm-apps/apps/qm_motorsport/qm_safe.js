'use strict';
/**
 * qm_safe.js - nothing that goes wrong in a timer ends QM.
 *
 * The kit ends the app on an uncaught throw (kit/mgu.js: uncaughtException -> exit). On iDrive 8 the car's app
 * manager (MainApp) counts every such end, and three in a row make it uninstall the app and delete its data (the
 * Store's crash-wipe guard saves only the first of those wipes). Car data, settings changes, taps, the knob and the
 * draw loop are already caught by the kit; timers were not: a throw in any setInterval / setTimeout / setImmediate
 * callback (QM's or the kit's) went straight to uncaughtException. install() wraps those three, so such a throw is
 * logged (the same message at most once a minute) and the timer goes on. A promise a callback returns is caught too.
 * Node 8: no spread, no optional chaining.
 *
 *   require('./qm_safe').install()       first thing in main.js, before the kit is loaded
 *   require('./qm_safe').setLog(log)     once the app's log is there (until then: stderr)
 *   require('./qm_safe').guard(where, fn) the same guard for any other callback
 */
let log = null, installed = false, caught = 0;
const seen = {};
let seenN = 0;

function report(where, e) {
    caught++;
    const msg = String((e && e.stack) || e).split('\n').slice(0, 4).map((s) => s.trim()).join(' | ');
    const key = where + ' ' + msg.slice(0, 240), now = Date.now();
    if (seen[key] && now - seen[key] < 60000) return;
    if (!seen[key] && ++seenN > 200) { Object.keys(seen).forEach((k) => { delete seen[k]; }); seenN = 1; }
    seen[key] = now;
    const line = 'caught in ' + where + ', QM goes on: ' + msg;
    try { if (log) log.error(line); else console.error(line); } catch (e2) { /* nothing to log with */ }
}

function guard(where, fn) {
    if (typeof fn !== 'function') return fn;
    return function () {
        try {
            const r = fn.apply(this, arguments);
            if (r && typeof r.then === 'function' && typeof r.catch === 'function') r.catch((e) => report(where, e));
            return r;
        } catch (e) {
            report(where, e);
            return undefined;
        }
    };
}

function install() {
    if (installed) return;
    installed = true;
    let custom = null;
    try { custom = require('util').promisify.custom; } catch (e) { /* older Node */ }
    ['setInterval', 'setTimeout', 'setImmediate'].forEach((name) => {
        const orig = global[name];
        if (typeof orig !== 'function') return;
        const wrapped = function (fn) {
            const args = Array.prototype.slice.call(arguments);
            if (typeof fn === 'function') args[0] = guard(name, fn);
            return orig.apply(this, args);
        };
        if (custom && orig[custom]) wrapped[custom] = orig[custom];      // util.promisify(setTimeout) as before
        global[name] = wrapped;
    });
}

module.exports = {
    install,
    guard,
    setLog(l) { log = l || null; },
    caught() { return caught; },
};

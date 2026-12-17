'use strict';
/**
 * signals.js - read live vehicle signals over SOME/IP.
 *
 * Interface configs come from the app's own oap_<uid>/someipInterfaces/,
 * which the installer generates from the app's manifest.json with BMW's own
 * generator (kit/tools/oapgen) against the unit's master catalog
 * /etc/oap/someip/someip-interfaces.json - exactly what MainApp does when it
 * installs an app. So any interface/field listed in app.json "signals" is
 * reachable, not just the trimmed MainApp subset.
 *
 *   const sub = await signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
 *       statusEngineSpeed2: (v) => rpm = v.actualValueRPMEngineCrankshaft,
 *   });
 *   sub.available  // true once the provider (the car) answers
 */
const fs = require('fs');
const path = require('path');
// each field's last raw value for the hidden support sheet (support.js, T452): a reference and a time, no text
const support = require('./support');
const short = (iface) => String(iface).split('.').pop();

let someip = null;
try { someip = require('someip'); } catch (e) { /* host preview / not installed */ }

const APP_ROOT = path.resolve(__dirname, '..', '..', '..');
const DIRS = [path.join(APP_ROOT, 'someipInterfaces'), path.join(__dirname, '..', '..', 'someipdefs')];

// The native binding deadlocks (main thread stuck on a futex) when buildProxy/
// init run inline inside the app's promise chains next to the SDK's own SOME/IP
// traffic. The SDK always calls them from a fresh setImmediate tick, one at a
// time - do the same.
// Two queues, still one call at a time: method calls and the set-up of a proxy for them (proxy, on, onAvailable:
// the diagnostic link) go before the watch() set-ups waiting. An app that watches ten interfaces queues ~40 of
// those at start, and every UDS request used to wait behind all of them. After URGENT_RUN urgent calls in a row a
// set-up waiting goes next: an app with several UDS readers going at once (Live Data's engine page, Redline's
// knock, gearbox and 12 V) can keep the urgent lane busy without a break, and its signals (rpm, gear) would start
// late or never.
const lanes = [[], []];         // [urgent, set-up]
const URGENT_RUN = 4;
let running = false, urgentRun = 0;
function pump() {
    if (running) return;
    const setup = lanes[1].length > 0 && (!lanes[0].length || urgentRun >= URGENT_RUN);
    const job = setup ? lanes[1].shift() : lanes[0].shift();
    if (!job) return;
    urgentRun = setup ? 0 : urgentRun + 1;
    running = true;
    setImmediate(() => {
        let p;
        try { p = Promise.resolve(job.fn()); } catch (e) { p = Promise.reject(e); }
        p.then(job.resolve, job.reject).then(() => { running = false; pump(); });
    });
}
function nativeTick(fn, urgent) {
    return new Promise((resolve, reject) => { lanes[urgent ? 0 : 1].push({ fn, resolve, reject }); pump(); });
}

function loadConfig(iface) {
    const f = iface.replace(/\./g, '_') + '.json';
    for (const d of DIRS) {
        try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch (e) { /* next */ }
    }
    throw new Error('no SOME/IP config for ' + iface + ' (add it to app.json "signals")');
}

const STUCK_MS = 10000;         // an unanswered getValue older than this no longer holds its field's next read
// a getter the car refuses: its re-reads pause (T683)
const REFUSED_TRIES = 3, REFUSED_PAUSE_MS = 30 * 60 * 1000;
const NOT_SUPPORTED = /not supported|unsupported|not implemented/i;
/** ms on a steady clock (a clock set back must not hold a read, F306). */
function steady() { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; }

const watched = new Map();      // interface -> this app's watches on it
// Every watch's proxy stays referenced here until its shutdown (F202): the native SOME/IP proxy stops delivering once
// JavaScript holds no reference to it, and an app that keeps only the watch's error would lose it to the collector.
const live = new Set();
// A timer that fires long after it was due means the head unit slept (F202): every live watch reads its fields again,
// so no value from before the sleep stays shown as current. Checked against both clocks: the steady one does not run
// in a suspend, the wall one may jump; a false alarm costs one read.
const WAKE_TICK_MS = 15000, WAKE_GAP_MS = 60000;
let wakeTimer = null, lastTick = null;
function woke() { live.forEach((w) => { try { w.refresh(); } catch (e) { /* the next tick reads again */ } }); }
function wakeCheck() {
    const now = { s: steady(), w: Date.now() };
    if (lastTick && (now.s - lastTick.s >= WAKE_GAP_MS || now.w - lastTick.w >= WAKE_GAP_MS)) woke();
    lastTick = now;
}
function wakeWatch() {
    if (live.size && !wakeTimer) {
        lastTick = null; wakeCheck();
        wakeTimer = setInterval(wakeCheck, WAKE_TICK_MS);
        if (wakeTimer.unref) wakeTimer.unref();
    } else if (!live.size && wakeTimer) { clearInterval(wakeTimer); wakeTimer = null; }
}
// The sleep guard (sleep.js, F434): while the car is locked and left, or the head unit is off, no pollMs re-read
// goes; notifications still come, and when the guard lets go every live watch reads once again. The guard's own two
// interfaces keep their re-read: they are how the wake is seen. A car that never says its state is never held.
let guard = null;
function sleepGuard(log) {
    if (!guard) { guard = require('./sleep').of(module.exports, log); guard.onWake(woke); }
    return guard;
}
// The other ways a read goes (F451): the wake re-read woke(), res.refresh() and res.read() ask the guard too, when the
// app has one, so a false wake alarm or a page asking while the car sleeps sends nothing. The guard's own two
// interfaces are never held. Asking makes no guard: an app without one reads as before.
function heldFor(iface) {
    const Sleep = require('./sleep');
    if (iface === Sleep.IFACE || iface === Sleep.POWER_IFACE) return false;
    const g = guard || Sleep.existing(module.exports);
    if (!g || !g.held()) return false;
    g.skip();
    return true;
}
// Shown or hidden (T418, I364): mgu.js tells shown(bool) when a screen or widget of the app comes or goes. A watch made
// with opts.hiddenPoll false skips its pollMs re-reads while the app is hidden and reads once when it is shown again;
// every other watch polls as before (an app that records in the background needs its reads). Unknown counts as shown.
let appShown = true;
const showWaiters = new Set();
function shown(on) {
    if (on === undefined) return appShown;
    const was = appShown;
    appShown = !!on;
    if (appShown && !was) showWaiters.forEach((fn) => { try { fn(); } catch (e) { /* the next poll reads again */ } });
    return appShown;
}
/** How many watches this app has on an interface now. */
const watching = (iface) => watched.get(iface) || 0;
// A cap on held registrations (F446 b): a page that watches again each time it opens, and never shuts the old watch,
// would hold one more proxy and subscription on the head unit per visit. Past the cap a watch is refused with an
// error and one warning per interface; the app goes on. No app of ours needs near this many on one interface.
const MAX_WATCHES = 24;
const MAX_ON = 24;              // the same for on(): subscriptions to one name on one proxy
const capWarned = new Set();
const onCount = new WeakMap();  // proxy -> { name: count }

/**
 * Build a proxy and subscribe to fields. handlers = { fieldName: fn(value) }.
 * Also does an initial getValue() for fields that have a getter, so values
 * show up without waiting for the next change.
 * res.refresh(): re-read the fields with a getter once, now (a standing car notifies nothing that does not change).
 * opts.pollMs: also re-read those fields that often while the provider is available - for
 * fields a car may not notify (BMW's x_call only ever reads TPMS, it never subscribes). Paused while the sleep
 * guard holds (sleep.js), read again once it lets go.
 * opts.hiddenPoll false: those re-reads also pause while the app is hidden (shown(false)), one read when shown again.
 * No getter read goes while the watch is still being set up (T418: a provider available at once read every field
 * before each subscription was made, and again after): the first read goes once every field is subscribed.
 */
async function watch(iface, instance, handlers, log, opts) {
    const res = { iface, available: false, proxy: null, error: null, shutdown: () => Promise.resolve() };
    if (!someip) { res.error = 'someip native module not available'; return res; }
    if (watching(iface) >= MAX_WATCHES) {
        res.error = 'too many watches on ' + iface + ' (' + MAX_WATCHES + '): shut the old ones down';
        if (log && !capWarned.has(iface)) { capWarned.add(iface); log.warn('signals ' + res.error); }
        return res;
    }
    // counted from the call on (a watch still being set up counts), until it is shut down or fails
    let counted = true;
    const uncount = () => { if (counted) { counted = false; watched.set(iface, watched.get(iface) - 1); } };
    watched.set(iface, (watched.get(iface) || 0) + 1);
    try {
        const cfg = loadConfig(iface);
        const p = await nativeTick(() => someip.buildProxy(cfg, String(instance)).then((px) => px.init().then(() => px)));
        res.proxy = p;
        let poll = null, down = false, settingUp = true, onShown = null;
        // (the poll stopped too: it went on asking a proxy that was shut down)
        res.shutdown = () => { down = true; uncount(); live.delete(res); wakeWatch(); if (poll) { clearInterval(poll); poll = null; } if (onShown) showWaiters.delete(onShown); return Promise.resolve().then(() => p.shutdown && p.shutdown()).catch(() => {}); };
        const fields = Object.keys(handlers || {});
        // One read per field in flight: a hanging provider stacked a read every pollMs (3 at 1000 ms). The provider
        // going away starts a new round: an answer from before then is dropped, and a read may go again at once (F324).
        // A read the binding never settles (its own timeout is 3 s) counts as gone after STUCK_MS, so the field is
        // never left unread for good; its answer, if it still comes, is dropped.
        let round = 0;
        const asking = {};      // field -> { round, at } of its unanswered read
        // An event of a field ends its read in flight (subscribe below): the answer, asked before the event, is dropped.
        // fetchOne(f): a promise of true when f's value came and went to its handler, false otherwise (no getter, a
        // read of f still unanswered, the provider gone, no answer)
        // A getter the car refuses (T683, F277): after a "not supported" answer, or REFUSED_TRIES failed reads in a row,
        // that field's reads pause for REFUSED_PAUSE_MS (opts.refusedPauseMs); its notifications go on. One read goes
        // when the pause ends, and a failure then pauses it again at once. A value read, or the provider coming back
        // (a new round), clears it. A getter that answered once in this watch is never paused by failed reads alone
        // (a busy head unit's timeouts must not stop Car.fastRpm's engine speed for 30 min), only by "not supported".
        const refused = {};     // field -> { fails, until }
        const answered = {};    // field -> true once its getter gave a value
        const fetchOne = (f) => {
            if (down || !handlers[f] || !(cfg.fields && cfg.fields[f] && cfg.fields[f].getter)) return Promise.resolve(false);
            const r = refused[f];
            if (r && r.until > steady()) return Promise.resolve(false);
            const was = asking[f];
            if (was && was.round === round && steady() - was.at < ((opts && opts.stuckMs) || STUCK_MS)) return Promise.resolve(false);
            const mine = round, ask = { round: mine, at: steady() };
            asking[f] = ask;
            const end = () => { if (asking[f] === ask) delete asking[f]; };
            return Promise.resolve().then(() => p.getValue(f, 3000)).then((v) => {
                const latest = asking[f] === ask;          // a read sent after this one owns the field now
                end();
                if (!(latest && mine === round && !down)) return false;
                delete refused[f];
                answered[f] = true;
                support.seen(short(iface) + '.' + f, v);
                try { handlers[f](v); } catch (e) { if (log) log.warn(iface + '.' + f + ': ' + e); }
                return true;
            }, (e) => {
                end();
                if (mine !== round || down) return false;
                const q = refused[f] || (refused[f] = { fails: 0, until: 0 });
                q.fails++;
                if ((q.fails >= REFUSED_TRIES && !answered[f]) || NOT_SUPPORTED.test(String(e && e.message || e))) {
                    const ms = (opts && opts.refusedPauseMs) || REFUSED_PAUSE_MS;
                    q.until = steady() + ms;
                    if (log && log.info) log.info('signals ' + short(iface) + '.' + f + ': the car does not answer its getter (' + e + '), re-reads pause ' + Math.round(ms / 60000) + ' min');
                }
                return false;
            });
        };
        const fetchAll = () => fields.forEach(fetchOne);
        // one field, now, with the same one-read-in-flight rule (Car.fastRpm asks the engine speed this way)
        res.read = (f) => (res.available && !down && !settingUp && !heldFor(iface) ? fetchOne(f) : Promise.resolve(false));
        // on demand, the same re-read: a parked car notifies nothing that does not change (F275)
        res.refresh = () => { if (res.available && !down && !settingUp && !heldFor(iface)) setImmediate(fetchAll); };
        await nativeTick(() => {
            try {
                return p.subscribeToAvailability((a) => {
                    if (res.available && !a) { round++; Object.keys(refused).forEach((k) => { delete refused[k]; }); }
                    res.available = !!a;
                    if (a && !settingUp) setImmediate(fetchAll);
                });
            } catch (e) { return null; /* older binding */ }
        });
        for (const f of fields) {
            try {
                // an event of f while a getter read of f is in flight: that read's answer is older than this value, so it
                // is dropped when it comes (F252, T681: a late answer overwrote the newer event, a needle stutter)
                await nativeTick(() => p.subscribe({ name: f, onReceive: (v) => { delete asking[f]; support.seen(short(iface) + '.' + f, v); try { handlers[f](v); } catch (e) { if (log) log.warn(iface + '.' + f + ': ' + e); } } }));
            } catch (e) {
                if (log) log.warn('subscribe ' + iface + '.' + f + ': ' + e);
            }
        }
        settingUp = false;
        if (p.isAvailable && p.isAvailable()) res.available = true;
        if (res.available && !down) fetchAll();
        if (!down) { live.add(res); wakeWatch(); }
        if (opts && opts.pollMs && !down) {
            const Sleep = require('./sleep');
            const g = iface === Sleep.IFACE || iface === Sleep.POWER_IFACE ? null : sleepGuard(log);
            const whenShown = opts.hiddenPoll === false;
            let skipped = false;
            if (whenShown) {
                onShown = () => { if (skipped && res.available && !down) { skipped = false; setImmediate(fetchAll); } };
                showWaiters.add(onShown);
            }
            poll = setInterval(() => {
                if (!res.available) return;
                if (g && g.held()) { g.skip(); return; }
                if (whenShown && !appShown) { skipped = true; return; }
                setImmediate(fetchAll);
            }, opts.pollMs);
        }
    } catch (e) {
        uncount();
        res.error = String(e);
        if (log) log.warn('signals ' + iface + ': ' + e);
    }
    return res;
}

/*
 * Fields found by their unit's own name (T632): an interface's "_find" in app.json has the build add the fields of
 * this unit's catalog whose name matches (a name that differs per firmware, T461), and write them, best first, in
 * kit/found-signals.json ({ interface: [names] }). No file (no "_find", or nothing matched): nothing found.
 *   signals.found(iface) -> [names, best first]
 *   signals.watchFound(iface, instance, fn(value, name), log, opts) -> watch() of every found field, or a result
 *       with its error when none was found
 */
let foundFile = path.join(__dirname, 'found-signals.json'), foundMap = null;
function found(iface) {
    if (!foundMap) {
        try { foundMap = JSON.parse(fs.readFileSync(foundFile, 'utf8')) || {}; } catch (e) { foundMap = {}; }
    }
    const list = foundMap[iface];
    return Array.isArray(list) ? list.filter((n) => typeof n === 'string' && n).slice() : [];
}
function watchFound(iface, instance, fn, log, opts) {
    const names = found(iface);
    if (!names.length) return Promise.resolve({ iface, available: false, proxy: null, error: 'no field of ' + iface + ' found on this unit', shutdown: () => Promise.resolve() });
    const h = {};
    names.forEach((n) => { h[n] = (v) => fn(v, n); });
    return watch(iface, instance, h, log, opts);
}

/** Call a method on an interface instance (e.g. UDS over InternalTasu). */
async function proxy(iface, instance) {
    if (!someip) throw new Error('someip native module not available');
    const cfg = loadConfig(iface);
    return nativeTick(() => someip.buildProxy(cfg, String(instance)).then((p) => p.init().then(() => p)), true);
}

/** Call a method on a proxy from proxy(); params = the method's argument struct. */
function call(p, method, params, timeoutMs) {
    return nativeTick(() => p.callMethod(method, params || {}, timeoutMs || 5000), true);
}

/**
 * Write a field that has a setter (e.g. ConditionBasedServicesLegacy.cBSReset) on a proxy from
 * proxy() or watch().proxy, as BMW's SDK does (_someIpProxy.setValue). value = the field's struct;
 * resolves when the provider took it. Needs "w" in the field's app.json flags, or the installer
 * leaves the setter out of the app's interface config.
 */
function set(p, field, value, timeoutMs) {
    return nativeTick(() => p.setValue(field, value, timeoutMs || 5000));
}

/** Subscribe to a broadcast/event or field on a proxy from proxy(). */
function on(p, name, fn, log) {
    if (p && typeof p === 'object') {
        let c = onCount.get(p);
        if (!c) { c = { n: {}, warned: {} }; onCount.set(p, c); }
        if ((c.n[name] || 0) >= MAX_ON) {
            if (log && !c.warned[name]) { c.warned[name] = true; log.warn('signals: too many subscriptions to ' + name + ' (' + MAX_ON + '), this one is not made'); }
            return Promise.resolve(null);
        }
        c.n[name] = (c.n[name] || 0) + 1;
    }
    return nativeTick(() => p.subscribe({ name, onReceive: (v) => { try { fn(v); } catch (e) { if (log) log.warn(name + ': ' + e); } } }), true);
}

/**
 * Availability of a proxy's provider; fn(bool) on every change. A throw in fn is logged (log given) and goes no
 * further: from the binding's own callback it would end the app (F289).
 */
function onAvailable(p, fn, log) {
    const tell = (a) => { try { fn(!!a); } catch (e) { if (log) log.warn('availability: ' + e); } };
    return nativeTick(() => { try { return p.subscribeToAvailability(tell); } catch (e) { return null; } }, true)
        .then(() => { if (p.isAvailable && p.isAvailable()) tell(true); });
}

module.exports = { MAX_WATCHES, MAX_ON, watch, watching, shown, live: () => live.size, _wakeCheck: wakeCheck, _woke: woke, found, watchFound,
    _foundFrom: (f) => { foundFile = f; foundMap = null; }, proxy, call, set, on, onAvailable, loadConfig, hasNative: () => !!someip };

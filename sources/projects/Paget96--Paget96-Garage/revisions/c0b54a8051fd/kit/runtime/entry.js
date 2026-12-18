// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * entry.js - Paget96 Garage: a tap on the app's tile opens its main screen, also when the app took long to start (mgu.js).
 *
 * The HMI takes a tile's entry state only while its "Loading app..." is up (about 10 s from the tap) and refuses it later
 * with INVALID_UUID (or INVALID_COMPONENTID right after the start). A refusal is asked again while tries are left, soon at
 * first (0.15 s) and 0.8 s apart later; a refusal on the last try opens the main screen directly, as the MGU Store does,
 * so the driver never taps twice. An HMI that does not answer at all holds later taps back for 4 s at most.
 *
 *   const open = entryOpener({
 *       map: (uuid) => promise,           // the entry mapped to the main state (once)
 *       prepare: () => promise,           // the main state's rows sent (may be null)
 *       openEntry: (uuid) => promise,     // rhmi.openEntryState
 *       openMain: () => promise,          // rhmi.openState(main): the way in when the entry is refused
 *       shown: () => {},                  // the main screen is up
 *       log, delays: [150, 300, 600, 800], limit: 4000, later: setTimeout,
 *   });
 *   open(uuid, tries);                    // tries: 1 (a tap after the start) or more (the tap that started the app)
 */

function refused(e) {
    let s = String(e && e.message ? e.message : e);
    try { s += ' ' + JSON.stringify(e || {}); } catch (x) { /* a cycle: the message is enough */ }
    return /INVALID/.test(s);
}

function entryOpener(o) {
    const later = o.later || setTimeout;
    const delays = o.delays || [150, 300, 600, 800];
    const limit = o.limit || 4000;
    const log = o.log || { info() {}, warn() {}, error() {} };
    let opening = null, gen = 0;
    const open = (uuid, tries, nth) => {
        if (opening) return opening;   // MainApp can send the same tap twice
        const left = tries || 1, mine = ++gen;     // (a new tap takes the place of a retry still waiting)
        let again = false, timer = null;
        const asked = Promise.resolve()
            .then(() => o.map(uuid))
            .then(() => (o.prepare ? o.prepare() : null))
            .then(() => o.openEntry(uuid))
            .catch((e) => {
                if (!refused(e)) throw e;
                if (left > 1) { again = true; return 'again'; }
                log.warn('entry state refused (' + String(e && e.message ? e.message : e) + '), opening the main screen directly');
                return o.openMain();
            })
            .then((r) => { if (r !== 'again' && o.shown) o.shown(); })
            .catch((e) => log.error('open entry state', e));
        const late = new Promise((res) => {
            timer = setTimeout(() => { log.warn('open entry state: no answer from the HMI after ' + limit + ' ms, the next tap asks again'); res(); }, limit);
        });
        const mineP = opening = Promise.race([asked, late]).then(() => {
            clearTimeout(timer);
            if (opening === mineP) opening = null;
            const n = nth || 0;
            if (again) later(() => { if (gen === mine) open(uuid, left - 1, n + 1); }, delays[Math.min(n, delays.length - 1)]);
        });
        return opening;
    };
    return open;
}

/**
 * The app's tiles by role (T219, I159). uuids: the package's entry points, the app's own tile first; entries: app-spec.json
 * "entries" ({name, uuid, map}). Returns map: the uuids mapped to the main screen (the app's own tile and every entry not
 * marked map: false), and name: uuid to the entry's name (the app's own tile has none). A uuid not in entries opens the
 * app as before.
 */
function entryRoles(uuids, entries) {
    const byUuid = {};
    (Array.isArray(entries) ? entries : []).forEach((e) => { if (e && e.uuid && e.name) byUuid[e.uuid] = e; });
    const map = [], name = {};
    (uuids || []).forEach((uuid) => {
        const e = byUuid[uuid];
        if (e) name[uuid] = e.name;
        if (!e || e.map !== false) map.push(uuid);
    });
    return { map, name };
}

/**
 * A press of a tile (T219): an entry with map: false goes to its handler only (the app's screen stays shut), one
 * without a handler opens the app instead, so a tile never does nothing; every other tile opens the app, and an
 * entry's handler, when there is one, is told after. handlers: name to fn(reason); open(uuid, tries) opens the app.
 */
function entryPress(roles, handlers, open, log) {
    log = log || { info() {}, warn() {}, error() {} };
    return (uuid, reason, tries) => {
        const name = roles.name[uuid];
        const fn = name && handlers[name];
        const mapped = roles.map.indexOf(uuid) >= 0;
        const call = () => { try { return fn(reason); } catch (e) { log.error('entry ' + name, e); return null; } };
        if (name && !mapped) {
            if (fn) return Promise.resolve(call());
            log.warn('entry ' + name + ' has no handler (ctx.onEntry), opening the app');
        }
        return Promise.resolve(open(uuid, tries)).then(() => (fn && mapped ? call() : null));
    };
}

/**
 * Taps while the app starts. The platform can send a tap before the app is ready for it (an app started with the head
 * unit and tapped meanwhile, or the tap that started it): opened then, or with nobody listening, it was lost and the
 * driver tapped again. tap(uuid, reason) keeps the last one until ready(lastUuid, startReason), which opens it with
 * `tries` tries; with none kept, the tile that started the app (the SDK's last executed entry, only when the start
 * reason says a tap). After ready a tap goes straight to press.
 */
function entryStart(tries, log) {
    log = log || { info() {}, warn() {}, error() {} };
    let press = null, kept = null;
    return {
        tap(uuid, reason) {
            if (press) return press(uuid, reason);
            kept = { uuid: uuid, reason: reason };
            log.info('entry point kept until the app has started');
            return null;
        },
        ready(fn, lastUuid, startReason) {
            press = fn;
            const k = kept || (lastUuid && ['ENTRY_POINT', 'BOOKMARK', 'LUM'].indexOf(String(startReason)) >= 0 ? { uuid: lastUuid, reason: 'start' } : null);
            kept = null;
            return k ? press(k.uuid, k.reason, tries) : null;
        },
    };
}

module.exports = { entryOpener, refused, entryRoles, entryPress, entryStart };

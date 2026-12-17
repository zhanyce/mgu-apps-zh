'use strict';
/**
 * probe.js - Zeiger 0.46.0, a test: can an app read the cruise control? (0.48.0: live, below; 0.69.0: the cruise control
 * only: the speed limit was found and the themes show it, from de.bmw.dass.TrafficSignRecognition, shared/hud.js)
 *
 * The head unit's SOME/IP catalog (/etc/oap/someip/someip-interfaces.json on iDrive 7: { interfaces: { "<id>": {...} } })
 * names every interface an app may ask for in app.json "signals", with its fields and their structs. This looks through
 * it for the cruise control (cruise, tempomat, FGR, ACC, DCC, limiter, set speed) and lists what it finds: the interface
 * and where in it, on the page (Lab, "Look for cruise control") and in the log. Nothing is subscribed to and nothing is sent to the car: the names come first; the
 * next build asks for the fields found and shows their values while driving.
 *
 *   const r = probe.search(catalogObject)  -> { interfaces, hits: [{ iface, at, words }], byIface: Map(iface -> [at]) }
 *   probe.run(log, dataDir, done)          -> reads the catalog, done(result or { error })
 */
const fs = require('fs');
const path = require('path');

// ZEIGER_PROBE_CATALOG: another catalog file, for the emulator and the bench
const PATHS = [process.env.ZEIGER_PROBE_CATALOG, '/etc/oap/someip/someip-interfaces.json'].filter(Boolean);

// a name's words: camelCase, PascalCase, ACRONYMS, snake_case and dots split ("statusACCSpeedLimit" -> status acc speed limit)
const words = (s) => (String(s).match(/[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g) || []).map((w) => w.toLowerCase());
// words that alone say cruise control; and pairs that do together (0.69.0: the speed limit's left out, it is done)
const ALONE = ['cruise', 'tempomat', 'fgr', 'acc', 'dcc', 'limiter'];
const PAIRS = [['set', 'speed'], ['desired', 'speed'], ['target', 'speed'], ['speed', 'control'], ['distance', 'control'],
    ['speed', 'lock'], ['follow', 'distance'], ['gap', 'control']];
// ACC also starts "acceleration" / "accelerator" / "access" / "account": only the word itself counts
function match(name) {
    const w = words(name);
    if (!w.length) return null;
    const hit = ALONE.filter((a) => w.indexOf(a) >= 0);
    PAIRS.forEach(([a, b]) => { if (w.indexOf(a) >= 0 && w.indexOf(b) >= 0) hit.push(a + ' ' + b); });
    return hit.length ? hit : null;
}

/** Every key and string value in the catalog that names cruise control, by interface. */
function search(db) {
    const ifs = (db && db.interfaces) || {}, ids = Array.isArray(ifs) ? ifs.map((x, i) => (x && (x.id || x.name)) || String(i)) : Object.keys(ifs);
    const hits = [], seen = new Set();
    const add = (iface, at, w) => { const k = iface + ' ' + at; if (seen.has(k)) return; seen.add(k); hits.push({ iface, at, words: w }); };
    ids.forEach((id, i) => {
        const root = Array.isArray(ifs) ? ifs[i] : ifs[id];
        const own = match(id.split('.').pop());
        if (own) add(id, '(the interface)', own);
        let n = 0;
        const walk = (o, at, depth) => {
            if (o === null || typeof o !== 'object' || depth > 14 || ++n > 200000) return;
            Object.keys(o).forEach((k) => {
                const v = o[k], here = Array.isArray(o) ? at : (at ? at + '.' + k : k);
                if (!Array.isArray(o)) { const m = match(k); if (m) add(id, here, m); }
                if (typeof v === 'string') { const m = match(v); if (m && /^[A-Za-z_][\w.]*$/.test(v)) add(id, (here ? here + ' = ' : '') + v, m); }
                else walk(v, here, depth + 1);
            });
        };
        walk(root, '', 0);
    });
    const byIface = new Map();
    hits.forEach((h) => { if (!byIface.has(h.iface)) byIface.set(h.iface, []); byIface.get(h.iface).push(h.at); });
    // the driver-assistance interfaces by name, in case their fields are named otherwise
    const assist = ids.filter((id) => /assist|adas|driver|dass|cruise|longitudinal|acc\b|speed/i.test(id.split('.').slice(-2).join('.')) && !/sign|camera|navigation|guidance/i.test(id));
    return { interfaces: ids.length, hits, byIface, assist };
}

/** The page's lines: an interface, then where in it (cut to the shortest that still tells them apart). */
function lines(r) {
    if (!r) return ['Looking...'];
    if (r.error) return ['Could not read the catalog: ' + r.error];
    const out = [r.interfaces + ' interfaces in the catalog, ' + r.byIface.size + ' name cruise control:'];
    if (!r.byIface.size) out.push('none: no interface names them (the next test would read them by diagnostics)');
    r.byIface.forEach((ats, iface) => {
        out.push(iface);
        ats.forEach((a) => out.push('    ' + a));
    });
    if (r.assist && r.assist.length) {
        out.push('Driver assistance and speed interfaces (' + r.assist.length + '):');
        r.assist.forEach((id) => out.push('    ' + id));
    }
    return out;
}

/* ---------------- 0.48.0: read live, while the test is on ---------------- */

// What the 0.46.0 probe found on a G20 (Nov 17 2026), only the names it showed in full. Fields ("s" in app.json) and
// events (app.json "_broadcasts") are both subscribed to by name; every one is "_optional" in app.json.
// (0.69.0: the cruise control only; the speed limit's sources are gone, the themes read theirs in shared/hud.js)
const LIVE = [
    // 0.88.5, the control, first on the page: the speed limit's event, which the themes show, read the same way. Connected here while the
    // others say "car not answering": the car does not give apps those (0.88.4 on a G20, Dec 14 2026: none answered)
    { iface: 'de.bmw.dass.TrafficSignRecognition', names: ['TrafficSignRecognition'], control: true },
    // 0.88.6: where BMW's HUD and cluster take the assistance from (two cluster-theme authors read the cruise control here);
    // only its cruise part shown (the struct carries the speed too, which changes all the time)
    { iface: 'de.bmw.infotainment.displaydata.DisplayDataServer2', names: ['functionalLibraryData'], only: /ldm|setspeed|cruise/i },
    { iface: 'de.bmw.infotainment.displaydataserver.DisplayDataServer', names: ['functionalLibraryData'], only: /ldm|cruise|bars|symbolacc/i },
    { iface: 'de.bmw.dass.HMIControlAD', names: ['controlSpeedLock'] },
    // 0.50.6: the cruise control / ACC (its set speed and the distance, as the cluster shows them; listed only until now)
    { iface: 'de.bmw.dass.driverassistanceapplications.StatusDisplayXADAndSpeed', names: ['statusDisplaySpeed', 'statusDisplayXAD'] },
    { iface: 'de.bmw.dass.StatusDriverAssistanceFunctions', names: ['statusForesight'] },
    // 0.88.4, from the 0.88.3 hunt on a G20: the cluster's assisted-driving view's input (an event) and the settings
    { iface: 'de.bmw.dass.AssistedDrivingViewFunctionInput', names: ['assistedDrivingViewFunctionInputIbVip'] },
    { iface: 'de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions', names: ['displayStatusUrbanCruiseControl', 'settingDCC', 'settingUrbanCruiseControlMode'] },
];
// where the cruise control's state and set speed should be (their names didn't say so): every field listed
// (0.88.4: the assisted-driving view's input and road output, whose members the page cut short)
const SHOW_ALL = ['de.bmw.dass.AssistedDrivingViewFunctionInput', 'de.bmw.dass.pad.communication.RoadOutputAssistedDrivingView',
    'de.bmw.dass.driverassistanceapplications.StatusDisplayXADAndSpeed'];
const HISTORY = 6;

/** An interface's instance ids in the catalog entry (instance / instances / instanceIds: a string, list or map) */
function instancesOf(entry) {
    const out = [];
    const take = (v) => {
        if (typeof v === 'string' || typeof v === 'number') out.push(String(v));
        else if (Array.isArray(v)) v.forEach((x) => (x && typeof x === 'object' ? take(x.name || x.id || x.instanceId || x.instance) : take(x)));
        else if (v && typeof v === 'object') Object.keys(v).forEach((k) => out.push(k));
    };
    Object.keys(entry || {}).forEach((k) => { if (/^instances?(ids?)?$/i.test(k)) take(entry[k]); });
    return out.filter((v, i) => v && v !== '*' && out.indexOf(v) === i);
}

/** A catalog entry by id (interfaces as a map or a list) */
function entryOf(db, id) {
    const ifs = (db && db.interfaces) || {};
    return Array.isArray(ifs) ? ifs.find((x) => x && (x.id === id || x.name === id)) : ifs[id];
}

/** A value as short "key=value" pairs (the last key of each path), at most max */
function pairs(v, max) {
    const out = [];
    const walk = (x, k) => {
        if (out.length >= max) return;
        if (x === null || x === undefined) out.push(k + '=-');
        else if (typeof x !== 'object') out.push((k ? k + '=' : '') + (typeof x === 'number' && !Number.isInteger(x) ? x.toFixed(2) : String(x)));
        else if (Buffer.isBuffer(x)) out.push(k + '=<' + x.length + ' bytes>');
        else if (Array.isArray(x)) { if (!x.length) out.push(k + '=[]'); x.forEach((y, i) => walk(y, k + '[' + i + ']')); }
        else Object.keys(x).forEach((kk) => walk(x[kk], kk));
    };
    walk(v, '');
    return out;
}

/**
 * Subscribe to LIVE (signals: ctx.signals; db: the catalog, for the instance ids). onUpdate() on every value.
 * Returns { items: [{ iface, name, inst, res, error, n, at, value, seen: [{ at, text }] }], stop() }.
 */
function live(signals, db, log, onUpdate) {
    const items = [], subs = [];
    let stopped = false, logged = 0;
    LIVE.forEach((s) => s.names.forEach((name) => items.push({ iface: s.iface, name, control: !!s.control, only: s.only || null, inst: null, res: null, error: null, tries: [], n: 0, at: 0, value: undefined, seen: [] })));
    const got = (it, v) => {
        if (stopped) return;
        it.value = v; it.n++; it.at = Date.now();
        const p = it.only ? pairs(v, 2000).filter((x) => it.only.test(x)).slice(0, 60) : pairs(v, 60), text = p.join('  ');
        if (!it.seen.length || it.seen[it.seen.length - 1].text !== text) {
            it.seen.push({ at: it.at, text, p });
            if (it.seen.length > HISTORY) it.seen.shift();
            if (log && logged++ < 400) log.info('probe live: ' + it.iface + '.' + it.name + ' = ' + text.slice(0, 600));
        }
        onUpdate();
    };
    (async () => {
        for (const s of LIVE) {
            // (0.88.4) only the instances our own config lists (the catalog lists none; 0.88.3 tried 1-4 and showed the
            // last one's refusal over the first one's result): each one's result kept, for the page
            const mine = items.filter((it) => it.iface === s.iface);
            const insts = typeof signals.instances === 'function' ? signals.instances(s.iface) : ['1'];
            for (const inst of insts) {
                if (stopped) return;
                const handlers = {};
                mine.forEach((it) => { handlers[it.name] = (v) => got(it, v); });
                let res;
                try { res = await signals.watch(s.iface, inst, handlers, log); } catch (e) { res = { error: String(e && e.message || e) }; }
                mine.forEach((it) => { it.tries.push({ inst, res, error: res && res.error }); it.res = res; it.error = it.tries.every((t) => t.error) ? res && res.error : null; it.inst = insts.join('/'); it.keys = Object.keys(entryOf(db, s.iface) || {}); });
                if (log) log.info('probe live: ' + s.iface + ' instance ' + inst + ': ' + (res && res.error ? res.error : 'subscribed'));
                if (res && !res.error) subs.push(res);
            }
            onUpdate();
        }
    })();
    return {
        items,
        stop() { stopped = true; subs.forEach((r) => { try { r.shutdown(); } catch (e) { /* gone */ } }); },
    };
}

/** Every field, event and method of an interface (with what an event or method carries), for SHOW_ALL */
function every(db, id) {
    const e = entryOf(db, id);
    if (!e) return ['    not in this car\'s catalog'];
    const out = [];
    const names = (o) => { const n = []; const w = (x, d) => { if (!x || typeof x !== 'object' || d > 6) return; Object.keys(x).forEach((k) => { if (k === 'name' && typeof x[k] === 'string') n.push(x[k]); else w(x[k], d + 1); }); }; w(o, 0); return n; };
    Object.keys(e).forEach((sec) => {
        const v = e[sec];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            Object.keys(v).forEach((k) => {
                const inner = names(v[k]).filter((n) => n !== k);
                out.push('    ' + sec + '.' + k + (inner.length ? ': ' + inner.join(', ') : ''));
            });
        } else out.push('    ' + sec + ' = ' + (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(', ') : String(v)).slice(0, 200));
    });
    return out;
}

/** The page's live lines: each source and its value (and the values before it), then SHOW_ALL's fields */
function liveLines(L, db) {
    if (!L) return [];
    const now = Date.now(), ago = (t) => { const s = Math.round((now - t) / 1000); return s < 60 ? s + ' s ago' : Math.round(s / 60) + ' min ago'; };
    const hms = (t) => { const d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':'); };
    const chunk = (text, n) => { const out = []; let line = ''; text.split('  ').forEach((p) => { if (line && line.length + p.length + 2 > n) { out.push(line); line = ''; } line += (line ? '  ' : '') + p; }); if (line) out.push(line); return out; };
    const out = ['Live while this is on: cruise off, ready, set, faster, slower, cancel, resume; then look'];
    L.items.forEach((it) => {
        const ok = (it.tries || []).filter((t) => !t.error);
        const state = it.n ? it.n + ' values, ' + ago(it.at) : it.error ? 'error' : ok.length ? (ok.some((t) => t.res && t.res.available) ? 'connected, no value yet' : 'subscribed, car not answering') : 'starting';
        const short = it.iface.split('.').pop();
        out.push((it.control ? 'CONTROL (works on the themes): ' : '') + state + ' · ' + short + (it.name !== short ? '.' + it.name : ''));
        // (0.88.4) each instance tried and how it went, once per interface
        if (it === L.items.find((x) => x.iface === it.iface) && (it.tries || []).length)
            out.push('    ' + it.tries.map((t) => 'instance ' + t.inst + ': ' + (t.error ? t.error.slice(0, 60) : t.res && t.res.available ? 'connected' : 'subscribed')).join('; '));
        // (0.88.5) the control only says whether it answers, not its values
        if (it.control) return;
        if (it.n) chunk(it.seen[it.seen.length - 1].text, 70).slice(0, 10).forEach((l) => out.push('    ' + l));
        // each earlier change: the fields it changed, old -> new (0.50.6; the whole value before, cut at 90)
        const kv = (q) => { const m = {}; (q || []).forEach((x) => { const i = x.indexOf('='); m[i > 0 ? x.slice(0, i) : x] = i > 0 ? x.slice(i + 1) : ''; }); return m; };
        for (let j = it.seen.length - 1; j > 0; j--) {
            const a = kv(it.seen[j - 1].p), b = kv(it.seen[j].p);
            const ch = Object.keys(Object.assign({}, a, b)).filter((k) => a[k] !== b[k]).map((k) => k + ' ' + (a[k] === undefined ? '-' : a[k]) + '>' + (b[k] === undefined ? '-' : b[k]));
            out.push('    ' + hms(it.seen[j].at) + ' changed: ' + (ch.join('  ') || 'nothing').slice(0, 110));
        }
    });
    SHOW_ALL.forEach((id) => { out.push(id.split('.').pop() + ': every field (for the cruise control)'); every(db, id).forEach((l) => out.push(l)); });
    return out;
}

/* ---------------- 0.88.3: step 1 of the hunt, on one page ---------------- */

// (0.88.3, the user: the list was pages long and the three sources had no instance on his G20) the app sorts it out
// itself: which interfaces this car really offers apps (an instance in the catalog, as oapgen puts in the app's own
// someipInterfaces/), and of those, which have a field or event with a cruise name. One page to photograph; the next
// build reads those live. TrafficSignRecognition (it works) shows where a working one keeps its instances.
const APP_ROOT = path.resolve(__dirname, '..', '..');
const WORKS = 'de.bmw.dass.TrafficSignRecognition';
// a few more names than match(): the cruise control's state may say speed with these
const MORE = [['speed', 'wish'], ['speed', 'display'], ['longitudinal', 'control'], ['speed', 'regulation'], ['speed', 'limiter']];
function cruiseName(n) {
    if (match(n)) return true;
    const w = words(n);
    return MORE.some(([a, b]) => w.indexOf(a) >= 0 && w.indexOf(b) >= 0);
}
// the names of an entry's fields, events and methods (a map or a list of { name })
function membersOf(e) {
    const out = [];
    ['fields', 'events', 'broadcasts', 'methods', 'attributes'].forEach((k) => {
        const v = e && e[k];
        if (Array.isArray(v)) v.forEach((x) => { if (x && typeof x === 'object' && typeof x.name === 'string') out.push(x.name); else if (typeof x === 'string') out.push(x); });
        else if (v && typeof v === 'object') Object.keys(v).forEach((n) => out.push(n));
    });
    return out;
}
// our own config's "instances" (what the error message names), for one interface
function ownInstances(iface) {
    try {
        const c = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'someipInterfaces', iface.replace(/\./g, '_') + '.json'), 'utf8'));
        const v = c.instances !== undefined ? c.instances : c.interface && c.interface.instances;
        return v === undefined ? 'no "instances" (keys ' + Object.keys(c).slice(0, 6).join(', ') + ')' : JSON.stringify(v).slice(0, 60);
    } catch (e) { return e.code === 'ENOENT' ? 'no config file' : 'unreadable'; }
}

function hunt(db) {
    const ifs = (db && db.interfaces) || {}, ids = Array.isArray(ifs) ? ifs.map((x, i) => (x && (x.id || x.name)) || String(i)) : Object.keys(ifs);
    const found = [];
    ids.forEach((id) => {
        const e = entryOf(db, id), inst = instancesOf(e);
        const hits = membersOf(e).filter(cruiseName);
        if (!hits.length && !cruiseName(id.split('.').pop())) return;
        // (0.88.4) the catalog lists no instance for any interface, not even the speed limit's, which works: all count
        found.push({ id, inst, hits });
    });
    const short = (id) => id.split('.').pop();
    const we = entryOf(db, WORKS);
    const out = ['Cruise control: what this car offers apps (photo this page)',
        ids.length + ' interfaces; ' + found.length + ' have cruise names:'];
    found.slice(0, 5).forEach((f) => out.push('  ' + short(f.id) + ': ' + (f.hits.join(', ') || 'its name').slice(0, 110)));
    if (found.length > 5) out.push('  and ' + (found.length - 5) + ' more: ' + found.slice(5).map((f) => short(f.id)).join(', ').slice(0, 120));
    if (!found.length) out.push('  none');
    out.push('Works, for comparison: ' + short(WORKS) + ' catalog keys ' + Object.keys(we || {}).join(', ').slice(0, 80) + '; instances ' + (instancesOf(we).join('/') || 'none listed'));
    out.push('Our configs: ' + short(WORKS) + ' ' + ownInstances(WORKS) + '; ' + LIVE.filter((x) => !x.control).map((x) => short(x.iface) + ' ' + ownInstances(x.iface)).join('; '));
    return out;
}

function run(log, dataDir, done) {
    const tryAt = (i) => {
        if (i >= PATHS.length) { done({ error: 'not found at ' + PATHS.join(', ') }); return; }
        fs.readFile(PATHS[i], 'utf8', (err, text) => {
            if (err) { if (i + 1 < PATHS.length) tryAt(i + 1); else done({ error: err.code === 'EACCES' ? 'no permission to read ' + PATHS[i] : String(err.message || err) }); return; }
            let r;
            let db;
            try { db = JSON.parse(text); r = search(db); } catch (e) { done({ error: 'unreadable: ' + e.message }); return; }
            r.file = PATHS[i]; r.db = db;
            // 0.48.0: the cruise candidates' fields, and the instances of what is read live, for the log and probe.txt
            r.hunt = hunt(db);
            const all = r.hunt.concat(lines(r)).concat(SHOW_ALL.map((id) => [id + ':'].concat(every(db, id))).reduce((a, b) => a.concat(b), []),
                LIVE.map((x) => x.iface + ' instances: ' + (instancesOf(entryOf(db, x.iface)).join(', ') || 'none listed')));
            if (log) { log.info('probe: ' + PATHS[i] + ' (' + Math.round(text.length / 1024) + ' KiB)'); all.forEach((l) => log.info('probe: ' + l)); }
            // the whole list, for a USB stick or the logs page: data/probe.txt
            try { if (dataDir) fs.writeFileSync(path.join(dataDir, 'probe.txt'), all.join('\n') + '\n'); } catch (e) { /* read-only: the log has it */ }
            done(r);
        });
    };
    tryAt(0);
}

module.exports = { search, lines, run, hunt, match, words, live, liveLines, instancesOf, pairs, every, LIVE, SHOW_ALL };

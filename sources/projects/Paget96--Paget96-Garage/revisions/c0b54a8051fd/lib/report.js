// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * report.js - "Send a report" in every Paget96 Garage app (owner, 2026-11-26 19:41 and 19:43, variant A).
 *
 * The car needs no internet and no account: the app shows a QR code with a GitHub "new issue" link whose title and
 * body are already filled in, and the user's phone opens it and sends it from his own GitHub account. Before
 * anything, a screen shows exactly what the link will carry, line by line (lib/ui.js reportPage).
 *
 * What goes in (and nothing else):
 *   the app: name, version, id
 *   iDrive: from the screen the renderer reports (1920 x 720 is iDrive 7, 2880 x 960 is iDrive 8), else "not known"
 *   the head unit's firmware: /etc/os-release-id-dlt (e.g. "BMW MGU P18_23w44.2-1-3 mgu-high"), else os-release
 *   the engine as the app found it on this car (engine.json in the app's data folder, lib/engine.js), never a guess
 *   the settings that differ from their defaults (the rest are default)
 *   the last warnings and errors of the app's log, short (times, levels, the first line of each), a VIN masked
 *   the VIN only when the user ticks it (and only an app that read it from the car can offer it)
 *   the app's own report, when it has one (extra.details: Health its faults, battery, service and tyres), in the
 *   same lines it shows on its own pages, each cleaned and cut like the rest: one format for every app
 * Never: a location, the phone, contacts, names, the full log.
 *
 * The link has to stay small enough for a phone camera to read the code from the car's screen: version 15 at most
 * (77 modules), version 18 (89 modules) when the app has lines of its own that would be cut. The log lines are dropped
 * first, oldest first, until it fits; the car facts never are, and the body says when the log was shortened.
 *
 *   const R = require('./garage_report');               // lib/report.js in the repo
 *   const rep = R.forApp(ctx, { vin: () => vin });     // in start(); then rep.open() from the Settings page
 *   rep.facts, rep.built ({ title, lines, url, qr }), rep.step ('explain' | 'qr'), rep.vin (ticked)
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
function lib(name) {
    try { return require('./garage_' + name); }       // inside a built app
    catch (e) { return require('./' + name); }         // in the repo (tests, tools)
}
const QR = lib('qr');

const NEW_ISSUE = 'https://github.com/Paget96/Paget96-Garage/issues/new';
// the issue form (.github/ISSUE_TEMPLATE/report.yml): the link fills its "report" field, and the form asks for what
// happened and the QR log's photos; blank issues are off, so every issue carries a report (owner 2026-12-15)
const FORM = 'report.yml', FIELD = 'report';
const MAX_VERSION = 15;          // 77 modules: what a phone camera reads reliably from the car's screen
// with lines of the app's own that version 15 would cut: three Lights reports from an XM (2026-12-16) came with all 14
// of them left out, the drive mode asked for among them, while the perf line took the room
const MAX_OWN_VERSION = 18;      // 89 modules: four pixels each on the 720 pixel screen, as version 15 has (20 would have three)
const OWN_KEEP = 6;              // the app's own first lines that go before the perf and reads lines
const LOG_LINES = 6;             // the newest warnings and errors offered at most
const LINE_MAX = 90;             // characters a body line keeps (the screen shows each on one line)
const DETAIL_LINES = 14;         // the app's own report lines offered at most
const VIN_RE = /\b[A-HJ-NPR-Z0-9]{17}\b/g;

/* ---------- what the app knows ---------- */

/** iDrive generation from the screen size the renderer reports, or null. */
function idriveOf(screen) {
    if (!screen || !screen.w) return null;
    if (screen.w === 1920 && screen.h === 720) return 'iDrive 7';
    if (screen.w === 2880 && screen.h === 960) return 'iDrive 8';
    return 'screen ' + screen.w + ' x ' + screen.h;
}

/** The head unit's firmware line, from the files it keeps (read only), or null. */
function firmwareOf(fs, etc) {
    etc = etc || '/etc';
    try {
        const t = String(fs.readFileSync(etc + '/os-release-id-dlt', 'utf8')).split('\n')[0].trim();
        if (t) return t;
    } catch (e) { /* not there */ }
    try {
        const m = /^PRETTY_NAME=["']?([^"'\n]*)/m.exec(String(fs.readFileSync(etc + '/os-release', 'utf8')));
        if (m && m[1].trim()) return m[1].trim();
    } catch (e) { /* not there */ }
    return null;
}

/** The engine in words from facts lib/engine.js found on this car, or null when nothing was found. */
function engineOf(E, facts) {
    if (!facts || !Object.keys(facts).length) return null;
    const p = E.profile(facts), bits = [];
    if (p.fuel) bits.push(p.hybrid ? p.fuel + ' hybrid' : p.fuel);
    if (!p.engine) return bits.concat(['no engine']).join(', ');
    bits.push(p.cylinders ? p.cylinders + ' cylinders' : 'cylinders not found');
    if (p.units === 2) bits.push('two engine units');
    if (facts.index) bits.push('engine unit index ' + facts.index);
    if (p.turbos) bits.push(p.turbos === 2 ? 'two turbos' : 'one turbo');
    if (p.filter) bits.push(E.filterName(p));
    return bits.join(', ');
}

/** Settings that differ from their defaults: [[key, value]] in the order of the app's list. */
function changedSettings(schema, get) {
    const out = [];
    (schema || []).forEach((s) => {
        if (!s || !s.key || s.key.charAt(0) === '_') return;
        const v = get(s.key);
        if (v === undefined || v === null || String(v) === String(s.default)) return;
        out.push([s.key, v]);
    });
    return out;
}

/** Text without control characters, a VIN masked, cut to n characters. */
function clean(s, n) {
    let t = String(s == null ? '' : s).replace(/[\x00-\x1f\x7f]/g, ' ').replace(VIN_RE, '<VIN>').replace(/\s+/g, ' ').trim();
    if (n && t.length > n) t = t.slice(0, n - 3).replace(/\s+\S*$/, '') + '...';
    return t;
}

/**
 * A stack line's place as "file.js:line" ("    at f (/data/apps/x/main.js:120:7)" -> "main.js:120"), or null for
 * any other line and for Node's own frames (node:..., internal/..., a name without a folder such as events.js).
 */
function frameOf(ln) {
    const m = /^\s+at (?:.*?\()?([^()\s]+?):(\d+):\d+\)?\s*$/.exec(String(ln));
    if (!m || /^(node:|internal[\/\\])/.test(m[1]) || !/[\/\\]/.test(m[1])) return null;
    return m[1].replace(/^.*[\/\\]/, '') + ':' + m[2];
}

/**
 * The app log's warnings and errors: { warn, error, lines: ['hh:mm ERROR text (at main.js:120, model.js:40)', ...]
 * (newest last, at most max) }. Lines are "<ISO time> <LEVEL> <text>" (kit/mgu.js fileLog); of a stack's further
 * lines (no time) only the first two places in the app's files are kept, on the error's line.
 */
function logSummary(text, max) {
    const out = { warn: 0, error: 0, lines: [], groups: [] };
    const groups = Object.create(null);
    let err = null;      // the error line a stack's first frames are added to: { i, line, at: [] }
    String(text || '').split('\n').forEach((ln) => {
        const m = /^(\d{4}-\d\d-\d\dT(\d\d:\d\d):\d\d(?:\.\d+)?Z?) (\w+) (.*)$/.exec(ln);
        if (!m) {
            // where it failed (F348): the first two frames of the app's own code, as "main.js:120"
            const at = err && err.at.length < 2 ? frameOf(ln) : null;
            if (at) { err.at.push(at); out.lines[err.i] = err.line + ' (at ' + err.at.join(', ') + ')'; if (!err.g.at) err.g.at = err.at.join(', '); }
            return;
        }
        err = null;
        if (!/^(WARN|ERROR|FATAL|SDK_WARN|SDK_ERROR)$/.test(m[3])) return;
        const bad = m[3] !== 'WARN' && m[3] !== 'SDK_WARN';
        if (bad) out.error++; else out.warn++;
        const line = m[2] + ' ' + (bad ? 'ERROR' : 'WARN') + ' ' + clean(m[4], 56);
        out.lines.push(line);
        // the same trouble again (numbers, codes and times aside) counts in its group: one line says "41x" instead of
        // the newest six of one kind hiding the rest (owner 2026-12-15: "da daje vise informacija")
        const key = (bad ? 'E ' : 'W ') + kindOf(m[4]);
        let g = groups[key];
        if (!g) g = groups[key] = { n: 0, bad: bad, first: m[2], text: clean(m[4], 64), at: null };
        g.n++; g.last = m[2];
        if (bad) err = { i: out.lines.length - 1, line: line, at: [], g: g };
    });
    out.lines = out.lines.slice(-(max || LOG_LINES));
    out.groups = Object.keys(groups).map((k) => groups[k]).sort((a, b) => (b.bad - a.bad) || (b.n - a.n));
    return out;
}
/** A log line's kind: its text with numbers, hex bytes, codes and quoted values made one sign, so repeats group. */
function kindOf(text) {
    return String(text || '').replace(VIN_RE, '<VIN>').replace(/\b0x[0-9a-f]+\b/gi, '#').replace(/\b[0-9A-F]{2}(?: [0-9A-F]{2})+\b/g, '##')
        .replace(/\b[0-9A-F]{4,8}\b/g, '#').replace(/-?\d+(?:\.\d+)?/g, '#').replace(/'[^']*'|"[^"]*"/g, '\'\'').replace(/\s+/g, ' ').trim().slice(0, 80);
}
/** A group's line: "41x 17:35 ERROR text (at main.js:120)", the time its last one came. */
function groupLine(g) {
    return (g.n > 1 ? g.n + 'x ' : '') + g.last + ' ' + (g.bad ? 'ERROR ' : 'WARN ') + g.text + (g.at ? ' (at ' + g.at + ')' : '');
}

/* ---------- how the app ran: sampled while it runs (owner 2026-12-15: what is slow, what lags, what uses memory) ---------- */

const PERF_MS = 20000, PERF_KEEP = 90, LAG_MS = 250, LAG_SLOW = 200;
const perf = { started: 0, samples: [], lagMax: 0, lagWin: 0, lagSlow: 0, display: null, timers: [] };
/** Starts the sampler once per app (forApp): every 20 s the frames, the event loop's worst lateness, memory and load. */
function watch(display) {
    if (display) perf.display = display;
    if (perf.started) return;
    perf.started = Date.now();
    let next = Date.now() + LAG_MS;
    const lag = setInterval(() => {
        const now = Date.now(), late = Math.max(0, now - next);
        next = now + LAG_MS;
        if (late > perf.lagWin) perf.lagWin = late;
        if (late > perf.lagMax) perf.lagMax = late;
        if (late >= LAG_SLOW) perf.lagSlow++;
    }, LAG_MS);
    // (in a guard: a throw in a timer would end the app; a missed sample is only a gap)
    const take = setInterval(() => { try { sample(); } catch (e) { /* the next one */ } }, PERF_MS);
    [lag, take].forEach((t) => { if (t.unref) t.unref(); });
    perf.timers = [lag, take];
}
function sample() {
    const os = require('os'), m = process.memoryUsage(), g = perf.display && perf.display.gpu, st = g && g.stats;
    perf.samples.push({ t: Date.now(), rss: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576),
        fps: st ? st.fps : null, avg: st ? st.avgUs / 1000 : null, max: st && st.maxUs ? st.maxUs / 1000 : null,
        lag: perf.lagWin, load: os.loadavg ? os.loadavg()[0] : null });
    perf.lagWin = 0;
    if (perf.samples.length > PERF_KEEP) perf.samples.shift();
}
const range = (xs) => { const v = xs.filter((x) => x != null); return v.length ? { lo: Math.min.apply(null, v), hi: Math.max.apply(null, v), avg: v.reduce((a, b) => a + b, 0) / v.length } : null; };
/** One line: "32 min: fps 12 to 55 (avg 47), frame worst 38 ms, loop late up to 420 ms (3 times over 200), memory 98 to 129 MB, heap 45 MB" */
function perfLine() {
    if (!perf.started) return null;
    sample();
    const S = perf.samples, fps = range(S.map((x) => x.fps)), mx = range(S.map((x) => x.max)), rss = range(S.map((x) => x.rss));
    const min = Math.round((Date.now() - perf.started) / 60000), bits = [min + ' min'];
    if (fps) bits.push('fps ' + fps.lo + ' to ' + fps.hi + ' (avg ' + Math.round(fps.avg) + ')');
    if (mx) bits.push('frame worst ' + Math.round(mx.hi) + ' ms');
    bits.push('loop late up to ' + perf.lagMax + ' ms' + (perf.lagSlow ? ' (' + perf.lagSlow + ' times over ' + LAG_SLOW + ')' : ''));
    if (rss) bits.push('memory ' + rss.lo + ' to ' + rss.hi + ' MB, heap ' + S[S.length - 1].heap + ' MB');
    return bits.join(', ');
}
const hex = (n, w) => ('000' + Number(n).toString(16).toUpperCase()).slice(-(w || 2));
/** The units in trouble first: "12 812 ok 37 refused 4 silent avg 42 max 380 ms (F1A0); 40 ..." or null with no reads. */
function readsLine(full) {
    let Reads = null;
    try { Reads = lib('reads'); } catch (e) { return null; }
    const per = {};
    (Reads.Reader.all || []).forEach((rd) => Object.keys(rd.timing || {}).forEach((u) => {
        const a = rd.timing[u], p = per[u] || (per[u] = { ok: 0, refused: 0, silent: 0, ms: 0, max: 0, maxIds: null });
        p.ok += a.ok; p.refused += a.refused; p.silent += a.silent; p.ms += a.ms;
        if (a.max > p.max) { p.max = a.max; p.maxIds = a.maxIds; }
    }));
    const units = Object.keys(per);
    if (!units.length) return null;
    const bad = (p) => p.silent * 3 + p.refused + p.max / 500;
    units.sort((a, b) => bad(per[b]) - bad(per[a]));
    const one = (u) => {
        const p = per[u], n = p.ok + p.refused + p.silent;
        return hex(u) + ' ' + p.ok + ' ok' + (p.refused ? ' ' + p.refused + ' refused' : '') + (p.silent ? ' ' + p.silent + ' silent' : '') +
            ' avg ' + Math.round(p.ms / Math.max(1, n)) + ' max ' + Math.round(p.max) + ' ms' + (p.maxIds ? ' (' + p.maxIds.map((i) => hex(i, 4)).join(' ') + ')' : '');
    };
    return (full ? units : units.slice(0, 3)).map(one).join('; ') + (!full && units.length > 3 ? '; ' + (units.length - 3) + ' more' : '');
}
/** How long the app took to start and to open (kit/runtime/starts.js): "AUTOSTART 41 s after the unit, node 900 ... ms". */
let starts = null;
function startLine() { try { return starts && starts.line ? starts.line() : null; } catch (e) { return null; } }
/**
 * Everything the report knows, for the QR log's codes (kit/runtime/qrlog.js): every sample, every unit, every kind of
 * warning and error. A photo of those codes carries what the issue link has no room for.
 */
function diagText(logText) {
    const L = ['== diagnostics ' + new Date().toISOString().slice(0, 16) + 'Z'];
    const pl = perfLine();
    if (pl) L.push('perf ' + pl);
    // the last runs: how long each took to start and to open, and how the one before ended
    try { (starts && starts.line ? starts.list().slice(0, 8) : []).forEach((e) => L.push('start ' + e.kind + ', ' + starts.line(e) + (e.end ? ', ' + e.end.why : ''))); } catch (e) { /* none */ }
    perf.samples.forEach((x) => L.push('perf ' + new Date(x.t).toISOString().slice(11, 16) + ' fps ' + (x.fps == null ? '-' : x.fps) +
        ' frame ' + (x.avg == null ? '-' : x.avg.toFixed(1)) + '/' + (x.max == null ? '-' : Math.round(x.max)) + ' ms lag ' + x.lag +
        ' ms rss ' + x.rss + ' heap ' + x.heap + ' MB load ' + (x.load == null ? '-' : x.load.toFixed(1))));
    const rl = readsLine(true);
    if (rl) rl.split('; ').forEach((x) => L.push('reads ' + x));
    if (logText != null) {
        const lg = logSummary(logText, LOG_LINES);
        L.push('log ' + lg.error + ' errors, ' + lg.warn + ' warnings, ' + lg.groups.length + ' kinds');
        lg.groups.forEach((g) => L.push('kind ' + groupLine(g)));
    }
    return L.join('\n');
}

/* ---------- the issue ---------- */

/**
 * The facts a report carries. o = { spec (app.json), get(key) (a setting), screen, firmware, engine (words or null),
 * logText, vin }.
 */
function collect(o) {
    const spec = o.spec || {};
    return {
        app: (spec.title || spec.name || spec.id || 'app') + ' ' + (spec.version || '?') + ' (' + (spec.id || '?') + ')',
        name: spec.title || spec.name || spec.id || 'app',
        version: spec.version || '?',
        idrive: idriveOf(o.screen),
        firmware: o.firmware || null,
        engine: o.engine || null,
        changed: changedSettings(spec.settings, o.get || (() => undefined)),
        log: logSummary(o.logText, LOG_LINES),
        vin: o.vin && /^[A-HJ-NPR-Z0-9]{17}$/.test(o.vin) ? o.vin : null,
        display: o.display ? clean(o.display, 300) : null,
        page: o.page ? clean(o.page, 220) : null,
        details: detailsOf(o.details),
        perf: o.perf ? clean(o.perf, 200) : null,
        reads: o.reads ? clean(o.reads, 200) : null,
        start: o.start ? clean(o.start, 160) : null,
    };
}

/** The app's own report lines (an array or a text), cleaned, empty ones dropped, at most DETAIL_LINES. */
function detailsOf(d) {
    if (!d) return [];
    const list = Array.isArray(d) ? d : String(d).split('\n');
    return list.map((x) => clean(x, LINE_MAX)).filter((x) => x).slice(0, DETAIL_LINES);
}

/** The firmware's short name: the train in the line (e.g. P18_23w44.2-1-3), else the line. */
function firmwareShort(fw) {
    const m = /\b[A-Z]\d\d_\d\dw\d\d[\w.\-]*/.exec(String(fw || ''));
    return m ? m[0] : clean(fw || '', 40);
}

/**
 * The body's lines for these facts: logN log lines (the newest), the VIN only when vin is true. Short on purpose:
 * every byte makes the code bigger, and a colon or a comma takes three in a link.
 */
function bodyLines(f, opts) {
    opts = opts || {};
    const L = [];
    // (what happened has its own field in the form)
    L.push('App: ' + f.name + ' ' + f.version);
    L.push((f.idrive || 'iDrive not known') + ', firmware ' + (f.firmware ? firmwareShort(f.firmware) : 'not known'));
    L.push('Engine: ' + (f.engine || 'not found yet'));
    // lean: the display and whole page lines left out, so the app's own report fits (GitHub issue #5, 2026-12-13: the
    // Lights search lines all left out while the display line took the room)
    if (f.display && !opts.lean) L.push('Display: ' + f.display);
    if (f.page && !opts.lean) L.push('Whole page: ' + f.page);
    if (opts.vin && f.vin) L.push('VIN: ' + f.vin);
    // how the app ran since it started (perf: frames, the event loop's worst wait, memory then and now) and how the car's
    // units answered (reads): what is slow, what fails (owner 2026-12-15)
    if (f.start && !opts.noRun) L.push('Start: ' + f.start);
    if (f.perf && !opts.noRun) L.push('Perf: ' + f.perf);
    if (f.reads && !opts.noRun) L.push('Reads: ' + f.reads);
    const set = f.changed.map((c) => c[0] + '=' + c[1]).join(', ');
    L.push('Settings: ' + (set ? clean(set, LINE_MAX - 10) : 'all default'));
    const det = f.details || [], dn = opts.detailN == null ? det.length : Math.min(opts.detailN, det.length);
    if (det.length) {
        L.push(f.name + ' report' + (dn < det.length ? ' (' + (det.length - dn) + ' lines left out to fit)' : '') + ':');
        det.slice(0, dn).forEach((x) => L.push('  ' + x));
    }
    const lg = f.log, gs = lg.groups && lg.groups.length ? lg.groups : null, all = gs ? gs.length : lg.lines.length;
    const n = opts.logN == null ? all : Math.min(opts.logN, all);
    if (!lg.warn && !lg.error) L.push('Log: no warnings or errors');
    else {
        L.push('Log: ' + lg.error + (lg.error === 1 ? ' error, ' : ' errors, ') + lg.warn + (lg.warn === 1 ? ' warning' : ' warnings') +
            (gs ? ' of ' + gs.length + (gs.length === 1 ? ' kind' : ' kinds') : '') +
            (n < all ? (n ? (gs ? ' (the ' + n + ' most, shortened to fit)' : ' (the newest ' + n + ', shortened to fit)') : ' (lines left out to fit)') : ''));
        if (gs) gs.slice(0, n).forEach((g) => L.push(groupLine(g)));
        else lg.lines.slice(lg.lines.length - n).forEach((x) => L.push(x));
    }
    return L;
}

/**
 * URL encoding for a query value: spaces as "+", the rest percent encoded (UTF-8), but for the colon, comma, equals sign
 * and slash, which a query may carry as they are (RFC 3986, 3.4): two bytes less each.
 */
function enc(s) { return encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%3D/g, '=').replace(/%2F/g, '/'); }
function urlFor(title, lines) {
    return NEW_ISSUE + '?template=' + FORM + '&title=' + enc(title) + '&' + FIELD + '=' + enc(lines.join('\n'));
}
function titleOf(f) { return 'Report from ' + f.name + ' ' + f.version; }

/**
 * The report as the code will carry it: { title, lines, url, qr, ecl, logN, trimmed }, version 15 at most (18 when the
 * app's own lines would be cut). Level M when it all fits, else level L; log lines go first (the oldest first), the car
 * facts never.
 */
function build(f, opts) {
    opts = opts || {};
    const title = titleOf(f), all = f.log.groups && f.log.groups.length ? f.log.groups.length : f.log.lines.length, dAll = (f.details || []).length;
    // level M when everything fits it (it reads through glare better), else level L with the newest log lines it holds,
    // then the app's own report from its end (its first lines say the most), the car facts never
    const tries = [['M', all, dAll]];
    for (let n = all; n >= 0; n--) tries.push(['L', n, dAll]);
    // the app's own lines before the display and whole page lines (they say the most about what went wrong)
    if (dAll && (f.display || f.page)) for (let n = all; n >= 0; n--) tries.push(['L', n, dAll, true]);
    // then a bigger code, its own last lines, how the app ran (perf, reads), and only then its own first lines
    if (dAll) {
        for (let n = all; n >= 0; n--) tries.push(['L', n, dAll, true, MAX_OWN_VERSION]);
        for (let d = dAll - 1; d >= Math.min(OWN_KEEP, dAll); d--) tries.push(['L', 0, d, true, MAX_OWN_VERSION]);
        for (let d = dAll; d >= 0; d--) tries.push(['L', 0, d, true, MAX_OWN_VERSION, true]);
    }
    for (let i = 0; i < tries.length; i++) {
        const ecl = tries[i][0], n = tries[i][1], d = tries[i][2];
        const lean = !!tries[i][3], max = tries[i][4] || MAX_VERSION, noRun = !!tries[i][5];
        const lines = bodyLines(f, { vin: opts.vin, logN: n, detailN: d, lean: lean, noRun: noRun }), url = urlFor(title, lines);
        if (Buffer.byteLength(url, 'utf8') <= QR.capacity(max, ecl)) {
            return { title: title, lines: lines, url: url, ecl: ecl, logN: n, detailN: d, lean: lean, trimmed: n < all || d < dAll || lean || noRun, qr: QR.encode(url, { ecl: ecl, maxVersion: max }) };
        }
    }
    // the facts alone do not fit at version 15 (cannot happen with the lines cut as they are): the smallest code there is
    const lines = bodyLines(f, { vin: opts.vin, logN: 0, detailN: 0 }), url = urlFor(title, lines);
    return { title: title, lines: lines, url: url, ecl: 'L', logN: 0, detailN: 0, trimmed: all > 0 || dAll > 0, qr: QR.encode(url, { ecl: 'L' }) };
}

/* ---------- the log page ---------- */

const LOG_VIEW = 200;            // the newest entries the Log page keeps
/**
 * The app log for the Log page (owner, 2026-11-27 01:34): every entry, newest first, [{ ms, level, text }] with level
 * 'info' | 'warn' | 'error'. Lines are "<ISO time> <LEVEL> <text>"; a stack's further lines (no time) are dropped,
 * a VIN masked, each text cut to 160 characters.
 */
function logEntries(text, max) {
    const out = [];
    String(text || '').split('\n').forEach((ln) => {
        const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z?) (\S+) (.*)$/.exec(ln);
        if (!m) return;
        const ms = Date.parse(m[1]);
        if (!(ms > 0)) return;
        const lv = /ERROR|FATAL/.test(m[2]) ? 'error' : /WARN/.test(m[2]) ? 'warn' : 'info';
        out.push({ ms: ms, level: lv, text: clean(m[3], 160) });
    });
    return out.slice(-(max || LOG_VIEW)).reverse();
}

/* ---------- the flow an app keeps ---------- */

/**
 * The state of the report screens. gather() returns the facts' sources (collect()'s argument) at the moment the
 * user opens it. Steps: 'explain' (what goes in, Make QR code or Cancel) and 'qr' (the code and how to send it).
 * active() is false once the page was not drawn for a while (the user left Settings), so it opens fresh next time.
 */
class Flow {
    constructor(gather, logFiles) {
        this.gather = gather;
        this.logFiles = logFiles || null;      // () -> [older file, newer file] of the app log
        this.log = null;                       // the Log page: { entries, only ('all' | 'problems'), page }
        this.isOpen = false;
        this.step = 'explain';
        this.vin = false;
        this.seen = 0;
        this.facts = null;
        this.built = null;
    }
    open() {
        this.facts = collect(this.gather());
        this.vin = false;
        this.step = 'explain';
        this.built = build(this.facts, { vin: false });
        this.isOpen = true;
        this.seen = Date.now();
    }
    active() { return this.isOpen && Date.now() - this.seen < 1500; }
    drawn() { this.seen = Date.now(); }
    toggleVin() { this.vin = !this.vin && !!(this.facts && this.facts.vin); this.built = build(this.facts, { vin: this.vin }); }
    makeQr() { this.step = 'qr'; }
    back() { if (this.step === 'qr') this.step = 'explain'; else this.close(); }
    /** The Log page: the app log read now, newest first. */
    openLog() {
        const fs = require('fs');
        let text = '';
        (this.logFiles ? this.logFiles() : []).forEach((f) => { try { text += fs.readFileSync(f, 'utf8'); } catch (e) { /* none yet */ } });
        this.log = { entries: logEntries(text), only: this.log ? this.log.only : 'all', page: 0 };
        this.step = 'log'; this.isOpen = true; this.seen = Date.now();
    }
    /** Empties the app log (both files); the page shows it empty. */
    clearLog() {
        const fs = require('fs');
        (this.logFiles ? this.logFiles() : []).forEach((f) => { try { fs.writeFileSync(f, ''); } catch (e) { /* not there */ } });
        if (this.log) { this.log.entries = []; this.log.page = 0; }
    }
    close() { this.isOpen = false; this.step = 'explain'; }
}

/**
 * A Flow for an app: reads what it needs from ctx (spec, settings, the data folder, the log, the renderer's screen).
 * extra = { vin() (the VIN the app read from the car, or null), engineFacts() (else engine.json in the data folder),
 *   details() (the app's own report: lines or a text, or null) }.
 */
function forApp(ctx, extra) {
    extra = extra || {};
    const fs = require('fs'), path = require('path');
    const E = lib('engine');
    const logFiles = () => { const f = path.join(ctx.dataDir || '.', ((ctx.spec || {}).id || 'app') + '.log'); return [f + '.1', f]; };
    watch(ctx.display);
    starts = ctx.starts || null;
    // the QR log's codes (kit/runtime/qrlog.js) end with these diagnostics: one hook a process, the app's own
    process.__p96Diag = () => { let t = ''; logFiles().forEach((f) => { try { t += fs.readFileSync(f, 'utf8'); } catch (e) { /* none yet */ } }); return diagText(t); };
    return new Flow(() => {
        const spec = ctx.spec || {};
        let logText = '';
        const file = path.join(ctx.dataDir || '.', (spec.id || 'app') + '.log');
        [file + '.1', file].forEach((f) => { try { logText += fs.readFileSync(f, 'utf8'); } catch (e) { /* none yet */ } });
        let facts = null;
        try { facts = extra.engineFacts ? extra.engineFacts() : null; } catch (e) { facts = null; }
        if (!facts) { try { facts = JSON.parse(fs.readFileSync(path.join(ctx.dataDir || '.', 'engine.json'), 'utf8')).facts || null; } catch (e) { facts = null; } }
        const d = ctx.display, screen = d && d.gpu && d.gpu.ready ? d.gpu.screen : null;
        let vin = null;
        try { vin = extra.vin ? extra.vin() : null; } catch (e) { vin = null; }
        // how the page is drawn (the renderer's mode, its box, the placement, the HMI's back column ours or not): what a
        // report needs for a layout or a black screen on the car (2026-12-04)
        let display = null;
        try {
            const g = d && d.gpu, pl = d && d.place;
            const bx = g && (g.mode === 'full' ? g.fullBox : g.embedBox);
            if (g) display = (g.p96 ? 'p96-renderd ' : '') + (g.mode || '?') + (bx ? ' ' + bx.w + 'x' + bx.h + '@' + bx.x + ',' + bx.y : '') +
                (pl ? ', scale ' + pl.scale + ' ox ' + pl.ox + (pl.fullEmbed ? ' whole' : pl.embed ? ' embed' : '') : '') +
                (pl && pl.full ? ', back column ' + (pl.fullEmbed ? 'ours' : 'HMI') : '') + (g.lastError ? ', renderer refused: ' + g.lastError : '') + (g.stats ? ', ' + g.stats.fps + ' fps ' + (g.stats.avgUs / 1000).toFixed(1) + ' ms' + (g.stats.zeroCopy === false ? ' readback' : g.stats.zeroCopy ? ' zero-copy' : '') : '');
        } catch (e) { display = null; }
        let page = null;
        // p96-renderd's whole-screen page: why it is not offered (its template made at install, put in at boot,
        // renderer/systemd/p96-renderd-hmi.sh), read from the files that script leaves (2026-12-04: the car stayed on layer)
        try {
            const ex = (p) => { try { fs.statSync(p); return true; } catch (e) { return false; } };
            const H = '/var/opt/p96-renderd/hmi', F = 'LT_State_A4A_StockExchange.pbw';
            if (ex('/var/opt/p96-renderd')) {
                let strikes = '';
                try { strikes = fs.readFileSync(H + '/strikes', 'utf8').trim(); } catch (e) { strikes = '-'; }
                page = 'made ' + (ex(H + '/' + F) ? 'yes' : 'no') + ', strikes ' + strikes +
                    ', in ' + (ex('/run/mgu-render/hmi-widget/' + F) ? 'yes' : 'no') + ', marker ' + (ex('/run/p96-renderd-hmi/hmi-template') ? 'yes' : 'no') +
                    ', store widgets ' + (ex('/run/mgu-render/hmi-widget') ? 'yes' : 'no');
                // the boot script's own last word (time, why it stopped); none means the unit did not run since install
                let boot = '';
                try { boot = fs.readFileSync(H + '/boot', 'utf8').trim().replace(/^\d+ /, ''); } catch (e) { boot = 'never ran'; }
                page += ', boot: ' + boot;
            }
        } catch (e) { /* none */ }
        // the app's memory, and the head unit's free memory: a black screen from too little memory shows here
        try {
            const os = require('os');
            // available, not free: Linux counts its file cache as used, so free said 55 MB on a head unit with 1.8 GB
            // available (owner 2026-12-04 04:32, the car's own System Manager)
            let avail = null;
            try { const m = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8')); if (m) avail = Number(m[1]) * 1024; } catch (e) { avail = null; }
            const load = os.loadavg ? os.loadavg()[0] : null;
            display = (display ? display + ', ' : '') + 'app ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB, available ' +
                Math.round((avail != null ? avail : os.freemem()) / 1048576) + ' of ' + Math.round(os.totalmem() / 1048576) + ' MB' +
                (load != null ? ', load ' + load.toFixed(1) + ' on ' + os.cpus().length + ' cores' : '') + topCpu(fs);
        } catch (e) { /* none */ }
        let details = null;
        try { details = extra.details ? extra.details() : null; } catch (e) { details = null; }
        let pf = null, rd = null;
        try { pf = perfLine(); } catch (e) { pf = null; }
        try { rd = readsLine(false); } catch (e) { rd = null; }
        return { spec: spec, get: (k) => ctx.settings.get(k), screen: screen, firmware: firmwareOf(fs), engine: engineOf(E, facts), logText: logText, vin: vin, display: display, page: page, details: details, perf: pf, reads: rd, start: startLine() };
    }, logFiles);
}

/**
 * The busiest processes on the head unit, by their average CPU since they started (F106: load 15.7 on 4 cores, and
 * no way to tell which app). ", top: datalog 38%, renderd 22%, hud 9%" or "" where /proc cannot be read.
 */
function topCpu(fs) {
    try {
        const hz = 100, up = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
        const rows = [];
        fs.readdirSync('/proc').forEach((d) => {
            if (!/^\d+$/.test(d)) return;
            try {
                const st = fs.readFileSync('/proc/' + d + '/stat', 'utf8'), r = st.slice(st.lastIndexOf(')') + 2).split(' ');
                const cpu = (Number(r[11]) + Number(r[12])) / hz, age = up - Number(r[19]) / hz;
                if (!(age > 30) || !(cpu > 0)) return;
                let name = st.slice(st.indexOf('(') + 1, st.lastIndexOf(')'));
                const cmd = fs.readFileSync('/proc/' + d + '/cmdline', 'utf8').split('\0').join(' ');
                const m = /p96_[a-z]+|p96-renderd|mgu-renderd|idrive7-renderd|store/.exec(cmd);
                if (m) name = m[0].replace('p96_', '');
                rows.push({ name: name, pct: Math.round(cpu / age * 100) });
            } catch (e) { /* gone, or not ours to read */ }
        });
        rows.sort((a, b) => b.pct - a.pct);
        const top = rows.filter((r) => r.pct >= 2).slice(0, 5);
        return top.length ? ', top: ' + top.map((r) => r.name + ' ' + r.pct + '%').join(' ') : '';
    } catch (e) { return ''; }
}

module.exports = { watch, startLine, perfLine, readsLine, diagText, kindOf, groupLine, frameOf, logEntries, NEW_ISSUE, MAX_VERSION, MAX_OWN_VERSION, idriveOf, firmwareOf, firmwareShort, engineOf, changedSettings, logSummary, clean, collect, detailsOf, bodyLines, urlFor, build, Flow, forApp };

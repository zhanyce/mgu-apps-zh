'use strict';
/**
 * OPF Monitor - the petrol particulate filter (Ottopartikelfilter) of a B48 / B58 / B38 engine, in the look of
 * BMW's own iDrive 7 screens. A fork of sas46's DPF Monitor (diesel), with the diesel-only parts (glow plugs,
 * EGR, the regeneration request) left out: this app only reads (UDS 0x22), it never writes to the car.
 *
 * Pages (the HMI's buttons Overview / Live data / History; tabs in the full-screen layout):
 *   Overview    soot load and filter temperature as bars, the filter drawing with soot, ash, heat and the
 *               pressure difference, the status under it (filter OK / soot load high / regeneration running)
 *   3D VIEW     the filter drawing, large (setting "Show 3D VIEW")
 *   Live data   soot, pressure difference and two temperatures with their last 5 minutes, every other value
 *               as a list (with "show raw replies": every identifier and its reply)
 *   History     regenerations this app has watched, and what the engine unit says about the filter's life
 *
 * A petrol engine unit has no "regeneration running" status of its own: regeneration-status.js infers it
 * from the filter temperature, the overrun fuel cut and the soot mass going down.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');
const { DemoOpf } = require('./demo');
const ID7 = require('./id7');
const { Notifications } = require('./cluster_notifications');
const { BurnWatch, HOT_C } = require('./regeneration-status');
const { drawDpf } = require('./illustration');
const { dmeInfo } = require('./dme');

const W = 1600, H = 520;
const PAGES = ['Overview', 'Live data', 'History'];
const BUTTONS = ['BTN_OVERVIEW', 'BTN_LIVE', 'BTN_HISTORY'];
const FAST = ['soot', 'tIn', 'tBefore', 'dp', 'fuelCut'];                                          // every round
const SLOW = ['sootModel', 'ash', 'load', 'tAfter', 'since', 'ashKm', 'adaptKm', 'dpCorr', 'variant']; // every 5th round
const ALL = FAST.concat(SLOW);
const NAMES = {
    soot: 'Soot mass in the filter', sootModel: 'Soot mass (model)', ash: 'Ash mass (adapted)', load: 'Total load (adapted)',
    dp: 'Pressure difference', tIn: 'Temperature in the filter', tBefore: 'Temperature before the filter',
    tAfter: 'Temperature after the filter', fuelCut: 'Overrun fuel cut', since: 'Engine time since regeneration',
    ashKm: 'Distance until full of ash', adaptKm: 'Last filter adaptation at', dpCorr: 'Pressure model correlation',
    variant: 'DME variant',
};
const UNITS = { soot: 'g', sootModel: 'g', ash: 'g', load: 'g', dp: 'mbar', tIn: '°C', tBefore: '°C', tAfter: '°C', since: 's', ashKm: 'km', adaptKm: 'km' };
const DEFAULT_SCALE = 5;           // g, "Auto (estimate)": the soot bar's full scale until the app has seen more
const TRACE_S = 2, TRACE_N = 900;  // a trace point every 2 s, 30 min
const SPARK_N = 150;               // the history lines: the last 5 min

mgu.run({
    async background(ctx) {
        const { settings, log } = ctx;
        const { setLanguage } = require('./kit/i18n');
        setLanguage(settings.get('language'));
        settings.onChange(key => { if (key === 'language') setLanguage(settings.get(key)); });
        let foreground = false;
        const enabled = () => settings.get('backgroundMonitor') !== false || foreground;
        const canRead = () => enabled() && settings.get('demo') !== 'on' && link.ready && link.available;
        log.info('OPF background monitor initialized (automatic=' + (settings.get('backgroundMonitor') !== false) + ')');
        const cfg = Object.assign({ ecu: 18 }, (ctx.spec.config && ctx.spec.config.opf) || {});
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };   // steady clock (the wall clock jumps at start-up)
        const t0 = mono();
        const cluster = new Notifications(settings, log, mono);
        settings.onChange((k, v) => { if (k === 'clusterTest') { cluster.test(!!v); log.info('cluster: test ' + (v ? 'enabled' : 'disabled') + ' by user'); } });
        cluster.test(settings.get('clusterTest') === true);
        process.on('exit', () => cluster.close());

        /* ---------- what the app remembers (data/opf.json) ---------- */
        const FILE = path.join(ctx.dataDir, 'opf.json');
        let store = { log: [], maxSoot: null };
        try { store = Object.assign(store, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first start */ }
        const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(store)); } catch (e) { log.warn('saving ' + FILE + ': ' + e); } };

        /* ---------- reading the engine unit ---------- */
        const link = new ReadOnlyDiag(ctx.signals, log);
        link.init().catch(e => log.warn('diagnostic init: ' + e));                                   // in the background: the screen must not wait for it
        const rd = new DidReader(link, { ecu: cfg.ecu });
        const live = {}, at = {}, fail = {}, tryAt = {}, logged = {};
        let lastReal = 0;

        /** The reply bytes of a value go to the log the first time it answers and the first time it doesn't. */
        function logRaw(k, c, ok) {
            const key = k + (ok ? ':ok' : ':fail');
            if (logged[key] || !c) return;
            logged[key] = true;
            const r = rd.raws[rd.key(c)];
            log.info('DME ' + k + ' 22 ' + DidReader.label(c) + ': ' + (r ? r.bytes || r.why : '?') + (ok ? ' -> ' + live[k] : ''));
        }

        async function readKey(k) {
            if (k === 'variant' && at.variant && mono() - at.variant < 60000) return;
            const list = cfg[k] || [];
            if (!list.length || !canRead()) return;
            // a value the engine unit refused three times in a row is only asked again once a minute
            if ((fail[k] || 0) >= 3 && mono() - (tryAt[k] || 0) < 60000) return;
            tryAt[k] = mono();
            const v = await rd.value(k, list), c = list[rd.pick[k] || 0];
            if (!enabled()) return;
            if (v === null) { fail[k] = (fail[k] || 0) + 1; logRaw(k, c, false); return; }
            fail[k] = 0; live[k] = v; at[k] = mono(); lastReal = mono();
            logRaw(k, c, true);
        }

        let round = 0, pollTimer = null, wantSlow = false;
        let polling = false, offline = 0, paused = !enabled();
        function schedule(ms) {
            if (pollTimer !== null) clearTimeout(pollTimer);
            pollTimer = setTimeout(poll, ms);
        }
        async function poll() {
            pollTimer = null;
            if (polling) return;
            polling = true;
            try {
                if (canRead()) {
                    // A sleeping DME gets a single probe, not an entire batch of timeouts.
                    const misses = link.stats.missed;
                    const replies = link.stats.replies;
                    if (offline) {
                        fail.soot = 0;
                        await readKey('soot');
                    } else {
                        round++;
                        const keys = round % 5 === 1 || wantSlow ? ALL : FAST;
                        wantSlow = false;
                        for (const k of keys) {
                            if (!canRead()) break;
                            await readKey(k);
                            if (link.stats.missed > misses) break;
                        }
                    }
                    if (link.stats.missed > misses && link.stats.replies === replies) {
                        offline = Math.min(3, offline + 1);
                    } else if (link.stats.replies > replies) {
                        if (offline) { log.info('DME communication restored'); wantSlow = true; }
                        offline = 0;
                    } else if (link.stats.missed > misses) offline = Math.max(1, offline);
                }
            } catch (e) { offline = Math.min(3, offline + 1); log.warn('engine unit poll: ' + e); }
            finally {
                polling = false;
                schedule(!enabled() ? 1000 : offline ? [0, 10000, 20000, 60000][offline] : Math.max(1, settings.get('rate') || 2) * 1000);
            }
        }
        function refreshPolicy() {
            const next = !enabled();
            if (next === paused) return;
            paused = next;
            log.info('OPF monitor ' + (paused ? 'paused (background disabled)' : 'resumed'));
            // Never read stale data as the end of a regeneration after a pause.
            watch.reset();
            Object.keys(at).forEach(k => delete at[k]);
            if (paused) { cluster.testUntil = 0; cluster.update(null, false, false); }
            else { offline = 0; wantSlow = true; if (!polling) schedule(0); }
        }
        settings.onChange(k => { if (k === 'backgroundMonitor') refreshPolicy(); });
        schedule(1500);

        /* ---------- demo (PC preview, emulator, bench unit) ---------- */
        let demo = null, demoVals = null;
        function demoOn() {
            const m = settings.get('demo');
            if (!foreground && m !== 'on' && ctx.app) return false;
            if (m === 'on') return true;
            if (m === 'off') return false;
            // auto: after 8 s at start without one real reply, or 20 s without one later on
            return lastReal ? mono() - lastReal > 20000 : mono() - t0 > 8000;
        }

        /** One snapshot of every value in real units (null = no recent reading). */
        function data() {
            if (demoOn()) {
                if (!demo) demo = new DemoOpf(threshold());
                if (!demoVals) demoVals = demo.sample();
                return Object.assign({ demo: true }, demoVals);
            }
            demo = null; demoVals = null;
            const out = { demo: false };
            const fastMax = Math.max(15000, (settings.get('rate') || 2) * 5000);
            ALL.forEach((k) => { out[k] = at[k] && mono() - at[k] < (FAST.indexOf(k) >= 0 ? fastMax : 120000) ? live[k] : null; });
            if (G.isNum(out.fuelCut)) out.fuelCut = out.fuelCut & 1;                       // 4AD6: bit 0
            return out;
        }
        /** The filter temperature the regeneration watch and the drawing's glow follow. */
        const filterTemp = (d) => (G.isNum(d.tIn) ? d.tIn : d.tBefore);

        /** The soot bar's full scale (g): the setting, else a little above the most the app has seen, at least DEFAULT_SCALE. */
        function threshold() {
            const s = settings.get('sootMax');
            if (s > 0) return s;
            return Math.max(DEFAULT_SCALE, G.isNum(store.maxSoot) ? Math.ceil(store.maxSoot * 1.2) : 0);
        }
        const thresholdSource = () => (settings.get('sootMax') > 0 ? 'set' : 'estimate');

        /* ---------- regenerations, trace (once a second) ---------- */
        const watch = new BurnWatch();
        let snap = data(), lastTrace = 0, watchDemo = null, demoEvents = [], maxSaved = 0;
        const running = () => !!watch.event;
        const trace = [];                               // [mono, soot, tIn, tBefore, dp, demo]
        function record(entry, isDemo) {
            log.info('regeneration ' + entry.result + ': ' + JSON.stringify(entry));
            if (entry.result === 'completed' && !isDemo) cluster.complete();
            const list = isDemo ? demoEvents : store.log;
            list.unshift(entry);
            list.length = Math.min(list.length, 30);
            if (!isDemo) save();
        }
        function tick() {
            if (!enabled()) { snap = data(); return; }
            if (demo) demoVals = demo.sample();
            const d = snap = data();
            if (watchDemo !== d.demo) { watch.reset(); watchDemo = d.demo; }          // switched between demo and the car
            const fresh = d.demo || (link.ready && link.available && G.isNum(d.soot));
            if (fresh) {
                const done = watch.push({ t: mono(), date: Date.now(), soot: d.soot, temp: filterTemp(d), fuelCut: d.fuelCut, since: d.since });
                if (done) record(done, d.demo);
            }
            if (!d.demo && G.isNum(d.soot) && !(d.soot <= store.maxSoot)) {
                store.maxSoot = Math.round(d.soot * 100) / 100;
                if (mono() - maxSaved > 60000) { maxSaved = mono(); save(); }
            }
            try { cluster.update(running() ? 4 : 0, !d.demo && fresh, true); } catch (e) { cluster.close(); log.warn('cluster notification: ' + e); }
            if (mono() - lastTrace >= TRACE_S * 1000) {
                lastTrace = mono();
                trace.push([lastTrace, d.soot, d.tIn, d.tBefore, d.dp, d.demo]);
                while (trace.length > TRACE_N) trace.shift();
            }
        }
        setInterval(tick, 1000);

        /* ---------- units and words ---------- */
        const F = () => settings.get('tempUnit') === 'f';
        const T = (c) => (G.isNum(c) ? (F() ? c * 9 / 5 + 32 : c) : null);
        const tU = () => (F() ? '°F' : '°C');
        // DME readings and stored history stay in kilometres.
        const distanceUnit = () => settings.get('distanceUnit') === 'mi' ? 'mi' : 'km';
        const distance = (km) => (!G.isNum(km) ? null : distanceUnit() === 'mi' ? km / 1.609344 : km);
        const pad2 = (n) => (n < 10 ? '0' : '') + n;
        const dur = (s) => (G.isNum(s) ? Math.floor(s / 60) + ':' + pad2(Math.floor(s % 60)) : '--');
        const date = (ms) => { const d = new Date(ms); return d.getFullYear() < 2020 ? '--' : pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear() + '  ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
        const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
        const num = (v, d, unit) => (G.isNum(v) ? v.toFixed(d || 0) + (unit ? ' ' + unit : '') : '--');
        const hours = (s) => (G.isNum(s) ? (s / 3600).toFixed(1) + ' h' : '--');
        const km = (v) => (G.isNum(v) ? thousands(distance(v)) + ' ' + distanceUnit() : '--');
        const cutText = (v) => (v === 1 ? 'Active' : v === 0 ? 'Off' : '--');

        /** Why a value is missing: plain words (the reply codes are on Live data with raw replies, and in the log). */
        function why(k) {
            if (snap.demo) return '';
            if (!link.ready) return link.error ? 'No diagnostic link' : 'Connecting...';
            if (!link.available) return 'Diagnostic link down';
            const r = (cfg[k] || []).map((c) => rd.raws[rd.key(c)]).filter(Boolean);
            if (!r.length) return 'Reading...';
            const dme = dmeInfo(live.variant);
            if (r.every((x) => /NRC (31|11|12)/.test(x.why))) return dme && !dme.known ? 'Not available on this engine unit (' + dme.text + ')' : 'Not available on this vehicle';
            if (r.every((x) => x.why === 'no reply')) return 'No reply - is the ignition on?';
            return 'No reading from the engine unit';
        }
        /** The last 5 minutes of trace column idx (this source: demo or car). */
        const recent = (idx, conv) => trace.slice(-SPARK_N).filter((p) => p[5] === snap.demo).map((p) => (conv ? conv(p[idx]) : p[idx]));
        const events = () => (snap.demo ? demoEvents : store.log || []);
        function statusWord() {
            const c = watch.current(mono());
            if (c) return c.burning ? 'Burning soot' : 'Regeneration (pausing)';
            const tf = filterTemp(snap);
            if (G.isNum(tf) && tf >= HOT_C) return 'Hot, not burning';
            return G.isNum(tf) ? 'Idle' : '--';
        }

        /* ---------- pages ---------- */
        function drawFilter(cv, P, x, y, d, large) {
            drawDpf(cv, P, x, y, { soot: d.soot, sootMax: threshold(), ash: d.ash, tDpf: d.tBefore, tHeat: filterTemp(d), heat: [500, 800],
                tLabel: 'Before OPF', dp: d.dp, regen: running(), T, tUnit: tU() }, large);
        }

        function drawOverview(cv, P, d) {
            const extra = cv.w - W, bars = Math.round(extra * .6), offset = Math.round(extra * .8);
            const thr = threshold(), max = Math.max(2, Math.ceil(thr));
            // soot load: the item in focus, framed as BMW's first gauge
            ID7.card(cv, P, 40, 46, 750 + bars, 196);
            cv.text('Soot load', 64, 84, 24, P.text2);
            cv.text(G.isNum(d.soot) ? 'Full scale ' + G.fmt(thr, 0) + ' g (' + thresholdSource() + ')' : why('soot'), 766 + bars, 84, 20, P.dim, { align: 'right' });
            ID7.value(cv, P, 64, 136, d.soot, 'g', 46, { decimals: 2 });
            ID7.slantBar(cv, P, 64, 154, 702 + bars, 26, { value: d.soot, min: 0, max, mark: thr * 0.9, zoneFrom: thr * 0.9 });

            // the filter's own temperature
            const tMax = F() ? 1800 : 1000, tf = filterTemp(d);
            cv.text(G.isNum(d.tIn) ? 'Temperature in the filter' : 'Temperature before the filter', 64, 290, 24, P.text2);
            cv.text(G.isNum(tf) ? 'Soot burns from approx. ' + Math.round(T(HOT_C)) + ' ' + tU() + ' on overrun' : why('tIn'), 766 + bars, 290, 20, P.dim, { align: 'right' });
            ID7.value(cv, P, 64, 342, T(tf), tU(), 46);
            ID7.slantBar(cv, P, 64, 360, 702 + bars, 26, { value: T(tf), min: 0, max: tMax, zoneFrom: T(HOT_C), ticks: 5 });

            // a line under it, like BMW's "Recommended rev limit"
            let x = 64;
            const seg = (label, val, col) => { x += cv.text(label, x, 488, 22, P.dim) + 8; x += cv.text(val, x, 488, 22, col || P.text2) + 34; };
            seg('Since regeneration', hours(d.since));
            seg('Fuel cut', cutText(d.fuelCut), d.fuelCut === 1 ? P.heat : null);
            seg('Ash', num(d.ash, 1, 'g'));

            // the filter drawing, its status under it
            drawFilter(cv, P, 830 + offset, 40, d, false);
            cv.fillRect(830 + offset, 404, 730, 1, '#3a3a3a');
            let title, sub, dot = null;
            const c = watch.current(mono());
            if (c) {
                title = 'Regeneration running'; dot = P.heat;
                const burnt = G.isNum(c.sootStart) && G.isNum(c.sootMin) ? c.sootStart - c.sootMin : null;
                sub = (c.burning ? 'Burning soot' : 'Paused') + '  -  ' + dur(c.since) + ' min' + (G.isNum(burnt) ? ', ' + burnt.toFixed(2) + ' g burnt so far' : '');
            } else if (!G.isNum(d.soot)) { title = 'No data'; sub = why('soot'); }
            else if (d.soot >= thr * 0.9) { title = 'Soot load high'; dot = P.warn; sub = 'A motorway drive, then coasting off the throttle, helps the filter to clean itself'; }
            else {
                title = 'Particulate filter OK';
                sub = G.isNum(d.ashKm) ? 'Ash: full in approximately ' + km(Math.round(d.ashKm / 100) * 100) : 'Soot ' + num(d.soot, 2, 'g') + ', ash ' + num(d.ash, 1, 'g');
            }
            let tx = 846 + offset;
            if (dot) { cv.circle(856 + offset, 440, 8 + (running() ? 2 * Math.sin(Date.now() / 300) : 0), withAlpha(dot, 0.3)); cv.circle(856 + offset, 440, 6, dot); tx = 876 + offset; }
            cv.text(title, tx, 450, 28, running() ? '#FC9D03' : P.text);
            cv.text(sub, 846 + offset, 488, 21, P.dim);
        }

        function drawLive(cv, P, d) {
            if (settings.get('raw')) return drawRaw(cv, P, d);
            const extra = cv.w - W, pad = Math.round(extra * .65);
            const items = [
                { label: 'Soot load', value: d.soot, unit: 'g', decimals: 2, history: recent(1), k: 'soot' },
                { label: 'Pressure difference', value: d.dp, unit: 'mbar', history: recent(4), k: 'dp' },
                { label: 'In the filter', value: T(d.tIn), unit: tU(), history: recent(2, T), k: 'tIn' },
                { label: 'Before the filter', value: T(d.tBefore), unit: tU(), history: recent(3, T), k: 'tBefore' },
            ];
            items.forEach((g, i) => {
                const x = 40 + (i % 2) * (480 + pad / 2), y = 52 + Math.floor(i / 2) * 230;
                ID7.stat(cv, P, x, y, 420 + pad / 2, Object.assign({ caption: 'History  -  last 5 min', sub: G.isNum(g.value) ? null : why(g.k) }, g));
            });
            cv.fillRect(1004 + pad, 52, 1, 440, P.line);
            const dme = d.demo ? null : dmeInfo(d.variant);
            const rows = [
                ['Engine unit', dme ? (dme.known ? 'Supported' : 'Unknown') : '--', dme && !dme.known ? P.warn : null],
                ['Regeneration status', statusWord()],
                ['Overrun fuel cut', cutText(d.fuelCut)],
                ['After the filter', num(T(d.tAfter), 0, tU())],
                ['Soot mass (model)', num(d.sootModel, 3, 'g')],
                ['Ash mass (adapted)', num(d.ash, 2, 'g')],
                ['Total load (adapted)', num(d.load, 2, 'g')],
                ['Engine time since regeneration', hours(d.since)],
                ['Distance until full of ash', km(d.ashKm)],
                ['Pressure model correlation', num(d.dpCorr, 3)],
            ];
            rows.forEach((r, i) => ID7.row(cv, P, 1030 + pad, 46 + i * 45, 530 + extra - pad, 45, r[0], r[1], { size: 21, valueSize: 23, valueColor: r[2] || undefined }));
        }

        /** Live data with "show raw replies": every identifier, its reply bytes and the value. */
        function drawRaw(cv, P, d) {
            cv.text('Engine unit 0x' + Number(cfg.ecu).toString(16).toUpperCase() + '  -  UDS 22', 56, 72, 22, P.dim);
            const s = link.stats;
            cv.text((link.ready ? link.available ? 'Link up' : 'Link down' : link.error || 'Connecting') + '   Requests ' + s.sent + '   Replies ' + s.replies + '   No answer ' + s.missed,
                cv.w - 56, 72, 20, P.dim, { align: 'right' });
            ALL.forEach((k, i) => {
                const c = (cfg[k] || [])[rd.pick[k] || 0], r = c && rd.raws[rd.key(c)], y = 80 + i * 29;
                const isDistance = UNITS[k] === 'km';
                const v = k === 'variant' ? null : isDistance ? distance(d[k]) : d[k];
                const unit = isDistance ? distanceUnit() : UNITS[k];
                cv.text(NAMES[k], 56, y + 22, 18, P.text2);
                cv.text(c ? DidReader.label(c) : '--', 560, y + 22, 18, P.dim);
                cv.text(d.demo ? 'demo' : r ? (r.bytes ? r.bytes.split(' ').slice(0, 9).join(' ') : r.why) : 'not asked yet', 660, y + 22, 18, P.dim);
                const shown = k === 'variant' && G.isNum(d.variant) ? dmeInfo(d.variant).text
                    : G.isNum(v) ? G.fmt(v, Math.abs(v) < 10 && v % 1 ? 3 : 1) + ' ' + (unit || '') : '--';
                cv.text(shown, cv.w - 56, y + 22, 18, shown !== '--' ? P.text : P.dim, { align: 'right' });
                cv.fillRect(40, y + 28, cv.w - 80, 1, P.line);
            });
        }

        function drawHistory(cv, P, d) {
            // what this app has watched, as a two-line list
            const pad = (cv.w - W) / 2;
            cv.text('Regenerations', 56, 72, 22, P.dim);
            const list = events().slice();
            const c = watch.current(mono());
            if (c) list.unshift({ date: Date.now() - c.since * 1000, sootStart: c.sootStart, sootEnd: c.sootMin, durS: c.since, peakT: c.peakT, result: 'running' });
            const COL = { completed: P.good, partial: P.warn, running: P.heat };
            const WORD = { completed: 'Completed', partial: 'Partial', running: 'Running', 'not watched': 'While the app was closed' };
            if (!list.length) {
                cv.text(d.demo ? 'Demo: nothing is saved' : 'No regeneration recorded yet', 56, 130, 26, P.text2);
                cv.text('Petrol filters mostly clean themselves when coasting with a hot filter.', 56, 166, 21, P.dim);
                cv.text('Leave background monitoring on to record them.', 56, 196, 21, P.dim);
            }
            list.slice(0, 6).forEach((e, i) => {
                const sub = e.result === 'not watched' ? 'Seen afterwards (the engine unit restarted its time since regeneration)'
                    : 'Soot ' + num(e.sootStart, 2) + ' > ' + num(e.sootEnd, 2, 'g') + '   Duration ' + dur(e.durS) + ' min   Peak ' + (G.isNum(e.peakT) ? Math.round(T(e.peakT)) + ' ' + tU() : '--');
                ID7.row(cv, P, 40, 84 + i * 70, 880 + pad, 70, e.date ? date(e.date) : '--', WORD[e.result] || e.result, { sub, valueColor: COL[e.result] || P.dim, valueSize: 22, focus: i === 0 && e.result === 'running' });
            });

            // the engine unit's view of the filter's life
            cv.fillRect(950 + pad, 52, 1, 440, P.line);
            cv.text('Filter life (engine unit)', 980 + pad, 72, 22, P.dim);
            const month = Date.now() - 30 * 86400000;
            const seen = events().filter((e) => e.date > month && e.result !== 'not watched');
            const burnt = seen.map((e) => e.burnt).filter(G.isNum);
            const rows = [
                ['Ash (adapted)', num(d.ash, 2, 'g')],
                ['Total load (adapted)', num(d.load, 2, 'g')],
                ['Distance until full of ash', km(d.ashKm)],
                ['Last filter adaptation at', km(d.adaptKm)],
                ['Engine time since regeneration', hours(d.since)],
                ['Watched in 30 days', seen.length ? seen.length + (burnt.length ? ', ' + burnt.reduce((a, b) => a + b, 0).toFixed(2) + ' g burnt' : '') : '--'],
                ['Highest soot seen', num(d.demo ? null : store.maxSoot, 2, 'g')],
            ];
            rows.forEach((r, i) => ID7.row(cv, P, 970 + pad, 90 + i * 58, 590 + pad, 58, r[0], r[1], { size: 21, valueSize: 23 }));
        }

        return { attach(view) {
            const ctx = view, ui = view.ui;
            const resources = require('./kit/locale.json').staticText || {};
            const { t } = require('./kit/i18n');
            let update = Promise.resolve();
            function refreshLanguage() {
                const component = ui.comp && ui.comp('SET_LANGUAGE');
                if (!component || !component.getStringBundle) return;
                update = update.then(() => {
                    const strings = {};
                    Object.keys(resources).forEach(id => { strings[id] = t(resources[id]); });
                    return component.getStringBundle().setStrings(strings);
                }).catch(err => log.warn('language resources: ' + err));
            }
            refreshLanguage();
            settings.onChange(key => { if (key === 'language') refreshLanguage(); });
            const refreshForeground = () => {
                foreground = ['MAIN', 'SETTINGS'].some(n => ui.isVisible(n) && (!ui.hasFocus || ui.hasFocus(n)));
                refreshPolicy();
            };
            ui.onVisible(refreshForeground);
            if (ui.onFocus) ui.onFocus(refreshForeground);
            refreshForeground();
            const installer = require('./cluster-install').installRow();
            ctx.settingsRow(installer);
            settings.onChange((key, on) => { if (key === 'clusterEnabled' && on) installer.refresh(); });
            ctx.settingsRow({ label: 'Cluster Render status', value: () => cluster.status() });
            function pages() {
                const tabs = PAGES.slice();
                if (settings.get('show3d')) tabs.splice(1, 0, '3D VIEW');
                return tabs;
            }
            /* ---------- screen ---------- */
            let currentPage = 'Overview';
            const display = ctx.display;
            const pageVisible = () => ctx.manualPreview || (display && display.pageVisible ? display.pageVisible() :
                ui.isVisible('MAIN') && !ui.isVisible('SETTINGS') && (!ui.hasFocus || ui.hasFocus('MAIN')));
            async function render() {
                if (!pageVisible()) return;
                const P = ID7.palette(settings.get('accent')), d = snap;
                const width = display && display.pageWidth ? display.pageWidth() : W;
                const cv = ctx.canvas(width, H).clear(P.bg);
                const tabs = pages();
                if (!tabs.includes(currentPage)) currentPage = 'Overview';
                const page = tabs.indexOf(currentPage);
                if (currentPage === '3D VIEW') drawFilter(cv, P, Math.round((width - 1160) / 2), 12, d, true);
                else [drawOverview, drawLive, drawHistory][PAGES.indexOf(currentPage)](cv, P, d);
                if (cv.chrome) {
                    // full-screen layout: the kit's header with the pages as tabs
                    G.frame(cv, P, tabs, page, [d.demo && { text: 'DEMO' }, running() && { text: 'REGENERATING', color: P.heat }]);
                } else {
                    // iDrive layout: the HMI's title is over the page; the badges go top right of the page
                    let xr = 1560;
                    const c = watch.current(mono());
                    if (c && page !== 0) {
                        const s = 'Regeneration running  ' + dur(c.since);
                        cv.text(s, xr, 30, 20, '#FC9D03', { align: 'right' });
                        xr -= cv.textWidth(s, 20) + 18;
                        cv.circle(xr, 23, 5, P.heat);
                        xr -= 22;
                    }
                    if (d.demo) ID7.pill(cv, P, xr, 9, 'DEMO');
                }
                return ui.image('MAIN_GFX', cv);
            }
            const go = (name) => {
                if (pages().includes(name)) currentPage = name;
                return render();
            };
            BUTTONS.forEach((b, i) => {
                ui.onClick(b, () => go(PAGES[i]));
                ctx.hideButton(b);
            });
            ctx.onTab(i => go(pages()[i]));
            settings.onChange((k) => {
                if (k === 'sootMax' && demo) demo.thr = threshold();
                if (k === 'demo') watch.reset();
                if (k === 'show3d' && !pages().includes(currentPage)) currentPage = 'Overview';
                // Keep the header in sync without drawing a hidden page behind Settings.
                if (display && display.sheet && display.tabInfo && k === 'show3d') {
                    display.tabInfo.tabs = pages();
                    display.tabInfo.sel = display.tabInfo.tabs.indexOf(currentPage);
                }
            });
            const frameDelay = () => (currentPage === 'Overview' && running() ? 50 : 250);
            snap = data();
            ctx.loop('MAIN', 4, render, frameDelay);
        } };
    },
    async start(ctx) {
        // PC tools use start directly; the real kit supplies the single background instance.
        const engine = ctx.background || await this.background(ctx);
        engine.attach(ctx);
    },
});

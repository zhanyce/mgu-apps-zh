'use strict';
/**
 * Particulate filter - the DPF/OPF Monitor (apps/dpf) in the look of BMW's own iDrive 7 screens.
 *
 * The HMI draws the title and the button bar itself (setting "Screen layout" = iDrive, optional);
 * the app draws only the page between them, in BMW's style: black, thin lines, light type, the
 * slanted silver bars with the accent needle, and a drawing of the filter on the right.
 *
 * Pages (the HMI's buttons Overview / Live data / History; tabs in the full-screen layout):
 *   Overview    soot load and exhaust temperature as bars, the filter drawing with soot, ash, heat and
 *               the pressure difference, the status (filter OK / regeneration due / running) under it
 *   Live data   soot, pressure difference and both exhaust temperatures with their last 5 minutes,
 *               every other value as a list (with "show raw replies": every identifier and its reply)
 *   History     regenerations this app has watched, and the intervals from the engine unit's memory
 *
 * Background polling uses read-only UDS 0x22. Explicit driving requests use driving-request.js.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');
const { DemoDpf } = require('./demo');
const ID7 = require('./id7');
const { Notifications } = require('./cluster_notifications');
const { regenerationState, family, observe } = require('./regeneration-status');
const { drawGlowPlugs } = require('./glow-plugs');
const { drawDpf } = require('./illustration');

const W = 1600, H = 520;
const PAGES = ['Overview', 'Live data', 'History'];
const BUTTONS = ['BTN_OVERVIEW', 'BTN_LIVE', 'BTN_HISTORY'];
const FAST = ['soot', 'regenReq', 'dp', 'tDpf', 'tOxi', 'lock', 'variant', 'opMode', 'afterTreatment'];                 // every round
const SLOW = ['sootSim', 'ash', 'distSince', 'avgInterval', 'fuelSince', 'interrupted', 'flowRes', 'timeSince'];   // every 5th round
const ALL = FAST.concat(SLOW);
const NAMES = {
    variant:'DDE variant', opMode:'Operating mode', afterTreatment:'Aftertreatment status',
    soot: 'Soot mass (measured)', sootSim: 'Soot mass (calculated)', ash: 'Oil ash mass', distSince: 'Distance since regeneration',
    avgInterval: 'Average regeneration interval', fuelSince: 'Fuel since regeneration', regenReq: 'Regeneration request',
    interrupted: 'Regeneration interruption status', lock: 'Regeneration lock status', dp: 'Pressure difference',
    tDpf: 'Exhaust temperature before DPF', tOxi: 'Exhaust temperature before oxi cat', flowRes: 'Flow resistance (filtered)', timeSince: 'Engine time since regeneration',
};
const UNITS = { soot: 'g', sootSim: 'g', ash: 'g', distSince: 'km', avgInterval: 'km', fuelSince: 'l', dp: 'mbar', tDpf: '°C', tOxi: '°C', flowRes: 'hPa/(m3/h)', timeSince: 's' };
const DEFAULT_THRESHOLD = 24;      // g, until the app has watched a regeneration start (setting "Regeneration starts at")
const TRACE_S = 2, TRACE_N = 900;  // a trace point every 2 s, 30 min
const SPARK_N = 150;               // the history lines: the last 5 min

mgu.run({
    async background(ctx) {
        const { settings, log } = ctx;
        const { setLanguage } = require('./kit/i18n');
        setLanguage(settings.get('language'));
        settings.onChange(key => { if (key === 'language') setLanguage(settings.get(key)); });
        let foreground = false;
        const homeVisible = () => !!(ctx.widget && ctx.widget.active());
        // 0: hidden, 1: compact only, 2: at least one illustrated Home slot.
        function homeSize() {
            if (!homeVisible()) return 0;
            return ctx.widget.instances && ctx.widget.instances().some(i=>i.visible!==false && i.big) ? 2 : 1;
        }
        const enabled = () => settings.get('backgroundMonitor') !== false || foreground;
        const petrol = () => settings.get('engineProfile') === 'petrol';
        let session=0, petrolUI, petrolReader, petrolPageVisible=false;
        const petrolView=()=>petrolUI||(petrolUI=require('./petrol').create(settings,mono));
        const canRead = () => !petrol() && enabled() && settings.get('demo') !== 'on' && link.ready && link.available;
        log.info('DPF background monitor initialized (automatic=' + (settings.get('backgroundMonitor') !== false) + ')');
        let coolant = null, coolantAt = 0;
        const cfg = Object.assign({ ecu: 18, history: [] }, (ctx.spec.config && ctx.spec.config.dpf) || {});
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };   // steady clock (the wall clock jumps at start-up)
        const t0 = mono();
        const cluster = new Notifications(settings, log, mono);
        // Test notifications are user-triggered; do not gate them on vehicle speed.
        const stationary = () => true;
        settings.onChange((k,v) => { if(k==='clusterTest') { cluster.test(!!v); log.info('cluster: test '+(v?'enabled':'disabled')+' by user'); } });
        cluster.test(settings.get('clusterTest') === true);
        process.on('exit',()=>cluster.close());
        ctx.signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {statusEngineTemperature: (v) => {
            const raw = v.temperatureEngineDrive;
            coolant = Number.isFinite(raw) && raw >= 0 && raw < 255 ? raw - 48 : null;
            coolantAt = mono();
        }}, log).catch(e => log.warn('coolant: ' + e));

        /* ---------- what the app remembers (data/dpf.json) ---------- */
        const FILE = path.join(ctx.dataDir, 'dpf.json');
        let store = { log: [], learned: [] };
        try { store = Object.assign(store, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first start */ }
        const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(store)); } catch (e) { log.warn('saving ' + FILE + ': ' + e); } };

        /* ---------- reading the engine unit ---------- */
        const link = new ReadOnlyDiag(ctx.signals, log, {
            pollOptions: { maxRetries: 1, retryBaseMs: 200, callTimeoutMs: 1000, pendingTimeoutMs: 1500, hardTimeoutMs: 3000 }
        });
        link.init().catch(e => log.warn('diagnostic init: ' + e));                                   // in the background: the screen must not wait for it
        const rd = new DidReader(link, { ecu: cfg.ecu });
        const flags = {};
        let override = {}, requesting = false;
        const egr = require('./egr');
        let rawEgr=false, egrOpen = false, egrSample = null, readEgr;
        let previewEgr = {valve:65, bypass:0, inlet:null}, previewGlow = null;
        function setEgrOpen(open) {
            if (open !== egrOpen) egrSample = null;
            egrOpen = open;
            if(!open)rawEgr=false;
        }
        let glowOpen = false, glowSample = null, readGlow = null, glowStart = 0;
        function setGlowOpen(open) {
            if (open === glowOpen) return;
            glowOpen = open;
            glowStart = mono();
            glowSample = null;
        }
        const refused = {}, retryAfter = {};
        const live = {}, at = {}, fail = {}, logged = {};
        let histOdo = [], histAt = 0, lastReal = 0;

        /** The reply bytes of a value go to the log the first time it answers and the first time it doesn't. */
        function logRaw(k, c, ok) {
            const key = k + (ok ? ':ok' : ':fail');
            if (logged[key] || !c) return;
            logged[key] = true;
            const r = rd.raws[rd.key(c)];
            log.info('DDE ' + k + ' 22 ' + DidReader.label(c) + ': ' + (r ? r.bytes || r.why : '?') + (ok ? ' -> ' + live[k] : ''));
        }

        async function readKey(k) {
            if (k === 'variant' && at.variant && mono() - at.variant < 60000) return;
            if (k === 'opMode' && !family(live.variant)) return;
            if (k === 'afterTreatment' && family(live.variant) !== 'd83') return;
            const list = cfg[k] || [];
            if (!list.length || !canRead()) return;
            // Only explicit unsupported responses get a long cooldown. A sleeping
            // ECU must be identified again before any profile-specific request.
            if (k !== 'variant' && mono() < retryAfter[k]) return;
            const v = await rd.value(k, list), c = list[rd.pick[k] || 0];
            if (!enabled() || petrol()) return;
            if (v === null) {
                fail[k] = (fail[k] || 0) + 1;
                const r = rd.raws[rd.key(c)];
                refused[k] = r && /^NRC (31|11|12)/.test(r.why) ? (refused[k] || 0) + 1 : 0;
                retryAfter[k] = mono() + (refused[k] >= 3 ? 60000 : fail[k] >= 2 ? 5000 : 0);
                logRaw(k, c, false); return;
            }
            refused[k] = retryAfter[k] = 0;
            fail[k] = 0; live[k] = v; at[k] = mono(); lastReal = mono();
            logRaw(k, c, true);
        }

        /** The engine unit's odometer readings at its last five regenerations (km, newest first). */
        async function readHistory() {
            const out = [];
            for (const did of cfg.history || []) {
                if (!foreground || !canRead() || requesting) return;
                const misses = link.stats.missed;
                const v = await rd.value('hist' + did, [{ did, bytes: 4, factor: 0.001, min: 1, max: 2000000 }]);
                if (!enabled()) return;
                out.push(v);
                if (link.stats.missed > misses) break;
            }
            histAt = mono();
            if (out.some(G.isNum)) histOdo = out;
        }

        let round = 0, pollTimer = null, wantHistory = true, wantSlow = false;
        let polling = false, offline = 0, paused = !enabled();
        function schedule(ms) {
            if (pollTimer !== null) clearTimeout(pollTimer);
            pollTimer = setTimeout(poll, ms);
        }
        // Keep DDE state and its temperature override fresh. readKey gates
        // the additional active flags by the identified ECU family.
        function backgroundKeys(size) {
            const keys = ['regenReq','tDpf','opMode','afterTreatment'];
            if (size) {
                const choice = settings.get('widgetDpf');
                keys.push(choice==='calc' ? 'sootSim' : 'soot');
                if (size===2) keys.push('dp');
            }
            // One fresh distance sample confirms the end of a tracked cycle.
            if (size || (regen && regen.endedAt && !(at.distSince>regen.endedAt))) keys.push('distSince');
            return keys;
        }
        async function poll() {
            pollTimer = null;
            if (polling || requesting) return;
            polling = true;
            let recovered = false;
            try {
                if (petrol()) {
                    const seq=session;
                    const page=foreground && petrolPageVisible, size=homeSize();
                    const active=()=>seq===session && petrol() && enabled() && settings.get('demo')!=='on' &&
                        link.ready && link.available && (!page || (foreground && petrolPageVisible)) &&
                        (!size || homeSize()>=size);
                    if(active()){
                        if(!petrolReader)petrolReader=require('./petrol-data').create(link,mono,()=>settings.get('dualOpf')===true);
                        offline=0;
                        const keys=page ? petrolView().keys() : ['regen'];
                        if(size){
                            keys.push('regen','load','distance');
                            if(settings.get('widgetOpf')!=='load')keys.push('soot');
                            if(size===2)keys.push('dp');
                            if(settings.get('showModel')!==false)keys.push('substrate');
                            keys.push('filterTemp','inlet');
                        }
                        const bank=!page && size ? petrolView().widgetBank() : null;
                        await petrolReader.poll(active,Array.from(new Set(keys)),bank);
                    }
                    return;
                }
                if (canRead()) {
                    if(cfg.variant && (!at.variant||mono()-at.variant>=60000)){
                        await readKey('variant');
                        if(fail.variant){offline=Math.min(3,offline+1);return;}
                        if(!canRead())return;
                        if(require('./engine-profile').isPetrol(live.variant)){
                            settings.set('engineProfile','petrol');return;
                        }
                    }
                    // A sleeping DDE gets a single probe, not an entire batch of timeouts.
                    const misses = link.stats.missed;
                    const replies = link.stats.replies;
                    if (offline) {
                        // Bypass the per-DID rejection cache for this one recovery probe.
                        retryAfter.regenReq = 0;
                        await readKey('regenReq');
                    } else {
                        const full=foreground, size=full?0:homeSize();
                        const keys=full ? (++round % 5 === 1 || wantSlow ? ALL : FAST) : backgroundKeys(size);
                        if(full)wantSlow=false;
                        for (const k of keys) {
                            if (!canRead() || requesting || full!==foreground || (size && homeSize()<size)) break;
                            await readKey(k);
                            if (!full && k==='soot' && settings.get('widgetDpf')!=='mass' &&
                                fail.soot && homeSize() && link.stats.missed===misses && !requesting) await readKey('sootSim');
                            if (link.stats.missed > misses) break;
                        }
                        if (full && foreground && !requesting && canRead() && link.stats.missed === misses && (wantHistory || mono() - histAt > 300000)) {
                            wantHistory = false; await readHistory();
                        }
                        const egrActive = () => egrOpen && foreground && canRead() && !demoOn() &&
                            !requesting && link.stats.missed === misses;
                        if (egrActive()) {
                            if (!readEgr) readEgr = egr.monitor(rd, mono);
                            const sample = await readEgr(egrActive,rawEgr);
                            egrSample = egrActive() && sample ? {sample,time:mono()} : null;
                        }
                        const layout = settings.get('glowCylinders');
                        const active = () => glowOpen && foreground && canRead() && !demoOn() && !requesting &&
                            layout === settings.get('glowCylinders') && link.stats.missed === misses;
                        if (active()) {
                            if (!readGlow) readGlow = require('./glow-data').monitor(rd, mono, log);
                            const sample = await readGlow(layout, active);
                            glowSample = active() ? { sample, time: mono(), layout } : null;
                        }
                    }
                    if (link.stats.missed > misses && link.stats.replies === replies) {
                        if (!offline) log.warn('DDE did not reply, switching to single probes');
                        offline = Math.min(3, offline + 1);
                    } else if (link.stats.replies > replies) {
                        if (offline) {
                            recovered = true;
                            for (const k of FAST) if (!refused[k] && fail[k] < 2) retryAfter[k] = 0;
                            log.info('DDE communication restored');
                            wantSlow = true;
                        }
                        offline = 0;
                    } else if (link.stats.missed > misses) offline = Math.max(1, offline);
                }
            } catch (e) { offline = Math.min(3, offline + 1); log.warn('engine unit poll: ' + e); }
            finally {
                polling = false;
                if(enabled()) schedule(offline ? (foreground ? [0,1000,2000,5000] : [0,10000,20000,60000])[offline] :
                    recovered && foreground ? 150 : Math.max(foreground ? 1 : 2, settings.get('rate') || 2) * 1000);
            }
        }
        function refreshPolicy() {
            const next = !enabled();
            if (next === paused) return;
            paused = next;
            log.info('DPF monitor ' + (paused ? 'paused (background disabled)' : 'resumed'));
            // Never interpret stale data as a regeneration end after a pause.
            regen = null;
            Object.keys(at).forEach(k => delete at[k]);
            if (paused) { petrolReader=null; cluster.testUntil = 0; cluster.update(null, false, false); }
            else { offline = 0; wantSlow = true; wantHistory = true; if (!polling) schedule(0); }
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
            // Never replace vehicle data with a demo when Start/Stop interrupts a live session.
            return !lastReal && mono() - t0 > 8000;
        }

        /** One snapshot of every value in real units (null = no recent reading). */
        function data(minimal=false) {
            if(petrol())return {demo:settings.get('demo')==='on'};
            if (demoOn()) {
                if (!demo) demo = new DemoDpf(threshold());
                if (!demoVals) demoVals = demo.sample();
                const sim = Object.assign({demo:true}, demoVals, override);
                sim.stateTemp = sim.tDpf;
                return sim;
            }
            demo = null; demoVals = null;
            const now=mono();
            const out = minimal ? {demo:false} : { demo: false, history: histOdo, coolant: now - coolantAt < 15000 ? coolant : null };
            const fastMax = Math.max(15000, (settings.get('rate') || 2) * 5000);
            (minimal ? ['tDpf','distSince'] : ALL).forEach((k) => { out[k] = at[k] && now - at[k] < (FAST.indexOf(k) >= 0 ? fastMax : 120000) ? live[k] : null; });
            const fresh = Math.min(15000,Math.max(6000,(settings.get('rate')||2)*3000));
            for (const k of ['lock','regenReq','opMode','afterTreatment','variant']) {
                if (!link.available || fail[k] || !at[k] || now-at[k] >= (k === 'variant' ? 90000 : fresh)) out[k] = null;
                else out[k] = live[k];
            }
            out.active = observe(flags,out);
            out.stateTemp = link.available && !fail.regenReq && !fail.tDpf ? out.tDpf : null;
            return out;
        }

        /** Soot mass (g) at which the engine unit starts a regeneration: the setting, else learned, else a typical value. */
        function threshold() {
            const s = settings.get('sootMax');
            if (s > 0) return s;
            const L = (store.learned || []).filter(G.isNum);
            return L.length ? L.reduce((a, b) => a + b, 0) / L.length : DEFAULT_THRESHOLD;
        }
        const thresholdSource = () => (settings.get('sootMax') > 0 ? 'set' : (store.learned || []).length ? 'learned' : 'typical');

        /* ---------- regenerations, trace (once a second) ---------- */
        let regen = null, snap = data(), lastDist = null, lastTrace = 0;
        const running = () => !!regen && !regen.endedAt;
        const trace = [];                               // [mono, soot, tDpf, tOxi, dp, demo]
        function finish(r, d, how) {
            const entry = {
                date: r.date, sootStart: r.sootStart, sootEnd: d.soot, durS: Math.round(((r.endedAt || mono()) - r.t0) / 1000),
                peakT: r.peakT || null, result: how,
            };
            log.info('regeneration ' + how + ': ' + JSON.stringify(entry));
            if (r.demo) return;
            if (how === 'completed' && at.distSince && at.distSince > r.endedAt && !fail.distSince && !fail.regenReq && at.regenReq && mono()-at.regenReq < 15000) cluster.complete();
            store.log.unshift(entry);
            store.log.length = Math.min(store.log.length, 30);
            if (how === 'completed' && G.isNum(r.sootStart) && r.sootStart > 5) {
                store.learned.unshift(r.sootStart);
                store.learned.length = Math.min(store.learned.length, 5);
            }
            save();
            wantHistory = true;
        }
        function tick() {
            if (!enabled()) return;
            const visible = foreground || homeVisible();
            if (!visible && settings.get('demo')==='on') return;
            if(petrol()){
                snap=data();
                if(!link.available)petrolReader=null;
                const sample=petrolReader&&link.available?petrolReader.snapshot(foreground):{};
                if(!snap.demo && mono()-coolantAt<10000 && !G.isNum(sample.coolant))sample.coolant=coolant;
                if(visible)petrolView().tick(sample,foreground);
                if(!snap.demo){
                    try {cluster.updatePetrol(require('./opf-status').state(sample),sample.opfTimestamp);}
                    catch(e){cluster.close();log.warn('OPF notification: '+e);}
                }
                return;
            }
            if (demo && visible) demoVals = demo.sample();
            const d = snap = data(!visible);
            if (!d.demo && (!link.available || (!d.active && (fail.regenReq || !G.isNum(d.regenReq))))) {
                if (regen && mono() - (at.regenReq || 0) > 60000) regen = null;
                cluster.update(null, false, stationary());
                return;
            }
            const state = regenerationState(d.regenReq, d.stateTemp, d.active);
            const active = state === 'running' && (d.demo || d.active || (!fail.regenReq && link.available));
            if (regen && regen.demo !== d.demo) regen = null;           // switched between demo and the car
            if (active && !regen) {
                regen = { t0: mono(), date: Date.now(), sootStart: d.soot, peakT: d.tDpf, demo: d.demo };
                log.info('regeneration started at ' + G.fmt(d.soot, 1) + ' g soot (request ' + d.regenReq + ')');
            } else if (regen && active) {
                delete regen.endedAt;                                   // (the request came back: the same one goes on)
                if (G.isNum(d.tDpf)) regen.peakT = Math.max(regen.peakT || 0, d.tDpf);
                if (!G.isNum(regen.sootStart) && G.isNum(d.soot)) regen.sootStart = d.soot;
            } else if (regen && !regen.endedAt && (state === 'idle' || state === 'requested')) {
                // ended: completed or interrupted is decided on a distance read after the end (it is a slow value)
                regen.endedAt = mono();
                wantSlow = true;
            }
            if (regen && regen.endedAt && (d.demo || (link.available && !fail.regenReq && G.isNum(d.regenReq)))) {
                const fresh = d.demo || (!fail.distSince && at.distSince && at.distSince > regen.endedAt);
                if (fresh || mono() - regen.endedAt > 30000) {
                    const reset = fresh && G.isNum(d.distSince) && d.distSince < 2;
                    const burnt = (d.demo || at.soot > regen.endedAt) && G.isNum(d.soot) && G.isNum(regen.sootStart) && d.soot < regen.sootStart * 0.4;
                    if (fresh || burnt) finish(regen, d, reset || burnt ? 'completed' : 'interrupted');
                    else log.warn('Regeneration outcome unknown: no fresh distance');
                    if (G.isNum(d.distSince)) lastDist = d.distSince;  // (not "a regeneration the app didn't see")
                    regen = null;
                }
            }
            // a regeneration the app didn't see (it ran while the app was closed or the head unit slept)
            if (!d.demo && G.isNum(d.distSince)) {
                const before = G.isNum(lastDist) ? lastDist : store.lastDist;
                if (!regen && G.isNum(before) && before > 10 && d.distSince < before - 5 && d.distSince < 5) {
                    store.log.unshift({ date: Date.now(), result: 'not watched', kmBefore: Math.round(before) });
                    store.log.length = Math.min(store.log.length, 30);
                    wantHistory = true;
                }
                lastDist = d.distSince;
                if (store.lastDist !== Math.round(d.distSince)) { store.lastDist = Math.round(d.distSince); if (Math.round(d.distSince) % 5 === 0) save(); }
            }
            const freshCluster = !d.demo && link.ready && link.available && (d.active || G.isNum(d.regenReq));
            try { cluster.update(d.regenReq, freshCluster, stationary(), d.stateTemp, d.active); } catch(e) { cluster.close(); log.warn('cluster notification: '+e); }
            if (foreground && mono() - lastTrace >= TRACE_S * 1000) {
                lastTrace = mono();
                trace.push([lastTrace, d.soot, d.tDpf, d.tOxi, d.dp, d.demo]);
                while (trace.length > TRACE_N) trace.shift();
            }
        }
        // Only the PC emulator supplies this hook. Never forward demo controls to diagnostics.
        if (ctx.dpfPreview) ctx.dpfPreview((action, speed, options) => {
            if(action==='petrol'){if(petrol())petrolView().controls(options);return;}
            if(petrol())return;
            if (action === 'conditions') {
                override = {};
                if (options.enabled) {
                    if (Number.isFinite(options.coolant)) override.coolant = options.coolant;
                    if (Number.isFinite(options.exhaust)) override.tDpf = options.exhaust;
                }
                if (options.locked) override.lock = 1;
                tick();
                return;
            }
            if (action === 'glow') {
                previewGlow = options.power;
                return;
            }
            if (action === 'egr') {
                previewEgr = options;
                return;
            }
            if (settings.get('demo') !== 'on') return;
            if (!demo) demo = new DemoDpf(threshold());
            if (action === 'start') {
                regen = null;
                demo.restartCycle();
            }
            if ([1, 2, 4, 8, 16].includes(speed)) demo.speed = speed;
            tick();
        });
        settings.onChange(k=>{
            if(!['engineProfile','demo','sparkLayout'].includes(k))return;
            if(k==='engineProfile'){readGlow=readEgr=glowSample=egrSample=null;}
            session++;petrolReader=null;liveTraces.clear();liveGroup=0;
            if(petrolUI)petrolUI.reset();
            regen=null;demo=null;demoVals=null;trace.length=0;
            Object.keys(at).forEach(key=>delete at[key]);
            cluster.update(null,false,stationary());snap=data();schedule(0);
        });
        setInterval(tick, ctx.dpfPreview ? 100 : 1000);

        /* ---------- units and words ---------- */
        const F = () => settings.get('tempUnit') === 'f';
        const T = (c) => (G.isNum(c) ? (F() ? c * 9 / 5 + 32 : c) : null);
        const tU = () => (F() ? '°F' : '°C');
        // Keep DDE readings, thresholds and stored history in kilometres.
        const distanceUnit = () => settings.get('distanceUnit') === 'mi' ? 'mi' : 'km';
        function distance(km) {
            if (!G.isNum(km)) return null;
            return distanceUnit() === 'mi' ? km / 1.609344 : km;
        }
        const pad2 = (n) => (n < 10 ? '0' : '') + n;
        const dur = (s) => (G.isNum(s) ? Math.floor(s / 60) + ':' + pad2(Math.floor(s % 60)) : '--');
        const date = (ms) => { const d = new Date(ms); return d.getFullYear() < 2020 ? '--' : pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear() + '  ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
        const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
        const num = (v, d, unit) => (G.isNum(v) ? v.toFixed(d || 0) + (unit ? ' ' + unit : '') : '--');

        /** Why a value is missing: plain words (the reply codes are on Live data with raw replies, and in the log). */
        function why(k) {
            if (snap.demo) return '';
            if (!link.ready) return link.error ? 'No diagnostic link' : 'Connecting...';
            if (!link.available) return 'Diagnostic link down';
            const r = (cfg[k] || []).map((c) => rd.raws[rd.key(c)]).filter(Boolean);
            if (!r.length) return 'Reading...';
            if (r.every((x) => /NRC (31|11|12)/.test(x.why))) return 'Not available on this vehicle';
            if (r.every((x) => x.why === 'no reply')) return 'No reply - is the ignition on?';
            return 'No reading from the engine unit';
        }

        /** km until the soot reaches the threshold, from the soot built up since the last regeneration. */
        function kmLeft(d, thr) {
            if (!G.isNum(d.soot) || !G.isNum(d.distSince) || d.distSince < 10 || d.soot < 0.5) return null;
            return Math.max(0, (thr - d.soot) / (d.soot / d.distSince));
        }
        /** The last 5 minutes of trace column idx (this source: demo or car). */
        const recent = (idx, conv) => trace.slice(-SPARK_N).filter((p) => p[5] === snap.demo).map((p) => (conv ? conv(p[idx]) : p[idx]));

        /* ---------- pages ---------- */
        function drawOverview(cv, P, d) {
            const extra = cv.w-W, bars = Math.round(extra*.6), offset = Math.round(extra*.8);
            const thr = threshold(), max = Math.max(10, Math.ceil(thr * 1.25 / 5) * 5);
            // soot load: the item in focus, framed as BMW's first gauge
            ID7.card(cv, P, 40, 46, 750+bars, 196);
            cv.text('Soot load', 64, 84, 24, P.text2);
            cv.text(G.isNum(d.soot) ? 'Regeneration at approx. ' + G.fmt(thr, 0) + ' g ' + translate('(' + thresholdSource() + ')') : why('soot'), 766+bars, 84, 20, P.dim, { align: 'right' });
            ID7.value(cv, P, 64, 136, d.soot, 'g', 46, { decimals: 1 });
            ID7.slantBar(cv, P, 64, 154, 702+bars, 26, { value: d.soot, min: 0, max, mark: thr, zoneFrom: thr });

            // exhaust temperature before the filter
            const tMax = F() ? 1500 : 800;
            cv.text('Exhaust temperature before DPF', 64, 290, 24, P.text2);
            cv.text('Regeneration from approx. ' + Math.round(T(550)) + ' ' + tU(), 766+bars, 290, 20, P.dim, { align: 'right' });
            ID7.value(cv, P, 64, 342, T(d.tDpf), tU(), 46);
            ID7.slantBar(cv, P, 64, 360, 702+bars, 26, { value: T(d.tDpf), min: 0, max: tMax, zoneFrom: T(550), ticks: 4 });

            // a line under it, like BMW's "Recommended rev limit" (km and fuel since, the usual interval)
            let x = 64;
            const seg = (label, val) => { x += cv.text(label, x, 488, 22, P.dim) + 8; x += cv.text(val, x, 488, 22, P.text2) + 34; };
            seg('Since regeneration', num(distance(d.distSince), 0, distanceUnit()));
            seg('Fuel', num(d.fuelSince, 1, 'l'));
            seg('Average', num(distance(d.avgInterval), 0, distanceUnit()));

            // the filter drawing, its status under it
            drawDpf(cv, P, 830+offset, 40, { soot: d.soot, sootMax: thr, ash: d.ash, tDpf: d.tDpf, dp: d.dp, regen: running(), T, tUnit: tU() });
            cv.fillRect(830+offset, 404, 730, 1, '#3a3a3a');
            let title, sub, dot = null;
            if (running()) {
                title = 'Regeneration running'; dot = P.heat;
                sub = translate('For') + ' ' + dur(d.demo ? demo.regen : (mono() - regen.t0) / 1000) + ' min  -  please keep the engine running';
            } else if (regenerationState(d.regenReq, d.stateTemp, d.active) === 'requested') { title = 'Regeneration requested'; dot = P.warn; sub = 'Waiting for regeneration conditions'; }
            else if (G.isNum(d.regenReq) && !regenerationState(d.regenReq, d.stateTemp, d.active)) { title = 'Regeneration status unknown'; sub = 'DID 44BB: ' + d.regenReq; }
            else if (!G.isNum(d.soot)) { title = 'No data'; sub = why('soot'); }
            else if (d.soot >= thr * 0.9) { title = 'Regeneration due'; dot = P.warn; sub = 'A longer drive at a steady speed helps the filter to clean itself'; }
            else {
                const left = distance(kmLeft(d, thr));
                title = 'Particulate filter OK';
                sub = left === null ? 'Soot ' + num(d.soot, 1, 'g') + ' of approx. ' + G.fmt(thr, 0) + ' g' : 'Next regeneration in approximately ' + thousands(Math.round(left / 10) * 10) + ' ' + distanceUnit();
            }
            let tx = 846+offset;
            if (dot) { cv.circle(856+offset, 440, 8 + (running() ? 2 * Math.sin(Date.now() / 300) : 0), withAlpha(dot, 0.3)); cv.circle(856+offset, 440, 6, dot); tx = 876+offset; }
            cv.text(title, tx, 450, 28, running() ? '#FC9D03' : P.text);
            cv.text(sub, 846+offset, 488, 21, P.dim);
        }

        function glowValues(d) {
            const layout = settings.get('glowCylinders');
            const fresh = glowSample && glowSample.layout === layout && link.available &&
                mono() - glowSample.time < Math.max(6000, settings.get('rate') * 2000);
            const glow = require('./glow-data');
            if (d.demo) return glow.demoSample(layout, (mono()-glowStart)/1000, previewGlow);
            if (fresh && glowSample.sample && glowSample.sample.count) return glowSample.sample;
            const count = readGlow ? readGlow.layout(layout) : glow.cylinders(layout);
            return count ? {count, temperatures:Array(count).fill(null)} : null;
        }
        function egrValues(d) {
            const fresh = egrSample && link.available && mono()-egrSample.time < Math.max(6000,settings.get('rate')*2000);
            const sample = fresh ? egrSample.sample : {};
            return d.demo ? egr.simulate(d,previewEgr) : {
                ...sample, hot:link.available && !fail.tDpf ? d.tDpf : null, coolant:d.coolant
            };
        }

        let liveGroup = 0;
        const liveTraces = new Map();
        const translate = require('./kit/i18n').t;
        function auxiliaryData(d) {
            const rows = [], items = [];
            function chart(label, raw, unit, decimals, graphOnly) {
                const temperature = unit === 'C';
                const convert = temperature ? T : v => v;
                const key = [liveGroup, d.demo, label, settings.get('glowCylinders')].join(':');
                const now = mono();
                const series = liveTraces.get(key) || [];
                while (series.length && now - series[0].time >= 300000) series.shift();
                if (!series.length || now - series[series.length-1].time >= TRACE_S*1000)
                    series.push({time:now, raw});
                liveTraces.set(key,series);
                const value = convert(raw);
                unit = temperature ? tU() : unit;
                items.push({label, value, unit, decimals, history:series.map(p=>convert(p.raw))});
                if (!graphOnly) rows.push([label,num(value,decimals,unit)]);
            }
            if (liveGroup === 1) {
                const v = egrValues(d);
                chart('EGR valve',v.valve,'%',1);
                chart('Bypass',v.bypass,'%',1);
                chart('After EGR cooler',v.outlet,'C',1);
                chart('Engine coolant',v.coolant,'C',1);
                rows.push(['Before DPF',num(T(v.hot),1,tU())]);

            } else {
                const v = glowValues(d) || {};
                const plugs = v.temperatures || [];
                const valid = plugs.filter(G.isNum);
                if (G.isNum(v.draw) && !G.isNum(v.power)) chart('Power draw',v.draw,'W',1);
                else chart('Measured power',v.power,'W',1);
                chart('Target temperature',v.target,'C');
                if (valid.length) chart('MIN',Math.min(...valid),'C');
                else chart('Shared temperature',v.shared,'C');
                chart('MAX',valid.length ? Math.max(...valid) : null,'C',0,true);
                rows.push(['DDE state',num(v.state,0)]);
                plugs.forEach((v,i)=>rows.push([translate('Cylinder')+' '+(i+1),num(T(v),0,tU())]));
            }
            return {items,rows};
        }
        function drawLive(cv, P, d, redraw) {
            if (settings.get('raw')) return drawRaw(cv, P, d, redraw);
            const extra = cv.w-W, pad = Math.round(extra*.65);
            const data = liveGroup ? auxiliaryData(d) : null;
            const items = data ? data.items : [
                { label: 'Soot load', value: d.soot, unit: 'g', decimals: 1, history: recent(1), k: 'soot' },
                { label: 'Pressure difference', value: d.dp, unit: 'mbar', history: recent(4), k: 'dp' },
                { label: 'Before DPF', value: T(d.tDpf), unit: tU(), history: recent(2, T), k: 'tDpf' },
                { label: 'Before oxidation catalyst', value: T(d.tOxi), unit: tU(), history: recent(3, T), k: 'tOxi' },
            ];
            items.forEach((g, i) => {
                const x = 40 + (i % 2) * (480+pad/2), y = 52 + Math.floor(i / 2) * 230;
                ID7.stat(cv, P, x, y, 420+pad/2, Object.assign({ caption: 'History  -  last 5 min', sub: G.isNum(g.value) || !g.k ? null : why(g.k) }, g));
            });
            cv.fillRect(1004+pad, 52, 1, 440, P.line);
            const rows = data ? data.rows : [
                ['Oil ash mass', num(d.ash, 1, 'g')],
                ['Soot mass (calculated)', num(d.sootSim, 1, 'g')],
                ['Since regeneration', num(distance(d.distSince), 1, distanceUnit())],
                ['Fuel since regeneration', num(d.fuelSince, 1, 'l')],
                ['Engine time since regeneration', G.isNum(d.timeSince) ? (d.timeSince / 3600).toFixed(1) + ' h' : '--'],
                ['Average interval', num(distance(d.avgInterval), 0, distanceUnit())],
                ['Flow resistance', num(d.flowRes, 4)],
                ['Regeneration status', { idle: 'Inactive', requested: 'Requested', running: 'Running' }[regenerationState(d.regenReq, d.stateTemp, d.active)]
                    || (G.isNum(d.regenReq) ? 'Unknown (' + d.regenReq + ')' : '--')],
                ['Interruption status', num(d.interrupted, 0)],
                ['Lock status', num(d.lock, 0)],
            ];
            const w = Math.floor((530+extra-pad)/3);
            ['DPF','EGR','Glow plugs'].forEach((label,i)=>{
                const x = 1030+pad+i*w;
                cv.roundRect(x,46,w-5,50,5,i===liveGroup ? P.deep : '#191d23');
                cv.fillRect(x+4,93,w-13,3,i===liveGroup ? P.accent : '#424952');
                cv.text(label,x+w/2,79,22,P.text,{align:'center'});
                if (cv.own) cv.target(x,46,w-5,50,()=>{
                    liveGroup = i;
                    return redraw();
                },'live-'+i);
            });
            rows.forEach((r, i) => ID7.row(cv, P, 1030+pad, 102 + i * 40, 530+extra-pad, 40, r[0], r[1], { size: 21, valueSize: 23 }));
        }

        /** Live data with "show raw replies": every identifier, its reply bytes and the value. */
        function drawRaw(cv, P, d, redraw) {
            const labels=['DPF','EGR','Glow plugs'];
            cv.roundRect(40,8,270,50,5,P.deep);
            cv.text(translate(labels[liveGroup])+'  >',175,41,23,P.text,{align:'center'});
            if(cv.own)cv.target(40,8,270,50,()=>{
                liveGroup=(liveGroup+1)%labels.length;
                return redraw();
            },'raw-next');
            cv.text(translate('Engine unit 0x') + Number(cfg.ecu).toString(16).toUpperCase() + '  -  UDS 22', 330, 41, 20, P.dim);
            const s = link.stats;
            cv.text(d.demo ? 'DEMO' : (link.ready ? link.available ? 'Link up' : 'Link down' : link.error || 'Connecting') + '   Requests ' + s.sent + '   Replies ' + s.replies + '   No answer ' + s.missed,
                cv.w-56, 41, 18, P.dim, { align: 'right' });
            if(liveGroup){
                const glow=require('./glow-data');
                const v=liveGroup===1?egrValues(d):glowValues(d)||{};
                const rows=liveGroup===1?[
                    ['EGR valve','valve','%'],['Bypass','bypass','%'],['After EGR cooler','outlet','°C'],
                    ['EGR / 49A3 *','coolant','°C'],['Before DPF','tDpf','°C'],['Engine coolant','cds','°C']
                ]:[
                    ['Cylinders','count',''],['DDE state','state',''],['Measured power','power','W'],
                    ['Power draw','draw','W'],['Target temperature','target','°C'],['Shared temperature','shared','°C']
                ];
                if(liveGroup===2)for(let i=0;i<v.count;i++)rows.push([translate('Cylinder')+' '+(i+1),'plug'+i,'°C']);
                rows.forEach(([label,k,unit],i)=>{
                    const c=k==='tDpf'?cfg.tDpf[0]:(liveGroup===1?egr:glow).signals[k];
                    const r=c&&rd.raws[rd.key(c)],y=82+i*33;
                    const cds=k==='cds', suspect=k==='coolant';
                    let val=cds?d.coolant:k==='tDpf'?v.hot:k.startsWith('plug')?v.temperatures[Number(k.slice(4))]:v[k];
                    if(suspect)val=null;
                    const bytes=d.demo?'DEMO':cds?'temperatureEngineDrive':r?r.bytes||r.why:'--';
                    cv.text(label,56,y+20,19,P.text2);
                    cv.text(cds?'CDS':c.did,560,y+20,19,P.dim);
                    cv.text(bytes,660,y+20,18,P.dim);
                    cv.text(num(val,unit?1:0,unit),cv.w-56,y+20,19,P.text,{align:'right'});
                    cv.fillRect(40,y+27,cv.w-80,1,P.line);
                });
                if(liveGroup===1)cv.text('* '+translate('Unverified EGR coolant signal'),56,335,19,P.warn);
                return;
            }
            ALL.forEach((k, i) => {
                const c = (cfg[k] || [])[rd.pick[k] || 0], r = c && rd.raws[rd.key(c)], y = 74 + i * 25;
                const isDistance = UNITS[k] === 'km';
                const v = isDistance ? distance(d[k]) : d[k];
                const unit = isDistance ? distanceUnit() : UNITS[k];
                cv.text(NAMES[k], 56, y + 20, 18, P.text2);
                cv.text(c ? DidReader.label(c) : '--', 560, y + 20, 18, P.dim);
                cv.text(d.demo ? 'demo' : r ? (r.bytes ? r.bytes.split(' ').slice(0, 9).join(' ') : r.why) : 'not asked yet', 660, y + 20, 18, P.dim);
                cv.text(G.isNum(v) ? G.fmt(v, Math.abs(v) < 10 && v % 1 ? 3 : 1) + ' ' + (unit || '') : '--', cv.w-56, y + 20, 18, G.isNum(v) ? P.text : P.dim, { align: 'right' });
                cv.fillRect(40, y + 24, cv.w-80, 1, P.line);
            });
        }

        function drawHistory(cv, P, d) {
            // what this app has watched, as a two-line list
            const pad = (cv.w-W)/2;
            cv.text('Regenerations', 56, 72, 22, P.dim);
            const list = (store.log || []).slice();
            if (regen && !regen.demo) list.unshift({ date: regen.date, sootStart: regen.sootStart, durS: ((regen.endedAt || mono()) - regen.t0) / 1000, peakT: regen.peakT, result: regen.endedAt ? 'checking' : 'running' });
            const COL = { completed: P.good, interrupted: P.warn, running: P.heat, checking: P.dim };
            const WORD = { completed: 'Completed', interrupted: 'Interrupted', running: 'Running', checking: 'Ended, checking...', 'not watched': 'While the app was closed' };
            if (!list.length) {
                cv.text(d.demo ? 'Demo: nothing is saved' : 'No regeneration recorded yet', 56, 130, 26, P.text2);
                cv.text('Open this app while a regeneration is running to record it.', 56, 166, 21, P.dim);
            }
            list.slice(0, 6).forEach((e, i) => {
                const sub = e.result === 'not watched' ? 'Seen afterwards (distance since regeneration went back to 0)'
                    : 'Soot ' + num(e.sootStart, 1, 'g') + '   Duration ' + dur(e.durS) + ' min   Peak ' + (G.isNum(e.peakT) ? Math.round(T(e.peakT)) + ' ' + tU() : '--');
                ID7.row(cv, P, 40, 84 + i * 70, 880+pad, 70, e.date ? date(e.date) : '--', WORD[e.result] || e.result, { sub, valueColor: COL[e.result] || P.dim, valueSize: 22, focus: i === 0 && e.result === 'running' });
            });

            // the engine unit's memory: the last intervals as bars, the current one growing
            cv.fillRect(950+pad, 52, 1, 440, P.line);
            cv.text('Engine unit memory', 980+pad, 72, 22, P.dim);
            const h = d.history || [];
            const bars = [];
            for (let i = Math.min(h.length - 1, 4) - 1; i >= 0; i--) {
                if (G.isNum(h[i]) && G.isNum(h[i + 1]) && h[i] > h[i + 1]) {
                    bars.push({ km: h[i] - h[i + 1], label: i === 0 ? 'Last' : '#' + (i + 1) });
                }
            }
            if (G.isNum(d.distSince)) bars.push({ km: d.distSince, now: true });
            const avg = d.avgInterval;
            const top = Math.max(100, ...bars.map((b) => b.km), G.isNum(avg) ? avg : 0) * 1.15;
            const bx = 990+pad, bw = 560+pad, by = 110, bh = 250, slot = bw / Math.max(1, bars.length), base = by + bh;
            cv.fillRect(bx, base, bw, 2, P.scale);
            if (!bars.length) cv.text(d.demo ? '' : why('distSince') || 'Reading...', bx, by + 120, 22, P.dim);
            bars.forEach((b, i) => {
                const cx = bx + slot * i + slot / 2, hh = Math.max(3, (b.km / top) * bh), w = Math.min(64, slot * 0.5);
                if (b.now) {
                    cv.strokeRoundRect(cx - w / 2, base - hh, w, hh, 2, 2, P.accent);
                    cv.fillRect(cx - w / 2 + 2, base - hh + 2, w - 4, hh - 2, withAlpha(P.accent, 0.18));
                } else cv.card(cx - w / 2, base - hh, w, hh, 2, [[0, P.silver[0]], [1, P.silver[3]]]);
                cv.text(thousands(distance(b.km)), cx, base - hh - 12, 22, P.text, { align: 'center' });
                cv.text(b.now ? 'Now' : b.label, cx, base + 30, 18, P.dim, { align: 'center' });
            });
            if (G.isNum(avg) && bars.length) {
                const ay = base - (avg / top) * bh;
                for (let k = bx; k < bx + bw; k += 18) cv.fillRect(k, ay, 10, 2, P.accent);
                cv.text('Average ' + thousands(distance(avg)) + ' ' + distanceUnit(), bx + bw, ay - 10, 18, P.accent, { align: 'right' });
            }
            ID7.row(cv, P, 970+pad, 410, 590+pad, 44, 'Distance between regenerations (' + distanceUnit() + ')', null, { size: 18 });
            ID7.row(cv, P, 970+pad, 454, 590+pad, 44, 'Oil ash in the filter', num(d.ash, 1, 'g'), { size: 21 });
        }

        function drawRegeneration(cv, P, d, reason, armed, message, onRequest) {
            const blue = '#03b1fc', white = '#ffffff', red = '#ff384d';
            const col = (cv.w - 670) / 2, right = 40 + col*2 + 40, width = cv.w - right - 55;
            const temp = v => num(T(v), 0, tU());
            const refTemp = v => 'Reference: > ' + Math.round(T(v)) + ' ' + tU();
            const colour = (v, min) => G.isNum(v) ? (v > min ? white : blue) : P.dim;
            const locked = reason === 'REGEN LOCKED';
            cv.text('Current conditions / reference requirements', 40, 65, 25, P.text);
            const items = [
                ['Engine coolant', temp(d.coolant), refTemp(75),colour(d.coolant,75)],
                ['Exhaust before DPF', temp(d.tDpf), refTemp(240),colour(d.tDpf,240)],
                ['Distance since last regeneration', num(distance(d.distSince), 1, distanceUnit()), ''],
                ['Regeneration locked', G.isNum(d.lock) ? (d.lock === 0 ? 'No' : 'Yes') : '--', 'DID 44C2', locked ? red : white]
            ];
            items.forEach((a,i) => {
                const x = 40 + (i % 2)*col, y = 100 + Math.floor(i/2)*175;
                cv.fillRect(x,y,col-30,1,P.line);
                cv.text(a[0],x,y+35,23,P.dim);
                cv.text(a[1],x,y+95,43,a[3] || white);
                cv.text(a[2],x,y+135,20,P.dim);
            });
            cv.text('Reference values only',40,485,20,P.dim);
            cv.fillRect(40+col,466,19,19,blue);
            cv.text('Too cold',71+col,484,22,white);
            cv.fillRect(right-35,52,1,440,P.line);
            function line(label,y,size,c) {
                const w = cv.textWidth(label,size);
                cv.text(label,right,y,w > width ? Math.floor(size*width/w) : size,c);
            }
            line('Experimental',84,25,P.warn);
            line('FORCING REGEN IS NOT RECOMMENDED',139,24,white);
            line('Incorrect use may damage the DPF or engine.',179,22,P.dim);
            line('Driving regeneration only.',226,23,white);
            line('The vehicle must be moving for the cycle to run.',259,21,white);
            line('The DDE decides when regeneration starts.',291,21,P.dim);
            const label = locked ? reason : armed ? 'ARE YOU SURE?' : 'REQUEST REGEN';
            cv.roundRect(right,330,width,78,8,reason ? '#292b30' : '#861546');
            cv.text(label,right+width/2,380,27,locked ? red : white,{align:'center'});
            if (!reason && cv.own) cv.target(right,330,width,78,onRequest,'request-regen');
            line(locked ? 'Regeneration locked' : message || reason || (armed ? 'Writes the DDE fuel counter (QFL) to 200 L.' : 'Press twice to confirm'),450,22,locked ? red : P.text2);
            if (!d.demo && d.variant) line('DDE ' + d.variant.toString(16).toUpperCase().padStart(6,'0'),487,19,P.dim);
        }
        if (ctx.widget && ctx.spec.startWidget) {
            ctx.widget.onChange(() => { if (homeVisible() && enabled() && !polling && !requesting && !offline) schedule(0); });
            require('./home-widget').install(ctx.widget, settings, mono, () => {
                if (!enabled()) return {petrol:petrol(),unit:tU(),du:distanceUnit()};
                if (petrol()) {
                    const { data:d, bank } = petrolView().widgetData();
                    const temp = [d.substrate,d.filterTemp,d.inlet].find(Number.isFinite);
                    const status = d.status === 'PASSIVE_CONDITIONS' && !settings.get('passiveIndicator') ? null : d.status;
                    return { petrol:true, bank, demo:settings.get('demo')==='on', status,
                        soot:d.soot, choice:settings.get("widgetOpf"), load:d.load, dp:d.dp, heat:Number.isFinite(d.substrate)?d.substrate:d.filterTemp,
                        temp:T(temp), unit:tU(), distance:distance(d.distance), du:distanceUnit() };
                }
                const d = snap;
                return { petrol:false, demo:d.demo, status:regenerationState(d.regenReq,d.stateTemp,d.active),
                    soot:d.soot, calc:d.sootSim, choice:settings.get("widgetDpf"), threshold:threshold(), dp:d.dp, heat:d.tDpf,
                    temp:T(d.tDpf), unit:tU(), distance:distance(d.distSince), du:distanceUnit() };
            });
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
        const request = require('./driving-request').createRequest(ctx,rd,mono,store,save);
        let armed = null, result = '', resultUntil = 0, generation = 0;
        function resetForce() {
            armed = null; result = ''; resultUntil = 0; generation++;
        }
        const sameSource = (a,b) => a.demo === b.demo && a.variant === b.variant;
        const eligible = () => !petrol() && currentPage === 'Regeneration' && settings.get('experimentalRegen') && pageVisible();
        async function onRequest() {
            if (requesting || !eligible()) return;
            const d = data();
            if (request.reason(d)) { armed = null; return render(); }
            if (!armed || mono() >= armed.until || !sameSource(d,armed)) {
                armed = {demo:d.demo,variant:d.variant,until:mono()+10000};
                result = '';
                return render();
            }
            const token = generation, expiry = armed.until;
            armed = null;
            requesting = true;
            const current = () => {
                if (token !== generation || !eligible() || mono() >= expiry) return false;
                const latest = data();
                return sameSource(d,latest) && latest.lock === 0 && latest.regenReq === 0 &&
                    !latest.active && (d.demo || canRead());
            };
            let answer;
            try {
                while (polling && current()) await new Promise(resolve => setTimeout(resolve,40));
                answer = current() ? await request.send(d,current) : 'Request cancelled';
            } finally {
                requesting = false;
                if (!polling) schedule(0);
            }
            if (token === generation && eligible()) {
                result = answer; resultUntil = mono()+15000;
                log.info('Driving regeneration: '+answer);
                return render();
            }
        }
        const refreshForeground = () => {
            const wasVisible = foreground;
            foreground = !!(ctx.manualPreview || (ui.isVisible('MAIN') && !ui.isVisible('SETTINGS') &&
                (!ui.hasFocus || ui.hasFocus('MAIN')) && (!ctx.display || !ctx.display.pageVisible || ctx.display.pageVisible())));
            if (!foreground) { resetForce(); setGlowOpen(false); setEgrOpen(false); }
            refreshPolicy();
            if (!wasVisible && foreground) {
                snap=data();
                wantSlow=true;
                if (!polling && !requesting) schedule(0);
            }
        };
        ui.onVisible(refreshForeground);
        if (ui.onFocus) ui.onFocus(refreshForeground);
        refreshForeground();
        const installer = require('./cluster-install').installRow();
        ctx.settingsRow(installer);
        settings.onChange((key, on) => { if (key === 'clusterEnabled' && on) installer.refresh(); });
        ctx.settingsRow({group:installer.group,first:true,label:'Cluster Render status',value:()=>cluster.status()});
        function pages() {
            const tabs = PAGES.slice();
            if (!petrol() && settings.get('experimentalRegen')) tabs.push('Regeneration');
            if (settings.get('showGlowPlugs')) tabs.splice(1, 0, '3D VIEW');
            return tabs;
        }
        /* ---------- screen ---------- */
        let currentPage = 'Overview', model = 'DPF';
        const display = ctx.display;
        const pageVisible = () => ctx.manualPreview || (display && display.pageVisible ? display.pageVisible() :
            ui.isVisible('MAIN') && !ui.isVisible('SETTINGS') && (!ui.hasFocus || ui.hasFocus('MAIN')));
        let animatedFlow = false;
        function suspendModels() {
            if(petrolUI)petrolUI.suspend();
            animatedFlow = false;
            petrolPageVisible=false;
            setEgrOpen(false);
            setGlowOpen(false);
            resetForce();
        }
        if (display && display.onPageVisibility) display.onPageVisibility(on => {
            refreshForeground();
            if (!on) suspendModels();
        });

        async function render() {
            if (!pageVisible()) { suspendModels(); return; }
            animatedFlow = false;
            const P = ID7.palette(settings.get('accent')), d = snap;
            const width = display && display.pageWidth ? display.pageWidth() : W;
            const cv = ctx.canvas(width,H).clear(P.bg);
            const tabs = pages();
            if (!tabs.includes(currentPage)) currentPage = 'Overview';
            const page = tabs.indexOf(currentPage);
            const threeD = currentPage === '3D VIEW';
            if(petrol()){
                setGlowOpen(false); setEgrOpen(false);
                petrolPageVisible=true;
                animatedFlow=petrolView().draw(cv,P,currentPage,render,T,tU,distance,distanceUnit);
                if(cv.chrome)G.frame(cv,P,tabs,page,[d.demo&&{text:'DEMO'}]);
                else if(d.demo)ID7.pill(cv,P,width-40,9,'DEMO');
                return ui.image('MAIN_GFX',cv);
            }
            const liveTab = currentPage === 'Live data';
            setEgrOpen(threeD && model === 'EGR' || liveTab && liveGroup === 1);
            rawEgr=liveTab && liveGroup===1 && settings.get('raw');
            setGlowOpen(threeD && model === 'Glow plugs' || liveTab && liveGroup === 2);
            if (threeD) {
                resetForce();
                ['DPF', 'Glow plugs', 'EGR'].forEach((label,i) => {
                    const x = 20, y = 24 + i*77, active = model === label;
                    cv.roundRect(x,y,222,66,6,active ? P.deep : '#191d23');
                    cv.fillRect(x+4,y+62,214,3,active ? P.accent : '#424952');
                    cv.text(label,x+111,y+42,26,active ? P.text : P.text2,{align:'center'});
                    if (cv.own) cv.target(x,y,222,66,() => {
                        model = label;
                        return render();
                    }, 'view-' + i);
                });
            }
            // Centre the detailed artwork in the space to the right of the selector.
            const shift = (width-W)/2;
            if (threeD && shift && cv.place) cv.xf(cv.place.scale,cv.place.ox+shift*cv.place.scale,cv.place.oy);
            if (threeD && glowOpen) {
                resetForce();
                drawGlowPlugs(cv, P, glowValues(d), T, tU());
            } else if (threeD && egrOpen) {
                const values = egrValues(d);
                animatedFlow = values.valve > 0;
                egr.drawEgr(cv,P,values,T,tU(),mono()/1000);
            } else if (threeD) {
                drawDpf(cv, P, 345, 12, { soot:d.soot, sootMax:threshold(), ash:d.ash, tDpf:d.tDpf, dp:d.dp, T, tUnit:tU() }, true);
            } else if (currentPage === 'Regeneration') {
                const reason = request.reason(d) || (requesting ? 'Checking DDE...' : null);
                if (reason === 'REGEN LOCKED') result = '';
                if (reason || (armed && (mono() >= armed.until || !sameSource(d,armed)))) armed = null;
                drawRegeneration(cv,P,d,reason,armed,mono() < resultUntil ? result : '',onRequest);
            } else {
                resetForce();
                [drawOverview, drawLive, drawHistory][PAGES.indexOf(currentPage)](cv, P, d, render);
            }
            if (threeD && shift) cv.xf();
            if (cv.chrome) {
                // full-screen layout: the kit's header with the pages as tabs
                G.frame(cv, P, tabs, page, [d.demo && { text: 'DEMO' }, running() && { text: 'REGENERATING', color: P.heat }, regenerationState(d.regenReq, d.stateTemp, d.active) === 'requested' && { text: 'REQUESTED', color: P.warn }]);
            } else {
                // iDrive layout: the HMI's title is over the page; the badges go top right of the page
                // (a running regeneration: Overview says so in its status, the other pages here)
                let xr = 1560;
                if (running() && page !== 0) {
                    const s = 'Regeneration running  ' + dur(d.demo ? demo.regen : (mono() - regen.t0) / 1000);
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
            if (k === 'demo' || k === 'experimentalRegen') resetForce();
            if(k==='engineProfile'){resetForce();currentPage='Overview';model='DPF';suspendModels();}
            if (k === 'demo') regen = null;
            if ((k === 'engineProfile' || k === 'experimentalRegen' || k === 'showGlowPlugs') && !pages().includes(currentPage)) {
                resetForce();
                setGlowOpen(false); setEgrOpen(false);
                currentPage = 'Overview';
            }
            // Keep the header in sync without drawing a hidden model behind Settings.
            if (display && display.sheet && display.tabInfo && (k === 'engineProfile' || k === 'experimentalRegen' || k === 'showGlowPlugs')) {
                display.tabInfo.tabs = pages();
                display.tabInfo.sel = display.tabInfo.tabs.indexOf(currentPage);
            }
        });
        function frameDelay() {
            if (!pageVisible()) return 500;
            if (animatedFlow) return petrol() ? 80 : 50;
            if (currentPage === 'Live data' || currentPage === 'History') return 500;
            if (currentPage === 'Overview' && running()) return 50;
            if (ctx.dpfPreview || (glowOpen && snap.demo)) return 100;
            if (!petrol() && (currentPage === '3D VIEW' || currentPage === 'Overview')) return 500;
            return 250;
        }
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

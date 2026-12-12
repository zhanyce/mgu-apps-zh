'use strict';
/**
 * Silnik (szs_engine) - the combustion engine's gauges on the centre screen: oil and coolant temperature, boost, and the
 * turbo cool-down advice (cooldown.js: how many seconds the engine should still idle after hard driving).
 * Values come from the car's own signals (SOME/IP: CDS temperatures, FES boost and torque). What they do not send is
 * read from the engine unit over the diagnostic link, READ ONLY (kit/readonly-diag.js), and only while the screen is
 * open (dme.js). Nothing is ever written to any control unit.
 * Every callback goes through guard(): nothing may throw out (three app crashes in ~33 s wipe every app).
 * Tunables: config.js. Node 8 only.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');
const P = require('./pages');
const V = require('./vitals');
const { createCooldown } = require('./cooldown');
const { createDme } = require('./dme');

const CDS = 'de.bmw.infotainment.vehicle.CDS', FES = 'de.bmw.infotainment.drivingexcitement.FES';
const BDS = 'de.bmw.infrastructure.analytics.BasicDataSet', EFF2 = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2';
const KOMBI = 'de.bmw.infotainment.KombiIF';
const isNum = (x) => typeof x === 'number' && isFinite(x);

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const guard = (name, fn) => function () {
            try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; }
        };
        try {
            const cfg = require('./config');
            const S = cfg.scaling;
            const store = V.createStore(cfg.gauges.staleMs, cfg.gauges.carStaleMs);
            const appStart = Date.now();
            const peak = {}, low = {};
            const put = (k, v, src) => {
                if (!isNum(v)) return;
                const now = Date.now();
                store.put(k, v, src, now);
                if (shown[k] !== undefined && shown[k] !== v) moving = true;    // a new value: the needle starts moving at once
                if (k === 'boost' && !engineOn()) return;               // the drive's peak boost: with the engine running only
                if (!isNum(peak[k]) || v > peak[k]) peak[k] = v;
                if (!isNum(low[k]) || v < low[k]) low[k] = v;       // the lowest (the HV voltage under load)
            };
            /** The first raw values of each signal go to the log, to check the scalings against on the car. */
            const rawSeen = {};
            const logRaw = (name, raw) => {
                const key = JSON.stringify(raw), l = rawSeen[name] || (rawSeen[name] = []);
                if (l.length >= 8 || l.indexOf(key) >= 0) return;
                l.push(key); log.info('raw ' + name + ': ' + key);
            };

            /* ---------- the car's own signals ---------- */
            let gearboxFirst = null, gearboxMoved = false, socRawMax = -1, driveMode = null;
            const extra = {
                [CDS]: {
                    statusEngineTemperature: guard('temperatures', (v) => {
                        logRaw('engine temperatures', v && [v.temperatureEngineDrive, v.temperatureEngineOilDrive]);
                        const t = V.decodeTemps(v, S);
                        put('coolant', t.coolant, 'car'); put('oil', t.oil, 'car');
                    }),
                },
                [EFF2]: {
                    statusChargeOfBatteryHybrid: guard('hv charge', (v) => {
                        logRaw('hv charge', v);
                        // the scale's check: the highest raw value seen (a full charge should reach 255)
                        const raw = v && typeof v === 'object' ? v.displayChargingConditionHighVoltageStorage : v;
                        if (isNum(raw) && raw > socRawMax) { socRawMax = raw; if (raw >= 200) log.info('hv charge: highest raw so far ' + raw); }
                        put('soc', V.decodeSoc(v, S), 'car');
                    }),
                    statusBatteryTemperature: guard('hv temperature', (v) => { logRaw('hv temperature', v); put('hvtemp', V.decodeHvTemp(v, S), 'car'); }),
                },
                [BDS]: {
                    // the gearbox oil: shown only once it moved (a car that does not fill the field sends one number)
                    basicDataSet: guard('gearbox oil', (v) => {
                        logRaw('gearbox oil', v && v.valueTemperatureTransmissionOil);
                        const t = V.scale(S.gearboxTemp, v && v.valueTemperatureTransmissionOil);
                        if (!isNum(t) || t <= -40 || t >= 160) return;
                        if (gearboxFirst === null) gearboxFirst = t;
                        else if (!gearboxMoved && Math.abs(t - gearboxFirst) >= cfg.gearboxMoveC) { gearboxMoved = true; log.info('gearbox oil: moving, shown'); }
                        if (gearboxMoved) put('gearbox', t, 'car');
                    }),
                },
                [KOMBI]: {
                    // the trip computer: the average consumption and the distance since the trip started
                    statusBordcomputerAverage: guard('trip average', (v) => { logRaw('trip average', v); put('fuel', V.decodeTripAvg(v), 'car'); }),
                    statusBordcomputerTravelData: guard('trip data', (v) => { logRaw('trip data', v && v.wayPassed); put('tripkm', V.decodeTripKm(v), 'car'); }),
                },
                [FES]: {
                    // the driving mode: the screen's colours (sport reddish, hybrid as always, electric bluish)
                    statusFESVehicleDynamicSwitchHMI: guard('driving mode', (v) => {
                        const name = V.decodeDriveMode(v);
                        if (name && name !== driveMode) { driveMode = name; log.info('driving mode: ' + name + ' -> ' + V.themeOf(name)); changed(); }
                    }),
                    statusSwitchDriveDynamicSport2: guard('boost', (v) => {
                        logRaw('FES boost', v && v.displayBoostPressure);
                        put('boost', V.decodeBoost(v, S, false), 'car');
                    }),
                },
            };
            // the kit's demo drive stays off: a gauge never shows made-up values in the car
            const carCtx = Object.assign({}, ctx, { settings: { get: (k) => (k === 'demo' ? 'off' : settings.get(k)), onChange: settings.onChange } });
            const car = new Car(carCtx, ['rpm', 'speed', 'torque'], extra);
            const live = () => { const d = car.data(); return d.demo ? {} : d; };
            function engineOn() { const r = live().rpm; return isNum(r) && r >= cfg.cooldown.engineOffRpm; }

            /* ---------- the turbo cool-down ---------- */
            // the heat survives a restart: read back from the data folder, saved every saveMs while it is not 0
            const coolFile = ctx.dataDir ? path.join(ctx.dataDir, 'cooldown.json') : null;
            let saved = null;
            try { if (coolFile && fs.existsSync(coolFile)) saved = JSON.parse(fs.readFileSync(coolFile, 'utf8')); } catch (e) { log.warn('cooldown: saved state not read: ' + e.message); }
            const cool = createCooldown(cfg.cooldown, saved, Date.now());
            if (saved) log.info('cooldown: restored heat ' + cool.state(Date.now()).heat.toFixed(2) + ' (saved ' + Math.round((Date.now() - saved.at) / 1000) + ' s ago)');
            let savedHeat = saved && saved.heat > 0 ? saved.heat : 0;
            function saveCool() {
                const st = cool.save();
                if (!coolFile || (st.heat === 0 && savedHeat === 0)) return;          // nothing to keep: no write
                const tmp = coolFile + '.tmp';
                fs.writeFileSync(tmp, JSON.stringify(st));
                fs.renameSync(tmp, coolFile);                                        // atomic: a power cut leaves the old file
                savedHeat = st.heat;
            }
            setInterval(guard('cooldown save', saveCool), cfg.cooldown.saveMs);
            let coolWas = '';
            setInterval(guard('cooldown', () => {
                const now = Date.now(), d = live();
                if (isNum(d.torque)) put('torque', d.torque, 'car');
                if (isNum(d.rpm)) put('rpm', d.rpm, 'car');
                put('power', V.powerKw(d.torque, d.rpm), 'car');
                cool.sample({ rpm: d.rpm, torque: d.torque, boost: store.get('boost', now), oil: store.get('oil', now), coolant: store.get('coolant', now) }, now);
                const s = cool.state(now), k = s.why + (s.sec ? ' ' + Math.ceil(s.sec / 15) * 15 : '');
                if (k !== coolWas) { coolWas = k; log.info('cooldown: ' + s.why + ', ' + s.sec + ' s, heat ' + s.heat.toFixed(2)); }
            }), 250);

            /* ---------- the engine unit, read only, while the screen is open ---------- */
            let link = null, dme = null, dmeAt = 0;
            // the car's own signal is missing: never came since the start (after the grace), or not for carStaleMs
            const missing = (k, now) => { const t = store.lastFrom(k, 'car'); return t ? now - t > cfg.gauges.carStaleMs : now - appStart > cfg.dme.signalGraceMs; };
            // a gauge's fallback is read only once its own control unit did not answer either
            const dmeFailed = (k) => !cfg.dme[k] || !!(dme && dme.status().failed[k]);
            function pollDme() {
                const now = Date.now();
                if (settings.get('dme') === 'off' || !ui.isVisible('MAIN') || now - dmeAt < cfg.dme.pollMs) return;
                dmeAt = now;
                const shows = (k) => cfg.layout.indexOf(k) >= 0 || cfg.tiles.some((t) => t[0] === k || t[0] === 't:' + k);
                const want = ['oil', 'coolant'].filter((k) => missing(k, now));
                if (shows('iat')) want.push('iat');                                  // intake air: the car's signals have none
                if (shows('hvv') || shows('power') || shows('hvbat')) want.push('hvv');                // the HV battery's voltage: only the SME has it
                if (shows('power')) want.push('hvi');                                // ...and its current: the electric power
                if (shows('avail') || shows('power')) { if (want.indexOf('hvv') < 0) want.push('hvv'); want.push('hvlim'); }   // ...and its discharge limit
                if (shows('timing') && engineOn()) want.push('timing');           // only with the engine running: else meaningless
                if (engineOn() && missing('boost', now)) want.unshift('boost');
                if (shows('gearbox') && missing('gearbox', now)) want.push('gearbox');     // from the gearbox unit
                // a fallback the screen shows now (the gearbox oil not sent): read it too, engine running
                Object.keys(cfg.fallback).forEach((k) => {
                    const fb = cfg.fallback[k];
                    if (cfg.layout.indexOf(k) >= 0 && !store.get(k, now) && dmeFailed(k) && cfg.dme[fb] && engineOn()) want.push(fb);
                });
                if (!want.length) return;
                if (!link) {
                    link = new ReadOnlyDiag(ctx.signals, log);
                    link.init().then(guard('dme ready', () => log.info('dme: link ' + (link.error ? 'error ' + link.error : 'ready'))), (e) => log.warn('dme: ' + e));
                    dme = createDme({ link, DidReader, cfg: cfg.dme, log, onValue: guard('dme value', (k, v) => {
                    put(k, v, k === 'gearbox' ? 'egs' : 'dme');
                    // the electric power: the battery's voltage x its current (read just before in the same round)
                    if (k === 'hvi') { const hv = store.get('hvv', Date.now()); if (isNum(hv)) put('ekw', -hv * v / 1000, 'dme'); }
                    // the power the battery can give now: its discharge limit x its voltage
                    if (k === 'hvlim') { const hv = store.get('hvv', Date.now()); if (isNum(hv)) { const kw = hv * v / 1000; if (kw >= 0 && kw < 300) put('avail', kw, 'dme'); } }
                }) });
                    return;
                }
                if (!link.ready) return;
                dme.round(want, now).catch((e) => log.warn('dme: ' + e));
            }
            setInterval(guard('dme', pollDme), 200);

            /* ---------- the centre screen ---------- */
            // the needles ease towards their values (a time constant of easeMs) instead of jumping; moving: still easing
            const shown = {};
            let moving = false, easedAt = 0;
            function ease(k, target, now, dt) {
                if (!isNum(target)) { delete shown[k]; return null; }
                const was = shown[k];
                if (!isNum(was) || dt <= 0) { shown[k] = target; return target; }
                const span = Math.max(1e-6, Math.abs(target) + Math.abs(was)), next = was + (target - was) * (1 - Math.exp(-dt / cfg.easeMs));
                shown[k] = Math.abs(next - target) / span < 0.002 ? target : next;
                if (shown[k] !== target) moving = true;
                return shown[k];
            }
            function model() {
                const now = Date.now(), g = {}, dt = easedAt ? Math.min(1000, now - easedAt) : 0;
                easedAt = now; moving = false;
                cfg.layout.concat(cfg.tiles.map((t) => t[0].replace(/^t:/, '')), Object.keys(cfg.fallback).map((k) => cfg.fallback[k]), ['oil', 'coolant', 'iat', 'gearbox', 'timing', 'power', 'ekw', 'rpm', 'soc', 'hvtemp', 'hvv', 'avail']).forEach((k) => {
                    if (g[k]) return;
                    const e = store.entry(k, now);
                    g[k] = { v: ease(k, e ? e.v : null, now, dt), src: e ? e.src : null, peak: peak[k], low: low[k] };
                });
                const sp = live().speed;
                // the ignition timing means nothing with the combustion engine off (driving electric): shown as off
                if (g.timing && !engineOn()) { g.timing.v = null; g.timing.off = true; }
                const phase = (now - sweepFrom) / cfg.sweepMs;
                return { theme: cfg.modeThemes === false ? 'hybrid' : V.themeOf(driveMode), gauges: g, cool: cool.state(now), cfg, parked: !(isNum(sp) && sp > 3), sweep: P.sweepAt(phase), sweepPhase: phase };
            }
            // the needle check: every time the screen opens, the needles run up and back once (redrawn fast meanwhile)
            let page = 0, drawQueued = false, sweepFrom = 0;
            const sweeping = () => P.sweepAt((Date.now() - sweepFrom) / cfg.sweepMs) !== null;
            const draw = guard('draw', () => {
                drawQueued = false;
                if (!ui.isVisible('MAIN')) return undefined;
                const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear('#000000');
                P.draw(page, cv, t, model());
                return ui.image('MAIN_GFX', cv);
            });
            function changed() { if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); } }
            let lastDraw = 0;
            setInterval(guard('redraw', () => {
                const now = Date.now();
                // fast while the needle check runs or a needle still eases, else every redrawMs
                const due = sweeping() || moving ? cfg.animMs : cfg.redrawMs;
                if (ui.isVisible('MAIN') && now - lastDraw >= due) { lastDraw = now; changed(); }
            }), 60);
            ui.onVisible(guard('visible', (name, on) => {
                if (name !== 'MAIN') return;
                if (on) { sweepFrom = Date.now(); changed(); } else if (link) link.cancel();                            // the screen left: drop the queued reads
            }));
            if (ctx.onTab) ctx.onTab(guard('tab', (i) => { page = Math.max(0, Math.min(P.TABS.length - 1, i | 0)); changed(); }));
            if (ctx.onLayout) ctx.onLayout(guard('layout', changed));
            if (ui.onFocus) ui.onFocus(guard('focus', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            settings.onChange(guard('settings', (key) => { log.info('setting ' + key + ' = ' + settings.get(key)); changed(); }));

            /* ---------- the log ---------- */
            let statsAt = Date.now();
            setInterval(guard('stats', () => {
                const now = Date.now();
                if (now - statsAt < cfg.statsLogMs && now >= statsAt) return;
                statsAt = now;
                const d = live(), f = (k) => { const e = store.entry(k, now); return e ? e.v.toFixed(k === 'boost' ? 2 : 0) + (e.src === 'dme' ? ' (dme)' : '') : '-'; };
                const s = cool.state(now);
                log.info('status: oil ' + f('oil') + ', coolant ' + f('coolant') + ', boost ' + f('boost') + ', rpm ' + (isNum(d.rpm) ? d.rpm.toFixed(0) : '-') +
                    ', torque ' + (isNum(d.torque) ? d.torque.toFixed(0) : '-') + ', cooldown ' + s.why + ' ' + s.sec + ' s' +
                    (link ? ', dme sent ' + link.stats.sent + ' replies ' + link.stats.replies + ' blocked ' + link.stats.blocked : ''));
            }), 10000);
            process.on('exit', () => {
                try { if (link) link.cancel(); } catch (e) { /* exiting */ }
                try { saveCool(); } catch (e) { /* exiting */ }
            });
            sweepFrom = Date.now();
            changed();
            log.info('started: Silnik ' + ((ctx.spec && ctx.spec.version) || '?') + ', dme ' + (settings.get('dme') || 'auto'));
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});

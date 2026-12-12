'use strict';
/**
 * Shift Lights - RPM shift lights on the instrument cluster (under the M logo) and the HUD, drawn by the
 * cluster-render service (cluster_render_client.js). The centre screen holds the settings pages (ui.js: Home, HUD,
 * Cluster, Behavior, About, Check), drawn only when something changes: no preview, no render loop.
 * 0.4.4: "Showing" comes from the renderer's read-back (hudcheck.verdict over output.status().proof), and a bounded
 * self-heal (hudcheck.healStep) runs on the 1 s tick, on every output change and on a wake (a wall-clock gap). "HUD" and
 * "Instrument cluster" are two on/off settings; each shows its own style, live.
 * The drive mode comes from the car (FES drive experience) when it sends one, else from the setting.
 * 0.4.7: the boost and oil gauges and the HEAT SOAK mark on the HUD (HUD > Gauges): car signal subscriptions only (FES boost and
 * torque, the accelerator pedal, lateral g, the car's units), never a diagnostic request. The boost fill eases toward the boost
 * (logic.makeFollower, a step at most every boostBar.minStepMs while it moves); heatsoak.js judges a power pull-back.
 * Tunables: config.js. Pure maths: logic.js, geom.js. Every callback goes through safety.guard: nothing may throw
 * out of the main loop (the kit exits on an uncaught exception, and the car wipes then uninstalls an app
 * that crashes). Kill switches: both on/off settings off, or the kill file whose path is logged at start.
 */
const fs = require('fs');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const L = require('./logic');
const { createSafety } = require('./safety');
const { createOutput } = require('./output');
const { createRpmPoll, pct } = require('./rpmpoll');
const { ClusterRender } = require('./cluster_render_client');
const { Canvas } = require('./kit/canvas');
const { createUi } = require('./ui');
const HC = require('./hudcheck');
const P = require('./pages');
const HS = require('./heatsoak');

const RATE_LOG_MS = 30000;
const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const CDS = 'de.bmw.infotainment.vehicle.CDS';
const VEHICLE = 'de.bmw.infotainment.vehicle.Vehicle';     // statusDayNightChangeOver: the car's day / night (Night dim Auto)
const PEDAL = 'de.bmw.powertrain.AcceleratorPedal';         // 0.4.7: the HEAT SOAK rule's full-pedal gate
const CDS2 = 'de.bmw.infotainment.vehicle.CDS2';            // 0.4.7: lateral g (a corner never counts as a power pull-back)
const PRESS_UNITS = { 1: 'BAR', 2: 'KPA', 3: 'PSI', BAR: 'BAR', KPA: 'KPA', PSI: 'PSI' }, TEMP_UNITS = { 1: 'C', 2: 'F', C: 'C', F: 'F' };
const RAW_LOG_N = 10;           // 'boost: raw' / 'pedal: raw' lines: the first this many distinct values (their scales are unproven)
const PEDAL_WAIT_MS = 60000;    // no pedal value this long after the start: 'this car sends none' (the HEAT SOAK mark cannot show)
const NM_TO_LBFT = 0.737562;
const DN_LOG_MAX = 50;
const VERDICT_LOG_MAX = 200;    // 'hud check: <verdict>' lines at most a start (one per new verdict; car-logs.sh collects them)      // day / night log lines at most (one per new value)

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        try {
            const checked = L.validateConfig(require('./config'));
            const cfg = checked.cfg;
            checked.errors.forEach((e) => log.warn('config: ' + e));
            const safety = createSafety({ cfg, log });
            const guard = safety.guard;
            // SHIFTLIGHTS_CR_SOCKET: the emulator's fake service; unset on the car (the client's default path)
            const makeCanvas = (w, h) => new Canvas(w, h);
            // onChange: a link / target / layer / status / rebuild change redraws the pages and runs the HUD check (queued:
            // never inside output.apply); onRebuildDue: a self-heal's gap is over, make the layers again
            const output = createOutput({ ClusterRender, socketPath: process.env.SHIFTLIGHTS_CR_SOCKET || undefined, log, cfg, guard, makeCanvas,
                onChange: () => { if (viewKey() !== drawnKey) changed(); queueHeal(); }, onRebuildDue: () => refreshNow() });
            const killPath = safety.killFile(ctx.dataDir);
            log.info('kill switch file: ' + killPath);

            const get = (k) => settings.get(k);
            // 0.2.x saved "enabled" + "display": move them to the two on/off settings once; 0.4.3: a saved old HUD default
            // to today's, a manual night dim that was on to Night dim On (before any listener)
            const moves = L.migrateSettings(get, cfg);
            moves.forEach((w) => { try { settings.set(w[0], w[1]); } catch (e) { log.warn('settings migration ' + w[0] + ': ' + e); } });
            if (moves.length) log.info('settings migrated to v' + L.SETTINGS_V + ': ' + JSON.stringify(moves));

            // the settings pages: drawn on a change only (a setting, a tab, the layout, a status event), coalesced
            // into one guarded draw; never from refresh() or the rpm path. The kit resends the last frame by itself.
            const pages = createUi(() => changed());
            let drawQueued = false, drawnKey = '';
            const model = () => ({ get, schema: settings.schema || (ctx.spec && ctx.spec.settings) || [], cfg, carMode, offReason: offReason(), version: (ctx.spec && ctx.spec.version) || '',
                night: nightInfo(), proof: output.status().proof, heal: heal || {}, now: Date.now(), pedal: pedalState() });
            // what the shown page says: a renderer event redraws only when it changes that (not every layer event or status reply)
            const viewKey = () => { try { return JSON.stringify(P.view(pages.page(), model())); } catch (e) { return String(Date.now()); } };
            const draw = guard('draw', () => {
                drawQueued = false;
                if (!ui.isVisible('MAIN')) return;
                const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg), m = model();
                drawnKey = JSON.stringify(P.view(pages.page(), m));
                pages.draw(cv, t, m, act);
                return ui.image('MAIN_GFX', cv);
            });
            function changed() { if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); } }
            /** What a page button does: its settings writes (settings.onChange then redraws), or a command (the Check tab). */
            const act = (writes, cmd) => guard('ui ' + (cmd || writes.map((w) => w[0]).join(' ')), () => {
                writes.forEach((w) => settings.set(w[0], w[1]));
                if (cmd === 'hudReset') { log.info('hud check: Reset HUD drawing pressed'); healCheck('manual'); }
                else if (cmd === 'refresh') output.requestStatus();
                if (cmd) changed();
            });

            // the HUD check (0.4.4): heal = hudcheck.healStep's state (a fresh start opens a window), lastTick = the 1 s tick's clock
            let heal = null, lastTick = null, healQueued = false, lastVerdict = '', verdictLogged = 0, lastRestartedAt = null;
            /** The display the check judges: the HUD unless only the cluster shows. */
            const primary = () => (L.readDisplays(get).display === 'cluster' ? 'cluster' : 'hud');
            function healCheck(trigger) {
                const p = output.status().proof, which = primary(), ds = L.readDisplays(get), s = (sel || readSel())[which];
                const v = HC.verdict({ which, on: ds[which], shown: ds.display === which || ds.display === 'both', offReason: offReason(), proof: p, level: L.levelOf(cfg, s), night: s.night, heal });
                const mine = p.layers.filter((l) => l.which === which)[0], r0 = p.status && mine ? p.status.rendering[mine.target] : null;
                // logged when the verdict or the give-up changes (not on every new count in its detail)
                const vk = which + ' ' + v.code + ' ' + v.text + ' ' + !!(heal && heal.gaveUp);
                if (vk !== lastVerdict && verdictLogged < VERDICT_LOG_MAX) { verdictLogged++; log.info('hud check: ' + which + ' ' + v.code + ': ' + v.text + (v.detail ? ' (' + v.detail + ')' : '')); }
                lastVerdict = vk;
                const before = heal;
                // the service restarted (a guard-reset, a Store update): a new window for the self-heal, once per restart
                const relinked = !!p.restartedAt && p.restartedAt !== lastRestartedAt;
                lastRestartedAt = p.restartedAt;
                if (relinked) log.info('hud check: renderer restarted: self-heal re-armed');
                const g = p.status && mine ? p.status.guard[mine.target] : null;
                const r = HC.healStep(heal, { wake: trigger === 'wake', manual: trigger === 'manual', code: v.code, madeAt: p.madeAt,
                    statusAt: p.status ? p.status.at : null, kind: r0 ? r0.kind : '', others: !!(p.status && p.status.others.length),
                    disabled: !!(g && g.disabled), dcsmUp: p.status && p.status.dcsm ? p.status.dcsm.up : null, relinked }, Date.now(), cfg.hudCheck);
                heal = r.st;
                if (r.action === 'rebuild') {
                    output.rebuild(r.why);
                    setTimeout(changed, cfg.hudCheck.manualCooldownMs + 50);     // Reset HUD drawing is pressable again: redraw it
                } else if (/^gave up/.test(r.why) && !(before && before.gaveUp)) log.warn('hud check: ' + r.why + ' automatic rebuilds: ' + v.text + ' (' + v.detail + ')');
                else if (trigger === 'manual') log.info('hud check: Reset HUD drawing not run (' + r.why + ')');
                if (heal !== before) changed();
            }
            const healNow = guard('hud check', healCheck);
            function queueHeal() { if (!healQueued) { healQueued = true; setTimeout(() => { healQueued = false; healNow('change'); }, 0); } }

            let carMode = null;     // the car's drive mode (logic.driveModeOf), null until it sends one
            // "Fast RPM": Car's own rpm handler, counted on the subscription and fed by the getter when the car's
            // updates are slow, so the polled rpm goes through Car (data(), gear guess, onSample) like any other
            const poll = createRpmPoll({ cfg: cfg.rpm, log, enabled: () => L.readLead(cfg, get).poll && !offReason() && !d.demo });
            // the car's day / night for Night dim Auto: st = logic.nightStep's state, raw = the last value seen (for the pages),
            // sub = the watch's result (an error: this unit has no such signal; the installer drops it, app.json _optional)
            const dn = { st: null, raw: undefined, sub: null, last: '', logged: 0 };
            /** A day / night word ('night' | 'day', or null from the timer) through the hold; a change refreshes at once. */
            function dayNight(seen) {
                const before = dn.st ? dn.st.night : null;
                dn.st = L.nightStep(dn.st, seen, Date.now(), cfg.nightHoldMs);
                if (dn.st.night === before) return;
                log.info('night dim auto: the car says ' + (dn.st.night ? 'night' : 'day') + ' (' + JSON.stringify(dn.raw) + ')');
                refreshNow();
                changed();
            }
            const carNight = () => (dn.st ? dn.st.night : null);
            const nightInfo = () => ({ night: carNight(), raw: dn.raw, sub: !dn.sub ? 'waiting' : dn.sub.error ? 'missing' : 'present' });
            // 0.4.7: the car's values the gauges and the HEAT SOAK rule read that Car does not keep (boost: raw x 0.01, in the car's
            // pressure unit; pedal %; lateral g), the car's units, what the 30 s line counts, the pedal's watch result and seen state
            const sc = (k, raw) => {
                const c = cfg.scaling[k];
                if (!c || typeof raw !== 'number' || !isFinite(raw) || raw === c.invalid) return null;
                return raw * c.factor + c.offset;
            };
            const vals = { boost: null, pedal: null, gLat: null }, carUnits = { press: null, temp: null };
            const notified = { boost: 0, pedal: 0, torque: 0 }, rawSeen = { boost: Object.create(null), pedal: Object.create(null) }, rawCount = { boost: 0, pedal: 0 };
            const pedal = { sub: null, seen: false, noneLogged: false };
            /** 'boost: raw 200, car pressure PSI' / 'pedal: raw 4000': the first RAW_LOG_N distinct raw values of each. */
            const rawLog = (what, raw, extra) => {
                const k = String(raw).slice(0, 40);
                if (rawCount[what] >= RAW_LOG_N || rawSeen[what][k]) return;
                rawSeen[what][k] = true; rawCount[what]++;
                log.info(what + ': raw ' + k + (extra || ''));
            };
            const started0 = process.hrtime();
            /** Milliseconds since the start, monotonic (the follower's and heat soak's clock; a wall-clock jump never moves it). */
            const upMs = () => { const t = process.hrtime(started0); return t[0] * 1e3 + t[1] / 1e6; };
            /** The pedal signal for the HUD page: 'seen' (a valid value this run), 'none' (no such interface, or nothing in 60 s), 'wait'. */
            const pedalState = () => (pedal.seen ? 'seen' : (pedal.sub && pedal.sub.error) || upMs() >= PEDAL_WAIT_MS ? 'none' : 'wait');
            // emulator hooks (emufeed.js, only with SHIFTLIGHTS_EMU_FEED set, never on a car): the handlers each interface was watched with
            const hooks = { handlers: Object.create(null) };
            const watched = [];
            const signals = ctx.signals && Object.assign({}, ctx.signals, {
                watch(iface, inst, handlers, lg, opts) {
                    const own = iface === CDS && handlers && typeof handlers.statusEngineSpeed2 === 'function' ? handlers.statusEngineSpeed2 : null;
                    let h = own ? Object.assign({}, handlers, { statusEngineSpeed2: poll.wrap(own) }) : handlers;
                    if (iface === FES && h && typeof h.statusActualValueTorque2 === 'function') {
                        const tq = h.statusActualValueTorque2;
                        h = Object.assign({}, h, { statusActualValueTorque2: (x) => { notified.torque++; return tq(x); } });
                    }
                    (hooks.handlers[iface] = hooks.handlers[iface] || []).push(h);
                    const p = Promise.resolve(ctx.signals.watch(iface, inst, h, lg, opts));
                    watched.push(p);
                    if (own) p.then(guard('rpm poll attach', (res) => poll.attach(res, own)), () => {});
                    if (iface === VEHICLE) p.then(guard('day night watch', (res) => { dn.sub = res || null; changed(); }), () => {});
                    if (iface === PEDAL) {
                        p.then(guard('pedal watch', (res) => {
                            pedal.sub = res || null;
                            if (res && res.error) log.warn('pedal: ' + res.error + ' (the HEAT SOAK mark cannot show without it)');
                            changed();
                        }), () => {});
                    }
                    return p;
                },
            });
            const car = new Car(Object.assign({}, ctx, { signals }), ['rpm', 'temps', 'speed', 'gear', 'torque'], {
                [FES]: {
                    // 0.4.7: the sport display's boost (raw x 0.01, bar, or 0.1 psi a step on a psi car: logic.fesBoostBar)
                    statusSwitchDriveDynamicSport2: guard('boost', (x) => {
                        const raw = x && x.displayBoostPressure;
                        notified.boost++;
                        rawLog('boost', raw, ', car pressure ' + (carUnits.press || '?'));
                        vals.boost = sc('boost', raw);
                        refreshNow();
                    }),
                    statusFESVehicleDynamicSwitchHMI: guard('drive mode', (v) => {
                        const m = L.driveModeOf(v && v.actualValueModeDrivingExperience);
                        if (m === carMode) return;
                        carMode = m;
                        log.info('car drive mode ' + JSON.stringify(v && v.actualValueModeDrivingExperience) + ' -> ' + (m || 'none: using the setting'));
                        refreshNow();
                        changed();
                    }),
                },
                [PEDAL]: {
                    AngleAcceleratorPedal: guard('pedal', (x) => {
                        const raw = x && x.actualValueAngleAcceleratorPedal, v = sc('pedal', raw);
                        notified.pedal++;
                        rawLog('pedal', raw);
                        vals.pedal = v !== null && v >= cfg.scaling.pedal.min && v <= cfg.scaling.pedal.max ? v : null;
                        if (vals.pedal !== null && !pedal.seen) { pedal.seen = true; changed(); }
                    }),
                },
                [CDS2]: {
                    // stored only: the accel group would emit a sample on every longitudinal tick
                    statusLateralAccelerationMassCenter: guard('lateral g', (x) => {
                        const a = sc('accel', x && x.lateralAccelerationCentreOfGravity);
                        vals.gLat = a === null ? null : a / 9.80665;
                    }),
                },
                [VEHICLE]: {
                    statusNewCurrentUnitsStatusExt: guard('car units', (x) => {
                        const pr = PRESS_UNITS[x && x.unitOfMeasurementAirPressure] || null, te = TEMP_UNITS[x && x.unitOfMeasurementTemperature] || null;
                        if (pr === carUnits.press && te === carUnits.temp) return;
                        carUnits.press = pr; carUnits.temp = te;
                        log.info('car units: pressure ' + (pr || '?') + ', temperature ' + (te || '?'));
                        refreshNow();
                    }),
                    statusDayNightChangeOver: guard('day night', (v) => {
                        const raw = L.dayNightRaw(v), seen = L.dayNightOf(v), txt = JSON.stringify(v);
                        dn.raw = raw === undefined ? null : raw;
                        if (txt !== dn.last) {
                            dn.last = txt;
                            if (dn.logged < DN_LOG_MAX) { dn.logged++; log.info('car day/night ' + txt + ' -> ' + (seen || 'no day / night word')); }
                            changed();
                        }
                        dayNight(seen);
                    }),
                },
            });
            let d = {}, mt = null, th = null, states = { cluster: null, hud: null }, killed = safety.pollKill(fs, killPath);
            let samples = 0, logged = {}, lastMtKey = '', sel = null, lastStyles = { cluster: '', hud: '' };
            let lead = L.makeLead(cfg.rpm), sampleT = null, litChanges = 0, refreshMs = [];
            // 0.4.7: the boost fill's follower and its step timer (easeTimer: a refresh minStepMs on while it has not landed); the
            // HEAT SOAK rule's state (monotonic time); soakWall: the last step's wall clock, so a head unit asleep past offResetMs
            // (the monotonic clock stops then) also forgets it (KB-ANY-203); speedAt: when the speed last changed (kmh stale after)
            let follow = L.makeFollower(cfg.boostBar), easeTimer = null, soak = null, soakWall = null, speedAt = null, lastSpeed;
            let gaugeSendsAt = 0;
            const OFF = { lit: 0, red: false, flashing: false, flashT0: null }, warned = Object.create(null);
            // "Start with the car" off: the platform starts the app anyway, so nothing is sent until MAIN was shown
            let opened = ui.isVisible('MAIN');
            ui.onVisible(guard('visible', (name, v) => {
                if (name !== 'MAIN' || !v) return;
                if (!opened) { opened = true; refreshNow(); }
                changed();
            }));

            /** Both displays' style settings, checked (a bad saved value falls back, logged once per value). */
            function readSel() {
                const s = { cluster: L.readStyle(cfg, get, 'cluster', carNight()), hud: L.readStyle(cfg, get, 'hud', carNight()) };
                s.cluster.warnings.concat(s.hud.warnings).forEach((w) => { if (!warned[w]) { warned[w] = true; log.warn('settings: ' + w); } });
                return s;
            }
            /** The lead setting, checked (a bad saved value falls back, logged once per value). */
            function readLead() {
                const r = L.readLead(cfg, get);
                r.warnings.forEach((w) => { if (!warned[w]) { warned[w] = true; log.warn('settings: ' + w); } });
                return r;
            }
            /**
             * A display's next state for its style's lights; a new style starts from off. p: lead(). The bracket style has
             * no lights: one stand-in light, so its fill still turns red and flashes at the shift point (0.4.2).
             */
            function next(which, now, p) {
                const lights = L.lightsOf(cfg, which, sel[which].style) || { count: 1, reds: 1 };
                const prev = sel[which].style === lastStyles[which] ? states[which] : null;
                lastStyles[which] = sel[which].style;
                return L.step(prev, p.rpm, th, lights.count, cfg, now, lights.reds, p.add);
            }

            const eff = () => L.effectiveMode(carMode, get, cfg);
            const offReason = () => {
                if (killed) return 'OFF: kill file';
                if (L.readDisplays(get).display === 'off') return 'OFF: HUD and cluster are both off';
                if (safety.tripped()) return 'STOPPED after errors: turn HUD or cluster off and on';
                if (get('autoStart') === false && !opened) return 'WAITING: open Shift Lights once (Start with the car is off)';
                const e = eff();
                if (L.holdForSportPlus(get('onlySportPlus'), e)) return 'WAITING FOR SPORT+ (now ' + e.mode.toUpperCase().replace('PLUS', '+') + ')';
                return d.demo ? 'DEMO DATA: nothing sent to the cluster' : '';
            };

            /** The HUD shows gauges now: the HUD is the display (or both), the output active, and a gauge toggle on. */
            const gaugesShown = () => {
                const ds = L.readDisplays(get).display, g = sel && sel.hud.gauges;
                return (ds === 'hud' || ds === 'both') && !offReason() && !!g && (g.boost || g.oil || g.soak) && sel.hud.style !== 'bar';
            };
            /** What output.apply draws in the gauges: the fills (boost through the follower), the oil zone, the mark. */
            function gaugeView() {
                const f = L.gaugeFractions(cfg.hudStyles.gauges, L.fesBoostBar(vals.boost, carUnits.press), d.oil);
                const boost = follow(f.boost, upMs());
                return { boost, oil: f.oil, zone: f.zone, soak: !!(sel.hud.gauges && sel.hud.gauges.soak && soak && soak.on && !d.demo) };
            }
            /** One HEAT SOAK step (heatsoak.js) from the latest values: on every sample and the 1 s tick. True when `on` changed. */
            function soakStep(now) {
                if (soakWall !== null && now - soakWall >= cfg.heatSoak.offResetMs) soak = null;
                soakWall = now;
                const kmh = typeof d.speed === 'number' && speedAt !== null && now - speedAt >= 0 && now - speedAt <= cfg.heatSoak.speedStaleMs ? d.speed : null;
                const x = d.demo ? {} : { pedal: vals.pedal, rpm: d.rpm, torque: d.torque, boost: L.fesBoostBar(vals.boost, carUnits.press), gear: d.gear, kmh, oil: d.oil, gLat: vals.gLat };
                const was = !!(soak && soak.on);
                soak = HS.step(soak, x, upMs(), cfg.heatSoak);
                if (soak.ev) log.info(soakLine(soak.ev));
                return soak.on !== was;
            }
            /** heat soak: on (power pull-back: torque 251 of 332 lb-ft (76 %), boost 13.1 of 17.4 psi, gear 3, 4800 rpm, pedal 100 %, oil 228 F, held 2.0 s) */
            function soakLine(e) {
                const n = (a) => typeof a === 'number' && isFinite(a), r = (a, k) => (n(a) ? String(Math.round(a * (k || 1))) : '?');
                const psi = (b) => (n(b) ? (b * L.PSI_PER_BAR).toFixed(1) : '?');
                const pct = n(e.tq) && n(e.refTq) && e.refTq > 0 ? Math.round(100 * e.tq / e.refTq) + ' %' : '?';
                const why = e.kind === 'on' ? 'power pull-back' : e.why === 'recovered' ? 'recovered' : 'no hard pull for ' + Math.round(e.heldMs / 1000) + ' s';
                return 'heat soak: ' + e.kind + ' (' + why + ': torque ' + r(e.tq, NM_TO_LBFT) + ' of ' + r(e.refTq, NM_TO_LBFT) + ' lb-ft (' + pct + '), boost ' +
                    psi(e.boost) + ' of ' + psi(e.refBoost) + ' psi, gear ' + r(e.gear) + ', ' + r(e.rpm) + ' rpm, pedal ' + r(e.pedal) + ' %, oil ' +
                    (n(e.oil) ? Math.round(e.oil * 1.8 + 32) : '?') + ' F, held ' + (e.heldMs / 1000).toFixed(1) + ' s)';
            }

            /** Thresholds, states and output from the latest sample and settings. */
            function refresh(now) {
                mt = L.modeThresholds(cfg, get, eff().mode);
                const k = JSON.stringify(mt);
                if (k !== lastMtKey) { lastMtKey = k; log.info('thresholds ' + k); if (mt.invalid) log.warn('the ' + mt.mode + ' start/shift settings do not fit (shift 200+ over start, under the limit): using config.js'); }
                th = L.thresholds(cfg, mt, d.oil);
                sel = readSel();
                const p = lead(d.rpm, sampleT !== null ? sampleT : now, readLead().leadMs);
                const before = states;
                states = { cluster: next('cluster', now, p), hud: next('hud', now, p) };
                if (!before.cluster || !before.hud || before.cluster.lit !== states.cluster.lit || before.hud.lit !== states.hud.lit) litChanges++;
                const active = !offReason();
                const display = L.readDisplays(get).display;
                const gauges = gaugeView();
                output.apply({ display, active, sel, states, rpm: p.rpm, th, gear: L.gearGlyph(d.stage, d.gear), flashMode: L.readFlashMode(get), gauges });
                // the boost fill has not landed: one more step minStepMs on, so it eases even when no sample comes
                if (!follow.settled() && !easeTimer && gaugesShown() && sel.hud.gauges.boost) {
                    easeTimer = setTimeout(guard('boost ease', () => { easeTimer = null; refresh(Date.now()); }), cfg.boostBar.minStepMs);
                }
                const s = states.cluster, h = states.hud;
                // no lit counts here: a log line is a synchronous file write, and the lights change many times a second
                const line = { cluster: sel.cluster.style, hud: sel.hud.style, red: s.red || h.red, flash: s.flashing || h.flashing, display, active };
                if (JSON.stringify(line) !== JSON.stringify(logged)) { logged = line; log.info('state ' + JSON.stringify(line) + ' lit ' + s.lit + '/' + h.lit + ' rpm ' + (isFinite(d.rpm) ? Math.round(d.rpm) : 'n/a') + (d.demo ? ' demo' : '')); }
            }
            const refreshNow = guard('refresh', () => refresh(Date.now()));

            safety.onTrip(() => { output.apply({ display: 'off', active: false, sel, states }); changed(); });
            car.onSample(guard('sample', (data, t) => {
                d = data; samples++; sampleT = typeof t === 'number' ? t : null;
                const t0 = process.hrtime(), now = Date.now();
                if (d.speed !== lastSpeed) { lastSpeed = d.speed; speedAt = now; }
                soakStep(now);
                refresh(now);
                const dt = process.hrtime(t0);
                if (refreshMs.length < 2000) refreshMs.push(dt[0] * 1e3 + dt[1] / 1e6);
            }), guard('source', () => { states = { cluster: OFF, hud: OFF }; lead = L.makeLead(cfg.rpm); follow = L.makeFollower(cfg.boostBar); sampleT = null; changed(); }));
            const ms = (v) => (v === null ? '-' : v.toFixed(v < 10 ? 1 : 0));
            setInterval(guard('rate', () => {
                const r = poll.stats();
                // "rpm samples/s:" = every Car sample (rpm, speed and polled ticks); notified = the car's rpm notifications alone
                log.info('rpm samples/s: ' + (samples * 1000 / RATE_LOG_MS).toFixed(1) + (d.demo ? ' (demo)' : '') +
                    ', notified/s ' + r.notified.toFixed(1) + ' gap p50/p90 ' + ms(r.gapP50) + '/' + ms(r.gapP90) + ' ms' +
                    ', polled/s ' + r.polled.toFixed(1) + ' rtt p50/max ' + ms(r.rttP50) + '/' + ms(r.rttMax) + ' ms, poll failures ' + r.fails +
                    ', refresh p50/max ' + ms(pct(refreshMs, 0.5)) + '/' + ms(pct(refreshMs, 1)) + ' ms, lit changes ' + litChanges +
                    ', boost notified/s ' + (notified.boost * 1000 / RATE_LOG_MS).toFixed(1) + ', pedal notified/s ' + (notified.pedal * 1000 / RATE_LOG_MS).toFixed(1) +
                    ', torque notified/s ' + (notified.torque * 1000 / RATE_LOG_MS).toFixed(1) + ', gauge sends/s ' + ((output.status().gauges.sends - gaugeSendsAt) * 1000 / RATE_LOG_MS).toFixed(1));
                samples = 0; litChanges = 0; refreshMs = [];
                notified.boost = 0; notified.pedal = 0; notified.torque = 0; gaugeSendsAt = output.status().gauges.sends;
            }), RATE_LOG_MS);

            const was = { hudOn: get('hudOn') === true, clusterOn: get('clusterOn') === true };
            settings.onChange(guard('settings', (key, value) => {
                if (key === 'hudOn' || key === 'clusterOn') {
                    if (value === true && !was[key] && safety.tripped()) { safety.reset(); log.info('safety reset by the ' + key + ' setting'); }
                    was[key] = value === true;
                }
                refreshNow();
                changed();
            }));
            setInterval(guard('kill', () => {
                // a wake: the wall clock jumped forward past wakeGapMs between ticks (the head unit slept); back: just resync
                const now = Date.now(), woke = lastTick !== null && now - lastTick > cfg.hudCheck.wakeGapMs;
                if (woke) log.info('hud check: wake (' + Math.round((now - lastTick) / 1000) + ' s with no tick)');
                lastTick = now;
                healNow(woke ? 'wake' : 'tick');
                const k = safety.pollKill(fs, killPath);
                if (k !== killed) { killed = k; log.warn(k ? 'kill file found: output off' : 'kill file gone: output allowed'); refreshNow(); changed(); }
                if (dn.st && dn.st.want !== null && dn.st.want !== dn.st.night) dayNight(null);    // Night dim Auto: a change that held
                // 0.4.7: heat soak's idle and long-off rules run without samples (the boost fill's last value lands by the ease timer)
                if (soakStep(now)) refreshNow();
                if (!pedal.seen && !pedal.noneLogged && pedalState() === 'none') {
                    pedal.noneLogged = true;
                    log.warn('pedal: no value from the car (the HEAT SOAK mark cannot show without it)');
                    changed();
                }
            }), cfg.safety.killPollMs);
            ui.onClick('BTN_HUD', guard('hud on/off', () => settings.cycle('hudOn')));
            ui.onClick('BTN_CLUSTER', guard('cluster on/off', () => settings.cycle('clusterOn')));

            // where the kit runs the screen the pages do the bar's jobs, so its buttons go; elsewhere they stay and
            // BTN_ALL opens the HMI's settings list (every setting)
            if (ctx.hideButton) ['BTN_HUD', 'BTN_CLUSTER', 'BTN_ALL'].forEach((b) => ctx.hideButton(b));
            ui.onClick('BTN_ALL', guard('settings button', () => ui.open && ui.open('SETTINGS')));
            if (ctx.onTab) ctx.onTab(guard('tab', (i) => { pages.tab(i); if (P.IDS[pages.page()] === 'check') output.requestStatus(); changed(); }));
            if (ctx.onLayout) ctx.onLayout(guard('layout', changed));
            if (ui.onFocus) ui.onFocus(guard('focus', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            Promise.all(watched).then(guard('rpm poll start', () => poll.start()), (e) => log.warn('rpm poll not started: ' + e));
            if (process.env.SHIFTLIGHTS_EMU_FEED) require('./emufeed').start(process.env.SHIFTLIGHTS_EMU_FEED, hooks, log, guard);
            refreshNow();
            changed();
            const lr = readLead();
            const s0 = sel || readSel();
            log.info('started: show ' + L.readDisplays(get).display + ', mode ' + JSON.stringify(eff()) + ', cluster ' + s0.cluster.style + ', hud ' + s0.hud.style +
                ', gauges boost ' + (s0.hud.gauges.boost ? 'on' : 'off') + ' oil ' + (s0.hud.gauges.oil ? 'on' : 'off') + ' heat soak ' + (s0.hud.gauges.soak ? 'on' : 'off') +
                ', flash ' + L.readFlashMode(get) + ', night dim hud ' + s0.hud.nightMode + ' cluster ' + s0.cluster.nightMode +
                ', lead ' + lr.leadMs + ' ms, rpm poll ' + (lr.poll ? 'on' : 'off') +
                ', hudcheck verify ' + cfg.hudCheck.verifyMs + ' gap ' + cfg.hudCheck.gapMs + ' max ' + cfg.hudCheck.maxAuto + ' backoff ' + cfg.hudCheck.backoffMs);
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});

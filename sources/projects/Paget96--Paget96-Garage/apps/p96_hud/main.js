// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * HUD: the app's wiring. The car's driving signals (kit car.js: revs, gear, temperatures) make the HUD frame; the
 * pages (pages.js) show it as the driver will see it and glass.js puts it on the head-up display through
 * cluster-render, which steps it aside for calls, messages and the steering wheel's lists. The next turn and the map
 * are the next parts (T42). Reads only, writes nothing to the car.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const mgu = require('./kit/mgu');
const fs = require('fs');
const path = require('path');
const Car = require('./kit/car');
const LastMinute = (function () { try { return require('./garage_lastminute'); } catch (e) { return require('../../lib/lastminute'); } })();
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const E = require('./garage_engine');
const UI = require('./garage_ui');
const Report = require('./garage_report');
const P = require('./pages');
const D = require('./demo');
const H = require('./hud-draw');
const { Glass, roomOf } = require('./glass');
const { DriveGate } = require('./drive');
const { Call, IFACE: CALL_IFACE } = require('./call');
const Nav = require('./nav');
const Limiter = require('./limiter');
const Cold = require('./cold');
const CM = require('./coldmark');
const TM = require('./turnmark');
const RM = require('./regenmark');
const CE = require('./centre');
const { ShownSpeed } = require('./shownspeed');
const { CarSign } = require('./carsign');
const { Limit } = require('./limit');
const { MapGet } = require('./mapget');
const { Panel, freshTyres } = require('./panel');
const { attackOf, gearSlam, accentOf } = require('./panel-draw');
const { Guard, KILL_NAME } = require('./guard');
const { ShiftCue } = require('./shiftcue');
const { Temps } = require('./temps');
const LowTyre = require('./lowtyre');
const { GearHold, letterOf } = require('./gearletter');
const { DigitHold } = require('./digits');
const Ind = require('./indicator');
const MH = require('./modehud');
const SNAP = require('./snapshot');
const EX = require('./example');
const { Launch } = require('./launch');
const { EngineWarn } = require('./warn');
const { PullWatch } = require('./power');
const { ShiftPoint } = require('./shiftpoint');
const { Downshift } = require('./downshift');
const CarMap = require('./carmap');
const Bus = (function () { try { return require('./garage_bus'); } catch (e) { return require('../../lib/bus'); } })();
const { DriveMode, modeClass } = (function () { try { return require('./garage_drivemode'); } catch (e) { return require('../../lib/drivemode'); } })();
const { GearOil } = (function () { try { return require('./garage_gearoil'); } catch (e) { return require('../../lib/gearoil'); } })();

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        // the kill file's path is the first line we log (F286): a file DISABLE there keeps the glass and the cluster off
        const killFile = ctx.dataDir ? path.join(ctx.dataDir, KILL_NAME) : null;
        if (killFile) log.info('hud: kill file ' + killFile + ' (create it to keep the HUD and the cluster picture off)');
        UI.attach(ctx);
        const val = (k) => { const v = settings.get(k); return v !== undefined && v !== null ? v : P.DEFAULTS[k]; };
        const now = () => Date.now(), t0 = now();
        const car = new Car(ctx, ['rpm', 'speed', 'temps', 'gear', 'clusterGear', 'accel', 'torque', 'pedal', 'program', 'paddle']);
        const usingDemo = () => UI.demoOn(val('demo'));
        // the timers below, guarded (F286): an error in one would end the app, and a crash wipes its data folder
        // a file DISABLE in the data folder keeps the glass and the cluster off (F286); its path is the first log line
        const guard = new Guard(log, null, killFile);
        // no glass and no cluster picture until MainApp has the app registered and initialized (F217 point 2, T616);
        // a kit without ctx.initialized holds nothing back
        let registered = !ctx.initialized;
        if (ctx.initialized) ctx.initialized.then((ok) => { registered = ok === true; if (!registered) log.warn('hud: not initialized, no picture'); });
        // the speed as the dashboard shows it (setting Speed): a car without the signal keeps the true speed
        const dash = new ShownSpeed();
        // the car's own speed limit and cruise speed: logged only, until a drive shows what they mean (I405)
        const sign = new CarSign(log);
        // the same value carries a manual G8x's gear (kit cluster-gear.js): handed to the kit here, so the interface
        // keeps one watch instead of a second through the kit's group 'clusterDisplay' (T616)
        ctx.signals.watch('de.bmw.infotainment.displaydataserver.DisplayDataServer', '1', {
            functionalLibraryData: (v) => {
                car.displayGear(v);
                sign.feed('display', v); if (car.carPresent()) dash.feed(v, car.data().speed, now());
            },
        }, log).catch((e) => log.warn('dashboard speed: ' + (e && e.message || e)));
        ctx.signals.watch('de.bmw.dass.TrafficSignRecognition', '1', {
            presentClassLimitSpeed: (v) => sign.feed('presentClassLimitSpeed', v),
            nextClassLimitSpeed: (v) => sign.feed('nextClassLimitSpeed', v),
            recognitionNoPassing: (v) => sign.feed('recognitionNoPassing', v),
        }, log).catch((e) => log.warn('sign recognition: ' + (e && e.message || e)));

        /* ---------- the speed limit sign (limit.js, T303): off until Speed limit is on; no cameras ---------- */
        // the navigation's own position: only kept while the setting is on, in memory, never logged or reported
        // the region's map, fetched once over the Store's uplink when the car is where no map in the car reaches (mapget.js)
        const mapget = new MapGet({ dataDir: ctx.dataDir, log });
        const limit = new Limit({ dirs: [path.join(__dirname, 'maps'), path.join(ctx.dataDir, 'maps')], log, fixFile: path.join(ctx.dataDir, 'limitfix.json'),
            onMissing: (lat, lon) => { mapget.need(lat, lon).then((f) => { if (f) limit.rescan(); }).catch((e) => guard.fail('speed limit map', e)); } });
        const mapLine = () => {
            const m = limit.map(), g = mapget.view();
            if (g.step === 'download') return [g.text + (g.pct !== null ? ', ' + g.pct + ' %' : ''), 'info'];
            if (m) return ['Speed limits: map of ' + (m.region || m.country) + ', ' + m.built + '. ' + m.attribution, 'info', 'map'];
            if (g.step === 'offline' || g.step === 'error') return [g.text, 'warn'];
            if (g.text) return [g.text, 'info'];
            return ['Speed limits: the map of your region is fetched once when you drive there with the internet on.', 'info'];
        };
        const limitOn = () => val('speedLimit') === true && val('hudOn') !== 'off' && !usingDemo();
        ctx.signals.watch('de.bmw.infotainment.navigation.positioning.Positioning', 'Main_Instance', {
            currentLocation: (v) => {
                const at = limitOn() ? CarMap.location(v) : null;
                if (!at) return;
                const kmh = car.carPresent() ? car.data().speed : null;
                limit.fix(at.lat, at.lon, at.heading, kmh);      // a position that jumps is left out (I380)
            },
        }, log).then((s) => log.info('signal Positioning ' + (s.error ? 'error: ' + s.error : 'subscribed')));
        let limitWas = false, usedFile = null, usedT = 0;
        setInterval(guard.wrap('speed limit', () => {
            if (!limitOn()) { if (limitWas) limit.reset(); limitWas = false; return; }
            limitWas = true;
            if (car.carPresent()) limit.step(car.data().speed);
            // the map in use marked as used (T462): a new region deletes the ones used least lately, never this one
            const t = now();
            if (limit.packFile && (limit.packFile !== usedFile || t - usedT > 600000 || t < usedT)) { mapget.used(limit.packFile); usedFile = limit.packFile; usedT = t; }
        }), 500);

        /* ---------- the engine, found once (read only), for the rev scale: never a setting (owner 2026-12-02) ---------- */
        const engineStore = E.fileStore(fs, path.join(ctx.dataDir, 'engine.json'));
        let detector = null, finding = false, shown = false;
        // the real rev limit learned from driving (Redline's limiter.js) wins over the engine's figure
        const lim = new Limiter({ dataDir: ctx.dataDir, log });
        const rev = () => {
            const r = E.revScale(detector ? detector.profile() : E.profile(engineStore.get())), l = lim.value();
            return l ? { redline: l, max: Math.ceil((l + 1000) / 1000) * 1000, shift: l - 300 } : r;
        };
        // as Redline feeds it: plateaus from 1000 under the engine's red line to 1500 over it, only with the oil warm
        // the shift lights a little early on a fast pull (T227): the revs' slope from the car's own samples
        const shiftCue = new ShiftCue();
        // the launch time (launch.js, T118): 0 to 100 km/h, or 0 to 60 mph with miles
        const launch = new Launch();
        let topGear = 0;
        // the warm-up tracker (a settled coolant or gearbox oil counts as warm) and the turbo cool-down (T621)
        const warm = new Cold.Warm();
        // the cold engine mark on BMW's own cluster (coldmark.js, T215): the oil's cold state and when it was last heard
        const coldOil = new CM.Cold();
        let oilAt = -Infinity;
        // a large engine warning while the coolant or the oil is too hot (warn.js, T87)
        const engineWarn = new EngineWarn();
        // a full pull with clearly less torque than earlier this drive (power.js, T588)
        const pullWatch = new PullWatch();
        // a shift point per gear from the car's torque on full pulls, only ever earlier (shiftpoint.js, T118)
        const shiftPoint = new ShiftPoint();
        // the gears to shift down to while braking, only with hand shifting (downshift.js, T118)
        const downshift = new Downshift();
        const launchTarget = () => (P.unitsOf(val).speedU === 'mph' ? 60 * 1.609344 : 100);
        car.onSample((d, tMs) => {
            if (usingDemo()) return;
            shiftCue.feed(tMs, d.rpm);
            engineWarn.feed(tMs, { rpm: d.rpm, coolant: d.coolant, oil: d.oil });
            const warmNow = Cold.guard(rev(), { oil: d.oil, coolant: d.coolant, gearbox: outer.gearbox, settled: warm.settled() }, 'petrol').cold === null;
            if (val('powerMark') !== false) pullWatch.feed(tMs, { pedal: d.pedal, gear: d.gear, rpm: d.rpm, torque: d.torque, warm: warmNow });
            shiftPoint.feed(tMs, { pedal: d.pedal, gear: d.gear, rpm: d.rpm, speed: d.speed, torque: d.torque, warm: warmNow });
            downshift.feed(tMs, { gear: d.gear, rpm: d.rpm, speed: d.speed });
            warm.feed(tMs, { oil: d.oil, coolant: d.coolant, gearbox: outer.gearbox, rpm: d.rpm, torque: d.torque });
            if (typeof d.oil === 'number' && isFinite(d.oil)) { oilAt = Date.now(); coldOil.feed(d.oil); }
            if (typeof d.gear === 'number' && d.gear > topGear && d.gear <= 10) topGear = d.gear;     // an 8-speed's shift drops less (T265)
            if (val('launchTime') !== false) launch.feed(tMs, d.speed, launchTarget());
            const pr = E.revScale(detector ? detector.profile() : E.profile(engineStore.get())).redline;
            try { lim.feed(tMs, { rpm: d.rpm, gear: d.gear, speed: d.speed, warm: typeof d.oil === 'number' && d.oil >= 70 }, pr - 1000, pr + 1500); } catch (e) { /* learning only */ }
        });
        /* ---------- the next turn: BMW's guidance service, for BMW navigation, CarPlay and Android Auto (Redline's nav.js) ---------- */
        // the car's clock, for the arrival time on the turn card: only once it is known (the cluster's own clock, a zone
        // the driver picked, or the kit's zone from the cluster), never the Central Europe guess
        UI.T.source(() => settings.get('timeZone'));
        UI.T.watchCluster(ctx.signals, log);
        const carClockS = () => {
            if (UI.T.zone() === 'auto' && UI.T.clusterOffset() === null && !/^CAR/.test(String(process.env.TZ || ''))) return null;
            const d = UI.T.carNow();
            return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
        };
        const nav = new Nav.Nav(ctx, log, { wanted: () => (val('navTurn') !== false && val('hudOn') !== 'off') || val('clusterTurn') === true, mode: 'route', clock: carClockS });
        try { nav.start(); } catch (e) { log.warn('nav: ' + e); }
        // the turn for the frame, its plates in the colours of the country the speed limit map pack covers (T438)
        const turnNow = () => {
            const v = nav.view();
            if (!v) return { dir: null, dist: null, road: null };
            if (v.plates) v.plates = Nav.platesIn(v.plates, (limit.map() || {}).country);
            return v;
        };
        async function findEngine() {
            if (finding || !shown || usingDemo() || !car.carPresent() || (detector && detector.known())) return;
            finding = true;
            try {
                if (!detector) { const link = new ReadOnlyDiag(ctx.signals, log); await link.init(); detector = new E.Detector(link, engineStore, log); }
                await detector.run();
            } catch (e) { log.warn('engine: ' + (e && e.message ? e.message : e)); }
            finally { finding = false; }
        }
        setInterval(guard.wrap('engine', findEngine), 5000);
        ui.onVisible((name, on) => { if (name === 'MAIN') shown = on; });
        if (ui.isVisible('MAIN')) shown = true;

        // the turn signal (indicator.js, T213): listened to only; its raw values logged so one drive confirms them
        const indicator = new Ind.Indicator(log);
        ctx.signals.watch('de.bmw.body.Light', '1', {
            StatusFunctionsIndicators: (v) => indicator.feed('side', v, now()),
            StatusFunctionsIndicators2: (v) => indicator.feed('pulse', v, now()),
        }, log).catch((e) => log.warn('turn signal: ' + (e && e.message || e)));
        const ARROW_KEYS = ['turnArrows', 'arrowColor', 'arrowOther', 'arrowY', 'arrowGap', 'arrowSize', 'arrowBright'];
        let arrowPreview = 0;
        const arrowSettings = () => { const o = {}; ARROW_KEYS.forEach((k) => { o[k] = val(k); }); return o; };
        /** The frame the HUD shows now, with the yellow shift band where the setting and a warm engine give one (I451). */
        function frame(t) {
            const f = frameOf(t);
            f.band = H.bandOf(f, val('shiftBand'));
            // the Track layout's shift lights as segments or in stages (T433), the stages' limit flash 4 times a second
            f.lightStyle = val('shiftLights') === 'stages' ? 'stages' : 'segments';
            f.blink4 = Math.floor((t - t0) / 125) % 2 === 0;
            // the turn arrows (T213): the car's signal, or both lit for a while after a change of their settings, standing
            const live = car.carPresent() && !usingDemo(), kmh = live ? car.data().speed : null;
            const placing = now() < arrowPreview && !(typeof kmh === 'number' && kmh >= Ind.PREVIEW_KMH);
            f.arrows = Ind.arrowsOf(live ? indicator.view(now()) : null, arrowSettings(), placing);
            return f;
        }
        // the temperatures when they matter (T196, T367), the gear held through a shift with its letter (T397)
        const temps = new Temps(), gearHold = new GearHold(), rpmHold = new DigitHold(), readyFlash = new Cold.ReadyFlash();
        /** A tyre off its pressure (T197) in the driver's unit, or null. */
        function tyreOf() {
            if (val('hudTyre') === false) return null;
            const lo = LowTyre.low(outer.tyres, Date.now());
            if (!lo) return null;
            const U = P.unitsOf(val), v = U.press(lo.bar);
            return { wheels: lo.wheels, value: typeof v === 'number' && isFinite(v) ? v.toFixed(U.pressU === 'bar' ? 1 : 0) : null, unit: U.pressU, tone: lo.tone };
        }
        /** The launch time for its 5 s (T118), with its label in the driver's unit, or null. */
        function launchOf(t) {
            const v = val('launchTime') !== false ? launch.view(t) : null;
            return v ? { label: P.unitsOf(val).speedU === 'mph' ? '0 to 60 mph' : '0 to 100 km/h', time: v.time, delta: v.delta } : null;
        }
        /** The car's values, or the demo drive. */
        function frameOf(t) {
            const r = rev();
            const demo = D.frameAt(t - t0, usingDemo() ? E.revScale(E.demoCar(val('demoCar'))) : r);
            // no car and no demo: one still example (the page rests, D36); the demo drives it; "until warm" starts over
            if (!usingDemo() && !car.carPresent()) { temps.reset(); launch.reset(); pullWatch.reset(); shiftPoint.reset(); downshift.reset(); readyFlash.reset(); return Object.assign(D.frameAt(3600, r), { example: true }); }
            if (usingDemo()) return demo;
            const d = car.data();
            // cold oil: the red zone and the cues start at the warm-up model's safe limit (D34, same as Datalog's Warm-up)
            const p = detector ? detector.profile() : E.profile(engineStore.get());
            const g = Cold.guard(r, { oil: d.oil, coolant: d.coolant, gearbox: outer.gearbox, settled: warm.settled() }, p && p.engine === false ? 'electric' : p && p.diesel ? 'diesel' : 'petrol');
            const redline = g.redline, shift = shiftPoint.at(d.gear, g.shift);
            const n = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
            const kmh = n(val('speedAs') === 'dash' ? dash.of(d.speed, t) : d.speed);
            const letter = letterOf(d.stage, val('gearLetter') === true), gr = gearHold.step(d.stage, d.gear, t);
            return {
                // in D with the letter on and no gear (standing, or the car between gears past the hold): the letter alone
                gear: d.stage && d.stage !== 'D' ? d.stage : gr > 0 ? gr : letter ? null : gr === -1 ? 'R' : gr === 0 ? 'N' : null,
                letter: letter, tyre: tyreOf(), launch: launchOf(t), warn: val('engineWarn') !== false ? engineWarn.view(t) : null,
                power: val('powerMark') !== false ? pullWatch.view(t) : null,
                gearGuessed: !!d.gearGuessed,
                rpm: n(d.rpm), rpmDigits: rpmHold.of(n(d.rpm), t), speed: kmh, shift: shift, redline: redline, max: r.max, cold: g.cold, ready: readyFlash.step(!!g.cold, t), peak: null, blink: Math.floor((t - t0) / 100) % 2 === 0,
                // the cue earlier by the driver's own reaction, and the gears to drop to, only with hand shifting (T118)
                cue: shiftCue.cue(n(d.rpm), shift - 1500, shift, redline, topGear, d.handShift === true),
                down: downshift.view(Date.now(), { gear: d.gear, rpm: d.rpm, hand: d.handShift === true, shiftOf: (x) => Math.min(shiftPoint.at(x, g.shift), redline) }),
                readouts: temps.readouts(val('hudTemps'), { oil: d.oil, coolant: d.coolant, outside: outer.outside, oilCold: !!g.cold })
                    .concat([Cold.coolReadout(warm.coolLeft(), n(d.speed))].filter(Boolean))
                    .concat([{ label: 'Speed', value: kmh == null ? null : String(Math.round(kmh)), unit: 'km/h' }]),
                lap: { name: 'Lap', time: null, delta: null }, turn: turnNow(),
                // the sign against the true speed: the margin is the driver's, the dashboard's lead is not added to it
                limit: limitOn() ? limit.view(n(d.speed), Number(val('limitOver')) || 10) : null,
            };
        }

        /* ---------- the glass: 30 times a second whether the app's screen shows or not ---------- */
        // the last minute of the glass's own states, written to the log when the display is lost, the renderer refuses or a
        // frame stalls (lib/lastminute.js, T587): memory only, no car values; Send a report carries the log's warnings
        const glass = new Glass(log, LastMinute.create({ log }));
        // the car's own state (F193): no picture goes up while it starts or ends, and it comes down at switch-off, so the
        // renderer never counts a display drop against the HUD; a car that never says its state is not held back
        const gate = new DriveGate();
        ctx.signals.watch('de.bmw.infrastructure.VehicleCondition', '1', {
            VehicleCondition: (v) => gate.feed(v), vehicleConditionNoCrc: (v) => gate.feed(v),
        }, log).catch((e) => log.warn('vehicle state: ' + (e && e.message || e)));
        // a call ringing (F201): BMW's call card on the HUD can outlast the renderer's wait for pop-ups
        const call = new Call(log);
        // the layout per drive mode (modehud.js, T199): settled from the car's mode; null: as set
        const modeHud = new MH.ModeHud();
        // the place per drive mode (T199): the settled mode's own size and position, when the setting is on
        const modePlace = new MH.ModePlace(path.join(ctx.dataDir, 'modeplace.json'), fs);
        const placeGroup = () => (val('placePerMode') === true && MH.KEYS[modeHud.cur] ? modeHud.cur : null);
        const place = () => modePlace.of(placeGroup(), { hudSize: val('hudSize'), hudX: val('hudX'), hudY: val('hudY') });
        let modeHidden = false;
        const modeLayout = () => {
            const g = modeHud.step(MH.groupOf(driveMode.now()), now()), s = {};
            Object.keys(MH.KEYS).forEach((k) => { s[MH.KEYS[k]] = val(MH.KEYS[k]); });
            return MH.layoutFor(g, s);
        };
        ctx.signals.watch(CALL_IFACE, '1', { aggregatedCallState: (v) => call.feed(v) }, log)
            .catch((e) => log.warn('call state: ' + (e && e.message || e)));
        // Show an example (T177, I118): a still sample on the glass for 10 s to set the place by, standing only
        const example = EX.exampleClock();
        setInterval(guard.wrap('glass', () => {
            const t = now(), live = car.carPresent() && !usingDemo();
            const ex = registered && val('hudOn') !== 'test' && example.step(t, car.carPresent() ? (car.data() || {}).speed : null);
            // stopped after repeated errors (F286): off until the driver turns Show on the HUD off and on
            if (val('hudOn') === 'off') guard.reset();
            if (guard.tripped()) { if (glass.mode !== 'off') glass.show('off'); return; }
            const wanted = !registered ? 'off' : val('hudOn') === 'test' ? 'test' : ex || val('hudOn') === 'on' && (live || usingDemo()) ? 'on' : 'off';
            const mode = gate.step(wanted !== 'off') ? wanted : 'off';
            // nothing on the HUD: no frame made at all (D36)
            if (mode === 'off') { if (glass.mode !== 'off') glass.show('off'); return; }
            // hidden in this drive mode (T199): the car's own HUD content only; Test still shows its frame
            const ml = live ? modeLayout() : null;
            modeHidden = mode === 'on' && !ex && ml === 'hidden';
            if (modeHidden) { if (glass.mode !== 'off') glass.show('off'); return; }
            if (mode === 'on' && call.away()) { glass.show('away'); return; }
            if (ex) {
                // the demo's numbers with its turn card, in the place as set now; never the car's values
                const pl = place(), f = Object.assign(P.shown(D.frameAt(3600, rev()), P.unitsOf(val)), { layout: 'turn', example: true });
                glass.show(mode, { size: pl.hudSize, x: pl.hudX, y: pl.hudY, keep: false }, f);
                return;
            }
            // while a route runs and its turn can be read, the Turn layout (setting: the next turn while a route runs)
            const nv = val('navTurn') !== false && live ? nav.view() : null;
            // the glass shows the shared Units choice (T52) like the screen
            const layout = nv ? 'turn' : H.layoutOf(ml || val('hudLayout'));
            const f = Object.assign(P.shown(frame(t), P.unitsOf(val)), { layout: layout });
            const pl = place();
            glass.show(mode, { size: pl.hudSize, x: pl.hudX, y: pl.hudY, keep: val('navTurn') !== false }, f);
        }, true), 33);

        // the demo ends by itself when the car drives (F209): the windscreen then shows the car's own values again
        const moving = D.moveWatch();
        setInterval(guard.wrap('demo', () => {
            if (!usingDemo() || !car.carPresent()) { moving.step(null, now()); return; }
            if (moving.step(car.data().speed, now())) { log.info('demo: off, the car drives'); settings.set('demo', 'off', 'user'); }
        }), 500);
        // the Test pattern too (I370): its frames cover the whole HUD, so once the car drives the HUD goes to On, the
        // driver's own picture in the place just set; same rule as the demo, over 5 km/h for 2 s
        const testMoving = D.moveWatch(), testClock = D.testClock();
        setInterval(guard.wrap('test', () => {
            // and after 90 s on in one go, so a forgotten Test never stays on the glass (T367, T424)
            if (testClock.step(val('hudOn') === 'test', now())) { log.info('hud: Test ended after 90 s'); settings.set('hudOn', 'on', 'user'); return; }
            if (val('hudOn') !== 'test' || !car.carPresent()) { testMoving.step(null, now()); return; }
            if (testMoving.step(car.data().speed, now())) { log.info('hud: Test ended, the car drives'); settings.set('hudOn', 'on', 'user'); }
        }), 500);

        /* ---------- our picture on the instrument cluster (panel.js, I96 and I276, D71): off until the driver turns it on ---------- */
        // the drive mode (theme only in Sport), the outside temperature and the tyres, listened to only
        // the gearbox oil for the cluster's tiles: the car's broadcast only (lib/gearoil.js); a car that never fills it
        // shows no gearbox tile (the gearbox unit is not asked from here: the cluster is a glance, not Datalog)
        const gearOil = new GearOil();
        // the gearbox asked at each use (F275): a broadcast that stopped is no value after a minute, never the last number kept
        const driveMode = new DriveMode(), outer = { outside: null, get gearbox() { return gearOil.sure(Date.now()); }, tyres: { p: null, target: null, t: null, at: null } };
        ctx.signals.watch('de.bmw.infrastructure.analytics.BasicDataSet', '1', {
            basicDataSet: (v) => gearOil.broadcast(CarMap.gearboxRaw(v), (car.data() || {}).oil),
        }, log).catch((e) => log.warn('gearbox oil: ' + (e && e.message || e)));
        ctx.signals.watch('de.bmw.infotainment.drivingexcitement.FES', '1', {
            statusFESVehicleDynamicSwitchHMI: (x) => { const raw = x && x.actualValueModeDrivingExperience; if (raw !== undefined && raw !== null && raw !== '') driveMode.fromCar(raw, modeClass(raw) !== null); },
        }, log).catch((e) => log.warn('drive mode: ' + (e && e.message || e)));
        ctx.signals.watch('de.bmw.infrastructure.EnvironmentalInformation', '1', {
            ExteriorTemperature: (v) => { const c = CarMap.outside(v); if (c !== null) outer.outside = c; },
        }, log).catch((e) => log.warn('outside temperature: ' + (e && e.message || e)));
        Bus.units(ctx, log);   // the car's own pressure and temperature units for the tyres (F223)
        // a null or missing struct from the car is skipped, the last tyre values stay (F439)
        ctx.signals.watch('de.bmw.infotainment.vehicle.TPMS', '1', {
            statusTyrePressure: (v) => { if (!v || typeof v !== 'object') return; outer.tyres.at = Date.now(); outer.tyres.p = { FL: Bus.tyreBar(v.actualValuePressureTyreFLH), FR: Bus.tyreBar(v.actualValuePressureTyreFRH), RL: Bus.tyreBar(v.actualValuePressureTyreRLH), RR: Bus.tyreBar(v.actualValuePressureTyreRRH) }; },
            statusTyreTemperature: (v) => { if (!v || typeof v !== 'object') return; outer.tyres.t = { FL: Bus.tyreTemp(v.actualValueTemperatureTyreFLH), FR: Bus.tyreTemp(v.actualValueTemperatureTyreFRH), RL: Bus.tyreTemp(v.actualValueTemperatureTyreRLH), RR: Bus.tyreTemp(v.actualValueTemperatureTyreRRH) }; },
            statusTargetTyrePressure: (v) => { if (!v || typeof v !== 'object') return; outer.tyres.target = { FL: Bus.tyreBar(v.targetPressureTyreFLH), FR: Bus.tyreBar(v.targetPressureTyreFRH), RL: Bus.tyreBar(v.targetPressureTyreRLH), RR: Bus.tyreBar(v.targetPressureTyreRRH) }; },
        }, log, { pollMs: 10000 }).catch((e) => log.warn('tyres: ' + (e && e.message || e)));
        const panel = new Panel(log);
        let redAttack = false;     // the red line reached on our cluster page, with hysteresis (T317)
        const slamState = { gear: null, until: 0 };     // the one shot flash between two numbered gears (T317)
        /** What the cluster shows now (panel-draw.js), from the car's values only: an unknown value is left out. */
        /** The cluster's values as tiles in the driver's units (our cluster page, Cluster Centre): an unknown one is null. */
        function tilesOf(d, U) {
            const n = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
            return [
                { label: 'Oil', value: U.temp(n(d.oil)), unit: U.tempU, kind: 'arc', k: n(d.oil) === null ? null : (d.oil - 20) / 110, warn: n(d.oil) !== null && d.oil >= 130 },
                { label: 'Coolant', value: U.temp(n(d.coolant)), unit: U.tempU, kind: 'arc', k: n(d.coolant) === null ? null : (d.coolant - 20) / 100, warn: n(d.coolant) !== null && d.coolant >= 115 },
                { label: 'Gearbox', value: U.temp(n(outer.gearbox)), unit: U.tempU, kind: 'arc', k: n(outer.gearbox) === null ? null : (outer.gearbox - 20) / 110, warn: n(outer.gearbox) !== null && outer.gearbox >= 125 },
                { label: 'Torque', value: U.torque(n(d.torque)), unit: U.torqueU, kind: 'bar', k: n(d.torque) === null ? null : d.torque / 600 },
                { label: 'Side g', value: n(d.gLat) === null ? null : Math.abs(d.gLat), decimals: 2, unit: 'g', kind: 'bar', k: n(d.gLat) === null ? null : Math.abs(d.gLat) / 1.2 },
                { label: 'Accel g', value: n(d.gLong), decimals: 2, unit: 'g', kind: 'bar', k: n(d.gLong) === null ? null : Math.abs(d.gLong) / 1.2 },
                { label: 'Outside', value: U.temp(outer.outside), unit: U.tempU, kind: 'num' },
            ];
        }
        function panelFrame(t) {
            const f = frame(t), d = car.data() || {}, n = (x) => (typeof x === 'number' && isFinite(x) ? x : null), U = P.unitsOf(val);
            const mode = driveMode.now(), cls = modeClass(mode), ty = freshTyres(outer.tyres, Date.now()), tyresIn = (q) => ({ FL: U.press(q.FL), FR: U.press(q.FR), RL: U.press(q.RL), RR: U.press(q.RR) });
            const tiles = tilesOf(d, U);
            return {
                look: val('clusterLook') === 'tiles' ? 'tiles' : 'theme', accent: accentOf(val('clusterColour'), cls),
                speed: n(f.speed) === null ? null : U.speed(f.speed), speedUnit: U.speedU, limit: f.limit && n(f.limit.limit) !== null && f.limit.limit !== 255 ? { value: Math.round(U.speed(f.limit.limit) / 5) * 5 } : null,
                rpm: f.rpm, max: f.max, redline: f.cold ? f.cold.redline : f.redline, cold: f.cold ? { rpm: f.cold.rpm } : null,
                attack: (redAttack = attackOf(redAttack, f.rpm, f.cold ? f.cold.redline : f.redline)), slam: gearSlam(slamState, f.gear, t),
                oil: U.temp(n(d.oil)), coolant: U.temp(n(d.coolant)), outside: U.temp(outer.outside), tempUnit: U.tempU,
                mode: cls === 'sport' ? 'Sport' : cls === 'eco' ? 'Eco Pro' : cls === 'comfort' ? 'Comfort' : null, modeClass: cls,
                tiles: tiles, tyres: ty ? { p: tyresIn(ty.p), target: ty.target ? tyresIn(ty.target) : null, unit: U.pressU, lowBy: U.press(0.2),
                    // the tyres' temperatures in turn with the pressures, 4 s each, where the car sends them
                    temps: ty.t && Math.floor(t / 4000) % 2 === 1 ? { FL: U.temp(ty.t.FL), FR: U.temp(ty.t.FR), RL: U.temp(ty.t.RL), RR: U.temp(ty.t.RR), unit: U.tempU } : null } : null,
            };
        }
        const panelOn = () => {
            const look = val('clusterLook');
            if (look !== 'theme' && look !== 'tiles') return false;
            if (!car.carPresent() || usingDemo()) return false;
            // the theme only in Sport unless the driver wants it always (Comfort and Eco Pro give BMW's back)
            return val('clusterWhen') === 'always' || modeClass(driveMode.now()) === 'sport';
        };
        setInterval(guard.wrap('cluster', () => {
            const on = registered && !guard.tripped() && panelOn();
            panel.show(on, on ? panelFrame(now()) : null);
        }, true), 1000 / 15);
        // the cold engine mark (T215): BMW's cluster, our oil, only while the HUD is off or shown (F214: the HUD wins)
        const coldMark = new CM.ColdMark(log), turnMark = new TM.TurnMark(log), regenMark = new RM.RegenMark(log), centre = new CE.Centre(log), centreTrend = new CE.Trend();
        let hudShownSeen = false;
        setInterval(guard.wrap('coldmark', () => {
            const d = car.data() || {}, U = P.unitsOf(val);
            if (!car.carPresent()) { coldMark.reset(); hudShownSeen = false; }
            const hudState = String(glass.says() || '');
            if (glass.mode === 'off') hudShownSeen = false;
            else if (/^shown/.test(hudState)) hudShownSeen = true;
            else if (hudShownSeen || coldMark.says() === 'shown') coldMark.hudLost();
            const on = registered && !guard.tripped() && !usingDemo() && CM.wanted({
                setting: val('clusterCold') === true, panel: panelOn(), held: glass.mode !== 'off' && !/^shown/.test(hudState),
                rpm: d.rpm, oil: d.oil, oilFresh: Date.now() - oilAt < CM.OIL_FRESH_MS, cold: coldOil.cold,
            });
            coldMark.show(on, on ? { oil: U.temp(d.oil), unit: U.tempU } : null);
            // the next turn on BMW's cluster (T437): the same rules, the HUD comes first
            if (!car.carPresent()) turnMark.reset();
            if (glass.mode !== 'off' && !/^shown/.test(hudState) && (hudShownSeen || turnMark.says() === 'shown')) turnMark.hudLost();
            const turnSet = val('clusterTurn') === true;
            const t = turnSet && registered && !guard.tripped() && !usingDemo() && car.carPresent() ? turnNow() : null;
            const tOn = !!t && TM.wanted({ setting: turnSet, panel: panelOn(), held: glass.mode !== 'off' && !/^shown/.test(hudState), turn: t });
            turnMark.show(tOn, tOn ? t : null);
            // the diesel filter's regeneration on BMW's cluster (T400): Exhaust's shared state, the same rules
            if (!car.carPresent()) regenMark.reset();
            if (glass.mode !== 'off' && !/^shown/.test(hudState) && (hudShownSeen || regenMark.says() === 'shown')) regenMark.hudLost();
            const regenSet = val('clusterRegen') === true;
            const rv = regenSet && registered && !guard.tripped() && !usingDemo() && car.carPresent() ? RM.view(RM.take(), U) : null;
            const rOn = !!rv && RM.wanted({ setting: regenSet, panel: panelOn(), held: glass.mode !== 'off' && !/^shown/.test(hudState), view: rv });
            regenMark.show(rOn, rOn ? rv : null);
            // Cluster Centre (T280): two or four temperatures with their last two minutes, the same rules
            if (!car.carPresent()) { centre.reset(); centreTrend.clear(); }
            if (glass.mode !== 'off' && !/^shown/.test(hudState) && (hudShownSeen || centre.says() === 'shown')) centre.hudLost();
            const cn = Number(val('clusterCentre')) || 0;
            let cells = null;
            if (cn > 0 && registered && !guard.tripped() && !usingDemo() && car.carPresent()) {
                const tiles = tilesOf(d, U);
                tiles.forEach((x) => centreTrend.feed(x.label, x.value, Date.now()));
                cells = CE.cellsOf(tiles, cn, centreTrend);
            }
            const cOn = !!cells && CE.wanted({ setting: cn, panel: panelOn(), held: glass.mode !== 'off' && !/^shown/.test(hudState), cells: cells });
            centre.show(cOn, cOn ? { cells: cells } : null);
        }, true), 1000);

        const st = { page: 'main', tab: 0, topic: 0, settings: {}, status: 'WAIT', statusColor: 'dim', demo: false };
        st.report = Report.forApp(ctx);
        const go = (i) => { st.page = 'main'; st.tab = (i + P.TABS.length) % P.TABS.length; if (P.TABS[st.tab] === 'Setup') readSwitchesNow(); };
        const LIM = { hudSize: [60, 140], hudX: [-200, 200], hudY: [-160, 160] };
        const act = {
            tab: (i) => go(i), help: () => { st.page = 'help'; }, settings: () => { st.page = 'settings'; }, back: () => { st.page = 'main'; },
            topic: (i) => { st.topic = i; },
            // a change to the turn arrows lights both for PREVIEW_MS so their place is seen (only standing, frame())
            set: (k, v) => { settings.set(k, v, 'user'); if (ARROW_KEYS.indexOf(k) >= 0) arrowPreview = v === false ? 0 : now() + Ind.PREVIEW_MS; },
            nudge: (k, d) => {
                // no further than this car's HUD goes: a press always moves the picture
                const pl = place(), g = placeGroup();
                const q = k === 'hudSize' ? 0 : roomOf({ size: pl.hudSize }, glass.scene)[k === 'hudX' ? 'x' : 'y'], l = k === 'hudSize' ? LIM[k] : [Math.max(LIM[k][0], -q), Math.min(LIM[k][1], q)];
                const v = Math.max(l[0], Math.min(l[1], Number(pl[k]) || 0)) + d;
                // the place per drive mode (T199): the mode in force keeps it; otherwise the one place as set
                if (g) { pl[k] = Math.max(l[0], Math.min(l[1], v)); modePlace.set(g, pl); } else settings.set(k, Math.max(l[0], Math.min(l[1], v)), 'user');
            },
            recentre: () => {
                const g = placeGroup();
                if (g) { modePlace.set(g, { hudSize: 100, hudX: 0, hudY: 0 }); return; }
                settings.set('hudX', 0, 'user'); settings.set('hudY', 0, 'user'); settings.set('hudSize', 100, 'user');
            },
            demoOff: () => settings.set('demo', 'off', 'user'),
            example: () => { example.press(now()); log.info('hud: example ' + (example.left(now()) ? 'on for ' + EX.EXAMPLE_MS / 1000 + ' s' : 'off')); },
            // the Test pattern's lines kept as a file (T387, I342): <dataDir>/diag, the newest 10
            // the driver's correction of one road's limit (T364): its sign hidden there, or shown again; no place logged
            limitFix: () => { const m = limit.toggle(); if (m !== null) log.info('speed limit: a road ' + (m ? 'marked wrong' : 'shown again')); },
            snapshot: () => {
                if (!st.diag) return;
                try { st.snapSaid = 'Saved as ' + SNAP.saveDiag(path.join(ctx.dataDir, 'diag'), st.diag, { version: (ctx.spec || {}).version, fs }); log.info('hud: diagnosis lines ' + st.snapSaid.toLowerCase()); }
                catch (e) { st.snapSaid = 'Not saved: ' + String(e && e.message || e).slice(0, 60); log.warn('hud: diagnosis lines ' + st.snapSaid.toLowerCase()); }
            },
            // Setup (T477): ask the owning app to change its own setting (lib/ui.js askSwitch); its own value shows again
            // once it has taken the ask, or after ASK_SHOW_MS
            flip: (app, key, v) => {
                try { UI.askSwitch(fs, null, app, key, v); st.asked[app + '/' + key] = v; askedAt[app + '/' + key] = now(); log.info('switches: asked ' + app + ' ' + key + ' ' + (v ? 'on' : 'off')); } catch (e) { log.warn('switches: ' + String(e && e.message || e).slice(0, 80)); }
                readSwitchesNow();
            },
        };
        // the other apps' switches (T477), read every 2 s while Setup is open; the HUD's own are in its Settings
        const ASK_SHOW_MS = 4000, askedAt = {};
        st.switches = []; st.asked = {};
        function readSwitchesNow() {
            let list = [];
            try { list = (UI.readSwitches ? UI.readSwitches(fs) : []).filter((a) => a.app !== (ctx.spec || {}).id); } catch (e) { list = []; }
            st.switches = list;
            const t = now();
            Object.keys(st.asked).forEach((id) => {
                const a = list.filter((x) => id.indexOf(x.app + '/') === 0)[0], it = a && a.items.filter((x) => a.app + '/' + x.key === id)[0];
                if ((it && !!it.value === st.asked[id]) || !it || t - askedAt[id] > ASK_SHOW_MS || t < askedAt[id]) { delete st.asked[id]; delete askedAt[id]; }
            });
        }
        setInterval(guard.wrap('switches', () => { if (st.page === 'main' && P.TABS[st.tab] === 'Setup') readSwitchesNow(); }), 2000);
        ui.onClick('BTN_PAGE', () => go(st.tab + 1));
        ui.onClick('BTN_PREV', () => go(st.tab - 1));
        ui.onClick('BTN_SETTINGS', () => { st.page = st.page === 'settings' ? 'main' : 'settings'; });
        ctx.onTab((i) => {
            const pick = UI.menuPick(P.TABS, i);
            if (pick === 'help' || pick === 'settings') st.page = pick; else if (pick >= 0) go(pick);
        });

        const keys = Object.keys(P.DEFAULTS);
        let last = 0;
        async function render() {
            const t = now(), fps = UI.frameFps(val('fps'), t);
            if (t >= last && t - last < 1000 / fps - 4) return;      // (t before last: the clock was set back)
            last = t;
            keys.forEach((k) => { st.settings[k] = val(k); });
            st.settings.hudLayout = H.layoutOf(st.settings.hudLayout);      // a saved Map (taken out) is Minimal
            // the Position tab shows the place in force: the drive mode's own when Place per drive mode is on (T199)
            const pl = place(), pg = placeGroup();
            st.settings.hudSize = pl.hudSize; st.settings.hudX = pl.hudX; st.settings.hudY = pl.hudY; st.placeMode = pg ? MH.NAMES[pg] : null;
            const d = usingDemo(), on = d || car.carPresent(), cd0 = car.data() || {};
            st.demo = d; st.status = on ? 'LIVE' : 'WAIT'; st.statusColor = on ? 'ok' : 'dim'; st.glass = guard.killed() ? 'held: kill file' : guard.tripped() ? 'held: errors' : gate.holds() ? 'held: ' + gate.holds() : modeHidden && glass.mode === 'off' ? 'held: mode' : glass.mode === 'away' ? 'held: call' : glass.says(); st.panel = panel.says(); st.coldMark = coldMark.says(); st.turnMark = turnMark.says(); st.regenMark = regenMark.says(); st.centre = centre.says(); st.navMute = !d && val('hudOn') !== 'off' && val('navTurn') !== false && nav.mute(); st.scene = glass.scene; st.diag = val('hudOn') === 'test' ? glass.diag(d ? null : cd0.speed) : null; if (!st.diag) st.snapSaid = null; st.exampleLeft = val('hudOn') === 'test' ? 0 : example.left(now()); st.mapLine = val('speedLimit') === true || val('hudLayout') === 'map' ? mapLine() : null; st.limitFix = val('speedLimit') === true && !d ? limit.marked() : null;
            if (!st.tileFrame) st.tileFrame = D.frameAt(3600);
            // draw only what changed (D36): the page's state; the moving preview keeps drawing while it moves
            // rpm and speed in the signature: a new value draws on the next frame, not after the 200 ms rest (owner 2026-12-05)
            const cd = car.data() || {};
            const sig = UI.frameSig([st.page, st.tab, st.topic, st.settings, st.status, st.demo, st.glass, st.panel, st.navMute, st.scene, st.diag, st.snapSaid, st.exampleLeft, st.mapLine, st.limitFix, st.placeMode, st.switches, st.asked, cd.rpm, cd.speed, cd.gear]);
            if (!UI.frameDue(sig, t)) return;
            const cv = UI.zoom(ctx.canvas(UI.RW, UI.RH));
            if (cv.chrome) cv.chrome.tabs = UI.menu(P.TABS, st.tab, st.page);
            P.draw(cv, frame(t), st, (t - t0) / 1000, act);
            UI.frameDrawn(cv, sig, t);
            await ui.image('MAIN_GFX', cv);
        }
        ctx.loop('MAIN', 60, render);   // the most; render() paces itself (UI.frameFps)
        log.info('HUD started');
    },
});

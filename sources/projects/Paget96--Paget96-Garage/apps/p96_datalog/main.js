// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Datalog (Paget96 Garage): 402 m runs from a standstill with their splits, the air they were run in and the times
 * corrected to standard air, a dyno sheet from a full throttle pull, boost, the three air temperatures, tyres cold
 * to hot, fluid temperatures, a log of every run and two runs compared.
 *
 * Read only. The car's broadcast signals (speed, rpm, torque, gear, oil, coolant, gearbox, outside temperature,
 * tyres, the position for the lap timer) are only listened to. The engine unit's values (intake and charge air, manifold and outside pressure, the
 * boost target, torque, pedal) are read with UDS 22 through the kit's ReadOnlyDiag, and only while Datalog's screen
 * is shown: nothing goes on the bus while it is hidden, and nothing is ever written. One exception to "only while
 * shown": with Settings > xDrive switched on (Off by default) the body unit is read for the Cancel key every 250 ms
 * and the DSC is identified (xdrive.js). The one write is xDrive off and back on (2E DB E1 00 / 01 to the DSC, through
 * xdlink.js), only on the DSC variant where the way back is known, stationary in P, each read back. DSC on, DTC and DSC
 * off from the Drift page (stability.js, Off by default) are the car's own message for it, not a diagnostic write.
 *
 * The pages: pages.js. The values and the run logs: model.js. Runs: runs.js; dyno pulls: dyno.js; the engine unit:
 * dme.js; demo data: demo.js. Node 8.
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const CarMap = require('./carmap');   // the car's broadcast fields to values, each tested against a known value (F230)
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { Model } = require('./model');
const { clockWatch, BoostGate } = require('./maths');
const { DmeReader, Bank2Reader, ECU: DME_ECU } = require('./dme');
const { Capture } = require('./capture');
const Live = require('./garage_live');     // values that keep coming, units that went quiet (T51)
const Bus = (function () { try { return require('./garage_bus'); } catch (e) { return require('../../lib/bus'); } })();   // what the car sends on its own (F109)
const fs = require('fs');
const path = require('path');
const durable = (function () { try { return require('./kit/durable'); } catch (e) { return require('../../kit/runtime/durable'); } })();   // notes flushed to the disk before the swap (F402)
const GearOil = (function () { try { return require('./garage_gearoil'); } catch (e) { return require('../../lib/gearoil'); } })().GearOil;   // the gearbox oil's two sources (F137)
const E = require('./garage_engine');
const CT = require('./garage_time');   // the car's time (the head unit keeps UTC)
const UI = require('./garage_ui');
const P = require('./pages');
const Report = require('./garage_report');
const G = (function () { try { return require('./garage_guard'); } catch (e) { return require('../../lib/guard'); } })();   // own timers guarded (F286)
const WG = require('./widget');
const { ScaledCanvas } = require('./kit/canvas');

const SCREEN = 'MAIN';

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        // Datalog's own timers and callbacks (F229, F286): one that throws or rejects is logged with its place, at most a
        // line a minute per name with the count, and never ends the app: uncaught, the kit ends it, and on the head unit
        // a crash wipes its data folder (lib/guard.js)
        const appGuard = new G.Guard(log, { tag: 'datalog' });
        const safe = (name, fn) => appGuard.wrap(name, fn);
        UI.attach(ctx);         // the layout setting, and touch in the Standard layout
        CT.source(() => settings.get('timeZone'));   // times shown in the car's zone (Display card, Time zone)
        CT.watchCluster(ctx.signals, log);           // Auto: the offset of the cluster's own clock, once it sends it
        let car = null;
        /* the engine (lib/engine.js): asked once, kept in engine.json; a V8's second engine unit gives bank 2 */
        const engineStore = E.fileStore(fs, path.join(ctx.dataDir, 'engine.json'));
        let detector = null, bank2 = null;
        // Demo data is On or Off, Off by default; it never turns on by itself (owner, 2026-11-26 20:20, D26). The kit's
        // car.js would start its demo drive when no car answers within 5 s ("auto"): it sees only 'on' or 'off'.
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };       // the lap timer's clock
        const m = new Model({ mono, clockSet: clockWatch(Date.now, mono), settings, dataDir: ctx.dataDir, log, demo: () => UI.demoOn(settings.get('demo')),
            live: () => !!(car && car.carPresent()),
            facts: () => (detector ? detector.facts : engineStore.get() || {}) });
        // Settings, Send a report (lib/report.js), with the engine as found on this car
        // and a short self-test (selftest.js, T246): the engine unit's requests and answers, how long ago each signal came
        m.report = Report.forApp(ctx, { engineFacts: () => (detector ? detector.facts : engineStore.get()),
            details: () => require('./selftest').lines({ demo: m.isDemo(), dme: dme, bank2: bank2, link: link, live: L, tyres: tyresSub, now: Date.now() }) });
        const L = m.live;

        /* ---------- broadcast signals: only listened to ---------- */
        const gearOil = new GearOil();
        const extra = {
            // (the steering wheel's angle and the sport display's boost come from lib/bus.js, one watch each, F111)
            // how fast the car turns, 0.005 degrees a second a step from -163.84, 65535 = no value
            'de.bmw.infotainment.vehicle.CDS2': {
                statusYawVelocityVehicle: (v) => { const y = CarMap.yaw(v); if (y !== null) { L.yaw = y; L.yawT = Date.now(); } },
            },
            // each wheel's speed as a raw number; its scale is learned against the car's speed (slide.js)
            'de.bmw.powertrain.Powertrain': {
                ActualValueRPMWheel: (v) => { L.wheelsRaw = CarMap.wheels(v); L.wheelsT = Date.now(); },
            },
            'de.bmw.infrastructure.EnvironmentalInformation': {
                // the mirror sensor: 0.5 °C a step from -40, 255 = no value (as Drag Timer reads it)
                ExteriorTemperature: (v) => { const c = CarMap.outside(v); if (c !== null) L.outside = c; },
            },
            'de.bmw.infrastructure.analytics.BasicDataSet': {
                // gearbox oil (lib/gearoil.js), in Warm-up from the start (owner 2026-12-04 03:16), but only a value known
                // to be real, as the HUD and Health take it (D34): the broadcast once it moved, else the gearbox unit's
                // answer (asked while the screen is shown); a car that never fills the broadcast stays at one number
                basicDataSet: (v) => {
                    gearOil.broadcast(v && v.valueTemperatureTransmissionOil, L.oil);
                    L.gearbox = gearOil.sure(Date.now());
                    // the car's own torque split to the rear, only when its qualifier says valid (xdview.js, T121)
                    const rs = require('./xdview').rearShare(v && v.valueDistributionLongitudinalTorqueRearAxisFrontAxis, v && v.qualifierValueDistributionLongitudinalTorqueRearAxisFrontAxis);
                    if (rs !== null) { L.rearShare = rs; L.rearShareT = Date.now(); }
                },
            },
        };
        const carCtx = Object.create(ctx);
        carCtx.settings = UI.demoSettings(settings);
        car = new Car(carCtx, ['rpm', 'speed', 'accel', 'temps', 'torque', 'gear', 'clusterGear', 'clusterDisplay'], extra);
        // what the car sends on its own (lib/bus.js); sideways and forward g come with the car object (accel), the outside
        // air with the watch above, so they are not watched twice (F111: each needs its app.json signals entry)
        const bus = Bus.start(ctx, log, ['pedal', 'boost', 'steer']);
        // the car's boost is read before the throttle: its spike when the throttle snaps shut is held off (maths.js BoostGate, T241)
        const boostGate = new BoostGate();
        const busBoost = (x) => { const now = Date.now(); L.busBoost = boostGate.boost(now, x); L.busBoostT = now; };
        bus.onChange(safe('bus', (id, x) => { if (id === 'steer') { L.steer = x; L.steerT = Date.now(); } else if (id === 'boost') busBoost(x); }));
        const fresh = (t) => typeof t === 'number' && Date.now() - t < 1500;
        // the speed by its own time in the kit (car.at.speed, as xdrive.js takes it, F260): older than 1.5 s is no speed,
        // so Capture, Incline and the brake pressure never act on a speed the car stopped sending (T758)
        const speedNow = () => (car && car.at && fresh(car.at.speed) && typeof L.speed === 'number' && isFinite(L.speed) ? L.speed : null);
        // the kit catches a sample listener too; through the guard its error is counted and named like ours (T686)
        car.onSample(safe('sample', (d, t) => {
            if (d.demo) return;
            L.speedT = Date.now();
            m.lapSpeed(d.speed);
            // the engine starting: units that slept with it off are asked again at once (kit readonly-diag engine(), T419)
            if (link) link.engine(d.rpm);
            L.speed = d.speed; L.rpm = d.rpm; L.gear = d.gear; L.gearGuessed = !!d.gearGuessed; L.stage = d.stage; L.oil = d.oil; L.coolant = d.coolant; L.gLong = d.gLong; L.gLat = d.gLat; L.gLatT = car.at.gLat;
            // what the car sends on its own fills what the car object or the engine unit's reads did not bring (F109)
            const b = (k) => bus.get(k), num = (x) => typeof x === 'number';
            if (num(b('steer'))) { L.steer = b('steer'); L.steerT = Date.now() - (bus.age('steer') || 0); }
            if (!fresh(L.dmeT) || !num(L.pedal)) { const pd = b('pedal'); if (num(pd)) L.pedal = pd; }
            if (num(d.torque) && car.at.torque) boostGate.torque(car.at.torque, d.torque);
            if (num(b('boost'))) busBoost(b('boost'));
            // torque: the engine unit's own while it is read (the screen shown), else the car's torque signal
            L.torque = fresh(L.dmeT) && typeof L.torqueDme === 'number' ? L.torqueDme : d.torque;
            // the car's own pedal on the bus, while fresh, for the rolling times and the Shifts page; the gearbox oil, the
            // engine oil and the driving mode for the Shifts page (T200)
            const pb = b('pedal'), pedalBus = num(pb) && (bus.age('pedal') || 0) < 1500 ? pb : undefined;
            m.carSample(t, { speed: d.speed, speedAt: car.at.speed, rpm: d.rpm, gear: d.gear, gearGuessed: !!d.gearGuessed, gLong: d.gLong, torque: L.torque, pedal: fresh(L.dmeT) ? L.pedal : undefined,
                pedalBus: pedalBus, gearbox: L.gearbox, oil: d.oil, mode: L.mode });
        }));

        // tyres: the car's TPMS in the car's own units (lib/bus.js, the same for Health)
        const tyreP = Bus.tyreBar, tyreT = Bus.tyreTemp;
        const ty = L.tyres;
        let tpms = null, tyresSub = null;
        // a struct that comes as null, nothing or not an object leaves the last tyre values as they are (F438)
        const obj = (v) => v !== null && typeof v === 'object';
        ctx.signals.watch('de.bmw.infotainment.vehicle.TPMS', '1', {
            statusTyrePressure: (v) => { if (!obj(v)) return; ty.p = { FL: tyreP(v.actualValuePressureTyreFLH), FR: tyreP(v.actualValuePressureTyreFRH), RL: tyreP(v.actualValuePressureTyreRLH), RR: tyreP(v.actualValuePressureTyreRRH) }; },
            statusTyreTemperature: (v) => { if (!obj(v)) return; ty.t = { FL: tyreT(v.actualValueTemperatureTyreFLH), FR: tyreT(v.actualValueTemperatureTyreFRH), RL: tyreT(v.actualValueTemperatureTyreRLH), RR: tyreT(v.actualValueTemperatureTyreRRH) }; },
            statusTargetTyrePressure: (v) => { if (!obj(v)) return; ty.target = { FL: tyreP(v.targetPressureTyreFLH), FR: tyreP(v.targetPressureTyreFRH), RL: tyreP(v.targetPressureTyreRLH), RR: tyreP(v.targetPressureTyreRRH) }; },
        }, log, { pollMs: 10000, hiddenPoll: false }).then((s) => { tpms = s.error ? null : s; tyresSub = !s.error; log.info('signal TPMS ' + (s.error ? 'error: ' + s.error : 'subscribed')); });

        // T700 (I364): the three re-read watches (tyres, shift arrow, xDrive mode) feed only what a page or the widget shows,
        // never a log, a clip or a measurement, so their re-reads pause while Datalog is hidden (kit signals.js hiddenPoll),
        // one read when it shows again; what the car sends by itself still comes
        // the car's own shift recommendation (T398, shiftarrow.js): read only, asked every 500 ms so a steady value stays fresh
        ctx.signals.watch('de.bmw.infotainment.vehicle.CDS', '1', { statusGearIndicator: (v) => m.shiftArrow.put(Date.now(), v) }, log, { pollMs: 500, hiddenPoll: false })
            .then((s) => log.info('signal shift indicator ' + (s.error ? 'error: ' + s.error : 'subscribed')));

        /* ---------- DSC and DTC from the Drift page (T138, stability.js): only its buttons send, nothing by itself ---------- */
        const DS = require('./stability');
        const ds = m.ds = new DS.Stability({ log, demo: () => m.isDemo(), on: () => m.setting(DS.SETTING) === true,
            write: (v) => (tpms && tpms.available ? ctx.signals.set(tpms.proxy, 'chassisControl', v) : null),
            // the speed's own time, not the last sample's: a fresh rpm never passes a standstill test with an old speed (F275)
            car: () => ({ speed: L.speed, t: car && car.at ? car.at.speed : null }),
            onChange: () => UI.frameWake() });
        // a standing car sends its speed only when it changes: while the buttons are on and the Drift page shows, the
        // car's values are asked for once a second, so a car that stands still stays known as standing (F275)
        let dsAsked = 0;
        setInterval(safe('stability ask', () => {
            const t = Date.now();
            if (car && car.refresh && !m.isDemo() && shown && m.ui.view === 'main' && m.ui.page === 'Drift' &&
                m.setting(DS.SETTING) === true && t - dsAsked >= 1000) { dsAsked = t; car.refresh(); }
        }), 500);
        // the driving mode, for the Kickdown table of the Shifts page (T200): only listened to
        ctx.signals.watch('de.bmw.infotainment.drivingexcitement.FES', '1', { statusDSCSwitchHMI: (v) => ds.state(v, Date.now()),
            statusFESVehicleDynamicSwitchHMI: (v) => { const raw = v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v; if (raw !== undefined && raw !== null && raw !== '' && raw !== 'SIGNAL_UNBEFUELLT') L.mode = raw; } }, log)
            .then((s) => log.info('signal DSC state ' + (s.error ? 'error: ' + s.error : 'subscribed')));
        setInterval(safe('stability', () => ds.tick(Date.now())), 500);
        // xDrive's mode and a derated xDrive as the car sends them (T121, xdview.js mSystem): only listened to
        const XVM = require('./xdview');
        ctx.signals.watch('de.bmw.infotainment.misc.MDrive', '1', { statusMSystem: (v) => { const s = XVM.mSystem(v); if (s) { L.awd = s; L.awdT = Date.now(); } } }, log, { pollMs: XVM.MODE_POLL_MS, hiddenPoll: false })
            .then((s) => log.info('signal xDrive mode ' + (s.error ? 'error: ' + s.error : 'subscribed')));
        // extra drift signals (T417, driftsignals.js): only written to the log as they come, to see if a car sends them
        const driftRaw = require('./driftsignals').watch(ctx.signals, log);
        setInterval(safe('drift signals', () => driftRaw.tick()), 1000);

        // where the car is, for the lap timer (laps.js): the navigation's own position, degrees, about three a second. It
        // is only used while a session runs, never logged and never in a report
        ctx.signals.watch('de.bmw.infotainment.navigation.positioning.Positioning', 'Main_Instance', {
            currentLocation: (v) => { if (v && v.coordinatesValid !== false && typeof v.latitude === 'number' && typeof v.longitude === 'number' && (v.latitude || v.longitude)) m.lapPosition(v.latitude, v.longitude); },
        }, log).then((s) => log.info('signal Positioning ' + (s.error ? 'error: ' + s.error : 'subscribed')));

        /* ---------- the engine unit: read only, only while shown ---------- */
        let link = null, dme = null, shown = false, opening = null, openSince = 0, openFail = 0;
        // one read link for every Datalog read (F481): the engine unit, xDrive, the xDrive page, brake pressure, Incline
        // and MHD all queue on it, so its 25 ms gap, its busy pause and the two lane trial (T451) cover all of them and no
        // two of our links put requests on the head unit's link at the same moment; made once, when the first one needs it
        let linkOpen = null;
        const readLink = () => {
            if (!linkOpen) {
                linkOpen = (async () => {
                    const ro = new ReadOnlyDiag(ctx.signals, log, { busyMs: 50, lanes: 2 });
                    await ro.init();
                    link = ro;
                    return ro;
                })().catch((e) => { linkOpen = null; throw e; });
            }
            return linkOpen;
        };
        // the engine unit's readers stop without emptying the shared queue: a page left must not drop the xDrive reads
        const keepQueue = (ro) => new Proxy(ro, { get: (t, k) => (k === 'cancel' ? undefined : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
        /*
         * The engine units' values keep coming (lib/live.js, T51): a missed read keeps the last value, after a few
         * seconds without one the card shows it dim and OLD, after 15 s it is dropped (a dash); the reader asks a quiet
         * unit again. m.oldKeys: the values shown as old now, by their name in L.
         */
        const dmeVals = new Live.Values(), dmeUnits = new Live.Units();
        const PLAIN = ['intake', 'charge', 'manifold', 'kPa', 'egt', 'pedal', 'wastegate', 'wgDuty', 'knock', 'lambda', 'rail', 'wastegate2',
            'coolantTarget', 'thermostat', 'fan', 'fanRpm', 'fuelRate', 'fuelLow', 'timing'];
        const AS = { torque: 'torqueDme', boostTargetAbs: 'boostTarget', charge2: 'boost2' };
        m.oldKeys = {};
        function applyDme(now) {
            const g = (k) => { const x = dmeVals.get(k, now); return x == null ? undefined : x; };
            const had = (k) => dmeVals.state(k, now) !== 'none';
            PLAIN.forEach((k) => { if (had(k)) L[k] = g(k); });
            if (had('torque')) L.torqueDme = g('torque');
            if (had('kPa')) L.ambient = typeof L.kPa === 'number' ? L.kPa / 100 : undefined;
            const amb = L.ambient, num = (x) => typeof x === 'number';
            if (had('boostTargetAbs')) L.boostTarget = num(g('boostTargetAbs')) && num(amb) ? g('boostTargetAbs') - amb : undefined;
            if (had('charge2')) L.boost2 = num(g('charge2')) && num(amb) ? g('charge2') - amb : undefined;
            const old = dmeVals.old(now), keys = {};
            Object.keys(old).forEach((k) => { keys[AS[k] || k] = true; });
            m.oldKeys = keys;
        }
        const onValues = (v) => {
            L.dmeT = Date.now();
            // the ethanol share changes only at a fill: kept as read (every 10 s), not aged like the live values
            if (typeof v.ethanol === 'number') L.ethanol = v.ethanol;
            // so does the fuel quality (T190, T607): kept as last read, read once a minute
            if (v.fuelQ) L.fuelQ = v.fuelQ;
            if (typeof v.fuelAdapt === 'number') L.fuelAdapt = v.fuelAdapt;
            Object.keys(v).forEach((k) => { if (k !== 'ethanol' && k !== 'fuelQ' && k !== 'fuelAdapt') dmeVals.put(k, v[k], L.dmeT); });
            applyDme(L.dmeT);
        };
        const onBank2 = (v) => {
            const now = Date.now();
            Object.keys(v).forEach((k) => dmeVals.put(k, v[k], now));
            applyDme(now);
        };
        // called from the screen, the clock and the start without waiting: a rejection (the engine check) is the guard's
        const dmeOn = safe('engine unit start', () => dmeOnce());
        async function dmeOnce() {
            if (!shown || m.isDemo()) return;
            if (!dme) {
                if (!opening) {
                    openSince = Date.now();
                    opening = (async () => {
                        // a busy link is asked again after 50, 100, 150, 200 ms, counted, not logged one by one (F224);
                        // two requests at once to two different units, the kit's guarded trial that ends itself for good
                        // on the first sign of trouble and is in the report's self-test (T451, I398)
                        const ro = await readLink();
                        // the cooling reads (T102) only on an engine known to burn petrol (lib/engine.js)
                        dme = new DmeReader(keepQueue(ro), { log, onValues: safe('engine values', onValues), onError: (e) => appGuard.fail('engine unit loop', e), units: dmeUnits, petrol: () => { const p = m.car(); return !!(p && p.engine !== false && p.petrol); } });
                        detector = new E.Detector(link, engineStore, log);
                        openFail = 0;
                        log.info('engine unit: read only link ready');
                    })().catch((e) => { log.warn('engine unit: ' + (e && e.message ? e.message : e)); opening = null; openFail = Date.now(); });
                }
                await opening;
            }
            if (dme && shown && !m.isDemo()) dme.start();
            if (detector && !detector.known()) await detector.run();
            if (detector && detector.facts.units === 2 && shown && !m.isDemo()) { if (!bank2) bank2 = new Bank2Reader(keepQueue(link), { onValues: safe('bank 2 values', onBank2), onError: (e) => appGuard.fail('bank 2 loop', e), units: dmeUnits }); bank2.start(); }
        }
        // the gearbox oil from its own unit, only until the car's broadcast proves itself (lib/gearoil.js says when)
        setInterval(safe('gearbox oil', () => {
            if (!shown || !dme || m.isDemo()) return;
            return gearOil.poll((unit, did) => link.read(unit, did, 1500), Date.now())
                .catch((e) => log.warn('gearbox oil: ' + (e && e.message ? e.message : e)))
                .then(() => { L.gearbox = gearOil.sure(Date.now()); });
        }), 1000);
        const dmeOff = () => { if (dme) dme.stop(); if (bank2) bank2.stop(); };
        // the Engine page (T321): each value with its bytes or why none came, and the link's state; never saved
        m.engineView = () => {
            if (m.isDemo()) return { state: 'DEMO', rows: [] };
            // the link that failed to open, or is still opening after OPEN_MS, says so instead of WAITING for ever (T758)
            if (!dme) return { state: P.engineLinkState(openFail, opening ? openSince : 0, Date.now()), rows: [] };
            const rows = dme.details(), now = Date.now();
            return { state: dmeUnits.answering(DME_ECU, now) ? 'LIVE' : rows.some((r) => r.why !== 'reading') ? 'NO ANSWER' : 'WAITING', rows: rows };
        };
        // Capture on the Engine page (T353): 30 s of every value the car sent, from the kit's last raw value per field
        // (kit/runtime/support.js, what signals.js already keeps), only on a standing car; on screen only, never saved
        const support = (function () { try { return require('./kit/support'); } catch (e) { try { return require('../../kit/runtime/support'); } catch (x) { return null; } } })();
        // every value as it comes through the kit's capture (T684), past the 80 fields its list keeps; the list without one
        const cap = new Capture(() => (support ? support.list() : []), support && typeof support.capture === 'function' ? (fn) => support.capture(fn) : null);
        let capTimer = null;
        m.capture = {
            start: () => {
                if (m.isDemo() || !cap.start(Date.now(), speedNow())) return;
                if (!capTimer) capTimer = setInterval(safe('capture', () => { cap.tick(Date.now(), speedNow()); if (cap.state !== 'running') { clearInterval(capTimer); capTimer = null; } UI.frameWake(); }), 200);
            },
            stop: () => { cap.stop(); if (capTimer) { clearInterval(capTimer); capTimer = null; } },
            view: () => cap.view(Date.now()),
        };
        /* ---------- Datalog's files (saver.js, T700, I364): never written while a measurement runs or may begin ---------- */
        const SV = require('./saver');
        SV.saver.hold(() => m.busy() || cap.state === 'running', log);
        setInterval(safe('save', () => { SV.saver.tick(Date.now()); }), 1000);
        // at the end (a stop from the kit or SIGTERM both end in process 'exit'): what waits is written then
        process.on('exit', safe('save at end', () => { SV.saver.flush(); }));
        ui.onVisible(safe('screen', (name, v) => {
            if (name !== SCREEN) return;
            shown = !!v;
            if (shown) dmeOn(); else dmeOff();
        }));
        if (ui.isVisible(SCREEN)) { shown = true; dmeOn(); }

        /* ---------- xDrive by Cancel hold (I50, T60): nothing runs while the switch is Off and nothing of ours waits ---------- */
        const XD = require('./xdrive');
        const { XdLink } = require('./xdlink');
        // the DSC's own link for the one write; its reads go on the shared read link (F481); made once, when first needed
        let xdLink = null;
        const xdOpen = () => {
            if (!xdLink) xdLink = readLink().then((ro) => new XdLink(ctx.signals, log, ro).init()).catch((e) => { xdLink = null; throw e; });
            return xdLink;
        };
        const xdFile = path.join(ctx.dataDir, 'xdrive.json');
        const xdState = require('./kit/sleep').of(ctx.signals, log);
        const xd = new XD.XDriveHold({ settings, log,
            // its link (reads on the shared one, and the one write xdlink.js allows), made only once something has to run
            link: xdOpen,
            // the car's own values only: none in the demo, so the demo never counts as standing still or in P
            car: () => {
                if (m.isDemo() || !car) return null;
                const d = car.data();
                // each value with when it came (F260): a sample brought by the speed does not make an old rpm fresh
                const at = car.at || {};
                // the car's vehicle state from the guard every diagnostic link shares (kit/sleep.js): 7 ignition on, 8 and 10
                // ready to drive, null when the car never said (F365, F366)
                return { demo: !!d.demo, speed: L.speed, rpm: L.rpm, stage: d.stage, cond: xdState.state, t: L.speedT, speedT: at.speed, rpmT: at.rpm };
            },
            // what this app did to xDrive, kept across starts: { off, index }
            record: {
                get: () => { try { return JSON.parse(fs.readFileSync(xdFile, 'utf8')); } catch (e) { return null; } },
                set: (r) => { if (r) durable.writeWhole(xdFile, JSON.stringify(r) + '\n', { fs }); else { try { fs.unlinkSync(xdFile); } catch (e) { /* none */ } } },
            },
            onFire: (r) => { m.ui.xmsg = r; UI.frameWake(); },
            onChange: () => { m.ui.xdOff = xd.view().off; UI.frameWake(); } });
        m.xd = xd;
        m.ui.xdOff = xd.view().off;
        // while the hold is armed, the car's values asked for once a second: a standing car with the engine off sends
        // nothing new, and an old speed or rpm is no value (F275, F260)
        let xdAsked = 0;
        setInterval(safe('xDrive hold', () => {
            if (!xd.active) { xd.reset(); return; }
            const t = Date.now();
            if (car && car.refresh && !m.isDemo() && t - xdAsked >= 1000) { xdAsked = t; car.refresh(); }
            return xd.poll();
        }), XD.POLL_MS);
        /* ---------- the xDrive page (xdview.js): reads only; the page only on a car whose transfer case answers ---------- */
        const XV = require('./xdview');
        const xvFile = path.join(ctx.dataDir, 'xdview.json');
        const xv = m.xdv = new XV.XDriveView({ log,
            link: xdOpen,
            record: {
                get: () => { try { return JSON.parse(fs.readFileSync(xvFile, 'utf8')); } catch (e) { return null; } },
                set: (r) => { durable.writeWhole(xvFile, JSON.stringify(r) + '\n', { fs }); },
            } });
        setInterval(safe('xDrive page', () => {
            if (m.isDemo()) return;
            const had = xv.view().has;
            // (the check for an xDrive unit only while Datalog shows: it runs from the head unit's start now, and nothing is
            // asked over the diagnostic link behind another screen)
            const d = (shown ? xv.detect() : Promise.resolve()).then(() => { if (xv.view().has !== had) UI.frameWake(); });
            const was = xv.view().state;
            // the transfer case's front torque only while the car sends no split of its own (T318)
            // and the brake unit's wheel speeds only while the car sends none of its own (T449)
            const p = xv.poll(shown && m.ui.view === 'main' && m.ui.page === 'xDrive', !(m.v && typeof m.v.rearShare === 'number'), !(m.v && m.v.wheels))
                .then(() => { const n = xv.view(); if (n.state !== was || n.front !== null || n.wheels) UI.frameWake(); });
            return Promise.all([d, p]);
        }), 1000);

        /* ---------- brake pressure (brakepress.js, T250): reads only, while the Brakes view is shown and the car coasts or brakes ---------- */
        const BP = require('./brakepress');
        const bp = m.bpress = new BP.BrakePress({ log,
            link: xdOpen });
        setInterval(safe('brake pressure', () => {
            if (m.isDemo()) return;
            const v = m.v || {}, kmh = speedNow();
            // moving (so not in P) by a speed under 1.5 s old (T758), with the accelerator under 4 % or not known
            const want = shown && m.ui.view === 'main' && m.ui.page === 'Runs' && m.ui.runsView === 'brakes' &&
                kmh !== null && kmh > 3 && !(typeof v.pedal === 'number' && v.pedal >= 4);
            return bp.poll(want).then(() => { const p = bp.value(); if (p) m.realBrakes.press(p.bar); });
        }), 250);

        /* ---------- the Incline page (incline.js, T447): reads only, the page only on the airbag unit the read is known on ---------- */
        const IN = require('./incline');
        const inFile = path.join(ctx.dataDir, 'incline.json');
        const inc = m.incline = new IN.Incline({ log,
            link: xdOpen,
            record: {
                get: () => { try { return JSON.parse(fs.readFileSync(inFile, 'utf8')); } catch (e) { return null; } },
                set: (r) => { durable.writeWhole(inFile, JSON.stringify(r) + '\n', { fs }); },
            } });
        setInterval(safe('Incline', () => {
            // nothing asked while the menu cannot offer the page (pages.js TABS)
            if (m.isDemo() || P.TABS.indexOf('Incline') < 0) return;
            const had = inc.view().has;
            const d = (shown ? inc.detect() : Promise.resolve()).then(() => { if (inc.view().has !== had) UI.frameWake(); });
            const st = car ? car.data().stage : null;
            const p = inc.poll(shown && m.ui.view === 'main' && m.ui.page === 'Incline', { speed: speedNow(), reverse: st === 'R' })
                .then(() => { if (m.ui.page === 'Incline') UI.frameWake(); });
            return Promise.all([d, p]);
        }), IN.POLL_MS);

        /* ---------- the EPS pinion angle (epssteer.js, T745): reads only, while the Steering page is shown ---------- */
        const EPSM = require('./epssteer');
        const eps = m.eps = new EPSM.EpsSteer({ log, link: xdOpen });
        setInterval(safe('EPS steering', () => {
            if (m.isDemo() || P.TABS.indexOf('Steering') < 0) return;
            return eps.poll(shown && m.ui.view === 'main' && m.ui.page === 'Steering');
        }), EPSM.POLL_MS);

        /* ---------- the ethanol share from an MHD map (T326, mhd.js): Off by default, nothing sent while Off ---------- */
        const MHD = require('./mhd');
        let mhdLink = null;
        const mhd = m.mhd = new MHD.MhdEthanol({ log,
            link: () => { if (!mhdLink) mhdLink = readLink().then((ro) => new MHD.MhdLink(ctx.signals, log, ro).init()).catch((e) => { mhdLink = null; throw e; }); return mhdLink; } });
        let mhdRan = false;
        setInterval(safe('MHD ethanol', () => {
            const want = shown && !m.isDemo() && m.setting('mhdEthanol') === true;
            let r = null;
            // its own clock (F305): the hourly cap never moves when the head unit sets its time
            const now = MHD.mono();
            if (want) { mhdRan = true; r = mhd.step(now); } else if (mhdRan) { mhdRan = false; r = mhd.stop(); }
            m.ui.mhd = want ? mhd.view(now) : null;
            return r;
        }), 500);

        /* ---------- the model's clock: runs, demo, history ---------- */
        setInterval(safe('clock', () => {
            m.tick(Date.now());
            // values the units stopped sending turn old, then go (also while nothing new comes)
            if (!m.isDemo()) applyDme(Date.now());
            // the demo came or went (Settings, or the car answered): reads follow it
            if (dme) { if (m.isDemo() && dme.on) dmeOff(); else if (!m.isDemo() && shown && !dme.on) dmeOn(); }
            else if (shown && !m.isDemo() && !opening) dmeOn();
        }), 50);

        /* ---------- drawing: every screen refresh, at the frame rate set ---------- */
        const t0 = Date.now(), glide = new (require('./glide').Glide)();
        let last = 0;
        let render = async function () {
            const now = Date.now(), fps = UI.frameFps(settings.get('fps'), now);
            if (now >= last && now - last < 1000 / fps - 4) return null;      // (before last: the clock was set back)
            last = now;
            // draw only what changed (D36): the page's state; moving values show within the rest and then every frame
            // the live values in the signature too: a new rpm, boost or g draws on the next frame instead of waiting for
            // the 200 ms rest redraw (owner 2026-12-05: the gauges were slow next to other apps)
            // the needles glide to each reading (glide.js, T459): what is drawn, and so the signature, moves every frame
            // until it reaches the car's value; m.v keeps the real values for everything but this frame's drawing
            const raw = m.v, v = glide.view(raw || {}, now), r1 = (x) => (typeof x === 'number' ? Math.round(x * 100) : x);
            const sig = UI.frameSig([m.ui, P.CK && P.CK.drag, P.CK && P.CK.over, r1(v.rpm), r1(v.boost), r1(v.speed), r1(v.pedal), r1(v.gLat), r1(v.gLong), r1(v.steer), r1(v.torque), r1(v.slip), m.lights.phase, m.lights.lit, m.ui.page === 'Laps' && m.laps().state === 'lap' ? Math.floor(m.lapNow() / 100) : 0]);
            if (!UI.frameDue(sig, now)) return null;
            const cv = UI.zoom(ctx.canvas(UI.RW, UI.RH));
            // where the kit runs the screen, it draws the tabs in its header too and routes their taps to ctx.onTab
            if (cv.chrome) {
                // the header menu: every page, then How to use and Settings (owner 2026-11-26 20:41)
                const pages = P.tabsFor(m);
                cv.chrome.tabs = UI.menu(pages, pages.indexOf(m.ui.page), m.ui.view);
                // xDrive switched off (xdrive.js): a red mark in the header on every page while it is
                if (m.ui.xdOff) cv.chrome.tabs.badges = (cv.chrome.tabs.badges || []).concat([{ text: 'xDrive OFF', color: UI.C.red }]);
                // the driver's own warning (T590): WARNING in the header on every page while one is on and not muted
                if (P.warnOn(m)) cv.chrome.tabs.badges = (cv.chrome.tabs.badges || []).concat([{ text: 'WARNING', color: UI.C.amber }]);
            }
            if (raw) m.v = v;
            try { P.draw(cv, m, (now - t0) / 1000); } finally { if (raw) m.v = raw; }
            UI.frameDrawn(cv, sig, now);
            return ui.image(SCREEN + '_GFX', cv);
        };
        // a tab of the kit's header (tapped, or the iDrive knob turned onto it and pressed)
        ctx.onTab(safe('tab', (i) => {
            const tabs = P.tabsFor(m), pick = UI.menuPick(tabs, i);
            if (pick === 'more') return;
            if (pick === 'help' || pick === 'settings') m.ui.view = pick;
            else if (pick >= 0 && pick < tabs.length) { m.ui.view = 'main'; m.ui.page = tabs[pick]; }
        }));
        /* ---------- Cockpit: hold a set's name to arrange the sets; drag tiles in its editor ---------- */
        const CKS = require('./cockpit');
        let press = null;
        const holdCheck = () => {
            // held long enough on a name: the sets open to arrange, while the finger is still down
            if (press && press.kind === 'tab' && !press.fired && Date.now() - press.t > 550) {
                press.fired = true; P.sets(m).select(press.i); m.ui.carr = true;
            }
        };
        if (ctx.onTouch) ctx.onTouch(safe('touch', (phase, x, y) => {
            UI.frameWake();      // a finger on the screen: draw at once (D36)
            const CK = P.CK, now = Date.now(), inR = (r) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
            if (m.ui.view !== 'main' || m.ui.page !== 'Cockpit' || m.ui.carr || m.ui.cname) { press = null; CK.drag = null; return false; }
            const overIdx = () => {
                const g = CK.grid.find(inR);
                if (g) return g.idx;
                return inR(CK.gridBox) ? CK.grid.length : null;
            };
            if (phase === 1) {
                if (m.ui.cedit == null) {
                    const tb = CK.tabs.find(inR);
                    if (tb && tb.i >= 0) { press = { kind: 'tab', i: tb.i, t: now, x, y }; return true; }
                    return false;
                }
                const g = CK.grid.find(inR);
                if (g) {
                    if (inR(g.xb)) return false;              // its x: the button's own tap
                    press = { kind: 'grid', key: g.key, idx: g.idx, t: now, x, y }; CK.drag = { from: 'grid', key: g.key, idx: g.idx, x, y, moved: false }; return true;
                }
                const pl = CK.pal.find(inR);
                if (pl) { press = { kind: 'pal', key: pl.key, t: now, x, y }; CK.drag = { from: 'pal', key: pl.key, x, y, moved: false }; return true; }
                return false;
            }
            if (!press) return false;
            if (phase === 2) {
                if (CK.drag) {
                    if (Math.hypot(x - press.x, y - press.y) > 12) CK.drag.moved = true;
                    CK.drag.x = x; CK.drag.y = y; CK.over = CK.drag.moved ? overIdx() : null;
                }
                return true;
            }
            const pr = press, d = CK.drag;
            press = null; CK.drag = null; CK.over = null;
            if (pr.kind === 'tab') { if (!pr.fired) P.sets(m).select(pr.i); return true; }
            const S = P.sets(m), i = m.ui.cedit, set = S.list[i];
            if (!set) return true;
            if (!d || !d.moved) {
                // a tap: a tile of the list goes in or out
                if (pr.kind === 'pal') { if (set.tiles.indexOf(pr.key) >= 0) S.take(i, pr.key); else if (CKS.fits(set.tiles, pr.key)) S.insert(i, pr.key); }
                return true;
            }
            if (inR(CK.gridBox)) {
                // dropped on the cockpit: in front of the tile under the finger (or last)
                let at = overIdx();
                if (d.from === 'grid' && at != null && d.idx < at) at -= 1;
                S.insert(i, d.key, at);
            } else if (d.from === 'grid') S.take(i, d.key);        // dragged off the cockpit: taken away
            return true;
        }));
        const render0 = render;
        render = async function () { holdCheck(); return render0(); };
        ctx.loop(SCREEN, 60, render);   // the most; render() paces itself (UI.frameFps)

        /*
         * The warning chime (lib/sound.js, I98, off by default): while the engine is cold, one chime from the speakers when
         * the revs pass the safe limit Warm-up shows; again only after they came back down, and at most every 10 s.
         * Never from the demo. The audio manager is asked for only once the setting is on.
         */
        const SND = (function () { try { return require('./garage_sound'); } catch (e) { return require('../../lib/sound'); } })();
        let snd = null, revsOver = false, chimedAt = 0;
        setInterval(safe('chime', () => {
            if (settings.get('warmChime') !== 'on' || UI.demoOn(settings.get('demo'))) { revsOver = false; return; }
            if (!snd) { snd = new SND.Sound({ signals: ctx.signals, log, dir: ctx.dataDir }); snd.start(); }
            const rpm = m.v && m.v.rpm, st = typeof rpm === 'number' ? m.warmup() : null;
            if (!st || !st.cold || !(st.rpm > 0)) { revsOver = false; return; }
            if (!revsOver && rpm > st.rpm + 100) {
                revsOver = true;
                if (Date.now() - chimedAt > 10000) { chimedAt = Date.now(); log.info('chime: ' + Math.round(rpm) + ' rpm over the safe ' + st.rpm); snd.chime(); }
            } else if (revsOver && rpm < st.rpm - 300) revsOver = false;
        }), 250);

        /* ---------- the home-screen widget (T45): the safe rev limit now, from m.warmup() ---------- */
        if (ctx.widget) {
            const wcan = {};
            ctx.widget.loop(1, (inst) => {
                const sw = ctx.spec.startWidget || {}, size = sw.size || [384, 256];
                const cells = WG.cells(m, inst.big);
                Object.keys(cells).forEach((k) => ctx.widget.set(inst.spawnId, k, cells[k][0], cells[k][1]));
                const key = size.join('x'), cv = (wcan[key] = wcan[key] || new ScaledCanvas(size[0], size[1], sw.scale || 1)).clear([0, 0, 0, 0]);
                return WG.draw(cv, m, size).canvas;
            });
            // a tap: the kit opens Datalog; it opens on the Warm-up page when this car has one
            ctx.widget.onTap(safe('widget tap', () => {
                if (P.tabsFor(m).indexOf('Warm-up') < 0) return;
                m.ui.view = 'main'; m.ui.page = 'Warm-up';
                UI.frameWake();
            }));
        }
        log.info('Datalog started (' + (ctx.spec.version || '') + ')');
    },
});

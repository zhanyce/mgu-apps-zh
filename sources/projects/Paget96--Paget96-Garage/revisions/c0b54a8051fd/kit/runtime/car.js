'use strict';
/**
 * car.js - the common driving signals, scaled, with demo fallback.
 *
 *   const car = new Car(ctx, ['rpm', 'speed', 'accel', 'temps', 'gear', 'torque'], extra);
 *   extra (optional) = { iface: { field: fn } }, more fields on the same watches (one proxy per interface)
 *   car.setRedline(rpm) -> the demo drive revs to this rpm (default 7000)
 *   car.data()      -> { rpm, speed, gLong, gLat, coolant, oil, gear, torque, demo }
 *   car.onSample(fn)-> fn(data, tMs) on every new speed/rpm/accel sample (also in demo, 20 Hz)
 *   car.onEngineStart(fn) -> fn('first' | 'restart') at each engine start (enginestart.js), never in demo
 *
 * data().gear: the gearbox's own; without one, the cluster's (group 'clusterGear', then group 'clusterDisplay' or
 * car.displayGear(v): a manual), the app's gearSource(), and
 * last an estimate from rpm and speed. gearFrom: 'cluster' | 'engine' where not the gearbox's; gearGuessed: an estimate.
 * The samples carry the same gear.
 *
 * Scalings are BMW's own (M Laptimer TypeConverters); an app's app.json
 * "config.scaling" entries override them. The app's app.json "signals" must
 * list the interfaces (see SIGNALS below for the exact entries).
 * Demo: setting "demo" = auto (until the car answers) / on / off.
 * data().stage = the selector position 'P' / 'R' / 'N' / 'D' (gearbox signal), else undefined.
 * data().condition = BMW's vehicle state number ('condition' group; 10 = drive-ready), else undefined;
 * data().conditionKnown = false while the last state sent isn't one of those (e.g. 15, no value).
 * data().pedal = the accelerator in % 0 to 100 ('pedal' group), else undefined.
 * data().program = the gearbox programme 'D' / 'S' / 'M' / 'L' / 'C' / 'B' ('program' group), else undefined;
 * data().handShift = true while the driver shifts by hand (M held 2 s, or a paddle tap in the last 8 s, 'program'
 * and / or 'paddle' group; shiftmode.js), false when not, undefined while neither source has said anything or in demo.
 */
const Sim = require('./sim');
const ClusterGear = require('./cluster-gear');
const ShiftMode = require('./shiftmode');

const SCALE = {
    rpm: { factor: 0.25, offset: 0, invalid: 65535 },
    speed: { factor: 0.015625, offset: 0, invalid: 65535 },
    accel: { factor: 0.002, offset: -65, invalid: 65535 },
    // raw minus 48 °C; a reading outside -40 to 160 °C (oil 170) is no value, so a raw 0 (-48) or 254 (206) never shows
    // (F285, F307; the same range as lib/engine.js ENGINE_TEMP_RANGE)
    temp: { factor: 1, offset: -48, invalid: 255, min: -40, max: 160 },
    oilTemp: { factor: 1, offset: -48, invalid: 255, min: -40, max: 170 },
    // 12 bit, 0.5 Nm per bit with 0 Nm at raw 2047 (negative = engine braking), 4095 = 'no value'
    torque: { factor: 0.5, offset: -1023.5, invalid: 65535, invalidFrom: 4095 },
    // accelerator pedal angle, 0.025 % a step; outside -2 to 102 % is no value (as lib/bus.js reads it)
    pedal: { factor: 0.025, offset: 0, min: -2, max: 102 },
};
const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
// the binding may hand enums over as names or as wire numbers (G1 = 3 ... G10 = 12, R = 1, N_OR_P = 2)
const gearOf = (x) => (typeof x === 'number' ? (x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined) : GEARS[x]);
// selector position (statusActualStageDrive): names or wire numbers (P = 1, R = 2, N = 3, D = 4);
// the gear field alone can't tell P from N (both N_OR_P)
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const stageOf = (x) => STAGES[x];
// VehicleCondition.statusConditionVehicle (BMW's vehicle state): names or wire numbers -> number.
// 5 = WOHNEN (living, no ignition), 7 = PRUEFEN_ANALYSE_DIAGNOSE (ignition on), 8 = drive
// readiness starting, 10 = FAHREN (drive-ready / READY, also with the engine off on a hybrid),
// 12 = drive readiness ending; 15 = no value.
const CONDITIONS = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const conditionOf = (x) => { const n = typeof x === 'number' ? x : CONDITIONS[x]; return n >= 1 && n <= 12 ? n : undefined; };
/**
 * DataPowerTrain2.statusGearSelectionDrive: P / R / N and the engaged gear in one enum, names or
 * wire numbers (N = 1, R = 2, P = 3, NP = 4, _1 = 5 ... _9 = 13) -> { stage, gear } or undefined.
 * Some cars never send statusGearboxDrive; this field comes in another event group.
 */
function selectionOf(x) {
    const n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x] || (/^_\d$/.test(String(x)) ? 4 + Number(String(x).slice(1)) : undefined);
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (n === 4) return { stage: undefined, gear: 0 };              // N or P, not told apart
    if (n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return undefined;                                               // initialising / invalid
}

// app.json "signals" entries per group (copy into the app)
const SIGNALS = {
    rpm: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2'],
    temps: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature'],
    speed: ['de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2'],
    accel: ['de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', 'statusLateralAccelerationMassCenter'],
    gear: ['de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', 'DataPowerTrain2'],
    torque: ['de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2'],
    pedal: ['de.bmw.powertrain.AcceleratorPedal', 'AngleAcceleratorPedal'],
    program: ['de.bmw.infotainment.misc.MDrive', 'dataDisplayGearbox'],
    paddle: ['de.bmw.infotainment.drivingexcitement.FES', 'operationPaddleSwitch'],
    condition: ['de.bmw.infrastructure.VehicleCondition', 'VehicleCondition'],
    clusterGear: [ClusterGear.IFACE, ClusterGear.FIELD],
    clusterDisplay: [ClusterGear.DISPLAY_IFACE, ClusterGear.DISPLAY_FIELD],
};

/* No engine runs below this. A hybrid's engine stopping leaves its last value of the run-down as
 * the signal (160 rpm seen with the engine off), so anything lower reads as stopped. */
const ENGINE_STOPPED_RPM = 400;
// Car.fastRpm: ask after 40 ms without a value (so at most 25 a second), back off up to 2 s, look again once a second
// while there is nothing to ask
const FAST_RPM = { gapMs: 40, maxMs: 2000, idleMs: 1000 };
const engineRpm = (v) => (typeof v === 'number' && v < ENGINE_STOPPED_RPM ? 0 : v);

/**
 * Learns the gearbox from rpm/speed ratios (one cluster per gear) so a gear
 * can be shown even when the car doesn't publish statusGearboxDrive.
 */
class GearGuess {
    constructor() { this.cl = []; }
    feed(rpm, kmh) {
        if (!(rpm > 1100 && kmh > 8)) return null;
        const k = rpm / kmh;
        let c = this.cl.find((x) => Math.abs(x.k - k) / x.k < 0.05);
        if (!c) { if (this.cl.length > 24) this.cl.sort((a, b) => b.n - a.n).pop(); c = { k, n: 0 }; this.cl.push(c); }
        c.n++; c.k += (k - c.k) / Math.min(c.n, 50);
        if (c.n > 30 && c.age !== 0) { c.age = 0; this.changed = true; }
        const gears = this.cl.filter((x) => x.n > 30).sort((a, b) => b.k - a.k);
        const i = gears.findIndex((x) => Math.abs(x.k - k) / x.k < 0.05);
        return i < 0 ? null : i + 1;
    }
    /** The gears learned on earlier drives (save()'s list): each counts at once, so a gear is numbered right
     * before the lower ones were used this drive (a manual: the car sends no gear). One not used for 5 drives
     * is dropped (a ratio from a slipping clutch, a changed final drive). */
    load(list) {
        if (!Array.isArray(list)) return;
        list.forEach((x) => {
            if (!x || !(x.k > 0) || !isFinite(x.k) || this.cl.length > 24) return;
            const age = (Number(x.age) || 0) + 1;
            if (age <= 5) this.cl.push({ k: x.k, n: 31, age });
        });
    }
    save() { this.changed = false; return this.cl.filter((x) => x.n > 30).map((x) => ({ k: Math.round(x.k * 1e4) / 1e4, age: x.age || 0 })); }
}

class Car {
    constructor(ctx, groups, extra) {
        this.ctx = ctx; this.log = ctx.log;
        const over = (ctx.spec.config && ctx.spec.config.scaling) || {};
        this.S = Object.assign({}, SCALE, over);
        this.live = {}; this.at = {}; this.lastCar = 0; this.listeners = [];
        this.sim = new Sim(); this.simData = this.sim.sample();
        this.demoActive = false; this.guess = new GearGuess();
        this._gearFile();
        const sc = (k, raw) => {
            const c = this.S[k];
            if (!c || raw === undefined || raw === null || raw === c.invalid || (c.invalidFrom !== undefined && raw >= c.invalidFrom)) return null;
            const v = raw * c.factor + (c.offset || 0);
            return (c.min !== undefined && v < c.min) || (c.max !== undefined && v > c.max) ? null : v;
        };
        const put = (k, v, tick) => {
            if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return;
            this.live[k] = v; this.lastCar = Date.now(); this.at[k] = this.lastCar;
            // learned gear while driving; nothing at a standstill - the guess can't tell P, N or D
            // there, and "N" shown in park or in D was wrong
            if (k === 'rpm' || k === 'speed') { const g = this.guess.feed(this.live.rpm, this.live.speed); if (g !== null || this.live.speed < 3) this.guessed = this.live.speed < 3 ? undefined : g; }
            if (tick && !this.demoActive) this._emit(this._withGear(Object.assign({}, this.live)), this.lastCar);
        };
        const watches = {};
        // a field the car sends as null, nothing or a plain value has no struct to read: the reader sees an empty one
        const add = (iface, field, fn) => { (watches[iface] = watches[iface] || {})[field] = fn; };
        const S = (fn) => (v) => fn(v !== null && typeof v === 'object' ? v : {});
        if (groups.includes('rpm')) add('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', S((v) => {
            const r = engineRpm(sc('rpm', v.actualValueRPMEngineCrankshaft));
            put('rpm', r, true);
            if (this.engineStart) this.engineStart.feed(r, this.live.speed);
        }));
        if (groups.includes('temps')) add('de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', S((v) => { put('coolant', sc('temp', v.temperatureEngineDrive)); put('oil', sc('oilTemp', v.temperatureEngineOilDrive)); }));
        if (groups.includes('speed')) add('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', S((v) => put('speed', sc('speed', v.speedVehicleCentreOfGravity), true)));
        if (groups.includes('accel')) {
            add('de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', S((v) => { const a = sc('accel', v.longitudinalAccelerationCentreOfGravity); put('gLong', a === null ? null : a / 9.80665, true); }));
            add('de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', S((v) => { const a = sc('accel', v.lateralAccelerationCentreOfGravity); put('gLat', a === null ? null : a / 9.80665); }));
        }
        if (groups.includes('gear')) {
            add('de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', S((v) => {
                const g = gearOf(v.statusActualGearDrive), s = stageOf(v.statusActualStageDrive);
                if (s !== undefined) put('stage', s);
                if (g !== undefined) { put('gear', g); this.selOwns = false; }
            }));
            const selSeen = [];
            add('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2', (v) => {
                const raw = v && v.statusGearSelectionDrive, sel = selectionOf(raw);
                if (selSeen.length < 12 && selSeen.indexOf(String(raw)) < 0) { selSeen.push(String(raw)); this.log.info('gear selection: ' + JSON.stringify(raw)); }
                if (!sel) {
                    // no value ("INITIALISIERUNG"): a manual sends "R" with reverse in and this otherwise, so the
                    // R it sent last no longer holds (issue #209); the gear then comes from the rpm and speed
                    if (this.selOwns) { delete this.live.stage; delete this.live.gear; this.selOwns = false; }
                    return;
                }
                if (sel.stage !== undefined) put('stage', sel.stage);
                put('gear', sel.gear); this.selOwns = true;
            });
        }
        this.cluster = null;          // the gear the cluster shows now, or null
        // the cluster's fields other than the gear and the lever, each new set logged once (at most 12): which one says
        // S or M against D is not known yet (T628), a drive log through D, S, M and the paddles will tell
        const restSeen = [];
        if (groups.includes('clusterGear')) add(ClusterGear.IFACE, ClusterGear.FIELD, (v) => {
            if (v && typeof v === 'object' && restSeen.length < 12) {
                const rest = {};
                Object.keys(v).forEach((k) => { if (k !== 'dummy1' && k !== 'dummy4') rest[k] = v[k]; });
                const s = JSON.stringify(rest);
                if (restSeen.indexOf(s) < 0) { restSeen.push(s); this.log.info('cluster gear fields: ' + s + ' (gear ' + JSON.stringify(v.dummy1) + ', lever ' + JSON.stringify(v.dummy4) + ')'); }
            }
            const was = this.cluster;
            this.cluster = ClusterGear.read(v);
            if (this.cluster && !was && !this.clusterSeen) { this.clusterSeen = true; this.log.info('the cluster shows the gear: ' + JSON.stringify(this.cluster)); }
        });
        this.clusterDisplay = null;   // the gear in the cluster's display data (a manual G8x), or null
        if (groups.includes('clusterDisplay')) add(ClusterGear.DISPLAY_IFACE, ClusterGear.DISPLAY_FIELD, (v) => this.displayGear(v));
        // (conditionKnown: false while the car's last state was one this table doesn't know, "no value" 15 among them;
        // condition then keeps the last known one. Each new raw state logged once, so a log shows what a car sends.)
        const condSeen = [];
        if (groups.includes('condition')) add('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', (v) => {
            const raw = v && v.statusConditionVehicle, n = conditionOf(raw);
            if (raw === undefined || raw === null) return;
            if (condSeen.length < 16 && condSeen.indexOf(String(raw)) < 0) { condSeen.push(String(raw)); this.log.info('vehicle state: ' + JSON.stringify(raw) + (n === undefined ? ' (not known)' : '')); }
            this.live.conditionKnown = n !== undefined;
            put('condition', n);
        });
        // negative torque (engine braking while the rpm falls) counts as 0
        if (groups.includes('torque')) add('de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', S((v) => { const tq = sc('torque', v.actualValueTorqueCrankshaft); put('torque', tq === null ? null : Math.max(0, tq)); }));
        // the accelerator in % (0 to 100), the driver's foot (T629)
        if (groups.includes('pedal')) add('de.bmw.powertrain.AcceleratorPedal', 'AngleAcceleratorPedal', S((v) => { const a = sc('pedal', v.actualValueAngleAcceleratorPedal); put('pedal', a === null ? null : Math.min(100, Math.max(0, a))); }));
        // the gearbox programme and the paddles, read only (T766): is the driver shifting by hand; each new raw value
        // logged once (at most 12 each), so a drive log shows what a car sends
        this.shift = null;
        if (groups.includes('program') || groups.includes('paddle')) {
            const sh = this.shift = new ShiftMode(), seen = { program: [], paddle: [] };
            const note = (k, raw) => { const r = JSON.stringify(raw); if (seen[k].length < 12 && seen[k].indexOf(r) < 0) { seen[k].push(r); this.log.info('gearbox ' + k + ': ' + r); } };
            if (groups.includes('program')) add(SIGNALS.program[0], SIGNALS.program[1], (v) => { note('program', v); sh.feedProgram(v, Date.now()); this.lastCar = Date.now(); });
            if (groups.includes('paddle')) add(SIGNALS.paddle[0], SIGNALS.paddle[1], (v) => { note('paddle', v); sh.feedPaddle(v, Date.now()); this.lastCar = Date.now(); });
        }
        Object.keys(extra || {}).forEach((iface) => Object.keys(extra[iface]).forEach((f) => add(iface, f, extra[iface][f])));
        // a parked car sends nothing new for minutes (fields are notified on change), so "no data for
        // a while" doesn't mean "no car": once a signal's provider is there, stay on live data
        this.subs = []; this.subBy = {};
        this.t0 = Date.now();
        Object.keys(watches).forEach((iface) => ctx.signals.watch(iface, '1', watches[iface], this.log)
            .then((s) => { this.subs.push(s); this.subBy[iface] = s; this.log.info('signal ' + iface.split('.').pop() + (s.error ? ' error: ' + s.error : ' subscribed')); }));

        // demo feed (20 Hz), only while the demo is on; with the car's data it looks once a second whether the demo is
        // wanted (the app in the background, on a car, costs no timer 20 times a second). On a busy or slow CPU the
        // timer fires late; replay every missed 50 ms step (up to 3 s) with its own timestamp, so timers, dyno and
        // brake maths see the same data on any machine.
        let simT = Date.now();
        // a throw in a timer ends the app, and MainApp wipes its data after the first or second such end (F205):
        // an app's reset() or the simulator failing is logged, and the next step still comes
        const step = () => {
            let d = this.demoActive;
            try {
                const now = Date.now();
                d = this._wantDemo();
                if (d !== this.demoActive) {
                    this.demoActive = d; this.log.info(d ? 'demo data on' : 'live car data');
                    if (d) { simT = now - 50; this.simData = this.sim.sample(simT); }
                    this.listeners.forEach((l) => { try { if (l.reset) l.reset(); } catch (e) { this.log.warn('sample reset: ' + e); } });
                }
                if (d) {
                    if (now - simT > 3000) simT = now - 3000;
                    while (simT + 50 <= now) {
                        simT += 50;
                        this.simData = this.sim.sample(simT);
                        this._emit(this.simData, simT);
                    }
                }
            } catch (e) { this.log.warn('car step: ' + e); }
            const t = setTimeout(step, d ? 50 : 1000);
            if (!d && t.unref) t.unref();
        };
        setTimeout(step, 50);
    }

    /** The learned gears kept in the app's data folder (gear_ratios.json): loaded now, saved a minute after one is new. */
    _gearFile() {
        if (!this.ctx.dataDir) return;
        const fs = require('fs'), file = require('path').join(this.ctx.dataDir, 'gear_ratios.json');
        try { this.guess.load(JSON.parse(fs.readFileSync(file, 'utf8')).gears); } catch (e) { /* none yet */ }
        const t = setInterval(() => {
            if (!this.guess.changed) return;
            try { fs.writeFileSync(file, JSON.stringify({ gears: this.guess.save() })); } catch (e) { this.log.warn('gear ratios: ' + e.message); }
        }, 60000);
        if (t.unref) t.unref();
    }

    /** Has the car answered: a value arrived, or a signal's provider is available. */
    carPresent() { return this.lastCar > 0 || this.subs.some((s) => s.available); }

    _wantDemo() {
        const m = this.ctx.settings.get('demo');
        return m === 'on' || (m !== 'off' && !this.carPresent() && Date.now() - this.t0 > 5000);
    }

    /**
     * One DisplayDataServer functionalLibraryData value: its currentGear (a manual G8x sends no other), used when the
     * gearbox and the Powertrain cluster value show none. Group 'clusterDisplay' watches it; an app that watches that
     * interface itself (HUD) passes its values here instead, so the interface keeps one proxy.
     */
    displayGear(v) {
        const was = this.clusterDisplay;
        this.clusterDisplay = ClusterGear.readDisplay(v);
        if (this.clusterDisplay && !was && !this.clusterDisplaySeen) { this.clusterDisplaySeen = true; this.log.info('the cluster display shows the gear: ' + JSON.stringify(this.clusterDisplay)); }
    }

    data() {
        const src = this.demoActive ? this.simData : this.live;
        const d = Object.assign({}, src, { demo: this.demoActive });
        return this.demoActive ? d : this._withGear(d);
    }

    /** d with the gear of the best source there is, where the gearbox sends none (a manual). */
    _withGear(d) {
        if (this.shift) { const st = this.shift.state(d.stage, Date.now()); d.program = st.program; d.handShift = st.hand; }
        if (d.gear !== undefined) return d;
        const cl = this.cluster || this.clusterDisplay;
        if (cl) {
            d.gear = cl.gear; d.gearFrom = 'cluster';
            if (cl.stage && d.stage === undefined) d.stage = cl.stage;
            return d;
        }
        // a gear from elsewhere (the app's gearSource(), e.g. the engine unit's own on a manual, #209), else the guess
        const g = typeof this.gearSource === 'function' ? this.gearSource() : null;
        if (typeof g === 'number' && g >= 1) { d.gear = g; d.gearFrom = 'engine'; } else { d.gear = this.guessed; d.gearGuessed = this.guessed !== undefined && this.guessed !== null; }
        return d;
    }

    /** fn(data, tMs) per sample; fn.reset() (optional) when the source switches live<->demo. */
    onSample(fn, reset) { this.listeners.push({ fn, reset }); }
    /**
     * fn(kind) at each engine start the car's own engine speed shows (enginestart.js, T713): 'first' for the first of a
     * trip (off 3 min or more, or an off not seen), 'restart' within 3 min or while moving. Never in demo, never for an
     * engine already running when the app started. Needs the group 'rpm' (and 'speed' to tell a hybrid's engine coming
     * in while moving). car.engineStartKind() -> the last start's kind, or null.
     */
    onEngineStart(fn) {
        if (!this.engineStart) this.engineStart = new (require('./enginestart').EngineStart)(this.ctx.spec && this.ctx.spec.id);
        this.engineStart.on(fn);
    }
    engineStartKind() { return this.engineStart ? this.engineStart.last : null; }
    /** Re-read every watched field that has a getter, once: a standing car notifies nothing that does not change, so a
     * check that needs fresh values (Datalog's xDrive gates) asks for them (F275). Each value keeps its own time (at). */
    refresh() { (this.subs || []).forEach((s) => { if (s && typeof s.refresh === 'function') try { s.refresh(); } catch (e) { /* the next one */ } }); }
    /**
     * fastRpm(true): the engine speed is also asked for whenever none came for 40 ms (a shift light needs it sooner
     * than the car notifies it): at most 25 reads a second, one in flight. A read that brings no value waits longer,
     * doubling up to 2 s; an engine at rest is asked every 2 s. Nothing is asked in demo or while the provider is
     * away. fastRpm(false) stops it. Needs the group 'rpm'.
     */
    fastRpm(on) {
        if (!on) { if (this.fast && this.fast.timer) clearTimeout(this.fast.timer); this.fast = null; return; }
        if (this.fast) return;
        const [iface, field] = SIGNALS.rpm;
        const F = this.fast = { wait: 0, timer: null };
        const next = (ms) => {
            if (this.fast !== F) return;
            F.timer = setTimeout(tick, Math.max(0, ms));
            if (F.timer.unref) F.timer.unref();
        };
        const tick = () => {
            F.timer = null;
            if (this.fast !== F) return;
            const sub = this.subBy[iface];
            if (this.demoActive || !sub || typeof sub.read !== 'function' || !sub.available) return next(FAST_RPM.idleMs);
            const since = Date.now() - (this.at.rpm || 0);
            if (since < FAST_RPM.gapMs) return next(FAST_RPM.gapMs - since);
            const t0 = Date.now();
            Promise.resolve().then(() => sub.read(field)).catch(() => false).then((got) => {
                const fresh = got && (this.at.rpm || 0) >= t0;
                F.wait = !fresh ? Math.min(FAST_RPM.maxMs, Math.max(FAST_RPM.gapMs * 2, F.wait * 2))
                    : this.live.rpm === 0 ? FAST_RPM.maxMs : 0;
                next(Math.max(F.wait, FAST_RPM.gapMs - (Date.now() - t0)));
            });
        };
        next(0);
    }
    /** The demo drive's rev limit (the app's redline). */
    setRedline(rpm) { this.sim.setRedline(rpm); }

    _emit(d, t) {
        const data = Object.assign({}, d, { demo: this.demoActive });
        this.listeners.forEach((l) => { try { l.fn(data, t); } catch (e) { this.log.warn('sample: ' + e); } });
    }
}

Car.SIGNALS = SIGNALS;
Car.GearGuess = GearGuess;
Car.ShiftMode = ShiftMode;
Car.selectionOf = selectionOf;
Car.gearOf = gearOf;
Car.conditionOf = conditionOf;
module.exports = Car;

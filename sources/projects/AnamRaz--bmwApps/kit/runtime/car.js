'use strict';
/**
 * car.js - the common driving signals, scaled, with demo fallback.
 *
 *   const car = new Car(ctx, ['rpm', 'speed', 'accel', 'temps', 'gear', 'torque'], extra);
 *   extra (optional) = { iface: { field: fn } }, more fields on the same watches (one proxy per interface);
 *   a "$pollMs" number in an interface's object re-reads its fields that often (for fields the car never notifies)
 *   car.setRedline(rpm) -> the demo drive revs to this rpm (default 7000)
 *   car.data()      -> { rpm, speed, gLong, gLat, coolant, oil, gear, torque, demo }
 *   car.onSample(fn)-> fn(data, tMs) on every new speed/rpm/accel sample (also in demo, 20 Hz)
 *
 * Scalings are BMW's own (M Laptimer TypeConverters); an app's app.json
 * "config.scaling" entries override them. The app's app.json "signals" must
 * list the interfaces (see SIGNALS below for the exact entries).
 * Demo: setting "demo" = auto (until the car answers) / on (until the car itself drives over 5 km/h) / off.
 * data().stage = the selector position 'P' / 'R' / 'N' / 'D' (gearbox signal), else undefined.
 * 'clusterGear' (with 'gear'): the gear the cluster shows, a manual's only real one; data().gearFrom 'cluster' and
 * data().manual true while the gear comes from there (the gearbox itself sends none).
 * data().condition = BMW's vehicle state number ('condition' group; 10 = drive-ready), else undefined.
 */
const Sim = require('./sim');

const SCALE = {
    rpm: { factor: 0.25, offset: 0, invalid: 65535 },
    speed: { factor: 0.015625, offset: 0, invalid: 65535 },
    accel: { factor: 0.002, offset: -65, invalid: 65535 },
    temp: { factor: 1, offset: -48, invalid: 255 },
    // 12 bit, 0.5 Nm per bit with 0 Nm at raw 2047 (negative = engine braking), 4095 = 'no value'
    torque: { factor: 0.5, offset: -1023.5, invalid: 65535, invalidFrom: 4095 },
};
const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
// the binding may hand enums over as names or as wire numbers (G1 = 3 ... G10 = 12, R = 1, N_OR_P = 2)
const gearOf = (x) => (typeof x === 'number' ? (x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined) : GEARS[x]);
// selector position (statusActualStageDrive): names or wire numbers (P = 1, R = 2, N = 3, D = 4);
// the gear field alone can't tell P from N (both N_OR_P)
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const stageOf = (x) => STAGES[x];
/**
 * The shifter programme (D / S / M) from the gearbox status, when the car puts one there: field names differ
 * between cars, so every selector-like field is looked at, enum names or on/off flags (after
 * cauliflowermossgrape's car_vitals, MIT). 'D' when nothing says S or M.
 */
function programOf(o) {
    for (const k of Object.keys(o || {})) {
        if (k === 'statusActualGearDrive' || /StageDrive/.test(k) || !/select|lever|position|program|mode|range|manual|sport|tip/i.test(k)) continue;
        const v = o[k];
        if (v === true || v === 1) { if (/manual|tip/i.test(k)) return 'M'; if (/sport/i.test(k)) return 'S'; continue; }
        const x = String(v).toUpperCase();
        if (/NOT|INACTIVE|INVALID|SIGNAL|UNKNOWN|OFF|NO_/.test(x)) continue;
        if (/MANU|TIPP|^M$|^M_|_M$|^M\d/.test(x)) return 'M';
        if (/SPORT|^S$|_S$|^DS$/.test(x)) return 'S';
    }
    return 'D';
}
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

/*
 * A manual's gear, from what the cluster shows (no gearbox unit sends one). Encodings as found on G8x cars in
 * cauliflowermossgrape/idrive7-apps issue #301 (MIT), Dec 2026:
 *  - Powertrain dataDisplayGearboxSecure: dummy1 the gear (_1_P_GANG .. _9_P__GANG, or 1..9; 0 blank, 15 no value),
 *    dummy4 the position (P 1, R 2, N 3, D 4).
 *  - DisplayDataServer functionalLibraryData.currentGear: 3 neutral, 100 first gear .. 108 ninth (a G82 M4 6MT: 100 at
 *    the lights with the clutch down, 3 rolling out of gear).
 * Each -> { stage, gear } or undefined (not a value known yet).
 */
const SHOWN_POS = { 1: 'P', 2: 'R', 3: 'N', 4: 'D', P: 'P', R: 'R', N: 'N', D: 'D' };
function shownGearOf(v) {
    if (!v || typeof v !== 'object') return undefined;
    const g = v.dummy1 !== undefined ? v.dummy1 : v.displayGear;
    const pos = SHOWN_POS[v.dummy4 !== undefined ? v.dummy4 : v.displayPositionGearbox];
    if (pos === 'R') return { stage: 'R', gear: -1 };
    if (pos === 'P' || pos === 'N') return { stage: pos, gear: 0 };
    const m = /^_(\d)_P_+GANG$/.exec(String(g));
    const n = typeof g === 'number' ? (g >= 1 && g <= 9 ? g : undefined) : m ? Number(m[1]) : undefined;
    return n !== undefined ? { stage: pos, gear: n } : undefined;
}
function dataGearOf(n) {
    if (typeof n === 'string' && /^\d+$/.test(n)) n = Number(n);
    if (n === 3) return { stage: 'N', gear: 0 };
    if (typeof n === 'number' && n >= 100 && n <= 108) return { stage: undefined, gear: n - 99 };
    return undefined;
}
// DisplayDataServer's neutral ends a gearbox R only once the R is this old (ms)
const R_SETTLE_MS = 1500;
const SHOWN_GEAR = ['de.bmw.powertrain.Powertrain', 'dataDisplayGearboxSecure'];
const DATA_GEAR = ['de.bmw.infotainment.displaydataserver.DisplayDataServer', 'functionalLibraryData'];

// app.json "signals" entries per group (copy into the app)
const SIGNALS = {
    rpm: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2'],
    temps: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature'],
    speed: ['de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2'],
    accel: ['de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', 'statusLateralAccelerationMassCenter'],
    gear: ['de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', 'DataPowerTrain2'],
    torque: ['de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2'],
    condition: ['de.bmw.infrastructure.VehicleCondition', 'VehicleCondition'],
    clusterGear: [SHOWN_GEAR, DATA_GEAR],   // both "_optional" in app.json
};

/**
 * Learns the gearbox from rpm/speed ratios (one cluster per gear) so a gear
 * can be shown even when the car doesn't publish statusGearboxDrive.
 * Each cluster is named by the gear the gearbox reported most while it was seen (when the car sends one): ranking the
 * clusters by ratio alone counted every ratio of a slipping torque converter or a shift as a gear of its own and
 * showed gears like 18 (Nov 28 2026). Without the gearbox's word a cluster's rank is used, never past 10.
 */
class GearGuess {
    constructor() { this.cl = []; }
    feed(rpm, kmh, gear) {
        if (!(rpm > 1100 && kmh > 8)) { this.steady = 0; return null; }
        const k = rpm / kmh;
        // only a ratio that holds for half a second is a gear: a slipping clutch or converter, or a shift, sweeps through
        // ratios and must not teach clusters of its own (manual gearboxes counted launch slip as a gear, Dec 6 2026)
        this.steady = this.lastK && Math.abs(k - this.lastK) / this.lastK < 0.01 ? (this.steady || 0) + 1 : 0;
        this.lastK = k;
        let c = this.cl.find((x) => Math.abs(x.k - k) / x.k < 0.05);
        // not steady yet: a gear already learnt is still named at once (no lag after a shift), it just isn't taught
        if (this.steady < 5) return c && c.n > 30 ? this._name(c) : null;
        if (!c) { if (this.cl.length > 24) this.cl.sort((a, b) => b.n - a.n).pop(); c = { k, n: 0, votes: {} }; this.cl.push(c); }
        c.n++; c.k += (k - c.k) / Math.min(c.n, 50);
        if (gear >= 1 && gear <= 10) c.votes[gear] = (c.votes[gear] || 0) + 1;
        if (c.n <= 30) return null;
        return this._name(c);
    }
    _name(c) {
        const named = Object.keys(c.votes);
        if (named.length) return Number(named.reduce((a, b) => (c.votes[b] > c.votes[a] ? b : a)));
        // ranked without the gearbox's word: only clusters seen a fair share of the time, so the passing ratios of a
        // slipping clutch at a launch (above 1st's) can't push every gear up by one (manual gearboxes, Dec 6 2026)
        const most = this.cl.reduce((m, x) => Math.max(m, x.n), 0);
        const gears = this.cl.filter((x) => x.n > 30 && x.n >= most * 0.04).sort((a, b) => b.k - a.k);
        const i = gears.indexOf(c);
        return i < 0 || i >= 10 ? null : i + 1;
    }
    /** rpm per km/h in that gear, once learnt from the gearbox's own word (the most seen cluster it named so), else null. */
    ratio(gear) {
        let best = null;
        this.cl.forEach((c) => {
            if (c.n <= 30) return;
            const named = Object.keys(c.votes);
            if (!named.length || Number(named.reduce((a, b) => (c.votes[b] > c.votes[a] ? b : a))) !== gear) return;
            if (!best || c.n > best.n) best = c;
        });
        return best ? best.k : null;
    }
}

class Car {
    constructor(ctx, groups, extra) {
        this.ctx = ctx; this.log = ctx.log;
        const over = (ctx.spec.config && ctx.spec.config.scaling) || {};
        this.S = Object.assign({}, SCALE, over);
        this.live = {}; this.lastCar = 0; this.listeners = [];
        this.sim = new Sim(); this.simData = this.sim.sample();
        this.counts = {};
        this.demoActive = false; this.guess = new GearGuess();
        const sc = (k, raw) => {
            const c = this.S[k];
            if (!c || raw === undefined || raw === null || raw === c.invalid || (c.invalidFrom !== undefined && raw >= c.invalidFrom)) return null;
            return raw * c.factor + (c.offset || 0);
        };
        const put = (k, v, tick) => {
            if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return;
            if (k === 'stage' && v === 'R' && this.live.stage !== 'R') this.rAt = Date.now();   // when the reverse began
            this.live[k] = v; this.lastCar = Date.now();
            if (k === 'gear' && v > 0) this.boxGear = true;   // the gearbox itself names gears: not a manual
            this.counts[k] = (this.counts[k] || 0) + 1;      // readings per field, for an app's readings check
            // learned gear while driving; nothing at a standstill - the guess can't tell P, N or D
            // there, and "N" shown in park or in D was wrong
            if (k === 'rpm' || k === 'speed') { const g = this.guess.feed(this.live.rpm, this.live.speed, this.live.gear); if (g !== null || this.live.speed < 3) this.guessed = this.live.speed < 3 ? undefined : g; }
            if (tick && !this.demoActive) this._emit(this.live, this.lastCar);
        };
        const watches = {};
        const add = (iface, field, fn) => { (watches[iface] = watches[iface] || {})[field] = fn; };
        if (groups.includes('rpm')) add('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', (v) => put('rpm', sc('rpm', v.actualValueRPMEngineCrankshaft), true));
        if (groups.includes('temps')) add('de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', (v) => { put('coolant', sc('temp', v.temperatureEngineDrive)); put('oil', sc('temp', v.temperatureEngineOilDrive)); });
        if (groups.includes('speed')) add('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', (v) => put('speed', sc('speed', v.speedVehicleCentreOfGravity), true));
        if (groups.includes('accel')) {
            add('de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', (v) => { const a = sc('accel', v.longitudinalAccelerationCentreOfGravity); put('gLong', a === null ? null : a / 9.80665, true); });
            add('de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', (v) => { const a = sc('accel', v.lateralAccelerationCentreOfGravity); put('gLat', a === null ? null : a / 9.80665); });
        }
        if (groups.includes('gear')) {
            const boxSeen = [];
            add('de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', (v) => {
                const g = gearOf(v.statusActualGearDrive), s = stageOf(v.statusActualStageDrive);
                const raw = [v.statusActualStageDrive, v.statusActualGearDrive];
                if (boxSeen.length < 12 && boxSeen.indexOf(JSON.stringify(raw)) < 0) { boxSeen.push(JSON.stringify(raw)); this.log.info('gearbox: ' + JSON.stringify(raw)); }
                if (s !== undefined) put('stage', s);
                else this._leftR();
                put('program', programOf(v));
                if (g !== undefined) put('gear', g);
            });
            const selSeen = [];
            add('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2', (v) => {
                const raw = v && v.statusGearSelectionDrive, sel = selectionOf(raw);
                if (selSeen.length < 12 && selSeen.indexOf(String(raw)) < 0) { selSeen.push(String(raw)); this.log.info('gear selection: ' + JSON.stringify(raw)); }
                if (!sel) return;
                if (sel.stage !== undefined) put('stage', sel.stage);
                else this._leftR();                                  // "N or P": surely out of reverse
                put('gear', sel.gear);
            });
        }
        // a manual's gear as the cluster shows it (group 'clusterGear'): used only while the gearbox sends no gear of its own
        if (groups.includes('clusterGear')) {
            const seen = [];
            const note = (what, raw, x) => {
                const k = what + JSON.stringify(raw);
                if (seen.length < 24 && seen.indexOf(k) < 0) { seen.push(k); this.log.info('cluster gear (' + what + '): ' + JSON.stringify(raw) + ' -> ' + (x ? (x.stage || '') + x.gear : 'none')); }
            };
            add(SHOWN_GEAR[0], SHOWN_GEAR[1], (v) => {
                const x = shownGearOf(v);
                note('display', v && [v.dummy1, v.dummy4], x);
                this.shown = x; this.shownAt = Date.now();
                if (x && x.stage !== 'R') this._clusterLeftR(true, x);
            });
            add(DATA_GEAR[0], DATA_GEAR[1], (v) => {
                const raw = v && v.currentGear;
                if (raw === undefined) return;
                const x = dataGearOf(raw);
                note('data', raw, x);
                this.dataGear = x; this.dataGearAt = Date.now();
                if (x) this._clusterLeftR(false, x);
            });
        }
        if (groups.includes('condition')) add('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', (v) => put('condition', conditionOf(v && v.statusConditionVehicle)));
        // negative torque (engine braking while the rpm falls) counts as 0
        if (groups.includes('torque')) add('de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', (v) => { const tq = sc('torque', v.actualValueTorqueCrankshaft); put('torque', tq === null ? null : Math.max(0, tq)); });
        // extra[iface].$pollMs: re-read that interface's fields that often (signals.js), for fields the car never notifies
        // extra[iface].$instance: the instance to subscribe (the one its app.json "_instances" names), "1" by default
        const pollMs = {}, inst = {};
        Object.keys(extra || {}).forEach((iface) => Object.keys(extra[iface]).forEach((f) => {
            if (f === '$pollMs') pollMs[iface] = extra[iface][f];
            else if (f === '$instance') inst[iface] = extra[iface][f];
            else add(iface, f, extra[iface][f]);
        }));
        // a parked car sends nothing new for minutes (fields are notified on change), so "no data for
        // a while" doesn't mean "no car": once a signal's provider is there, stay on live data
        this.subs = [];
        this.subOf = {}; this.watches = watches; this.polls = {};      // (Artura Cluster) for poll()
        this.t0 = Date.now();
        Object.keys(watches).forEach((iface) => ctx.signals.watch(iface, inst[iface] || '1', watches[iface], this.log, pollMs[iface] ? { pollMs: pollMs[iface] } : undefined)
            .then((s) => { this.subs.push(s); this.subOf[iface] = s; this.log.info('signal ' + iface.split('.').pop() + (s.error ? ' error: ' + s.error : ' subscribed')); }));

        // demo feed (20 Hz) - also keeps the sim warm so switching is seamless. On a busy or
        // slow CPU the timer fires late; replay every missed 50 ms step (up to 3 s) with its own
        // timestamp, so timers, dyno and brake maths see the same data on any machine.
        let simT = Date.now();
        setInterval(() => {
            const now = Date.now();
            if (now - simT > 3000) simT = now - 3000;
            const d = this._wantDemo();
            if (d !== this.demoActive) { this.demoActive = d; this.log.info(d ? 'demo data on' : 'live car data'); this.listeners.forEach((l) => l.reset && l.reset()); }
            while (simT + 50 <= now) {
                simT += 50;
                this.simData = this.sim.sample(simT);
                if (d) this._emit(this.simData, simT);
            }
        }, 50);
    }

    /** A stage the gearbox can't name (manual, out of reverse): a stale R no longer stands. */
    _leftR() { if (!this.boxGear && this.live.stage === 'R') { delete this.live.stage; if (this.live.gear === -1) delete this.live.gear; } }

    /**
     * The cluster shows the car out of reverse (a manual): the gearbox's R no longer stands, for good (it used to be
     * dropped only while a forward gear showed, so neutral went back to R until a head unit restart: a G82 M4 6MT,
     * Dec 15 2026). The display's own position, or a forward gear, ends it at once; DisplayDataServer's neutral only
     * once the reverse is a moment old, in case that field reads neutral in reverse and lags the gearbox's R.
     */
    _clusterLeftR(display, x) {
        if (this.boxGear || this.live.stage !== 'R') return;
        if (display || x.gear > 0 || Date.now() - (this.rAt || 0) > R_SETTLE_MS) this._leftR();
    }

    /** Has the car answered: a value arrived, or a signal's provider is available. */
    carPresent() { return this.lastCar > 0 || this.subs.some((s) => s.available); }

    _wantDemo() {
        const m = this.ctx.settings.get('demo');
        // "On" gives way to the car's own data for good once the car itself drives (over 5 km/h): never a made-up
        // speed while driving, not even at the next red light. Set it again (parked) to bring the demo back.
        if (m !== this.demoMode) { this.demoMode = m; this.drove = false; }
        if (this.live.speed > 5) this.drove = true;
        return (m === 'on' && !this.drove) || (m !== 'off' && m !== 'on' && !this.carPresent() && Date.now() - this.t0 > 5000);
    }

    /**
     * (Artura Cluster) Reads a watched field with its getter every ms, between the car's own messages, while on() says so.
     * One read at a time; an answer overtaken by a message is dropped. Five failures in a row: a minute's rest.
     */
    poll(iface, field, ms, on) {
        const take = (this.watches[iface] || {})[field], st = this.polls[field] = { ok: 0, failed: 0, inRow: 0, rest: 0, seen: 0, busy: false };
        if (!take) return;
        this.watches[iface][field] = (v) => { st.seen++; take(v); };
        setInterval(() => {
            const s = this.subOf[iface];
            if (st.rest > 0) { st.rest -= ms; return; }
            if (st.busy || this.demoActive || !s || !s.available || !s.proxy || typeof s.proxy.getValue !== 'function' || !on()) return;
            st.busy = true;
            const seen = st.seen;
            Promise.resolve().then(() => s.proxy.getValue(field, 300))
                .then((v) => { st.ok++; st.inRow = 0; if (st.seen === seen) take(v); }, () => { st.failed++; if (++st.inRow >= 5) { st.inRow = 0; st.rest = 60000; } })
                .then(() => { st.busy = false; });
        }, ms);
    }
    /** (Artura Cluster) What poll() has done: "250 answers, 0 failed". */
    polled(field) { const p = this.polls[field]; return p ? p.ok + ' answers, ' + p.failed + ' failed' : 'no'; }
    data() {
        const src = this.demoActive ? this.simData : this.live;
        const d = Object.assign({}, src, { demo: this.demoActive });
        // a gearbox that has never sent a gear (a manual): the gear the cluster shows (fields come on change, so the last
        // one stands), else the guess below; an automatic's own gear is never replaced
        // the newer of the two cluster fields (either can lag: both are sent on change only)
        const shown = this.demoActive || this.boxGear ? null
            : this.shown && this.dataGear ? ((this.dataGearAt || 0) > (this.shownAt || 0) ? this.dataGear : this.shown)
            : this.shown || this.dataGear;
        // a manual's gearbox may say R and then nothing it can name once out of reverse (Jason's 6MT, Dec 12 2026:
        // stuck on R until a restart): the cluster ends it (_clusterLeftR)
        if (shown && !(d.gear > 0) && d.stage !== 'P' && d.stage !== 'R') {
            d.gear = shown.gear; d.gearFrom = 'cluster'; d.manual = true;
            if (shown.stage === 'R' || shown.stage === 'N' || d.stage === undefined) d.stage = shown.stage || d.stage;
        }
        if (d.gear === undefined && !this.demoActive) { d.gear = this.guessed; d.gearGuessed = true; }
        // a manual gearbox tells P / R / N / D but never the gear it is in (Dec 6 2026): while moving in drive with no
        // gear from the car, the gear learnt from the rpm / speed ratio stands in (it holds the last one with the clutch in)
        else if (!this.demoActive && !(d.gear > 0) && d.stage !== 'P' && d.stage !== 'R' && d.stage !== 'N' && d.speed > 8 && this.guessed > 0) { d.gear = this.guessed; d.gearGuessed = true; }
        return d;
    }

    /** rpm per km/h in a gear, learnt while driving (GearGuess.ratio), or null. */
    gearRatio(gear) { return this.guess.ratio(gear); }

    /** fn(data, tMs) per sample; fn.reset() (optional) when the source switches live<->demo. */
    onSample(fn, reset) { this.listeners.push({ fn, reset }); }
    /** The demo drive's rev limit (the app's redline). */
    setRedline(rpm) { this.sim.setRedline(rpm); }

    _emit(d, t) {
        const data = Object.assign({}, d, { demo: this.demoActive });
        this.listeners.forEach((l) => { try { l.fn(data, t); } catch (e) { this.log.warn('sample: ' + e); } });
    }
}

Car.SIGNALS = SIGNALS;
Car.GearGuess = GearGuess;
Car.selectionOf = selectionOf;
Car.conditionOf = conditionOf;
module.exports = Car;

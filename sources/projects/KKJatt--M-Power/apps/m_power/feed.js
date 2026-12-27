'use strict';
/**
 * feed.js - the car's readings: asked for only as the open page needs them, converted to US units (units.js turns them into metric ones), and never older than
 * they may be. A reading that is missing or old is null, and the pages show "--".
 *
 *   feed.mode('overview' | 'power' | 'data' | 'check' | 'off')     what is asked for from now on
 *   feed.now()      { speed mph (as the cluster shows it), oil F, fuel gal, range mi, odo mi, hp, torque lb-ft, boost psi, avg mpg, instant mpg,
 *                     gear, slip (the driven wheels spin: how much faster than the front ones, else 0; null: not known), manual, car, demo,
 *                     and on the Data page rpm, coolant, intake, outside F, air psi, load %, volts, gLong, gLat,
 *                     time, tires: front left, front right, rear left, rear right { p psi, t F } }
 *   feed.signals()  every signal as the check page lists it
 */
const { Gear, RAW, SOURCES } = require('./gear');
const { Boost } = require('./boost');
const { identify, named, nameOf, Dials } = require('./cars');
const { units, KIND } = require('./units');
const { DemoDrive } = require('./demo');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { watchCondition } = require('./kit/condition');
const { steady } = require('./kit/steady');

const I = {
    V2: 'de.bmw.infotainment.vehicle.Vehicle2', CDS: 'de.bmw.infotainment.vehicle.CDS', FES: 'de.bmw.infotainment.drivingexcitement.FES',
    KOMBI: 'de.bmw.infotainment.KombiIF', INFO: 'de.bmw.infrastructure.VehicleInformation', PT: 'de.bmw.powertrain.Powertrain',
    CDS2: 'de.bmw.infotainment.vehicle.CDS2', ENV: 'de.bmw.infrastructure.EnvironmentalInformation', TPMS: 'de.bmw.infotainment.vehicle.TPMS', VEH: 'de.bmw.infotainment.vehicle.Vehicle',
    STAB: 'de.bmw.chassis.VehicleStabilizationManagement', RESET: 'de.bmw.infotainment.resetlogic.ResetLogic',
    DDS: 'de.bmw.infotainment.displaydataserver.DisplayDataServer', DDS2: 'de.bmw.infotainment.displaydata.DisplayDataServer2',
};
const QUICK = 50, FAST = 100, SLOW = 1000, RARE = 10000;
const KM = 0.621371, GAL = 0.264172, LBFT = 0.737562;
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

const F = (c) => c * 1.8 + 32, PSI_BAR = 14.50377;
/**
 * The units the car itself is set to: it sends tire pressures and tire temperatures in them. Until it has said which,
 * there are none: what a number stands for is never worked out from its size.
 */
const carUnits = { press: null, temp: null };
const PRESS = { 1: 'BAR', 2: 'KPA', 3: 'PSI', BAR: 'BAR', KPA: 'KPA', PSI: 'PSI' }, TEMP = { 1: 'C', 2: 'F', C: 'C', F: 'F' };
const tireP = (r) => {
    if (r >= 65532 || r <= 0 || !carUnits.press) return null;
    const v = r * 0.1, u = carUnits.press, psi = u === 'PSI' ? v : u === 'KPA' ? v * PSI_BAR / 100 : v * PSI_BAR;
    return psi >= 5 && psi <= 90 ? psi : null;
};
const tireT = (r) => { if (r >= 65532 || r < 0 || !carUnits.temp) return null; const v = r - 40, f = carUnits.temp === 'F' ? v : F(v); return f >= -40 && f <= 300 ? f : null; };
const G0 = 9.80665, accel = (r) => { const g = r >= 65535 || r < 0 ? null : (r * 0.002 - 65) / G0; return g === null || Math.abs(g) > 3 ? null : g; };      // (no car does 3 g)
// the car's trip average comes in the unit it is set to -> mpg
const MPG = { VERBRAUCH_IN_L_S_100KM: (x) => 235.2146 / x, VERBRAUCH_IN_MPG_UK: (x) => x * 0.832674, VERBRAUCH_IN_MPG_US: (x) => x, VERBRAUCH_IN_KM_S_L: (x) => x * 2.352146 };
[0, 'VERBRAUCH_IN_L_S_100KM', 'VERBRAUCH_IN_MPG_UK', 'VERBRAUCH_IN_MPG_US', 'VERBRAUCH_IN_KM_S_L'].forEach((k, i) => { if (i) MPG[i] = MPG[k]; });
const average = (r, v) => { const f = MPG[v.statusUnitOfMeasurementConsumptionBC]; return !f || r >= 65535 || r <= 0 ? null : f(r * 0.1); };

/**
 * The speed in the display data of the cluster and the head-up display, km/h -> mph. A cluster shows a little more than the real
 * speed, so this is the one that agrees with it.
 */
const clusterSpeed = (r, v) => { const s = v.speed, k = num(s && typeof s === 'object' ? s.kmH : null); return k === null || k < 0 || k > 450 ? null : k * KM; };

/** key: interface, field, member read from it, conversion of its raw number, how often it is asked for, how old it may get */
const NUMBERS = {
    speed: { i: I.V2, f: 'statusCarSpeed2', m: 'speedVehicleCentreOfGravity', k: (r) => (r >= 65535 || r < 0 ? null : r / 64 * KM), ms: FAST, old: 1500, name: 'Speed', u: 'mph', d: 1 },
    shown: { i: I.DDS, f: 'functionalLibraryData', m: 'speed', whole: true, k: clusterSpeed, ms: FAST, old: 1500, name: 'Speed, as the cluster shows it', u: 'mph', d: 1 },
    rpm: { i: I.CDS, f: 'statusEngineSpeed2', m: 'actualValueRPMEngineCrankshaft', k: (r) => (r >= 65535 || r < 0 ? null : r * 0.25), ms: FAST, old: 1500, name: 'Engine speed', u: 'rpm', d: 0 },
    torque: { i: I.FES, f: 'statusActualValueTorque2', m: 'actualValueTorqueCrankshaft', k: (r) => (r >= 4095 || r < 0 ? null : Math.max(0, r * 0.5 - 1023.5) * LBFT), ms: FAST, old: 1500, name: 'Torque', u: 'lb-ft', d: 0 },
    oil: { i: I.CDS, f: 'statusEngineTemperature', m: 'temperatureEngineOilDrive', k: (r) => (r >= 255 || r < 0 ? null : (r - 48) * 1.8 + 32), ms: SLOW, old: 6000, name: 'Engine oil', u: '\u00b0F', d: 0 },
    fuel: { i: I.KOMBI, f: 'statusRangeTankStatus', m: 'fluidLevelFuelTank', k: (r) => (r >= 255 || r < 0 ? null : r * GAL), ms: RARE, old: 35000, name: 'Fuel', u: 'gal', d: 1 },
    range: { i: I.KOMBI, f: 'statusRangeTankStatus', m: 'range', k: (r) => (r >= 4095 || r < 0 ? null : r * KM), ms: RARE, old: 35000, name: 'Range', u: 'mi', d: 0 },
    odo: { i: I.KOMBI, f: 'statusRangeTankStatus', m: 'mileageKilometre', k: (r) => (r >= 16777215 || r < 0 ? null : r * KM), ms: RARE, old: 35000, name: 'Odometer', u: 'mi', d: 0 },
    // the sport display's boost: no source confirms its scale, so it has no value, only its raw number on the check page
    sport: { i: I.FES, f: 'statusSwitchDriveDynamicSport2', m: 'displayBoostPressure', k: () => null, ms: FAST, old: 1500, name: 'Sport display boost', u: '', d: 0, raw: true },
    // the Data page
    coolant: { i: I.CDS, f: 'statusEngineTemperature', m: 'temperatureEngineDrive', k: (r) => (r >= 255 || r < 0 ? null : F(r - 48)), ms: SLOW, old: 6000, name: 'Coolant', u: '\u00b0F', d: 0 },
    outside: { i: I.ENV, f: 'ExteriorTemperature', m: 'temperatureExterior', k: (r) => (r >= 255 || r < 0 ? null : F(r * 0.5 - 40)), ms: RARE, old: 35000, name: 'Outside temperature', u: '\u00b0F', d: 0 },
    gLong: { i: I.CDS2, f: 'statusLongitudinalAccelerationMassCenter', m: 'longitudinalAccelerationCentreOfGravity', k: accel, ms: FAST, old: 1500, name: 'G forward', u: 'g', d: 2 },
    gLat: { i: I.CDS2, f: 'statusLateralAccelerationMassCenter', m: 'lateralAccelerationCentreOfGravity', k: accel, ms: FAST, old: 1500, name: 'G sideways', u: 'g', d: 2 },
    avg: { i: I.KOMBI, f: 'statusBordcomputerAverage', m: 'consumptionAverage1BC1', k: average, ms: RARE, old: 35000, name: 'Average fuel use', u: 'mpg', d: 1 },
    time: { i: I.KOMBI, f: 'statusBordcomputerTravelData', m: 'rideDurationMinutes', k: (r, v) => (num(v.rideDurationHours) === null || v.rideDurationHours >= 65535 || r >= 60 || r < 0 ? null : v.rideDurationHours * 60 + r), ms: RARE, old: 35000, name: 'Driving time', u: 'min', d: 0 },
};
const TIRES = [['FL', 'front left'], ['FR', 'front right'], ['RL', 'rear left'], ['RR', 'rear right']];
TIRES.forEach(([c, where]) => { NUMBERS['p' + c] = { i: I.TPMS, f: 'statusTyrePressure', m: 'actualValuePressureTyre' + c + 'H', late: true, k: tireP, ms: RARE, old: 35000, name: 'Tire, ' + where, u: 'psi tire', d: 0 }; });
TIRES.forEach(([c, where]) => { NUMBERS['t' + c] = { i: I.TPMS, f: 'statusTyreTemperature', m: 'actualValueTemperatureTyre' + c + 'H', late: true, k: tireT, ms: RARE, old: 35000, name: 'Tire temp., ' + where, u: '\u00b0F', d: 0 }; });
const TIRE_KEYS = [].concat(TIRES.map((t) => 'p' + t[0]), TIRES.map((t) => 't' + t[0]));
// raw on the Check page only, but for the wheels: how much faster a driven wheel turns than the front one beside it needs no scale
const WHEELS = ['actualValueRPMWheelFLH', 'actualValueRPMwheelFRH', 'actualValueRPMWheelRLH', 'actualValueRPMWheelRRH'];
const RAWS = {
    wheels: { i: I.PT, f: 'ActualValueRPMWheel', name: 'Wheel speeds', text: (v) => WHEELS.map((m) => String(v[m])).join(' ') },
    stab: { i: I.STAB, f: 'StabilizationManagement', name: 'ABS / traction / DSC', text: (v) => ['qualifierFunctionABS', 'qualifierFunctionASC', 'qualifierFunctionFDR'].map((m) => String(v[m])).join(' / ') },
    using: { i: I.RESET, f: 'currentConsumption', name: 'Fuel use now, car\'s own', text: (v) => (v && typeof v === 'object' ? JSON.stringify(v).replace(/["{}]/g, '') : String(v)).slice(0, 60) },
};
const RAW_KEYS = Object.keys(RAWS);
// spinning: from this much on, until under that; at least this long on screen; only under power (lb-ft) and rolling (mph)
const SLIP = { on: 0.08, off: 0.04, hold: 700, torque: 30, speed: 2, old: 500 };
const OWN_UNITS = { i: I.VEH, f: 'statusNewCurrentUnitsStatusExt' };
const PAGE = {
    overview: ['speed', 'shown', 'rpm', 'oil', 'range', 'avg'], power: ['rpm', 'torque', 'speed'],
    data: ['speed', 'shown', 'rpm', 'torque', 'oil', 'coolant', 'outside', 'gLong', 'gLat', 'fuel', 'range', 'odo', 'avg', 'time'].concat(TIRE_KEYS),
};
// asked for more or less often than usual on a page
const PACE = { overview: { speed: QUICK, shown: QUICK, rpm: SLOW }, power: { speed: FAST } };
const GEARS = {
    box: { i: I.INFO, f: 'statusGearboxDrive' }, select: { i: I.INFO, f: 'DataPowerTrain2' }, data: { i: I.DDS, f: 'functionalLibraryData' },
    cluster: { i: I.PT, f: 'dataDisplayGearboxSecure' }, data2: { i: I.DDS2, f: 'functionalLibraryData' },
};
const NO_PEAKS = () => ({ hp: null, torque: null, boost: null }), NO_G = () => ({ up: 0, down: 0, left: 0, right: 0, all: 0 });
const GEAR_OLD = 1500, PAIR_MS = 250, NO_GEAR_MS = 1000, RUN_MS = 3000, RUN_RPM = 400;

class Feed {
    /** ctx: the kit's (settings, signals, log, onPanic); getVin: () => Promise of the VIN, inside the car only */
    constructor(ctx, getVin) {
        this.ctx = ctx; this.log = ctx.log; this.settings = ctx.settings;
        this.val = {}; this.raw = {}; this.subs = {}; this.state = 'off';
        this.gear = new Gear();
        this.answered = {};             // fields whose getter has answered
        this.gearT = steady(); this.runT = -RUN_MS; this.slip = { v: null, t: 0, hits: 0, on: false, since: 0 };
        this.found = null; this.getVin = getVin; this.vinTries = 0; this.vinState = 'not asked yet';
        this.peak = NO_PEAKS();
        this.demo = new DemoDrive();
        this.demoPeak = NO_PEAKS();
        this.g = NO_G(); this.demoG = NO_G();        // the highest g each way: up = pulling away, down = braking
        this.stopped = false;
        carUnits.press = carUnits.temp = null;
        this._watch();
        this.link = new ReadOnlyDiag(ctx.signals, ctx.log, { gapMs: 1, busyMs: 60, silentAfter: 1e9 });
        this.linked = null;
        this.boost = new Boost(this.link, ctx.log, (psi) => this._peak('boost', psi));
        if (ctx.onPanic) ctx.onPanic((on) => { this.stopped = !!on; this._apply(); });
        this._drives();
        this._who();
        this._car();
        ctx.settings.onChange((k) => { if (k === 'model' || k === 'gearbox') this._car(); if (k === 'demo') { this.demo.restart(); this._apply(); } });
    }

    /* ---------------- which car ---------------- */
    _who() {
        if (!this.getVin || this.found || this.vinTries >= 12) return;
        this.vinTries++;
        let done = false;
        const again = (why) => { if (done || this.found) return; done = true; this.vinState = why; const t = setTimeout(() => this._who(), Math.min(60000, 5000 * this.vinTries)); if (t.unref) t.unref(); };
        const guard = setTimeout(() => again('no answer'), 8000);
        if (guard.unref) guard.unref();
        Promise.resolve().then(() => this.getVin()).then((vin) => {
            clearTimeout(guard);
            if (this.found) return;             // (one that came late still counts)
            const s = typeof vin === 'string' ? vin : vin && typeof vin.vin === 'string' ? vin.vin : '';
            if (!s) { again('no answer'); return; }
            done = true;
            this.found = identify(s);
            this.vinState = this.found ? 'model found' : 'not in the table';
            this.log.info('car: ' + (this.found ? nameOf(this.found) : 'model not in the table'));      // (never the VIN itself)
            this._car();
        }).catch(() => { clearTimeout(guard); again('not available'); });
    }
    _car() {
        const pick = this.settings.get('model'), box = this.settings.get('gearbox');
        const forced = box === 'M' || box === 'A' ? box : '';
        this.car = pick && pick !== 'auto' ? named(pick, forced) : this.found;
        this.carFrom = pick && pick !== 'auto' ? 'picked in Settings' : this.found ? 'detected' : this.vinState;
        this.forced = forced;
        this.dialKey = null;
    }
    /** 'M', 'A' or ''. (A G80 M3 picked in Settings is a manual until the car itself says it is an automatic.) */
    gearbox() { return this._box()[0]; }
    gearboxFrom() { return this._box()[1]; }
    _box() {
        const own = (this.car && this.car.gearbox) || (this.found && this.found.gearbox), seen = this.gear.seen();
        return this.forced ? [this.forced, 'picked in Settings'] : own ? [own, 'from the model'] : seen ? [seen, 'from the gear signals'] : this.car && this.car.chassis === 'G80' ? ['M', 'until the car tells'] : ['', 'not known yet'];
    }
    dials() {
        const b = this.gearbox(), key = (this.car ? this.car.chassis + this.car.title + this.car.hp : '') + b, own = { hpmax: this.settings.get('hpmax'), tqmax: this.settings.get('tqmax') }, k2 = key + '|' + own.hpmax + '|' + own.tqmax;
        if (this.dialKey !== k2) { this.dialKey = k2; this.dial = new Dials(this.car, b, own); }
        return this.dial;
    }

    /* ---------------- the signals ---------------- */
    _watch() {
        const by = {}, add = (i, f) => { (by[i] = by[i] || {})[f] = null; };
        Object.keys(NUMBERS).forEach((k) => add(NUMBERS[k].i, NUMBERS[k].f));
        SOURCES.forEach((k) => add(GEARS[k].i, GEARS[k].f));
        add(OWN_UNITS.i, OWN_UNITS.f);
        RAW_KEYS.forEach((k) => add(RAWS[k].i, RAWS[k].f));
        Object.keys(by).forEach((i) => {
            Object.keys(by[i]).forEach((f) => { by[i][f] = (v, asked) => this._came(i, f, v, asked); });
            Promise.resolve().then(() => this.ctx.signals.watch(i, '1', by[i], this.log)).then((s) => { this.subs[i] = s; this._apply(); }, (e) => this.log.warn('signals ' + i + ': ' + e));
        });
    }
    _count(key, now) {
        const r = this.raw[key] || (this.raw[key] = { t: 0, v: null, at: [], n: 0 });
        r.t = now; r.n++;
        r.at.push(now); if (r.at.length > 120) r.at.shift();
        return r;
    }
    _came(i, f, v, asked) {
        const now = steady();
        if (asked) this.answered[i + f] = true;
        RAW_KEYS.forEach((k) => {
            const s = RAWS[k];
            if (s.i !== i || s.f !== f || !v) return;
            if (this.state === 'check') this._count(k, now).v = s.text(v);
            if (k === 'wheels') this._wheels(v, now);
        });
        if (i === OWN_UNITS.i && v) {
            const p = PRESS[v.unitOfMeasurementAirPressure] || null, c = TEMP[v.unitOfMeasurementTemperature] || null;
            // changed in the car's own menu: what came in the old unit is not read in the new one, "--" until the car sends it again
            const drop = (pre) => TIRES.forEach((w) => { delete this.val[pre + w[0]]; });
            if (carUnits.press && p !== carUnits.press) drop('p');
            if (carUnits.temp && c !== carUnits.temp) drop('t');
            carUnits.press = p; carUnits.temp = c;
            return;
        }
        Object.keys(NUMBERS).forEach((k) => {
            const s = NUMBERS[k];
            if (s.i !== i || s.f !== f) return;
            // (this struct comes in parts: one without the member says nothing about it)
            if (s.whole && (!v || v[s.m] === undefined)) return;
            const x = s.whole ? s.k(null, v) : v ? num(typeof v[s.m] === 'string' && v[s.m].trim() ? Number(v[s.m]) : v[s.m]) : null;
            this._count(k, now).v = !v ? null : s.whole ? JSON.stringify(v[s.m]).replace(/["{}]/g, '').slice(0, 60) : v[s.m];
            this.val[k] = { v: x === null ? null : s.whole ? x : s.k(x, v), t: now, x };
            if (k === 'rpm' && this.val.rpm.v >= RUN_RPM) this.runT = now;
            if (k === 'gLong' || k === 'gLat') this._gPeak(this.g, this._get('gLong', now), this._get('gLat', now));
            if (k === 'torque' || k === 'rpm') this._power(now);
            if (k === 'torque') this._peak('torque', this.val.torque.v);
        });
        SOURCES.forEach((k) => {
            if (GEARS[k].i !== i || GEARS[k].f !== f) return;
            // (the display data comes in parts: one without a gear leaves the last one as it was)
            if (k === 'data' && v && v.currentGear === undefined) return;
            const c = this._count(k, now);
            c.v = v ? RAW[k](v) : null; c.whole = v;
            if (v) this.gear.note(k, v);
        });
    }
    /**
     * The driven rear wheels against the front one on the same side (in a bend the rear one runs a little slower, never faster).
     * Two readings in a row, under power and rolling: a locked front wheel while braking is no wheelspin.
     */
    _wheels(v, now) {
        const w = WHEELS.map((m) => num(v[m])), s = this.slip, tq = this._get('torque', now), mph = this._get('speed', now);
        s.t = now;
        if (w.some((x) => x === null || x < 0 || x >= 65534) || w[0] <= 0 || w[1] <= 0) { s.v = null; return; }
        const x = Math.max(w[2] / w[0], w[3] / w[1]) - 1, may = tq !== null && tq >= SLIP.torque && mph !== null && mph >= SLIP.speed;
        s.v = x;
        s.hits = may && x >= SLIP.on ? s.hits + 1 : 0;
        if (s.hits >= 2) { if (!s.on) s.since = now; s.on = true; s.last = now; s.most = x; }
        else if (s.on && (!may || x < SLIP.off) && now - s.since >= SLIP.hold) s.on = false;
    }
    /** How much faster the driven wheels turn while they spin, 0 while they grip, null: the car does not say. */
    slipping(t) {
        const s = this.slip;
        if (!s.t || t - s.t > SLIP.old || s.v === null) return s.on && t - s.last < SLIP.hold ? s.most : null;
        return s.on ? Math.max(s.v, SLIP.off) : 0;
    }
    _gPeak(p, long, lat) {
        if (long === null || lat === null || Math.abs(long) > 3 || Math.abs(lat) > 3) return;
        p.seen = true; p.up = Math.max(p.up, long); p.down = Math.max(p.down, -long); p.left = Math.max(p.left, lat); p.right = Math.max(p.right, -lat); p.all = Math.max(p.all, Math.sqrt(long * long + lat * lat));
    }
    /** Horsepower, from a torque and an engine speed read within 250 ms of each other. */
    _power(now) {
        const t = this.val.torque, r = this.val.rpm;
        if (!t || !r || t.v === null || r.v === null || Math.abs(t.t - r.t) > PAIR_MS) return;
        this.val.hp = { v: t.v * r.v / 5252, t: Math.min(t.t, r.t) };
        this._peak('hp', this.val.hp.v);
        void now;
    }
    _peak(k, v) { if (v !== null && v > 0 && (this.peak[k] === null || v > this.peak[k])) this.peak[k] = v; }

    /** The car's horsepower while it is current, else null */
    power(t) { return this.val.hp && t - this.val.hp.t <= NUMBERS.rpm.old ? this.val.hp.v : null; }

    /** A reading while it is current. One the car only sends when it changes stays as long as its sender is there. */
    _get(k, now) {
        const x = this.val[k], s = NUMBERS[k];
        if (!x || x.x === null || (x.v === null && !s.late)) return null;
        if (!(now - x.t <= s.old || this._sentOnly(s))) return null;
        return s.late ? s.k(x.x) : x.v;
    }
    /** Only sent, when it changes: a field without a getter, or with one that never once answered though it was asked again and again. */
    _sentOnly(s) {
        const w = this.subs[s.i];
        return !!(w && w.available && w.can && (!w.can(s.f) || (!this.answered[s.i + s.f] && w.fails && w.fails[s.f] >= 3)));
    }
    _gearValue(k, now) {
        if (k === 'engine') { const b = this.boost, g = b.now('gear', now), i = b.now('inner', now); return g === null && i === null ? null : { gear: g, inner: i }; }
        const x = this.raw[k], s = GEARS[k];
        if (!x || !x.whole) return null;
        return now - x.t <= GEAR_OLD || this._sentOnly(s) ? x.whole : null;
    }

    /* ---------------- what is asked for ---------------- */
    mode(m) { if (m !== this.state) { this.state = m; this._apply(); } }
    _apply() {
        const demo = !!this.settings.get('demo'), m = this.stopped ? 'off' : this.state, check = m === 'check';
        const want = !this.stopped && (m === 'check' || (!demo && PAGE[m]));
        const keys = !want ? [] : check ? Object.keys(NUMBERS) : PAGE[m].slice();
        const box = this.gearbox();
        const gears = !want ? [] : check ? SOURCES : box === 'A' ? ['box', 'select'] : box === 'M' ? ['select', 'data', 'cluster'] : ['box', 'select', 'data', 'cluster'];
        const by = {};
        Object.keys(this.subs).forEach((i) => { by[i] = {}; });
        const add = (s, ms) => { if (by[s.i]) by[s.i][s.f] = Math.min(ms, by[s.i][s.f] || ms); };
        keys.forEach((k) => add(NUMBERS[k], (PACE[m] && PACE[m][k]) || NUMBERS[k].ms));
        gears.forEach((k) => add(GEARS[k], FAST));
        // (its units: only with what comes in them)
        if (want && (check || m === 'data')) add(OWN_UNITS, RARE);
        if (want && check) RAW_KEYS.forEach((k) => add(RAWS[k], SLOW));
        Object.keys(by).forEach((i) => { const s = this.subs[i]; if (s && s.poll) s.poll(by[i]); });
        // (a car that does not tell its state by itself: asked now and then, only while a page is shown)
        if (this.cond && this.cond.poll) this.cond.poll(want ? { VehicleCondition: RARE, vehicleConditionNoCrc: RARE } : {});
        this.asked = box;
        this.boost.more(want && (check || m === 'data'));
        this._engine(steady());
    }
    /**
     * What is asked of the engine computer now: boost on Power and Data; how fast fuel is used on Overview; a manual's gear on any page,
     * once the car's signals have told none for a second. The last two only while the engine runs, so nothing is asked of a parked car.
     */
    _engine(t) {
        const m = this.stopped ? 'off' : this.state, demo = !!this.settings.get('demo'), check = m === 'check', runs = t - this.runT < RUN_MS;
        const page = check || (!demo && !!PAGE[m]), asks = page && runs && !demo && this.gearbox() !== 'A' && t - this.gearT > NO_GEAR_MS;
        const o = { pressure: page && m !== 'overview', gear: check || asks, inner: check, fuel: check || (page && m === 'overview' && runs) }, key = JSON.stringify(o);
        if (key === this.asksEngine) return;
        this.asksEngine = key;
        this.boost.needs(o);
        if (!o.pressure && !o.gear && !o.fuel) { this.boost.stop(); return; }
        if (!this.linked) this.linked = this.link.init().catch((e) => this.log.warn('engine computer: ' + e));
        this.linked.then(() => { const n = this.boost.need; if (n.pressure || n.gear || n.fuel) this.boost.start(); });
    }
    /** The gear the pages show: { text, from }. */
    _gear(t, box) {
        const g = this.gear.now((k) => this._gearValue(k, t), box);
        if (g.text !== null && g.from !== 'engine') this.gearT = t;
        return g;
    }
    /** The speed the cluster shows, where the car sends it and it goes with the measured one; else the measured one. */
    _speed(t) {
        const a = this._get('speed', t), b = this._get('shown', t);
        return b !== null && (a === null || Math.abs(b - a) <= 3 + a * 0.08) ? b : a;
    }
    /** Miles a gallon right now, from the fuel the engine computer says it uses; 0 standing still, 99.9 at most (coasting). */
    _instant(t) {
        const flow = this.boost.now('fuel', t), mph = this._speed(t);
        if (flow === null || mph === null) return null;
        return mph < 2 ? 0 : flow * GAL < mph / 99.9 ? 99.9 : mph / (flow * GAL);
    }

    /* ---------------- a new drive ---------------- */
    _drives() {
        let ended = false;
        watchCondition(this.ctx.signals, this.log, (n) => {
            if (n <= 5) ended = true;
            else if (n >= 8 && n <= 10 && ended) { ended = false; this.peak = NO_PEAKS(); this.g = NO_G(); }
        }).then((s) => { this.cond = s; this._apply(); });
    }
    peaks() { return this.settings.get('demo') ? this.demoPeak : this.peak; }
    resetPeak(k) { if (k !== 'g') { this.peaks()[k] = null; return; } if (this.settings.get('demo')) this.demoG = NO_G(); else this.g = NO_G(); }

    /* ---------------- what the pages show ---------------- */
    now() {
        const t = steady(), demo = !!this.settings.get('demo'), box = this.gearbox();
        if (this.asked !== undefined && this.asked !== box) this._apply();
        const base = { demo, name: nameOf(this.car), box, dials: this.dials() };
        if (demo) {
            const d = this.demo.at(t, base.dials, box);
            ['hp', 'torque', 'boost'].forEach((k) => { if (d[k] !== null && d[k] > 0 && !(this.demoPeak[k] >= d[k])) this.demoPeak[k] = d[k]; });
            this._gPeak(this.demoG, d.gLong, d.gLat);
            return Object.assign(base, d, { gMost: this.demoG });
        }
        const g = this._gear(t, box);
        this._engine(t);
        return Object.assign(base, {
            speed: this._speed(t), instant: this._instant(t), slip: this.state === 'power' ? this.slipping(t) : null, oil: this._get('oil', t), fuel: this._get('fuel', t), range: this._get('range', t), odo: this._get('odo', t), avg: this._get('avg', t),
            torque: this._get('torque', t), hp: this.power(t), boost: this.boost.value(t),
            gear: g.text, gearFrom: g.from,
        }, this.state === 'data' ? this._rest(t) : null);
    }

    /** What only the Data page shows. */
    _rest(t) {
        const o = { gMost: this.g, gLong: this._get('gLong', t), gLat: this._get('gLat', t), air: this.boost.outside(t), intake: this.boost.extra('intake', t), load: this.boost.extra('load', t), volts: this.boost.extra('volts', t) };
        ['rpm', 'coolant', 'outside', 'time'].forEach((k) => { o[k] = this._get(k, t); });
        o.tires = TIRES.map((c) => ({ p: this._get('p' + c[0], t), t: this._get('t' + c[0], t) }));
        return o;
    }

    /** For the check page: [{ key, name, answers, raw, value, age ms or null, rate }] */
    signals() {
        const t = steady(), U = units(this.settings.get('units') === 'metric');
        const rate = (r) => { const a = r.at.filter((x) => t - x < 3000); return a.length / 3; };
        const has = (i) => { const s = this.subs[i]; return !s ? 'waiting' : s.error ? 'not there' : s.available ? 'yes' : 'no'; };
        return Object.keys(NUMBERS).concat(RAW_KEYS).map((k) => {
            if (RAWS[k]) { const s = RAWS[k], r = this.raw[k]; return { key: k, name: s.name, answers: r && r.n ? 'yes' : has(s.i) === 'yes' ? 'no value yet' : has(s.i), raw: r && r.n ? r.v : '--', value: k !== 'wheels' ? 'scale not known' : this.slip.v === null || t - this.slip.t > 2000 ? '--' : 'rear ' + (this.slip.v >= 0 ? '+' : '') + Math.round(this.slip.v * 100) + ' %', age: r && r.n ? t - r.t : null, rate: r ? rate(r) : 0 }; }
            const s = NUMBERS[k], r = this.raw[k], v = this._get(k, t);
            return { key: k, name: s.name, answers: r && r.n ? 'yes' : has(s.i) === 'yes' ? 'no value yet' : has(s.i), raw: r && r.v !== null && r.v !== undefined ? String(r.v) : '--', value: s.raw ? 'scale not known' : v === null ? '--' : (KIND[k] || /^[pt][FR][LR]$/.test(k) ? U.text(s.u, v, U.metric ? undefined : s.d) : v.toFixed(s.d)) + ' ' + U.name(s.u), age: r && r.n ? t - r.t : null, rate: r ? rate(r) : 0 };
        });
    }
    gears() {
        const t = steady(), { READ, NAMES } = require('./gear');
        const used = this.gear.now((k) => this._gearValue(k, t), this.gearbox());
        return {
            used,
            list: SOURCES.slice(0, 4).concat('engine', SOURCES.slice(4)).map((k) => {
                if (k === 'engine') {
                    const x = this._gearValue(k, t), b = this.boost, j = b.job('gear'), q = j.raw ? j : b.job('inner');
                    return { key: k, name: NAMES[k], raw: x ? RAW[k](x) : '--', means: x ? READ[k](x).text || '--' : '--', age: q.raw ? t - q.t : null, used: used.from === k, rate: x ? 1000 / 220 : 0, answers: x ? 'yes' : j.refused ? 'refused' : b.on ? 'no answer yet' : 'off' };
                }
                const r = this.raw[k], live = this._gearValue(k, t), s = this.subs[GEARS[k].i];
                return { key: k, name: NAMES[k], raw: live && r ? r.v : '--', means: live ? READ[k](live).text || '?' : '--', age: r && r.n ? t - r.t : null, used: used.from === k,
                    rate: r ? r.at.filter((x) => t - x < 3000).length / 3 : 0, answers: r && r.n ? 'yes' : !s ? 'waiting' : s.error ? 'not there' : s.available ? 'no value yet' : 'no' };
            }),
        };
    }
}

module.exports = { Feed, NUMBERS, GEARS, RAWS, SLIP };

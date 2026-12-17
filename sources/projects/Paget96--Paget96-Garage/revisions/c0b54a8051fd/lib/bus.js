'use strict';
/*
 * bus.js - Paget96 Garage: the values the car pushes to the head unit by itself (SOME/IP notifications), read with no
 * request to any control unit. They arrive as fast as the car sends them and cost almost nothing, so every Garage app
 * takes a value from here first and asks a control unit only for what the car does not push (F109).
 *
 *   const bus = Bus.start(ctx, log, ['pedal', 'boost', 'gLat']);   // subscribes only the interfaces those need
 *   bus.get('pedal')      -> the value in its unit, or null (not sent, a "no value" code, or older than FRESH_MS)
 *   bus.age('pedal')      -> ms since the car last sent it, or null
 *   bus.onChange(fn)      -> fn(id, value) on every new value, for gauges that redraw at once instead of polling
 *
 * Each signal: iface, field, member, a decoder from the raw number (null = no value), and optionally more field names
 * the same value can come under (F301: the steering wheel is also sent as actualSteeringAngleDriverNoCRC, same member).
 * Every name is listened to; the first one that gives a usable value is kept for the run and the others are left
 * alone, so two sources never mix in one series. Boost and tyre pressures come in
 * the car's own pressure unit (Vehicle.statusNewCurrentUnitsStatusExt), turned into bar here.
 *
 *   Bus.tyreBar(raw), Bus.tyreTemp(raw)   a tyre's pressure in bar and temperature in °C from the raw TPMS numbers, null =
 *                                         none. The pressure's unit is kept as believed (see tyreBar), so one nearly flat
 *                                         tyre does not switch it. The temperature follows the car's own temperature unit,
 *                                         which need not go with the pressure's (psi with °C in the UK, °F in the US).
 *                                         Known once 'boost' is started or Bus.units(ctx, log) watches it; until then a
 *                                         car whose pressures are bar or kPa is taken for °C, and one in psi gets no
 *                                         temperature at all: never a guessed °F (F223).
 *   Bus.units(ctx, log)                    watch only the car's units, for an app that starts no 'boost'.
 */
const FRESH_MS = 2000;
const G0 = 9.80665;
const IF = {
    cds: 'de.bmw.infotainment.vehicle.CDS', cds2: 'de.bmw.infotainment.vehicle.CDS2',
    fes: 'de.bmw.infotainment.drivingexcitement.FES', pedal: 'de.bmw.powertrain.AcceleratorPedal',
    steer: 'de.bmw.chassis.SteeringAngle', env: 'de.bmw.infrastructure.EnvironmentalInformation',
    vehicle: 'de.bmw.infotainment.vehicle.Vehicle',
};
const PRESS = { 1: 'BAR', 2: 'KPA', 3: 'PSI', BAR: 'BAR', KPA: 'KPA', PSI: 'PSI' };
const TEMP = { 1: 'C', 2: 'F', C: 'C', F: 'F', CELSIUS: 'C', FAHRENHEIT: 'F' };
/*
 * The tyre pressure unit (I366, T610). bar, psi and kPa numbers of a tyre in use do not overlap, so a reading's size names
 * its unit, but a nearly flat tyre does not follow that: 5 psi looks like 5 bar and 50 kPa like 50 psi. So the unit once
 * believed (the car's own word, else the first sizes seen) holds: a bigger unit's size is believed at once, a smaller
 * unit's only after three tyres in a row say so; until then the reading is read in the believed unit, which shows a flat
 * as a flat. Asked for the car's units (Bus.start with 'boost'), the first guess is not kept for up to 8 s while the car
 * may still name them.
 */
const FAMILY = ['BAR', 'PSI', 'KPA'];   // smaller numbers first
const TO_BAR = { BAR: 1, PSI: 1 / 14.5038, KPA: 0.01 };
const SMALLER_NEEDS = 3, UNITS_WAIT_MS = 8000;
const unit = { press: null, temp: null, psiSeen: false, fam: null, smaller: 0, askedAt: 0 };
function setUnits(v) {
    unit.press = PRESS[v && v.unitOfMeasurementAirPressure] || null;
    unit.temp = TEMP[v && v.unitOfMeasurementTemperature] || null;
    unit.fam = unit.press; unit.smaller = 0;
    if (unit.fam) unit.psiSeen = unit.fam === 'PSI';
}
const num = (x) => (typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : x);
const within = (v, lo, hi) => (v >= lo && v <= hi ? v : null);

/** The unit a tyre's size points at (x already in the car's unit), or null when it fits none. */
function sizeFamily(x) {
    if (x >= 0.5 && x <= 6) return 'BAR';
    if (x >= 7 && x < 60) return 'PSI';
    return x >= 60 && x <= 600 ? 'KPA' : null;
}
/** 0.1 a step in the car's unit, 65532 and up none; the unit as the note above says. */
function tyreBar(raw) {
    if (typeof raw !== 'number' || raw >= 65532) return null;
    const x = raw * 0.1, size = sizeFamily(x);
    let fam = unit.fam;
    if (!fam) {
        if (!size) return null;
        if (unit.askedAt && Date.now() - unit.askedAt < UNITS_WAIT_MS) return x * TO_BAR[size];   // the car may still name it
        fam = size;
    } else if (size && size !== fam) {
        if (FAMILY.indexOf(size) > FAMILY.indexOf(fam)) { fam = size; unit.smaller = 0; }
        else if (++unit.smaller >= SMALLER_NEEDS) { fam = size; unit.smaller = 0; }
    } else if (size === fam) unit.smaller = 0;
    unit.fam = fam; unit.psiSeen = fam === 'PSI';
    const bar = x * TO_BAR[fam];
    return bar > 0 && bar <= 6.5 ? bar : null;
}
/** Raw - 40 in the car's unit, 65535 none. */
function tyreTemp(raw) {
    if (typeof raw !== 'number' || raw >= 65535) return null;
    if (!unit.temp && unit.psiSeen) return null;   // psi goes with °C and with °F: no guess (F223)
    const x = raw - 40, c = unit.temp === 'F' ? (x - 32) * 5 / 9 : x;
    return c > -40 && c < 150 ? c : null;
}

/* No engine runs below this (the kit's ENGINE_STOPPED_RPM in kit/runtime/car.js): a hybrid's stopped engine leaves its
 * last run-down value as the signal (160 rpm seen with the engine off), so anything lower reads as stopped. */
const ENGINE_STOPPED_RPM = 400;
const SIGNALS = {
    rpm: [IF.cds, 'statusEngineSpeed2', 'actualValueRPMEngineCrankshaft', (r) => (r === 65535 ? null : r * 0.25 < ENGINE_STOPPED_RPM ? 0 : r * 0.25)],
    torque: [IF.fes, 'statusActualValueTorque2', 'actualValueTorqueCrankshaft', (r) => (r >= 4095 ? null : r * 0.5 - 1023.5)],
    boost: [IF.fes, 'statusSwitchDriveDynamicSport2', 'displayBoostPressure',
        (r) => (r === 255 ? null : within(unit.press === 'PSI' ? r * 0.1 / 14.5038 : r * 0.01, -1, 4))],
    pedal: [IF.pedal, 'AngleAcceleratorPedal', 'actualValueAngleAcceleratorPedal', (r) => within(r * 0.025, -2, 102)],
    gLong: [IF.cds2, 'statusLongitudinalAccelerationMassCenter', 'longitudinalAccelerationCentreOfGravity', (r) => (r === 65535 ? null : (r * 0.002 - 65) / G0)],
    gLat: [IF.cds2, 'statusLateralAccelerationMassCenter', 'lateralAccelerationCentreOfGravity', (r) => (r === 65535 ? null : (r * 0.002 - 65) / G0)],
    steer: [IF.steer, 'ActualSteeringAngleDriver', 'actualValueSteeringAngleDriver',
        (r) => (r === 65535 ? null : within((r >= 32768 ? r - 65536 : r) * 0.04395, -900, 900)), ['actualSteeringAngleDriverNoCRC']],
    outside: [IF.env, 'ExteriorTemperature', 'temperatureExterior', (r) => (r === 255 ? null : r * 0.5 - 40)],
};

/** Watch only the car's units (Vehicle.statusNewCurrentUnitsStatusExt), for an app that starts no 'boost'. */
function units(ctx, log) {
    if (!(ctx && ctx.signals && ctx.signals.watch)) return;
    if (!unit.press) unit.askedAt = Date.now();
    Promise.resolve(ctx.signals.watch(IF.vehicle, '1', { statusNewCurrentUnitsStatusExt: setUnits }, log))
        .then((s) => { if (log && s && s.error) log.warn('bus Vehicle: ' + s.error); })
        .catch((e) => { if (log) log.warn('bus Vehicle: ' + e); });
}

function start(ctx, log, ids) {
    const val = {}, at = {}, from = {}, listeners = [];
    const want = (ids || Object.keys(SIGNALS)).filter((id) => SIGNALS[id]);
    const byIface = {};
    want.forEach((id) => {
        const s = SIGNALS[id], h = byIface[s[0]] || (byIface[s[0]] = {});
        const fields = [s[1]].concat(s[4] || []);
        fields.forEach((f) => {
            const prev = h[f];
            h[f] = (v) => {
                if (prev) prev(v);
                if (from[id] && from[id] !== f) return;   // another name of this value already feeds it
                const r = v && typeof v === 'object' ? num(v[s[2]]) : undefined;
                const x = typeof r === 'number' ? s[3](r) : null;
                const ok = typeof x === 'number' && isFinite(x);
                if (!from[id]) {
                    if (!ok && fields.length > 1) return;   // the first usable value picks the name
                    from[id] = f;
                    if (log && fields.length > 1) log.info('bus ' + id + ' from ' + f);
                }
                val[id] = ok ? x : null; at[id] = Date.now();
                if (val[id] !== null) listeners.forEach((fn) => { try { fn(id, val[id]); } catch (e) { /* a listener's own trouble */ } });
            };
        });
    });
    const watch = ctx && ctx.signals && ctx.signals.watch;
    if (watch) {
        if (want.indexOf('boost') >= 0) {
            byIface[IF.vehicle] = { statusNewCurrentUnitsStatusExt: setUnits };
            if (!unit.press) unit.askedAt = Date.now();
        }
        Object.keys(byIface).forEach((i) => {
            Promise.resolve(ctx.signals.watch(i, '1', byIface[i], log))
                .then((s) => { if (log && s && s.error) log.warn('bus ' + i.split('.').pop() + ': ' + s.error); })
                .catch((e) => { if (log) log.warn('bus ' + i.split('.').pop() + ': ' + e); });
        });
    }
    const fresh = (id) => (at[id] && Date.now() - at[id] <= FRESH_MS ? val[id] : null);
    return {
        get: (id) => { const v = fresh(id); return v === undefined ? null : v; },
        age: (id) => (at[id] ? Date.now() - at[id] : null),
        onChange: (fn) => { listeners.push(fn); },
    };
}

module.exports = { start, units, setUnits, tyreBar, tyreTemp, SIGNALS, FRESH_MS, unit };

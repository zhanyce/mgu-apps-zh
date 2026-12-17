// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The car's own broadcast fields Health maps in main.js, each to its value or null (F230: every mapped field is tested
 * against a known value in tests/p96_health_fields.test.js, a no value code is never a number, a field the car never
 * sent is null, never 0). The engine temperatures go through lib/engine.js engineTemp, the tyres through lib/bus.js.
 *
 *   rpm(v)        CDS statusEngineSpeed2: rpm, 0.25 a step, 65535 = no value; below 400 rpm a stopped engine (0)
 *   speed(v)      Vehicle2 statusCarSpeed2: km/h, 1/64 a step, 65534 and up = no value
 *   soc(v)        CDS statusBattery2: the 12 V battery's charge in %, 0 to 100, anything else no value
 *   outside(v)    EnvironmentalInformation ExteriorTemperature: °C, 0.5 a step from -40, 255 = no value
 *   gearboxRaw(v) BasicDataSet basicDataSet: the gearbox oil's raw number (°C + 48) for lib/gearoil.js, or null for
 *                 255, 65535, a 0 the car never filled (F277, T668) or anything outside -40 to 160 °C
 *   gear(x)       VehicleInformation statusGearboxDrive: 1 to 10, -1 reverse, 0 neutral or park, undefined unknown
 */
const ENGINE_STOPPED_RPM = 400;       // a hybrid's stopped engine leaves its run-down value (kit/car.js)
const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
const isNum = (x) => typeof x === 'number' && isFinite(x);

function rpm(v) {
    const r = v && v.actualValueRPMEngineCrankshaft;
    if (!isNum(r) || r < 0 || r >= 65535) return null;
    return r * 0.25 < ENGINE_STOPPED_RPM ? 0 : r * 0.25;
}
function speed(v) {
    const s = v && v.speedVehicleCentreOfGravity;
    return isNum(s) && s >= 0 && s < 65534 ? s * 0.015625 : null;
}
function soc(v) {
    const c = v && v.conditionBatteryChargingCondition;
    return isNum(c) && c >= 0 && c <= 100 ? c : null;
}
function outside(v) {
    const raw = v && v.temperatureExterior;
    return isNum(raw) && raw >= 0 && raw < 255 ? raw * 0.5 - 40 : null;
}
function gearboxRaw(v) {
    const raw = v && v.valueTemperatureTransmissionOil;
    return isNum(raw) && raw >= 8 && raw <= 208 && raw !== 255 ? raw : null;
}
function gear(x) {
    if (isNum(x)) return x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined;
    return typeof x === 'string' && Object.prototype.hasOwnProperty.call(GEARS, x) ? GEARS[x] : undefined;
}

/*
 * Tyres by a read when the car sends no TPMS values (I313, T380): the tyre pressure function in the brake unit (0x29),
 * 22 DC98 to DC9B, one per wheel, 24 bytes after 62 DC xx: actual pressure in mbar at bytes 5 and 6 (big endian),
 * temperature in °F at byte 7, the pressure the car asks for in mbar at 8 and 9. A pressure of 0 or over 6300 mbar is
 * no value (the whole wheel then), a target likewise only the target, a temperature of 255 only the temperature. The
 * layout is the one NamelsMissing/mgu-chatgpt-bridge reads (apps/vehicle_data/vehicle_uds.js), checked there against
 * public answers only, not yet in a car of ours.
 */
const RDC = 0x29;
const RDC_DIDS = { FL: 0xDC98, FR: 0xDC99, RL: 0xDC9A, RR: 0xDC9B };
const RDC_LEN = 24;
function rdcWheel(r, did) {
    if (!r || typeof r.length !== 'number' || r.length !== 3 + RDC_LEN || r[0] !== 0x62) return null;
    if (did !== undefined && (r[1] !== (did >> 8) || r[2] !== (did & 0xFF))) return null;
    const d = (i) => r[3 + i];
    const mbar = (i) => { const x = (d(i) << 8) | d(i + 1); return x > 0 && x <= 6300 ? x / 1000 : null; };
    const bar = mbar(5);
    if (bar === null) return null;
    const f = d(7);
    const temp = isNum(f) && f >= 0 && f < 255 ? Math.round((f - 32) * 5 / 9 * 10) / 10 : null;
    return { bar: bar, target: mbar(8), temp: temp };
}
/** The four wheels from the replies by identifier: { pressures, temps, targets }, or null unless all four have a pressure. */
function rdcTyres(got) {
    const out = { pressures: {}, temps: {}, targets: {} };
    const ok = Object.keys(RDC_DIDS).every((w) => {
        const x = rdcWheel(got && got[RDC_DIDS[w]], RDC_DIDS[w]);
        if (!x) return false;
        out.pressures[w] = x.bar; out.temps[w] = x.temp; out.targets[w] = x.target;
        return true;
    });
    return ok ? out : null;
}

module.exports = { rpm, speed, soc, outside, gearboxRaw, gear, rdcWheel, rdcTyres, GEARS, ENGINE_STOPPED_RPM, RDC, RDC_DIDS, RDC_LEN };

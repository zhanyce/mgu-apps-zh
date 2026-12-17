// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The car's own broadcast fields Datalog reads in main.js, each to its value or null (F230: every mapped field is tested
 * against a known value, so a field never lands in the wrong place; a no value code is never shown as a number).
 *
 *   yaw(v)        CDS2 statusYawVelocityVehicle: degrees a second, 0.005 a step from -163.84, 65535 = no value
 *   wheels(v)     Powertrain ActualValueRPMWheel: the four raw wheel speeds { FL, FR, RL, RR }, or null unless all four are
 *                 there and below 65534 (its scale is learned against the car's speed, slide.js)
 *   outside(v)    EnvironmentalInformation ExteriorTemperature: °C, 0.5 a step from -40, 255 = no value (the mirror sensor)
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

function yaw(v) {
    const raw = v && v.yawVelocityVehicle;
    return isNum(raw) && raw >= 0 && raw !== 65535 ? raw * 0.005 - 163.84 : null;
}
function wheels(v) {
    if (!v || typeof v !== 'object') return null;
    // the front right is spelt with a small w by the car
    const w = { FL: v.actualValueRPMWheelFLH, FR: v.actualValueRPMwheelFRH, RL: v.actualValueRPMWheelRLH, RR: v.actualValueRPMWheelRRH };
    return Object.keys(w).every((k) => isNum(w[k]) && w[k] >= 0 && w[k] < 65534) ? w : null;
}
function outside(v) {
    const raw = v && v.temperatureExterior;
    return isNum(raw) && raw >= 0 && raw !== 255 ? raw * 0.5 - 40 : null;
}

module.exports = { yaw, wheels, outside };

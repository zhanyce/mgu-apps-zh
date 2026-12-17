// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The car's own broadcast fields the HUD reads in main.js, each to its value or null (F230: every mapped field is tested
 * against a known value, so a field never lands in the wrong place; a no value code is never shown as a number, F280).
 *
 *   outside(v)    EnvironmentalInformation ExteriorTemperature: °C, 0.5 a step from -40, 255 = no value (the mirror sensor)
 *   gearboxRaw(v) BasicDataSet valueTemperatureTransmissionOil: the raw byte (°C + 48) for lib/gearoil.js, or null for
 *                 255 (no value) and 0 (a set never filled reads 0, never a -48 °C gearbox)
 *   location(v)   Positioning currentLocation: { lat, lon, heading } or null when the car says it is not valid, or the
 *                 numbers are outside the earth (heading may be null)
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

function outside(v) {
    const raw = v && v.temperatureExterior;
    return isNum(raw) && raw >= 0 && raw !== 255 ? raw * 0.5 - 40 : null;
}
function gearboxRaw(v) {
    const raw = v && v.valueTemperatureTransmissionOil;
    return isNum(raw) && raw > 0 && raw < 255 ? raw : null;
}
function location(v) {
    if (!v || typeof v !== 'object' || v.coordinatesValid === false) return null;
    const lat = v.latitude, lon = v.longitude;
    if (!isNum(lat) || !isNum(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat: lat, lon: lon, heading: isNum(v.heading) ? v.heading : null };
}

module.exports = { outside, gearboxRaw, location };

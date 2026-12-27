'use strict';
/**
 * demo.js - a made-up drive, for the Demo setting, the preview and the tests. Always the same: 40 seconds, over again.
 * A manual: neutral, first to sixth flat out, braking, reverse. An automatic: P, R, N, then all its gears.
 */
const { steady } = require('./kit/steady');
const LOOP = 44000;
const RATIO = { M: [0, 40, 66, 96, 126, 156, 190], A: [0, 34, 53, 76, 102, 127, 152, 172, 194] };     // mph at 7200 rpm

class DemoDrive {
    constructor() { this.restart(); }
    restart(t) { this.t0 = t || steady(); }

    at(t, dials, box) {
        const auto = box === 'A', ratios = RATIO[auto ? 'A' : 'M'], top = ratios.length - 1;
        const s = (((t - this.t0) % LOOP) + LOOP) % LOOP / 1000;
        const hpTop = (dials ? dials.hp : 600) * 0.97, tqTop = (dials ? dials.torque : 600) * 0.8;
        let gear = 'N', rpm = 780, mph = 0, load = 0;
        const idle = 4, pull = 24, brake = 7;
        if (s < idle) {
            gear = auto ? (s < 1.6 ? 'P' : s < 2.8 ? 'R' : 'N') : 'N';
            if (!auto && s > 2) { const b = Math.max(0, Math.sin((s - 2) * 3.1)); rpm = 780 + 2600 * b; load = 0.1 * b; }
        } else if (s < idle + pull) {
            // each gear a little longer than the last, a short lift between two
            const p = (s - idle) / pull, w = [];
            for (let g = 1; g <= top; g++) w.push(0.55 + g * 0.16);
            const sum = w.reduce((a, b) => a + b, 0);
            let a = p * sum, g = 0;
            while (g < top - 1 && a > w[g]) { a -= w[g]; g++; }
            const q = a / w[g], from = g ? 7000 * ratios[g] / ratios[g + 1] : 1100;
            rpm = from + (7000 - from) * Math.min(1, Math.pow(q, 0.8) / 0.94);
            const lift = q > 0.95 && g < top - 1;
            if (lift) rpm = 7000 - (q - 0.95) * 20000;
            load = lift ? 0 : Math.min(1, q * 9) * (g ? 1 : 0.85);
            gear = String(g + 1); mph = rpm / 7200 * ratios[g + 1];
        } else if (s < idle + pull + brake) {
            const p = (s - idle - pull) / brake, v = ratios[top] * 0.97 * Math.pow(1 - p, 1.2);
            let g = top; while (g > 1 && v < ratios[g] * 0.3) g--;
            mph = v; gear = String(g); rpm = Math.max(800, Math.min(6500, v / ratios[g] * 7200));
        } else if (s < idle + pull + brake + 5) {
            const p = (s - idle - pull - brake) / 5;
            gear = p < 0.12 || p > 0.88 ? 'N' : 'R'; mph = gear === 'R' ? 4 * Math.sin(p * Math.PI) : 0; rpm = 900 + 300 * Math.sin(p * Math.PI); load = gear === 'R' ? 0.06 : 0;
        } else gear = auto ? 'P' : 'N';
        const r = rpm / 1000;
        // a flat torque curve that falls off above 5500, and hp from it
        const shape = r < 2.6 ? 0.45 + 0.55 * Math.max(0, r - 1) / 1.6 : r < 5.6 ? 1 : 1 - (r - 5.6) * 0.17;
        const torque = Math.min(tqTop * load * shape, hpTop * 5252 / rpm);
        const boost = load > 0.15 ? Math.min(24, 23.5 * load * Math.min(1, Math.max(0, r - 1.4) / 1.6)) + 0.4 * Math.sin(t / 90) : -9.5 + 2.5 * (rpm > 1200 ? -0.6 : 0.4);
        // the tires let go for a moment in first and second
        const slip = s > idle && s < idle + pull && (gear === '1' || gear === '2') && rpm > 3200 && rpm < 6200 && load > 0.5 ? 0.22 : 0;
        const trip = (t - this.t0) / 1000;
        // braking and pulling, and a bend now and then
        const g = load > 0.15 ? 0.85 * load * shape * (1 - 0.13 * Number(gear)) : s > idle + pull && s < idle + pull + brake ? -0.75 : 0;
        const warm = Math.min(1, trip / 300);
        return {
            speed: mph, oil: 212 + 6 * Math.sin(trip / 30), fuel: Math.max(2, (dials && dials.tank || 14) * 0.68 - trip * 0.0004), range: Math.max(20, 231 - trip * 0.012), odo: 15447 + trip * 0.012,
            torque, rpm, hp: torque * rpm / 5252, boost, gear, gearFrom: 'demo',
            coolant: 201 + 3 * Math.sin(trip / 41), intake: 88 + 14 * load, outside: 72, air: 14.4, load: load > 0 ? 25 + 70 * load : 18, volts: 14.1 + 0.1 * Math.sin(trip / 9),
            gLong: g, gLat: mph > 20 ? 0.35 * Math.sin(trip * 0.9) : 0, avg: 19.4, slip, instant: mph < 2 ? 0 : load > 0.15 ? 60 / (3 + 12 * load) : s < idle + pull ? 24 : 99.9, time: 24 + Math.floor(trip / 60),
            tires: [{ p: 36, t: 95 + 6 * warm }, { p: 36, t: 96 + 6 * warm }, { p: 38, t: 102 + 9 * warm }, { p: 38, t: 103 + 9 * warm }],
        };
    }
}

module.exports = { DemoDrive, LOOP };

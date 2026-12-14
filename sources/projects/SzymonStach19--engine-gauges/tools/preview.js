'use strict';
// A PNG of the page from made-up values (no car): node tools/preview.js docs/1-silnik.png [scene]
// scenes: hard (after a fast run: hot, waiting), ok (warm, fine to switch off), cold (just started), none (no data),
// sweep (the needle check at its top), stop (hard, then standing: the cool-down under the power dial); a third argument picks the number font (dial, dialA, num, ...)
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const Module = require('module'), real = Module._resolveFilename;
Module._resolveFilename = function (req, parent) {
    if (/^\.\/kit\//.test(req)) return real.call(this, path.join(R, 'kit', 'runtime', req.slice(6)), parent);
    return real.apply(this, arguments);
};
const { Canvas } = require(path.join(R, 'kit', 'runtime', 'canvas'));
const themes = require(path.join(R, 'kit', 'runtime', 'themes'));
const P = require(path.join(R, 'apps', 'szs_engine', 'pages'));
const cfg = require(path.join(R, 'apps', 'szs_engine', 'config'));
const { createCooldown } = require(path.join(R, 'apps', 'szs_engine', 'cooldown'));

const scene = process.argv[3] || 'hard';
const cd = createCooldown(cfg.cooldown);
let t = 0, g = {};
const run = (sec, d) => { for (let i = 0; i < sec * 10; i++) { t += 100; cd.sample(d, t); } };
if (scene === 'hard' || scene === 'stop') {
    run(50, { rpm: 5200, boost: 1.15, torque: 440, oil: 118, coolant: 104 });
    run(12, { rpm: 900, boost: -0.5, torque: 30, oil: 121, coolant: 106 });
    g = { oil: { v: 121, peak: 123 }, coolant: { v: 106, peak: 108 }, boost: { v: 0.9, peak: 1.2 }, torque: { v: 310, peak: 448 }, iat: { v: 41, peak: 49, src: 'dme' }, gearbox: { v: 96, peak: 101 }, power: { v: 182, peak: 207 }, ekw: { v: 64 }, rpm: { v: 5230, peak: 6380 }, soc: { v: 34 }, hvtemp: { v: 33 }, hvv: { v: 338, low: 312 }, avail: { v: 92 }, timing: { v: 6.5 } };
} else if (scene === 'ok') {
    run(30, { rpm: 1600, boost: 0.1, torque: 120, oil: 102, coolant: 96 });
    g = { oil: { v: 102, peak: 104 }, coolant: { v: 96, peak: 97 }, boost: { v: 0.1, peak: 0.4 }, torque: { v: 95, peak: 180 }, iat: { v: 28, src: 'dme' }, power: { v: 16, peak: 60 }, ekw: { v: -22 }, rpm: { v: 1600 }, soc: { v: 71 }, hvtemp: { v: 24 }, hvv: { v: 356, low: 351 }, avail: { v: 96 }, timing: { v: 18 } };
} else if (scene === 'cold') {
    run(10, { rpm: 1200, boost: 0, torque: 60, oil: 38, coolant: 52 });
    g = { oil: { v: 38, src: 'dme' }, coolant: { v: 52 }, boost: { v: 0.0, src: 'dme' }, torque: { v: 40 }, timing: { v: 12.5, src: 'dme' }, iat: { v: 4, src: 'dme' }, power: { v: 5 }, ekw: { v: 12 }, rpm: { v: 1200 }, soc: { v: 88 }, hvtemp: { v: 6 }, hvv: { v: 361 }, avail: { v: 41 } };
}
const cv = new Canvas(1600, 520);
P.draw(0, cv, themes.theme('m_tricolour'), { theme: process.env.THEME || 'hybrid', gauges: g, cool: cd.state(t), cfg, parked: scene !== 'hard', sweep: scene === 'sweep' ? P.sweepAt(0.25) : null, sweepPhase: scene === 'sweep' ? 0.25 : null, font: process.argv[4] });
fs.writeFileSync(process.argv[2], cv.png());
console.log(process.argv[2] + ' (' + scene + ')');

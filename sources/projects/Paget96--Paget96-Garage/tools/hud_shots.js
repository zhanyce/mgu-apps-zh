// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD app's pictures on demo values, as the glass gets them (light on black): node tools/hud_shots.js [out]
 */
const fs = require('fs');
const path = require('path');
const { Canvas } = require('../kit/runtime/canvas');
const H = require('../apps/p96_hud/hud-draw');
const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'media', 'p96_hud');
fs.mkdirSync(out, { recursive: true });
const base = { gear: 4, rpm: 4200, shift: 6000, redline: 6500, max: 7500, peak: 5100, blink: true,
    cue: { from: 4500, at: 6000, shift: false, limiter: false },
    readouts: [{ label: 'Oil', value: '104', unit: '°C' }, { label: 'Boost', value: '1.1', unit: 'bar' }, { label: 'Water', value: '92', unit: '°C' }, { label: 'Intake', value: '28', unit: '°C' }] };
const shots = {
    drive: {},
    track: { gear: 3, rpm: 5600, lap: { name: 'Lap 4', time: '1:42.3', delta: -0.42 } },
    turn: { rpm: 2300, peak: null, gear: 5, turn: { dir: 'RIGHT', dist: '350', unit: 'm', road: 'Kralja Petra I', eta: '17:42' } },
};
Object.keys(shots).forEach((n) => {
    const cv = new Canvas(H.IW, H.IH);
    H.draw(cv, Object.assign({ layout: n }, base, shots[n]));
    fs.writeFileSync(path.join(out, n + '.png'), cv.png());
});
console.log(Object.keys(shots).length + ' pictures in ' + out);

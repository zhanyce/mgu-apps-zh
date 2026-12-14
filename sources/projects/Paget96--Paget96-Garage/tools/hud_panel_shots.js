// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The cluster pictures (apps/p96_hud/panel-draw.js) put together as the cluster shows them, on example values:
 * node tools/hud_panel_shots.js [out]. The cut-out places (BMW's gear and Check Control) and the hood's corners are
 * drawn as BMW would leave them: empty here.
 */
const fs = require('fs');
const path = require('path');
const { Canvas } = require('../kit/runtime/canvas');
const D = require('../apps/p96_hud/panel-draw');
const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'media', 'p96_hud');
fs.mkdirSync(out, { recursive: true });

const base = { speed: 87, speedUnit: 'km/h', limit: { value: 90 }, rpm: 2900, max: 7000, redline: 6500, cold: { rpm: 4200 },
    oil: 62, coolant: 89, outside: 7, tempUnit: '°C', mode: 'Sport' };
const tiles = [
    { label: 'Oil', value: 104, unit: '°C', kind: 'arc', k: 0.66 }, { label: 'Coolant', value: 96, unit: '°C', kind: 'arc', k: 0.6 },
    { label: 'Torque', value: 312, unit: 'Nm', kind: 'bar', k: 0.55 }, { label: 'Side g', value: 0.42, decimals: 2, unit: 'g', kind: 'bar', k: 0.35 },
    { label: 'Outside', value: 7, unit: '°C', kind: 'num' }, { label: 'Pedal', value: 38, unit: '%', kind: 'bar', k: 0.38 },
];
const shots = {
    'panel-theme': base,
    'panel-tiles': Object.assign({}, base, { look: 'tiles', speed: 64, rpm: 2200, cold: null, limit: null, tiles: tiles,
        tyres: { p: { FL: 2.4, FR: 2.4, RL: 2.1, RR: 2.4 }, target: { FL: 2.4, FR: 2.4, RL: 2.4, RR: 2.4 }, unit: 'bar' } }),
    // the gearbox tile, and the tyres' temperatures (shown 4 s in turn with the pressures)
    'panel-tiles-temps': Object.assign({}, base, { look: 'tiles', speed: 64, rpm: 2200, cold: null, limit: null,
        tiles: [tiles[0], tiles[1], { label: 'Gearbox', value: 71, unit: '°C', kind: 'arc', k: 0.46 }, tiles[2], tiles[3], tiles[4]],
        tyres: { p: { FL: 2.4, FR: 2.4, RL: 2.1, RR: 2.4 }, target: { FL: 2.4, FR: 2.4, RL: 2.4, RR: 2.4 }, unit: 'bar',
            temps: { FL: 31, FR: 32, RL: 29, RR: 30, unit: '°C' } } }),
};
// the display's shape under the hood (the corners are hidden)
const hood = (x, y) => (y < 273 - x * 273 / 340) || (y < (x - 1580) * 240 / 340);
Object.keys(shots).forEach((n) => {
    const all = new Canvas(D.PANEL.w, D.PANEL.h);
    all.clear([0, 0, 0, 255]);
    Object.keys(D.REGIONS).forEach((k) => {
        const r = D.REGIONS[k], cv = new Canvas(r.w, r.h);
        D.draw(k, cv, shots[n]);
        all.blit({ d: cv.d, w: r.w, h: r.h }, r.x, r.y);
    });
    D.CUTS.forEach((c) => all.fillRect(c.x, c.y, c.w, c.h, [0, 0, 0, 255]));
    // BMW's gear as the cluster draws it in its cut-out
    all.text('D', 1536, 410, 150, [244, 247, 251, 255], { align: 'center', font: 'num', literal: true });
    for (let y = 0; y < 280; y++) for (let x = 0; x < D.PANEL.w; x++) if (hood(x, y)) { const i = (y * D.PANEL.w + x) * 4; all.d[i] = all.d[i + 1] = all.d[i + 2] = 0; }
    fs.writeFileSync(path.join(out, n + '.png'), all.png());
});
console.log(Object.keys(shots).length + ' pictures in ' + out);

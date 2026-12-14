// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Settings, All apps as a picture: the settings every Garage app shares, with the note under them.
 *
 *   node tools/settings_shots.js [out.png] [--colour red] [--theme light]      docs/media/settings-all-apps.png
 */
const fs = require('fs');
const path = require('path');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
let clock = Date.UTC(2026, 10, 26, 18, 40);
Date.now = () => clock;
const UI = require('../lib/ui');
const U = require('../lib/units');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = /\.png$/.test(process.argv[2] || '') ? process.argv[2] : path.join(__dirname, '..', 'docs', 'media', 'settings-all-apps.png');
const set = { theme: arg('theme', 'dark'), followAmbient: true, appColour: arg('colour', 'blue'), units: 'metric', carPaintCode: 'x' };
const timers = [global.setInterval, global.setTimeout];
global.setInterval = global.setTimeout = () => 0;
UI.attach({ settings: { get: (k) => set[k], set() {}, onChange() {} }, log: { info() {}, warn() {} }, spec: { id: 'x', signals: {} } });
global.setInterval = timers[0]; global.setTimeout = timers[1];
UI.settingsShow(UI.SHARED_SECTION);
const rows = [{ key: 'own', label: 'Boost target', type: 'number', default: 1.45, step: 0.05, unit: 'bar' }, U.ROW];
let rec = null;
for (let i = 0; i < 60; i++) {
    clock += 1000 / 60;
    rec = UI.shotRec(Recorder);
    UI.settingsPage(rec, rows, set, () => {}, { title: 'DATALOG', appLabel: 'Datalog', onBack: () => {}, onHelp: () => {}, onReport: () => {} });
}
const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
play(rec.words(), cv);
fs.writeFileSync(out, cv.png(9));
console.log(out);

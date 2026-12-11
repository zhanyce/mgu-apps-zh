// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD app's own screen on the demo drive, every page through the head unit's software path:
 *   node tools/hud_app_shots.js [out-dir]
 */
const fs = require('fs');
const path = require('path');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
const UI = require('../lib/ui');
const P = require('../apps/p96_hud/pages');
const D = require('../apps/p96_hud/demo');
const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'media', 'p96_hud');
if (!fs.existsSync(out)) fs.mkdirSync(out, { recursive: true });
const st = { page: 'main', tab: 0, topic: 0, settings: Object.assign({}, P.DEFAULTS, { demo: 'on' }), status: 'LIVE', statusColor: 'ok', demo: true };
st.report = new (require('../lib/report').Flow)(() => ({ spec: require('../apps/p96_hud/app.json'), get: () => undefined }));
const act = { tab() {}, help() {}, settings() {}, back() {}, topic() {}, set() {}, nudge() {}, recentre() {}, demoOff() {} };
const settle = () => { const e = Date.now() + 520; while (Date.now() < e) { /* springs */ } };
function shot(name, set, ms) {
    settle();
    Object.assign(st, { page: 'main', tab: 0 }, set);
    for (let i = 0; i < 2; i++) {
        if (global.CF) global.CF.tabs = () => [P.TABS, st.tab, st.page];
        const rec = UI.shotRec(Recorder);
        P.draw(rec, D.frameAt(ms || 3600, st.settings), st, 2, act);
        if (i) { const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA); play(rec.words(), cv); fs.writeFileSync(path.join(out, name + '.png'), cv.png(9)); }
    }
}
shot('hud', {});
shot('hud-track', { settings: Object.assign({}, st.settings, { hudLayout: 'track' }) }, 3900);
shot('position', { tab: 1, settings: Object.assign({}, P.DEFAULTS, { demo: 'on' }) });
shot('help', { page: 'help' });
console.log('HUD app pictures in ' + out);

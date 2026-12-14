// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Electric's screenshots: the demo values of a plug-in hybrid (the 330e), an electric car and a 48 V mild hybrid,
 * every page drawn through the head unit's software path (record.js Recorder played into canvas.js), written to
 * docs/media/p96_electric/; with --gif also a GIF of the app working (tools/frames_to_gif.py, Pillow).
 *
 *   node tools/electric_shots.js [out-dir] [--gif]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
const UI = require('../lib/ui');
if (process.env.GARAGE_LAYOUT) UI.setLayout(process.env.GARAGE_LAYOUT);
const P = require('../apps/p96_electric/pages');

const argv = process.argv.slice(2), GIF = argv.indexOf('--gif') >= 0;
const out = argv.filter((a) => a !== '--gif')[0] || path.join(__dirname, '..', 'docs', 'media', 'p96_electric');
if (!fs.existsSync(out)) fs.mkdirSync(out, { recursive: true });

const T0 = new Date(2026, 11, 2, 18, 30, 0).getTime();
const settle = () => { const e = Date.now() + 520; while (Date.now() < e) { /* the springs reach their target */ } };
function frame(S, V, t, popup) {
    if (global.CF) global.CF.tabs = () => [P.tabsFor(S), V.tab, V.page];
    const rec = UI.shotRec(Recorder);
    P.draw(rec, S, V, t, P.NOOP);
    if (popup) UI.infoPopup(rec, popup, t);
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    return cv.png(9);
}
function shot(name, S, V, t, popup) {
    settle();
    frame(S, V, t || 0, popup);
    fs.writeFileSync(path.join(out, name + '.png'), frame(S, V, t || 0, popup));
}
const report = new (require('../lib/report').Flow)(() => ({ spec: require('../apps/p96_electric/app.json'), get: () => undefined }));
const S = (kind, demo, set) => { const s = P.sample(T0, kind, demo === undefined ? true : demo, Object.assign({ demo: 'on' }, set || {})); s.report = report; return s; };
const main = (tab) => ({ page: 'main', tab: tab, topic: 0 });

const phev = S('phev');
['range', 'drives', 'efficiency', 'energy', 'battery', 'charges'].forEach((n, i) => shot('phev-' + n, phev, main(i)));
const charging = S('phev');
charging.charging = true; charging.v.kw = -7.2; charging.v.speed = 0;
charging.charge = { from: 22, to: charging.v.soc, fromT: T0 - 3600000, toT: T0, kwh: 4, open: true };
shot('phev-charging', charging, main(0));
// Battery Control, switched on by Electric at the start
const control = S('phev', true, { bcStart: true });
control.v.mode = require('../apps/p96_electric/model').driveModeOf(22); control.v.modeBy = 'control';
shot('phev-battery-control', control, main(0));
const ev = S('bev', true, { demoCar: 'ev' });
['range', 'drives', 'efficiency', 'energy', 'battery', 'charges'].forEach((n, i) => shot('ev-' + n, ev, main(i)));
shot('mhev-48v', S('mhev', true, { demoCar: 'mhev' }), main(0));
shot('none', S('none'), main(0));
shot('wait', S('unknown', false, { demo: 'off' }), main(0));
shot('phev-readings', S('phev', true, { readings: true }), main(6));
shot('help', phev, { page: 'help', topic: 0 }, 2.2);
shot('settings', phev, { page: 'settings' });
shot('popup', phev, main(0), 2.4, P.INFO.range);
console.log(out + ': pictures written');

if (GIF) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'elshots-'));
    let k = 0;
    const put = (s, v, t, popup) => fs.writeFileSync(path.join(tmp, ('000' + k++).slice(-4) + '.png'), frame(s, v, t, popup));
    for (let tab = 0; tab < 6; tab++) for (let i = 0; i < 10; i++) { const s = P.sample(T0 + i * 1000, 'phev', true, { demo: 'on' }); put(s, main(tab), i / 8); }
    for (let i = 0; i < 12; i++) put(phev, main(0), i / 8, P.INFO.range);
    for (let i = 0; i < 10; i++) put(charging, main(0), i / 8);
    const gif = path.join(out, 'electric.gif');
    execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'frames_to_gif.py'), tmp, gif, '8'], { stdio: 'inherit', timeout: 300000 });
    fs.readdirSync(tmp).forEach((n) => fs.unlinkSync(path.join(tmp, n)));
    fs.rmdirSync(tmp);
    console.log('electric.gif ' + (fs.statSync(gif).size >> 10) + ' KiB');
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Road Conditions' screenshots: the demo values (a cold evening on the motorway), every page drawn through the head
 * unit's software path (record.js Recorder played into canvas.js), written to docs/media/p96_roadconditions/, and a GIF
 * of the app working (tools/frames_to_gif.py, Pillow).
 *
 *   node tools/roadconditions_shots.js [out-dir]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
const UI = require('../lib/ui');
// GARAGE_LAYOUT=standard: the pages as the Standard layout draws them (the car's own title and clock above them)
if (process.env.GARAGE_LAYOUT) UI.setLayout(process.env.GARAGE_LAYOUT);
const M = require('../apps/p96_roadconditions/model');
const P = require('../apps/p96_roadconditions/pages');

const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'media', 'p96_roadconditions');
if (!fs.existsSync(out)) fs.mkdirSync(out, { recursive: true });   // Node 8 throws EEXIST despite recursive

const T0 = new Date(2026, 11, 5, 22, 8, 0).getTime();
// the shots are demo data: Demo data On, the DEMO pill and the DEMO mark on every card (D26)
const st = { page: 'main', tab: 0, topic: 0, settings: Object.assign({}, P.DEFAULTS, { demo: 'on' }), status: 'LIVE', statusColor: 'ok', demo: true, now: T0 };
// Settings, Send a report: the flow as the app makes it (lib/report.js), on the app's own app.json
st.report = new (require('../lib/report').Flow)(() => ({ spec: require('../apps/p96_roadconditions/app.json'), get: () => undefined }));
const act = { tab() {}, help() {}, settings() {}, back() {}, topic() {}, set() {}, demoOff() {} };

function frame(t, popup, pt) {
    if (global.CF) global.CF.tabs = () => [P.TABS, st.tab, st.page];
    const rec = UI.shotRec(Recorder), v = M.Demo.values(st.now);
    v.has = (k) => v[k] !== undefined && v[k] !== null;
    P.draw(rec, v, st, t, act);
    if (popup) UI.infoPopup(rec, popup, pt === undefined ? t : pt);
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    return cv.png(9);
}
const settle = () => { const e = Date.now() + 520; while (Date.now() < e) { /* the springs jump to their target after 500 ms */ } };
let n = 0;
function shot(name, set, t, popup) {
    settle();
    Object.assign(st, { page: 'main', tab: 0, topic: 0, now: T0 }, set);
    frame(t || 0, popup);     // one frame first: the page sets where things glide to, the next frame draws them there
    settle();
    fs.writeFileSync(path.join(out, name + '.png'), frame(t || 0, popup));
    n++;
}
shot('now', {});
shot('ice', { tab: 1 });
shot('wind', { tab: 2 });
shot('popup', { tab: 2 }, 2.4, P.INFO.wind);
shot('help', { page: 'help' }, 2.2);
shot('settings', { page: 'settings' });

// the GIF: 5 frames a second, 20 seconds of the demo's time each
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rcshots-'));
let k = 0;
const put = (t, popup, pt) => fs.writeFileSync(path.join(tmp, ('000' + k++).slice(-4) + '.png'), frame(t, popup, pt));
Object.assign(st, { page: 'main', tab: 0, topic: 0, now: T0 });
[9, 7, 7].forEach((c, tab) => { st.tab = tab; for (let i = 0; i < c; i++) { st.now += 20000; put(k / 5); } });
for (let i = 0; i < 10; i++) put(k / 5, P.INFO.wind, i / 5);      // the (i) opens
const gif = path.join(out, 'roadconditions.gif');
execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'frames_to_gif.py'), tmp, gif, '5'], { stdio: 'inherit', timeout: 300000 });
fs.readdirSync(tmp).forEach((f) => fs.unlinkSync(path.join(tmp, f)));
fs.rmdirSync(tmp);
const size = fs.statSync(gif).size;
if (size > 3 * 1024 * 1024) throw new Error('roadconditions.gif is ' + (size >> 10) + ' KiB, over 3 MB');
console.log('%s: %d pages and roadconditions.gif (%d frames, %d KiB)', out, n, k, size >> 10);

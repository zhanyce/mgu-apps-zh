// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Draws Datalog (apps/p96_datalog) on demo data through the head unit's software path (record.js Recorder played
 * into canvas.js), on a clock of its own, so the pages, the popups and the motion come out the same every time:
 *
 *   <out>/<page>.png                       every page, the info popups, How to use, Settings (default .stage/datalog-preview)
 *   <frames>/<gif>/NNNN.png               the frames of the GIFs (tools/make_gif.py turns them into GIFs)
 *
 *   node tools/datalog_preview.js [media dir] [frames dir]
 *   node tools/datalog_preview.js --gifs [frames dir]      only the frames of drift.gif and laps.gif (a minute, not five)
 *
 * Every frame is drawn the way the app draws it (pages.js draw()); the clock only moves the demo and the glides. It also
 * fails when an info text is too long for its popup. The README media come from here too (the emulator capture,
 * datalog_emu_capture.py, still taps the old tab bar).
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RT = path.join(ROOT, 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));

// the clock: every Date.now() in the app, the kit and lib/ui.js reads this
const START = new Date(2026, 10, 26, 18, 40, 0).getTime();
let VT = START;
Date.now = () => VT;

const UI = require('../lib/ui');
// GARAGE_LAYOUT=standard: the pages as the Standard layout draws them (the car's own title and clock above them)
if (process.env.GARAGE_LAYOUT) UI.setLayout(process.env.GARAGE_LAYOUT);
const APP = path.join(ROOT, 'apps', 'p96_datalog');
const { Model } = require(path.join(APP, 'model'));
const P = require(path.join(APP, 'pages'));
const { INFO } = require(path.join(APP, 'info'));

// --car <id>: the pages of one demo car of lib/engine.js (the compatibility gallery), no GIF frames
let argv = process.argv.slice(2), CAR = null;
if (argv[0] === '--car') { CAR = argv[1]; argv = argv.slice(2); }
const GIFS = argv[0] === '--gifs';
if (GIFS) argv[0] = undefined;
const media = path.resolve(argv[0] || path.join(ROOT, '.stage', 'datalog-preview'));
const framesDir = path.resolve(argv[1] || path.join(ROOT, '.stage', 'datalog-frames'));
fs.mkdirSync(media, { recursive: true });

const values = { demo: 'on', demoCar: CAR || 'b48' };
const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; } };
const m = new Model({ settings, demo: () => true });
const { Stability } = require('../apps/p96_datalog/stability');
m.ds = new Stability({ log: { info() {}, warn() {} }, demo: () => true, on: () => values.dscButtons === true, write: () => null, car: () => null });
values.dscButtons = true;
// the side menu in the car frame (tools/carframe.js preloaded)
if (global.CF) global.CF.tabs = () => { const t = P.tabsFor(m); return [t, t.indexOf(m.ui.page), m.ui.view]; };
// Settings, Send a report: the flow as the app makes it (lib/report.js), on the app's own app.json
m.report = new (require('../lib/report').Flow)(() => ({ spec: require('../apps/p96_datalog/app.json'), get: () => undefined }));

/** Move the clock by ms, stepping the model every 50 ms as the app does. */
function run(ms) { const end = VT + ms; while (VT < end) { VT += 50; m.tick(VT); } }
/** Draw one frame now into a Canvas. */
function frame() {
    // the car's height with the room the other shots tools give (UI.shotRec): the cards end on the picture
    const rec = UI.shotRec(Recorder);
    P.draw(rec, m, (VT - START) / 1000);
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    return { cv, rec };
}
/** Let the glides settle (frames at 60 fps for ms), then save a PNG. */
function shot(name, settle) {
    const end = VT + (settle == null ? 600 : settle);
    while (VT < end) { VT += 16; m.tick(VT); frame(); }
    const f = frame();
    fs.writeFileSync(path.join(media, name + '.png'), f.cv.png(9));
    return f.rec;
}
/** Press the target named key in the frame now (as a tap would). */
function press(key) {
    const rec = UI.shotRec(Recorder);
    P.draw(rec, m, (VT - START) / 1000);
    const q = rec.targets.filter((x) => x.key === key)[0];
    if (!q) throw new Error('no target ' + key + ' (have ' + rec.targets.map((x) => x.key).join(', ') + ')');
    q.run();
}

/* ---------- every info text fits its popup (lib/ui.js popupSize, which makes room for a long one) ---------- */

{
    const rec = UI.shotRec(Recorder), long = Object.keys(INFO).filter((k) => UI.popupOver(rec, INFO[k]) > 0).map((k) => k + ' (' + Math.round(UI.popupOver(rec, INFO[k])) + ' px too long)');
    if (long.length) throw new Error('info text too long for its popup: ' + long.join(', '));
}

/* ---------- GIF frames: how they are made, and the two pages with a GIF of their own ---------- */

function frames(name, fps, ms, script, fast) {
    const dir = path.join(framesDir, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const step = 1000 / fps, n = Math.round(ms / step);
    let k = 0;
    for (let i = 0; i < n; i++) {
        if (script) script(i * step);
        // 60 fps between the frames kept, so the motion is what the car shows
        const end = VT + step * (fast || 1);
        while (VT < end) { VT += 16; m.tick(VT); }
        fs.writeFileSync(path.join(dir, String(k++).padStart(4, '0') + '.png'), frame().cv.png(1));
    }
    return n;
}
/** Drift: a whole slide, nose left, over to the right, left again and straight, then what it was worth, as fast as it happens. */
function gifDrift() {
    m.ui.page = 'Drift';
    while (m.demo.phase === 'skid') run(50);
    while (m.demo.phase !== 'skid') run(50);
    frame();
    console.log('drift %d', frames('drift', 10, 14200));
}
/** Laps: from the last lap's end through most of the next one, ten times as fast, then the lap times. */
function gifLaps() {
    m.ui.page = 'Laps';
    for (let i = 0, v = null; i < 24000 && !(v && v.running && m.laps().laps.length >= 3 && v.s < 0.02 * m.laps().track.len); i++) { run(50); v = m.laps().view(m.lapNow()); }
    console.log('laps %d', frames('laps', 12.5, 11500, (ms) => { if (ms >= 8800) m.ui.page = 'Lap times'; }, 10));
}

/* ---------- screenshots ---------- */

if (!CAR) values.clipRec = 'on';         // Clip recording on for the Clips page (off again before Settings)
run(5 * 60000);                         // five minutes of demo: a few runs, warm fluids, ten minutes of nothing yet
if (!CAR) {
    // the demo never brakes past the 0.8 g trigger, so its hardest stop is marked by hand: one clip for the Clips page
    let n = 0;
    while (!(m.v.gLong < -0.6) && n++ < 3600) run(50);
    m.demoClipRec.event(VT, 'hard brake');
    while (m.demoClipRec.pending) run(250);
}
if (GIFS) { gifDrift(); gifLaps(); process.exit(0); }
// wait for the moment a run has just ended and the car stands again
while (m.log().state !== 'ready') run(250);
if (CAR) {
    const tabs = P.tabsFor(m), shots = [];
    tabs.forEach((tab) => { m.ui.page = tab; shot(tab.toLowerCase()); shots.push(tab.toLowerCase()); });
    if (tabs.indexOf('Boost') >= 0) {
        m.ui.page = 'Boost'; UI.openInfo(INFO.boost); shot('popup-boost', 3200); UI.closeInfo(); run(400); shots.push('popup-boost');
        if (m.has('wastegate')) { UI.openInfo(INFO.wastegate); shot('popup-wastegate', ((5.5 - ((VT - START) / 1000) % 9) + 18) % 9 * 1000); UI.closeInfo(); shots.push('popup-wastegate'); }
    }
    m.ui.view = 'settings'; shot('settings'); shots.push('settings');
    console.log(CAR + ': ' + shots.length + ' pictures in ' + media + ' (' + shots.join(', ') + ')');
    process.exit(0);
}
const pages = P.TABS.map((x) => x.toLowerCase());
const page = (name) => P.TABS[pages.indexOf(name)];
// file names without spaces ('Fuel mix' is fuel-mix.png)
pages.forEach((name) => { m.ui.page = page(name); shot(name.replace(/ /g, '-')); });
values.clipRec = 'off';
// the lap timer with the car past the middle of a lap that is ahead of the best one
m.ui.page = 'Laps';
for (let i = 0, v = null; i < 12000 && !(v && v.running && v.s > 0.3 * m.laps().track.len && v.s < 0.65 * m.laps().track.len && v.delta < -0.05); i++) { run(50); v = m.laps().view(m.lapNow()); }
shot('laps', 300);
m.ui.page = 'Lap times'; shot('lap-times', 300);
// Drift in the middle of a slide, the Cockpit with the tiles made of it, the start lights before and after the start
m.ui.page = 'Drift';
while (m.demo.phase === 'skid') run(50);
while (!(m.demo.phase === 'skid' && m.demo.phaseT > 5.6)) { run(50); if (m.demo.phase === 'skid') frame(); }
shot('drift', 300);
{
    const S = P.sets(m), k = S.add();
    S.setTiles(k, ['wheels', 'slip', 'power', 'speed', 'g', 'torque']);
    m.ui.page = 'Cockpit';
    while (!(m.demo.phase === 'skid' && m.demo.phaseT > 1.7)) run(50);
    shot('cockpit-drift', 300);
    S.remove(k); S.select(0);
}
m.ui.page = 'Runs';
while (!(m.log().state === 'ready' && m.demo.phase === 'idle')) run(50);
press('p96button|dllights');
while (m.lights.phase !== 'hold') run(50);
shot('start-lights', 100);
while (m.lights.phase !== 'done') { run(16); frame(); }
shot('start-lights-done', 400);
m.lights.cancel();
while (m.log().state !== 'ready') run(250);
// a run opened in the Log
m.ui.page = page('log');
const ses = require(path.join(APP, 'maths')).sessions(m.log().runs);
m.ui.logSession = 0; m.ui.logRun = ses[0].runs[1].at;
shot('log-run');
m.ui.logRun = null;
// A and B picked in the Log, then compared right there
m.ui.cmpA = ses[0].runs[0].at; m.ui.cmpB = ses[0].runs[ses[0].runs.length - 1].at;
shot('log-ab');
m.ui.logCompare = true; shot('compare'); m.ui.logCompare = false;
// the info popups
[['boost', 'boost', 'popup-boost', 3200], ['charge', 'correction', 'popup-charge', 900], ['correction', 'correction', 'popup-correction', 2200],
    ['tyresNow', 'tyres', 'popup-tyres', 2600], ['run', 'now', 'popup-run', 2500], ['dyno', 'dyno', 'popup-dyno', 4800], ['wastegate', 'boost', 'popup-wastegate', 4700]].forEach((p) => {
    // (the wastegate popup is caught at the target, its flap part open: 5.5 s into its 9 s cycle)
    const settle = p[0] === 'wastegate' ? ((5.5 - ((VT - START) / 1000) % 9) + 18) % 9 * 1000 : p[3];
    m.ui.page = page(p[1]); UI.openInfo(INFO[p[0]]); shot(p[2], settle); UI.closeInfo(); run(400);
});
// How to use and Settings (topic 0 is Warm-up, 8 Boost)
m.ui.view = 'help'; m.ui.topic = 0; shot('help', 2600);
m.ui.topic = 8; shot('help-boost', 3000);
m.ui.view = 'settings'; shot('settings');
m.ui.view = 'main'; m.ui.page = 'Now';
// Warm-up after a cold start: the demo's fluids set cold, 40 s of warming for the pace, then put back as they were
{
    const d = m.demo, kept = { oil: d.oil, coolant: d.coolant, gearbox: d.gearbox };
    m.warmTrack.reset(); d.oil = 25; d.coolant = 40; d.gearbox = 18;
    m.ui.page = 'Warm-up'; run(40000); shot('warm-up-cold');
    UI.openInfo(INFO.warmLimit); shot('popup-warm-limit', 4200); UI.closeInfo(); run(400);
    UI.openInfo(INFO.warmEta); shot('popup-warm-eta', 3600); UI.closeInfo(); run(400);
    UI.openInfo(INFO.warmAdvice); shot('popup-warm-advice', 2000); UI.closeInfo(); run(400);
    Object.assign(d, kept); m.warmTrack.reset(); run(2000);
    m.ui.view = 'main'; m.ui.page = 'Now';
}

/* ---------- GIF frames ---------- */

gifDrift(); gifLaps();
// the walk through: a run from READY on the Runs page, then the other pages
while (m.log().state !== 'ready') run(250);
m.ui.page = 'Runs';
const go = (name) => () => { m.ui.page = page(name); };
const plan = [[0, go('now')], [3500, go('runs')], [17500, go('dyno')], [20000, go('correction')], [22500, go('boost')],
    [25000, () => { UI.openInfo(INFO.boost); }], [30000, () => { UI.closeInfo(); }], [30600, go('tyres')], [33000, go('temps')],
    [35500, go('log')], [38000, () => { m.ui.logCompare = true; }]];
let next = 0;
const nDemo = frames('demo', 10, 41000, (ms) => { while (next < plan.length && plan[next][0] <= ms) { plan[next][1](); next++; } });
m.ui.page = page('boost');
UI.openInfo(INFO.boost);
const nPop = frames('popup-boost', 12, 8000);
UI.closeInfo(); run(400);
m.ui.view = 'help'; m.ui.topic = 0;
const nHelp = frames('help', 12, 10000, (ms) => { m.ui.topic = Math.min(7, Math.floor(ms / 1250)); });
m.ui.view = 'main';
// for the README's live GIF: Now, the Cockpit with its sets, the tile editor, Boost
const livePlan = [[0, go('now')], [2500, go('cockpit')], [5000, () => { m.ui.cedit = 0; }], [8000, () => { m.ui.cedit = null; }], [8500, go('boost')]];
next = 0;
const plan2 = livePlan;
const nLive = frames('live', 12, 11000, (ms) => { while (next < plan2.length && plan2[next][0] <= ms) { plan2[next][1](); next++; } });
console.log('live %d', nLive);
console.log('%s: %d screenshots; frames in %s (demo %d, popup-boost %d, help %d)', media, pages.length + 10, framesDir, nDemo, nPop, nHelp);

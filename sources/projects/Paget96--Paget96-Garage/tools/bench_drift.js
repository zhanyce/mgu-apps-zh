// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * What the pages of Datalog that show the car cost, frame by frame at 60 a second: JS ms, bytes sent to the renderer,
 * and how many pictures it would have to hold. The renderer holds IMG_MAX of them and refuses the rest (renderer/src/gfx.h).
 *
 *   node tools/bench_drift.js [seconds] [page] [--slide] [--root <another copy of the repo>]     default 20 s of the demo's Drift page;
 *                                   --slide: from the start of a slide
 *
 * For each second: frames, mean / 95 % / worst ms, how many took longer than a frame on the head unit (SLOW times slower
 * than this PC: an assumption, the car's own number is on its performance overlay), KB sent, pictures held, refused, drawn but not there (all so far), and the longest piece
 * of work between two frames.
 */
const fs = require('fs');
const path = require('path');
const argv = process.argv.slice(2), ri = argv.indexOf('--root'), ROOT = path.resolve(ri >= 0 ? argv.splice(ri, 2)[1] : path.join(__dirname, '..'));
const SLIDE = argv.indexOf('--slide') >= 0 && !!argv.splice(argv.indexOf('--slide'), 1);
const SLOW = 5, SECS = Number(argv[0]) || 20, PAGE = argv[1] || 'Drift';
// the app as tools/build.py lays it out on the car: its requires are found where they are there
const LIB = JSON.parse(/^LIB = (\{.*\})$/m.exec(fs.readFileSync(path.join(ROOT, 'tools', 'build.py'), 'utf8'))[1].replace(/'/g, '"'));
const DIR = path.join(ROOT, '.stage', 'bench_drift'), put = (a, b) => { try { fs.unlinkSync(b); } catch (e) { /* none */ } fs.copyFileSync(a, b); };
fs.mkdirSync(path.join(DIR, 'kit'), { recursive: true });
const APP = path.join(ROOT, 'apps', 'p96_datalog'), RT = path.join(ROOT, 'kit', 'runtime');
fs.readdirSync(APP).filter((f) => /\.js(on)?$/.test(f)).forEach((f) => put(path.join(APP, f), path.join(DIR, f)));
Object.keys(LIB).forEach((f) => put(path.join(ROOT, 'lib', f), path.join(DIR, LIB[f])));
fs.readdirSync(RT).filter((f) => fs.statSync(path.join(RT, f)).isFile()).forEach((f) => put(path.join(RT, f), path.join(DIR, 'kit', f)));
fs.readdirSync(path.join(ROOT, 'renderer', 'prebuilt')).filter((f) => /^garage_.*\.bin$/.test(f)).forEach((f) => {
    const to = path.join(DIR, f);
    try { fs.unlinkSync(to); } catch (e) { /* none */ }
    fs.linkSync(path.join(ROOT, 'renderer', 'prebuilt', f), to);
});
const REC = require(path.join(DIR, 'kit', 'record'));
let VT = new Date(2026, 10, 26, 18, 40, 0).getTime();
Date.now = () => Math.floor(VT);
const UI = require(path.join(DIR, 'garage_ui'));
require(path.join(DIR, 'garage_render'));
const { Model } = require(path.join(DIR, 'model'));
const P = require(path.join(DIR, 'pages'));
const values = { demo: 'on', demoCar: 'b48' };
const m = new Model({ settings: { get: (k) => values[k], set: (k, v) => { values[k] = v; } }, demo: () => true });
m.ui.page = PAGE;
const gpu = require('./bench_gpu').gpu(ROOT, path.join(DIR, 'kit')), client = gpu.client, IMG_MAX = gpu.max;
let piece = 0;
UI.look.live = true;        // as UI.attach sets it
const all = [], rows = [], ops = {};
let frames = 0;
/** How many of each op a frame has (kit/runtime/record.js). */
const LEN = { 1: 1, 2: 5, 4: 6, 5: 7, 7: 8, 8: 11, 9: 6, 12: 3, 13: 4, 14: 0, 15: 9, 16: 1, 17: 3, 18: 6 };
function kinds(w) {
    frames++;
    for (let i = 0; i < w.length;) {
        const op = w[i++];
        ops[op] = (ops[op] || 0) + 1;
        if (op === 3) i += 5 + w[i + 4] * 2; else if (op === 6) i += 6 + w[i + 5] * 2; else if (op === 10) i += 1 + w[i] * 9; else if (op === 11) i += 3 + w[i + 2] * 8;
        else if (LEN[op] !== undefined) i += LEN[op]; else { ops.unknown = op; break; }
    }
}
(async function () {
    let tick = VT;
    // --slide: the demo driven on, nothing drawn, until its slide begins
    if (SLIDE) { let n = 0; while ((!m.demo || m.demo.phase !== 'skid' || n < 1200) && n < 12000) { VT += 50; tick = VT; m.tick(VT); n++; } }
    for (let s = 0; s < SECS; s++) {
        const ms = [];
        let words = 0;
        gpu.sent = gpu.refused = 0; piece = 0;
        for (let i = 0; i < 60; i++) {
            VT += 1000 / 60;
            while (tick + 50 <= VT) { tick += 50; m.tick(tick); }
            const rec = new REC.Recorder(UI.RW, UI.RH), t0 = process.hrtime();
            P.draw(UI.zoom(rec), m, VT / 1000);
            const d = process.hrtime(t0);
            ms.push(d[0] * 1e3 + d[1] / 1e6);
            words += rec.words().length; kinds(rec.words());
            const t1 = process.hrtime();
            client.frame(rec);
            const d1 = process.hrtime(t1);
            ms[ms.length - 1] += d1[0] * 1e3 + d1[1] / 1e6;
            // the rest of the frame's time is for what was asked for in the background, as on the car; a frame whose turn has
            // come waits for the piece being made
            piece = Math.max(piece, await gpu.rest(1000 / 60 - ms[ms.length - 1]));
        }
        const q = ms.slice().sort((a, b) => a - b);
        all.push.apply(all, ms);
        rows.push([s + 1, (q.reduce((a, b) => a + b, 0) / 60).toFixed(2), q[57].toFixed(2), q[59].toFixed(2), ms.filter((x) => x * SLOW > 16.7).length, Math.round(gpu.sent / 1024), gpu.held.size, gpu.refused, gpu.missing, piece.toFixed(1), Math.round(words * 4 / 60 / 1024)]);
    }
    console.log(['s', 'mean', 'p95', 'max', 'slow', 'sentKB', 'held', 'refused', 'missing', 'between', 'frameKB'].join('\t'));
    rows.forEach((r) => console.log(r.join('\t')));
    const q = all.slice().sort((a, b) => a - b);
    console.log('all: mean ' + (q.reduce((a, b) => a + b, 0) / q.length).toFixed(2) + ' ms, 95 % ' + q[Math.floor(q.length * 0.95)].toFixed(2) + ', worst ' + q[q.length - 1].toFixed(2) +
        ', over a frame on a unit ' + SLOW + ' times slower: ' + all.filter((x) => x * SLOW > 16.7).length + ' of ' + all.length + '; the renderer holds ' + IMG_MAX + ' pictures');
    const names = {}; Object.keys(REC.OP || {}).forEach((k) => { names[REC.OP[k]] = k; });
    console.log('ops a frame: ' + Object.keys(ops).map((k) => (names[k] || k) + ' ' + (ops[k] / frames).toFixed(1)).join(', '));
    process.exit(0);
})();

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * What turning the rendered car costs (lib/car3d.js), frame by frame, the way the apps turn it: a finger on Lights' Outside
 * car, the slanted cabin of its Ambient page, and a show that changes the cabin's light every frame, at 60 frames a second in
 * real time with the background work between them (bench_gpu.js: the renderer only counts).
 *
 * For each phase: frames, mean / 95 % / worst ms, how many took longer than a frame on a head unit SLOW times slower than this
 * PC (an assumption), KB sent, pictures refused and drawn but not there, the longest piece of work between two frames, and how
 * many different pictures of the car came on the screen.
 *
 *   node tools/bench_car3d.js [--root <another copy of the repo>]
 *
 * A tool for the PC; never shipped in an app (tools/build.py copies only lib/).
 */
const path = require('path');
const ri = process.argv.indexOf('--root'), ROOT = path.resolve(ri >= 0 ? process.argv[ri + 1] : path.join(__dirname, '..'));
const SLOW = 5, FRAME = 1000 / 60, KIT = path.join(ROOT, 'kit', 'runtime');
const REC = require(path.join(KIT, 'record'));
const UI = require(path.join(ROOT, 'lib', 'ui'));
const car3d = require(path.join(ROOT, 'lib', 'car3d'));
const g = require('./bench_gpu').gpu(ROOT, KIT);
UI.look.live = true;
const cv = new REC.Recorder(1600, 520), outside = { x: 40, y: 60, w: 900, h: 420 };
const turn = car3d.Turner({ yaw: 35, pitch: 72 }, { minPitch: 72, maxPitch: 72, rest: 15000 });
let fx = 600, fy = 300;
const drag = (dx, dy) => (i) => { if (i === 0) turn.down(fx, fy, Date.now()); fx += dx; fy += dy; turn.move(fx, fy, Date.now()); };
const rows = [];
async function phase(name, n, input, draw) {
    const ms = [], seen = new Set();
    let piece = 0;
    g.sent = g.refused = g.missing = 0;
    for (let i = 0; i < n; i++) {
        if (input) input(i);
        cv.reset();
        const t0 = g.now();
        (draw || (() => car3d.drawCar(cv, outside, turn.view(Date.now()), {})))(i);
        g.client.frame(cv);
        ms.push(g.now() - t0);
        cv.images.forEach((id) => seen.add(id + '|' + REC.imageById.get(id).ver));
        piece = Math.max(piece, await g.rest(FRAME - ms[i]));
    }
    const s = ms.slice().sort((a, b) => a - b);
    rows.push([name, n, (s.reduce((a, b) => a + b, 0) / n).toFixed(2), s[Math.floor(n * 0.95)].toFixed(2), s[n - 1].toFixed(2), ms.filter((x) => x * SLOW > FRAME).length, Math.round(g.sent / 1024), g.refused, g.missing, piece.toFixed(1), seen.size]);
}
(async function () {
    const up = () => turn.up(Date.now()), round = drag(2 / 0.45, 0);
    await phase('open', 60);
    await phase('2 s more', 120);
    await phase('a whole turn', 180, round); up();
    await phase('rest', 60);
    await phase('the same again', 180, round); up();
    await phase('rest', 60);
    await phase('back and forth', 120, (i) => { if (i === 0) turn.down(fx, fy, Date.now()); fx += (Math.floor(i / 30) % 2 ? -1 : 1) * 2 / 0.45; turn.move(fx, fy, Date.now()); }); up();
    const flash = (i) => car3d.drawCar(cv, outside, { yaw: i * 2, pitch: 72 }, { lamps: i % 40 < 20 ? { indL: [255, 170, 30, 1] } : {} });
    await phase('an indicator flashes, a turn', 180, null, flash);
    await phase('the same again', 180, null, flash);
    if (car3d.hasSet('cab45')) {
        const box = { x: 60, y: 20, w: 1100, h: 480 }, glow = [40, 120, 255, 1];
        const cabin = (yaw, c) => car3d.drawCar(cv, box, { yaw: yaw, elev: 45 }, { cabin: true, lit: { dash: c, frontDoors: c, rearDoors: c }, floor: false, fit: true });
        await phase('cabin, open', 120, null, () => cabin(35, glow));
        await phase('cabin, a whole turn', 180, null, (i) => cabin(35 + i * 2, glow));
        await phase('a show: its light changes', 120, null, (i) => cabin(35, [(i * 8) % 255, 120, 255 - (i * 8) % 255, 1]));
        await phase('a show on a turning car', 120, null, (i) => cabin(35 + i, [(i * 8) % 255, 120, 255 - (i * 8) % 255, 1]));
    }
    console.log(['phase', 'frames', 'mean', 'p95', 'max', 'slow', 'sentKB', 'refused', 'missing', 'between', 'pictures'].join('\t'));
    rows.forEach((r) => console.log(r.join('\t')));
    process.exit(0);
})();

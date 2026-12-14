// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * How much each app costs while its screen shows and while it is hidden (D36: draw only what changed, every app lean).
 * Each app's main.js runs as the build lays it out, with a stand-in head unit (no car answers: the app waits, or with
 * --demo its demo drive runs). For each app:
 *   shown: frames the loop drew in 3 s at the GPU path's pace (a tick every 16 ms), JS ms per frame, bytes per frame,
 *          how many frames were the same as the one before (the renderer drops those, the JS work is spent anyway)
 *   hidden: JS ms spent in 3 s with the screen not shown (timers), and memory
 *
 *   node tools/perf_bench.js [--demo] <app>      (one app a run: its timers keep going until the process ends)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RT = path.join(ROOT, 'kit', 'runtime');
const { Recorder } = require(path.join(RT, 'record'));
// the lib files an app is built with, as tools/build.py lists them (one list)
const LIB = JSON.parse(/^LIB = (\{.*\})$/m.exec(fs.readFileSync(path.join(__dirname, 'build.py'), 'utf8'))[1].replace(/'/g, '"'));

const argv = process.argv.slice(2), DEMO = argv.indexOf('--demo') >= 0;
const ids = argv.filter((a) => !/^--/.test(a));
const APPS = ids.length ? ids : fs.readdirSync(path.join(ROOT, 'apps')).filter((d) => fs.existsSync(path.join(ROOT, 'apps', d, 'app.json')));

function stage(id) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p96perf-'));
    const APP = path.join(ROOT, 'apps', id);
    fs.readdirSync(APP).filter((f) => /\.js(on)?$/.test(f)).forEach((f) => fs.copyFileSync(path.join(APP, f), path.join(dir, f)));
    Object.keys(LIB).forEach((f) => fs.copyFileSync(path.join(ROOT, 'lib', f), path.join(dir, LIB[f])));
    ['garage_car.bin', 'garage_drift.bin'].forEach((n) => {
        const pack = path.join(ROOT, 'renderer', 'prebuilt', n);
        if (fs.existsSync(pack)) fs.symlinkSync(pack, path.join(dir, n));
    });
    fs.mkdirSync(path.join(dir, 'kit'));
    fs.readdirSync(RT).forEach((f) => { if (f !== 'mgu.js') fs.symlinkSync(path.join(RT, f), path.join(dir, 'kit', f)); });
    fs.writeFileSync(path.join(dir, 'kit', 'mgu.js'), 'module.exports = { run: (a) => { global.__p96app = a; } };');
    fs.mkdirSync(path.join(dir, 'data'));
    return dir;
}

async function bench(id) {
    const dir = stage(id);
    global.__p96app = null;
    require(path.join(dir, 'main.js'));
    const app = global.__p96app;
    const store = { demo: DEMO ? 'on' : 'off' };
    const settings = { get: (k) => store[k], set: (k, v) => { store[k] = v; }, onChange() {}, cycle() {} };
    let last = null, renderFn = null, visibleFns = [], shown = false;
    const signals = {
        watch() { return Promise.resolve({ available: false, shutdown() {} }); }, proxy() { return Promise.resolve({}); },
        on() { return Promise.resolve(); }, onAvailable() { return Promise.resolve(); }, call() { return new Promise(() => {}); },
    };
    const ctx = {
        log: { info() {}, warn() {}, error() {} }, settings: settings, signals: signals, dataDir: path.join(dir, 'data'),
        spec: JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', id, 'app.json'), 'utf8')),
        ui: { image: (n, cv) => { last = cv; return Promise.resolve(); }, onClick() {}, onVisible: (f) => { visibleFns.push(f); }, isVisible: () => shown, setText() {} },
        canvas: (w, h) => new Recorder(w, h), loop: (name, fps, fn) => { renderFn = fn; return { kick() {}, stop() {} }; },
        onTab() {}, hideButton() {}, showButton() {}, settingsRow() {}, theme: () => ({}), widget: { onTap() {}, loop() {}, image() {}, onClick() {} },
    };
    // every timer callback timed (setInterval and setTimeout), to see the work done while hidden
    let timerMs = 0;
    const si = global.setInterval, st = global.setTimeout;
    const wrap = (fn) => function () { const t0 = process.hrtime(); try { return fn.apply(this, arguments); } finally { const d = process.hrtime(t0); timerMs += d[0] * 1e3 + d[1] / 1e6; } };
    global.setInterval = (fn, ms) => si(wrap(fn), ms);
    global.setTimeout = (fn, ms) => st(wrap(fn), ms);
    try { await app.start(ctx); } catch (e) { return { id, error: String(e && e.stack || e).split('\n')[0] }; }
    const sleep = (ms) => new Promise((r) => st(r, ms));
    // hidden first
    await sleep(500); timerMs = 0; const memH0 = process.memoryUsage().heapUsed;
    await sleep(3000);
    const hiddenMs = timerMs;
    // shown: the GPU path's pace
    shown = true; visibleFns.forEach((f) => { try { f('MAIN', true); f('DATALOG', true); } catch (e) { /* ok */ } });
    // a second to settle (first frames build the layer caches), then 3 s measured
    for (const warm = Date.now() + 1000; Date.now() < warm;) { if (renderFn) await renderFn(); await sleep(16); }
    let frames = 0, drawMs = 0, bytes = 0, same = 0, prev = null, sent = 0, sentMs = 0;
    const end = Date.now() + 3000;
    while (Date.now() < end) {
        last = null;
        const t0 = process.hrtime();
        if (renderFn) await renderFn();
        const d = process.hrtime(t0);
        const ms = d[0] * 1e3 + d[1] / 1e6;
        drawMs += ms; frames++;
        if (last && last.words) {
            sent++; sentMs += ms;
            const w = last.words(), b = Buffer.from(w.buffer, w.byteOffset, w.byteLength);
            bytes += b.length;
            if (prev && prev.equals(b)) same++;
            prev = Buffer.from(b);
        }
        await sleep(16);
    }
    global.setInterval = si; global.setTimeout = st;
    const mem = process.memoryUsage();
    return { id, ticks: frames, drawn: sent, same, jsMsPerSecond: +(drawMs / 3).toFixed(1), msPerDrawn: sent ? +(sentMs / sent).toFixed(2) : 0, msPerSkipped: frames > sent ? +((drawMs - sentMs) / (frames - sent)).toFixed(3) : 0, kbPerFrame: sent ? +(bytes / sent / 1024).toFixed(1) : 0,
        hiddenMsPerSecond: +(hiddenMs / 3).toFixed(1), heapMB: +(mem.heapUsed / 1048576).toFixed(1), rssMB: +(mem.rss / 1048576).toFixed(1), heapGrowHiddenKB: Math.round((mem.heapUsed - memH0) / 1024), dir };
}

(async () => {
    for (const id of APPS) {
        const r = await bench(id);
        console.log(JSON.stringify(r));
        if (r.dir) fs.rmSync ? fs.rmSync(r.dir, { recursive: true, force: true }) : null;
    }
    process.exit(0);
})();

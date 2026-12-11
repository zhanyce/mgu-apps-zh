// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Records an app as the renderer gets it: its main.js on a stand-in head unit (no car: the demo drive), shown, every
 * page of its menu in turn for a while, each frame sent through the kit's RenderClient into a file
 * (`mgu-render --replay FILE` draws it; with --partial it checks partial redraw against whole frames, pixel for pixel).
 *
 *   node tools/gpu_session.js <app> <out.bin> [frames per page = 40] [pages = 6]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RT = path.join(ROOT, 'kit', 'runtime');
const { Recorder } = require(path.join(RT, 'record'));
const { RenderClient } = require(path.join(RT, 'renderd'));
const LIB = JSON.parse(/^LIB = (\{.*\})$/m.exec(fs.readFileSync(path.join(__dirname, 'build.py'), 'utf8'))[1].replace(/'/g, '"'));

const [id, out, perPageArg, pagesArg] = process.argv.slice(2);
if (!id || !out) { console.error('node tools/gpu_session.js <app> <out.bin> [frames per page]'); process.exit(2); }
const PER_PAGE = Number(perPageArg) || 40;

function stage() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p96gs-'));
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

(async () => {
    const dir = stage();
    require(path.join(dir, 'main.js'));
    const app = global.__p96app;
    const store = { demo: 'on' };
    const settings = { get: (k) => store[k], set: (k, v) => { store[k] = v; }, onChange() {}, cycle() {} };
    let last = null, renderFn = null, tabFn = null;
    const visibleFns = [];
    const signals = {
        watch() { return Promise.resolve({ available: false, shutdown() {} }); }, proxy() { return Promise.resolve({}); },
        on() { return Promise.resolve(); }, onAvailable() { return Promise.resolve(); }, call() { return new Promise(() => {}); },
    };
    const ctx = {
        log: { info() {}, warn() {}, error() {} }, settings: settings, signals: signals, dataDir: path.join(dir, 'data'),
        spec: JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', id, 'app.json'), 'utf8')),
        ui: { image: (n, cv) => { last = cv; return Promise.resolve(); }, onClick() {}, onVisible: (f) => { visibleFns.push(f); }, isVisible: () => true, setText() {} },
        canvas: (w, h) => { const r = new Recorder(w, h); r.chrome = {}; if (process.env.P96_P9) r.p96 = Number(process.env.P96_P9); return r; }, loop: (name, fps, fn) => { renderFn = fn; return { kick() {}, stop() {} }; },
        onTab: (f) => { tabFn = f; }, hideButton() {}, showButton() {}, settingsRow() {}, theme: () => ({}), widget: { onTap() {}, loop() {}, image() {}, onClick() {} },
    };
    await app.start(ctx);
    visibleFns.forEach((f) => { try { f('MAIN', true); f('DATALOG', true); } catch (e) { /* ok */ } });
    const gpu = new RenderClient('p96-session', { info() {}, warn() {} }, { file: out, native: process.env.P96_NATIVE === '1' });
    gpu.connect();
    let placed = false, frames = 0;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const pages = Math.max(1, Number(pagesArg) || 6);
    for (let p = 0; p < pages; p++) {
        if (tabFn && p) { try { tabFn(p); } catch (e) { /* a menu without that page */ } }
        for (let i = 0; i < PER_PAGE; i++) {
            last = null;
            if (renderFn) await renderFn();
            if (last && last.words) {
                if (!placed) {
                    // as the kit places it: the logical frame scaled to the app area's 1600 px width (lib/ui.js ZOOM)
                    const k = last.w < 1600 ? 1600 / last.w : 1;
                    gpu.place({ x: 0, y: 0, w: Math.round(last.w * k), h: Math.round(last.h * k), scale: k, ox: 0, oy: 0 });
                    gpu.show(true); placed = true;
                }
                gpu.frame(last); frames++;
            }
            await sleep(33);
        }
    }
    gpu.close();
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(id + ': ' + frames + ' frames in ' + out);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

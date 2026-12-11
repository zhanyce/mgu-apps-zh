// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Lights' pages on demo values, as PNGs in docs/media/p96_lights (or the folder named): node tools/lights_shots.js [out]
 * With tools/carframe.js preloaded (node -r ./tools/carframe.js) they come in the car's full screen frame.
 */
const fs = require('fs');
const path = require('path');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
const UI = require('../lib/ui');
const P = require('../apps/p96_lights/pages');
const PR = require('../apps/p96_lights/presets');
const PF = require('../apps/p96_lights/profiles');

const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'media', 'p96_lights');
if (!fs.existsSync(out)) fs.mkdirSync(out, { recursive: true });
const st = { page: 'main', tab: 0, topic: 0, settings: Object.assign({}, P.DEFAULTS, { demo: 'on' }), status: 'SIMULATED', statusColor: 'warm', demo: true, now: Date.now() };
const act = new Proxy({}, { get: () => () => {} });
const v = { armed: false, moving: false, presets: PF.inGroup('Party', { mine: [] }), preset: 0, group: 'Party', mineCount: 1, view: null, beat: 13, flash: { pattern: 'both', rate: 'normal' },
    ambient: { scene: { kind: 'solid', upper: { rgb: P.COLOURS[5][1], bright: 80 }, lower: { rgb: P.COLOURS[5][1], bright: 80 } } }, lamps: { running: null } };
function shot(name, set, t) {
    Object.assign(st, { page: 'main' }, set);
    if (global.CF) global.CF.tabs = () => [P.TABS, st.tab, st.page];
    // a new page fades in over 260 ms (lib/ui.js pageFade): draw it once, let the fade and the glides end, draw again
    P.draw(UI.shotRec(Recorder), v, st, t || 0, act);
    const until = Date.now() + 320;
    while (Date.now() < until) P.draw(UI.shotRec(Recorder), v, st, t || 0, act);
    const rec = UI.shotRec(Recorder);
    P.draw(rec, v, st, t || 0, act);
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    fs.writeFileSync(path.join(out, name + '.png'), cv.png(9));
}
v.ambient.lights = require('../apps/p96_lights/lin').sample().concat(Object.keys(require('../apps/p96_lights/lin').PLACES).map((k) => ({ name: require('../apps/p96_lights/lin').PLACES[k][0] })).filter((l) => /Sunroof|seat back|Console|B-pillar|blade/.test(l.name)));
v.carAmbient = 4; v.ambient.n = v.ambient.lights.length;
shot('ambient', { tab: 0 });
v.modes = Object.assign({}, P.MODE_COLOURS, { on: true }); v.mode = 'sport'; v.modesOpen = true; shot('ambient-modes', { tab: 0 }); v.modesOpen = false; v.modes = null;
v.view = { yaw: 35, pitch: 38, roll: 0 }; v.regionColours = { pockets: { rgb: [255, 30, 20], bright: 90 } }; shot('ambient-turned', { tab: 0 }, 1); v.regionColours = {}; v.view = { yaw: 150, pitch: 35, roll: 0 }; v.beat = 0; v.preset = 6; shot('party', { tab: 1 }, 0.25); v.preset = 0; v.beat = 13; v.view = null;
{ const store = { mine: [] }; const m = PF.copy(PF.READY[7], store); Object.assign(v, { presets: store.mine, preset: 0, group: 'mine', edit: true, playing: true, beat: 4 });
    shot('party-edit', { tab: 1 }, 0.25); Object.assign(v, { presets: PF.inGroup('Party', { mine: [] }), preset: 0, group: 'Party', edit: false, playing: false, beat: 13 }); void m; }
v.live = { on: true, rows: [['Left headlight, channel 1', '75 %', true], ['Left headlight, channel 9', '41 %', true], ['Right headlight, channel 1', '75 %', true], ['Body controller outputs on', '6', false]] };
shot('outside', { tab: 2 });
// the coding read (coding.js): reading, then the codes to photograph
v.coding = { state: { running: true, unit: 'Body controller', done: 1700, total: 12291, found: 38 }, list: [{ at: '2026-12-01T16:40:12Z', found: 214 }] };
shot('coding', { page: 'coding', tab: 2 });
v.coding = { state: { running: false, found: 512, dump: { complete: true, units: { 40: { name: 'Body controller', records: {} }, 12: { name: 'Engine unit', records: {} } } } }, saved: 'x',
    list: [{ at: '2026-12-10T08:12:40Z', found: 512 }, { at: '2026-12-10T08:05:02Z', found: 512 }, { at: '2026-12-01T16:40:12Z', found: 214 }],
    changes: [{ unit: '12', name: 'Engine unit', did: '3010', bytes: [{ at: 4, from: '01', to: '00' }] }] };
shot('coding-changes', { page: 'coding', tab: 2 });
v.coding = { state: null, list: [{ at: '2026-12-01T16:40:12Z', found: 214 }], ask: true };
shot('coding-full', { page: 'coding', tab: 2 });
v.coding = { state: null, list: [{ at: '2026-12-01T16:40:12Z', found: 214 }], codes: require('../apps/p96_lights/coding').codesOf({ at: '2026-12-01T16:40:12Z', complete: true, units: { 40: { svk: '0102', records: Object.assign({}, ...Array.from({ length: 200 }, (_, i) => ({ [(0x3000 + i).toString(16).toUpperCase()]: require('crypto').createHash('sha256').update(String(i)).digest('hex').repeat(3) }))) } } }, P.QR_ROOM), page: 0 };
shot('coding-qr', { page: 'coding', tab: 2 });
v.coding = null;
shot('help', { page: 'help', topic: 1 }, 1); shot('settings', { page: 'settings' });
// the GIF: Party playing Welcome, then Ambient breathing
const fr = path.join(out, '..', '..', '..', '.stage', 'lights-frames');
if (!fs.existsSync(fr)) fs.mkdirSync(fr, { recursive: true });
fs.readdirSync(fr).forEach((f) => fs.unlinkSync(path.join(fr, f)));
// the GIF (tools/frames_to_gif.py makes it): the cabin turning on Ambient, then Flow on the turning car, then Disco fading
const flowAt = PF.inGroup('Party', { mine: [] }).findIndex((q) => q.id === 'flow'), discoAt = PF.inGroup('Party', { mine: [] }).findIndex((q) => q.id === 'disco');
const N = 120;
for (let i = 0; i < N; i++) {
    const t = i * 0.08, part = i < 35 ? 0 : i < 90 ? 1 : 2;
    v.view = { yaw: (200 + i * 3) % 360, pitch: 22 + 14 * Math.sin(i / 18), roll: 0 };
    v.ambient.scene.kind = part === 0 ? 'rainbow' : 'solid';
    v.preset = part === 1 ? flowAt : discoAt;
    v.smoothOf = (q) => q.kind === 'flow' || q.id === 'disco';
    const ms = part === 1 ? 150 : 250;
    v.beatF = ((t - (part === 1 ? 35 : 90) * 0.08) * 1000 / ms) % PF.BEATS; if (v.beatF < 0) v.beatF += PF.BEATS;
    v.beat = Math.floor(v.beatF); v.playing = part > 0;
    Object.assign(st, { page: 'main', tab: part ? 1 : 0 });
    if (global.CF) global.CF.tabs = () => [P.TABS, st.tab, st.page];
    const rec = UI.shotRec(Recorder);
    P.draw(rec, v, st, t, act);
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    fs.writeFileSync(path.join(fr, ('000' + i).slice(-4) + '.png'), cv.png(1));
}
console.log('6 pictures in ' + out + ', GIF frames in ' + fr);

'use strict';
/**
 * preview_states.js - Ogni's pages drawn in chosen states (a show running, a test asking, a welcome light read),
 * as PNGs, with the kit's software canvas: for looking at the screens without a car.
 *
 *   node tools/preview_states.js <built stage: dist/ogni> <outDir>
 *
 * The states are made up here (bench only); nothing of this ships.
 */
const fs = require('fs');
const path = require('path');

const stage = path.resolve(process.argv[2] || 'dist/ogni');
const out = path.resolve(process.argv[3] || 'preview');
const js = path.join(stage, 'source', 'javascript');
const UI = require(path.join(js, 'ui.js'));
const C = require(path.join(js, 'catalog.js'));
const FX = require(path.join(js, 'effects.js'));
const W = require(path.join(js, 'welcome.js'));
const { Canvas } = require(path.join(js, 'kit', 'canvas.js'));
const themes = require(path.join(js, 'kit', 'themes.js'));
fs.mkdirSync(out, { recursive: true });

// a G05 whose headlamps are FLM01 (held a side at a time: the strobes' sides), the body controller driven
const units = [C.unitFor(0x40, '0F2680')];
const others = [{ addr: '43', index: '0F2200', name: 'FLM01_L' }, { addr: '44', index: '0F2210', name: 'FLM01_R' }];
const HOLD = { kind: 'flm01', name: 'FLM01', n: 12 };
const lamps = C.lampsFor(units);
const results = { 'fn.high': 'seen', 'fn.fog': 'seen', 'fn.cornerLeft': 'none', 'fn.cornerRight': 'none', 'fn.brake': 'seen' };
const rig = FX.rigOf(lamps, results);
const effects = FX.EFFECTS.map((e) => ({ id: e.id, name: e.name, blurb: e.blurbFor ? e.blurbFor(rig, true) : e.blurb, why: e.needs(rig) }));
const seqs = [
    { id: 1, pairs: [[10, 0], [40, 100], [60, 100], [30, 20]] },
    { id: 2, pairs: [[25, 0], [20, 60], [20, 0], [20, 60], [40, 100]] },
    { id: 4, pairs: [[50, 0], [80, 90], [30, 90]] },
];
const noop = () => null;
const actions = { pick: noop, set: noop, start: noop, stop: noop, test: noop, mark: noop, selectLamp: noop, scan: noop, welcomeRead: noop, welcomeSet: noop, welcomeExport: noop };

function base(page) {
    return {
        page, running: null, note: 'Ready', noteKind: 'dim', why: null, scanned: true,
        checks: [['Allowed in Settings (parked, private ground)', true], ['Selector in P', true], ['Standing still (speed 0)', true], ['Diagnostic link', true], ['No "Stop all"', true]],
        lit: [], prefs: { effect: 'police', speed: 'normal', seconds: 30, pwm: 60 }, ask: null, effects,
        lamps, lampList: lamps.map((l) => ({ id: l.id, label: l.label, unit: l.unit, kind: l.kind, showable: l.showable, support: l.support, result: results[l.id] || null })),
        selLamp: 3, scanning: false, testWhy: null, track: { on: false, accepted: false, active: false, lamps: [] }, litShow: new Set(), guardSnap: { speed: 0, stage: 'P', selection: 'P' },
        scan: { at: Date.now(), units: units.map((u) => ({ addr: C.hex2(u.addr), name: u.name, support: u.support })), others, fnRead: null, hold: HOLD },
        trace: [
            { addr: 0x40, req: '10 03', res: '50 03 00 32 01 F4', ms: 180 }, { addr: 0x43, req: '10 03', res: '50 03 00 32 01 F4', ms: 210 },
            { addr: 0x44, req: '10 03', res: '50 03 00 32 01 F4', ms: 190 }, { addr: 0x43, req: '22 D6 67', res: '62 D6 67 00 00 00 00 32 50 ...', ms: 220 },
            { addr: 0x44, req: '31 01 30 00 00 00 00 00 32 50 ...', res: '71 01 30 00', ms: 230 }, { addr: 0x40, req: '2E D5 42 00 05 00 0A', res: '6E D5 42', ms: 180 },
            { addr: 0x40, req: '2E D5 42 00 05 00 0A', res: '6E D5 42', ms: 170 },
        ],
        welcome: { sides: {}, view: {}, reading: false, speed: 1, peak: 100, mirror: false, note: null, noteKind: 'dim' },
        remote: { url: 'http://172.16.222.97:18930/?t=3ad1e525ddbc4138', listening: true, error: null,
            helper: { ready: true, running: true, error: null, version: '0.1.1', packets: 214 }, wifi: '172.16.222.97', uplink: null, phones: 1,
            seen: { n: 37, at: 1000 - 2000, last: 'answered' } },
    };
}

function shot(name, v, now) {
    const t = themes.theme('m_tricolour'), cv = new Canvas(1600, 520);
    cv.clear(t.bg);
    UI.draw(cv, t, v, actions, now || 1000);
    const f = path.join(out, name + '.png');
    fs.writeFileSync(f, cv.png());
    console.log(f);
}

let v = base(0);
v.running = 'show'; v.note = 'Police on'; v.noteKind = 'ok'; v.litShow = new Set(['fn.high@L']);
shot('1-show-running', v);
v = base(0); v.litShow = new Set(['fn.high', 'fn.fog']); v.prefs.effect = 'updown';
shot('2-show-ready', v);
v = base(1); v.ask = { id: lamps[3].id, label: lamps[3].label }; v.note = 'What did you see? ' + lamps[3].label; v.noteKind = 'ok'; v.litShow = new Set([lamps[3].id]);
shot('3-lights-ask', v);
v = base(2);
v.welcome.sides = { L: { seqs, unit: 'FLM02X_L', at: Date.now() }, R: { seqs: W.transform(seqs, { speed: 0.75 }), unit: 'FLM02X_R', at: Date.now() } };
v.welcome.view = { L: seqs, R: W.transform(seqs, { speed: 0.75 }) };
v.welcome.note = 'Read and kept as a backup (2 files in the app\'s folder).'; v.welcome.noteKind = 'ok';
shot('4-welcome-read', v, 1400);
shot('5-phone', base(3));
v = base(3);
v.remote.helper = { ready: false, running: false, version: null, packets: null,
    error: 'ogni-net not running: restart the head unit once after installing (Store: Restart head unit)' };
v.remote.phones = 0; v.remote.seen = { n: 0, at: 0, last: null }; v.remote.uplink = { iface: 'wlan1', router: '172.20.10.1' };
shot('5b-phone-no-port', v);
v = base(0); v.track = { on: true, accepted: false, active: false, lamps: [] }; v.why = 'Accept the track mode disclaimer first';
shot('7-track-ask', v);
v = base(0); v.track = { on: true, accepted: true, active: true, lamps: ['High beam', 'Front fog lights', 'Cornering light left', 'Cornering light right'] };
v.running = 'show'; v.note = 'Strobe on (track mode)'; v.noteKind = 'ok'; v.prefs.effect = 'strobe';
const trackRig = FX.rigOf(lamps, results, true);
v.effects = FX.EFFECTS.map((e) => ({ id: e.id, name: e.name, blurb: e.blurbFor ? e.blurbFor(trackRig, false) : e.blurb, why: e.needs(trackRig) }));
v.litShow = new Set(['fn.high']);
shot('8-track-running', v);
shot('6-car', base(4));

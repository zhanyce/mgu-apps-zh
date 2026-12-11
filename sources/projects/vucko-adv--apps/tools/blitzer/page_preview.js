'use strict';
/**
 * page_preview.js - Blitzer's centre-screen page (apps/blitzer/page.js) drawn to PNGs, as the kit plays it back
 * without the GPU renderer: each tab, in the states that matter. Runs the built app (dist/blitzer: build it first, or
 * let the bench build it).
 *
 *   node tools/blitzer/page_preview.js [out folder]     -> drive_clear.png, drive_cam.png, drive_road.png,
 *                                                          drive_nogps.png, cameras.png, settings_*.png
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const JS = path.join(ROOT, 'dist', 'blitzer', 'source', 'javascript');
const OUT = process.argv[2] || path.join(ROOT, 'dist', 'blitzer-page');
const { Recorder, play } = require(path.join(JS, 'kit', 'record'));
const { Canvas } = require(path.join(JS, 'kit', 'canvas'));
const { theme } = require(path.join(JS, 'kit', 'themes'));
const Page = require(path.join(JS, 'page'));
const Cams = require(path.join(JS, 'cams'));
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'blitzer', 'app.json'), 'utf8'));

const values = {};
spec.settings.forEach((s) => { values[s.key] = s.default; });
let shot = null;
const ctx = {
    spec,
    log: { info() {}, warn: console.log, error: console.log },
    theme: (() => { const t = Object.assign({}, theme()); return () => t; })(),
    settings: { get: (k) => values[k], set: (k, v) => { values[k] = v; }, item: (k) => spec.settings.find((s) => s.key === k), onChange() {} },
    canvas: (w, h) => new Recorder(w, h),
    loop: () => ({ kick() {} }),
    ui: { image: (name, r) => { shot = r; return Promise.resolve(); } },
};
const db = new Cams(require(path.join(JS, 'kit', 'pack')).open(path.join(JS, 'packs')), ctx.log);
db.around(44.66, 20.2);
const pos = { fix: null, sources: [], scanned: { interfaces: 2140, hits: 9, ifaces: ['x'], text: 'de.bmw.infotainment.navigation.Positioning\n    fields.currentPosition.wgs84.latitude' },
    sourceLines: () => pos.sources.map((s, i) => (i ? '  ' : '> ') + s + (i ? ': nothing yet' : ': sending, moving')) };
const app = { view: null, pos, db, warned: 0, kmh: (f) => f.kmh, sound: { lines: () => ['Audio: ready', 'Last sound:', '  playFile: {}'] } };
const page = new Page(ctx, app);
page.start();

fs.mkdirSync(OUT, { recursive: true });
function save(name) {
    page.render();
    const c = new Canvas(shot.w, shot.h);
    play(shot.words(), c);
    fs.writeFileSync(path.join(OUT, name + '.png'), c.png());
    console.log(name + '.png');
}
const live = (src) => { pos.fix = { lat: 44.66, lon: 20.2, t: Date.now(), kmh: 112, src }; };

pos.sources = ['Positioning.currentPosition', 'Gnss.gnssData'];
pos.fix = null;
save('drive_nogps');
live('Positioning.currentPosition');
save('drive_clear');
app.cr = { quarantined: 'its layers restarted the cluster 3 times' };
save('drive_blocked');
app.cr = null;
app.view = { mode: 'cam', kind: 'fixed', limit: 100, d: 640, kmh: 112, over: true, key: 'c1' };
app.warned = 3;
save('drive_cam');
app.view = { mode: 'road', ref: 'A2', to: 'Lajkovac', from: 'Ub', limit: 130, avg: 124, remain: 3800, len: 12700, kmh: 128, over: false, key: 'r1' };
save('drive_road');
// (0.8.0) a speed bump, and a weak GPS
app.view = { mode: 'cam', kind: 'bump', limit: null, d: 180, kmh: 38, over: false, key: 'b1' };
save('drive_bump');
app.view = null;
app.quality = () => ({ level: 'weak', hz: 0.4, age: 1800, jumps: 2, line: '0.4 fixes/s · last 1.8 s ago · 2 jumps this minute' });
save('drive_weak');
app.quality = null;
page.openTab(1); save('cameras');
page.openTab(2);
[0, 1, 2, 3, 4, 5, 6].forEach((g) => { page.group = g; save('settings_' + g); });
// (0.8.0) the cluster's badge for the new kinds, and the HUD's warning
const badge = require(path.join(JS, 'badge'));
[['badge_bump', { mode: 'cam', kind: 'bump', d: 180, kmh: 38, key: 'b' }], ['badge_school', { mode: 'cam', kind: 'school', d: 240, kmh: 45, key: 's' }]].forEach(([n, v]) => {
    const c = new Canvas(badge.W, badge.H); badge.draw(c, v, 'sr'); fs.writeFileSync(path.join(OUT, n + '.png'), c.png()); console.log(n + '.png');
});
[['hud_cam', { mode: 'cam', kind: 'fixed', limit: 50, d: 350, kmh: 62, over: true, key: 'c' }], ['hud_red', { mode: 'cam', kind: 'red', d: 200, kmh: 40, key: 'r' }], ['hud_section', { mode: 'section', limit: 100, avg: 96, remain: 3000, len: 5000, key: 'x' }]].forEach(([n, v]) => {
    const c = new Canvas(badge.HW, badge.HH); badge.drawHud(c, v, 'sr'); fs.writeFileSync(path.join(OUT, n + '.png'), c.png()); console.log(n + '.png');
});

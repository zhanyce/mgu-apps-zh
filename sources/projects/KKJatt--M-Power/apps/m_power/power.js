'use strict';
/**
 * power.js - horsepower and torque on two large dials, boost under and between them, the gear at the top right,
 * and under it a manual's shifter. Two things light up: the two large dials near their end, and wheelspin (effects.js).
 */
const dial = require('./dial');
const { Pen } = require('./pen');
const { Recorder } = require('./kit/record');
const { backdrop, demoTag } = require('./backdrop');
const { shifter } = require('./shifter');
const fx = require('./effects');

/** Where the gauges are: { hp, torque, boost: { x, y, r }, gear: { x, y, size }, gate: { x, y, w, h } (the shifter's middle), slip: { x, y, k }, demo: { x, y, size } } in the page's pixels. */
function layout(L) {
    const three = (cx, cy, k) => ({ hp: { x: cx - 520 * k, y: cy, r: 376 * k }, torque: { x: cx + 520 * k, y: cy, r: 376 * k }, boost: { x: cx, y: cy + 164 * k, r: 132 * k }, slip: { x: cx, y: cy - 274 * k, k: k * 1.6 } });
    if (L.id8) {
        // as large as the height allows (a scale is open at the bottom, so it is less high than wide), the boost gauge
        // in the gap under and between them
        const tall = L.h > 800, k = tall ? 1.2 : 1;
        return Object.assign(three(L.w / 2, Math.round(L.h / 2 + 62 * k), k), { gear: { x: L.w - (tall ? 184 : 240), y: tall ? 352 : 296, size: 330 }, gate: { x: L.w - (tall ? 184 : 240), y: tall ? 530 : 470, w: tall ? 300 : 330, h: tall ? 250 : 240 }, demo: { x: 66, y: tall ? 121 : 72, size: 36 } });
    }
    // iDrive 7: the dials right of BMW's back arrow and under its status corner, the gear in the free side on the right
    const k = Math.min(1, L.h / 636);
    return Object.assign(three(L.left + (L.w - L.left) * 0.44, 401 * k, 0.835 * k), { gear: { x: L.w - 132 * k, y: 330 * k, size: 270 * k }, gate: { x: L.w - 132 * k, y: 468 * k, w: 216 * k, h: 170 * k }, demo: { x: L.left + 36, y: 56, size: 30 } });
}

const cache = {};
/** The faces, recorded once for a theme, a place and a set of ranges. */
function faces(p, t, L, G, D) {
    const cv = p.cv, key = [t.name, L.w, L.h, L.left, p.ox, p.oy, p.k, D.hp, D.torque, D.boost, cv.textScale, cv.w].join();
    if (cache.key !== key) {
        const r = new Recorder(cv.w, cv.h, { textScale: cv.textScale }), q = new Pen(r, p.ox, p.oy, p.k);
        dial.face(q.at(G.hp.x, G.hp.y, G.hp.r / 100), t, { max: D.hp });
        dial.face(q.at(G.torque.x, G.torque.y, G.torque.r / 100), t, { max: D.torque });
        dial.face(q.at(G.boost.x, G.boost.y, G.boost.r / 100), t, { max: D.boost, small: true });
        cache.key = key; cache.rec = r;
    }
    cv.append(cache.rec);
}

const whole = (v) => (v === null ? '--' : String(Math.round(v)));
const unsigned = (s) => (/^-0\.0+$/.test(s) ? s.slice(1) : s);
function texts(d) {
    return { hp: whole(d.hp), torque: whole(d.torque), boost: d.boost === null ? '--' : unsigned(d.boost.toFixed(d.units.places('psi'))), gear: d.gear === null ? '--' : d.gear };
}

/**
 * shown: { hp, torque, boost } how far each scale is filled (null: no reading); peaks: { hp, torque, boost }
 * live: { now, heat 0..1 (horsepower), heatT (torque), slip 0..1, moving, knob } what moves by itself (main.js); left out: nothing does
 */
function power(p, t, d, L, shown, peaks, live) {
    const A = live || { now: 0, heat: 0, slip: 0, moving: false, knob: null };
    const G = layout(L), D = d.dials, s = texts(d);
    backdrop(p, t, L);
    const pen = (g) => p.at(g.x, g.y, g.r / 100);
    fx.slipping(p, t, A.slip, d.slip === undefined ? null : d.slip, A.now, G.slip, L, A.moving);
    fx.glow(pen(G.hp), A.heat, A.moving ? A.now : 0); fx.glow(pen(G.torque), A.heatT || 0, A.moving ? A.now : 0);
    faces(p, t, L, G, D);
    dial.hands(pen(G.hp), t, { max: D.hp, value: shown.hp, number: s.hp, unit: d.units.name('hp').toUpperCase(), peak: peaks.hp });
    if (shown.hp !== null) fx.hot(pen(G.hp), A.heat, A.moving ? A.now : 0, dial.A0, dial.angle(shown.hp, D.hp), dial.A1);
    dial.hands(pen(G.torque), t, { max: D.torque, value: shown.torque, number: s.torque, unit: d.units.metric ? 'Nm' : 'LB-FT', peak: peaks.torque });
    if (shown.torque !== null) fx.hot(pen(G.torque), A.heatT || 0, A.moving ? A.now : 0, dial.A0, dial.angle(shown.torque, D.torque), dial.A1);
    dial.hands(pen(G.boost), t, { max: D.boost, small: true, value: shown.boost, number: s.boost, unit: d.units.name('psi').toUpperCase(), peak: peaks.boost });
    if (d.box === 'M') shifter(p.at(G.gate.x, G.gate.y, 1), t, G.gate.w, G.gate.h, s.gear, A.knob);
    const g = G.gear, none = s.gear === '--';
    p.text(s.gear, g.x, g.y - (none ? g.size * 0.12 : 0), none ? g.size * 0.5 : g.size, none ? t.dim : t.text, { font: none ? 'num' : 'gear', align: 'center' });
    if (d.demo) demoTag(p, t, G.demo.x, G.demo.y, G.demo.size);
}

/** Which gauge is at x, y (the page's pixels): 'hp', 'torque', 'boost' or null. */
function gaugeAt(L, x, y) {
    const G = layout(L), hit = (g) => (x - g.x) * (x - g.x) + (y - g.y) * (y - g.y) < g.r * g.r;
    return hit(G.boost) ? 'boost' : hit(G.hp) ? 'hp' : hit(G.torque) ? 'torque' : null;
}

module.exports = { power, layout, texts, gaugeAt };

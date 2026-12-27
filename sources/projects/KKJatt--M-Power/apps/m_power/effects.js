'use strict';
/**
 * effects.js - Power's two alarms: the horsepower and torque dials close to their end, and the driven wheels spinning.
 *
 * The first follows the Dodge Viper's rpm gauge, which glows red and lights its emblem as the engine nears its limit: here the
 * dial glows red, its band runs hot, and M's three stripes light up under the number. Torque glows along with horsepower, as the two rarely peak together (main.js). Both only ever follow the car's own readings.
 */
const { withAlpha } = require('./kit/canvas');
const { ID } = require('./pictures');

const HOT = [0.86, 0.95];                   // the dial starts to glow at this part of it, and is at its hottest at that
const RED = '#ff2a1c', AMBER = '#ffb000', M = ['#6cc5f0', '#2a5bd7', '#ff2a1c'];
const clamp = (x) => Math.max(0, Math.min(1, x));

/** How hot a dial filled to this part (0..1) is: 0..1 */
const heatOf = (part) => (part === null ? 0 : clamp((part - HOT[0]) / (HOT[1] - HOT[0])));
/** On to a goal (0..1) in dt ms: up fast, away slower. */
const warm = (was, goal, dt) => { const v = was + (goal - was) * (1 - Math.exp(-dt / (goal > was ? 70 : 220))); return Math.abs(goal - v) < 0.01 ? goal : v; };
/** A beat between 0 and 1, every ms */
const beat = (now, ms) => 0.5 - 0.5 * Math.cos(now / ms * 2 * Math.PI);

/** Behind the dial (radius 100 round 0,0). */
function glow(p, heat, now) {
    if (!(heat > 0)) return;
    const b = beat(now, 340);
    p.alpha(heat * (0.62 + 0.38 * b)); p.image(ID.hot, -150, -150, 300, 300); p.alpha(1);
}
/** Over the dial: the filled part from a0 to a1 (degrees), hot; rings running off it at its hottest; the three stripes. */
function hot(p, heat, now, a0, a1, end) {
    if (!(heat > 0)) return;
    const b = beat(now, 340);
    if (a1 > a0 + 0.3) p.arc(0, 0, 93.5, 100, a0, a1, withAlpha(RED, heat));
    if (a1 > a0 + 14) p.arc(0, 0, 93.5, 100, a1 - 12, a1, withAlpha('#ffffff', heat * (0.35 + 0.5 * b)));
    p.arc(0, 0, 102, 103.4, a0, end, withAlpha(RED, heat * (0.5 + 0.5 * b)));
    if (heat > 0.9) [0, 0.5].forEach((o) => { const f = (now / 620 + o) % 1; p.arc(0, 0, 104 + f * 9, 105 + f * 9, a0, end, withAlpha(RED, (1 - f) * 0.55)); });
    // one after the other as it gets hotter, then all of them beating
    M.forEach((c, i) => {
        const on = clamp(heat * 3 - i) * (heat > 0.9 ? 0.6 + 0.4 * b : 1), x = -13.5 + i * 9.5, y = 41, h = 11, w = 6.6, s = 4.4;
        if (on > 0) p.quad([[x + s, y], [x + s + w, y], [x + w, y + h], [x, y + h]], withAlpha(c, on));
    });
}

/**
 * The wheels spinning: a car seen from behind that swings, its two tire marks running away under it, and amber light from both
 * sides in turn. on: 0..1 (it comes and goes softly); G: { x, y, k } its place; L: the page. moving: Animations
 */
function slipping(p, t, on, amount, now, G, L, moving) {
    if (!(on > 0)) return;
    const T = moving ? now : 0, b = beat(T, 420), side = L.h * 1.3;
    p.alpha(on * (moving ? 0.25 + 0.6 * b : 0.5)); p.image(ID.amber, L.left - side * 0.62, L.h * 0.5 - side * 0.5, side, side);
    p.alpha(on * (moving ? 0.25 + 0.6 * (1 - b) : 0.5)); p.image(ID.amber, L.w - side * 0.38, L.h * 0.5 - side * 0.5, side, side);
    p.alpha(1);
    const q = p.at(G.x, G.y, G.k), c = (a) => withAlpha(AMBER, a * on), swing = moving ? Math.sin(T / 130) : 0.4;
    // the marks: from the tires down, waving, running and fading
    const N = 14, H = 7.4, wave = (i) => Math.sin(i * 0.62 - T / 95) * (2 + i * 0.95) + swing * 5;
    for (let i = 0; i < N; i++) {
        const y = 4 + i * H, a = 1 - i / N;
        if ((i + Math.floor(T / 55)) % 5 === 0 && moving) continue;
        [-1, 1].forEach((s) => { const x0 = s * 30 + wave(i), x1 = s * 30 + wave(i + 1); q.quad([[x0 - 6, y], [x0 + 6, y], [x1 + 6, y + H * 0.86], [x1 - 6, y + H * 0.86]], c(a)); });
    }
    // the car, leaning with it: roof, body, tires
    const lean = (x, y) => [x + swing * (5 + (y + 20) * -0.12), y + x * swing * 0.07], box = (pts, a) => q.quad(pts.map((v) => lean(v[0], v[1])), c(a));
    box([[-24, -52], [24, -52], [33, -31], [-33, -31]], 1);
    box([[-41, -31], [41, -31], [43, -8], [-43, -8]], 1);
    box([[-39, -8], [-22, -8], [-22, 4], [-39, 4]], 1); box([[22, -8], [39, -8], [39, 4], [22, 4]], 1);
    // (window and tail lights: holes in it)
    const hole = (pts) => q.quad(pts.map((v) => lean(v[0], v[1])), withAlpha(t.bg1, on));
    hole([[-19, -47], [19, -47], [25, -34], [-25, -34]]); hole([[-37, -26], [-21, -26], [-21, -20], [-37, -20]]); hole([[21, -26], [37, -26], [37, -20], [21, -20]]);
    if (amount !== null) q.text('WHEELSPIN', 0, 131, 19, c(1), { font: 'bold', align: 'center', spacing: 1.5 });
}

module.exports = { heatOf, warm, glow, hot, slipping, HOT };

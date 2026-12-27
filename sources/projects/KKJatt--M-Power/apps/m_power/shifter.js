'use strict';
/**
 * shifter.js - a manual's six speed gate, small, under the gear on Power: the knob stands where the lever is.
 * The gate as BMW has it: reverse at the far left, up; 1, 3 and 5 up, 2, 4 and 6 down.
 * Only the gear the car tells moves it (gear.js). None known: the gate alone, dimmed.
 */
const { withAlpha } = require('./kit/canvas');

// column 0..3 from the left, row -1 up, 0 the middle, 1 down
const PLACE = { R: [0, -1], 1: [1, -1], 2: [1, 1], 3: [2, -1], 4: [2, 1], 5: [3, -1], 6: [3, 1], N: [1.5, 0] };
const TRAVEL_MS = 90;                       // from the middle to a gear, and from one gate to the next

/** The knob a little further on its way (dt ms): out of its gear, along the middle, into the next. was: { x, y } or null */
function travel(was, gear, dt) {
    const to = PLACE[gear];
    if (!to) return null;
    if (!was) return { x: to[0], y: to[1] };
    let x = was.x, y = was.y, left = dt / TRAVEL_MS;
    const go = (from, goal) => { const d = goal - from, s = Math.min(Math.abs(d), left); left -= s; return from + (d < 0 ? -s : s); };
    if (Math.abs(x - to[0]) > 1e-6) { y = go(y, 0); if (Math.abs(y) < 1e-6) x = go(x, to[0]); }
    if (Math.abs(x - to[0]) < 1e-6) y = go(y, to[1]);
    return { x, y };
}

/** In a box w wide and h high round 0,0. knob: travel()'s, or null */
function shifter(p, t, w, h, gear, knob) {
    const cx = (c) => (c - 1.5) * w * 0.27, reach = h * 0.25, wide = w * 0.024, on = !!PLACE[gear];
    const line = t.edge || t.ring, size = h * 0.17, at = h * 0.45;
    p.rect(cx(0) - wide / 2, -wide / 2, cx(3) - cx(0) + wide, wide, line);
    // (beside the middle one, not over it: the line is see-through)
    [0, 1, 2, 3].forEach((c) => { p.rect(cx(c) - wide / 2, -reach, wide, reach - wide / 2, line); if (c) p.rect(cx(c) - wide / 2, wide / 2, wide, reach - wide / 2, line); });
    Object.keys(PLACE).forEach((g) => {
        if (g === 'N') return;
        const q = PLACE[g], here = g === gear;
        p.text(g, cx(q[0]), q[1] * at + size * 0.36, here ? size * 1.15 : size, here ? t.text : withAlpha(t.dim, on ? 0.75 : 0.45), { font: g === 'R' || here ? 'bold' : 'num', align: 'center' });
    });
    if (!knob) return;
    const x = cx(knob.x), y = knob.y * reach;
    p.rect(x - wide / 2, Math.min(0, y), wide, Math.abs(y), t.arc);
    p.circle(x, y, w * 0.052, t.arc); p.circle(x, y, w * 0.03, t.needle || t.text);
}

module.exports = { shifter, travel, PLACE };

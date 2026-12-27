'use strict';
/**
 * data.js - everything the car tells, on one page, in five blocks side by side: the engine as bars, three short lists,
 * and the tires as they stand on the car with the g forces between them.
 * iDrive 8 has the width for a label and its number on one line; iDrive 7 puts the number under its label.
 */
const { commas } = require('./units');
const { backdrop, demoTag } = require('./backdrop');

// (the number font has every digit equally wide, so numbers stand still as they change; it has no letters: P, R, N)
const fontOf = (v) => (/[A-Z]/.test(v) ? 'bold' : 'num');
const SMALL = { font: 'label' };
const RPM = 8000, G_END = 1.2;              // the ends of the engine speed's bar and of the g circle
const BARS = ['rpm', 'hp', 'torque', 'boost'];

const none = (v) => v === null || v === undefined;
const num = (v, n) => (none(v) ? '--' : v.toFixed(n || 0).replace(/^-(0(\.0+)?)$/, '$1'));
const clock = (m) => (none(m) ? '--' : Math.floor(m / 60) + ':' + ('0' + Math.round(m % 60)).slice(-2));

/** The page's words. A row: [label, value, unit, small print after the label] */
function texts(d) {
    const U = d.units, n = (u) => U.name(u), w = (u, v) => num(v, U.places(u)), g = !none(d.gLong) && !none(d.gLat), m = d.gMost, F = '\u00b0F';
    return {
        blocks: [
            { name: 'ENGINE', rows: [['Engine speed', num(none(d.rpm) ? null : Math.round(d.rpm / 10) * 10), 'rpm'], ['Horsepower', w('hp', d.hp), n('hp')], ['Torque', w('lb-ft', d.torque), n('lb-ft')], ['Boost', w('psi', d.boost), n('psi')], ['Engine load', num(d.load), '%']] },
            { name: 'TEMPERATURES', rows: [['Engine oil', num(d.oil), n(F)], ['Coolant', num(d.coolant), n(F)], ['Intake air', num(d.intake), n(F)], ['Outside', num(d.outside), n(F)], ['Air pressure', w('psi', d.air), n('psi')]] },
            { name: 'DRIVING', rows: [['Speed', num(d.speed), n('mph')], ['Gear', d.gear === null ? '--' : d.gear, ''], ['G force', num(g ? Math.sqrt(d.gLong * d.gLong + d.gLat * d.gLat) : null, 2), 'g'], ['Highest G', num(m && m.seen ? m.all : null, 2), 'g'], ['Driving time', clock(d.time), 'h']] },
            { name: 'FUEL AND BATTERY', rows: [['Fuel', w('gal', d.fuel), n('gal')], ['Range', num(d.range), n('mi')], ['Average', w('mpg', d.avg), n('mpg')], ['Odometer', commas(num(d.odo)), n('mi')], ['Battery', num(d.volts, 1), 'V']] },
        ],
        tires: [0, 1, 2, 3].map((i) => { const t = d.tires && d.tires[i] || { p: null, t: null }; return { p: w('psi tire', t.p), t: none(t.t) ? '--' : num(t.t) + n(F) }; }),
        unit: n('psi tire'),
        most: ['up', 'down', 'left', 'right'].map((k) => num(m && m.seen ? m[k] : null, 2)),
    };
}

/** The sizes for this screen, in its own pixels: blocks: [{ x, w }]; a block's rows start at top and are step apart. */
function layout(L) {
    const place = (x, gap, ws) => ws.map((w) => { const b = { x, w }; x += w + gap; return b; });
    if (L.id8) {
        const tall = L.h > 800, blocks = place(60, 60, [640, 450, 420, 460, 550]);
        return { blocks, gap: 60, head: tall ? 128 : 62, top: tall ? 160 : 86, step: tall ? 136 : 113, line: true, label: 32, size: tall ? 58 : 54, unit: 27, name: 28, foot: tall ? 40 : 14, bar: tall ? 18 : 15 };
    }
    // iDrive 7: right of the back arrow, under the status corner
    const k = Math.min(1, L.h / 636), x = L.left + 26, f = (L.w - x - 26 - 4 * 28) / 1690;
    return { blocks: place(x, 28, [400, 285, 285, 310, 410].map((w) => w * f)), gap: 28, head: 112 * k, top: 130 * k, step: 98 * k, line: false, label: 24 * k, size: 46 * k, unit: 24 * k, name: 23 * k, foot: 10 * k, bar: 11 * k };
}

/** Where the g circle is: { x, y, r } */
function circle(L) {
    const G = layout(L), b = G.blocks[4], h = G.step * 5 - G.foot;
    return { x: b.x + b.w / 2, y: G.top + h * 0.5, r: Math.min(b.w * 0.29, h * 0.3) };
}

function head(p, t, G, b, name) {
    p.text(name, b.x, G.head, G.name, t.text, { font: 'bold', spacing: 2 });
    p.rect(b.x, G.head + G.name * 0.56, b.w, 2, t.edge);
}

/** A label and its number at y (the row's top); drop: how far the number sits above the row's middle, for a bar under it. */
function row(p, t, G, b, y, r, drop) {
    const c = r[1] === '--' ? t.dim : t.text, base = G.line ? y + G.step / 2 + G.size * 0.36 - drop : y + G.label * 1.15;
    const lw = p.text(r[0], b.x, base - (G.line ? 4 : 0), G.label, t.dim, SMALL);
    if (r[3]) p.text(r[3], b.x + lw + 9, base - (G.line ? 4 : 0), G.label * 0.66, t.dim, SMALL);
    if (G.line) {
        // the units stand in a column of their own, so the numbers end under one another
        const uw = 100, wide = p.width(r[2], G.unit, SMALL), room = uw - 12;
        p.text(r[2], b.x + b.w - room, base, wide > room ? G.unit * room / wide : G.unit, t.dim, SMALL);
        p.text(r[1], b.x + b.w - uw, base, G.size, c, { font: fontOf(r[1]), align: 'right' });
    } else {
        const vy = base + G.size * (drop ? 0.88 : 0.95);
        p.text(r[2], b.x + p.text(r[1], b.x, vy, G.size, c, { font: fontOf(r[1]) }) + G.unit * 0.4, vy, G.unit, t.dim, SMALL);
    }
}

/** A bar from 0 to 1 (null: no reading), its scale's quarters, and the peak's mark. */
function bar(p, t, x, y, w, h, v, peak) {
    p.rect(x, y, w, h, t.ring);
    if (!none(v) && v > 0.002) p.rect(x, y, w * Math.min(1, v), h, t.arc);
    for (let i = 1; i < 4; i++) p.rect(x + w * i / 4 - 1, y, 2, h, t.bg1);
    if (!none(peak) && peak > 0.002) p.rect(x + w * Math.min(1, peak) - 2, y - 5, 4, h + 10, t.peak);
}

/** The four tires as seen from above, front at the top: the pressure large, the temperature under it. */
function tires(p, t, G, b, s) {
    const h = G.step * 5 - G.foot, tw = b.w * 0.066, th = h * 0.2;
    s.tires.forEach((q, i) => {
        const left = i % 2 === 0, y = G.top + (i > 1 ? h - th : h * 0.03), text = b.w * 0.2, tx = left ? b.x + text : b.x + b.w - text - tw;
        p.round(tx, y, tw, th, tw * 0.3, t.ring);
        const align = left ? 'right' : 'left', ox = left ? tx - b.w * 0.03 : tx + tw + b.w * 0.03, mid = y + th / 2;
        p.text(q.p, ox, mid + G.size * 0.08, G.size, q.p === '--' ? t.dim : t.text, { font: 'num', align });
        p.text(q.t, ox, mid + G.size * 0.08 + G.label * 1.2, G.label * 0.94, t.dim, { font: 'label', align });
    });
}

/** The g circle: up is pulling away, down braking, left and right the bends; rings at 0.5 and 1 g, the highest each way at its end. */
function force(p, t, G, c, s, dot) {
    const at = (g) => c.r * g / G_END;
    [1, 0.5].forEach((g) => p.arc(c.x, c.y, at(g) - 2.5, at(g), 0, 360, t.ring));
    p.rect(c.x - c.r, c.y - 1, 2 * c.r, 2, t.ring); p.rect(c.x - 1, c.y - c.r, 2, 2 * c.r, t.ring);
    const z = G.label * 0.94, o = (align) => ({ font: 'num', align }), ink = (v) => (v === '--' ? t.dim : t.text);
    p.text(s.most[0], c.x, c.y - c.r - z * 0.45, z, ink(s.most[0]), o('center'));
    p.text(s.most[1], c.x, c.y + c.r + z * 1.15, z, ink(s.most[1]), o('center'));
    p.text(s.most[2], c.x - c.r - z * 0.4, c.y + z * 0.36, z, ink(s.most[2]), o('right'));
    p.text(s.most[3], c.x + c.r + z * 0.4, c.y + z * 0.36, z, ink(s.most[3]), o('left'));
    if (!dot) return;
    const l = Math.sqrt(dot.x * dot.x + dot.y * dot.y), f = l > G_END ? G_END / l : 1, x = c.x - at(dot.x * f), y = c.y - at(dot.y * f), q = c.r * 0.085;
    p.line(c.x, c.y, x, y, q * 0.6, t.arc);
    p.circle(x, y, q, t.needle);
}

/** What the bars and the dot show for these readings: rpm, hp, torque, boost as parts of their scales, g left and up. */
function goals(d) {
    const D = d.dials, part = (v, end) => (none(v) ? null : Math.max(0, Math.min(1, v / end)));
    return { rpm: part(d.rpm, RPM), hp: part(d.hp, D.hp), torque: part(d.torque, D.torque), boost: part(d.boost, D.boost), gx: none(d.gLat) || none(d.gLong) ? null : d.gLat, gy: none(d.gLat) || none(d.gLong) ? null : d.gLong };
}

/** hands: goals(), gliding; peaks: { hp, torque, boost } in the units shown */
function data(p, t, d, L, hands, peaks) {
    const s = texts(d), G = layout(L), D = d.dials;
    backdrop(p, t, L);
    G.blocks.forEach((b, i) => {
        if (i) p.rect(b.x - G.gap / 2, G.top, 1.5, G.step * 5 - G.foot, t.edge);
        const list = s.blocks[i];
        head(p, t, G, b, list ? list.name : 'TIRES AND G');
        if (!list) return;
        list.rows.forEach((r, k) => {
            const y = G.top + k * G.step, key = i === 0 && BARS[k];
            if (k) p.rect(b.x, y, b.w, 1.5, t.edge);
            row(p, t, G, b, y, r, key ? G.bar * 0.95 : 0);
            if (key) bar(p, t, b.x, y + G.step - G.bar * (G.line ? 1.75 : 1.5), b.w, G.bar, hands[key], none(peaks[key]) ? null : peaks[key] / D[key]);
        });
    });
    const b = G.blocks[4];
    p.text(s.unit, b.x + b.w, G.head, G.unit, t.dim, { font: 'label', align: 'right' });
    tires(p, t, G, b, s);
    force(p, t, G, circle(L), s, none(hands.gx) ? null : { x: hands.gx, y: hands.gy });
    if (d.demo) { if (L.id8) demoTag(p, t, b.x + b.w * 0.62, G.head, 30, 'center'); else demoTag(p, t, G.blocks[0].x, 56, 30); }
}

/** What is at x, y to hold for a new start of its peak: 'g', 'hp', 'torque', 'boost' or null. */
function gaugeAt(L, x, y) {
    const c = circle(L), G = layout(L), b = G.blocks[0], k = Math.floor((y - G.top) / G.step);
    if ((x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) < c.r * c.r) return 'g';
    return x >= b.x && x <= b.x + b.w && k > 0 && k < 4 ? BARS[k] : null;
}

module.exports = { data, texts, layout, goals, circle, gaugeAt };

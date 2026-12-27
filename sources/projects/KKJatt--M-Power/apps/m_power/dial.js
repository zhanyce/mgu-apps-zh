'use strict';
/**
 * dial.js - a gauge that is only its scale: a band that fills up to the reading, ticks and numbers inside it, the number
 * large in the middle. The end of the filled part is the reading; a thin mark across the band is the highest one.
 * Drawn at a radius of 100 (the band's outer edge) round 0,0 (pen.js at()), so all three gauges are one family.
 */
const { withAlpha } = require('./kit/canvas');

const A0 = -132, A1 = 132;
const IN = 93.5, OUT = 100;                 // the band
const FOOT = 100 * Math.cos((180 - A1) * Math.PI / 180) + 2;       // how far down it reaches: open at the bottom
const rad = (d) => d * Math.PI / 180;
const at = (r, a) => [Math.sin(rad(a)) * r, -Math.cos(rad(a)) * r];
/** The angle of value v on a scale from 0 to max; past the end it rests at the end. */
const angle = (v, max) => A0 + (A1 - A0) * Math.max(0, Math.min(1, v / max));

/** The steps of a scale: { major, minor } so that it reads easily. */
function steps(max, small) {
    if (small) return max <= 5 ? { major: 0.5, minor: 0.1 } : { major: 10, minor: 2.5 };       // bar, psi
    const major = max <= 250 ? 25 : max <= 400 ? 50 : max <= 1000 ? 100 : max <= 2000 ? 200 : 500;
    return { major, minor: major / 5 };
}

/** The parts that stay as they are: the empty band, ticks, numbers. o: { max, small } */
function face(p, t, o) {
    const s = steps(o.max, o.small), inside = o.small ? 87.5 : 89.5;
    p.arc(0, 0, IN, OUT, A0, A1, t.ring);
    // the end is always written, also when it is no round number (Settings): the last round one makes room for it
    const n = Math.floor(o.max / s.minor + 1e-6), marks = [];
    for (let i = 0; i <= n; i++) marks.push(i * s.minor);
    if (o.max - marks[n] > 1e-6) { if (o.max - marks[n] < s.minor * 0.5) marks.pop(); marks.push(o.max); }
    marks.forEach((v) => {
        const a = angle(v, o.max), end = v === marks[marks.length - 1], big = end || Math.abs(v / s.major - Math.round(v / s.major)) < 1e-6;
        const q = at(inside - (big ? (o.small ? 9 : 8) : (o.small ? 4.5 : 3.5)), a), e = at(inside, a);
        p.line(q[0], q[1], e[0], e[1], big ? (o.small ? 1.9 : 1.1) : (o.small ? 1.1 : 0.6), big ? t.tick : withAlpha(t.tick, 0.5));
        if (big && (end || o.max - v >= s.major * 0.6)) {
            const c = at(o.small ? 61 : 70, a), size = o.small ? (s.major < 1 ? 15 : 17) : 9.6;
            p.text(s.major < 1 && v % 1 ? v.toFixed(1) : String(Math.round(v)), c[0], c[1] + size * 0.36, size, t.num, { font: 'num', align: 'center' });
        }
    });
}

/** The parts that move. o: { max, small, value (what the band shows) or null, number (text), unit, peak or null } */
function hands(p, t, o) {
    const off = o.value === null, a = angle(off ? 0 : o.value, o.max);
    if (!off && a > A0 + 0.3) p.arc(0, 0, IN, OUT, A0, a, t.arc);
    if (o.peak !== null && o.peak !== undefined && o.peak > 0) {
        const pa = angle(o.peak, o.max), q = at(IN - 2.5, pa), e = at(OUT + 2.5, pa);
        p.line(q[0], q[1], e[0], e[1], o.small ? 2.6 : 1.3, t.peak);
    }
    // a minus hangs out on the left, so the digits stay where they are
    const minus = /^-\d/.test(o.number), digits = minus ? o.number.slice(1) : o.number, F = { font: 'num' };
    const size = o.small ? 46 : 45, y = o.small ? 15 : 13, c = off ? t.dim : t.text;
    const max = o.small ? 88 : 96, wd = p.width(digits, size, F), fit = wd > max ? size * max / wd : size;
    const w = p.width(digits, fit, F), base = y - (size - fit) * 0.36;
    p.text(digits, 0, base, fit, c, { font: 'num', align: 'center' });
    if (minus) p.text('-', -w / 2, base, fit, c, { font: 'num', align: 'right' });
    const us = o.small ? 15 : 9.6, uy = o.small ? 42 : 31;
    p.text(o.unit, 0, uy, us, t.dim, { font: 'bold', align: 'center', spacing: o.small ? 1 : 0.8 });
}

module.exports = { face, hands, angle, steps, A0, A1, FOOT };

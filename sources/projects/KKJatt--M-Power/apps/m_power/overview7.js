'use strict';
/**
 * overview7.js - Overview for iDrive 7's screen: its own arrangement of the same readings. The car stands on the left
 * beside BMW's back arrow, everything there is to read is on the right, in two columns that share their rows.
 */
const { backdrop, demoTag } = require('./backdrop');
const { texts, reading, mpgBar, title, flush, car } = require('./overview');

const H = 636;                      // the page's height it is laid out for; a lower one gets all of it smaller
const A = -976, B = -500;           // the two columns, from the screen's right side
const scale = (L) => Math.min(1, L.h / H);

/** The car's place: in the middle between the back arrow and the readings. */
function spot(L, pics) {
    const pic = pics.has.car7, k = scale(L), w = 748 * k;
    return pic ? { x: Math.round(L.left + (L.w + (A - 30) * k - L.left - w) / 2), y: Math.round((L.h - w * pic.h / pic.w) / 2 + 16 * k), w, h: w * pic.h / pic.w } : null;
}

function compact(p, t, d, L, pics, fx) {
    const s = Object.assign(texts(d), { part: fx.part }), r = p.at(L.w, 0, scale(L));
    backdrop(p, t, L);
    const c = spot(L, pics);
    if (c) car(p, t, c.x, c.y, c.w, pics.has.car7, pics.has.lights7, fx.lights);

    // (all of it under BMW's status corner)
    flush(r, 'M POWER', A, 116, 32, t.text, { font: 'bold', spacing: 3 });
    if (d.demo) demoTag(r, t, B - 60, 116, 30, 'right');
    title(r, t, A, 186, 52, s, 60);
    reading(r, t, B, 116, s.u.avg, s.avg, '', 72, 70);
    mpgBar(r, t, B, 203, 434, 8, s);

    reading(r, t, A, 312, 'VEHICLE SPEED', s.speed, s.u.speed, 104, 92);
    reading(r, t, B, 312, 'GEAR', s.gear, '', 104, 92);
    reading(r, t, A, 490, 'ENGINE OIL', s.oil, s.u.oil, 72, 70);
    reading(r, t, B, 490, 'ESTIMATED RANGE', s.range, s.u.way, 72, 70);
}

/** The headlights alone, where they are on the page: while the rest is still dark. */
function lightsOnly(p, t, L, pics, a) {
    const c = spot(L, pics), li = pics.has.lights7;
    if (c && li && a > 0) { p.alpha(a); p.image(li.id, c.x, c.y, c.w, c.h); p.alpha(1); }
}
module.exports = { compact, lightsOnly };

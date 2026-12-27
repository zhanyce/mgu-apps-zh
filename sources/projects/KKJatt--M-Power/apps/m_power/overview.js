'use strict';
/**
 * overview.js - the car at a glance: the car in the middle, its name, speed and oil on the left, the car's average MPG
 * with the MPG of right now as a bar, gear and range on the right. The arrangement follows the Overview of bdangal/g80-apps (a look, not its code).
 * Everything on a side starts at one edge, and the two sides share their rows: speed with gear, oil with range.
 *
 *   wide(pen, theme, data, L, pics, fx)   L: { w, h, id8, left }; fx: { lights 0..1 while it lights up, part: the bar }
 */
const fonts = require('./kit/fonts');
const { ID } = require('./pictures');
const { backdrop, demoTag } = require('./backdrop');

const int = (v) => (v === null || v === undefined ? '--' : String(Math.round(v)));
const MOST = { us: 40, metric: 25 };                  // the end of the MPG bar, in mpg and in L/100 km
const LABEL = { font: 'bold', spacing: 1 };

/** The texts of the page (main.js draws again only when one changes). */
function texts(d) {
    const most = d.units.metric ? MOST.metric : MOST.us;
    return {
        name: d.name, box: d.box === 'M' ? 'MANUAL' : d.box === 'A' ? 'AUTOMATIC' : '',
        speed: int(d.speed), oil: int(d.oil), range: int(d.range), avg: d.avg === null || d.avg === undefined ? '--' : d.avg.toFixed(d.units.places('mpg')),
        gear: d.gear === null ? '--' : d.gear,
        part: d.instant === null || d.instant === undefined ? null : Math.min(1, d.instant / most), most,
        u: { speed: d.units.name('mph'), oil: d.units.name('\u00b0F'), way: d.units.name('mi'), avg: 'AVERAGE ' + d.units.name('mpg').toUpperCase() },
    };
}

/**
 * A text whose first letter's own edge is at x (letters stand a little inside their box, the more the larger they are).
 * Every number is moved as far as one that starts with a 0, so it stands still when its first digit changes. -> its width
 */
function flush(p, s, x, y, size, c, o) {
    const f = fonts.get((o && o.font) || 'label', size, s), g = f && f.glyphs[(/^\d/.test(s) ? '0' : s).codePointAt(0)], in_ = g ? (g[4] + 1) * size / f.size : 0;
    return p.text(s, x - in_, y, size, c, o) - in_;
}

/** A label over its number; y: the label's baseline, y + gap: the number's. */
function reading(p, t, x, y, label, value, unit, size, gap) {
    const font = /[A-Z]/.test(value) ? 'bold' : 'num';                // (the number font has no letters: P, R, N)
    flush(p, label, x, y, 30, t.dim, LABEL);
    const w = flush(p, value, x, y + gap, size, value === '--' ? t.dim : t.text, { font });
    if (unit) p.text(unit, x + w + size * 0.2, y + gap, Math.max(34, size * 0.36), t.dim, { font: 'label' });
}

/** The MPG of right now as a bar, plain and gray (s.part, gliding: main.js); empty while the car says nothing. */
function mpgBar(p, t, x, y, w, h, s) {
    p.rect(x, y, w, h, t.ring);
    if (s.part !== null && s.part > 0) p.rect(x, y, w * s.part, h, t.tick);
    flush(p, '0', x, y + h + 28, 24, t.dim, { font: 'label' });
    p.text('INSTANT', x + w / 2, y + h + 28, 22, t.dim, { font: 'bold', align: 'center', spacing: 1 });
    p.text(String(s.most), x + w, y + h + 28, 24, t.dim, { font: 'label', align: 'right' });
}

/** What the car is: its name, and under it, small, the transmission. */
function title(p, t, x, y, gap, s, size) {
    flush(p, s.name, x, y, size, t.text, { font: 'bold', spacing: 1 });
    if (s.box) flush(p, s.box, x, y + gap, 30, t.dim, { font: 'bold', spacing: 1 });
}

function car(p, t, x, y, w, pic, lights, on) {
    const h = w * pic.h / pic.w;
    // the light behind it, so the matte black stands out
    p.alpha(t.lightA); p.image(ID.light, x - w * 0.42, y - h * 0.44, w * 1.84, h * 1.75); p.alpha(1);
    p.alpha(t.lightA * 0.8); p.image(ID.light, x + w * 0.02, y - h * 0.32, w * 0.96, h * 0.95); p.alpha(1);
    p.image(pic.id, x, y, w, h);
    if (lights && on > 0) { p.alpha(on); p.image(lights.id, x, y, w, h); }
    p.alpha(1);
}

/** Sizes and places: the page's normal height, or the whole screen (more height: all of it larger, nothing stretched). */
function layout(L) {
    // k: the two sides' scale; car: the picture's width; bar: the right side's width, its right edge as far in as the left's
    return L.h > 800 ? { k: 1.22, car: 1060, carY: 128, mid: L.w / 2, bar: 574 } : { k: 1, car: 864, carY: 62, mid: L.w / 2, bar: 640 };
}
const SIDE = 66;

function wide(p, t, d, L, pics, fx) {
    const s = Object.assign(texts(d), { part: fx.part }), M = layout(L), k = M.k, oy = Math.max(0, Math.round((L.h - 676 * k) / 2));
    backdrop(p, t, L);
    const l = p.at(0, oy, k), r = p.at(L.w, oy, k), x = SIDE, q = -SIDE - M.bar;
    const pic = (k > 1 && pics.has.full8) || pics.has.car8;
    if (pic) car(p, t, M.mid - M.car / 2, M.carY, M.car, pic, pics.has.lights8, fx.lights);

    flush(l, 'M POWER', x, 72, 38, t.text, { font: 'bold', spacing: 3 });
    title(l, t, x, 166, 64, s, 76);
    reading(l, t, x, 330, 'VEHICLE SPEED', s.speed, s.u.speed, 118, 104);
    reading(l, t, x, 530, 'ENGINE OIL', s.oil, s.u.oil, 84, 80);

    reading(r, t, q, 72, s.u.avg, s.avg, '', 84, 94);
    mpgBar(r, t, q, 192, M.bar, 10, s);
    reading(r, t, q, 330, 'GEAR', s.gear, '', 118, 104);
    reading(r, t, q, 530, 'ESTIMATED RANGE', s.range, s.u.way, 84, 80);
    if (d.demo) demoTag(r, t, -SIDE, 72, 36, 'right');
}

/** The headlights alone, where they are on the page: while the rest is still dark. */
function lightsOnly(p, t, L, pics, a) {
    const M = layout(L), pic = pics.has.car8, li = pics.has.lights8;
    if (!pic || !li || !(a > 0)) return;
    p.alpha(a); p.image(li.id, M.mid - M.car / 2, M.carY, M.car, M.car * pic.h / pic.w); p.alpha(1);
}

module.exports = { lightsOnly, wide, texts, reading, mpgBar, title, flush, car };

'use strict';
/**
 * badge.js - the warning drawn on the cluster: a W x H RGBA picture (straight alpha) of the view alerts.js or roads.js
 * gives, in the look the user picked on Dec 3 2026 (cluster-design/blitzer/warnings: make.js and its SVGs).
 *
 *   draw(canvas, view, lang) -> the canvas, drawn
 *   key(view, lang)          -> a string that changes only when the picture would (distance in 10 m / 0.1 km steps)
 *
 * A capsule of graphite glass with a thin rim; the kind's colour only in the rim, the label, the bar and the flash:
 * amber a camera, red over the limit (the rim glows, the overspeed in a chip), orange a red-light camera, violet a
 * place for mobile cameras (a dashed rim: maybe there), teal a section (marked, or a motorway's junction to junction,
 * with the road's shield). Left, the pod: the limit as the road sign, or the kind's glyph. Right, the label, the big
 * number and its unit, and the bar: for a camera it empties toward it, for a section it fills to the end, the car a dot.
 * The kit's fonts have no Č Ć Š Ž Đ: words go plain on the cluster (plain()).
 */
const W = 560, H = 132, R = H / 2, PX = 70, PY = 66, X = 150, BX1 = W - 40;
const C = { glass0: [23, 27, 33, 240], glass1: [15, 18, 22, 240], text: [242, 244, 247, 255], dim: [154, 163, 174, 255],
    track: [255, 255, 255, 31], pod: [29, 35, 43, 255], amber: [255, 176, 0, 255], red: [255, 59, 48, 255],
    orange: [255, 122, 26, 255], violet: [160, 123, 255, 255], teal: [34, 199, 184, 255], sign: [227, 32, 27, 255],
    white: [255, 255, 255, 255], ink: [17, 17, 17, 255], shield: [10, 122, 61, 255] };
const WORDS = {
    sr: { fixed: 'RADAR', mobile: 'MOBILNI RADAR · MOGUC', red: 'SEMAFOR · KAMERA', unknown: 'KAMERA', section: 'PROSECNA BRZINA', over: 'USPORI', to: 'DO PETLJE', still: 'jos', bump: 'LEZECI POLICAJAC', school: 'SKOLA · DECA' },
    en: { fixed: 'SPEED CAMERA', mobile: 'MOBILE CAMERA · MAYBE', red: 'RED-LIGHT CAMERA', unknown: 'CAMERA', section: 'AVERAGE SPEED', over: 'SLOW DOWN', to: 'TO', still: '', bump: 'SPEED BUMP', school: 'SCHOOL ZONE' },
};
const words = (lang) => WORDS[lang] || WORDS.sr;
const plain = (s) => String(s).replace(/[ČĆ]/g, 'C').replace(/[čć]/g, 'c').replace(/Š/g, 'S').replace(/š/g, 's').replace(/Ž/g, 'Z').replace(/ž/g, 'z').replace(/Đ/g, 'Dj').replace(/đ/g, 'dj');
const alpha = (c, a) => [c[0], c[1], c[2], Math.round(c[3] * a)];

function distText(d, step) {
    // (0.5.0) 50 m steps: every step is a new picture for the cluster; (0.6.2) 10 m when the cluster writes the number
    // itself (a text layer)
    const k = step || 50;
    return d < 1000 ? Math.max(0, Math.round(d / k) * k) + ' m' : (Math.round(d / 100) / 10).toFixed(1) + ' km';
}
/** the number and its unit apart, for the big readout */
function distParts(d, step) { const s = distText(d, step).split(' '); return [s[0], s[1]]; }

function key(v, lang) {
    if (!v) return '';
    const over = v.over && v.mode === 'cam' && v.limit ? Math.round(v.kmh - v.limit) : 0;
    return ident(v, lang) + '|' + [over,
        v.mode === 'cam' ? distText(v.d) : Math.round(v.avg) + '|' + distText(v.remain) + '|' + Math.round(20 * frac(v))].join('|');
}

/** (0.5.0) what the warning is, without its numbers: while it stays, only LIVE (the number, the chip, the bar) changes */
function ident(v, lang) {
    return v ? [lang, v.key, v.mode, v.kind, v.limit, v.over ? 1 : 0, v.ref, v.to].join('|') : '';
}
/** the part of the picture the numbers and the bar are in: x, y, w, h */
const LIVE = { x: X - 10, y: 48, w: W - 20 - (X - 10), h: 76 };
/** (0.6.2) the bar's part alone (with the section's dot), when the numbers are text layers */
const BAR = { x: X - 10, y: 104, w: BX1 - X + 20, h: 20 };
/** (0.6.2) the bar's length in whole pixels (and where its dot is): it changes the picture only when this does */
function barKey(v) { return Math.round((BX1 - X) * frac(v)); }

/**
 * (0.6.2) The texts that change while a warning stays, as the cluster's text layers draw them: { num, unit, chip,
 * remain }, each { str, x, y (the baseline), size, font, color, align } or null. draw() with { texts: false } leaves
 * them out of the picture (the chip's pill stays: it is there while over). c measures the number, for the unit's place.
 */
function texts(c, v, lang, step) {
    const w = words(lang), s = style(v, w), acc = s.acc;
    const [num, unit] = v.mode === 'cam' ? distParts(v.d, step) : [String(Math.round(v.avg)), 'km/h'];
    const nw = c.textWidth(num, 62, { font: 'num', literal: true });
    const T = { num: { str: num, x: X, y: 98, size: 62, font: 'num', color: v.mode !== 'cam' && v.over ? acc : C.text, align: 'left' },
        unit: { str: unit, x: X + nw + 8, y: 98, size: 26, font: 'label', color: C.dim, align: 'left' }, chip: null, remain: null };
    if (v.mode === 'cam' && v.over && v.limit) T.chip = { str: '+' + Math.max(1, Math.round(v.kmh - v.limit)), x: W - 102, y: 87, size: 28, font: 'bold', color: C.white, align: 'center' };
    else if (v.mode !== 'cam') T.remain = { str: plain((w.still ? w.still + ' ' : '') + distText(v.remain)), x: BX1, y: 98, size: 24, font: 'label', color: C.dim, align: 'right' };
    return T;
}

/** the bar: a camera's empties toward it (full at 1 km), a section's fills to its end */
function frac(v) {
    if (v.mode === 'cam') return Math.max(0, Math.min(1, v.d / 1000));
    return v.len > 0 ? Math.max(0, Math.min(1, 1 - v.remain / v.len)) : 0;
}

/** what colour, label and pod a view gets */
function style(v, w) {
    if (v.over) return { acc: C.red, glow: true, label: v.mode === 'cam' ? w.over : w.section };
    if (v.mode === 'road' || v.mode === 'section') return { acc: C.teal, label: w.section };
    if (v.kind === 'red') return { acc: C.orange, label: w.red, glyph: 'light' };
    if (v.kind === 'mobile') return { acc: C.violet, label: w.mobile, dash: true, glyph: v.limit ? null : 'mobile' };
    // (0.8.0) a speed bump and a school zone: the warning triangle's look, yellow
    if (v.kind === 'bump') return { acc: C.amber, label: w.bump, glyph: 'bump' };
    if (v.kind === 'school') return { acc: C.amber, label: w.school, glyph: 'school' };
    return { acc: C.amber, label: v.limit ? w.fixed : w.unknown, glyph: v.limit ? null : 'camera' };
}

// the rim, dashed: dashes along the straight edges and the round ends
function dashedRim(c, col) {
    const dash = 10, gap = 7, y0 = 3, y1 = H - 3, r = R - 3;
    for (let x = R; x < W - R; x += dash + gap) { const e = Math.min(x + dash, W - R); c.line(x, y0, e, y0, 2.5, col); c.line(x, y1, e, y1, 2.5, col); }
    const step = (dash + gap) / (Math.PI * r) * 180, len = dash / (Math.PI * r) * 180;
    for (let a = 180; a < 360; a += step) c.arc(R, R, r - 1.25, r + 1.25, a, Math.min(a + len, 360), col);
    for (let a = 0; a < 180; a += step) c.arc(W - R, R, r - 1.25, r + 1.25, a, Math.min(a + len, 180), col);
}

// the flash: Blitzer's mark, at the label row's right end
function flash(c, x, y, col) {
    // the SVG's path in three convex pieces: the top, the middle bar, the point
    c.convex([[x + 7, y], [x + 11, y], [x + 7, y + 9], [x, y + 13]], col);
    c.convex([[x, y + 13], [x + 7, y + 9], [x + 13, y + 9], [x + 6, y + 13]], col);
    c.convex([[x + 6, y + 13], [x + 13, y + 9], [x + 2, y + 24]], col);
}

function pod(c, v, s) {
    if (!s.glyph && v.limit) {
        c.circle(PX, PY, 48, C.sign);
        c.circle(PX, PY, 37, C.white);
        const t = String(v.limit);
        c.text(t, PX, PY + 15, t.length > 2 ? 36 : 44, C.ink, { font: 'bold', align: 'center', literal: true });
        return;
    }
    c.circle(PX, PY, 49, s.acc);
    c.circle(PX, PY, 47, C.pod);
    if (s.glyph === 'light') {
        c.roundRect(PX - 17, PY - 39, 34, 78, 11, C.dim);
        c.roundRect(PX - 16, PY - 38, 32, 76, 10, [11, 13, 16, 255]);
        c.circle(PX, PY - 22, 9, C.red);
        c.circle(PX, PY, 9, [90, 69, 19, 255]);
        c.circle(PX, PY + 22, 9, [18, 61, 37, 255]);
    } else if (s.glyph === 'bump' || s.glyph === 'school') {
        // a warning triangle: red rim, white inside, the bump's hump or two children
        c.convex([[PX, PY - 36], [PX + 38, PY + 28], [PX - 38, PY + 28]], C.sign);
        c.convex([[PX, PY - 22], [PX + 26, PY + 21], [PX - 26, PY + 21]], C.white);
        if (s.glyph === 'bump') {
            // the road and the hump on it
            c.roundRect(PX - 20, PY + 13, 40, 4, 2, C.ink);
            const hump = [];
            for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; hump.push([PX - 11 * Math.cos(a), PY + 14 - 9 * Math.sin(a)]); }
            c.convex(hump, C.ink);
        } else {
            [[-7, 0], [7, 3]].forEach(([dx, dy]) => {
                c.circle(PX + dx, PY - 6 + dy, 3.5, C.ink);
                c.roundRect(PX + dx - 3, PY - 1 + dy, 6, 12, 2, C.ink);
                c.roundRect(PX + dx - 3, PY + 10 + dy, 2, 6, 1, C.ink);
                c.roundRect(PX + dx + 1, PY + 10 + dy, 2, 6, 1, C.ink);
            });
        }
    } else if (s.glyph === 'mobile') {
        // a radar gun and its waves
        c.convex([[PX - 24, PY + 20], [PX - 10, PY - 6], [PX - 2, PY - 6], [PX - 14, PY + 20]], C.text);
        c.convex([[PX - 10, PY - 6], [PX + 12, PY - 6], [PX + 6, PY + 4], [PX - 15, PY + 4]], C.text);
        c.arc(PX + 4, PY - 4, 16, 20, 0, 90, s.acc, { round: true });
        c.arc(PX + 4, PY - 4, 28, 32, 0, 90, alpha(s.acc, 0.6), { round: true });
    } else {
        // a camera
        c.roundRect(PX - 26, PY - 15, 52, 34, 7, C.text);
        c.roundRect(PX - 10, PY - 23, 20, 9, 3, C.text);
        c.circle(PX, PY + 2, 11, C.pod);
        c.circle(PX, PY + 2, 6, s.acc);
    }
}

function draw(c, v, lang, opts) {
    const withTexts = !opts || opts.texts !== false;
    const w = words(lang), s = style(v, w), acc = s.acc;
    c.clear([0, 0, 0, 0]);
    // the glow round an over-the-limit badge: the rim drawn wide and faint, then narrower and stronger
    if (s.glow) [[14, 0.10], [10, 0.16], [6, 0.24]].forEach(([g, a]) => c.strokeRoundRect(6 - g / 2 + 3, 6 - g / 2 + 3, W - 12 + g - 6, H - 12 + g - 6, R - 4, g, alpha(acc, a)));
    c.card(2, 2, W - 4, H - 4, R - 2, [[0, C.glass0], [1, C.glass1]]);
    if (s.dash) dashedRim(c, acc); else c.strokeRoundRect(2, 2, W - 4, H - 4, R - 2, s.glow ? 3.5 : 2.5, acc);
    pod(c, v, s);
    flash(c, W - 52, 21, acc);

    // the label row: a motorway's shield and where to, or what it is
    if (v.mode === 'road') {
        c.roundRect(X, 16, 52, 28, 6, C.white);
        c.roundRect(X + 2, 18, 48, 24, 5, C.shield);
        c.text(v.ref, X + 26, 38, 22, C.white, { font: 'bold', align: 'center', literal: true });
        if (v.to) c.text(plain(w.to + ' ' + v.to).toUpperCase(), X + 64, 38, 22, acc, { font: 'label', literal: true, spacing: 1.5 });
    } else {
        c.text(plain(s.label), X, 38, 22, acc, { font: 'label', literal: true, spacing: 1.5 });
    }

    // the big number: metres to the camera, or the average; its unit after it
    // the chip: how far over (its pill; the number in it is a text)
    if (v.mode === 'cam' && v.over && v.limit) c.roundRect(W - 150, 58, 96, 40, 20, acc);
    if (withTexts) {
        const T = texts(c, v, lang);
        ['num', 'unit', 'chip', 'remain'].forEach((n) => { const t = T[n]; if (t) c.text(t.str, t.x, t.y, t.size, t.color, { font: t.font, align: t.align, literal: true }); });
    }

    // the bar
    const f = frac(v), bw = BX1 - X;
    c.roundRect(X, 110, bw, 8, 4, C.track);
    if (f > 0.01) c.roundRect(X, 110, Math.max(8, bw * f), 8, 4, acc);
    if (v.mode !== 'cam') { c.circle(X + bw * f, 114, 8.5, acc); c.circle(X + bw * f, 114, 5.5, C.white); }
    return c;
}

/** the view's colour (the rim's), as #rrggbb, for the page around it */
function accent(v) {
    const c = style(v, WORDS.en).acc;
    return '#' + c.slice(0, 3).map((x) => ('0' + x.toString(16)).slice(-2)).join('');
}

/**
 * (0.8.0) The HUD's warning: the pod (the limit as the road sign, or the kind's glyph) and the distance beside it, no
 * card (black is clear on the HUD); the number red while over. HW x HH; hudKey: what changes its picture.
 */
const HW = 300, HH = 132;
function hudKey(v, lang) {
    if (!v) return '';
    return [lang, v.key, v.mode, v.kind, v.limit, v.over ? 1 : 0, v.mode === 'cam' ? distText(v.d) : Math.round(v.avg)].join('|');
}
function drawHud(c, v, lang) {
    const w = words(lang), s = style(v, w);
    c.clear([0, 0, 0, 0]);
    if (v.mode === 'cam') pod(c, v, s);
    else {
        c.circle(PX, PY, 49, s.acc);
        c.circle(PX, PY, 41, C.pod);
        c.text('AVG', PX, PY + 9, 24, C.text, { font: 'bold', align: 'center', literal: true });
    }
    const [num, unit] = v.mode === 'cam' ? distParts(v.d) : [String(Math.round(v.avg)), 'km/h'];
    c.text(num, 140, 86, 56, v.over ? C.red : C.text, { font: 'num', literal: true });
    c.text(unit, 140 + c.textWidth(num, 56, { font: 'num', literal: true }) + 6, 86, 24, C.dim, { font: 'label', literal: true });
    return c;
}

module.exports = { draw, key, ident, texts, barKey, LIVE, BAR, W, H, distText, plain, accent, HW, HH, hudKey, drawHud };

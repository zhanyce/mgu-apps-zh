'use strict';
/**
 * hudart.js - the HUD bracket's drawing (docs/mockups/hud-m-style.html: bracket, gearBlock, sq) with the kit
 * Canvas's quad, line, fillRect and text only (the GPU Recorder has the same): the static image layer sent to the HUD
 * (output.js). Node 8.
 *
 * b = geom.bracket(...) (scene px, already placed and sized). Every function maps a scene point (x, y) to
 * (dx + x * k, dy + y * k). No speed, unit or line: the stock HUD shows the speed under our art.
 * 0.4.7: the boost and oil gauges and the HEAT SOAK mark (drawGauges, drawSoakMark: g = geom.gauges(...), design units placed
 * by g.ox, g.oy, g.k), with the letters they need, squared on the digits' 1 x 1.6 grid (lower case on 0.55 to 1.6).
 */
const GLYPHS = {
    0: '0 0,1 0,1 1.6,0 1.6,z', 1: '.05 .34,.5 0,.5 1.6', 2: '0 0,1 0,1 .8,0 .8,0 1.6,1 1.6', 3: '0 0,1 0,1 1.6,0 1.6|.3 .8,1 .8',
    4: '.72 1.6,.72 0,0 1.04,1 1.04', 5: '1 0,0 0,0 .78,1 .78,1 1.6,0 1.6', 6: '1 0,0 0,0 1.6,1 1.6,1 .78,0 .78',
    7: '0 0,1 0,1 .2,.36 1.6', 8: '0 0,1 0,1 1.6,0 1.6,z|0 .8,1 .8', 9: '1 .82,0 .82,0 0,1 0,1 1.6,0 1.6',
    // the selector letters (0.4.1), squared like the digits: P, R (P plus a leg), N
    P: '0 1.6,0 0,1 0,1 .8,0 .8', R: '0 1.6,0 0,1 0,1 .8,0 .8|.45 .8,1 1.6', N: '0 1.6,0 0,1 1.6,1 0',
    // the gauges' letters (0.4.7): psi, the degree mark (\u00b0) F, HEAT SOAK
    p: '0 1.8,0 .55,1 .55,1 1.6,0 1.6', s: '1 .55,0 .55,0 1.075,1 1.075,1 1.6,0 1.6', i: '.5 .55,.5 1.6|.5 -.2,.5 -.05',
    F: '1 0,0 0,0 1.6|0 .8,.8 .8', H: '0 0,0 1.6|1 0,1 1.6|0 .8,1 .8', E: '1 0,0 0,0 1.6,1 1.6|0 .8,.8 .8',
    A: '0 1.6,0 0,1 0,1 1.6|0 .85,1 .85', T: '0 0,1 0|.5 0,.5 1.6', S: '1 0,0 0,0 .8,1 .8,1 1.6,0 1.6',
    O: '0 0,1 0,1 1.6,0 1.6,z', K: '0 0,0 1.6|1 0,0 .8,1 1.6', '\u00b0': '0 0,.5 0,.5 .5,0 .5,z',
};
// gauge text advances (share of a glyph's width); a space draws nothing
const ADV = { 1: 0.55, i: 0.55, '\u00b0': 0.5, ' ': 0.6 };
const GLYPH = {};
Object.keys(GLYPHS).forEach((c) => {
    GLYPH[c] = GLYPHS[c].split('|').map((s) => s.split(',').map((p) => (p === 'z' ? p : p.split(' ').map(Number))));
});

/** Squared stroke digits centred on (x, y) (scene px): the mockups' sq(). */
function digits(cv, str, x, y, h, color, wide, sw, dx, dy, k) {
    const u = h / 1.6, wd = u * wide, gap = 0.42 * u;
    const adv = (c) => (c === '1' ? 0.55 : 1) * wd;
    let total = -gap;
    for (let i = 0; i < str.length; i++) total += adv(str[i]) + gap;
    let cx = x - total / 2;
    for (let i = 0; i < str.length; i++) {
        (GLYPH[str[i]] || []).forEach((stroke) => {
            let first = null, prev = null;
            stroke.forEach((p) => {
                const q = p === 'z' ? first : [cx + p[0] * wd, y - h / 2 + p[1] * u];
                if (prev) cv.line(dx + prev[0] * k, dy + prev[1] * k, dx + q[0] * k, dy + q[1] * k, sw * k, color);
                if (!first) first = q;
                prev = q;
            });
        });
        cx += adv(str[i]) + gap;
    }
}

/** Width (design units) of a gauge string's glyph boxes and gaps; T = hudStyles.gauges.text. */
function textWidth(str, T) {
    const u = T.h / 1.6, wd = u * T.wide, gap = T.gapU * u;
    let w = -gap;
    for (let i = 0; i < str.length; i++) w += (ADV[str[i]] || 1) * wd + gap;
    return w;
}

/** A gauge string: ink starting at x (align 'left'), ending at x ('right') or centred on x; cap top yt; P maps a design point. */
function text(cv, str, x, yt, T, color, align, P, k) {
    const u = T.h / 1.6, wd = u * T.wide, gap = T.gapU * u, w = textWidth(str, T);
    let cx = align === 'left' ? x + T.sw / 2 : align === 'right' ? x - T.sw / 2 - w : x - w / 2;
    for (let i = 0; i < str.length; i++) {
        (GLYPH[str[i]] || []).forEach((stroke) => {
            let first = null, prev = null;
            stroke.forEach((p) => {
                const q = p === 'z' ? first : [cx + p[0] * wd, yt + p[1] * u];
                if (prev) { const a = P(prev), b = P(q); cv.line(a[0], a[1], b[0], b[1], T.sw * k, color); }
                if (!first) first = q;
                prev = q;
            });
        });
        cx += (ADV[str[i]] || 1) * wd + gap;
    }
}

/** '#rrggbb' x f (0..1). */
const dimHex = (hex, f) => '#' + [1, 3, 5].map((i) => ('0' + Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16)).slice(-2)).join('');

/** The turbo icon (20 x 14 at x, t): a housing rounded on three corners, a dark wheel with eight spoke ends, a hub. */
function turbo(cv, x, t, rail, dark, P, k) {
    const q = (pts, c) => cv.quad(pts.map((p) => P([x + p[0], t + p[1]])), c);
    q([[4, 0], [20, 0], [20, 4], [0, 4]], rail); q([[0, 4], [20, 4], [20, 10], [0, 10]], rail); q([[0, 10], [20, 10], [16, 14], [4, 14]], rail);
    q([[6.5, 3.5], [13.5, 3.5], [13.5, 10.5], [6.5, 10.5]], dark); q([[10, 2], [15, 7], [10, 12], [5, 7]], dark);
    for (let j = 0; j < 4; j++) {
        const r = Math.PI / 8 + j * Math.PI / 4, ex = 4.5 * Math.cos(r), ey = 4.5 * Math.sin(r);
        const a = P([x + 10 - ex, t + 7 - ey]), b = P([x + 10 + ex, t + 7 + ey]);
        cv.line(a[0], a[1], b[0], b[1], 1.6 * k, rail);
    }
    q([[9, 6], [11, 6], [11, 8], [9, 8]], rail);
}

/** The oil-can icon (20 x 14 at x, t): body, cap, spout, a drip. */
function oilcan(cv, x, t, rail, P, k) {
    const q = (pts) => cv.quad(pts.map((p) => P([x + p[0], t + p[1]])), rail);
    q([[7, 6], [19, 6], [19, 14], [5, 14]]); q([[11, 3], [15, 3], [15, 6], [11, 6]]);
    const a = P([x + 7, t + 8]), b = P([x + 1, t + 4.5]);
    cv.line(a[0], a[1], b[0], b[1], 3.12 * k, rail);
    q([[0.5, 8], [2.5, 8], [2.5, 11.5], [0.5, 11.5]]);
}

/**
 * The gauges' static art (0.4.7) for the slots that are on (g.on): icon, unit, the dim track, the oil's zone marks, three
 * ticks and the scale labels. The fills are the effect layer's (shader.js FS_GAUGE); the mark is drawSoakMark's.
 */
function drawGauges(cv, g, colors, dx, dy) {
    const Gc = g.G, k = g.k, T = Gc.text, P = (p) => [dx + g.ox + p[0] * k, dy + g.oy + p[1] * k];
    const rect = (x0, y0, x1, y1, c) => cv.quad([P([x0, y0]), P([x1, y0]), P([x1, y1]), P([x0, y1])], c);
    const x0 = Gc.x0, x1 = Gc.x1, mid = (x0 + x1) / 2, L = x1 - x0, track = dimHex(colors.rail, Gc.trackDim);
    ['boost', 'oil'].forEach((kind) => {
        if (!g.on[kind]) return;
        const t = Gc.slots[kind], by = t + Gc.bar.y, bh = Gc.bar.h, tw = Gc.tick.w;
        if (kind === 'boost') turbo(cv, x0, t, colors.rail, track, P, k); else oilcan(cv, x0, t, colors.rail, P, k);
        text(cv, kind === 'boost' ? 'psi' : '\u00b0F', x1, t + Gc.unitBase - T.h, T, colors.rail, 'right', P, k);
        rect(x0, by, x1, by + bh, track);
        if (kind === 'oil') {
            const f = (F) => x0 + (F - Gc.oilF[0]) / (Gc.oilF[1] - Gc.oilF[0]) * L, xa = f(Gc.oilAmberF), xr = f(Gc.oilRedF);
            rect(xa, by, xr, by + bh, colors.zy);
            rect(xr, by, x1, by + bh, colors.zr);
        }
        [x0, mid - tw / 2, x1 - tw].forEach((tx) => rect(tx, by + bh, tx + tw, by + bh + Gc.tick.h, colors.rail));
        const labs = kind === 'boost' ? ['0', String(Gc.boostMaxPsi / 2), String(Gc.boostMaxPsi)]
            : [String(Gc.oilF[0]), String((Gc.oilF[0] + Gc.oilF[1]) / 2), String(Gc.oilF[1])];
        const ly = t + Gc.labelTop;
        text(cv, labs[0], x0, ly, T, colors.rail, 'left', P, k);
        text(cv, labs[1], mid, ly, T, colors.rail, 'centre', P, k);
        text(cv, labs[2], x1, ly, T, colors.rail, 'right', P, k);
    });
}

/** 'HEAT SOAK' (0.4.7), right-aligned at g.G.mark.right, cap top mark.top, in color: static, no blink. */
function drawSoakMark(cv, g, color, dx, dy) {
    const Gc = g.G, k = g.k, P = (p) => [dx + g.ox + p[0] * k, dy + g.oy + p[1] * k];
    text(cv, 'HEAT SOAK', Gc.mark.right, Gc.mark.top, Gc.text, color, 'right', P, k);
}

/** The band between offsets o0 and o1 along the path from s0 to s1 (px), as quads overlapping half a px. */
function band(cv, b, s0, s1, o0, o1, color, dx, dy, k) {
    if (!(s1 > s0)) return;
    const steps = Math.max(1, Math.ceil((s1 - s0) / 4));
    for (let i = 0; i < steps; i++) {
        const a = b.at(s0 + (s1 - s0) * i / steps), c = b.at(s0 + (s1 - s0) * (i + 1) / steps);
        const tx = c.x - a.x, ty = c.y - a.y, l = Math.hypot(tx, ty) || 1, ex = tx / l * 0.5, ey = ty / l * 0.5;
        const P = (p, o, e) => [dx + (p.x + p.nx * o + e * ex) * k, dy + (p.y + p.ny * o + e * ey) * k];
        cv.quad([P(a, o0, i ? -1 : 0), P(c, o0, i < steps - 1 ? 1 : 0), P(c, o1, i < steps - 1 ? 1 : 0), P(a, o1, i ? -1 : 0)], color);
    }
}

/** Rail, ticks, numerals 0 to scaleMax and the red-zone marks. */
function drawBracketStatic(cv, b, colors, dx, dy, k) {
    const B = b.B, S = b.S, mid = (b.o0 + b.o1) / 2, kEnd = B.scaleMax / 1000;
    // the rail, one quad per path segment, each reaching half a px past its ends (no seams at the knee)
    for (let i = 1; i < b.pts.length; i++) {
        const a = b.pts[i - 1], c = b.pts[i], vx = c[0] - a[0], vy = c[1] - a[1], l = Math.hypot(vx, vy);
        if (l < 0.001) continue;
        const tx = vx / l, ty = vy / l, nx = -ty, ny = tx, e = 0.5;
        const P = (p, o, s) => [dx + (p[0] + nx * o + tx * e * s) * k, dy + (p[1] + ny * o + ty * e * s) * k];
        cv.quad([P(a, 0, -1), P(c, 0, 1), P(c, b.rail, 1), P(a, b.rail, -1)], colors.rail);
    }
    for (let n = 0; n <= kEnd; n++) {
        const p = b.at(b.sOf(n * 1000)), w = (n === 0 || n === kEnd ? 2.6 : 1.9) * S / 2, len = B.tickMajor * S, tx = p.ny, ty = -p.nx;
        const P = (o, s) => [dx + (p.x + p.nx * o + tx * w * s) * k, dy + (p.y + p.ny * o + ty * w * s) * k];
        cv.quad([P(b.rail, -1), P(b.rail, 1), P(b.rail + len, 1), P(b.rail + len, -1)], colors.rail);
    }
    b.nums.forEach((m) => digits(cv, String(m.k), m.x, m.y, b.numH, colors.rail, 1.15, b.numSw, dx, dy, k));
    const z = B.redzone, h = 1.6 * S;
    band(cv, b, b.sOf(z.yellow + 30), b.sOf(z.red - 30), mid - h, mid + h, colors.zy, dx, dy, k);
    band(cv, b, b.sOf(z.red + 30), b.sOf(B.scaleMax - 40), mid - h, mid + h, colors.zr, dx, dy, k);
}

/** What drawGear draws for g: '1' to '9' (a whole number 1 to 9 or that string) or 'P' / 'R' / 'N'; anything else ''. */
function glyphOf(g) {
    if (typeof g === 'number') return Math.floor(g) === g && g >= 1 && g <= 9 ? String(g) : '';
    return typeof g === 'string' && /^[1-9PRN]$/.test(g) ? g : '';
}

/** The gear digit or selector letter (glyphOf; anything else draws nothing), at the bracket's placed gear (b.gear). */
function drawGear(cv, b, gear, color, dx, dy, k) {
    const c = glyphOf(gear);
    if (!c) return;
    const G = b.gear;
    digits(cv, c, G.x, G.y, G.h, color, 1.3, G.h * 0.23, dx, dy, k);
}

module.exports = { drawBracketStatic, drawGear, glyphOf, digits, GLYPHS, textWidth, text, drawGauges, drawSoakMark, dimHex };

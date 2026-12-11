'use strict';
/**
 * qm_xmas.js - the Queensland Motorsport Christmas easter egg: tap the QM badge in the page menu 5 times.
 * 10 s, across three screens: Santa's sleigh flies across the head-up display, then the instrument cluster, then
 * lands on the centre screen, where the QM wordmark and MERRY CHRISTMAS come up under a snowy night sky.
 *
 * Plain 2D drawing, the same calls on the kit's recorder (centre screen) and canvas (cluster, HUD): fillRect,
 * circle, quad, fill, polyline, text. e: ms since the start.
 *   TIMES          when each screen has the sleigh
 *   drawSleigh     the sleigh: Santa waving, his sack, two reindeer (Rudolph's nose aglow), legs galloping
 *   drawMain       the centre screen's whole 7 s (sky, snow, hills, the sleigh's landing, the wordmark)
 *   drawHud        the HUD's part (see-through dark: only the sleigh, its sparkles and HO HO HO)
 *   drawCluster    the cluster's part (the popup, 600 x 470: night sky in a frame, the sleigh across it)
 */
const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f';
// 10 s, unhurried: the centre screen, then the cluster, then the HUD (each overlapping the next a little)
const MS = 10000;
const TIMES = { main: [0, 3800], cluster: [3200, 7000], hud: [6400, MS] };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (f) => (f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2);
const A = (rgb, a) => [rgb[0], rgb[1], rgb[2], Math.round(clamp(a, 0, 1) * 255)];

/**
 * Cartoon lettering: a soft drop shadow, a thick dark outline (the text drawn round itself), then the face; letter by
 * letter when o.wave (each letter bobbing, t ms) or o.colors (the letters taking turns, candy-cane style).
 * o = { align, spacing, font, outline (rgb), ow (outline width, px), shadow (px), wave: { t, amp }, colors: [..], pop (scale) }
 */
function toon(cv, str, x, y, size, fill, al, o) {
    o = o || {};
    if (al <= 0) return;
    size = size * (o.pop || 1);
    const font = o.font || 'bold', sp = o.spacing == null ? 0.06 : o.spacing, ow = o.ow == null ? Math.max(2, size * 0.075) : o.ow;
    const outline = o.outline || [26, 16, 10], ch = String(str).split('');
    const wch = ch.map((c) => cv.textWidth(c, size, { font }) + sp * size);
    const total = wch.reduce((a, b) => a + b, 0) - sp * size;
    let x0 = o.align === 'center' ? x - total / 2 : o.align === 'right' ? x - total : x;
    // (4 diagonal copies make the outline: half the drawing of 8, the same look at these widths)
    const dirs = [[0.8, 0.8], [-0.8, 0.8], [0.8, -0.8], [-0.8, -0.8]];
    if (!o.wave && !o.colors) {       // the whole line at once: 6 text calls, not 6 per letter
        const opt = { font, spacing: sp, align: o.align === 'center' ? 'center' : o.align === 'right' ? 'right' : 'left' };
        if (o.shadow !== 0) cv.text(str, x + (o.shadow || size * 0.06), y + (o.shadow || size * 0.06) * 1.3, size, A([0, 0, 0], al * 0.45), opt);
        if (ow > 0) dirs.forEach((d) => cv.text(str, x + d[0] * ow, y + d[1] * ow, size, A(outline, al), opt));
        cv.text(str, x, y, size, A(fill, al), opt);
        return;
    }
    // o.stagger { t, step, dur }: the letters drop in one after another, each with its own bounce
    const st = (i) => (o.stagger ? clamp((o.stagger.t - i * o.stagger.step) / o.stagger.dur, 0, 1) : 1);
    const pass = (dx, dy, col, i, c) => {
        const f = st(i);
        if (f <= 0) return;
        const k = o.stagger ? pop(f) : 1, drop = o.stagger ? -(1 - ease(Math.min(1, f * 1.4))) * size * 0.9 : 0;
        cv.text(c, x0 + wch[i] / 2 - sp * size / 2 + dx, y + dy + drop + (o.wave ? Math.sin(o.wave.t / 160 + i * 0.6) * o.wave.amp : 0), size * k, col, { font, align: 'center' });
    };
    // shadow, outline, face: each pass over every letter, so no letter's outline covers the one before it
    let xs = x0;
    const each = (fn) => { x0 = xs; ch.forEach((c, i) => { fn(c, i); x0 += wch[i]; }); };
    if (o.shadow !== 0) each((c, i) => pass(o.shadow || size * 0.06, (o.shadow || size * 0.06) * 1.3, A([0, 0, 0], al * 0.45), i, c));
    if (ow > 0) each((c, i) => dirs.forEach((d) => pass(d[0] * ow, d[1] * ow, A(outline, al), i, c)));
    each((c, i) => pass(0, 0, A(o.colors ? o.colors[i % o.colors.length] : fill, al), i, c));
}
/** an overshooting pop: 0 -> 1.12 -> 1 over f 0..1 */
const pop = (f) => (f <= 0 ? 0 : f >= 1 ? 1 : f < 0.7 ? 1.12 * ease(f / 0.7) : 1.12 - 0.12 * ease((f - 0.7) / 0.3));
const WHITE = [255, 255, 255], CREAMY = [247, 244, 236], GOLDY = [245, 184, 20], REDDY = [232, 34, 48], GREENY = [46, 190, 104], NAVY = [8, 20, 44];

/** The sleigh at x, y (the sleigh's back runner end), s: scale, t: ms (animation), al: 0..1 */
function drawSleigh(cv, x, y, s, t, al, ang) {
    al = al == null ? 1 : al;
    // ang: the bank (radians), the whole team turned round the sleigh's middle as it climbs or dives
    const ca = Math.cos(ang || 0), sa = Math.sin(ang || 0), mx = 40, my = 0;
    const P = (px, py) => { const qx = px - mx, qy = py - my; return [x + (mx + qx * ca - qy * sa) * s, y + (my + qx * sa + qy * ca) * s]; };
    const rect = (px, py, w, h, col) => cv.quad([P(px, py), P(px + w, py), P(px + w, py + h), P(px, py + h)], col);
    const W = (w) => Math.max(1, w * s);
    const c = (rgb) => A(rgb, al);
    // the sparkle trail behind
    for (let i = 0; i < 14; i++) {
        const tx = -18 - i * 11, ty = 8 + Math.sin(t / 120 + i) * 6, r = (3.2 - i * 0.18);
        cv.circle(...P(tx, ty), Math.max(0.6, r * s), A([255, 214, 90], al * (1 - i / 14)));
    }
    // reindeer (two), galloping, ahead of the sleigh on gold harness lines
    for (let i = 1; i >= 0; i--) {
        const bx = 108 + i * 64, by = -8 + Math.sin(t / 140 + i * 1.7) * 4, g = Math.sin(t / 90 + i * 2);
        cv.polyline([P(72, 2), P(bx - 6, by + 2)], W(1.6), c([245, 184, 20]));
        // legs
        [[0, 1], [6, -1], [22, 1], [28, -1]].forEach((l) => {
            const lx = bx + l[0], a = g * 0.6 * l[1];
            cv.polyline([P(lx, by + 8), P(lx + Math.sin(a) * 9, by + 8 + Math.cos(a) * 12)], W(3), c([96, 58, 26]));
        });
        // body, neck, head
        cv.circle(...P(bx + 4, by + 2), 10 * s, c([139, 90, 43]));
        cv.circle(...P(bx + 22, by + 1), 11 * s, c([139, 90, 43]));
        rect(bx + 4, by - 8, 18, 18, c([139, 90, 43]));
        cv.circle(...P(bx - 6, by - 2), 3.5 * s, c([245, 240, 230]));                        // tail
        cv.quad([P(bx + 26, by - 6), P(bx + 34, by - 18), P(bx + 40, by - 14), P(bx + 32, by + 2)], c([139, 90, 43]));
        cv.circle(...P(bx + 40, by - 18), 7 * s, c([150, 98, 48]));                          // head
        cv.circle(...P(bx + 42, by - 21), 1.6 * s, c([20, 16, 12]));                         // eye
        // antlers
        cv.polyline([P(bx + 37, by - 24), P(bx + 33, by - 36), P(bx + 27, by - 40)], W(2), c([222, 196, 150]));
        cv.polyline([P(bx + 34, by - 31), P(bx + 39, by - 37)], W(2), c([222, 196, 150]));
        cv.polyline([P(bx + 42, by - 25), P(bx + 44, by - 37), P(bx + 50, by - 41)], W(2), c([222, 196, 150]));
        // the nose: the lead one is Rudolph
        if (i === 1) {
            const glow = 0.5 + 0.5 * Math.sin(t / 110);
            cv.circle(...P(bx + 47, by - 17), (6 + 3 * glow) * s, A([255, 40, 40], al * 0.25));
            cv.circle(...P(bx + 47, by - 17), 3.4 * s, c([255, 50, 50]));
        } else cv.circle(...P(bx + 47, by - 17), 2.6 * s, c([40, 26, 16]));
    }
    // the sleigh: red body with a curl at the back, a gold runner
    cv.quad([P(0, -6), P(62, -6), P(72, 14), P(6, 20)], c([214, 24, 40]));
    cv.circle(...P(2, -6), 8 * s, c([214, 24, 40]));
    rect(4, 6, 62, 3, c([245, 184, 20]));
    cv.polyline([P(-6, 28), P(70, 28), P(78, 22), P(80, 16)], W(3), c([245, 184, 20]));
    cv.polyline([P(14, 20), P(14, 28)], W(2.4), c([245, 184, 20]));
    cv.polyline([P(56, 18), P(56, 28)], W(2.4), c([245, 184, 20]));
    // the sack of presents
    cv.circle(...P(16, -14), 14 * s, c([130, 86, 46]));
    rect(10, -32, 8, 8, c([61, 220, 132]));
    rect(19, -34, 7, 9, c([245, 184, 20]));
    // Santa: red coat, black belt, face, white beard, hat with pompom, waving
    cv.circle(...P(42, -18), 14 * s, c([214, 24, 40]));
    rect(29, -16, 26, 4, c([25, 22, 20]));
    rect(40, -17, 5, 6, c([245, 184, 20]));
    cv.circle(...P(46, -36), 8 * s, c([242, 200, 160]));
    cv.circle(...P(48, -29), 7.5 * s, c([250, 250, 250]));
    cv.circle(...P(52, -38), 1.3 * s, c([30, 24, 20]));
    cv.quad([P(37, -41), P(55, -41), P(44, -54), P(40, -52)], c([214, 24, 40]));
    cv.polyline([P(43, -53), P(33, -57)], W(4), c([214, 24, 40]));
    cv.circle(...P(32, -57), 4 * s, c([250, 250, 250]));
    rect(36, -44, 20, 4.5, c([250, 250, 250]));
    const wave = Math.sin(t / 130) * 7;
    cv.polyline([P(52, -22), P(62, -34 + wave)], W(5), c([214, 24, 40]));
    cv.circle(...P(63, -36 + wave), 4 * s, c([25, 22, 20]));
}

/** A Santa hat at x, y (the brim's middle), s: scale, ang: tilt (radians), al: 0..1; outlined, cartoon style. */
function drawHat(cv, x, y, s, ang, al) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const R = (px, py) => [x + (px * ca - py * sa) * s, y + (px * sa + py * ca) * s];
    const poly = (pts) => pts.map((q) => R(q[0], q[1]));
    const line = (pts, w, c) => cv.polyline(poly(pts.concat([pts[0]])), w * s, c);
    const cone = [[-34, -4], [34, -4], [16, -50], [-8, -56]], flop = [[16, -50], [-8, -56], [44, -70], [48, -62]];
    // outline (dark), then the red, a darker fold, the white brim and pompom
    line(cone, 7, A(NAVY, al)); line(flop, 7, A(NAVY, al));
    cv.fill(poly(cone), A([214, 24, 40], al)); cv.fill(poly(flop), A([214, 24, 40], al));
    cv.fill(poly([[16, -50], [-8, -56], [8, -40]]), A([160, 14, 28], al));
    cv.fill(poly([[-30, -30], [-20, -46], [-14, -40], [-24, -24]]), A([255, 120, 120], al * 0.45));     // a highlight
    const brim = [[-42, -10], [42, -10], [44, 10], [-44, 10]];
    line(brim, 6, A(NAVY, al));
    cv.fill(poly(brim), A([250, 250, 250], al));
    cv.circle(...R(-42, 0), 10 * s, A([250, 250, 250], al)); cv.circle(...R(43, 0), 10 * s, A([250, 250, 250], al));
    cv.circle(...R(50, -66), 13 * s, A(NAVY, al)); cv.circle(...R(50, -66), 10.5 * s, A([250, 250, 250], al));
    cv.circle(...R(46, -70), 3.5 * s, A([255, 255, 255], al));
}

/** Falling snow over w x h; n flakes; al: 0..1 */
function snow(cv, w, h, t, n, al, x0, y0) {
    x0 = x0 || 0; y0 = y0 || 0;
    for (let i = 0; i < n; i++) {
        const sp = 30 + (i * 37) % 50, r = 1.2 + (i % 4) * 0.7;
        const x = x0 + ((i * 137.5) % w + Math.sin(t / 900 + i) * 18 + w) % w;
        const y = y0 + ((i * 89.3) % h + t / 1000 * sp) % h;
        cv.circle(x, y, r, [255, 255, 255, Math.round(255 * al * (0.45 + (i % 3) * 0.2))]);
    }
}
function stars(cv, w, h, t, n, al, x0, y0) {
    for (let i = 0; i < n; i++) {
        const x = (x0 || 0) + (i * 211.7) % w, y = (y0 || 0) + (i * 97.3) % (h * 0.6), tw = 0.4 + 0.6 * Math.abs(Math.sin(t / 400 + i * 1.3));
        cv.circle(x, y, 1 + (i % 3) * 0.5, [255, 246, 214, Math.round(255 * al * tw)]);
    }
}
function sky(cv, x, y, w, h, al) {
    const top = [6, 16, 40], bot = [20, 48, 92], n = 14;
    for (let i = 0; i < n; i++) {
        const f = i / (n - 1), col = [0, 1, 2].map((k) => Math.round(top[k] + (bot[k] - top[k]) * f));
        cv.fillRect(x, y + Math.floor(i * h / n), w, Math.ceil(h / n) + 1, A(col, al));
    }
}

/** Gold rays turning slowly behind the badge (n wedges from the middle out to r). */
function rays(cv, cx, cy, r, t, al) {
    const n = 12, a0 = t / 4000;
    for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2, w = Math.PI / n * 0.55;
        cv.fill([[cx, cy], [cx + Math.cos(a - w) * r, cy + Math.sin(a - w) * r], [cx + Math.cos(a + w) * r, cy + Math.sin(a + w) * r]], A([255, 214, 90], al * 0.05));
    }
}
/** Confetti bursting out from cx, cy at e0 (ms): 44 pieces, thrown out, falling, spinning, fading; nothing after 2.2 s */
function confetti(cv, cx, cy, e, sc) {
    if (e <= 0 || e > 2200) return;
    const cols = [REDDY, GREENY, GOLDY, WHITE, [90, 170, 255]], ts = e / 1000;
    for (let i = 0; i < 44; i++) {
        const a = (i * 137.5) * Math.PI / 180, v = (260 + (i * 53) % 220) * sc, vx = Math.cos(a) * v, vy = Math.sin(a) * v - 180 * sc;
        const x = cx + vx * ts, y = cy + vy * ts + 420 * sc * ts * ts, al = clamp(1 - e / 2200, 0, 1);
        const r = (4 + i % 3 * 2) * sc, sp = ts * (6 + i % 5) + i;
        const dx = Math.cos(sp) * r, dy = Math.sin(sp) * r * 0.5;
        cv.quad([[x - dx, y - dy], [x + dy, y - dx * 0.4], [x + dx, y + dy], [x - dy, y + dx * 0.4]], A(cols[i % cols.length], al));
    }
}

/*
 * Queensland Motorsport's own Christmas wallpaper (qm_xmas_mesh.js: their picture, the snowy street, the two cars with
 * wreaths, the QM badge in its hat and MERRY CHRISTMAS): decoded once, scaled (bilinear) to the size asked, covering it
 * (cut to fit, centred). The scene's places in it, as shares of the picture: the badge, the words, the headlights.
 */
const WALL = { badge: [0.5, 0.30], words: [0.5, 0.61], lamps: [[0.19, 0.69], [0.30, 0.69], [0.735, 0.69], [0.86, 0.68]], moon: [0.88, 0.18] };
let meshRaw = null;
/*
 * The picture (qm_xmas_mesh.js): a grid's blocks split in four until plain enough; each cell blends its four corners'
 * colours. { w, h, L: leaves (x, y, s per cell, Int32Array), n: cells, vi: the grid's vertex numbers (-1: none),
 * col: their RGB }, or null.
 */
function mesh() {
    if (meshRaw !== null) return meshRaw || null;
    try {
        const M = require('./qm_xmas_mesh'), b = require('zlib').inflateSync(Buffer.from(M.z, 'base64'));
        const gw = M.gw || M.w, gh = M.gh || M.h, GW = gw + 1, vi = new Int32Array(GW * (gh + 1)).fill(-1), leaves = [];
        let bit = 0, nv = 0;
        const rec = (x, y, s) => {
            if (s > 1 && ((b[bit >> 3] >> (bit++ & 7)) & 1)) { const h = s >> 1; rec(x, y, h); rec(x + h, y, h); rec(x, y + h, h); rec(x + h, y + h, h); }
            else leaves.push(x, y, s);
        };
        for (let j = 0; j < gh / M.r; j++) for (let i = 0; i < gw / M.r; i++) rec(i * M.r, j * M.r, M.r);
        const L = Int32Array.from(leaves), n = L.length / 3;
        for (let i = 0; i < n; i++) {
            const x = L[i * 3], y = L[i * 3 + 1], s = L[i * 3 + 2];
            const ks = [y * GW + x, y * GW + x + s, (y + s) * GW + x, (y + s) * GW + x + s];
            for (let q = 0; q < 4; q++) if (vi[ks[q]] < 0) vi[ks[q]] = nv++;
        }
        if (nv !== M.nVerts) throw new Error('mesh: ' + nv + ' corners, not ' + M.nVerts);
        const col = new Uint8Array(nv * 3), o = M.nBytes;
        for (let ch = 0; ch < 3; ch++) { let a = 0; for (let v = 0; v < nv; v++) { a = (a + b[o + ch * nv + v]) & 255; col[v * 3 + ch] = a; } }
        meshRaw = { w: M.w, h: M.h, GW, L, n, vi, col };
    } catch (e) { meshRaw = false; }
    return meshRaw || null;
}
/*
 * A cell's outline as grid points (x, y pairs into out), corner (x, y) first and round clockwise, with the corners of
 * smaller neighbouring cells along its sides (so the triangles meet them exactly: no cracks, no colour steps).
 */
function cellRing(S, x, y, s, out) {
    out.length = 0;
    const has = (px, py) => S.vi[py * S.GW + px] >= 0;
    for (let t = 0; t < s; t++) if (t === 0 || has(x + t, y)) out.push(x + t, y);
    for (let t = 0; t < s; t++) if (t === 0 || has(x + s, y + t)) out.push(x + s, y + t);
    for (let t = 0; t < s; t++) if (t === 0 || has(x + s - t, y + s)) out.push(x + s - t, y + s);
    for (let t = 0; t < s; t++) if (t === 0 || has(x, y + s - t)) out.push(x, y + s - t);
    return out;
}
const pk = (S, px, py) => { const v = S.vi[py * S.GW + px] * 3, c = S.col; return ((c[v] << 24) | (c[v + 1] << 16) | (c[v + 2] << 8) | 255) >>> 0; };
/** How the picture covers a w x h screen (cut to fit, centred): { k, ox, oy } (screen = picture * k + o). */
function wallFit(w, h) {
    const S = mesh() || { w: 1205, h: 356 }, k = Math.max(w / S.w, h / S.h);
    return { k, ox: (w - S.w * k) / 2, oy: (h - S.h * k) / 2 };
}
/*
 * The picture covering the screen, as n strips (each its own layer: one upload would be ~12 MB), in the screen's
 * pixels: dw x dh device px (the page's w x h times the renderer's scale p). Strip i spans device x d[i] .. d[i + 1]
 * (whole pixels, so the strips meet exactly); its cells are listed once.
 */
function wallStrips(dw, dh, n) {
    const S = mesh();
    if (!S) return null;
    const f = wallFit(dw, dh), d = [], cells = [];
    for (let i = 0; i <= n; i++) d.push(Math.round(i * dw / n));
    for (let i = 0; i < n; i++) cells.push([]);
    for (let c = 0; c < S.n; c++) {
        const x0 = S.L[c * 3] * f.k + f.ox, x1 = (S.L[c * 3] + S.L[c * 3 + 2]) * f.k + f.ox;
        for (let i = 0; i < n; i++) if (x1 > d[i] && x0 < d[i + 1]) cells[i].push(c);
    }
    return { f, d, cells, dh };
}
/*
 * Draw strip i into a recorder layer: its triangles, each corner its own colour (the renderer blends them across the
 * triangle). p = the renderer's scale (the layer's units are the page's: device px / p). Drawn as raw triangle words
 * on a recorder; on anything else (the preview's canvas) each cell in its first corner's colour.
 */
const OP_TRIS = 10;
function drawWallStrip(c, st, i, p) {
    const S = mesh();
    if (!S || !st) return;
    const f = st.f, d0 = st.d[i], list = st.cells[i], ring = [];
    const X = (gx) => (gx * f.k + f.ox - d0) / p, Y = (gy) => (gy * f.k + f.oy) / p;
    const raw = typeof c._grow === 'function' && c.u && c.f;
    let buf = [];
    const flush = () => {
        if (!buf.length) return;
        const k = buf.length / 9;
        c._grow(2 + buf.length);
        const u = c.u, fl = c.f; let j = c.n;
        u[j++] = OP_TRIS; u[j++] = k;
        for (let q = 0; q < buf.length; q += 3) { fl[j++] = buf[q]; fl[j++] = buf[q + 1]; u[j++] = buf[q + 2]; }
        c.n = j; buf = [];
    };
    for (let li = 0; li < list.length; li++) {
        const ci = list[li], x = S.L[ci * 3], y = S.L[ci * 3 + 1], s = S.L[ci * 3 + 2];
        if (!raw) {
            const v = S.vi[y * S.GW + x] * 3;
            c.fillRect(Math.floor(X(x)), Math.floor(Y(y)), Math.ceil(X(x + s)) - Math.floor(X(x)), Math.ceil(Y(y + s)) - Math.floor(Y(y)), [S.col[v], S.col[v + 1], S.col[v + 2], 255]);
            continue;
        }
        cellRing(S, x, y, s, ring);
        const m = ring.length / 2, ax = X(x), ay = Y(y), ac = pk(S, x, y);
        for (let t = 1; t < m - 1; t++) {
            const bx = ring[t * 2], by = ring[t * 2 + 1], cx = ring[t * 2 + 2], cy = ring[t * 2 + 3];
            if ((by === y && cy === y) || (bx === x && cx === x)) continue;          // along the first corner's sides: no area
            buf.push(ax, ay, ac, X(bx), Y(by), pk(S, bx, by), X(cx), Y(cy), pk(S, cx, cy));
        }
        if (buf.length >= 9 * 20000) flush();
    }
    if (raw) flush();
}
/*
 * The cluster's picture (the wallpaper's middle cut to w x h, into a canvas: the cluster takes pixels), each cell's
 * colours blended over its pixels, built a share at a time (budget ms a call) so no frame waits for it: prepCluster()
 * from the egg's first frames, ready long before the cluster's turn.
 */
let prep = null;
function prepCluster(Canvas, w, h, budget) {
    const S = mesh();
    if (!S) return null;
    if (!prep || prep.w !== w || prep.h !== h) {
        const k = h / S.h, x0 = (S.w * k - w) / 2;
        prep = { w, h, i: 0, k, x0, cv: new Canvas(w, h), done: false };
        prep.cv.clear([8, 22, 49, 255]);
    }
    if (prep.done) return prep.cv;
    const t0 = Date.now(), P = prep, D = P.cv.d, col = S.col;
    while (P.i < S.n && Date.now() - t0 < budget) {
        for (let j = 0; j < 300 && P.i < S.n; j++, P.i++) {
            const x = S.L[P.i * 3], y = S.L[P.i * 3 + 1], s = S.L[P.i * 3 + 2];
            const sx0 = x * P.k - P.x0, sx1 = (x + s) * P.k - P.x0, sy0 = y * P.k, sy1 = (y + s) * P.k;
            if (sx1 < 0 || sx0 > w) continue;
            const a = S.vi[y * S.GW + x] * 3, b = S.vi[y * S.GW + x + s] * 3, c = S.vi[(y + s) * S.GW + x] * 3, e = S.vi[(y + s) * S.GW + x + s] * 3;
            const px0 = Math.max(0, Math.ceil(sx0 - 0.5)), px1 = Math.min(w, Math.ceil(sx1 - 0.5)), py0 = Math.max(0, Math.ceil(sy0 - 0.5)), py1 = Math.min(h, Math.ceil(sy1 - 0.5));
            for (let py = py0; py < py1; py++) {
                const v = (py + 0.5 - sy0) / (sy1 - sy0);
                for (let px = px0; px < px1; px++) {
                    const u = (px + 0.5 - sx0) / (sx1 - sx0), o = (py * w + px) * 4;
                    for (let ch = 0; ch < 3; ch++) D[o + ch] = (col[a + ch] * (1 - u) + col[b + ch] * u) * (1 - v) + (col[c + ch] * (1 - u) + col[e + ch] * u) * v;
                    D[o + 3] = 255;
                }
            }
        }
    }
    if (P.i >= S.n) { P.done = true; P.cv.strokeRoundRect(1, 1, w - 2, h - 2, 25, 2, [245, 184, 20, 150]); }
    return P.done ? P.cv : null;
}
/** Where a share of the picture lands on a w x h screen covered by it (and its scale against the 1206 px original). */
function wallAt(w, h, p) {
    const S = mesh() || { w: 1205, h: 356 }, f = wallFit(w, h);
    return [f.ox + p[0] * S.w * f.k, f.oy + p[1] * S.h * f.k, f.k * S.w / 1206];
}

/**
 * The centre screen's still part, drawn once into a layer by main.js (o.bg): the sky, stars, the moon, the snowy
 * hills and the little town's lights. Only the snow, a few twinkling stars, the sleigh, the badge and the words are
 * drawn each frame.
 */
function drawBackground(cv, W, H) {
    sky(cv, 0, 0, W, H, 1);
    stars(cv, W, H, 0, 60, 0.8);
    cv.circle(W - 210, 110, 52, [255, 248, 220, 245]);                       // the moon
    cv.circle(W - 190, 98, 50, [8, 22, 49, 255]);                            // (a crescent: the sky's colour there)
    cv.fill([[0, H - 90], [W * 0.18, H - 140], [W * 0.38, H - 100], [W * 0.6, H - 150], [W * 0.82, H - 105], [W, H - 135], [W, H], [0, H]], [226, 236, 250, 255]);
    cv.fill([[0, H - 50], [W * 0.25, H - 80], [W * 0.5, H - 55], [W * 0.75, H - 85], [W, H - 60], [W, H], [0, H]], [245, 249, 255, 255]);
    for (let i = 0; i < 9; i++) cv.fillRect(W * (0.08 + i * 0.1), H - 120 + (i % 3) * 12, 8, 8, [255, 214, 90, 220]);
}

/** The centre screen, W x H, the whole 10 s (e ms). o = { bg(cv): the still part (else drawn here), logo(cv, x, y, h) } */
function drawMain(cv, W, H, e, o) {
    o = typeof o === 'function' ? { logo: o } : (o || {});
    const t = e, al = 1;
    if (o.image) return drawMainWall(cv, W, H, e, o);
    if (o.bg) o.bg(cv); else drawBackground(cv, W, H);
    for (let i = 0; i < 8; i++) {                                            // a few stars twinkle
        const tw = Math.abs(Math.sin(t / 380 + i * 1.7));
        cv.circle((i * 263.3 + 90) % W, (i * 71.9 + 30) % (H * 0.5), 1.5 + tw * 1.5, [255, 246, 214, Math.round(255 * tw)]);
    }
    snow(cv, W, H, t, 40, 0.9);
    // the sleigh swoops in from the left, up over the badge and away to the top right (on to the cluster)
    const f = clamp((e - TIMES.main[0]) / (TIMES.main[1] - TIMES.main[0]), 0, 1);
    const path = (q) => [-420 + (W + 600) * ease(q), H * 0.5 - Math.sin(ease(q) * Math.PI * 0.8) * H * 0.38];
    const pa = path(f), pb = path(Math.min(1, f + 0.01));
    const sx = pa[0], sy = pa[1], bank = clamp(Math.atan2(pb[1] - pa[1], Math.max(1, pb[0] - pa[0])) * 0.7, -0.45, 0.45);
    // the QM badge pops up in the middle wearing a Santa hat on its corner, MERRY CHRISTMAS under it; they stay
    const gf = clamp((e - 700) / 800, 0, 1), g = gf * al;
    if (g > 0) {
        // the block (badge, MERRY CHRISTMAS, the line under it) centred across the screen and in the sky above the
        // hills; the badge scales round its own middle as it pops
        const LH = Math.round(H * 0.40), blockH = LH + 104, top = Math.max(60, (H - 120 - blockH) / 2 + 30);     // (room above for the hat)
        const bcx = W / 2, bcy = top + LH / 2;
        const pp = pop(gf), lh = Math.round(LH * pp), lw = Math.round(lh * 133 / 160);
        const lx = Math.round(bcx - lw / 2), ly = Math.round(bcy - lh / 2);
        rays(cv, bcx, bcy, H * 0.95, t, g);
        for (let i = 0; i < 5; i++) cv.circle(bcx, bcy, 220 - i * 36, A([245, 184, 20], g * 0.06));
        if (o.logo && lh > 4) o.logo(cv, lx, ly, lh);
        else if (lh > 4) {
            toon(cv, 'QUEENSLAND', W / 2 - 12 * pp, bcy + 20, 68, CREAMY, g, { align: 'right', outline: NAVY, pop: pp });
            toon(cv, 'MOTORSPORT', W / 2 + 12 * pp, bcy + 20, 68, GOLDY, g, { outline: NAVY, pop: pp });
        }
        if (lh > 4) drawHat(cv, lx + lw * 0.17, ly + lh * 0.11, lh / 330, -0.55 + Math.sin(t / 300) * 0.05, g);     // on the shield's top left corner
        const cy = top + LH, mf = clamp((e - 1400) / 700, 0, 1);
        if (mf > 0) {
            toon(cv, 'MERRY CHRISTMAS', W / 2, cy + 58, 54, REDDY, 1, { align: 'center', outline: [255, 255, 255], ow: 3.5, spacing: 0.1, colors: [REDDY, GREENY], wave: { t, amp: 4 }, stagger: { t: e - 1400, step: 55, dur: 450 } });
            toon(cv, 'FROM ALL OF US AT QUEENSLAND MOTORSPORT', W / 2, cy + 92, 18, CREAMY, mf, { align: 'center', outline: NAVY, ow: 2, spacing: 0.25 });
            for (let i = 0; i < 12; i++) {                                     // little gold sparkles round the badge
                const a = i / 12 * Math.PI * 2 + t / 900, tw = Math.abs(Math.sin(t / 260 + i));
                cv.circle(bcx + Math.cos(a) * lw * 0.95, bcy + Math.sin(a) * lh * 0.62, 2 + 2 * tw, A([255, 214, 90], mf * tw));
            }
        }
    }
    // where Santa went: the cluster, then the head-up display
    if (e > TIMES.cluster[0]) {
        const onHud = e > TIMES.hud[0], cf = clamp((e - (onHud ? TIMES.hud[0] : TIMES.cluster[0])) / 400, 0, 1);
        toon(cv, onHud ? 'SANTA IS ON YOUR HEAD-UP DISPLAY  ^' : 'SANTA IS ON YOUR CLUSTER  ^', 44, 46, 22, GOLDY, cf, { align: 'left', outline: NAVY, ow: 2.5, spacing: 0.2 });
    }
    { const LH = Math.round(H * 0.40), top = Math.max(60, (H - 120 - LH - 104) / 2 + 30); confetti(cv, W / 2, top + LH / 2, e - 1050, 1); }
    if (f < 1) drawSleigh(cv, sx, sy, 1.55, t, 1, bank);
    // in from dark and back out to dark (the first 0.4 s, the last 0.5 s)
    const dark = Math.max(clamp(1 - e / 400, 0, 1), clamp((e - (MS - 500)) / 500, 0, 1));
    if (dark > 0) cv.fillRect(0, 0, W, H, A([4, 10, 24], dark));
}

/**
 * The centre screen on QM's wallpaper (o.image(cv) puts the picture down): it comes up out of the dark, the snow falls,
 * stars and the cars' headlights twinkle, a glint sweeps across the badge, gold sparkles circle it, and Santa's sleigh
 * swoops in low from the left and away past the moon (on to the cluster, then the HUD).
 */
function drawMainWall(cv, W, H, e, o) {
    const t = e;
    o.image(cv);
    for (let i = 0; i < 10; i++) {                                           // stars twinkle
        const tw = Math.abs(Math.sin(t / 420 + i * 1.9));
        cv.circle((i * 211.3 + 140) % W, 12 + (i * 53.7) % (H * 0.32), 1.2 + tw * 1.8, [255, 246, 214, Math.round(230 * tw)]);
    }
    snow(cv, W, H, t, 46, 0.9);
    // a glint across the badge, every 3 s
    const b = wallAt(W, H, WALL.badge), bw = 120 * b[2], bh = 170 * b[2], gp = ((t - 900) % 3000) / 1000;
    if (t > 900 && gp < 1) {
        const gx = b[0] - bw / 2 + gp * bw * 1.6 - bw * 0.3;
        cv.quad([[gx, b[1] - bh / 2], [gx + 16 * b[2], b[1] - bh / 2], [gx - 24 * b[2], b[1] + bh / 2], [gx - 40 * b[2], b[1] + bh / 2]], [255, 255, 255, 34]);
    }
    // gold sparkles round the badge and the words
    for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2 + t / 1100, tw = Math.abs(Math.sin(t / 260 + i));
        cv.circle(b[0] + Math.cos(a) * bw * 1.25, b[1] + 22 * b[2] + Math.sin(a) * bh * 0.85, 1.5 + 2.5 * tw, [255, 214, 90, Math.round(255 * tw)]);
    }
    // the sleigh: in low from the left, up and away past the moon
    const f = clamp((e - TIMES.main[0]) / (TIMES.main[1] - TIMES.main[0]), 0, 1), m = wallAt(W, H, WALL.moon);
    const path = (q) => { const k = ease(q); return [-420 + (m[0] + 420 + 200) * k, H * 0.55 + (m[1] - H * 0.55 - 30) * Math.sin(k * Math.PI / 2)]; };
    const pa = path(f), pb = path(Math.min(1, f + 0.01));
    if (f > 0 && f < 1) drawSleigh(cv, pa[0], pa[1], 1.25, t, 1, clamp(Math.atan2(pb[1] - pa[1], Math.max(1, pb[0] - pa[0])) * 0.7, -0.45, 0.45));
    // where Santa went: the cluster, then the head-up display
    if (e > TIMES.cluster[0]) {
        const onHud = e > TIMES.hud[0], cf = clamp((e - (onHud ? TIMES.hud[0] : TIMES.cluster[0])) / 400, 0, 1);
        toon(cv, onHud ? 'SANTA IS ON YOUR HEAD-UP DISPLAY  ^' : 'SANTA IS ON YOUR CLUSTER  ^', 44, 46, 22, GOLDY, cf, { align: 'left', outline: NAVY, ow: 2.5, spacing: 0.2 });
    }
    // up out of the dark, back into it at the end
    const dark = Math.max(clamp(1 - e / 500, 0, 1), clamp((e - (MS - 500)) / 500, 0, 1));
    if (dark > 0) cv.fillRect(0, 0, W, H, A([4, 10, 24], dark));
}

/** The HUD's part (w x h, dark is see-through): the sleigh across and HO HO HO (no snow: every flake would be sent). */
function drawHud(cv, e) {
    const w = cv.w, h = cv.h;
    cv.clear([0, 0, 0, 0]);
    const f = clamp((e - TIMES.hud[0]) / (TIMES.hud[1] - TIMES.hud[0]), 0, 1);
    if (f <= 0 || f >= 1) return;
    // (the HUD's glass: dark is see-through, so no dark outline: the letters in white with a red edge)
    toon(cv, 'HO HO HO!', w / 2, 38, 30, WHITE, 1, { align: 'center', outline: [230, 30, 40], ow: 1.6, shadow: 0 });
    drawSleigh(cv, -280 + (w + 380) * ease(f), h * 0.62 - Math.sin(ease(f) * Math.PI) * 30, 0.62, e, 1, -Math.cos(ease(f) * Math.PI) * 0.12);
}

/*
 * The cluster's part (the popup, 600 x 470). The night sky, hills, words and frame are drawn once and copied in each
 * frame; only the sleigh moves, so only its band changes and is sent (the cluster link takes little at a time).
 */
const clusterBg = {};
function drawCluster(cv, e) {
    const w = cv.w, h = cv.h;
    const f = clamp((e - TIMES.cluster[0]) / (TIMES.cluster[1] - TIMES.cluster[0]), 0, 1);
    if (f <= 0 || f >= 1) { cv.clear([0, 0, 0, 0]); return; }
    const key = w + 'x' + h;
    if (!clusterBg[key]) {
        const Canvas = cv.constructor, b = new Canvas(w, h);
        b.clear([0, 0, 0, 0]);
        // QM's wallpaper, its middle (the badge in its hat, MERRY CHRISTMAS, the houses), cut to the popup's shape
        // (built a slice at a time from the egg's start: prepCluster)
        const px = prepCluster(Canvas, w, h, 1e9);
        if (px) clusterBg[key] = px;
        b.clear([0, 0, 0, 0]);
    }
    if (!clusterBg[key]) {
        const Canvas = cv.constructor, b = new Canvas(w, h);
        b.clear([0, 0, 0, 0]);
        sky(b, 0, 0, w, h, 1);
        stars(b, w, h, 0, 40, 0.9);
        b.fill([[0, h - 70], [w * 0.3, h - 110], [w * 0.6, h - 80], [w, h - 120], [w, h], [0, h]], [230, 240, 252, 255]);
        snow(b, w, h, 0, 40, 0.8);
        toon(b, 'MERRY CHRISTMAS', w / 2, 66, 42, REDDY, 1, { align: 'center', outline: [255, 255, 255], ow: 3, spacing: 0.08, colors: [REDDY, GREENY] });
        toon(b, 'QUEENSLAND MOTORSPORT', w / 2, 102, 20, GOLDY, 1, { align: 'center', outline: NAVY, ow: 2, spacing: 0.22 });
        b.strokeRoundRect(1, 1, w - 2, h - 2, 25, 2, [245, 184, 20, 150]);
        clusterBg[key] = b;
    }
    cv.d.set(clusterBg[key].d);
    drawSleigh(cv, -300 + (w + 420) * ease(f), h * 0.42 - Math.sin(ease(f) * Math.PI) * 120, 0.95, e, 1, -Math.cos(ease(f) * Math.PI) * 0.18);
}

/** Free the cluster's cached background (after the easter egg). */
function release() { Object.keys(clusterBg).forEach((k) => delete clusterBg[k]); prep = null; }

module.exports = { mesh, wallStrips, drawWallStrip, wallFit, wallAt, prepCluster, release, MS, TIMES, drawSleigh, drawHat, drawBackground, drawMain, drawHud, drawCluster };

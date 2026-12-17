'use strict';
/**
 * qm_side.js - the design's left page rail: the Queensland Motorsport badge on top, then the pages as icon + name,
 * the open one gold with a glowing gold bar at its left edge. On iDrive 8 the page is centred on a much wider
 * screen; the rail goes in the empty room on its left (main.js works out the room from cv.place), so the pages
 * keep their full width. Drawn by the caller inside its transform (local x 0 = the screen area's left edge).
 *
 *   drawSide(cv, G, { w, top, bottom, items: [{ name, icon }], sel, focus (the index the controller is on), pick(i), offX, glow })
 *     offX: local x -> the page's x for touch targets (the targets are in page px)
 */
const GOLD = '#f5b814', DIM = '#8c9097', BG = '#08090b';

/** 24 x 24 icon strokes after the design's (a few points each), drawn at (cx, cy) with scale k. */
const ICONS = {
    dash: (cv, P, c) => { cv.polyline(P.arc(12, 16, 8, 180, 360), P.w, c); cv.line(...P.pt(12, 16), ...P.pt(16, 11), P.w, c); },
    // an exhaust: the silencer (a pill) and its tailpipe with a slash-cut tip
    exhaust: (cv, P, c) => { cv.polyline([P.pt(6.5, 8)].concat([P.pt(12, 8)]).concat(P.arc(12, 12, 4, 270, 450)).concat([P.pt(6.5, 16)]).concat(P.arc(6.5, 12, 4, 90, 270)), P.w, c); cv.polyline([P.pt(16, 10.5), P.pt(21, 10.5), P.pt(22.5, 14.5), P.pt(16, 14.5)], P.w, c); },
    engine: (cv, P, c) => { cv.polyline([P.pt(5, 9), P.pt(9, 9), P.pt(10, 7), P.pt(15, 7), P.pt(16, 9), P.pt(19, 9), P.pt(19, 17), P.pt(5, 17), P.pt(5, 9)], P.w, c); cv.line(...P.pt(2, 11), ...P.pt(2, 15), P.w, c); cv.line(...P.pt(22, 11), ...P.pt(22, 15), P.w, c); },
    // a turbo: the compressor housing's snail, its outlet and the wheel's hub
    turbo: (cv, P, c) => { cv.polyline(P.arc(11, 13, 7.5, 0, 270).concat([P.pt(20.5, 5.5), P.pt(20.5, 10), P.pt(18.3, 10)]), P.w, c); cv.polyline(P.arc(11, 13, 2.4, 0, 360), P.w, c); [30, 150, 270].forEach((a) => { const r = a * Math.PI / 180; cv.line(...P.pt(11 + Math.cos(r) * 2.4, 13 + Math.sin(r) * 2.4), ...P.pt(11 + Math.cos(r + 0.7) * 6, 13 + Math.sin(r + 0.7) * 6), P.w * 0.8, c); }); },
    thermal: (cv, P, c) => { cv.polyline([P.pt(10, 14), P.pt(10, 4)].concat(P.arc(12, 4, 2, 180, 360)).concat([P.pt(14, 14)]), P.w, c); cv.polyline(P.arc(12, 17, 4, -50, 230), P.w, c); cv.line(...P.pt(12, 9), ...P.pt(12, 15), P.w * 1.25, c); },
    fuel: (cv, P, c) => { cv.polyline([P.pt(4, 21), P.pt(4, 5), P.pt(13, 5), P.pt(13, 21)], P.w, c); cv.line(...P.pt(2, 21), ...P.pt(15, 21), P.w, c); cv.line(...P.pt(4, 11), ...P.pt(13, 11), P.w, c); cv.polyline([P.pt(13, 9), P.pt(17, 11), P.pt(17, 17), P.pt(19, 17), P.pt(19, 8), P.pt(17, 6)], P.w, c); },
    chassis: (cv, P, c) => { cv.polyline(P.arc(12, 12, 8, 0, 360), P.w, c); cv.polyline(P.arc(12, 12, 2.5, 0, 360), P.w, c); cv.line(...P.pt(12, 4), ...P.pt(12, 9.5), P.w, c); cv.line(...P.pt(5, 15.5), ...P.pt(10, 13.3), P.w, c); cv.line(...P.pt(19, 15.5), ...P.pt(14, 13.3), P.w, c); },
    logger: (cv, P, c) => { cv.polyline([P.pt(3, 17), P.pt(8, 11), P.pt(12, 14), P.pt(17, 7), P.pt(21, 11)], P.w, c); },
    tune: (cv, P, c) => { cv.polyline(P.arc(12, 13, 9, 180, 360), P.w, c); cv.line(...P.pt(12, 13), ...P.pt(17, 7), P.w, c); cv.line(...P.pt(5, 18), ...P.pt(19, 18), P.w, c); cv.polyline([P.pt(7, 21), P.pt(10, 18)], P.w, c); },
    faults: (cv, P, c) => { cv.polyline([P.pt(12, 3), P.pt(22, 20), P.pt(2, 20), P.pt(12, 3)], P.w, c); cv.line(...P.pt(12, 9), ...P.pt(12, 14), P.w * 1.1, c); cv.line(...P.pt(12, 16.5), ...P.pt(12, 17.5), P.w * 1.1, c); },
    settings: (cv, P, c) => {
        cv.polyline(P.arc(12, 12, 3, 0, 360), P.w, c);
        const pts = [];
        for (let i = 0; i < 16; i++) { const a = (i * 22.5 - 11.25) * Math.PI / 180, r = i % 2 ? 6.5 : 9; pts.push(P.pt(12 + Math.cos(a) * r, 12 + Math.sin(a) * r)); }
        pts.push(pts[0]); cv.polyline(pts, P.w * 0.92, c);
    },
    mix: (cv, P, c) => { cv.polyline(P.arc(12, 14, 6, -30, 210).concat([P.pt(12, 3)]).concat([P.arc(12, 14, 6, -30, -30)[0]]), P.w, c); },
};
function pen(cx, cy, k) {
    const pt = (x, y) => [cx + (x - 12) * k, cy + (y - 12) * k];
    return {
        pt, w: Math.max(2.2, 2 * k),     // the stroke grows a little with the icon
        arc: (x, y, r, a0, a1) => { const out = [], n = Math.max(6, Math.round(Math.abs(a1 - a0) / 15)); for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; out.push(pt(x + Math.cos(a) * r, y + Math.sin(a) * r)); } return out; },
    };
}

/**
 * The badge as a layer of filled runs (one row of same-colour pixels each, pre-mixed over the rail's colour): the
 * kit's renderer (mgu-render/1) takes no pixel images, so the picture is drawn as rectangles once, into a layer.
 */
let runs = null, runsEm = null;
function badgeRuns(em, bgc) {
    if (runs && !bgc && runsEm === em) return runs;
    const out = [];
    if (!bgc) { runs = out; runsEm = em; }
    const bg = bgc || [8, 9, 11], Q = 12;
    const col = (i) => { const a = em.d[i + 3] / 255; return [0, 1, 2].map((k) => Math.min(255, Math.round((em.d[i + k] * a + bg[k] * (1 - a)) / Q) * Q)); };
    for (let y = 0; y < em.h; y++) {
        let x = 0;
        while (x < em.w) {
            const c = col((y * em.w + x) * 4), key = c.join();
            let e = x + 1;
            while (e < em.w && col((y * em.w + e) * 4).join() === key) e++;
            if (bgc ? em.d[(y * em.w + x) * 4 + 3] > 40 : c[0] + c[1] + c[2] > 3 * Q) out.push([x, y, e - x, c]);
            x = e;
        }
    }
    return out;
}
/**
 * The big badge (badge160, 133 x 160) as a layer of runs mixed over bg (the Christmas easter egg's night sky):
 * { L, w, h } to blit (scaled with the recorder's xf), or null.
 */
const bigCache = {};
function bigBadge(G, bg) {
    const em = require('./qm_art').get('badge160');
    if (!em) return null;
    const key = 'qm.badge160.' + bg.join('_') + (em.d.length && require('./qm_mstyle').on() ? '.w' : '');
    if (!bigCache[key]) { const R = badgeRuns(em, bg); bigCache[key] = R; }
    const R = bigCache[key];
    return { L: G.layer(key, em.w, em.h, (c) => R.forEach((r) => c.fillRect(r[0], r[1], r[2], 1, r[3]))), w: em.w, h: em.h };
}
/** Each row's opaque part of the badge [left, right] (null: none), for the sweep to stay on the shield. */
let rows = null, rowsEm = null;
function badgeRows(em) {
    if (rows && rowsEm === em) return rows;
    rowsEm = em;
    rows = [];
    for (let y = 0; y < em.h; y++) {
        let l = -1, r = -1;
        for (let x = 0; x < em.w; x++) if (em.d[(y * em.w + x) * 4 + 3] > 140) { if (l < 0) l = x; r = x + 1; }
        rows.push(l < 0 ? null : [l, r]);
    }
    return rows;
}
/**
 * The glow sweep: a slanted band of light crossing the badge every few seconds (soft edges, bright core), only on
 * the shield's own pixels, row by row; a faint gold glow under the badge swells as it passes.
 */
const SWEEP_MS = 4200, PASS_MS = 1100;
function sweep(cv, em, x0, y0, now) {
    const t = (now % SWEEP_MS) / PASS_MS;
    if (t > 1) return;
    const ease = t * t * (3 - 2 * t), slope = 0.45, span = em.w + em.h * slope + 40;
    const head = -20 + ease * span;           // the band's centre at the badge's top row
    const fade = Math.sin(t * Math.PI);       // in and out
    const bands = [[13, 18], [7, 34], [2.5, 70]];     // [half width, alpha] soft to bright
    const R = badgeRows(em);
    for (let y = 0; y < em.h; y++) {
        const row = R[y];
        if (!row) continue;
        const c = head - y * slope + em.h * slope * 0.5;
        bands.forEach((b) => {
            const a = Math.max(row[0], c - b[0]), z = Math.min(row[1], c + b[0]);
            if (z > a) cv.fillRect(x0 + a, y0 + y, z - a, 1, [255, 246, 214, Math.round(b[1] * fade)]);
        });
    }
}

function badge(cv, G, x, y, glow) {
    const em = require('./qm_art').get('badge100');
    if (!em || typeof cv.blit !== 'function') return 0;
    const L = G.layer('qm.side.badge', em.w, em.h, (c) => {
        badgeRuns(em).forEach((r) => c.fillRect(r[0], r[1], r[2], 1, r[3]));
    });
    if (glow) {     // gold glow round the shield, swelling as the sweep passes
        const t = (Date.now() % SWEEP_MS) / PASS_MS, g = t <= 1 ? Math.sin(t * Math.PI) : 0;
        const R = badgeRows(em), x0 = x - em.w / 2;
        const halo = (c, ox, oy, gg) => {
            for (let i = 3; i >= 1; i--) {
                const grow = i * 3, col = [245, 184, 20, Math.round((8 + 22 * gg) / i)];     // (M Sport: the style turns it M blue)
                for (let yy = -grow; yy < em.h + grow; yy++) {
                    const row = R[Math.max(0, Math.min(em.h - 1, yy))];
                    if (row) c.fillRect(ox + row[0] - grow, oy + yy, row[1] - row[0] + 2 * grow, 1, col);
                }
            }
        };
        // resting (most of the time): the glow from a layer drawn once; swelling during the sweep: drawn live
        if (g > 0.01) halo(cv, x0, y, g);
        else cv.blit(G.layer('qm.side.halo', em.w + 18, em.h + 18, (c) => halo(c, 9, 9, 0)), x0 - 9, y - 9);
    }
    cv.blit(L, x - em.w / 2, y);
    if (glow) sweep(cv, em, x - em.w / 2, y, Date.now());
    return em.h;
}

const Motion = require('./qm_motion');
let selFrom = -1, selTo = -1, selAt = 0, selNow = 0;
function drawSide(cv, G, o) {
    const w = o.w, top = o.top, bot = o.bottom, cx = w / 2, n = o.items.length;
    cv.fillRect(0, top, w, bot - top, BG);
    cv.fillRect(w - 1, top, 1, bot - top, [255, 255, 255, 18]);
    const bh = badge(cv, G, cx, top + 10, o.glow !== false);
    // the badge is tapped too (the Christmas easter egg: 5 taps), by touch only: the controller passes it by
    if (o.logoTap && typeof cv.target === 'function') cv.target(cx - w / 2 + 8 + (o.offX || 0), top + 4, w - 16, bh + 12, o.logoTap, 'side.logo', 12, 0, 'touch');
    // icons only, evenly spaced under the badge; the open page: its icon gold, a gold bar at the rail's edge and a
    // soft gold tile behind it; the others a quiet grey
    const chip = o.chip ? 34 : 0;
    const y0 = top + 10 + bh + 14, ih = Math.min(70, (bot - 6 - chip - y0) / n), ts = Math.min(60, ih - 4);
    // a status chip at the rail's foot (OBD SHARED: another tool on the OBD port, qm_share.js)
    if (o.chip) { cv.roundRect(8, bot - 32, w - 16, 26, 6, [255, 122, 26, 46]); cv.text(o.chip, cx, bot - 14, 12, '#ff9a4a', { align: 'center', font: 'bold', spacing: 0.15 }); }
    // the open page's mark (the bar at the edge and the soft tile) glides to a newly picked page (qm_motion.js)
    if (o.sel !== selTo) { selFrom = selTo < 0 ? o.sel : selNow; selTo = o.sel; selAt = Date.now(); }
    const sk = Motion.ease(Motion.since(selAt) / 260);
    selNow = selFrom + (selTo - selFrom) * sk;
    if (selTo >= 0 && selTo < n) {
        const sy = y0 + selNow * ih + ih / 2;
        cv.fillRect(0, sy - ts / 2, 4, ts, GOLD);
        cv.roundRect(cx - ts / 2, sy - ts / 2, ts, ts, 10, [245, 184, 20, 30]);
    }
    o.items.forEach((it, i) => {
        const y = y0 + i * ih, on = i === o.sel, c = on ? GOLD : '#8a8e95', iy = y + ih / 2;
        // a press: a ring spreading from the icon's tile and fading
        const pk = Motion.pulseK('rail.' + i);
        if (pk >= 0) {
            const e = Motion.ease(pk), g = 2 + 9 * e, a = Math.round(200 * (1 - e));
            cv.strokeRoundRect(cx - ts / 2 - g, iy - ts / 2 - g, ts + 2 * g, ts + 2 * g, 10 + g, 2.5, [245, 184, 20, a]);
            cv.roundRect(cx - ts / 2, iy - ts / 2, ts, ts, 10, [245, 184, 20, Math.round(70 * (1 - e))]);
        }
        const foc = i === o.focus, k = Math.min(2.05, ts / 26) * (foc ? 1.14 : 1), draw = ICONS[it.icon];
        if (draw && foc) {
            // the iDrive controller on it: the icon itself lights up, a little bigger, bright, with a glow that follows
            // its own lines (the same strokes, wider and faint, under it)
            const P = pen(cx, iy, k), w0 = P.w;
            [[w0 * 4.2, 0.07], [w0 * 3, 0.12], [w0 * 1.9, 0.22]].forEach((g) => { P.w = g[0]; draw(cv, P, [245, 184, 20, Math.round(255 * g[1])]); });
            P.w = w0 * 1.1;
            draw(cv, P, on ? '#fff3cf' : '#ffffff');
        } else if (draw) draw(cv, pen(cx, iy, k), c);
        // the touch target (the controller's mark is drawn round it): a tile round the icon
        if (o.pick && typeof cv.target === 'function') cv.target(cx - ts / 2 + (o.offX || 0), iy - ts / 2, ts, ts, () => o.pick(i), 'side.' + i, ts / 2, 0, 'self', on);
    });
}

module.exports = { drawSide, ICONS, bigBadge };

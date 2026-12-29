'use strict';
/**
 * art.js - everything on the cluster that does not move, as one 8-bit picture.
 *
 * One byte a pixel: the top 4 bits pick a colour from a 16-colour palette, the low 4 bits are how much of it
 * covers the pixel. The cluster turns that into colour with two texture reads (shaders.js ART), so a whole
 * 1920x720 frame costs 1.4 MB instead of 5.5, a new colour theme is 64 bytes, and a number that changes is a
 * few hundred bytes.
 *
 * Plain Node 8 (the car runs 8.16.2).
 */
const zlib = require('zlib');
const FONTS = require('./fontdata');

/** Palette places (styles.js fills them); DIM is the text colour at part strength, not a place of its own. */
const PAL = { LINE: 0, ALT: 1, TEXT: 2, ACCENT: 3, HOT: 4, GEAR: 5, WARN: 6, COLD: 7, GO: 8, EMPTY: 9, FULL: 10, DIM: 16 };
const CUT = 'cut';                                     // not a colour: takes what is there away
const DIM = 0.64;
const RAD = Math.PI / 180;

const loaded = {};
/** A baked font: { w, h, cap, glyphs, px (coverage bytes) }. */
function font(name) {
    if (!loaded[name]) {
        const f = FONTS[name];
        loaded[name] = { w: f.w, h: f.h, cap: f.cap, glyphs: f.glyphs, px: zlib.inflateSync(Buffer.from(f.data, 'base64')) };
    }
    return loaded[name];
}
function textWidth(name, str, spacing) {
    const f = font(name), s = String(str);
    let w = 0;
    for (let i = 0; i < s.length; i++) { const g = f.glyphs[s.charCodeAt(i)]; if (g) w += g[6]; }
    return w + (spacing || 0) * Math.max(0, s.length - 1);
}

class Art {
    constructor(w, h) {
        this.w = w; this.h = h;
        this.px = Buffer.alloc(w * h);
        this.clip = [0, 0, w, h];
    }

    clear(x, y, w, h) {
        for (let r = Math.max(0, y); r < Math.min(this.h, y + h); r++) this.px.fill(0, r * this.w + x, r * this.w + Math.min(this.w, x + w));
    }
    /** The bytes of a rect, rows packed (a dirty rect for the client). */
    rows(x, y, w, h) {
        const out = Buffer.allocUnsafe(w * h);
        for (let r = 0; r < h; r++) this.px.copy(out, r * w, (y + r) * this.w + x, (y + r) * this.w + x + w);
        return out;
    }

    _put(x, y, pal, a) {
        const c = this.clip;
        if (x < c[0] || y < c[1] || x >= c[2] || y >= c[3]) return;
        if (pal === CUT) { const j = y * this.w + x, p = this.px[j]; this.px[j] = p & 240 | Math.min(p & 15, Math.round((1 - a) * 15)); return; }
        if (pal === PAL.DIM) { pal = PAL.TEXT; a *= DIM; }
        const i = y * this.w + x, v = Math.round(a * 15);
        if (v > (this.px[i] & 15)) this.px[i] = pal << 4 | v;
    }
    /** Fills where dist(px, py) (a signed distance in pixels) is inside; k: strength 0..1, a number or a function of (x, y). */
    fill(x0, y0, x1, y1, pal, k, dist) {
        const c = this.clip, fn = typeof k === 'function' ? k : null, kk = fn ? 1 : k === undefined ? 1 : k;
        x0 = Math.max(c[0], Math.floor(x0)); y0 = Math.max(c[1], Math.floor(y0));
        x1 = Math.min(c[2], Math.ceil(x1)); y1 = Math.min(c[3], Math.ceil(y1));
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const a = 0.5 - dist(x + 0.5, y + 0.5);
                if (a > 0) this._put(x, y, pal, Math.min(1, a) * (fn ? fn(x, y) : kk));
            }
        }
        return this;
    }

    line(xa, ya, xb, yb, width, pal, k) {
        const r = width / 2, dx = xb - xa, dy = yb - ya, l2 = dx * dx + dy * dy || 1;
        return this.fill(Math.min(xa, xb) - r - 1, Math.min(ya, yb) - r - 1, Math.max(xa, xb) + r + 1, Math.max(ya, yb) + r + 1, pal, k, (x, y) => {
            const t = Math.max(0, Math.min(1, ((x - xa) * dx + (y - ya) * dy) / l2));
            return Math.hypot(x - xa - t * dx, y - ya - t * dy) - r;
        });
    }
    path(pts, width, pal, k) {
        for (let i = 1; i < pts.length; i++) this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], width, pal, k);
        return this;
    }
    /** A filled polygon, anti-aliased. */
    poly(pts, pal, k) {
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = pts.length;
        return this.fill(Math.min.apply(null, xs) - 1, Math.min.apply(null, ys) - 1, Math.max.apply(null, xs) + 1, Math.max.apply(null, ys) + 1, pal, k, (x, y) => {
            let d = Infinity, inside = false;
            for (let i = 0, j = n - 1; i < n; j = i++) {
                const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1], wx = x - pts[i][0], wy = y - pts[i][1];
                const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
                d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
                if ((pts[i][1] > y) !== (pts[j][1] > y) && x < (pts[j][0] - pts[i][0]) * (y - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) inside = !inside;
            }
            return inside ? -d : d;
        });
    }
    /** A rounded rect: filled, or its outline with stroke > 0. */
    rrect(x, y, w, h, r, pal, k, stroke) {
        const cx = x + w / 2, cy = y + h / 2, s = stroke || 0;
        return this.fill(x - 1, y - 1, x + w + 1, y + h + 1, pal, k, (px, py) => {
            const qx = Math.abs(px - cx) - w / 2 + r, qy = Math.abs(py - cy) - h / 2 + r;
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(0, Math.max(qx, qy)) - r;
            return s ? Math.abs(d + s / 2) - s / 2 : d;
        });
    }
    circle(cx, cy, r, pal, k, stroke) {
        const s = stroke || 0;
        return this.fill(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, pal, k, (x, y) => {
            const d = Math.hypot(x - cx, y - cy) - r;
            return s ? Math.abs(d + s / 2) - s / 2 : d;
        });
    }
    /** A ring piece at radius r, width w, from a0 to a1 degrees (clockwise, 0 = up). */
    arc(cx, cy, r, w, a0, a1, pal, k) {
        const mid = (a0 + a1) / 2 * RAD, half = (a1 - a0) / 2 * RAD, R = r + w / 2 + 1;
        // only the box the piece needs: its ends and the extremes between them
        const pts = [a0, a1];
        for (let q = Math.ceil(a0 / 90) * 90; q <= a1; q += 90) pts.push(q);
        const X = [], Y = [];
        pts.forEach((a) => [r - w / 2 - 1, R].forEach((q) => { X.push(cx + Math.sin(a * RAD) * q); Y.push(cy - Math.cos(a * RAD) * q); }));
        return this.fill(Math.min.apply(null, X) - 1, Math.min.apply(null, Y) - 1, Math.max.apply(null, X) + 1, Math.max.apply(null, Y) + 1, pal, k, (x, y) => {
            const dx = x - cx, dy = y - cy, q = Math.hypot(dx, dy), ring = Math.abs(q - r) - w / 2;
            if (ring > 1) return ring;
            let a = Math.atan2(dx, -dy) - mid;
            a -= Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
            return Math.max(ring, (Math.abs(a) - half) * q);
        });
    }

    /** Text; (x, y) is the baseline. align 'left' | 'center' | 'right'. Returns its width. */
    text(name, str, x, y, pal, opts) {
        const o = opts || {}, f = font(name), s = String(str), sp = o.spacing || 0, w = textWidth(name, s, sp), k = o.k === undefined ? 1 : o.k;
        let pen = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
        for (let i = 0; i < s.length; i++) {
            const g = f.glyphs[s.charCodeAt(i)];
            if (!g) continue;
            const ox = Math.round(pen + g[4]), oy = Math.round(y + g[5]);
            for (let r = 0; r < g[3]; r++) {
                for (let q = 0; q < g[2]; q++) {
                    const a = f.px[(g[1] + r) * f.w + g[0] + q];
                    if (a > 4) this._put(ox + q, oy + r, pal, a / 255 * k);
                }
            }
            pen += g[6] + sp;
        }
        return w;
    }
}

module.exports = { Art, PAL, CUT, font, textWidth };

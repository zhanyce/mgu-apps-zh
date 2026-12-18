'use strict';
/**
 * qm_mglass.js - the M Sport look's panel: deep-blue glass (lit at the top, near black at the foot), a soft blue
 * top line, a faint outline and a short blue accent bar, in the QM cut-corner shape (top right, bottom left) so
 * every page keeps its layout. Each page's panel() calls glass() first: false while QM Gold is the look.
 */
const S = require('./qm_mstyle');
const Motion = require('./qm_motion');
const TOP = [21, 36, 70], FOOT = [7, 11, 22];


/* ---- facets: the owner's background (navy, big hexagons drawn in thin pale lines at 0 / 60 / 120 degrees, a few
 * lighter translucent facets, one brighter diagonal) as one pattern across the page, showing through every panel.
 * Each panel draws the part inside it (clipped to its own convex outline), so the lines run on from panel to panel
 * across the gaps. Geometry clipped once per panel shape and kept (PATTERN_KEEP). ---- */
const TW = 1560, TH = 640;                // the pattern's tile (page units), repeated across
const SQ = Math.sqrt(3) / 2;
const hexPts = (cx, cy, r) => [[cx - r, cy], [cx - r / 2, cy - r * SQ], [cx + r / 2, cy - r * SQ], [cx + r, cy], [cx + r / 2, cy + r * SQ], [cx - r / 2, cy + r * SQ]];
const hexLines = (cx, cy, r) => { const p = hexPts(cx, cy, r); return p.map((a, i) => [a, p[(i + 1) % 6]]); };
const LINE = [175, 200, 245], FACE = [60, 105, 200];
const PATTERN = {
    // [a, b, alpha, width]
    lines: [].concat(
        hexLines(300, 300, 300).map((l) => l.concat([80, 1.2])),
        hexLines(1080, 380, 330).map((l) => l.concat([74, 1.2])),
        hexLines(1560, 90, 250).map((l) => l.concat([64, 1.2])),
        hexLines(720, -40, 190).map((l) => l.concat([30, 1])),
        hexLines(1080, 380, 235).map((l) => l.concat([26, 1])),
        [[[40, 700], [470, -45], 140, 1.4],            // the brighter diagonal
         [[1310, -45], [1740, 700], 95, 1.2]]),
    // [polygon, alpha]
    faces: [
        [[[560, -45], [700, -45], [1130, 700], [990, 700]], 34],                     // a lighter band at 60 degrees
        [hexPts(1080, 380, 235), 26],
        [[[0, 470], [140, 470], [0, 712]], 16],
        [[[1180, -45], [1235, -45], [905, 527], [850, 527]], 38],                    // the narrow bright slash
    ],
};
// the pattern a little quieter than drawn above: lines at 3/4, the lighter faces at 4/5
PATTERN.lines.forEach((l) => { l[2] = Math.round(l[2] * 0.75); });
PATTERN.faces.forEach((f) => { f[1] = Math.round(f[1] * 0.8); });
function area(P) { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
/** Segment ab clipped to convex polygon P (Cyrus-Beck); null when outside. */
function clipSeg(a, b, P, sgn) {
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    for (let i = 0; i < P.length; i++) {
        const p = P[i], q = P[(i + 1) % P.length];
        const nx = sgn * (p[1] - q[1]), ny = sgn * (q[0] - p[0]);          // inward normal
        const num = nx * (a[0] - p[0]) + ny * (a[1] - p[1]), den = nx * dx + ny * dy;
        if (Math.abs(den) < 1e-9) { if (num < 0) return null; continue; }
        const t = -num / den;
        if (den > 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
        if (t0 > t1) return null;
    }
    return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
}
/** Polygon S clipped to convex polygon P (Sutherland-Hodgman). */
function clipPoly(S0, P, sgn) {
    let out = S0;
    for (let i = 0; i < P.length && out.length; i++) {
        const p = P[i], q = P[(i + 1) % P.length], inp = out; out = [];
        const side = (v) => sgn * ((q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]));
        for (let j = 0; j < inp.length; j++) {
            const c = inp[j], d = inp[(j + 1) % inp.length], sc = side(c), sd = side(d);
            if (sc >= 0) out.push(c);
            if ((sc >= 0) !== (sd >= 0)) { const t = sc / (sc - sd); out.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); }
        }
    }
    return out.length >= 3 ? out : null;
}
const KEEP = new Map();
function facetsOf(P) {
    const key = P.map((q) => Math.round(q[0]) + ',' + Math.round(q[1])).join(' ');
    let g = KEEP.get(key);
    if (g) return g;
    const sgn = area(P) > 0 ? 1 : -1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    P.forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
    g = { lines: [], faces: [] };
    for (let ti = Math.floor((x0 - 600) / TW); ti * TW <= x1 + 600; ti++) {
        for (let tj = Math.floor((y0 - 400) / TH); tj * TH <= y1 + 400; tj++) {
            const ox = ti * TW, oy = tj * TH, mv = (v) => [v[0] + ox, v[1] + oy];
            PATTERN.faces.forEach((f) => { const c = clipPoly(f[0].map(mv), P, sgn); if (c) g.faces.push([c, f[1]]); });
            PATTERN.lines.forEach((l) => { const c = clipSeg(mv(l[0]), mv(l[1]), P, sgn); if (c && Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) > 2) g.lines.push([c, l[2], l[3]]); });
        }
    }
    if (KEEP.size > 300) KEEP.clear();
    KEEP.set(key, g);
    return g;
}
/** The pattern inside the convex panel outline P (call after the panel's fill, before its edge lines). */
function facets(cv, P) {
    if (!S.on() || typeof cv.fill !== 'function') return;
    const g = facetsOf(P);
    g.faces.forEach((f) => cv.fill(f[0], FACE.concat(f[1])));
    if (typeof cv.stroke === 'function') g.lines.forEach((l) => cv.stroke(l[0], l[2], LINE.concat(l[1])));
}

function glass(cv, x, y, w, h, k, acc) {
    if (!S.on()) return false;
    k = k == null ? 22 : k;
    if (k <= 0) k = 0.001;
    const L = (yy) => (yy > y + h - k ? x + (yy - (y + h - k)) : x);
    const R = (yy) => (yy < y + k ? x + w - k + (yy - y) : x + w);
    const pts = [[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]];
    rects.push({ cv, x, y, w, h, pts }); if (rects.length > 64) rects.shift();
    cv.fill(pts, FOOT.concat(240));
    // the gradient as slices between the edges (breaks at the corners, so the slices follow the cut)
    const ys = [];
    const N = Math.max(12, Math.min(64, Math.round(h / 5)));     // fine steps: no visible bands
    for (let i = 0; i <= N; i++) ys.push(y + (h * i) / N);
    ys.push(y + k, y + h - k); ys.sort((a, b) => a - b);
    for (let i = 0; i < ys.length - 1; i++) {
        const ya = Math.floor(ys[i]), yb = Math.min(y + h, Math.ceil(ys[i + 1]) + 1);
        if (yb <= ya) continue;
        const t = Math.pow(1 - ((ya + yb) / 2 - y) / h, 1.6);
        const c = [0, 1, 2].map((j) => Math.round(FOOT[j] + (TOP[j] - FOOT[j]) * t)).concat(255);
        cv.quad([[L(ya), ya], [R(ya), ya], [R(yb), yb], [L(yb), yb]], c);
    }
    facets(cv, pts);
    cv.stroke(pts.concat([pts[0]]), 1.2, [120, 165, 235, 34]);
    cv.stroke([[x + 1, y + 1], [x + w - k, y + 1]], 1.5, [150, 195, 255, 60]);
    if (acc !== false) {
        // the M stripe at the top left: blue, violet, red, slanted pieces (a given acc: one bar in that colour)
        const seg = (x0, len, c) => cv.quad([[x0 + 2, y], [x0 + len + 2, y], [x0 + len, y + 3], [x0, y + 3]], c);
        if (acc) seg(x + 10, 60, acc);
        else { seg(x + 10, 40, [47, 116, 255, 255]); seg(x + 54, 10, [122, 72, 214, 255]); seg(x + 68, 14, [255, 43, 61, 255]); }
    }
    return true;
}

/* ---- pictures on glass: QM's drawings are pre-mixed over the old flat panel (#15171b) and draw opaque; on the
 * glass their background is moved, row by row, to the glass colour behind it, so they sit on the panel with no box. ---- */
const rects = [];               // the glass panels drawn lately (newest last): the canvas and the rect in its own units
const BG = [21, 23, 27];
function under(cv, cx, cy) { for (let i = rects.length - 1; i >= 0; i--) { const r = rects[i]; if (r.cv === cv && cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h) return r; } return null; }
function glassAt(r, yy) {
    const t = Math.pow(Math.max(0, Math.min(1, 1 - (yy - r.y) / r.h)), 1.6);
    return [0, 1, 2].map((j) => FOOT[j] + (TOP[j] - FOOT[j]) * t);
}
/**
 * The panel's look behind a picture, pixel by pixel: the glass gradient with the line pattern (facets) over it, as
 * glass() and facets() draw it, for a picture w x h pixels drawn at x, y, dw x dh over panel r. RGB, w*h*3.
 */
function backdrop(w, h, x, y, dw, dh, r) {
    const bg = new Float32Array(w * h * 3);
    const sx = w / dw, sy = h / dh;
    for (let row = 0; row < h; row++) {
        const g = glassAt(r, y + (row + 0.5) / sy);
        for (let i = row * w * 3, e = i + w * 3; i < e; i += 3) { bg[i] = g[0]; bg[i + 1] = g[1]; bg[i + 2] = g[2]; }
    }
    if (!r.pts) return bg;
    const g = facetsOf(r.pts);
    const blend = (i, c, a) => { bg[i] += (c[0] - bg[i]) * a; bg[i + 1] += (c[1] - bg[i + 1]) * a; bg[i + 2] += (c[2] - bg[i + 2]) * a; };
    const toPx = (q) => [(q[0] - x) * sx - 0.5, (q[1] - y) * sy - 0.5];      // panel units -> pixel centres
    g.faces.forEach((f) => {
        const P = f[0].map(toPx), a = f[1] / 255, sg = area(P) > 0 ? 1 : -1;
        let x0 = w, x1 = -1, y0 = h, y1 = -1;
        P.forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
        const ya = Math.max(0, Math.floor(y0)), yb = Math.min(h - 1, Math.ceil(y1)), xa = Math.max(0, Math.floor(x0)), xb = Math.min(w - 1, Math.ceil(x1));
        for (let py = ya; py <= yb; py++) {
            for (let px = xa; px <= xb; px++) {
                let inside = true;
                for (let j = 0; j < P.length && inside; j++) {
                    const p0 = P[j], p1 = P[(j + 1) % P.length];
                    if (sg * ((p1[0] - p0[0]) * (py - p0[1]) - (p1[1] - p0[1]) * (px - p0[0])) < 0) inside = false;
                }
                if (inside) blend((py * w + px) * 3, FACE, a);
            }
        }
    });
    g.lines.forEach((l) => {
        const a0 = toPx(l[0][0]), a1 = toPx(l[0][1]), al = l[1] / 255, hw = (l[2] / 2) * (sx + sy) / 2;
        const dx = a1[0] - a0[0], dy = a1[1] - a0[1], len2 = dx * dx + dy * dy || 1;
        const xa = Math.max(0, Math.floor(Math.min(a0[0], a1[0]) - hw - 1)), xb = Math.min(w - 1, Math.ceil(Math.max(a0[0], a1[0]) + hw + 1));
        const ya = Math.max(0, Math.floor(Math.min(a0[1], a1[1]) - hw - 1)), yb = Math.min(h - 1, Math.ceil(Math.max(a0[1], a1[1]) + hw + 1));
        for (let py = ya; py <= yb; py++) {
            for (let px = xa; px <= xb; px++) {
                const t = Math.max(0, Math.min(1, ((px - a0[0]) * dx + (py - a0[1]) * dy) / len2));
                const d = Math.hypot(px - (a0[0] + dx * t), py - (a0[1] + dy * t));
                const cov = Math.max(0, Math.min(1, hw + 0.5 - d));
                if (cov > 0) blend((py * w + px) * 3, LINE, al * cov);
            }
        }
    });
    return bg;
}
/**
 * Which pixels of a picture are open background (0..1): near the old panel colour AND joined to the picture's edge
 * (a flood fill from its border), softened over a few pixels. The line pattern shows there only; dark parts inside the
 * drawing (a tip's inside, the bumper, the turbo's shadows) get the plain glass colour, so no line runs through them.
 * Worked out once per picture.
 */
const OPEN = new WeakMap();
function openOf(src, w, h) {
    const m = OPEN.get(src);
    if (m && m.w === w && m.h === h) return m.a;
    const n = w * h, near = new Uint8Array(n), seen = new Uint8Array(n), stack = new Int32Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) near[p] = Math.max(Math.abs(src[i] - BG[0]), Math.abs(src[i + 1] - BG[1]), Math.abs(src[i + 2] - BG[2])) <= 6 ? 1 : 0;
    let sp = 0;
    const push = (p) => { if (near[p] && !seen[p]) { seen[p] = 1; stack[sp++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (sp) {
        const p = stack[--sp], x = p % w;
        if (x > 0) push(p - 1);
        if (x < w - 1) push(p + 1);
        if (p >= w) push(p - w);
        if (p < n - w) push(p + w);
    }
    // softened: a 7 px box, twice (rows then columns)
    let a = new Float32Array(n), t = new Float32Array(n);
    for (let p = 0; p < n; p++) a[p] = seen[p];
    const R = 3;
    for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let sum = 0, c = 0;
                for (let k = -R; k <= R; k++) { const xx = x + k; if (xx >= 0 && xx < w) { sum += a[y * w + xx]; c++; } }
                t[y * w + x] = sum / c;
            }
        }
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let sum = 0, c = 0;
                for (let k = -R; k <= R; k++) { const yy = y + k; if (yy >= 0 && yy < h) { sum += t[yy * w + x]; c++; } }
                a[y * w + x] = sum / c;
            }
        }
    }
    // (inside the open background it stays whole; only its edge is softened)
    for (let p = 0; p < n; p++) if (seen[p]) a[p] = Math.max(a[p], 0.5 + a[p] / 2);
    OPEN.set(src, { w, h, a });
    return a;
}
/** src RGBA (w x h) drawn at x, y, dw x dh over panel r -> a copy with its background moved to the panel's look
 * behind it: the glass colour everywhere the drawing is background-dark, and the line pattern too where that is open
 * background, so the picture sits on the panel with no box and no lines run through the drawing. */
function rekey(src, w, h, y, dh, r, x, dw) {
    const out = new Uint8Array(src.length);
    const pat = backdrop(w, h, x == null ? r.x : x, y, dw == null ? r.w : dw, dh, r), open = openOf(src, w, h);
    for (let row = 0; row < h; row++) {
        const g = glassAt(r, y + (row + 0.5) * dh / h);
        for (let col = 0; col < w; col++) {
            const p = row * w + col, i = p * 4, b = p * 3, a = open[p];
            const d = Math.max(Math.abs(src[i] - BG[0]), Math.abs(src[i + 1] - BG[1]), Math.abs(src[i + 2] - BG[2]));
            const k = d <= 4 ? 1 : d >= 26 ? 0 : 1 - (d - 4) / 22;
            for (let c = 0; c < 3; c++) {
                const back = g[c] + (pat[b + c] - g[c]) * a;
                out[i + c] = Math.max(0, Math.min(255, Math.round(src[i + c] + (back - BG[c]) * k)));
            }
            out[i + 3] = src[i + 3];
        }
    }
    return out;
}
let imgInstalled = false;
function installImages(R, C) {
    if (imgInstalled) return;
    imgInstalled = true;
    // GPU: pictures by id. Keep each id's own pixels; re-send it re-keyed for where it is drawn (only when that changes)
    const SRC = new Map(), KEYED = new Map(), CHURN = new Map(), MULTI = new Set(), origSet = R.setImage;
    R.setImage = function (id, w, h, data) { SRC.set(id, { w, h, data }); KEYED.delete(id); return origSet.call(this, id, w, h, data); };
    const P = R.Recorder && R.Recorder.prototype;
    if (P && typeof P.image === 'function') {
        const oi = P.image;
        P.image = function (id, x, y, w, h) {
            // a page fading in (qm_motion.js): a picture can't fade (it draws opaque), so it waits until the page is in
            if (Motion.fadeNow(this) < 1) return this;
            const src = SRC.get(id);
            if (src) {
                // (a picture id drawn in more than one place a frame holds one set of pixels: it gets the plain glass
                // behind it, which is the same everywhere in a row, not the pattern of one place: no re-sending each frame)
                const multi = MULTI.has(id);
                const r = S.on() ? under(this, x + w / 2, y + h / 2) : null;
                const key = r ? (multi ? [r.y, r.h, Math.round(y), Math.round(h)] : [r.x, r.y, r.w, r.h, Math.round(x), Math.round(y), Math.round(w), Math.round(h)]).join() : '';
                if ((KEYED.get(id) || '') !== key) {
                    const now = Date.now(), c = CHURN.get(id) || { t: now, n: 0 };
                    if (now - c.t > 1000) { c.t = now; c.n = 0; }
                    if (++c.n > 3 && !multi) MULTI.add(id);
                    CHURN.set(id, c);
                    origSet(id, src.w, src.h, r ? (multi ? rekey(src.data, src.w, src.h, y, h, Object.assign({}, r, { pts: null }), x, w) : rekey(src.data, src.w, src.h, y, h, r, x, w)) : src.data);
                    if (key) KEYED.set(id, key); else KEYED.delete(id);
                }
            }
            return oi.call(this, id, x, y, w, h);
        };
    }
    // software canvases: the pixels come with the call
    const memo = new WeakMap();
    // (only where the glass was drawn on the same canvas: a replay of recorded frames onto another canvas is left alone)
    [C.Canvas && C.Canvas.prototype, C.ScaledCanvas && C.ScaledCanvas.prototype].forEach((Q) => {
        if (!Q || typeof Q.drawImage !== 'function') return;
        const od = Q.drawImage;
        Q.drawImage = function (src, sw, sh, x, y, w, h) {
            if (Motion.fadeNow(this) < 1) return this;     // (a page fading in: as above)
            const r = S.on() && src && src.length === sw * sh * 4 ? under(this, x + w / 2, y + h / 2) : null;
            if (r) {
                const key = [r.x, r.y, r.w, r.h, Math.round(x), Math.round(y), Math.round(w), Math.round(h)].join(), m = memo.get(src);
                let d = m && m.key === key ? m.d : null;
                if (!d) { d = rekey(src, sw, sh, y, h, r, x, w); memo.set(src, { key, d }); }
                return od.call(this, d, sw, sh, x, y, w, h);
            }
            return od.call(this, src, sw, sh, x, y, w, h);
        };
    });
}
/** The page's frame (M Sport): a blue line down its left margin, a red one down its right, as the Dash. */
function frame(cv, W, top, bot) { frameX(cv, 11, W - 11, top, bot); }
/** The same frame at given x (the kit's pages: either side of the centred page). */
function frameX(cv, xl, xr, top, bot) {
    if (!S.on()) return;
    [[xl, [47, 116, 255]], [xr, [255, 43, 61]]].forEach(([x, c]) => {
        cv.quad([[x - 4, top + 24], [x + 4, top + 24], [x + 4, bot - 10], [x - 4, bot - 10]], c.concat(34));
        cv.quad([[x - 1.25, top + 24], [x + 1.25, top + 24], [x + 1.25, bot - 10], [x - 1.25, bot - 10]], c.concat(230));
    });
}
module.exports = { glass, facets, installImages, rekey, frame, frameX };

'use strict';
/**
 * Draws text into a widget's RGBA buffer from the pre-baked bitmap fonts in
 * hud/fonts/ (made on the Mac by tools/bake_fonts.py; the car does no font
 * rasterizing). Each font is JSON: glyph metrics plus the atlas as one alpha
 * byte per pixel (base64). We tint the coverage with the requested colour.
 *
 *   drawText(boxW, boxH, text, { font, color, align, spacing, glow }) -> RGBA Buffer (boxW*boxH*4)
 *
 * align: 'left' | 'center' | 'right' within the box; x shifts the start (px). The text's cell top sits at
 * the box top (y = 0). spacing: extra px between characters. glow: 0..1, a soft
 * halo in the same colour under the text (the HUD look); 0 = none.
 * Output is straight (non-premultiplied) RGBA, as cluster-render image layers take it.
 */
const data = require('./hud_data');

const loadedFonts = new Map();
const warnedMissing = new Set();

function loadFont(name) {
    if (loadedFonts.has(name)) return loadedFonts.get(name);
    const metrics = data.json('fonts/' + name + '.json');
    if (!metrics || !metrics.glyphs || !metrics.alpha) throw new Error('font "' + name + '" is missing from hud/fonts');
    const alpha = Buffer.from(metrics.alpha, 'base64');
    if (alpha.length !== metrics.width * metrics.height) throw new Error('font "' + name + '": atlas size does not match');
    const font = { width: metrics.width, alpha, metrics: { size: metrics.size, cellHeight: metrics.cellHeight, baseline: metrics.baseline, glyphs: metrics.glyphs } };
    loadedFonts.set(name, font);
    return font;
}

function glyphOf(font, ch) {
    const g = font.metrics.glyphs[ch];
    if (g) return g;
    if (!warnedMissing.has(ch)) { warnedMissing.add(ch); console.warn('[hud_text] font has no glyph for ' + JSON.stringify(ch)); }
    return font.metrics.glyphs[' '] || { x: 0, y: 0, w: 0, h: 0, ox: 0, advance: 0 };
}

/** Width in px of `text` in `fontName` with `spacing`. */
function measure(text, fontName, spacing) {
    const font = loadFont(fontName);
    const chars = String(text).split('');
    let w = 0;
    chars.forEach((ch, i) => { w += glyphOf(font, ch).advance + (i < chars.length - 1 ? (spacing || 0) : 0); });
    return w;
}

/** Coverage mask (boxW*boxH bytes) of the text laid out in the box. */
function mask(boxW, boxH, text, opts) {
    const font = loadFont(opts.font);
    const spacing = opts.spacing || 0;
    const out = Buffer.alloc(boxW * boxH, 0);
    const width = measure(text, opts.font, spacing);
    let pen = (opts.x || 0) + (opts.align === 'right' ? boxW - width : opts.align === 'center' ? Math.round((boxW - width) / 2) : 0);
    const offY = opts.offsetY || 0;
    for (const ch of String(text)) {
        const g = glyphOf(font, ch);
        const x0 = Math.round(pen + g.ox);       // spacing can be fractional: snap each glyph to a pixel
        for (let y = 0; y < g.h; y++) {
            const dy = y + offY;
            if (dy < 0 || dy >= boxH) continue;
            const srcRow = (g.y + y) * font.width + g.x;
            const dstRow = dy * boxW;
            for (let x = 0; x < g.w; x++) {
                const dx = x0 + x;
                if (dx < 0 || dx >= boxW) continue;
                const a = font.alpha[srcRow + x];
                if (a > out[dstRow + dx]) out[dstRow + dx] = a; // overlapping cells: keep the stronger ink
            }
        }
        pen += g.advance + spacing;
    }
    return out;
}

/** Separable box blur on a coverage mask, radius r, `passes` times (~gaussian at 3). */
function blur(src, w, h, r, passes) {
    let a = Buffer.from(src);
    let b = Buffer.alloc(a.length);
    const n = 2 * r + 1;
    for (let p = 0; p < passes; p++) {
        for (let y = 0; y < h; y++) {           // horizontal
            const row = y * w;
            let sum = 0;
            for (let x = -r; x <= r; x++) sum += a[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) {
                b[row + x] = (sum / n) | 0;
                sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
            }
        }
        for (let x = 0; x < w; x++) {           // vertical
            let sum = 0;
            for (let y = -r; y <= r; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) {
                a[y * w + x] = (sum / n) | 0;
                sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
            }
        }
    }
    return a;
}

function drawText(boxW, boxH, text, opts) {
    let m = mask(boxW, boxH, text, opts);
    if (opts.scale && opts.scale > 0 && opts.scale !== 1) m = scaleMask(m, boxW, boxH, opts.scale);
    return tint(m, boxW, boxH, opts);
}

/**
 * The mask drawn smaller or larger by `s` about the middle of its ink (M8 Cluster 1.3.0: the R8 style's rev numbers grow as
 * the needle nears them, text "grow" in hud.js). Each pixel is the mean of four bilinear samples, so a smaller number keeps
 * smooth edges; the box stays the same size.
 */
function scaleMask(m, w, h, s) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            if (!m[row + x]) continue;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
    }
    if (x1 < 0) return m;
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, inv = 1 / s, o = 0.25 * inv;
    const at = (x, y) => {
        if (x <= -1 || y <= -1 || x >= w || y >= h) return 0;
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
        const px = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : m[yy * w + xx]);
        return (px(xi, yi) * (1 - fx) + px(xi + 1, yi) * fx) * (1 - fy) + (px(xi, yi + 1) * (1 - fx) + px(xi + 1, yi + 1) * fx) * fy;
    };
    const out = Buffer.alloc(w * h, 0);
    for (let y = 0; y < h; y++) {
        const sy = cy + (y + 0.5 - cy) * inv - 0.5;
        for (let x = 0; x < w; x++) {
            const sx = cx + (x + 0.5 - cx) * inv - 0.5;
            const v = (at(sx - o, sy - o) + at(sx + o, sy - o) + at(sx - o, sy + o) + at(sx + o, sy + o)) / 4;
            if (v > 0.5) out[y * w + x] = Math.min(255, Math.round(v));
        }
    }
    return out;
}

/** Colour a coverage mask (plus optional glow) into straight RGBA. opts: color, color2 (bottom, for a gradient), glow, font. */
function tint(m, boxW, boxH, opts) {
    const color = opts.color || [255, 255, 255, 255];
    let halo = null;
    const glow = opts.glow || 0;
    if (glow > 0) {
        const r = Math.max(2, Math.round(loadFont(opts.font).metrics.size / 24));
        halo = blur(m, boxW, boxH, r, 2);
    }
    const out = Buffer.alloc(boxW * boxH * 4, 0);
    const ca = color[3] / 255;
    const c2 = opts.color2;          // optional: the colour at the bottom of the box (a top-to-bottom gradient)
    let rowC = color, row = -1;
    for (let i = 0; i < m.length; i++) {
        let a = m[i] / 255;
        if (halo) a = a + (1 - a) * (halo[i] / 255) * glow; // glyph over its own halo
        if (a <= 0) continue;
        if (c2) {
            const y = Math.floor(i / boxW);
            if (y !== row) { row = y; const f = boxH > 1 ? y / (boxH - 1) : 0; rowC = [0, 1, 2].map((j) => Math.round(color[j] + (c2[j] - color[j]) * f)); }
        }
        const o = i * 4;
        out[o] = rowC[0]; out[o + 1] = rowC[1]; out[o + 2] = rowC[2];
        out[o + 3] = Math.round(a * ca * 255);
    }
    return out;
}

/**
 * The text laid along a circle's top (M8 Cluster 1.3.0: the R8 style's "1/min x 1000" curved round the dial's middle):
 * arc [cx, cy, r] in box px, the baseline on the circle, centred at the top, each glyph turned to follow it (tops outward).
 * Drawn once (a still label), with bilinear samples from the font's atlas.
 */
function arcMask(boxW, boxH, text, opts) {
    const font = loadFont(opts.font), sp = opts.spacing || 0, cx = opts.arc[0], cy = opts.arc[1], r = opts.arc[2];
    const out = Buffer.alloc(boxW * boxH, 0), base = font.metrics.baseline;
    const at = (g, x, y) => {
        if (x <= -1 || y <= -1 || x >= g.w || y >= g.h) return 0;
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
        const px = (xx, yy) => (xx < 0 || yy < 0 || xx >= g.w || yy >= g.h ? 0 : font.alpha[(g.y + yy) * font.width + g.x + xx]);
        return (px(xi, yi) * (1 - fx) + px(xi + 1, yi) * fx) * (1 - fy) + (px(xi, yi + 1) * (1 - fx) + px(xi + 1, yi + 1) * fx) * fy;
    };
    let pen = -measure(text, opts.font, sp) / 2;
    for (const ch of String(text)) {
        const g = glyphOf(font, ch), mid = pen + g.advance / 2;
        const phi = -Math.PI / 2 + mid / r, bx = cx + r * Math.cos(phi), by = cy + r * Math.sin(phi);
        const ca = Math.cos(phi + Math.PI / 2), sa = Math.sin(phi + Math.PI / 2);
        const u0 = pen + g.ox - mid, v0 = -base;
        const pts = [[u0, v0], [u0 + g.w, v0], [u0, v0 + g.h], [u0 + g.w, v0 + g.h]].map((q) => [bx + q[0] * ca - q[1] * sa, by + q[0] * sa + q[1] * ca]);
        const x0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q[0])))), x1 = Math.min(boxW - 1, Math.ceil(Math.max(...pts.map((q) => q[0]))));
        const y0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q[1])))), y1 = Math.min(boxH - 1, Math.ceil(Math.max(...pts.map((q) => q[1]))));
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const dx = x + 0.5 - bx, dy = y + 0.5 - by;
                const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
                const a = at(g, u - u0 - 0.5, v - v0 - 0.5);
                const o = y * boxW + x;
                if (a > out[o]) out[o] = Math.min(255, Math.round(a));
            }
        }
        pen += g.advance + sp;
    }
    return out;
}

module.exports = { drawText, mask, tint, measure, loadFont, arcMask };

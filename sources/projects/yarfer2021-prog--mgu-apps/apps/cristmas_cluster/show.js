'use strict';

/*
 * Full-panel "wall of telltales" artwork for CristmasCluster.
 *
 * The whole 1920x720 panel is covered: two dial clusters, each holding three
 * rings of ISO-style warning telltales, plus a centre column (big fuel-pump
 * symbol with rows of icons above and below). Icons are split into 4 colour
 * groups; the groups rotate hue together over time (like the garland) and
 * pulse in sequence, so the whole panel shimmers in waves.
 *
 * The image layer is transparent (the fullscreen shader in panel_bg.js is the
 * backdrop) and is uploaded small and stretched by the renderer, so pixel
 * memory stays cheap no matter how dense the artwork is.
 */

const W = 1920, H = 720;

// 4 garland colours, rotated across the groups over time
const HUES = [
    [255, 92, 84],    // red
    [80, 228, 138],   // green
    [255, 204, 84],   // gold
    [88, 172, 255]    // blue
];
const HUE_ROTATE_SEC = 5;

function put(buf, x, y, color, alpha, width, height) {
    width = width || W; height = height || H;
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    buf[i] = color[0]; buf[i + 1] = color[1]; buf[i + 2] = color[2]; buf[i + 3] = alpha;
}
function stamp(buf, cx, cy, r, color, alpha, width, height) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r) put(buf, cx + x, cy + y, color, alpha, width, height);
    }
}
function lineT(buf, x0, y0, x1, y1, color, alpha, width, height, thick) {
    const dx = x1 - x0, dy = y1 - y0;
    const n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    const r = Math.max(1, Math.round(thick / 2));
    for (let i = 0; i <= n; i++) {
        stamp(buf, x0 + dx * i / n, y0 + dy * i / n, r, color, alpha, width, height);
    }
}
function polyline(buf, pts, color, alpha, width, height, thick) {
    for (let i = 0; i + 1 < pts.length; i++) {
        lineT(buf, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], color, alpha, width, height, thick);
    }
}
function circleOutline(buf, cx, cy, r, thick, color, alpha, width, height) {
    const rOut = r + thick / 2, rIn = Math.max(0, r - thick / 2);
    const rr = Math.ceil(rOut);
    for (let y = -rr; y <= rr; y++) {
        for (let x = -rr; x <= rr; x++) {
            const d2 = x * x + y * y;
            if (d2 <= rOut * rOut && d2 >= rIn * rIn) put(buf, cx + x, cy + y, color, alpha, width, height);
        }
    }
}
// arc in canvas convention: degrees, 0 = east, 90 = south (y grows downwards)
function arc(buf, cx, cy, r, a0, a1, thick, color, alpha, width, height) {
    const len = Math.abs(a1 - a0);
    const n = Math.max(1, Math.ceil((len * Math.PI / 180) * r * 1.4));
    const rr = Math.max(1, Math.round(thick / 2));
    for (let i = 0; i <= n; i++) {
        const a = (a0 + (a1 - a0) * (i / n)) * Math.PI / 180;
        stamp(buf, cx + Math.cos(a) * r, cy + Math.sin(a) * r, rr, color, alpha, width, height);
    }
}

// ---- glyphs (24-unit grid, y down) --------------------------------------
function drawIcon(buf, cx, cy, size, kind, color, alpha, width, height) {
    width = width || W; height = height || H;
    const k = size / 24;
    const X = v => cx + (v - 12) * k;
    const Y = v => cy + (v - 12) * k;
    const T = Math.max(1.4, 2.1 * k);
    const line = (x0, y0, x1, y1, t) => lineT(buf, X(x0), Y(y0), X(x1), Y(y1), color, alpha, width, height, t || T);
    const pline = (pts, t) => polyline(buf, pts.map(p => [X(p[0]), Y(p[1])]), color, alpha, width, height, t || T);
    const disc = (x, y, r, a) => stamp(buf, X(x), Y(y), Math.max(1, Math.round(r * k)), color, (a === undefined ? alpha : a), width, height);
    const ring = (x, y, r, t) => circleOutline(buf, X(x), Y(y), r * k, (t || T), color, alpha, width, height);
    const arcC = (x, y, r, a0, a1, t) => arc(buf, X(x), Y(y), r * k, a0, a1, (t || T), color, alpha, width, height);

    switch (kind % 14) {
        case 0: // brake: circle with !
            ring(12, 12, 8, T);
            line(12, 7.4, 12, 13.2, T * 1.15);
            disc(12, 16.5, 1.35);
            break;
        case 1: // battery
            line(4, 9, 19.5, 9); line(19.5, 15, 4, 15); line(4, 9, 4, 15); line(19.5, 9, 19.5, 15);
            line(21.7, 10.6, 21.7, 13.4, T * 1.3);
            line(7.2, 12, 10.8, 12); line(9, 10.2, 9, 13.8);
            line(14, 12, 17.4, 12);
            break;
        case 2: // oil pressure
            line(4, 17.2, 4, 9.6); line(4, 9.6, 9.4, 9.6); line(9.4, 9.6, 14.2, 14.4);
            line(14.2, 14.4, 20.6, 14.4); line(20.6, 14.4, 20.6, 17.2); line(20.6, 17.2, 4, 17.2);
            line(11, 9.6, 16.6, 4.2);
            disc(18.4, 9.6, 1.25);
            break;
        case 3: // engine
            line(5, 10.2, 5, 17.2); line(5, 17.2, 19.5, 17.2); line(19.5, 17.2, 19.5, 10.2); line(19.5, 10.2, 5, 10.2);
            line(8.4, 10.2, 8.4, 6.6); line(8.4, 6.6, 15.2, 6.6); line(15.2, 6.6, 15.2, 10.2);
            line(5, 13.2, 2, 13.2); line(2, 13.2, 2, 15.6); line(2, 15.6, 5, 15.6);
            break;
        case 4: // TPMS: horseshoe + !
            arcC(12, 12.6, 7.4, 27, 153, T);
            line(5.2, 10.5, 5.2, 16.2, T * 1.15); line(18.8, 10.5, 18.8, 16.2, T * 1.15);
            line(12, 9.4, 12, 13.6, T);
            disc(12, 16.5, 1.2);
            break;
        case 5: // coolant temperature: thermometer + waves
            line(10.4, 4.6, 10.4, 13.2); line(13.6, 4.6, 13.6, 13.2); arcC(12, 4.6, 1.6, 180, 360, T);
            line(12, 7.2, 12, 14.4, T);
            ring(12, 16.6, 3.1, T);
            disc(12, 16.6, 1.5);
            pline([[3.4, 22.3], [6, 20.9], [8.6, 22.3]], T * 0.9);
            pline([[15.4, 22.3], [18, 20.9], [20.6, 22.3]], T * 0.9);
            break;
        case 6: // headlamp, low beam
            arcC(6.2, 12, 5.4, 295, 425, T * 1.15); // bulges right
            line(6.2, 6.8, 6.2, 17.2, T * 1.15);
            line(13, 8.3, 21, 5); line(13.2, 12, 21.5, 12); line(13, 15.7, 21, 19);
            break;
        case 7: // seat belt
            disc(12, 4.9, 2.15);
            line(12, 8.1, 12, 14.6, T * 1.1);
            line(7.6, 9.6, 16.4, 17.6, T * 1.1);
            line(12, 14.6, 8, 21); line(12, 14.6, 16, 21);
            break;
        case 8: // airbag
            disc(12, 4.7, 2.0);
            line(12, 7.9, 12, 13.4, T * 1.1);
            line(12, 10.4, 8, 14.4); line(12, 10.4, 16, 14.4);
            ring(12, 17.3, 3.3, T);
            disc(12, 17.3, 0.9);
            break;
        case 9: // glow plug (coil)
            line(4.5, 15.2, 7.3, 9.6); line(7.3, 15.2, 10.1, 9.6); line(10.1, 15.2, 12.9, 9.6); line(12.9, 15.2, 15.7, 9.6); line(15.7, 15.2, 19.4, 9.6);
            line(4.2, 18.7, 19.8, 18.7);
            break;
        case 10: // fog lamp
            arcC(6.2, 12, 5.4, 295, 425, T * 1.15);
            line(6.2, 6.8, 6.2, 17.2, T * 1.15);
            line(13, 12, 21.3, 12, T);
            pline([[17.4, 5.4], [19.2, 8.7], [15.8, 11.9], [19.2, 15.1], [17.4, 18.4]], T * 0.9);
            break;
        case 11: // hybrid/EV battery with lightning
            line(4, 8.6, 19.5, 8.6); line(19.5, 15.4, 4, 15.4); line(4, 8.6, 4, 15.4); line(19.5, 8.6, 19.5, 15.4);
            line(21.7, 10.8, 21.7, 13.2, T * 1.3);
            pline([[12.9, 7.4], [10.2, 12.6], [12.6, 12.6], [10.3, 17]], T);
            break;
        case 12: // parking brake "P"
            ring(12, 12, 8, T);
            line(9.6, 8, 9.6, 16.2, T * 1.15);
            line(9.6, 8, 13.4, 8, T);
            arcC(13.4, 10.7, 2.7, 270, 450, T);
            line(13.4, 13.4, 9.6, 13.4, T);
            break;
        case 13: // fuel pump
            line(5, 5, 13.4, 5); line(13.4, 5, 13.4, 19); line(13.4, 19, 5, 19); line(5, 19, 5, 5);
            line(7.6, 8, 10.8, 8); line(7.6, 8, 7.6, 12.4); line(10.8, 8, 10.8, 12.4); line(7.6, 12.4, 10.8, 12.4);
            line(16.4, 9.5, 19.6, 9.5); line(19.6, 9.5, 19.6, 17.5); line(19.6, 17.5, 16.8, 17.5);
            line(16.8, 14.2, 17.9, 12.4, T * 1.1);
            break;
    }
}

// ---- layout ---------------------------------------------------------------
// Two dial clusters with three rings of telltales each, plus a centre column
// with a big fuel-pump icon and two rows of icons. Deterministic.
const ICON_ORDER = [3, 0, 9, 4, 1, 12, 7, 2, 6, 11, 5, 8, 13, 10];

function buildLayout() {
    const icons = [];
    let idx = 0;
    const dials = [{ cx: 470, cy: 350 }, { cx: 1450, cy: 350 }];
    const rings = [
        { r: 232, n: 14, size: 47, off: 12 },
        { r: 163, n: 10, size: 49, off: -9 },
        { r: 96,  n: 6,  size: 44, off: 25 }
    ];
    for (const d of dials) {
        for (const ring of rings) {
            for (let i = 0; i < ring.n; i++) {
                const a = (ring.off + i * (360 / ring.n)) * Math.PI / 180;
                const x = Math.round(d.cx + Math.cos(a) * ring.r);
                const y = Math.round(d.cy + Math.sin(a) * ring.r);
                if (y < 40 || y > 700) continue;
                icons.push({ i: idx, x, y, size: ring.size, kind: ICON_ORDER[idx % ICON_ORDER.length], group: idx % 4 });
                idx++;
            }
        }
    }
    const center = [
        { x: 960, y: 118, size: 56, kind: 0 },
        { x: 960, y: 276, size: 170, kind: 13 },
        { x: 830, y: 452, size: 52, kind: 7 }, { x: 960, y: 452, size: 52, kind: 1 }, { x: 1090, y: 452, size: 52, kind: 9 },
        { x: 830, y: 585, size: 52, kind: 11 }, { x: 960, y: 585, size: 52, kind: 4 }, { x: 1090, y: 585, size: 52, kind: 6 }
    ];
    for (const c of center) {
        icons.push({ i: idx, x: c.x, y: c.y, size: c.size, kind: c.kind, group: idx % 4 });
        idx++;
    }
    // bottom strip across the whole panel so the lower edge is not empty
    for (let i = 0; i < 12; i++) {
        const x = 90 + i * 158;
        icons.push({ i: idx, x, y: 668, size: 44, kind: ICON_ORDER[(idx * 5 + 3) % ICON_ORDER.length], group: idx % 4 });
        idx++;
    }
    return icons;
}

function groupColor(group, t) {
    const rot = Math.floor(t / HUE_ROTATE_SEC) % 4;
    return HUES[(group + rot + 4) % 4];
}
function groupLevel(group, t) {
    const wave = 0.5 + 0.5 * Math.sin(t * 1.9 - group * (Math.PI / 2));
    return 0.45 + 0.55 * Math.pow(wave, 1.35);
}

function drawGlowIcon(buf, icon, level, t, width, height, brightMul) {
    const col = groupColor(icon.group, t);
    const alpha = Math.min(255, Math.round((70 + 185 * level) * brightMul));
    const gsize = icon.size;
    // halo: two soft discs under the glyph
    const halo = (rMul, a) => {
        const r = Math.max(2, Math.round(gsize * rMul));
        const aa = Math.round(a * level * brightMul);
        for (let y = -r; y <= r; y++) {
            for (let x = -r; x <= r; x++) {
                const d2 = x * x + y * y;
                if (d2 > r * r) continue;
                const fall = 1 - Math.sqrt(d2) / r;
                put(buf, icon.x + x, icon.y + y, col, Math.round(aa * fall * fall), width, height);
            }
        }
    };
    halo(0.80, 60);
    halo(0.50, 100);
    drawIcon(buf, icon.x, icon.y, gsize, icon.kind, col, alpha, width, height);
}

function clearRect(buf, x0, y0, w, h, width) {
    for (let y = y0; y < y0 + h; y++) {
        const row = y * width + x0;
        for (let x = 0; x < w; x++) {
            const i = (row + x) * 4;
            buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0;
        }
    }
}

function brightnessMul(brightness) {
    return brightness === 'low' ? 0.55 : brightness === 'high' ? 1.15 : 0.85;
}

function makeArtwork(brightness) {
    const mul = brightnessMul(brightness);
    const pixels = Buffer.alloc(W * H * 4); // transparent; the shader is the backdrop
    const icons = buildLayout();
    for (const icon of icons) drawGlowIcon(pixels, icon, groupLevel(icon.group, 0), 0, W, H, mul);
    return { pixels, icons, w: W, h: H, scale: 1 };
}

function scaleArtwork(art, scale) {
    if (!(scale > 0) || scale > 1) scale = 1;
    if (scale === 1) return { pixels: art.pixels, icons: art.icons, w: W, h: H, scale: 1 };
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const src = art.pixels, out = Buffer.alloc(w * h * 4);
    const sx = W / w, sy = H / h;
    for (let y = 0; y < h; y++) {
        const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
        for (let x = 0; x < w; x++) {
            const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
            let r = 0, g = 0, b = 0, aSum = 0, n = 0;
            for (let yy = y0; yy < y1; yy++) {
                let i = (yy * W + x0) * 4;
                for (let xx = x0; xx < x1; xx++) {
                    const sa = src[i + 3];
                    r += src[i] * sa; g += src[i + 1] * sa; b += src[i + 2] * sa; aSum += sa; n++; i += 4;
                }
            }
            const o = (y * w + x) * 4;
            if (aSum > 0) {
                out[o] = Math.round(r / aSum); out[o + 1] = Math.round(g / aSum); out[o + 2] = Math.round(b / aSum);
                out[o + 3] = Math.min(255, Math.round(aSum / n));
            }
        }
    }
    const icons = art.icons.map(ic => ({ i: ic.i, x: Math.round(ic.x * scale), y: Math.round(ic.y * scale), size: Math.max(6, Math.round(ic.size * scale)), kind: ic.kind, group: ic.group }));
    return { pixels: out, icons, w, h, scale };
}

// Redraw `count` icons starting at `start`; `phase` is a tick counter (~100 ms).
function updateIcons(view, start, count, phase, mode, brightness) {
    const t = phase * 0.1;
    const mul = brightnessMul(brightness);
    const buf = view.pixels, icons = view.icons;
    const w = view.w || W, h = view.h || H;
    const rects = [], parts = [];
    for (let j = 0; j < count; j++) {
        const icon = icons[(start + j) % icons.length];
        if (!icon) continue;
        let level = groupLevel(icon.group, t);
        if (mode === 'twinkle') level *= 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3.1 + icon.i * 1.7));
        const half = Math.ceil(icon.size * 0.78);
        const x0 = Math.max(0, icon.x - half), y0 = Math.max(0, icon.y - half);
        const x1 = Math.min(w, icon.x + half), y1 = Math.min(h, icon.y + half);
        clearRect(buf, x0, y0, x1 - x0, y1 - y0, w);
        drawGlowIcon(buf, icon, level, t, w, h, mul);
        rects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        for (let yy = y0; yy < y1; yy++) {
            const srow = (yy * w + x0) * 4;
            parts.push(buf.slice(srow, srow + (x1 - x0) * 4));
        }
    }
    return { rects, bytes: Buffer.concat(parts) };
}

module.exports = { makeArtwork, scaleArtwork, updateIcons, W, H };

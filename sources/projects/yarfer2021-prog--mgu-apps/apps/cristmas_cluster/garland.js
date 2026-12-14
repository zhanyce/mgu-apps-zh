'use strict';
/*
 * Garland strip for driving mode: a thin transparent band across the top edge of the
 * cluster with a string of twinkling bulbs. ~0.5 MB of RGBA per frame (the bulbs only
 * occupy the top ~54 rows, so the strip is 64 px tall, not 110), transparent
 * background so BMW's cluster stays fully visible underneath (speed, rpm, warning lights).
 */

const W = 1920, H = 64;
const SWAGS = 7;
const PALETTE = [
    [255, 84, 84],    // red
    [255, 190, 64],   // gold
    [80, 255, 150],   // green
    [90, 170, 255],   // blue
    [255, 130, 230],  // pink
    [255, 255, 224]   // warm white
];

function build() {
    const span = W / SWAGS;
    const sag = 30;
    const top = 6;
    const pts = [];
    const bulbs = [];
    let idx = 0;
    for (let s = 0; s < SWAGS; s++) {
        const x0 = s * span, x1 = (s + 1) * span;
        const n = 26;
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const x = x0 + (x1 - x0) * t;
            const y = top + sag * 4 * t * (1 - t);
            pts.push([x, y]);
            if (i > 0 && i % 2 === 0 && i < n) {
                bulbs.push({
                    x: Math.round(x),
                    y: Math.round(y) + 7,
                    ci: idx % PALETTE.length,
                    phase: (idx * 1.7) % (Math.PI * 2),
                    speed: 1.6 + (idx % 5) * 0.35
                });
                idx++;
            }
        }
    }
    return { pts: pts, bulbs: bulbs };
}

const GARLAND = build();
const BUBBLE = [];
for (let y = -11; y <= 11; y++) {
    for (let x = -11; x <= 11; x++) {
        const d = Math.sqrt(x * x + y * y);
        if (d <= 11) BUBBLE.push([x, y, d]);
    }
}

// Draw one frame. t in seconds. Returns a transparent-background RGBA buffer.
function render(t, brightness) {
    const buf = Buffer.alloc(W * H * 4);
    const b = brightness === 'low' ? 0.55 : brightness === 'high' ? 1 : 0.8;
    const px = (x, y, r, g, bl, a) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        const i = (y * W + x) * 4;
        // src-over onto what is already there
        const sa = a / 255, da = buf[i + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) return;
        buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) / outA);
        buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) / outA);
        buf[i + 2] = Math.round((bl * sa + buf[i + 2] * da * (1 - sa)) / outA);
        buf[i + 3] = Math.round(outA * 255);
    };
    // wire
    for (let i = 1; i < GARLAND.pts.length; i++) {
        const a = GARLAND.pts[i - 1], b2 = GARLAND.pts[i];
        const steps = Math.ceil(Math.max(Math.abs(b2[0] - a[0]), Math.abs(b2[1] - a[1])));
        for (let k = 0; k <= steps; k++) {
            const x = Math.round(a[0] + (b2[0] - a[0]) * k / steps);
            const y = Math.round(a[1] + (b2[1] - a[1]) * k / steps);
            px(x, y, 40, 40, 48, 220);
            px(x, y + 1, 40, 40, 48, 160);
        }
    }
    // bulbs
    for (const bulb of GARLAND.bulbs) {
        const tw = 0.55 + 0.45 * Math.sin(t * bulb.speed + bulb.phase);
        const col = PALETTE[bulb.ci];
        const level = Math.max(0.12, tw) * b;
        // glow
        for (let i = 0; i < BUBBLE.length; i++) {
            const o = BUBBLE[i], d = o[2];
            if (d <= 4.5) continue;
            const g = Math.pow(1 - (d - 4.5) / 6.5, 2.2) * level;
            if (g < 0.03) continue;
            px(bulb.x + o[0], bulb.y + o[1], col[0], col[1], col[2], Math.round(g * 110));
        }
        // body
        for (let i = 0; i < BUBBLE.length; i++) {
            const o = BUBBLE[i], d = o[2];
            if (d > 4.6) continue;
            let g = Math.pow(1 - d / 4.6, 0.7) * level;
            // hot core
            if (d < 1.6) g = Math.min(1, g + 0.45 * level);
            const r = Math.min(255, Math.round(col[0] * 0.35 + 255 * g * 0.75));
            const gg = Math.min(255, Math.round(col[1] * 0.35 + 255 * g * 0.75));
            const bb = Math.min(255, Math.round(col[2] * 0.35 + 255 * g * 0.75));
            px(bulb.x + o[0], bulb.y + o[1], r, gg, bb, 255);
        }
        // socket cap
        for (let dy = -9; dy <= -6; dy++) {
            for (let dx = -2; dx <= 2; dx++) px(bulb.x + dx, bulb.y + dy, 28, 28, 34, 255);
        }
        // glint
        px(bulb.x - 1, bulb.y - 2, 255, 255, 255, Math.round(200 * level));
    }
    return buf;
}

// ---- delta rendering: only the bulbs that changed are sent over the socket ----
// The cluster-render budget is small (about 5.5 MB/s shared with BMW's own cluster), so a
// full-frame upload per tick is not acceptable. The wire and swag geometry never change, so
// the delta is exactly the set of bulb boxes whose pixels differ.
const BULB_BOX = { x: 19, yTop: 17, yBot: 19 };
const MAX_RECTS = 16;

function diffBulbs(prev, buf) {
    const rects = [];
    for (let i = 0; i < GARLAND.bulbs.length; i++) {
        const b = GARLAND.bulbs[i];
        const x0 = Math.max(0, Math.floor(b.x) - BULB_BOX.x), x1 = Math.min(W, Math.floor(b.x) + BULB_BOX.x + 1);
        const y0 = Math.max(0, b.y - BULB_BOX.yTop), y1 = Math.min(H, b.y + BULB_BOX.yBot + 1);
        let diff = false;
        for (let y = y0; y < y1 && !diff; y++) {
            const row = y * W * 4;
            for (let x = x0; x < x1; x++) {
                const o = row + x * 4;
                if (buf[o] !== prev[o] || buf[o + 1] !== prev[o + 1] || buf[o + 2] !== prev[o + 2] || buf[o + 3] !== prev[o + 3]) { diff = true; break; }
            }
        }
        if (diff) rects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    while (rects.length > MAX_RECTS) {
        let bi = -1, bj = -1, best = Infinity;
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
                const x0 = Math.min(rects[i].x, rects[j].x), y0 = Math.min(rects[i].y, rects[j].y);
                const x1 = Math.max(rects[i].x + rects[i].w, rects[j].x + rects[j].w);
                const y1 = Math.max(rects[i].y + rects[i].h, rects[j].y + rects[j].h);
                const a = (x1 - x0) * (y1 - y0);
                if (a < best) { best = a; bi = i; bj = j; }
            }
        }
        const x0 = Math.min(rects[bi].x, rects[bj].x), y0 = Math.min(rects[bi].y, rects[bj].y);
        const x1 = Math.max(rects[bi].x + rects[bi].w, rects[bj].x + rects[bj].w);
        const y1 = Math.max(rects[bi].y + rects[bi].h, rects[bj].y + rects[bj].h);
        rects.splice(bj, 1);
        rects.splice(bi, 1, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    return rects;
}

function packRects(buf, rects) {
    const parts = [];
    let total = 0;
    for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        for (let y = r.y; y < r.y + r.h; y++) {
            const s = (y * W + r.x) * 4;
            parts.push(buf.slice(s, s + r.w * 4));
            total += r.w * 4;
        }
    }
    return total ? Buffer.concat(parts, total) : null;
}

/** Stateful strip renderer. frame() for the first (full) upload; delta() for the animation. */
function createRenderer() {
    let prev = null;
    return {
        frame: function (t, brightness) {
            const buf = render(t, brightness);
            prev = buf;
            return { buf: buf };
        },
        delta: function (t, brightness) {
            const buf = render(t, brightness);
            if (!prev) { prev = buf; return { full: buf, rects: null, bytes: null }; }
            const rects = diffBulbs(prev, buf);
            prev = buf;
            if (!rects.length) return { buf: buf, rects: [], bytes: null };
            return { buf: buf, rects: rects, bytes: packRects(buf, rects) };
        }
    };
}

module.exports = { render: render, createRenderer: createRenderer, W: W, H: H, BULBS: GARLAND.bulbs.length };
'use strict';
/**
 * qm_cluster.js - Queensland Motorsport on the instrument cluster and the head-up display (iDrive 8),
 * through cluster-render (robertnisipeanu/idrive-apps, native/cluster-render; its client,
 * cluster_render_client.js, is MPL-2.0 and copied here unchanged).
 *
 *   - Cluster widget "QM Boost" (setting clusterWidget): one image layer on cluster-render's 'widget' target
 *     (2240 x 896 canvas). The cluster shows it once the driver picks the renderer's entry in its widget menu.
 *     It is drawn inside the safe area of both cluster layouts (layout 4: 630x570 at 805,125; layout 5:
 *     612x527 at 814,170) and below the driver camera's cut-out (seen on a car): 600 x 470 at 820,215. Boost to 37 psi on a slanted LED bar, the QM wordmark,
 *     oil / coolant / gearbox temperatures; at high boost the frame glows and shakes, a lift-off from high
 *     boost flashes "PSSHH!" (setting boostFx).
 *   - HUD (setting hud: off / on / test): one image layer on the 'hud' target (352 x 203 of its 353 on iDrive 8, above
 *     BMW's own speed bar). Shift lights, gear, and optionally boost, temperatures and the QM logo. Dark
 *     pixels are see-through on the glass, so everything is drawn on a transparent background. "test"
 *     draws a grid every 25 px with its coordinates, to photograph and measure the visible window.
 *   - Only the changed boxes of a frame are sent, at most 10 frames a second, nothing when the picture is
 *     the same. Never throws: an uncaught error would end the app.
 *   - The HUD claim (kit hud_claim.js) is held while the HUD shows, so other kit HUD apps give way.
 *   - Cluster popups (settings popups, popupStart): the 'popup' target, which the cluster shows by itself on a
 *     black middle and then goes back to the picked widget. The QM badge for a few seconds once per head-unit
 *     start (when the first live car data arrives), and warnings: overboost, oil or coolant hot, revving hard
 *     with cold oil. Each is drawn once and sent once; never from demo data.
 *
 *   const out = require('./qm_cluster').start(ctx, src)
 *     src.data() -> { rpm, boost (psi or the unit shown), boostMax, pUnit, oil, coolant, gearbox, tUnit,
 *                     T(c), gear (string), red (rpm), demo }
 *   out.status() -> a short line for the log;  out.stop()
 */
const fs = require('fs');
const zlib = require('zlib');
const { Canvas } = require('./kit/canvas');
const { HudClaim } = require('./kit/hud_claim');
const ART = require('./qm_art');
const XMAS = require('./qm_xmas');
const hold = require('./qm_hold').txt;     // steady numbers: digits change at most every 200 ms
const SHIFT_TONE = { green: '#3ddc84', blue: '#5aa9ff', amber: '#f5b814', red: '#ff3b4e' };     // the upshift call's colours
const TH = require('./qm_theme7');
const MSTYLE = require('./qm_mstyle');
const BRAND = () => (MSTYLE.on() ? '#ff2b3d' : GOLD);
/** The size (<= size) at which txt fits maxW px: wider fonts (M Sport's Michroma) shrink instead of running into the next part. */
function fitSize(cv, txt, size, maxW, font) { const w = cv.textWidth(String(txt), size, { font: font || 'num' }); return w > maxW && w > 0 ? Math.max(Math.round(size * 0.55), Math.floor(size * maxW / w)) : size; }     // the wordmark's MOTORSPORT: gold, or M red in M Sport
let ClusterRender = null;
try { ClusterRender = require('./cluster_render_client').ClusterRender; } catch (e) { /* logged at start */ }

const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f', ORANGE = '#ff7a1a', DIM = '#9ea2a9', TRACK = '#2a2d33';
// inside both layouts' safe rects, and below the driver camera's cut-out at the top middle of the cluster
const WIDGET = { x: 820, y: 215, w: 600, h: 470 };
/*
 * The wide widget (setting clusterSize = wide): the widget target's canvas is the whole cluster and most of it
 * shows (cluster-render README, iDrive 8: about x 400-1720, y 143-765 in the normal layout); the big picture fits
 * best at 1140 x 480 at 550,220, under the camera notch. The popups stay the compact size.
 */
// (car photos: in the normal layout the cluster's speed and gear panels cover the widget left of about x 740 and
// right of about x 1580; the M / sport layout shows only x 690-1530 (cluster-render README). The wide widget keeps
// inside both: 780 wide, a third more than the compact one, whichever layout the driver picks)
const WIDE = { x: 745, y: 220, w: 780, h: 480 };
// the big widget (clusterSize = big): the whole space the cluster leaves between its gauge panels, which moves with
// the cluster's layout (car photos: the normal layout shows about x 740-1580, the M / sport layout x 690-1530; both
// y 185-700 under the camera notch). 840 wide, as much as either shows, placed for the layout the cluster is in
// (setting clusterLayout: from the driving mode, or fixed)
const BIG_N = { x: 740, y: 210, w: 840, h: 480 }, BIG_M = { x: 690, y: 210, w: 840, h: 480 };
const HUD_DEFAULT = { w: 352, h: 203 };
/*
 * The HUD's picture is drawn a multiple of 16 pixels wide (352 of the iDrive 8 HUD's 353): an odd width (1412-byte
 * rows) came up sheared and wrapped round at the car's start (each row a pixel further over, as when the rows are
 * read 354 wide) until the HUD was switched off and on. 352 (1408-byte rows) is the same under any row rounding.
 */
const HUD_ROW = 16;
/** A clock that only goes forward (the head unit's wall clock can be set while the car starts). */
const mono = () => { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };
const FRAME_MS = 100;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const asBuffer = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.length);
const SK = 0.58;
function seg(cv, x, y, w, h, c) { const s = h * SK; cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], c); }
function led(f) { return f > 0.85 ? RED : f > 0.7 ? ORANGE : f > 0.35 ? GOLD : CREAM; }
const fmt = (v, d) => (isNum(v) ? v.toFixed(d) : '--');

/** Bounding box of the pixels that differ between a and b (w x h RGBA), or null. */
function changedBox(a, b, w, h) {
    // compared a pixel (4 bytes) at a time through 32-bit views: about 4x quicker than byte by byte
    const A = new Uint32Array(a.buffer, a.byteOffset, (a.byteLength >> 2)), B = new Uint32Array(b.buffer, b.byteOffset, (b.byteLength >> 2));
    let x0 = w, x1 = -1, y0 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let l = -1, r = -1;
        for (let i = 0; i < w; i++) if (A[row + i] !== B[row + i]) { if (l < 0) l = i; r = i; }
        if (l < 0) continue;
        if (y0 < 0) y0 = y;
        y1 = y;
        if (l < x0) x0 = l;
        if (r > x1) x1 = r;
    }
    return y1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Changed boxes per horizontal band, so a change at the top and one at the bottom stay two small boxes. */
function changedBoxes(a, b, w, h, bands) {
    const out = [];
    bands.forEach(([y0, y1]) => {
        const r = changedBox(a.subarray(y0 * w * 4, y1 * w * 4), b.subarray(y0 * w * 4, y1 * w * 4), w, y1 - y0);
        if (r) { r.y += y0; out.push(r); }
    });
    return out;
}
function packRects(d, w, rs) {
    let n = 0; rs.forEach((r) => { n += r.w * r.h * 4; });
    const out = Buffer.alloc(n), src = asBuffer(d);
    let off = 0;
    rs.forEach((r) => { for (let y = 0; y < r.h; y++) { src.copy(out, off, ((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4); off += r.w * 4; } });
    return out;
}

/* ------------------------------------------------------------------ drawing */

/*
 * Streak rows of the "boost rush": thin lines that fly across the widget above ~16 psi (design: Cluster
 * centre display). They sit in the gaps between the rows, so a frame with streaks only sends those strips.
 */
const STREAKS = [[118, 180, GOLD], [128, 120, CREAM], [306, 220, GOLD], [318, 140, CREAM], [448, 160, GOLD], [460, 110, CREAM]];

/**
 * Cluster widget, 600 x 500, after the design's centre display: the QM wordmark, boost number left with the
 * slanted LED bar right (0-37 psi, cream -> gold -> orange -> red, taller to the right), "MAX BOOST" /
 * "PSSHH!" over the bar, the temperatures in a row under a rule. fx = { rush 0..1, psst bool, t ms }.
 * The glow, the flash and the shake are separate layers / offsets (no pixels per frame).
 */
/*
 * The window's background (dark rounded panel, the warm glow from below, the gold line round it) is the same every
 * frame and was most of a frame's drawing time (about two thirds: big alpha-blended circles in JS): drawn once per
 * size into a cache and copied in (a buffer copy) on each frame.
 */
const BG = {};
function background(cv, r, a, glowR, glowStep, glowA, cy) {
    const ms = MSTYLE.on(), k = cv.w + 'x' + cv.h + (ms ? 'm' : '');
    let c = BG[k];
    if (!c) {
        c = BG[k] = new Canvas(cv.w, cv.h);
        c.clear([0, 0, 0, 0]);
        c.roundRect(0, 0, cv.w, cv.h, r, [11, 12, 14, a]);
        for (let i = 0; i < 8; i++) c.circle(cv.w / 2, cv.h + cy, glowR - i * glowStep, [42, 34, 8, glowA]);
        if (ms) {
            // M Sport: the M cluster's frame, blue down the left, red down the right, a faint white line between
            c.strokeRoundRect(1, 1, cv.w - 2, cv.h - 2, r - 1, 1.5, [255, 255, 255, 34]);
            for (let i = 0; i < 3; i++) {
                c.fillRect(3 + i * 2, r, 3, cv.h - 2 * r, [47, 116, 255, 110 - i * 35]);
                c.fillRect(cv.w - 6 - i * 2, r, 3, cv.h - 2 * r, [255, 43, 61, 110 - i * 35]);
            }
        } else c.strokeRoundRect(1, 1, cv.w - 2, cv.h - 2, r - 1, 2, [245, 184, 20, 70]);
    }
    cv.d.set(c.d);
}

function drawWidget(cv, s, fx) {
    // other looks, picked in Settings (clusterDesign); the classic one below stays the default
    if (s.design === 'gauge') return drawGaugeW(cv, s, fx);
    if (s.design === 'digital') return drawDigitalW(cv, s, fx);
    if (s.design === 'race') return drawRaceW(cv, s, fx);
    if (cv.w >= 700) return drawWide(cv, s, fx);
    const W = cv.w, H = cv.h;
    // the window: dark, a warm glow from below, a thin gold line round it (cached)
    background(cv, 26, 240, 360, 30, 30, 120);
    // boost rush: streaks moving right to left
    if (fx.rush > 0) {
        STREAKS.forEach(([y, len, c], i) => {
            const speed = 1.6 + (i % 3) * 0.35, x = W + 40 - ((fx.t * speed / 4 + i * 137) % (W + len + 80));
            const a = Math.round(220 * fx.rush);
            for (let k = 0; k < 6; k++) cv.fillRect(Math.round(x + k * len / 6), y, Math.ceil(len / 6), 2, c === GOLD ? [245, 184, 20, Math.round(a * (k + 1) / 6)] : [244, 240, 230, Math.round(a * (k + 1) / 6)]);
        });
    }
    // the Queensland Motorsport badge, top middle
    const bd = ART.get('badge100');
    if (bd) cv.blit(bd, Math.round((W - bd.w) / 2), 8);
    else cv.text('QUEENSLAND MOTORSPORT', W / 2, 42, 24, CREAM, { align: 'center', font: 'bold', spacing: 0.15 });
    topRow(cv, s, W, bd ? bd.w : 300);

    // boost: number left, LED bar right
    const b = s.boost, max = s.boostMax || 37;
    const peak = isNum(b) && b > max * 0.89, warm = isNum(b) && b > max * 0.49;
    cv.text('BOOST · ' + (s.pUnit || 'psi').toUpperCase(), 32, 150, 16, '#bdb9b0', { font: 'bold', spacing: 0.4 });
    const bTxt = hold('cl.boost', isNum(b) ? (b < 0 ? '-' : '') + Math.abs(b).toFixed(1) : '--');
    cv.text(bTxt, 28, 268, fitSize(cv, bTxt, 112, 262 - 28 - 16), peak ? '#ff5a4e' : warm ? GOLD : CREAM, { font: 'num' });
    const bx = 262, bw = W - bx - 30 - Math.ceil(78 * SK), N = 26, g = 4, sw = (bw - g * (N - 1)) / N, base = 266;
    if (fx.psst) cv.text('PSSHH!', W - 30, 162, 26, CREAM, { align: 'right', font: 'bold', spacing: 0.2 });
    else if (peak) cv.text('MAX BOOST', W - 30, 162, 24, '#ff5a4e', { align: 'right', font: 'bold', spacing: 0.2 });
    for (let i = 0; i < N; i++) {
        const thr = (i + 1) / N * max, on = isNum(b) && b >= thr - 0.01, h = 26 + 52 * (i / (N - 1));
        const c = thr > max * 0.865 ? RED : thr > max * 0.7 ? ORANGE : thr > max * 0.32 ? GOLD : CREAM;
        if (on) seg(cv, bx + i * (sw + g) - 2, base - h - 2, sw + 4, h + 4, [245, 184, 20, 50]);
        seg(cv, bx + i * (sw + g), base - h, sw, h, on ? c : '#22252a');
    }
    [[0, '0'], [10, '10'], [20, '20'], [30, '30']].forEach(([v, l]) => cv.text(l, bx + v / max * bw, base + 26, 15, '#8c9097', { font: 'mslant' }));      // (scale numbers: M slanted)
    // the ghost's boost at this rpm: a white marker over the bar
    if (s.ghost && isNum(s.ghost.boost) && s.ghost.boost > 0) {
        const gx = bx + clamp(s.ghost.boost / max, 0, 1) * bw, gh2 = 26 + 52 * clamp(s.ghost.boost / max, 0, 1);
        seg(cv, gx - 3, base - gh2 - 14, 6, gh2 + 14, [255, 255, 255, 220]);
        cv.text('GHOST', gx, base - gh2 - 20, 12, '#ffffff', { align: 'center', font: 'bold', spacing: 0.2 });
    }
    cv.text(fmt(max, 0), bx + bw, base + 26, 15, '#ff5a4e', { align: 'right', font: 'mslant' });

    // temperatures under a rule
    cv.fillRect(30, 318, W - 60, 2, '#26292f');
    [['OIL', s.oil, 120], ['COOLANT', s.coolant, 110], ['GEARBOX', s.gearbox, 115]].forEach(([n, v, warn], i) => {
        const x = 32 + i * ((W - 64) / 3);
        cv.text(n, x, 348, 15, '#bdb9b0', { font: 'bold', spacing: 0.3 });
        const w2 = cv.text(hold('cl.t3.' + n, isNum(v) ? fmt(s.T(v), 0) : '--'), x, 400, 50, isNum(v) && v >= warn ? '#ff5a4e' : CREAM, { font: 'num' });
        cv.text(s.tUnit, x + w2 + 6, 400, 18, '#8c9097');
    });
    if (s.demo) cv.text('DEMO', W - 30, 348, 15, ORANGE, { align: 'right', font: 'bold' });
    bottomRow(cv, s, W, H);
}
/* ---------------------------------------------------------------- other widget looks (Settings: Cluster widget design)
 * Each fills the widget's canvas (600 x 470 compact, 780 x 480 wide: laid out from W and H), on the same dark window,
 * with the same data. Warm colours by boost share as the classic: cream, gold, orange, red near the gauge's top. */
const bcol = (f) => (f > 0.865 ? RED : f > 0.7 ? ORANGE : f > 0.32 ? GOLD : CREAM);
const boostTxt = (b) => (isNum(b) ? (b < 0 ? '-' : '') + Math.abs(b).toFixed(1) : '--');
function smallBadge(cv, cx, y, key) {
    const bd = ART.get(key || 'badge44');
    if (bd) cv.blit(bd, Math.round(cx - bd.w / 2), Math.round(y));
    return bd ? bd.h : 0;
}
function tempCell(cv, s, x, y, name, v, warn, align) {
    cv.text(name, x, y, 14, '#bdb9b0', { font: 'bold', spacing: 0.3, align });
    const txt = hold('cl.tc.' + name, isNum(v) ? fmt(s.T(v), 0) + (s.tUnit || '') : '--');
    cv.text(txt, x, y + 40, 34, isNum(v) && v >= warn ? '#ff5a4e' : CREAM, { font: 'num', align });
}
/** Round gauge: a 270° ring of boost segments, the rpm on a thin inner ring, boost big in the middle. */
function drawGaugeW(cv, s, fx) {
    const W = cv.w, H = cv.h;
    background(cv, 26, 240, 360, 30, 30, 120);
    const cx = W / 2, cy = Math.round(H * 0.52), R1 = Math.min(W * 0.36, H * 0.44), R0 = R1 - 30;
    const b = s.boost, max = s.boostMax || 37, N = 30, A0 = -135, A1 = 135, span = (A1 - A0) / N;
    const fb = isNum(b) ? clamp(b / max, 0, 1) : 0, lit = Math.round(fb * N);
    for (let i = 0; i < N; i++) {
        const a = A0 + i * span, on = i < lit, c = bcol((i + 1) / N);
        if (on) cv.arc(cx, cy, R0 - 3, R1 + 3, a, a + span - 1.2, [245, 184, 20, 40]);
        cv.arc(cx, cy, R0, R1, a + 0.6, a + span - 1.6, on ? c : '#22252a');
    }
    [0, 10, 20, 30].concat([max]).forEach((v) => {
        const a = (A0 + clamp(v / max, 0, 1) * (A1 - A0)) * Math.PI / 180, r = R1 + 20;
        cv.text(fmt(v, 0), cx + Math.sin(a) * r, cy - Math.cos(a) * r + 6, 15, v === max ? '#ff5a4e' : '#8c9097', { font: 'mslant', align: 'center' });      // (scale numbers: M slanted)
    });
    // rpm: a thin inner ring, red from 90 % of the redline, flashing at it
    const red = s.red || 7000, rpm = s.rpm, fr = isNum(rpm) ? clamp(rpm / red, 0, 1) : 0, flash = isNum(rpm) && rpm >= red;
    cv.arc(cx, cy, R0 - 18, R0 - 10, A0, A1, '#1b1d21');
    if (fr > 0 && (!flash || Math.floor(Date.now() / 120) % 2 === 0)) cv.arc(cx, cy, R0 - 18, R0 - 10, A0, A0 + fr * (A1 - A0), flash || fr > 0.9 ? RED : fr > 0.75 ? ORANGE : '#cfcbc2');
    // the middle
    const peak = isNum(b) && b > max * 0.89, warm = isNum(b) && b > max * 0.49;
    cv.text('BOOST · ' + (s.pUnit || 'psi').toUpperCase(), cx, cy - 58, 15, '#bdb9b0', { font: 'bold', spacing: 0.4, align: 'center' });
    cv.text(fx.psst ? 'PSSHH!' : boostTxt(b), cx, cy + 34, fx.psst ? 40 : 92, peak ? '#ff5a4e' : warm ? GOLD : CREAM, { font: fx.psst ? 'bold' : 'num', align: 'center' });
    cv.text((isNum(rpm) ? fmt(Math.round(rpm / 50) * 50, 0) : '--') + ' RPM', cx, cy + 70, 16, flash ? '#ff5a4e' : '#bdb9b0', { font: 'bold', spacing: 0.2, align: 'center' });
    if (isNum(s.peak)) cv.text('PEAK ' + s.peak.toFixed(1), cx, cy + 96, 14, GOLD, { font: 'bold', spacing: 0.3, align: 'center' });
    smallBadge(cv, cx, cy + R0 - 4, 'badge44');
    // temperatures in the corners
    tempCell(cv, s, 30, H - 62, 'OIL', s.oil, 120);
    tempCell(cv, s, W - 30, H - 62, 'COOLANT', s.coolant, 110, 'right');
    if (s.demo) cv.text('DEMO', W - 30, 34, 14, ORANGE, { align: 'right', font: 'bold' });
}
/** Digital: one huge boost number, a thin rpm line across the top, four readings along the bottom. */
function drawDigitalW(cv, s, fx) {
    const W = cv.w, H = cv.h;
    background(cv, 26, 240, 360, 30, 30, 120);
    const red = s.red || 7000, rpm = s.rpm, fr = isNum(rpm) ? clamp(rpm / red, 0, 1) : 0, flash = isNum(rpm) && rpm >= red;
    cv.fillRect(30, 28, W - 60, 6, '#1b1d21');
    if (fr > 0 && (!flash || Math.floor(Date.now() / 120) % 2 === 0)) cv.fillRect(30, 28, Math.round((W - 60) * fr), 6, flash || fr > 0.9 ? RED : fr > 0.75 ? ORANGE : GOLD);
    cv.text(isNum(rpm) ? fmt(Math.round(rpm / 50) * 50, 0) + ' RPM' : '-- RPM', 30, 62, 16, flash ? '#ff5a4e' : '#bdb9b0', { font: 'bold', spacing: 0.2 });
    const bh = smallBadge(cv, W / 2, 46, 'badge40');
    const gh = s.ghost;
    if (gh && isNum(gh.delta)) cv.text('GHOST ' + (gh.delta <= 0 ? '-' : '+') + Math.abs(gh.delta).toFixed(2), W - 30, 62, 16, gh.delta <= 0 ? '#3ddc84' : '#ff5a4e', { font: 'bold', align: 'right' });
    else if (isNum(s.peak)) cv.text('PEAK ' + s.peak.toFixed(1), W - 30, 62, 16, GOLD, { font: 'bold', spacing: 0.2, align: 'right' });
    const b = s.boost, max = s.boostMax || 37, peak = isNum(b) && b > max * 0.89, warm = isNum(b) && b > max * 0.49;
    const top = 46 + bh + 34;
    cv.text('BOOST · ' + (s.pUnit || 'psi').toUpperCase(), W / 2, top, 15, '#bdb9b0', { font: 'bold', spacing: 0.4, align: 'center' });
    cv.text(fx.psst ? 'PSSHH!' : boostTxt(b), W / 2, top + Math.round(H * 0.33), fx.psst ? 60 : Math.round(H * 0.34), peak ? '#ff5a4e' : warm ? GOLD : CREAM, { font: fx.psst ? 'bold' : 'num', align: 'center' });
    // a thin bar under it, the colour of where it is on the gauge
    const by = top + Math.round(H * 0.33) + 26, bx = 60, bw = W - 120, f = isNum(b) ? clamp(b / max, 0, 1) : 0;
    cv.fillRect(bx, by, bw, 4, '#1b1d21');
    if (f > 0) cv.fillRect(bx, by, Math.round(bw * f), 4, bcol(f));
    // four readings
    const lam = s.lambda, cells = [['OIL', s.oil, 120], ['COOLANT', s.coolant, 110], ['GEARBOX', s.gearbox, 115]];
    const cw = (W - 60) / 4;
    cells.forEach(([n, v, w2], i) => tempCell(cv, s, 30 + cw * i + cw / 2, H - 72, n, v, w2, 'center'));
    const lc = !isNum(lam) ? '#8c9097' : lam < 0.95 ? GOLD : lam > 1.05 ? '#ff5a4e' : '#3ddc84';
    cv.text('LAMBDA', 30 + cw * 3.5, H - 72, 14, '#bdb9b0', { font: 'bold', spacing: 0.3, align: 'center' });
    cv.text(hold('cl.lam', isNum(lam) ? lam.toFixed(2) : '--'), 30 + cw * 3.5, H - 32, 34, lc, { font: 'num', align: 'center' });
    if (s.demo) cv.text('DEMO', W - 30, 92, 14, ORANGE, { align: 'right', font: 'bold' });
}
/** Race: shift lights right across the top, the gear huge in the middle, boost and rpm left, temperatures right. */
function drawRaceW(cv, s, fx) {
    const W = cv.w, H = cv.h;
    background(cv, 26, 240, 360, 30, 30, 120);
    const red = s.red || 7000, rpm = s.rpm, from = red * 0.5, N = 15, g = 6, x0 = 30, sw = (W - 60 - g * (N - 1)) / N;
    const lit = isNum(rpm) ? Math.round(clamp((rpm - from) / (red - from), 0, 1) * N) : 0, flash = isNum(rpm) && rpm >= red;
    const blink = flash && Math.floor(Date.now() / 120) % 2 === 0;
    for (let i = 0; i < N; i++) {
        const f = (i + 1) / N, c = flash ? RED : f > 0.8 ? RED : f > 0.55 ? ORANGE : f > 0.3 ? GOLD : (MSTYLE.on() ? '#eef4ff' : '#3ddc84'), on = flash ? blink : i < lit;
        if (on) seg(cv, x0 + i * (sw + g) - 2, 24, sw + 4, 32, [245, 184, 20, 45]);
        seg(cv, x0 + i * (sw + g), 26, sw, 28, on ? c : '#22252a');
    }
    // the gear
    const gear = s.gear || '-', gs = Math.round(H * 0.5);
    cv.text(gear, W / 2, Math.round(H * 0.66), gs, flash ? '#ff5a4e' : GOLD, { font: 'gear', align: 'center' });
    // left: boost, rpm
    const b = s.boost, max = s.boostMax || 37, peak = isNum(b) && b > max * 0.89, warm = isNum(b) && b > max * 0.49;
    cv.text('BOOST', 30, 104, 14, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    cv.text(fx.psst ? 'PSSH' : hold('cl.boost', boostTxt(b)), 30, 160, 54, peak ? '#ff5a4e' : warm ? GOLD : CREAM, { font: fx.psst ? 'bold' : 'num' });
    cv.text((s.pUnit || 'psi').toUpperCase(), 32, 184, 13, '#8c9097', { font: 'bold', spacing: 0.3 });
    cv.text('RPM', 30, 230, 14, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    cv.text(hold('cl.rpm', isNum(rpm) ? fmt(Math.round(rpm / 50) * 50, 0) : '--'), 30, 278, 40, flash ? '#ff5a4e' : CREAM, { font: 'num' });
    // right: temperatures
    tempCell(cv, s, W - 30, 104, 'OIL', s.oil, 120, 'right');
    tempCell(cv, s, W - 30, 200, 'COOLANT', s.coolant, 110, 'right');
    const gh = s.ghost;
    if (gh && isNum(gh.delta)) { cv.text('GHOST', W - 30, 296, 14, '#bdb9b0', { font: 'bold', spacing: 0.3, align: 'right' }); cv.text((gh.delta <= 0 ? '-' : '+') + Math.abs(gh.delta).toFixed(2), W - 30, 332, 30, gh.delta <= 0 ? '#3ddc84' : '#ff5a4e', { font: 'num', align: 'right' }); }
    else if (isNum(s.peak)) { cv.text('PEAK', W - 30, 296, 14, '#bdb9b0', { font: 'bold', spacing: 0.3, align: 'right' }); cv.text(s.peak.toFixed(1), W - 30, 332, 30, GOLD, { font: 'num', align: 'right' }); }
    smallBadge(cv, 30 + 19, H - 104, 'badge44');
    if (s.demo) cv.text('DEMO', W - 30, H - 70, 14, ORANGE, { align: 'right', font: 'bold' });
    bottomRow(cv, s, W, H);
}
/**
 * The wide widget, 1140 x 480: the badge with the shift lights across the top, boost number, LED bar and a live
 * boost trace (the last 12 s, the ghost's boost marked) in the middle, five readings under a rule (oil, coolant,
 * gearbox, intake air, lambda), the throttle along the bottom.
 */
function drawWide(cv, s, fx) {
    const W = cv.w, H = cv.h;
    background(cv, 28, 252, 480, 40, 26, 140);
    if (fx.rush > 0) {
        STREAKS.forEach(([y, len, c], i) => {
            const speed = 2.4 + (i % 3) * 0.5, x = W + 40 - ((fx.t * speed / 4 + i * 211) % (W + len * 2 + 80)), ln = len * 1.8;
            const a = Math.round(220 * fx.rush);
            for (let k = 0; k < 6; k++) cv.fillRect(Math.round(x + k * ln / 6), y, Math.ceil(ln / 6), 2, c === GOLD ? [245, 184, 20, Math.round(a * (k + 1) / 6)] : [244, 240, 230, Math.round(a * (k + 1) / 6)]);
        });
    }
    const bd = ART.get('badge100');
    if (bd) cv.blit(bd, Math.round((W - bd.w) / 2), 8);
    topRow(cv, s, W, bd ? bd.w : 300, 10);

    // boost: number, LED bar, trace
    const b = s.boost, max = s.boostMax || 37;
    const peak = isNum(b) && b > max * 0.89, warm = isNum(b) && b > max * 0.49;
    cv.text('BOOST · ' + (s.pUnit || 'psi').toUpperCase(), 32, 150, 16, '#bdb9b0', { font: 'bold', spacing: 0.4 });
    const bTxt = hold('cl.boost', isNum(b) ? (b < 0 ? '-' : '') + Math.abs(b).toFixed(1) : '--');
    cv.text(bTxt, 24, 274, fitSize(cv, bTxt, 96, 214 - 24 - 14), peak ? '#ff5a4e' : warm ? GOLD : CREAM, { font: 'num' });
    const bx = 214, bw = 262, N = 20, g = 4, sw = (bw - g * (N - 1)) / N, base = 272;
    if (fx.psst) cv.text('PSSHH!', bx + bw, 162, 26, CREAM, { align: 'right', font: 'bold', spacing: 0.2 });
    else if (peak) cv.text('MAX BOOST', bx + bw, 162, 24, '#ff5a4e', { align: 'right', font: 'bold', spacing: 0.2 });
    for (let i = 0; i < N; i++) {
        const thr = (i + 1) / N * max, on = isNum(b) && b >= thr - 0.01, h = 24 + 56 * (i / (N - 1));
        const c = thr > max * 0.865 ? RED : thr > max * 0.7 ? ORANGE : thr > max * 0.32 ? GOLD : CREAM;
        if (on) seg(cv, bx + i * (sw + g) - 2, base - h - 2, sw + 4, h + 4, [245, 184, 20, 50]);
        seg(cv, bx + i * (sw + g), base - h, sw, h, on ? c : '#22252a');
    }
    [[0, '0'], [10, '10'], [20, '20'], [30, '30']].forEach(([v, l]) => cv.text(l, bx + v / max * bw, base + 26, 15, '#8c9097', { font: 'mslant' }));      // (scale numbers: M slanted)
    cv.text(fmt(max, 0), bx + bw, base + 26, 15, '#ff5a4e', { align: 'right', font: 'mslant' });
    if (s.ghost && isNum(s.ghost.boost) && s.ghost.boost > 0) {
        const gx = bx + clamp(s.ghost.boost / max, 0, 1) * bw, gh2 = 24 + 56 * clamp(s.ghost.boost / max, 0, 1);
        seg(cv, gx - 3, base - gh2 - 14, 6, gh2 + 14, [255, 255, 255, 220]);
        cv.text('GHOST', gx, base - gh2 - 20, 12, '#ffffff', { align: 'center', font: 'bold', spacing: 0.2 });
    }
    // the trace: boost over the last 12 s
    const tx = bx + bw + 62, tw = W - 24 - tx, ty = 164, th = 128, now = fx.t || Date.now(), span = 12000;
    cv.text('LAST 12 S', tx, 150, 15, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    if (isNum(s.peak)) cv.text('PEAK ' + s.peak.toFixed(1), W - 30, 150, 15, GOLD, { align: 'right', font: 'bold', spacing: 0.2 });
    cv.roundRect(tx, ty, tw, th, 10, '#121418');
    const lo = Math.min(-12, -max * 0.35), yv = (v) => ty + th - 6 - clamp((v - lo) / (max - lo), 0, 1) * (th - 12);
    cv.fillRect(tx + 6, Math.round(yv(0)), tw - 12, 1, '#2a2d33');
    const pts = (s.trace || []).filter((q) => now - q[0] <= span).map((q) => [tx + 6 + (1 - (now - q[0]) / span) * (tw - 12), yv(q[1])]);
    if (pts.length > 1) {
        for (let i = 1; i < pts.length; i++) cv.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 3, GOLD);
        const lp = pts[pts.length - 1];
        cv.circle(lp[0], lp[1], 5, CREAM);
    } else cv.text('WAITING FOR BOOST', tx + tw / 2, ty + th / 2 + 6, 15, '#5a5e66', { align: 'center', font: 'bold', spacing: 0.2 });

    // five readings under a rule
    cv.fillRect(30, 318, W - 60, 2, '#26292f');
    const lam = s.lambda, lc = !isNum(lam) ? CREAM : lam < 0.95 ? GOLD : lam > 1.05 ? '#ff5a4e' : '#3ddc84';
    [['OIL', s.oil, 120, true], ['COOLANT', s.coolant, 110, true], ['GEARBOX', s.gearbox, 115, true], ['INTAKE AIR', s.iat, 60, true], ['LAMBDA', lam, null, false]].forEach(([n, v, warn, temp], i) => {
        const x = 28 + i * ((W - 56) / 5);
        cv.text(n === 'INTAKE AIR' ? 'INTAKE' : n, x, 348, 14, '#bdb9b0', { font: 'bold', spacing: 0.25 });
        if (!temp) { cv.text(hold('cl.lam', isNum(v) ? v.toFixed(2) : '--'), x, 398, 44, lc, { font: 'num' }); return; }
        const w2 = cv.text(hold('cl.t5.' + n, isNum(v) ? fmt(s.T(v), 0) : '--'), x, 398, 44, isNum(v) && v >= warn ? '#ff5a4e' : CREAM, { font: 'num' });
        cv.text(s.tUnit, x + w2 + 5, 398, 16, '#8c9097');
    });
    if (s.demo) cv.text('DEMO', W - 30, 348, 15, ORANGE, { align: 'right', font: 'bold' });
    // throttle along the bottom
    cv.fillRect(30, H - 56, W - 60, 1, '#1e2126');
    const y = H - 36, n2 = 28, g2 = 4, x0 = 118, x1 = W - 96, sw2 = (x1 - x0 - g2 * (n2 - 1)) / n2, thr = s.throttle;
    cv.text('THROTTLE', 32, y + 13, 14, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    const lit = isNum(thr) ? Math.round(clamp(thr / 100, 0, 1) * n2) : 0;
    for (let i = 0; i < n2; i++) seg(cv, x0 + i * (sw2 + g2), y, sw2, 14, i < lit ? (i >= n2 - 5 ? ORANGE : GOLD) : '#22252a');
    cv.text('BRAKE', W - 26, y + 13, 14, s.brake ? RED : '#4a4e55', { align: 'right', font: 'bold', spacing: 0.2 });
}
/** Under the temperatures: the throttle as a slim LED bar (brake: the bar's end lit red) and lambda. */
function bottomRow(cv, s, W, H) {
    cv.fillRect(30, H - 56, W - 60, 1, '#1e2126');
    const y = H - 36, N = 24, g = 4, x0 = 128, x1 = W - 222, sw = (x1 - x0 - g * (N - 1)) / N, thr = s.throttle;
    cv.text('THROTTLE', 32, y + 13, 14, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    const lit = isNum(thr) ? Math.round(clamp(thr / 100, 0, 1) * N) : 0;
    for (let i = 0; i < N; i++) seg(cv, x0 + i * (sw + g), y, sw, 14, i < lit ? (i >= N - 3 ? ORANGE : GOLD) : '#22252a');
    if (s.brake) seg(cv, x1 + 8, y, 18, 14, RED);
    const lam = s.lambda, lc = !isNum(lam) ? '#8c9097' : lam < 0.95 ? GOLD : lam > 1.05 ? '#ff5a4e' : '#3ddc84';
    cv.text('LAMBDA', W - 156, y + 13, 14, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    cv.text(hold('cl.lam', isNum(lam) ? lam.toFixed(2) : '--'), W - 30, y + 16, 26, lc, { align: 'right', font: 'num' });
}
const GRADE_COL = { A: '#3ddc84', B: GOLD, C: ORANGE, D: '#ff5a4e', F: RED };
/**
 * The Pull Report popup (qm_pull.js): the grade big on the left, the pull and its numbers on the right, the time
 * against the best pull in that gear at the bottom. r = report with peakP / pUnit / T / tUnit added (main.js).
 */
function drawPullReport(cv, r) {
    const W = cv.w, H = cv.h, ms = MSTYLE.on(), gc0 = GRADE_COL[r.grade] || CREAM, gc = ms && gc0 === ORANGE ? '#ff3b4e' : gc0;   // M Sport: no orange
    cv.strokeRoundRect(1, 1, W - 2, H - 2, 25, 3, [245, 184, 20, 140]);
    cv.fillRect(28, 4, 110, 4, GOLD);
    cv.text('PULL REPORT', 34, 52, 22, CREAM, { font: 'bold', spacing: 0.35 });
    // the run's last upshift: its call, top right
    if (r.shift && r.shift.word) cv.text('SHIFT ' + r.shift.from + '-' + r.shift.to + ' · ' + r.shift.word, W - 34, 52, 17, SHIFT_TONE[r.shift.tone] || CREAM, { align: 'right', font: 'bold', spacing: 0.25 });
    cv.text('GEAR ' + r.gear + ' · ' + fmt(r.rpm0, 0) + '–' + fmt(r.rpm1, 0) + ' RPM · ' + r.secs.toFixed(1) + ' S', 34, 80, 15, '#bdb9b0', { font: 'bold', spacing: 0.2 });
    // the grade
    const gr = require('./kit/canvas').rgba(gc);
    cv.roundRect(42, 108, 176, 226, 22, [gr[0], gr[1], gr[2], 34]);
    cv.strokeRoundRect(42, 108, 176, 226, 22, 4, gc);
    cv.text(r.grade, 130, 270, 150, gc, { align: 'center', font: 'num' });     // (an indicator: the M face, whose number atlases hold A to F)
    cv.text(r.score + ' / 100', 130, 318, 18, '#bdb9b0', { align: 'center', font: 'bold', spacing: 0.2 });
    // the numbers
    const rows = [
        ['PEAK BOOST', isNum(r.peakP) ? r.peakP.toFixed(1) + ' ' + (r.pUnit || 'psi') : '--', CREAM],
        ['LAMBDA', isNum(r.lamMin) ? r.lamMin.toFixed(2) + (isNum(r.lamMax) && r.lamMax - r.lamMin > 0.02 ? '–' + r.lamMax.toFixed(2) : '') : '--', isNum(r.lamMax) && r.lamMax > 0.92 ? '#ff5a4e' : CREAM],
        ['IAT RISE', isNum(r.iatRise) ? (r.iatRise >= 0 ? '+' : '') + Math.round(r.iatDelta != null ? r.iatDelta : r.iatRise) + ' ' + (r.tUnit || '°C') : '--', isNum(r.iatRise) && r.iatRise > 15 ? ORANGE : CREAM],
        ['BOOST HOLD', isNum(r.fade) ? Math.round((1 - r.fade) * 100) + ' %' : '--', isNum(r.fade) && r.fade > 0.2 ? ORANGE : CREAM],
    ];
    rows.forEach(([n, v, c], i) => {
        const y = 130 + i * 52;
        cv.text(n, 254, y, 14, '#8c9097', { font: 'bold', spacing: 0.3 });
        cv.text(v, W - 34, y + 4, 30, c, { align: 'right', font: 'num' });
        cv.fillRect(254, y + 16, W - 288, 1, '#22252a');
    });
    const nTxt = r.notes && r.notes.length ? r.notes.join(' · ') : 'CLEAN PULL';
    cv.text(nTxt, 254, 344, Math.min(15, fitSize(cv, nTxt, 15, W - 34 - 254, 'bold')), r.notes && r.notes.length ? ORANGE : '#3ddc84', { font: 'bold', spacing: 0.2 });
    // against the best
    cv.fillRect(30, 362, W - 60, 2, '#26292f');
    if (r.best) {
        cv.text(r.first ? 'FIRST PULL IN GEAR ' + r.gear + ' · NOW YOUR GHOST' : 'NEW BEST IN GEAR ' + r.gear + '!', W / 2, 406, 26, GOLD, { align: 'center', font: 'bold', spacing: 0.15 });
        if (isNum(r.delta)) cv.text(Math.abs(r.delta).toFixed(2) + ' S QUICKER THAN YOUR LAST BEST', W / 2, 436, 15, '#bdb9b0', { align: 'center', font: 'bold', spacing: 0.2 });
    } else if (isNum(r.delta)) {
        cv.text('+' + r.delta.toFixed(2) + ' S', W / 2 - 10, 418, 40, '#ff5a4e', { align: 'right', font: 'num' });
        cv.text('BEHIND YOUR GHOST', W / 2 + 4, 412, 18, '#bdb9b0', { font: 'bold', spacing: 0.2 });
    } else cv.text('NOT ENOUGH RPM IN COMMON WITH YOUR BEST', W / 2, 412, 16, '#8c9097', { align: 'center', font: 'bold', spacing: 0.2 });
}

/**
 * Beside the badge: shift lights in two halves that close in on it as the revs climb (from 55 % of the redline,
 * cream -> gold -> orange -> red, all red and flashing at the redline), the rpm over the left half and the boost
 * peak (held, as on the Dash) over the right.
 */
function topRow(cv, s, W, bw, segs) {
    const red = s.red || 7000, rpm = s.rpm, from = red * 0.55, N = segs || 9, gap = 6;
    const x0 = 30, x1 = Math.round((W - bw) / 2) - 18, sw = (x1 - x0 - gap * (N - 1)) / N, y = 66, h = 22;
    const lit = isNum(rpm) ? Math.round(clamp((rpm - from) / (red - from), 0, 1) * N) : 0;
    const flash = isNum(rpm) && rpm >= red, blink = flash && Math.floor(Date.now() / 120) % 2 === 0;
    for (let i = 0; i < N; i++) {
        const f = (i + 1) / N, c = flash ? RED : f > 0.85 ? RED : f > 0.6 ? ORANGE : f > 0.3 ? GOLD : CREAM;
        const on = flash ? blink : i < lit;
        // left half fills towards the badge, the right half mirrors it
        [x0 + i * (sw + gap), W - x0 - sw - i * (sw + gap)].forEach((x) => {
            if (on) seg(cv, x - 2, y - 2, sw + 4, h + 4, [245, 184, 20, 45]);
            seg(cv, x, y, sw, h, on ? c : '#22252a');
        });
    }
    cv.text('RPM', x0, 48, 15, '#bdb9b0', { font: 'bold', spacing: 0.3 });
    cv.text(hold('cl.rpm', isNum(rpm) ? fmt(Math.round(rpm / 50) * 50, 0) : '--'), x1, 50, 30, flash ? '#ff5a4e' : CREAM, { align: 'right', font: 'num' });
    const pk = s.peak, gh = s.ghost;
    if (gh && isNum(gh.delta)) {      // a pull with a ghost: ahead (green, -) or behind (red, +) your best in this gear
        cv.text('GHOST', W - x1, 48, 15, '#bdb9b0', { font: 'bold', spacing: 0.3 });
        cv.text((gh.delta <= 0 ? '-' : '+') + Math.abs(gh.delta).toFixed(2), W - x0, 50, 30, gh.delta <= 0 ? '#3ddc84' : '#ff5a4e', { align: 'right', font: 'num' });
    } else {
        cv.text(gh ? 'PULL' : 'PEAK', W - x1, 48, 15, gh ? GOLD : '#bdb9b0', { font: 'bold', spacing: 0.3 });
        cv.text(isNum(pk) ? pk.toFixed(1) : '--', W - x0, 50, 30, GOLD, { align: 'right', font: 'num' });
    }
}
/** The widget's glow (shown more as boost climbs, by opacity) and the blow-off flash: drawn once. */
function drawGlow(cv, k) {
    const W = cv.w, H = cv.h, n = Math.max(6, Math.round(14 * (k || 1)));
    cv.clear([0, 0, 0, 0]);
    for (let i = 0; i < n; i++) cv.strokeRoundRect(i * 2, i * 2, W - i * 4, H - i * 4, Math.max(2, 26 * (k || 1) - i), 2, [245, 184, 20, Math.round(150 * (1 - i / n))]);
}
function drawFlash(cv, k) { cv.clear([0, 0, 0, 0]); cv.roundRect(0, 0, cv.w, cv.h, Math.max(2, 26 * (k || 1)), [244, 240, 230, 255]); }

/** The QM badge (qm_logo.js), decoded once: { w, h, d } as the canvas blits it. */
let LOGO = null;
function logo() {
    if (LOGO === null) {
        try { const L = require('./qm_logo'); LOGO = { w: L.w, h: L.h, d: new Uint8Array(zlib.inflateSync(Buffer.from(L.z, 'base64'))) }; } catch (e) { LOGO = false; }
    }
    return LOGO ? (MSTYLE.on() ? ART.whiten(LOGO) : LOGO) : null;     // M Sport: the plain-white badge
}

/**
 * A cluster popup, 600 x 500 (the widget's safe rect): p = { kind: 'start' } for the badge, or
 * { kind: 'warn', title, value, unit, note, colour }.
 */
function drawPopup(cv, p) {
    const W = cv.w, H = cv.h;
    cv.clear([0, 0, 0, 0]);
    cv.roundRect(0, 0, W, H, 26, [11, 12, 14, 250]);
    if (p.kind === 'start') {
        for (let i = 0; i < 10; i++) cv.circle(W / 2, H / 2 - 10, 260 - i * 22, [245, 184, 20, 9]);
        const L = logo();
        if (L) cv.blit(L, Math.round((W - L.w) / 2), 34);
        else { cv.text('QUEENSLAND', W / 2, 200, 56, CREAM, { align: 'center', font: 'bold' }); cv.text('MOTORSPORT', W / 2, 270, 56, BRAND(), { align: 'center', font: 'bold' }); }
        cv.fillRect(W / 2 - 120, 360, 240, 3, GOLD);
        cv.text('READY TO RACE', W / 2, 414, 26, CREAM, { align: 'center', font: 'bold', spacing: 0.4 });
        cv.strokeRoundRect(1, 1, W - 2, H - 2, 25, 2, [245, 184, 20, 110]);
        return;
    }
    if (p.kind === 'pull') return drawPullReport(cv, p.r);
    const c = MSTYLE.on() && p.colour === ORANGE ? RED : (p.colour || RED);     // M Sport: every warning in M red
    cv.strokeRoundRect(1, 1, W - 2, H - 2, 25, 4, c);
    cv.fillRect(28, 4, 110, 4, GOLD);
    // wordmark, small
    const bd = ART.get('badge100');
    if (bd) cv.blit(bd, 22, 18);
    // warning sign
    cv.triangle([[W / 2, 92], [W / 2 + 46, 172], [W / 2 - 46, 172]], c);
    cv.fillRect(W / 2 - 4, 112, 8, 36, [11, 12, 14, 255]);
    cv.fillRect(W / 2 - 4, 154, 8, 9, [11, 12, 14, 255]);
    cv.text(p.title, W / 2, 244, 58, c, { align: 'center', font: 'bold', spacing: 0.1 });
    const vw = cv.textWidth(p.value || '', 110, { font: 'num' }), uw = p.unit ? cv.textWidth(p.unit, 30, { font: 'bold' }) + 10 : 0;
    const vx = (W - vw - uw) / 2;
    cv.text(p.value || '', vx, 364, 110, CREAM, { font: 'num' });
    if (p.unit) cv.text(p.unit, vx + vw + 10, 364, 30, DIM, { font: 'bold' });
    if (p.note) cv.text(p.note, W / 2, 426, 24, DIM, { align: 'center', font: 'bold', spacing: 0.15 });
}

/**
 * HUD, w x h (352 x 203 on iDrive 8), after the design's HUD builder: shift indicator across the top, RPM and
 * boost on the left, speed and the gold gear in the middle, oil / coolant / gearbox on the right, the QM
 * wordmark at the bottom. Dark pixels are see-through on the glass: transparent background.
 */
function drawHud(cv, s, o, flash) {
    const W = cv.w, H = cv.h;
    cv.clear([0, 0, 0, 0]);
    if (o.splash) {          // start-up, 4 s: the plain wordmark, big (white over gold, a gold underline)
        const fs1 = Math.min(52, Math.floor(W / 7)), fw = cv.textWidth('QUEENSLAND', fs1, { font: 'bold', spacing: 0.06 });
        const k = Math.min(1, (W - 24) / fw), size = Math.floor(fs1 * k), cy = H / 2;
        cv.text('QUEENSLAND', W / 2, cy - 6, size, '#f7f4ec', { align: 'center', font: 'bold', spacing: 0.06 });
        cv.text('MOTORSPORT', W / 2, cy + size * 0.95, size, BRAND(), { align: 'center', font: 'bold', spacing: 0.06 });
        const uw = cv.textWidth('MOTORSPORT', size, { font: 'bold', spacing: 0.06 });
        seg(cv, W / 2 - uw / 2 + 8, cy + size * 0.95 + 8, uw - 8, 5, GOLD);
        return;
    }
    // two bars across the top: RPM (to the redline, flashing red there) and boost (to the boost limit)
    const rpm = s.rpm, red = s.red || 7000, max = s.boostMax || 37;
    const shift = isNum(rpm) && rpm >= red;
    const hbar = (y, frac, cols, lbl, flashRed) => {
        const N = 16, x0 = 52, w = W - x0 - 18, g = 4, sw = (w - g * (N - 1)) / N, lit = Math.round(clamp(frac, 0, 1) * N);
        cv.text(lbl, 8, y + 10, 11, '#c8d2dd', { font: 'bold', spacing: 0.2 });
        for (let i = 0; i < N; i++) {
            const on = flashRed ? flash : i < lit;
            seg(cv, x0 + i * (sw + g), y, sw, 10, on ? (flashRed ? RED : cols(i / N)) : [40, 47, 58, 255]);     // (unlit dim: on the glass a lit bar reads at a glance)
        }
    };
    const rpmCol = (f) => (f >= 0.875 ? RED : f >= 0.75 ? ORANGE : f >= 0.5 ? GOLD : CREAM);
    if (o.shift !== false) hbar(6, isNum(rpm) ? rpm / red : 0, rpmCol, 'RPM', shift);
    if (o.boost) hbar(22, isNum(s.boost) ? s.boost / max : 0, (f) => (f >= 0.865 ? RED : f >= 0.7 ? ORANGE : f >= 0.32 ? GOLD : CREAM), 'BOOST', false);
    const lx = 12, rx = W - 12, y0 = 58;
    // the left column (RPM, boost) and the right (temperatures) set the room the middle has: nothing overlaps
    const rpmTxt = hold('hud.rpm', isNum(rpm) ? String(Math.round(rpm / 10) * 10) : '--'), bTxt = hold('hud.boost', isNum(s.boost) ? s.boost.toFixed(1) : '--');
    const leftW = Math.max(cv.textWidth(rpmTxt, 30, { font: 'num' }), o.boost ? cv.textWidth(bTxt, 30, { font: 'num' }) + 4 + cv.textWidth(s.pUnit || 'psi', 12, { font: 'bold' }) : 0);
    const tUw = cv.textWidth(s.tUnit || '', 11, { font: 'label' });
    const rightW = o.temps ? Math.max(cv.textWidth('GEARBOX', 10, { font: 'bold', spacing: 0.3 }), ...[s.oil, s.coolant, s.gearbox].map((v) => cv.textWidth(isNum(v) ? fmt(s.T(v), 0) : '--', 24, { font: 'num' }) + 3 + tUw)) : 0;
    const cx = W / 2, half = cx - Math.max(lx + leftW, rightW ? 12 + rightW : 0) - 8;
    // middle: speed and the gold gear
    const spT = hold('hud.spd', isNum(s.speed) ? String(Math.round(s.speed)) : '--'), gT = s.gear || '';     // (the gear is never held)
    let ms = 64;
    // (a clear gap with a slim rule between them: the wide M digits would otherwise run speed and gear together)
    const GAP = 30, mw = (z) => cv.textWidth(spT, z, { font: 'num' }) + GAP * z / 64 + cv.textWidth(gT, z, { font: 'gear' });
    if (mw(ms) > 2 * half) ms = Math.max(36, Math.floor(ms * 2 * half / mw(ms)));
    const spw = cv.textWidth(spT, ms, { font: 'num' }), gap = Math.round(GAP * ms / 64), sx2 = cx - mw(ms) / 2;
    cv.text(spT, sx2, y0 + 62, ms, '#f7f4ec', { font: 'num' });
    if (gT) cv.fillRect(Math.round(sx2 + spw + gap / 2 - 1), y0 + 62 - Math.round(ms * 0.5), 2, Math.round(ms * 0.5), [200, 210, 221, 110]);
    cv.text(gT, sx2 + spw + gap, y0 + 62, ms, GOLD, { font: 'gear' });
    // left: RPM (gold) and BOOST, kept left of the middle
    const lmax = sx2 - 8 - lx;
    cv.text('RPM', lx, y0, 12, '#c8d2dd', { font: 'bold', spacing: 0.3 });
    cv.text(rpmTxt, lx, y0 + 30, fitSize(cv, rpmTxt, 30, Math.max(lmax, 40)), GOLD, { font: 'num' });
    if (o.boost) {
        cv.text('BOOST', lx, y0 + 52, 12, '#c8d2dd', { font: 'bold', spacing: 0.3 });
        const uw0 = cv.textWidth(s.pUnit || 'psi', 12, { font: 'bold' }) + 4;
        const bw2 = cv.text(bTxt, lx, y0 + 82, fitSize(cv, bTxt, 30, Math.max(lmax, 60) - uw0), isNum(s.boost) && s.boost > (s.boostMax || 37) * 0.89 ? '#ff5a4e' : CREAM, { font: 'num' });
        cv.text(s.pUnit || 'psi', lx + bw2 + 4, y0 + 82, 12, '#c8d2dd', { font: 'bold' });
    }
    // (for 3 s after a full-throttle upshift: its call in its colour)
    if (s.shiftCall) cv.text(s.shiftCall.word + ' · ' + fmt(s.shiftCall.rpm, 0), cx, y0 + 86, 14, SHIFT_TONE[s.shiftCall.tone] || CREAM, { align: 'center', font: 'bold', spacing: 0.25 });
    else if (s.ghost && isNum(s.ghost.delta)) cv.text('GHOST ' + (s.ghost.delta <= 0 ? '-' : '+') + Math.abs(s.ghost.delta).toFixed(2) + ' S', cx, y0 + 86, 15, s.ghost.delta <= 0 ? '#3ddc84' : '#ff5a4e', { align: 'center', font: 'bold', spacing: 0.2 });
    else cv.text((s.vUnit || 'km/h').toUpperCase() + ' · GEAR', cx, y0 + 84, 11, '#c8d2dd', { align: 'center', font: 'bold', spacing: 0.4 });
    // right: temperatures
    if (o.temps) {
        [['OIL', s.oil], ['COOLANT', s.coolant], ['GEARBOX', s.gearbox]].forEach(([n, v], i) => {
            const y = y0 + 8 + i * 42;          // under the bars, clear of them
            cv.text(n, rx, y - 16, 10, '#c8d2dd', { align: 'right', font: 'bold', spacing: 0.3 });
            const uw = cv.text('°C' === s.tUnit ? '°C' : s.tUnit, rx, y + 10, 11, '#c8d2dd', { align: 'right' });
            cv.text(hold('hud.t.' + n, isNum(v) ? fmt(s.T(v), 0) : '--'), rx - uw - 3, y + 10, 24, CREAM, { align: 'right', font: 'num' });
        });
    }
    // bottom: the QM wordmark with the flag
    if (o.logo) {
        // plain wordmark: QUEENSLAND cream, MOTORSPORT gold; it grows with boost (o.logoSize 15..22)
        const fs = o.logoSize || 15, y = H - 8;
        const qw = cv.textWidth('QUEENSLAND ', fs, { font: 'bold', spacing: 0.2 }), mw = cv.textWidth('MOTORSPORT', fs, { font: 'bold', spacing: 0.2 }), x0 = Math.round((W - qw - mw) / 2);
        cv.text('QUEENSLAND ', x0, y, fs, '#f7f4ec', { font: 'bold', spacing: 0.2 });
        cv.text('MOTORSPORT', x0 + qw, y, fs, BRAND(), { font: 'bold', spacing: 0.2 });
    }
}

/** HUD test pattern: lines every 25 px with their coordinates, a frame round the edge. */
/**
 * The QM guide strip: cluster-render's 'guide' target (the cluster's guiding panel, 702 x 213, top centre over the
 * map; the cluster shows it as soon as it is offered). o.mode 'shift': only the shift lights, from 65 % of the redline,
 * nothing (see-through) below; 'full': a dark slanted plate with the shift lights across the top, boost big in the
 * middle on its own bar, oil left, intake air right and the QM wordmark. flash: the redline blink's phase.
 */
const GUIDE_DEFAULT = { w: 702, h: 213 };
function drawGuide(cv, s, o, flash) {
    const W = cv.w, H = cv.h;
    cv.clear([0, 0, 0, 0]);
    const rpm = s.rpm, red = s.red || 7000, start = red * 0.65, max = s.boostMax || 37;
    const lit = isNum(rpm) && rpm >= start ? Math.min(8, Math.ceil((rpm - start) / (red - start) * 8)) : 0, shift = isNum(rpm) && rpm >= red;
    const full = o.mode === 'full';
    if (!full && !lit) return;
    if (full) {
        // the plate: slanted ends, a gold edge underneath
        const k = 30;
        cv.fill([[k, 36], [W - k, 36], [W - 4, H - 4], [4, H - 4]], [10, 11, 14, 225]);
        cv.fill([[4 + 10, H - 8], [W - 4 - 10, H - 8], [W - 4 - 8, H - 4], [4 + 8, H - 4]], GOLD);
    }
    // shift lights: 8 a side from the outer edges in, leaning; cream, gold, orange, red; all red blinking at the redline
    const y0 = full ? 44 : 40, bh = full ? 22 : 44, bw = full ? 30 : 36, pitch = full ? 36 : 40, in0 = full ? 50 : 32;
    for (let i = 0; i < 8; i++) {
        const on = shift ? flash : i < lit, f = (i + 1) / 8;
        const col = shift ? RED : f > 0.875 ? RED : f > 0.625 ? ORANGE : f > 0.25 ? GOLD : CREAM;
        const c = on ? col : full ? [52, 56, 64, 255] : null;
        if (!c) continue;
        const xl = in0 + i * pitch, xr = W - in0 - i * pitch - bw;
        seg(cv, xl, y0, bw, bh, c);
        cv.quad([[xr, y0], [xr + bw, y0], [xr + bw + bh * SK, y0 + bh], [xr + bh * SK, y0 + bh]], c);   // the right side leans the other way
    }
    if (!full) return;
    // boost: the number big in the middle, its bar under it with the peak marked
    const b = s.boost, hot = isNum(b) && b > max * 0.89;
    const num = hold('cl.bbig', isNum(b) ? b.toFixed(1) : '--'), ns = 66;
    const nw = cv.textWidth(num, ns, { font: 'num' });
    cv.text(num, W / 2 - 14, 140, ns, hot ? '#ff5a4e' : CREAM, { font: 'num', align: 'center' });
    cv.text((s.pUnit || 'psi').toUpperCase(), W / 2 - 14 + nw / 2 + 6, 140, 15, GOLD, { font: 'bold', spacing: 0.2 });
    cv.text('BOOST', W / 2, 84, 13, DIM, { font: 'bold', spacing: 0.4, align: 'center' });
    const bx = 196, bw2 = W - 2 * bx, by = 152, N = 20, g = 3, sw = (bw2 - g * (N - 1)) / N, on2 = isNum(b) ? Math.round(clamp(b / max, 0, 1) * N) : 0;
    for (let i = 0; i < N; i++) seg(cv, bx + i * (sw + g), by, sw, 9, i < on2 ? led((i + 1) / N) : TRACK);
    if (isNum(s.peak) && s.peak > 0) { const px = bx + clamp(s.peak / max, 0, 1) * bw2; cv.fillRect(Math.round(px) - 1, by - 4, 3, 17, CREAM); }
    // oil left, intake air right
    const side = (x, align, lbl, v, warn) => {
        cv.text(lbl, x, 92, 13, DIM, { font: 'bold', spacing: 0.3, align });
        cv.text(hold('cl.side.' + lbl, isNum(v) ? fmt(s.T ? s.T(v) : v, 0) : '--'), x, 132, 38, warn ? '#ff5a4e' : CREAM, { font: 'num', align });
        cv.text(s.tUnit || '°C', x, 150, 12, DIM, { font: 'bold', align });
    };
    side(70, 'left', 'OIL', s.oil, isNum(s.oil) && s.oil >= 125);
    side(W - 70, 'right', 'INTAKE', s.iat, isNum(s.iat) && s.iat >= 60);
    // the wordmark under the bar
    cv.text('QUEENSLAND', W / 2 - 4, 190, 14, '#f7f4ec', { font: 'bold', spacing: 0.12, align: 'right' });
    cv.text('MOTORSPORT', W / 2 + 4, 190, 14, BRAND(), { font: 'bold', spacing: 0.12 });
}

function drawHudTest(cv) {
    const W = cv.w, H = cv.h;
    cv.clear([0, 0, 0, 0]);
    for (let x = 0; x <= W; x += 25) cv.fillRect(Math.min(x, W - 2), 0, 2, H, x % 100 === 0 ? GOLD : [244, 240, 230, 140]);
    for (let y = 0; y <= H; y += 25) cv.fillRect(0, Math.min(y, H - 2), W, 2, y % 100 === 0 ? GOLD : [244, 240, 230, 140]);
    for (let x = 0; x < W; x += 50) for (let y = 0; y < H; y += 50) cv.text(x + ',' + y, x + 4, y + 18, 13, CREAM, { font: 'bold' });
    cv.text(W + 'x' + H, W - 6, H - 6, 16, GOLD, { align: 'right', font: 'bold' });
}

/* ------------------------------------------------------------------ output */

function start(ctx, src) {
    const { settings, log } = ctx;
    let cr = null, timer = null, connected = false, sizes = {}, lastStatus = '';
    const out = {
        widget: { layer: 0, cur: null, prev: null, first: true, key: '' },
        glow: { layer: 0, op: -1, sent: false },          // drawn once, shown by opacity
        flash: { layer: 0, op: -1, sent: false },
        shake: '',
        popup: { layer: 0, until: 0, kind: '' },
        hud: { layer: 0, cur: null, prev: null, first: true, key: '', mode: '' },
        guide: { layer: 0, cur: null, prev: null, first: true, key: '', mode: '' },
        xHud: { layer: 0, cur: null, prev: null, first: true, key: '' },       // the Christmas easter egg (qm_xmas.js)
        xPop: { layer: 0, cur: null, prev: null, first: true, key: '' },
    };
    let xmasAt = 0;
    const claim = new HudClaim('qm_motorsport', log);
    /*
     * iDrive 7 (cluster-render's targets map 1088x480, panel 1920x720, hud 800x480 or 480x240: no widget, popup or
     * guide): the widget and the popups go in the middle of the 'map' target (the cluster's central area under the
     * gauges), the shift-light strip at its top while the widget is off, and the HUD's 352x203 picture is scaled up to
     * the HUD's size. Told from the targets the service names after each connect.
     */
    let id7 = false, W7 = WIDGET, WIDE7 = WIDE, GUIDE7 = null;
    const inMap = (g, top) => { const m = sizes.map || { w: 1088, h: 480 }; const w = Math.min(g.w, m.w), h = Math.min(g.h, m.h); return { x: Math.round((m.w - w) / 2), y: top ? 0 : Math.round((m.h - h) / 2), w, h }; };
    // the cluster's layout: sport (M) or normal, from the setting, or (auto) from the driving mode the car reports
    const SPORT = /^(sport|boost)/i;
    const sportLayout = (s) => { const L = settings.get('clusterLayout') || 'auto'; if (L !== 'auto') return L === 'sport'; const m = s && s.driveName; return !!(m && SPORT.test(m)); };
    let lastS = null;
    const geo = () => { const z = settings.get('clusterSize'); return z === 'big' ? (id7 ? WIDE7 : sportLayout(lastS) ? BIG_M : BIG_N) : z === 'wide' ? (id7 ? WIDE7 : WIDE) : (id7 ? W7 : WIDGET); };
    // (the QM cluster theme on iDrive 7, qm_theme7.js: on the panel, over the middle column)
    let themeOn = false, known8 = false;
    const popT = () => (themeOn ? 'panel' : id7 ? 'map' : 'popup');
    const popG = () => (themeOn ? TH.LAYOUT.pop : id7 ? W7 : WIDGET);
    /** The HUD's canvas and where it goes: 352x203 drawn, scaled up to fit (centred) on a bigger HUD (iDrive 7). */
    const hudGeo = () => {
        const sz = sizes.hud || HUD_DEFAULT;
        if (sz.w <= 400 && sz.h <= 240 && !id7) return { cw: Math.max(HUD_ROW, sz.w - sz.w % HUD_ROW), ch: sz.h, place: null };
        const k = Math.min(sz.w / HUD_DEFAULT.w, sz.h / HUD_DEFAULT.h), w = Math.round(HUD_DEFAULT.w * k), h = Math.round(HUD_DEFAULT.h * k);
        return { cw: HUD_DEFAULT.w, ch: HUD_DEFAULT.h, place: { x: Math.round((sz.w - w) / 2), y: Math.round((sz.h - h) / 2), w, h } };
    };
    /*
     * Where the widget goes (setting clusterMode): 'always' draws it on the cluster's popup target, which asks the
     * cluster to show it by itself (focus) on a black middle, so it comes back by itself after a drive mode / layout
     * change; 'menu' on the widget target, shown once picked in the cluster's widget menu (the cluster forgets the
     * pick on a layout change). Warnings and the pull report still pop up over it.
     */
    // (Cluster background, a test: the QM cluster backgrounds tool, tools/qm-cluster-bg, adds widget targets with the
    // cluster's own artwork blacked out behind them; used when the cluster-render service names them)
    const wTarget = () => {
        if (id7) return 'map';
        const bg = settings.get('clusterBg') || 'default', t = 'qm' + bg;
        if (bg !== 'default' && sizes[t]) return t;
        return settings.get('clusterMode') === 'menu' ? 'widget' : 'popup';
    };
    let targetNow = wTarget();
    let geoNow = geo();
    const trace = [];
    let widgetAt = 0;
    const layerState = {}, lastRedo = {}, targetState = {};
    /*
     * The watchdog: the HUD (and the widget) were sometimes lost for good (the car took the HUD for navigation or a
     * call and the layer never came back) until the setting was switched off and on. A layer that hasn't been shown
     * for WATCH_MS, or that the service stalled or refused, is made again (at most once each REDO_MS), and every
     * FULL_MS the whole picture is sent again in any case.
     */
    const WATCH_MS = 4000, REDO_MS = 8000, FULL_MS = 30000, PARK_MS = 30000;
    const SETTLE_MS = [20000, 60000, 120000];      // the HUD's layer made fresh this long after the start (the tick, HUD)
    const EARLY_MS = 300000;               // in the first 5 min, each time the HUD comes up its layer is made fresh
    let startMono = 0;
    function watch(o, name, now, keep) {
        if (!o.layer) return;
        const st = layerState[o.layer], tg = targetState[name];
        // (while the car has the target itself, parked: wait for it, the layer comes back when the target does)
        // (but not for ever: parked over PARK_MS the layer is made again too, at most once each PARK_MS: a target
        // left with another app's layer, or a state that never came back, no longer leaves the HUD dark for good)
        const parked = tg && tg.state !== 'shown' && now - tg.since < PARK_MS;
        const bad = st && st.state !== 'shown' && (st.state === 'error' || st.state === 'stalled' || (!parked && now - Math.max(st.since, tg ? tg.since : 0) > WATCH_MS));
        if (bad && now - (lastRedo[name] || 0) > (tg && tg.state !== 'shown' ? PARK_MS : REDO_MS)) {
            lastRedo[name] = now;
            log.info('cluster: ' + name + ' layer ' + st.state + ' for ' + Math.round((now - st.since) / 1000) + ' s: made again');
            delete layerState[o.layer];
            drop(o);
            return;
        }
        // (not the iDrive 7 cluster theme's layers, keep: the service keeps their pictures, and the whole tacho face
        // again every 30 s, 1.9 MB, was more than the cluster's link should take for nothing)
        if (keep) return;
        if (!o.fullAt) o.fullAt = now;
        if (now - o.fullAt > FULL_MS) { o.fullAt = now; o.first = true; o.key = ''; }
    }
    /** The trace has something to show moving (boost changed in the last 12 s): else no redraws for it. */
    const traceMoves = () => { let lo = Infinity, hi = -Infinity; trace.forEach((q) => { if (q[1] < lo) lo = q[1]; if (q[1] > hi) hi = q[1]; }); return hi - lo > 0.3; };      // when the widget layer was made (the overlays wait a little after it)      // boost over the last seconds, for the wide widget's trace
    // boost effects: blow-off flash after a quick drop from high boost
    const fxs = { peakAt: 0, peak: 0, psstUntil: 0, last: null };
    // popups: the start badge once per head-unit start (a marker on tmpfs), warnings each with its own pause
    const PAUSE = { overboost: 20000, oil: 60000, coolant: 60000, warmup: 45000 };
    const lastPop = {};
    let splashUntil = 0, lastReport = null, welcomed = false, connectedAt = 0;

    const safe = (what, fn) => (...a) => { try { return fn(...a); } catch (e) { log.warn('cluster: ' + what + ': ' + (e && e.stack || e)); } };
    const want = () => ({
        widget: settings.get('clusterWidget') === 'on',
        hud: settings.get('hud') || 'off',
        // (iDrive 7 only: the whole cluster in QM's design; handed back to the car while Stop all is on)
        theme: (settings.get('clusterTheme7') || 'car') !== 'car' && !(ctx.panic && ctx.panic.on),
        popups: settings.get('popups') !== false,
        start: settings.get('popupStart') !== false,
        // with the cluster widget on, the strip shows only the shift lights: the full plate runs into the widget's top
        guide: (settings.get('clusterGuide') === 'full' && settings.get('clusterWidget') === 'on') ? 'shift' : (settings.get('clusterGuide') || 'off'),
    });

    function parseTargets(t) {
        const s = {};
        String(t || '').replace(/([a-z0-9_]+)[^a-z0-9_]{1,3}(\d+)x(\d+)/gi, (m, n, w, h) => { s[n] = { w: +w, h: +h }; return m; });
        return s;
    }

    function connect() {
        if (cr || !ClusterRender) { if (!ClusterRender) log.warn('cluster: no cluster-render client'); return; }
        cr = new ClusterRender('qm_motorsport');
        cr.on('ready', safe('ready', () => {
            themeDrop();
            connected = true; sizes = parseTargets(cr.targets); if (!connectedAt) connectedAt = Date.now(); if (!startMono) startMono = mono();
            const was7 = id7;
            id7 = !sizes.widget && !sizes.popup && !!(sizes.map || sizes.panel);
            if (!id7) known8 = true;
            if (id7) { W7 = inMap(WIDGET); WIDE7 = inMap(WIDE); GUIDE7 = inMap(GUIDE_DEFAULT, true); }
            if (id7 !== was7) { geoNow = null; targetNow = null; out.widget.cur = null; out.hud.cur = null; out.guide.cur = null; log.info('cluster: ' + (id7 ? 'iDrive 7 targets: widget and popups in the map area' : 'iDrive 8 targets')); }
            log.info('cluster: connected to cluster-render (' + cr.backend + ', targets ' + cr.targets + ')');
            out.widget.layer = 0; out.hud.layer = 0; out.guide.layer = 0; out.guide.first = true; out.glow.layer = 0; out.flash.layer = 0; out.popup.layer = 0; out.widget.first = out.hud.first = true;
        }));
        cr.on('disconnected', safe('disconnected', () => { connected = false; out.widget.layer = 0; out.hud.layer = 0; out.guide.layer = 0; out.guide.first = true; out.glow.layer = 0; out.flash.layer = 0; out.popup.layer = 0; log.warn('cluster: cluster-render went away, reconnecting'); }));
        cr.on('target', safe('target', (name, state, holder, reason) => {
            const l = 'target ' + name + ' ' + state + (reason ? ' (' + reason + ')' : '');
            if (l !== lastStatus) { lastStatus = l; log.info('cluster: ' + l); }
            // a target shown again (after the car took it for navigation, a call, a layout change ...): send the whole
            // picture again, the frames sent meanwhile may not have reached it
            const o = name === 'hud' ? out.hud : name === 'guide' ? out.guide : name === targetNow ? out.widget : null;
            if (id7 && name === 'map' && state === 'shown') { out.guide.first = true; out.guide.key = ''; }
            const was = targetState[name];
            targetState[name] = { state, since: was && was.state === state ? was.since : Date.now(), holder: holder || '', reason: reason || '' };
            if (state !== 'shown' && holder && holder !== 'qm_motorsport') log.warn('cluster: ' + name + ' held by ' + holder + (reason ? ' (' + reason + ')' : ''));
            if (o && state === 'shown') { o.first = true; o.key = ''; }
            // the HUD up (at the car's start: QM's layer is usually made while the cluster still boots and the HUD is
            // parked): a layer made before it was shown is made fresh now, as switching the HUD off and on did by hand
            // (the picture could stay slanted and out of place until then)
            // (and in the first minutes after the start, each time the HUD comes up: the cluster can show it more than once
            // while it boots)
            if (name === 'hud' && state === 'shown' && out.hud.layer && (!was || was.state !== 'shown') && (!out.hud.madeShown || mono() - startMono < EARLY_MS)) out.hud.remake = 'shown';
        }));
        // each layer's state (shown, waiting, suspended, stalled, hidden, error), for the watchdog in the frame tick
        cr.on('layer', safe('layer', (ref, state, reason) => {
            const was = layerState[ref];
            if (!was || was.state !== state) { layerState[ref] = { state, since: Date.now() }; log.info('cluster: layer ' + ref + ' ' + state + (reason ? ' (' + reason + ')' : '')); }
        }));
        cr.on('refused', safe('refused', (op, ref, reason) => log.warn('cluster: refused ' + op + ' ' + ref + ': ' + reason)));
        cr.on('error', safe('error', (e) => log.warn('cluster: ' + (e && e.message || e))));
        cr.connect();
    }
    function disconnect() {
        if (!cr) return;
        themeDrop();
        try { cr.removeAllListeners(); cr.close(); } catch (e) { /* closing */ }
        cr = null; connected = false; out.widget.layer = 0; out.hud.layer = 0; out.guide.layer = 0; out.guide.first = true; out.glow.layer = 0; out.flash.layer = 0; out.popup.layer = 0;
        claim.hold(false);
        log.info('cluster: off');
    }

    /*
     * A popup on the cluster (the welcome, a pull report, a warning, the Christmas egg) sits over the widget's place:
     * the widget and its glow are hidden meanwhile (opacity 0, kept, so they come back at once), not drawn through it.
     */
    // (also before the welcome, when it is on: the widget comes in under it, not a moment before it)
    const covered = () => !!(out.popup.layer || out.xPop.layer || (!welcomed && settings.get('popupStart') !== false));
    function cover() {
        const o = out.widget, c = covered();
        if (o.layer && cr && o.hid !== c) { try { cr.set(o.layer, { opacity: c ? 0 : 1 }); } catch (e) { /* gone */ } o.hid = c; }
        if (c) [out.glow, out.flash].forEach((g) => { if (g && g.layer && g.op !== 0) { try { cr.set(g.layer, { opacity: 0 }); } catch (e) { /* gone */ } g.op = 0; } });
    }
    function drop(o) { if (o.layer && cr) { try { cr.drop(o.layer); } catch (e) { /* gone */ } } o.layer = 0; o.first = true; o.key = ''; o.op = -1; o.sent = false; }
    /** A layer drawn once (glow, flash) whose opacity follows op (0..1); dropped when not wanted. */
    /*
     * The glow and the flash: made only once first needed, and not in the widget's first seconds, at a fraction of the
     * widget's size (the cluster scales them up): uploading three full-size pictures at once is more than the
     * cluster link takes (the wide widget's three made it go black). k: the fraction.
     */
    function overlay(o, z, draw, op, k) {
        if (!o.layer) {
            if (!(op > 0) || Date.now() - widgetAt < 3000) return;
            const G0 = geoNow, iw = Math.round(G0.w * k), ih = Math.round(G0.h * k), cv = new Canvas(iw, ih); draw(cv, k);
            o.layer = cr.image({ target: targetNow, klass: 'overlay', z, x: G0.x, y: G0.y, w: G0.w, h: G0.h, iw, ih, fps: 1, opacity: 0, sampling: 'bilinear' });
            o.sent = cr.pixels(o.layer, null, asBuffer(cv.d)); o.op = 0;
        }
        const v = covered() ? 0 : Math.round(clamp(op, 0, 1) * 20) / 20;      // (hidden under a popup)
        if (v !== o.op) { cr.set(o.layer, { opacity: v }); o.op = v; }
    }

    function push(o, target, draw, key, bands, place, klass, z) {
        if (!o.layer) {
            if (o === out.widget) widgetAt = Date.now();
            const sz = place || { x: 0, y: 0, w: o.cur.w, h: o.cur.h };
            o.layer = cr.image({ target, klass: klass || 'overlay', z: z || 0, x: sz.x, y: sz.y, w: sz.w, h: sz.h, iw: o.cur.w, ih: o.cur.h, fps: 10, sampling: 'bilinear', opacity: o === out.widget && covered() ? 0 : 1 });
            o.madeAt = mono(); o.madeShown = !!(targetState[target] && targetState[target].state === 'shown');
            if (o === out.widget) o.hid = covered();
            o.first = true; o.key = '';
        }
        if (!o.first && key === o.key) return;
        o.key = key;
        draw(o.cur);
        if (o.first) { if (cr.pixels(o.layer, null, asBuffer(o.cur.d))) o.first = false; }
        else {
            const rs = changedBoxes(o.cur.d, o.prev.d, o.cur.w, o.cur.h, bands);
            if (rs.length) cr.pixels(o.layer, rs, packRects(o.cur.d, o.cur.w, rs));
        }
        const t = o.prev; o.prev = o.cur; o.cur = t;
    }

    /* ---- the QM cluster theme on iDrive 7 (qm_theme7.js): the panel's layers, made once, then only what changed */
    const TH_PARTS = ['bg', 'faceL', 'faceR', 'speed', 'gear', 'centre', 'bottom', 'face', 'brand', 'leds', 'revs', 'boost', 'lambda', 'left', 'right', 'thr', 'scale', 'call', 'bdet', 't0', 't1', 't2', 't3'];
    const TH_FX = ['nL', 'nR', 'arc', 'arcB', 'arcT', 'ladR', 'ladB', 'ladT', 'bar0', 'bar1', 'bar2', 'bar3'];     // the effect layers (needles, arcs, ladders)
    const th = { on: false, faceKey: '', style: '' };
    TH_FX.forEach((k) => { th[k] = null; });
    TH_PARTS.forEach((k) => { th[k] = { layer: 0, cur: null, prev: null, first: true, key: '' }; });
    function themeDrop() {
        if (!th.on) return;
        TH_PARTS.forEach((k) => { if (cr) drop(th[k]); else th[k].layer = 0; th[k].cur = null; th[k].prev = null; });
        TH_FX.forEach((k) => { if (th[k] && cr) { try { cr.drop(th[k].ref); } catch (e) { /* gone */ } } th[k] = null; });
        th.on = false; th.faceKey = ''; th.style = '';
        log.info('cluster: QM cluster theme off');
    }
    const canv = (o, w, h) => { if (!o.cur) { o.cur = new Canvas(w, h); o.prev = new Canvas(w, h); } };
    /** a needle: an effect layer the renderer turns; to a new angle over 110 ms (one small message) */
    function needleTo(k, c, a, now) {
        const N = TH.LAYOUT.needle;
        let n = th[k];
        if (!n) {
            const ref = cr.effect({ target: 'panel', klass: 'content', z: 3, x: Math.round(c[0] - N.w / 2), y: Math.round(c[1] - N.len), w: N.w, h: N.len, px: N.w / 2, py: N.len, rotate: a, fs: TH.NEEDLE_FS, blend: 'premultiplied' });
            cr.uniform(ref, 'u_color', [1.0, 0.17, 0.24, 1]);     // the needles in M red
            n = th[k] = { ref, from: a, to: a, since: now, ms: 1, anim: 0 };
            return;
        }
        if (Math.abs(a - n.to) < 0.25) return;
        const at = n.from + (n.to - n.from) * Math.min(1, (now - n.since) / n.ms);
        n.anim = cr.animate(n.ref, { property: 'rotate', anim: n.anim, keys: '0:' + at.toFixed(1) + ' 110:' + a.toFixed(1) });
        n.from = at; n.to = a; n.since = now; n.ms = 110;
    }
    /** the modern cluster (the default): the rev ring, the side arcs and their readouts, temperature tiles */
    function arcLayer(k, box, fs, val, red, fl, now) {
        if (!th[k]) {
            const ref = cr.effect({ target: 'panel', klass: 'content', z: 2, x: box.x, y: box.y, w: box.w, h: box.h, fs, blend: 'premultiplied' });
            cr.uniform(ref, 'u_val', [val]); cr.uniform(ref, 'u_red', [red]); cr.uniform(ref, 'u_flash', [fl]);
            th[k] = { ref, from: val, to: val, since: now, ms: 1, anim: 0, red, fl };
            return;
        }
        const A = th[k];
        if (Math.abs(val - A.to) > 0.002) {
            const at = A.from + (A.to - A.from) * Math.min(1, (now - A.since) / A.ms);
            A.anim = cr.animate(A.ref, { property: 'uniform', name: 'u_val', anim: A.anim, keys: '0:' + at.toFixed(4) + ' 100:' + val.toFixed(4) });
            A.from = at; A.to = val; A.since = now; A.ms = 100;
        }
        if (A.red !== red) { A.red = red; cr.uniform(A.ref, 'u_red', [red]); }
        if (A.fl !== fl) { A.fl = fl; cr.uniform(A.ref, 'u_flash', [fl]); }
    }
    function themeModern(s, now) {
        const M = TH.MODERN, o = { mph: s.vUnit === 'mph', red: s.red || 7000 }, fk = JSON.stringify(o);
        if (fk !== th.faceKey) { drop(th.face); th.face.cur = null; th.faceKey = fk; }
        const flash = Math.floor(now / 120) % 2 === 0, shift = isNum(s.rpm) && s.rpm >= o.red, sc = TH.scale('rpm', o);
        const one = (k, G, draw, key, bands, z) => { canv(th[k], G.w, G.h); push(th[k], 'panel', draw, key, bands || [[0, G.h]], G, 'content', z == null ? 3 : z); };
        canv(th.bg, 960, 360);
        push(th.bg, 'panel', TH.drawModernBg, 'mbg3', [[0, 360]], { x: 0, y: 0, w: TH.LAYOUT.W, h: TH.LAYOUT.H }, 'content', 0);
        one('face', M.face, (cv) => TH.drawModernFace(cv, o), fk, null, 1);
        one('brand', M.brand, TH.drawBrand, 'brand', null, 1);
        // the arcs: effect layers, their lit length a uniform moved over 100 ms (a few bytes a change)
        const max = s.boostMax || 37;
        arcLayer('arc', M.revBox, TH.REV_FS, isNum(s.rpm) ? clamp(s.rpm / 1000 / sc.max, 0, 1) : 0, sc.red / sc.max, shift && flash ? 1 : 0, now);
        arcLayer('arcB', M.boostBox, TH.BOOST_FS, isNum(s.boost) ? clamp(s.boost / max, 0, 1) : 0, 1, 0, now);
        arcLayer('arcT', M.thrBox, TH.THR_FS, isNum(s.throttle) ? clamp(s.throttle / 100, 0, 1) : 0, 1, 0, now);
        const lit = isNum(s.rpm) && s.rpm >= o.red * 0.62 ? Math.min(15, Math.ceil((s.rpm - o.red * 0.62) / (o.red * 0.38) * 15)) : 0;
        one('leds', M.leds, (cv) => TH.drawLeds(cv, s, flash), [lit, shift ? flash : ''].join('|'));
        one('gear', M.gear, (cv) => TH.drawMGear(cv, s, flash), [s.gear, shift ? flash : ''].join('|'));
        one('revs', M.revs, (cv) => TH.drawMRevs(cv, s), isNum(s.rpm) ? String(Math.round(s.rpm / 50)) : '');
        one('speed', M.speed, (cv) => TH.drawMSpeed(cv, s), [isNum(s.speed) ? Math.round(s.speed) : '', s.vUnit].join('|'));
        one('boost', M.boost, (cv) => TH.drawMBoost(cv, s), [fmt(s.boost, 1), fmt(s.peak, 1), s.demo, s.pUnit].join('|'), [[0, 200], [200, M.boost.h]]);
        one('lambda', M.lambda, (cv) => TH.drawMLambda(cv, s), [fmt(s.lambda, 2), isNum(s.throttle) ? Math.round(s.throttle) : '', s.ghost && isNum(s.ghost.delta) ? Math.round(s.ghost.delta * 50) : ''].join('|'), [[0, 200], [200, M.lambda.h]]);
        one('left', M.left, (cv) => TH.drawSide(cv, s, 'left'), [fmt(s.oil, 0), fmt(s.coolant, 0), s.tUnit].join('|'), [[0, 220], [220, M.left.h]]);
        one('right', M.right, (cv) => TH.drawSide(cv, s, 'right'), [fmt(s.gearbox, 0), fmt(s.iat, 0), s.tUnit].join('|'), [[0, 220], [220, M.right.h]]);
        watch(th.face, 'panel', now, true);
        if (!th.face.layer) themeDrop();
    }
    /** the race dash (the default): the tacho with its needle, the data rows either side */
    function themeRace(s, now) {
        const R = TH.RACE, o = { mph: s.vUnit === 'mph', red: s.red || 7000 }, fk = JSON.stringify(o);
        if (fk !== th.faceKey) { drop(th.face); th.face.cur = null; th.faceKey = fk; }
        const flash = Math.floor(now / 120) % 2 === 0, shift = isNum(s.rpm) && s.rpm >= o.red;
        const one = (k, G, draw, key, bands, z) => { canv(th[k], G.w, G.h); push(th[k], 'panel', draw, key, bands || [[0, G.h]], G, 'content', z == null ? 3 : z); };
        canv(th.bg, 960, 360);
        push(th.bg, 'panel', TH.drawRaceBg, 'rbg', [[0, 360]], { x: 0, y: 0, w: TH.LAYOUT.W, h: TH.LAYOUT.H }, 'content', 0);
        one('face', R.face, (cv) => TH.drawRaceFace(cv, o), fk, null, 1);
        const rowBands = [0, 1, 2, 3, 4].map((i) => [R.rows[i] - 50 - R.left.y, R.rows[i] + 50 - R.left.y]);
        one('left', R.left, (cv) => TH.drawRaceSide(cv, s, 'left'), [isNum(s.ambient) ? Math.round(s.ambient) : '', fmt(s.iat, 0), fmt(s.boost, 1), isNum(s.torque) ? Math.round(s.torque) : '', fmt(s.lambda, 2), s.tUnit, s.pUnit].join('|'), rowBands, 2);
        one('right', R.right, (cv) => TH.drawRaceSide(cv, s, 'right'), [isNum(s.throttle) ? Math.round(s.throttle) : '', fmt(s.coolant, 0), fmt(s.oil, 0), fmt(s.gearbox, 0), fmt(s.peak, 1), s.tUnit, s.pUnit].join('|'), rowBands, 2);
        one('centre', R.centre, (cv) => TH.drawRaceCentre(cv, s, flash), [isNum(s.rpm) ? Math.round(s.rpm / 50) : '', isNum(s.speed) ? Math.round(s.speed) : '', s.gear, s.vUnit, s.demo, shift ? flash : ''].join('|'), [[0, 70], [70, 200], [200, R.centre.h]], 3);
        // the needle: an effect layer the renderer turns, over everything
        const a = TH.raceAngle(s.rpm, o), N = R.needle, c = R.c;
        if (!th.nL) {
            const ref = cr.effect({ target: 'panel', klass: 'content', z: 5, x: Math.round(c.cx - N.w / 2), y: Math.round(c.cy - N.len), w: N.w, h: N.len, px: N.w / 2, py: N.len, rotate: a, fs: TH.RACE_NEEDLE_FS, blend: 'premultiplied' });
            th.nL = { ref, from: a, to: a, since: now, ms: 1, anim: 0 };
        } else if (Math.abs(a - th.nL.to) >= 0.25) {
            const n = th.nL, at = n.from + (n.to - n.from) * Math.min(1, (now - n.since) / n.ms);
            n.anim = cr.animate(n.ref, { property: 'rotate', anim: n.anim, keys: '0:' + at.toFixed(1) + ' 110:' + a.toFixed(1) });
            n.from = at; n.to = a; n.since = now; n.ms = 110;
        }
        watch(th.face, 'panel', now, true);
        if (!th.face.layer) themeDrop();
    }
    function themeFrame(s, now) {
        const v = settings.get('clusterTheme7'), style = v === 'dials' ? 'dials' : v === 'ring' ? 'modern' : v === 'qm' ? 'race' : 'mdash';
        if (th.on && th.style !== style) themeDrop();
        if (!th.on) { th.on = true; th.style = style; log.info('cluster: QM cluster theme (' + style + ') on the panel'); }
        if (style === 'mdash') return themeMd(s, now);
        if (style === 'race') return themeRace(s, now);
        if (style === 'modern') return themeModern(s, now);
        return themeDials(s, now);
    }
    function themeDials(s, now) {
        const L = TH.LAYOUT, o = { mph: s.vUnit === 'mph', red: s.red || 7000 }, fk = JSON.stringify(o);
        if (fk !== th.faceKey) { drop(th.faceL); drop(th.faceR); th.faceL.cur = th.faceR.cur = null; th.faceKey = fk; }
        const flash = Math.floor(now / 120) % 2 === 0, shift = isNum(s.rpm) && s.rpm >= o.red;
        canv(th.bg, 960, 360);
        push(th.bg, 'panel', TH.drawBg, 'bg', [[0, 360]], { x: 0, y: 0, w: L.W, h: L.H }, 'content', 0);
        canv(th.faceL, 600, 600);
        push(th.faceL, 'panel', (cv) => TH.drawFace(cv, 'speed', o), fk, [[0, 600]], L.faceL, 'content', 1);
        canv(th.faceR, 600, 600);
        push(th.faceR, 'panel', (cv) => TH.drawFace(cv, 'rpm', o), fk, [[0, 600]], L.faceR, 'content', 1);
        needleTo('nL', L.cL, TH.angle('speed', s.speed, o), now);
        needleTo('nR', L.cR, TH.angle('rpm', s.rpm, o), now);
        const hb = L.speedBox.w;
        canv(th.speed, hb, hb);
        push(th.speed, 'panel', (cv) => TH.drawSpeed(cv, s), [isNum(s.speed) ? Math.round(s.speed) : '', s.vUnit].join('|'), [[0, hb]], L.speedBox, 'content', 4);
        canv(th.gear, hb, hb);
        push(th.gear, 'panel', (cv) => TH.drawGear(cv, s, flash), [s.gear, isNum(s.rpm) ? Math.round(s.rpm / 50) : '', shift ? flash : ''].join('|'), [[0, hb / 2], [hb / 2, hb]], L.gearBox, 'content', 4);
        canv(th.centre, L.centre.w, L.centre.h);
        const lit = isNum(s.rpm) && s.rpm >= o.red * 0.6 ? Math.min(12, Math.ceil((s.rpm - o.red * 0.6) / (o.red * 0.4) * 12)) : 0;
        const ck = [lit, shift ? flash : '', fmt(s.boost, 1), fmt(s.peak, 1), fmt(s.lambda, 2), isNum(s.throttle) ? Math.round(s.throttle) : '', s.ghost && isNum(s.ghost.delta) ? Math.round(s.ghost.delta * 50) : '', s.demo, s.pUnit].join('|');
        push(th.centre, 'panel', (cv) => TH.drawCentre(cv, s, flash), ck, [[0, 176], [176, 214], [214, 380], [380, 500], [500, L.centre.h]], L.centre, 'content', 2);
        canv(th.bottom, L.bottom.w, L.bottom.h);
        push(th.bottom, 'panel', (cv) => TH.drawBottom(cv, s), [fmt(s.oil, 0), fmt(s.coolant, 0), fmt(s.gearbox, 0), fmt(s.iat, 0), s.tUnit].join('|'), [[0, L.bottom.h]], L.bottom, 'content', 2);
        // the watchdog on the middle column: a lost panel layer makes the whole theme again
        watch(th.centre, 'panel', now, true);
        if (!th.centre.layer) themeDrop();
    }

    /** the QM M dash (the default design; qm_theme7.js MDASH): glass panels, three ladders and four level bars lit by
     *  the renderer, the readouts as small layers with steady digits */
    const mdFs = {};
    const fsOf = (key, B, n, kind) => mdFs[key] || (mdFs[key] = TH.MDASH.ladderFS(B, n, kind));
    function themeMd(s, now) {
        const Q = TH.MDASH, o = { mph: s.vUnit === 'mph', red: s.red || 7000 }, fk = JSON.stringify(o);
        if (fk !== th.faceKey) {      // a new red line: the scale and the rev ladder made again
            drop(th.scale); th.scale.cur = null;
            if (th.ladR && cr) { try { cr.drop(th.ladR.ref); } catch (e) { /* gone */ } }
            th.ladR = null; th.faceKey = fk;
        }
        const flash = Math.floor(now / 120) % 2 === 0, shift = isNum(s.rpm) && s.rpm >= o.red, sc = TH.scale('rpm', o);
        const one = (k, G, draw, key, bands) => { canv(th[k], G.w, G.h); push(th[k], 'panel', draw, key, bands || [[0, G.h]], G, 'content', 3); };
        canv(th.bg, 960, 360);
        push(th.bg, 'panel', TH.drawMdBg, 'mdbg', [[0, 360]], { x: 0, y: 0, w: TH.LAYOUT.W, h: TH.LAYOUT.H }, 'content', 0);
        // the ladders and bars: effect layers, their lit length a uniform moved over 100 ms
        const n = Math.round(sc.max * 4);
        arcLayer('ladR', Q.revLad, fsOf('rev' + n, Q.revLad, n, 'rev'), isNum(s.rpm) ? clamp(s.rpm / 1000 / sc.max, 0, 1) : 0, sc.red / sc.max, shift && flash ? 1 : 0, now);
        const max = s.boostMax || 37;
        arcLayer('ladB', Q.boostLad, fsOf('boost', Q.boostLad, 24, 'boost'), isNum(s.boost) ? clamp(s.boost / max, 0, 1) : 0, 0.865, 0, now);
        arcLayer('ladT', Q.thrLad, fsOf('thr', Q.thrLad, 20, 'thr'), isNum(s.throttle) ? clamp(s.throttle / 100, 0, 1) : 0, 2, 0, now);
        // the readouts
        // (the two big numbers change at most every 400 ms: each change is a big box of pixels over the cluster's link,
        // and the ladders show the movement smoothly meanwhile)
        const spd = hold('c7.spd', isNum(s.speed) ? String(Math.round(s.speed)) : '--', 400);
        one('speed', Q.speed, (cv) => TH.mdSpeed(cv, s, spd), [spd, s.vUnit, s.demo].join('|'), [[0, 50], [50, 224], [224, Q.speed.h]]);
        const thr = hold('c7.thr', isNum(s.throttle) ? String(Math.round(clamp(s.throttle, 0, 100))) : '--');
        one('thr', Q.thr, (cv) => TH.mdThr(cv, thr), thr);
        one('scale', Q.scale, (cv) => TH.mdScale(cv, o), fk);
        one('gear', Q.gear, (cv) => TH.mdGear(cv, s, flash), [s.gear, shift ? flash : ''].join('|'));
        const rpm = hold('c7.rpm', isNum(s.rpm) ? String(Math.round(s.rpm / 50) * 50) : '--');
        one('revs', Q.revs, (cv) => TH.mdRevs(cv, rpm, shift && flash), [rpm, shift && flash].join('|'), [[0, 50], [50, Q.revs.h]]);
        const call = s.shiftCall || null;
        one('call', Q.call, (cv) => TH.mdCall(cv, call), call ? call.word + '|' + call.tone : '');
        one('brand', Q.brand, TH.mdBrand, 'brand');
        const bv = hold('c7.boost', isNum(s.boost) ? s.boost.toFixed(1) : '--', 400), pk = fmt(s.peak, 1), hot = isNum(s.boost) && s.boost > max * 0.89;
        one('boost', Q.boost, (cv) => TH.mdBoost(cv, s, bv, pk), [bv, pk, s.pUnit, hot].join('|'), [[0, 50], [50, Q.boost.h]]);
        const lam = hold('c7.lam', fmt(s.lambda, 2)), ls = isNum(s.lambda) ? (s.lambda < 0.95 ? 'r' : s.lambda > 1.05 ? 'l' : 'o') + (s.lambda < 0.75 || s.lambda > 1.15 ? '!' : '') : '';
        one('bdet', Q.bdet, (cv) => TH.mdBdet(cv, s, lam), lam + '|' + ls);
        TH.mdTiles(s).forEach((it, i) => {
            const v = it[1], st = TH.mdTileState(v, it[2], it[4]);
            const txt = hold('c7.t' + i, isNum(v) ? String(Math.round(s.T ? s.T(v) : v)) : '--');
            one('t' + i, Q.tile[i], (cv) => TH.mdTile(cv, s, i, txt), [txt, st, s.tUnit].join('|'), [[0, 44], [44, Q.tile[i].h]]);
            arcLayer('bar' + i, Q.bars[i], fsOf('bar' + i, Q.bars[i], 0, 'bar'), isNum(v) ? clamp(v / it[3], 0, 1) : 0, st === 'HOT' ? 1 : st === 'COLD' ? 2 : 0, 0, now);
        });
        // the watchdog on the gear: a lost panel layer makes the whole design again
        watch(th.gear, 'panel', now, true);
        if (!th.gear.layer) themeDrop();
    }

    /** Show popup p for ms (the cluster shows the target by itself); drop it when its time is up. */
    function showPopup(p, ms) {
        const o = out.popup;
        if (o.layer) drop(o);
        const cv = new Canvas(WIDGET.w, WIDGET.h), G = popG();
        drawPopup(cv, p);
        o.layer = cr.image({ target: popT(), klass: 'alert', z: id7 ? 20 : 0, x: G.x, y: G.y, w: G.w, h: G.h, iw: WIDGET.w, ih: WIDGET.h, fps: 1 });
        cr.pixels(o.layer, null, asBuffer(cv.d));
        o.until = Date.now() + ms; o.kind = p.kind + (p.title ? ':' + p.title : '');
        log.info('cluster: popup ' + o.kind);
    }
    function popups(w, s, now) {
        const o = out.popup;
        if (o.layer && now > o.until) drop(o);
        // the welcome: each time the app starts, a moment after the cluster connects: the badge on the cluster and
        // the plain wordmark big on the HUD, 4 s, together
        if (!welcomed && connectedAt && now - connectedAt > 1500 && !o.layer) {
            welcomed = true;
            splashUntil = now + 4000;
            if (w.start) { showPopup({ kind: 'start' }, 4000); return; }
        }
        if (!welcomed) return;                                 // the welcome first
        if (s.demo || o.layer) return;                        // never from demo data; one at a time
        if (s.report && s.report.id !== lastReport) {
            lastReport = s.report.id;
            if (settings.get('pullPopup') !== false) { showPopup({ kind: 'pull', r: s.report }, 7000); return; }
        }
        if (!w.popups) return;
        const due = (k) => !lastPop[k] || now - lastPop[k] > PAUSE[k];
        const fire = (k, p) => { lastPop[k] = now; showPopup(Object.assign({ kind: 'warn' }, p), 3500); };
        const onW = { overboost: settings.get('popupBoost') !== false, oil: settings.get('popupHot') !== false, coolant: settings.get('popupHot') !== false, warmup: settings.get('popupWarmup') !== false };
        const max = s.boostMax || 37;
        if (isNum(s.boost) && s.boost >= max * 0.97 && onW.overboost && due('overboost')) return fire('overboost', { title: 'OVERBOOST', value: s.boost.toFixed(1), unit: (s.pUnit || 'psi').toUpperCase(), note: 'LIMIT ' + max.toFixed(0) + ' ' + (s.pUnit || 'psi').toUpperCase(), colour: RED });
        if (isNum(s.oil) && s.oil >= 125 && onW.oil && due('oil')) return fire('oil', { title: 'OIL HOT', value: fmt(s.T(s.oil), 0), unit: s.tUnit, note: 'EASE OFF AND LET IT COOL', colour: RED });
        if (isNum(s.coolant) && s.coolant >= 113 && onW.coolant && due('coolant')) return fire('coolant', { title: 'COOLANT HOT', value: fmt(s.T(s.coolant), 0), unit: s.tUnit, note: 'EASE OFF AND LET IT COOL', colour: RED });
        if (isNum(s.oil) && s.oil < 60 && isNum(s.rpm) && s.rpm > 4500 && onW.warmup && due('warmup')) return fire('warmup', { title: 'WARM UP', value: fmt(s.T(s.oil), 0), unit: s.tUnit, note: 'OIL COLD · KEEP UNDER 4500 RPM', colour: '#5aa9ff' });
    }

    /*
     * The Christmas easter egg (qm_xmas.js): the sleigh across the cluster, then over the HUD, 20 frames a second while
     * it runs (its own timer: the frame tick is 10 a second); each its own layer on top, dropped when its part is over.
     * Only the sleigh's band changes from frame to frame, so little is sent.
     */
    function eggFrame(now) {
        if (!xmasAt || !connected || !cr) return;
        const e = now - xmasAt, T = XMAS.TIMES, fr = Math.floor(e / 50);
        if (e < T.cluster[0]) XMAS.prepCluster(Canvas, WIDGET.w, WIDGET.h, 6);      // the cluster's picture, a slice a frame
        if (e >= T.hud[0] && e < T.hud[1]) {
            const o = out.xHud, hg = hudGeo();
            if (!o.cur) { o.cur = new Canvas(hg.cw, hg.ch); o.prev = new Canvas(hg.cw, hg.ch); }
            push(o, 'hud', (cv) => XMAS.drawHud(cv, e), 'x' + fr, [[0, 60], [60, hg.ch]], hg.place, 'overlay', 5);
        } else if (out.xHud.layer) { drop(out.xHud); out.xHud.cur = null; }
        if (e >= T.cluster[0] && e < T.cluster[1]) {
            const o = out.xPop;
            if (!o.cur) { o.cur = new Canvas(WIDGET.w, WIDGET.h); o.prev = new Canvas(WIDGET.w, WIDGET.h); }
            push(o, popT(), (cv) => XMAS.drawCluster(cv, e), 'x' + fr, [[0, 120], [120, 360], [360, WIDGET.h]], popG(), 'alert', id7 ? 25 : 5);
        } else if (out.xPop.layer) { drop(out.xPop); out.xPop.cur = null; }
        cover();
        if (e > XMAS.MS) { xmasAt = 0; XMAS.release(); if (eggTimer) { clearInterval(eggTimer); eggTimer = null; } }
    }
    let eggTimer = null;
    const tick = safe('frame', () => {
        const w = want();
        if (!w.widget && w.hud === 'off' && w.guide === 'off' && !w.popups && !w.start && !xmasAt && !(w.theme && !known8)) { disconnect(); return; }
        connect();
        if (!connected) return;
        themeOn = id7 && w.theme && !!sizes.panel;
        const s = src.data(w.widget || w.hud !== 'off' || w.guide !== 'off'), now = Date.now();
        popups(w, s, now);
        cover();

        // boost effects
        const fxOn = settings.get('boostFx') !== false;
        if (isNum(s.boost)) {
            if (s.boost > (s.boostMax || 37) * 0.45) { fxs.peak = s.boost; fxs.peakAt = now; }
            if (fxOn && fxs.peak && now - fxs.peakAt < 600 && s.boost < fxs.peak * 0.4) { fxs.psstUntil = now + 900; fxs.peak = 0; }
        }
        const max = s.boostMax || 37;
        const rush = fxOn && isNum(s.boost) ? clamp((s.boost - 16 / 37 * max) / (10 / 37 * max), 0, 1) : 0;
        const peakNow = fxOn && isNum(s.boost) && s.boost > max * 0.89;
        const psst = fxOn && now < fxs.psstUntil;
        const fx = { rush, psst, t: now };

        // cluster widget: the picture, its glow (opacity by boost) and the blow-off flash, the shake as an offset
        if (themeOn) themeFrame(s, now);
        else if (th.on) themeDrop();
        if (w.widget && !themeOn) {
            const o = out.widget;
            // the size changed (setting clusterSize): the widget's layers made again at the new size
            lastS = s;
            const G1 = geo();
            const T1 = wTarget();
            // the same size somewhere else (the big widget following the cluster's layout): only moved, nothing redrawn
            if (G1 !== geoNow && T1 === targetNow && geoNow && G1.w === geoNow.w && G1.h === geoNow.h && o.layer) {
                geoNow = G1; out.shake = ''; cr.set(o.layer, { x: G1.x, y: G1.y });
                [out.glow, out.flash].forEach((g) => { if (g.layer) cr.set(g.layer, { x: G1.x, y: G1.y }); });
            }
            if (G1 !== geoNow || T1 !== targetNow) { geoNow = G1; targetNow = T1; drop(o); drop(out.glow); drop(out.flash); o.cur = null; out.shake = ''; }
            if (!o.cur) { o.cur = new Canvas(geoNow.w, geoNow.h); o.prev = new Canvas(geoNow.w, geoNow.h); }
            if (isNum(s.boost) && (!trace.length || now - trace[trace.length - 1][0] >= 100)) trace.push([now, s.boost]);
            while (trace.length && now - trace[0][0] > 13000) trace.shift();
            s.trace = trace;
            s.design = settings.get('clusterDesign') || 'classic';
            const key = [s.design, s.design === 'race' ? s.gear : '', s.ghost ? [isNum(s.ghost.delta) ? Math.round(s.ghost.delta * 50) : 'g', fmt(s.ghost.boost, 1)].join(',') : '', fmt(s.boost, 1), isNum(s.rpm) ? Math.round(s.rpm / 50) : '', fmt(s.peak, 1), isNum(s.throttle) ? Math.round(s.throttle / 4) : '', fmt(s.lambda, 2), !!s.brake, isNum(s.rpm) && s.rpm >= (s.red || 7000) ? Math.floor(now / 120) % 2 : '', fmt(s.oil, 0), fmt(s.coolant, 0), fmt(s.gearbox, 0), rush > 0 ? Math.floor(now / FRAME_MS) : 0, Math.round(rush * 10), psst, s.demo, s.pUnit, s.tUnit].join('|');
            const wide = geoNow.w >= WIDE.w, big = false;
            const hh = geoNow.h, rows = [];
            for (let y = 0; y < hh; y += 48) rows.push([y, Math.min(hh, y + 48)]);      // (the other looks: even bands)
            const bands = s.design !== 'classic' || big ? rows : wide ? [[0, 112], [112, 134], [134, 310], [310, 326], [326, 420], [420, WIDE.h]] : [[0, 112], [112, 134], [134, 300], [300, 326], [326, 440], [440, WIDGET.h]];
            push(o, targetNow, (cv) => drawWidget(cv, s, fx), wide || big ? key + '|' + (traceMoves() ? Math.floor(now / 1000) : '') + '|' + fmt(s.iat, 0) + (big ? '|' + [s.gear, isNum(s.speed) ? Math.round(s.speed) : '', isNum(s.torque) ? Math.round(s.torque / 5) : '', fmt(s.ambient, 0)].join(',') : '') : key, bands, geoNow);
            const hot = isNum(s.boost) ? clamp((s.boost - max * 0.45) / (max * 0.45), 0, 1) : 0;
            overlay(out.glow, 1, drawGlow, fxOn ? (peakNow ? 0.75 + 0.25 * Math.sin(now / 50) : hot * 0.6) : 0, 0.5);
            overlay(out.flash, 2, drawFlash, now - (fxs.psstUntil - 900) < 200 && psst ? 0.16 : 0, 0.125);
            const sh = peakNow ? [Math.round(Math.sin(now / 11) * 2), Math.round(Math.cos(now / 13) * 1)] : [0, 0];
            const shk = sh.join();
            if (o.layer && shk !== out.shake) { cr.set(o.layer, { x: geoNow.x + sh[0], y: geoNow.y + sh[1] }); out.shake = shk; }
            watch(o, targetNow, now);
        } else { drop(out.widget); drop(out.glow); drop(out.flash); out.shake = ''; }

        // HUD
        if (w.hud !== 'off') {
            const o = out.hud, hg = hudGeo(), sz = { w: hg.cw, h: hg.ch };
            // made fresh: when shown after being made while parked (above), and 20 s and 60 s after the car's start
            // (the cluster and the HUD settle after QM is up; a fresh layer and whole picture are cheap, 0.3 MB)
            // (timed on the forward-only clock: the wall clock set while the car starts made them all go at once, or never)
            const m = mono();
            if (o.layer && startMono) SETTLE_MS.forEach((t, i) => { if (!(o.settled > i) && m - startMono > t) { o.settled = i + 1; if (o.madeAt < startMono + t) o.remake = o.remake || 'settle ' + t / 1000 + ' s'; } });
            if (o.remake && o.layer && m - (o.remadeAt || 0) > 8000) { log.info('cluster: hud layer made fresh (' + o.remake + ', ' + Math.round((m - startMono) / 1000) + ' s after the start)'); o.remadeAt = m; drop(o); }
            o.remake = '';
            const hk = JSON.stringify(hg.place);
            if (!o.cur || o.cur.w !== sz.w || o.cur.h !== sz.h || o.mode !== w.hud || o.hk !== hk) { drop(o); o.cur = new Canvas(sz.w, sz.h); o.prev = new Canvas(sz.w, sz.h); o.mode = w.hud; o.hk = hk; }
            const grow = settings.get('hudGrow') !== false && isNum(s.boost) ? clamp(s.boost / (s.boostMax || 37), 0, 1) : 0;
            const opts = { logoSize: Math.round((15 + 7 * grow) * 2) / 2, splash: now < splashUntil, shift: settings.get('hudShift') !== false, boost: settings.get('hudBoost') !== false, temps: settings.get('hudTemps') !== false, logo: settings.get('hudLogo') !== false };
            const flash = Math.floor(now / 100) % 2 === 0;
            if (w.hud === 'test') push(o, 'hud', drawHudTest, 'test', [[0, sz.h]], hg.place);
            else {
                const key = [s.ghost && isNum(s.ghost.delta) ? Math.round(s.ghost.delta * 50) : '', opts.logoSize, opts.splash, s.gear, isNum(s.speed) ? Math.round(s.speed) : '', isNum(s.rpm) ? Math.round(s.rpm / 10) : '', fmt(s.boost, 1), fmt(s.oil, 0), fmt(s.coolant, 0), fmt(s.gearbox, 0), isNum(s.rpm) && s.rpm >= s.red ? flash : '', JSON.stringify(opts)].join('|');
                push(o, 'hud', (cv) => drawHud(cv, s, opts, flash), key, [[0, 30], [30, sz.h - 30], [sz.h - 30, sz.h]], hg.place);
            }
            claim.hold(true);
            watch(o, 'hud', now);
        } else { drop(out.hud); claim.hold(false); }

        // the QM guide strip (setting clusterGuide: off / shift / full): the cluster's guiding panel, top centre
        // (iDrive 7 has no guide target: the strip goes at the top of the map area, and only while the widget is off)
        if (w.guide !== 'off' && !(id7 && w.widget) && !themeOn) {
            const o = out.guide, sz = id7 ? GUIDE_DEFAULT : (sizes.guide || GUIDE_DEFAULT), gT = id7 ? 'map' : 'guide';
            if (!o.cur || o.cur.w !== sz.w || o.cur.h !== sz.h || o.mode !== w.guide) { drop(o); o.cur = new Canvas(sz.w, sz.h); o.prev = new Canvas(sz.w, sz.h); o.mode = w.guide; }
            const red = s.red || 7000, flash = Math.floor(now / 100) % 2 === 0;
            const lit = isNum(s.rpm) && s.rpm >= red * 0.65 ? Math.min(8, Math.ceil((s.rpm - red * 0.65) / (red * 0.35) * 8)) : 0;
            const key = w.guide === 'full'
                ? [lit, isNum(s.rpm) && s.rpm >= red ? flash : '', fmt(s.boost, 1), fmt(s.peak, 1), fmt(s.oil, 0), fmt(s.iat, 0), s.pUnit, s.tUnit].join('|')
                : [lit, isNum(s.rpm) && s.rpm >= red ? flash : ''].join('|');
            push(o, gT, (cv) => drawGuide(cv, s, { mode: w.guide }, flash), key, [[0, 70], [70, 160], [160, sz.h]], id7 ? GUIDE7 : null);
            watch(o, gT, now);
        } else drop(out.guide);

        if (xmasAt) eggFrame(now);
    });

    timer = setInterval(tick, FRAME_MS);
    if (timer.unref) timer.unref();
    settings.onChange(safe('settings', (k) => { if (/^hud|^clusterWidget|^boostFx|^clusterGuide/.test(k)) { out.hud.key = out.widget.key = out.guide.key = ''; } }));
    return {
        stop: () => { clearInterval(timer); disconnect(); },
        // the Christmas easter egg's cluster and HUD parts, from now
        xmas: () => { xmasAt = Date.now(); if (!eggTimer) { eggTimer = setInterval(safe('egg', () => eggFrame(Date.now())), 50); if (eggTimer.unref) eggTimer.unref(); } },
        status: () => (cr ? (connected ? 'cluster-render connected' : 'connecting to cluster-render') : 'off'),
        // which cluster the service named: 'id7', 'id8' or '' (not known yet); for the settings page
        kind: () => (known8 ? 'id8' : id7 ? 'id7' : ''),
        // for the settings page: where the widget and the HUD stand (null: both off)
        health: () => {
            const w = want();
            if (!w.widget && w.hud === 'off' && !themeOn) return null;
            if (!ClusterRender || !cr) return { ok: false, warn: true, text: 'cluster-render is not installed (MGU Store: Cluster Render)' };
            if (!connected) return { ok: false, warn: true, text: 'cluster-render is not running: waiting for it' };
            const part = (label, name) => {
                const t = targetState[name];
                if (!t) return label + ' waiting for the cluster';
                if (t.state === 'shown') return label + ' shown';
                if (t.holder && t.holder !== 'qm_motorsport') return label + ' taken by ' + t.holder;
                return label + ' ' + t.state + (t.reason ? ' (' + t.reason + ')' : '');
            };
            const parts = [];
            if (themeOn) parts.push(part('QM cluster', 'panel'));
            else if (w.widget) parts.push(part('Widget', targetNow));
            if (w.hud !== 'off') parts.push(part('HUD', 'hud'));
            const bad = parts.filter((p) => !/shown$/.test(p)).length;
            return { ok: !bad, warn: parts.some((p) => /taken by/.test(p)), text: parts.join(' · ') };
        },
        // for previews: draw the pictures without a renderer
        _draw: { drawWidget, drawGlow, drawFlash, drawHud, drawHudTest, drawGuide },
    };
}

module.exports = { start, drawPullReport, drawWidget, drawGlow, drawFlash, drawPopup, drawHud, drawHudTest, drawGuide, WIDGET, WIDE };

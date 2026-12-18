'use strict';
/**
 * qm_dash.js - Queensland Motorsport: the "Dash" page and the QM Gold theme, drawn after the
 * Queensland Motorsport design (carbon background, cut-corner panels with a gold edge, slanted LED
 * segments, gold rev counter with redline, big gold gear).
 *
 *   require('./qm_dash').registerTheme(themes)     adds qm_gold to the kit's themes
 *   drawQm(cv, t, d, o)                            draws the page on the kit's 1600 x 520 canvas
 *   drawBrand(cv, t)                               the QUEENSLAND MOTORSPORT wordmark at the header's right
 */
const QM_GOLD = {
    name: 'QM Gold',
    bg: '#0b0c0e', panelTop: '#1a1d21', panelBottom: '#121417', panelEdge: '#2a2d33',
    tab: '#f4f0e6', track: '#22252a', tick: '#5a5e66', text: '#f4f0e6', dim: '#9ea2a9',
    accent: '#f5b814', accent2: '#ffd24d', ok: '#3ddc84', warn: '#ff7a1a', crit: '#e5172f', cold: '#5aa9ff',
    glow: '#f5b81455', stripes: ['#f5b814'], oil: '#f5b814', bar: '#f5b814', sel: '#f5b814', marker: '#f4f0e6',
    ramp: ['#8a6a08', '#f5b814', '#ffd24d'],
    hotRamp: ['#f4f0e6', '#f5b814', '#f5b814', '#ff7a1a', '#e5172f'],
};
/** M Sport (BMW M cluster style): M blue on navy, white text, M red; the Style setting picks it (qm_mstyle.js). */
const QM_MSPORT = {
    name: 'QM M Sport',
    bg: '#020409', panelTop: '#152446', panelBottom: '#070b16', panelEdge: '#22396a',
    tab: '#eef4ff', track: '#122443', tick: '#4f6488', text: '#eef4ff', dim: '#8fa3c4',
    accent: '#2c8dff', accent2: '#7cc0ff', ok: '#3ddc84', warn: '#ff7a1a', crit: '#ff1e3c', cold: '#41d6ff',
    glow: '#2c8dff55', stripes: ['#1f6fe0', '#5a3aa0', '#e4002b'], oil: '#2c8dff', bar: '#2c8dff', sel: '#2c8dff', marker: '#eef4ff',
    ramp: ['#0b3f86', '#2c8dff', '#7cc0ff'],
    hotRamp: ['#eef4ff', '#2c8dff', '#2c8dff', '#ff7a1a', '#ff1e3c'],
};
function registerTheme(themes) { themes.THEMES.qm_gold = QM_GOLD; themes.THEMES.qm_msport = QM_MSPORT; }

const QMStyle = require('./qm_mstyle');
const QMMotion = require('./qm_motion');     // fades, the welcome sweep, press pulses
const hold = require('./qm_hold').txt;      // steady numbers: digits change at most every 200 ms (bars stay live)
const MS = () => QMStyle.on();
const MRED = '#c8102e', MSTRIPE = ['#1f6fe0', '#5a3aa0', '#e4002b'];   // M Sport: the tach side, the M stripes
const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f', ORANGE = '#ff7a1a', DIM = '#9ea2a9', TRACK = '#24272c', GREEN = '#3ddc84';
const SK = 0.58;   // slant of the LED segments (tan 30 deg), as in the design

/** A slanted segment (parallelogram) w x h at x, y (top-left of its foot). */
function seg(cv, x, y, w, h, c) { const s = h * SK; cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], c); }
/** Lit colour by position along a scale: cream, gold, orange, red. */
function ledColour(f) { return f > 0.85 ? RED : f > 0.7 ? ORANGE : f > 0.35 ? GOLD : CREAM; }

/** Panel with the design's cut corners (top right, bottom left) and the short gold edge at the top left. */
function panel(cv, G, x, y, w, h, c, acc) {
    const k = c || 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k, acc && acc !== GOLD ? acc : null)) return;
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fill([[x, y], [x + w - k, y], [x + w - k + 2, y + 2], [x, y + 2]], '#1f2226');
    cv.fillRect(x, y, 96, 3, acc || GOLD);
    // M Sport: a thin edge down the cut corner in the panel's side colour, as the cluster's frames
    if (MS()) cv.line(x + w - k, y, x + w, y + k, 2, G.withAlpha(acc || GOLD, 0.7));
}
function label(cv, s, x, y, c) { return cv.text(s, x, y, 18, c || DIM, { font: 'bold', spacing: 0.3 }); }

/** Carbon-fibre background and the faint gold stripe, drawn once per size into a cached layer. */
function background(cv, G, W, H) {
    if (MS()) {
        // M Sport: black with the M cluster's deep-blue slanted field and the M stripes through the middle
        const L = G.layer('qm.bgm.' + W + 'x' + H, W, H, (c) => {
            c.fillRect(0, 0, W, H, '#020409');
            const sl = H * 0.55, cx = W * 0.5;
            [[-0.34, 0.16, 46], [-0.17, 0.15, 60], [0.02, 0.14, 70], [0.19, 0.15, 56], [0.35, 0.14, 40]].forEach(([o, wdt, a]) => {
                const x0 = cx + o * W, x1 = x0 + wdt * W;
                c.quad([[x0 + sl, 0], [x1 + sl, 0], [x1, H], [x0, H]], [10, 42, 118, a]);
                c.line(x1 + sl, 0, x1, H, 2, [44, 141, 255, Math.round(a * 0.9)]);
            });
            MSTRIPE.forEach((col, i) => {
                const rgb = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
                const x0 = cx + W * 0.06 + i * 26;
                c.quad([[x0 + sl, 0], [x0 + 20 + sl, 0], [x0 + 20, H], [x0, H]], rgb.concat(i === 2 ? 70 : 60));
            });
            c.fillRect(0, H - 3, W * 0.5, 3, [44, 141, 255, 120]);
            c.fillRect(W * 0.5, H - 3, W * 0.5, 3, [228, 0, 43, 120]);
        });
        cv.blit(L, 0, G.TOP);
        return;
    }
    const L = G.layer('qm.bg.' + W + 'x' + H, W, H, (c) => {
        c.fillRect(0, 0, W, H, '#0b0c0e');
        for (let i = -H; i < W; i += 8) {
            c.line(i, H, i + H, 0, 2.5, [255, 255, 255, 8]);
            c.line(i + 4, 0, i + 4 + H, H, 2.5, [0, 0, 0, 70]);
        }
        c.quad([[W - 540, H], [W, H - 116], [W, H - 56], [W - 420, H]], [245, 184, 20, 16]);
    });
    cv.blit(L, 0, G.TOP);
}

/** Short history per key for the sparklines (one sample every 250 ms, 15 s). */
const hist = {};
let gPeak = 0;
function sample(k, v) {
    const h = hist[k] || (hist[k] = { t: 0, v: [] });
    const now = Date.now(), dt = now - h.t;
    if (dt >= 0 && dt < 250) return h.v;            // (a clock set back: sample on, don't wait for it)
    h.t = now; h.v.push(v == null ? null : v); if (h.v.length > 60) h.v.shift();
    return h.v;
}
function spark(cv, G, vals, x, y, w, h, c) {
    const ok = vals.filter(G.isNum); if (ok.length < 2) return;
    let lo = Math.min.apply(null, ok), hi = Math.max.apply(null, ok); if (hi - lo < 1e-6) { hi += 0.5; lo -= 0.5; }
    const pts = [];
    vals.forEach((v, i) => { if (G.isNum(v)) pts.push([x + i * w / 59, y + h - (v - lo) / (hi - lo) * h]); });
    cv.polyline(pts, 2.5, c);
}

/** The upshift call's colours (qm_pull.js shiftWord). */
const TONE = { green: '#3ddc84', blue: '#5aa9ff', amber: '#f5b814', red: '#ff3b4e' };
/**
 * The caption under the gear: GEAR, or for 3 s after a full-throttle upshift its call (SPOT ON, EARLY, LATE,
 * LIMITER, COLD REV) in its colour with a short bar of it under the word.
 */
function shiftCaption(cv, call, cx, y, size, maxW, dim) {
    if (!call) { cv.text('GEAR', cx, y, size, dim, { align: 'center', font: 'bold', spacing: 0.3 }); return; }
    const c = TONE[call.tone] || '#ffffff', tw = cv.textWidth(call.word, size + 2, { font: 'bold', spacing: 0.2 });
    const z = tw > maxW ? Math.max(11, Math.floor((size + 2) * maxW / tw)) : size + 2, w = Math.min(tw, maxW);
    cv.text(call.word, cx, y, z, c, { align: 'center', font: 'bold', spacing: 0.2 });
    cv.fillRect(Math.round(cx - w / 2), y + 7, Math.round(w), 3, c);
}

/** Tile: label, status dot + word, big value + unit, sparkline under it. */
function tile(cv, G, x, y, w, h, o) {
    o = Object.assign({}, o, { value: hold('tile.' + o.label + '.' + Math.round(x) + '.' + Math.round(y), o.value) });
    panel(cv, G, x, y, w, h, 0, o.acc);
    if (w < 150) {     // narrow (beside the page menu): smaller type, the state as a dot
        // the label shrinks to clear the state dot (wider fonts such as Michroma)
        const lw0 = cv.textWidth(o.label, 13, { font: 'bold', spacing: 0.2 }), avail = w - 40;
        cv.text(o.label, x + 12, y + 26, lw0 > avail ? Math.max(9, 13 * avail / lw0) : 13, DIM, { font: 'bold', spacing: 0.2 });
        if (o.state) cv.circle(x + w - 14, y + 21, 5, o.stateColour);
        // the value fits the tile with its unit beside it; when that would make it too small, the unit goes under it
        const fit = (room) => Math.min(40, Math.floor(40 * room / Math.max(1, cv.textWidth(o.value, 40, { font: 'num' }))));
        const uw = o.unit ? cv.textWidth(o.unit, 15, { font: 'bold' }) : 0, side = fit(w - 24 - (uw ? uw + 6 : 0));
        const inline = !o.unit || side >= 30, vs = inline ? side : fit(w - 24);
        const vw = cv.text(o.value, x + 12, y + 72, vs, o.colour || CREAM, { font: 'num' });
        if (o.unit && inline) cv.text(o.unit, x + 16 + vw, y + 72, 15, DIM, { font: 'bold' });
        else if (o.unit) cv.text(o.unit, x + 12, y + 92, 14, DIM, { font: 'bold' });
        if (h > 130) spark(cv, G, o.hist, x + 12, y + h - 34, w - 24, 20, GOLD);
        return;
    }
    label(cv, o.label, x + 20, y + 32);
    if (o.state) {
        const sw = cv.textWidth(o.state, 16, { font: 'bold' });
        cv.circle(x + w - 34 - sw, y + 26, 5, o.stateColour);
        cv.text(o.state, x + w - 24, y + 32, 16, DIM, { align: 'right', font: 'bold' });
    }
    const vw = cv.text(o.value, x + 20, y + 96, 60, o.colour || CREAM, { font: 'num' });
    cv.text(o.unit, x + 28 + vw, y + 96, 22, DIM, { font: 'bold' });
    spark(cv, G, o.hist, x + 20, y + 106, w - 44, 24, GOLD);
}

/* ---- right panel carousel: G-force <-> xDrive, flipped by a tap (ctx.onTap -> toggleRight) ---- */
let rightCard = 0;                 // 0 = G-force, 1 = xDrive
let slideFrom = 0, slideAt = -1e9; // crossfade on toggle
let rightRect = null;              // the panel's tap rect (logical px), stored each draw
const RIGHT_MS = 300;
function toggleRight() { slideFrom = rightCard; rightCard = rightCard ? 0 : 1; slideAt = Date.now(); QMMotion.pulse('dash.flip'); }
function rightIsXdrive() { return rightCard === 1; }
function hitRight(x, y) { const r = rightRect; return !!(r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h); }

/** G-force card: the lateral/longitudinal meter + value, drawn in the given rect. */
function drawGforceCard(cv, G, t, d, o, x, y, w, h) {
    const mr = Math.min(92, Math.round((h - 50) / 2)), mx = x + 28 + mr, my = y + Math.round(h / 2);
    cv.circle(mx, my, mr, '#0e1013');
    cv.arc(mx, my, mr - 2, mr, 0, 360, '#2a2d33');
    cv.arc(mx, my, Math.round(mr * 0.65), Math.round(mr * 0.65) + 2, 0, 360, TRACK);
    cv.arc(mx, my, Math.round(mr * 0.33), Math.round(mr * 0.33) + 2, 0, 360, TRACK);
    cv.fillRect(mx - mr, my - 1, mr * 2, 2, TRACK); cv.fillRect(mx - 1, my - mr, 2, mr * 2, TRACK);
    const gl = G.isNum(d.gLat) ? G.smooth('qm.glat', d.gLat) : 0, gn = G.isNum(d.gLong) ? G.smooth('qm.glong', d.gLong) : 0;
    const gm = Math.min(1.5, Math.hypot(gl, gn)), px = mx + G.clamp(gl / 1.5, -1, 1) * (mr - 12), py = my - G.clamp(gn / 1.5, -1, 1) * (mr - 12);
    if (G.isNum(d.gLat)) { cv.line(mx, my, px, py, 2, [245, 184, 20, 120]); cv.circle(px, py, 18, [245, 184, 20, 50]); cv.circle(px, py, 11, GOLD); gPeak = Math.max(gPeak, gm); }
    const gtx = mx + mr + 32;
    label(cv, 'G-FORCE', gtx, my - 48);
    cv.text(hold('d.g', G.isNum(d.gLat) ? G.fmt(gm, 2) : '--'), gtx - 2, my + 30, 72, CREAM, { font: 'num' });
    if (gPeak > 0) cv.text('PEAK ' + G.fmt(gPeak, 2), gtx, my + 66, 16, DIM, { font: 'bold', spacing: 0.2 });
}

/** xDrive card: front-axle torque, drive mode, and a front/rear split bar, drawn in the given rect. */
function drawXdriveCard(cv, G, t, d, o, x, y, w, h) {
    const FC = '#36c7d6', RC = '#3b82e8';
    const xd = o.xd || {}, rear = G.isNum(xd.rear) ? Math.round(G.smooth('qm.xd.rear', xd.rear, 10)) : null, front = rear == null ? null : 100 - rear;
    // the drivetrain mode as the car's own cluster writes it: capitals, M slanted
    const AWD = { _4WD_STANDARD: '4WD', _4WD_ALTERNATIV: '4WD SPORT', _2WD: '2WD', AWDSAND: 'SAND' };
    const mode = AWD[d.awd] || (o.demo ? '4WD SPORT' : '--');
    const nm0 = G.isNum(xd.nm) ? xd.nm : (o.demo && front != null ? Math.round(front / 100 * (G.isNum(d.torque) ? d.torque : 520)) : null), nm = G.isNum(nm0) ? G.smooth('qm.xd.nm', nm0, 10) : nm0;
    const gb0 = G.isNum(d.gearbox) ? d.gearbox : (G.isNum(d.egs) ? d.egs : null), gb = G.isNum(gb0) ? G.smooth('qm.xd.gb', gb0, 8) : gb0, gbHot = G.isNum(gb) && gb >= 115;
    const clutch = nm == null ? null : (nm <= 5 ? 'OPEN' : 'LOCKED');
    label(cv, 'M xDRIVE', x + 22, y + 30);
    cv.text(mode, x + w - 22, y + 32, 20, CREAM, { align: 'right', font: 'mslant' });
    if (clutch) cv.text('CLUTCH ' + clutch, x + w - 22, y + 52, 13, clutch === 'LOCKED' ? GREEN : '#5aa9ff', { align: 'right', font: 'bold', spacing: 0.2 });
    // one row of big numbers, side by side: front-axle torque | gearbox temp | engine torque | power
    const m = 20, cw = (w - 2 * m) / 4, NF = Math.min(40, Math.floor(cw * 0.42)), ny = y + 120, sy = y + 142;
    const cell = (i, val0, sub, col) => { const val = hold('d.xd.' + i, val0), vx = x + m + i * cw, fs = Math.min(NF, Math.floor(NF * (cw - 16) / Math.max(1, cv.textWidth(val, NF, { font: 'num' })))); cv.text(val, vx, ny, fs, col, { font: 'num' }); cv.text(sub, vx + 1, sy, 13, col === RED ? RED : DIM, { font: 'bold', spacing: 0.1 }); };
    cell(0, nm == null ? '--' : G.fmt(nm, 0), 'Nm front', nm == null ? DIM : CREAM);
    cell(1, G.isNum(gb) ? G.fmt(o.T(gb), 0) : '--', (o.tU || '') + ' gearbox', !G.isNum(gb) ? DIM : gbHot ? RED : CREAM);
    cell(2, G.isNum(o.torque) ? G.fmt(G.smooth('qm.xd.tq', o.torque, 10), 0) : '--', (o.torqueU || 'Nm') + ' torque', G.isNum(o.torque) ? CREAM : DIM);
    // 4th slot: front-split trend line instead of a number
    const vx3 = x + m + 3 * cw;
    spark(cv, G, sample('xd.front', front), vx3, y + 90, cw - 14, 30, G.withAlpha(FC, 0.95));
    cv.text('split trend', vx3 + 1, sy, 13, DIM, { font: 'bold', spacing: 0.1 });
    const bx = x + 22, bw = w - 44, by = y + h - 34, bh = 12;
    cv.fillRect(bx, by, bw, bh, TRACK);
    if (front != null) { const fpx = Math.round(bw * front / 100); cv.fillRect(bx, by, fpx, bh, FC); cv.fillRect(bx + fpx, by, bw - fpx, bh, RC); }
    cv.text('FRONT ' + (front == null ? '--' : front + '%'), bx, by - 8, 14, FC, { font: 'bold', spacing: 0.3 });
    cv.text((rear == null ? '--' : rear + '%') + ' REAR', bx + bw, by - 8, 14, RC, { align: 'right', font: 'bold', spacing: 0.3 });
}

function drawQm(cv, t, d, o) {
    if (MS()) return drawQmM(cv, t, d, o);   // M Sport: its own layout
    const G = o.G, T0 = G.TOP;
    /*
     * Full screen: the kit centres a 1600-wide page and leaves the screen's sides empty on iDrive 8. Where it
     * tells us its placement (cv.place), this page is drawn in a transform whose x = 0 is the screen area's left
     * edge, W logical px wide (the whole area), and down to the screen's bottom (cv.extra, read: the kit then
     * places the page at the top). Nothing on this page is a touch target, so the transform is safe.
     */
    const pl = cv.place, ext = o.full === false ? 0 : Math.max(0, Math.min(200, cv.extra || 0));
    let W = 1600;
    const full = o.full !== false && pl && pl.full && pl.scale > 0;
    if (full) {
        // o.left: the page rail's width (qm_side.js), left of the page; the page starts right of it
        const left = Math.max(0, o.left || 0);
        W = Math.max(1600, Math.floor(pl.w / pl.scale) - left);
        cv.xf(pl.scale, left * pl.scale, pl.oy + (o.dy || 0) * pl.scale);   // iDrive 8: the surface starts at the area's left edge (x 0); dy: a page easing in
    }
    const dx = W - 1600, B = G.BOTTOM + ext;
    background(cv, G, W, B - T0 + 8);

    /* ---- shift lights, full width ---- */
    const rpm = G.isNum(d.rpm) ? G.smooth('qm.rpm', d.rpm) : null;
    const SWg = QMMotion.sweep(), rpmA = SWg > 0 ? Math.max(rpm || 0, SWg * o.max) : rpm;     // the welcome sweep
    const N = 20, sx = 40, sw = W - 80, gap = 7, segW = (sw - gap * (N - 1)) / N;
    const from = o.red * 0.55, lit = rpm == null ? 0 : Math.round(G.clamp((rpm - from) / (o.red - from), 0, 1) * N);
    const flash = rpm != null && rpm >= o.red && (Date.now() % 240) < 120;
    for (let i = 0; i < N; i++) {
        const f = i / N, on = flash || i < lit, c = flash ? RED : ledColour(f);
        if (on) seg(cv, sx + i * (segW + gap) - 3, T0 + 3, segW + 6, 14, G.withAlpha(c, 0.25));
        seg(cv, sx + i * (segW + gap), T0 + 6, segW, 8, on ? c : '#22252a');
    }

    // rows and columns (1600 x 520 is the design; wider / taller screens give the room to the panels)
    const top = T0 + 26, topH = 238 + Math.round(ext * 0.55), tileH = 140 + Math.round(ext * 0.3);
    const mid = top + topH + 14, bot = mid + tileH;
    const lx = 24, lw = 330 + Math.round(dx * 0.3), C = 526 + Math.round(dx * 0.2), rx = lx + lw + C, rw = W - 24 - rx;

    /* ---- left: boost ---- */
    const b = o.P(d.boost), bmax = o.boostMax, bs = G.isNum(b) ? G.smooth('qm.boost', b) : null;
    panel(cv, G, lx, top, lw, topH);
    label(cv, 'BOOST', lx + 22, top + 34);
    const hot = bs != null && bs >= bmax * 0.85, ny = top + 140 + Math.round(ext * 0.25);
    cv.text(hold('d.boost', bs == null ? '--' : G.fmt(bs, o.pDec)), lx + 20, ny, 100, hot ? RED : GOLD, { font: 'num' });
    const pk = G.isNum(o.peakBoost) ? '  ·  PEAK ' + G.fmt(o.P(o.peakBoost), o.pDec) : '';
    cv.text(o.pU.toUpperCase() + pk, lx + 22, ny + 32, 18, DIM, { font: 'bold', spacing: 0.2 });
    const tg = o.P(d.boostTarget);
    cv.text(G.isNum(tg) ? 'Target ' + G.fmt(tg, o.pDec) + ' ' + o.pU : 'Max ' + G.fmt(bmax, 0) + ' ' + o.pU, lx + 22, top + topH - 24, 18, DIM);
    // stacked bars, widening upwards, lit from the bottom
    const BN = 13, step = (topH - 56) / BN;
    for (let i = 0; i < BN; i++) {
        const f = (i + 1) / BN, on = bs != null && bs >= f * bmax - 0.01, w = 30 + i * 3.2, y = top + topH - 32 - i * step;
        seg(cv, lx + lw - 18 - w - 6, y, w, Math.min(10, step - 4), on ? ledColour(f - 0.05) : TRACK);
    }
    // lambda tile
    const lam = d.lambda;
    tile(cv, G, lx, mid, lw, tileH, {
        label: 'LAMBDA', value: G.isNum(lam) ? G.fmt(lam, 2) : '--', unit: '',
        state: !G.isNum(lam) ? 'NO DATA' : lam < 0.95 ? 'RICH' : lam > 1.05 ? 'LEAN' : 'OK',
        stateColour: !G.isNum(lam) ? DIM : lam > 1.05 && G.isNum(d.boost) && d.boost > 0.5 ? RED : lam < 0.95 ? GOLD : GREEN,
        hist: sample('lambda', lam),
    });

    /* ---- centre: rev counter ---- */
    const cx = lx + lw + Math.round(C / 2), R = Math.min(186 + Math.round(ext * 0.3), Math.round(C / 2) - 60), cy = top + 192 + Math.round(ext * 0.3);
    const A0 = -135, A1 = 135;
    const ang = (v) => A0 + (A1 - A0) * G.clamp(v / o.max, 0, 1);
    // M Sport: the tach in M red, as the cluster's rev band
    const ms = MS(), sweepC = ms ? MRED : GOLD, glowC = ms ? [200, 16, 46] : [245, 184, 20];
    for (let i = 4; i >= 1; i--) cv.circle(cx, cy, R + 10 + i * 6, glowC.concat(6));
    cv.circle(cx, cy, R + 6, '#0f1114');
    cv.arc(cx, cy, R - 2, R + 14, A0, A1, '#1e2126');
    cv.arc(cx, cy, R - 2, R + 14, ang(o.red), A1, G.withAlpha(RED, 0.55));
    if (rpmA != null && rpmA > 0) {
        cv.arc(cx, cy, R - 10, R + 22, A0, ang(rpmA), glowC.concat(ms ? 46 : 40));
        cv.arc(cx, cy, R - 2, R + 14, A0, ang(rpmA), rpmA >= o.red ? RED : sweepC);
    }
    for (let v = 0; v <= o.max; v += 250) {
        const a = ang(v) * Math.PI / 180, major = v % 1000 === 0, hotV = v >= o.red;
        const r1 = R - (major ? 34 : 22), r2 = R - 10;
        cv.line(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1, cx + Math.sin(a) * r2, cy - Math.cos(a) * r2, major ? 4 : 2, hotV ? RED : major ? CREAM : '#5a5e66');
        if (major) { const rt = R - 58; cv.text(String(v / 1000), cx + Math.sin(a) * rt, cy - Math.cos(a) * rt + 10, 28, hotV ? RED : '#d9d5cc', { align: 'center', font: 'bold' }); }
    }
    if (rpmA != null) {
        const a = ang(rpmA) * Math.PI / 180, x0 = cx + Math.sin(a) * 60, y0 = cy - Math.cos(a) * 60, x1 = cx + Math.sin(a) * (R - 6), y1 = cy - Math.cos(a) * (R - 6);
        cv.line(x0, y0, x1, y1, 11, [255, 255, 255, 40]);
        cv.line(x0, y0, x1, y1, 5, '#ffffff');
    }
    cv.circle(cx, cy, 104, '#0b0c0e');
    cv.arc(cx, cy, 103, 106, 0, 360, '#2a2d33');
    const gr = o.gearText(d), gs = gr ? (gr.num || gr.letter) : '-';
    cv.text(gs, cx + 3, cy + 54, 156, ms ? [44, 141, 255, 70] : [245, 184, 20, 60], { align: 'center', font: 'gear' });
    cv.text(gs, cx, cy + 50, 150, ms ? '#ffffff' : GOLD, { align: 'center', font: 'gear' });
    shiftCaption(cv, o.shiftCall, cx, cy + 84, 16, 170, DIM);
    // the rpm number inside the dial, in the open part at the bottom (between 0 and the top of the scale)
    cv.text(hold('d.rpm', rpm == null ? '--' : G.fmt(Math.round(rpm / 10) * 10, 0)), cx, cy + R - 30, 46, CREAM, { align: 'center', font: 'num' });
    cv.text('RPM', cx, cy + R - 8, 14, DIM, { align: 'center', font: 'bold', spacing: 0.4 });

    /* ---- right: speed, g-force, temperatures ---- */
    const spW = 260 + Math.round(dx * 0.1), RACC = ms ? MRED : undefined;   // M Sport: the right side in red
    panel(cv, G, rx, top, spW, topH, 0, RACC);
    label(cv, 'SPEED', rx + 22, top + 34);
    const spd = o.V(d.speed);
    cv.text(hold('d.spd', spd == null ? '--' : G.fmt(spd, 0)), rx + 20, top + 172 + Math.round(ext * 0.3), 112, CREAM, { font: 'num' });
    cv.text(o.vU.toUpperCase(), rx + 22, top + topH - 26, 18, DIM, { font: 'bold', spacing: 0.3 });

    const gx = rx + spW + 16, gw = rx + rw - gx;
    panel(cv, G, gx, top, gw, topH, 0, RACC);
    // slideable card: G-force <-> xDrive, tap to flip (ctx.onTap -> toggleRight). Store the tap rect:
    // on iDrive 8 (full) the page is drawn under cv.xf, so map the app rect into the kit's logical touch space.
    rightRect = full
        ? { x: gx + (o.left || 0) + (((pl.x || 0) - (pl.ox || 0)) / pl.scale), y: top + ((pl.y || 0) / pl.scale), w: gw, h: topH }
        : { x: gx, y: top, w: gw, h: topH };
    const prog = Math.min(1, QMMotion.since(slideAt) / RIGHT_MS), fading = prog < 1 && slideFrom !== rightCard;
    const card = (c) => (c === 1 ? drawXdriveCard : drawGforceCard)(cv, G, t, d, o, gx, top, gw, topH);
    if (fading) { const e = QMMotion.ease(prog); QMMotion.faded(1 - e, () => card(slideFrom)); QMMotion.faded(e, () => card(rightCard)); }
    else card(rightCard);
    // two dots: which card is showing / that it switches
    const dcx = gx + gw / 2, dcy = top + topH - 14;
    cv.circle(dcx - 10, dcy, 4, rightCard === 0 ? GOLD : '#3a3d44');
    cv.circle(dcx + 10, dcy, 4, rightCard === 1 ? GOLD : '#3a3d44');

    const tw = (rw - 2 * 16) / 3;
    [['OIL', d.oil, 120], ['COOLANT', d.coolant, 110], ['IAT', d.iat, 60]].forEach(([name, v, warnAt], i) => {
        const ok = G.isNum(v);
        tile(cv, G, rx + i * (tw + 16), mid, tw, tileH, {
            label: name, value: ok ? G.fmt(o.T(v), 0) : '--', unit: o.tU,
            state: !ok ? 'NO DATA' : v >= warnAt ? 'HOT' : v < 50 && name !== 'IAT' ? 'COLD' : 'OK',
            stateColour: !ok ? DIM : v >= warnAt ? RED : v < 50 && name !== 'IAT' ? '#5aa9ff' : GREEN,
            colour: ok && v >= warnAt ? RED : CREAM, hist: sample(name, v), acc: RACC,
        });
    });

    /* ---- footer: throttle and braking bars ---- */
    const fy = bot + 18;
    const bar = (lbl, x, w, f, c, txt) => {
        label(cv, lbl, x, fy + 14);
        const bx = x + 108, bw = w - 108 - 70, n = 30, g = 4, sw2 = (bw - g * (n - 1)) / n;
        for (let i = 0; i < n; i++) seg(cv, bx + i * (sw2 + g), fy, sw2, 14, f != null && i < Math.round(f * n) ? c : TRACK);
        cv.text(hold('d.bar.' + lbl, txt), x + w, fy + 16, 26, CREAM, { align: 'right', font: 'num' });
    };
    const half = Math.round(W / 2);
    const thr = G.isNum(d.throttle) ? G.clamp(G.smooth('qm.thr', d.throttle) / 100, 0, 1) : null;
    bar('THROTTLE', 40, half - 80, thr, GOLD, thr == null ? '--' : G.fmt(thr * 100, 0) + '%');
    const brk = G.isNum(d.gLong) ? G.clamp(-G.smooth('qm.brk', d.gLong) / 1.0, 0, 1) : null;
    bar('BRAKING', half, W - 40 - half, brk, RED, brk == null ? '--' : G.fmt(brk, 2) + ' g');
    // brake pedal from the DSC (on / off): a red dot by the label while pressed
    if (d.brakeOn === true) { cv.circle(half + 96, fy + 7, 7, [229, 23, 47, 70]); cv.circle(half + 96, fy + 7, 4, RED); }
    if (full) cv.xf();
}

/**
 * Side rails for the pages kept from M Vitals (Engine, Thermals, Fuel, Chassis): those are laid out for the
 * centred 1600-wide page, so on iDrive 8's wider screen the room left and right of it gets QM panels with live
 * values instead of staying empty. o = drawQm's options. Draws nothing without the kit's placement.
 */
function drawRails(cv, t, d, o) {
    const G = o.G, pl = cv.place;
    if (o.full === false || !pl || !pl.full || !(pl.scale > 0)) return;
    const ext = Math.max(0, Math.min(200, cv.extra || 0));
    const W = Math.floor(pl.w / pl.scale), mL = Math.floor(pl.ox / pl.scale), mR = W - mL - 1600;
    const minR = o.side ? 100 : 180;     // beside the page menu: the room on the right is narrower
    if (mL < 180 && mR < minR) return;
    cv.xf(pl.scale, 0, pl.oy);
    const top = G.TOP, bot = G.BOTTOM + ext, h = bot - top;
    const bg = (x, w) => {
        const L = G.layer('qm.rail.' + w + 'x' + h, w, h, (c) => {
            c.fillRect(0, 0, w, h, '#020409');     // black, as every page
        });
        cv.blit(L, x, top);
    };
    const stack = (x, w, items) => {
        const gap = 14, n = items.length, th = (h - 16 - gap * (n - 1)) / n;
        items.forEach((it, i) => tile(cv, G, x, top + 8 + i * (th + gap), w, th, it));
    };
    const b = o.P(d.boost), max = o.boostMax;
    if (mL >= 180 && !o.side) {
        bg(0, mL);
        const gr = o.gearText(d);
        stack(20, mL - 40, [
            { label: 'BOOST', value: G.isNum(b) ? G.fmt(b, o.pDec) : '--', unit: o.pU, colour: G.isNum(b) && b >= max * 0.85 ? RED : GOLD, hist: sample('rail.boost', b) },
            { label: 'RPM', value: G.isNum(d.rpm) ? G.fmt(Math.round(d.rpm / 10) * 10, 0) : '--', unit: '', colour: G.isNum(d.rpm) && d.rpm >= o.red ? RED : CREAM, hist: sample('rail.rpm', d.rpm) },
            { label: 'GEAR', value: gr ? String(gr.num || gr.letter) : '-', unit: '', colour: GOLD, hist: [] },
        ]);
    }
    if (mR >= minR) {
        const x = W - mR;
        bg(x, mR);
        const gb = G.isNum(d.gearbox) ? d.gearbox : d.egs, temp = (name, v, warn) => ({
            label: name, value: G.isNum(v) ? G.fmt(o.T(v), 0) : '--', unit: o.tU, colour: G.isNum(v) && v >= warn ? RED : CREAM,
            state: !G.isNum(v) ? 'NO DATA' : v >= warn ? 'HOT' : v < 50 ? 'COLD' : 'OK', stateColour: !G.isNum(v) ? DIM : v >= warn ? RED : v < 50 ? '#5aa9ff' : GREEN,
            hist: sample('rail.' + name, v),
        });
        const items = [temp('OIL', d.oil, 120), temp('COOLANT', d.coolant, 110), temp('GEARBOX', gb, 115)];
        if (o.side) {     // beside the page menu: boost too, the room's narrow and tall
            items.unshift({ label: 'BOOST', value: G.isNum(b) ? G.fmt(b, o.pDec) : '--', unit: o.pU, colour: G.isNum(b) && b >= max * 0.85 ? RED : GOLD, hist: sample('rail.boost', b) });
            stack(x + 10, mR - 20, items);
        } else stack(x + 20, mR - 40, items);
    }
    cv.xf();
}

/** QUEENSLAND MOTORSPORT wordmark with the gold flag, at the right of the header (left of the DEMO badge). */
const EMBLEM_ID = 0x514d01;
let emblemSet = '';
function drawBrand(cv, t, right, G, compact) {
    const x = right, y = 30;
    // compact (the tabs fill the header: iDrive 7's 1920 screen has no room beside the page): the badge alone
    let ex0 = x;
    if (!compact) {
        const mw = cv.textWidth('MOTORSPORT', 22, { font: 'bold' });
        cv.text('MOTORSPORT', x, y, 22, CREAM, { align: 'right', font: 'bold', spacing: 0.15 });
        cv.quad([[x - mw + 6, y + 5], [x + 2, y + 5], [x - 1, y + 9], [x - mw + 3, y + 9]], MS() ? '#ff2b3d' : GOLD);
        const qw = cv.text('QUEENSLAND', x - mw - 14, y, 22, CREAM, { align: 'right', font: 'bold', spacing: 0.15 });
        ex0 = x - mw - 14 - qw - 12;
    }
    // the Queensland Motorsport badge in front
    const em = require('./qm_art').get('badge40'), ex = ex0 - (em ? em.w : 0);
    if (em) {
        // GPU renderer (a Recorder): a registered pixel image drawn by id; software canvas: blitted
        if (typeof cv.image === 'function') {
            // the image op draws without blending: pre-mix the emblem over the header's colour (theme bg + 7 % white)
            const { rgba } = require('./kit/canvas'), b = rgba(t.bg || '#0b0c0e'), hb = [0, 1, 2].map((i) => Math.round(b[i] + (255 - b[i]) * 0.07)), key = hb.join() + (MS() ? 'w' : '');
            if (emblemSet !== key) {
                const out = new Uint8Array(em.d.length);
                for (let i = 0; i < out.length; i += 4) { const a = em.d[i + 3] / 255; for (let k = 0; k < 3; k++) out[i + k] = Math.round(em.d[i + k] * a + hb[k] * (1 - a)); out[i + 3] = 255; }
                require('./kit/record').setImage(EMBLEM_ID, em.w, em.h, out); emblemSet = key;
            }
            cv.image(EMBLEM_ID, ex, 2, em.w, em.h);
        }
        else if (typeof cv.blit === 'function') cv.blit(em, ex, 2);
    }
}

/* =====================================================================================================
 * M Sport Dash (Style = M Sport): the user's own layout. Slanted glass panels with red / blue glowing
 * edges; left: speed, throttle, lambda, braking; centre: three slanted LED ladders (boost, power, torque)
 * running blue to red with a peak-hold marker; right: G-force (tap: xDrive) and oil / coolant / IAT.
 * ===================================================================================================== */
const MZ = {
    white: '#f3f6fb', dim: '#8d98aa', faint: '#56627a', panel: [20, 26, 36, 236], panelHi: [255, 255, 255, 18],
    red: '#ff2b3d', blue: '#2f74ff', cyan: '#3fb6ff', green: '#45d97e',
};
const MSL = 0.30;          // THE slant (x per y, leaning /): every panel edge, glow line, ladder and segment uses it
const RAMP_M = [[0, [36, 64, 214]], [0.42, [58, 166, 255]], [0.66, [150, 80, 140]], [0.84, [255, 43, 61]], [1, [255, 43, 61]]];
function rampM(f, a) {
    f = Math.max(0, Math.min(1, f));
    for (let i = 1; i < RAMP_M.length; i++) {
        const [p1, c1] = RAMP_M[i], [p0, c0] = RAMP_M[i - 1];
        if (f <= p1) { const k = (f - p0) / (p1 - p0 || 1); return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k)).concat(a == null ? 255 : a); }
    }
    return RAMP_M[RAMP_M.length - 1][1].concat(a == null ? 255 : a);
}
const rgbA = (hex, a) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), a];
/** a glowing line: soft halo then the bright core */
function glowLine(cv, pts, hex, w) {
    cv.stroke(pts, (w || 3) + 10, rgbA(hex, 26));
    cv.stroke(pts, (w || 3) + 4, rgbA(hex, 60));
    cv.stroke(pts, w || 3, hex);
}
/** a slanted parallelogram (leaning /) with foot at (x, yb), height h, width w */
function para(cv, x, yb, w, h, c) { const s = h * MSL; cv.quad([[x + s, yb - h], [x + w + s, yb - h], [x + w, yb], [x, yb]], c); }
/**
 * Slanted glass slab; l / r: that edge leans / (else it is upright). Returns the box with L(y) / R(y): the inner
 * edges at height y, so text and parts are placed against the real edges.
 */
function slab(cv, x, y, w, h, l, r) {
    const s = h * MSL, c = 9;
    const L = (yy) => (l ? x + s - (yy - y) * MSL : x), R = (yy) => (r ? x + w - (yy - y) * MSL : x + w);
    const pts = [[L(y) + c, y], [R(y) - c, y], [R(y + c), y + c], [R(y + h - c), y + h - c], [R(y + h) - c, y + h], [L(y + h) + c, y + h], [L(y + h - c), y + h - c], [L(y + c), y + c]];
    cv.fill(pts, MZ.panel);
    cv.stroke([[L(y) + c, y + 1], [R(y) - c, y + 1]], 1.5, MZ.panelHi);
    cv.stroke(pts.concat([pts[0]]), 1.5, [255, 255, 255, 22]);
    return { x, y, w, h, L, R, b: y + h };
}
/** glow along a box's right (/) edge, offset outwards; red on top (with a cap over the corner), blue below */
function edgeR(cv, b, off, split) {
    const y0 = b.y - off * 0.5, y1 = b.b, ym = y0 + (y1 - y0) * split, X = (yy) => b.R(yy) + off;
    glowLine(cv, [[X(y0) - 44, y0], [X(y0), y0], [X(ym), ym]], MZ.red, 3);
    glowLine(cv, [[X(ym + 8), ym + 8], [X(y1), y1]], MZ.blue, 3);
}
function edgeL(cv, b, off, split) {
    const y0 = b.y, y1 = b.b + off * 0.5, ym = y0 + (y1 - y0) * split, X = (yy) => b.L(yy) - off;
    glowLine(cv, [[X(y0), y0], [X(ym), ym]], MZ.red, 3);
    glowLine(cv, [[X(ym + 8), ym + 8], [X(y1), y1], [X(y1) + 44, y1]], MZ.blue, 3);
}
/**
 * Text inside a box: placed against its left (or right, align 'right') edge at that height with padding, and
 * shrunk until it fits between the edges (or before o.maxX / after o.minX). Returns [width, size].
 */
function put(cv, b, s, base, size, c, o) {
    o = o || {};
    const pad = o.pad == null ? 22 : o.pad, font = o.font || 'bold', sp = o.spacing || 0, tp = { font, spacing: sp };
    let sz = size;
    for (let k = 0; k < 12; k++) {
        const top = base - sz * 0.78, lo = Math.max(b.L(o.align === 'right' ? top : Math.min(top, b.y + 4)) + pad, o.minX == null ? -1e9 : o.minX), hi = Math.min(b.R(base) - pad, o.maxX == null ? 1e9 : o.maxX);
        const tw = cv.textWidth(s, sz, tp);
        if (tw <= hi - lo || sz <= size * 0.5) {
            const x = o.align === 'right' ? hi : lo;
            cv.text(s, x, base, sz, c, { font, spacing: sp, align: o.align === 'right' ? 'right' : undefined });
            return [tw, sz, x];
        }
        sz = Math.max(size * 0.5, sz * Math.min(0.95, (hi - lo) / tw));
    }
    return [0, sz, 0];
}
function niceStep(v) { const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

const peakM = {};
function peakHold(k, v) {
    const p = peakM[k] || (peakM[k] = { v: null, t: 0 }), now = Date.now();
    if (v == null) return p.v;
    if (p.v == null || v >= p.v) { p.v = v; p.t = now; }
    else if (now - p.t > 2500 || now < p.t) p.v = Math.max(v, p.v - (p.v - v) * 0.08);
    return p.v;
}

/** one slanted LED ladder (boost / power / torque) between y0 and y1, foot at x, w wide */
function ladder(cv, G, x, y0, y1, w, o) {
    const H = y1 - y0, N = 20, gap = 4, sh = (H - gap * (N - 1)) / N;
    const at = (yy) => x + (y1 - yy) * MSL;
    const f = G.isNum(o.v) ? Math.max(0, Math.min(1, o.v / o.max)) : 0, lit = Math.round(f * N);
    for (let i = 0; i < N; i++) {      // rails, coloured along the scale
        const ya = y1 - i * (sh + gap), yb = ya - sh, c = rampM((i + 0.5) / N).slice(0, 3).concat(200);
        cv.stroke([[at(ya) - 9, ya], [at(yb) - 9, yb]], 2.5, c);
        cv.stroke([[at(ya) + w + 9, ya], [at(yb) + w + 9, yb]], 2.5, c);
    }
    for (let i = 0; i < N; i++) {      // segments
        const ya = y1 - i * (sh + gap), on = i < lit, c = rampM((i + 0.5) / N, on ? 255 : 34);
        if (on) para(cv, at(ya) - 3, ya + 3, w + 6, sh + 6, c.slice(0, 3).concat(60));
        para(cv, at(ya), ya, w, sh, c);
    }
    // scale on the left, ticks parallel to the floor
    const step = niceStep(o.max / 4), tc = [140, 152, 172, 160];
    for (let v = step; v < o.max * 0.9; v += step) {
        const yy = y1 - (v / o.max) * H, xx = at(yy) - 16;
        cv.stroke([[xx - 18, yy], [xx, yy]], 2, tc);
        cv.text(G.fmt(v, step < 1 ? 1 : 0), xx - 26, yy + 8, 22, MZ.dim, { align: 'right', font: 'bold' });
    }
    cv.stroke([[x - 34, y1], [x - 16, y1]], 2, tc);
    cv.text('0', x - 42, y1 + 8, 22, MZ.dim, { align: 'right', font: 'bold' });
    cv.text('MAX', at(y0) - 20, y0 + 4, 19, MZ.dim, { align: 'right', font: 'bold' });
    cv.text(G.fmt(o.max, 0) + ' ' + o.unit, at(y0) - 20, y0 + 28, 19, MZ.dim, { align: 'right', font: 'bold' });
    const pk = o.peak;
    if (G.isNum(pk) && pk > o.max * 0.02) {
        const yy = y1 - Math.min(1, pk / o.max) * H, xa = at(yy) - 6, xb = at(yy) + w + 12;
        glowLine(cv, [[xa, yy], [xb, yy]], MZ.red, 4);
        cv.fill([[xb + 4, yy - 8], [xb + 20, yy - 8], [xb + 12, yy + 6]], MZ.red);
    }
    cv.text(o.name, x + w / 2, y1 + 50, 30, MZ.white, { align: 'center', font: 'bold', spacing: 0.15 });
    cv.text(hold('d.g1.' + o.name, G.isNum(o.v) ? G.fmt(o.v, o.dec || 0) : '--'), at(y0) + w / 2, y0 - 16, 34, MZ.white, { align: 'center', font: 'num' });
}

/**
 * A grid panel between two edge functions L(y) / R(y) (straight lines: upright or at the shared slant), from y0
 * to y1: the same glass fill, top sheen, outline, chamfered corners and accent bar for every panel on the page.
 */
function gpanel(cv, L, R, y0, y1, acc, style) {
    const c = 9, h = y1 - y0, field = style === 'field';
    const pts = [[L(y0) + c, y0], [R(y0) - c, y0], [R(y0 + c), y0 + c], [R(y1 - c), y1 - c], [R(y1) - c, y1], [L(y1) + c, y1], [L(y1 - c), y1 - c], [L(y0 + c), y0 + c]];
    // deep-blue glass: a vertical gradient (slices between the two edges), lit at the top, near black at the foot
    const top = field ? [18, 52, 128, 235] : [21, 36, 70, 240], foot = field ? [5, 12, 30, 235] : [7, 11, 22, 240], N = Math.max(16, Math.min(64, Math.round(h / 5)));
    cv.fill(pts, foot);
    for (let i = 0; i < N; i++) {
        const ya = Math.floor(y0 + (h * i) / N), yb = Math.min(y1, Math.ceil(y0 + (h * (i + 1)) / N) + 1), k = Math.pow(1 - (i + 0.5) / N, 1.6);
        const col = [0, 1, 2].map((j) => Math.round(foot[j] + (top[j] - foot[j]) * k)).concat(255);
        const inset = (yy) => (yy < y0 + c ? c - (yy - y0) : yy > y1 - c ? c - (y1 - yy) : 0);
        cv.quad([[L(ya) + inset(ya), ya], [R(ya) - inset(ya), ya], [R(yb) - inset(yb), yb], [L(yb) + inset(yb), yb]], col);
    }
    require('./qm_mglass').facets(cv, pts);      // the page's line pattern through the glass
    cv.stroke(pts.concat([pts[0]]), 1.2, field ? [90, 150, 255, 40] : [120, 165, 235, 34]);
    cv.stroke([[L(y0) + c, y0 + 1], [R(y0) - c, y0 + 1]], 1.5, [150, 195, 255, field ? 80 : 60]);
    if (acc) cv.stroke([[L(y0) + c + 2, y0 + 1.5], [L(y0) + c + 58, y0 + 1.5]], 2.5, acc);
    return { L, R, y: y0, b: y1, h, w: R(y0) - L(y0) };
}
const line = (x0, y0) => (yy) => x0 - (yy - y0) * MSL;     // a slanted edge through (x0, y0)
const upright = (x) => () => x;

const TILE_NUM = 46;   // one value size for every bottom tile
/** A bottom-row tile: label top left, state (dot + word) top right, value + unit, a level bar along the bottom. */
function tileM(cv, G, b, o) {
    const pad = 20;
    let maxX;
    if (o.state) {
        const sw = put(cv, b, o.state, b.y + 32, 17, o.stateColour, { align: 'right', pad });
        cv.circle(sw[2] - sw[0] - 11, b.y + 26, 5, o.stateColour);
        maxX = sw[2] - sw[0] - 24;
    }
    put(cv, b, o.label, b.y + 32, 19, MZ.dim, { spacing: 0.2, pad, maxX });
    const vb = b.b - 34, unitW = o.unit ? cv.textWidth(o.unit, 20, { font: 'bold' }) + 8 : 0;
    const v = put(cv, b, hold('tm.' + o.label + '.' + Math.round(b.L(vb)), o.value), vb, TILE_NUM, o.colour || MZ.white, { font: 'num', pad, maxX: b.R(vb) - pad - unitW });
    if (o.unit) cv.text(o.unit, v[2] + v[0] + 6, vb, 20, MZ.dim, { font: 'bold' });
    // level bar, the same in every tile
    const by = b.b - 15, bx0 = b.L(by) + pad, bx1 = b.R(by) - pad;
    cv.stroke([[bx0, by], [bx1, by]], 4, [70, 82, 102, 150]);
    if (G.isNum(o.level) || o.sweep > 0) {
        const f = Math.max(0, Math.min(1, Math.max(G.isNum(o.level) ? o.level : 0, o.sweep || 0))), x1 = bx0 + (bx1 - bx0) * f;
        if (f > 0.01) cv.stroke([[bx0, by], [x1, by]], 4, o.barColour || rampM(f));
        if (o.marker) cv.fillRect(x1 - 2, by - 9, 4, 18, '#dff3ff');
    }
}

/**
 * A gauge drawn like the M cluster's rev band, every part a flat-ended shape (no round caps poking past an edge):
 * a slanted track tinted in the gauge colour, a hairline left edge, a bright right edge (the scale side) with a soft
 * glow, a cap across the top, ticks running in from the right edge, numbers outside it, a slim yellow / red zone
 * lying flush inside the right edge near the top, a solid fill with a white level line.
 * o: { name, v, max, unit, dec, peak, col: [r,g,b] }.
 */
function bandGauge(cv, G, x, y0, y1, w, o) {
    const H = y1 - y0, at = (yy) => x + (y1 - yy) * MSL, col = o.col, hex = (a) => col.concat(a);
    const tint = col.map((c) => Math.round(c * 0.35 + 255 * 0.65)).concat(255);
    const f = Math.max(G.isNum(o.v) ? Math.max(0, Math.min(1, o.v / o.max)) : 0, o.sweep || 0), yv = y1 - f * H, yAt = (fr) => y1 - fr * H;
    // a strip of the band between heights ya (lower) and yb (upper), from dx0 to dx1 across it (0 = left edge, w = right)
    const strip = (ya, yb, dx0, dx1, c) => cv.quad([[at(yb) + dx0, yb], [at(yb) + dx1, yb], [at(ya) + dx1, ya], [at(ya) + dx0, ya]], c);
    const hbar = (yy, xa, xb, t, c) => cv.quad([[xa, yy - t / 2], [xb, yy - t / 2], [xb, yy + t / 2], [xa, yy + t / 2]], c);
    strip(y1, y0, 0, w, [9, 17, 36, 51]);                                 // the track's frosted base: the glass lines behind a fifth fainter
    strip(y1, y0, 0, w, hex(26));                                         // track
    if (f > 0.004) {
        strip(y1, yv, 0, w, hex(235));                                    // fill
        strip(y1, yv, 0, Math.round(w * 0.3), [255, 255, 255, 26]);      // sheen down the left
        strip(y1, yv, Math.round(w * 0.3), Math.round(w * 0.36), [255, 255, 255, 12]);
    }
    // the right edge's inside keeps a narrow lane for the warning zone; ticks and the level line stop short of it,
    // so nothing crosses anything (as the M rev band)
    const LANE = 11;
    // ticks: in from the lane (minor short, major long), numbers outside the edge; drawn dark over the fill
    const step = niceStep(o.max / 4), minor = step / 2, redTxt = [255, 107, 120, 255];
    for (let v = minor; v < o.max - 1e-6; v += minor) {
        const yy = yAt(v / o.max), major = Math.abs(v / step - Math.round(v / step)) < 1e-6, xr = at(yy) + w - LANE;
        const under = yy > yv;                                            // inside the filled part
        hbar(yy, xr - (major ? 16 : 8), xr, major ? 2.5 : 1.5, under ? [0, 0, 0, 70] : hex(major ? 210 : 130));
        if (major) cv.text(G.fmt(v, step < 1 ? 1 : 0), at(yy) + w + 14, yy + 8, 22, v >= o.max * 0.9 ? redTxt : tint, { font: 'mslant' });
    }
    cv.text('0', at(y1) + w + 14, y1 + 4, 22, tint, { font: 'mslant' });
    cv.text(G.fmt(o.max, 0), at(y0) + w + 14, y0 + 8, 22, redTxt, { font: 'mslant' });    // the top of the scale: in the redline (scale numbers: M slanted)
    // the warning zone in its lane, flush with the edge: yellow 80-90 %, red 90 % up to the cap, a hairline gap between
    strip(yAt(0.8), yAt(0.9) + 1.5, w - 8, w - 2.5, [242, 194, 48, 240]);
    strip(yAt(0.9) - 1.5, y0 + 2.5, w - 8, w - 2.5, [255, 59, 78, 250]);
    // edges and cap: the right edge runs up into the cap, so the corner is one clean join
    strip(y1, y0, 0, 1.5, hex(190));                                      // left hairline
    strip(y1, y0 - 1.5, w - 3, w + 6, hex(45));                           // right edge glow
    strip(y1, y0 - 1.5, w - 2, w + 2, hex(255));                          // right edge
    hbar(y0, at(y0) - 18, at(y0) + w + 2.5, 3, hex(235));                 // cap
    // level line: edge to edge, stopping short of the zone where the zone is
    if (f > 0.004) strip(yv + 2, yv - 2, 1.5, f >= 0.795 ? w - LANE : w - 2.5, '#ffffff');
    // peak hold: a short white line in the band, a small marker outside the left edge
    const pk = o.peak;
    if (G.isNum(pk) && pk > o.max * 0.02 && pk > (o.v || 0) * 1.01) {
        const yy = yAt(Math.min(1, pk / o.max));
        strip(yy + 1, yy - 1, 1.5, w * 0.45, [255, 255, 255, 190]);
        cv.fill([[at(yy) - 17, yy - 6], [at(yy) - 6, yy], [at(yy) - 17, yy + 6]], [255, 255, 255, 210]);
    }
    // the value + unit above the cap; the name under the foot
    const vs = hold('d.bg.' + o.name, G.isNum(o.v) ? G.fmt(o.v, o.dec || 0) : '--'), cx = at(y0) + w / 2 - 10;
    const vw = cv.textWidth(vs, 36, { font: 'num' }), uw = cv.textWidth(o.unit, 16, { font: 'bold' }), vx = cx - (vw + 6 + uw) / 2;
    cv.text(vs, vx, y0 - 16, 36, MZ.white, { font: 'num' });
    cv.text(o.unit, vx + vw + 6, y0 - 16, 16, MZ.dim, { font: 'bold' });
    cv.text(o.name, at(y1) + w / 2, y1 + 38, 19, '#c9d2e0', { align: 'center', font: 'bold', spacing: 0.4 });
}

function drawQmM(cv, t, d, o) {
    const G = o.G, T0 = G.TOP;
    const pl = cv.place, ext = o.full === false ? 0 : Math.max(0, Math.min(200, cv.extra || 0));
    let W = 1600;
    const full = o.full !== false && pl && pl.full && pl.scale > 0;
    if (full) {
        const left = Math.max(0, o.left || 0);
        W = Math.max(1600, Math.floor(pl.w / pl.scale) - left);
        cv.xf(pl.scale, left * pl.scale, pl.oy + (o.dy || 0) * pl.scale);
    }
    const B = G.BOTTOM + ext, BH = B - T0 + 8;
    // background: deep charcoal navy, faint facets
    cv.fillRect(0, T0, W, BH, '#020409');      // black, as the cluster

    /* ---- the grid: three columns, two rows; outer edges upright, every inner edge at the one slant ---- */
    const top = T0 + 22, bot = B - 14, H = bot - top, g = 14, gv = 14;
    const SW = QMMotion.sweep();     // the welcome sweep: the gauges up to full and back, the first time the Dash shows
    const X0 = 34, X3 = W - 30;
    const xA = X0 + Math.round(W * 0.285), xB = X3 - Math.round(W * 0.27);      // column splits, measured at the top
    const h1 = Math.round((H - gv) * 0.6), yM = top + h1, yM2 = yM + gv;           // row split
    const cL = upright(X0), cR = upright(X3);
    const aL = line(xA, top), aR = line(xA + g, top), bL = line(xB - g, top), bR = line(xB, top);
    const BLUE = MZ.blue, RED = MZ.red;
    // frame accents: blue down the left, red down the right (the M cluster's frames), the M stripe over the centre
    glowLine(cv, [[X0 - 10, top + 6], [X0 - 10, bot - 6]], BLUE, 3);
    glowLine(cv, [[X3 + 10, top + 6], [X3 + 10, bot - 6]], RED, 3);
    {
        const cx = (aR(top) + bL(top)) / 2;
        [MSTRIPE[0], MSTRIPE[1], MSTRIPE[2]].forEach((c, i) => para(cv, cx - 36 + i * 24, top - 6, 18, 8, c));
    }

    /* ---- left top: speed + gear, throttle along the bottom ---- */
    const sp = gpanel(cv, cL, aL, top, yM, BLUE);
    put(cv, sp, 'SPEED', top + 38, 20, MZ.dim, { spacing: 0.25 });
    const spd0 = o.V(d.speed), spd = G.isNum(spd0) ? G.smooth('qm.m.spd', spd0, 12) : spd0, gr = o.gearText(d), gs = gr ? String(gr.num || gr.letter) : '-';
    const thrY = yM - 64;                                             // the throttle strip's top
    const gearX = sp.R(thrY) - 74;                                    // gear: right part of the panel
    const sv = put(cv, sp, hold('d.spd', spd == null ? '--' : G.fmt(spd, 0)), thrY - 34, Math.min(124, Math.round(h1 * 0.46)), MZ.white, { font: 'num', maxX: gearX - 70 });
    cv.text(o.vU.toUpperCase(), sv[2] + 4, thrY - 6, 19, MZ.dim, { font: 'bold', spacing: 0.25 });
    cv.text(gs, gearX, thrY - 34, Math.min(96, Math.round(h1 * 0.36)), MZ.white, { align: 'center', font: 'gear' });
    shiftCaption(cv, o.shiftCall, gearX, thrY - 6, 16, 150, MZ.dim);     // GEAR, or for 3 s after an upshift its call
    cv.stroke([[gearX - 64, top + 56], [gearX - 64 - (thrY - 20 - top - 56) * MSL, thrY - 20]], 1.5, [255, 255, 255, 22]);
    cv.stroke([[sp.L(thrY) + 20, thrY + 2], [sp.R(thrY + 2) - 20, thrY + 2]], 1, [255, 255, 255, 18]);
    {
        const thr = G.isNum(d.throttle) ? G.clamp(G.smooth('qm.thr', d.throttle) / 100, 0, 1) : null;
        const ty = thrY + 28, tp = put(cv, sp, hold('d.thr', thr == null ? '--' : G.fmt(thr * 100, 0) + '%'), ty, 24, MZ.white, { font: 'num', align: 'right' });
        put(cv, sp, 'THROTTLE', ty, 17, MZ.dim, { spacing: 0.25, maxX: tp[2] - tp[0] - 14 });
        const n = 14, sy1 = yM - 12, shh = 14, sx0 = sp.L(sy1) + 22, sx1 = sp.R(sy1) - 22 - shh * MSL, sg = 6, segw = (sx1 - sx0 - sg * (n - 1)) / n;
        for (let i = 0; i < n; i++) {
            const on = i < Math.round(Math.max(thr || 0, SW) * n), c = rampM((i + 0.5) / n, on ? 255 : 36);
            para(cv, sx0 + i * (segw + sg), sy1, segw, shh, c);
        }
    }

    /* ---- left bottom: lambda | braking ---- */
    {
        const xs = (cL(yM2) + aL(yM2)) / 2;                           // the split, at the row's top
        const lb = gpanel(cv, cL, line(xs - g / 2, yM2), yM2, bot, BLUE);
        const bb = gpanel(cv, line(xs + g / 2, yM2), aL, yM2, bot, BLUE);
        const lam = d.lambda, lamS = G.isNum(lam) ? G.smooth('qm.lamM', lam) : lam;
        tileM(cv, G, lb, {
            label: 'LAMBDA', value: G.isNum(lamS) ? G.fmt(lamS, 2) : '--', sweep: SW,
            state: !G.isNum(lam) ? 'NO DATA' : lam < 0.95 ? 'RICH' : lam > 1.05 ? 'LEAN' : 'OK',
            stateColour: !G.isNum(lam) ? MZ.dim : lam > 1.05 && G.isNum(d.boost) && d.boost > 0.5 ? RED : MZ.green,
            level: G.isNum(lamS) ? (lamS - 0.65) / 0.6 : null, barColour: MZ.cyan, marker: true,
        });
        const brk = G.isNum(d.gLong) ? G.clamp(-G.smooth('qm.brk', d.gLong) / 1.0, 0, 1) : null;
        tileM(cv, G, bb, {
            label: 'BRAKING', value: brk == null ? '--' : G.fmt(brk, 2), unit: 'g',
            state: d.brakeOn === true ? 'PEDAL' : null, stateColour: RED,
            level: brk, barColour: RED, sweep: SW,
        });
    }

    /* ---- centre: one panel, boost / power / torque ladders on a shared grid ---- */
    {
        const cp = gpanel(cv, aR, bL, top, bot, null, 'field');
        const y0 = top + 76, y1 = bot - 64;
        // shared grid lines at quarters of every scale
        [0.25, 0.5, 0.75, 1].forEach((f) => {
            const yy = y1 - (y1 - y0) * f;
            cv.quad([[cp.L(yy) + 16, yy], [cp.R(yy) - 16, yy], [cp.R(yy + 1) - 16, yy + 1], [cp.L(yy + 1) + 16, yy + 1]], [160, 200, 255, 10]);
        });
        const xl = cp.L(y1) + 30, xr = cp.R(y1) - (y1 - y0) * MSL - 10, pitch = (xr - xl) / 3 + 18, lw = Math.max(64, Math.min(130, Math.round(pitch - 92)));
        const pu = String(o.powerU || 'kW'), tu = String(o.torqueU || 'Nm');
        const pmax = /hp|ps/i.test(pu) ? 500 : 375, tmax = /lb/i.test(tu) ? 450 : /kgm/i.test(tu) ? 60 : 600;
        const bv = o.P(d.boost), bs = G.isNum(bv) ? G.smooth('qm.boost', bv) : null;
        const pv = G.isNum(o.power) ? G.smooth('qm.pwM', o.power) : null, tv = G.isNum(o.torque) ? G.smooth('qm.tqM', o.torque) : null;
        [
            { name: 'BOOST', v: bs, max: o.boostMax, unit: o.pU, dec: o.pDec, key: 'b', col: [80, 196, 255] },     // light blue
            { name: 'POWER', v: pv, max: pmax, unit: pu, key: 'p', col: [36, 96, 232] },                           // M blue
            { name: 'TORQUE', v: tv, max: tmax, unit: tu, dec: /kgm/i.test(tu) ? 1 : 0, key: 't', col: [232, 30, 52] },   // M red
        ].forEach((gg, i) => {
            gg.sweep = SW;
            // centre the group in the panel: from the first foot to the last gauge's top-right numbers
            const span = 2 * pitch + lw + (y1 - y0) * MSL + 50, x0 = (cp.L(y1) + cp.R(y0)) / 2 - span / 2 + 8;
            gg.peak = peakHold(gg.key, gg.v); bandGauge(cv, G, x0 + i * pitch, y0, y1, lw, gg);
        });
    }

    /* ---- right top: G-force / xDrive (tap) ---- */
    const gp = gpanel(cv, bR, cR, top, yM, RED);
    rightRect = full
        ? { x: bR(yM) + (o.left || 0) + (((pl.x || 0) - (pl.ox || 0)) / pl.scale), y: top + ((pl.y || 0) / pl.scale), w: X3 - bR(yM), h: h1 }
        : { x: bR(yM), y: top, w: X3 - bR(yM), h: h1 };
    const prog = Math.min(1, QMMotion.since(slideAt) / RIGHT_MS), fading = prog < 1 && slideFrom !== rightCard;
    const ix = Math.round(gp.L(top)) + 6, iw = X3 - ix - 6;
    const shift = (b, dx) => (dx ? Object.assign({}, b, { L: (yy) => b.L(yy) + dx, R: (yy) => b.R(yy) + dx }) : b);
    const card = (c, dx) => (c === 1 ? drawXdriveCard(cv, G, t, d, o, ix + dx, top + 4, iw, h1 - 20) : gCardM(cv, G, d, shift(gp, dx)));
    // the flip: the old card slides out to the left as it fades, the new one in from the right
    if (fading) { const e = QMMotion.ease(prog); QMMotion.faded(1 - e, () => card(slideFrom, -14 * e)); QMMotion.faded(e, () => card(rightCard, 14 * (1 - e))); }
    else card(rightCard, 0);
    {   // the press: the panel's outline lights and fades
        const k = QMMotion.pulseK('dash.flip');
        if (k >= 0) {
            const a = 1 - QMMotion.ease(k), P = [[gp.L(top) + 9, top], [X3 - 9, top], [X3, top + 9], [X3, yM - 9], [X3 - 9, yM], [gp.L(yM) + 9, yM], [gp.L(yM - 9), yM - 9], [gp.L(top + 9), top + 9]];
            cv.fill(P, [255, 255, 255, Math.round(16 * a)]);
            cv.stroke(P.concat([P[0]]), 2.5, [150, 200, 255, Math.round(200 * a)]);
        }
    }
    const dcx = (gp.L(yM) + X3) / 2, dcy = yM - 12;
    cv.circle(dcx - 9, dcy, 3.5, rightCard === 0 ? '#ffffff' : '#3b4456');
    cv.circle(dcx + 9, dcy, 3.5, rightCard === 1 ? '#ffffff' : '#3b4456');

    /* ---- right bottom: oil | coolant | IAT, equal ---- */
    {
        const x0 = bR(yM2), wTot = X3 - x0, tw = (wTot - 2 * g) / 3;
        [['OIL', d.oil, 120, 150], ['COOLANT', d.coolant, 110, 125], ['IAT', d.iat, 60, 80]].forEach(([name, v, warnAt, top2], i) => {
            const Lf = i === 0 ? bR : line(x0 + i * (tw + g), yM2), Rf = i === 2 ? cR : line(x0 + i * (tw + g) + tw, yM2);
            const b = gpanel(cv, Lf, Rf, yM2, bot, RED), v0 = v; v = G.isNum(v0) ? G.smooth('qm.m.t' + i, v0, 8) : v0;
            const ok = G.isNum(v);
            const st = !ok ? 'NO DATA' : v >= warnAt ? 'HOT' : v < 50 && name !== 'IAT' ? 'COLD' : 'OK';
            tileM(cv, G, b, {
                label: name, value: ok ? G.fmt(o.T(v), 0) : '--', unit: o.tU,
                state: st, stateColour: !ok ? MZ.dim : v >= warnAt ? RED : st === 'COLD' ? MZ.cyan : MZ.green,
                colour: ok && v >= warnAt ? RED : MZ.white, level: ok ? v / top2 : null, sweep: SW,
                barColour: !ok ? null : v >= warnAt ? RED : st === 'COLD' ? MZ.cyan : MZ.blue,
            });
        });
    }
    if (full) cv.xf();
}

/** M Sport G-force card inside the slab b: label / value / peak against the slanted edge, target meter at the right */
function gCardM(cv, G, d, b) {
    const gl = G.isNum(d.gLat) ? G.smooth('qm.glat', d.gLat) : 0, gn = G.isNum(d.gLong) ? G.smooth('qm.glong', d.gLong) : 0;
    const gm = Math.min(1.5, Math.hypot(gl, gn));
    if (G.isNum(d.gLat)) gPeak = Math.max(gPeak, gm);
    const h = b.h, r = Math.min(Math.round(h * 0.33), Math.round(b.w * 0.21)), mx = b.R(0) - r - 30, my = b.y + h / 2 + 8;
    const maxX = mx - r - 22;
    put(cv, b, 'G-FORCE', b.y + 46, 24, MZ.dim, { spacing: 0.25, pad: 24, maxX });
    const gW = cv.textWidth('G', 32, { font: 'bold' }) + 10;
    const v = put(cv, b, hold('d.g', G.isNum(d.gLat) ? G.fmt(gm, 2) : '--'), b.y + 130, 80, MZ.white, { font: 'num', pad: 24, maxX: maxX - gW });
    cv.text('G', v[2] + v[0] + 8, b.y + 130, 32, MZ.white, { font: 'bold' });
    if (gPeak > 0) put(cv, b, 'PEAK ' + G.fmt(gPeak, 2), b.y + 172, 22, MZ.dim, { spacing: 0.2, pad: 24, maxX });
    cv.arc(mx, my, r - 3, r, 0, 360, MZ.red);
    cv.arc(mx, my, r - 8, r + 6, 0, 360, rgbA(MZ.red, 40));
    cv.arc(mx, my, Math.round(r * 0.66) - 1, Math.round(r * 0.66) + 1, 0, 360, [150, 160, 180, 150]);
    cv.arc(mx, my, Math.round(r * 0.34) - 2, Math.round(r * 0.34), 0, 360, MZ.cyan);
    cv.stroke([[mx - r - 12, my], [mx + r + 12, my]], 1.5, [150, 160, 180, 110]);
    cv.stroke([[mx, my - r - 12], [mx, my + r + 12]], 1.5, [150, 160, 180, 110]);
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([a, c]) => cv.stroke([[mx + a * (r - 16), my + c * (r - 16)], [mx + a * (r + 12), my + c * (r + 12)]], 4, MZ.red));
    const px = mx + G.clamp(gl / 1.5, -1, 1) * (r - 10), py = my - G.clamp(gn / 1.5, -1, 1) * (r - 10);
    cv.circle(px, py, 20, rgbA(MZ.cyan, 50));
    cv.circle(px, py, 13, rgbA(MZ.cyan, 120));
    cv.circle(px, py, 8, '#ffffff');
}

module.exports = { registerTheme, drawQm, drawRails, drawBrand, QM_GOLD, QM_MSPORT, toggleRight, hitRight, rightIsXdrive };

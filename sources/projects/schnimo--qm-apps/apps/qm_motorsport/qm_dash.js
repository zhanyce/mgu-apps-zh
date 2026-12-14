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
function registerTheme(themes) { themes.THEMES.qm_gold = QM_GOLD; }

const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f', ORANGE = '#ff7a1a', DIM = '#9ea2a9', TRACK = '#24272c', GREEN = '#3ddc84';
const SK = 0.58;   // slant of the LED segments (tan 30 deg), as in the design

/** A slanted segment (parallelogram) w x h at x, y (top-left of its foot). */
function seg(cv, x, y, w, h, c) { const s = h * SK; cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], c); }
/** Lit colour by position along a scale: cream, gold, orange, red. */
function ledColour(f) { return f > 0.85 ? RED : f > 0.7 ? ORANGE : f > 0.35 ? GOLD : CREAM; }

/** Panel with the design's cut corners (top right, bottom left) and the short gold edge at the top left. */
function panel(cv, G, x, y, w, h, c) {
    const k = c || 22;
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fill([[x, y], [x + w - k, y], [x + w - k + 2, y + 2], [x, y + 2]], '#1f2226');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function label(cv, s, x, y, c) { return cv.text(s, x, y, 18, c || DIM, { font: 'bold', spacing: 0.3 }); }

/** Carbon-fibre background and the faint gold stripe, drawn once per size into a cached layer. */
function background(cv, G, W, H) {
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
    if (Date.now() - h.t < 250) return h.v;
    h.t = Date.now(); h.v.push(v == null ? null : v); if (h.v.length > 60) h.v.shift();
    return h.v;
}
function spark(cv, G, vals, x, y, w, h, c) {
    const ok = vals.filter(G.isNum); if (ok.length < 2) return;
    let lo = Math.min.apply(null, ok), hi = Math.max.apply(null, ok); if (hi - lo < 1e-6) { hi += 0.5; lo -= 0.5; }
    const pts = [];
    vals.forEach((v, i) => { if (G.isNum(v)) pts.push([x + i * w / 59, y + h - (v - lo) / (hi - lo) * h]); });
    cv.polyline(pts, 2.5, c);
}

/** Tile: label, status dot + word, big value + unit, sparkline under it. */
function tile(cv, G, x, y, w, h, o) {
    panel(cv, G, x, y, w, h);
    if (w < 150) {     // narrow (beside the page menu): smaller type, the state as a dot
        cv.text(o.label, x + 12, y + 26, 13, DIM, { font: 'bold', spacing: 0.2 });
        if (o.state) cv.circle(x + w - 14, y + 21, 5, o.stateColour);
        const vw = cv.text(o.value, x + 12, y + 72, 40, o.colour || CREAM, { font: 'num' });
        if (o.unit && vw + 30 < w) cv.text(o.unit, x + 16 + vw, y + 72, 15, DIM, { font: 'bold' });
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

function drawQm(cv, t, d, o) {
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
        cv.xf(pl.scale, left * pl.scale, pl.oy);           // iDrive 8: the surface starts at the area's left edge (x 0)
    }
    const dx = W - 1600, B = G.BOTTOM + ext;
    background(cv, G, W, B - T0 + 8);

    /* ---- shift lights, full width ---- */
    const rpm = G.isNum(d.rpm) ? G.smooth('qm.rpm', d.rpm) : null;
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
    cv.text(bs == null ? '--' : G.fmt(bs, o.pDec), lx + 20, ny, 100, hot ? RED : GOLD, { font: 'num' });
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
    for (let i = 4; i >= 1; i--) cv.circle(cx, cy, R + 10 + i * 6, [245, 184, 20, 6]);
    cv.circle(cx, cy, R + 6, '#0f1114');
    cv.arc(cx, cy, R - 2, R + 14, A0, A1, '#1e2126');
    cv.arc(cx, cy, R - 2, R + 14, ang(o.red), A1, G.withAlpha(RED, 0.55));
    if (rpm != null && rpm > 0) {
        cv.arc(cx, cy, R - 10, R + 22, A0, ang(rpm), [245, 184, 20, 40]);
        cv.arc(cx, cy, R - 2, R + 14, A0, ang(rpm), rpm >= o.red ? RED : GOLD);
    }
    for (let v = 0; v <= o.max; v += 250) {
        const a = ang(v) * Math.PI / 180, major = v % 1000 === 0, hotV = v >= o.red;
        const r1 = R - (major ? 34 : 22), r2 = R - 10;
        cv.line(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1, cx + Math.sin(a) * r2, cy - Math.cos(a) * r2, major ? 4 : 2, hotV ? RED : major ? CREAM : '#5a5e66');
        if (major) { const rt = R - 58; cv.text(String(v / 1000), cx + Math.sin(a) * rt, cy - Math.cos(a) * rt + 10, 28, hotV ? RED : '#d9d5cc', { align: 'center', font: 'bold' }); }
    }
    if (rpm != null) {
        const a = ang(rpm) * Math.PI / 180, x0 = cx + Math.sin(a) * 60, y0 = cy - Math.cos(a) * 60, x1 = cx + Math.sin(a) * (R - 6), y1 = cy - Math.cos(a) * (R - 6);
        cv.line(x0, y0, x1, y1, 11, [255, 255, 255, 40]);
        cv.line(x0, y0, x1, y1, 5, '#ffffff');
    }
    cv.circle(cx, cy, 104, '#0b0c0e');
    cv.arc(cx, cy, 103, 106, 0, 360, '#2a2d33');
    const gr = o.gearText(d), gs = gr ? (gr.num || gr.letter) : '-';
    cv.text(gs, cx + 3, cy + 54, 156, [245, 184, 20, 60], { align: 'center', font: 'gear' });
    cv.text(gs, cx, cy + 50, 150, GOLD, { align: 'center', font: 'gear' });
    cv.text('GEAR', cx, cy + 84, 16, DIM, { align: 'center', font: 'bold', spacing: 0.4 });
    // the rpm number inside the dial, in the open part at the bottom (between 0 and the top of the scale)
    cv.text(rpm == null ? '--' : G.fmt(Math.round(rpm / 10) * 10, 0), cx, cy + R - 30, 46, CREAM, { align: 'center', font: 'num' });
    cv.text('RPM', cx, cy + R - 8, 14, DIM, { align: 'center', font: 'bold', spacing: 0.4 });

    /* ---- right: speed, g-force, temperatures ---- */
    const spW = 260 + Math.round(dx * 0.1);
    panel(cv, G, rx, top, spW, topH);
    label(cv, 'SPEED', rx + 22, top + 34);
    const spd = o.V(d.speed);
    cv.text(spd == null ? '--' : G.fmt(spd, 0), rx + 20, top + 172 + Math.round(ext * 0.3), 112, CREAM, { font: 'num' });
    cv.text(o.vU.toUpperCase(), rx + 22, top + topH - 26, 18, DIM, { font: 'bold', spacing: 0.3 });

    const gx = rx + spW + 16, gw = rx + rw - gx;
    panel(cv, G, gx, top, gw, topH);
    const mr = Math.min(92 + Math.round(ext * 0.2), Math.round((topH - 50) / 2)), mx = gx + 28 + mr, my = top + Math.round(topH / 2);
    cv.circle(mx, my, mr, '#0e1013');
    cv.arc(mx, my, mr - 2, mr, 0, 360, '#2a2d33');
    cv.arc(mx, my, Math.round(mr * 0.65), Math.round(mr * 0.65) + 2, 0, 360, TRACK); cv.arc(mx, my, Math.round(mr * 0.33), Math.round(mr * 0.33) + 2, 0, 360, TRACK);
    cv.fillRect(mx - mr, my - 1, mr * 2, 2, TRACK); cv.fillRect(mx - 1, my - mr, 2, mr * 2, TRACK);
    const gl = G.isNum(d.gLat) ? G.smooth('qm.glat', d.gLat) : 0, gn = G.isNum(d.gLong) ? G.smooth('qm.glong', d.gLong) : 0;
    const gm = Math.min(1.5, Math.hypot(gl, gn)), px = mx + G.clamp(gl / 1.5, -1, 1) * (mr - 12), py = my - G.clamp(gn / 1.5, -1, 1) * (mr - 12);
    if (G.isNum(d.gLat)) {
        cv.line(mx, my, px, py, 2, [245, 184, 20, 120]);
        cv.circle(px, py, 18, [245, 184, 20, 50]); cv.circle(px, py, 11, GOLD);
    }
    if (G.isNum(d.gLat)) gPeak = Math.max(gPeak, gm);
    const gtx = mx + mr + 32;
    label(cv, 'G-FORCE', gtx, my - 48);
    cv.text(G.isNum(d.gLat) ? G.fmt(gm, 2) : '--', gtx - 2, my + 30, 72, CREAM, { font: 'num' });
    if (gPeak > 0) cv.text('PEAK ' + G.fmt(gPeak, 2), gtx, my + 66, 16, DIM, { font: 'bold', spacing: 0.2 });

    const tw = (rw - 2 * 16) / 3;
    [['OIL', d.oil, 120], ['COOLANT', d.coolant, 110], ['IAT', d.iat, 60]].forEach(([name, v, warnAt], i) => {
        const ok = G.isNum(v);
        tile(cv, G, rx + i * (tw + 16), mid, tw, tileH, {
            label: name, value: ok ? G.fmt(o.T(v), 0) : '--', unit: o.tU,
            state: !ok ? 'NO DATA' : v >= warnAt ? 'HOT' : v < 50 && name !== 'IAT' ? 'COLD' : 'OK',
            stateColour: !ok ? DIM : v >= warnAt ? RED : v < 50 && name !== 'IAT' ? '#5aa9ff' : GREEN,
            colour: ok && v >= warnAt ? RED : CREAM, hist: sample(name, v),
        });
    });

    /* ---- footer: throttle and braking bars ---- */
    const fy = bot + 18;
    const bar = (lbl, x, w, f, c, txt) => {
        label(cv, lbl, x, fy + 14);
        const bx = x + 108, bw = w - 108 - 70, n = 30, g = 4, sw2 = (bw - g * (n - 1)) / n;
        for (let i = 0; i < n; i++) seg(cv, bx + i * (sw2 + g), fy, sw2, 14, f != null && i < Math.round(f * n) ? c : TRACK);
        cv.text(txt, x + w, fy + 16, 26, CREAM, { align: 'right', font: 'num' });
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
            c.fillRect(0, 0, w, h, '#0b0c0e');
            for (let i = -h; i < w; i += 8) { c.line(i, h, i + h, 0, 2.5, [255, 255, 255, 8]); c.line(i + 4, 0, i + 4 + h, h, 2.5, [0, 0, 0, 70]); }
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
        cv.quad([[x - mw + 6, y + 5], [x + 2, y + 5], [x - 1, y + 9], [x - mw + 3, y + 9]], GOLD);
        const qw = cv.text('QUEENSLAND', x - mw - 14, y, 22, CREAM, { align: 'right', font: 'bold', spacing: 0.15 });
        ex0 = x - mw - 14 - qw - 12;
    }
    // the Queensland Motorsport badge in front
    const em = require('./qm_art').get('badge40'), ex = ex0 - (em ? em.w : 0);
    if (em) {
        // GPU renderer (a Recorder): a registered pixel image drawn by id; software canvas: blitted
        if (typeof cv.image === 'function') {
            // the image op draws without blending: pre-mix the emblem over the header's colour (theme bg + 7 % white)
            const { rgba } = require('./kit/canvas'), b = rgba(t.bg || '#0b0c0e'), hb = [0, 1, 2].map((i) => Math.round(b[i] + (255 - b[i]) * 0.07)), key = hb.join();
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

module.exports = { registerTheme, drawQm, drawRails, drawBrand, QM_GOLD };

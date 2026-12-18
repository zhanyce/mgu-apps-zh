'use strict';
/**
 * qm_live.js - the Queensland Motorsport "Live view" page: QM's own drawings of the turbo and the intake manifold,
 * moving with the car (in place of the old Engine page). Two tabs, so the app doesn't grow a page per picture:
 *
 *   TURBO  the turbo with its compressor wheel turning with boost and rpm, the wastegate arm swinging 0..100 %,
 *          boost against target, intake air, lambda, rpm and throttle around it
 *   PORT   the intake manifold with the six port injectors firing in order (1-5-3-6-2-4), the injector check,
 *          low and high pressure fuel
 *
 * What the car gives is shown as it is. Three things are not read from the car and are marked so: the turbo's shaft
 * speed (CALC: from the pressure ratio), the wastegate position (EST: worked out from boost against target and the
 * throttle) and the port injection (duty, ethanol,
 * the injector check), which needs the port-injection controller's data (MHD + ReFlex): until it is there, the
 * injectors stand still and the check reads NO DATA. Demo mode shows everything moving.
 *
 *   drawLive(cv, t, d, st, G, L, o)
 *     d   the car's values (boost, boostTarget, iat, lambda, rpm, throttle, lpfp, hpfp; null = none)
 *     st  this page's state, kept by main.js between frames ({ tab: 'turbo' | 'port' })
 *     L   { W (width), bottom, offX } on the full-screen layout (as qm_exhaust.js)
 *     o   { P, pU, pDec, T, tU, baro, demo, port, portFitted } units, outside air (kPa), demo mode, the port injection
 *         data if any, whether the car has a port injection kit (Settings: Port injection; without one the Port tab
 *         says so and shows the direct injection side); sensorFaults = { codes, at, ago } from the last fault scan
 *         port = { duty (%), ethanol (%), faults: [cylinders with an open / short circuit] }
 */
const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f', DIM = '#9ea2a9', TRACK = '#24272c', GREEN = '#3ddc84', CYAN = '#22d3ee', ORANGE = '#ff7a1a';
const PANEL = '#15171b', SK = 0.25;
const ID = 0x514e00;          // pixel image ids: +0 turbo, +1 manifold, +0x10 wheel, +0x20 wheel blurred, +0x30 arm
const ORDER = [1, 5, 3, 6, 2, 4];

let OFFX = 0;
const isNum = (v) => typeof v === 'number' && isFinite(v);
// bars glide to a new value instead of jumping (the kit's spring, quick)
const SM = (k, v) => require('./kit/gauges').smooth(k, v, 12);
const hold = require('./qm_hold').txt;      // steady numbers: digits change at most every 200 ms (bars stay live)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (v, d) => (isNum(v) ? v.toFixed(d) : '--');

function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], PANEL);
    cv.fillRect(x, y, 96, 3, GOLD);
}
function label(cv, s, x, y, c) { return cv.text(s, x, y, 17, c || DIM, { font: 'bold', spacing: 0.3 }); }
function chip(cv, text, x, y, c) {
    const w = cv.textWidth(text, 13, { font: 'bold', spacing: 0.2 }) + 20;
    cv.quad([[x - w + 5, y], [x, y], [x - 5, y + 22], [x - w, y + 22]], c === GOLD ? [245, 184, 20, 40] : c === CYAN ? [34, 211, 238, 36] : [255, 122, 26, 40]);
    cv.text(text, x - w / 2, y + 16, 13, c, { align: 'center', font: 'bold', spacing: 0.2 });
}
/** A value card: label, the value big with its unit, a line under it; bar = 0..1 (or null) under the value. */
function card(cv, x, y, w, h, o) {
    panel(cv, x, y, w, h);
    const hasBar = o.bar != null || o.center != null;
    let lw = label(cv, o.label, x + 20, y + (h < 125 ? 28 : 32));
    if (o.tag) { const tw = cv.textWidth(o.tag, 13, { font: 'bold', spacing: 0.2 }) + 20; chip(cv, o.tag, x + 20 + lw + 10 + tw, y + (h < 125 ? 11 : 15), o.tagColor || GOLD); lw += tw + 10; }
    let vy, by, vs;
    if (h < 125) {
        // compact (four to a column): the line under it goes right of the label
        by = y + h - 14; vy = hasBar ? by - 9 : y + h - 16; vs = Math.max(30, Math.min(46, vy - y - 40));
        if (o.sub) {
            const room = w - 40 - lw - 14;
            let sub = o.sub;
            while (sub.length > 4 && cv.textWidth(sub, 14) > room) sub = sub.slice(0, -2);
            if (sub !== o.sub) sub = sub.replace(/\s*\S?$/, '') + '…';
            if (room > 40) cv.text(sub, x + w - 20, y + 28, 14, o.subColor || DIM, { align: 'right' });
        }
    } else {
        // from the bottom up: the line under it, the bar, the value (as big as the room between label and bar allows)
        const subY = y + h - 13;
        by = subY - (o.sub ? 24 : 4) - 6; vy = hasBar ? by - 12 : subY - (o.sub ? 26 : 6);
        vs = Math.max(34, Math.min(62, vy - (y + 40)));
        if (o.sub) cv.text(o.sub, x + 20, subY, 15, o.subColor || DIM);
    }
    const vw = cv.text(hold('lv.' + o.label + '.' + Math.round(x) + '.' + Math.round(y), o.value), x + 20, vy, vs, o.color || CREAM, { font: 'num' });
    if (o.unit) cv.text(o.unit, x + 26 + vw, vy, Math.min(20, vs * 0.42), DIM, { font: 'bold' });
    if (o.side) cv.text(o.side, x + w - 20, vy, Math.min(26, vs * 0.6), o.sideColor || CREAM, { align: 'right', font: 'num' });
    if (hasBar) {
        const bx = x + 20, bw = w - 40, bh = h < 125 ? 5 : 6;
        cv.fillRect(bx, by, bw, bh, TRACK);
        if (o.center != null) {     // centred bar: -1..1 from the middle
            const m = bx + bw / 2, e = SM('live.c.' + o.label, clamp(o.center, -1, 1)) * bw / 2;
            cv.fillRect(Math.min(m, m + e), by, Math.max(2, Math.abs(e)), bh, o.barColor || GOLD);
            cv.fillRect(m - 1, by - 4, 2, bh + 8, CREAM);
        } else if (isNum(o.bar)) cv.fillRect(bx, by, Math.max(2, SM('live.b.' + o.label, clamp(o.bar, 0, 1)) * bw), bh, o.barColor || GOLD);
    }
}

/* ---- the pictures (GPU: sent once by id; software: drawn) ---- */
const sent = {};
function pic(cv, id, key, a, x, y, w, h) {
    let art;
    try { art = require('./qm_live_art'); } catch (e) { return false; }
    const p = art.pic(key, a);
    if (!p) return false;
    if (typeof cv.image === 'function') {
        if (!sent[id]) { require('./kit/record').setImage(ID + id, p.w, p.h, p.d); sent[id] = true; }
        cv.image(ID + id, x, y, w, h);
        return true;
    }
    if (typeof cv.drawImage === 'function') { cv.drawImage(p.d, p.w, p.h, x, y, w, h); return true; }
    return false;
}
function artOf() { try { return require('./qm_live_art'); } catch (e) { return null; } }
/** Fit a base of bw x bh in the box: { x, y, k }. */
function fit(bw, bh, x, y, w, h) { const k = Math.min(w / bw, h / bh); return { x: x + (w - bw * k) / 2, y: y + (h - bh * k) / 2, k }; }

/** The wastegate's position worked out from what the car gives (EST): shut while boost builds to its target,
 * a little open holding it, wide open off boost (the electric wastegate opens at light load). */
function wgEstimate(d) {
    const b = d.boost, tg = d.boostTarget, th = d.throttle;
    if (!isNum(b)) return null;
    if (b < 0.12 && !(isNum(th) && th > 35)) return 70;
    if (isNum(tg) && tg - b > 0.12) return 0;
    if (isNum(tg)) return clamp(12 + (b - tg) * 160 + (isNum(th) && th < 60 ? 15 : 0), 0, 100);
    return clamp(10 + b * 4, 0, 40);
}

function tabs(cv, st, x, y) {
    const items = [['TURBO', 'turbo'], ['PORT', 'port']], bw = 112, h = 32;
    items.forEach((it, i) => {
        const on = st.tab === it[1], xx = x + i * (bw + 12);
        cv.quad([[xx + 8, y], [xx + bw + 8, y], [xx + bw, y + h], [xx, y + h]], on ? GOLD : TRACK);
        cv.text(it[0], xx + bw / 2 + 4, y + 22, 15, on ? '#111111' : CREAM, { align: 'center', font: 'bold', spacing: 0.25 });
        if (typeof cv.target === 'function') cv.target(xx + OFFX, y, bw + 8, h, () => { st.tab = it[1]; }, 'live.tab.' + it[1], 6, 8, null, on);
    });
}
/** A leader: a small QM tag (the cards' cut corner and coloured strip) placed near its point on the picture,
 * (dx, dy) from it, kept inside the box, with a line from the tag's nearest side to the point. */
function leader(cv, ax, ay, dx, dy, lab, val0, c, box, bend) {
    const val = hold('lv.tag.' + lab, val0);
    const w = Math.max(cv.textWidth(lab, 12, { font: 'bold', spacing: 0.2 }) + 14, cv.textWidth(val, 22, { font: 'num' })) + 28, h = 50, k = 10;
    const x = clamp(ax + dx, box.x + 2, box.x + box.w - w - 2), y = clamp(ay + dy, box.y + 2, box.y + box.h - h - 2);
    // the line leaves from the side facing the point
    const ex = ax < x ? x : ax > x + w ? x + w : clamp(ax, x + 12, x + w - 12);
    let ey = ay < y ? y : ay > y + h ? y + h : clamp(ay, y + 10, y + h - 10);
    if (bend && (ex === x || ex === x + w)) ey = y + h / 2;     // the elbow leaves from the side's middle
    // bend: level out of the tag, then a 45° drop onto the point (a callout's elbow); else one straight line
    const lc = [c[0], c[1], c[2], 235], halo = [2, 6, 14, 170], run = Math.abs(ay - ey), kx = ax - Math.sign(ax - ex) * run;
    if (bend && (ex === x || ex === x + w) && run > 4 && (kx - ex) * (ax - ex) > 0 && Math.abs(kx - ex) > 12) {
        cv.polyline([[ex, ey], [kx, ey], [ax, ay]], 4.6, halo);
        cv.polyline([[ex, ey], [kx, ey], [ax, ay]], 2, lc);
    } else { cv.line(ex, ey, ax, ay, 4.6, halo); cv.line(ex, ey, ax, ay, 2, lc); }
    // the point: a dark ring, a white rim, the colour in the middle (reads on chrome and copper alike)
    cv.circle(ax, ay, 7, [4, 8, 16, 230]);
    cv.circle(ax, ay, 5.2, [255, 255, 255, 235]);
    cv.circle(ax, ay, 3.6, c);
    // the tag as a card lifted off the picture: a soft shadow under it, deep-blue glass, an outline in its colour,
    // the M stripe along the top
    const shape = (o, g) => [[x + o - g, y + o - g], [x + w - k + o + g, y + o - g], [x + w + o + g, y + k + o - g], [x + w + o + g, y + h + o + g], [x + k + o - g, y + h + o + g], [x + o - g, y + h - k + o + g]];
    cv.fill(shape(6, 3), [0, 0, 0, 70]);
    cv.fill(shape(4, 0), [0, 0, 0, 130]);
    const pts = shape(0, 0);
    cv.fill(pts, [10, 17, 36, 248]);
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h * 0.48], [x, y + h * 0.48]], [24, 42, 82, 150]);
    cv.stroke(pts.concat([pts[0]]), 1.5, [255, 43, 61, 220]);     // every card's outline in M red
    const seg = (x0, len, col) => cv.quad([[x0 + 2, y], [x0 + len + 2, y], [x0 + len, y + 3], [x0, y + 3]], col);
    seg(x + 8, Math.min(30, w - k - 34), [47, 116, 255, 255]); seg(x + Math.min(30, w - k - 34) + 12, 7, [122, 72, 214, 255]); seg(x + Math.min(30, w - k - 34) + 21, 10, [255, 43, 61, 255]);
    // the label with a dot in the line's colour (which point it is), the value under it
    cv.circle(x + 17, y + 15.5, 4, c);
    cv.text(lab, x + 27, y + 20, 12, '#c3cee0', { font: 'bold', spacing: 0.2 });
    cv.text(val, x + 13, y + 43, 22, '#ffffff', { font: 'num' });
}

/* ---------------- TURBO ---------------- */
/** Pressure ratio across the compressor: (boost + outside air) / outside air (boost in bar over it, baro in kPa). */
function pressureRatio(boost, baro) { return isNum(boost) ? (boost * 100 + (baro || 101.3)) / (baro || 101.3) : null; }
/** The turbo's shaft speed worked out from the pressure ratio (CALC, not measured): the pressure a compressor makes
 * goes with its tip speed squared, PR^0.286 - 1 ~ N^2, scaled for a B58-size turbo (about 186 000 rpm at 2.35 : 1),
 * corrected for the air's temperature going in. */
function turboSpeed(pr, ambient, rpm) {
    if (!isNum(pr) || !(rpm > 500)) return null;
    const t1 = (isNum(ambient) ? ambient : 20) + 273.15;
    return Math.max(25000, 354000 * Math.sqrt(Math.max(0, Math.pow(pr, 0.2857) - 1)) * Math.sqrt(t1 / 298));
}
function phaseOf(d) {
    const b = d.boost, tg = d.boostTarget, rpm = d.rpm;
    if (!(rpm > 400)) return ['ENGINE OFF', DIM];
    if (!isNum(b)) return ['NO BOOST DATA', DIM];
    if (b < 0.1) return ['OFF BOOST', DIM];
    if (isNum(tg) && tg - b > 0.15) return ['SPOOLING', ORANGE];
    return ['ON BOOST', GOLD];
}
/* the hot side's glow: the same recolour qm_live_art's heat steps were made with, for the wastegate arm's pictures
 * (drawn over the heat, so they must glow alike): copper-coloured metal takes a blackbody colour by its brightness */
const armHot = {};
function heatPx(src, lv, ramp) {
    const s = lv[0], kb = lv[1], d = new Uint8Array(src.length);
    for (let o = 0; o < src.length; o += 4) {
        const R = src[o], G = src[o + 1], B = src[o + 2], lum = 0.3 * R + 0.59 * G + 0.11 * B;
        const m = clamp(((R - B) - 5) / 16, 0, 1) * clamp((lum - 35) / 30, 0, 1), w = s * m;
        d[o + 3] = 255;
        if (w <= 0) { d[o] = R; d[o + 1] = G; d[o + 2] = B; continue; }
        const tt = clamp(lum / 255 * kb, 0, 1);
        let j = 1; while (j < ramp.length - 1 && ramp[j][0] < tt) j++;
        const A = ramp[j - 1], Z = ramp[j], f = clamp((tt - A[0]) / ((Z[0] - A[0]) || 1), 0, 1);
        for (let c = 0; c < 3; c++) d[o + c] = Math.round(src[o + c] * (1 - w) + (A[c + 1] + (Z[c + 1] - A[c + 1]) * f) * w);
    }
    return d;
}
/** The exhaust side's heat, 0..4 (worked out: no exhaust temperature from the car): load (boost, revs) heats it over
 * seconds and it cools slower, as the metal does; idling warm it just shows. */
function heatOf(d, st, dt) {
    const run = d.rpm > 400, b = isNum(d.boost) ? Math.max(0, d.boost) : 0;
    const want = !run ? 0 : clamp(0.6 + (d.rpm / 7000) * 1.2 + b * 2.2, 0, 4);
    const h = isNum(st.heat) ? st.heat : want;
    st.heat = h + (want - h) * Math.min(1, dt * (want > h ? 0.35 : 0.08));
    return st.heat;
}
/* the flow: dots running along a path (base px), faded in and out at its ends */
function along(path, f) {
    let L = 0; const seg = [];
    for (let i = 1; i < path.length; i++) { const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(l); L += l; }
    let r = f * L;
    for (let i = 0; i < seg.length; i++) {
        if (r <= seg[i] || i === seg.length - 1) { const q = seg[i] ? Math.min(1, r / seg[i]) : 0, A = path[i], B = path[i + 1]; return [A[0] + (B[0] - A[0]) * q, A[1] + (B[1] - A[1]) * q, B[0] - A[0], B[1] - A[1]]; }
        r -= seg[i];
    }
    return [path[0][0], path[0][1], 1, 0];
}
function stream(cv, F, path, n, ph, rgb, size, a, tail) {
    for (let i = 0; i < n; i++) {
        const f = (ph + i / n) % 1, p = along(path, f), fade = Math.sin(Math.PI * f) * a;
        if (fade < 0.04) continue;
        const x = F.x + p[0] * F.k, y = F.y + p[1] * F.k, dl = Math.hypot(p[2], p[3]) || 1, ux = p[2] / dl, uy = p[3] / dl, r = size * F.k;
        cv.circle(x, y, r * 2.8, rgb.concat(Math.round(55 * fade)));
        if (tail) {
            cv.line(x - ux * r * tail * 2, y - uy * r * tail * 2, x - ux * r * tail, y - uy * r * tail, r * 0.9, rgb.concat(Math.round(70 * fade)));
            cv.line(x - ux * r * tail, y - uy * r * tail, x, y, r * 1.5, rgb.concat(Math.round(160 * fade)));
        }
        cv.circle(x, y, r, rgb.concat(Math.round(255 * fade)));
        cv.circle(x, y, r * 0.5, [255, 255, 240, Math.round(200 * fade)]);
    }
}
function drawFlow(cv, F, fl, d, st, wg, heat) {
    if (!fl || !(d.rpm > 400)) return;
    const b = isNum(d.boost) ? Math.max(0, d.boost) : 0, ph = st.flow;
    // air in: drawn into the compressor's eye, turning with the wheel as it goes
    const I = fl.intake, cx = I[0][0], cy = I[0][1], an = I[3] * Math.PI / 180, ca = Math.cos(an), sa = Math.sin(an);
    const P = (f, th) => {      // a point on its way in: from round the inlet, in front of it, to the eye
        const rr = 1.55 - 1.4 * f, u = Math.cos(th) * rr, v = Math.sin(th) * rr;
        return [F.x + (cx + (ca * I[1] * u - sa * I[2] * v) - 45 * (1 - f) * (1 - f)) * F.k, F.y + (cy + (sa * I[1] * u + ca * I[2] * v) + 18 * (1 - f) * (1 - f)) * F.k];
    };
    for (let i = 0; i < 10; i++) {
        const f = (ph * 0.9 + i / 10) % 1, th = i * 2.399 + f * 1.8, f0 = Math.max(0, f - 0.12);
        const al = Math.min(1, f * 4) * Math.min(1, (1 - f) * 3);
        const a = P(f0, i * 2.399 + f0 * 1.8), q = P(f, th);
        cv.line(a[0], a[1], q[0], q[1], 4 * F.k, [170, 215, 255, Math.round(130 * al)]);
        cv.circle(q[0], q[1], 4 * F.k, [215, 238, 255, Math.round(240 * al)]);
    }
    // charge air on to the intercooler: cyan, warmer (gold) the hotter it comes out
    const hot = isNum(d.iat) ? clamp((d.iat - 30) / 40, 0, 1) : 0;
    const cc = [Math.round(34 + (245 - 34) * hot), Math.round(211 + (184 - 211) * hot), Math.round(238 + (20 - 238) * hot)];
    stream(cv, F, fl.charge, 8, ph * 1.3, cc, 4.6, 0.6 + Math.min(0.4, b), 3);
    // exhaust in from the manifold's runners, out through the turbine; what the wastegate lets by goes round it
    const ec = heat > 2.5 ? [255, 236, 160] : [255, 196, 90];       // hot gas: brighter than the metal it runs in
    fl.ex.forEach((p, k) => stream(cv, F, p, 5, ph * 1.1 + k * 0.29, ec, 4.4, 1, 3));
    const open = isNum(wg) ? wg / 100 : 0.3;
    stream(cv, F, fl.out, 5, ph * 1.2, [255, 214, 130], 5 * (1 - open * 0.4), 0.9 * (1 - open * 0.5), 3);
    if (open > 0.05) stream(cv, F, fl.bypass, 5, ph * 1.25 + 0.5, [255, 170, 80], 4.2, Math.min(1, open * 1.8), 3);
}
function drawTurbo(cv, t, d, st, o, box, cols) {
    const art = artOf(), now = t;
    const dt = clamp(now - (st.tT || now), 0, 0.2); st.tT = now;
    const pr = pressureRatio(d.boost, o.baro), N = turboSpeed(pr, d.ambient, d.rpm);
    // the wheel: how fast it turns on screen (blades a second, eased like a turbo spooling); a turbo is far too fast to
    // show, so running it is a blur that drifts round, harder with boost; stopped (or slowing to a stop) the blades show
    const want = isNum(N) ? 4 + N / 9000 : 0;
    st.vr = isNum(st.vr) ? st.vr + (want - st.vr) * Math.min(1, dt * (want > st.vr ? 2.5 : 0.7)) : want;
    if (st.vr < 0.05 && want === 0) st.vr = 0;
    const set = st.vr < 1.2 ? 0 : st.vr < 19 ? 1 : 2;
    // st.wheel in turns; the wheel's pictures are one blade's turn (9 alike blades): at most 0.3 (blurred) / 0.2 (sharp)
    // of a blade's spacing per frame, under half, or it would seem to run backwards
    st.wheel = ((st.wheel || 0) + Math.min(st.vr * dt, set ? 0.3 : 0.2) / 9) % 1;
    // the flow's clock: faster with revs and boost
    st.flow = ((st.flow || 0) + dt * (d.rpm > 400 ? 0.18 + d.rpm / 9000 + (isNum(d.boost) ? Math.max(0, d.boost) : 0) * 0.5 : 0)) % 1;
    const heat = heatOf(d, st, dt), hl = Math.round(heat);
    const wgT = wgEstimate(d);
    st.wg = isNum(wgT) ? (isNum(st.wg) ? st.wg + (wgT - st.wg) * Math.min(1, dt * 5) : wgT) : null;
    let F = null;
    if (art) {
        const T = art.turbo, base = T.base;
        F = fit(base.w, base.h, box.x + 110, box.y, box.w - 220, box.h);
        const k = F.k;
        if (pic(cv, 0, 'tb', base, F.x, F.y, base.w * k, base.h * k)) {
            const H = T.heat;
            if (H && hl > 0) pic(cv, 0x50 + hl - 1, 'th' + hl, H.levels[hl - 1], F.x + H.x * k, F.y + H.y * k, H.w * k, H.h * k);
            const W = T.wheel, list = set === 2 ? (W.blur2 || W.blur) : set === 1 ? W.blur : W.frames, n = list.length,
                i = Math.floor(((st.wheel * 9) % 1) * n) % n;     // each set: one blade's turn (the 9 blades are alike)
            pic(cv, (set === 2 ? 0x40 : set === 1 ? 0x20 : 0x60) + i, (set === 2 ? 'twc' : set === 1 ? 'twb' : 'tw') + i, list[i], F.x + W.x * k, F.y + W.y * k, W.w * k, W.h * k);
            const A = T.arm, ai = Math.round(clamp(isNum(st.wg) ? st.wg : 0, 0, 100) / 10);
            if (H && hl > 0 && (typeof cv.image === 'function' || typeof cv.drawImage === 'function')) {
                // the arm glowing like the housing under it: worked out once per position and step, sent as one picture
                const key = ai + ':' + hl, art2 = require('./qm_live_art');
                if (!armHot[key]) { const p = art2.pic('ta' + ai, A.frames[ai]); if (p) armHot[key] = heatPx(p.d, H.lv[hl - 1], H.ramp); }
                if (armHot[key] && typeof cv.image === 'function') {
                    if (st.armKey !== key) { require('./kit/record').setImage(ID + 0x3f, A.w, A.h, armHot[key]); st.armKey = key; }
                    cv.image(ID + 0x3f, F.x + A.x * k, F.y + A.y * k, A.w * k, A.h * k);
                } else if (armHot[key]) cv.drawImage(armHot[key], A.w, A.h, F.x + A.x * k, F.y + A.y * k, A.w * k, A.h * k);
            } else pic(cv, 0x30 + ai, 'ta' + ai, A.frames[ai], F.x + A.x * k, F.y + A.y * k, A.w * k, A.h * k);
            drawFlow(cv, F, T.flow, d, st, st.wg, heat);
        } else F = null;
    }
    // leaders, each to where it is on the turbo: boost on the compressor's outlet pipe, charge air at its end (on to
    // the intercooler), air in at the compressor inlet (the wheel), the wastegate at its shaft, exhaust at the turbine
    // outlet (the lambda sensor is downstream of it), the shaft along the wheel's axis in the centre housing
    if (F) {
        const P = (k) => [F.x + art.turbo.at[k][0] * F.k, F.y + art.turbo.at[k][1] * F.k];
        // each tag in the free room next to its point (picture units: the base drawing is 860 x 604), not all at the edge
        const u = F.k / 0.6;
        const L = (key, dx, dy, lab, val, c) => { const p = P(key); leader(cv, p[0], p[1], dx * u, dy * u, lab, val, c, box, true); };
        L('boost', -150, -78, 'BOOST', fmt(o.P(d.boost), o.pDec) + ' ' + o.pU, [245, 184, 20]);
        L('mouth', -200, -24, 'CHARGE AIR · IAT', fmt(o.T(d.iat), 0) + o.tU, [34, 211, 238]);
        L('inlet', -300, 40, 'AIR IN', fmt(o.T(d.ambient), 0) + o.tU + (isNum(pr) ? '  ·  ' + pr.toFixed(2) + ' : 1' : ''), [147, 197, 253]);
        L('wg', 34, -40, 'WASTEGATE · EST', isNum(st.wg) ? Math.round(st.wg) + ' % open' : '--', [255, 122, 26]);
        L('exhaust', 285, 52, 'EXHAUST · LAMBDA', fmt(d.lambda, 2), [229, 23, 47]);
        L('shaft', 190, 96, 'SHAFT · CALC', isNum(N) ? Math.round(N / 1000) + 'k rpm' : '--', [238, 232, 220]);
    }
    // left: what goes in (boost and its target, pressure ratio, intake air, oil to the turbo)
    const [c1, c2] = cols, gap = 10, ch = (c1.h - 3 * gap) / 4, Y = (i) => c1.y + i * (ch + gap);
    const tg = d.boostTarget, diff = isNum(d.boost) && isNum(tg) ? d.boost - tg : null;
    card(cv, c1.x, Y(0), c1.w, ch, { label: 'BOOST', value: fmt(o.P(d.boost), o.pDec), unit: o.pU, color: GOLD, sub: isNum(tg) ? 'target ' + fmt(o.P(tg), o.pDec) : '', bar: isNum(d.boost) ? d.boost / 2 : null });
    card(cv, c1.x, Y(1), c1.w, ch, { label: 'PRESSURE RATIO', value: isNum(pr) ? pr.toFixed(2) : '--', unit: ': 1', sub: 'baro ' + Math.round(o.baro || 101.3) + ' kPa', bar: isNum(pr) ? (pr - 1) / 2.5 : null, barColor: CYAN });
    const iatHot = isNum(d.iat) && d.iat > 55;
    card(cv, c1.x, Y(2), c1.w, ch, { label: 'INTAKE AIR (IAT)', value: fmt(o.T(d.iat), 0), unit: o.tU, color: iatHot ? ORANGE : CREAM, sub: iatHot ? 'heat soak' : isNum(d.iat) && isNum(d.ambient) ? '+' + Math.round(d.iat - d.ambient) + '° over outside' : '', bar: isNum(d.iat) ? (d.iat + 10) / 80 : null, barColor: iatHot ? ORANGE : CYAN });
    const oilCold = isNum(d.oil) && d.oil < 70;
    card(cv, c1.x, Y(3), c1.w, ch, { label: 'TURBO OIL', value: fmt(o.T(d.oil), 0), unit: o.tU, color: oilCold ? CYAN : isNum(d.oil) && d.oil > 125 ? RED : CREAM, sub: oilCold ? 'cold: go easy' : 'engine oil feed', bar: isNum(d.oil) ? d.oil / 150 : null, barColor: oilCold ? CYAN : GOLD });
    // right: the turbo and the exhaust side (shaft speed worked out, wastegate estimated, boost against target, lambda)
    card(cv, c2.x, Y(0), c2.w, ch, { label: 'TURBO SPEED', tag: 'CALC', tagColor: CYAN, value: isNum(N) ? String(Math.round(N / 1000)) : '--', unit: 'k rpm', bar: isNum(N) ? N / 250000 : null, barColor: CYAN, sub: 'from boost' });
    card(cv, c2.x, Y(1), c2.w, ch, { label: 'WASTEGATE', tag: 'EST', tagColor: ORANGE, value: isNum(st.wg) ? String(Math.round(st.wg)) : '--', unit: '% open', bar: isNum(st.wg) ? st.wg / 100 : null, barColor: ORANGE, sub: 'vs target' });
    const onT = isNum(diff) && Math.abs(diff) <= 0.1;
    card(cv, c2.x, Y(2), c2.w, ch, { label: 'BOOST VS TARGET', value: isNum(diff) ? (diff >= 0 ? '+' : '-') + fmt(Math.abs(o.P(diff)), o.pDec) : '--', unit: isNum(diff) ? o.pU : '',
        color: isNum(diff) && !onT ? ORANGE : CREAM, center: isNum(diff) ? diff / 0.5 : null, barColor: onT ? GREEN : ORANGE,
        sub: !isNum(diff) ? (isNum(d.boost) ? 'no target from this engine unit' : '') : onT ? 'on target' : diff > 0 ? 'over target' : 'under target' });
    const lam = d.lambda, lean = isNum(lam) && lam > 0.92 && isNum(d.boost) && d.boost > 0.6;
    card(cv, c2.x, Y(3), c2.w, ch, { label: 'LAMBDA', value: fmt(lam, 2), color: lean ? RED : CREAM, bar: isNum(lam) ? (1.2 - lam) / 0.5 : null, barColor: lean ? RED : GREEN, sub: !isNum(lam) ? '' : lean ? 'lean under boost' : lam < 0.95 ? 'rich · full power' : 'stoich' });
}

/* ---------------- PORT ---------------- */
const SENS_H = 76;        // the sensor strip under the manifold
/** The engine's timing sensors from the last fault scan: crank and cam codes (OBD and the engine unit's own). */
const CRANK = /^P03(3[5-9])$/, CAM = /^P03(4\d|6[5-9])$|^P001[0-9]$|^13(0E|0F)|^164[01]/;
/** Under the manifold: MAP (the manifold's absolute pressure: boost + the outside air), the crank sensor (engine speed
 * comes from it) and the cam sensors. A running engine means the engine unit has the crank and both cams in sync
 * (it won't fire without); a fault scan's crank / cam codes show here too. The cams' VANOS angles need this engine
 * unit's own identifiers, not known yet: the tile says so rather than guessing. */
function sensors(cv, d, o, box, F) {
    const y = box.y + box.h - SENS_H + 6, gap = 10, w = (box.w - 2 * gap) / 3, h = SENS_H - 8, run = isNum(d.rpm) && d.rpm > 400;
    const sf = o.sensorFaults || {}, crankF = (sf.codes || []).filter((c) => CRANK.test(c)), camF = (sf.codes || []).filter((c) => CAM.test(c));
    const absBar = isNum(d.boost) ? d.boost + (o.baro || 101.3) / 100 : null;
    const unit = o.pU === 'kPa' ? 'kPa' : o.pU + ' abs';
    const tile = (i, lab, val, u, st, stC, word, short) => {
        const x = box.x + i * (w + gap);
        cv.fill([[x, y], [x + w - 10, y], [x + w, y + 10], [x + w, y + h], [x, y + h]], '#1b1e23');
        cv.fillRect(x, y, 36, 3, stC);
        // the title keeps clear of the status on the right: its short form, then smaller (not under 9)
        const room = w - 28 - cv.textWidth(st, 12, { font: 'bold', spacing: 0.15 }) - 14, tw = (s) => cv.textWidth(s, 12, { font: 'bold', spacing: 0.2 });
        const lt = tw(lab) > room && short ? short : lab, lz = Math.max(9, Math.min(12, Math.floor(12 * room / Math.max(1, tw(lt)))));
        cv.text(lt, x + 14, y + 22, lz, DIM, { font: 'bold', spacing: 0.2 });
        const vw = cv.text(val, x + 14, y + h - 12, word ? 24 : 28, CREAM, { font: word ? 'bold' : 'num' });
        if (u) cv.text(u, x + 20 + vw, y + h - 12, 14, DIM, { font: 'bold' });
        cv.text(st, x + w - 14, y + 22, 12, stC, { align: 'right', font: 'bold', spacing: 0.15 });
    };
    tile(0, 'MAP · MANIFOLD PRESSURE', isNum(absBar) ? fmt(o.P(absBar), o.pU === 'bar' ? 2 : 0) : '--', unit,
        isNum(d.boost) ? (d.boost >= 0 ? '+' : '-') + fmt(Math.abs(o.P(d.boost)), o.pDec) + ' ' + o.pU + ' BOOST' : 'NO DATA', isNum(d.boost) ? GOLD : DIM);
    tile(1, 'CRANK SENSOR', isNum(d.rpm) ? String(Math.round(d.rpm / 10) * 10) : '--', 'rpm',
        crankF.length ? 'FAULT ' + crankF[0] : run ? 'SIGNAL OK' : 'ENGINE OFF', crankF.length ? RED : run ? GREEN : DIM);
    tile(2, 'CAM SENSORS · INTAKE + EXHAUST', camF.length ? camF[0] : run ? 'IN SYNC' : '--', '',
        camF.length ? 'FAULT' : run ? 'SYNC OK' : 'ENGINE OFF', camF.length ? RED : run ? GREEN : DIM, true, 'CAM SENSORS · IN + EX');
    if (sf.at) cv.text('codes: fault scan ' + sf.ago, box.x + box.w - 4, y - 6, 11, DIM, { align: 'right' });
    // the MAP sensor on the plenum
    if (F) {
        const art = artOf(), at = art && art.manifold.map;
        // a TMAP sensor: pressure and the charge air's temperature in the manifold (the engine unit's intake air)
        const val = (isNum(absBar) ? fmt(o.P(absBar), o.pU === 'bar' ? 2 : 0) + ' ' + unit : '--') + '  ·  ' + fmt(o.T(d.iat), 0) + o.tU;
        if (at) leader(cv, F.x + at[0] * F.k, F.y + at[1] * F.k, -470 * F.k / 0.9, -125 * F.k / 0.9, 'MAP SENSOR · PRESSURE + TEMP', val, [245, 184, 20], box, true);
    }
}

function portSim(t, d) {
    // demo: port injection comes in with load (as a ReFlex map does), injector 5 shows an open circuit for a while
    const load = clamp(isNum(d.boost) ? d.boost / 1.7 : 0, 0, 1), c = (t % 24) / 24;
    const duty = Math.min(95, Math.max(0, (load - 0.35) / 0.65) * 58 * 1.18);
    return { duty, ethanol: 42 + Math.sin(t * 0.3) * 0.6, faults: c > 0.15 && c < 0.32 ? [5] : [], demo: true };
}
/** One injector's spray: a fine cone of fuel from the nozzle (nx, ny) down the runner, len long, with droplets
 * streaming down it and a mist where it lands; a flash on the injector (tx, ty) while it is open. a: 1 while it fires,
 * fading to 0 after (the mist hangs a moment); seed: the cylinder, so each spray's droplets differ. */
function spray(cv, tx, ty, nx, ny, len, t, seed, a, open) {
    const dx = -0.14, dy = 1, n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n, px = -uy, py = ux;
    const at = (f, side) => [nx + ux * len * f + px * side, ny + uy * len * f + py * side];
    const half = (f) => 2.5 + f * len * 0.36;       // the cone opens about 40° in all
    if (open) {
        // the injector's tip lights up, and a bright core leaves the nozzle
        cv.circle(tx, ty, len * 0.15, [34, 211, 238, 55]);
        cv.circle(tx, ty, len * 0.065, [200, 250, 255, 200]);
        cv.circle(nx, ny, len * 0.08, [224, 251, 255, Math.round(200 * a)]);
        // the cone: soft layers, wide and faint to narrow and bright
        [[1.0, 1.0, 34], [0.92, 0.75, 52], [0.8, 0.5, 80], [0.62, 0.26, 120]].forEach(([lf, wf, al]) => {
            const p0 = at(0, -half(0) * wf), p1 = at(0, half(0) * wf), p2 = at(lf, half(lf) * wf), p3 = at(lf, -half(lf) * wf);
            cv.fill([p0, p1, p2, p3], [150, 235, 252, Math.round(al * a)]);
        });
        const c1 = at(0.72, 0);                      // the dense jet down its middle
        cv.line(nx, ny, c1[0], c1[1], Math.max(1.2, len * 0.045), [235, 253, 255, Math.round(150 * a)]);
    }
    // droplets streaming down the cone (each its own lane and speed), smaller and fainter as they spread
    for (let i = 0; i < 18; i++) {
        const r1 = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453, lane = (r1 - Math.floor(r1)) * 2 - 1;
        const r2 = Math.sin(seed * 39.346 + i * 11.135) * 24634.6345, sp = 1.6 + (r2 - Math.floor(r2)) * 1.4;
        const f = (t * sp + i / 18 + seed * 0.37) % 1;
        if (!open && f < 0.55) continue;            // after it shuts only the far droplets drift on
        const q = at(f, lane * half(f) * 0.9);
        cv.circle(q[0], q[1], Math.max(0.8, len * (0.011 + f * 0.016)), [210, 248, 255, Math.round((225 - f * 150) * a)]);
    }
    // the mist where it reaches the port, hanging on a moment after the injector shuts
    const m = at(1.02, 0);
    for (let i = 0; i < 7; i++) cv.circle(m[0], m[1] - len * 0.03 * i, len * (0.46 - i * 0.05), [125, 230, 250, Math.round(15 * a)]);
}

function drawPort(cv, t, d, st, o, box, cols) {
    const art = artOf();
    const pd = o.port || (o.demo ? portSim(t, d) : null);
    const none = !pd && !o.portFitted;      // no port injection on this car (Settings: Port injection)
    const dt = clamp(t - (st.pT || t), 0, 0.2); st.pT = t;
    const rpm = isNum(d.rpm) ? d.rpm : 0, duty = pd && isNum(pd.duty) ? pd.duty : 0, faults = (pd && pd.faults) || [];
    // the firing cycle: one turn of the order per two crank turns (a picture of it, slowed down to be seen)
    st.cyc = ((st.cyc || 0) + dt * (0.35 + rpm / 4000)) % 1;
    const fired = {};
    ORDER.forEach((cyl, kk) => {
        const len = 0.05 + duty / 100 * 0.12;
        fired[cyl] = duty > 0.5 && faults.indexOf(cyl) < 0 && ((st.cyc - kk / 6 + 1) % 1) < len;
    });
    let F = null;
    if (art) {
        const M = art.manifold, base = M.base;
        F = fit(base.w, base.h, box.x, box.y + 8, box.w, box.h - 8 - SENS_H);
        const k = F.k, X = (x) => F.x + x * k, Y = (y) => F.y + y * k;
        if (pic(cv, 1, 'mb', base, F.x, F.y, base.w * k, base.h * k)) {
            // air in at the throttle body (brighter with boost), fuel along the rail (moving with the duty)
            const air = clamp(0.15 + (isNum(d.boost) ? Math.max(0, d.boost) : 0) * 0.45, 0, 0.85);
            const th = M.throttle;
            [[46, 0.25], [32, 0.4], [18, 0.6]].forEach(([r, f]) => cv.circle(X(th[0]), Y(th[1]), r * k * 1.6, [147, 197, 253, Math.round(120 * air * f)]));
            if (pd) {
                const pts = M.rail.map((p) => [X(p[0]), Y(p[1])]);
                st.flow = ((st.flow || 0) + dt * (0.15 + duty / 100 * 0.8)) % 1;
                let tot = 0; const seg = [];
                for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); tot += l; }
                const dash = 26 * k * 1.4, step = dash * 2.6;
                for (let s = (st.flow * step) % step; s < tot; s += step) {
                    let a = s, i = 0;
                    while (i < seg.length && a > seg[i]) { a -= seg[i]; i++; }
                    if (i >= seg.length) break;
                    const f = a / seg[i], p0 = pts[i], p1 = pts[i + 1], ux = (p1[0] - p0[0]) / seg[i], uy = (p1[1] - p0[1]) / seg[i];
                    const x0 = p0[0] + (p1[0] - p0[0]) * f, y0 = p0[1] + (p1[1] - p0[1]) * f;
                    cv.line(x0, y0, x0 + ux * dash * 0.45, y0 + uy * dash * 0.45, 3.2, [165, 243, 252, 200]);
                }
            }
            // the injectors: a spray into the runner while one fires, a red ring on one with a fault
            M.inj.forEach((q, i) => {
                const cyl = i + 1, tx = X(q[0]), ty = Y(q[1]), sx = X(q[2]), sy = Y(q[3]);
                const sc = 1.4 * k, nx = sx, ny = sy - 28 * sc;      // the nozzle, where the spray leaves the injector
                if (fired[cyl]) { st.lastFire = st.lastFire || {}; st.lastFire[cyl] = t; }
                const since = st.lastFire && st.lastFire[cyl] != null ? t - st.lastFire[cyl] : 9;
                if (fired[cyl] || since < 0.35) spray(cv, tx, ty, nx, ny, 60 * sc, t, cyl, fired[cyl] ? 1 : 1 - since / 0.35, fired[cyl]);
                if (faults.indexOf(cyl) >= 0) {
                    const on = Math.floor(t * 4) % 2 === 0;
                    cv.circle(tx, ty, 20 * k * 1.4, [229, 23, 47, on ? 70 : 25]);
                    cv.arc(tx, ty, 13 * k * 1.4, 17 * k * 1.4, 0, 360, [239, 68, 68, on ? 255 : 110]);
                }
                cv.text(String(cyl), tx, ty - 22 * k * 1.4, 15, fired[cyl] ? CYAN : faults.indexOf(cyl) >= 0 ? RED : DIM, { align: 'center', font: 'bold' });
            });
        } else F = null;
    }
    sensors(cv, d, o, box, F);
    const status = none ? 'NOT FITTED · DIRECT INJECTION ONLY' : !pd ? 'PORT DATA · NOT READABLE YET' : faults.length ? 'INJECTOR ' + faults.join(', ') + ' FAULT' : duty > 0.5 ? 'PORT INJECTION ON' : 'READY · DI ONLY';
    chip(cv, status + (pd && pd.demo ? ' · DEMO' : ''), box.x + box.w - 6, box.y + 2, none ? GOLD : !pd ? ORANGE : faults.length ? ORANGE : duty > 0.5 ? CYAN : GOLD);
    // left: low pressure fuel, high pressure (direct injection rail), boost
    const [c1, c2] = cols, gap = 12, ch = (c1.h - 2 * gap) / 3;
    const fd = o.pU === 'bar' ? 1 : 0;
    const lpLow = isNum(d.lpfp) && d.lpfp < 4.5;
    card(cv, c1.x, c1.y, c1.w, ch, { label: 'LOW PRESSURE FUEL', value: fmt(o.P(d.lpfp), fd), unit: o.pU, color: lpLow ? ORANGE : CREAM, bar: isNum(d.lpfp) ? d.lpfp / 7 : null, barColor: lpLow ? ORANGE : CYAN, sub: !isNum(d.lpfp) && o.lpWhy ? o.lpWhy : lpLow ? 'low: the in-tank pump is behind' : 'in-tank pump' });
    card(cv, c1.x, c1.y + ch + gap, c1.w, ch, { label: 'HIGH PRESSURE · DI RAIL', value: fmt(o.P(d.hpfp), 0), unit: o.pU, bar: isNum(d.hpfp) ? d.hpfp / 350 : null, barColor: CYAN, sub: 'direct injection' });
    card(cv, c1.x, c1.y + 2 * (ch + gap), c1.w, ch, { label: 'BOOST', value: fmt(o.P(d.boost), o.pDec), unit: o.pU, color: GOLD, bar: isNum(d.boost) ? d.boost / 2 : null });
    // right: the injector check, port duty, ethanol; on a car without port injection, what it runs on and how to add it
    const hk = ch * 1.35, rh = (c2.h - hk - 2 * gap) / 2;
    if (none) {
        panel(cv, c2.x, c2.y, c2.w, hk);
        label(cv, 'PORT INJECTION', c2.x + 20, c2.y + 32);
        cv.text('NOT FITTED', c2.x + 20, c2.y + 76, 30, '#6b6f76', { font: 'bold', spacing: 0.1 });
        const lines = ['Direct injection only:', 'the DI rail is on the left.', 'Port kit (ReFlex via MHD)?', 'Settings > Live view.'];
        lines.forEach((l, i) => cv.text(l, c2.x + 20, c2.y + 104 + i * 19, 14, i < 2 ? CREAM : DIM));
        const lam = d.lambda;
        card(cv, c2.x, c2.y + hk + gap, c2.w, rh, { label: 'LAMBDA', value: fmt(lam, 2), bar: isNum(lam) ? (1.2 - lam) / 0.5 : null, barColor: GREEN });
        card(cv, c2.x, c2.y + hk + rh + 2 * gap, c2.w, rh, { label: 'INTAKE AIR (IAT)', value: fmt(o.T(d.iat), 0), unit: o.tU, bar: isNum(d.iat) ? (d.iat + 10) / 80 : null, barColor: CYAN });
        return;
    }
    panel(cv, c2.x, c2.y, c2.w, hk);
    label(cv, 'INJECTOR CHECK', c2.x + 20, c2.y + 32);
    const gw = (c2.w - 40 - 2 * 8) / 3, gh = (hk - 48 - 16 - 22) / 2;
    for (let i = 0; i < 6; i++) {
        const cyl = i + 1, gx = c2.x + 20 + (i % 3) * (gw + 8), gy = c2.y + 44 + Math.floor(i / 3) * (gh + 8);
        const bad = faults.indexOf(cyl) >= 0, on = fired[cyl];
        const col = !pd ? DIM : bad ? RED : on ? CYAN : GREEN;
        cv.fillRect(gx, gy, gw, gh, !pd ? '#1a1c20' : bad ? [229, 23, 47, 50] : on ? [34, 211, 238, 45] : '#1a1c20');
        cv.fillRect(gx, gy, gw, 2, col);
        cv.text(String(cyl), gx + 10, gy + gh / 2 + 9, 24, CREAM, { font: 'num' });
        cv.text(!pd ? '--' : bad ? 'OPEN' : on ? 'FIRE' : 'OK', gx + gw - 8, gy + gh / 2 + 6, 13, col, { align: 'right', font: 'bold' });
        if (pd && !bad && !on) {     // a tick
            const tx = gx + gw - 46, ty = gy + gh / 2;
            cv.polyline([[tx - 6, ty], [tx - 2, ty + 4], [tx + 6, ty - 5]], 2.4, GREEN);
        }
    }
    const note = !pd ? 'In the MHD + ReFlex tune: not readable yet' : faults.length ? 'Injector ' + faults[0] + ': open circuit · check plug + wiring' : 'All six working';
    const nz = Math.max(10, Math.min(14, Math.floor(14 * (c2.w - 40) / Math.max(1, cv.textWidth(note, 14)))));     // (fitted to the panel)
    cv.text(note, c2.x + 20, c2.y + hk - 12, nz, !pd ? DIM : faults.length ? RED : GREEN);
    card(cv, c2.x, c2.y + hk + gap, c2.w, rh, { label: 'PORT DUTY', value: pd ? String(Math.round(duty)) : '--', unit: '%', bar: pd ? duty / 100 : null, barColor: CYAN, color: pd && duty > 85 ? ORANGE : CREAM, sub: pd ? '' : 'not readable yet' });
    // ethanol: the port controller's when there is one, else the engine unit's own value (550D / PID 52), which the tune
    // fills only if it feeds the sensor into the DME's ethanol value: 0 there means the tune keeps E% to itself
    const eth = pd && isNum(pd.ethanol) ? pd.ethanol : isNum(d.ethanol) && d.ethanol > 0.5 ? d.ethanol : null;
    card(cv, c2.x, c2.y + hk + rh + 2 * gap, c2.w, rh, { label: 'ETHANOL', value: isNum(eth) ? String(Math.round(eth)) : '--', unit: '% E', bar: isNum(eth) ? eth / 85 : null, barColor: GREEN,
        sub: isNum(eth) ? (pd ? '' : 'from the engine unit') : isNum(d.ethanol) ? 'engine unit says 0 %' : o.etWhy || 'not readable yet' });
}

function drawLive(cv, t, d, st, G, L, o) {     // t: seconds (the animations' clock)
    L = L || {};
    const W = L.W || 1600, top = G.TOP + 18, bot = (L.bottom || G.BOTTOM) - 8;
    OFFX = L.offX || 0;
    if (st.tab !== 'port') st.tab = 'turbo';
    const colW = Math.min(330, Math.round(W * 0.19)), lx = 24, cx = lx + colW + 16, cw = W - 2 * cx, rx = W - 24 - colW;
    panel(cv, cx, top, cw, bot - top);
    const lw = label(cv, st.tab === 'turbo' ? 'TURBO · LIVE VIEW' : o.portFitted || o.demo || o.port ? 'PORT INJECTION · LIVE VIEW' : 'FUEL SYSTEM · LIVE VIEW', cx + 24, top + 34);
    if (st.tab === 'turbo') {     // rpm and what the turbo is doing, after the title
        const ph = phaseOf(d);
        let x = cx + 24 + lw + 28;
        x += cv.text('RPM', x, top + 34, 15, DIM, { font: 'bold', spacing: 0.3 }) + 8;
        x += cv.text(hold('lv.rpm', isNum(d.rpm) ? String(Math.round(d.rpm / 10) * 10) : '--'), x, top + 36, 26, CREAM, { font: 'num' }) + 18;
        const pw = cv.textWidth(ph[0], 13, { font: 'bold', spacing: 0.2 }) + 20;
        chip(cv, ph[0], x + pw, top + 16, ph[1] === DIM ? GOLD : ph[1]);
    }
    tabs(cv, st, cx + cw - 24 - 2 * 112 - 12 - 8, top + 12);
    const box = { x: cx + 14, y: top + 54, w: cw - 28, h: bot - top - 66 };
    const cols = [{ x: lx, y: top, w: colW, h: bot - top }, { x: rx, y: top, w: colW, h: bot - top }];
    if (st.tab === 'port') drawPort(cv, t, d, st, o, box, cols); else drawTurbo(cv, t, d, st, o, box, cols);
}

module.exports = { drawLive, wgEstimate, pressureRatio, turboSpeed };

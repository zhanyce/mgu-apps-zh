// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD as the driver sees it, for the app's own screen: a night road seen through the windscreen with the HUD
 * picture laid on it as light (black adds nothing, as on the glass). One pixel picture, made again only when the
 * frame it shows changed, handed to the screen as an image (kit record.js setImage).
 */
const { Canvas } = (function () { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();
const REC = (function () { try { return require('./kit/record'); } catch (e) { return require('../../kit/runtime/record'); } })();
const H = require('./hud-draw');

const ID = 0x6b0d0001;
let road = null, hudCv = null, out = null, lastKey = '';

/** The road behind the glass, w x h, made once: sky, horizon lights, the lane lines, the bonnet's edge. */
function roadOf(w, h) {
    const cv = new Canvas(w, h), hz = Math.round(h * 0.42), vx = w / 2;
    cv.gradientRect(0, 0, w, hz, [[0, [6, 12, 24]], [1, [30, 42, 62]]]);
    cv.gradientRect(0, hz, w, h - hz, [[0, [22, 26, 32]], [1, [8, 9, 11]]]);
    for (let i = 0; i < 60; i++) { const x = (i * 97) % w, y = hz - 2 - (i * 37) % 9; cv.circle(x, y, 1.1, [255, 220, 170, 200]); }
    cv.quad([[vx - 4, hz], [vx + 4, hz], [w * 0.92, h], [w * 0.08, h]], [30, 33, 38, 255]);
    for (const s of [-1, 1]) cv.quad([[vx + s * 4, hz], [vx + s * 6, hz], [vx + s * w * 0.42, h], [vx + s * w * 0.4, h]], [110, 110, 104, 255]);
    for (let k = 0; k < 9; k++) {
        const a = Math.pow(k / 9, 2.2), b = Math.pow((k + 0.45) / 9, 2.2), ya = hz + (h - hz) * a, yb = hz + (h - hz) * b;
        cv.quad([[vx - 1 - 4 * a, ya], [vx + 1 + 4 * a, ya], [vx + 1 + 4 * b, yb], [vx - 1 - 4 * b, yb]], [150, 150, 140, 255]);
    }
    cv.roundRect(-40, h - 26, w + 80, 80, 60, [6, 6, 8, 255]);
    return cv;
}

/**
 * Lays the frame f on the road and draws it into (x, y, w, h) of the screen cv. place: where on the glass the
 * picture sits, in 0..1 of the preview (cx, cy) and its width share (s), from the Position page.
 */
function draw(cv, x, y, w, h, f, place) {
    const k = cv.k || 1, pw = Math.max(80, Math.round(w * k)), ph = Math.max(60, Math.round(h * k));
    const p = place || { cx: 0.5, cy: 0.62, s: 0.62 };
    const pkey = pw + 'x' + ph + '|' + p.cx + ',' + p.cy + ',' + p.s, key = pkey + '|' + JSON.stringify(f);
    if (key !== lastKey) {
        lastKey = key;
        if (pkey !== geo.key) layout(pw, ph, p, pkey);
        if (!hudCv) hudCv = new Canvas(H.IW, H.IH);
        H.draw(hudCv, f);
        // the faded road, then the picture as light where it has any: each lit pixel added onto the road (screen
        // blend) and faded like the road under it (D36: only the lit pixels are worked on, the rest is one copy)
        const o = out.d, s = hudCv.d, r = road.d, M = geo;
        o.set(M.faded);
        for (let n = 0; n < M.n; n++) {
            const si = M.si[n];
            if (!(s[si] | s[si + 1] | s[si + 2])) continue;
            const oi = M.oi[n], q = M.q[n];
            for (let c = 0; c < 3; c++) { const bb = s[si + c] * 0.95; o[oi + c] = (255 - (255 - r[oi + c]) * (255 - bb) / 255) * q; }
        }
        REC.setImage(ID, pw, ph, o);
    }
    if (cv.image) cv.image(ID, x, y, w, h);
    else cv.drawImage(out.d, pw, ph, x, y, w, h);
}

/*
 * What stays while only the frame changes, worked out once per size and place: the road, the road faded into the
 * card at its edges (OS X has no hard frame; premultiplied, as the renderer blends images: kit canvas.js drawImage),
 * and for every screen pixel the picture covers, which picture pixel it shows and how faded it is.
 */
const geo = { key: '', faded: null, oi: null, si: null, q: null, n: 0 };
function layout(pw, ph, p, pkey) {
    road = roadOf(pw, ph); out = new Canvas(pw, ph);
    const fade = new Float32Array(pw * ph);
    for (let yy = 0; yy < ph; yy++) {
        for (let xx = 0; xx < pw; xx++) {
            // an ellipse inside the box that is gone before every edge (owner 2026-12-11: it was cut off at the left and
            // right edges): the road melts into the page all round, nothing of it reaches the box's border
            const dx = (xx + 0.5 - pw / 2) / (pw / 2), dy = (yy + 0.5 - ph / 2) / (ph / 2), rr = Math.sqrt(dx * dx + dy * dy);
            const a = Math.max(0, Math.min(1, (0.97 - rr) / 0.42));
            fade[yy * pw + xx] = a * a * (3 - 2 * a);
        }
    }
    const faded = new Uint8Array(road.d.length);
    for (let i = 0, j = 0; i < fade.length; i++, j += 4) {
        const q = fade[i];
        faded[j] = road.d[j] * q; faded[j + 1] = road.d[j + 1] * q; faded[j + 2] = road.d[j + 2] * q; faded[j + 3] = Math.round(255 * q);
    }
    const dw = Math.round(pw * p.s), dh = Math.round(dw * H.IH / H.IW), dx = Math.round(pw * p.cx - dw / 2), dy = Math.round(ph * p.cy - dh / 2);
    const oi = new Int32Array(dw * dh), si = new Int32Array(dw * dh), q = new Float32Array(dw * dh);
    let n = 0;
    for (let yy = 0; yy < dh; yy++) {
        const ty = dy + yy;
        if (ty < 0 || ty >= ph) continue;
        const sy = Math.min(H.IH - 1, Math.floor(yy * H.IH / dh));
        for (let xx = 0; xx < dw; xx++) {
            const tx = dx + xx;
            if (tx < 0 || tx >= pw) continue;
            const t = ty * pw + tx;
            oi[n] = t * 4; si[n] = (sy * H.IW + Math.min(H.IW - 1, Math.floor(xx * H.IW / dw))) * 4; q[n] = fade[t]; n++;
        }
    }
    Object.assign(geo, { key: pkey, faded: faded, oi: oi, si: si, q: q, n: n });
}

module.exports = { draw };

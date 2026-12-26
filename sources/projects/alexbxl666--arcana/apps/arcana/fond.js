// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * fond.js - fond flou pose dans une plage du compteur : contour, chiffres
 * d'origine degages, bord exterieur plus leger pour laisser voir le halo rouge
 * d'origine (vitesse, regime).
 */
const borne = (v, a, b) => Math.max(a, Math.min(b, v));
const doux = t => { t = borne(t, 0, 1); return t * t * (3 - 2 * t); };

/* opts : rect, plage (contour), chiffres [[x, y]], exterieur [i, j] = segments
 * du contour cote graduations, attenue(x, y) et ombre(x, y) entre 0 et 1. */
function creerMasque(opts) {
    const { x: X, y: Y, w, h } = opts.rect, P = opts.plage, n = P.length;
    const a = new Float32Array(w * h), ombre = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const px = x + X + 0.5, py = y + Y + 0.5;
        let dedans = false, d2 = 1e9, e2 = 1e9;
        for (let j = 0; j < n; j++) {
            const A = P[j], B = P[(j + 1) % n], ex = B[0] - A[0], ey = B[1] - A[1];
            if ((A[1] > py) !== (B[1] > py) && px < ex * (py - A[1]) / ey + A[0]) dedans = !dedans;
            const t = borne(((px - A[0]) * ex + (py - A[1]) * ey) / (ex * ex + ey * ey), 0, 1);
            const qx = px - A[0] - t * ex, qy = py - A[1] - t * ey, q = qx * qx + qy * qy;
            if (q < d2) d2 = q;
            if (j >= opts.exterieur[0] && j <= opts.exterieur[1] && q < e2) e2 = q;
        }
        if (!dedans) continue;
        let v = doux(Math.sqrt(d2) / 9) * (0.45 + 0.55 * doux(Math.sqrt(e2) / 48)) * doux(opts.attenue(px, py));
        for (const z of opts.chiffres) v *= doux((Math.hypot((px - z[0]) / 34, (py - z[1]) / 27) - 0.8) / 0.55);
        a[y * w + x] = v;
        ombre[y * w + x] = borne(opts.ombre(px, py), 0, 1);
    }
    return { a, ombre };
}

/* L'image reduite a 12 x 12, floutee deux fois, etiree sur la plage. */
/* opts : lum et alpha, pour une lueur plus transparente que le fond. */
function fondFlou(img, rect, m, miroir, opts) {
    const force = opts && opts.lum || 0.62, opaque = opts && opts.alpha || 230;
    const N = 12, n = img.n, c = new Float32Array(N * N), w = rect.w, h = rect.h;
    let g = new Float32Array(N * N * 3);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const q = Math.floor(y * N / n) * N + Math.floor((miroir ? n - 1 - x : x) * N / n);
        c[q]++;
        for (let k = 0; k < 3; k++) g[q * 3 + k] += img.rgba[(y * n + x) * 4 + k];
    }
    for (let p = 0; p < N * N; p++) for (let k = 0; k < 3; k++) g[p * 3 + k] /= c[p] || 1;
    for (let passe = 0; passe < 2; passe++) {
        const f = new Float32Array(g.length);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let k = 0; k < 3; k++) {
            let s = 0;
            for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) s += g[(borne(y + dy, 0, N - 1) * N + borne(x + dx, 0, N - 1)) * 3 + k];
            f[(y * N + x) * 3 + k] = s / 9;
        }
        g = f;
    }
    // Image sombre : fond releve, sinon il disparait dans le noir.
    const gain = borne(190 / Math.max(1, g.reduce((x, y) => Math.max(x, y), 0)), 1, 2.2), out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const gy = borne(y / h * N - 0.5, 0, N - 1.001), y0 = Math.floor(gy), ty = gy - y0;
        for (let x = 0; x < w; x++) {
            const i = y * w + x, al = m.a[i];
            if (al <= 0.004) continue;
            const gx = borne(x / w * N - 0.5, 0, N - 1.001), x0 = Math.floor(gx), tx = gx - x0, o = (y0 * N + x0) * 3;
            const lum = force * gain * (1 - 0.9 * m.ombre[i]);
            for (let k = 0; k < 3; k++) {
                const haut = g[o + k] * (1 - tx) + g[o + 3 + k] * tx, bas = g[o + N * 3 + k] * (1 - tx) + g[o + N * 3 + 3 + k] * tx;
                out[i * 4 + k] = Math.round((haut * (1 - ty) + bas * ty) * lum);
            }
            out[i * 4 + 3] = Math.round(opaque * al);
        }
    }
    return out;
}
module.exports = { creerMasque, fondFlou };

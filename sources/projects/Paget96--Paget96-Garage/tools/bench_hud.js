// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * What one picture on the head-up display costs: drawn, compared with the last one, the changed part packed.
 *   node tools/bench_hud.js [frames]
 */
const { Canvas } = require('../kit/runtime/canvas');
const H = require('../apps/p96_hud/hud-draw');
const G = require('../apps/p96_hud/glass');
const D = require('../apps/p96_hud/demo');

const N = Number(process.argv[2]) || 300;
const ms = () => { const h = process.hrtime(); return h[0] * 1e3 + h[1] / 1e6; };
H.LAYOUTS.forEach((layout) => {
    const cv = new Canvas(H.IW, H.IH), prev = new Canvas(H.IW, H.IH);
    const t = { draw: [], compare: [], pack: [], all: [] };
    let bytes = 0;
    for (let i = -30; i < N; i++) {
        const f = Object.assign(D.frameAt(1000 + i * 33), { layout });
        const a = ms(); H.draw(cv, f);
        const b = ms(), rs = G.changedBoxes(prev.d, cv.d, H.IW, H.IH);
        const c = ms(), out = G.packRects(cv.d, H.IW, rs); prev.d.set(cv.d);
        const d = ms();
        if (i < 0) continue;          // the first ones warm the code up
        t.draw.push(b - a); t.compare.push(c - b); t.pack.push(d - c); t.all.push(d - a); bytes += out.length;
    }
    // the middle one and the quickest tenth: an average says how busy the PC was
    const at = (k, q) => t[k].sort((x, y) => x - y)[Math.floor(N * q)].toFixed(2);
    console.log(layout + ': ' + ['draw', 'compare', 'pack', 'all'].map((k) => k + ' ' + at(k, 0.5) + ' (' + at(k, 0.1) + ')').join(', ') + ' ms, ' + Math.round(bytes / N / 1024) + ' kB a picture');
});

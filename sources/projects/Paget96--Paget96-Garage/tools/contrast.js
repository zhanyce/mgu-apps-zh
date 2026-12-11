// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The contrast check (owner 2026-12-01 22:09: "u svaki moguci UI deo ... dobar contrast ratio"): every text a shot
 * draws, measured against what is under it on the finished picture, by WCAG 2.1 AA: 4.5 : 1 for normal text,
 * 3 : 1 for large text (24 px and up, or 18.66 px and up in bold). Load it after tools/carframe.js:
 *
 *   node -r ./tools/carframe.js -r ./tools/contrast.js tools/<app>_shots.js <out-dir>
 *
 * Each picture written gets its failures on stderr ("CONTRAST <file> <ratio> < <need> "<text>""), and a summary at
 * the end; the exit code is 3 when anything failed. Texts fading in or out (under 60 % opacity) are not judged.
 */
const fs = require('fs');
const path = require('path');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const REC = require(path.join(RT, 'record'));

let owner = REC.Recorder.prototype;
while (owner && !Object.prototype.hasOwnProperty.call(owner, 'text')) owner = Object.getPrototypeOf(owner);
const baseText = owner.text, baseAlpha = owner.alpha, baseWords = owner.words;
owner.alpha = function (a) { this.__a = a; return baseAlpha.call(this, a); };
owner.text = function (str, x, y, size, c, opts) {
    const r = baseText.call(this, str, x, y, size, c, opts);
    try {
        const o = opts || {}, s = o.literal ? String(str) : String(str);
        const w = this.textWidth(str, size, opts);
        const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
        const col = typeof c === 'string' ? hex(c) : Array.isArray(c) ? c : null;
        if (col && s.trim() && w > 0) (this.__tx || (this.__tx = [])).push({ s, x: x0, y, w, size, col, a: (this.__a == null ? 1 : this.__a) * (col[3] == null ? 1 : col[3] / 255), bold: /bold/.test(o.font || '') });
    } catch (e) { /* measuring is best effort */ }
    return r;
};
owner.words = function () { global.__contrastRec = this; return baseWords.call(this); };
function hex(c) { const n = parseInt(c.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, c.length > 7 ? parseInt(c.slice(7, 9), 16) : 255]; }
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

let pending = [];
const basePlay = REC.play;
REC.play = (words, cv) => {
    const rec = global.__contrastRec;     // the page's recorder (the frame around it records its own while it plays)
    const out = basePlay(words, cv);
    if (!cv || !cv.d || !rec || !rec.__tx) return out;
    const ox = cv.carFrame ? cv.w - 1600 : 0, oy = cv.carFrame ? -18 : 0;
    rec.__tx.forEach((t) => {
        if (t.a < 0.6) return;
        const X0 = Math.max(0, Math.floor(t.x + ox)), X1 = Math.min(cv.w - 1, Math.ceil(t.x + t.w + ox));
        const Y0 = Math.max(0, Math.floor(t.y + oy - t.size * 0.8)), Y1 = Math.min(cv.h - 1, Math.ceil(t.y + oy + t.size * 0.25));
        if (X1 <= X0 || Y1 <= Y0) return;
        // what is under the text: the pixels of the box least like the text's own colour, by their median
        const px = [];
        for (let yy = Y0; yy <= Y1; yy += 2) for (let xx = X0; xx <= X1; xx += 2) {
            const i = (yy * cv.w + xx) * 4, p = [cv.d[i], cv.d[i + 1], cv.d[i + 2]];
            px.push([Math.abs(p[0] - t.col[0]) + Math.abs(p[1] - t.col[1]) + Math.abs(p[2] - t.col[2]), p]);
        }
        px.sort((a, b) => b[0] - a[0]);
        const far = px.slice(0, Math.max(1, Math.floor(px.length * 0.5))).map((q) => q[1]);
        const med = [0, 1, 2].map((k) => far.map((p) => p[k]).sort((a, b) => a - b)[far.length >> 1]);
        const fg = [0, 1, 2].map((k) => t.col[k] * t.a + med[k] * (1 - t.a));
        const r = ratio(fg, med), large = t.size >= 24 || (t.bold && t.size >= 18.66), need = large ? 3 : 4.5;
        if (r < need) pending.push({ r, need, s: t.s, size: t.size, fg: fg.map(Math.round), bg: med });
    });
    return out;
};
const all = [];
const baseWrite = fs.writeFileSync;
fs.writeFileSync = function (f, d) {
    if (typeof f === 'string' && f.endsWith('.png') && !/^\d+\.png$/.test(path.basename(f)) && !/[\\/]popups[\\/]/.test(f)) {    // (a GIF's frames are judged as the pages they show)
        const seen = new Set();
        pending.forEach((p) => {
            const k = p.s + '|' + p.size; if (seen.has(k)) return; seen.add(k);
            all.push(Object.assign({ file: path.basename(f) }, p));
            process.stderr.write('CONTRAST ' + path.basename(f) + ' ' + p.r.toFixed(2) + ' < ' + p.need + ' "' + p.s.slice(0, 60) + '" ' + p.size + 'px fg ' + p.fg + ' bg ' + p.bg + '\n');
        });
        pending = [];
    }
    return baseWrite.apply(this, arguments);
};
process.on('exit', () => {
    process.stderr.write('CONTRAST total ' + all.length + ' failing text(s)\n');
    if (all.length && !process.exitCode) process.exitCode = 3;
});

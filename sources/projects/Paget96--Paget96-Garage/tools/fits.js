// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The layout check: on every picture a shot tool writes, no text lies over another text, ends outside its card or the
 * screen, or is smaller than the smallest step of the type scale (lib/ui.js, TYPE). Load it after tools/carframe.js:
 *
 *   node -r ./tools/carframe.js -r ./tools/fits.js tools/<app>_shots.js <out-dir>
 *
 * Each problem on stderr ("FITS <file> ..."), a summary at the end; the exit code is 4 when there is one.
 */
const fs = require('fs');
const path = require('path');
const REC = require(path.join(__dirname, '..', 'kit', 'runtime', 'record'));
let owner = REC.Recorder.prototype;
while (owner && !Object.prototype.hasOwnProperty.call(owner, 'text')) owner = Object.getPrototypeOf(owner);
const baseText = owner.text, baseAlpha = owner.alpha, baseWords = owner.words, baseCard = owner.card;
let last = null;
owner.alpha = function (a) { this.__fa = a; return baseAlpha.call(this, a); };
owner.text = function (str, x, y, size, c, o) {
    const r = baseText.apply(this, arguments), w = this.textWidth(str, size, o), al = (o || {}).align;
    const ca = Array.isArray(c) && c[3] != null ? c[3] / 255 : 1;
    if (String(str).trim() && w > 0 && (this.__fa == null ? 1 : this.__fa) * ca >= 0.6) (this.__ft || (this.__ft = [])).push({ s: String(str), x: al === 'center' ? x - w / 2 : al === 'right' ? x - w : x, y: y - size * 0.72, w: w, h: size * 0.76, size: size, n: (this.__fc || []).length });
    return r;
};
owner.card = function (x, y, w, h) { (this.__fc || (this.__fc = [])).push({ x: x, y: y, w: w, h: h }); return baseCard.apply(this, arguments); };
// a layer's texts and cards count where the layer is put
let made = null;
const set = REC.layerById.set.bind(REC.layerById), baseBlit = owner.blit;
owner.words = function () { made = this; if (this.__ft && this.w >= 1500) last = this; return baseWords.call(this); };
REC.layerById.set = (id, L) => { L.__fr = made; return set(id, L); };
owner.blit = function (L, x, y) {
    const r = L && L.__fr, al = this.__fa == null ? 1 : this.__fa;
    if (r && al >= 0.6) {
        const c = this.__fc || (this.__fc = []), base = c.length + 1;
        c.push({ x: x, y: y, w: L.w, h: L.h });
        (r.__fc || []).forEach((q) => c.push({ x: q.x + x, y: q.y + y, w: q.w, h: q.h }));
        (r.__ft || []).forEach((t) => (this.__ft || (this.__ft = [])).push(Object.assign({}, t, { x: t.x + x, y: t.y + y, n: base + t.n })));
    }
    return baseBlit.apply(this, arguments);
};
let bad = 0;
const write = fs.writeFileSync;
fs.writeFileSync = function (f) {
    if (typeof f === 'string' && /\.png$/.test(f) && !/^\d+\.png$/.test(path.basename(f)) && last) {
        const T = last.__ft, seen = {}, say = (m) => { if (!seen[m]) { seen[m] = 1; bad++; process.stderr.write('FITS ' + path.basename(f) + ' ' + m + '\n'); } };
        T.forEach((a, i) => {
            const q = '"' + a.s.slice(0, 50) + '"';
            if (a.size < 19.9) say('small ' + a.size.toFixed(1) + ' ' + q);
            if (a.x > 0 && a.x + a.w > 1601) say('off the screen ' + q);
            const cx = a.x + Math.min(a.w / 2, 20), cy = a.y + a.h / 2;
            const box = (last.__fc || []).slice(0, a.n).filter((c) => cx > c.x && cx < c.x + c.w && cy > c.y && cy < c.y + c.h).pop();
            if (box && (a.x + a.w > box.x + box.w + 4.5 || a.y + a.h > box.y + box.h + 4.5)) say('out of its card by ' + Math.round(Math.max(a.x + a.w - box.x - box.w, a.y + a.h - box.y - box.h)) + ' ' + q);
            for (let j = i + 1; j < T.length; j++) {
                const b = T[j], ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                if (ox > 2 && oy > 2 && !(last.__fc || []).slice(a.n, b.n).some((c) => c.w > 300 && c.h > 200 && cx > c.x && cx < c.x + c.w && cy > c.y && cy < c.y + c.h)) say('over each other ' + Math.round(ox) + 'x' + Math.round(oy) + ' ' + q + ' "' + b.s.slice(0, 50) + '"');
            }
        });
    }
    return write.apply(this, arguments);
};
process.on('exit', (code) => { process.stderr.write('fits: ' + bad + ' problem(s)\n'); if (bad && !code) process.exitCode = 4; });

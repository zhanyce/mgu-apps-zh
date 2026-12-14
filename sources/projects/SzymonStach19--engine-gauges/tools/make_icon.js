'use strict';
// The Store icon (140 x 140): a small M sport dial with the needle in the red, on a transparent background.
// node tools/make_icon.js apps/szs_engine/icon.png
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const Module = require('module'), real = Module._resolveFilename;
Module._resolveFilename = function (req, parent) {
    if (/^\.\/kit\//.test(req)) return real.call(this, path.join(R, 'kit', 'runtime', req.slice(6)), parent);
    return real.apply(this, arguments);
};
const { Canvas } = require(path.join(R, 'kit', 'runtime', 'canvas'));
const P = require(path.join(R, 'apps', 'szs_engine', 'pages'));
const cv = new Canvas(140, 140), cx = 70, cy = 68, r = 54, n = 18, step = 270 / n;
for (let i = 0; i < n; i++) { const a = -135 + i * step; cv.arc(cx, cy, r - 14, r, a + 2, a + step - 2, i < 14 ? P.mAt(i / (n - 1)) : '#3a3a3e'); }
cv.arc(cx, cy, r + 3, r + 7, 75, 135, '#e7222e');
const a = 60 * Math.PI / 180;
cv.line(cx, cy, cx + Math.sin(a) * (r - 4), cy - Math.cos(a) * (r - 4), 6, '#ffffff');
cv.circle(cx, cy, 9, '#ffffff');
['#81c4ff', '#2c5fa8', '#e7222e'].forEach((c, i) => { const x0 = 50 + i * 14; cv.quad([[x0 + 7, 118], [x0 + 15, 118], [x0 + 8, 136], [x0, 136]], c); });
fs.writeFileSync(process.argv[2], cv.png());

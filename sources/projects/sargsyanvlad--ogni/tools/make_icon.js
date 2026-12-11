'use strict';
// make_icon.js: draws apps/ogni/icon.png (140 x 140, transparent corners) with the kit's own canvas: two headlamps
// with their light, over the three stripes. Run: node tools/make_icon.js
const fs = require('fs');
const path = require('path');
const { Canvas, withAlpha } = require('../kit/runtime/canvas.js');

const S = 140, cv = new Canvas(S, S);
cv.clear([0, 0, 0, 0]);
cv.roundRect(4, 4, S - 8, S - 8, 30, '#0b1018');
cv.roundRect(4, 4, S - 8, (S - 8) / 2, 30, '#ffffff08');
// light ahead
[[44, 70], [96, 70]].forEach((p) => {
    for (let i = 5; i >= 1; i--) cv.circle(p[0], p[1], 6 + i * 6, withAlpha('#cfe2ff', 0.07 * (6 - i)));
});
// the two headlamps: a ring and a bar each
[[44, 70], [96, 70]].forEach((p) => {
    cv.arc(p[0], p[1], 15, 19, 0, 360, withAlpha('#eaf3ff', 0.95));
    cv.roundRect(p[0] - 11, p[1] - 3, 22, 6, 3, '#ffffff');
});
// three stripes
const y = 106, w = 22;
['#81c4ff', '#16588e', '#ef2b2d'].forEach((c, i) => cv.roundRect(S / 2 - 1.5 * w - 3 + i * (w + 3), y, w, 6, 3, c));
const out = path.join(__dirname, '..', 'apps', 'ogni', 'icon.png');
fs.writeFileSync(out, cv.png());
console.log(out);

'use strict';
/** backdrop.js - what every page has behind it, and the word DEMO. */
function backdrop(p, t, L) {
    p.grad(0, 0, L.w, L.h, [[0, t.bg0], [1, t.bg1]]);
}

/** DEMO, always the same words and colour. */
function demoTag(p, t, x, y, size, align) {
    p.text('DEMO', x, y, size, t.warn, { font: 'bold', align: align || 'left', spacing: size * 0.12 });
}

module.exports = { backdrop, demoTag };

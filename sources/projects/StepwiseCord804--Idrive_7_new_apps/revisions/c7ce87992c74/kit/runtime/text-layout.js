'use strict';
const { t, getLanguage } = require('./i18n');

// Fitted texts per drawing surface: a list redrawn every frame fits the same rows again, and fitting a long one
// measures it once per character dropped. The result depends only on the text, size, width, the options that
// measuring reads, the surface's text scale and the language, which make the key.
const fitted = new WeakMap();

/** Translate complete sentences before measuring or truncating them. */
function fitText(canvas, value, size, width, options) {
    const text = options && options.literal ? String(value) : t(String(value));
    let memo = null, key = '';
    if (canvas && typeof canvas === 'object') {
        memo = fitted.get(canvas);
        if (!memo) { memo = new Map(); fitted.set(canvas, memo); }
        key = text + '\u0000' + size + '\u0000' + width + '\u0000' + (options ? options.font + '\u0000' + options.spacing + '\u0000' + !!options.literal : '') +
            '\u0000' + canvas.textScale + '\u0000' + canvas.k + '\u0000' + getLanguage();
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
    }
    const out = fit(canvas, text, size, width, options);
    if (memo) { if (memo.size >= 256) memo.clear(); memo.set(key, out); }
    return out;
}
function fit(canvas, text, size, width, options) {
    if (canvas.textWidth(text, size, options) <= width) return text;
    const chars = Array.from(text);
    while (chars.length > 4 && canvas.textWidth(chars.join('') + '...', size, options) > width) chars.pop();
    return chars.join('').trim() + '...';
}
module.exports = { fitText };

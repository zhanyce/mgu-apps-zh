'use strict';
/**
 * Steady numbers: a readout's digits change at most every 200 ms, as BMW's own cluster reads, while the bar, needle,
 * LED strip or shift light beside it follows every value. Without this an rpm or boost figure on the boundary
 * between two values flickers between them at the screen's frame rate.
 *
 *   txt(key, text[, ms])  the text to draw for the readout `key` (one key per place on screen)
 *
 * A missing value ('--', '-', '') shows at once, and so does the first value after one. A readout not drawn for a
 * second starts afresh, so a page shown again (or a value that only shows now and then) shows its value at once.
 * Only text is held: what is drawn from the value itself (a bar's length, a colour) is never held back. Timed on a
 * clock that only goes forward (the head unit's wall clock can be set while the car starts).
 */
const HOLD_MS = 200, STALE_MS = 1000;
const mono = () => { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };
const S = new Map();
let on = true;

const missing = (t) => t === '--' || t === '-' || t === '';

function txt(key, t, ms) {
    if (!on || typeof t !== 'string') return t;
    const now = mono(), h = S.get(key);
    if (!h || now - h.seen > STALE_MS || missing(t) || missing(h.t)) {
        S.set(key, { t, at: now, seen: now });
        if (S.size > 400) prune(now);
        return t;
    }
    h.seen = now;
    if (t !== h.t && now - h.at >= (ms == null ? HOLD_MS : ms)) { h.t = t; h.at = now; }
    return h.t;
}
/** Forget readouts not drawn for a while (keys can carry a place on screen; layouts change). */
function prune(now) { S.forEach((h, k) => { if (now - h.seen > 10 * STALE_MS) S.delete(k); }); }
/** Off: every readout shows each value as it comes (tests, the preview). */
function setOn(v) { on = v !== false; if (!on) S.clear(); }

module.exports = { txt, setOn, HOLD_MS };

'use strict';
/**
 * qm_motion.js - how QM moves, the iDrive 8 way: nothing jumps.
 *
 *   - Page changes: the new page eases in, a short slide from the side of the page menu it came from and a fade
 *     (pageIn / dy / fade).
 *   - Fades are done on the colours as they are drawn (qm_mstyle.js's wrapper), never with the renderer's alpha op,
 *     which not every renderer draws: fade(a) ... fade() around anything, nested fades multiply.
 *   - Presses: pulse(key) marks something just pressed; pulseK(key) is how far its pulse has run (0..1, or -1),
 *     for the parts the kit's own press flash doesn't cover (the page menu, the Dash's flip card).
 *   - The welcome sweep: the first time the Dash shows, its gauges sweep up to full and back (sweep()).
 *   - ease(t): the curve all of it uses (ease-out cubic).
 */
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
const easeInOut = (t) => { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

/** ms since t; a clock set back since (the head unit setting its time) counts as long ago, so nothing waits on it */
function since(t) { const d = Date.now() - t; return d < 0 ? 1e9 : d; }

/* ---- colour fades (applied by qm_mstyle.js's draw wrapper) ---- */
// A fade belongs to the canvas it was set on (fade(a, cv); nested fades keep it): a cached layer recorded while a
// page fades in is another canvas and is drawn as is, else the layer would keep the faded colours for good.
const stack = [];
let alpha = 1, target = null;
function fade(a, cv) {
    if (a == null) { const s = stack.pop(); alpha = s ? s[0] : 1; target = s ? s[1] : null; return; }
    stack.push([alpha, target]);
    alpha = alpha * Math.max(0, Math.min(1, a));
    if (cv) target = cv;
}
/** The fade for drawing on `on` (a canvas): 1 on any other canvas than the fade's (a layer being recorded). */
function fadeNow(on) {
    if (alpha >= 1) return 1;
    if (on && target && on !== target && on.canvas !== target && target.canvas !== on) return 1;
    return alpha;
}
/** Runs draw() with everything it draws faded to a (on cv, else the canvas of the fade it is in). */
function faded(a, draw, cv) { fade(a, cv); try { return draw(); } finally { fade(); } }

/* ---- page transitions ---- */
// (0: a page shows at once. The 280 ms slide and fade made page changes feel slow on the car: at the renderer's 15
// frames a second it was four steps of a dimmed page, and the pictures waited for the end of it)
const PAGE_MS = 0, SLIDE = 24;
let pageKey = null, pageIdx = 0, pageAt = -1e9, pageDir = 0;
/** Call once a frame with the page showing: { a, dy } while it eases in, { a: 1, dy: 0 } after. */
function pageIn(key, idx) {
    if (key !== pageKey) {
        if (pageKey !== null) { pageAt = Date.now(); pageDir = idx > pageIdx ? 1 : idx < pageIdx ? -1 : 0; }
        pageKey = key; pageIdx = idx;
    }
    const k = PAGE_MS > 0 ? since(pageAt) / PAGE_MS : 1;
    if (k >= 1) return { a: 1, dy: 0 };
    const e = ease(k);
    return { a: 0.2 + 0.8 * e, dy: pageDir * SLIDE * (1 - e) };
}
/** The page's slide right now (logical px, down = +): the pages' transforms add it. */
function dy() { const k = PAGE_MS > 0 ? since(pageAt) / PAGE_MS : 1; return k >= 1 ? 0 : pageDir * SLIDE * (1 - ease(k)); }
function moving() { return PAGE_MS > 0 && since(pageAt) < PAGE_MS; }

/* ---- press pulses for QM's own parts ---- */
const PULSE_MS = 420;
const pulses = Object.create(null);
function pulse(key) { pulses[key] = Date.now(); }
function pulseK(key) { const t = pulses[key]; if (!t) return -1; const k = since(t) / PULSE_MS; return k < 1 ? k : -1; }

/* ---- the welcome sweep (the Dash, once per start) ---- */
const SWEEP_MS = 1500;
let sweepAt = 0;
/** 0..1..0 over the sweep (up fast, a short hold, down), or 0 when done; starts on the first call. */
function sweep() {
    if (!sweepAt) sweepAt = Date.now();
    const k = since(sweepAt) / SWEEP_MS;
    if (k >= 1) return 0;
    if (k < 0.42) return easeInOut(k / 0.42);
    if (k < 0.52) return 1;
    return 1 - easeInOut((k - 0.52) / 0.48);
}

module.exports = { ease, easeInOut, since, fade, fadeNow, faded, pageIn, dy, moving, pulse, pulseK, sweep };

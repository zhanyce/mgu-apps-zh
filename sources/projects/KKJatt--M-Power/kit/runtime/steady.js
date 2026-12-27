'use strict';
/**
 * steady.js - the time in ms for ages and pauses. It starts at the clock's time and never goes back: the car sets its
 * clock while an app runs, and an age worked out over such a step back would keep an old reading on the screen.
 * A step ahead (or a sleep, which only the clock sees) counts, so what was read before it is old.
 */
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const STEP_MS = 1000;
let off = Date.now() - mono(), seen = off;

function steady() {
    const m = mono(), now = Date.now() - m;         // how far the clock is ahead of the steady one
    if (now - seen > STEP_MS) off += now - seen;
    seen = now;
    return Math.round(m + off);
}
module.exports = { steady };

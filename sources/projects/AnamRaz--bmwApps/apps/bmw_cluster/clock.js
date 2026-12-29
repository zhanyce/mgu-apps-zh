'use strict';
/**
 * clock.js - the time for everything that waits or moves: milliseconds that only ever go forward.
 *
 * The car corrects its clock now and then, sometimes backwards by seconds. Measured with Date.now(), "at most every
 * 50 ms" then waits until the clock has caught up, and the numbers stand still meanwhile. Only the time of day on the
 * dash uses Date.now().
 */
const T0 = Date.now(), H0 = process.hrtime();

function now() {
    const d = process.hrtime(H0);
    return T0 + Math.round(d[0] * 1e4 + d[1] / 1e5) / 10;
}
module.exports = { now };

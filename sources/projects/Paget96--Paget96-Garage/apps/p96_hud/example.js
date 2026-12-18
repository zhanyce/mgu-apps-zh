// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/*
 * Show an example (T177, I118): a press on the HUD page puts a still sample on the glass for EXAMPLE_MS, a turn card with
 * its road and distance and the values beside it, so the driver can set the place against a real looking picture. It is
 * the demo's numbers, never the car's: it ends at once when the car goes over the demo's MOVE_KMH, and a press while
 * it runs ends it too.
 */
const { MOVE_KMH } = require('./demo');
const EXAMPLE_MS = 10000;

function exampleClock() {
    let until = 0;
    return {
        /** A press: starts it, or ends it while it runs. */
        press(t) { until = until > t ? 0 : t + EXAMPLE_MS; },
        /** step(now ms, speed km/h or null) -> true while the example is on the glass. */
        step(t, kmh) {
            if (until && typeof kmh === 'number' && isFinite(kmh) && kmh > MOVE_KMH) until = 0;
            if (until && t >= until) until = 0;
            return until > 0;
        },
        /** Whole seconds left, 0 when off. */
        left(t) { return until > t ? Math.ceil((until - t) / 1000) : 0; },
        stop() { until = 0; },
    };
}
module.exports = { exampleClock, EXAMPLE_MS };

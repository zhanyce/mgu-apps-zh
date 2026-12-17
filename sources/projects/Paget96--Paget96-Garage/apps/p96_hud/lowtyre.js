// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * A small tyre picture on the HUD only when a tyre is off its pressure (T197, I137), against the car's own target:
 * red under 85 % of the target, orange under 93 % or over 115 %. Only the worst tyre gets a number. A pressure the car
 * has not sent for STALE_MS is left out, and a car that sends no target gets no picture (nothing to judge against).
 *
 *   low(tyres, now)   tyres: main.js's { p: { FL, FR, RL, RR } (bar), target: { ... }, at }
 *     -> null (all fine, or nothing known) | { wheels: { FL: 'high' | 'mid' | null, ... }, worst: 'FL', bar, tone }
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const STALE_MS = 600000;
const RED = 0.85, LOW = 0.93, HIGH = 1.15;
const WHEELS = ['FL', 'FR', 'RL', 'RR'];
const n = (x) => (typeof x === 'number' && isFinite(x) && x > 0 ? x : null);

function low(ty, now) {
    if (!ty || !ty.p || !ty.target || typeof ty.at !== 'number' || !(now - ty.at < STALE_MS) || now < ty.at) return null;
    const wheels = {};
    let worst = null, worstK = null, any = false;
    WHEELS.forEach((w) => {
        const p = n(ty.p[w]), t = n(ty.target[w]);
        wheels[w] = null;
        if (p === null || t === null) return;
        const k = p / t, tone = k < RED ? 'high' : k < LOW || k > HIGH ? 'mid' : null;
        wheels[w] = tone;
        if (!tone) return;
        any = true;
        // the worst: the farthest from its target, low or high
        const off = Math.abs(1 - k);
        if (worstK === null || off > worstK) { worstK = off; worst = w; }
    });
    if (!any) return null;
    return { wheels: wheels, worst: worst, bar: ty.p[worst], tone: wheels[worst] };
}

module.exports = { low, STALE_MS, RED, LOW, HIGH };

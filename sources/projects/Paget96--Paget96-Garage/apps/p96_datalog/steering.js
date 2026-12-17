// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * steering.js - the Steering page's numbers (T278, I209): the steering wheel, the front wheels, how fast the car turns
 * against what the steering asks for, and the sideways g. Nothing is read for it: the car's own steering angle, yaw rate
 * and sideways g, as the Drift page has them (slide.js), which also learns this car's steering ratio from gentle corners
 * (T415) and which way each signal counts. Until the directions are known only the steering wheel shows.
 *
 *   const s = new Steering();
 *   s.feed(view)   view = steerView(v, slide) every frame or sample; keeps the session's peaks
 *   steerView(v, slide) -> { wheel deg (+ left), road deg, ratio, learned (the ratio is this car's), ready, turn deg/s,
 *                            asked deg/s (the turn the steering asks for), how ('as steered' | 'understeer' |
 *                            'oversteer' | null), g (sideways, + left) }
 *
 * The turn asked for: a gripping mid size car turns speed x front wheel angle / (wheelbase + 0.0022 x speed²) (slide.js'
 * own model, normal understeer included). Under 80 % of it is understeer, over 120 % oversteer; judged from 20 km/h
 * and 3 degrees a second asked on. Node 8.
 */
const RAD = Math.PI / 180;
const BASE = 2.85, UNDER = 0.0022;          // as in slide.js
const MIN_KMH = 20, MIN_ASK = 3, LOW = 0.8, HIGH = 1.2;
const isNum = (x) => typeof x === 'number' && isFinite(x);

/** The turn rate (deg/s) a gripping car asks for at `kmh` with its front wheels at `roadDeg`. */
function asked(kmh, roadDeg) {
    const v = kmh / 3.6;
    return (v * roadDeg * RAD / (BASE + UNDER * v * v)) / RAD;
}
/** 'as steered', 'understeer', 'oversteer', or null when it cannot be told (slow, straight, unknown). */
function how(kmh, roadDeg, turn) {
    if (!isNum(kmh) || !isNum(roadDeg) || !isNum(turn) || kmh < MIN_KMH) return null;
    const a = asked(kmh, roadDeg);
    if (Math.abs(a) < MIN_ASK) return null;
    const k = turn / a;
    return k < LOW ? 'understeer' : k > HIGH ? 'oversteer' : 'as steered';
}

/** The page's numbers from the values now (v: steer, speed) and the Drift page's slide.js (may be null). */
function steerView(v, slide) {
    const wheel = v && isNum(v.steer) ? v.steer : null, kmh = v && isNum(v.speed) ? v.speed : null;
    const ratio = slide ? slide.ratio : 15.5, learned = !!(slide && slide.learned && slide.learned().ratio);
    const now = slide && slide.ready ? slide.now : null;
    const road = wheel === null ? null : wheel / ratio;
    const turn = now && isNum(now.turn) ? now.turn : null;
    const ask = now && kmh !== null && road !== null ? asked(kmh, road) : null;
    return { wheel, road, ratio, learned, ready: !!(slide && slide.ready), turn, asked: ask,
        how: now ? how(kmh, road, turn) : null, g: now && isNum(now.g) ? now.g : null };
}

class Steering {
    constructor() { this.peak = { left: 0, right: 0, turn: 0 }; }
    /** Keeps the session's highest sideways g each way and the fastest turn. */
    feed(s) {
        if (!s) return;
        if (isNum(s.g)) { if (s.g > this.peak.left) this.peak.left = s.g; if (-s.g > this.peak.right) this.peak.right = -s.g; }
        if (isNum(s.turn) && Math.abs(s.turn) > this.peak.turn) this.peak.turn = Math.abs(s.turn);
    }
}

module.exports = { Steering, steerView, asked, how, MIN_KMH, MIN_ASK, LOW, HIGH };

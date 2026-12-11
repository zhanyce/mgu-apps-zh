'use strict';
/**
 * effects.js - the light shows, as pure functions from the lamps this car offers to a loop of frames.
 *
 *   const fx = EFFECTS.find((e) => e.id === 'wigwag');
 *   fx.needs(rig)                    -> null (it can run on this car) | why not
 *   fx.frames(rig, { speed, rnd })   -> [{ on: [lampId, ...], ms }], played round and round
 *
 *   fx.blurbFor(rig, hold)           -> the line under its name on this car (or fx.blurb)
 *
 * rig: the lamps a show may use (catalog.lampsFor, filtered by the tests: usable()), keyed by id. o.hold: the car's
 * headlamps can be held a side at a time (catalog HOLD).
 * A frame lists the lamps lit during it; a lamp not listed is dark. frame.flash: a body controller function lit only
 * that long (the unit switches it off; a strobe). frame.side 'L' / 'R': the high beam shows on that side only (the
 * runner holds the other headlamp at its own lights, where it can; else both sides flash). Requests cost 100 to 500 ms each on the head
 * unit's transport (about 200 ms most of the time), one at a time, so a frame lights one lamp where it can and no
 * frame is shorter than MIN_MS: a body controller function lights for exactly its frame (the unit times it), a
 * headlamp LED channel from its request to the next frame's stop request. Shorter frames ran late and uneven.
 */

const { TRACK_LAMPS } = require('./catalog');

const SPEED = { slow: 1.5, normal: 1, fast: 0.65 };
const MIN_MS = 200;

/** A lamp may be used by a show: found, showable, and not marked as doing nothing. LED channels and rear lights
 * (support from BMW data only) need a test seen lit; the body controller's functions only must not be marked dark. */
function usable(lamp, result) {
    if (!lamp || !lamp.showable) return false;
    if (result === 'none' || result === 'noise') return false;
    return lamp.kind === 'fn' ? true : result === 'seen';
}

/** The lamps a show may use; track: only catalog.TRACK_LAMPS (the runner cuts a track show down to them again). */
function rigOf(lamps, results, track) {
    const rig = {};
    (lamps || []).forEach((l) => {
        if (track && TRACK_LAMPS.indexOf(l.id) < 0) return;
        if (usable(l, results && results[l.id])) rig[l.id] = l;
    });
    return rig;
}

const has = (rig, id) => !!rig[id];
const first = (rig, ids) => ids.find((id) => has(rig, id)) || null;
/** The first pair of a left and a right lamp the rig has both of. */
function pair(rig, pairs) {
    const p = pairs.find((x) => has(rig, x[0]) && has(rig, x[1]));
    return p ? { L: p[0], R: p[1] } : null;
}
const SIDE_PAIRS = [['fn.indLeft', 'fn.indRight'], ['fn.cornerLeft', 'fn.cornerRight'], ['fn.parkLeft', 'fn.parkRight'], ['flm.L.0', 'flm.R.0']];
/* The strobes' lamp: the high beam (one function for both sides; a side of its own where the headlamps can be held,
 * see catalog HOLD), else the fog lights, else the low beam. */
const FLASH = ['fn.high', 'fn.fog', 'fn.low'];
const FRONT = ['fn.high', 'fn.low', 'fn.drl', 'fn.fog', 'fn.position'];
const REAR = ['fn.brake', 'rfn.1L.brake', 'fn.reverse', 'fn.rearFog'];
const BEAT = ['fn.high', 'fn.fog', 'fn.brake'];
/* A strobe flash: the body controller lights the function this long and switches it off by itself (10 ms steps). */
const FLASH_MS = 100;
const RAPID_MS = 70;

/** The headlamps' LED channels the rig has, side by side, outer to inner on the left and inner to outer on the right. */
function channels(rig, side) {
    return Object.keys(rig).filter((id) => rig[id].kind === 'flm' && rig[id].side === side && rig[id].item > 0)
        .sort((a, b) => rig[a].item - rig[b].item);
}

/** Frames at a speed; a frame keeps its flash (never longer than the frame) and its side. */
function scaled(frames, speed) {
    const k = SPEED[speed] || 1;
    return frames.map((f) => {
        const ms = Math.max(MIN_MS, Math.round(f.ms * k)), out = { on: f.on.filter(Boolean), ms: ms };
        if (f.flash) out.flash = Math.min(f.flash, ms);
        if (f.side) out.side = f.side;
        return out;
    });
}
const dark = (ms, side) => (side ? { on: [], ms: ms, side: side } : { on: [], ms: ms });
/**
 * One flash of lamp id: lit `flash` ms (FLASH_MS) of a frame of ms. side 'L' / 'R': the high beam on that side only,
 * where the car's headlamps can be held (the runner holds the other one); elsewhere both sides.
 */
const flash = (id, side, ms, len) => {
    const f = { on: [id], ms: ms || 200, flash: len || FLASH_MS };
    if (side && id === 'fn.high') f.side = side;
    return f;
};
const other = (s) => (s === 'L' ? 'R' : 'L');
/** A burst of n flashes on one side, then a pause in which the other side is got ready (its hold set). */
function burst(out, id, side, n, pause) {
    for (let i = 0; i < n; i++) out.push(flash(id, side));
    out.push(dark(pause, id === 'fn.high' ? other(side) : null));
}
const SIDES_HOW = (hold) => (hold ? 'high beam, the low beam stays on' : 'both sides at once on this car (its headlamps cannot hold a side)');

const EFFECTS = [
    {
        id: 'police', name: 'Police', blurb: 'Three flashes left, three right',
        blurbFor: (rig, hold) => 'Three flashes left, three right: ' + SIDES_HOW(hold),
        needs: (rig) => (first(rig, FLASH) ? null : 'needs the high beam, fog or low beam'),
        frames: (rig, o) => {
            const b = first(rig, FLASH), out = [];
            burst(out, b, 'L', 3, 300);
            burst(out, b, 'R', 3, 300);
            return scaled(out, o.speed);
        },
    },
    {
        id: 'strobe', name: 'Strobe', blurb: 'Four quick white flashes, a pause',
        needs: (rig) => (first(rig, FLASH) ? null : 'needs the high beam, fog or low beam'),
        frames: (rig, o) => {
            const f = first(rig, FLASH), out = [];
            for (let i = 0; i < 4; i++) out.push(flash(f));
            out.push(dark(700));
            return scaled(out, o.speed);
        },
    },
    {
        id: 'rapid', name: 'Rapid strobe', blurb: 'Flash after flash, as fast as the car takes them',
        needs: (rig) => (first(rig, FLASH) ? null : 'needs the high beam, fog or low beam'),
        frames: (rig, o) => scaled([flash(first(rig, FLASH), null, 200, RAPID_MS)], o.speed),
    },
    {
        id: 'double', name: 'Double flash', blurb: 'Two short flashes left, then two right',
        blurbFor: (rig, hold) => 'Two flashes left, two right: ' + SIDES_HOW(hold),
        needs: (rig) => (first(rig, FLASH) ? null : 'needs the high beam, fog or low beam'),
        frames: (rig, o) => {
            const b = first(rig, FLASH), out = [];
            burst(out, b, 'L', 2, 450);
            burst(out, b, 'R', 2, 450);
            return scaled(out, o.speed);
        },
    },
    {
        id: 'wigwag', name: 'Wig-wag', blurb: 'Left and right in turn',
        blurbFor: (rig, hold) => (hold && has(rig, 'fn.high') ? 'High beam left, then right, in turn'
            : has(rig, 'fn.high') && has(rig, 'fn.fog') ? 'High beam and fog lights in turn (this car: no side of its own)' : 'Left and right in turn'),
        needs: (rig) => (has(rig, 'fn.high') || pair(rig, SIDE_PAIRS) ? null : 'needs the high beam or a left and a right lamp'),
        frames: (rig, o) => {
            if (has(rig, 'fn.high') && (o.hold || !has(rig, 'fn.fog'))) {
                return scaled([flash('fn.high', 'L', 500, 350), flash('fn.high', 'R', 500, 350)], o.speed);
            }
            if (has(rig, 'fn.high')) return scaled([flash('fn.high', null, 400, 300), flash('fn.fog', null, 400, 300)], o.speed);
            const p = pair(rig, SIDE_PAIRS);
            return scaled([{ on: [p.L], ms: 400 }, { on: [p.R], ms: 400 }], o.speed);
        },
    },
    {
        id: 'updown', name: 'High and fog', blurb: 'High beam, then the fog lights, quick',
        needs: (rig) => (has(rig, 'fn.high') && has(rig, 'fn.fog') ? null : 'needs the high beam and the fog lights'),
        frames: (rig, o) => scaled([flash('fn.high', null, 250, 150), flash('fn.fog', null, 250, 150)], o.speed),
    },
    {
        id: 'escort', name: 'Police + fog', blurb: 'Three left, three right, then the fog lights twice',
        needs: (rig) => (has(rig, 'fn.high') && has(rig, 'fn.fog') ? null : 'needs the high beam and the fog lights'),
        frames: (rig, o) => {
            const out = [];
            burst(out, 'fn.high', 'L', 3, 250);
            for (let i = 0; i < 3; i++) out.push(flash('fn.high', 'R'));
            out.push(dark(250));
            out.push(flash('fn.fog', null, 250, 150), flash('fn.fog', null, 250, 150), dark(400, 'L'));
            return scaled(out, o.speed);
        },
    },
    {
        id: 'heartbeat', name: 'Heartbeat', blurb: 'Lub-dub, on the high beam',
        needs: (rig) => (first(rig, BEAT) ? null : 'needs the high beam, fog or brake lights'),
        frames: (rig, o) => {
            const b = first(rig, BEAT);
            return scaled([flash(b, null, 250, 120), flash(b, null, 300, 180), dark(900)], o.speed);
        },
    },
    {
        id: 'dance', name: 'Indicator dance', blurb: 'Indicators left, right, both',
        needs: (rig) => (pair(rig, [['fn.indLeft', 'fn.indRight']]) ? null : 'needs both indicators'),
        frames: (rig, o) => {
            const both = has(rig, 'fn.hazard') ? ['fn.hazard'] : ['fn.indLeft', 'fn.indRight'];
            return scaled([{ on: ['fn.indLeft'], ms: 300 }, dark(200), { on: ['fn.indRight'], ms: 300 }, dark(200),
                { on: both, ms: 300 }, dark(200), { on: both, ms: 300 }, dark(500)], o.speed);
        },
    },
    {
        id: 'wave', name: 'Front to rear', blurb: 'A wave from the headlights to the tail',
        needs: (rig) => (first(rig, FRONT) && first(rig, REAR) ? null : 'needs a front and a rear lamp'),
        frames: (rig, o) => {
            const side = pair(rig, SIDE_PAIRS);
            const mid = has(rig, 'fn.hazard') ? ['fn.hazard'] : side ? [side.L, side.R] : [];
            const out = [{ on: [first(rig, FRONT)], ms: 380 }];
            if (mid.length) out.push({ on: mid, ms: 380 });
            out.push({ on: [first(rig, REAR)], ms: 380 });
            if (has(rig, 'fn.reverse') && first(rig, REAR) !== 'fn.reverse') out.push({ on: ['fn.reverse'], ms: 380 });
            out.push(dark(500));
            return scaled(out, o.speed);
        },
    },
    {
        id: 'sweep', name: 'Sweep', blurb: 'A light running across the front and back',
        needs: (rig) => (sweepOrder(rig).length >= 3 ? null : 'needs three front lamps or headlamp LED channels'),
        frames: (rig, o) => {
            const order = sweepOrder(rig), back = order.slice(1, -1).reverse();
            return scaled(order.concat(back).map((id) => ({ on: [id], ms: 260 })), o.speed);
        },
    },
    {
        id: 'sparkle', name: 'Sparkle', blurb: 'One lamp at a time, at random',
        needs: (rig) => (Object.keys(rig).length >= 3 ? null : 'needs three lamps'),
        frames: (rig, o) => {
            const ids = Object.keys(rig), rnd = o.rnd || Math.random, out = [];
            let last = null;
            for (let i = 0; i < 24; i++) {
                let id = ids[Math.floor(rnd() * ids.length) % ids.length];
                if (id === last && ids.length > 1) id = ids[(ids.indexOf(id) + 1) % ids.length];
                out.push({ on: [id], ms: 250 }, dark(200));
                last = id;
            }
            return scaled(out, o.speed);
        },
    },
];

/** Left to right across the front: the left headlamp's channels or its whole, the middle lamps, then the right. */
function sweepOrder(rig) {
    const left = channels(rig, 'L'), right = channels(rig, 'R');
    const l = left.length ? left : [first(rig, ['fn.cornerLeft']), first(rig, ['flm.L.0', 'fn.indLeft'])].filter(Boolean);
    const m = [first(rig, ['fn.fog', 'fn.high'])].filter(Boolean);
    const r = right.length ? right : [first(rig, ['flm.R.0', 'fn.indRight']), first(rig, ['fn.cornerRight'])].filter(Boolean);
    return l.concat(m, r);
}

/**
 * What a frame lights, as the car picture shows it: lamp ids, the high beam of a side frame as 'fn.high@L' / '@R'
 * where the headlamps hold the other side (hold), else both.
 */
function litOf(f, hold) {
    return f.on.map((id) => (hold && f.side && id === 'fn.high' ? id + '@' + f.side : id));
}
/** What is lit at t ms into a round of frames (a flash only for its flash). */
function litAt(frames, t, hold) {
    let left = t;
    for (const f of frames) {
        if (left < f.ms) return new Set(left < (f.flash || f.ms) ? litOf(f, hold) : []);
        left -= f.ms;
    }
    return new Set();
}

/** A seeded random source (tests and the preview): the same show for the same seed. */
function seeded(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** The total length of one round of frames, ms. */
const roundMs = (frames) => frames.reduce((a, f) => a + f.ms, 0);

module.exports = { EFFECTS, SPEED, MIN_MS, FLASH_MS, RAPID_MS, usable, rigOf, pair, first, channels, sweepOrder, litOf, litAt, seeded, roundMs };

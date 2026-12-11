// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * How far the car is sideways: its slip angle, from what the car reports on its own (speed, yaw rate, sideways g, the
 * steering wheel), the slides made of it, and each wheel's speed. Read only; every number here is an estimate.
 *
 *   const s = new Slide({ saved, rand });      saved: what learned() gave the last time
 *   s.feed(t, { speed, yaw, gLat, steer, wheels })   t ms; km/h, degrees a second, g, degrees, raw { FL, FR, RL, RR }
 *   s.ready      the directions of the signals are known (a few normal corners)
 *   s.now        { angle, front, rear, counter } in degrees; angle + : the nose points left of where the car goes;
 *                turn: degrees a second (+ left), road: the front wheels (degrees, + left), steady: 0..1, g: sideways
 *   s.heading    which way the nose points since the app started (degrees, + left), for a drawing only
 *   s.wheels(raw) -> km/h per wheel, null until the scale is learned on a straight
 *   s.live       the slide going on now, s.list the finished ones (newest last), s.best
 *   s.events     what happened, newest last: { n, at, kind: 'start' 'bonus' 'step' 'end' 'spin', text, points, slide }
 *   s.tapes      the slides kept to look at again: { at, rows: [TAPE's numbers] }, s.tape(at) one of them
 *   s.learned()  the directions and the wheel scale, to keep
 *
 * Points: degrees times metres a second, every second, times the multiplier. The multiplier climbs a step every 60 m
 * slid and half a step with each change of side, up to 5, and sinks while the car is straight. A change of side counts
 * only when the side it leaves was slid for SIDE_S, from 10 degrees on, so a quick waggle of the nose pays nothing. A
 * slide goes on over a straight moment of 1.5 s. Bonuses (BONUS) are times the multiplier too. A spin gets nothing, and
 * a turn rate at the end of its scale (YAW_TOP) is a spin: the yaw signal reads no faster than 163.84 degrees a second.
 *
 * The angle: sideways speed is summed from what the g sensor and the yaw rate say. A sum wanders, so while the car goes
 * where it is steered it is pulled back to what a car without a slide has. In a slide the rear is loose but the front
 * wheels still roll about where they point, so there it is held, loosely, by the steering.
 * Nothing is assumed about which way a signal counts: the yaw rate has to agree with the steering and the sideways g with
 * the yaw rate over many samples first. The wheels' scale is not documented either: learned against the speed.
 * Nor is their form: most cars count from 0, one with the curved display reads 65407 on every wheel while it stands,
 * which is a count from the middle (32767) with its two bytes swapped. Each form is tried, the one that follows the speed stays.
 */
const G0 = 9.80665, RAD = Math.PI / 180;
// a mid size BMW: wheelbase and the centre of gravity's distance to the axles (m), steering ratio, slip of a gripping axle per m/s²
const BASE = 2.85, FRONT = 1.42, REAR = BASE - FRONT, RATIO = 15.5, REAR_SLIP = 0.0046, FRONT_SLIP = 0.0062, UNDER = 0.0022;
const ON_DEG = 10, OFF_DEG = 6, OFF_MS = 1500, MIN_KMH = 20, MIN_S = 0.7, SPIN_DEG = 100, KEEP = 40;
const STEP_M = 60, MULT_MAX = 5, SCORE_V = 2, SIDE_S = 0.5, YAW_TOP = 163.5;
const BONUS = { side: 'Change of side', deep: 'Deep angle', far: 'Long slide', steady: 'Held steady', fast: 'Fast entry', lock: 'Full counter-steer' };
/** What a slide was worth: from how many points, and its name; its place in the list (1 to 5) is the stars. */
const GRADES = [[0, 'Slide'], [2500, 'Good slide'], [8000, 'Strong slide'], [20000, 'Great slide'], [45000, 'Superb slide']];
function gradeOf(points) { let g = 0; GRADES.forEach((q, i) => { if (points >= q[0]) g = i; }); return { stars: g + 1, name: GRADES[g][1] }; }
// one row of a tape: ms since the slide began, then tenths of degrees (angle, heading, front wheels, front and rear slip),
// tenths of km/h, hundredths of g, points, tenths of the multiplier
const TAPE = ['ms', 'angle', 'heading', 'road', 'front', 'rear', 'kmh', 'g', 'points', 'mult'], TAPE_K = [1, 10, 10, 10, 10, 10, 10, 100, 1, 10];
const PRE_MS = 1000, TAPE_MAX = 1500, TAPES_NEW = 8, TAPES_BEST = 4;
/**
 * When a slide's numbers cannot be trusted (T416): a hole of GAP_MS or more in the turn rate, or between two samples (the
 * app held up), during the slide or GAP_BEFORE ms before it; or fewer than MIN_RATE turn rates a second in it, and
 * fewer than 70 % of what the car usually sends. Such a
 * slide keeps its points but is never a best or a record. doubt: the reasons, in this order.
 */
const GAP_MS = 350, GAP_BEFORE = 3000, MIN_RATE = 8;
const DOUBT = { gap: 'data gap', rate: 'few samples' };
const trusted = (q) => !q.spin && !(q.doubt && q.doubt.length);
const isNum = (x) => typeof x === 'number' && isFinite(x);
const WHEELS = ['FL', 'FR', 'RL', 'RR'];
const MID = 32767;
/** The forms a wheel's raw number can have: what it says as a count that is 0 when the wheel stands. */
const FORMS = {
    plain: (x) => x,
    middle: (x) => Math.abs(x - MID),
    swapped: (x) => Math.abs((((x & 0xFF) << 8) | (x >> 8)) - MID),
};

/** Which way a signal counts against another: +1, -1, or 0 while they have not agreed often enough. */
class Direction {
    constructor(sign) { this.sign = sign === 1 || sign === -1 ? sign : 0; this.sum = 0; this.all = 0; this.n = 0; }
    add(a, b) {
        const p = a * b;
        this.sum += p; this.all += Math.abs(p); this.n++;
        // a sign already known (or saved) is turned round only by many more samples than it took to learn one
        const way = this.sum > 0 ? 1 : -1, need = this.sign && way !== this.sign ? 600 : 60;
        if (this.n >= need && Math.abs(this.sum) > 0.8 * this.all) this.sign = way;
        if (this.n >= 2000) { this.sum /= 2; this.all /= 2; this.n /= 2; }
    }
}

/**
 * Whether a signal has stopped (F302). Some cars send the steering angle or the sideways g only when it changes, so a
 * quiet signal is not old by itself: a wheel held still sends nothing. It is gone once it stayed quiet QUIET_MS while the
 * turn rate went from straight into a turn or back (QUIET_YAW degrees a second apart), which no working sensor sits through.
 *   q.seen(t)    the signal arrived at t (ms, the same clock as gone())
 *   q.yaw(r)     a fresh turn rate in degrees a second
 *   q.gone(now)  true until the signal arrives again
 */
const QUIET_MS = 2000, QUIET_YAW = 8;
class Quiet {
    constructor() { this.t = null; this.lo = null; this.hi = null; }
    seen(t) { if (!isNum(t) || t === this.t) return; this.t = t; this.lo = null; this.hi = null; }
    yaw(r) { if (!isNum(r)) return; this.lo = this.lo === null ? r : Math.min(this.lo, r); this.hi = this.hi === null ? r : Math.max(this.hi, r); }
    gone(now) { return this.t !== null && now - this.t > QUIET_MS && this.hi !== null && this.hi - this.lo > QUIET_YAW; }
}

class Slide {
    constructor(o) {
        const s = (o && o.saved) || {};
        this.yawDir = new Direction(s.yaw); this.latDir = new Direction(s.lat);
        this.scale = isNum(s.wheel) && s.wheel > 0 ? s.wheel : null; this.form = FORMS[s.form] ? s.form : 'plain';
        this.ratios = {};
        // points of a slide from before the multiplier counted a tenth
        this.list = ((o && o.list) || []).slice(-KEEP).map((q) => (q.v ? q : Object.assign({}, q, { v: SCORE_V, points: q.points * 10 })));
        this.tapes = ((o && o.tapes) || []).filter((q) => q && isNum(q.at) && Array.isArray(q.rows) && q.rows.length > 1);
        this.events = []; this.eventN = 0; this.heading = 0; this.recent = []; this.tapeLive = null; this.spun = false;
        this.vy = 0; this.bias = 0; this.latOff = 0; this.t = null; this.live = null; this.now = null;
        this.gapT = -Infinity; this.yawAt = null; this.yawV = 0; this.yawN = 0; this.usual = null; this.win = null;
    }
    get ready() { return !!(this.yawDir.sign && this.latDir.sign); }
    get best() { return this.list.reduce((a, s) => (trusted(s) && (!a || s.points > a.points) ? s : a), null); }
    learned() { return { yaw: this.yawDir.sign, lat: this.latDir.sign, wheel: this.scale, form: this.form }; }

    /** The clock was set: the slide going on is thrown away, the next sample starts a new count. */
    cut() { this.live = null; this.tapeLive = null; this.recent.length = 0; this.t = null; this.yawAt = null; this.gapT = -Infinity; this.win = null; }

    /** A hole at t: the slide going on is doubtful, and one starting within GAP_BEFORE is too. */
    _gap(t) { this.gapT = t; if (this.live) this.live.gap = true; }

    /**
     * The turn rate's arrivals (T416). d.yawAt: when it came (ms, the same clock as t). Some cars send it only when it
     * changes, so a hole counts only while the car turns, where it changes all the time. How often it usually comes is
     * learned in whole seconds of driving outside a slide (this.usual, a second).
     */
    _arrivals(t, d) {
        if (!isNum(d.yawAt)) return;
        if (d.yawAt !== this.yawAt) {
            if (this.yawAt !== null && d.yawAt - this.yawAt >= GAP_MS && (Math.abs(this.yawV) >= 3 || Math.abs(d.yaw) >= 3)) this._gap(t);
            this.yawAt = d.yawAt; this.yawV = isNum(d.yaw) ? d.yaw : 0; this.yawN++;
        }
        if (this.live || !isNum(d.speed) || d.speed < MIN_KMH) { this.win = null; return; }
        if (!this.win) { this.win = { t: t, n: this.yawN }; return; }
        if (t - this.win.t < 1000) return;
        const c = (this.yawN - this.win.n) * 1000 / (t - this.win.t);
        this.usual = this.usual === null ? c : this.usual + (c - this.usual) * 0.1;
        this.win = { t: t, n: this.yawN };
    }

    feed(t, d) {
        const last = this.t, dt = last === null ? 0 : (t - last) / 1000;
        if (last !== null && dt <= 0) return;
        this.t = t;
        // the app held up between two samples
        if (last !== null && dt * 1000 >= GAP_MS) this._gap(t);
        this._arrivals(t, d);
        this._wheelScale(d);
        // a car that stands and sends no turn rate turns by none
        if (!isNum(d.yaw) && isNum(d.speed) && d.speed < 0.5) d = Object.assign({}, d, { yaw: this.bias });
        if (!isNum(d.speed) || !isNum(d.yaw) || !isNum(d.gLat) || !isNum(d.steer)) { this._end(t); this.now = null; this.vy = 0; return; }
        // standing: what the yaw sensor shows now is its own error
        if (d.speed < 0.5) {
            if (Math.abs(d.yaw) < 3) this.bias += (d.yaw - this.bias) * Math.min(1, dt);
            this.latOff += (d.gLat - this.latOff) * Math.min(1, dt);
        }
        // a little sideways g while standing is the road's slope; 0.15 g and more is the sensor (some cars read 0.6 g)
        const yaw = d.yaw - this.bias;
        if (Math.abs(this.latOff) > 0.15) d = Object.assign({}, d, { gLat: d.gLat - this.latOff });
        // ordinary corners teach the directions: gentle ones (0.5 to 2.5 m/s² sideways), steered about as much as a car
        // that grips needs for its turn rate, and never in a slide, where counter-steer points the other way (F300)
        const v0 = d.speed / 3.6, gripSteer = Math.abs(yaw) * (BASE + UNDER * v0 * v0) / Math.max(1, v0) * RATIO, steerK = Math.abs(d.steer) / Math.max(1e-6, gripSteer);
        const sliding = !!this.live || (this.now && Math.abs(this.now.angle) >= OFF_DEG);
        if (d.speed > 15 && Math.abs(d.steer) > 20 && Math.abs(d.steer) < 220 && Math.abs(d.gLat) > 0.05 && Math.abs(d.gLat) < 0.255 && Math.abs(yaw) > 3
            && steerK > 0.6 && steerK < 1.8 && !sliding) {
            this.yawDir.add(d.steer, yaw);
            this.latDir.add(yaw, d.gLat);
        }
        if (!this.ready) { this.now = null; return; }
        // a gap in the samples: start again from a car without a slide
        if (dt > 0.5 || d.speed < 5) { this._end(t); this.vy = 0; this.spun = false; this.recent.length = 0; this.now = { angle: 0, front: 0, rear: 0, counter: 0, turn: 0, road: d.steer / RATIO, steady: 0, g: 0 }; return; }
        const v = d.speed / 3.6, r = yaw * this.yawDir.sign * RAD, ay = d.gLat * G0 * this.latDir.sign * this.yawDir.sign, st = d.steer / RATIO * RAD;
        const asSteered = v * st / (BASE + UNDER * v * v), off = (r - asSteered) / RAD;
        const grips = Math.exp(-(off / 7) * (off / 7));
        const rearSays = REAR * r - v * ay * REAR_SLIP, frontSays = v * Math.tan(st - ay * FRONT_SLIP) - FRONT * r;
        this.vy += (ay - r * v) * dt;
        this.vy += (rearSays - this.vy) * (1 - Math.exp(-4 * grips * dt));
        this.vy += (frontSays - this.vy) * (1 - Math.exp(-0.6 * (1 - grips) * dt));
        this.vy = Math.max(-4 * v, Math.min(4 * v, this.vy));
        const angle = -Math.atan2(this.vy, v) / RAD, way = Math.sign(angle) || 1;
        this.now = {
            angle: angle,
            front: Math.abs(Math.atan2(this.vy + FRONT * r, v) - st) / RAD,
            rear: Math.abs(Math.atan2(this.vy - REAR * r, v)) / RAD,
            // the front wheels turned against the way the nose went
            counter: Math.max(0, -way * st / RAD),
            turn: r / RAD, road: st / RAD, g: ay / G0, steady: 0,
        };
        this.heading += r / RAD * dt;
        this.now.steady = this._steady(t, angle);
        // the yaw rate stops at the end of its scale in a harder turn, so the angle is no longer known: that is a spin
        if (Math.abs(d.yaw) >= YAW_TOP) { if (this.live) this.live.spin = true; this.spun = true; this._end(t); }
        else this._slide(t, dt, d.speed, angle);
        this._tape(t, d.speed);
    }
    /** How still the angle was held over the last 1.2 s: 1 within 1.5 degrees, 0 from 12 on; 0 without a slide. */
    _steady(t, angle) {
        const q = this.recent;
        q.push([t, angle]);
        while (q.length && t - q[0][0] > 1200) q.shift();
        if (Math.abs(angle) < ON_DEG || t - q[0][0] < 900) return 0;
        let lo = angle, hi = angle;
        for (let i = 0; i < q.length; i++) { lo = Math.min(lo, q[i][1]); hi = Math.max(hi, q[i][1]); }
        return Math.max(0, Math.min(1, 1 - ((hi - lo) / 2 - 1.5) / 10.5));
    }
    _event(t, kind, text, points, slide) {
        this.events.push({ n: ++this.eventN, at: t, kind: kind, text: text, points: Math.round(points || 0), slide: slide || null });
        if (this.events.length > 12) this.events.shift();
    }
    _bonus(t, s, kind, points) { const p = points * s.mult; s.points += p; s.bonus += p; this._event(t, 'bonus', BONUS[kind], p); }
    /** The slide going on is written down as it happens, with the second before it. */
    _tape(t, kmh) {
        const n = this.now, s = this.live;
        const row = [t, n.angle, this.heading, n.road, n.front, n.rear, kmh, n.g, s ? s.points : 0, s ? s.mult : 1];
        if (!s) {
            this.tapeLive = this.tapeLive || [];
            this.tapeLive.push(row);
            while (this.tapeLive.length && t - this.tapeLive[0][0] > PRE_MS) this.tapeLive.shift();
        } else if (this.tapeLive && this.tapeLive.length < TAPE_MAX) this.tapeLive.push(row);
    }
    tape(at) { return this.tapes.filter((q) => q.at === at)[0] || null; }
    /** The newest tapes and those of the best slides stay. */
    _keepTapes() {
        const best = this.list.filter(trusted).sort((a, b) => b.points - a.points).slice(0, TAPES_BEST).map((q) => q.at);
        const n = this.tapes.length;
        this.tapes = this.tapes.filter((q, i) => i >= n - TAPES_NEW || best.indexOf(q.at) >= 0);
    }

    _slide(t, dt, kmh, angle) {
        const a = Math.abs(angle), s = this.live, v = kmh / 3.6;
        if (!s) {
            // the rest of a spin is no new slide: first the car has to point where it goes again
            if (a < ON_DEG) this.spun = false;
            if (a < ON_DEG || kmh < MIN_KMH || this.spun) return;
            this.live = { at: t, secs: 0, peak: a, left: angle > 0, kmh: kmh, metres: 0, points: 0, links: 0, spin: false, way: Math.sign(angle), inT: t,
                mult: 1, fill: 0, top: 1, bonus: 0, sideS: 0, deepS: 0, lockS: 0, steadyS: 0, farM: 50, fast: false,
                gap: t - this.gapT <= GAP_BEFORE, n0: this.yawN };
            this._event(t, 'start', '', 0);
            return;
        }
        const on = a >= OFF_DEG;
        if (on) s.inT = t;
        // a change of side counts when the side it leaves was really slid for a moment, not crossed in a waggle
        if (a >= ON_DEG && Math.sign(angle) !== s.way) {
            const held = s.sideS;
            s.way = Math.sign(angle); s.sideS = 0;
            if (held >= SIDE_S) { s.links++; s.fill += 0.5; this._bonus(t, s, 'side', 150 + 2 * Math.min(120, Math.abs(this.now.turn))); }
        } else if (a >= ON_DEG) s.sideS += dt;
        s.secs = (t - s.at) / 1000;
        if (a > s.peak) { s.peak = a; s.left = angle > 0; }
        s.kmh = Math.max(s.kmh, kmh);
        if (on) {
            const way = v * dt;
            s.metres += way; s.fill += way / STEP_M;
            s.points += a * way * s.mult;
            if (!s.fast && s.secs > 0.8) { s.fast = true; if (s.kmh >= 70) this._bonus(t, s, 'fast', 300); }
            if (s.metres >= s.farM) { s.farM += 50; this._bonus(t, s, 'far', 300); }
            const held = (k, yes, need, kind, points) => { const was = s[k]; s[k] = yes ? was + dt : 0; if (was < need && s[k] >= need) this._bonus(t, s, kind, points); };
            held('deepS', a >= 45, 1, 'deep', 400);
            held('lockS', this.now.counter >= 28, 0.8, 'lock', 250);
            held('steadyS', this.now.steady > 0.6 && a >= 20, 1.5, 'steady', 300);
        } else s.fill = Math.max(0, s.fill - 0.5 * dt);
        const m = Math.min(MULT_MAX, 1 + Math.floor(s.fill));
        if (m > s.mult) this._event(t, 'step', 'x' + m, 0);
        s.mult = m; s.top = Math.max(s.top, m); s.fill = Math.min(MULT_MAX - 1 + 0.999, s.fill);
        if (a >= SPIN_DEG) { s.spin = true; this.spun = true; }
        if (s.spin || t - s.inT > OFF_MS || kmh < MIN_KMH / 2) this._end(t);
    }
    _end(t) {
        const s = this.live, rows = this.tapeLive;
        this.live = null; this.tapeLive = null;
        if (!s) return;
        const secs = Math.max(0, (s.inT - s.at) / 1000);
        if (secs < MIN_S && !s.spin) return;
        const r = (x, k) => Math.round(x * k) / k, points = s.spin ? 0 : Math.round(s.points);
        const done = { v: SCORE_V, at: Math.round(s.at), secs: r(secs, 10), peak: Math.round(s.peak), left: s.left, kmh: Math.round(s.kmh), metres: Math.round(s.metres),
            points: points, links: s.links, spin: s.spin, top: s.top };
        // the turn rates from the slide's start to its last sample (t), the one at its start included: fewer than
        // MIN_RATE a second, and fewer than 70 % of what this car usually sends (a car that always sends fewer is not
        // doubted for it)
        const doubt = [], rate = (this.yawN - s.n0 + 1) / Math.max(0.05, (t - s.at) / 1000);
        if (s.gap) doubt.push('gap');
        if (this.usual !== null && rate < MIN_RATE && rate < 0.7 * this.usual) doubt.push('rate');
        if (doubt.length && !s.spin) done.doubt = doubt;
        const before = this.best;
        this.list.push(done);
        if (this.list.length > KEEP) this.list.shift();
        if (rows && rows.length > 4) {
            this.tapes.push({ at: done.at, rows: rows.map((q) => q.map((x, i) => Math.round((i ? x : x - s.at) * TAPE_K[i]))) });
            this._keepTapes();
        }
        this._event(t, s.spin ? 'spin' : 'end', s.spin ? 'Spin' : gradeOf(points).name, points, Object.assign({ record: trusted(done) && !!before && points > before.points }, done));
    }

    /** Straight and steady, all four wheels turn at the car's speed: that gives the raw number's scale. */
    _wheelScale(d) {
        const raw = d.wheels;
        if (!raw || !isNum(d.speed) || d.speed < 25 || !isNum(d.steer) || Math.abs(d.steer) > 8 || Math.abs(d.gLat || 0) > 0.08) return;
        if (!WHEELS.every((k) => isNum(raw[k]))) return;
        Object.keys(FORMS).some((f) => this._tryForm(f, WHEELS.map((k) => FORMS[f](raw[k])), d.speed));
    }
    /** One more sample for one form; true once that form gave the scale. */
    _tryForm(form, w, speed) {
        if (!w.every((x) => x > 0)) return false;
        const mean = (w[0] + w[1] + w[2] + w[3]) / 4, r = this.ratios[form] || (this.ratios[form] = []);
        if (w.some((x) => Math.abs(x / mean - 1) > 0.03)) return false;
        r.push([speed / mean, speed]);
        if (r.length > 200) r.shift();
        if (r.length < 80 || r.length % 20) return false;
        // believed only when it is one scale at different speeds
        const q = r.map((x) => x[0]).sort((a, b) => a - b), v = r.map((x) => x[1]), mid = q[q.length >> 1];
        const steady = (q[Math.floor(q.length * 0.9)] - q[Math.floor(q.length * 0.1)]) / mid < 0.03;
        if (!steady || Math.max.apply(null, v) - Math.min.apply(null, v) < 15) return false;
        this.scale = mid; this.form = form; this.ratios = {};
        return true;
    }
    wheels(raw) {
        if (!this.scale || !raw || !WHEELS.every((k) => isNum(raw[k]))) return null;
        const out = {}, count = FORMS[this.form];
        WHEELS.forEach((k) => { out[k] = Math.max(0, count(raw[k]) * this.scale); });
        return out;
    }
}

/** A tape at ms since the slide began: TAPE's numbers by name, between the two rows around it. */
function tapeAt(tape, ms) {
    const q = tape.rows, n = q.length;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const c = (lo + hi) >> 1; if (q[c][0] <= ms) lo = c; else hi = c; }
    const a = q[lo], b = q[hi], f = Math.max(0, Math.min(1, (ms - a[0]) / Math.max(1, b[0] - a[0]))), out = {};
    TAPE.forEach((k, i) => { out[k] = (a[i] + (b[i] - a[i]) * f) / TAPE_K[i]; });
    out.mult = b[9] / 10;
    return out;
}

module.exports = { Slide, Direction, Quiet, QUIET_MS, WHEELS, ON_DEG, MIN_KMH, SPIN_DEG, MULT_MAX, GRADES, gradeOf, tapeAt, TAPE, RATIO, DOUBT, GAP_MS, MIN_RATE };

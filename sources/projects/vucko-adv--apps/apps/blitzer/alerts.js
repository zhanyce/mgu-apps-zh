'use strict';
/**
 * alerts.js - which camera to warn about now, from the car's fix and the camera grid. No I/O: main.js feeds it,
 * the tests drive it.
 *
 *   const a = new Alerts(opts)        opts() -> { tol, red, mobile, useDir }, read on every update
 *   a.update(fix, db) -> view | null  fix = { lat, lon, heading (deg or null), kmh, t (ms) }
 *
 * view = { mode: 'cam', kind, d, limit, kmh, over, key }                     a camera ahead
 *      | { mode: 'section', limit, kmh, avg, remain, over, key }             inside an average-speed section
 *
 * A camera is "ahead" when the heading to it is within AHEAD_DEG of the car's heading (wider when close). A camera
 * with a direction checks traffic going that way: one whose direction is more than DIR_DEG from the car's heading is
 * for the other side of the road. Once passed (it falls behind or the distance grows), a camera is not warned about
 * again for PASSED_MS. An average-speed section starts when the car passes its start going towards its end, and
 * ends at the end (END_M), when the car leaves it (farther from the end than the section is long, plus LEAVE_M), or
 * after SECTION_MAX_MS. The average is the distance driven (the fixes added up) over the time.
 */
const geo = require('./geo');

const AHEAD_DEG = 22, AHEAD_NEAR_DEG = 60, NEAR_M = 80, DIR_DEG = 75;
const LOOK_S = 30, LOOK_MIN = 400, LOOK_MAX = 1500;     // warn this many seconds ahead, within these metres
const PASSED_MS = 180000, PASS_GROW_M = 25;
const START_M = 60, END_M = 80, LEAVE_M = 2000, SECTION_MAX_MS = 3 * 3600000, CAM_OVER_SECTION_M = 500;
const MIN_KMH = 8;
// (0.5.1) a camera further than LATERAL_FROM_M counts only within LATERAL_M of the line ahead (the 22° cone is some
// 600 m wide at 1.5 km: a parallel street's camera came in); not with keep (a motorway: the road decides there)
const LATERAL_M = 80, LATERAL_FROM_M = 250;
// (0.5.1) a camera ahead that drops out of the list for a moment (a heading spike, a bend) is held this long, not passed;
// passed is only behind the car (BEHIND_DEG) or further again; and a camera with no direction this close to one passed
// is for the other carriageway: passed with it
const HOLD_MS = 2500, BEHIND_DEG = 100, PAIR_M = 80, AT_M = 30;
// (0.6.2, the user: a 50 camera on Bulevar oslobodjenja, 150 m beside the Belgrade motorway, warned on it) a camera's
// road (its axis, from the pack) must run within AXIS_DEG of the car's way; the camera already warned about keeps its
// warning on a bend
const AXIS_DEG = 40;
// (0.8.0, the user: a camera on a nearby street the car is not on must not warn) a camera with its road's line (the
// pack's 7th field) warns only while the car is within ROAD_M of that line and running along it (ROAD_DEG); past the
// line's ends (it reaches ROAD_LINE_M along the road) the checks above decide as before. ROAD_M allows for the GPS in a
// city street and a wide road; a street one block over is 60 m and more away
const ROAD_M = 35, ROAD_DEG = 45;
// (0.8.0) speed bumps and school zones: warned about from this close only (they need no 30 s ahead)
const NEAR_KIND_M = 300;

/** The car against a camera's road line: { off: metres from the line, along: the line's bearing there, inside: false
 *  when the nearest point is past one of the line's ends (the line does not reach the car) } */
function roadOff(lat, lon, line) {
    const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540;
    let best = null;
    const n = line.length / 2;
    for (let i = 0; i < n - 1; i++) {
        const ax = (line[2 * i + 1] - lon) * kx, ay = (line[2 * i] - lat) * ky;
        const bx = (line[2 * i + 3] - lon) * kx, by = (line[2 * i + 2] - lat) * ky;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const u = L2 ? -(ax * dx + ay * dy) / L2 : 0, t = Math.max(0, Math.min(1, u));
        const d = Math.hypot(ax + dx * t, ay + dy * t);
        if (!best || d < best.off) best = { off: d, i, u, along: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 };
    }
    if (!best) return null;
    best.inside = !((best.i === 0 && best.u < 0) || (best.i === n - 2 && best.u > 1));
    return best;
}

class Alerts {
    constructor(opts) {
        this.opts = opts || (() => ({}));
        this.passed = new Map();     // key -> t passed
        this.cur = null;             // { key, minD, lastD }
        this.sec = null;             // the section the car is in
        this.last = null;            // the previous fix
    }

    /** a camera passed: quiet for PASSED_MS, and the ones with no direction right beside it (the other carriageway's) */
    _pass(c, t, db) {
        this.passed.set(c.key, t);
        if (db && db.near) db.near(c.lat, c.lon, PAIR_M).forEach((n) => { if (n.kind !== 'section' && (n.dir === null || n.dir === undefined)) this.passed.set(n.key, t); });
    }

    reset() { this.passed.clear(); this.cur = null; this.sec = null; this.last = null; }

    /** keep: (0.5.0) null, or which cameras may be warned about (main.js: on a motorway, the ones on it) */
    update(fix, db, keep) {
        const o = this.opts() || {}, tol = o.tol || 0, t = fix.t, hasHead = fix.heading !== null && fix.heading !== undefined;
        this.passed.forEach((at, k) => { if (t - at > PASSED_MS) this.passed.delete(k); });
        const step = this.last ? geo.dist(this.last.lat, this.last.lon, fix.lat, fix.lon) : 0;
        this.last = fix;

        let secView = null;
        if (this.sec) {
            const s = this.sec, toEnd = geo.dist(fix.lat, fix.lon, s.end[0], s.end[1]);
            s.dist += step;
            const ms = t - s.t0;
            if (toEnd < END_M || toEnd > s.len + LEAVE_M || ms > SECTION_MAX_MS) this.sec = null;
            else {
                const avg = ms > 3000 ? s.dist / (ms / 1000) * 3.6 : fix.kmh;
                secView = { mode: 'section', key: s.key, limit: s.limit, kmh: fix.kmh, avg: avg, remain: toEnd, len: s.len,
                    over: !!s.limit && avg > s.limit + tol };
            }
        }

        let cam = null;
        if (fix.heading !== null && fix.heading !== undefined && fix.kmh >= MIN_KMH) {
            const look = Math.max(LOOK_MIN, Math.min(LOOK_MAX, fix.kmh / 3.6 * LOOK_S));
            // (0.6.0) the camera warned about stays though the car slows down and the look-ahead shrinks (it went and came
            // back on the bench); only new ones must be within look
            const cur = this.cur && this.cur.key, list = db.near(fix.lat, fix.lon, Math.max(look, this.cur ? this.cur.lastD + 100 : 0));
            for (const c of list) {
                if (c.d > look && c.key !== cur) continue;
                if (this.passed.has(c.key) || (this.sec && this.sec.key === c.key)) continue;
                if (keep && !keep(c)) continue;
                if (c.legal === 'banned' && !o.banned) continue;
                if (c.kind === 'red' && o.red === false) continue;
                if (c.kind === 'mobile' && !o.mobile) continue;
                if ((c.kind === 'bump' && !o.bump) || (c.kind === 'school' && !o.school)) continue;
                if ((c.kind === 'bump' || c.kind === 'school') && c.d > NEAR_KIND_M && c.key !== cur) continue;
                const off = geo.angle(geo.bearing(fix.lat, fix.lon, c.lat, c.lon), fix.heading);
                if (!(off <= AHEAD_DEG || (c.d < NEAR_M && off <= AHEAD_NEAR_DEG))) continue;
                if (!keep && c.d > LATERAL_FROM_M && c.d * Math.sin(off * Math.PI / 180) > LATERAL_M) continue;
                if (c.dir !== null && c.dir !== undefined && o.useDir !== false && geo.angle(fix.heading, c.dir) > DIR_DEG) continue;
                if (c.axis !== null && c.axis !== undefined && c.key !== cur) { const x = geo.angle(fix.heading, c.axis); if (Math.min(x, 180 - x) > AXIS_DEG) continue; }
                // (0.8.0) on the camera's road: near its line and running along it (where the line reaches the car)
                // the camera warned about too (it may have started before the line reached the car), a little wider
                if (c.road && !keep) {
                    const r = roadOff(fix.lat, fix.lon, c.road), wide = c.key === cur ? 1.5 : 1;
                    if (r && r.inside) {
                        if (r.off > ROAD_M * wide) continue;
                        const x = geo.angle(fix.heading, r.along);
                        if (Math.min(x, 180 - x) > ROAD_DEG * wide) continue;
                    }
                }
                cam = c;
                break;
            }
        }

        // passing: the camera warned about falls behind, its distance grows, or it is gone from the list close by
        if (this.cur && (!cam || cam.key !== this.cur.key)) {
            const c = this.cur.cam, d = geo.dist(fix.lat, fix.lon, c.lat, c.lon);
            const behind = hasHead && d > 15 && geo.angle(geo.bearing(fix.lat, fix.lon, c.lat, c.lon), fix.heading) > BEHIND_DEG;
            // passed: behind the car, further again, or at it (AT_M) while another camera comes up
            if (behind || d > this.cur.minD + PASS_GROW_M || (cam && d < AT_M)) this._pass(c, t, db);
            else if (!cam && t - this.cur.seenAt < HOLD_MS) cam = Object.assign({}, c, { d, held: true });   // held: still ahead
            if (!cam || cam.key !== this.cur.key) this.cur = null;
        }
        if (cam && this.passed.has(cam.key)) cam = null;   // the other carriageway's, passed with the one just reached
        if (cam) {
            if (!this.cur) this.cur = { key: cam.key, cam, minD: cam.d, lastD: cam.d, seenAt: t };
            this.cur.lastD = cam.d;
            if (cam.d > this.cur.minD + PASS_GROW_M) { this._pass(cam, t, db); this.cur = null; cam = null; }
            else { this.cur.minD = Math.min(this.cur.minD, cam.d); if (!cam.held) this.cur.seenAt = t; }
        }
        // a section's start, reached: the section begins
        if (cam && cam.kind === 'section' && cam.d < START_M) {
            this.sec = { key: cam.key, end: cam.end, limit: cam.limit, len: cam.len, dist: 0, t0: t };
            this.passed.set(cam.key, t);
            this.cur = null;
            return { mode: 'section', key: cam.key, limit: cam.limit, kmh: fix.kmh, avg: fix.kmh, remain: cam.len, len: cam.len,
                over: !!cam.limit && fix.kmh > cam.limit + tol };
        }
        if (cam && (!secView || cam.d < CAM_OVER_SECTION_M)) {
            return { mode: 'cam', key: cam.key, kind: cam.kind, d: cam.d, limit: cam.limit, kmh: fix.kmh,
                over: !!cam.limit && fix.kmh > cam.limit + tol };
        }
        return secView;
    }
}

module.exports = Alerts;
module.exports.roadOff = roadOff;

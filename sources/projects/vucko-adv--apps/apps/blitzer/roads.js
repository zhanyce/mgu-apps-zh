'use strict';
/**
 * roads.js - motorway sections from junction to junction (the user, Dec 3 2026: "on the motorway the average speed is
 * measured from section to section: on at Obrenovac, the average to Ub, reset, Ub - Lajkovac, Lajkovac - Ljig ...").
 *
 * A pack's "roads" (tools/blitzer/build_packs.py, from OpenStreetMap's motorways): each one carriageway, one way:
 *   { ref: "A2", pts: [[lat, lon], ...], km: [metres along it at each point], j: [[point index, name], ...] (its
 *     junctions, in order), lim: [[point index, km/h], ...] (the limit from that point on) }
 * The car is matched to the nearest carriageway within MATCH_M going its way (heading within MATCH_DEG). Its place
 * along it says the section: from the junction behind to the one ahead (or the carriageway's start / end). The
 * average is the distance along the road since the section began over the time; crossing a junction starts the next
 * section from 0. Joined in the middle of a section (a slip road), the average counts from where the car joined.
 *
 *   const r = new Roads();  r.add(road) for each road of a loaded pack
 *   r.update(fix) -> null | { mode: 'road', key, ref, to, from, limit, kmh, avg, remain, len, joined, over(tol) }
 */
const geo = require('./geo');

const CELL = 0.01;                  // the segment grid, degrees
const MATCH_M = 35, MATCH_DEG = 40, LOST_MS = 8000, BACK_M = 60, MIN_AVG_MS = 3000;

class Roads {
    constructor() {
        this.roads = [];
        this.grid = new Map();      // cell -> [[road index, segment index]]
        this.state = null;          // { r, s0, t0, sec, joined, lastAt, s }
    }

    add(road) {
        if (!road || !Array.isArray(road.pts) || road.pts.length < 2) return;
        const ri = this.roads.length;
        road.jk = (road.j || []).map((x) => road.km[x[0]]);
        this.roads.push(road);
        for (let i = 0; i + 1 < road.pts.length; i++) {
            const a = road.pts[i], b = road.pts[i + 1];
            const i0 = Math.floor(Math.min(a[0], b[0]) / CELL), i1 = Math.floor(Math.max(a[0], b[0]) / CELL);
            const j0 = Math.floor(Math.min(a[1], b[1]) / CELL), j1 = Math.floor(Math.max(a[1], b[1]) / CELL);
            for (let p = i0; p <= i1; p++) for (let q = j0; q <= j1; q++) {
                const k = p + ':' + q;
                if (!this.grid.has(k)) this.grid.set(k, []);
                this.grid.get(k).push([ri, i]);
            }
        }
    }

    /** The carriageway the car is on: { r, i, s (metres along), d (metres off) } or null. */
    match(lat, lon, heading) {
        if (heading === null || heading === undefined) return null;
        const p = Math.floor(lat / CELL), q = Math.floor(lon / CELL), kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540;
        let best = null;
        for (let dp = -1; dp <= 1; dp++) for (let dq = -1; dq <= 1; dq++) {
            const cell = this.grid.get((p + dp) + ':' + (q + dq));
            if (!cell) continue;
            for (const [ri, i] of cell) {
                const R = this.roads[ri], a = R.pts[i], b = R.pts[i + 1];
                // the point on the segment nearest the car, in metres on a local flat plane
                const bx = (b[1] - a[1]) * kx, by = (b[0] - a[0]) * ky, cx = (lon - a[1]) * kx, cy = (lat - a[0]) * ky;
                const L2 = bx * bx + by * by, t = L2 > 0 ? Math.max(0, Math.min(1, (cx * bx + cy * by) / L2)) : 0;
                const d = Math.hypot(cx - bx * t, cy - by * t);
                if (d > MATCH_M || (best && d >= best.d)) continue;
                const h = (Math.atan2(bx, by) * 180 / Math.PI + 360) % 360;
                if (geo.angle(h, heading) > MATCH_DEG) continue;
                best = { r: ri, i, d, s: R.km[i] + (R.km[i + 1] - R.km[i]) * t };
            }
        }
        return best;
    }

    /** The section around metres s of road R: [index of the junction behind or -1, the junction ahead or R.j.length]. */
    _section(R, s) {
        let k = -1;
        while (k + 1 < R.jk.length && R.jk[k + 1] <= s) k++;
        return k;
    }

    _limit(R, i) {
        let v = null;
        for (const x of R.lim || []) { if (x[0] <= i) v = x[1]; else break; }
        return v;
    }

    /** The point s metres along road R and the road's heading there: [lat, lon, heading] (the demo drive). */
    static pointAt(R, s) {
        let i = 0;
        while (i + 2 < R.km.length && R.km[i + 1] < s) i++;
        const a = R.pts[i], b = R.pts[i + 1], L = R.km[i + 1] - R.km[i], t = L > 0 ? Math.max(0, Math.min(1, (s - R.km[i]) / L)) : 0;
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, geo.bearing(a[0], a[1], b[0], b[1])];
    }

    update(fix, tol) {
        const t = fix.t, m = this.match(fix.lat, fix.lon, fix.heading);
        let st = this.state;
        if (!m) {
            if (st && t - st.lastAt > LOST_MS) this.state = st = null;
            return st ? this._view(st, fix, tol) : null;
        }
        const R = this.roads[m.r], sec = this._section(R, m.s);
        if (!st || st.r !== m.r || m.s < st.s - BACK_M) {
            // on a carriageway (again): the average counts from here, as the car joined in the section's middle
            st = this.state = { r: m.r, sec, s0: m.s, t0: t, joined: true, s: m.s, i: m.i, lastAt: t };
        } else if (sec !== st.sec) {
            // past a junction: the next section from 0, at the junction itself (its time from the last two places)
            const js = R.jk[sec] !== undefined ? R.jk[sec] : m.s, f = m.s > st.s ? (js - st.s) / (m.s - st.s) : 1;
            const tj = st.lastAt + Math.max(0, Math.min(1, f)) * (t - st.lastAt);
            Object.assign(st, { sec, s0: js, t0: tj, joined: false });
        }
        Object.assign(st, { s: m.s, i: m.i, lastAt: t });
        return this._view(st, fix, tol);
    }

    _view(st, fix, tol) {
        const R = this.roads[st.r], ms = fix.t - st.t0, run = st.s - st.s0;
        const end = st.sec + 1 < R.jk.length ? R.jk[st.sec + 1] : R.km[R.km.length - 1];
        const start = st.sec >= 0 ? R.jk[st.sec] : 0;
        const avg = ms >= MIN_AVG_MS && run > 0 ? run / (ms / 1000) * 3.6 : fix.kmh;
        const limit = this._limit(R, st.i);
        const name = (k) => (k >= 0 && k < R.j.length ? R.j[k][1] : '');
        return { mode: 'road', key: 'road:' + st.r + ':' + st.sec, ref: R.ref, to: name(st.sec + 1), from: name(st.sec),
            limit, kmh: fix.kmh, avg, remain: Math.max(0, end - st.s), len: end - start, joined: st.joined,
            over: !!limit && avg > limit + (tol || 0) };
    }
}

module.exports = Roads;

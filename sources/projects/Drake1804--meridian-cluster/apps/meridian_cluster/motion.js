'use strict';
/* motion.js - movement for the drawing service, which plays lists of keys (time, value) by itself on every frame.
 *
 *   Glide  a value the car reports about ten times a second (the revs) becomes one unbroken movement. Each report starts
 *          a short curve from the place and speed the picture has at this moment to the reported value. It never runs past
 *          a reported value, and it comes to rest by itself when the reports stop, as they do when nothing changes.
 *   Fade   how visible something is, 0 to 1. It can turn round half-way without a jump. */

const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };      // a clock that never jumps, in ms
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, n) => { const f = Math.pow(10, n); return Math.round(v * f) / f; };

class Glide {
  /* send(keys): plays [[ms, value], ...] from now on. o.gap: the usual time between reports, o.min and o.max: how long one
   * curve may take, o.digits: decimals that matter */
  constructor(send, o) {
    o = o || {};
    this.send = send; this.gap = o.gap || 110; this.min = o.min || 70; this.max = o.max || 900; this.digits = o.digits === undefined ? 4 : o.digits;
    this.clock = o.clock || mono; this.wait = o.wait || setTimeout; this.unwait = o.unwait || clearTimeout;
    this.gaps = []; this.goal = null; this.last = null; this.curve = null; this.timer = null;
  }

  /* where the picture is now, and how fast it moves (per ms) */
  place(now) {
    const c = this.curve;
    if (!c) return { v: this.goal === null ? 0 : this.goal, s: 0 };
    const u = c.ms > 0 ? (now - c.t) / c.ms : 1;
    if (u >= 1) return { v: c.b, s: 0 };
    return { v: Glide.at(c, u), s: Glide.speed(c, u) };
  }

  /* a new report */
  to(v) {
    const now = this.clock(), p = this.place(now), since = this.last === null ? Infinity : now - this.last;
    if (since > 15 && since < 1500) { this.gaps.push(since); if (this.gaps.length > 9) this.gaps.shift(); }
    const usual = this.usual(), trend = this.goal === null || since > 1500 ? 0 : (v - this.goal) / Math.max(since, usual * 0.5);
    const first = this.goal === null;
    this.last = now; this.goal = v;
    this.run(now, p, v, trend, first ? this.min : clamp(usual * 1.5, this.min, this.max));
    this.unwait(this.timer);
    this.timer = this.wait(() => this.settle(), usual * 1.3);
    if (this.timer && this.timer.unref) this.timer.unref();
  }

  /* no new report came: arrive at rest */
  settle() {
    this.timer = null;
    const now = this.clock(), p = this.place(now);
    if (this.goal === null || (Math.abs(p.v - this.goal) < Math.pow(10, -this.digits) && p.s === 0)) return;
    this.run(now, p, this.goal, 0, clamp(this.usual(), this.min, 400));
  }

  /* starts from v without a movement: the next report glides from there */
  from(v) { this.unwait(this.timer); this.timer = null; this.curve = null; this.goal = v; this.last = null; this.gaps = []; }
  stop() { this.unwait(this.timer); this.timer = null; }

  usual() {
    if (this.gaps.length < 3) return this.gap;
    const g = this.gaps.slice().sort((a, b) => a - b);
    return g[g.length >> 1];
  }

  run(now, p, b, end, ms) {
    const way = b - p.v, mean = way / ms;
    let da = p.s * mean > 0 ? p.s : 0, db = end * mean > 0 ? (Math.abs(end) < Math.abs(mean) ? end : mean) : 0;       // a turn starts from rest
    if (mean !== 0) {                                       // a curve that keeps within these two speeds cannot run past its end
      const x = da / mean, y = db / mean, r = x * x + y * y;
      if (r > 9) { const f = 3 / Math.sqrt(r); da *= f; db *= f; }
    }
    const c = this.curve = { t: now, ms, a: p.v, b, da: da * ms, db: db * ms };
    const n = clamp(Math.ceil(ms / 40), 2, 10), keys = [];
    for (let i = 0; i <= n; i++) keys.push([Math.round(ms * i / n), round(Glide.at(c, i / n), this.digits)]);
    this.send(keys);
  }
}
Glide.at = (c, u) => { const u2 = u * u, u3 = u2 * u; return c.a + (c.b - c.a) * (3 * u2 - 2 * u3) + c.da * (u3 - 2 * u2 + u) + c.db * (u3 - u2); };
Glide.speed = (c, u) => ((c.b - c.a) * 6 * (u - u * u) + c.da * (3 * u * u - 4 * u + 1) + c.db * (3 * u * u - 2 * u)) / c.ms;

/* the service's own "ease_in_out", so that both sides agree on where a fade is */
const inOut = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u * u * u : 1 - 4 * Math.pow(1 - u, 3));

class Fade {
  constructor(v, clock) { this.a = this.b = v; this.t = 0; this.ms = 0; this.clock = clock || mono; }
  /* how visible it is now */
  now() { return this.ms > 0 ? this.a + (this.b - this.a) * inOut((this.clock() - this.t) / this.ms) : this.b; }
  done() { return this.ms <= 0 || this.clock() >= this.t + this.ms; }
  /* towards v; ms: for the whole way from 0 to 1, wait: how long nothing happens first. Returns { keys, ms }, or null if it is there already */
  to(v, ms, wait) {
    const p = this.now(); wait = wait || 0;
    if (v === this.b && (this.ms > 0 || p === v)) return null;
    const need = Math.round(ms * Math.abs(v - p));
    this.a = p; this.b = v; this.ms = need; this.t = this.clock() + wait;
    if (need < 10) { this.ms = 0; return { keys: null, ms: 0 }; }
    const keys = [[0, round(p, 4)]]; if (wait > 0) keys.push([wait, round(p, 4)]);
    keys.push([wait + need, v]);
    return { keys, ms: wait + need };
  }
  /* at once */
  jump(v) { this.a = this.b = v; this.ms = 0; }
}

module.exports = { Glide, Fade, inOut, mono, clamp, round };

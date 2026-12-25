'use strict';
/* light.js - the light that welcomes the driver, and the one that says goodbye.
 *
 * Getting in: a spark, the horizon, and a line that rises from it: the meridian. It parts, and its halves become the edges
 * of the two panels. Leaving: the edges close like a curtain, become one line, and it sinks into a last spark.
 *
 * Where everything is at a moment is a sum over time and nothing else. The cluster gets it as four lists of keys before the
 * light begins and plays them by itself on every frame, so neither the app nor the slow line to the cluster can make it
 * stutter. A list has only as many keys as it takes to stay within a third of a pixel. The shader LIGHT (shaders.js) draws it.
 *
 *   u_line   the middle of the right line above and below, from the middle of the cluster; how high it begins; how black it is outside the lines
 *   u_beam   the line's light, how white it is, how wide; the spark's light
 *   u_ray    the light along the floor: length and light away from the line, length and light towards the middle
 *   u_glow   the spark's size, the word's light, the glow around it, how much of its own color the floor's light has */
const { clamp } = require('./motion');

const FLOOR = 624, WING = 404, EDGE = 13, TOP = 411.5, LOW = TOP + 220 * Math.tan(20 * Math.PI / 180);

const mix = (a, b, k) => a + (b - a) * k, at = (t, a, b) => clamp((t - a) / (b - a), 0, 1), soft = (k) => k * k * (3 - 2 * k);
const glide = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2), out = (k) => 1 - Math.pow(1 - k, 3), far = (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k));
const pulse = (t, a, d) => (t < a ? 0 : Math.exp(-(t - a) / d));

function getIn(t) {
  const rise = out(at(t, 0.55, 1.25)), part = glide(at(t, 1.45, 2.4)), lamp = soft(at(t, 0, 0.35)), dock = 0.8 * pulse(t, 2.36, 0.28) * (1 - at(t, 3.4, 3.9));
  const beam = at(t, 0.55, 0.7) * (1 - at(t, 2.42, 2.62)), white = 1 - 0.75 * soft(at(t, 1.6, 2.4)), all = beam + dock;      // the halves flash as they arrive
  return {
    u_line: [TOP * part, LOW * part, mix(mix(FLOOR - 2, 168, rise), WING, part), 0],
    u_beam: [all, all > 0 ? (beam * white + dock * 0.6) / all : 1, mix(5 + 3 * pulse(t, 1.25, 0.12), EDGE, part), lamp * (1 - soft(at(t, 1.4, 1.75)))],
    u_ray: [860 * far(at(t, 0.22, 1.2)) * mix(1, 0.52, part), 0.95 * lamp * (1 - soft(at(t, 2.2, 2.7))), 340 * part, part > 0 ? 0.7 * (1 - part) : 0],
    u_glow: [1 + 0.5 * rise, 0.95 * soft(at(t, 1.46, 1.6)) * (1 - soft(at(t, 3.3, 4))), 0.2 * soft(at(t, 1.5, 2)) * (1 - soft(at(t, 3.1, 4))), 0.35 + 0.65 * part]
  };
}

function leave(t) {
  const shut = glide(at(t, 0.75, 1.75)), p = 1 - shut, fall = Math.pow(at(t, 1.92, 2.34), 2.2), join = pulse(t, 1.74, 0.16), hit = pulse(t, 2.34, 0.3), last = at(t, 2.2, 2.34) * (1 - soft(at(t, 2.55, 3.3)));
  return {
    u_line: [TOP * p, LOW * p, mix(mix(WING, 214, shut), FLOOR - 1, fall), soft(at(t, 0.35, 0.85))],
    u_beam: [at(t, 0.48, 0.68) * (1 - at(t, 2.3, 2.36)), mix(0.2 + 0.5 * shut, 0.6 + 0.4 * join, at(t, 1.7, 1.75)), mix(5, EDGE, p) + 6 * join, last * (0.7 + 0.5 * hit)],
    u_ray: t < 2 ? [mix(440, 120, shut), 0.8 * at(t, 0.4, 0.8) * (1 - at(t, 1.5, 1.8)), Math.max(1, Math.min(LOW * p, 200)), 0.5 * at(t, 0.8, 1.2) * p]
      : [(90 + 420 * out(at(t, 2.3, 2.6))) * (1 - 0.8 * soft(at(t, 2.6, 3.2))), 0.9 * last, 1, 0],
    u_glow: [0.8 + 0.7 * hit - 0.3 * at(t, 2.6, 3.3), 0, 0, 1]
  };
}

/* how far a value may be off between two keys */
const NEAR = { u_line: [0.3, 0.3, 0.3, 0.006], u_beam: [0.008, 0.012, 0.06, 0.006], u_ray: [1.5, 0.006, 1.5, 0.006], u_glow: [0.012, 0.004, 0.0015, 0.01] };
const STEP = 10;

/* { u_line: [[ms, a, b, c, d], ...], ... } of a movement that lasts "ms" */
function keys(f, ms) {
  const all = [], K = {}; for (let t = 0; t <= ms; t += STEP) all.push(f(t / 1000));
  Object.keys(NEAR).forEach((n) => {
    const v = all.map((s) => s[n]), near = NEAR[n], keep = [0], todo = [[0, v.length - 1]];
    while (todo.length) {                                    // where a straight line is off by most comes another key
      const r = todo.pop(), a = r[0], b = r[1]; let worst = 1, k = -1;
      for (let i = a + 1; i < b; i++) for (let j = 0; j < 4; j++) { const e = Math.abs(v[a][j] + (v[b][j] - v[a][j]) * (i - a) / (b - a) - v[i][j]) / near[j]; if (e > worst) { worst = e; k = i; } }
      if (k < 0) keep.push(b); else todo.push([k, b], [a, k]);
    }
    K[n] = keep.map((i) => [i * STEP].concat(v[i].map((x) => Math.round(x * 1e4) / 1e4)));
  });
  return K;
}

/* ms: how long it takes, box: the part of the cluster it needs */
const IN = { f: getIn, ms: 4000, box: [100, 130, 1720, 590] }, OUT = { f: leave, ms: 3400, box: [100, 0, 1720, 720] };
[IN, OUT].forEach((m) => { m.keys = keys(m.f, m.ms); });

module.exports = { IN, OUT };

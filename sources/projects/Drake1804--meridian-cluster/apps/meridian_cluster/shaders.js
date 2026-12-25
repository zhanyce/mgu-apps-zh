'use strict';
/* shaders.js - everything that is not lettering is drawn by these small fragment shaders (GLSL ES 1.00): glass panels,
 * rev bar, temperature scales, signs, lines. Each layer has its own small rectangle and shader; there are no loops, and
 * every edge is smoothed by its distance in pixels.
 *
 * Common to all: u_r = the layer's rectangle in panel pixels, u_a = how visible its group is. The result is
 * premultiplied (blend "premultiplied"). Positions are measured from the layer's own corner, so that they stay small. */

const make = (name, body) => '#version 100\n// ' + name + '\n#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
  'varying vec2 v_uv;\nuniform vec4 u_r;\nuniform float u_a;\n' + body;

/* tan and cos of 20 degrees: the angle everything leans at */
const LEAN = 'const float L = 0.36397;\nconst float N = 0.93969;\n';
const OVER = 'void over(inout vec4 d, vec3 c, float a) { d = vec4(c * a, a) + d * (1.0 - a); }\n';
const EASE = 'float ease(float k) { k = clamp(k, 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }\n';
/* how much of a Gaussian lies left of x: a soft edge, as a blurred shape has it */
const SOFT = 'float soft(float x) { return 1.0 / (1.0 + exp(-1.7 * x)); }\n';
/* share of a pixel (centre v) that lies between a and b */
const SPAN = 'float span(float v, float a, float b) { return clamp(min(v + 0.5, b) - max(v - 0.5, a), 0.0, 1.0); }\n';
/* dark gradients get half a step of noise, or they show bands */
const GRAIN = 'float grain(vec2 p) { return (fract(52.98292 * fract(dot(p, vec2(0.0671106, 0.0058372)))) - 0.5) / 255.0; }\n';
const WHITE = 'vec3(0.9412, 0.9608, 0.9804)';

/* the light of a bright edge: glow, the slab itself, a fine line along its outer side. x from the edge's line, y from the top */
const EDGE = 'void edge(inout vec4 o, vec3 c, float s, float y, float h, float t, float a, float clip) {\n' +
  '  float m = (s - t * 0.5) * N, w = t * 0.5 * N;\n' +
  '  over(o, c, 0.45 * (soft((m + w) / 8.0) - soft((m - w) / 8.0)) * soft(y / 8.0) * soft((h - y) / 8.0) * a * clip);\n' +
  '  float iny = step(0.0, y) * step(y, h) * clip, k = y / h * 2.0;\n' +
  '  over(o, k < 1.0 ? mix(mix(c, ' + WHITE + ', 0.22), c, k) : c * mix(1.0, 0.84, k - 1.0), clamp(s * N + 0.5, 0.0, 1.0) * clamp((t - s) * N + 0.5, 0.0, 1.0) * iny * a);\n' +
  '  over(o, mix(c, ' + WHITE + ', 0.6), 0.75 * span(s * N, 0.0, 1.5) * iny * a);\n}\n';
/* the edge's light falling onto the glass, and the thin lines at top and bottom */
const GLOW = 'float fall(vec2 q) { float k = dot(q, vec2(190.0, -69.15)) / 40881.7; return k < 0.35 ? mix(0.24, 0.09, clamp(k / 0.35, 0.0, 1.0)) : mix(0.09, 0.0, clamp((k - 0.35) / 0.65, 0.0, 1.0)); }\n' +
  'float topline(float x, float y, float w, float t) { return step(t, x) * step(x, t + w * 0.8) * step(0.0, y) * span(y, 0.0, 1.4) * 0.6 * clamp(1.0 - x / (w * 0.8), 0.0, 1.0); }\n' +
  'float bottomline(float x, float y, float w, float h, float t, float d) { float k = (x - d) / (w * 0.92) * 2.0; return step(d + t - 2.0, x) * step(y, h) * span(y, h - 2.2, h) * (k < 1.0 ? mix(0.95, 0.5, max(k, 0.0)) : max(0.0, mix(0.5, 0.0, k - 1.0))); }\n';

/* one of the two big panels. u_x: where its inner top corner is in the layer, u_side: 1 the right one, -1 its mirror image */
const PANEL = make('panel', LEAN + OVER + SOFT + SPAN + GRAIN + EDGE + GLOW + 'uniform vec3 u_c;\nuniform float u_x, u_side, u_grow;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw;\n' +
  '  float x = (p.x - u_x) * u_side, y = p.y, s = x - y * L, g = u_grow, f = y - 220.0;\n' +
  '  const float D = 80.07;\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  if (f > 0.0) {\n' +                                                                          // the floor: glossy black, a short reflection
  '    float r = x - D;\n' +
  '    over(o, vec3(0.0), clamp((r + 16.0) / 80.0, 0.0, 1.0));\n' +
  '    float k = (f - 2.0) / 22.0, on = step(0.0, k) * step(k, 1.0), q = (r + k * 8.74) * N;\n' +
  '    over(o, u_c, 0.4 * g * (1.0 - k) * on * clamp(q + 0.5, 0.0, 1.0) * clamp(12.2 - q + 0.5, 0.0, 1.0));\n' +
  '    float e = length(vec2(r - 13.0, (f - 2.0) / 0.075)) / 290.0;\n' +
  '    over(o, u_c, g * on * clamp(q - 12.2 + 0.5, 0.0, 1.0) * (e < 0.5 ? mix(0.3, 0.1, e * 2.0) : max(0.0, mix(0.1, 0.0, e * 2.0 - 1.0))));\n' +
  '  } else {\n' +
  '    float c = clamp((s - 12.0) * N + 0.5, 0.0, 1.0) * clamp((471.0 - s) * N + 0.5, 0.0, 1.0) * g, k = x / (471.0 + D);\n' +
  '    vec4 v = k < 0.45 ? mix(vec4(0.0667, 0.0941, 0.1529, 0.95), vec4(0.0314, 0.0471, 0.0824, 0.95), max(k, 0.0) / 0.45) : k < 0.8 ? mix(vec4(0.0314, 0.0471, 0.0824, 0.95), vec4(0.0078, 0.0157, 0.0314, 0.92), (k - 0.45) / 0.35) : mix(vec4(0.0078, 0.0157, 0.0314, 0.92), vec4(0.0), min((k - 0.8) * 5.0, 1.0));\n' +
  '    over(o, v.rgb, v.a * c);\n' +
  '    over(o, u_c, fall(vec2(x - 13.0 - D * 0.5, y - 110.0)) * c);\n' +
  '    over(o, u_c, topline(x, y, 471.0, 13.0) * g);\n' +
  '    over(o, u_c, bottomline(x, y, 471.0, 220.0, 13.0, D) * g);\n' +
  '  }\n' +
  '  edge(o, u_c, s, y, 220.0, 13.0, g, step(220.0 * (1.0 - g), y));\n' +
  '  o.rgb += grain(p) * o.a;\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* a closed card. u_g: its place in the layer and size, u_near: how much of its upper part is filled (-1: a card without that) */
const CARD = make('card', LEAN + OVER + SOFT + SPAN + GRAIN + EDGE + GLOW + 'uniform vec3 u_c;\nuniform vec4 u_g;\nuniform float u_near;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw;\n' +
  '  float x = p.x - u_g.x, y = p.y - u_g.y, w = u_g.z, h = u_g.w, D = h * L, s = x - y * L, ys = y - 10.0, xs = x - ys * L;\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  over(o, vec3(0.0), 0.665 * (soft((xs - 8.0) * N / 15.0) - soft((xs - w) * N / 15.0)) * (soft(ys / 15.0) - soft((ys - h) / 15.0)));\n' +
  '  float r = (w - s) * N, b = h - y, d = min(min((s - 8.0) * N, r), min(y, b));\n' +
  '  if (r < 12.0 && y < 12.0) d = 12.0 - length(vec2(12.0 - r, 12.0 - y));\n' +
  '  if (r < 7.0 && b < 7.0) d = 7.0 - length(vec2(7.0 - r, 7.0 - b));\n' +
  '  float c = clamp(d + 0.5, 0.0, 1.0), k = x / (w + D);\n' +
  '  over(o, k < 0.7 ? mix(vec3(0.0667, 0.0941, 0.1529), vec3(0.0314, 0.0471, 0.0824), max(k, 0.0) / 0.7) : mix(vec3(0.0314, 0.0471, 0.0824), vec3(0.0275, 0.0392, 0.0706), (k - 0.7) / 0.3), 0.95 * c);\n' +
  '  over(o, u_c, fall(vec2(x - 9.0 - D * 0.5, y - h * 0.5)) * c);\n' +
  '  over(o, u_c, topline(x, y, w, 9.0));\n' +
  '  over(o, u_c, bottomline(x, y, w, h, 9.0, D));\n' +
  '  edge(o, u_c, s, y, h, 9.0, 1.0, 1.0);\n' +
  '  if (u_near >= 0.0) {\n' +
  '    float q = (x - 9.0 - (y - 1.4) * L) * N;\n' +
  '    over(o, vec3(0.2941, 0.5882, 1.0), 0.24 * clamp(q + 0.5, 0.0, 1.0) * clamp((w - 14.0) * u_near * N - q + 0.5, 0.0, 1.0) * span(y, 1.4, 100.4));\n' +
  '    over(o, vec3(1.0), 0.12 * span(y, 100.0, 101.4) * span(x, 47.03, 35.03 + w));\n' +
  '  }\n' +
  '  o.rgb += grain(p) * o.a;\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* the revs: 14 blocks of 500, frosted where the oil is still too cold for them, red from 6,500. u_rpm in thousands,
 * u_lim = how many blocks are free (a fraction while one thaws), u_over: revving into the frost */
const REVS = make('revs', LEAN + OVER + EASE + SOFT + 'uniform float u_rpm, u_lim, u_over, u_live, u_grow;\n' +
  'void main() {\n' +
  '  vec2 q = v_uv * u_r.zw - vec2(20.0, 24.0);\n' +
  '  float s = q.x - q.y * L, b = floor(s / 28.5), l = s - b * 28.5, t = clamp(q.y / 58.0, 0.0, 1.0);\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  if (b >= 0.0 && b < 14.0) {\n' +
  '    float c = clamp((l - 2.0) * N + 0.5, 0.0, 1.0) * clamp((26.5 - l) * N + 0.5, 0.0, 1.0) * step(0.0, q.y) * step(q.y, 58.0);\n' +
  '    bool hot = b > 12.5;\n' +
  '    vec4 k = hot ? mix(vec4(0.9216, 0.1882, 0.1490, 0.95), vec4(0.5882, 0.0863, 0.0706, 0.85), t) : mix(vec4(0.7843, 0.8431, 0.9216, 0.17), vec4(0.6275, 0.7059, 0.8235, 0.07), t);\n' +
  '    over(o, k.rgb, k.a * c);\n' +
  '    if (!hot) {\n' +
  '      k = t < 0.5 ? mix(vec4(0.5608, 0.8157, 1.0, 0.72), vec4(0.3451, 0.6431, 0.9098, 0.42), t * 2.0) : mix(vec4(0.3451, 0.6431, 0.9098, 0.42), vec4(0.2353, 0.5020, 0.7843, 0.24), t * 2.0 - 1.0);\n' +
  '      over(o, k.rgb, k.a * ease(b + 1.0 - u_lim) * c);\n' +
  '    }\n' +
  '    float part = clamp(u_rpm * 2.0 - b, 0.0, 1.0);\n' +
  '    if (part > 0.0) {\n' +                                                                      // brighter towards the front
  '      float lit = mix(0.26, 0.98, pow(clamp((b * 0.5 + 0.4) / max(u_rpm, 0.5), 0.0, 1.0), 1.5));\n' +
  '      vec3 m = hot ? vec3(1.0, 0.2745, 0.2196) : b > u_lim - 0.01 ? mix(' + WHITE + ', vec3(1.0, 0.6745, 0.1490), u_over) : ' + WHITE + ';\n' +
  '      over(o, mix(m, mix(m, vec3(0.2353, 0.2902, 0.3765), 0.42), t), lit * c * (part < 1.0 ? clamp((part * 28.5 - l) * N + 0.5, 0.0, 1.0) : 1.0));\n' +
  '    }\n' +
  '    o *= ease(u_grow * 2.2 - b / 14.0);\n' +
  '  }\n' +
  '  float n = (s - u_rpm * 57.0) * N, y = q.y + 8.0;\n' +                                        // the front edge stands a little proud of the bar
  '  if (u_rpm > 0.02 && abs(n) < 24.0) {\n' +
  '    vec3 c = u_over > 0.5 ? vec3(1.0, 0.6745, 0.1490) : u_rpm > 6.5 ? vec3(1.0, 0.2745, 0.2196) : ' + WHITE + ';\n' +
  '    over(o, c, 0.8 * (soft((n + 2.82) / 7.0) - soft((n - 2.82) / 7.0)) * (soft(y / 7.0) - soft((y - 74.0) / 7.0)));\n' +
  '    over(o, c, clamp(3.32 - abs(n), 0.0, 1.0) * step(0.0, y) * step(y, 74.0));\n' +
  '  }\n' +
  '  gl_FragColor = o * u_live * u_a;\n}\n');

/* pictures from the atlas: u_cell = place and size in it, u_px = one atlas pixel */
const ART = 'uniform sampler2D u_atlas;\nuniform vec4 u_cell;\nuniform vec2 u_px;\n' +
  'float art(vec2 p) { return p.x < u_cell.z && p.y < u_cell.w && p.x > 0.0 && p.y > 0.0 ? texture2D(u_atlas, (u_cell.xy + p) * u_px).r : 0.0; }\n';

/* the numbers 1 to 7 over the revs */
const SCALE = make('scale', OVER + EASE + ART + 'uniform float u_rpm, u_lim, u_live, u_grow;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw;\n' +
  '  float v = floor((p.x + 3.5) / 57.0) + 1.0, lim = u_lim * 0.5;\n' +
  '  bool hot = v > 6.5, cold = !hot && lim < 6.49 && v > lim + 0.01;\n' +
  '  vec3 c = hot ? vec3(1.0, 0.4588, 0.4078) : cold ? vec3(0.6039, 0.8314, 1.0) : vec3(0.9569, 0.9686, 0.9804);\n' +
  '  float a = hot || cold ? 0.9 : mix(0.62, 1.0, clamp((u_rpm - v + 0.35) / 0.35, 0.0, 1.0));\n' +
  '  a *= art(p) * ease(u_grow * 2.2 - v / 7.0) * u_live * u_a;\n' +
  '  gl_FragColor = vec4(c * a, a);\n}\n');

/* a temperature: its icon, a scale in three parts (cold, right, hot), a leaning marker. u_z: how bright each part is, u_at: the marker, 0 to 1,
 * u_c: its color and u_i: the icon's */
const HEAT = make('heat', LEAN + OVER + SPAN + ART + 'uniform vec3 u_c, u_i, u_z;\nuniform float u_at;\n' +
  'float slab(vec2 p, float x, float w) { float s = (p.x - x - (p.y - 51.5) * L) * N; return clamp(s + 0.5, 0.0, 1.0) * clamp(w * N - s + 0.5, 0.0, 1.0) * span(p.y, 51.5, 65.5); }\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw;\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  over(o, u_i, art(p));\n' +
  '  float y = span(p.y, 57.0, 60.0);\n' +
  '  over(o, vec3(0.3451, 0.7059, 1.0), u_z.x * y * span(p.x, 4.0, 58.94));\n' +
  '  over(o, vec3(0.9333, 0.9529, 0.9725), u_z.y * y * span(p.x, 61.94, 135.3));\n' +
  '  over(o, vec3(1.0, 0.2902, 0.2353), u_z.z * y * span(p.x, 138.3, 170.0));\n' +
  '  float m = 7.0 + u_at * 154.0;\n' +
  '  over(o, vec3(0.0157, 0.0235, 0.0431), slab(p, m - 5.5, 12.0));\n' +
  '  over(o, u_c, slab(p, m - 2.5, 6.0));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

const ROUND = 'float inside(vec2 p, vec2 half_, float r) { vec2 q = abs(p) - half_ + r; return r - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0); }\n';

/* pixels from p to the line between a and b */
const SEG = 'float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a, q = p - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }\n';

/* the speed limit: the American plate, or the round sign of the rest of the world. Below it the next one, small, with an
 * arrow that says ahead. u_next: how much of that is to be seen */
const SIGN = make('sign', OVER + ROUND + SEG + ART + 'uniform float u_us, u_next;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw - 41.0, q = p - vec2(0.0, 67.0);\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  vec3 paper = vec3(0.9020, 0.9176, 0.9294), ink = vec3(0.0824, 0.0980, 0.1176), red = vec3(0.8471, 0.1373, 0.1098);\n' +
  '  if (p.y > 43.0) {\n' +
  '    float r = length(q);\n' +
  '    over(o, vec3(0.7765, 0.8118, 0.8510), clamp(2.0 - min(seg(q, vec2(-33.0, 13.0), vec2(-33.0, -12.0)), seg(vec2(abs(q.x + 33.0), q.y), vec2(7.0, -4.0), vec2(0.0, -12.0))), 0.0, 1.0));\n' +
  '    if (u_us > 0.5) {\n' +
  '      over(o, paper, clamp(inside(q, vec2(17.0, 21.0), 5.0) + 0.5, 0.0, 1.0));\n' +
  '      over(o, ink, clamp(1.25 - abs(inside(q, vec2(14.6, 18.6), 3.4)), 0.0, 1.0));\n' +
  '    } else {\n' +
  '      over(o, paper, clamp(21.5 - r, 0.0, 1.0));\n' +
  '      over(o, red, clamp(2.9 - abs(r - 18.0), 0.0, 1.0));\n' +
  '    }\n' +
  '    o *= u_next;\n' +
  '  } else if (u_us > 0.5) {\n' +
  '    over(o, paper, clamp(inside(p, vec2(31.0, 39.0), 8.0) + 0.5, 0.0, 1.0));\n' +
  '    over(o, ink, clamp(1.6 - abs(inside(p, vec2(27.6, 35.6), 5.6)), 0.0, 1.0));\n' +
  '    over(o, ink, art(p + vec2(28.0, 32.0)));\n' +
  '  } else {\n' +
  '    float r = length(p);\n' +
  '    over(o, paper, clamp(37.5 - r, 0.0, 1.0));\n' +
  '    over(o, red, clamp(4.6 - abs(r - 31.8), 0.0, 1.0));\n' +
  '  }\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* The car from above, front up, and what is wrong with it: a wheel, a door, the tailgate (u_lid.x), the hood (u_lid.y). Its
 * lines are a picture (u_cell), its body one more (u_body); the rest is drawn here, in hundredths of its length.
 * u_at: its middle, the size of a hundredth, and 1 for the small one, where everything that matters is thicker.
 * u_i: the color of its lines, u_c: of a wheel, u_d: of what is open, u_beat: how bright all of it is.
 * u_line: left, top, width, brightness of the line under it, u_l: its color */
const CAR = make('car', OVER + ROUND + SEG + SPAN + SOFT + ART + 'uniform vec4 u_body, u_at, u_wheel, u_door, u_line;\nuniform vec2 u_lid;\nuniform vec3 u_i, u_c, u_d, u_l;\nuniform float u_beat;\n' +
  'void glow(inout vec4 o, vec3 c, float d, float r, float a) { over(o, c, a * max(0.75 * soft(d / r) * step(-3.0 * r, d), clamp(d + 0.5, 0.0, 1.0))); }\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw, c = p - u_at.xy, q = c / u_at.z, m = abs(q);\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  float z = u_at.z, t = u_at.w, left = step(q.x, 0.0), front = step(q.y, 0.0);\n' +
  '  float w = dot(u_wheel, vec4(left * front, (1.0 - left) * front, left * (1.0 - front), (1.0 - left) * (1.0 - front)));\n' +
  '  if (w > 0.0) glow(o, u_c, inside(m - vec2(23.5 + 1.5 * t, 29.0), vec2(5.0 + 1.5 * t, 11.5 + 2.0 * t), 3.0) * z, 6.0, w);\n' +
  '  vec2 k = c + u_cell.zw * 0.5;\n' +
  '  if (k.x > 0.0 && k.y > 0.0 && k.x < u_cell.z && k.y < u_cell.w) {\n' +
  '    over(o, vec3(0.0471, 0.0667, 0.0980), texture2D(u_atlas, (u_body.xy + k) * u_px).r);\n' +
  '    over(o, u_i, art(k) * (1.0 - w * step(20.5 + t, m.x)));\n' +
  '  }\n' +
  '  vec2 d = left > 0.5 ? u_door.xz : u_door.yw, e = vec2(40.5 + 3.0 * t, 13.0 + 3.0 * t);\n' +
  '  if (d.x > 0.0) glow(o, u_d, (3.0 + 1.75 * t - seg(vec2(m.x, q.y), vec2(21.5, -13.0), vec2(e.x, e.y - 13.0))) * z, 5.0, d.x);\n' +
  '  if (d.y > 0.0) glow(o, u_d, (3.0 + 1.75 * t - seg(vec2(m.x, q.y), vec2(21.5, 9.0), vec2(e.x, e.y + 9.0))) * z, 5.0, d.y);\n' +
  '  if (u_lid.x > 0.0) glow(o, u_d, min(min(q.y - 51.0, 62.0 - q.y), (16.0 - (q.y - 51.0) * 0.27273 - m.x) * 0.965) * z, 5.0, u_lid.x);\n' +
  '  if (u_lid.y > 0.0) glow(o, u_d, min(min(q.y + 41.0 - m.x * m.x * 0.02367, m.x * m.x * 0.02041 - 25.0 - q.y), 13.0 + (q.y + 37.0) * 0.0625 - m.x) * z, 5.0, u_lid.y);\n' +
  '  o *= u_beat;\n' +
  '  over(o, u_l, u_line.w * span(p.y, u_line.y, u_line.y + 2.4) * span(p.x, u_line.x, u_line.x + u_line.z));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* what the drive's three numbers stand on: the map or the music steps back, most of all behind them, and a copper line under
 * each. u_col: where the first one begins, how wide each is, how far it is to the next, how many. Positions are the cluster's own */
const DARK = make('dark', OVER + SPAN + 'uniform vec4 u_col;\nuniform vec3 u_c;\n' +
  'void main() {\n' +
  '  vec2 p = u_r.xy + v_uv * u_r.zw;\n' +
  '  float r = length((p - vec2(960.0, 268.0)) / vec2(640.0, 170.0)), e = r < 0.62 ? 1.0 - r * 0.09677 : max(0.0, (1.0 - r) * 2.47368);\n' +
  '  vec4 o = vec4(0.0, 0.0, 0.0, 1.0 - 0.2 * (1.0 - e));\n' +
  '  float x = p.x - u_col.x, i = floor(x / u_col.z);\n' +
  '  over(o, u_c, 0.9 * step(0.0, x) * step(i, u_col.w - 0.5) * span(x - i * u_col.z, 0.0, u_col.y) * span(p.y, 330.0, 333.0));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* a plain rounded plate, for the number of an exit */
const PLATE = make('plate', ROUND + 'uniform vec3 u_c;\nvoid main() { float a = clamp(inside(v_uv * u_r.zw - u_r.zw * 0.5, u_r.zw * 0.5, 5.0) + 0.5, 0.0, 1.0) * u_a; gl_FragColor = vec4(u_c * a, a); }\n');

/* a cover: rounded corners, a hairline around it; dimmed with two bars while the music is paused */
const COVER = make('cover', OVER + ROUND + SPAN + 'uniform sampler2D u_tex;\nuniform vec4 u_cell;\nuniform vec2 u_px;\nuniform float u_rad, u_pause;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw;\n' +
  '  float d = inside(p - u_r.zw * 0.5, u_r.zw * 0.5, u_rad), q = u_r.z / 44.0;\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  over(o, texture2D(u_tex, (u_cell.xy + p) * u_px).rgb, clamp(d + 0.5, 0.0, 1.0));\n' +
  '  over(o, vec3(1.0), 0.14 * clamp(1.1 - abs(d - 0.6), 0.0, 1.0));\n' +
  '  o *= mix(1.0, 0.55, u_pause);\n' +
  '  over(o, vec3(1.0), u_pause * span(p.y, 13.0 * q, 31.0 * q) * (span(p.x, 15.0 * q, 20.0 * q) + span(p.x, 24.0 * q, 29.0 * q)));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* a line, partly filled. u_t: its own colour, u_f: the filled part, u_fill 0 to 1 (below 0: nothing) */
const BAR = make('bar', OVER + SPAN + 'uniform vec4 u_t, u_f;\nuniform float u_fill;\n' +
  'void main() {\n' +
  '  float x = v_uv.x * u_r.z;\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  over(o, u_t.rgb, u_t.a);\n' +
  '  over(o, u_f.rgb, u_f.a * step(0.0, u_fill) * span(x, 0.0, max(u_r.w, u_r.z * clamp(u_fill, 0.0, 1.0))));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* a call: the handset on green; a ring runs outwards while it rings (u_ring 1) */
const CALL = make('call', OVER + ART + 'uniform float u_time, u_rad, u_out, u_ring;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw - u_r.zw * 0.5;\n' +
  '  float r = length(p), k = fract(u_time / 1.4);\n' +
  '  vec4 o = vec4(0.0);\n' +
  '  over(o, vec3(0.2392, 0.8627, 0.5176), u_ring * (1.0 - k) * 0.7 * clamp(2.0 - abs(r - u_out * (0.72 + 0.4 * k)), 0.0, 1.0));\n' +
  '  over(o, vec3(0.1373, 0.6392, 0.3529), clamp(u_rad - r + 0.5, 0.0, 1.0));\n' +
  '  over(o, vec3(1.0), art(p + u_cell.zw * 0.5));\n' +
  '  gl_FragColor = o * u_a;\n}\n');

/* the map runs out softly: black at its edge, then in an S to full light. u_ax: the way in (x, y), how far along it the edge
 * is already, and how much further back both ends of a side are: at the top they hang down with the cluster's frame */
const SHADE = make('shade', 'uniform vec4 u_ax;\n' +
  'void main() { float x = abs(v_uv.x * 2.0 - 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - smoothstep(0.0, 1.0, dot(v_uv, u_ax.xy) + u_ax.z - u_ax.w * x * x * x)) * u_a); }\n');

/* the blurred cover behind the music. u_one, u_two: the last song's and this one's, or the other way round; u_mix: how much of
 * the second. Its sides run out like the map's (SHADE, sides() in theme.js), only softer, and it is darker behind the text */
const BACKDROP = make('cover behind', GRAIN + 'uniform sampler2D u_one, u_two;\nuniform float u_mix, u_pause;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_r.zw, q = (p - vec2(816.0, 300.0)) / vec2(520.0, 230.0);\n' +
  '  float e = abs(v_uv.x * 2.0 - 1.0);\n' +
  '  float k = smoothstep(0.0, 280.0, min(p.x, u_r.z - p.x)) * smoothstep(0.0, 150.0, u_r.w - p.y) * smoothstep(0.0, 150.0, p.y + 36.0 - 148.0 * e * e * e);\n' +
  '  k *= (1.0 - 0.5 * exp(-1.2 * dot(q, q))) * mix(1.0, 0.5, u_pause);\n' +
  '  gl_FragColor = vec4(mix(texture2D(u_one, v_uv).rgb, texture2D(u_two, v_uv).rgb, u_mix) * k + grain(p), 1.0) * u_a;\n}\n');

/* black all over, except where BMW shows gear and drive mode. u_open: how much of them is to be seen */
const BACK = make('backdrop', 'uniform vec4 u_hole;\nuniform float u_open;\nvoid main() { vec2 p = v_uv * u_r.zw; float h = step(u_hole.x, p.x) * step(p.x, u_hole.x + u_hole.z) * step(u_hole.y, p.y) * step(p.y, u_hole.y + u_hole.w); gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - h * u_open) * u_a); }\n');
const VEIL = make('veil', 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, u_a * step(0.0, u_r.z)); }\n');

/* the light that comes when the driver gets in, and goes when they leave. light.js says what the four values mean; positions are
 * the cluster's own here. Both halves are the same picture, mirrored in the middle. It adds light to what is under it, and
 * lays black outside the two lines while they close. Most of its pixels are dark, and those are done after a few sums:
 * u_c = the color of the right half, u_soft = the word again, a quarter as large and blurred */
const LIGHT = make('light', ART + SPAN + GRAIN + 'uniform vec4 u_line, u_beam, u_ray, u_glow, u_soft;\nuniform vec3 u_c;\n' +
  'const vec3 COPPER = vec3(0.8392, 0.5961, 0.4157), HOT = vec3(1.0, 0.9529, 0.8941);\n' +
  'float cube(float e) { e = max(0.0, 1.0 - e); return e * e * e; }\n' +
  'float ray(float u) { return u < 0.0 ? 0.0 : u < 0.45 ? 1.0 - u * 1.1111 : max(0.0, (1.0 - u) * 0.90909); }\n' +
  'void main() {\n' +
  '  vec2 p = u_r.xy + v_uv * u_r.zw;\n' +
  '  float s = p.x - 960.0, X = abs(s), h = 624.0 - p.y, k = (u_line.y - u_line.x) / (624.0 - u_line.z), n = inversesqrt(1.0 + k * k);\n' +
  '  float d = (X - u_line.y + k * abs(h)) * n;\n' +                                               // pixels to the line, outwards; under the floor its mirror image
  '  vec3 o = vec3(0.0);\n' +
  '  if (d < 63.0 || abs(h) < 62.0) {\n' +
  '    vec3 c = mix(COPPER, u_c, step(0.0, s) * clamp(u_line.y / 60.0, 0.0, 1.0));\n' +
  '    if (u_beam.x > 0.0 && abs(d) < 63.0 && h > -40.0 && p.y > u_line.z - 40.0) {\n' +
  '      float w = u_beam.z, e = abs(d), b = w * 0.5 * n, y = p.y - u_line.z, q = (X + u_line.y - k * abs(h)) * n;\n' +
  '      vec4 f = max(vec4(0.0), 1.0 - vec4(d * d, q * q, d * d, q * q) * vec4(0.0002555, 0.0002555, 0.002402, 0.002402)), r = clamp(vec4(y, h, y, h) * vec4(0.0125, 0.0125, 0.03846, 0.03846) + 0.5, 0.0, 1.0);\n' +
  '      f *= f * f; r *= r * (3.0 - 2.0 * r); f.yw *= clamp(u_line.y / 8.0, 0.0, 1.0);\n' +         // a wide glow and a near one, each with the other line's while they are close
  '      float on = clamp(b - e + 0.5, 0.0, 1.0);\n' +
  '      o = c * (w * (0.0091 * (f.x + f.y) * r.x * r.y + (0.042 - 0.000378 * w) * (f.z + f.w) * r.z * r.w) + 0.42 * on * step(h, -1.0) * max(0.0, 1.0 + h / 30.0));\n' +
  '      o += (mix(c, HOT, u_beam.y) + 0.75 * u_beam.y * clamp(b * 0.5 - e + 0.5, 0.0, 1.0)) * on * clamp(y + 0.5, 0.0, 1.0) * clamp(h - 0.5, 0.0, 1.0);\n' +
  '      o *= u_beam.x;\n' +
  '    }\n' +
  '    if (abs(h) < 18.0) {\n' +
  '      float u = X - u_line.y, a = ray(u / max(u_ray.x, 1.0)) * u_ray.y + ray(-u / max(u_ray.z, 1.0)) * u_ray.w, g = max(0.0, 1.0 - (h - 1.0) * (h - 1.0) * 0.003754);\n' +
  '      o += mix(HOT, c, u_glow.w) * a * (span(p.y, 621.8, 624.2) + 0.128 * g * g * g);\n' +
  '    }\n' +
  '    if (u_beam.w > 0.0) {\n' +
  '      vec2 q = vec2(X, h - 1.0) / u_glow.x;\n' +
  '      if (abs(q.y) < 62.0 && q.x < 150.0) o += (COPPER * 0.75 * cube(length(q / vec2(150.0, 62.0))) + HOT * cube(length(q / vec2(26.0, 15.0)))) * u_beam.w;\n' +
  '    }\n' +
  '    if (u_glow.z + u_glow.y > 0.0 && d < 0.0 && h > 0.0) {\n' +
  '      float in_ = clamp(-d - 7.5, 0.0, 1.0);\n' +
  '      o += COPPER * u_glow.z * in_ * cube(length(vec2(X / 620.0, h / 330.0)));\n' +
  '      vec2 q = p - vec2(960.0 - floor(u_cell.z * 0.5), 282.0), r = (q - vec2(u_cell.z * 0.5, 22.0)) * 0.25 + u_soft.zw * 0.5;\n' +
  '      if (u_glow.y > 0.0 && r.x > 0.5 && r.y > 0.5 && r.x < u_soft.z - 0.5 && r.y < u_soft.w - 0.5)\n' +
  '        o += (vec3(0.9569, 0.9686, 0.9804) * art(q) + COPPER * 0.5 * texture2D(u_atlas, (u_soft.xy + r) * u_px).r) * u_glow.y * in_;\n' +
  '    }\n' +
  '    if (o.r > 0.002) o = max(o + grain(p), 0.0);\n' +
  '  }\n' +
  '  gl_FragColor = vec4(o, u_line.w * clamp(d + 1.5 - min(u_line.y, 1.0), 0.0, 1.0)) * u_a;\n}\n');

module.exports = { PANEL, CARD, REVS, SCALE, HEAT, SIGN, CAR, DARK, PLATE, COVER, BAR, CALL, SHADE, BACKDROP, BACK, VEIL, LIGHT };

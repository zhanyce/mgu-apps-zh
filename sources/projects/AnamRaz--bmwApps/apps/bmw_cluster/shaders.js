'use strict';
/**
 * shaders.js - the fragment shaders, GLSL ES 1.00. v_uv is (0,0) at a layer's top left.
 *
 * Never name a uniform u_v, u_m, u_p, u_mv, u_mvp or u_normal: cluster-render fills those with its own matrices.
 * Each moving layer but the rev counter (PATH) takes one uniform, u_val, that the cluster animates by itself between the values we send
 * (dash.js glide), so needles and bars move at the display's own frame rate whatever the data rate is.
 * The layers are small and the arithmetic short on purpose: the cluster's GPU also draws BMW's own maps.
 */
const f = (n) => { const s = String(Math.round(n * 1e4) / 1e4); return /[.e]/.test(s) ? s : s + '.0'; };
const HEAD = 'precision highp float;\nvarying vec2 v_uv;\n';

/**
 * Towards full boost (dash.js surge): u_full is how bright the chevrons are, u_t rises by 1 over and over, so streak(x - u_t)
 * is a band of light with a sharp front and a soft tail that travels one step a turn. At full boost the bar glows too.
 */
const FULL = `uniform float u_full;
uniform float u_t;
float streak(float x) { float s = fract(x); return smoothstep(0.4, 0.88, s) * (1.0 - smoothstep(0.88, 0.96, s)); }
`;
/** A value that turns yellow, then red, on its way up. */
const HEAT = `uniform vec3 u_warn;
uniform vec3 u_hot;
vec3 heat(vec3 c, float v) { return mix(mix(c, u_warn, smoothstep(0.45, 0.68, v)), u_hot, smoothstep(0.7, 0.92, v)); }
`;

/**
 * The rev counter's zones, as places a on its scale: yellow from u_yel, red from u_red, striped red from u_cut (over 1: no
 * stripes). zone() colours c; e: how soft the edge is. slant() is the stripes, x pixels along.
 */
const ZONES = `uniform vec3 u_warn;
uniform vec3 u_hot;
uniform float u_yel;
uniform float u_red;
uniform float u_cut;
float from(float at, float a, float e) { return smoothstep(at - e, at + e, a); }
vec3 zone(vec3 c, float a, float e) { return mix(mix(c, u_warn, from(u_yel, a, e)), u_hot, from(u_red, a, e)); }
float slant(float x) { return smoothstep(0.18, 0.26, abs(fract(x / 18.0) - 0.5)); }
`;

/**
 * The revs as a path in time (glide.js): u_path[0] = (its start, then three times after it), then value and speed at each of the
 * first three. u_clk is seconds on a clock the cluster runs by itself, 0..3600 and again. A clock far off the path (not
 * started yet): the value the path goes to, so the needle steps but is never wrong.
 */
const PATH = `uniform vec4 u_path[3];
uniform float u_clk;
float bend(float x, float h, vec2 a, vec2 b) {
    float s = x / max(h, 0.001), u = 1.0 - s;
    return u * u * ((1.0 + 2.0 * s) * a.x + x * a.y) + s * s * ((3.0 - 2.0 * s) * b.x - u * h * b.y);
}
float revs() {
    vec4 t = u_path[0], v = u_path[1];
    vec2 e = u_path[2].xy;
    float s = u_clk - t.x;
    if (s < -1800.0) s += 3600.0;
    if (s < -0.25) return e.x;
    if (s < 0.0) return v.x + v.y * max(s, -0.03);
    if (s < t.y) return clamp(bend(s, t.y, v.xy, v.zw), 0.0, 1.0);
    if (s < t.z) return clamp(bend(s - t.y, t.z - t.y, v.zw, e), 0.0, 1.0);
    float d = max(t.w - t.z, 0.001), x = min(d, s - t.z);
    return clamp(e.x + e.y * (x - x * x / (2.0 * d)), 0.0, 1.0);
}
`;

/**
 * The power meter in the middle (scene.js, centre 'power'): an arc of 220 degrees open at the bottom, u_val.x = 0..1 of the
 * engine's most power. s: { w, h, cx, cy, r }. Nothing is worked out away from the ring.
 */
function meter(s) {
    return HEAD + `
uniform vec3 u_val;
uniform vec3 u_tail;
uniform vec3 u_head;
const float R = ${f(s.r)}, PX = ${f(s.r * 220 * Math.PI / 180)};
void main() {
    vec2 p = v_uv * vec2(${f(s.w)}, ${f(s.h)}) - vec2(${f(s.cx)}, ${f(s.cy)});
    float d = abs(length(p) - R);
    if (d > 9.0) { gl_FragColor = vec4(0.0); return; }
    float a = (degrees(atan(p.x, -p.y)) + 110.0) / 220.0, v = u_val.x;
    float inside = clamp(a * PX + 0.5, 0.0, 1.0) * clamp((1.0 - a) * PX + 0.5, 0.0, 1.0);
    float band = 1.0 - smoothstep(4.0, 5.5, d);
    float lit = clamp((v - a) * PX + 0.5, 0.0, 1.0);
    float tip = (1.0 - smoothstep(1.5, 3.0, abs(a - v) * PX)) * step(0.004, v) * (1.0 - smoothstep(7.0, 9.0, d));
    vec3 c = mix(mix(u_tail, u_head, clamp(a / max(v, 0.001), 0.0, 1.0)), vec3(1.0), tip);
    gl_FragColor = vec4(mix(vec3(0.55), c, max(lit, tip)), inside * max(band * mix(0.16, 1.0, lit), tip));
}`;
}

/** Black behind everything, with a window (x0, y0, x1, y1 in pixels) BMW's own gear letter shows through. */
function backdrop(w, h, hole) {
    return HEAD + `
void main() {
    vec2 p = v_uv * vec2(${f(w)}, ${f(h)});
    float in_ = step(${f(hole[0])}, p.x) * step(p.x, ${f(hole[2])}) * step(${f(hole[1])}, p.y) * step(p.y, ${f(hole[3])});
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - in_);
}`;
}

/** The static picture: 4 bits of palette place and 4 of coverage a pixel (art.js). */
const ART = HEAD + `
uniform sampler2D u_art;
uniform sampler2D u_pal;
void main() {
    float b = floor(texture2D(u_art, v_uv).r * 255.0 + 0.5);
    float i = floor(b / 16.0);
    if (b - i * 16.0 < 0.5) { gl_FragColor = vec4(0.0); return; }           // most of it: nothing there, so no second read
    vec3 c = texture2D(u_pal, vec2((i + 0.5) / 16.0, 0.5)).rgb;
    gl_FragColor = vec4(c, (b - i * 16.0) / 15.0);
}`;

/**
 * The round dials. The revs come as a path (PATH); u_val = (0, power, 0), 0..1 of its scale. d: { w, h, cx, cy, r, look, arc }.
 * The rpm ring runs 270 degrees from lower left; the power arc closes the gap at the bottom.
 */
function dial(d) {
    const ring = {
        // the comet: fades in from zero, brightest at the rim, a white line at the needle
        sport: `
        float run = clamp(a / max(v, 0.001), 0.0, 1.0);
        float lit = clamp((v - a) * px + 0.5, 0.0, 1.0);
        float body = smoothstep(R - 62.0, R, r) * (1.0 - smoothstep(R, R + 1.5, r));
        float rim = 1.0 - smoothstep(1.2, 2.6, abs(r - R + 2.0));
        al = lit * max(body * body * run * run * 0.85, rim * (0.3 + 0.7 * run));
        c = mix(zone(mix(u_tail, u_head, run), a, 0.003), u_hot, u_flash);
        // the zones stay in view ahead of the needle: a line at the rim, then the stripes
        float line = 1.0 - smoothstep(2.0, 3.2, abs(r - R + 2.0));
        al = max(al, in_ * max(line * 0.8, past * wide * slant(along)));
        float n = abs(a - v) * px;
        float bar = (1.0 - smoothstep(1.6, 3.2, n)) * step(R - 44.0, r) * step(r, R + 3.0);
        float glow = (1.0 - smoothstep(0.0, 26.0, n)) * smoothstep(R - 60.0, R - 10.0, r) * (1.0 - smoothstep(R, R + 8.0, r)) * 0.5;
        vec3 tip = mix(zone(u_head, v, 0.0005), u_hot, u_flash);
        c = mix(c, tip, clamp(glow * 2.0 + bar, 0.0, 1.0)); c = mix(c, vec3(1.0), bar * 0.75);
        al = max(al, max(bar, glow));`,
        // the calm one: a thin ring with a soft light under the lit part
        comfort: `
        float run = clamp(a / max(v, 0.001), 0.0, 1.0);
        float lit = clamp((v - a) * px + 0.5, 0.0, 1.0);
        float thin = mix(1.0 - smoothstep(3.0, 4.4, abs(r - R + 4.0)), wide * slant(along), past) * step(0.0, a) * step(a, 1.0);
        float soft = smoothstep(R - 46.0, R - 4.0, r) * (1.0 - smoothstep(R - 4.0, R, r));
        c = mix(zone(mix(u_tail, u_head, 0.35 + 0.65 * run), a, 0.002), u_hot, u_flash);
        al = max(thin * mix(mix(mix(0.22, 0.6, in_), 0.9, past), 1.0, lit), lit * soft * run * 0.34);
        if (lit < 0.5) c = zone(vec3(0.62), a, 0.002);
        float n = abs(a - v) * px;
        float bar = (1.0 - smoothstep(2.0, 3.4, n)) * step(R - 22.0, r) * step(r, R + 2.0);
        c = mix(c, vec3(1.0), bar); al = max(al, bar);`,
        // the electric one: a broad flat band
        electric: `
        float lit = clamp((v - a) * px + 0.5, 0.0, 1.0);
        float run = clamp(a / max(v, 0.001), 0.0, 1.0);
        float on = step(0.0, a) * step(a, u_red);
        float band = (1.0 - smoothstep(R - 1.0, R + 0.5, r)) * smoothstep(R - 30.5, R - 29.0, r);
        float thin = max(1.0 - smoothstep(1.2, 2.4, abs(r - R + 2.0)), band * past * slant(along)) * step(u_red, a) * step(a, 1.0);
        c = mix(zone(mix(vec3(0.42), mix(u_tail, u_head, 0.25 + 0.75 * run), lit), a, 0.001), u_hot, u_flash * lit);
        al = max(max(band * mix(mix(0.42, 0.5, in_), 1.0, lit) * on, thin), band * lit * mix(1.0, 0.6, past));
        float n = abs(a - v) * px;
        float bar = (1.0 - smoothstep(1.6, 3.0, n)) * step(R - 36.0, r) * step(r, R + 3.0);
        c = mix(c, vec3(1.0), bar); al = max(al, bar);`,
    }[d.look];
    const arc = !d.arc ? '' : `
    if (p.y > 0.0 && r > R + 2.0 && r < R + 12.0) {
        float q = (degrees(atan(p.x, p.y)) + 33.0) / 66.0;
        float w = (1.0 - smoothstep(2.6, 4.0, abs(r - R - 7.0))) * step(0.0, q) * step(q, 1.0);
        float on = clamp((u_val.y - q) * 360.0 + 0.5, 0.0, 1.0);
        if (w > 0.0) { c = mix(vec3(0.5), mix(u_tail, u_head, q), on); al = w * mix(0.4, 1.0, on); }
    }`;
    return HEAD + `
uniform vec3 u_val;
uniform vec3 u_tail;
uniform vec3 u_head;
uniform float u_flash;
${PATH}${ZONES}const float R = ${f(d.r)};
void main() {
    vec2 p = v_uv * vec2(${f(d.w)}, ${f(d.h)}) - vec2(${f(d.cx)}, ${f(d.cy)});
    float r = length(p);
    vec3 c = vec3(0.0);
    float al = 0.0;
    float a = r > R - 90.0 && r < R + 12.0 ? (degrees(atan(p.x, -p.y)) + 135.0) / 270.0 : -1.0;      // the middle and the corners: nothing to work out
    if (a > -0.02 && a < 1.02) {
        float v = revs(), px = r * 4.712389;
        float in_ = from(u_yel, a, 0.001) * step(a, 1.0), past = from(u_cut, a, 0.0006) * step(a, 1.0);
        float wide = smoothstep(R - 18.5, R - 17.5, r) * (1.0 - smoothstep(R - 0.5, R + 0.5, r)), along = a * R * 4.712389 - r;
${ring}
    }
${arc}
    gl_FragColor = vec4(c, al);
}`;
}

/** The Track look's strip: rpm left to right across s.w pixels. */
function strip(s) {
    return HEAD + `
uniform vec3 u_tail;
uniform vec3 u_head;
uniform float u_flash;
${PATH}${ZONES}const float W = ${f(s.w)};
void main() {
    float x = v_uv.x * W, y = v_uv.y * ${f(s.h)}, at = revs(), v = at * W;
    float lit = clamp(v - x + 0.5, 0.0, 1.0), run = clamp(x / max(v, 1.0), 0.0, 1.0);
    float a = v_uv.x, e = 1.0 / W, past = from(u_cut, a, e);
    vec3 c = mix(zone(mix(u_tail, u_head, run), a, e), u_hot, u_flash);
    float al = lit * (0.25 + 0.75 * run) * (0.55 + 0.45 * v_uv.y);
    al = max(al, (1.0 - lit) * mix(mix(0.10, 0.24, from(u_yel, a, e)), 0.34, from(u_red, a, e)) * (1.0 - past));
    al = max(al * mix(1.0, 0.6, past), past * slant(x + y) * 0.95);
    float n = abs(x - v), bar = 1.0 - smoothstep(1.6, 3.2, n), glow = (1.0 - smoothstep(0.0, 34.0, n)) * 0.6;
    c = mix(c, mix(zone(u_head, at, 0.0005), u_hot, u_flash), glow);
    c = mix(c, vec3(1.0), bar);
    gl_FragColor = vec4(c, max(al, max(bar, glow)));
}`;
}

/**
 * The 720S look's dial: 0 straight down, then 270 degrees clockwise, so the lower right quarter is free for the speed. A lit
 * band under a white line, black wedges at the thousands, a glow with fine rays up to a white blade. d: { w, h, cx, cy, r,
 * n: thousands on the scale, inner: where glow and blade start, 0..1 of r }. The notch at the bottom stays clear.
 */
function flare(d) {
    return HEAD + `
uniform vec3 u_tail;
uniform vec3 u_head;
uniform float u_flash;
${PATH}${ZONES}const float R = ${f(d.r)}, IN = ${f(d.r * d.inner)}, N = ${f(d.n)};
void main() {
    vec2 p = v_uv * vec2(${f(d.w)}, ${f(d.h)}) - vec2(${f(d.cx)}, ${f(d.cy)});
    float r = length(p);
    gl_FragColor = vec4(0.0);
    if (r < IN || r > R + 8.0) return;
    float notch = p.y > R * 0.7 ? smoothstep(0.0, 1.2, abs(p.x) - 19.6 - p.y * 0.2222) : 1.0;      // its sides: scene.js
    if (notch <= 0.0) return;
    float a = mod(degrees(atan(p.x, -p.y)) + 180.0, 360.0) / 270.0;
    if (a > 1.02) return;
    float v = revs(), px = r * 4.712389, q = r / R, on = step(a, 1.0);
    float lit = clamp((v - a) * px + 0.5, 0.0, 1.0), run = clamp(a / max(v, 0.001), 0.0, 1.0);
    float past = from(u_cut, a, 0.0006);
    vec3 tint = mix(zone(u_head, a, 0.002), u_hot, u_flash);
    // the glow behind the numbers with its edge at 0.83, a black ring, then the lit band and the line at the rim
    float g = smoothstep(IN, R * 0.79, r) * (1.0 - smoothstep(R * 0.825, R * 0.835, r));
    float rays = 0.86 + 0.14 * sin(a * 900.0);
    vec3 c = mix(mix(u_tail, u_hot, u_flash), tint, g);
    float al = lit * g * rays * (0.3 + 0.7 * run) * smoothstep(0.0, 0.07, a);
    float band = smoothstep(0.9, 0.906, q) * (1.0 - smoothstep(0.955, 0.961, q)) * on;
    float lamp = mix(mix(0.82, 1.0, lit), mix(0.25, 1.0, slant(a * R * 4.712389 - r)), past);
    c = mix(c, tint, band); al = max(al, band * lamp);
    float line = (1.0 - smoothstep(1.3, 2.4, abs(r - R + 2.0))) * on;
    c = mix(c, mix(vec3(0.93), u_hot, from(u_red, a, 0.001)), line); al = max(al, line);
    // the halves: lit teeth into the black ring; the thousands: black wedges with an edge, red from the redline on
    float k = a * N, half_ = abs(fract(k) - 0.5) / N * px;
    float tooth = (1.0 - smoothstep(0.0, 1.2, half_ - (q - 0.865) * R * 0.5)) * step(0.865, q) * step(q, 0.903) * on;
    c = mix(c, tint, tooth); al = max(al, tooth * mix(0.82, 1.0, lit));
    float mark = from(u_red, floor(k + 0.5) / N + 0.002, 0.001);
    float t = abs(k - floor(k + 0.5)) / N * px, wide = mix(1.0, 4.5, smoothstep(0.82, 1.0, q));
    float wedge = step(0.82, q) * step(r, R + 3.0) * step(0.5, k);
    float edge = wedge * (1.0 - smoothstep(wide + 1.4, wide + 2.6, t)), core = wedge * (1.0 - smoothstep(wide - 0.4, wide + 0.6, t));
    c = mix(c, mix(vec3(0.93), u_hot, mark), edge); c = mix(c, vec3(0.0), core); al = max(al, edge);
    // the blade: thin inside, widest near the rim
    float n = abs(a - v) * px, b = mix(0.6, 6.0, smoothstep(IN, R * 0.88, r)) * (1.0 - 0.75 * smoothstep(R * 0.9, R + 7.0, r));
    float blade = 1.0 - smoothstep(b, b + 1.2, n);
    c = mix(c, vec3(1.0), blade); al = max(al, blade);
    gl_FragColor = vec4(c, al * notch);
}`;
}

/**
 * The Senna look's rail: rpm left to right on a shallow arch, a glow hanging under it up to a white blade. s: { w, h,
 * x0, x1: the scale's ends, top: the rail at the middle, sag: how much lower its ends are, rail, glow: heights, n: thousands }.
 */
function arch(s) {
    return HEAD + `
uniform vec3 u_tail;
uniform vec3 u_head;
uniform float u_flash;
${PATH}${ZONES}const float A = ${f(s.x0)}, L = ${f(s.x1 - s.x0)}, RAIL = ${f(s.rail)}, GLOW = ${f(s.glow)}, N = ${f(s.n)};
void main() {
    float x = v_uv.x * ${f(s.w)}, a = (x - A) / L, q = a * 2.0 - 1.0, y = v_uv.y * ${f(s.h)} - ${f(s.top)} - q * q * ${f(s.sag)};
    gl_FragColor = vec4(0.0);
    if (y < -6.0 || y > RAIL + GLOW) return;
    float v = revs(), n = abs(a - v) * L, lit = clamp((v - a) * L + 0.5, 0.0, 1.0), run = clamp((x + 1.0) / max(A + v * L, 1.0), 0.0, 1.0);
    float ends = smoothstep(0.0, A, x) * (1.0 - smoothstep(A + L, ${f(s.w)}, x)), past = from(u_cut, a, 0.001), red = from(u_red, a, 0.001);
    vec3 tint = mix(zone(u_head, a, 0.002), u_hot, u_flash), c = mix(zone(vec3(0.93), a, 0.001), u_hot, u_flash);
    float al = 0.0;
    if (y > -1.0 && y < RAIL - 1.5) {
        float top = smoothstep(-0.6, 0.6, y) * (1.0 - smoothstep(1.6, 2.8, y)), one = smoothstep(4.0, 5.0, y) * (1.0 - smoothstep(RAIL * 0.42, RAIL * 0.42 + 1.0, y));
        float two = smoothstep(RAIL * 0.52, RAIL * 0.52 + 1.0, y) * (1.0 - smoothstep(RAIL - 3.0, RAIL - 1.5, y));
        al = max(top * 0.95, max(one * mix(mix(0.2, 0.45, red), 0.35 + 0.6 * run, lit), two * mix(mix(0.26, 0.5, red), slant(x + y), past)));
    } else if (y >= RAIL - 1.5) {
        float g = 1.0 - max(0.0, y - RAIL) / GLOW;
        c = mix(mix(u_tail, u_hot, u_flash), tint, g); al = lit * g * (0.25 + 0.75 * run) * smoothstep(RAIL - 1.5, RAIL, y);
    }
    al *= ends;
    // black wedges with an edge at the thousands, hairs at the halves
    float k = a * N, i = floor(k + 0.5), t = abs(k - i) / N * L, deep = RAIL + 7.0, wide = mix(5.0, 1.5, clamp(y / deep, 0.0, 1.0));
    float is = step(0.5, i) * step(i, N + 0.5) * smoothstep(-3.6, -2.4, y) * (1.0 - smoothstep(deep - 1.0, deep, y)), mark = from(u_red, i / N + 0.002, 0.001);
    float edge = is * (1.0 - smoothstep(wide + 1.2, wide + 2.4, t)), core = is * (1.0 - smoothstep(wide - 0.4, wide + 0.6, t)) * step(-1.0, y) * step(y, deep - 2.0);
    c = mix(mix(c, mix(vec3(0.93), u_hot, mark), edge), vec3(0.0), core); al = max(al, edge);
    float hair = (1.0 - smoothstep(0.6, 1.5, abs(fract(k) - 0.5) / N * L)) * step(0.0, a) * step(a, 1.0) * step(RAIL * 0.5, y) * step(y, RAIL);
    c = mix(c, vec3(0.93), hair * 0.6); al = max(al, hair * 0.6);
    // the blade hangs from the rail and ends in a point
    float b = 6.5 * (1.0 - clamp((y - RAIL * 0.5) / (RAIL * 0.5 + GLOW * 0.9), 0.0, 1.0)), blade = (1.0 - smoothstep(b, b + 1.2, n)) * step(y, RAIL + GLOW * 0.9);
    c = mix(c, vec3(1.0), blade); al = max(al, blade);
    gl_FragColor = vec4(c, al);
}`;
}

/**
 * The 750S look's strip: a block that grows from the left, with no needle. The numbers belong to the static picture below; under
 * the block they are read from it and turn black. s: { x, y: where the layer is, w, h, x0, x1: the scale's ends in it }.
 */
function block(s) {
    return HEAD + `
uniform sampler2D u_art;
uniform vec3 u_tail;
uniform vec3 u_head;
uniform float u_flash;
${PATH}${ZONES}const float A = ${f(s.x0)}, L = ${f(s.x1 - s.x0)}, H = ${f(s.h)};
void main() {
    float x = v_uv.x * ${f(s.w)}, y = v_uv.y * H, a = (x - A) / L, at = A + revs() * L;
    float lit = clamp(at - x + 0.5, 0.0, 1.0) * clamp(x - y * 0.5 + 0.5, 0.0, 1.0);
    if (lit <= 0.0) {
        // ahead of it: where yellow, red and the stripes start, as a line at the foot
        float in_ = from(u_yel, a, 0.001) * step(a, 1.0), foot = step(H - 5.0, y);
        gl_FragColor = vec4(zone(u_warn, a, 0.001), in_ * foot * mix(0.75, slant(x + y), from(u_cut, a, 0.001)));
        return;
    }
    vec3 c = mix(zone(mix(u_tail, u_head, smoothstep(0.0, 0.5, x / max(at, 1.0))), a, 0.001), u_hot, u_flash) * mix(0.5, 1.0, smoothstep(0.0, 0.4, x / max(at, 1.0)));
    float b = floor(texture2D(u_art, vec2((${f(s.x)} + x) / 1920.0, (${f(s.y)} + y) / 720.0)).r * 255.0 + 0.5);
    vec3 ink = vec3(0.9) * (1.0 - smoothstep(0.2, 0.3, dot(c, vec3(0.3, 0.59, 0.11))));       // black, or light where the block itself is dark
    gl_FragColor = vec4(mix(c, ink, mod(b, 16.0) / 15.0), lit);
}`;
}

/**
 * Up to four gauge bars of any shape in a layer of s.w x s.h. bars: [{ x, y, w, h, heat, across: fills to the right, not up;
 * bulge: how far its middle bows out, in pixels; parts: dark gaps }]; the uniforms are those of bars() below.
 */
function shapes(s) {
    const any = s.bars.some((b) => b.heat);
    const one = (b, i) => {
        const len = b.across ? b.w : b.h, along = b.across ? `p.x - ${f(b.x)}` : `${f(b.y + b.h)} - p.y`;
        const off = b.across ? `p.y - ${f(b.y + b.h / 2)}` : b.bulge ? `p.x - ${f(b.x + b.w / 2)} - ${f(b.bulge)} * (1.0 - sq((p.y - ${f(b.y + b.h / 2)}) / ${f(b.h / 2)}))` : `p.x - ${f(b.x + b.w / 2)}`;
        const wide = b.across ? b.h : b.w;
        return `
    k = ${along}; o = ${off};
    if (k > 0.0 && k < ${f(len)} && abs(o) < ${f(wide / 2 + 0.5)}) {
        v = u_val.${'xyzw'[i]}; len = ${f(len)}; al = k; edge = clamp(${f(wide / 2 + 0.5)} - abs(o), 0.0, 1.0)${b.parts ? ` * smoothstep(0.8, 1.6, (0.5 - abs(fract(k / ${f(len / b.parts)}) - 0.5)) * ${f(len / b.parts)} + step(k, 2.0) * 2.0 + step(${f(len - 2)}, k) * 2.0)` : ''};
        c = ${b.heat ? `heat(u_c${i}, v); wave = streak((k${b.across ? ' - ' : ' + '}abs(o) * 0.8) / 34.0 - u_t) * u_full` : 'u_c' + i};
    }`;
    };
    const glow = s.bars.filter((b) => b.heat).map((b) => `
        d = min(d, length(max(abs(p - vec2(${f(b.x + b.w / 2 + (b.bulge || 0) / 2)}, ${f(b.y + b.h / 2)})) - vec2(${f(b.w / 2 + Math.abs(b.bulge || 0) / 2)}, ${f(b.h / 2)}), 0.0)));`).join('');
    return HEAD + `
uniform vec4 u_val;
${s.bars.map((b, i) => 'uniform vec3 u_c' + i + ';').join('\n')}
${any ? FULL + HEAT : ''}float sq(float x) { return x * x; }
void main() {
    vec2 p = v_uv * vec2(${f(s.w)}, ${f(s.h)});
    float v = -1.0, wave = 0.0, k, o, len = 1.0, al = 0.0, edge = 0.0;
    vec3 c = vec3(0.0);${s.bars.map(one).join('')}
    if (v < 0.0) {${any ? `
        if (u_full <= 0.75) { gl_FragColor = vec4(0.0); return; }
        float d = ${f(s.pad)};${glow}
        float g = 1.0 - d / ${f(s.pad)};
        gl_FragColor = vec4(u_hot, g * g * smoothstep(0.75, 1.0, u_full) * 0.75);
        return;` : `
        gl_FragColor = vec4(0.0); return;`}
    }
    float t = v * len, on = clamp(t - al + 0.5, 0.0, 1.0);
    float cap = (1.0 - smoothstep(1.5, 3.0, abs(al - t + 2.0))) * step(0.004, v);
    vec3 col = mix(c * (0.62 + 0.38 * al / max(t, 1.0)), vec3(1.0), max(cap * 0.9, wave * 0.9));
    gl_FragColor = vec4(mix(vec3(0.55), col, on), edge * mix(0.2, 1.0, on));
}`;
}

/**
 * The shift lights: n lamps over s.w pixels. u_val.x = 0..1 of the way from the first lamp to the shift point.
 * style 'blocks': left to right, as the Artura's; 'gt': from both ends to the middle. Past the shift point
 * u_flash turns every lamp to the last colour, on and off. Three lamps are whole blocks, the first lit at the start.
 * s.sag: they follow the Senna look's arch, this much lower where its scale ends (s.reach pixels from the middle).
 */
function lamps(s) {
    const drop = s.sag ? s.sag * Math.pow(s.w / 2 / s.reach, 2) : 0;
    return HEAD + `
uniform vec3 u_val;
uniform vec3 u_a;
uniform vec3 u_b;
uniform vec3 u_c;
uniform float u_flash;
const float N = ${f(s.n)};
void main() {
    float k = v_uv.x * N, i = floor(k);
    float tall = ${f(s.h - drop)}, y = v_uv.y * ${f(s.h)}${s.sag ? ` - (v_uv.x - 0.5) * (v_uv.x - 0.5) * ${f(Math.pow(s.w / s.reach, 2) * s.sag)}` : ''};
    vec2 q = abs(vec2((fract(k) - 0.5) * ${f(s.w / s.n)}, y - tall * 0.5));
    vec2 e = q - vec2(${f(s.w / s.n / 2 - s.gap / 2 - 3)}, ${f((s.h - drop) / 2 - Math.min(4, (s.h - drop) / 2 - 1))});
    float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 2.0;
    float shape = 1.0 - smoothstep(-0.5, 1.0, d);
    float at = ${s.style === 'gt' ? '1.0 - abs(i + 0.5 - N * 0.5) / (N * 0.5)' : s.n === 3 ? 'i / N + 0.02' : '(i + 0.5) / N'};
    vec3 c = at < 0.3334 ? u_a : at < 0.6667 ? u_b : u_c;
    float on = step(at, u_val.x);
    c = mix(c, u_c, step(0.5, u_flash));
    on = u_flash > 0.5 ? step(1.5, u_flash) : on;
    gl_FragColor = vec4(mix(vec3(0.5), c, on), shape * mix(0.16, 1.0, on));
}`;
}

/**
 * Up to four upright bars in a box of s.w x s.h with s.pad around it. bars: [{ x, w, heat }] in box pixels; u_val: how full
 * each is. A heat bar (boost) turns yellow and red as it fills; towards full boost chevrons run up it, and at full boost it glows.
 */
function bars(s) {
    const any = s.bars.some((b) => b.heat);
    const one = (b, i) => `
    if (x > ${f(b.x)} && x < ${f(b.x + b.w)}) { v = u_val.${'xyzw'[i]}; c = ${b.heat ? `heat(u_c${i}, v); wave = streak((y + abs(x - ${f(b.x + b.w / 2)}) * 0.8) / 34.0 - u_t) * u_full` : 'u_c' + i}; }`;
    const glow = s.bars.filter((b) => b.heat).map((b) => `
        d = min(d, length(max(abs(vec2(x - ${f(b.x + b.w / 2)}, y - ${f(s.h / 2)})) - vec2(${f(b.w / 2)}, ${f(s.h / 2)}), 0.0)));`).join('');
    return HEAD + `
uniform vec4 u_val;
${s.bars.map((b, i) => 'uniform vec3 u_c' + i + ';').join('\n')}
${any ? FULL + HEAT : ''}void main() {
    float x = v_uv.x * ${f(s.w + 2 * s.pad)} - ${f(s.pad)}, y = ${f(s.h + s.pad)} - v_uv.y * ${f(s.h + 2 * s.pad)}, v = -1.0, wave = 0.0;
    vec3 c = vec3(0.0);
    if (y > 0.0 && y < ${f(s.h)}) {${s.bars.map(one).join('')}
    }
    if (v < 0.0) {${any ? `
        if (u_full <= 0.75) { gl_FragColor = vec4(0.0); return; }
        float d = ${f(s.pad)};${glow}
        float g = 1.0 - d / ${f(s.pad)};
        gl_FragColor = vec4(u_hot, g * g * smoothstep(0.75, 1.0, u_full) * 0.75);
        return;` : `
        gl_FragColor = vec4(0.0); return;`}
    }
    float t = v * ${f(s.h)}, on = clamp(t - y + 0.5, 0.0, 1.0);
    float cap = (1.0 - smoothstep(1.0, 2.5, abs(y - t + 1.5))) * step(0.004, v);
    vec3 col = mix(c * (0.62 + 0.38 * y / max(t, 1.0)), vec3(1.0), max(cap * 0.55, wave * 0.9));
    gl_FragColor = vec4(mix(vec3(0.55), col, on), mix(0.14, 1.0, on));
}`;
}

/** Three flat bars, one over another: the Performance panel. rows: their y in the layer; s.bh high; s.heat: the boost row. */
function rows(s) {
    const heat = s.heat !== undefined;
    return HEAD + `
uniform vec3 u_val;
uniform vec3 u_tail;
uniform vec3 u_head;
${heat ? FULL + HEAT : ''}void main() {
    float x = v_uv.x, y = v_uv.y * ${f(s.h)}, v = -1.0;
${s.rows.map((y, i) => `    if (y > ${f(y)} && y < ${f(y + s.bh)}) v = u_val.${'xyz'[i]};`).join('\n')}
    if (v < 0.0) { gl_FragColor = vec4(0.0); return; }
    float on = clamp((v - x) * ${f(s.w)} + 0.5, 0.0, 1.0);
    float cap = (1.0 - smoothstep(1.5, 3.0, abs((v - x) * ${f(s.w)} - 2.0))) * step(0.004, v);
    vec3 c = mix(u_tail, u_head, clamp(x / max(v, 0.001), 0.0, 1.0));${heat ? `
    if (y > ${f(s.rows[s.heat])}) c = mix(heat(c, v), vec3(1.0), streak((x * ${f(s.w)} - abs(y - ${f(s.rows[s.heat] + s.bh / 2)}) * 1.2) / 60.0 - u_t) * u_full * 0.85);` : ''}
    c = mix(c, vec3(1.0), cap);
    gl_FragColor = vec4(mix(vec3(0.55), c, on), mix(0.16, 1.0, on));
}`;
}

/** A turn signal, s.w x s.h, pointing left or right; u_lit 0..1 is the flash. A soft glow makes it catch the eye. */
function turn(s) {
    return HEAD + `
uniform vec3 u_col;
uniform float u_lit;
void main() {
    if (u_lit < 0.01) { gl_FragColor = vec4(0.0); return; }
    vec2 p = vec2(${s.right ? '1.0 - v_uv.x' : 'v_uv.x'}, abs(v_uv.y - 0.5)) * vec2(${f(s.w)}, ${f(s.h)}) - vec2(${f(s.pad)}, 0.0);
    // the head: from its tip at 0 to its base at L, H high at each side; then the shaft
    const float L = ${f((s.w - 2 * s.pad) * 0.5)}, H = ${f(s.h / 2 - s.pad)};
    float head = max((p.y * L - p.x * H) / length(vec2(L, H)), p.x - L);
    float shaft = max(max(L - 1.0 - p.x, p.x - ${f(s.w - 2 * s.pad)}), p.y - H * 0.46);
    float d = min(head, shaft);
    float glow = 1.0 - clamp(d / ${f(s.pad)}, 0.0, 1.0);
    gl_FragColor = vec4(u_col, u_lit * max(clamp(0.5 - d, 0.0, 1.0), glow * glow * 0.35));
}`;
}

/** The G-force dot. u_val = (right, up, 0), each -1..1 of the scale; s.r pixels to the edge. */
function ball(s) {
    return HEAD + `
uniform vec3 u_val;
uniform vec3 u_head;
void main() {
    vec2 p = (v_uv - 0.5) * ${f(s.w)} - vec2(u_val.x, -u_val.y) * ${f(s.r)};
    float d = length(p);
    float dot_ = 1.0 - smoothstep(9.5, 11.0, d);
    float glow = 1.0 - smoothstep(6.0, 30.0, d);
    gl_FragColor = vec4(mix(u_head, vec3(1.0), dot_ * 0.6), max(dot_, glow * glow * 0.6));
}`;
}

/**
 * The speed and the gear, from the two baked digit sheets. u_s[i] = (where it goes, where it is on the sheet,
 * width) for each of three speed digits, u_g the gear's. All whole pixels, so the digits stay sharp.
 * s / g: { y: where it starts in the layer; aw, ah: the sheet, a row of it }; the gear's has rows (scene.js sheet).
 */
function digits(l, s, g) {
    return HEAD + `
uniform sampler2D u_sf;
uniform sampler2D u_gf;
uniform vec3 u_s[3];
uniform vec3 u_g;
uniform vec3 u_sc;
uniform vec3 u_gc;
void main() {
    vec2 p = v_uv * vec2(${f(l.w)}, ${f(l.h)});
    vec3 c = u_sc;
    float a = 0.0, y = p.y - ${f(s.y)}, at = -1.0;
    if (y > 0.0 && y < ${f(s.ah)}) {
        for (int i = 0; i < 3; i++) if (p.x >= u_s[i].x && p.x < u_s[i].x + u_s[i].z) at = u_s[i].y + p.x - u_s[i].x;
        if (at >= 0.0) a = texture2D(u_sf, vec2(at / ${f(s.aw)}, y / ${f(s.ah)})).r;
    }
    y = p.y - ${f(g.y)};
    if (y > 0.0 && y < ${f(g.ah)} && p.x >= u_g.x && p.x < u_g.x + u_g.z) {
        float row = floor(u_g.y / ${f(g.row)});
        float q = texture2D(u_gf, vec2((u_g.y - row * ${f(g.row)} + p.x - u_g.x) / ${f(g.aw)}, (y + row * ${f(g.ah)}) / ${f(g.tall)})).r;
        c = mix(c, u_gc, step(a, q)); a = max(a, q);
    }
    gl_FragColor = vec4(c, a);
}`;
}

module.exports = { ART, backdrop, dial, strip, flare, arch, block, shapes, lamps, bars, rows, ball, turn, digits, meter };

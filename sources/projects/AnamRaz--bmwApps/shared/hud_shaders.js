'use strict';
/**
 * The HUD's GLSL ES 1.00 fragment shaders for cluster-render "effect" layers, drawn on the
 * car's GPU. Kept as JS strings because the kit's build ships an app's top-level .js files
 * as they are (a data folder becomes a JSON-only pack). hud.js sends the uniforms.
 */
const SHIFTBAR = `// Segmented shift bar for a cluster-render "effect" layer (GLSL ES 1.00).
// v_uv is 0..1 across the layer, (0,0) at the top-left as on the car. Uniforms come from hud.js:
//   u_value   0..1, how much of the bar is lit (rpm / bar max)
//   u_size    layer size in px (w, h), for round corners and gaps in pixels
//   u_segs    segment count
//   u_low, u_mid, u_high   zone colours (rgb 0..1)
//   u_midAt, u_highAt      where the mid and high zones start (0..1 of the bar)
//   u_track   unlit segment colour (rgba, straight alpha)
//   u_flash   1 = at the redline: every lit segment shows the high colour
//   u_skip    driver camera wings: px from the layer's left (from, to) left empty; then u_segs segments on each
//             side, mirrored, filling from the outer ends in towards the gap. to <= from: one bar as usual
// Output is straight alpha. Whether cluster-render blends effect layers as
// straight or premultiplied alpha is not confirmed yet: check the edges on the car.
precision mediump float;
varying vec2 v_uv;
uniform float u_value;
uniform vec2 u_size;
uniform float u_segs;
uniform vec3 u_low;
uniform vec3 u_mid;
uniform vec3 u_high;
uniform float u_midAt;
uniform float u_highAt;
uniform vec4 u_track;
uniform float u_flash;
uniform vec2 u_skip;

void main() {
    float gapPx = 3.0;
    float px = v_uv.x * u_size.x;
    float slot = u_size.x / u_segs;                 // px per segment incl. gap
    float local = px;                               // px from where the fill starts
    if (u_skip.y > u_skip.x) {                      // wings: left from its left end, right mirrored from its right end
        if (px >= u_skip.x && px < u_skip.y) { gl_FragColor = vec4(0.0); return; }
        if (px < u_skip.x) slot = u_skip.x / u_segs;
        else { slot = (u_size.x - u_skip.y) / u_segs; local = u_size.x - px; }
    }
    float idx = floor(local / slot);
    float inSeg = local - idx * slot;               // px into this slot
    float segW = slot - gapPx;
    float py = v_uv.y * u_size.y;           // px from the top

    // rounded-rect coverage for this segment, radius 2px, 1px soft edge
    vec2 hs = vec2(segW, u_size.y) * 0.5;
    vec2 p = vec2(inSeg, py) - hs;
    vec2 q = abs(p) - (hs - vec2(2.0));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 2.0;
    float cover = clamp(0.5 - d, 0.0, 1.0);
    if (inSeg > segW) cover = 0.0;
    if (cover <= 0.0) { gl_FragColor = vec4(0.0); return; }

    float pos = (idx + 0.5) / u_segs;               // segment centre, 0..1
    bool lit = pos <= u_value;
    vec3 c = pos >= u_highAt ? u_high : (pos >= u_midAt ? u_mid : u_low);
    if (u_flash > 0.5) c = u_high;
    gl_FragColor = lit ? vec4(c, cover) : vec4(u_track.rgb, u_track.a * cover);
}
`;

const ARC = `// Thin open arc gauge for a cluster-render "effect" layer (GLSL ES 1.00).
// u_start / u_sweep (radians, clockwise from 12 o'clock; a negative sweep runs anticlockwise), round
// ends, filled from the start. hud.js default: 270 degrees from the lower left, the gap at the bottom.
// Uniforms from hud.js:
//   u_value  0..1 of the sweep
//   u_size   layer size in px (w, h)
//   u_color  lit arc (rgb 0..1)
//   u_track  unlit arc (rgba, straight alpha)
//   u_width  stroke width in px
// Output is straight alpha (same open question as the shift bar shader above).
precision mediump float;
varying vec2 v_uv;
uniform float u_value;
uniform vec2 u_size;
uniform vec3 u_color;
uniform vec4 u_track;
uniform float u_width;
uniform float u_start;
uniform float u_sweep;
uniform float u_peak;    // peak hold 0..1 of the sweep, a bright dot on the stroke (below 0: none)
uniform vec3 u_peakC;

const float PI = 3.14159265359;

// distance from point p (centred, px) to the arc from angle a0 sweeping s, radius r
float arcDist(vec2 p, float r, float a0, float s) {
    float a = atan(p.x, p.y);           // clockwise from 12 o'clock, -PI..PI
    float rel = mod(a - a0 + 4.0 * PI, 2.0 * PI);
    if (rel <= s) return abs(length(p) - r);
    vec2 e0 = r * vec2(sin(a0), cos(a0));
    vec2 e1 = r * vec2(sin(a0 + s), cos(a0 + s));
    return min(length(p - e0), length(p - e1));   // round end caps
}

void main() {
    vec2 p = vec2(v_uv.x - 0.5, 0.5 - v_uv.y) * u_size;   // px from centre, +y up (v_uv is top-left)
    float start = u_start, sweep = u_sweep;
    if (sweep < 0.0) { p.x = -p.x; start = -start; sweep = -sweep; }   // anticlockwise = mirrored clockwise
    float r = min(u_size.x, u_size.y) * 0.5 - u_width * 0.5 - 1.0;
    float hw = u_width * 0.5;
    float dTrack = arcDist(p, r, start, sweep) - hw;
    float lit = clamp(u_value, 0.0, 1.0) * sweep;
    float dLit = lit > 0.001 ? arcDist(p, r, start, lit) - hw : 1e5;
    float cLit = clamp(0.5 - dLit, 0.0, 1.0);
    float cTrack = clamp(0.5 - dTrack, 0.0, 1.0);
    if (u_peak >= 0.0) {
        float pa = start + clamp(u_peak, 0.0, 1.0) * sweep;
        float dp = length(p - r * vec2(sin(pa), cos(pa))) - hw * 1.35;
        float cp = clamp(0.5 - dp, 0.0, 1.0);
        if (cp > 0.0) { gl_FragColor = vec4(u_peakC, cp); return; }
    }
    if (cLit > 0.0) gl_FragColor = vec4(u_color, cLit);
    else gl_FragColor = vec4(u_track.rgb, u_track.a * cTrack);
}
`;

const REVBAR = `// G20 Live Cockpit style rev bar for a cluster-render "effect" layer (GLSL ES 1.00), after
// cauliflowermossgrape's Redline app (MIT). From the top of the layer: u_top px for the shift-point and
// redline marks, then the bar (u_barH px, slanted: its top edge is u_slant px right of its bottom
// edge), then the scale ticks. The bar fills left to right in 500 rpm segments; each lit segment
// takes the ramp colour of its position up to the shift point (u_from -> u_to), all u_hot from the
// shift point on. Unlit: u_track, and u_hot faint past the redline. A white needle leads the fill;
// a thin slanted line holds the peak. Uniforms (rpm values are rpm, not 0..1):
//   u_size, u_top, u_barH, u_slant   px
//   u_max, u_value, u_shift, u_red, u_peak   rpm
//   u_from, u_to, u_hot   rgb 0..1;  u_track, u_tick, u_fg   rgba (straight alpha)
//   u_shiftNow   1 = at or past the shift point
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_top;
uniform float u_barH;
uniform float u_slant;
uniform float u_max;
uniform float u_value;
uniform float u_shift;
uniform float u_red;
uniform float u_peak;
uniform vec3 u_from;
uniform vec3 u_to;
uniform vec3 u_hot;
uniform vec4 u_track;
uniform vec4 u_tick;
uniform vec4 u_fg;
uniform float u_shiftNow;

vec4 over(vec4 top, vec4 under) {           // straight-alpha "top over under"
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}

void main() {
    float px = v_uv.x * u_size.x;
    float py = v_uv.y * u_size.y;   // px from the top
    float bw = u_size.x - u_slant;            // bar length along the bottom edge
    float perRpm = bw / u_max;
    vec4 c = vec4(0.0);

    // marks above the bar: shift point (amber) and redline (red), at the bar's top edge
    if (py < u_top - 2.0) {
        float ds = abs(px - (u_shift * perRpm + u_slant));
        float dr = abs(px - (u_red * perRpm + u_slant));
        if (ds < 2.0) c = vec4(1.0, 0.76, 0.1, clamp(2.0 - ds, 0.0, 1.0));
        if (dr < 2.0) c = vec4(u_hot, clamp(2.0 - dr, 0.0, 1.0));
        gl_FragColor = c; return;
    }

    float by = py - u_top;                    // px down from the bar's top edge
    if (by <= u_barH) {
        float off = u_slant * (u_barH - by) / u_barH;
        float s = px - off;                   // px along the bar at this height
        float rpm = s / perRpm;
        float inside = clamp(s + 0.5, 0.0, 1.0) * clamp(bw - s + 0.5, 0.0, 1.0)
            * clamp(by + 0.5, 0.0, 1.0) * clamp(u_barH - by + 0.5, 0.0, 1.0);
        // slanted 3 px gap every 500 rpm
        float seg = floor(rpm / 500.0);
        float dGap = abs(s - floor(rpm / 500.0 + 0.5) * 500.0 * perRpm);
        float gap = rpm > 250.0 && rpm < u_max - 250.0 ? clamp(dGap - 1.0, 0.0, 1.0) : 1.0;
        vec4 bar;
        if (rpm <= u_value) {
            float f = clamp((seg * 500.0 + 250.0) / u_shift, 0.0, 1.0);
            vec3 col = u_shiftNow > 0.5 ? u_hot : mix(u_from, u_to, f);
            bar = vec4(col, 1.0);
        } else if (rpm >= u_red) bar = vec4(u_hot, 0.3);
        else bar = u_track;
        c = vec4(bar.rgb, bar.a * inside * gap);
        // peak: a thin slanted line where the rpm last peaked (only above the current rpm)
        if (u_peak > u_value + 60.0) {
            float dp = abs(s - u_peak * perRpm);
            vec3 pc = u_peak >= u_shift ? u_hot : mix(u_from, u_to, clamp(u_peak / u_shift, 0.0, 1.0));
            c = over(vec4(pc, clamp(1.5 - dp, 0.0, 1.0) * inside), c);
        }
        // needle: the bright leading edge of the fill
        if (u_value > 50.0) {
            float dn = abs(s - min(u_value, u_max) * perRpm);
            c = over(vec4(1.0, 1.0, 1.0, clamp(2.5 - dn, 0.0, 1.0) * clamp(by + 2.5, 0.0, 1.0) * clamp(u_barH - by + 2.5, 0.0, 1.0)), c);
        }
        gl_FragColor = c; return;
    }

    // scale ticks under the bar: every 500 rpm, longer every 1000, red from the redline
    float ty = by - u_barH - 4.0;
    if (ty >= 0.0) {
        float rpm = px / perRpm;
        float k = floor(rpm / 500.0 + 0.5);
        float d = abs(px - k * 500.0 * perRpm);
        bool major = mod(k, 2.0) < 0.5;
        float len = major ? 10.0 : 5.0;
        float hw = major ? 1.25 : 0.75;
        float a = clamp(hw + 0.5 - d, 0.0, 1.0) * (ty <= len ? 1.0 : 0.0);
        vec4 tc = k * 500.0 >= u_red ? vec4(u_hot, 1.0) : (major ? u_fg : u_tick);
        c = vec4(tc.rgb, tc.a * a);
    }
    gl_FragColor = c;
}
`;

const LIGHTS = `// Shift lights for a cluster-render "effect" layer (GLSL ES 1.00), after cauliflowermossgrape's Redline
// app (MIT): u_n rounded lights in a row, green -> yellow -> red from left to right. u_lit of them are
// on (they fill from a start rpm up to the shift point); u_strobe 1 = at the shift point: all red.
// The last u_tail lights are blue instead (the GT3 dash look; 0 = none). u_round 1 = round lights; 2 = a string of
// holiday bulbs: round, coloured red, green, yellow (gold), blue in turn by their own uniforms (hud_holiday.js).
//   u_size px, u_n count, u_lit count (0..u_n), u_tail count, u_strobe 0/1, u_green/u_yellow/u_red/u_blue rgb,
//   u_off (alpha when off), u_skip driver camera wings: px from the layer's left (from, to) left empty, then u_n
//   lights on each side, mirrored, filling from the outer ends in towards the gap (to <= from: one row as usual)
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_n;
uniform float u_lit;
uniform float u_tail;
uniform float u_round;
uniform float u_strobe;
uniform vec3 u_green;
uniform vec3 u_yellow;
uniform vec3 u_red;
uniform vec3 u_blue;
uniform float u_off;
uniform vec2 u_skip;

void main() {
    float gapPx = 6.0;
    float slot = (u_size.x + gapPx) / u_n;
    float px = v_uv.x * u_size.x;
    float py = v_uv.y * u_size.y;
    float local = px;                               // px from where the fill starts
    if (u_skip.y > u_skip.x) {                      // wings: left from its left end, right mirrored from its right end
        if (px >= u_skip.x && px < u_skip.y) { gl_FragColor = vec4(0.0); return; }
        if (px < u_skip.x) slot = (u_skip.x + gapPx) / u_n;
        else { slot = (u_size.x - u_skip.y + gapPx) / u_n; local = u_size.x - px; }
    }
    float idx = floor(local / slot);
    float inSeg = local - idx * slot;
    float segW = slot - gapPx;
    if (inSeg > segW || idx >= u_n) { gl_FragColor = vec4(0.0); return; }
    vec2 hs = vec2(segW, u_size.y) * 0.5;
    vec2 p = vec2(inSeg, py) - hs;
    float r = u_round > 0.5 ? min(hs.x, hs.y) : min(4.0, hs.y);
    if (u_round > 0.5) hs = vec2(r);
    p = vec2(inSeg, py) - vec2(segW, u_size.y) * 0.5;
    vec2 q = abs(p) - (hs - vec2(r));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    float cover = clamp(0.5 - d, 0.0, 1.0);
    float nMain = max(1.0, u_n - u_tail);
    float f = idx / max(1.0, nMain - 1.0);
    vec3 col = idx >= nMain ? u_blue : (f < 0.42 ? u_green : (f < 0.75 ? u_yellow : u_red));
    if (u_round > 1.5) {
        float b = mod(idx, 4.0);
        col = b < 0.5 ? u_red : (b < 1.5 ? u_green : (b < 2.5 ? u_yellow : u_blue));
    }
    bool on = idx < u_lit;
    if (u_strobe > 0.5) { col = u_red; on = true; }
    gl_FragColor = vec4(col, cover * (on ? 1.0 : u_off));
}
`;

const FILL = `// Solid fill for a cluster-render "effect" layer (GLSL ES 1.00): u_color everywhere, except a
// see-through rounded hole u_hole (x, y, w, h px from the layer's top left; w = 0: no hole), radius u_holeR.
// On the cluster, an opaque fill hides BMW's own gauges under it; the hole lets the map window show.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_color;
uniform vec4 u_hole;
uniform float u_holeR;
uniform vec4 u_weave;      // a carbon twill from screen y u_weave.x to .y (fading out toward .y), u_weave.z its strength (0: none)
uniform vec2 u_org;        // the layer's top left on the screen, so the weave lines up across fills

void main() {
    vec2 p = vec2(v_uv.x * u_size.x, v_uv.y * u_size.y);
    float a = u_color.a;
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5;
        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;
        a *= clamp(d + 0.5, 0.0, 1.0);
    }
    vec3 c = u_color.rgb;
    if (u_weave.z > 0.0) {
        // 2 x 2 twill of 5 px strands: diagonal ribs, each strand shaded across its width
        vec2 s = p + u_org;
        vec2 q = s / 5.0;
        vec2 cell = floor(q), f = fract(q);
        bool across = mod(cell.x + cell.y, 4.0) < 2.0;
        float e = across ? f.y : f.x;
        float lit = (across ? 0.75 : 0.42) * (0.55 + 0.45 * sin(3.14159 * e));
        lit *= smoothstep(0.0, 0.15, e) * smoothstep(1.0, 0.85, e) * 0.6 + 0.4;
        float k = smoothstep(u_weave.x, u_weave.x + 8.0, s.y) * (1.0 - 0.4 * smoothstep(u_weave.x, u_weave.y, s.y));
        c = max(c, vec3(0.16, 0.165, 0.18) * lit * k * u_weave.z);
    }
    gl_FragColor = vec4(c, a);
}
`;

const BOX = `// Framed box for a cluster-render "effect" layer (GLSL ES 1.00), the race-dash readout box: a rounded
// frame u_border px wide in u_line, filled u_fill, with a header strip u_headH px tall in u_head across the
// top (0 = none). Colours rgba, straight alpha. u_size, u_border, u_headH, u_radius in px.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_fill;
uniform vec4 u_line;
uniform vec4 u_head;
uniform float u_headH;
uniform float u_border;
uniform float u_radius;

void main() {
    vec2 p = vec2(v_uv.x * u_size.x, v_uv.y * u_size.y);
    vec2 hs = u_size * 0.5;
    vec2 q = abs(p - hs) - (hs - vec2(u_radius));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_radius;   // < 0 inside
    float outer = clamp(0.5 - d, 0.0, 1.0);
    if (outer <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec4 c = p.y < u_headH ? u_head : u_fill;
    float edge = clamp(d + u_border + 0.5, 0.0, 1.0);                       // 1 within the frame
    vec4 col = mix(c, u_line, edge);
    gl_FragColor = vec4(col.rgb, col.a * outer);
}
`;

const BOXES = `// The GT3 race dash's frame in one cluster-render "effect" layer (GLSL ES 1.00): the background u_bg over the
// whole layer, a see-through rounded hole for BMW's map (u_hole x, y, w, h in layer px, already inset; w 0 = none;
// corner radius u_holeR) and up to 12 framed readout boxes from the layout: each a rounded frame in u_line, filled
// u_fill, with a header strip across its top in u_head (or u_accent). Array uniforms (sent with type vec4):
//   u_box[i]       x, y, w, h in layer px
//   u_boxStyle[i]  header height px, border px, corner radius px, header kind (0 u_head, 1 u_accent)
//   u_n            boxes in use (the rest are skipped). Boxes must not overlap each other or the hole.
// Colours rgba, straight alpha. The loop bound is constant and the arrays are indexed by the loop counter only,
// as GLSL ES 1.00 requires.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_bg;
uniform vec4 u_hole;
uniform float u_holeR;
uniform float u_n;
uniform vec4 u_box[12];
uniform vec4 u_boxStyle[12];
uniform vec4 u_fill;
uniform vec4 u_line;
uniform vec4 u_head;
uniform vec4 u_accent;

// signed distance to the rounded rect r (x, y, w, h), radius rad; < 0 inside
float sdBox(vec2 p, vec4 r, float rad) {
    vec2 hs = r.zw * 0.5;
    vec2 q = abs(p - (r.xy + hs)) - (hs - vec2(rad));
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
vec4 over(vec4 top, vec4 under) {           // straight-alpha "top over under"
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}

void main() {
    vec2 p = v_uv * u_size;
    vec4 c = u_bg;
    if (u_hole.z > 0.0) c.a *= clamp(sdBox(p, u_hole, u_holeR) + 0.5, 0.0, 1.0);
    for (int i = 0; i < 12; i++) {
        if (float(i) >= u_n) break;
        vec4 b = u_box[i];
        vec4 s = u_boxStyle[i];
        if (p.x < b.x - 1.0 || p.x > b.x + b.z + 1.0 || p.y < b.y - 1.0 || p.y > b.y + b.w + 1.0) continue;
        float d = sdBox(p, b, s.z);
        float outer = clamp(0.5 - d, 0.0, 1.0);
        if (outer <= 0.0) continue;
        vec4 inner = p.y < b.y + s.x ? (s.w > 0.5 ? u_accent : u_head) : u_fill;
        float edge = clamp(d + s.y + 0.5, 0.0, 1.0);               // 1 within the frame
        vec4 col = mix(inner, u_line, edge);
        c = over(vec4(col.rgb, col.a * outer), c);
    }
    gl_FragColor = c;
}
`;

const GRID = `// Calibration grid for a cluster-render "effect" layer (GLSL ES 1.00): a line every u_step px, a brighter
// one every u_major steps, a frame round the edge. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_step;
uniform float u_major;
uniform vec4 u_minor;
uniform vec4 u_majorC;

void main() {
    vec2 p = v_uv * u_size;
    vec2 m = mod(p, u_step);
    vec2 big = mod(p, u_step * u_major);
    bool edge = p.x < 2.0 || p.y < 2.0 || p.x > u_size.x - 2.0 || p.y > u_size.y - 2.0;
    if (edge || big.x < 2.0 || big.y < 2.0) gl_FragColor = u_majorC;
    else if (m.x < 1.0 || m.y < 1.0) gl_FragColor = u_minor;
    else gl_FragColor = vec4(0.0);
}
`;

const SEGBAR = `// Segmented level bar for a cluster-render "effect" layer (GLSL ES 1.00): u_segs segments, the first
// u_lit of them lit (brightening left to right), each slanted u_slant px. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_segs;
uniform float u_lit;
uniform vec4 u_on;
uniform vec4 u_offC;
uniform float u_slant;

void main() {
    vec2 p = v_uv * u_size;
    float x = p.x - u_slant * (1.0 - v_uv.y);
    float gap = 8.0;
    float slot = (u_size.x - u_slant + gap) / u_segs;
    float i = floor(x / slot);
    float fx = x - i * slot;
    float a = clamp(fx + 0.5, 0.0, 1.0) * clamp(slot - gap - fx + 0.5, 0.0, 1.0);
    if (i < 0.0 || i >= u_segs || a <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec4 col = i < u_lit ? vec4(u_on.rgb * mix(0.72, 1.0, fx / (slot - gap)), u_on.a) : u_offC;
    gl_FragColor = vec4(col.rgb, col.a * a);
}
`;

const MDASH = `// The M theme's whole backdrop in one cluster-render "effect" layer (GLSL ES 1.00), traced off a photo of a current
// M8's cluster (design/photos/ref-m8-cluster.png, warped to 1920x720): black, with a near-black card either side whose
// inner edge follows the rev blade, whose top edge is the photo's curve and whose bottom outer corner is a big round;
// the centre line with its bright end caps, the tyre block's car glyph and dividers (the eight values are text widgets),
// the two side dials over the cards (the photo's thin glass bracket, hatched bezel, red level line), the tricolour mark
// and the four setup level bars (slanted segments, the one at the level red, the rest grey, as the M8 draws them).
// Positions in target px from the layout (hud.js). v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_card;      // left card: outer edge x, bottom y, bottom-outer corner radius, top-outer corner rounding (the right card is its mirror)
uniform vec3 u_cardCutR;  // the right card's lower outer corner, cut back on a circle (mirrored frame: cx, cy, r; r 0 = none): the M8's
                          // right card is cut further than its left one, so the oil dial's numbers sit on black
uniform vec3 u_cardTop;   // the left card's top edge, y = a x^2 + b x + c (traced off the M8 photo)
uniform float u_cardFill; // the card's grey level 0..1 (0 = black, outline only)
uniform vec4 u_blade;     // the left rev blade's outer edge: x at the bend, y of the bend, x per y px above / below it
uniform vec2 u_bladeB;    // the bend's roundness px, the card's gap from the blade px
uniform vec4 u_line;      // centre line x0, y, x1, cap length
uniform vec3 u_tyre;      // the tyre block's car glyph: centre x, y, scale (0 = none)
uniform vec4 u_gaugeL;    // left gauge centre x, y, radius, value 0..1
uniform vec4 u_gaugeR;    // right gauge
uniform vec3 u_mark;      // tricolour mark x, y, scale (0 = none)
uniform vec3 u_red;
uniform vec4 u_seg0;      // setup level bars x, y, w, h (a height of 0: none)
uniform vec4 u_seg1;
uniform vec4 u_seg2;
uniform vec4 u_seg3;
uniform vec4 u_segLit;    // the level per bar (1-based; 0 = none lit)
uniform vec4 u_segMax;    // segments per bar
uniform float u_segSlant; // px each segment leans
uniform vec4 u_hole;      // the map window x, y, w, h px, already inset (w 0 = none): cut see-through over the map
uniform float u_holeR;    // its corner radius px
uniform vec4 u_seek;      // the song's seek bar x, y, w px and how far it is 0..1 (w 0 = none): M8 Cluster 1.2.0

const float PI = 3.14159265;

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}
float segD(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }

float sdRoundBox(vec2 p, vec4 r, float rad) {
    vec2 c = r.xy + r.zw * 0.5;
    vec2 q = abs(p - c) - r.zw * 0.5 + rad;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
float angOf(vec2 d) { float a = atan(d.x, -d.y); return a < 0.0 ? a + 2.0 * PI : a; }
// the left blade's outer edge x at y (mtach's curve)
float bladeX(float y) {
    float dy = y - u_blade.y;
    float k = dy < 0.0 ? u_blade.z : u_blade.w;
    return u_blade.x + k * (sqrt(dy * dy + u_bladeB.x * u_bladeB.x) - u_bladeB.x);
}
// smooth intersection of two signed distances (rounds the corner where they meet)
float smax(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0); return mix(b, a, h) + k * h * (1.0 - h); }
// the left card as the M8 draws it: a wedge whose top edge is the traced curve, outer edge at u_card.x, bottom at
// u_card.y, inner side along the blade; the bottom-outer corner is a big round (the fuel dial sits over it); < 0 inside
float cardD(vec2 p, float right) {
    float fx = u_cardTop.x * p.x * p.x + u_cardTop.y * p.x + u_cardTop.z;
    float slope = 2.0 * u_cardTop.x * p.x + u_cardTop.y;
    float dTop = (fx - p.y) / sqrt(1.0 + slope * slope);
    float dLeft = u_card.x - p.x;
    float dBot = p.y - u_card.y;
    float d = smax(dTop, dLeft, u_card.w);
    d = max(d, dBot);
    vec2 cc = vec2(u_card.x + u_card.z, u_card.y - u_card.z);
    if (p.x < cc.x && p.y > cc.y) d = max(d, length(p - cc) - u_card.z);
    d = max(d, p.x - (bladeX(p.y) - u_bladeB.y));
    if (right > 0.5 && u_cardCutR.z > 0.0) d = max(d, length(p - u_cardCutR.xy) - u_cardCutR.z);
    return d;
}
// the card: near-black (the panel brightens every dark tint, so the fill stays tiny), a shade lighter and bluer at
// the top, with a faint lighter rim
vec4 card(vec2 p, vec2 dial, float right, vec4 c) {
    float d = cardD(p, right);
    if (d > 2.0) return c;
    float top = u_cardTop.z - u_cardTop.y * u_cardTop.y / (4.0 * u_cardTop.x);   // the curve's lowest y (its vertex)
    float fy = clamp((p.y - top) / max(u_card.y - top, 1.0), 0.0, 1.0);
    float grey = u_cardFill * mix(1.3, 0.75, fy);
    c = over(vec4(vec3(grey, grey, grey * 1.18), cov(d)), c);
    // the rim stops inside the dial's area (as on the M8, where the dial covers the card's edge), so no label sits on it;
    // 118..130 px at the photo's dial size (r 120), scaled with the layout's
    float kd = u_gaugeL.z / 120.0;
    float hide = 1.0 - smoothstep(118.0 * kd, 130.0 * kd, length(p - dial));
    c = over(vec4(0.5, 0.53, 0.58, 0.3 * cov(abs(d + 1.2) - 0.9) * (1.0 - hide)), c);
    return c;
}
// the tyre block: the car seen from above (outline body, four wheels) between the four readouts,
// a divider under each front pair, a tick above and below the car
vec4 tyreBlock(vec2 p, vec4 c) {
    if (u_tyre.z <= 0.0) return c;
    vec2 q = (p - u_tyre.xy) / u_tyre.z;
    if (abs(q.x) > 80.0 || abs(q.y) > 70.0) return c;
    float body = abs(sdRoundBox(q, vec4(-11.0, -20.0, 22.0, 40.0), 7.0)) - 1.1;
    vec2 a = vec2(abs(q.x) - 13.5, abs(q.y) - 11.0);
    float wheel = max(abs(a.x) - 2.2, abs(a.y) - 4.5);
    float hl = min(segD(q, vec2(-68.0, 0.0), vec2(-28.0, 0.0)), segD(q, vec2(28.0, 0.0), vec2(68.0, 0.0))) - 0.9;
    float vt = min(segD(q, vec2(0.0, -62.0), vec2(0.0, -42.0)), segD(q, vec2(0.0, 42.0), vec2(0.0, 62.0))) - 0.9;
    c = over(vec4(0.72, 0.76, 0.82, cov(min(body, min(hl, vt)) * u_tyre.z)), c);
    c = over(vec4(0.36, 0.78, 0.42, cov(wheel * u_tyre.z)), c);
    return c;
}
// a setup level bar: s.y segments slanted, number lit (1-based) red, the rest grey
vec4 segbar(vec2 p, vec4 b, vec2 s, vec4 c) {
    if (b.w <= 0.0 || p.y < b.y - 1.0 || p.y > b.y + b.w + 1.0 || p.x < b.x - 1.0 || p.x > b.x + b.z + 1.0) return c;
    float fy = (p.y - b.y) / b.w;
    float x = p.x - b.x - u_segSlant * (1.0 - fy);
    float gap = 10.0;
    float slot = (b.z - u_segSlant + gap) / s.y;
    float i = floor(x / slot);
    float fx = x - i * slot;
    float a = clamp(fx + 0.5, 0.0, 1.0) * clamp(slot - gap - fx + 0.5, 0.0, 1.0) * clamp(p.y - b.y + 0.5, 0.0, 1.0) * clamp(b.y + b.w - p.y + 0.5, 0.0, 1.0);
    if (i < 0.0 || i >= s.y || a <= 0.0) return c;
    bool on = abs(i + 1.0 - s.x) < 0.5;
    vec3 col = on ? u_red * mix(0.85, 1.0, fx / (slot - gap)) : vec3(0.5, 0.53, 0.58);
    return over(vec4(col, (on ? 1.0 : 0.8) * a), c);
}

// a side dial as the M8 draws it, traced off the photo: not a round gauge but a tall thin bracket cut from big
// circles. The glass lies inside a circle of radius 120 round the anchor g.xy and outside one of radius 180 round
// (57, -68), so it is ~6 px wide at the top and widens to ~12 at the bottom end; a hatched chrome bezel (an arc between
// radii 113 and 124 round (-13, 11)) runs down its outer side. The level reads by height: the glass is lit from the
// bottom up to the level, a faint glass with a thin outline above it, and a crisp red line across the glass marks the
// level (Nov 14 2026 clean-up after car close-ups: the glowing streaks stuck out past the glass, the unlit glass was a
// sliver, the glass and the bezel ended on different cuts). Both end on the same lines: y -10 at the top, a ray from
// the bezel's centre at the bottom (fuel 75 degrees, through the glass's old end at x 14; oil 100, shorter), corners
// rounded 2 px. Units are the photo's px with g.z = 120 there. Drawn in the left frame; the right dial comes through
// the mirror.
float rIn(float a, float b, float r) {          // two "inside" distances (positive inside) intersected, corner rounded r
    return -(min(-r, max(-a, -b)) + length(max(vec2(r - a, r - b), 0.0)));
}
vec4 gauge(vec2 p, vec4 g, float zones, vec4 c) {
    // M8 Cluster (Dec 16 2026, after close-ups of the car's own M8): not the round bracket but the M8's own, a steep
    // slanted side (as the rev blades lean) that sweeps through one wide rounded corner into a short flat run at the bottom,
    // both ends cut on a slant to a point at the outer edge; a thin chrome line just outside it with short white marks at
    // empty, the quarters and full. The level reads along the glass, from the bottom end (empty / cold) up to the top.
    float k = g.z / 120.0;
    vec2 q = (p - g.xy) / k;
    if (q.x < -124.0 || q.x > 40.0 || q.y < -28.0 || q.y > 140.0) return c;
    float v = clamp(g.w, 0.0, 1.0);
    vec2 T = vec2(-100.0, -12.0);                       // the outer edge at the top
    vec2 d1 = normalize(vec2(0.28, 1.0));               // down the slanted side
    vec2 n1 = vec2(d1.y, -d1.x);                        // into the dial from the side
    float yB = 124.0, R = 70.0, xE = 12.0;              // the bottom's outer edge, the corner's round, the run's end
    float sa = dot(q - T, n1);                          // inside the side's outer line
    float sb = yB - q.y;                                // inside the bottom's outer line
    float dOut = rIn(sa, sb, R);
    float ws = mix(6.0, 20.0, clamp((q.y + 12.0) / 120.0, 0.0, 1.0)), wb = 20.0;   // glass thickness: thin at the top
    float dIn = rIn(sa - ws, sb - wb, max(R - wb, 4.0));
    float endTop = q.y + 12.0 - 0.45 * (sa);            // the top cut, slanted to a point at the outer edge
    float endBot = xE - q.x - 0.25 * (sb);              // the bottom cut, likewise
    float ends = min(endTop, endBot);
    // the distance along the glass from its bottom end: the run, the corner, the side
    vec2 Cc = vec2(0.0, yB - R);
    Cc.x = T.x + (Cc.y - T.y) * d1.x / d1.y + R / n1.x; // R inside the side line, at the corner's height
    vec2 rel = q - Cc;
    float thc = acos(clamp(dot(vec2(0.0, 1.0), -n1), -1.0, 1.0));
    float sRun = xE - Cc.x;
    float sTot = sRun + thc * R + dot(Cc - T, d1);
    float s;
    if (rel.x > 0.0) s = xE - q.x;
    else if (dot(rel, d1) < 0.0) s = sRun + thc * R + dot(-rel, d1);
    else s = sRun + R * acos(clamp(dot(normalize(rel), vec2(0.0, 1.0)), -1.0, 1.0));
    float u = clamp(s / sTot, 0.0, 1.0);
    // the scale's ends a little in from the cuts
    // the scale bends as the car's does: half sits 60% of the way up the glass (M8 Cluster 1.3.0 shows no 1/2 or 210 F label there)
    float u0 = 0.04, um = 0.6, u1 = 0.97;
    float uv = v < 0.5 ? mix(u0, um, v * 2.0) : mix(um, u1, v * 2.0 - 1.0);
    // the chrome line outside the glass
    float lineA = cov((abs(dOut + 4.0) - 0.9) * k) * cov(-min(q.y + 22.0, endBot) * k - 2.0 * k + 1.0);   // a little past the glass's top, as on the car
    c = over(vec4(0.78, 0.8, 0.86, 0.85 * lineA), c);
    float t = 999.0;
    for (int i = 0; i < 5; i++) {
        float x = float(i) * 0.25;
        t = min(t, abs(u - (x < 0.5 ? mix(u0, um, x * 2.0) : mix(um, u1, x * 2.0 - 1.0))) * sTot);
    }
    float tick = cov((t - 0.9) * k) * cov((abs(dOut + 2.5) - 3.0) * k);
    c = over(vec4(0.97, 0.98, 1.0, tick), c);
    // the glass
    float inside = rIn(min(dOut, -dIn), ends, 1.5);
    if (inside > -1.5) {
        float f = clamp(dOut / max(dOut - dIn, 1.0), 0.0, 1.0);                  // 0 at the outer edge, 1 at the inner
        float lit = clamp((uv - u) * sTot * k + 0.5, 0.0, 1.0);                  // below the level
        vec4 dark = vec4(0.55, 0.57, 0.63, 0.16);
        vec4 bright = vec4(mix(vec3(0.96, 0.97, 0.99), vec3(0.55, 0.57, 0.63), f), mix(1.0, 0.55, f));
        vec4 glass = mix(dark, bright, lit);
        float a = cov(-inside * k);
        c = over(vec4(glass.rgb, glass.a * a), c);
        c = over(vec4(0.85, 0.87, 0.92, 0.45 * cov(abs(inside * k) - 0.6) * (1.0 - lit)), c);   // the unlit glass's outline
        // the coloured ends: fuel red at reserve; oil blue while cold, red when hot
        // soft glows at the ends, as on the car, not solid blocks
        float foot = clamp(((zones > 0.5 ? 0.13 : 0.11) - u) * sTot * k / 14.0, 0.0, 1.0);
        float head = clamp((u - 0.9) * sTot * k / 14.0, 0.0, 1.0);
        vec3 cold = vec3(0.2, 0.45, 1.0);
        c = over(vec4(zones > 0.5 ? cold : u_red, 0.9 * a * foot), c);
        if (zones > 0.5) c = over(vec4(u_red, 0.9 * a * head), c);
        c = over(vec4(u_red, a * cov(abs(u - uv) * sTot * k - 2.6)), c);       // the level, a red bar across the glass
    }
    return c;
}

void main() {
    vec2 p = v_uv * u_size;
    vec2 pm = vec2(u_size.x - p.x, p.y);        // the right half, mirrored into the left frame
    vec4 c = vec4(0.0, 0.0, 0.0, 1.0);           // black, as the M8

    // the two cards: the left one as laid out, the right one its mirror (none without a "card": M8 Cluster 1.2.0 has none)
    if (u_card.z > 0.0) {
        c = card(p, u_gaugeL.xy, 0.0, c);
        c = card(pm, vec2(u_size.x - u_gaugeR.x, u_gaugeR.y), 1.0, c);
    }

    // centre line, bright caps at both ends
    if (abs(p.y - u_line.y) < 6.0) {
        c = over(vec4(0.62, 0.66, 0.73, 0.8 * cov(segD(p, u_line.xy, u_line.zy) - 1.6)), c);
        float l = segD(p, u_line.xy + vec2(6.0, 0.0), u_line.xy + vec2(u_line.w, 0.0)) - 2.0 - 1.2 * clamp((p.x - u_line.x) / u_line.w, 0.0, 1.0);
        float r = segD(p, u_line.zy - vec2(u_line.w, 0.0), u_line.zy - vec2(6.0, 0.0)) - 2.0 - 1.2 * clamp((u_line.z - p.x) / u_line.w, 0.0, 1.0);
        c = over(vec4(0.95, 0.96, 0.98, cov(min(l, r))), c);
    }

    c = tyreBlock(p, c);

    // the song's seek bar under now playing: a thin grey track, white up to the song's place, a dot there
    if (u_seek.z > 0.0 && abs(p.y - u_seek.y) < 8.0) {
        float sx = u_seek.x + u_seek.z * u_seek.w;
        float lit = clamp(sx - p.x + 0.5, 0.0, 1.0);
        c = over(vec4(mix(vec3(0.3, 0.32, 0.37), vec3(0.95, 0.96, 0.98), lit), cov(segD(p, u_seek.xy, u_seek.xy + vec2(u_seek.z, 0.0)) - 1.5)), c);
        c = over(vec4(0.97, 0.98, 1.0, cov(length(p - vec2(sx, u_seek.y)) - 5.0)), c);
    }

    // the side dials, traced off the M8 photo: the glass crescent, the fuel one as laid out, the oil one its mirror
    // (one call, the half of the screen choosing which, so the compiler inlines the dial once)
    bool rightHalf = p.x > u_size.x * 0.5;
    c = gauge(rightHalf ? pm : p, rightHalf ? vec4(u_size.x - u_gaugeR.x, u_gaugeR.yzw) : u_gaugeL, rightHalf ? 1.0 : 0.0, c);

    c = segbar(p, u_seg0, vec2(u_segLit.x, u_segMax.x), c);
    c = segbar(p, u_seg1, vec2(u_segLit.y, u_segMax.y), c);
    c = segbar(p, u_seg2, vec2(u_segLit.z, u_segMax.z), c);
    c = segbar(p, u_seg3, vec2(u_segLit.w, u_segMax.w), c);

    // the map window between the rev blades ("Show Waze map inside the theme"): a rounded see-through hole
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5;
        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));
        float hd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;
        c.a *= clamp(hd + 0.5, 0.0, 1.0);
    }

    // tricolour mark: three slanted bars
    if (u_mark.z > 0.0) {
        vec2 m = (p - u_mark.xy) / u_mark.z;
        if (m.y > -1.0 && m.y < 21.0 && m.x > -2.0 && m.x < 60.0) {
            float lx = m.x - 7.0 * (1.0 - m.y / 20.0);
            float i = floor(lx / 16.0);
            float fx = lx - i * 16.0;
            float inside = cov((max(abs(fx - 6.5) - 6.5, abs(m.y - 10.0) - 10.0)) * u_mark.z);
            vec3 mc = i < 0.5 ? vec3(0.31, 0.71, 1.0) : (i < 1.5 ? vec3(0.17, 0.29, 0.78) : vec3(0.9, 0.13, 0.17));
            if (i >= 0.0 && i <= 2.0) c = over(vec4(mc, inside), c);
        }
    }
    gl_FragColor = c;
}
`;
const MTACH = `// The M theme's rev bar (GLSL ES 1.00), after the M8's: a bowed glass blade (the curve bends at u_geoA.z with a
// large roundness, so it reads as one arc), wide at 0 rpm and narrow at the top, with a bright silver outer
// edge and bright ticks running in from it every 1000 rpm. The part below the rpm is lit dim grey, a glowing red
// block rides the blade at the rpm (the M8's marker), an outlined grey foot block fills the bottom 20 px, orange dashes sit before
// the redline and a solid red line past it. Drawn as the left bar; u_side 1 mirrors it. v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_side;
uniform vec4 u_geoA;      // y at 0 rpm, y at max, y of the bend, outer-edge x at the bend (layer px, left frame)
uniform vec3 u_geoB;      // slope above the bend, slope below it, bend roundness px
uniform vec3 u_wid;       // blade width at 0 rpm, at max, extra at the bend
uniform float u_ticks;    // max / 1000
uniform float u_value;    // 0..1
uniform float u_orange;   // 0..1, orange dashes from here
uniform float u_redFrom;  // 0..1, red dashes from here (the redline)
uniform float u_shiftNow;
uniform vec3 u_red;

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}
float segD(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }

void main() {
    vec2 p = v_uv * u_size;
    if (u_side > 0.0) p.x = u_size.x - p.x;
    float y0 = u_geoA.x, y8 = u_geoA.y, ym = u_geoA.z, xm = u_geoA.w;
    float dy = p.y - ym;
    float k = dy < 0.0 ? u_geoB.x : u_geoB.y;
    float sq = sqrt(dy * dy + u_geoB.z * u_geoB.z);
    float xo = xm + k * (sq - u_geoB.z);
    float slope = k * dy / sq;
    float d = (p.x - xo) / sqrt(1.0 + slope * slope);      // + = into the blade, towards the middle
    float t = (y0 - p.y) / (y0 - y8);
    float w = mix(u_wid.x, u_wid.y, clamp(t, 0.0, 1.0)) + u_wid.z * exp(-dy * dy / 22000.0);
    vec4 c = vec4(0.0);
    if (t >= 0.0 && t <= 1.0) {
        float inBand = clamp(d + 0.5, 0.0, 1.0) * clamp(w - d + 0.5, 0.0, 1.0);
        float across = clamp(d / w, 0.0, 1.0);
        float yn = y0 - u_value * (y0 - y8);
        vec4 g = vec4(0.62, 0.67, 0.74, mix(0.42, 0.06, across));          // empty glass (bright at the outer edge, as the M8's)
        if (p.y > yn) g = u_shiftNow > 0.5 ? vec4(u_red * 0.8, 0.6) : vec4(mix(vec3(0.86, 0.88, 0.92), vec3(0.6, 0.63, 0.68), across), mix(0.34, 0.22, across));
        // the foot: the bottom 20 px as an outlined grey block, as the M8 draws it
        if (p.y > y0 - 20.0) g = over(vec4(0.7, 0.72, 0.78, 0.22), g);
        g = over(vec4(0.9, 0.92, 0.95, 0.7 * cov(min(abs(p.y - (y0 - 19.0)), abs(p.y - (y0 - 1.5))) - 0.8)), g);
        // the marker: a red block at the rpm with a glow either side of it
        float dm = abs(p.y - yn);
        g = over(vec4(u_red, 0.5 * exp(-dm / 26.0)), g);
        g = over(vec4(mix(u_red, vec3(1.0, 0.45, 0.4), 0.35 * cov(dm - 5.0)), cov(dm - 14.0)), g);
        c = vec4(g.rgb, g.a * inBand);
        c = over(vec4(0.93, 0.95, 0.98, cov(abs(d) - 1.6)), c);               // outer edge
        c = over(vec4(1.0, 1.0, 1.0, 0.3 * cov(abs(d - 4.0) - 0.6)), c);       // its bevel
        c = over(vec4(0.66, 0.7, 0.76, 0.75 * cov(abs(d - w) - 0.8)), c);      // inner edge
        // BMW's marks: a solid red line from the redline, a few orange dashes in the run-up to it
        bool redM = t >= u_redFrom && d > 6.0 && d < 11.0;
        bool orM = t >= u_orange && t < u_redFrom - 0.01 && d > 6.0 && d < 11.0 && mod(p.y, 20.0) < 7.0;
        if (redM || orM) {
            c = over(vec4(redM ? u_red : vec3(1.0, 0.6, 0.1), 0.95), c);
        }
    }
    // ticks every 1000 rpm: bright, from the outer edge 24 px into the glass, as the M8 draws them
    float kk = floor(t * u_ticks + 0.5);
    float yk = y0 - kk / u_ticks * (y0 - y8);
    if (kk >= 0.0 && kk <= u_ticks && d > -2.0 && d < 24.0) {
        float ty = abs(p.y - yk) - 1.5;
        c = over(vec4(0.93, 0.95, 0.98, cov(ty)), c);
    }
    gl_FragColor = c;
}
`;
const SDASH = `// The Sport theme in one cluster-render "effect" layer (GLSL ES 1.00), after BMW's Live Cockpit Sport view:
// a blue speed bracket left and a red rev bracket right (the left one mirrored). Each is a thin bright outer
// line, a band that fills from the bottom (white marker at the value), a dark gap and a thin inner line round a
// black middle: plain black, or the map through a see-through rounded hole (u_hole; only the bottom strip draws
// over it, the fuel and oil bars are off while it is open). Two-tone fuel and oil bars inside the brackets, a blue / red strip at the bottom. v_uv (0,0) is
// the top-left. The backdrop is pure black: the car brightens dark tints (seen Nov 5 2026), so no dark panels.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;       // outer line: y at the top, y at the bend, y at the bottom, x at the bend (left side)
uniform vec3 u_k;         // x per y px above the bend, below it, bend roundness px
uniform float u_w;        // band width
uniform float u_inner;    // the inner line's distance from the outer line
uniform vec2 u_scale;     // y of the scale's 0 and of its top mark
uniform vec2 u_ticks;     // marks left (speed), right (rpm)
uniform float u_speed;    // 0..1 along the scale
uniform float u_rpm;      // 0..1
uniform float u_redFrom;  // 0..1 (the redline)
uniform float u_orange;   // 0..1, yellow marks from here to the redline
uniform float u_fuel;     // 0..1
uniform float u_oil;      // 0..1
uniform vec4 u_fuelSeg;   // full end x, y, empty end x, y
uniform vec4 u_oilSeg;
uniform vec4 u_hole;      // map window x, y, w, h, already inset (w 0 = none)
uniform float u_holeR;    // the hole's corner radius px
uniform vec4 u_strip;     // bottom strip: left end x, top y, height, slant px
uniform float u_topEnd;   // the top lines run from the bracket to this x (left; mirrored on the right)
uniform vec4 u_road;      // the road in the middle (BMW's own Sport view draws one): horizon y, px scale, dash phase 0..1, on

const vec3 BLUE_LINE = vec3(0.36, 0.62, 1.0);
const vec3 BLUE_BAND = vec3(0.13, 0.3, 0.78);
const vec3 BLUE_LIT = vec3(0.62, 0.86, 1.0);
const vec3 BLUE_IN = vec3(0.2, 0.45, 0.98);
const vec3 RED_LINE = vec3(0.95, 0.12, 0.16);
const vec3 RED_BAND = vec3(0.33, 0.06, 0.1);
const vec3 RED_LIT = vec3(0.93, 0.1, 0.15);
const vec3 RED_IN = vec3(0.86, 0.08, 0.13);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}
float segD(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float segH(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a; return clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0); }

float outerX(float y) {
    float dy = y - u_geo.y;
    float k = dy < 0.0 ? u_k.x : u_k.y;
    return u_geo.w + k * (sqrt(dy * dy + u_k.z * u_k.z) - u_k.z);
}
float outerSlope(float y) {
    float dy = y - u_geo.y;
    float k = dy < 0.0 ? u_k.x : u_k.y;
    return k * dy / sqrt(dy * dy + u_k.z * u_k.z);
}
// px from the outer line, inwards (perpendicular)
float dIn(vec2 q) { return (q.x - outerX(q.y)) / sqrt(1.0 + outerSlope(q.y) * outerSlope(q.y)); }

// one bracket in the left frame (q mirrored for the right one)
vec4 bracket(vec2 q, float val, float redFrom, float orange, float ticks, vec3 line, vec3 band, vec3 lit, vec3 inner, vec4 c) {
    float d = dIn(q);
    float yTopI = u_geo.x + 8.0;                              // the inner line's top run
    float t = (u_scale.x - q.y) / (u_scale.x - u_scale.y);    // 0 at the scale's 0
    bool inY = q.y > u_geo.x + 5.0 && q.y < u_geo.z - 4.0;
    // the band: lit up to the value, white marker on top
    float inB = (inY ? 1.0 : 0.0) * cov(-(d - 5.0)) * cov(d - 5.0 - u_w);
    if (inB > 0.0) {
        vec3 col = band;
        float a = 0.96;
        if (t <= val) col = mix(lit, mix(lit, vec3(1.0), 0.25), clamp((d - 5.0) / u_w, 0.0, 1.0)) * mix(0.8, 1.0, clamp(t / max(val, 0.01), 0.0, 1.0));
        c = over(vec4(col, a * inB), c);
        float yv = u_scale.x - val * (u_scale.x - u_scale.y);
        if (val > 0.002) c = over(vec4(1.0, 1.0, 1.0, inB * cov(abs(q.y - yv) - 2.0)), c);
        // marks at every label, on the band's outer half
        float kk = floor(t * ticks + 0.5);
        float yk = u_scale.x - kk / ticks * (u_scale.x - u_scale.y);
        if (kk >= 0.0 && kk <= ticks && d > 7.0 && d < 19.0) c = over(vec4(line, 0.9 * cov(abs(q.y - yk) - 1.2)), c);
        // redline: yellow dashes, then a solid red line, on the outer edge of the band
        if (redFrom < 1.5 && d > 8.0 && d < 13.0) {
            if (t >= redFrom && t <= 1.02) c = over(vec4(1.0, 0.2, 0.2, 1.0), c);
            else if (t >= orange && t < redFrom && mod(q.y, 16.0) < 7.0) c = over(vec4(1.0, 0.85, 0.1, 1.0), c);
        }
    }
    // the outer line, its top run and its bottom run
    float o = inY || abs(q.y - u_geo.x) < 6.0 || abs(q.y - u_geo.z) < 6.0 ? cov(abs(d - 1.0) - 1.8) : 0.0;
    vec2 tl = vec2(outerX(u_geo.x), u_geo.x), bl = vec2(outerX(u_geo.z), u_geo.z);
    o = max(o, cov(segD(q, tl, vec2(u_topEnd, u_geo.x)) - 2.2));
    o = max(o, cov(segD(q, bl, bl + vec2(u_inner + 40.0, 0.0)) - 2.2));
    c = over(vec4(line, 0.35 * exp(-abs(d) / 5.0) * (inY ? 1.0 : 0.0) * step(d, 0.0)), c);
    c = over(vec4(line, o), c);
    // the inner line: down the bracket from its top run to the bottom
    float il = (q.y > yTopI && q.y < u_geo.z - 6.0) ? cov(abs(d - u_inner) - 1.6) : 0.0;
    float xi = outerX(yTopI) + u_inner * sqrt(1.0 + outerSlope(yTopI) * outerSlope(yTopI));
    il = max(il, cov(segD(q, vec2(xi, yTopI), vec2(u_topEnd - 14.0, yTopI)) - 1.6));
    c = over(vec4(inner, 0.95 * il), c);
    return c;
}

// a two-tone slanted bar from the empty end b to the full end a, with a thin rail beside it
vec4 bar(vec2 p, vec4 s, float val, float zones, vec4 c) {
    vec2 a = s.xy, b = s.zw;
    float h = 1.0 - segH(p, a, b);
    vec2 dir = normalize(a - b), nrm = vec2(-dir.y, dir.x);
    float side = dot(p - b, nrm);
    float along = segD(p, a, b);
    if (along > 26.0) return c;
    float body = cov(abs(side) - 7.0) * cov(segD(p, a, b) - 7.5);
    vec3 col = vec3(0.92, 0.94, 0.97);
    if (zones > 0.5 && h > 0.88) col = vec3(1.0, 0.2, 0.22);
    if (zones > 0.5 && h < 0.1) col = vec3(0.25, 0.5, 1.0);
    c = over(vec4(0.36, 0.38, 0.44, 0.9 * body), c);
    c = over(vec4(col, body * step(h, val) * step(0.001, val)), c);
    c = over(vec4(0.5, 0.52, 0.58, 0.8 * cov(abs(side + 12.0) - 1.0) * cov(segD(p, a, b) - 13.0)), c);
    return c;
}

void main() {
    vec2 p = v_uv * u_size;
    vec2 pm = vec2(u_size.x - p.x, p.y);
    vec4 c = vec4(0.0, 0.0, 0.0, 1.0);

    c = bracket(p, u_speed, 2.0, 2.0, u_ticks.x, BLUE_LINE, BLUE_BAND, BLUE_LIT, BLUE_IN, c);
    c = bracket(pm, u_rpm, u_redFrom, u_orange, u_ticks.y, RED_LINE, RED_BAND, RED_LIT, RED_IN, c);
    // the map window: a rounded hole cut out of the backdrop and brackets, so the map shows clean; the fuel and
    // oil bars come off while it is open (they ran across the map, car photos Nov 7 2026), the bottom strip stays
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5;
        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));
        float hd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;
        c.a *= clamp(hd + 0.5, 0.0, 1.0);
    } else {
        // the road while no map shows: a soft blue surface, solid outer lines and dashed lane lines in perspective
        // from the horizon to the bottom line; the dashes run towards the driver with the speed (u_road.z)
        if (u_road.w > 0.5 && p.y > u_road.x + 1.0 && p.y < u_geo.z - 3.0) {
            float dy = p.y - u_road.x;
            float xw = (p.x - u_size.x * 0.5) * u_road.y / dy;          // across, lanes 1 wide
            float px = dy / u_road.y;                                   // screen px per lane
            float fade = smoothstep(0.0, 70.0, dy) * (1.0 - smoothstep(-30.0, 0.0, p.y - u_geo.z + 3.0) * 0.5);
            c = over(vec4(0.16, 0.36, 0.95, 0.5 * fade * cov((abs(xw) - 1.75) * px) * mix(0.55, 1.0, dy / (u_geo.z - u_road.x))), c);
            float hw = 1.2 + dy * 0.012;                                // line half width px, wider nearer
            float edge = cov(abs(abs(xw) - 1.5) * px - hw);
            float dash = step(fract(u_road.y * 120.0 / dy + u_road.z), 0.5);
            float lane = cov(abs(abs(xw) - 0.5) * px - hw) * dash;
            c = over(vec4(0.85, 0.93, 1.0, fade * max(edge, lane)), c);
        }
        c = bar(p, u_fuelSeg, u_fuel, 0.0, c);
        c = bar(p, u_oilSeg, u_oil, 1.0, c);
    }
    // the bottom line between the brackets
    if (abs(p.y - u_geo.z) < 3.0 && abs(p.x - u_size.x * 0.5) < u_size.x * 0.5 - outerX(u_geo.z))
        c = over(vec4(mix(BLUE_LINE, RED_LINE, step(u_size.x * 0.5, p.x)) * 0.8, cov(abs(p.y - u_geo.z) - 1.2)), c);

    // bottom strip: slanted ends, blue left of the middle, red right, thin dividers
    float sy = p.y - u_strip.y;
    if (sy > -2.0 && sy < u_strip.z + 2.0) {
        float xl = u_strip.x + (u_strip.z - sy) / u_strip.z * u_strip.w;     // left end leans in at the top
        float dx = abs(p.x - u_size.x * 0.5), xe = u_size.x * 0.5 - xl;
        float inside = cov(dx - xe) * cov(-sy) * cov(sy - u_strip.z);
        float f = dx / xe;
        vec3 sc = p.x < u_size.x * 0.5 ? mix(vec3(0.06, 0.2, 0.62), vec3(0.15, 0.36, 0.92), f) : mix(vec3(0.4, 0.05, 0.1), vec3(0.85, 0.1, 0.16), f);
        c = over(vec4(sc, 0.95 * inside), c);
        float div = cov(abs(mod(p.x - (u_strip.z - sy) * 0.45, 150.0) - 75.0) - 73.8);
        c = over(vec4(0.02, 0.03, 0.08, 0.5 * inside * div), c);
        c = over(vec4(1.0, 1.0, 1.0, 0.25 * inside * cov(abs(sy) - 1.0)), c);
    }
    gl_FragColor = c;
}
`;


const ATEXT = `// Atlas text for a cluster-render "effect" layer (GLSL ES 1.00): u_cells equal cells across the layer, each
// showing one glyph of the R8 glyph atlas bound to u_font (u_grid.x columns by u_grid.y rows of cells), picked
// by the codes in u_text (32 codes, 4 to a vec4; below 0 = empty). A new value is one uniform message, no
// pixels. After robertnisipeanu/idrive-apps js/showcase.js (TEXT_FS). v_uv (0,0) is the top-left.
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_font;
uniform vec4 u_text[8];
uniform float u_cells;
uniform vec2 u_grid;
uniform vec4 u_color;

float code(float cell) {
    float slot = floor(cell / 4.0), lane = cell - slot * 4.0;
    vec4 v = u_text[0];
    for (int i = 1; i < 8; i++) if (float(i) == slot) v = u_text[i];
    return lane < 0.5 ? v.x : lane < 1.5 ? v.y : lane < 2.5 ? v.z : v.w;
}

void main() {
    float x = v_uv.x * u_cells;
    float c = code(floor(x));
    float col = mod(c, u_grid.x), row = floor(c / u_grid.x);
    vec2 uv = vec2((col + fract(x)) / u_grid.x, (row + v_uv.y) / u_grid.y);
    float ink = c < 0.0 ? 0.0 : texture2D(u_font, uv).r;
    gl_FragColor = vec4(u_color.rgb, u_color.a * ink);
}
`;

const METER = `// A segmented bar meter for a cluster-render "effect" layer (GLSL ES 1.00): u_segs segments along the layer's
// width (or its height when u_vertical is 1, filling upward), the first u_value of the way lit. A lit segment takes
// u_c1 below u_at.x of the bar, u_c2 up to u_at.y, u_c3 from there (the retro green / amber / red, or warm-up blue /
// white / red); unlit ones u_track. u_peak 0..1 lights the segment it falls in u_peakC (below 0: none). u_gap px
// between segments. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_value;
uniform float u_segs;
uniform float u_gap;
uniform float u_vertical;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec2 u_at;
uniform vec4 u_track;
uniform float u_peak;
uniform vec3 u_peakC;

void main() {
    vec2 p = v_uv * u_size;
    float len = u_vertical > 0.5 ? u_size.y : u_size.x;
    float x = u_vertical > 0.5 ? u_size.y - p.y : p.x;
    float slot = (len + u_gap) / u_segs;
    float i = floor(x / slot);
    float fx = x - i * slot;
    float a = clamp(fx + 0.5, 0.0, 1.0) * clamp(slot - u_gap - fx + 0.5, 0.0, 1.0);
    if (i < 0.0 || i >= u_segs || a <= 0.0) { gl_FragColor = vec4(0.0); return; }
    float f = (i + 0.5) / u_segs;
    vec3 c = f < u_at.x ? u_c1 : (f < u_at.y ? u_c2 : u_c3);
    float lit = (i + 0.5) / u_segs <= u_value + 0.5 / u_segs ? 1.0 : 0.0;
    if (u_value <= 0.0) lit = 0.0;
    if (u_peak >= 0.0 && i == floor(min(u_peak, 0.9999) * u_segs) && lit < 0.5) { gl_FragColor = vec4(u_peakC, a); return; }
    if (lit > 0.5) gl_FragColor = vec4(c, a);
    else gl_FragColor = vec4(u_track.rgb, u_track.a * a);
}
`;

const GMETER = `// A G-meter for a cluster-render "effect" layer (GLSL ES 1.00): a bezel with ticks every 30 degrees, rings every
// u_geo.w g out to u_geo.z (each 0.5 g a little brighter), a crosshair, the grip envelope (the furthest g reached in
// each of 48 directions, as an outline round a faint fill), a fading trail of the last moments, and the dot,
// white (u_c1), then amber from 0.5 g, then red (u_c3) from 0.8 g (pinned to the bezel past u_geo.z). Positions in g
// as drawn: + x right, + y down (hud.js maps the car's signs).
// 14 uniform vectors (HUD rule: 20 at most; it was 32 before Nov 13 2026): scalars packed into vec4s, the amber and
// its two thresholds are constants here, and the envelope is an R8 asset instead of 12 vec4s:
//   u_geo       layer w, h px, range u_max g, ring step g
//   u_dot       the dot's g (x, y), trail points in use (0..16), envelope on (0 / 1)
//   u_trail[i]  two trail points (x, y, x, y), newest first (sent with type vec4)
//   u_env       64 x 1 R8 asset: texel k (0..47) = sector k's radius / u_max, sector k centred on k * 7.5 degrees
//               counter-clockwise from + x; read at texel centres, so nearest or bilinear sampling reads the same
// The loops have constant bounds and the arrays are indexed by the loop counter only, as GLSL ES 1.00 requires.
// The dial fills the smaller side of the layer. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec4 u_geo;
uniform vec4 u_dot;
uniform vec4 u_line;
uniform vec3 u_c1;
uniform vec3 u_c3;
uniform vec3 u_envC;
uniform vec4 u_trail[8];
uniform sampler2D u_env;

const float TAU = 6.2831853;
const vec3 AMBER = vec3(1.0, 0.6901961, 0.1568627);      // [255, 176, 40]: the dot between 0.5 and 0.8 g
const vec2 AT = vec2(0.5, 0.8);                           // amber from, red from (g)

float envAt(float k) {
    return texture2D(u_env, vec2((k + 0.5) / 64.0, 0.5)).r * u_geo.z;
}
vec2 trailAt(float j) {
    float slot = floor(j / 2.0);
    vec4 v = u_trail[0];
    for (int i = 1; i < 8; i++) if (float(i) == slot) v = u_trail[i];
    return j - slot * 2.0 < 0.5 ? v.xy : v.zw;
}
vec3 heat(float g) {
    vec3 c = mix(u_c1, AMBER, smoothstep(AT.x - 0.1, AT.x, g));
    return mix(c, u_c3, smoothstep(AT.y - 0.08, AT.y, g));
}
vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}

void main() {
    vec2 size = u_geo.xy;
    float u_max = u_geo.z, u_step = u_geo.w;
    vec2 p = vec2(v_uv.x - 0.5, 0.5 - v_uv.y) * size;     // px from the centre, +y up
    float R = min(size.x, size.y) * 0.5 - 2.0;
    float d = length(p);
    if (d > R + 1.5) { gl_FragColor = vec4(0.0); return; }
    float k = (R - 5.0) / u_max;                           // px per g (the scale ends inside the bezel)
    vec4 col = vec4(0.0);
    // the bezel and its ticks (longer at 12, 3, 6 and 9 o'clock)
    float bez = clamp(1.8 - abs(d - (R - 1.0)), 0.0, 1.0);
    float ang = atan(p.y, p.x);
    float t30 = abs(fract(ang / (TAU / 12.0) + 0.5) - 0.5) * (TAU / 12.0) * d;   // px from the nearest tick line
    float t90 = abs(fract(ang / (TAU / 4.0) + 0.5) - 0.5) * (TAU / 4.0) * d;
    float tick = d > R - 9.0 ? clamp(1.3 - t30, 0.0, 1.0) * 0.8 : 0.0;
    if (d > R - 15.0) tick = max(tick, clamp(1.6 - t90, 0.0, 1.0));
    col = vec4(u_line.rgb, u_line.a * max(bez, tick));
    // rings every u_step g; the 0.5 g ones brighter
    for (int i = 1; i <= 10; i++) {
        float g = float(i) * u_step;
        if (g > u_max - 0.01) break;
        float half_ = abs(fract(g / 0.5 + 0.5) - 0.5) < 0.01 ? 1.0 : 0.0;
        float c = clamp(1.0 - abs(d - g * k), 0.0, 1.0) * (half_ > 0.5 ? 0.7 : 0.38);
        col = max(col, vec4(u_line.rgb, u_line.a * c));
    }
    // the crosshair, with a gap round the centre
    float cx = clamp(1.2 - abs(p.x), 0.0, 1.0), cy = clamp(1.2 - abs(p.y), 0.0, 1.0);
    if (d > 6.0) col = max(col, vec4(u_line.rgb, u_line.a * 0.4 * max(cx, cy)));
    // the grip envelope: radius between the two nearest sectors
    if (u_dot.w > 0.5) {
        float f = fract(ang / TAU + 1.0) * 48.0;
        float k0 = floor(f), k1 = k0 + 1.0;
        if (k1 > 47.5) k1 = 0.0;
        float r0 = envAt(k0), r1 = envAt(k1);          // stored capped at u_max
        if (r0 > 0.04 || r1 > 0.04) {
            // a direction not reached yet is 0 g, so the outline runs in towards the centre there (a radar
            // chart); the distance is divided by the slope so the steep parts keep their width
            float re = mix(r0, r1, f - k0) * k;
            float slope = (r1 - r0) * k * 48.0 / TAU / max(d, 1.0);
            float dist = abs(d - re) / sqrt(1.0 + slope * slope);
            float edge = clamp(1.4 - dist, 0.0, 1.0) * 0.9;
            float fill = clamp(re - d + 0.5, 0.0, 1.0) * 0.10;
            col = over(vec4(u_envC, max(edge, fill)), col);
        }
    }
    // the trail: fading, thinning segments from the dot back
    float tA = 0.0;
    for (int j = 0; j < 15; j++) {
        float fj = float(j);
        if (fj + 1.0 >= u_dot.z) break;
        vec2 a = clamp(trailAt(fj), vec2(-u_max), vec2(u_max)) * vec2(k, -k);
        vec2 b = clamp(trailAt(fj + 1.0), vec2(-u_max), vec2(u_max)) * vec2(k, -k);
        vec2 ab = b - a;
        float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.001), 0.0, 1.0);
        float dd = length(p - a - ab * h);
        float age = (fj + h) / 15.0;
        float wdt = mix(3.2, 0.8, age);
        tA = max(tA, clamp(wdt - dd, 0.0, 1.0) * mix(0.85, 0.08, age));
    }
    vec2 g = u_dot.xy;
    float gm = length(g);
    if (tA > 0.0) col = over(vec4(heat(gm), tA), col);
    // the dot with a soft glow, pinned to the bezel past u_max
    if (gm > u_max) g = g * (u_max / gm);
    vec2 dp = g * vec2(k, -k);
    float dd = length(p - dp);
    vec3 dc = heat(gm);
    float glow = clamp(1.0 - (dd - 7.0) / 13.0, 0.0, 1.0) * 0.4;
    float dt = clamp(8.0 - dd, 0.0, 1.0);
    col = over(vec4(dc, glow), col);
    col = over(vec4(mix(dc, vec3(1.0), clamp(3.5 - dd, 0.0, 1.0) * 0.6), dt), col);
    gl_FragColor = col;
}
`;

const REVARC = `// A segmented rev arc for a cluster-render "effect" layer (GLSL ES 1.00), the Rally theme's: a band from u_r - u_w
// to u_r round u_center (layer px, y down), from u_start sweeping u_sweep (radians, clockwise from 12 o'clock), in
// u_segs segments, the first u_value of it lit: u_low below u_midAt, u_mid up to u_highAt, u_high past it;
// unlit u_track. u_flash 1: everything lit flashes white (at the redline). v_uv (0,0) is the top-left.
// u_wing > 0: driver camera wings: the middle 2 x u_wing radians stay empty and u_segs segments sit on each side,
// mirrored, filling from the two ends in towards the middle.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec2 u_center;
uniform float u_r;
uniform float u_w;
uniform float u_start;
uniform float u_sweep;
uniform float u_segs;
uniform float u_value;
uniform vec3 u_low;
uniform vec3 u_mid;
uniform vec3 u_high;
uniform float u_midAt;
uniform float u_highAt;
uniform vec4 u_track;
uniform float u_flash;
uniform float u_wing;

const float PI = 3.14159265359;

void main() {
    vec2 d = v_uv * u_size - u_center;
    float rr = length(d);
    float inner = u_r - u_w;
    float edge = clamp(rr - inner + 0.5, 0.0, 1.0) * clamp(u_r - rr + 0.5, 0.0, 1.0);
    if (edge <= 0.0) { gl_FragColor = vec4(0.0); return; }
    float a = atan(d.x, -d.y);                      // clockwise from 12 o'clock
    float rel = mod(a - u_start + 4.0 * PI, 2.0 * PI);
    if (rel > u_sweep) { gl_FragColor = vec4(0.0); return; }
    float slot = u_sweep / u_segs;
    if (u_wing > 0.0) {
        float mid = u_sweep * 0.5;
        if (abs(rel - mid) < u_wing) { gl_FragColor = vec4(0.0); return; }
        if (rel > mid) rel = u_sweep - rel;         // the right wing, mirrored
        slot = (mid - u_wing) / u_segs;
    }
    float i = floor(rel / slot);
    float gap = 5.0 / rr;                           // a 5 px gap between segments at this radius
    float fx = rel - i * slot;
    float a1 = clamp((fx) * rr + 0.5, 0.0, 1.0) * clamp((slot - gap - fx) * rr + 0.5, 0.0, 1.0);
    float fc = (i + 0.5) / u_segs;
    vec3 c = fc < u_midAt ? u_low : (fc < u_highAt ? u_mid : u_high);
    bool lit = u_value > 0.0 && fc <= u_value + 0.5 / u_segs;
    if (lit && u_flash > 0.5) c = vec3(1.0);
    if (lit) gl_FragColor = vec4(c, edge * a1);
    else gl_FragColor = vec4(u_track.rgb, u_track.a * edge * a1);
}
`;

const TILES = `// The Dyno theme's tiles in one cluster-render "effect" layer (GLSL ES 1.00): the background u_bg and up to 14
// rounded readout tiles, each filled u_fill (u_warn while its readout is over its warning limit), framed u_line,
// with a thin u_accent strip along the top and an optional bar along the bottom: track u_track, lit from the left
// to the tile's value, coloured by where along the bar it is (u_c1 below u_at.x, u_c2 to u_at.y, u_c3 past it) or
// all u_c1 for a plain bar. Array uniforms (sent with type vec4):
//   u_tile[i]   x, y, w, h in layer px
//   u_tileV[i]  bar value 0..1 (< 0: no bar), warning (0 / 1), zoned bar (0 / 1), unused
//   u_n         tiles in use. u_geo: corner radius, border px, accent strip px, bar height px.
// Colours rgba (fills) or rgb, straight alpha. The loop bound is constant and the arrays are indexed by the loop
// counter only, as GLSL ES 1.00 requires. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_bg;
uniform float u_n;
uniform vec4 u_tile[14];
uniform vec4 u_tileV[14];
uniform vec4 u_geo;
uniform vec4 u_fill;
uniform vec4 u_warn;
uniform vec4 u_line;
uniform vec4 u_track;
uniform vec3 u_accent;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec2 u_at;

float sdBox(vec2 p, vec4 r, float rad) {
    vec2 hs = r.zw * 0.5;
    vec2 q = abs(p - (r.xy + hs)) - (hs - vec2(rad));
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}

void main() {
    vec2 p = v_uv * u_size;
    vec4 c = u_bg;
    for (int i = 0; i < 14; i++) {
        if (float(i) >= u_n) break;
        vec4 b = u_tile[i];
        if (p.x < b.x - 1.0 || p.x > b.x + b.z + 1.0 || p.y < b.y - 1.0 || p.y > b.y + b.w + 1.0) continue;
        vec4 v = u_tileV[i];
        float d = sdBox(p, b, u_geo.x);
        float outer = clamp(0.5 - d, 0.0, 1.0);
        if (outer <= 0.0) continue;
        vec4 col = v.y > 0.5 ? u_warn : u_fill;
        // the accent strip along the top, inside the frame
        if (p.y < b.y + u_geo.z + u_geo.y) col = vec4(v.y > 0.5 ? vec3(1.0) : u_accent, 1.0);
        // the bar: inset 16 px a side, its bottom 12 px over the tile's
        if (v.x >= 0.0) {
            float bx0 = b.x + 16.0, bw = b.z - 32.0, by1 = b.y + b.w - 12.0, by0 = by1 - u_geo.w;
            if (p.x >= bx0 && p.x <= bx0 + bw && p.y >= by0 && p.y <= by1) {
                float f = (p.x - bx0) / bw;
                vec3 lit = v.z > 0.5 ? (f < u_at.x ? u_c1 : (f < u_at.y ? u_c2 : u_c3)) : u_c1;
                if (v.y > 0.5) lit = vec3(1.0);
                col = f <= v.x ? vec4(lit, 1.0) : over(u_track, col);
            }
        }
        float edge = clamp(d + u_geo.y + 0.5, 0.0, 1.0);
        col = mix(col, v.y > 0.5 ? vec4(1.0, 1.0, 1.0, 0.85) : u_line, edge);
        c = over(vec4(col.rgb, col.a * outer), c);
    }
    gl_FragColor = c;
}
`;

const RIBBON = `// The Ribbon theme's rev line (GLSL ES 1.00): one smooth curve under the hood line that fills with the revs, glowing.
// In panel px (y down; u_org is the layer's top-left on the panel): y(x) = a u^2 + b u + c + dip (1 - u^2), u = (x - cx) / half,
// u_curve (a, b, c, dip), u_span (x0, x1, cx, half). dip > 0 (the driver camera setting) lowers the middle under the camera
// and keeps the ends. Lit from x0 up to u_value of the span, coloured by the five-stop gradient u_c0..u_c4 (u_at: where
// stops 1..4 sit, 0..1), with a soft glow; unlit u_track. Under it u_n + 1 dots at every thousand rpm (the last two in
// u_red). u_bulbs 1: a string of Christmas bulbs on a wire (u_wire) instead, every 40 px, cycling u_c0..u_c3, the ones
// past u_at.z in u_red, lit up to u_value. u_flash 1: everything lit in u_red (at the redline).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec2 u_org;
uniform vec4 u_curve;
uniform vec4 u_span;
uniform float u_value;
uniform float u_flash;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;
uniform vec4 u_at;
uniform vec4 u_track;
uniform vec3 u_dot;
uniform vec3 u_red;
uniform vec3 u_wire;
uniform float u_n;
uniform float u_bulbs;

float cy(float x) {
    float u = (x - u_span.z) / u_span.w;
    return u_curve.x * u * u + u_curve.y * u + u_curve.z + u_curve.w * (1.0 - u * u);
}
// distance from p to the curve between x0 and x1 (round ends)
float dist(vec2 p, float x0, float x1) {
    float x = clamp(p.x, x0, x1);
    if (x != p.x) return length(p - vec2(x, cy(x)));
    float u = (x - u_span.z) / u_span.w;
    float s = (2.0 * (u_curve.x - u_curve.w) * u + u_curve.y) / u_span.w;
    return abs(p.y - cy(x)) / sqrt(1.0 + s * s);
}
vec3 grad(float t) {
    if (t < u_at.x) return mix(u_c0, u_c1, t / u_at.x);
    if (t < u_at.y) return mix(u_c1, u_c2, (t - u_at.x) / (u_at.y - u_at.x));
    if (t < u_at.z) return mix(u_c2, u_c3, (t - u_at.y) / (u_at.z - u_at.y));
    return mix(u_c3, u_c4, clamp((t - u_at.z) / (u_at.w - u_at.z), 0.0, 1.0));
}
vec4 over(vec4 dst, vec3 c, float a) { return vec4(mix(dst.rgb, c, a), a + dst.a * (1.0 - a)); }

void main() {
    vec2 p = v_uv * u_size + u_org;
    float x0 = u_span.x, x1 = u_span.y, len = x1 - x0;
    float xe = x0 + u_value * len;
    vec4 o = vec4(0.0);
    // thousand dots under the line
    float k = floor((p.x - x0) / len * u_n + 0.5);
    if (k >= 0.0 && k <= u_n) {
        float xk = x0 + k / u_n * len;
        float dd = length(p - vec2(xk, cy(xk) + 28.0));
        o = over(o, k >= u_n - 1.0 ? u_red : u_dot, clamp(3.5 - dd, 0.0, 1.0));
    }
    if (u_bulbs > 0.5) {
        o = over(o, u_wire, clamp(2.5 - dist(p, x0, x1), 0.0, 1.0));
        float j = floor((p.x - x0) / 40.0 + 0.5), bx = x0 + j * 40.0;
        if (j >= 0.0 && bx <= x1) {
            float f = (bx - x0) / len, by = cy(bx);
            bool on = u_value > 0.0 && f <= u_value;
            vec3 c = j - 4.0 * floor(j / 4.0) < 0.5 ? u_c0 : (j - 4.0 * floor(j / 4.0) < 1.5 ? u_c1 : (j - 4.0 * floor(j / 4.0) < 2.5 ? u_c2 : u_c3));
            if (f > u_at.z || u_flash > 0.5) c = u_red;
            vec2 q = p - vec2(bx, by + 12.0);
            if (on) o = over(o, c, 0.5 * exp(-dot(q, q) / 98.0));
            if (abs(q.x) < 4.0 && p.y >= by && p.y <= by + 5.0) o = over(o, vec3(0.29, 0.35, 0.31), 1.0);
            float e = length(q / vec2(6.0, 9.0));
            o = over(o, on ? c : u_track.rgb, clamp((1.0 - e) * 6.0, 0.0, 1.0));
        }
        gl_FragColor = o;
        return;
    }
    // the track, then the glow and the lit core up to xe
    o = over(o, u_track.rgb, u_track.a * clamp(7.5 - dist(p, x0, x1), 0.0, 1.0));
    if (u_value > 0.0) {
        float dl = dist(p, x0, xe);
        vec3 c = u_flash > 0.5 ? u_red : grad(clamp((p.x - x0) / len, 0.0, u_value));
        o = over(o, c, 0.55 * exp(-dl * dl / 242.0));
        o = over(o, c, clamp(5.5 - dl, 0.0, 1.0));
    }
    gl_FragColor = o;
}
`;

const DECO = `// The Ribbon theme's backdrop (GLSL ES 1.00), one whole-panel layer: u_bg everywhere (it covers BMW's gauges), the
// gear's rounded frame u_pill (x, y, w, h; 2 px in u_pc), and a holiday's art by u_mode, all static, no loops:
//   1 snow (white flakes), 2 unused (was Halloween), 3 Fourth of July (three
//   fireworks: u_a, u_b, u_c), 4 New Year (bubbles in u_a, confetti u_a / u_b / u_c), 5 Thanksgiving (leaves u_a,
//   u_b, u_c). Flakes, bubbles, confetti and leaves sit in a grid of cells (one each at most, placed by a hash); one
//   whose centre is within its size of the u_k0..u_k3 rects (x0, y0, x1, y1: the readouts and BMW's gear box) or of
//   BMW's bottom strip (y 660) is left out whole. Leaves also stay below the rev line (y 215).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_mode;
uniform vec4 u_bg;
uniform vec3 u_a;
uniform vec3 u_b;
uniform vec3 u_c;
uniform vec4 u_pill;
uniform vec3 u_pc;
uniform vec4 u_k0;
uniform vec4 u_k1;
uniform vec4 u_k2;
uniform vec4 u_k3;

float h1(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
bool inR(vec2 p, vec4 r, float m) { return p.x > r.x - m && p.x < r.z + m && p.y > r.y - m && p.y < r.w + m; }
bool keep(vec2 c, float m) { return inR(c, u_k0, m) || inR(c, u_k1, m) || inR(c, u_k2, m) || inR(c, u_k3, m) || c.y > 660.0 - m; }
// one firework burst at c, radius r: 28 rays from 0.25 r out to 0.8..1.05 r, a dot at each tip, a faint glow
float burst(vec2 p, vec2 c, float r) {
    vec2 d = p - c;
    float rr = length(d), st = 6.2831853 / 28.0;
    float i = floor(atan(d.y, d.x) / st + 0.5);
    float tip = r * (0.8 + 0.25 * h1(vec2(i, r)));
    float a = 0.0;
    if (rr > 0.25 * r && rr < tip) a = 0.45 * clamp(1.6 - abs(atan(d.y, d.x) - i * st) * rr, 0.0, 1.0);
    vec2 t = c + tip * vec2(cos(i * st), sin(i * st)) + vec2(0.0, 4.0);
    a = max(a, 0.6 * clamp(2.9 - length(p - t), 0.0, 1.0));
    return max(a, 0.08 * exp(-rr * rr / (0.18 * r * r)));
}

void main() {
    vec2 p = v_uv * u_size;
    vec3 col = u_bg.rgb;
    if (u_mode > 0.5 && u_mode < 1.5) {                              // snow
        vec2 cell = floor(p / 48.0), f = p - cell * 48.0;
        float h = h1(cell), r = 1.0 + 2.2 * h1(cell + 7.0);
        vec2 c = 6.0 + 36.0 * vec2(h1(cell + 3.0), h1(cell + 5.0));
        if (h < 0.45 && !keep(cell * 48.0 + c, r)) col = mix(col, vec3(1.0), (0.25 + 0.5 * h1(cell + 9.0)) * clamp(r + 0.5 - length(f - c), 0.0, 1.0));
    } else if (u_mode > 2.5 && u_mode < 3.5) {                       // Fourth of July
        col = mix(col, u_a, burst(p, vec2(250.0, 470.0), 110.0));
        col = mix(col, u_b, burst(p, vec2(1760.0, 500.0), 100.0));
        col = mix(col, u_c, burst(p, vec2(1500.0, 560.0), 60.0));
    } else if (u_mode > 3.5 && u_mode < 4.5) {                       // New Year: bubbles and confetti
        vec2 cell = floor(p / 64.0), f = p - cell * 64.0;
        float r = 2.0 + 6.0 * h1(cell + 2.0);
        vec2 c = 10.0 + 44.0 * vec2(h1(cell + 3.0), h1(cell + 4.0));
        if (h1(cell) < 0.45 && !keep(cell * 64.0 + c, r + 2.0)) col = mix(col, u_a, (0.2 + 0.35 * h1(cell + 6.0)) * clamp(1.2 - abs(length(f - c) - r), 0.0, 1.0));
        vec2 cl = floor((p + 31.0) / 70.0), cc = cl * 70.0 - 31.0 + 10.0 + 50.0 * vec2(h1(cl + 8.0), h1(cl + 1.0)), g = p - cc;
        float an = 3.14159 * h1(cl + 5.0), ca = cos(an), sa = sin(an);
        vec2 q = vec2(ca * g.x + sa * g.y, -sa * g.x + ca * g.y);
        float pick = h1(cl + 11.0);
        if (h1(cl + 12.0) < 0.5 && !keep(cc, 6.0) && abs(q.x) < 2.0 && abs(q.y) < 5.0)
            col = mix(col, pick < 0.34 ? u_a : (pick < 0.67 ? u_b : u_c), 0.35 + 0.3 * h1(cl + 13.0));
    } else if (u_mode > 4.5 && u_mode < 5.5) {                       // Thanksgiving: maple leaves (five pointed lobes)
        vec2 lc = floor(p / 120.0) * 120.0 + 60.0 + 30.0 * vec2(h1(floor(p / 120.0) + 1.0) - 0.5, h1(floor(p / 120.0) + 2.0) - 0.5);
        vec2 cell = floor(p / 120.0), f = p - lc;
        float sz = 18.0 + 16.0 * h1(cell + 3.0), th = atan(f.y, f.x) + 6.2831853 * h1(cell + 4.0);
        float edge = sz * (0.55 + 0.45 * pow(abs(cos(2.5 * th)), 1.6)) * (1.0 - 0.18 * pow(abs(sin(7.5 * th)), 8.0));
        float pick = h1(cell + 5.0);
        if (h1(cell) < 0.5 && lc.y > 215.0 && !keep(lc, sz)) col = mix(col, pick < 0.34 ? u_a : (pick < 0.67 ? u_b : u_c), 0.5 * clamp(edge - length(f), 0.0, 1.0));
    }
    // the gear's frame
    vec2 hs = u_pill.zw * 0.5, q = abs(p - u_pill.xy - hs) - (hs - hs.y);
    float dp = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - hs.y;
    if (u_pill.z > 0.0) col = mix(col, u_pc, clamp(1.5 - abs(dp + 1.0), 0.0, 1.0));
    gl_FragColor = vec4(col, u_bg.a);
}
`;

const MVIEW = `// The M view theme in one cluster-render "effect" layer (GLSL ES 1.00), after the Live Cockpit's M view: black
// everywhere (opaque), the speed scale on the left and the rev scale on the right (its mirror): a white outer line with
// rounded corners (u_path, the left one, from its bottom end to its top end), marks inside it, the band inside the line
// lit from 0 up to the value with red dots by the needle, a red needle across the line, red / yellow marks outside the
// rev line from the redline; a fuel dial in the lower left corner and an oil temperature dial in the lower right one (its
// mirror); a line under the speed and under the gear, and the bottom lines towards the middle. The middle is cut
// see-through for the Waze map while u_hole is set ("mapLive": only u_hole changes, no rebuild). v_uv (0,0) is the
// top-left. Ported from Asksket's f90 branch of this repo (MIT, issue #15).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec2 u_path[32];   // the left scale's line, layer px
uniform float u_cum[32];   // arc length at each point
uniform float u_n;         // points used
uniform vec4 u_scale;      // arc length at 0 and at the top mark, -, the line's whole length
uniform vec4 u_ticks;      // speed: numbered marks, steps per number; rpm: the same
uniform float u_speed;     // 0..1
uniform float u_rpm;       // 0..1
uniform float u_redFrom;   // 0..1 of the rev scale
uniform float u_orange;    // 0..1, orange marks from here to the redline
uniform vec4 u_dial;       // fuel dial: centre x, y, radius (the oil dial is its mirror)
uniform vec2 u_dialAng;    // its angle (degrees, 0 = right, 90 = down) at full and at empty
uniform float u_fuel;      // 0..1
uniform float u_oil;       // 0..1 (50..150 C)
uniform vec4 u_line;       // the line under the speed: from x, to x, y; the bottom line runs on to x
uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform float u_holeR;
uniform vec4 u_panel;      // the dark panel's inner edge: its top point x, y and its point at the middle x, y
uniform vec4 u_panelB;     // its bottom point x, y; z: how far inside the line the panel starts (0 = no panel)
uniform float u_oval;      // > 0: the map window is an oval inside u_hole, feathered over this many px

const vec3 WHITE = vec3(0.92, 0.93, 0.95);
const vec3 GREY = vec3(0.55, 0.57, 0.6);
const vec3 PANEL = vec3(0.105, 0.11, 0.12);
const vec3 RED = vec3(0.95, 0.1, 0.12);
const vec3 ORANGE = vec3(1.0, 0.6, 0.1);
const vec3 BLUE = vec3(0.25, 0.55, 1.0);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }

void main() {
    vec2 p = v_uv * u_size;
    bool right = p.x > u_size.x * 0.5;
    vec2 q = right ? vec2(u_size.x - p.x, p.y) : p;
    vec3 c = vec3(0.0);

    // the nearest point of the line: its arc length s and the signed distance sd (+ inside the scale)
    float best = 1e6, s = 0.0, sd = 0.0;
    for (int i = 0; i < 31; i++) {
        if (float(i) >= u_n - 1.0) break;
        vec2 a = u_path[i], b = u_path[i + 1], ba = b - a;
        float L = max(length(ba), 0.001);
        float h = clamp(dot(q - a, ba) / (L * L), 0.0, 1.0);
        vec2 d = q - (a + ba * h);
        float dist = length(d);
        if (dist < best) { best = dist; s = u_cum[i] + h * L; sd = (ba.x * d.y - ba.y * d.x) / L; }
    }
    float total = u_scale.w, s0 = u_scale.x, s1 = u_scale.y;
    float v = right ? u_rpm : u_speed;
    float sv = mix(s0, s1, v);
    float f = (s - s0) / (s1 - s0);

    // the dark panel inside the scale: from a little inside the line to the chevron edge facing the middle
    if (u_panelB.z > 0.0 && sd > 0.0) {
        vec2 t = u_panel.xy, m = u_panel.zw, b = u_panelB.xy;
        float ex, slope;
        if (q.y < m.y) { float h = (q.y - t.y) / (m.y - t.y); ex = mix(t.x, m.x, h); slope = (m.x - t.x) / (m.y - t.y); }
        else { float h = (q.y - m.y) / (b.y - m.y); ex = mix(m.x, b.x, h); slope = (b.x - m.x) / (b.y - m.y); }
        float inner = (ex - q.x) / sqrt(1.0 + slope * slope);
        float pm = clamp(inner + 0.5, 0.0, 1.0) * smoothstep(u_panelB.z, u_panelB.z + 3.0, sd) * step(t.y, q.y);
        // a touch lighter towards the line, like BMW's
        c = put(c, PANEL * (1.0 + 0.35 * exp(-(sd - u_panelB.z) / 90.0)), pm);
    }

    if (best < 140.0) {
        // from 0 up to the value the band inside the line is lit: grey, brightest by the line and towards the needle
        if (s >= s0 - 6.0 && s <= sv && sd > 0.0 && sd < 100.0) {
            float toward = 0.18 + 0.82 * exp(-(sv - s) / 320.0);
            float inward = pow(1.0 - sd / 100.0, 1.6);
            float lit = toward * inward * smoothstep(s0 - 6.0, s0 + 10.0, s);
            c = put(c, vec3(0.86, 0.87, 0.9), lit * 0.8);
            // red dots right behind the needle
            vec2 cell = mod(p, 6.0) - 3.0;
            float spot = cov(length(cell) - 1.4);
            float near = exp(-(sv - s) / 55.0) * (1.0 - smoothstep(40.0, 95.0, sd));
            c = put(c, RED, spot * near * 0.9);
        }
        // BMW's red glow by the needle, at any value (also at 0, parked): red dots fading along and inwards
        if (u_panelB.z > 0.0 && sd > 0.0 && sd < 120.0 && s > s0 - 90.0) {
            vec2 cell = mod(p, 6.0) - 3.0;
            float spot = cov(length(cell) - 1.5);
            float glow = exp(-abs(s - sv) / 60.0) * (1.0 - smoothstep(20.0, 120.0, sd)) * smoothstep(s0 - 90.0, s0 - 30.0, s);
            c = put(c, RED, spot * glow * 0.85);
            c = put(c, RED * 0.35, glow * 0.35);
        }
        // the line: white, fading out at both ends, with a faint second line inside it
        float ends = smoothstep(0.0, 40.0, s) * smoothstep(0.0, 30.0, total - s);
        c = put(c, WHITE, cov(abs(sd) - 1.6) * ends);
        c = put(c, GREY, cov(abs(sd - 7.0) - 0.8) * ends * 0.5);
        // the marks inside it: a long one at each number and a short one between two
        vec2 tk = right ? u_ticks.zw : u_ticks.xy;
        float stp = (s1 - s0) / (tk.x * tk.y);
        float t = (s - s0) / stp, k = floor(t + 0.5);
        float along = abs(t - k) * stp;
        bool major = mod(k, tk.y) < 0.5;
        float len = major ? 26.0 : 14.0;
        if (k >= 0.0 && k <= tk.x * tk.y && sd > 0.0) {
            float a = cov(along - (major ? 1.7 : 1.1)) * cov(sd - len) * smoothstep(2.0, 4.0, sd);
            c = put(c, major ? WHITE : GREY, a);
        }
        // the rev scale: red then orange dashes outside the line, from the redline on
        if (right && f >= u_orange && f <= 1.0 && sd < -5.0 && sd > -15.0) {
            float gap = cov(abs(mod(s - s0, 46.0) - 23.0) - 19.0);
            c = put(c, f >= u_redFrom ? RED : vec3(1.0, 0.82, 0.1), cov(abs(sd + 10.0) - 3.5) * gap);
        }
        // the needle: a red bar across the line, stopping short of the numbers (centred 56 px in)
        float nb = cov(abs(s - sv) - 3.0) * smoothstep(-14.0, -8.0, sd) * (1.0 - smoothstep(30.0, 36.0, sd));
        c = put(c, RED, nb);
    }

    // the corner dial: fuel (left) or oil temperature (right), its value as a red mark
    vec2 dp = q - u_dial.xy;
    float r = length(dp);
    float ang = degrees(atan(dp.y, dp.x));
    float a0 = u_dialAng.x, a1 = u_dialAng.y;
    float df = (ang - a1) / (a0 - a1);          // 0 empty / cold .. 1 full / hot
    float arcLen = radians(abs(a0 - a1)) * u_dial.z;
    if (df > -0.03 && df < 1.03 && abs(r - u_dial.z) < 40.0) {
        float inArc = smoothstep(-0.02, 0.0, df) * (1.0 - smoothstep(1.0, 1.02, df));
        vec3 rim = WHITE;
        if (!right && df < 0.12) rim = RED;
        if (right && df < 0.15) rim = BLUE;
        if (right && df > 0.85) rim = RED;
        c = put(c, rim, cov(abs(r - u_dial.z) - 1.5) * inArc);
        float dv = right ? u_oil : u_fuel;
        float mk = cov(abs(df - dv) * arcLen - 3.0) * cov(abs(r - u_dial.z + 12.0) - 12.0);
        c = put(c, RED, mk);
        for (int j = 0; j < 3; j++) {
            float tf = float(j) * 0.5;
            c = put(c, WHITE, cov(abs(df - tf) * arcLen - 1.2) * cov(abs(r - u_dial.z + 8.0) - 8.0) * 0.9);
        }
    }

    // the line under the speed (left) and under the gear (right), fading in from the outer end
    if (q.x >= u_line.x && q.x <= u_line.y) {
        float x0 = u_line.x + 56.0;
        if (q.x < x0 - 8.0) {
            // the double dash at the outer end
            c = put(c, WHITE, cov(abs(abs(q.y - u_line.z) - 4.0) - 1.6));
        } else if (q.x >= x0) {
            float fade = smoothstep(x0, x0 + 60.0, q.x) * (1.0 - smoothstep(u_line.y - 4.0, u_line.y, q.x));
            c = put(c, WHITE, cov(abs(q.y - u_line.z) - 1.2) * (0.35 + 0.65 * fade));
        }
    }
    // the bottom line, on from the scale's bottom end towards the middle
    vec2 b0 = u_path[0];
    if (q.x >= b0.x && q.x <= u_line.w) {
        float fade = 1.0 - smoothstep(u_line.w - 140.0, u_line.w, q.x);
        c = put(c, GREY, cov(abs(q.y - b0.y) - 1.0) * fade);
    }

    float alpha = 1.0;
    if (u_hole.z > 0.0 && u_oval > 0.0) {
        // an oval window, its edge feathered into the black like BMW's map
        vec2 hs = u_hole.zw * 0.5;
        vec2 e = (p - (u_hole.xy + hs)) / hs;
        float ed = (length(e) - 1.0) * min(hs.x, hs.y);     // about px outside the oval
        alpha = smoothstep(-u_oval, 0.0, ed);
    } else if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5;
        vec2 hq = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));
        float hd = length(max(hq, 0.0)) + min(max(hq.x, hq.y), 0.0) - u_holeR;
        alpha = clamp(hd + 0.5, 0.0, 1.0);
        // a thin grey frame round the window
        c = put(c, GREY, cov(abs(hd - 2.0) - 1.0) * 0.8);
        alpha = max(alpha, cov(abs(hd - 2.0) - 1.0) * 0.8);
    }
    gl_FragColor = vec4(c, alpha);
}
`;

const VDASH = `// The Vector theme in one cluster-render "effect" layer (GLSL ES 1.00): black, angled bracket lines (u_seg), a round
// segmented rev counter (u_tach), four ring gauges (u_ring), three bars in the middle while no map shows (u_bar), and the
// music panel on the right (u_panel: its backdrop; u_vinyl: a record that turns red while something plays; u_prog: the
// track's progress). The middle is cut see-through, an octagon (u_hole, u_holeC), while the Waze map shows ("mapLive").
// v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_seg[20];    // the bracket lines: from x, y, to x, y
uniform float u_segW[20];  // each one's width (whole px) + brightness (the fraction: 0 grey .. 0.99 white)
uniform float u_nseg;
uniform vec4 u_tach;       // the rev counter: centre x, y, inner and outer radius of its segments
uniform vec4 u_tachA;      // its start angle (deg, clockwise from 3 o'clock), sweep (deg), segments, revs 0..1
uniform float u_redFrom;   // 0..1 of the rev counter
uniform vec2 u_zone;       // fixed zones (Supercar): yellow from, red from, 0..1 of the rev counter (y 0 = red from u_redFrom)
uniform vec4 u_face;       // Supercar: x backdrop (0 black, 1 graphite, 2 carbon), y drop shadow px round the dial, z dial face on
uniform vec4 u_ring[4];    // the ring gauges: centre x, y, radius, value 0..1 (radius 0 = none)
uniform vec3 u_ringC[4];   // their colours
uniform vec4 u_bar[3];     // the middle bars: left x, y, width (0 = none), value 0..1
uniform vec4 u_panel;      // the music panel's backdrop x, y, w, h (w 0 = none)
uniform vec4 u_vinyl;      // the record: centre x, y, radius; w: 1 while something plays
uniform vec4 u_prog;       // the progress line: left x, y, width, value 0..1
uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform float u_holeC;     // its corners cut this far

const vec3 WHITE = vec3(0.93, 0.94, 0.96);
const vec3 GREY = vec3(0.5, 0.53, 0.58);
const vec3 TRACK = vec3(0.15, 0.16, 0.19);
const vec3 RED = vec3(0.95, 0.12, 0.14);
const vec3 AMBER = vec3(1.0, 0.7, 0.05);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float segd(vec2 p, vec2 a, vec2 b) {
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.001), 0.0, 1.0);
    return length(p - a - ba * h);
}
// signed distance (about px) to a box with its corners cut at 45 degrees
float octd(vec2 p, vec4 r, float ch) {
    vec2 hs = r.zw * 0.5;
    vec2 q = abs(p - (r.xy + hs));
    return max(max(q.x - hs.x, q.y - hs.y), (q.x + q.y - (hs.x + hs.y - ch)) * 0.70710678);
}

void main() {
    vec2 p = v_uv * u_size;
    vec3 c = vec3(0.0);
    // Supercar's backdrop: graphite (a soft top-down gradient with a glow behind the dial) or carbon weave, then a drop
    // shadow round the dial and its dark face, so the dial stands off the backdrop
    if (u_face.x > 0.5) {
        float gy = v_uv.y;
        c = mix(vec3(0.13, 0.14, 0.16), vec3(0.0), smoothstep(0.0, 1.0, gy));
        float glow = 1.0 - smoothstep(0.0, u_tach.w * 1.9, length(p - u_tach.xy));
        c += vec3(0.05, 0.055, 0.065) * glow;
        if (u_face.x > 1.5) {
            vec2 q = p / 7.0;
            vec2 cell = floor(q), fq = fract(q);
            float dir = mod(cell.x + cell.y, 2.0);
            float w = dir > 0.5 ? fq.x : fq.y;
            float shade = 0.75 + 0.5 * (0.5 - abs(w - 0.5)) + 0.1 * sin((dir > 0.5 ? fq.y : fq.x) * 3.14159);
            c *= mix(1.0, shade, 0.55);
        }
        c *= 1.0 - 0.35 * smoothstep(0.55, 1.1, abs(v_uv.x - 0.5) * 2.0);
    }
    if (u_face.y > 0.0) {
        float rs = length(p - u_tach.xy - vec2(0.0, u_face.y * 0.3));
        float sh = 1.0 - smoothstep(u_tach.w + 4.0, u_tach.w + u_face.y, rs);
        c *= 1.0 - 0.9 * sh;
    }
    if (u_face.z > 0.5) {
        float rf = length(p - u_tach.xy);
        vec3 face = mix(vec3(0.0), vec3(0.03, 0.032, 0.036), smoothstep(0.0, u_tach.w, rf));
        c = put(c, face, cov(rf - u_tach.w - 10.0));
        c = put(c, vec3(0.42, 0.44, 0.48), cov(abs(rf - u_tach.w - 10.0) - 1.2));
    }
    bool playing = u_vinyl.w > 0.5;

    // the music panel: a dark plate with cut corners and a thin edge
    if (u_panel.z > 0.0) {
        float d = octd(p, u_panel, 26.0);
        c = put(c, vec3(0.05, 0.053, 0.06), cov(d));
        c = put(c, vec3(0.2, 0.21, 0.24), cov(abs(d) - 0.8));
    }
    // the record: grooves, a sheen, the label red while something plays
    if (u_vinyl.z > 0.0) {
        vec2 d = p - u_vinyl.xy;
        float r = length(d), R = u_vinyl.z;
        if (r < R + 2.0) {
            vec3 vc = vec3(0.025);
            float groove = 0.5 + 0.5 * sin(r * 0.9);
            vc = mix(vc, vec3(0.1, 0.105, 0.12), groove * smoothstep(R * 0.38, R * 0.42, r) * 0.8);
            float sheen = pow(abs(cos(atan(d.y, d.x) - 0.8)), 12.0) * 0.16 * smoothstep(R * 0.4, R * 0.5, r);
            vc += vec3(sheen);
            vc = mix(vc, playing ? RED * 0.85 : GREY * 0.45, cov(r - R * 0.36));
            vc = mix(vc, vec3(0.0), cov(r - 5.0));
            c = put(c, vc, cov(r - R));
            c = put(c, GREY * 0.7, cov(abs(r - R) - 0.8));
        }
    }
    // the progress line, with a dot at the position
    if (playing && u_prog.z > 0.0) {
        float t = (p.x - u_prog.x) / u_prog.z;
        float on = step(0.0, t) * step(t, 1.0);
        float line = cov(abs(p.y - u_prog.y) - 2.0) * on;
        c = put(c, TRACK, line);
        c = put(c, WHITE, line * step(t, u_prog.w));
        c = put(c, WHITE, cov(length(p - vec2(u_prog.x + u_prog.z * u_prog.w, u_prog.y)) - 6.0));
    }

    // the rev counter: segments round the dial, lit up to the revs, red from the redline
    {
        vec2 d = p - u_tach.xy;
        float r = length(d);
        if (r < u_tach.w + 30.0 && r > u_tach.z - 24.0) {
            float rel = mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0);
            float f = rel / u_tachA.y;
            if (f <= 1.0) {
                float n = u_tachA.z, k = floor(f * n), within = fract(f * n);
                float edge = min(within, 1.0 - within) * radians(u_tachA.y) / n * r;     // px to the segment's side
                float m = cov(-min(r - u_tach.z, u_tach.w - r)) * clamp(edge - 1.5 + 0.5, 0.0, 1.0);
                float mid = (k + 0.5) / n;
                float redF = u_zone.y > 0.0 ? u_zone.y : u_redFrom;
                bool red = mid >= redF;
                bool amber = u_zone.y > 0.0 && !red && mid >= u_zone.x;
                vec3 off = red ? vec3(0.3, 0.05, 0.06) : amber ? vec3(0.3, 0.21, 0.02) : TRACK;
                vec3 lit = red ? RED : amber ? AMBER : mix(GREY, WHITE, mid);
                c = put(c, mid <= u_tachA.w ? lit : off, m);
                // a thin ring inside, and a mark outside at every 1000
                c = put(c, GREY * 0.8, cov(abs(r - (u_tach.z - 14.0)) - 0.7));
                float per = u_tachA.y / 8.0;
                float tk = abs(radians(mod(rel + per * 0.5, per) - per * 0.5)) * r;
                c = put(c, f >= (u_zone.y > 0.0 ? u_zone.y : u_redFrom) - 0.01 ? RED : (u_zone.y > 0.0 && f >= u_zone.x - 0.01) ? AMBER : WHITE, cov(tk - 1.5) * cov(abs(r - (u_tach.w + 9.0)) - 5.0));
            }
        }
    }

    // the ring gauges: a 300 degree track open at the bottom, filled to the value in the ring's colour
    for (int i = 0; i < 4; i++) {
        vec4 g = u_ring[i];
        if (g.z <= 0.0) continue;
        vec2 d = p - g.xy;
        float r = length(d);
        if (r > g.z + 8.0) continue;
        float f = mod(degrees(atan(d.y, d.x)) - 120.0 + 720.0, 360.0) / 300.0;
        float on = step(f, 1.0);
        float ring = cov(abs(r - g.z) - 4.0) * on;
        c = put(c, TRACK, ring);
        c = put(c, u_ringC[i], ring * step(f, g.w));
        c = put(c, GREY * 0.55, cov(abs(r - g.z + 11.0) - 0.6) * on);
    }

    // the middle bars, with a mark every 10 %
    for (int i = 0; i < 3; i++) {
        vec4 b = u_bar[i];
        if (b.z <= 0.0) continue;
        float t = (p.x - b.x) / b.z;
        float on = step(0.0, t) * step(t, 1.0);
        float bar = cov(abs(p.y - b.y) - 4.0) * on;
        c = put(c, TRACK, bar);
        c = put(c, mix(GREY, WHITE, t), bar * step(t, b.w));
        float mk = abs(fract(t * 10.0 + 0.5) - 0.5) * b.z / 10.0;
        c = put(c, GREY * 0.7, cov(mk - 0.6) * on * cov(abs(p.y - b.y - 13.0) - 3.0));
    }

    // the bracket lines
    for (int i = 0; i < 20; i++) {
        if (float(i) >= u_nseg) break;
        vec4 s = u_seg[i];
        float w = floor(u_segW[i]), br = fract(u_segW[i]);
        c = put(c, mix(GREY, WHITE, br), cov(segd(p, s.xy, s.zw) - w * 0.5));
    }

    float alpha = 1.0;
    if (u_hole.z > 0.0) alpha = clamp(octd(p, u_hole, u_holeC) + 0.5, 0.0, 1.0);
    gl_FragColor = vec4(c, alpha);
}
`;

const CDASH = `// The Apex theme in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_apex.py: a black backdrop with
// a faint carbon weave and red-glow side panels (u_panels), a round needle rev counter (u_tach, u_tachA) whose outer band
// lights white up to the revs over fixed amber-to-red zones (u_zone), a red needle, up to 6 line bars with a marker and a red
// end zone (u_bar, u_barZ), and up to 8 thin rule lines (u_line). v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;       // centre x, y, outer radius, band width (px)
uniform vec4 u_tachA;      // start angle (deg, clockwise from 3 o'clock), sweep (deg), thousands on the scale, revs 0..1
uniform vec2 u_zone;       // amber from, red from (0..1 of the scale)
uniform vec4 u_panels;     // left panel's inner edge x, right panel's inner edge x, glow top y, glow bottom y
uniform vec4 u_bar[8];     // left x, y, width (0 = none), value 0..1
uniform float u_barZ[8];   // each bar's red zone from (0..1; 1 = none)
uniform float u_barH[8];   // each bar's half height (px)
uniform float u_barS[8];   // each bar's style: 0 a line with a marker, 1 a slanted striped gauge with a scale and a needle, 2 the
                           // same solid, 3 / 4 the striped / solid gauge without the scale (the small bottom ones)
uniform vec4 u_line[8];    // rule lines: from x, y, to x, y (all 0 = none)
uniform float u_bgStyle;   // the backdrop: 0 the side panels' red glow on a faint weave, 1 carbon twill lit from the dial out
uniform vec4 u_car;        // the tyre panel's car seen from above: centre x, y, half width, half length (0 = none)
uniform vec4 u_tyre;       // its tyres FL, FR, RL, RR: 0 no reading (grey), 1 fine (green), 2 low (red)
uniform vec4 u_mapHole;    // the Waze map's round window in the dial: centre x, y, radius (0 = none), how dark its foot gets 0..1
uniform vec2 u_mapEdge;    // x: how wide its edge fades into the dial, px inward from the radius (0: a hard edge);
                           // y: the top of Waze's picture (the panel's centred 1088x480: y 120), faded in below it (0: none)
uniform vec4 u_glow;       // a soft glow fading outward from the gear's ring (0.5 of the radius): r, g, b, strength (0 = none)
uniform float u_plain;     // 1: no backdrop (carbon, weave, side glow), plain black (the "Backgrounds" setting off)
uniform vec2 u_shift;      // the shift light: x the count towards the shift point 0..1, y 1 while it flashes on (hud.js _shiftNow)

const vec3 WHITE = vec3(0.95, 0.96, 0.97);
const vec3 TRACK = vec3(0.16, 0.16, 0.18);
const vec3 RED = vec3(0.93, 0.09, 0.1);
const vec3 AMBER = vec3(0.95, 0.78, 0.1);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float rboxd(vec2 p, vec2 c, vec2 h, float rad) {   // signed distance to a rounded box (centre, half size, corner)
    vec2 q = abs(p - c) - h + rad;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
float segd(vec2 p, vec2 a, vec2 b) {
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.001), 0.0, 1.0);
    return length(p - a - ba * h);
}
vec3 zoneCol(float f) {   // amber up to the red line, red past it: two clean bands (Nov 28 2026, was a blend)
    return f < u_zone.y ? vec3(0.96, 0.6, 0.08) : RED;
}

void main() {
    vec2 p = v_uv * u_size;
    vec3 c;
    if (u_bgStyle > 0.5) {
        // carbon: a 2 x 2 twill (7 px strands, the over-strand two cells long, stepping one cell a row), lit brightest
        // round the dial and fading to black at the screen's sides, a little darker towards the bottom
        vec2 q = p / 7.0;
        vec2 cell = floor(q), fq = fract(q);
        bool across = mod(cell.x + cell.y, 4.0) < 2.0;
        float lit = across ? 0.62 + 0.38 * sin(3.14159 * fq.y) : 0.3 + 0.22 * sin(3.14159 * fq.x);
        lit *= smoothstep(0.0, 0.12, across ? fq.y : fq.x) * smoothstep(1.0, 0.88, across ? fq.y : fq.x) * 0.55 + 0.45;
        // lit along the dial's row, fading to black at the top and the bottom, a little at the sides (as Circuit's)
        float vert = 1.0 - smoothstep(40.0, u_size.y * 0.5 + 8.0, abs(p.y - u_tach.y));
        float side = 1.0 - 0.45 * smoothstep(u_size.x * 0.3, u_size.x * 0.5, abs(p.x - u_tach.x));
        c = vec3(0.086, 0.088, 0.094) * lit * pow(vert, 1.3) * side;
    } else {
        // near black with a faint carbon weave
        vec2 q = p / 6.0;
        vec2 cell = floor(q), fq = fract(q);
        float dir = mod(cell.x + cell.y, 2.0);
        float w = dir > 0.5 ? fq.x : fq.y;
        c = vec3(0.045, 0.046, 0.05) * (0.7 + 0.6 * (0.5 - abs(w - 0.5)));
    }
    // the side panels: a muted red glow strongest at the screen's outer edges, fading in towards the dial (to the
    // panel's inner edge), and out just above the bottom strip
    float sideL = 1.0 - smoothstep(0.0, u_panels.x, p.x);
    float sideR = smoothstep(u_panels.y, u_size.x, p.x);
    float glowS = max(sideL, sideR);
    float foot = 1.0 - smoothstep(u_panels.w - 80.0, u_panels.w, p.y);
    c += vec3(0.13, 0.014, 0.02) * glowS * glowS * foot * (1.0 - u_bgStyle);
    c *= 1.0 - u_plain;

    vec2 d = p - u_tach.xy;
    float r = length(d), R = u_tach.z, B = u_tach.w;
    // the dial: drop shadow, a black face, a thin bezel
    // the shift light's red halo round the dial while it flashes
    if (r > R) c += vec3(0.9, 0.06, 0.05) * 0.5 * u_shift.y * exp(-(r - R) / 22.0);
    if (u_mapHole.z <= 0.0)   // no drop shadow while the map shows
    c *= 1.0 - 0.85 * (1.0 - smoothstep(R + 6.0, R + (u_bgStyle > 0.5 ? 60.0 : 50.0), length(d - vec2(0.0, 14.0))));
    // the dial's own work only near it (0.29.3, after jsalicru's fork): its face, bezel, glow, sheen, band, marks and needle
    if (r < R + 26.0) {
    c = put(c, mix(vec3(0.0), vec3(0.035, 0.036, 0.04), smoothstep(R * 0.3, R, r)), cov(r - R - 8.0));
    {   // the thin bezel: all round, or while the map shows only along the band (0 to the top of the scale)
        // a rounded metal ring lit from above (its crown brightest at the top), dark just inside and outside it
        float bz = cov(abs(r - R - 6.0) - 5.0);
        if (u_mapHole.z > 0.0) bz *= step(mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0), u_tachA.y);
        float crown = sin(clamp((r - R - 1.0) / 10.0, 0.0, 1.0) * 3.14159), up = clamp(-d.y / R, 0.0, 1.0);
        c = put(c, vec3(0.92, 0.93, 0.96) * (0.14 + 0.4 * crown + 0.3 * up * crown), bz);
    }
    if (u_glow.w > 0.0 && r > R * 0.5 - 1.0) {
        float gl = 1.0 - smoothstep(R * 0.5, R * 0.86, r);
        c += u_glow.rgb * u_glow.w * gl * gl;
    }
    c = put(c, vec3(0.14, 0.14, 0.16), cov(abs(r - R * 0.5) - 0.8));
    // a faint glass sheen across the face, from the top left (not over the map)
    if (u_mapHole.z <= 0.0) c += vec3(0.07) * exp(-pow((d.x + d.y + 0.55 * R) / (0.25 * R), 2.0)) * step(r, R - u_tach.w);
    if (r > R * 0.55 && r < R + 4.0) {
        float rel = mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0);
        float f = rel / u_tachA.y;
        float on = step(f, 1.0);
        // the band: track, the zone always shown (dim), lit up to the revs
        float band = cov(-min(r - (R - B), R - r)) * on;
        vec3 z = zoneCol(f);
        bool inZone = f >= u_zone.x;
        vec3 off = inZone ? z * 0.35 : TRACK;
        // lit: white at 0 warming to a pale amber at the revs, lighter toward the rim
        float tw = clamp(f / max(u_tachA.w, 0.02), 0.0, 1.0);
        vec3 lit = inZone ? z : mix(vec3(0.82, 0.84, 0.88), vec3(1.0, 0.86, 0.66), tw * tw);
        vec3 bc = (f <= u_tachA.w ? lit : off) * (0.82 + 0.25 * clamp((r - R + B) / B, 0.0, 1.0));
        // the shift light: the band reddens over the count-in, then the whole band flashes bright red
        bc = mix(bc, vec3(0.75, 0.08, 0.07), u_shift.x * 0.45 * step(u_shift.y, 0.5));
        bc = mix(bc, vec3(1.0, 0.13, 0.1), u_shift.y);
        c = put(c, bc, band);
        // the zone's inner lip, the band's soft shadow on the face, the glow round the lit band's tip
        c = put(c, zoneCol(f), cov(abs(r - (R - B) - 1.0) - 0.9) * on * (inZone ? 0.8 : 0.0));
        c *= 1.0 - 0.5 * clamp(1.0 - (R - B - r) / 16.0, 0.0, 1.0) * step(r, R - B);
        float tipd = abs(radians(rel - u_tachA.y * u_tachA.w)) * r;
        c += vec3(1.0, 0.78, 0.55) * exp(-tipd / 11.0) * exp(-abs(r - R + B * 0.5) / 18.0) * 0.18 * step(0.02, u_tachA.w) * on;
        // marks: a long one every 1000, a short one every 500, red / amber in the zone
        float per = u_tachA.y / u_tachA.z;
        float m1 = abs(radians(mod(rel + per * 0.5, per) - per * 0.5)) * r;
        float m2 = abs(radians(mod(rel + per * 0.25, per * 0.5) - per * 0.25)) * r;
        vec3 mc = inZone ? zoneCol(f) : WHITE;
        c = put(c, mc, cov(m1 - 1.6) * cov(abs(r - (R - B - 20.0)) - 13.0) * on);
        c = put(c, mc * 0.8, cov(m2 - 1.0) * cov(abs(r - (R - B - 13.0)) - 6.0) * on);
    }
    // the needle: red, with a soft glow
    {
        float a = radians(u_tachA.x + u_tachA.y * u_tachA.w);
        vec2 dir2 = vec2(cos(a), sin(a));
        float nd = segd(p, u_tach.xy + dir2 * R * 0.56, u_tach.xy + dir2 * (R + 2.0));
        float along = clamp((dot(d, dir2) / R - 0.56) / 0.44, 0.0, 1.0);
        float wdt = mix(1.2, 4.2, along);                 // a blade, thin at its root, widest over the band
        c += RED * exp(-max(nd - wdt, 0.0) / 5.0) * 0.28 * (1.0 - cov(nd - wdt));
        c = put(c, mix(RED, vec3(1.0, 0.55, 0.5), 0.25), cov(nd - wdt));
        c = put(c, vec3(1.0, 0.8, 0.76), cov(nd - 0.6) * along * 0.7);          // a bright core
        // a short glowing tail along the band behind it
        float relN = mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0) - u_tachA.y * u_tachA.w;
        float tail = smoothstep(-14.0, 0.0, relN) * step(relN, 0.0) * cov(-min(r - (R - B), R - r) - 4.0);
        c += vec3(1.0, 0.3, 0.22) * tail * 0.12;
    }
    }
    // the line bars: track, red end zone, white fill to the value, a marker
    for (int i = 0; i < 8; i++) {
        vec4 b = u_bar[i];
        if (b.z <= 0.0) continue;
        if (u_barS[i] > 0.5) {
            // hatched gauge: a parallelogram leaning right, slanted stripes (white to the value, grey past it, red in
            // the red zone), a scale line with ticks above it, a red needle along the slant at the value
            float hh = u_barH[i], k = 0.45, dy = p.y - b.y;
            float xs = p.x + dy * k;
            float t = (xs - b.x) / b.z;
            float rz = u_barZ[i];
            float inside = step(abs(dy), hh) * step(0.0, t) * step(t, 1.0);
            float st = u_barS[i];
            bool solid = abs(st - 2.0) < 0.5 || st > 3.5, scaled = st < 2.5;
            float stripe = solid ? 1.0 : smoothstep(0.42, 0.5, fract(xs / 9.0)) * (1.0 - smoothstep(0.92, 1.0, fract(xs / 9.0)));   // 2: solid
            vec3 on = t >= rz ? RED : WHITE;
            vec3 off = t >= rz ? RED * 0.55 : vec3(0.24, 0.24, 0.27);
            c = put(c, t <= b.w ? on : off, inside * stripe);
            float ly = b.y - hh - 14.0, x0 = b.x + hh * k;
            float ts = (p.x - x0) / b.z;
            float onScale = step(0.0, ts) * step(ts, 1.0);
            if (scaled) c = put(c, vec3(0.55, 0.56, 0.6), cov(abs(p.y - ly) - 0.7) * onScale);
            float tk = abs(fract(ts * 10.0 + 0.5) - 0.5) * b.z / 10.0;
            float major = step(abs(fract(ts * 2.0 + 0.5) - 0.5) * b.z / 2.0, 1.5);
            float tl = major > 0.5 ? 10.0 : 6.0;
            if (scaled) c = put(c, vec3(0.55, 0.56, 0.6), cov(tk - 0.8) * step(ly - tl, p.y) * step(p.y, ly) * step(-0.02, ts) * step(ts, 1.02));
            float nx = b.x + b.z * b.w - dy * k;
            float nOn = scaled ? step(-(hh + 30.0), dy) * step(dy, hh + 12.0) : step(-(hh + 7.0), dy) * step(dy, hh + 7.0);
            c = put(c, RED, cov(abs(p.x - nx) * 0.91 - 1.4) * nOn);
            continue;
        }
        float t = (p.x - b.x) / b.z;
        float in1 = step(0.0, t) * step(t, 1.0);
        float hh = u_barH[i];
        float bar = cov(abs(p.y - b.y) - hh) * in1;
        float rz = u_barZ[i];
        c = put(c, t >= rz ? RED * 0.8 : vec3(0.42, 0.42, 0.45), bar);
        c = put(c, WHITE, bar * step(t, b.w));
        c = put(c, WHITE, cov(abs(p.x - (b.x + b.z * b.w)) - 2.0) * cov(abs(p.y - b.y) - hh - 7.5));
    }
    // the tyre panel's tyres, coloured by pressure; the car itself is an image over them (car_top.js), so only
    // their outer part shows past its body
    if (u_car.z > 0.0) {
        vec2 cc = u_car.xy, hb = u_car.zw;
        for (int k = 0; k < 4; k++) {
            float sx = (k == 0 || k == 2) ? -1.0 : 1.0, sy = k < 2 ? -1.0 : 1.0;
            float st = k == 0 ? u_tyre.x : k == 1 ? u_tyre.y : k == 2 ? u_tyre.z : u_tyre.w;
            vec2 tc = cc + vec2(sx * (hb.x + 3.0), sy * hb.y * 0.6);
            float td = rboxd(p, tc, vec2(8.0, 22.0), 6.0);
            vec3 tcol = st > 1.5 ? vec3(0.86, 0.16, 0.16) : st > 0.5 ? vec3(0.22, 0.72, 0.36) : vec3(0.3, 0.3, 0.33);
            c += tcol * exp(-abs(td) / 5.0) * 0.45;              // a glowing outline, not a solid block
            c = put(c, min(tcol * 1.25, vec3(1.0)), cov(abs(td) - 1.2));
        }
    }
    // rule lines
    for (int i = 0; i < 8; i++) {
        vec4 s = u_line[i];
        if (s.x == 0.0 && s.z == 0.0) continue;
        c = put(c, vec3(0.5, 0.5, 0.53), cov(segd(p, s.xy, s.zw) - 0.8));
    }
    // the map window: see-through inside the circle, fading to black over its lower part (the gear sits there)
    float alpha = 1.0;
    if (u_mapHole.z > 0.0) {
        vec2 mh = p - u_mapHole.xy;
        float inside = u_mapEdge.x > 0.5 ? 1.0 - smoothstep(u_mapHole.z - u_mapEdge.x, u_mapHole.z, length(mh)) : clamp(u_mapHole.z - length(mh) + 0.5, 0.0, 1.0);
        if (u_mapEdge.y > 0.0) inside *= smoothstep(u_mapEdge.y + 2.0, u_mapEdge.y + 50.0, p.y);   // nothing of the map above its picture
        float foot = smoothstep(u_mapHole.z * 0.3, u_mapHole.z * 0.78, mh.y) * u_mapHole.w;   // w: how dark the foot gets (0: none)
        alpha = 1.0 - inside * (1.0 - foot);
        c = mix(c, vec3(0.0), inside);
    }
    gl_FragColor = vec4(c, alpha);
}
`;

const LDASH = `// The Veloce theme in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_veloce.py: a hex-cell
// backdrop, a wide elliptical rev arc of bevelled blocks (u_arc, u_arcA) lit silver up to the revs and red from the redline
// (u_red), a grey band across the middle (u_band), and up to 4 small horizontal scales with a red end zone and a red needle
// (u_mini, u_miniZ). v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_arc;        // centre x, y, horizontal radius, vertical radius (outer edge of the blocks)
uniform vec4 u_arcA;       // start angle (deg, clockwise from 3 o'clock), sweep (deg), blocks, revs 0..1
uniform vec3 u_red;        // red from (0..1 of the scale), band thickness as a fraction of the radius, thousands
uniform vec4 u_band;       // the middle band: x, y, w, h (w 0 = none)
uniform vec4 u_mini[4];    // small scales: left x, y (the scale line), width (0 = none), value 0..1
uniform vec4 u_miniZ;      // each scale's red zone from (0..1; 1 = none)
uniform float u_plain;     // 1: no hex backdrop, plain black (the "Backgrounds" setting off)
uniform vec2 u_shift;      // the shift light: x the count towards the shift point 0..1, y 1 while it flashes on (hud.js _shiftNow)

const vec3 RED = vec3(0.95, 0.1, 0.1);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }

// distance to the nearest hex cell edge (pointy-top hexagons, cell size s)
float hexEdge(vec2 p, float s) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(p / s, r) - h;
    vec2 b = mod(p / s - h, r) - h;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    vec2 q = abs(g);
    float d = max(dot(q, normalize(vec2(1.0, 1.7320508))), q.x);
    return (0.5 - d) * s;           // px to the edge
}

void main() {
    vec2 p = v_uv * u_size;
    // backdrop: hex cells, their edges lit a little, brighter round the arc and fading to black at the sides and bottom
    float e = hexEdge(p, 34.0);
    vec2 an = (p - u_arc.xy) / u_arc.zw;
    float near = 1.0 - smoothstep(0.55, 1.45, length(an * vec2(0.85, 1.0)));
    float cell = 0.02 + 0.012 * near;
    vec3 c = vec3(cell) * vec3(0.95, 0.97, 1.0);
    c = put(c, vec3(0.085 + 0.07 * near) * vec3(0.95, 0.97, 1.0), cov(e - 1.1) * (0.3 + 0.6 * near));
    c *= 1.0 - 0.6 * smoothstep(0.6, 1.0, abs(v_uv.x - 0.5) * 2.0);
    c *= 1.0 - smoothstep(0.6, 0.95, v_uv.y);    // fading to black well above the bottom strip
    c *= 1.0 - u_plain;

    // the middle band: a grey strip, lighter in its middle, fading out at both ends
    if (u_band.z > 0.0) {
        float bx = (p.x - u_band.x) / u_band.z, by = (p.y - u_band.y) / u_band.w;
        if (bx > 0.0 && bx < 1.0 && by > 0.0 && by < 1.0) {
            float fade = smoothstep(0.0, 0.18, bx) * smoothstep(1.0, 0.82, bx);
            vec3 bc = mix(vec3(0.26, 0.27, 0.29), vec3(0.4, 0.41, 0.43), 1.0 - abs(by - 0.5) * 2.0);
            c = mix(c, bc, 0.85 * fade);
        }
    }

    // the rev arc: rounded "pillow" tiles round an ellipse in a dark trough, each with a light rim, a dark groove and a
    // face that darkens toward its edges; lit pale silver to the revs, muted red from the redline (glowing when lit), a
    // thin rail outside, a rail inside notched at each thousand, and a thin red needle across the tiles at the revs
    {
        float rn = length(an);
        float th = u_red.y;
        float ang = mod(degrees(atan(an.y, an.x)) - u_arcA.x + 720.0, 360.0);
        float f = ang / u_arcA.y;
        float onArc = step(f, 1.0);
        float n = u_arcA.z;
        float k = floor(f * n), within = fract(f * n);
        float mid = (k + 0.5) / n;
        bool red = mid >= u_red.x;
        bool lit = mid <= u_arcA.w;
        float rad = length(u_arc.zw * an / max(rn, 0.001));           // the ellipse's radius in px this way
        float pxA = radians(u_arcA.y) * rn * rad;                       // px along the arc for f 0..1 at this radius
        float rIn = 1.0 - th;
        // the trough: a dark bed under the tiles, 4 px wider each way
        float tr = max(rn - 1.0, rIn - rn) * rad;
        float ends = max(-f, f - 1.0) * pxA;
        float trough = max(tr, ends) - 4.0;
        c = put(c, vec3(0.018, 0.018, 0.022), cov(trough) * 0.92);
        // the tile: a rounded box in local px (along the arc, across the band)
        vec2 q = vec2((within - 0.5) * pxA / n, (rn - (1.0 - 0.5 * th)) * rad);
        vec2 hb = vec2(0.5 * pxA / n - 2.5, 0.5 * th * rad);
        float rr = 7.0;
        vec2 dq = abs(q) - hb + rr;
        float d = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - rr;   // < 0 inside
        float across = clamp((rn - rIn) / th, 0.0, 1.0);                 // 0 inner .. 1 outer edge
        float inTile = cov(d) * onArc * step(0.0, f);
        if (inTile > 0.0) {
            float depth = -d;                                            // px in from the tile's edge
            vec3 face, faceE, rim;
            if (red) {
                face = lit ? vec3(0.8, 0.14, 0.12) : vec3(0.38, 0.06, 0.065);
                faceE = lit ? vec3(0.5, 0.06, 0.06) : vec3(0.19, 0.03, 0.035);
                rim = lit ? vec3(0.92, 0.38, 0.32) : vec3(0.5, 0.15, 0.15);
                face *= 0.8 + 0.3 * across;
            } else if (lit) {
                face = mix(vec3(0.66, 0.66, 0.7), vec3(0.92, 0.92, 0.95), across);
                faceE = mix(vec3(0.42, 0.42, 0.47), vec3(0.62, 0.62, 0.67), across);
                rim = vec3(0.8, 0.8, 0.84);
            } else {
                face = mix(vec3(0.075, 0.075, 0.085), vec3(0.29, 0.29, 0.31), across * across);
                faceE = mix(vec3(0.045, 0.045, 0.05), vec3(0.15, 0.15, 0.165), across);
                rim = vec3(0.4, 0.4, 0.44);
            }
            // the shift light: every tile reddens over the count-in, then all of them flash bright red
            face = mix(face, vec3(0.75, 0.1, 0.08), u_shift.x * 0.4 * (1.0 - u_shift.y));
            face = mix(face, vec3(1.0, 0.16, 0.12), u_shift.y);
            faceE = mix(faceE, vec3(0.62, 0.06, 0.05), u_shift.y);
            rim = mix(rim, vec3(1.0, 0.5, 0.45), u_shift.y);
            vec2 ed = hb - abs(q) - 4.0;                                // px in from each pair of sides, past the groove
            float pil = smoothstep(0.0, 14.0, ed.x) * smoothstep(0.0, 18.0, ed.y);   // a soft pillow, no mitre creases
            vec3 tc = mix(faceE, face, sqrt(pil));
            tc = mix(tc, faceE * 0.45, cov(abs(depth - 3.3) - 0.9));     // the groove
            tc = mix(tc, rim, cov(depth - 1.8));                         // the rim
            c = put(c, tc, inTile);
        } else if (red && lit && f <= 1.0) {
            // a soft red glow round the lit redline tiles
            float away = max(rn - 1.0, rIn - rn) * rad;
            c += RED * 0.28 * (1.0 - smoothstep(0.0, 18.0, away));
        }
        vec3 rail = vec3(0.42, 0.42, 0.46);
        float inArc = onArc * step(0.0, f);
        // the outer rail
        c = put(c, rail, cov(abs((rn - 1.0) * rad - 9.0) - 0.8) * inArc);
        // the inner rail, notched inward at each thousand (a short step with slanted sides)
        float kk = f * u_red.z;
        float dk = abs(fract(kk + 0.5) - 0.5) / u_red.z * pxA;          // px along the arc to the nearest thousand
        float notch = 9.0 * (1.0 - smoothstep(10.0, 22.0, dk));
        float ri = (rn - rIn) * rad + 9.0 + notch;
        c = put(c, f >= u_red.x ? RED * 0.85 : rail, cov(abs(ri) - 0.8) * inArc);
        // the needle: a thin red line across the tiles at the revs
        if (u_arcA.w > 0.002) {
            float nd = abs(f - u_arcA.w) * pxA;
            float span = step(rIn - 12.0 / rad, rn) * step(rn, 1.0 + 12.0 / rad);
            c = put(c, vec3(1.0, 0.16, 0.12), cov(nd - 1.4) * span);
            c += RED * 0.25 * (1.0 - smoothstep(0.0, 8.0, nd)) * span;
        }
    }

    // the small scales: a line with ticks, a red end zone, a red needle at the value
    for (int i = 0; i < 4; i++) {
        vec4 m = u_mini[i];
        if (m.z <= 0.0) continue;
        float t = (p.x - m.x) / m.z;
        float on = step(-0.005, t) * step(t, 1.005);
        float rz = i == 0 ? u_miniZ.x : i == 1 ? u_miniZ.y : i == 2 ? u_miniZ.z : u_miniZ.w;
        c = put(c, vec3(0.75, 0.76, 0.8), cov(abs(p.y - m.y) - 0.9) * on);
        c = put(c, RED, cov(abs(p.y - m.y - 4.0) - 3.0) * step(rz, t) * on);
        float tk = abs(fract(t * 8.0 + 0.5) - 0.5) * m.z / 8.0;
        float major = step(abs(fract(t * 2.0 + 0.5) - 0.5) * m.z / 2.0, 1.5);
        c = put(c, t >= rz ? RED : vec3(0.75, 0.76, 0.8), cov(tk - 0.9) * step(m.y - (major > 0.5 ? 12.0 : 7.0), p.y) * step(p.y, m.y) * on);
        float nx = m.x + m.z * m.w;
        c = put(c, RED, cov(abs(p.x - nx) - 1.6) * step(m.y - 16.0, p.y) * step(p.y, m.y + 10.0));
    }
    gl_FragColor = vec4(c, 1.0);
}
`;

const GTEXT = `// GPU text with true spacing ("gtext", the "Fast numbers" setting), GLSL ES 1.00: each glyph of the R8 atlas bound to
// u_font (u_grid cells of u_cell px) drawn at its own x (u_xs, layer px, increasing), so italics keep their lean and a
// narrow "." its narrow place; a new value is one uniform message, no pixels. v_uv (0,0) is the top-left.
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_font;
uniform vec4 u_text[8];
uniform vec4 u_xs[8];
uniform float u_n;
uniform vec2 u_grid;
uniform vec2 u_cell;
uniform vec2 u_size;
uniform vec4 u_color;

float pick(vec4 v, float lane) { return lane < 0.5 ? v.x : lane < 1.5 ? v.y : lane < 2.5 ? v.z : v.w; }

void main() {
    vec2 p = v_uv * u_size;
    float ink = 0.0;
    for (int i = 0; i < 32; i++) {
        float fi = float(i);
        if (fi >= u_n) break;
        float slot = floor(fi / 4.0), lane = fi - slot * 4.0;
        vec4 tv = u_text[0], xv = u_xs[0];
        for (int j = 1; j < 8; j++) if (float(j) == slot) { tv = u_text[j]; xv = u_xs[j]; }
        float x0 = pick(xv, lane);
        if (x0 > p.x) break;
        float lx = p.x - x0;
        float c = pick(tv, lane);
        if (c < 0.0 || lx >= u_cell.x) continue;
        float col = mod(c, u_grid.x), row = floor(c / u_grid.x);
        vec2 uv = vec2((col * u_cell.x + lx) / (u_grid.x * u_cell.x), (row + p.y / u_cell.y) / u_grid.y);
        ink = max(ink, texture2D(u_font, uv).r);
    }
    gl_FragColor = vec4(u_color.rgb, u_color.a * ink);
}
`;

const GDASH = `// The Circuit theme in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_circuit.py: three round
// dials standing off a carbon backdrop (a cast shadow, a bevelled metal bezel): the rev counter in the middle (a tick track
// coloured blue to warm to red, a grooved red number band, a cream needle, the gear's red box), a two-scale gauge on the left
// (u_arc0 over the top, u_arc1 under the bottom, each a red band, ticks, a cream fill and pointer) and the tyres on the right
// (u_car, u_tyre: the car itself is an image over them). v_uv (0,0) is the top-left; angles are clockwise from 12 o'clock.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;       // centre x, y, outer radius, revs 0..1
uniform vec4 u_tachA;      // start angle, sweep (deg), thousands on the scale, red from (0..1)
uniform float u_amber;     // amber from (0..1)
uniform vec4 u_left;       // the left dial: centre x, y, outer radius
uniform vec4 u_right;      // the right dial: centre x, y, outer radius
uniform vec4 u_arc0;       // the left dial's top scale: value 0..1, red from 0..1
uniform vec4 u_arc1;       // its bottom scale: value 0..1, red from 0..1
uniform vec4 u_gbox;       // the gear's box: centre x, y, half width, half height
uniform vec4 u_car;        // the right dial's car: centre x, y, half width, half length
uniform vec4 u_tyre;       // its tyres FL, FR, RL, RR: 0 no reading, 1 fine, 2 low
uniform float u_plain;     // 1: no backdrop, plain black (the "Backgrounds" setting off)
uniform vec3 u_bandCol;   // the number bands' colour (setting "circuitColor": red, yellow, blue)
uniform vec4 u_hole;       // the Waze map's window (w > 0 while it shows): the right dial's face, see-through
uniform vec2 u_shift;      // the shift light: x the count towards the shift point 0..1, y 1 while it flashes on (hud.js _shiftNow)

const vec3 CREAM = vec3(0.96, 0.91, 0.75);
const vec3 TICK = vec3(0.92, 0.92, 0.95);
const vec3 HOT = vec3(0.95, 0.12, 0.12);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float ring(float r, float a, float b) { return cov(a - r) * cov(r - b); }
float rboxd(vec2 p, vec2 c, vec2 h, float rad) {
    vec2 q = abs(p - c) - h + rad;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
// a dial's body: what it does to the backdrop (shadow, rim light) and its bezel; returns the colour
vec3 body(vec3 c, vec2 d, float R) {
    float r = length(d), lit = 0.5 - 0.5 * d.y / max(r, 1.0), k = R / 322.0;
    float rs = length(d - vec2(0.0, 22.0 * k));
    if (r > R - 1.0) c *= 1.0 - 0.92 * exp(-max(rs - R + 10.0 * k, 0.0) / (55.0 * k));
    c += 0.22 * exp(-abs(r - R - 1.0) / 2.5) * clamp(-d.y / max(r, 1.0), 0.0, 1.0);
    float bz = 22.0 * k, inb = ring(r, R - bz, R);
    float cr = clamp((r - R + bz) / bz, 0.0, 1.0), crown = exp(-pow((cr - 0.45) / 0.22, 2.0));
    vec3 b = vec3(0.06 + 0.5 * pow(lit, 2.5) * crown + 0.08 * lit) * vec3(1.0, 1.0, 1.05);
    b *= 1.0 - 0.5 * (1.0 - lit) * (1.0 - crown * 0.5);
    c = put(c, vec3(0.0), cov(r - R));
    c = put(c, b, inb);
    c = put(c, vec3(0.32, 0.33, 0.36), ring(r, R - 1.2, R + 0.4) * 0.9);
    return c;
}
// the red band with fine machined grooves, lit from the top
vec3 redBand(float r, float lit) {
    float g = 0.86 + 0.14 * (0.5 + 0.5 * cos(r / 3.2 * 6.28318));
    return u_bandCol * g * (0.82 + 0.18 * lit);
}
// a tick across radius rr at angle a (rad) of length L and width w; p relative to the centre
float tick(vec2 d, float a, float ro, float L, float w) {
    vec2 u = vec2(sin(a), -cos(a));
    float t = clamp(dot(d, u), ro - L, ro);
    return cov(length(d - u * t) - w * 0.5);
}
// one scale of the left dial: a band from a0 sweeping sw (deg, sign = direction), 20 small steps, a big one every 5
vec3 arcScale(vec3 c, vec2 d, float R, float a0, float sw, vec4 v) {
    float r = length(d), lit = 0.5 - 0.5 * d.y / max(r, 1.0);
    float ang = degrees(atan(d.x, -d.y));
    float rel = sw > 0.0 ? mod(ang - a0 + 720.0, 360.0) : mod(a0 - ang + 720.0, 360.0);
    float f = rel / abs(sw);
    if (f > 1.5) f -= 360.0 / abs(sw);              // just before the start: a small negative fraction
    if (f < -0.03 || f > 1.03) return c;
    float on = step(0.0, f) * step(f, 1.0);
    float bandOn = on;                               // the band ends square at the first and the last number
    float inner = R - 22.0 * R / 322.0, tr1 = inner - 4.0, tr0 = inner - 40.0, rb1 = inner - 44.0, rb0 = inner - 98.0;
    c += vec3(0.3, 0.32, 0.36) * 0.07 * ring(r, tr0, tr1) * on;
    float mb = ring(r, rb0, rb1) * bandOn;
    c = put(c, redBand(r, lit), mb);
    c = put(c, mix(u_bandCol, vec3(1.0), 0.5), ring(r, rb1 - 1.5, rb1) * bandOn * 0.35);
    if (r > rb1 && r < tr1) c *= 1.0 - bandOn * 0.6 * exp(-(r - rb1) / 8.0);
    if (r < rb0) c *= 1.0 - bandOn * 0.6 * exp(-(rb0 - r) / 10.0);
    // ticks: the nearest of 21
    float i = floor(f * 20.0 + 0.5);
    float big = step(abs(mod(i, 5.0)), 0.5);
    float ta = radians(a0 + sw * i / 20.0);
    float m = i >= 0.0 && i <= 20.0 ? tick(d, ta, tr1 - 2.0, mix(12.0, 26.0, big), mix(1.6, 5.0, big)) : 0.0;
    c = put(c, i / 20.0 >= v.y - 0.001 && v.y < 0.999 ? HOT : TICK, m);   // red 1: no red zone
    c = put(c, vec3(0.85, 0.08, 0.1), ring(r, tr1 - 3.0, tr1 + 2.0) * on * step(v.y, f) * step(v.y, 0.999));
    c = put(c, CREAM, ring(r, tr0 - 1.0, tr0 + 4.0) * on * step(f, v.x));
    // the pointer: a cream wedge at the value
    float pa = radians(a0 + sw * v.x);
    vec2 u = vec2(sin(pa), -cos(pa)), n = vec2(-u.y, u.x);
    float t = dot(d, u), s = abs(dot(d, n));
    float tt = clamp((t - (rb1 - 4.0)) / (tr1 - rb1 + 2.0), 0.0, 1.0);
    float wdg = cov(s - mix(7.0, 2.0, tt)) * step(rb1 - 4.0, t) * step(t, tr1 - 2.0);
    c = put(c, CREAM, wdg);
    return c;
}

void main() {
    vec2 p = v_uv * u_size;
    // carbon fibre: a 2 x 2 twill of 7 px strands, lit brightest round the rev counter, darker at the sides and the foot
    vec2 q = p / 7.0;
    vec2 cell = floor(q), fq = fract(q);
    bool across = mod(cell.x + cell.y, 4.0) < 2.0;
    float wv = across ? fq.y : fq.x;
    float lc = across ? 0.62 + 0.38 * sin(3.14159 * fq.y) : 0.3 + 0.22 * sin(3.14159 * fq.x);
    lc *= smoothstep(0.0, 0.12, wv) * smoothstep(1.0, 0.88, wv) * 0.55 + 0.45;
    // lit along the dials' row, fading to black at the top and the bottom, a little at the sides
    float vert = 1.0 - smoothstep(40.0, u_size.y * 0.5 + 8.0, abs(p.y - u_tach.y));
    float side = 1.0 - 0.45 * smoothstep(u_size.x * 0.3, u_size.x * 0.5, abs(p.x - u_tach.x));
    vec3 c = vec3(0.086, 0.088, 0.094) * 1.35 * lc * pow(vert, 1.3) * side * (1.0 - u_plain);

    // --- the rev counter ---
    vec2 d = p - u_tach.xy;
    float R = u_tach.z, r = length(d), lit = 0.5 - 0.5 * d.y / max(r, 1.0);
    c = body(c, d, R);
    // the shift light: the bezel glows red and a red halo spreads round it while it flashes; the track reddens below
    {
        float bz = 22.0 * R / 322.0;
        c = mix(c, c * vec3(1.6, 0.35, 0.3) + vec3(0.55, 0.03, 0.02), ring(r, R - bz, R) * u_shift.y);
        if (r > R) c += vec3(0.9, 0.06, 0.05) * 0.55 * u_shift.y * exp(-(r - R) / 22.0);
    }
    // the left and right dials' bodies
    c = body(c, p - u_left.xy, u_left.z);
    c = body(c, p - u_right.xy, u_right.z);
    if (r < R - 21.0) {
        float k = R / 322.0, inner = R - 22.0 * k;
        float ang = degrees(atan(d.x, -d.y));
        float rel = mod(ang - u_tachA.x + 720.0, 360.0), f = rel / u_tachA.y, on = step(f, 1.0);
        float tr0 = R - 62.0 * k, tr1 = inner - 1.0, rb1 = R - 64.0 * k, rb0 = R - 150.0 * k;
        // the tick track's glow: blue low, warm high
        vec3 gc = mix(mix(vec3(0.05, 0.18, 0.6), vec3(0.25, 0.28, 0.35), smoothstep(0.0, 0.35, f)),
                      mix(vec3(0.45, 0.5, 0.2), vec3(0.6, 0.1, 0.05), smoothstep(0.8, 1.0, f)), smoothstep(0.35, 0.6, f));
        c += gc * ring(r, tr0, tr1) * on * (0.10 + 0.10 * clamp((r - tr0) / (tr1 - tr0), 0.0, 1.0));
        // the shift light on the track: a red wash growing over the count-in, bright red while it flashes
        c += vec3(0.85, 0.05, 0.04) * ring(r, tr0, tr1) * (u_shift.x * 0.22 * (1.0 - u_shift.y) + 0.75 * u_shift.y);
        // ticks every 100 rpm, longer every 500, bold every 1000
        float n = u_tachA.z * 10.0;
        float i = floor(f * n + 0.5);
        float big = step(mod(i, 10.0), 0.5), mid = step(abs(mod(i, 5.0)), 0.5);
        float L = big > 0.5 ? 34.0 * k : mid > 0.5 ? 16.0 * k : 9.0 * k;
        float w = big > 0.5 ? 5.5 * k : mid > 0.5 ? 1.8 * k : 1.2 * k;
        float fi = i / n;
        vec3 tc = fi >= u_tachA.w - 0.001 ? HOT : fi >= u_amber - 0.001 ? vec3(0.98, 0.82, 0.2) :
            mix(mix(vec3(0.45, 0.65, 1.0), vec3(0.9, 0.92, 0.95), smoothstep(0.0, 0.45, fi / u_amber)),
                vec3(0.8, 0.9, 0.35), smoothstep(0.75, 1.0, fi / u_amber));
        float tm = i >= 0.0 && i <= n ? tick(d, radians(u_tachA.x + u_tachA.y * fi), inner - 3.0 * k, L, w) : 0.0;
        c = put(c, tc, tm);
        c = put(c, vec3(0.85, 0.08, 0.1), ring(r, inner - 6.0 * k, inner - 1.0 * k) * on * step(u_tachA.w, f));
        // the bezel's lip shades the track's top
        if (r > rb1) c *= 1.0 - 0.6 * exp(-(inner - r) / 14.0) * lit;
        // the red number band, standing proud: its shadow on the track; the face sits down inside it
        c = put(c, redBand(r, lit), ring(r, rb0, rb1));
        c = put(c, mix(u_bandCol, vec3(1.0), 0.5), ring(r, rb1 - 1.5, rb1) * 0.35);
        if (r > rb1) c *= 1.0 - 0.75 * exp(-(r - rb1) / 10.0) * (0.6 + 0.4 * (1.0 - lit));
        if (r < rb0) {
            c = vec3(0.02, 0.02, 0.024) * clamp(1.0 - r / rb0, 0.0, 1.0);
            c = put(c, vec3(0.75, 0.76, 0.8), ring(r, rb0 - 2.6, rb0 - 0.6));
            if (r < rb0 - 2.6) c *= 1.0 - 0.75 * exp(-(rb0 - 2.6 - r) / 18.0) * (0.5 + 0.5 * lit);
            // the gear's red box
            float gb = rboxd(p, u_gbox.xy, u_gbox.zw, 5.0);
            c = put(c, vec3(0.86, 0.12, 0.14), cov(abs(gb) - 1.5));
        }
        // the needle: a soft shadow, the cream taper from a short tail to the track, the silver hub
        float na = radians(u_tachA.x + u_tachA.y * u_tach.w);
        vec2 u = vec2(sin(na), -cos(na)), nn = vec2(-u.y, u.x);
        float tip = R - 30.0 * k, tail = 42.0 * k;
        vec2 ds = d - vec2(4.0, 6.0);
        float ts = dot(ds, u), ss = abs(dot(ds, nn));
        float hw = mix(5.0, 1.6, clamp((ts + tail) / (tip + tail), 0.0, 1.0));
        c *= 1.0 - 0.55 * smoothstep(hw + 6.0, hw - 1.0, ss) * step(-tail, ts) * step(ts, tip);
        float t = dot(d, u), s = abs(dot(d, nn));
        hw = mix(5.0, 1.6, clamp((t + tail) / (tip + tail), 0.0, 1.0));
        c = put(c, vec3(0.957, 0.91, 0.745), cov(s - hw) * step(-tail, t) * step(t, tip));
        float hr = 26.0 * k;
        vec2 hd = d + vec2(3.0, 4.0) * (1.0 - r / hr);
        float hv = 70.0 + 150.0 * pow(clamp(1.0 - length(d + vec2(4.0, 5.0)) / hr, 0.0, 1.0), 0.7);
        c = put(c, vec3(hv, hv, hv + 6.0) / 255.0, cov(r - hr));
        c = put(c, vec3(0.16), cov(abs(r - hr) - 1.0));
    }

    // --- the left dial: two scales ---
    vec2 dl = p - u_left.xy;
    float rl = length(dl), inl = u_left.z - 22.0 * u_left.z / 322.0;
    if (rl < inl) {
        c *= 1.0 - 0.6 * exp(-(inl - rl) / 16.0) * (0.5 - 0.5 * dl.y / max(rl, 1.0));
        c = arcScale(c, dl, u_left.z, -68.0, 136.0, u_arc0);
        c = arcScale(c, dl, u_left.z, 248.0, -136.0, u_arc1);
        c = put(c, vec3(0.35, 0.36, 0.38), cov(abs(dl.y - 16.0) - 0.5) * step(abs(dl.x), 70.0));
    }
    // --- the right dial: the tyres, coloured by pressure (the car is an image over them) ---
    vec2 dr = p - u_right.xy;
    float rr = length(dr), inr = u_right.z - 22.0 * u_right.z / 322.0;
    if (rr < inr) {
        c = put(c, vec3(0.018 + 0.03 * clamp(1.0 - rr / inr, 0.0, 1.0)), 1.0);
        c *= 1.0 - 0.6 * exp(-(inr - rr) / 16.0) * (0.5 - 0.5 * dr.y / max(rr, 1.0));
        c = put(c, vec3(0.6, 0.61, 0.65), ring(rr, inr - 1.6, inr - 0.2) * 0.7);
        for (int k = 0; k < 4; k++) {
            float sx = (k == 0 || k == 2) ? -1.0 : 1.0, sy = k < 2 ? -1.0 : 1.0;
            float st = k == 0 ? u_tyre.x : k == 1 ? u_tyre.y : k == 2 ? u_tyre.z : u_tyre.w;
            vec2 tc2 = u_car.xy + vec2(sx * (u_car.z + 3.6), sy * u_car.w * 0.6);
            vec3 col = st > 1.5 ? vec3(0.86, 0.16, 0.16) : st > 0.5 ? vec3(0.24, 0.75, 0.36) : vec3(0.3, 0.3, 0.33);
            c = put(c, col, cov(rboxd(p, tc2, vec2(9.6, 26.4), 7.0)) * step(u_hole.z, 0.0));
        }
    }
    // the map in the right dial's face while it shows: see-through inside the inner ring (the map is a layer under this
    // one), its edge feathered over 14 px, its lower part a little darker
    float ma = u_hole.z > 0.0 ? clamp((inr - 3.0 - rr) / 14.0, 0.0, 1.0) * (1.0 - 0.35 * clamp(dr.y / inr, 0.0, 1.0)) : 0.0;
    float al = 1.0 - ma;
    gl_FragColor = vec4(c * (1.0 - ma) / max(al, 0.001), al);
}
`;

const ADASH = `// The Aero theme in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_aero.py: a deep navy
// backdrop; a full-width rev rail across the top (a silver top line over a four-band track, light to dark, a white line
// to the needle with an orange glow under it, outlined tabs at each thousand, a flat blade needle with a soft grey and a
// drop shadow, a red zone, fading at both sides); two small straight rails on the left (picked readings); four curved
// frame lines with a gradient and a drop shadow; the tyres round the car on the right; a slim curved fuel column.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_rail;       // the rail: top-line y at its middle, middle x, curve radius, track depth
uniform vec4 u_scale;      // x at 0 rpm, x at the top of the scale, thousands, revs 0..1
uniform vec2 u_zone;       // red from (0..1 of the scale), 0
uniform vec2 u_shift;      // the shift light: count 0..1, flash 0 / 1
uniform vec4 u_bars[2];    // the left rails: left x, top-line y, width, track depth
uniform vec4 u_barV;       // their values 0..1 (x, y), red from (z, w)
uniform vec4 u_frame[12];  // per frame: [x0, y0, x1, y1] the straight run, [cx, cy, r, 0] the bend, [x2, y2, x3, y3] the slant
uniform vec4 u_car;        // the car: centre x, y, tyre offset x, tyre offset y
uniform vec4 u_tyre;       // FL, FR, RL, RR: 0 no reading, 1 fine, 2 low
uniform vec4 u_fuel;       // the fuel column: bottom x, bottom y, top y, level 0..1
uniform float u_plain;     // 1: no backdrop (the "Backgrounds" setting off)
uniform vec4 u_hole;       // the Waze map window x, y, w, h (w 0 = none): see-through, its edge feathered over u_holeF px
uniform float u_holeF;
uniform float u_bgStyle;   // the backdrop (setting "aeroBackdrop"): 0 deep navy, 1 carbon, 2 brushed anthracite
uniform vec2 u_peakA;      // the peak boost (setting "vetroPeak"): its rail (0 / 1), its place 0..1 (< 0: none)

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float segd(vec2 p, vec2 a, vec2 b) {
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.001), 0.0, 1.0);
    return length(p - a - ba * h);
}
float rboxd(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
// the four bands, lightest at the top: q 0..1 down the track; soft steps (a slight blur)
float bands(float q, float w) {
    return 0.34 - 0.12 * smoothstep(0.25 - w, 0.25 + w, q) - 0.08 * smoothstep(0.5 - w, 0.5 + w, q) - 0.06 * smoothstep(0.75 - w, 0.75 + w, q);
}
// a track: s px under its top line, T deep, lit to (behind, lead), red from (red 0/1); returns the colour over c
// mid: how near the middle of the screen (1 at it): the bar is lit from the middle, its top most, darkening outward
vec3 track(vec3 c, float s, float T, float behind, float lead, float red, float fade, float mid) {
    float q = clamp(s / T, 0.0, 1.0), w = 0.11;   // wide soft steps: the four bands blend into each other (looked rigid on the car)
    float inT = smoothstep(-1.0, 0.6, s) * smoothstep(T + 1.0, T - 0.6, s);
    float bv = bands(q, w) * (0.62 + 0.5 * mid) + 0.13 * mid * pow(1.0 - q, 2.0) + behind * (0.04 + 0.09 * lead) * (1.0 - 0.7 * q);
    vec3 tc = vec3(bv * 0.95, bv * 0.98, bv * 1.06);
    tc = mix(tc, tc * vec3(1.0, 0.4, 0.4) + vec3(0.32, 0.0, 0.0) * exp(-pow((q - 0.4) / 0.35, 2.0)), red);
    c = mix(c, tc, inT * fade);
    // the white line to the value, brightest at it; a faint halo
    float wl = clamp((0.13 * T - abs(s - 0.4 * T)) / 1.2, 0.0, 1.0) * behind * (0.1 + 0.9 * pow(lead, 0.9));
    c = mix(c, vec3(0.97, 0.98, 1.0), wl * fade);
    c += vec3(0.14) * exp(-pow((s - 0.4 * T) / (0.2 * T), 2.0)) * behind * lead * fade;
    // the orange glow under it
    float g = smoothstep(T, T + 2.0, s) * exp(-max(s - T, 0.0) / (T * 1.05)) * smoothstep(T * 2.9, T * 2.4, s);
    c += vec3(0.62, 0.2, 0.08) * g * behind * (0.25 + 0.75 * lead) * fade;
    // the silver top line, the dark lower edge
    c = mix(c, vec3(0.74, 0.76, 0.8) * (0.7 + 0.4 * mid), exp(-pow((s + 0.5) / 1.4, 2.0)) * fade);
    c *= 1.0 - 0.5 * exp(-pow((s - T) / 1.2, 2.0)) * fade;
    return c;
}
// an outlined tapered tab hanging from a top line: a along the line, b down; top bt, bottom bb, half widths w0, w1
vec3 tab(vec3 c, float a, float b, float bt, float bb, float w0, float w1, vec3 edge) {
    float hw = mix(w0, w1, clamp((b - bt) / (bb - bt), 0.0, 1.0));
    float d = max(abs(a) - hw, max(bt - b, b - bb));
    c = put(c, vec3(0.07, 0.078, 0.1), cov(d));
    return put(c, edge, cov(abs(d) - 0.9));
}

void main() {
    vec2 p = v_uv * u_size;
    // --- the backdrop: deep navy, lit behind the middle and along the rail, black at the corners and the foot
    vec2 X = vec2(p.x / 1920.0, p.y / 720.0);
    float gl = exp(-(pow((X.x - 0.5) / 0.42, 2.0) + pow((X.y - 0.42) / 0.55, 2.0)));
    vec3 c;
    if (u_bgStyle > 1.5) {
        // brushed anthracite: a fine horizontal grain (a hash per row, a little per 8 px along it), lit from the top middle
        float row = fract(sin(floor(p.y) * 12.9898) * 43758.55) - 0.5;
        float seg = fract(sin(floor(p.y) * 7.13 + floor(p.x / 8.0) * 3.71) * 24634.63) - 0.5;
        float gm = exp(-(pow((X.x - 0.5) / 0.55, 2.0) + pow((X.y - 0.3) / 0.6, 2.0)));
        float v = (0.02 + 0.075 * gm) * (1.0 + 0.06 * (row + 0.3 * seg));
        c = vec3(v * 0.96, v * 0.98, v * 1.04);
    } else if (u_bgStyle > 0.5) {
        // carbon: a 2 x 2 twill of 7 px strands, lit round the middle, fading to the edges
        vec2 q = p / 7.0;
        vec2 cell = floor(q), fq = fract(q);
        bool across = mod(cell.x + cell.y, 4.0) < 2.0;
        float wv = across ? fq.y : fq.x;
        float lc = across ? 0.62 + 0.38 * sin(3.14159 * fq.y) : 0.3 + 0.22 * sin(3.14159 * fq.x);
        lc *= smoothstep(0.0, 0.12, wv) * smoothstep(1.0, 0.88, wv) * 0.55 + 0.45;
        float gc = exp(-(pow((X.x - 0.5) / 0.5, 2.0) + pow((X.y - 0.45) / 0.5, 2.0)));
        float v = 0.11 * lc * gc;
        c = vec3(v, v * 1.02, v * 1.1);
    } else {
        float v = 0.012 + 0.10 * gl + 0.015 * exp(-pow((X.y - 0.2) / 0.16, 2.0));
        c = vec3(v * 0.45, v * 0.78, v * 1.25);
    }
    c *= 1.0 - u_plain;

    // --- the rev rail
    float T = u_rail.w, R = u_rail.z;
    float dx = p.x - u_rail.y, sl = dx / R;
    float yr = u_rail.x + dx * dx / (2.0 * R);
    float cs = inversesqrt(1.0 + sl * sl);
    float s = (p.y - yr) * cs;
    float f = (p.x - u_scale.x) / (u_scale.y - u_scale.x);
    float span = u_scale.y - u_scale.x;
    if (s > -30.0 && s < T + 150.0) {
        float fade = pow(clamp(min(p.x, u_size.x - p.x) / 220.0, 0.0, 1.0), 1.5);
        float behind = step(f, u_scale.w);
        float lead = pow(clamp(1.0 - (u_scale.w - f) * span / 700.0, 0.0, 1.0), 1.2);
        float red = smoothstep(u_zone.x, u_zone.x + 60.0 / span, f);
        c = track(c, s, T, behind, lead, red, fade, exp(-pow((p.x - u_size.x * 0.5) / 560.0, 2.0)));
        // the shift light: the track glows red over the count-in, bright red while it flashes
        float inT = step(0.0, s) * step(s, T) * fade;
        c = mix(c, vec3(0.95, 0.1, 0.08), inT * (0.35 * u_shift.x * (1.0 - u_shift.y) + 0.8 * u_shift.y));
        // the tab of the nearest thousand
        float k = clamp(floor(f * u_scale.z + 0.5), 0.0, u_scale.z);
        float xk = u_scale.x + span * k / u_scale.z, dk = xk - u_rail.y;
        vec2 Pk = vec2(xk, u_rail.x + dk * dk / (2.0 * R));
        vec2 tk = normalize(vec2(1.0, dk / R)), nk = vec2(-tk.y, tk.x);
        vec2 dp = p - Pk;
        bool redk = k / u_scale.z >= u_zone.x - 0.001;
        c = tab(c, dot(dp, tk), dot(dp, nk), -7.0, T + 12.0, 6.5, 3.5, redk ? vec3(0.8, 0.12, 0.12) : vec3(0.78, 0.8, 0.83));
        // the needle: a flat blade with a rounded head, centred on the revs from head to point, a soft grey down its right
        // side and to the point; its shadow
        float xn = u_scale.x + span * u_scale.w, dn = xn - u_rail.y;
        vec2 Pn = vec2(xn, u_rail.x + dn * dn / (2.0 * R));
        vec2 tn = normalize(vec2(1.0, dn / R)), nn = vec2(-tn.y, tn.x);
        float tip = T + 82.0;
        for (int i = 0; i < 2; i++) {
            vec2 q = p - Pn - (i == 0 ? vec2(7.0, 6.0) : vec2(0.0));
            float a = dot(q, tn), b = dot(q, nn);
            float t = clamp((b + 6.0) / (tip + 6.0), 0.0, 1.0);
            float ctr = 0.0, hw = mix(11.5, 1.2, t);
            float d = b < -6.0 ? length(vec2(a, (b + 6.0) / 0.9)) - 11.5 : max(abs(a - ctr) - hw, b - tip);
            if (i == 0) c *= 1.0 - 0.55 * smoothstep(7.0, -3.0, d);
            else {
                vec3 nc = vec3(0.886, 0.898, 0.922);
                nc = mix(nc, vec3(0.47, 0.486, 0.525), 0.55 * smoothstep(-0.2 * hw, hw, a - ctr) + 0.3 * smoothstep(0.55, 1.0, t));
                c = put(c, nc, cov(d));
            }
        }
    }

    // --- the left rails
    for (int i = 0; i < 2; i++) {
        vec4 B = u_bars[i];
        float bs = p.y - B.y, bx = p.x - B.x;
        if (bs < -20.0 || bs > B.w + 60.0 || bx < -40.0 || bx > B.z + 40.0) continue;
        float val = i == 0 ? u_barV.x : u_barV.y, rz = i == 0 ? u_barV.z : u_barV.w;
        float bf = bx / B.z;
        float fade = clamp(min(bx + 30.0, B.z + 30.0 - bx) / 30.0, 0.0, 1.0);
        float behind = step(0.0, bf) * step(bf, val);
        float lead = clamp(1.0 - (val - bf) * B.z / 260.0, 0.0, 1.0);
        c = track(c, bs, B.w, behind, lead, step(rz, bf) * step(bf, 1.03) * step(rz, 0.999), fade, 0.6 + 0.3 * exp(-pow((bf - 0.5) / 0.45, 2.0)));
        float kk = clamp(floor(bf * 4.0 + 0.5), 0.0, 4.0);
        c = tab(c, bx - B.z * kk / 4.0, bs, -4.0, B.w + 7.0, 4.0, 2.2, kk / 4.0 >= rz - 0.001 && rz < 0.999 ? vec3(0.8, 0.12, 0.12) : vec3(0.78, 0.8, 0.83));
        // the pointer: a small flat blade at the value, its shadow
        for (int j = 0; j < 2; j++) {
            vec2 q = vec2(bx - B.z * val, bs) - (j == 0 ? vec2(4.0, 4.0) : vec2(0.0));
            float t = clamp((q.y + 9.0) / (B.w + 24.0), 0.0, 1.0);
            float d = q.y < -9.0 ? length(q - vec2(0.0, -9.0)) - 5.5 : max(abs(q.x) - mix(5.5, 0.6, t), q.y - B.w - 15.0);
            if (j == 0) c *= 1.0 - 0.5 * smoothstep(5.0, -2.0, d);
            else c = put(c, mix(vec3(0.886, 0.898, 0.922), vec3(0.5, 0.51, 0.55), 0.5 * smoothstep(-2.0, 4.0, q.x)), cov(d));
        }
        // the peak boost: a hollow orange blade at the pull's peak (the same shape), a glow on the rail under it
        if (u_peakA.y >= 0.0 && abs(u_peakA.x - float(i)) < 0.5) {
            vec2 q = vec2(bx - B.z * u_peakA.y, bs);
            float t = clamp((q.y + 9.0) / (B.w + 24.0), 0.0, 1.0);
            float d = q.y < -9.0 ? length(q - vec2(0.0, -9.0)) - 5.5 : max(abs(q.x) - mix(5.5, 0.6, t), q.y - B.w - 15.0);
            c += vec3(1.0, 0.45, 0.1) * exp(-q.x * q.x / 20.0) * step(0.0, bs) * step(bs, B.w) * 0.35;
            c = put(c, vec3(1.0, 0.48, 0.1), cov(abs(d + 0.9) - 0.9));
        }
    }

    // --- the frame lines: a straight run, a bend, a slant; faint at the outer end, brightest from the bend on; a drop
    // shadow; a light core over a darker body
    for (int i = 0; i < 4; i++) {
        vec4 A = u_frame[i * 3], C = u_frame[i * 3 + 1], D = u_frame[i * 3 + 2];
        if (p.y < min(A.y, D.w) - 30.0 || p.y > max(A.y, D.w) + 30.0) continue;
        for (int j = 0; j < 2; j++) {
            vec2 q = p - (j == 0 ? vec2(3.0, 5.0) : vec2(0.0));
            float d = min(segd(q, A.xy, A.zw), segd(q, D.xy, D.zw));
            vec2 m = q - C.xy;
            vec2 e0 = A.zw - C.xy, e1 = D.xy - C.xy;
            if (e0.x * m.y - e0.y * m.x >= 0.0 == e0.x * e1.y - e0.y * e1.x >= 0.0 && m.x * e1.y - m.y * e1.x >= 0.0 == e0.x * e1.y - e0.y * e1.x >= 0.0)
                d = min(d, abs(length(m) - C.z));
            if (j == 0) c *= 1.0 - 0.6 * exp(-max(d - 2.0, 0.0) / 3.5);
            else {
                float run = clamp((q.x - A.x) / (A.z - A.x), 0.0, 1.0);
                float k = 0.12 + 0.88 * pow(run, 1.6);
                if (abs(q.x - A.x) > abs(A.z - A.x)) k = mix(1.0, 0.6, clamp(abs(q.x - A.z) / max(abs(D.z - A.z), 1.0), 0.0, 1.0));
                c = put(c, vec3(0.47, 0.486, 0.525) * k, cov(d - 2.0));
                c = put(c, vec3(0.92, 0.933, 0.96) * k, cov(d - 0.8) * 0.9);
            }
        }
    }

    // --- the tyres round the car (the car is an image over them): blue, red when low, grey without a reading
    for (int k = 0; k < 4; k++) {
        float sx = (k == 0 || k == 2) ? -1.0 : 1.0, sy = k < 2 ? -1.0 : 1.0;
        float st = k == 0 ? u_tyre.x : k == 1 ? u_tyre.y : k == 2 ? u_tyre.z : u_tyre.w;
        vec3 col = st > 1.5 ? vec3(0.88, 0.16, 0.16) : st > 0.5 ? vec3(0.27, 0.59, 1.0) : vec3(0.3, 0.3, 0.33);
        c = put(c, col, cov(rboxd(p, u_car.xy + vec2(sx * u_car.z, sy * u_car.w), vec2(9.0, 24.0), 6.0)));
    }

    // --- the fuel column: bowing a little, a dark track, a green fill with a glow, ticks every quarter reaching left
    {
        float t = (u_fuel.y - p.y) / (u_fuel.y - u_fuel.z);
        if (t > -0.2 && t < 1.1 && p.x > u_fuel.x - 60.0 && p.x < u_fuel.x + 40.0) {
            float tc = clamp(t, 0.0, 1.0);
            float xc = u_fuel.x - 12.0 * sin(3.14159 * tc) - 6.0 * tc;
            float dd = abs(p.x - xc), inCol = step(0.0, t) * step(t, 1.0);
            c *= 1.0 - 0.6 * exp(-max(abs(p.x - xc - 3.0) - 3.5, 0.0) / 4.0) * step(-0.02, t) * step(t, 1.02);
            c = put(c, vec3(0.149, 0.157, 0.18), cov(dd - 3.5) * inCol);
            c = put(c, vec3(0.275, 0.286, 0.314), cov(abs(p.x - xc + 1.5) - 1.0) * inCol);
            float on = inCol * step(t, u_fuel.w);
            c += vec3(0.16, 0.86, 0.31) * 0.35 * exp(-max(dd - 3.5, 0.0) / 6.0) * step(0.0, t) * step(t, u_fuel.w);
            c = put(c, vec3(0.18, 0.78, 0.3), cov(dd - 3.5) * on);
            c = put(c, vec3(0.59, 1.0, 0.67), cov(abs(p.x - xc + 0.5) - 1.0) * on);
            for (int k = 0; k < 5; k++) {
                float tk = float(k) * 0.25, yk = u_fuel.y - (u_fuel.y - u_fuel.z) * tk;
                float xk = u_fuel.x - 12.0 * sin(3.14159 * tk) - 6.0 * tk;
                float rx = k == 0 ? -12.0 : -26.0, lx = k == 0 ? 6.0 : 4.0;
                float al = k == 0 ? 1.0 : pow(clamp((p.x - xk - rx) / -rx, 0.0, 1.0), 1.4);
                c = put(c, vec3(0.92, 0.93, 0.95), cov(abs(p.y - yk) - 1.1) * step(xk + rx, p.x) * step(p.x, xk + lx) * al);
            }
        }
        // the filler side arrow beside the pump icon
        vec2 ar = p - vec2(u_fuel.x + 14.0, u_fuel.y + 32.0);
        c = put(c, vec3(0.92, 0.93, 0.95), cov(max(-ar.x, ar.x * 0.875 + abs(ar.y) - 7.0)));
    }
    // the map window: a rounded rect, see-through, its edge fading into the theme
    float alpha = 1.0;
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5;
        float d = rboxd(p, u_hole.xy + hs, hs, 28.0);
        float inside = 1.0 - smoothstep(-u_holeF, 0.0, d);
        alpha = 1.0 - inside;
        c = mix(c, vec3(0.0), inside);
    }
    gl_FragColor = vec4(c, alpha);
}
`;

const RDASH = `// The Vetro theme in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_vetro.py: a perforated
// metal floor seen low (dots on a perspective grid, lit in front, black in the distance) with the dash's shadows, a soft
// reflection of the dial and the red lines' glow on it; the rev counter in the middle under glass (a raised metal bezel,
// a ladder of ticks with a dot at each thousand, red past the redline, guide lines, two inner rings, a recessed hub, a
// red needle with a glow and a centre cap; the face black, red or yellow by the "vetroDial" setting); see-through navy
// boxes for the speed and the gear; a borderless blue panel on the left, fading into the dial, with four recessed bars;
// the fuel cells under it; a framed glass panel on the right with red lines, the drive mode's stroke and the tyres'
// boxes. All numbers and words are text layers over it.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;       // centre x, y, outer radius (to the bezel's inside), revs 0..1
uniform vec4 u_scale;      // 0 at this angle (deg clockwise from 12 o'clock), sweep deg, thousands, red from 0..1
uniform vec2 u_shift;      // the shift light: count 0..1, flash 0 / 1
uniform float u_dial;      // the face: 0 black, 1 red, 2 yellow
uniform vec4 u_left;       // the left panel: its left end x, top y, bottom y, how far that end bows out
uniform vec4 u_right;      // the right panel: top y, bottom y, its right end's x at the top, at the bottom
uniform vec4 u_bars[4];    // the left bars: x, y, width, value 0..1
uniform vec4 u_fuel;       // the fuel cells: x, y, width, level 0..1
uniform vec4 u_car;        // the tyres: the car's centre x, y, the boxes' x offset, the wheels' y offset
uniform vec4 u_tyre;       // FL, FR, RL, RR: 0 no reading, 1 fine, 2 low
uniform float u_plain;     // 1: no floor (the "Backgrounds" setting off)
uniform vec4 u_hole;       // the Waze map's window in the left panel while it shows: x, y, w, h (w 0: none)
uniform vec4 u_tbox;       // the tyre boxes' half width, half height, the wheels' x offset, the wheels' scale
uniform float u_tune;      // 1: the Tuning panel ("vetroRight"): the tyre boxes are its tiles (u_car / u_tbox), each with a track
uniform vec4 u_tuneV;      // the tiles' tracks: AFR, HPFP, timing, knock retard, 0..1
uniform float u_bright;    // "vetroBright": 1 the brighter look (a lifted face, more sheen, lighter panels, full white)
uniform vec3 u_rev;        // "vetroRev": x 1 the lit ladder (no needle), 0 the needle; y the revs' peak 0..1, z its fade 1..0
uniform float u_peak;      // the peak boost on the first bar, 0..1 (< 0: none; setting "vetroPeak")
uniform float u_hvLie;     // 1: the HV gauge lies down (u_hv.z its length), filled from the left
uniform vec4 u_hv;         // the HV battery gauge (setting "vetroHv"): x, y, height, charge 0..1; x < 0: none

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float segd(vec2 p, vec2 a, vec2 b) {
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
    return length(p - a - ba * h);
}
// the lit ladder's colour at t (0..1 of the scale): cool blue-white, warm white, amber, orange, red
vec3 revCol(float t) {
    vec3 c = mix(vec3(0.45, 0.62, 0.95), vec3(0.85, 0.9, 1.0), smoothstep(0.0, 0.35, t));
    c = mix(c, vec3(1.0, 0.72, 0.3), smoothstep(0.35, 0.62, t));
    c = mix(c, vec3(1.0, 0.4, 0.1), smoothstep(0.62, 0.8, t));
    return mix(c, vec3(1.0, 0.1, 0.07), smoothstep(0.8, 0.92, t));
}

void main() {
    vec2 p = v_uv * u_size;
    vec2 C = u_tach.xy;
    float R = u_tach.z;
    vec2 q = p - C;
    float d = length(q);
    float up = clamp(-q.y / R, -1.0, 1.0);          // 1 at the dial's top, -1 at its foot
    vec3 BLUE = vec3(0.62, 0.70, 0.82);
    vec3 RED = vec3(0.92, 0.10, 0.08);

    // --- the floor: a perforated plate, dots on a perspective grid; lit in a pool in front, black toward the horizon
    float dy = max(p.y - 40.0, 1.0);
    float z = 700.0 / dy;
    vec2 g = vec2((p.x - 960.0) * z / 21.0, z * 24.0);
    vec2 ga = g - floor(g + 0.5), gb = g + 0.5 - floor(g + 1.0);
    vec2 e = dot(ga, ga) < dot(gb, gb) ? ga : gb;
    float r = length(e);
    float foot = max(z / 21.0, 16800.0 / (dy * dy));     // cells per px: past ~0.35 the dots fade to their average
    float aa = max(foot, 0.02);
    float dome = clamp((0.30 - r) / aa, 0.0, 1.0);
    float tone = dome * (0.35 + 0.65 * clamp(1.0 - r * r / 0.09, 0.0, 1.0)) * (0.55 + 0.45 * clamp(-e.y / 0.3, -1.0, 1.0)) + (1.0 - dome) * 0.10;
    tone *= 1.0 - 0.6 * exp(-pow((r - 0.335) / 0.03, 2.0)) * (1.0 - clamp(foot * 3.0, 0.0, 1.0));
    tone = mix(tone, 0.2, clamp((foot - 0.2) / 0.3, 0.0, 1.0));
    float yy = clamp((p.y - 40.0) / 680.0, 0.0, 1.0);
    float pool = pow(yy, 1.3) * exp(-pow((p.x - 960.0) / 1056.0, 2.0) * 1.2);
    float lum = tone * (0.045 + 0.38 * pool) * pow(clamp((p.y - 40.0) / 420.0, 0.0, 1.0), 1.6) * 1.25;
    vec3 c = vec3(0.78, 0.84, 0.95) * lum;
    // the dial's shadow straight down
    c *= 1.0 - 0.7 * exp(-max(length(p - C - vec2(0.0, 16.0)) - R, 0.0) / 30.0) * clamp((q.y + 0.3 * R) / (0.6 * R), 0.0, 1.0);
    c *= 1.0 - u_plain;

    // --- the left panel: borderless, its left end a long bow with round corners; bluish, lighter low on the left
    float lt = u_left.y, lb = u_left.z, mid = (lt + lb) * 0.5, half_ = (lb - lt) * 0.5;
    float tt = clamp((p.y - lt) / (lb - lt), 0.0, 1.0);
    float xl = u_left.x - u_left.w * (1.0 - pow((p.y - mid) / half_, 2.0));
    float dl = max(max(xl - p.x, max(lt - p.y, p.y - lb)), p.x - C.x);
    vec2 cn = vec2(u_left.x + 22.0, clamp(p.y, lt + 22.0, lb - 22.0));
    if (p.x < cn.x && abs(p.y - mid) > half_ - 22.0) dl = max(dl, length(p - cn) - 22.0);
    // its shadow on the floor, straight down
    c *= 1.0 - 0.45 * clamp(1.0 - max(dl - 0.0, 0.0) / 12.0, 0.0, 1.0) * step(lb - 4.0, p.y) * step(d, 9999.0) * step(R + 1.0, d);
    float lin = cov(dl) * step(R + 1.0, d);
    if (lin > 0.0) {
        float k = smoothstep(R + 14.0, R + 54.0, d);
        vec3 pc = mix(vec3(0.085, 0.10, 0.14), vec3(0.13, 0.20, 0.30), clamp(tt / 0.62, 0.0, 1.0));
        pc = mix(pc, vec3(0.06, 0.085, 0.12), clamp((tt - 0.62) / 0.38, 0.0, 1.0));
        pc += vec3(0.03, 0.07, 0.12) * exp(-(pow((p.x - u_left.x - 110.0) / 260.0, 2.0) + pow((p.y - C.y - 0.3 * R) / 150.0, 2.0)));
        pc *= 1.0 - 0.45 * clamp((p.x - xl) / 460.0, 0.0, 1.0);
        c = put(c, pc * (1.0 + 0.35 * u_bright), lin * (0.35 + 0.6 * k));
        // the dark ring it ends against at the dial, a fine line at its edge
        c = put(c, vec3(0.012, 0.018, 0.03), lin * clamp(1.0 - (d - R - 34.0) / 16.0, 0.0, 1.0) * 0.92);
        c = put(c, vec3(0.45, 0.52, 0.62), lin * cov(abs(d - R - 40.0) - 0.6) * 0.35);
        // light borders in places: down the bowed end (brightest a little low), along the top and the foot from the left
        float wl = (0.25 + 0.75 * exp(-pow((tt - 0.6) / 0.3, 2.0))) * step(p.x, u_left.x + 30.0);
        float wt = max(cov(abs(p.y - lt) - 0.8) * clamp(1.0 - (p.x - u_left.x) / 300.0, 0.0, 1.0) * 0.55,
                       cov(abs(p.y - lb) - 0.8) * clamp(1.0 - (p.x - u_left.x) / 460.0, 0.0, 1.0) * 0.75);
        c = put(c, BLUE, max(cov(abs(dl + 0.8) - 0.7) * wl, wt) * 0.85);
    }

    // --- the fuel: slanted cells filled amber (a yellow lower edge), a dark track, a slanted yellow stroke at its end
    vec4 F = u_fuel;
    float fy = (p.y - F.y) / 24.0;                      // the track 24 px tall
    if (fy > -0.4 && fy < 1.4 && p.x > F.x - 10.0 && p.x < F.x + F.z + 34.0) {
        float rel = p.x - F.x - 7.0 * (1.0 - fy);
        float inT = step(0.0, rel) * step(rel, F.z) * step(0.0, fy) * step(fy, 1.0);
        c = put(c, vec3(0.10, 0.14, 0.21), inT * 0.9);
        c = put(c, vec3(0.45, 0.52, 0.64), inT * (1.0 - step(1.3, rel) * step(rel, F.z - 1.3) * step(1.3 / 24.0, fy) * step(fy, 1.0 - 1.3 / 24.0)) * 0.7);
        float cell = inT * step(2.6, mod(rel, F.z / 10.0)) * step(rel, F.w * F.z) * step(2.5 / 24.0, fy) * step(fy, 21.5 / 24.0);
        vec3 amb = F.w < 0.12 ? vec3(0.95, 0.16, 0.10) : vec3(0.98, 0.42 + 0.30 * fy, 0.05 + 0.05 * fy);
        c = put(c, amb, cell);
        c = put(c, vec3(1.0, 0.85, 0.2), cell * step(18.0 / 24.0, fy) * 0.8);
        float sx = p.x - (F.x + F.z + 12.0) - 0.55 * (p.y - F.y + 6.0);
        c = put(c, vec3(1.0, 0.86, 0.15), cov(abs(sx) - 1.3) * step(-6.0, p.y - F.y) * step(p.y - F.y, 30.0));
    }

    // --- the HV battery (a plug-in hybrid's charge): a tall recessed track left of the panel, filled from the foot in
    //     cyan with a glow at the top (its battery icon and numbers are layers over it)
    // lying down (u_hvLie): z long and 15 px thick, filled from the left (above the panel while the map shows)
    float hz = u_hv.z;
    vec2 hp = p - u_hv.xy;
    if (u_hvLie > 0.5) hp = vec2(hp.y * 2.0, hz - hp.x);
    if (u_hv.x > 0.0 && hp.x > -2.0 && hp.x < 32.0 && hp.y > -2.0 && hp.y < hz + 12.0) {
        float bd = max(abs(hp.x - 15.0) - 15.0, abs(hp.y - hz * 0.5) - hz * 0.5);
        float pos = 1.0 - hp.y / hz;
        vec3 hcl = mix(vec3(0.008, 0.012, 0.02), vec3(0.32, 0.86, 0.99) * (0.85 + 0.15 * sin(hp.x * 0.1047)),
                       step(pos, u_hv.w) * step(4.0, hp.x) * step(hp.x, 27.0) * step(hp.y, hz - 3.0));
        hcl += vec3(0.2, 0.7, 1.0) * exp(-pow((pos - u_hv.w) * hz / 5.0, 2.0)) * 0.3;
        hcl *= 1.0 - 0.75 * clamp(1.0 - min(hp.y - 3.0, hp.x - 2.0) / 4.0, 0.0, 1.0);
        c *= 1.0 - 0.4 * step(0.0, bd) * step(hz, hp.y) * (1.0 - u_hvLie);
        c = put(c, hcl, cov(bd));
        c = put(c, BLUE * 0.85, cov(abs(bd) - 0.6) * step(15.0, hp.x + max(hp.y - hz + 15.0, 0.0)) * 0.7);
    }

    // --- the right panel: navy glass framed by fine light lines, a darker ring band round the dial, red lines along the
    //     top (from the dial out, fading) and the foot (round the corner and up the right end), the mode's slanted stroke
    float rt = u_right.x, rb = u_right.y;
    float xr = mix(u_right.z, u_right.w, (p.y - rt) / (rb - rt));
    float BAND = R + 36.0;
    if (p.x > C.x && p.y > rt - 20.0 && p.y < rb + 40.0) {
        float inP = step(rt, p.y) * step(p.y, rb) * step(BAND, d) * step(p.x, xr);
        c *= 1.0 - 0.5 * exp(-max(p.y - rb, 0.0) / 10.0) * step(rb, p.y) * step(BAND, d) * step(p.x, xr);
        float tr = clamp((p.y - rt) / (rb - rt), 0.0, 1.0);
        vec3 gc = vec3(0.035 + 0.03 * (1.0 - tr), 0.06 + 0.045 * (1.0 - tr), 0.10 + 0.07 * (1.0 - tr));
        c = put(c, gc * (1.0 + 0.35 * u_bright), inP * 0.82);
        float inB = step(R + 2.0, d) * step(d, BAND) * step(rt, p.y) * step(p.y, rb) * step(C.x + 0.25 * R, p.x);
        c = put(c, vec3(0.02, 0.035, 0.06), inB * 0.7);
        float ok = step(rt, p.y) * step(p.y, rb) * step(C.x + 0.25 * R, p.x);
        c = put(c, vec3(0.55, 0.62, 0.72), (cov(abs(d - BAND) - 0.8) * 0.55 + cov(abs(d - R - 6.0) - 0.8) * 0.25) * ok);
        c = put(c, vec3(0.55, 0.62, 0.72), cov(abs(p.x - xr) - 0.8) * step(rt, p.y) * step(p.y, rb) * 0.45);
        c = put(c, vec3(0.70, 0.76, 0.86), cov(abs(p.y - rt) - 0.7) * step(BAND, d) * step(p.x, xr) * 0.6);
        float yl = rt + 34.0;
        float m = cov(abs(p.y - yl) - 1.1) * step(R + 4.0, d) * clamp((1760.0 - p.x) / 420.0, 0.0, 1.0);
        float m2 = max(cov(abs(p.y - rb + 2.0) - 1.3) * step(R + 4.0, d) * step(p.x, xr - 6.0) * clamp((p.x - C.x - 0.5 * R) / 300.0, 0.0, 1.0),
                       cov(abs(p.x - xr + 4.0) - 1.3) * step(rb - 200.0, p.y) * step(p.y, rb - 2.0) * clamp((p.y - rb + 200.0) / 160.0, 0.0, 1.0));
        c = put(c, RED, max(m, m2));
        c += RED * 0.5 * (exp(-pow((p.y - yl) / 3.5, 2.0)) * step(R + 4.0, d) * clamp((1760.0 - p.x) / 420.0, 0.0, 1.0) * 0.4
                          + exp(-max(p.y - rb, 0.0) / 14.0) * step(rb, p.y) * step(p.x, xr) * clamp((p.x - C.x - 0.5 * R) / 300.0, 0.0, 1.0) * 0.35);
        float tx = C.x + sqrt(max(pow(BAND + 6.0, 2.0) - pow(rt + 18.0 - C.y, 2.0), 0.0)) + 10.0;
        c = put(c, vec3(1.0, 0.70, 0.17), cov(abs((p.x - tx - 2.5) - 0.48 * (p.y - rt - 6.0)) - 2.0) * step(rt + 6.0, p.y) * step(p.y, yl - 6.0));
        // the tyres: a box each out to the side (a bright edge toward the car), a leader to its wheel, the wheel outlined
        // green (fine) or red (low) beside the body
        for (int i = 0; i < 4; i++) {
            float sx_ = (i == 0 || i == 2) ? -1.0 : 1.0, sy_ = i < 2 ? -1.0 : 1.0;
            float st = i == 0 ? u_tyre.x : i == 1 ? u_tyre.y : i == 2 ? u_tyre.z : u_tyre.w;
            vec2 wc = u_car.xy + vec2(sx_ * u_tbox.z, sy_ * u_car.w);
            vec2 bc = vec2(u_car.x + sx_ * u_car.z, wc.y);
            float bd = rbox(p, bc, u_tbox.xy, 6.0);
            c = put(c, vec3(0.03, 0.063, 0.118), cov(bd));
            c = put(c, vec3(0.27, 0.35, 0.47), cov(abs(bd) - 0.6));
            float bx = bc.x - sx_ * (u_tbox.x - 1.0);
            c = put(c, vec3(0.78, 0.82, 0.88), cov(abs(p.x - bx) - 0.8) * step(abs(p.y - bc.y), u_tbox.y - 8.0));
            if (u_tune > 0.5) {                   // the Tuning tiles: a dark track filled to its value, no wheel
                float f = i == 0 ? u_tuneV.x : i == 1 ? u_tuneV.y : i == 2 ? u_tuneV.z : u_tuneV.w;
                vec2 q = (p - bc + vec2(u_tbox.x - 18.0, -u_tbox.y + 36.0)) / vec2(2.0 * u_tbox.x - 36.0, 16.0);
                float inT = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
                c = put(c, mix(vec3(0.01, 0.015, 0.025), i == 3 ? vec3(1.0, 0.55, 0.2) : vec3(0.86, 0.91, 1.0), step(q.x, f) * step(0.2, q.y) * step(q.y, 0.8)), inT);
                continue;
            }
            c = put(c, vec3(0.47, 0.59, 0.75), cov(abs(p.y - wc.y) - 0.6) * step(min(bx, wc.x - sx_ * 12.0), p.x) * step(p.x, max(bx, wc.x - sx_ * 12.0)));
            vec3 wcol = st > 1.5 ? vec3(0.92, 0.2, 0.16) : st > 0.5 ? vec3(0.31, 0.86, 0.47) : vec3(0.35, 0.38, 0.44);
            c = put(c, wcol, cov(abs(rbox(p, wc, vec2(9.0, 22.0) * u_tbox.w, 5.0)) - 1.0));
        }
    }

    // --- the bars (in the left panel; two under the car while the map shows): recessed tracks (an inset shadow along their top and left, a light lip along the foot and the
    //     right end), a crisp light fill from the left, a blue start, a small red mark at the end
    for (int i = 0; i < 4; i++) {
        vec4 B = u_bars[i];
        vec2 bh = vec2(B.z * 0.5, 13.0), bc = B.xy + bh;
        float bd = rbox(p, bc, bh, 4.0);
        if (bd > 3.0) continue;
        float m = cov(bd);
        vec3 bcol = vec3(0.008, 0.012, 0.02);
        float pos = (p.x - B.x) / B.z;
        float fl = step(pos, B.w) * step(B.y + 4.0, p.y) * step(p.y, B.y + 23.0) * step(B.x + 3.0, p.x);
        bcol = mix(bcol, vec3(0.86, 0.91, 1.0) * (0.95 - 0.2 * clamp((B.y + 9.0 - p.y) / 5.0, 0.0, 1.0)) * clamp(1.0 - (B.w - pos) * 1.2, 0.82, 1.0), fl);
        bcol = mix(bcol, vec3(0.30, 0.50, 1.0), clamp(1.0 - (p.x - B.x) / 40.0, 0.0, 1.0) * 0.55);
        bcol = mix(bcol, vec3(0.85, 0.12, 0.10), step(B.x + B.z - 18.0, p.x) * step(p.x, B.x + B.z - 4.0) * step(B.y + 19.0, p.y) * step(p.y, B.y + 22.0));
        bcol *= 1.0 - 0.75 * clamp(1.0 - min(p.y - B.y - 3.0, p.x - B.x - 2.0) / 4.0, 0.0, 1.0);
        c = put(c, bcol, m);
        c = put(c, BLUE * 0.85, cov(abs(p.y - B.y - 26.0) - 0.7) * step(B.x + 4.0, p.x) * step(p.x, B.x + B.z - 4.0) * 0.75);
        c = put(c, BLUE * 0.85, cov(abs(p.x - B.x - B.z) - 0.6) * step(B.y + 4.0, p.y) * step(p.y, B.y + 22.0) * 0.4);
        c = put(c, vec3(0.0), cov(abs(p.y - B.y) - 0.7) * step(B.x + 4.0, p.x) * step(p.x, B.x + B.z - 4.0) * 0.7);
        // the peak: an amber line across the first bar with a soft glow and a small arrow over it
        if (i == 0 && u_peak >= 0.0) {
            float px = p.x - B.x - u_peak * B.z, py = p.y - B.y;
            c += vec3(1.0, 0.6, 0.15) * exp(-px * px / 18.0) * step(abs(py - 13.0), 12.0) * 0.4;
            c = put(c, vec3(1.0, 0.73, 0.24), cov(abs(px) - 1.2) * step(abs(py - 13.0), 11.0) + cov(max(abs(px) - (py + 6.0), abs(py + 3.5) - 2.5)));
        }
    }

    // --- the dial
    if (d < R + 10.0) {
        float a = degrees(atan(q.x, -q.y));
        float k = mod(a - u_scale.x + 720.0, 360.0) / u_scale.y * u_scale.z;      // thousands round the scale
        bool onScale = k <= u_scale.z + 0.02;
        float redK = u_scale.w * u_scale.z;
        float pxk = R * radians(u_scale.y) / u_scale.z;                            // px per thousand at the rim
        // the face: black, faintly lighter toward the rim; red or yellow from the inner ring out, lit from above
        float fv = 0.018 + 0.05 * pow(clamp((d / R - 0.5) / 0.5, 0.0, 1.0), 2.0) + u_bright * (0.035 + 0.05 * exp(-pow(d / (0.75 * R), 2.0)));
        vec3 fc = vec3(fv, fv, fv * 1.08);
        vec3 FC = u_dial > 1.5 ? vec3(0.96, 0.74, 0.04) : vec3(0.62, 0.04, 0.03);
        fc = mix(fc, FC * (0.78 + 0.28 * up - 0.18 * clamp((d / R - 0.75) / 0.25, 0.0, 1.0)), step(0.5, u_dial) * clamp(d - 0.5 * R + 0.5, 0.0, 1.0));
        // the shift light: the face warms red over the count-in and glows while it flashes
        fc = mix(fc, vec3(0.75, 0.05, 0.04), (0.18 * u_shift.x * (1.0 - u_shift.y) + 0.5 * u_shift.y) * clamp((d - 0.5 * R) / (0.4 * R), 0.0, 1.0));
        vec3 col = fc;
        // the hub: dark charcoal, recessed (a shadow inside its edge, deepest under its top), a fine grey edge
        float HUB = 0.43 * R;
        col = mix(col, vec3(0.040, 0.043, 0.052) * (1.0 + 0.6 * u_bright), cov(d - HUB));
        col *= 1.0 - pow(clamp(1.0 - (HUB - d) / 34.0, 0.0, 1.0), 1.6) * step(d, HUB) * (0.55 + 0.35 * clamp(up / 0.43, 0.0, 1.0));
        vec3 ink = u_dial > 1.5 ? vec3(0.59, 0.44, 0.04) : u_dial > 0.5 ? vec3(0.37, 0.04, 0.03) : vec3(0.20, 0.21, 0.235);
        col += vec3(0.18 + 0.2 * clamp(up, 0.0, 1.0)) * cov(abs(d - HUB) - 0.6);
        col += vec3(0.9, 0.93, 1.0) * (0.16 + 0.14 * clamp(up, 0.0, 1.0)) * cov(abs(d - 0.5 * R) - 0.6);
        // the guide lines, level and upright through the centre, between the inner ring and the ticks
        float gld = min(abs(q.y), abs(q.x));
        col = mix(col, ink, cov(gld - 0.6) * step(HUB + 2.0, d) * step(d, R - 27.0) * step(-0.5, -q.x * 0.0 + 1.0));
        // the ticks: two fine rings with rungs every 100 rpm between them, a dot on the inner one at each thousand
        vec3 tick = u_dial > 1.5 ? vec3(0.16) : vec3(0.77, 0.78, 0.82);
        vec3 tickR = u_dial > 0.5 && u_dial < 1.5 ? vec3(0.08, 0.016, 0.016) : vec3(0.92, 0.14, 0.12);
        // the red zone fades in from 6500 to 85 % at 7000, to full at the top: almost solid from 7 to 8
        float rz = 0.85 * smoothstep(6.5, 7.0, k) + 0.15 * clamp(k - 7.0, 0.0, 1.0);
        float ro = R - 7.0, ri = R - 26.0;
        float inL = float(onScale) * step(ri, d) * step(d, ro);
        float lit = u_rev.x * step(k, u_tach.w * u_scale.z) * inL;            // the lit ladder: up to the revs
        float lead = clamp(1.0 - (u_tach.w * u_scale.z - k) / 3.0, 0.0, 1.0);
        vec3 tc = mix(tick, tickR, rz) * (1.0 - 0.45 * u_rev.x * (1.0 - lit));     // the unlit ladder dimmer with it
        float rng = min(abs(d - ro) - 0.85, abs(d - ri) - 0.75);
        float rung = abs(fract(k * 10.0 + 0.5) - 0.5) / 10.0 * pxk * (d / R) - 0.75;
        float lad = onScale ? min(rng, max(rung, max(ri - d, d - ro))) : 99.0;
        col = mix(col, tc, cov(lad));
        col = mix(col, tickR, rz * inL * 0.92 * (1.0 - lit));
        // the lit ladder: the band filled in the revs' colour, brightest at the value, a white-hot tip, an orange glow
        // spilling inward; red and bright while the shift light flashes
        vec3 rc = mix(revCol(k / u_scale.z), vec3(1.0, 0.12, 0.08), u_shift.y);
        col = mix(col, rc * (1.0 + 0.6 * u_shift.y), lit * (0.55 + 0.45 * max(lead, u_shift.y)));
        float tipd = (k - u_tach.w * u_scale.z) * pxk * (d / R);
        col += u_rev.x * float(onScale) * (vec3(1.0) * exp(-tipd * tipd / 4.0) * 0.9 * step(ri - 4.0, d) * step(d, ro + 4.0)
               + mix(rc, vec3(1.0, 0.45, 0.12), 0.5) * exp(-max(ri - d, 0.0) / 16.0) * step(d, ri) * step(ri - 60.0, d)
                 * step(k, u_tach.w * u_scale.z) * lead * 0.6);
        // the revs' peak after a pull: a thin bright mark on the ladder, fading out
        float pkd = (k - u_rev.y * u_scale.z) * pxk * (d / R);
        col = mix(col, vec3(1.0, 0.92, 0.85), clamp(1.6 - abs(pkd), 0.0, 1.0) * inL * u_rev.z * u_rev.x);
        col += vec3(1.0, 0.5, 0.2) * exp(-pkd * pkd / 18.0) * inL * u_rev.z * u_rev.x * 0.5;
        float kk = floor(k + 0.5);
        float ak = radians(u_scale.x + u_scale.y * kk / u_scale.z);
        vec2 dot_ = C + ri * vec2(sin(ak), -cos(ak));
        col = mix(col, kk > 7.5 ? tickR : (u_dial > 1.5 ? vec3(0.1) : vec3(0.94, 0.95, 0.97)), cov(length(p - dot_) - 2.6) * step(kk, u_scale.z + 0.01));
        // the shift light on the ladder (needle): the ticks glow red while it flashes
        col = mix(col, vec3(1.0, 0.2, 0.15), cov(lad) * u_shift.y);
        // (the needle and its cap are a layer of their own over the numbers: rneedle)
        // the speed and gear boxes: navy glass (the face through it), round corners at the left, a bright border along
        // the curved right end, dim on the top and left
        for (int i = 0; i < 2; i++) {
            float y0 = C.y + (i == 0 ? -0.27 : 0.115) * R, y1 = C.y + (i == 0 ? 0.085 : 0.62) * R;
            float rr = R - (i == 0 ? 25.0 : 34.0);
            float bd = max(max(C.x - 1.0 - p.x, max(y0 - p.y, p.y - y1)), d - rr);
            vec2 cc = vec2(C.x + 8.0, clamp(p.y, y0 + 9.0, y1 - 9.0));
            if (p.x < cc.x && (p.y < y0 + 9.0 || p.y > y1 - 9.0)) bd = max(bd, length(p - cc) - 9.0);
            float bt = clamp((p.y - y0) / (y1 - y0), 0.0, 1.0);
            vec3 tint = mix(i == 0 ? vec3(0.06, 0.10, 0.17) : vec3(0.075, 0.11, 0.17), vec3(0.03, 0.055, 0.10), bt);
            tint += vec3(0.6, 0.85, 1.0) * 0.045 * exp(-pow(((p.x - C.x) * 0.35 + (p.y - y0)) / (y1 - y0) - 0.55, 2.0) / 0.048);
            col = mix(col, tint * (1.0 + 0.35 * u_bright), cov(bd) * 0.72);
            float edgeR = cov(abs(d - rr + 1.5) - 1.3) * step(y0 + 2.0, p.y) * step(p.y, y1 - 2.0) * step(C.x, p.x) * (0.35 + 0.65 * clamp(min(p.y - y0, y1 - p.y) / 14.0, 0.0, 1.0));
            // with the lit ladder, the right edges take the revs' colour as they climb
            vec3 ec = mix(vec3(0.80, 0.84, 0.90), revCol(u_tach.w), u_rev.x * smoothstep(0.45, 0.8, u_tach.w));
            col = mix(col, ec, edgeR * (i == 0 ? 0.95 : 0.9));
            float dim = max(cov(abs(p.y - y0 - 0.6) - 0.6) * 0.55, cov(abs(p.x - C.x + 0.4) - 0.6) * 0.35) * cov(bd);
            col = mix(col, vec3(0.35, 0.42, 0.52), dim * 0.5 * (1.0 - edgeR));
        }
        // the glass over it all: a faint diagonal sheen from the top left, a soft arc under the bezel's top, the lower
        // right a touch darker
        float u_ = (q.x + q.y) / R;
        col *= 1.0 - clamp(u_, 0.0, 1.4) * 0.12;
        col += vec3(0.85, 0.9, 1.0) * (1.0 + 1.2 * u_bright) * (exp(-pow((u_ + 0.55) / 0.22, 2.0)) * 0.055 + exp(-pow((u_ + 0.95) / 0.08, 2.0)) * 0.03);
        // the bezel's shadow inside, deepest under its top
        col *= 1.0 - pow(clamp(1.0 - (R - 4.0 - d) / 16.0, 0.0, 1.0), 2.0) * (0.35 + 0.45 * clamp(up, 0.0, 1.0));
        c = mix(c, col, cov(d - R + 4.0));
        // the bezel: a rounded metal ring lit from above, a bright lip outside, dark inside; red while the light flashes
        float qb = clamp((d - R + 4.0) / 10.0, 0.0, 1.0);
        float crown = sin(qb * 3.14159);
        vec3 metal = vec3(0.92, 0.94, 1.0) * (0.10 + 0.20 * crown + 0.30 * clamp(up, 0.0, 1.0) * crown + 0.06 * up);
        metal = mix(metal, vec3(0.95, 0.15, 0.1) * (0.4 + 0.6 * crown), u_shift.y * 0.8);
        c = mix(c, metal, cov(abs(d - R - 1.0) - 5.0));
        c += vec3(0.10 + 0.35 * clamp(up, 0.0, 1.0)) * cov(abs(d - R - 5.2) - 0.5);
        c *= 1.0 - 0.6 * cov(abs(d - R + 3.4) - 0.5);
    }

    // the map's window: see-through in the left panel (the map is a layer under this one), its left end bowed and round,
    // fading out toward the dial; its lower part a little darker
    float ma = 0.0, mf = 1.0;
    if (u_hole.z > 0.0) {
        // its left end follows the panel's bow, 12 px in (so it keeps the panel's round corners), top and bottom straight
        float hd = max(abs(p.y - u_hole.y - u_hole.w * 0.5) - u_hole.w * 0.5, dl + 12.0);
        ma = cov(hd) * cov(dl) * pow(clamp((d - R - 20.0) / 90.0, 0.0, 1.0), 1.2);
        mf = 1.0 - 0.45 * clamp((p.y - u_hole.y - 0.55 * u_hole.w) / (0.45 * u_hole.w), 0.0, 1.0);
    }
    float al = 1.0 - ma * mf;
    gl_FragColor = vec4(clamp(c, 0.0, 0.965 + 0.035 * u_bright) * (1.0 - ma) / max(al, 0.001), al);
}
`;

const RNEEDLE = `// Vetro's needle on a layer of its own (over the rev counter's numbers): a soft glow along it, its shadow, the blade
// with a bright core, the centre cap; the rest see-through. The layer is the dial's square. highp where the GPU has
// it: the blade's squared length (288 px: 82944) is past mediump's range on the car (fp16, 65504), and drew nothing.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;       // centre x, y (in this layer), radius, revs 0..1
uniform vec2 u_sweep;      // 0 at this angle (deg clockwise from 12 o'clock), sweep deg
uniform vec3 u_col;        // the blade's colour (red; white on the red face)
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float segd(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a; float h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0); return length(p - a - ba * h); }
void main() {
    vec2 p = v_uv * u_size, C = u_tach.xy;
    float R = u_tach.z, d = length(p - C);
    float an = radians(u_sweep.x + u_sweep.y * u_tach.w);
    vec2 un = vec2(sin(an), -cos(an));
    vec2 n0 = C + un * 0.04 * R, n1 = C + un * (R - 12.0);
    float t = clamp(dot(p - n0, un) / (R - 12.0 - 0.04 * R), 0.0, 1.0);
    float nd = segd(p, n0, n1) - mix(3.5, 1.2, t);
    float sd = segd(p - vec2(4.0), n0, n1) - 3.0;
    // shadow, glow, blade, core
    vec4 o = vec4(0.0, 0.0, 0.0, 0.6 * cov(sd) * step(36.0, d));
    float g = exp(-pow(max(nd, 0.0) / 6.0, 2.0)) * 0.45 * (1.0 - cov(nd));
    o = vec4(mix(o.rgb, u_col, g / max(o.a + g, 0.001)), max(o.a, g));
    o = mix(o, vec4(u_col, 1.0), cov(nd));
    o = mix(o, vec4(mix(u_col, vec3(1.0), 0.45), 1.0), cov(segd(p, n0 + un * 6.0, n1 - un * 8.0) - 0.4) * 0.8);
    // the cap: its shadow, a dark disc lit at the top, a grey edge, a red ring, a dark centre
    o = mix(o, vec4(0.0, 0.0, 0.0, 1.0), 0.6 * cov(length(p - C - vec2(0.0, 5.0)) - 26.0) * step(22.0, d) * (1.0 - o.a));
    float cd = d - 22.0;
    o = mix(o, vec4(vec3(0.07 + 0.12 * clamp(1.0 - length(p - C + vec2(0.0, 6.0)) / 22.0, 0.0, 1.0)), 1.0), cov(cd));
    o = mix(o, vec4(0.47, 0.49, 0.53, 1.0), cov(abs(cd) - 0.7));
    o = mix(o, vec4(0.78, 0.12, 0.09, 1.0), cov(abs(d - 11.0) - 1.0));
    o = mix(o, vec4(0.03, 0.03, 0.03, 1.0), cov(d - 5.0));
    gl_FragColor = o;
}
`;

const HFLOOR = `// The Hexa theme's backdrop in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_hexa.py: a
// floor of raised hex tiles seen low (each tile's back edges lit cyan, its front edges in shadow, lit in a pool low in
// the middle), a black well under the rev arc behind the gear and the speed, dark pockets for "RPM x 1000", two thin
// glass plates, and the eight glass gauge panels (cyan frames, an amber or red frame on a warning) with the power,
// torque and fuel bars. The rev arc and all text are layers over it. The Waze map shows through the well (u_hole).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_pv[24];     // the panels: 8 x 6 corners, two to a vec4 (x, y, x, y), in this layer's px
uniform float u_warn[8];   // per panel: 0 fine (cyan), 1 warning (amber), 2 alarm (red)
uniform vec4 u_bars;       // power, torque, fuel 0..1; w unused
uniform vec4 u_barAt[3];   // the power and torque tick bars' left x, middle y, ticks; the fuel bar's x, y, w, h
uniform vec4 u_arc;        // the rev arc's centre x, y, its inner edge's radius, the well's foot y
uniform vec4 u_hole;       // the map's window while it shows (w 0: none)

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float segd(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a; float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0); return length(p - a - ba * h); }
// one polygon edge: the distance so far (min) and the inside test (crossings)
void edge(vec2 p, vec2 a, vec2 b, inout float d, inout float s) {
    d = min(d, segd(p, a, b));
    if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) s = -s;
}

void main() {
    vec2 p = v_uv * u_size;
    // --- the floor: raised flat-top hexes on a plane, horizon at y 250
    float dy = max(p.y - 250.0, 1.0);
    float sc = dy / 300.0;
    vec2 F = vec2((p.x - 960.0) / sc, 300000.0 / dy);
    float HR = 96.0;
    float qa = (2.0 / 3.0 * F.x) / HR, ra = (-1.0 / 3.0 * F.x + 0.57735 * F.y) / HR, ya = -qa - ra;
    vec3 rc = floor(vec3(qa, ya, ra) + 0.5), df = abs(rc - vec3(qa, ya, ra));
    if (df.x > df.y && df.x > df.z) rc.x = -rc.y - rc.z; else if (df.y <= df.z) rc.z = -rc.x - rc.y;
    vec2 hp = F - vec2(HR * 1.5 * rc.x, HR * 1.7320508 * (rc.z + rc.x * 0.5));
    float h = HR * 0.8660254;
    float etb = abs(hp.y), esd = 0.866 * abs(hp.x) + 0.5 * abs(hp.y);
    float d = max(etb, esd) - h + 3.8;
    float ny = etb >= esd ? sign(hp.y) : 0.5 * sign(hp.y);
    float dpx = d * sc * (etb >= esd ? 0.45 : 0.926);
    float light = (exp(-pow((p.x - 960.0) / 760.0, 2.0) - pow((p.y - 660.0) / 230.0, 2.0)) * 1.1 + 0.22)
        * pow(clamp((p.y - 372.0) / 110.0, 0.0, 1.0), 1.3) * clamp(1.0 - abs(p.x - 960.0) / 1100.0, 0.25, 1.0);
    float tile = clamp(-dpx / 1.2, 0.0, 1.0);
    float bev = clamp(1.0 + d / 10.0, 0.0, 1.0) * step(d, 0.0);
    float gy = clamp(hp.y / h, -1.0, 1.0);
    vec3 col = vec3(0.047, 0.11, 0.204) * (0.7 + 0.45 * gy);
    col += vec3(0.04, 0.176, 0.353) * exp(-max(h - 3.8 - hp.y, 0.0) * sc / 26.0) * step(0.0, gy);
    col += clamp(ny, 0.0, 1.0) * bev * vec3(0.22, 0.77, 1.29);
    col *= 1.0 - clamp(-ny, 0.0, 1.0) * bev * 0.75;
    float rim = exp(-pow((dpx + 1.2) / 1.3, 2.0)) * step(0.0, ny) * (0.65 + 0.35 * clamp(ny, 0.0, 1.0));
    float rimG = exp(-pow((dpx + 1.2) / 6.0, 2.0)) * step(0.0, ny) * 0.35;
    col += rim * vec3(0.75, 1.35, 1.6) + rimG * vec3(0.2, 0.6, 1.0);
    col = mix(vec3(0.008, 0.024, 0.055), col, tile) * light;
    vec3 sky = vec3(0.016, 0.031, 0.059) + vec3(0.016, 0.055, 0.118) * exp(-pow((p.x - 960.0) / 700.0, 2.0) - pow((p.y - 430.0) / 160.0, 2.0));
    float fb = clamp((p.y - 372.0) / 60.0, 0.0, 1.0);
    vec3 c = (col + sky * 0.35) * fb + sky * (1.0 - fb);

    // --- the black well: inside the arc down past the numbers, behind the speed, and the two pockets
    float rin = length(p - u_arc.xy);
    float inside = clamp((u_arc.z - 6.0 - rin) / 40.0, 0.0, 1.0) * clamp((u_arc.w - p.y) / 70.0, 0.0, 1.0);
    float fade = pow(clamp(1.45 - abs(p.x - 960.0) / 300.0, 0.0, 1.0), 0.7) * (1.0 - 0.75 * clamp((p.y - 535.0) / 100.0, 0.0, 1.0)) * clamp((p.y - 445.0) / 20.0, 0.0, 1.0);
    vec2 pk = vec2(abs(p.x - 960.0) - 292.0, p.y - 517.0);
    float pocket = exp(-pow(pk.x / 170.0, 4.0) - pow(pk.y / 30.0, 4.0));
    c *= 1.0 - clamp(max(max(inside, fade), pocket * 0.95) * 0.97, 0.0, 1.0);

    // the thin glass plates over the pockets: a level lit top edge, a short slant in
    float ax = abs(p.x - 960.0), keep = 0.0;     // keep: the plates and lines stay over the map
    float nm = step(u_hole.z, 0.0);              // 0 while the map shows: the plates and the gear's line step aside
    float xin = 225.0 - (p.y - 469.0) * 40.0 / 18.0;
    if (p.y > 469.0 && p.y < 487.0 && ax > xin && ax < 560.0 - (p.y - 469.0) * 30.0 / 18.0) {
        float f = (p.y - 469.0) / 18.0;
        c = mix(c, mix(vec3(0.118, 0.282, 0.47), vec3(0.02, 0.047, 0.094), f), 0.55 * nm);
        keep = nm;
    }
    c *= 1.0 - 0.6 * nm * exp(-pow((p.y - 493.0) / 8.0, 2.0)) * step(200.0, ax) * step(ax, 540.0);
    float pe = min(segd(vec2(ax, p.y), vec2(225.0, 469.0), vec2(560.0, 469.0)), segd(vec2(ax, p.y), vec2(225.0, 469.0), vec2(185.0, 487.0)) + 0.6);
    c += (vec3(0.67, 0.88, 1.0) * cov(pe - 1.0) * 0.9 + vec3(0.27, 0.67, 1.0) * exp(-pe / 5.0) * 0.35) * nm;
    keep = max(keep, cov(pe - 2.0) * nm);
    // the faint horizon under the gear, the bright bar low in the middle
    float hz = cov(abs(p.y - 462.0) - 0.75) * step(abs(p.x - 960.0), 140.0) * nm;
    c += vec3(0.47, 0.75, 1.0) * hz * 0.43;
    keep = max(keep, hz);
    float bb = segd(p, vec2(620.0, 652.0), vec2(1300.0, 652.0));
    c += vec3(0.67, 0.88, 1.0) * cov(bb - 1.5) + vec3(0.24, 0.63, 1.0) * exp(-bb / 8.0) * 0.6;

    // --- the panels: a soft shadow, the dark glass, a fine inner frame, the glowing frame
    if (abs(p.x - 960.0) > 440.0) {
        bool rt = p.x > 960.0;
        for (int i = 0; i < 4; i++) {
            vec4 a = rt ? u_pv[12 + i * 3] : u_pv[i * 3], b = rt ? u_pv[13 + i * 3] : u_pv[i * 3 + 1], e = rt ? u_pv[14 + i * 3] : u_pv[i * 3 + 2];
            float y0 = min(min(a.y, b.y), e.y), y1 = max(max(a.w, b.w), e.w);
            if (a.x < 0.0 || p.y < y0 - 24.0 || p.y > y1 + 30.0) continue;
            float pd = 1e5, ps = 1.0;
            edge(p, a.xy, a.zw, pd, ps); edge(p, a.zw, b.xy, pd, ps); edge(p, b.xy, b.zw, pd, ps);
            edge(p, b.zw, e.xy, pd, ps); edge(p, e.xy, e.zw, pd, ps); edge(p, e.zw, a.xy, pd, ps);
            pd *= ps;
            // its shadow on the floor under it, the dark glass (lighter at the top), a fine inner frame, the glowing frame
            c *= 1.0 - 0.6 * exp(-max(pd, 0.0) / 10.0) * clamp((p.y - y1 + 10.0) / 10.0, 0.0, 1.0) * step(0.0, pd);
            float f = pow(clamp((p.y - y0) / max(y1 - y0, 1.0), 0.0, 1.0), 0.7);
            c = put(c, mix(vec3(0.059, 0.11, 0.173), vec3(0.016, 0.031, 0.055), f), cov(pd) * 0.92);
            c += vec3(0.35, 0.55, 0.75) * cov(abs(pd + 6.6) - 0.6) * 0.45;
            float wv = rt ? u_warn[4 + i] : u_warn[i];
            vec3 ec = wv > 1.5 ? vec3(1.0, 0.2, 0.16) : wv > 0.5 ? vec3(1.0, 0.59, 0.12) : vec3(0.275, 0.686, 1.0);
            c = put(c, min(ec * 1.3, vec3(1.0)), cov(abs(pd) - 1.1));
            c += ec * exp(-abs(pd) / 5.0) * 0.45;
        }
        // the power and torque tick bars, the fuel bar
        for (int j = 0; j < 2; j++) {
            vec4 B = u_barAt[j];
            float v = j == 0 ? u_bars.x : u_bars.y;
            float t = (p.x - B.x + (p.y - B.y) * 0.17) / 4.8;
            if (t > 0.0 && t < B.z && abs(p.y - B.y) < 6.0 && fract(t) < 0.46)
                c = floor(t) < v * B.z ? vec3(0.275, 0.725, 1.0) : vec3(0.176, 0.243, 0.345);
        }
        vec4 Fb = u_barAt[2];
        float fd = max(abs(p.x - Fb.x - Fb.z * 0.5) - Fb.z * 0.5, abs(p.y - Fb.y - Fb.w * 0.5) - Fb.w * 0.5);
        c = put(c, vec3(0.78, 0.82, 0.88), cov(abs(fd) - 0.75));
        c = put(c, vec3(0.92, 0.157, 0.176), step(p.x, Fb.x + 2.0 + (Fb.z - 4.0) * u_bars.z) * cov(fd + 2.0));
    }

    // the map's window: the well see-through while it shows, its foot fading out
    float ma = 0.0;
    if (u_hole.z > 0.0) ma = clamp((u_arc.z - 24.0 - rin) / 30.0, 0.0, 1.0) * clamp((u_arc.w + 20.0 - p.y) / 40.0, 0.0, 1.0) * (1.0 - keep);
    float al = 1.0 - ma;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0) * (1.0 - ma) / max(al, 0.001), al);
}
`;

const HDASH = `// The Hexa theme's rev arc on a layer of its own (GLSL ES 1.00), layout made by tools/gen_hexa.py: one wide circular
// arc of 23 glass blocks, blue through white to orange and red, lit right up to the needle (the last 700 rpm brighter), each
// block glossy and light outside, a shadow line across its middle, deep inside, a dark gap between blocks; a white scale
// line with ticks inside it, a cyan cap at 0, the needle (two red lines), the peak of the last pull (held, fading), and
// the shift light (every lit block red, glowing). The rest see-through (the backdrop and the map are under it).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_arc;        // centre x, y (this layer's px), outer radius, band width
uniform vec4 u_ang;        // the arc's ends (deg, counter-clockwise from 3 o'clock): 0 at x, the scale's end at y; thousands
                           // over that span z; drawn to w thousands
uniform vec4 u_rev;        // the last pull's peak 0..1 and its fade 1..0; z unused; w the revs 0..1 of u_ang.z thousands
uniform vec2 u_shift;      // the shift light: count 0..1, flash 0 / 1

vec3 revCol(float k) {
    vec3 c = mix(vec3(0.157, 0.549, 1.0), vec3(0.353, 0.706, 1.0), clamp(k / 2.5, 0.0, 1.0));
    c = mix(c, vec3(0.784, 0.882, 0.961), clamp((k - 2.5) / 1.7, 0.0, 1.0));
    c = mix(c, vec3(0.922), clamp((k - 4.2) / 1.0, 0.0, 1.0));
    c = mix(c, vec3(1.0, 0.745, 0.275), clamp((k - 5.2) / 0.8, 0.0, 1.0));
    c = mix(c, vec3(1.0, 0.431, 0.118), clamp((k - 6.0) / 0.8, 0.0, 1.0));
    c = mix(c, vec3(0.941, 0.118, 0.118), clamp((k - 6.8) / 0.6, 0.0, 1.0));
    return mix(c, vec3(0.824, 0.059, 0.078), clamp((k - 7.4) / 1.6, 0.0, 1.0));
}
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }

void main() {
    vec2 p = v_uv * u_size;
    vec2 q = p - u_arc.xy;
    float r = length(q), R = u_arc.z, TH = u_arc.w;
    float a = degrees(atan(-q.y, q.x));
    float span = u_ang.x - u_ang.y, Kt = u_ang.z, KE = u_ang.w;
    float k = (u_ang.x - a) / span * Kt;                   // thousands at this angle
    float pxk = radians(span / Kt) * r;                     // px per thousand along the arc here
    float rk = u_rev.w * Kt;
    vec2 un = q / max(r, 1.0);                              // outward
    vec2 tg = vec2(-un.y, un.x);
    vec4 o = vec4(0.0);                                     // premultiplied
    float flash = u_shift.y;

    // the glow of the lit blocks round the band (red while the light flashes)
    float litK = clamp(rk, 0.0, KE);
    float along = max(max(-k, k - litK), 0.0) * pxk;
    float outB = max(max(r - R, R - TH - r), 0.0);
    float gl = exp(-outB / (14.0 + 12.0 * flash)) * exp(-along / 14.0) * step(0.05, litK) * (0.4 + 0.5 * flash);
    vec3 gc = mix(vec3(0.353, 0.667, 1.0), vec3(1.0, 0.157, 0.118), flash);
    o = vec4(gc * gl, gl);

    // the blocks
    float BW = KE / 23.0;
    if (r < R && r > R - TH && k > 0.0 && k < KE) {
        float bi = floor(k / BW), w = fract(k / BW), kc = (bi + 0.5) * BW;
        float u = (R - r) / TH;
        bool on = k <= rk;                                  // lit right up to the needle, part of a block too
        vec3 base = on && flash > 0.5 ? vec3(1.0, 0.157, 0.157) : revCol(k);
        float hi = max(0.0, 1.0 - u / 0.42) * max(0.0, 1.0 - 0.8 * w);
        vec3 col = base * (u < 0.46 ? 1.12 : 0.62 - 0.22 * (u - 0.46) / 0.54) + (1.0 - base) * 0.38 * hi * hi;
        col *= 1.0 - 0.55 * exp(-pow((u - 0.47) / 0.05, 2.0));
        col *= (1.08 - 0.22 * w) * (1.0 - 0.5 * exp(-w / 0.05));
        if (u < 0.045) col = col * 0.45 + 0.55;
        if (u > 0.955) col = col * 0.6 + 0.3;
        if (!on) col *= k >= 6.0 ? 0.735 : 0.42;
        else if (rk - k < 0.7 && flash < 0.5) col = col * 1.22 + 0.07;
        float gapd = min(w, 1.0 - w) * BW * pxk;
        col = mix(vec3(0.008, 0.016, 0.031), clamp(col, 0.0, 1.0), clamp(gapd - 2.25 + 0.5, 0.0, 1.0));
        float ca = clamp(min(R - r, r - R + TH) + 0.5, 0.0, 1.0) * clamp(min(k, KE - k) * pxk - 1.75, 0.0, 1.0);
        o = o * (1.0 - ca) + vec4(col, 1.0) * ca;
    }

    // the scale line and its ticks (every 250 rpm; longer at 500, longest at each thousand), soft blue glow
    float RS = R - TH - 6.0;
    if (k > -0.05 && k < KE + 0.05) {
        float sl = cov(abs(r - RS) - 1.25);
        float kq = k * 4.0, tk = abs(kq - floor(kq + 0.5)) * pxk / 4.0;
        float nk = floor(kq + 0.5);
        float len = mod(nk, 4.0) < 0.5 ? 18.0 : mod(nk, 2.0) < 0.5 ? 9.0 : 5.0;
        float tw = mod(nk, 4.0) < 0.5 ? 1.5 : 1.0;
        float tl = cov(tk - tw) * step(r, RS) * step(RS - len, r);
        float s = max(sl, tl);
        float sg = exp(-abs(r - RS) / 5.0) * 0.25;
        o = o * (1.0 - sg) + vec4(vec3(0.47, 0.706, 1.0) * sg, sg);
        o = o * (1.0 - s) + vec4(vec3(0.92, 0.94, 0.98), 1.0) * s;
    }
    // the cyan cap at 0
    float c0 = abs(k) * pxk;
    float cap = cov(c0 - 2.5) * step(R - TH - 8.0, r) * step(r, R + 4.0);
    float capG = exp(-c0 / 8.0) * exp(-max(max(r - R - 4.0, R - TH - 8.0 - r), 0.0) / 8.0) * 0.8;
    o = o * (1.0 - capG) + vec4(vec3(0.235, 0.745, 1.0) * capG, capG);
    o = o * (1.0 - cap) + vec4(0.59, 0.9, 1.0, 1.0) * cap;
    // the peak of the last pull, held a moment then fading
    if (u_rev.y > 0.0 && u_rev.x > 0.0) {
        float pd = abs(k - u_rev.x * Kt) * pxk;
        float pl = cov(pd - 1.5) * step(R - TH - 2.0, r) * step(r, R + 6.0) * u_rev.y;
        float pg = exp(-pd / 8.0) * exp(-max(max(r - R - 6.0, R - TH - 2.0 - r), 0.0) / 8.0) * 0.6 * u_rev.y;
        o = o * (1.0 - pg) + vec4(vec3(1.0, 0.82, 0.59) * pg, pg);
        o = o * (1.0 - pl) + vec4(1.0, 0.94, 0.86, 1.0) * pl;
    }
    // the needle: two fine red lines across the band, a little past it, glowing
    float nd = (k - rk) * pxk;
    float nl = max(cov(abs(nd - 4.0) - 1.5), cov(abs(nd + 4.0) - 1.5)) * step(RS, r) * step(r, R + 10.0);
    float ng = exp(-abs(nd) / 10.0) * exp(-max(max(r - R - 10.0, RS - r), 0.0) / 10.0) * 0.9;
    o = o * (1.0 - ng) + vec4(vec3(1.0, 0.118, 0.118) * ng, ng);
    o = o * (1.0 - nl) + vec4(1.0, 0.235, 0.216, 1.0) * nl;
    gl_FragColor = vec4(o.rgb / max(o.a, 0.001), clamp(o.a, 0.0, 1.0));
}
`;

const GIBASE = `// The Giallo theme's backdrop in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_giallo.py: the
// background (plain, a spotlight, or a spotlight on carbon: u_bg), a housing plate, the two side pods (a lit rim, a dark
// glossy face, the tach's warm light on them), their panels (header bands and gold lines; the right one's gauge bars or
// tyre wheels and the fuel; the left one's progress line and art tile, or Waze's map through it: u_hole), and the tach's
// hood (a flat rim, its glossy wall lit by the face's colour, orange-red while the shift light flashes). The face, its
// numbers and the needle are layers over it.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;     // the tach: centre x, y, face radius, how far the hood's circle sits above the centre
uniform vec4 u_pod;     // the pods: their centres' x from the tach's, y, outer radius, rim width
uniform float u_bg;     // 0 plain, 1 spotlight, 2 spotlight on carbon
uniform vec3 u_face;    // the face's colour (its light on the hood and the pods)
uniform vec2 u_shift;   // the shift light: count 0..1, flash 0 / 1
uniform vec4 u_panel;   // right: 0 tyres, 1 gauges; left: 0 the pod, 1 the whole left side; the right header's middle x, the left's
uniform vec4 u_rows;    // the gauge bars: left x, right x, the first bar's y, the step between them
uniform vec4 u_barV;    // the four bars' values 0..1
uniform vec4 u_barR;    // where each turns red 0..1 (1: never)
uniform vec4 u_fuel;    // the fuel's segments: left x, right x, middle y, level 0..1
uniform vec2 u_fuelL;   // the line over it: left x, right x
uniform vec4 u_car;     // the tyres' car: centre x, y, the wheels' x and y offset
uniform vec4 u_tyre;    // FL, FR, RL, RR: 0 no reading, 1 fine, 2 low
uniform vec4 u_prog;    // the song's progress: left x, right x, y, done 0..1 (< 0: none)
uniform vec4 u_tile;    // the art tile: left x, top y, size
uniform vec4 u_hole;    // Waze's map in the left pod while it shows (w 0: none)

const vec3 GOLD = vec3(1.0, 0.737, 0.086);
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main() {
    vec2 p = v_uv * u_size;
    vec2 C = u_geo.xy;
    float RF = u_geo.z, RR = RF + 26.0 + u_geo.w;
    vec2 C2 = C - vec2(0.0, u_geo.w);
    float d = length(p - C), d2 = length(p - C2);
    float up = clamp((C.y - p.y) / max(d, 1.0), -1.0, 1.0), upc = max(up, 0.0);
    float clear = step(RR + 4.0, d2);                 // clear of the tach's rim
    // --- the background
    vec3 c = vec3(0.055, 0.055, 0.063) * (0.75 + 0.35 * clamp(1.0 - p.y / 720.0, 0.0, 1.0));
    if (u_bg > 0.5) {
        float s = exp(-pow((p.x - C.x) / 900.0, 2.0) - pow((p.y - C.y) / 420.0, 2.0));
        c = c * (0.45 + 0.95 * s) + vec3(0.04, 0.04, 0.047) * s;
    }
    if (u_bg > 1.5) {
        vec2 q = p / 6.0, ce = floor(q), fq = fract(q);
        float l = mod(ce.x + ce.y, 4.0) < 2.0 ? 0.62 + 0.38 * sin(3.14159 * fq.y) : 0.32 + 0.22 * sin(3.14159 * fq.x);
        c *= 0.78 + 0.32 * l;
    }
    // --- the housing plate behind the dials
    float PDX = u_pod.x, PY = u_pod.y, PR = u_pod.z, PF = PR - u_pod.w;
    float ht = PY - 0.62 * PR, hb = PY + 0.86 * PR, ax = abs(p.x - C.x);
    float inpl = step(ht, p.y) * step(p.y, hb) * step(ax, PDX);
    c = mix(c, vec3(0.078, 0.078, 0.086) * (0.85 + 0.25 * clamp(1.0 - (p.y - ht) / (hb - ht), 0.0, 1.0)), inpl);
    c = put(c, vec3(0.275, 0.275, 0.29), cov(abs(p.y - ht) - 0.8) * step(ax, PDX) * 0.5);
    c *= 1.0 - 0.45 * inpl * pow(clamp((ax - 0.55 * PDX) / (0.45 * PDX), 0.0, 1.0), 1.5);
    float warm = exp(-max(d - RF - 60.0, 0.0) / 45.0) * step(d, RF + 200.0);
    bool mapOn = u_hole.z > 0.0;
    float ma = 0.0, vis = 1.0;
    // --- the pods
    for (int i = 0; i < 2; i++) {
        bool right = i == 1;
        if (!right && u_panel.y > 0.5) continue;
        vec2 q = p - vec2(C.x + (right ? PDX : -PDX), PY);
        float rp = length(q);
        if (rp > PR + 30.0) continue;
        float upp = clamp(-q.y / max(rp, 1.0), -1.0, 1.0);
        c *= 1.0 - 0.6 * clamp(1.0 - (rp - PR) / 24.0, 0.0, 1.0) * step(PR, rp);
        c = put(c, vec3(0.016), cov(abs(rp - PR - 2.5) - 1.2) * inpl * 0.8);
        c = put(c, vec3(0.35, 0.35, 0.376), cov(abs(rp - PR - 5.0) - 0.6) * inpl * (0.3 + 0.4 * max(upp, 0.0)));
        if (rp > PR) continue;
        if (rp > PF) {        // the rim: lit from above, warmed by the tach near it, a light outer edge, a dark inner one
            vec3 rc = vec3(0.133, 0.133, 0.141) * (0.7 + 0.45 * clamp(upp + 0.1, 0.0, 1.0)) * (0.8 + 0.3 * sin((rp - PF) / u_pod.w * 3.14159));
            c = mix(rc, u_face * 0.59, 0.5 * warm);
            c = put(c, vec3(0.51, 0.51, 0.533), cov(abs(rp - PR + 1.2) - 1.0) * (0.25 + 0.6 * pow(clamp(upp + 0.1, 0.0, 1.0), 1.5)));
            c = put(c, vec3(0.024), cov(abs(rp - PF) - 0.9) * 0.8);
            continue;
        }
        // the face: dark, the rim's shadow inward, a soft glass sheen, the tach's light on its edge
        vec3 f = vec3(0.051, 0.051, 0.055) + vec3(0.035, 0.035, 0.039) * clamp(1.0 - rp / PF, 0.0, 1.0);
        float rs = 0.75 * exp(-max(PF - rp, 0.0) / (14.0 + 10.0 * max(upp, 0.0)));
        f *= 1.0 - rs;
        float dg = (q.x + q.y) / PR;
        f += (1.0 - f) * (exp(-pow((dg + 0.6) / 0.3, 2.0)) * 0.06 + exp(-abs(rp - PF + 2.5) / 1.8) * pow(max(upp, 0.0), 2.0) * 0.3);
        f += u_face * 0.47 * 0.35 * exp(-max(d - RF - 60.0, 0.0) / 60.0) * step(d, RF + 220.0) * exp(-max(PF - rp, 0.0) / 30.0);
        if (!right && mapOn) {    // Waze's map shows through, darkened by the rim's shadow
            ma = clamp((d2 - RR - 2.0) / 3.0, 0.0, 1.0);
            vis = (1.0 - rs) * (0.88 + 0.12 * clamp(1.0 - rp / PF, 0.0, 1.0));
            c = f;
            continue;
        }
        // the panel: a header band, its gold line out to the rims; the foot's gold line (left)
        float hx = right ? u_panel.z : u_panel.w, hy0 = PY - 196.0, hy1 = PY - 160.0;
        float t = (p.y - hy0) / 36.0;
        if (t > 0.0 && t < 1.0 && abs(p.x - hx) < 122.0 + 18.0 * t) f = vec3(0.094, 0.094, 0.106);
        f = put(f, vec3(0.353, 0.353, 0.376), cov(abs(p.y - hy0) - 0.5) * step(abs(p.x - hx), 122.0));
        float inF = clear * step(rp, PF - 4.0);
        f = put(f, GOLD, cov(abs(p.y - hy1) - 1.0) * inF);
        if (right) {
            // the fuel: a line over it, ten slanted segments, gold (amber under 25 %, red under 12 %)
            f = put(f, vec3(0.314, 0.314, 0.337), cov(abs(p.y - u_fuel.z + 22.0) - 0.5) * step(u_fuelL.x, p.x) * step(p.x, u_fuelL.y));
            float sw = (u_fuel.y - u_fuel.x) / 10.0, xs = p.x - u_fuel.x + (p.y - u_fuel.z) * 0.21;
            float k = floor(xs / sw), wi = fract(xs / sw) * sw;
            if (k >= 0.0 && k < 10.0 && abs(p.y - u_fuel.z) < 7.0 && wi > 1.5 && wi < sw - 1.5) {
                vec3 fc = u_fuel.w >= 0.25 ? GOLD : u_fuel.w >= 0.12 ? vec3(1.0, 0.55, 0.08) : vec3(0.9, 0.12, 0.1);
                f = (k + 0.5) / 10.0 <= u_fuel.w ? fc : vec3(0.149, 0.149, 0.165);
            }
            if (u_panel.x > 0.5) {
                // the gauges: four slim bars, a graphite track with ticks under it, gold to the value, red at its end
                float bw = u_rows.y - u_rows.x;
                for (int k2 = 0; k2 < 4; k2++) {
                    float by = u_rows.z + float(k2) * u_rows.w;
                    if (abs(p.y - by) > 16.0 || p.x < u_rows.x - 10.0 || p.x > u_rows.y + 10.0) continue;
                    float v = k2 == 0 ? u_barV.x : k2 == 1 ? u_barV.y : k2 == 2 ? u_barV.z : u_barV.w;
                    float rz = k2 == 0 ? u_barR.x : k2 == 1 ? u_barR.y : k2 == 2 ? u_barR.z : u_barR.w;
                    float bd = rbox(p, vec2((u_rows.x + u_rows.y) * 0.5, by), vec2(bw * 0.5, 5.0), 2.0);
                    float tt = (p.x - u_rows.x) / bw;
                    vec3 bc = tt >= rz ? vec3(0.43, 0.07, 0.063) : vec3(0.118, 0.118, 0.129);
                    if (tt <= v) bc = tt > v - 3.0 / bw ? vec3(1.0, 0.886, 0.47) : GOLD;
                    f = put(f, bc, cov(bd));
                    f += vec3(1.0, 0.78, 0.24) * exp(-length(p - vec2(u_rows.x + bw * v, by)) / 6.0) * 0.6 * step(0.005, v);
                    float tk = abs(fract(tt * 10.0 + 0.5) - 0.5) * bw / 10.0;
                    float big = step(abs(fract(tt * 2.0 + 0.5) - 0.5) * bw / 2.0, 1.0);
                    f = put(f, vec3(0.59, 0.59, 0.61), cov(tk - 0.6) * step(by + 8.0, p.y) * step(p.y, by + 11.0 + 3.0 * big) * step(-0.01, tt) * step(tt, 1.01));
                }
            } else {
                // the tyres: each wheel a rounded outline beside the car, glowing green (fine) or red (low)
                for (int k2 = 0; k2 < 4; k2++) {
                    float sx = (k2 == 0 || k2 == 2) ? -1.0 : 1.0, sy = k2 < 2 ? -1.0 : 1.0;
                    float st = k2 == 0 ? u_tyre.x : k2 == 1 ? u_tyre.y : k2 == 2 ? u_tyre.z : u_tyre.w;
                    float wd = rbox(p, u_car.xy + vec2(sx * u_car.z, sy * u_car.w), vec2(7.0, 19.0), 6.0);
                    vec3 wc = st > 1.5 ? vec3(0.95, 0.16, 0.12) : st > 0.5 ? vec3(0.16, 0.86, 0.35) : vec3(0.4, 0.4, 0.43);
                    f += wc * exp(-abs(wd) / 5.0) * 0.5;
                    f = put(f, min(wc * 1.25, vec3(1.0)), cov(abs(wd) - 1.0));
                }
            }
        } else {
            f = put(f, GOLD, cov(abs(p.y - PY - 196.0) - 1.0) * inF);
            // the art tile: graphite, lighter at its top, a fine grey edge
            float td = rbox(p, u_tile.xy + u_tile.z * 0.5, vec2(u_tile.z * 0.5), 10.0);
            f = put(f, vec3(0.102, 0.102, 0.114) + vec3(0.063) * clamp(1.0 - (p.y - u_tile.y) / u_tile.z, 0.0, 1.0), cov(td));
            f = put(f, vec3(0.275, 0.275, 0.3), cov(abs(td) - 0.6));
            // the progress: a slim track, gold to the song's place, a small bright head
            if (u_prog.w >= 0.0) {
                float px = u_prog.x + (u_prog.y - u_prog.x) * u_prog.w;
                float pd = rbox(p, vec2((u_prog.x + u_prog.y) * 0.5, u_prog.z), vec2((u_prog.y - u_prog.x) * 0.5, 2.5), 2.0);
                f = put(f, p.x <= px ? GOLD : vec3(0.157, 0.157, 0.173), cov(pd));
                float hd = length(p - vec2(px, u_prog.z));
                f += vec3(1.0, 0.78, 0.24) * exp(-hd / 6.0) * 0.6;
                f = put(f, vec3(1.0, 0.886, 0.47), cov(hd - 4.5));
            }
        }
        c = f;
    }
    // --- "Left side: Full": everything left of the hood is one panel (the map, or now playing: its header and foot lines,
    // the art tile and the progress), shadowed along the hood with a fine light edge
    if (u_panel.y > 0.5 && p.x < C.x && d2 > RR + 8.0) {
        float e = d2 - RR - 8.0, sh = 1.0 - 0.8 * exp(-e / 22.0);
        vec3 f = vec3(0.063, 0.063, 0.071) * (1.0 - 0.35 * p.y / 660.0);
        if (mapOn) { ma = clamp(e / 2.0, 0.0, 1.0); vis = sh; f = vec3(0.04); }
        else {
            float lx = step(u_prog.x - 40.0, p.x) * step(p.x, u_prog.y + 40.0);
            f = put(f, GOLD, (cov(abs(p.y - u_tile.y + 32.0) - 1.0) + cov(abs(p.y - u_prog.z - 50.0) - 1.0)) * lx);
            float td = rbox(p, u_tile.xy + u_tile.z * 0.5, vec2(u_tile.z * 0.5), 14.0);
            f *= 1.0 - 0.5 * clamp(1.0 - rbox(p - vec2(0.0, 8.0), u_tile.xy + u_tile.z * 0.5, vec2(u_tile.z * 0.5), 14.0) / 16.0, 0.0, 1.0) * step(0.0, td);
            f = put(f, vec3(0.102, 0.102, 0.114) + vec3(0.063) * clamp(1.0 - (p.y - u_tile.y) / u_tile.z, 0.0, 1.0), cov(td));
            f = put(f, vec3(0.275, 0.275, 0.3), cov(abs(td) - 0.6));
            if (u_prog.w >= 0.0) {
                float px = u_prog.x + (u_prog.y - u_prog.x) * u_prog.w;
                float pd = rbox(p, vec2((u_prog.x + u_prog.y) * 0.5, u_prog.z), vec2((u_prog.y - u_prog.x) * 0.5, 3.0), 3.0);
                f = put(f, p.x <= px ? GOLD : vec3(0.157, 0.157, 0.173), cov(pd));
                float hd = length(p - vec2(px, u_prog.z));
                f += vec3(1.0, 0.78, 0.24) * exp(-hd / 6.0) * 0.6;
                f = put(f, vec3(1.0, 0.886, 0.47), cov(hd - 5.5));
            }
            f *= sh;
        }
        c = put(f, vec3(0.5, 0.5, 0.53) * (0.4 + 0.6 * upc), cov(abs(e) - 0.6) * 0.6);
    }
    // --- the tach's hood: its shadow round it, a flat rim, the wall inside lit by the face (orange-red while flashing)
    c *= 1.0 - 0.7 * clamp(1.0 - (d2 - RR) / 26.0, 0.0, 1.0) * step(RR, d2);
    if (d2 <= RR && d > RF) {
        if (d2 > RR - 18.0) {
            c = vec3(0.133, 0.133, 0.141) * (0.85 + 0.35 * clamp(up + 0.2, 0.0, 1.0));
            c += (fract(sin(dot(floor(p * 2.0), vec2(12.9898, 78.233))) * 43758.5) - 0.5) * 0.017;
            c = put(c, vec3(0.51, 0.51, 0.533), cov(abs(d2 - RR + 1.2) - 1.0) * (0.25 + 0.75 * pow(clamp(up + 0.1, 0.0, 1.0), 1.5)));
            c = put(c, vec3(0.035), cov(abs(d2 - RR + 18.0) - 0.9) * 0.7);
        } else {
            float dout = d - RF;
            float wt = clamp(dout / max((RR - 18.0) - d2 + dout, 1.0), 0.0, 1.0);
            vec3 wb = vec3(0.118, 0.11, 0.102) * (0.6 + 0.3 * wt + 0.2 * upc);
            float gl = exp(-pow((dout - (34.0 + 18.0 * upc)) / (16.0 + 14.0 * upc), 2.0)) * (0.25 + 0.75 * pow(upc, 1.1)) * 0.58;
            vec3 am = mix(u_face * 0.55, vec3(0.75, 0.24, 0.07), u_shift.y);
            c = wb * (1.0 - gl) + am * gl;
            c *= 1.0 - 0.8 * exp(-max(dout, 0.0) / 13.0);
            c *= 1.0 - 0.82 * exp(-max(RR - 18.0 - d2, 0.0) / 24.0);
            c += (vec3(0.9) - c) * exp(-pow((dout - 24.0 - 10.0 * upc) / 3.5, 2.0)) * exp(-pow((abs(degrees(atan(p.x - C.x, C.y - p.y))) - 38.0) / 22.0, 2.0)) * 0.22;
        }
    }
    float al = 1.0 - ma * vis;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0) * (1.0 - ma) / max(al, 0.001), al);
}
`;

const GIFACE = `// The Giallo theme's rev counter face (GLSL ES 1.00), layout made by tools/gen_giallo.py: black, a graphite tick ring
// (thin white ticks every 100 rpm, a silver bar each thousand, a red band past 7), a band in the face's colour (u_face:
// yellow, red, silver or gunmetal) over the scale only, backlit, its high end striped toward the zone's colour, a
// see-through black behind the needle (its numbers white there: litBand in tools/gen_giallo.py); a black
// centre, the gear's lit band, the clock's panel at the foot; the hood's shadow, a glass sheen. The shift light brightens
// the red band, then lights the whole ring red. Transparent outside the face (the hood is the backdrop's).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), face radius, revs 0..1 of the scale
uniform vec4 u_ang;     // 0 at this angle (deg clockwise from 12 o'clock), sweep deg, thousands, 0
uniform vec3 u_face;    // the band's colour
uniform vec3 u_zone;    // its stripes' colour near the top of the scale
uniform vec2 u_shift;   // the shift light: count 0..1, flash 0 / 1

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }

void main() {
    vec2 p = v_uv * u_size, q = p - u_tach.xy;
    float RF = u_tach.z, d = length(q);
    if (d > RF + 1.0) { gl_FragColor = vec4(0.0); return; }
    float RY0 = RF * 0.528, RY1 = RF * 0.86, RT0 = RF * 0.879;
    float a12 = degrees(atan(q.x, -q.y));
    float ang = mod(a12 - u_ang.x + 720.0, 360.0), f = ang / u_ang.y;
    float up = clamp(-q.y / max(d, 1.0), -1.0, 1.0);
    vec3 c = vec3(0.035, 0.035, 0.039);
    if (d > RT0 + 1.0) c += vec3(0.094, 0.094, 0.106) * (0.4 + 0.6 * clamp((d - RT0) / (RF - RT0), 0.0, 1.0));
    // the band: backlit (brightest mid band), fine grooves, striped toward the zone's colour from 6.7
    vec3 yc = min(u_face * (0.88 + 0.16 * sin(clamp((d - RY0) / (RY1 - RY0), 0.0, 1.0) * 3.14159)), vec3(1.0)) * (0.985 + 0.015 * cos((d - RY0) * 1.2566));
    float zk = clamp((f * u_ang.z - 6.7) / 0.9, 0.0, 1.0) * step(0.0, q.x) * (0.35 + 0.45 * (0.5 + 0.5 * cos((d - RY0) * 0.8976)));
    yc = yc * (1.0 - zk) + u_zone * zk;
    // behind the needle the band goes a see-through black: the face's colour only a dim tint through it
    if ((a12 - u_ang.x) / u_ang.y <= u_tach.w) yc = yc * 0.2 + vec3(0.012);
    c = put(c, yc, cov(max(max(RY0 - d, d - RY1), (abs(a12) - 139.0) * 0.01745 * d)));
    // the centre: lighter at its top, an inner shadow, a grey rim
    if (d < RY0 - 1.0 && q.y < 0.42 * RF) c = (vec3(0.035, 0.035, 0.039) + vec3(0.063, 0.063, 0.07) * pow(clamp(-q.y / RY0, 0.0, 1.0), 1.4)) * (1.0 - 0.7 * exp(-max(RY0 - d, 0.0) / 9.0));
    c *= 1.0 - exp(-max(RF - d, 0.0) / (9.0 + 40.0 * max(up, 0.0))) * (0.5 + 0.42 * max(up, 0.0)) * (d > RY1 ? 1.0 : 0.35);
    c = put(c, vec3(0.235, 0.235, 0.25), cov(abs(d - RY0 + 3.0) - 2.5) * 0.5);
    // the speed's unit lines
    c = put(c, vec3(0.43, 0.43, 0.46), cov(abs(q.y - 0.2 * RF) - 0.5) * step(26.0, abs(q.x)) * step(abs(q.x), 92.0));
    // the gear's band between the band's ends, the clock's panel under it
    if (!(d >= RY0 - 1.0 && d <= RY1 + 1.0 && abs(a12) <= 140.0) && d < RF - 4.0 && abs(q.x) < 0.66 * RF) {
        float bv = clamp(1.0 - (abs(q.y - 0.535 * RF) - 0.0286 * RF) / (0.0234 * RF), 0.0, 1.0);
        c = put(c, vec3(0.408, 0.345, 0.33), bv * (exp(-pow(q.x / (0.36 * RF), 2.0)) * 0.85 + 0.15));
        c *= 1.0 - 0.6 * cov(abs(q.y - 0.587 * RF) - 0.8) * step(abs(q.x), 0.6 * RF);
    }
    float pt = 0.665 * RF, cw = 0.42 * RF;
    float pd = max(max(pt - q.y, abs(q.x) - cw - max(q.y - pt - 14.0, 0.0) * 0.55), d - RF + 6.0);
    if (abs(q.x) > cw - 14.0 && q.y < pt + 14.0) pd = max(length(vec2(max(abs(q.x) - (cw - 14.0), 0.0), max(pt + 14.0 - q.y, 0.0))) - 14.0, d - RF + 6.0);
    c = put(c, vec3(0.094, 0.094, 0.102) * (1.0 - 0.5 * clamp((q.y - pt) / (0.3 * RF), 0.0, 1.0)), cov(pd));
    c = put(c, vec3(0.51, 0.51, 0.533), cov(abs(pd + 1.5) - 0.9) * clamp(1.0 - (q.y - pt) / (0.22 * RF), 0.0, 1.0) * 0.8 * step(d, RF - 7.0));
    // the ticks; past 7 the red band (brighter as the shift light counts in); flashing, the whole ring red
    float on = step(-0.002, f) * step(f, 1.002), per = u_ang.y / u_ang.z, fl = u_shift.y;
    float noz = 1.0 - step(6.95 / u_ang.z, f);
    float m1 = abs(mod(ang + per * 0.5, per) - per * 0.5) * 0.01745 * d;
    float m10 = abs(mod(ang + per * 0.05, per * 0.1) - per * 0.05) * 0.01745 * d;
    float span = step(RF - 21.0, d) * step(d, RF - 4.0) * on * noz;
    c *= 1.0 - 0.6 * cov(m10 - 2.3) * span;
    c = put(c, mix(vec3(0.92, 0.92, 0.933), vec3(1.0, 0.2, 0.16), fl), cov(m10 - 1.3) * step(RF - 20.0, d) * step(d, RF - 5.0) * on * noz);
    float mz = cov(max(RT0 + 2.0 - d, d - RF + 3.0)) * on * noz;
    vec3 sil = (vec3(0.41, 0.42, 0.44) + vec3(0.47, 0.46, 0.45) * clamp(1.0 - pow(m1 / 5.2, 2.0), 0.0, 1.0)) * (0.85 + 0.3 * clamp((d - RT0) / (RF - RT0), 0.0, 1.0));
    c = put(c, mix(sil, vec3(1.0, 0.16, 0.12), fl * 0.75), cov(m1 - 5.2) * mz);
    c = put(c, vec3(0.08), cov(abs(m1 - 5.2) - 0.6) * mz * 0.6);
    c += vec3(0.47, 0.04, 0.02) * fl * step(RT0 + 1.0, d) * step(d, RF - 1.0) * on * 0.55;
    c += mix(vec3(0.78, 0.8, 0.84), vec3(1.0, 0.16, 0.12), fl) * exp(-max(m10 - 1.3, 0.0) / 3.0) * span * (0.08 + 0.25 * fl);
    float zone = (1.0 - noz) * on;
    float rstr = 0.75 + 0.25 * step(1.2, abs(mod(ang + per / 16.0, per / 8.0) - per / 16.0) * 0.01745 * d);
    c = put(c, vec3(1.0, 0.133, 0.118) * rstr, cov(max(abs(d - RF + 12.0) - 6.0, 0.0)) * zone);
    c += vec3(1.0, 0.12, 0.08) * exp(-abs(d - RF + 12.0) / 8.0) * zone * (0.25 + 0.45 * u_shift.x * (1.0 - fl) + 0.6 * fl);
    // the glass: a soft diagonal sheen, a fine light lip under the hood at the top; the seam at the edge
    float dg = (q.x + q.y) / RF;
    c += (1.0 - c) * (exp(-pow((dg + 0.55) / 0.32, 2.0)) * 0.11 + exp(-pow((dg + 1.05) / 0.06, 2.0)) * 0.05 + exp(-abs(d - RF + 2.5) / 1.8) * pow(max(up, 0.0), 2.0) * 0.35);
    c *= 1.0 - 0.85 * cov(abs(d - RF + 0.5) - 1.2);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), cov(d - RF));
}
`;

const GINEEDLE = `// The Giallo theme's needle on a layer of its own over the numbers (GLSL ES 1.00): from the centre's edge across the band to
// its outer edge, widening, a bright core; the rest see-through.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), face radius, revs 0..1
uniform vec4 u_ang;     // 0 at this angle (deg clockwise from 12), sweep deg
uniform vec3 u_col;     // the needle's colour (red; white on the red face)
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void main() {
    vec2 q = v_uv * u_size - u_tach.xy;
    float an = radians(u_ang.x + u_ang.y * u_tach.w);
    vec2 un = vec2(sin(an), -cos(an)), nn = vec2(cos(an), sin(an));
    float r0 = u_tach.z * 0.528 - 2.0, r1 = u_tach.z * 0.86 - 0.5;
    float al = dot(q, un), pe = abs(dot(q, nn));
    float w = 2.6 + 1.4 * clamp((al - r0) / (r1 - r0), 0.0, 1.0);
    vec4 o = vec4(0.0);
    float seg = step(r0, al) * step(al, r1);
    o = mix(o, vec4(u_col, 1.0), cov(pe - w) * seg);
    o.rgb = mix(o.rgb, vec3(1.0, 0.84, 0.75), cov(pe - 0.8) * seg * 0.7);
    gl_FragColor = o;
}
`;

const GIHV = `// Giallo's HV battery gauge ("HV battery gauge" on), its own small layer left of the left pod (GLSL ES 1.00): a dark
// rounded housing with a fine grey edge, a vertical bar of u_segs.x segments filling from the bottom to u_lvl (gold, amber
// under 20 %, red under 10 %), small ticks at the quarters. The bar's box: u_bar (left, top, right, bottom, this layer).
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_bar;
uniform float u_lvl;    // 0..1 (< 0: no reading)
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
    vec2 p = v_uv * u_size;
    float hd = rbox(p, u_size * 0.5, u_size * 0.5 - 1.0, 14.0);
    vec4 o = vec4(0.063, 0.063, 0.07, 0.92 * cov(hd));
    o.rgb = mix(o.rgb, vec3(0.275, 0.275, 0.3), cov(abs(hd + 0.5) - 0.5));
    float H = u_bar.w - u_bar.y, seg = H / 20.0;
    float k = floor((u_bar.w - p.y) / seg), fy = (u_bar.w - p.y) - k * seg;
    float lv = max(u_lvl, 0.0);
    vec3 on = lv < 0.1 ? vec3(0.9, 0.12, 0.1) : lv < 0.2 ? vec3(1.0, 0.55, 0.08) : vec3(1.0, 0.737, 0.086);
    if (k >= 0.0 && k < 20.0 && p.x >= u_bar.x && p.x <= u_bar.z && fy > 1.5 && fy < seg - 1.5) {
        bool lit = (k + 0.5) / 20.0 <= lv;
        o = vec4(lit ? on * (0.9 + 0.1 * fy / seg) : vec3(0.149, 0.149, 0.165), 1.0);
    }
    // a soft glow round the lit part
    float gx = max(max(u_bar.x - p.x, p.x - u_bar.z), 0.0), gy = max(max(u_bar.w - lv * H - p.y, p.y - u_bar.w), 0.0);
    if (lv > 0.0 && o.a > 0.5 && (gx > 0.0 || gy > 0.0)) o.rgb += on * 0.25 * exp(-length(vec2(gx, gy)) / 4.0);
    float qk = abs(fract((u_bar.w - p.y) / H * 4.0 + 0.5) - 0.5) * H / 4.0;
    float tk = cov(qk - 0.5) * step(u_bar.z + 4.0, p.x) * step(p.x, u_bar.z + 9.0) * step(u_bar.y + 4.0, p.y) * step(p.y, u_bar.w - 4.0);
    o.rgb = mix(o.rgb, vec3(0.59, 0.59, 0.61), tk);
    gl_FragColor = o;
}
`;

const ROBASE = `// The Rosso theme's backdrop in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_rosso.py:
// red carbon fibre (or grey, or plain: u_bg) lit toward the screen's sides and foot and brighter with the revs; two
// lens-shaped side panels, each with a dark gap and a deep red outline round it (glowing while the shift light flashes),
// a charcoal face lighter in its middle, a fine light top edge and a faint glass sheen; on the left the separator, the
// art tile and the song's progress, on the right four slim bars (a brick track, red to the value, a white peak tick).
// The tach (its own layer) sits in the dark round the middle.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;     // the tach: centre x, y, the panels' cut radius round it, the dark disc's radius
uniform vec4 u_look;    // background 0 red carbon, 1 grey carbon, 2 plain; its light 0..1 (the revs); the flash 0 / 1; 0
uniform vec4 u_rows;    // the bars: left x, right x, the first bar's y, the step
uniform vec4 u_barV;    // the four bars' values 0..1
uniform vec4 u_barP;    // their peaks 0..1 (< 0: none)
uniform vec4 u_prog;    // the song's progress: left x, right x, y, done 0..1 (< 0: none)
uniform vec4 u_left;    // the left panel's separator y, the art tile's x, y, size

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }
float smax(float a, float b, float k) { float h = clamp(0.5 - 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) + k * h * (1.0 - h); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
// a panel (the left; the right mirrored): a big rounded box, its top sloping up toward the tach, cut round the tach
float panel(vec2 p) {
    float d = rbox(p, vec2(392.0, 380.0), vec2(330.0, 252.0), 96.0);
    d = smax(d, (205.0 - 0.17 * (p.x - 64.0)) - p.y, 60.0);
    return smax(d, u_geo.z - length(p - u_geo.xy), 26.0);
}
vec3 bar(vec3 f, vec2 p, float x0, float x1, float y, float v, float pk) {
    if (abs(p.y - y) > 16.0 || p.x < x0 - 3.0 || p.x > x1 + 3.0) return f;
    float t = (p.x - x0) / (x1 - x0);
    vec3 c = vec3(0.478, 0.251, 0.243);
    if (t <= v) { float u = t / max(v, 0.01); c = vec3(0.59 + 0.31 * u, 0.04 + 0.086 * u, 0.04 + 0.078 * u); }
    f = put(f, c, cov(max(abs(p.y - y) - 6.0, max(x0 - p.x, p.x - x1))));
    f = put(f, vec3(0.8), cov(abs(p.y - y - 14.0) - 0.5) * step(x0, p.x) * step(p.x, x1) * 0.8);
    if (pk >= 0.0) f = put(f, vec3(1.0), cov(max(abs(p.x - x0 - (x1 - x0) * pk) - 1.5, abs(p.y - y) - 10.0)));
    return f;
}

void main() {
    vec2 p = v_uv * u_size;
    // --- the background: carbon fibre (a 6 px twill, turned 28 deg), lit toward the sides and the foot
    vec2 q = mat2(0.883, 0.469, -0.469, 0.883) * p / 6.0;
    vec2 ce = floor(q), fq = fract(q);
    float on = mod(ce.x + ce.y, 2.0) < 1.0 ? step(fq.y, 0.42) * step(0.08, fq.x) : 0.0;
    vec3 cf = mix(vec3(0.102, 0.016, 0.016), vec3(0.47, 0.086, 0.078), on);
    if (u_look.x > 0.5) cf = vec3(dot(cf, vec3(0.3, 0.59, 0.11))) * 0.55;
    float ex = min(p.x, u_size.x - p.x) / u_size.x;
    float lt = clamp((0.25 + 0.75 * exp(-ex / 0.09) + 0.35 * exp(-(u_size.y - p.y) / 160.0)) * (0.55 + 0.9 * u_look.y), 0.0, 1.0);
    vec3 c = mix(u_look.x > 0.5 ? vec3(0.02) : vec3(0.024, 0.008, 0.008), cf, lt);
    if (u_look.x > 1.5) c = vec3(0.039, 0.035, 0.035);
    float dc = length(p - u_geo.xy);
    c = mix(c, vec3(0.055, 0.051, 0.051), clamp((u_geo.w + 4.0 - dc) / 8.0, 0.0, 1.0));
    // --- the panels
    bool right = p.x > u_geo.x;
    vec2 pp = right ? vec2(2.0 * u_geo.x - p.x, p.y) : p;
    float d = panel(pp);
    if (d < 14.0) {
        // the dark gap round it, a deep red line outside that (a red glow while the shift light flashes)
        float fl = u_look.z;
        c = mix(c, vec3(0.027, 0.02, 0.02), clamp(1.0 - (d - 8.0) / 5.0, 0.0, 1.0));
        c = put(c, mix(vec3(0.353, 0.063, 0.055), vec3(1.0, 0.196, 0.141), fl), cov(abs(d - 9.5) - 0.8) * 0.8);
    }
    if (u_look.z > 0.5 && d > 0.0) c += vec3(1.0, 0.16, 0.11) * exp(-abs(d - 9.5) / 9.0) * 0.55;
    if (d < 0.0) {
        float top = 205.0 - 0.17 * (pp.x - 64.0);
        vec2 mid = vec2(380.0, 330.0);
        vec3 f = vec3(0.094, 0.09, 0.09) + vec3(0.09) * exp(-pow((pp.x - mid.x) / 300.0, 2.0) - pow((p.y - mid.y) / 200.0, 2.0));
        f = mix(f, vec3(0.047, 0.043, 0.043), clamp(1.0 + d / 20.0, 0.0, 1.0) * 0.5);
        // the fine edge, brightest along the top
        f = put(f, vec3(0.667, 0.659, 0.667), cov(abs(d + 0.7) - 0.6) * max(0.18, 1.0 - (p.y - 110.0) / 260.0));
        // the glass: a soft diagonal sheen
        float sx = pp.x - 160.0 + (p.y - top) * 0.55;
        f += vec3(1.0) * 0.035 * exp(-pow(sx / 70.0, 2.0)) * clamp(-d / 30.0, 0.0, 1.0);
        if (!right) {
            f = put(f, vec3(0.8), cov(abs(p.y - u_left.x) - 0.5) * step(u_prog.x, p.x) * step(p.x, u_prog.y) * 0.65);
            float td = rbox(p, u_left.yz + u_left.w * 0.5, vec2(u_left.w * 0.5), 10.0);
            f = put(f, vec3(0.118, 0.114, 0.114), cov(td));
            f = put(f, vec3(0.353, 0.345, 0.353), cov(abs(td) - 0.6));
            if (u_prog.w >= 0.0) f = bar(f, p, u_prog.x, u_prog.y, u_prog.z, u_prog.w, -1.0);
        } else {
            for (int k = 0; k < 4; k++) {
                float y = u_rows.z + float(k) * u_rows.w;
                float v = k == 0 ? u_barV.x : k == 1 ? u_barV.y : k == 2 ? u_barV.z : u_barV.w;
                float pk = k == 0 ? u_barP.x : k == 1 ? u_barP.y : k == 2 ? u_barP.z : u_barP.w;
                f = bar(f, p, u_rows.x, u_rows.y, y, v, pk);
            }
        }
        c = f;
    }
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

const ROPOD = `// The Rosso theme's rev counter (GLSL ES 1.00): a round pod (a dark edge band under a hard thin light line, a charcoal
// face lighter at its top), two arcs (fuel on the left, coolant on the right: a brick track, lit bright red from the
// bottom, deeper at its start; pulsing red when low on fuel or hot), a fine white line inside each with a tick at its
// foot, a sunk inner disc for the gear with a light rim, a faint glass sheen; round it, in the dark, a glow from under
// its edge from 0 round to the revs (the leading end running white near the shift point, the whole ring flashing red at
// it). Transparent outside the dark ring; the numbers and the gear are layers over it.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), the pod's radius, revs 0..1 of the scale
uniform vec4 u_arcs;    // fuel 0..1, coolant 0..1, warnings: 1 fuel, 2 coolant, 3 both; the pulse 0..1
uniform vec2 u_shift;   // the shift light: count 0..1, flash 0 / 1

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }

void main() {
    vec2 q = v_uv * u_size - u_tach.xy;
    float R = u_tach.z, r = length(q);
    float a = degrees(atan(q.x, -q.y));          // 0 at 12 o'clock, clockwise
    if (r > R + 66.0) { gl_FragColor = vec4(0.0); return; }
    vec3 c;
    if (r > R) {
        // the glow round the pod, 0 (-135 deg) round to the revs
        float e = -135.0 + 270.0 * u_tach.w, fl = u_shift.y;
        if (fl > 0.5) e = 135.0;
        float s1 = clamp((e + 10.0 - a) / 14.0, 0.0, 1.0), s2 = clamp((a + 149.0) / 14.0, 0.0, 1.0);
        float an = s1 * s1 * (3.0 - 2.0 * s1) * s2 * s2 * (3.0 - 2.0 * s2);
        float lead = 1.0 + 0.8 * exp(-pow((a - e) / 10.0, 2.0));
        float hot = clamp((u_tach.w * 8.0 - 6.6) / 1.4, 0.0, 1.0);
        float v = an * lead * (0.95 * exp(-(r - R) / 18.0) + 0.22 * exp(-(r - R) / 45.0));
        vec3 g = vec3(1.0, 0.275 - 0.157 * hot, 0.157 - 0.098 * hot);
        float w = exp(-pow((a - e) / 12.0, 2.0)) * u_shift.x * (1.0 - fl);
        g += vec3(0.0, 0.667, 0.59) * w; v *= 1.0 + 0.25 * u_shift.x;
        if (fl > 0.5) { g = vec3(1.0, 0.133, 0.094); v = an * (1.6 * exp(-(r - R) / 20.0) + 0.5 * exp(-(r - R) / 50.0)); }
        c = vec3(0.055, 0.051, 0.051) + g * v;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp((R + 66.0 - r) / 6.0, 0.0, 1.0));
        return;
    }
    // --- the pod: the edge band, the face
    float RB = 0.905 * R, up = clamp(-q.y / R, -1.0, 1.0);
    if (r > RB) c = vec3(0.098, 0.094, 0.094) * (0.85 + 0.25 * max(up, 0.0));
    else c = vec3(0.18, 0.173, 0.173) * (1.0 + 0.16 * exp(-pow(q.x / (0.6 * R), 2.0) - pow((q.y + 0.35 * R) / (0.5 * R), 2.0))
            - 0.12 * pow(r / RB, 3.0) - 0.06 * max(-up, 0.0));
    c = put(c, vec3(0.157 + 0.43 * pow((up + 1.0) * 0.5, 3.0)), cov(abs(r - R + 0.8) - 0.7));
    // --- the arcs: fuel (left), coolant (right), filling from the bottom
    float RA = 0.835 * R, TW = 0.0475 * R, aa = abs(a), side = a < 0.0 ? 0.0 : 1.0;
    float fr = side < 0.5 ? u_arcs.x : u_arcs.y;
    float wn = side < 0.5 ? mod(u_arcs.z, 2.0) : step(1.5, u_arcs.z);
    float t = (132.0 - aa) / 98.0;
    float inA = step(0.0, t) * step(t, 1.0);
    if (abs(r - RA) < TW + 6.0 && inA > 0.0) {
        float lit = step(t, fr);
        vec3 ac = vec3(0.478, 0.251, 0.243);
        if (lit > 0.5) { float u = t / max(fr, 0.01); ac = vec3(0.59 + 0.31 * u, 0.04 + 0.086 * u, 0.04 + 0.078 * u); }
        if (lit > 0.5 && wn > 0.5) ac = mix(ac, vec3(1.0, 0.275, 0.196), 0.5 + 0.5 * u_arcs.w);
        c += vec3(1.0, 0.12, 0.08) * lit * exp(-max(abs(r - RA) - TW, 0.0) / 5.0) * (0.35 + 0.5 * wn * u_arcs.w);
        c = put(c, ac, cov(abs(r - RA) - TW));
    }
    // the fine white line inside each arc, longer at its top, a tick out at its foot
    float RL = 0.762 * R;
    float tl = (132.0 - aa) / 102.0;
    c = put(c, vec3(0.804), cov(abs(r - RL) - 0.7) * step(0.0, tl) * step(tl, 1.0));
    vec2 f0 = vec2(sin(radians(132.0)), -cos(radians(132.0))) * RL, f1 = vec2(sin(radians(136.5)), -cos(radians(136.5))) * (RL + 0.045 * R);
    vec2 qa = vec2(abs(q.x), q.y), ba = f1 - f0;
    float h = clamp(dot(qa - f0, ba) / dot(ba, ba), 0.0, 1.0);
    c = put(c, vec3(0.804), cov(length(qa - f0 - ba * h) - 0.7));
    // --- the inner disc: sunk (a shadow under its rim at the top), a fine light rim strongest at its top
    float RI = 0.51 * R;
    if (r < RI) {
        vec3 dc = vec3(0.157, 0.149, 0.149);
        dc *= 1.0 - 0.55 * exp(-(RI - r) / 9.0) * clamp(-q.y / RI + 0.3, 0.0, 1.0);
        c = dc;
    }
    c = put(c, vec3(0.796, 0.796, 0.808), cov(abs(r - RI) - 0.7) * (0.3 + 0.7 * pow((up + 1.0) * 0.5, 1.6)));
    // --- the glass: a faint diagonal sheen
    float dg = (q.x + q.y) / R;
    c += (1.0 - c) * (0.075 * exp(-pow((dg + 0.55) / 0.3, 2.0)) + 0.03 * exp(-pow((dg + 1.0) / 0.06, 2.0)));
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

const ROGEAR = `// The Rosso theme's gear in its inner disc (GLSL ES 1.00), drawn from the font's glyph atlas bound to u_font: on a change
// the old gear slides out (up on an upshift, down on a downshift) as the new one slides in from the other side, about a
// quarter second, eased, the leaving one dimming; both clipped to the disc. Transparent round the glyphs.
precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform sampler2D u_font;
uniform vec4 u_atlas;   // its columns, rows, cell w, cell h
uniform vec4 u_gear;    // the old glyph's index, the new one's (< 0: none), progress 0..1, direction (1 up, -1 down)
uniform vec4 u_pen;     // the old glyph's x shift, the new one's; the travel px; the disc's radius
uniform vec4 u_color;

float glyph(vec2 p, float code, float dx, float dy) {
    if (code < 0.0) return 0.0;
    vec2 lp = p - (u_size * 0.5 - u_atlas.zw * 0.5) - vec2(dx, dy);
    if (lp.x < 0.0 || lp.y < 0.0 || lp.x > u_atlas.z || lp.y > u_atlas.w) return 0.0;
    float col = mod(code, u_atlas.x), row = floor(code / u_atlas.x);
    return texture2D(u_font, vec2((col * u_atlas.z + lp.x) / (u_atlas.x * u_atlas.z), (row * u_atlas.w + lp.y) / (u_atlas.y * u_atlas.w))).r;
}
void main() {
    vec2 p = v_uv * u_size;
    float t = u_gear.z, e = t * t * (3.0 - 2.0 * t), D = u_pen.z, s = -u_gear.w;
    float a = 0.0;
    if (t < 1.0) a = max(a, glyph(p, u_gear.x, u_pen.x, s * D * e) * (1.0 - 0.6 * e));
    a = max(a, glyph(p, u_gear.y, u_pen.y, -s * D * (1.0 - e)) * (0.4 + 0.6 * e));
    a *= clamp(u_pen.w - 3.0 - length(p - u_size * 0.5), 0.0, 1.0);
    gl_FragColor = vec4(u_color.rgb, u_color.a * a);
}
`;

const VIBASE = `// The Viaggio theme's backdrop in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_viaggio.py:
// Waze's map through the whole panel while it shows (u_hole), darkened toward its edges round the car's arrow (and a
// step more at night), or a dark backdrop while it doesn't; the tach's soft shadow on it; a rounded glass bar for the
// gauges with a fine line of the face's colour along its top; the turn card's dark rounded plate while a turn shows,
// its edge glowing in the face's colour when the turn is near. The tach, the words and the turn picture are layers over it.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;     // the tach: centre x, y, its housing's radius; night 0 / 1
uniform vec4 u_hole;    // the map: x, y, w, h while it shows (w 0: none)
uniform vec2 u_aim;     // the car's arrow on the panel (the vignette's middle)
uniform vec4 u_bar;     // the gauges' bar: x0, y0, x1, y1
uniform vec4 u_card;    // the turn card: x0, y0, x1, y1
uniform vec2 u_cardS;   // the card: shown 0 / 1, near 0 / 1
uniform vec3 u_face;    // the face's colour (the bar's line, the near card's edge)

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main() {
    vec2 p = v_uv * u_size;
    float night = u_geo.w;
    bool mapUp = u_hole.z > 0.0;
    bool mapOn = mapUp && p.x >= u_hole.x && p.y >= u_hole.y && p.x <= u_hole.x + u_hole.z && p.y <= u_hole.y + u_hole.w;
    // what lies under the pieces: the map darkened toward its edges (alpha: how dark), or the dark backdrop
    vec3 c = vec3(0.024, 0.027, 0.04);
    float a = 1.0;
    if (mapOn) {
        float dd = pow((p.x - u_aim.x) / 1050.0, 2.0) + pow((p.y - u_aim.y) / 520.0, 2.0);
        a = pow(clamp((dd - 0.12) / 0.9, 0.0, 1.0), 1.3) * 0.82;
        a = a + (1.0 - a) * 0.28 * night;
        // its sides fade into black over 170 px, its top and foot a little
        float e = clamp(min(p.x - u_hole.x, u_hole.x + u_hole.z - p.x) / 170.0, 0.0, 1.0);
        e = e * e * (3.0 - 2.0 * e);
        a = 1.0 - (1.0 - a) * e * (1.0 - 0.35 * clamp((abs(p.y - 300.0) - 230.0) / 130.0, 0.0, 1.0));
    } else if (mapUp) {
        c = vec3(0.024, 0.027, 0.04);
    } else {
        float t = exp(-pow((p.x - 1000.0) / 900.0, 2.0) - pow((p.y - 330.0) / 420.0, 2.0));
        c = vec3(0.039, 0.039, 0.051) + vec3(0.063, 0.063, 0.078) * t;
        c = mix(c, u_face, cov(abs(p.y - 452.0) - 0.5) * step(860.0, p.x) * step(p.x, 1160.0) * 0.8);
    }
    // the tach's shadow (its housing covers the rest)
    float sd = length((p - u_geo.xy - vec2(0.0, 10.0)) * vec2(1.0, 0.92)) - u_geo.z;
    float sh = clamp(1.0 - sd / 34.0, 0.0, 1.0) * 0.85;
    if (mapOn) a = a + (1.0 - a) * sh; else c *= 1.0 - sh;
    // pieces over it: the gauges' glass bar, the turn card
    vec3 pc = vec3(0.0);
    float pa = 0.0;
    vec2 bh = (u_bar.zw - u_bar.xy) * 0.5;
    float bd = rbox(p, u_bar.xy + bh, bh, bh.y);
    if (bd < 1.0) {
        float t = (p.y - u_bar.y) / (u_bar.w - u_bar.y);
        vec3 g = vec3(0.063 + 0.086 * max(0.0, 1.0 - t * 2.2)) * (1.0 - 0.35 * night);
        g = mix(g, vec3(0.39, 0.39, 0.42), cov(abs(bd + 0.5) - 0.5));
        g = mix(g, u_face, cov(abs(p.y - u_bar.y - 4.0) - 1.0) * step(u_bar.x + 40.0, p.x) * step(p.x, u_bar.z - 40.0) * 0.82);
        pc = g; pa = cov(bd);
    }
    if (u_cardS.x > 0.5) {
        vec2 ch = (u_card.zw - u_card.xy) * 0.5;
        float cd = rbox(p, u_card.xy + ch, ch, 16.0);
        float nr = u_cardS.y;
        float glow = nr * exp(-max(cd, 0.0) / 8.0) * 0.55 * step(0.0, cd);
        if (glow > 0.003) { pc = mix(pc, u_face, glow / max(glow + pa * (1.0 - glow), 0.001)); pa = pa + (1.0 - pa) * glow; }
        if (cd < 1.0) {
            vec3 k = vec3(0.039, 0.039, 0.047);
            k = mix(k, mix(vec3(0.353, 0.353, 0.376), u_face, nr), cov(abs(cd + 0.5) - 0.5 - nr * 0.5));
            pc = k; pa = cov(cd) * 0.94 + nr * cov(cd) * 0.06;
        }
    }
    // put the pieces over what lies under them (straight alpha)
    float oa = pa + a * (1.0 - pa);
    vec3 oc = (pc * pa + c * a * (1.0 - pa)) / max(oa, 0.001);
    gl_FragColor = vec4(clamp(oc, 0.0, 1.0), oa);
}
`;

const VITACH = `// The Viaggio theme's rev counter (GLSL ES 1.00): a smoked glass housing with a lit edge, a grey bezel, a black face
// with a band in the face's colour (white, yellow, silver, red or black: u_face; warmer and dimmer at night) and its
// top in the zone's colour, fine white marks, a red arc from 7 to 8, a red needle to the revs, a black middle and the
// foot cut away for the gear. The numbers and the words are layers over it.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), the face's radius, revs 0..1 of 0..8
uniform vec3 u_face;    // the band's colour
uniform vec3 u_zone;    // its top's (6.7..8)
uniform vec4 u_misc;    // night 0 / 1, a white needle 0 / 1 (the red face), 0, 0

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }

void main() {
    vec2 q = v_uv * u_size - u_tach.xy;
    float R = u_tach.z, r = length(q);
    if (r > R + 33.0) { gl_FragColor = vec4(0.0); return; }
    float a = degrees(atan(q.x, -q.y)), up = clamp(-q.y / max(r, 1.0), -1.0, 1.0);
    vec3 face = u_face, zone = u_zone;
    if (u_misc.x > 0.5) { face *= vec3(0.92, 0.72, 0.5); zone *= vec3(0.9, 0.75, 0.6); }
    vec3 c = vec3(0.086, 0.09, 0.106);                                   // the housing
    c = put(c, vec3(0.275 + 0.59 * pow(max(up, 0.0), 2.0)), cov(abs(r - R - 31.0) - 1.0));
    c = put(c, vec3(0.141, 0.141, 0.157), cov(r - R - 18.0));            // the bezel
    c = put(c, vec3(0.47, 0.47, 0.494), cov(abs(r - R - 18.0) - 1.0));
    if (r < R + 0.5) {
        vec3 f = vec3(0.039, 0.039, 0.043);
        float f8 = (a + 127.0) / 254.0;
        float r0 = R * 0.53, r1 = R * 0.86;
        if (r > r0 && r < r1 && f8 >= 0.0 && f8 <= 1.0) f = f8 < 0.84 ? face : zone;
        // the foot cut away (the gear's place), the middle black
        if (abs(a) > 150.0 && r > r0 - 2.0) f = vec3(0.039, 0.039, 0.043);
        if (r < r0) f = vec3(0.047, 0.047, 0.051);
        // the marks: a long one each thousand, short ones each hundred, to 7
        float m = 254.0 / 80.0, k = (a + 127.0) / m, mk = abs(fract(k + 0.5) - 0.5) * radians(m) * r;
        bool big = abs(mod(floor(k + 0.5), 10.0)) < 0.5;
        if (k > -0.5 && k < 70.5) f = put(f, vec3(0.9, 0.9, 0.918), cov(mk - (big ? 2.0 : 0.5)) * step(R - (big ? 16.0 : 11.0), r) * step(r, R - 4.0));
        // the red arc 7..8
        f = put(f, vec3(0.9, 0.133, 0.11), cov(abs(r - R + 12.0) - 4.0) * step(-127.0 + 254.0 * 7.0 / 8.0, a) * step(a, 127.0));
        // the needle to the revs, over the band
        float na = radians(-127.0 + 254.0 * u_tach.w);
        vec2 nd = vec2(sin(na), -cos(na));
        float al = dot(q, nd), pe = abs(dot(q, vec2(-nd.y, nd.x)));
        f = put(f, mix(vec3(0.784, 0.078, 0.063), vec3(0.96), u_misc.y), cov(pe - 2.0) * step(r0, al) * step(al, r1));
        c = f;
    }
    c = put(c, vec3(0.031), cov(abs(r - R) - 0.8) * 0.8);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), cov(r - R - 33.0));
}
`;

const NOBASE = `// The Notte theme's backdrop in one cluster-render "effect" layer (GLSL ES 1.00), layout made by tools/gen_notte.py: a deep
// navy ground, blue light rising in the lower corners; a header band whose foot is a blue-lit line sweeping up round the
// tach's bezel, a fine glass line under it; the two side panels (rounded, set in a dark recess, a light top rim): the left
// one Waze's map (u_hole) or the drive readouts, the turn card's plate over the map; the right one dark glass with the
// art tile and the song's progress; the tach's shadow; the bottom panel's border, curving up at its ends into the pods.
// The tach, the pods (pictures), the bottom gauges and every word are layers over it. Mirrored about x 960 where both sides match.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;     // the tach's centre x, y, its bezel's outer radius; the bottom panel's top y
uniform vec4 u_hole;    // Waze's map in the left panel while it shows (w 0: none)
uniform vec4 u_card;    // the turn card: left, top, right, bottom
uniform vec2 u_cardS;   // the card shows 0 / 1, the turn is near 0 / 1
uniform vec4 u_tile;    // the art tile: left x, top y, size; night 0 / 1
uniform vec4 u_prog;    // the song's progress: left x, right x, y, done 0..1 (< 0: none)

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }
float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return b + (a - b) * h - k * h * (1.0 - h); }
// a line along y = f(x) that rises round the bezel: flat at y0, joining the circle of radius r round the tach (soft k)
float rise(float x, float y0, float r, float k) {
    float dx = x - u_geo.x;
    float yc = abs(dx) < r ? u_geo.y - sqrt(r * r - dx * dx) : 999.0;
    return smin(y0, yc, k);
}
// the bottom panel's top: flat, curving up over the last 150 px toward each side's pod
float bottomY(float x) {
    float q = min(x, 1920.0 - x), t = clamp((300.0 - q) / 150.0, 0.0, 1.0);
    return u_geo.w - 70.0 * pow(t, 2.2);
}

void main() {
    vec2 p = v_uv * u_size;
    vec2 C = u_geo.xy;
    float RT = u_geo.z, dx = p.x - C.x, d = length(p - C);
    float xm = min(p.x, 1920.0 - p.x);          // as on the left side
    bool right = p.x > C.x;
    // --- the ground: near-black navy, blue light rising in the lower corners, a faint navy round the tach
    // (fading to black down to the bottom panel's border: no hard edge there, car photo Dec 5 2026)
    float b = exp(-pow((xm + 20.0) / 190.0, 2.0) - pow((p.y - 440.0) / 220.0, 2.0)) * smoothstep(0.0, 1.0, (bottomY(p.x) - p.y) / 130.0);
    vec3 c = vec3(4.0 + 14.0 * b, 5.0 + 66.0 * b, 7.0 + 126.0 * b) / 255.0;
    float t = exp(-pow((d - RT - 20.0) / 80.0, 2.0)) * 0.5 + exp(-pow(dx / 600.0, 2.0) - pow((p.y - 330.0) / 300.0, 2.0)) * 0.35;
    c += vec3(6.0, 12.0, 22.0) / 255.0 * t;
    // --- the header band: navy, brighter toward the tach; its foot rises round the bezel, a black channel under it
    float foot = rise(p.x, 132.0, RT + 3.0, 34.0);
    if (p.y > 30.0 && p.y < foot && d > RT + 1.0) {
        float v = clamp((p.y - 30.0) / 60.0, 0.0, 1.0), n = exp(-max(abs(dx) - RT, 0.0) / 260.0);
        vec3 band = vec3(6.0 + 6.0 * n + 4.0 * v, 9.0 + 16.0 * n + 6.0 * v, 14.0 + 30.0 * n + 10.0 * v) / 255.0;
        c = p.y < 128.0 ? max(c, band) : band;
    }
    if (p.y > foot && p.y < C.y && d > RT && d < RT + 15.0 && p.y > 140.0 && p.y < 520.0) c = vec3(3.0, 4.0, 6.0) / 255.0;
    // --- the side panels: rounded, the left edge bowing out; a dark recess round them; the inner end under the tach's side
    float PL = 172.0 + 40.0 * pow((p.y - 348.0) / 190.0, 2.0);
    float sd = max(max(PL - xm, 158.0 - p.y), p.y - 514.0);
    if (xm < 228.0 && p.y < 236.0) sd = max(sd, length(vec2(xm, p.y) - vec2(228.0, 236.0)) - 78.0);
    float fy = clamp((p.y - 158.0) / 356.0, 0.0, 1.0);
    float ma = 0.0;
    if (sd < 20.0 && d > RT) {
        float inn = smoothstep(RT + 8.0, RT + 40.0, d);      // the panel's end sinks into the channel by the tach
        if (sd > 0.0) {
            c = vec3(3.0, 4.0, 6.0) / 255.0;
            c = put(c, vec3(78.0, 88.0, 108.0) / 255.0, cov(abs(sd - 19.0) - 0.5) * exp(-pow((p.y - 150.0) / 40.0, 2.0)) * 0.8);
        } else {
            vec3 body = mix(vec3(13.0, 32.0, 46.0), vec3(7.0, 14.0, 22.0), clamp((fy - 0.1) * 3.0, 0.0, 1.0)) / 255.0;
            if (right) {     // dark glass: darker inside, lighter along its top
                float g = 0.5 + 0.3 * exp(-(p.y - 160.0) / 40.0);
                body *= 1.0 - (1.0 - g) * clamp(-sd / 14.0, 0.0, 1.0);
            }
            c = body;
            // the rim: a light line along the top fading down the sides, blue down the outer edge, blue light at the foot
            c = put(c, mix(vec3(182.0, 192.0, 206.0), vec3(30.0, 40.0, 56.0), clamp(fy * 1.6, 0.0, 1.0)) / 255.0, cov(abs(sd + 0.8) - 0.6));
            c = put(c, vec3(44.0, 70.0, 110.0) / 255.0, cov(abs(sd + 1.5) - 1.0) * step(xm, 240.0) * step(198.0, p.y) * step(p.y, 504.0));
            float fb = exp(-max(514.0 - p.y, 0.0) / 3.0) * smoothstep(200.0, 330.0, xm);
            c += vec3(60.0, 140.0, 255.0) / 255.0 * fb * 0.55 * step(-2.5, sd);
            if (!right) {
                // Waze's map: the whole panel inside its rim, faded in from the left edge and the tach's side
                if (u_hole.z > 0.0) {
                    ma = clamp((p.y - 161.0) / 5.0, 0.0, 1.0) * clamp((xm - PL - 2.0) / 6.0, 0.0, 1.0) * clamp((d - RT - 16.0) / 26.0, 0.0, 1.0)
                         * clamp((514.0 - p.y - 3.0) / 4.0, 0.0, 1.0);
                } else {
                    // the readouts' grid: faint lines between the four
                    float gx = cov(abs(p.x - 455.0) - 0.5) * step(248.0, p.y) * step(p.y, 472.0);
                    float gy = cov(abs(p.y - 360.0) - 0.5) * step(236.0, p.x) * step(p.x, 676.0);
                    c = put(c, vec3(40.0, 62.0, 86.0) / 255.0, max(gx, gy) * 0.7);
                }
                // the turn card's plate (Apple Maps or BMW's own guidance), over the map; its edge blue while the turn is near
                if (u_cardS.x > 0.5) {
                    vec2 cc = (u_card.xy + u_card.zw) * 0.5, ch = (u_card.zw - u_card.xy) * 0.5;
                    float cd = rbox(p, cc, ch, 13.0);
                    float shd = 0.6 * clamp(1.0 - rbox(p - vec2(0.0, 4.0), cc, ch, 13.0) / 10.0, 0.0, 1.0);
                    ma *= 1.0 - shd;
                    c *= 1.0 - shd * 0.6;
                    if (cd < 0.5) {
                        ma = 0.0;
                        c = put(c, vec3(8.0, 10.0, 13.0) / 255.0, cov(cd) * 0.94);
                        c = put(c, u_cardS.y > 0.5 ? vec3(60.0, 160.0, 255.0) / 255.0 : vec3(150.0, 156.0, 166.0) / 255.0, cov(abs(cd + 0.8) - 0.6));
                    }
                }
            } else {
                // the art tile: deep violet, lighter at its top, a fine edge; the progress: a track, violet to the song's place
                float td = rbox(p, u_tile.xy + u_tile.z * 0.5, vec2(u_tile.z * 0.5), 12.0);
                float ty = clamp((p.y - u_tile.y) / u_tile.z, 0.0, 1.0);
                c = put(c, mix(vec3(58.0, 30.0, 92.0), vec3(18.0, 14.0, 40.0), ty) / 255.0, cov(td));
                c = put(c, vec3(86.0, 80.0, 120.0) / 255.0, cov(abs(td) - 0.6));
                float px = u_prog.x + (u_prog.y - u_prog.x) * max(u_prog.w, 0.0);
                float pd = rbox(p, vec2((u_prog.x + u_prog.y) * 0.5, u_prog.z), vec2((u_prog.y - u_prog.x) * 0.5, 3.0), 3.0);
                c = put(c, (u_prog.w >= 0.0 && p.x <= px) ? vec3(160.0, 80.0, 255.0) / 255.0 : vec3(60.0, 66.0, 80.0) / 255.0, cov(pd));
                if (u_prog.w >= 0.0) {
                    float hd = length(p - vec2(px, u_prog.z));
                    c += vec3(0.55, 0.35, 1.0) * exp(-hd / 7.0) * 0.35;
                    c = put(c, vec3(240.0, 232.0, 255.0) / 255.0, cov(hd - 8.0));
                }
            }
            c = mix(vec3(3.0, 4.0, 6.0) / 255.0, c, inn);
            ma *= inn;
        }
    }
    // --- the header's foot line: blue-lit, brightest near the tach, a glow under it; the panels' glass line under that
    float fdx = (rise(p.x + 1.0, 132.0, RT + 3.0, 34.0) - rise(p.x - 1.0, 132.0, RT + 3.0, 34.0)) * 0.5;
    float fl = abs(p.y - foot) / sqrt(1.0 + fdx * fdx);
    // the line fades out as it climbs the bezel: it doesn't ring the tach's top
    float climb = smoothstep(0.0, 1.0, (foot - 62.0) / 62.0);
    float fa = clamp(min(p.x - 150.0, 1770.0 - p.x) / 200.0, 0.0, 1.0) * step(RT + 3.0, d) * climb;
    float near = exp(-max(abs(dx) - 150.0, 0.0) / 220.0);
    c += vec3(40.0, 130.0, 255.0) / 255.0 * exp(-pow(fl / 5.0, 2.0)) * 0.6 * fa * (0.5 + 0.5 * near);
    c = put(c, vec3(80.0 + 90.0 * near, 140.0 + 90.0 * near, 230.0 + 25.0 * near) / 255.0, cov(fl - 1.0) * fa);
    float g2 = rise(p.x, 158.0, RT + 1.0, 20.0);
    float g2d = (rise(p.x + 1.0, 158.0, RT + 1.0, 20.0) - rise(p.x - 1.0, 158.0, RT + 1.0, 20.0)) * 0.5;
    float ga = clamp(min(p.x - 170.0, 1750.0 - p.x) / 120.0, 0.0, 1.0) * step(RT + 3.0, d) * smoothstep(0.0, 1.0, (g2 - 96.0) / 56.0);
    c = put(c, vec3(214.0, 230.0, 255.0) / 255.0, cov(abs(p.y - g2) / sqrt(1.0 + g2d * g2d) - 0.9) * ga * 0.94);
    // --- the tach's shadow round its bezel
    c *= 1.0 - 0.75 * exp(-max(length(p - C - vec2(0.0, 10.0)) - RT, 0.0) / 14.0) * step(RT, d);
    // --- the bottom panel: black under a line that runs straight under the tach and curves up into the pods, a cool white
    // brightest under the tach, blue as it rises, a blue glow under it; the corners' blue light faint through the black
    float by = bottomY(p.x), up = clamp((300.0 - xm) / 150.0, 0.0, 1.0);
    float byd = (bottomY(p.x + 1.0) - bottomY(p.x - 1.0)) * 0.5;
    float bl = (p.y - by) / sqrt(1.0 + byd * byd);
    if (bl > 0.0) c = vec3(4.0, 5.0, 7.0) / 255.0;
    float tt = exp(-pow(dx / 620.0, 2.0));
    float e = (xm > 152.0 ? 1.0 : clamp((xm - 146.0) / 6.0, 0.0, 1.0)) * (1.0 - 0.75 * pow(up, 3.0));
    c += vec3(50.0, 130.0, 255.0) / 255.0 * exp(-pow((bl - 3.0) / 4.0, 2.0)) * (110.0 * tt + 170.0 * up) / 255.0 * e * 0.8;
    vec3 lc = vec3(60.0 + 180.0 * tt - 10.0 * up, 70.0 + 174.0 * tt + 70.0 * up, 90.0 + 164.0 * tt + 150.0 * up) / 255.0;
    c = put(c, min(lc * e, vec3(1.0)), cov(abs(bl) - 0.9) * e);
    // deeper blacks: the darks pulled down, the lights kept (not the map's)
    c = pow(clamp(c, 0.0, 1.0), vec3(1.22));
    if (u_tile.w > 0.5) c *= 0.8;
    gl_FragColor = vec4(c, 1.0 - ma);
}
`;

const NOTACH = `// The Notte theme's rev counter (GLSL ES 1.00), layout made by tools/gen_notte.py: a chrome bezel, full width across the
// top and thinner as it rounds to the foot (a dark gap inside it there), the ticks mirrored faintly in its inner wall; a
// charcoal scale band (white ticks, a yellow zone to 7 and a red one to 8, each with a bright glowing arc along the rim,
// the redline a hot line), a dark inner face, a hub with its own chrome ring and a glass sheen, the gear's box under the
// speed. Cut off at the bottom panel's border (u_tach.w). The numbers, the speed and the gear are text layers over it,
// the needle a layer over those.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), the bezel's outer radius, the bottom panel's top y (this layer)
uniform vec4 u_misc;    // night 0 / 1
uniform vec2 u_shift;   // the shift light: count 0..1 (the red zone brightens), flash 0 / 1 (the band and the wall go red)

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }

void main() {
    vec2 p = v_uv * u_size, q = p - u_tach.xy;
    float RO = u_tach.z, d = length(q);
    if (d > RO + 1.0 || p.y > u_tach.w) { gl_FragColor = vec4(0.0); return; }
    const float S = 1.15;
    float a = degrees(atan(q.x, -q.y));                    // 0 at 12 o'clock, clockwise
    float top = max(cos(radians(a)), 0.0);
    float BW = 14.0 * S, RI = RO - BW, RF = RI - 7.0 * S;  // the bezel's full width, its inner edge, the face's edge
    vec3 c = vec3(0.016, 0.02, 0.027);
    // --- the bezel: a chrome tube, brightest across its top, thinner toward the foot (a dark gap inside it there)
    float bw = (6.0 + 8.0 * pow((1.0 + cos(radians(a))) * 0.5, 1.3)) * S;
    if (d > RO - bw) {
        float u = (RO - d) / bw, prof = pow(sin(3.14159 * clamp(u, 0.0, 1.0)), 0.7);
        vec3 hi = mix(vec3(128.0, 136.0, 150.0), vec3(250.0, 252.0, 255.0), pow(top, 0.7)) / 255.0;
        c = mix(vec3(14.0, 16.0, 20.0) / 255.0, hi, prof);
        c = put(c, vec3(1.0), cov(abs(d - RO + 2.2 * S) - 0.6) * 0.78 * pow(top, 3.0));
    }
    // a slim dark ring inside the bezel, then a grey one
    c = put(c, vec3(3.0, 4.0, 6.0) / 255.0, cov(abs(d - RI + 2.5 * S) - 2.0 * S));
    // a small soft grey lip round the face's edge, from the first number round to the last (a little lighter across the top)
    c = put(c, mix(vec3(52.0, 56.0, 66.0), vec3(84.0, 89.0, 100.0), top) / 255.0, exp(-pow((d - RI + 5.6 * S) / (1.7 * S), 2.0)) * 0.9 * smoothstep(-134.0, -128.0, a) * (1.0 - smoothstep(112.0, 118.0, a)));
    // the ticks mirrored in the bezel's inner wall, all the way round the scale (not in the zones)
    float A0 = -128.0, SW = 240.0;
    float f = (a - A0) / SW * 80.0, k = floor(f + 0.5), m = abs(f - k) * radians(SW / 80.0) * d;
    bool big = abs(mod(k, 10.0)) < 0.5, hlf = abs(mod(k, 5.0)) < 0.5;
    if (d > RF + 1.5 * S && d < RO - bw + 2.0 && k >= 0.0 && k < 63.0) {
        float len = big ? 9.0 : hlf ? 6.0 : 4.5;
        // strongest across the top, fainter down the sides (the left side's ticks show a little too)
        float rl = cov(m - (big ? 1.8 : hlf ? 0.9 : 0.6) * S) * step(d, RF + len * S) * (0.5 + 0.5 * pow(top, 1.5));
        c = put(c, vec3(0.92, 0.94, 0.98), rl * (big ? 0.59 : 0.41));
    }
    // the zones' glow mirrored in the bezel's inner wall (where the ticks are mirrored), not on its chrome lip: yellow by
    // 6.3..7, red by 7..8, brightest next to the face
    if (d >= RF && d < RO - bw + 1.0) {
        float zv = (a - A0) / SW * 8.0;
        float ze = max(clamp((zv - 6.3) * 8.0, 0.0, 1.0) * clamp((8.02 - zv) * 20.0, 0.0, 1.0), u_shift.y * step(-0.05, zv) * step(zv, 8.02));
        vec3 zc = (zv < 7.0 && u_shift.y < 0.5) ? vec3(1.0, 0.87, 0.14) : vec3(1.0, 0.13, 0.12);
        float zf = clamp((d - RF) / max(RO - bw - RF, 1.0), 0.0, 1.0);
        c = mix(c, zc * (0.8 - 0.45 * zf), ze * (0.9 - 0.35 * zf) * clamp(RO - bw + 1.0 - d, 0.0, 1.0));
    }
    if (d < RF) {
        // --- the face: a charcoal scale band (lighter at its upper left, darker under the bezel), a dark middle
        float lt = 0.5 + 0.5 * (-(q.x + q.y) / (RF * 1.414));
        float RS = RF - 86.0 * S;                          // the step down from the scale band to the dark gap round the hub
        float v = d > RS ? (44.0 + 14.0 * lt * lt - 12.0 * max((d - (RF - 16.0 * S)) / (16.0 * S), 0.0)) : (8.0 + 6.0 * lt * lt - 3.0 * pow(d / RF, 4.0));
        c = vec3(v, v * (d > RS ? 1.02 : 1.04), v * (d > RS ? 1.07 : 1.16)) / 255.0;
        // the bezel's shadow on the face, the step's: dark under it, a faint light edge on its lower right
        c *= 1.0 - (0.47 + 0.31 * top) * exp(-(RF - d) / (5.0 * S));
        c *= 1.0 - 0.66 * exp(-pow((d - RS + 1.0) / (3.0 * S), 2.0));
        c = put(c, mix(vec3(40.0, 44.0, 52.0), vec3(110.0, 116.0, 128.0), max(cos(radians(a - 140.0)), 0.0)) / 255.0, cov(abs(d - RS - 1.5 * S) - 0.6 * S));
        // --- the zones: yellow 6.3..7, red 7..8: dark and see-through inside, a bright band along the rim, glowing
        float rv = (a - A0) / SW * 8.0;
        if (d > RS && rv > 6.3 && rv < 8.0) {
            float u = (d - RS) / (85.0 * S), e = min(min((rv - 6.3) * 6.0, (8.0 - rv) * 30.0), 1.0);
            vec3 zi, zo; float al;
            if (rv < 7.0) { zi = vec3(120.0, 110.0, 8.0); zo = vec3(190.0, 176.0, 16.0); al = 0.8; if (u > 0.6) { zi = zo = vec3(255.0, 226.0, 36.0); al = 0.97; } }
            else {
                zi = vec3(34.0, 2.0, 4.0); zo = vec3(96.0, 6.0, 10.0); al = 0.7 + 0.2 * u;
                if (u > 0.6) { zi = vec3(228.0, 18.0, 24.0); zo = vec3(255.0, 44.0, 40.0); al = 0.98; }
                if (u < 0.04) { zi = zo = vec3(200.0, 20.0, 24.0); al = 0.9; }
            }
            c = mix(c, mix(zi, zo, pow(u, 1.3)) / 255.0, al * e);
        }
        float rg = exp(-pow((d - RF + 14.0 * S) / (11.0 * S), 2.0));
        c += vec3(1.0, 0.12, 0.12) * rg * 0.2 * step(7.0, rv) * step(rv, 8.0);
        c += vec3(1.0, 0.86, 0.16) * rg * 0.08 * step(6.35, rv) * step(rv, 7.0);
        c += vec3(1.0, 0.12, 0.12) * rg * 0.5 * u_shift.x * (1.0 - u_shift.y) * step(7.0, rv) * step(rv, 8.0);
        c = mix(c, vec3(1.0, 0.1, 0.06), u_shift.y * 0.5 * step(RS, d));
        // the redline: a hot line across the band, glowing
        float a7 = A0 + SW * 7.0 / 8.0, m7 = abs(a - a7) * 0.01745 * d, on7 = step(RS, d);
        c += vec3(1.0, 0.35, 0.12) * exp(-pow(m7 / (4.0 * S), 2.0)) * 0.5 * on7;
        c = put(c, vec3(1.0, 0.59, 0.24), cov(m7 - 1.2 * S) * on7);
        // --- the ticks: white, long each thousand, mid at the halves; in the zones dark notches, pale pink at 7 and 8
        if (f > -0.5 && f < 80.5 && d > RF - 26.0 * S && d < RF - 4.0 * S) {
            float r0 = RF - (big ? 26.0 : hlf ? 16.0 : 11.0) * S;
            vec3 tc = k < 70.0 ? vec3(238.0, 240.0, 246.0) : big ? vec3(250.0, 190.0, 196.0) : vec3(90.0, 8.0, 10.0);
            if (k >= 63.0 && k < 70.0 && !big) tc = vec3(120.0, 110.0, 10.0);
            c = put(c, tc / 255.0, cov(m - (big ? 2.2 : hlf ? 1.0 : 0.65) * S) * step(r0, d));
        }
        // --- the hub: its shadow, a dark disc, a chrome ring (lit from the upper left), a black edge, a glass sheen
        float RH = 132.0 * S, ah = max(cos(radians(a + 25.0)), 0.0);
        c *= 1.0 - 0.78 * exp(-max(length(q - vec2(0.0, 6.0 * S)) - RH - 9.0 * S, 0.0) / (8.0 * S)) * step(RH + 6.0 * S, d);
        if (d < RH + 9.0 * S) {
            if (d > RH) {
                float u = (d - RH) / (6.0 * S), prof = pow(sin(3.14159 * clamp(u, 0.0, 1.0)), 0.8);
                c = mix(vec3(12.0, 14.0, 18.0) / 255.0, mix(vec3(70.0, 76.0, 88.0), vec3(232.0, 238.0, 250.0), pow(ah, 1.3)) / 255.0, prof * step(u, 1.0));
                c = put(c, vec3(1.0), cov(abs(d - RH - 4.6 * S) - 0.5) * 0.75 * pow(ah, 4.0));
                c = put(c, vec3(0.0), cov(abs(d - RH - 7.6 * S) - 1.2 * S) * 0.92);
            } else {
                c = vec3(7.0, 8.0, 11.0) / 255.0;
                float sh = smoothstep(-0.2, 0.25, -q.y / RH - 0.42) * step(d, RH - 4.0);
                c += vec3(120.0, 150.0, 200.0) / 255.0 * 0.13 * sh;
                // the gear's box under the speed
                vec2 bc = vec2(0.0, 74.0), bh = vec2(62.0, 38.0);
                vec2 bq = abs(q - bc) - bh + 10.4;
                float bd = length(max(bq, 0.0)) + min(max(bq.x, bq.y), 0.0) - 10.4;
                c = put(c, vec3(12.0, 14.0, 19.0) / 255.0, cov(bd));
                c = put(c, vec3(150.0, 158.0, 174.0) / 255.0, cov(abs(bd + 0.9) - 0.85));
            }
        }
    }
    c = pow(clamp(c, 0.0, 1.0), vec3(1.22));                // deeper blacks, as the backdrop's
    if (u_misc.x > 0.5) c *= 0.82;
    gl_FragColor = vec4(c, cov(d - RO) * cov(p.y - u_tach.w + 0.5));
}
`;

const NONEEDLE = `// The Notte theme's needle on a layer of its own over the numbers (GLSL ES 1.00): from the hub's ring to the ticks, red
// with a soft red glow and a pale hot core; the rest see-through. Cut off at the bottom panel's border.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;    // centre x, y (this layer), the face's radius, revs 0..1 of 8000
uniform vec2 u_cut;     // the bottom panel's top y (this layer), 0
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void main() {
    vec2 p = v_uv * u_size, q = p - u_tach.xy;
    float an = radians(-128.0 + 240.0 * u_tach.w);
    vec2 un = vec2(sin(an), -cos(an)), nn = vec2(cos(an), sin(an));
    float r0 = 132.0 * 1.15 + 12.0, r1 = u_tach.z - 7.0;
    float al = dot(q, un), pe = abs(dot(q, nn));
    float seg = clamp(al - r0 + 1.0, 0.0, 1.0) * clamp(r1 - al + 1.0, 0.0, 1.0);
    float tp = clamp((al - r0) / (r1 - r0), 0.0, 1.0), hw = mix(4.8, 2.3, tp);    // wider at the hub, tapering to the tip
    float ge = exp(-pow(pe / (hw + 4.4), 2.0)) * smoothstep(r0 - 8.0, r0 + 6.0, al) * smoothstep(r1 + 8.0, r1 - 6.0, al);
    vec4 o = vec4(1.0, 0.2, 0.12, 0.55 * ge);
    o = mix(o, vec4(1.0, 0.31, 0.235, 1.0), cov(pe - hw) * seg);
    o.rgb = mix(o.rgb, vec3(1.0, 0.86, 0.82), cov(pe - hw * 0.27) * seg * 0.9);
    o.a *= cov(p.y - u_cut.x + 0.5);
    gl_FragColor = o;
}
`;

const NOMARK = `// The reading's mark on a Notte pod's ribbon (GLSL ES 1.00): a short white bar across the ribbon at u_mark, a soft glow
// round it; the rest see-through.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_mark;    // x, y (this layer), half its width, shown 0 / 1
void main() {
    vec2 p = v_uv * u_size;
    float dx = abs(p.x - u_mark.x) - u_mark.z, dy = abs(p.y - u_mark.y);
    float bar = clamp(0.5 - max(dx, dy - 1.7), 0.0, 1.0);
    float glow = exp(-max(dy - 1.7, 0.0) / 2.5) * exp(-max(dx, 0.0) / 2.5) * 0.5;
    gl_FragColor = vec4(1.0, 1.0, 1.0, max(bar, glow) * u_mark.w);
}
`;

const NOBARS = `// Notte's bottom gauges (GLSL ES 1.00), layout made by tools/gen_notte.py: the fuel, a slanted bar in a fine white rim,
// six segments filled white over blue to the level, a red sliver at E and a violet tint over the low end, the half
// marked; two slim slanted bars (boost and oil pressure: blue, light blue, lavender, red) glowing, split in five, a
// white dot at the reading; a fine divider between them. Black elsewhere is see-through (the backdrop's panel shows).
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_fuel;    // the fuel bar (this layer): left x and right x at its foot, top y, foot y
uniform vec2 u_lvl;     // the fuel level 0..1 (< 0: none), 0
uniform vec4 u_bar0;    // a bar (this layer): left x, right x, middle y, the reading 0..1 (< 0: none)
uniform vec4 u_bar1;
uniform vec4 u_div;     // the divider: x, top y, foot y, 0

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 k, float a) { return mix(c, k, clamp(a, 0.0, 1.0)); }
// paint k with coverage v over the straight colour c and its alpha a
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
vec3 barC(float t) {
    vec3 c = t < 0.45 ? mix(vec3(30.0, 120.0, 250.0), vec3(90.0, 200.0, 255.0), t / 0.45)
           : t < 0.7 ? mix(vec3(90.0, 200.0, 255.0), vec3(215.0, 205.0, 255.0), (t - 0.45) / 0.25)
           : t < 0.74 ? mix(vec3(215.0, 205.0, 255.0), vec3(240.0, 40.0, 60.0), (t - 0.7) / 0.04) : vec3(240.0, 40.0, 60.0);
    return c / 255.0;
}

void main() {
    vec2 p = v_uv * u_size;
    vec3 c = vec3(0.0);
    float a = 0.0;
    // --- the fuel
    float FX0 = u_fuel.x, FW = u_fuel.y - u_fuel.x, FY0 = u_fuel.z, FY1 = u_fuel.w, SL = 24.0;
    float off = SL * (FY1 - p.y) / (FY1 - FY0), s = (p.x - off - FX0) / FW;
    float ex = min(s, 1.0 - s) * FW * 0.996, ey = min(p.y - FY0, FY1 - p.y);
    float fe = min(ex, ey);
    if (fe > -1.5) {
        float inF = cov(-fe);
        over(c, a, vec3(10.0, 12.0, 18.0) / 255.0, inF);
        float yy = (p.y - FY0) / (FY1 - FY0);
        vec3 fc = yy < 0.44 ? vec3(250.0, 251.0, 255.0) : yy < 0.54 ? mix(vec3(250.0, 251.0, 255.0), vec3(60.0, 130.0, 245.0), (yy - 0.44) / 0.1) : mix(vec3(60.0, 130.0, 245.0), vec3(30.0, 96.0, 235.0), (yy - 0.54) / 0.46);
        fc /= 255.0;
        if (s < 0.3 && p.y > FY0 + 12.0) fc = mix(fc, vec3(150.0, 60.0, 220.0) / 255.0, 0.43 * (1.0 - s / 0.3));
        float lv = u_lvl.x;
        if (lv > 0.0) c = put(c, fc, cov(-(fe - 2.5)) * cov((s - lv) * FW));
        float sx = s * FW;
        c = put(c, vec3(235.0, 20.0, 30.0) / 255.0, cov(-(ey - 2.5)) * step(1.0, sx) * step(sx, 9.0) * step(0.0, lv));
        float gq = abs(fract(s * 6.0 + 0.5) - 0.5) * FW / 6.0;
        c = put(c, vec3(20.0, 26.0, 40.0) / 255.0, cov(gq - 0.7) * step(0.08, s) * step(s, 0.92) * cov(-(ey - 2.0)));
        over(c, a, vec3(235.0, 238.0, 244.0) / 255.0, cov(abs(fe) - 0.9));
    }
    // the half mark, a little proud of the bar
    float hm = abs(p.x - off - FX0 - 0.5 * FW);
    float hk = cov(hm - 1.2) * step(FY0 - 5.0, p.y) * step(p.y, FY1 + 4.0);
    over(c, a, vec3(250.0, 250.0, 252.0) / 255.0, hk);
    // --- the two bars
    for (int i = 0; i < 2; i++) {
        vec4 B = i == 0 ? u_bar0 : u_bar1;
        float h = 8.0, sl = 6.0, bo = sl * ((B.z + h * 0.5) - p.y) / h;
        float t = (p.x - bo - B.x) / (B.y - B.x), dy = abs(p.y - B.z) - h * 0.5;
        float dx = (min(t, 1.0 - t)) * (B.y - B.x);
        float inB = cov(-min(dx, -dy));
        vec3 bc = barC(clamp(t, 0.0, 1.0));
        // the glow round it
        float gl = exp(-max(max(-dx, dy), 0.0) / 4.0) * 0.45 * step(-12.0, dx);
        over(c, a, bc, gl);
        over(c, a, bc, inB);
        float sq = abs(fract(t * 5.0 + 0.5) - 0.5) * (B.y - B.x) / 5.0;
        c = put(c, vec3(10.0, 20.0, 40.0) / 255.0, cov(sq - 0.6) * step(0.1, t) * step(t, 0.9) * inB);
        if (B.w >= 0.0) {
            float dd = length(p - vec2(B.x + (B.y - B.x) * B.w + sl * 0.5, B.z));
            float dg = exp(-max(dd - 5.0, 0.0) / 4.0) * 0.75;
            over(c, a, vec3(1.0), dg);
            over(c, a, vec3(1.0), cov(dd - 6.0));
        }
    }
    // --- the divider
    float dv = cov(abs(p.x - u_div.x) - 0.7) * step(u_div.y, p.y) * step(p.y, u_div.z);
    over(c, a, vec3(120.0, 126.0, 140.0) / 255.0, dv);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0));
}
`;

const PITACH = `// The Pista theme's rev band and shift lights (GLSL ES 1.00), layout made by tools/gen_pista.py: a wide band of blocks
// along a shallow arch, 0..8000 rpm, five to the thousand: blue-grey silver to 5000, yellow to 6000, red to 8000, each
// shading darker down its depth, fine white lines between them. Lit up to the revs (to the pixel, under a white mark
// that glows); past them the silver goes dark grey, the yellow and red stay showing, dimmer. Over it nine shift lights:
// three green from 3500 rpm (3500, 4000, 4500), three yellow from 5000 and three red spaced on to the shift point (the
// last lit at it); at the shift point all nine flash red. The band's rim, legs and the glowing lines along it are the
// backdrop picture's (tools/gen_pista_pics.py), which draws the same arch. Geometry in panel px (u_org: this layer's
// place); the reference was drawn at 2048 wide, scaled by S = 0.9375 and 10 px down.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;     // this layer's x, y on the panel; night 0 / 1; 0
uniform vec4 u_rev;     // the shift point / 8000, 0, 0, the revs / 8000
uniform vec2 u_shift;   // hud.js _shiftNow: count 0..1 (unused), the flash on 0 / 1

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
const float S = 0.9375;
// the band's top edge (panel y) at panel x, and its slope
float topY(float x) { float u = (x / S - 1024.0) / 629.0, u2 = u * u; return 10.0 + S * (81.0 + 26.6 * u2 + 52.4 * u2 * u2); }
float slope(float x) { float u = (x / S - 1024.0) / 629.0; return (53.2 * u + 209.6 * u * u * u) / 629.0; }
// reference x of each thousand: 408 548 705 866 1025 1187 1342 1497 1648
float xAt(float r) {
    float k = clamp(floor(r / 1000.0), 0.0, 7.0), f = r / 1000.0 - k;
    float a = k < 0.5 ? 408.0 : k < 1.5 ? 548.0 : k < 2.5 ? 705.0 : k < 3.5 ? 866.0 : k < 4.5 ? 1025.0 : k < 5.5 ? 1187.0 : k < 6.5 ? 1342.0 : 1497.0;
    float b = k < 0.5 ? 548.0 : k < 1.5 ? 705.0 : k < 2.5 ? 866.0 : k < 3.5 ? 1025.0 : k < 4.5 ? 1187.0 : k < 5.5 ? 1342.0 : k < 6.5 ? 1497.0 : 1648.0;
    return S * (a + (b - a) * f);
}
// the rpm at panel x along the band, and the panel px per rpm there
vec2 rpmAt(float x) {
    float q = x / S;
    float a, b, k;
    if (q < 548.0) { a = 408.0; b = 548.0; k = 0.0; }
    else if (q < 705.0) { a = 548.0; b = 705.0; k = 1.0; }
    else if (q < 866.0) { a = 705.0; b = 866.0; k = 2.0; }
    else if (q < 1025.0) { a = 866.0; b = 1025.0; k = 3.0; }
    else if (q < 1187.0) { a = 1025.0; b = 1187.0; k = 4.0; }
    else if (q < 1342.0) { a = 1187.0; b = 1342.0; k = 5.0; }
    else if (q < 1497.0) { a = 1342.0; b = 1497.0; k = 6.0; }
    else { a = 1497.0; b = 1648.0; k = 7.0; }
    return vec2(1000.0 * (k + (q - a) / (b - a)), S * (b - a) / 1000.0);
}
// a shift light's colour by its number
vec3 litC(float i) { return i < 2.5 ? vec3(40.0, 238.0, 30.0) / 255.0 : i < 5.5 ? vec3(252.0, 240.0, 10.0) / 255.0 : vec3(253.0, 20.0, 12.0) / 255.0; }

void main() {
    vec2 p = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float a = 0.0;
    float rpm = u_rev.w * 8000.0, sp = max(u_rev.x * 8000.0, 5200.0);
    // --- the band
    float D = 38.0 * S;
    float xT = p.x + slope(p.x) * (p.y - topY(p.x));
    float t0 = topY(xT), sl = slope(xT), n = (p.y - t0) / sqrt(1.0 + sl * sl);
    vec2 rk = rpmAt(xT);
    float r = rk.x, ppr = rk.y;
    if (n > -12.0 && n < D + 12.0 && r > -400.0 && r < 8400.0) {
        float inR = cov(-((r + 60.0) * ppr)) * cov((r - 8080.0) * ppr);
        float inD = cov(-n) * cov(n - D);
        // the backing
        over(c, a, vec3(8.0, 10.0, 14.0) / 255.0, inR * inD);
        // the blocks: a gap at each 200, wider at each thousand
        float j = floor(r / 200.0 + 0.5), g = abs(r - j * 200.0) * ppr;
        float big = abs(mod(j, 5.0)) < 0.5 ? 1.0 : 0.0;
        float gh = (big > 0.5 ? 1.5 : 0.8) * S;
        float inB = cov(gh - g) * step(-0.01, r) * step(r, 8000.01) * inD;
        float v = clamp(n / D, 0.0, 1.0);
        bool lit = r < rpm;
        vec3 ct, cb;
        if (r >= 6000.0) { ct = lit ? vec3(255.0, 30.0, 34.0) : vec3(150.0, 20.0, 24.0); cb = lit ? vec3(190.0, 4.0, 12.0) : vec3(90.0, 4.0, 8.0); }
        else if (r >= 5000.0) { ct = lit ? vec3(255.0, 236.0, 40.0) : vec3(150.0, 132.0, 20.0); cb = lit ? vec3(226.0, 168.0, 0.0) : vec3(110.0, 80.0, 0.0); }
        else { ct = lit ? vec3(200.0, 222.0, 238.0) : vec3(46.0, 52.0, 60.0); cb = lit ? vec3(96.0, 120.0, 140.0) : vec3(20.0, 23.0, 28.0); }
        // the fill's edge exactly at the revs: soften across a pixel
        float e = clamp((rpm - r) * ppr + 0.5, 0.0, 1.0);
        vec3 lt = mix(ct, cb, v) / 255.0;
        vec3 ctu, cbu;
        if (r >= 6000.0) { ctu = vec3(150.0, 20.0, 24.0); cbu = vec3(90.0, 4.0, 8.0); }
        else if (r >= 5000.0) { ctu = vec3(150.0, 132.0, 20.0); cbu = vec3(110.0, 80.0, 0.0); }
        else { ctu = vec3(46.0, 52.0, 60.0); cbu = vec3(20.0, 23.0, 28.0); }
        if (r >= 6000.0) { ct = vec3(255.0, 30.0, 34.0); cb = vec3(190.0, 4.0, 12.0); }
        else if (r >= 5000.0) { ct = vec3(255.0, 236.0, 40.0); cb = vec3(226.0, 168.0, 0.0); }
        else { ct = vec3(200.0, 222.0, 238.0); cb = vec3(96.0, 120.0, 140.0); }
        vec3 bc = mix(mix(ctu, cbu, v), mix(ct, cb, v), e) / 255.0;
        over(c, a, bc, inB);
        // a fine white line between the blocks (not at the thousands), down half the depth; a light top edge
        over(c, a, vec3(1.0), cov(g - 0.5) * (1.0 - big) * step(0.0, n) * step(n, D * 0.55) * 0.67 * step(-0.01, r) * step(r, 8000.01));
        over(c, a, vec3(1.0), cov(n - 3.0 * S) * step(0.0, n) * inR * 0.47);
        // the mark at the revs, glowing
        float xm = xAt(clamp(rpm, 0.0, 8000.0)), dm = abs(xT - xm), on = step(-3.0 * S, n) * step(n, D + 4.0 * S);
        float dmv = max(dm - 2.0 * S, 0.0) + max(max(-3.0 * S - n, n - D - 4.0 * S), 0.0);
        over(c, a, vec3(1.0), exp(-dmv / (4.0 * S)) * 0.55 * step(-12.0, n) * step(n, D + 12.0));
        over(c, a, vec3(1.0), cov(dm - 2.0 * S) * on);
    }
    // --- the shift lights
    if (p.y < 90.0) {
        bool at = rpm >= sp || u_shift.y > 0.5;    // at the shift point (or the count-in's early flash): all nine flash red
        for (int k = 0; k < 9; k++) {
            float i = float(k);
            float cx = S * (728.0 + 74.0 * i), cy = 10.0 + S * 43.0;
            vec2 q = abs(p - vec2(cx, cy));
            float w2 = 31.0 * S, h2 = 10.0 * S, ch = 7.0 * S;
            float d = max(q.y - h2, (q.x + q.y * ch / h2 - w2) / sqrt(1.0 + (ch / h2) * (ch / h2)));
            if (d > 30.0) continue;
            float onAt = i < 2.5 ? 3500.0 + 500.0 * i : 5000.0 + (i - 3.0) * (sp - 5000.0) / 5.0;
            vec3 k3 = litC(i);
            bool lit = rpm >= onAt;
            if (at) { k3 = vec3(253.0, 20.0, 12.0) / 255.0; lit = u_shift.y > 0.5; }
            vec3 kc = lit ? k3 : k3 * 0.16 + 10.0 / 255.0;
            if (lit) over(c, a, kc, exp(-max(d, 0.0) / (9.0 * S)) * 0.7);
            over(c, a, kc, cov(d));
            over(c, a, min(kc * 0.75 + 40.0 / 255.0, vec3(1.0)), cov(abs(d - 3.5 * S) - 0.5) * 0.78);
        }
    }
    if (u_org.z > 0.5) c *= 0.82;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0));
}
`;

const PIBARS = `// The Pista theme's left gauges (GLSL ES 1.00), layout made by tools/gen_pista.py: three slanted bars (oil, coolant,
// boost) on a dark track, filled blue to the reading with a soft glow and a white slanted mark at it; past the warning
// level the track is dark red, and a reading over it fills red from there (its number flashes red: hud.js); boost marks
// the pull's peak in orange. Black elsewhere is see-through.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_b0;      // a bar (this layer): left x, right x, middle y, the reading 0..1 (< 0: none)
uniform vec4 u_b1;
uniform vec4 u_b2;
uniform vec4 u_warn;    // the three bars' warning levels 0..1 (> 1: none), boost's peak 0..1 (< 0: none)
uniform vec2 u_misc;    // night 0 / 1, 0

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void main() {
    vec2 p = v_uv * u_size;
    vec3 c = vec3(0.0);
    float a = 0.0;
    const float S = 0.9375;
    for (int i = 0; i < 3; i++) {
        vec4 B = i == 0 ? u_b0 : i == 1 ? u_b1 : u_b2;
        float W = i == 0 ? u_warn.x : i == 1 ? u_warn.y : u_warn.z;
        float hh = 7.0 * S, sk = 10.0 * S, L = B.y - B.x;
        float dy = p.y - B.z;
        if (abs(dy) > 26.0) continue;
        float xp = p.x + dy * sk * 0.5 / hh, t = (xp - B.x) / L;
        float ex = min(xp - B.x, B.y - xp), ey = hh - abs(dy);
        float inB = cov(-min(ex, ey));
        float v = B.w;
        // the track, its warning zone dark red
        vec3 tc = (W <= 1.0 && t >= W) ? vec3(70.0, 10.0, 14.0) : vec3(34.0, 38.0, 46.0);
        over(c, a, tc / 255.0, inB);
        if (v >= 0.0) {
            float bend = min(v, W), xb = B.x + L * bend, xv = B.x + L * v;
            // blue to the reading (or to the warning level), glowing
            float fb = cov(xp - xb) * inB;
            float tb = clamp((xp - B.x) / max(xb - B.x, 1.0), 0.0, 1.0);
            vec3 bl = vec3(40.0 + 120.0 * tb, 150.0 + 70.0 * tb, 255.0) / 255.0;
            float gd = max(max(xp - xb, B.x - xp), 0.0) + max(-ey, 0.0);
            over(c, a, bl, exp(-gd / (4.0 * S)) * 0.35 * step(-14.0, -abs(dy)) * step(B.x - 8.0, xp) * step(xp, xb + 8.0));
            over(c, a, bl, fb);
            // red from the warning level to a reading over it
            if (W <= 1.0 && v > W) {
                float tr = clamp((xp - B.x - L * W) / max(L * (v - W), 1.0), 0.0, 1.0);
                vec3 rd = vec3(200.0 + 55.0 * tr, 20.0 + 10.0 * tr, 24.0) / 255.0;
                float fr = step(B.x + L * W, xp) * cov(xp - xv) * inB;
                float gr = max(max(xp - xv, B.x + L * W - xp), 0.0) + max(-ey, 0.0);
                over(c, a, rd, exp(-gr / (5.0 * S)) * 0.5 * step(B.x + L * W - 8.0, xp) * step(xp, xv + 10.0) * step(-16.0, -abs(dy)));
                over(c, a, rd, fr);
            }
            // the mark: a white slanted line at the reading, glowing
            float xq = p.x + dy * 0.5, dm = abs(xq - xv);
            float om = step(abs(dy), 12.0 * S);
            over(c, a, vec3(1.0), exp(-max(dm - 1.5 * S, 0.0) / (3.0 * S)) * 0.5 * step(abs(dy), 14.0 * S));
            over(c, a, vec3(1.0), cov(dm - 1.5 * S) * om);
        }
        // boost: the pull's peak, a thin orange slanted line
        if (i == 2 && u_warn.w >= 0.0) {
            float xq = p.x + dy * 0.5, dp = abs(xq - (B.x + L * u_warn.w));
            over(c, a, vec3(255.0, 170.0, 60.0) / 255.0, cov(dp - 1.0 * S) * step(abs(dy), 10.0 * S));
        }
    }
    if (u_misc.x > 0.5) c *= 0.82;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0));
}
`;

const PITYRE = `// The Pista theme's tyres (GLSL ES 1.00), layout made by tools/gen_pista.py: four wheels beside the car (an icon over
// them), each with a lead line out to its pressure: green when fine, yellow when low, red when much lower, grey with no
// reading. Hidden while Waze's map has the panel. Black elsewhere is see-through.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_car;     // the car's middle x, the front wheels' y, the rear wheels' y (this layer); shown 0 / 1
uniform vec4 u_tyre;    // FL, FR, RL, RR: 0 no reading, 1 fine, 2 low, 3 much lower
uniform vec2 u_misc;    // night 0 / 1, 0

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
vec3 stC(float s) { return s < 0.5 ? vec3(90.0, 94.0, 102.0) : s < 1.5 ? vec3(110.0, 230.0, 40.0) : s < 2.5 ? vec3(255.0, 200.0, 20.0) : vec3(255.0, 40.0, 30.0); }

void main() {
    vec2 p = v_uv * u_size;
    vec3 c = vec3(0.0);
    float a = 0.0;
    if (u_car.w < 0.5) { gl_FragColor = vec4(0.0); return; }
    const float S = 0.9375;
    for (int k = 0; k < 4; k++) {
        float sx = (k == 0 || k == 2) ? -1.0 : 1.0, front = k < 2 ? 1.0 : 0.0;
        float st = k == 0 ? u_tyre.x : k == 1 ? u_tyre.y : k == 2 ? u_tyre.z : u_tyre.w;
        vec3 col = stC(st) / 255.0;
        vec2 w = vec2(u_car.x + sx * 62.0 * S, front > 0.5 ? u_car.y : u_car.z);
        vec2 q = abs(p - w) - vec2(9.0, 22.0) * S + 7.0 * S;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 7.0 * S;
        over(c, a, col, exp(-max(d, 0.0) / (5.0 * S)) * 0.55);
        over(c, a, col, cov(d));
        // the lead line out to the pressure
        float yl = w.y + 4.0 * S, x0 = u_car.x + sx * 72.0 * S;
        vec2 a0 = vec2(x0, yl), a1 = vec2(x0 + sx * 14.0 * S, yl), a2 = vec2(x0 + sx * 24.0 * S, yl + (front > 0.5 ? 10.0 : -10.0) * S);
        float dl = min(seg(p, a0, a1), seg(p, a1, a2));
        over(c, a, col, cov(dl - 1.0 * S));
    }
    if (u_misc.x > 0.5) c *= 0.82;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0));
}
`;

const CRTACH = `// The Cromo theme's live tach (GLSL ES 1.00), layout made by tools/gen_cromo.py: the rev band along the face's edge
// (yellow from u_band.z, red from u_band.w of the scale), dim until the needle reaches it, then lit and glowing; at the
// shift flash the whole band lights bright with a red wash round the dial. And the needle: yellow, glowing, its soft
// shadow on the face. The face, ticks, numbers and hub are pictures (tools/gen_cromo_pics.py); the hub is over this.
// Geometry in this layer's px, y down; angles in radians counter-clockwise from 3 o'clock (u_ang: 0 rpm, the scale's end).
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;      // centre x, y, the face's radius, 0
uniform vec4 u_band;     // band radius, width, yellow from, red from (fractions of the scale)
uniform vec4 u_needle;   // tip radius, tail length, width, 1 = a candy-cane needle (red and white stripes), 0 = the yellow bar
uniform vec2 u_ang;      // the angle at 0 and at the scale's end
uniform vec4 u_rev;      // the shift point / scale, 0, 0, the revs / scale
uniform vec2 u_shift;    // hud.js _shiftNow: count, the flash on 0 / 1

const vec3 YEL = vec3(1.0, 0.8235, 0.0);
const vec3 RED = vec3(0.9412, 0.1176, 0.0941);
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void main() {
    vec2 px = v_uv * u_size;
    vec2 q = vec2(px.x - u_geo.x, u_geo.y - px.y);
    float d = length(q);
    float a = atan(q.y, q.x);
    if (a < -1.5707963) a += 6.2831853;
    float t = (u_ang.x - a) / (u_ang.x - u_ang.y);            // 0 at 0 rpm, 1 at the scale's end
    bool flash = u_shift.y > 0.5;
    float rev = u_rev.w;
    vec3 c = vec3(0.0);
    float al = 0.0;
    // the needle's angle and frame
    float na = u_ang.x + (u_ang.y - u_ang.x) * rev;
    vec2 nu = vec2(cos(na), sin(na));
    // its shadow: offset down and right, soft
    vec2 qs = q - vec2(6.0, -8.0);
    float sAlong = dot(qs, nu), sPerp = abs(qs.x * nu.y - qs.y * nu.x);
    float sIn = smoothstep(-u_needle.y - 4.0, -u_needle.y + 4.0, sAlong) * (1.0 - smoothstep(u_needle.x - 4.0, u_needle.x + 4.0, sAlong));
    over(c, al, vec3(0.0), 0.55 * sIn * (1.0 - smoothstep(0.0, u_needle.z * 0.5 + 6.0, sPerp)));
    // the band: dim past the needle, lit up to it, all lit and brighter at the flash
    float bd = abs(d - u_band.x) - u_band.y * 0.5;
    bool inBand = t >= u_band.z && t <= 1.0;
    vec3 bc = t >= u_band.w ? RED : YEL;
    bool lit = flash || t <= rev;
    if (inBand) {
        vec3 k = lit ? (flash ? min(bc + 0.24, vec3(1.0)) : bc) : bc * 0.22;
        over(c, al, k, clamp(0.5 - bd, 0.0, 1.0));
        if (lit) over(c, al, bc, (flash ? 0.75 : 0.5) * exp(-max(bd, 0.0) * max(bd, 0.0) / (flash ? 120.0 : 45.0)));
    }
    // the wash round the dial at the flash
    if (flash && t >= -0.02 && t <= 1.02) over(c, al, RED, 0.28 * exp(-pow(d - u_geo.z - 4.0, 2.0) / 90.0));
    // the needle: a glow, then the bar
    float along = dot(q, nu), perp = abs(q.x * nu.y - q.y * nu.x);
    float inLen = smoothstep(-u_needle.y - 0.5, -u_needle.y + 0.5, along) * (1.0 - smoothstep(u_needle.x - 0.5, u_needle.x + 0.5, along));
    float gl = smoothstep(-u_needle.y - 8.0, -u_needle.y + 2.0, along) * (1.0 - smoothstep(u_needle.x - 2.0, u_needle.x + 8.0, along));
    if (u_needle.w > 0.5) {
        // a candy cane: slanted red and white stripes, a glossy edge on the lit side, a soft warm glow
        float sp = q.x * nu.y - q.y * nu.x;
        float stripe = step(0.5, fract((along + sp * 0.9) / (u_needle.z * 2.4)));
        vec3 k = mix(vec3(0.86, 0.07, 0.1), vec3(0.98, 0.97, 0.96), stripe);
        float edge = clamp(u_needle.z * 0.5 - perp, 0.0, 1.0);
        float rim = smoothstep(u_needle.z * 0.5, u_needle.z * 0.5 - 1.5, perp);
        k *= 0.78 + 0.22 * smoothstep(-u_needle.z * 0.5, u_needle.z * 0.25, -sp);                  // round: darker on the far side
        k += 0.28 * exp(-pow((sp + u_needle.z * 0.22) / (u_needle.z * 0.12), 2.0));                 // a gloss line near the lit side
        over(c, al, vec3(1.0, 0.45, 0.4), 0.32 * gl * exp(-pow(max(perp - u_needle.z * 0.5, 0.0), 2.0) / 26.0));
        over(c, al, min(k, vec3(1.0)), inLen * clamp(u_needle.z * 0.5 - perp + 0.5, 0.0, 1.0));
    } else {
    over(c, al, YEL, 0.45 * gl * exp(-pow(max(perp - u_needle.z * 0.5, 0.0), 2.0) / 30.0));
    over(c, al, YEL, inLen * clamp(u_needle.z * 0.5 - perp + 0.5, 0.0, 1.0));
    }
    gl_FragColor = vec4(c, al);
}
`;

const CRFUEL = `// The Cromo theme's fuel gauge (GLSL ES 1.00), tools/gen_cromo.py: a segmented arc round the left of the dial, E at the
// bottom right to F at the top right, lit from E to the fuel level (the first u_arc.w segments red, the rest yellow,
// with a soft glow), the rest dark grey. The dial, F, E and the pump are the picture under it.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;      // centre x, y (layer px), the segments' middle radius, their width
uniform vec4 u_arc;      // E and F (degrees clockwise from 3 o'clock, screen), segments, red segments
uniform vec2 u_lvl;      // the fuel 0..1 (below 0: unknown), 0

const vec3 YEL = vec3(1.0, 0.8235, 0.0);
const vec3 RED = vec3(0.9216, 0.1098, 0.0863);
const vec3 OFF = vec3(0.18, 0.184, 0.204);
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void main() {
    vec2 p = v_uv * u_size - u_geo.xy;
    float d = length(p);
    float pa = degrees(atan(p.y, p.x));
    if (pa < 0.0) pa += 360.0;
    vec3 c = vec3(0.0);
    float al = 0.0;
    float span = u_arc.y - u_arc.x, step_ = span / u_arc.z;
    float rel = pa - u_arc.x;
    if (rel >= -6.0 && rel <= span + 6.0) {
        float seg = clamp(floor(rel / step_), 0.0, u_arc.z - 1.0);
        float local = rel - seg * step_;
        float gapPx = min(local, step_ - local) * 0.0174533 * d;          // px from the segment's ends
        float radial = abs(d - u_geo.z) - u_geo.w * 0.5;
        float on = (seg + 0.5) / u_arc.z <= u_lvl.x ? 1.0 : 0.0;
        vec3 k = seg < u_arc.w ? RED : YEL;
        float cover = clamp(0.5 - radial, 0.0, 1.0) * clamp(gapPx - 1.6, 0.0, 1.0) * step(0.0, rel) * step(rel, span);
        if (on > 0.5) over(c, al, k, 0.35 * exp(-pow(max(radial, 0.0), 2.0) / 40.0) * step(0.0, rel) * step(rel, span));
        over(c, al, on > 0.5 ? k : OFF, cover);
    }
    gl_FragColor = vec4(c, al);
}
`;

const CRBARS = `// The Cromo theme's readings bars (GLSL ES 1.00), tools/gen_cromo.py: three bars, each the reading as one solid yellow bar
// with a slanted end, the rest six dark grey slanted segments; past its warning level the bar is red with a red glow.
// The labels, the lines under the bars and the values are the picture and text layers.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_x;        // the bars' left x, right x (layer px), the slant px, the height
uniform vec4 u_y;        // the three bars' top y (layer px), 0
uniform vec4 u_v;        // the three readings 0..1 (below 0: unknown), 0
uniform vec4 u_warn;     // the three warning levels 0..1 (over 1: none), 0

const vec3 YEL = vec3(1.0, 0.8235, 0.0);
const vec3 HOT = vec3(1.0, 0.1725, 0.1333);
const vec3 OFF = vec3(0.2745, 0.2824, 0.3059);
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void bar(vec2 px, float y0, float v, float warn, inout vec3 c, inout float al) {
    float h = u_x.w, sl = u_x.z, x0 = u_x.x, x1 = u_x.y;
    float yy = px.y - y0;
    float xs = px.x - sl * (h - clamp(yy, 0.0, h)) / h;                  // slanted x: the top leans right
    float xf = v < 0.0 ? x0 - 3.0 : x0 + (x1 - x0) * clamp(v, 0.0, 1.0);
    bool hot = v >= 0.0 && v >= warn;
    vec3 k = hot ? HOT : YEL;
    float inY = clamp(yy + 0.5, 0.0, 1.0) * clamp(h - yy + 0.5, 0.0, 1.0);
    if (hot) {   // the glow round the red bar
        float dx = max(max(x0 - px.x, xs - xf), 0.0), dy = max(max(-yy, yy - h), 0.0);
        over(c, al, HOT, 0.6 * exp(-(dx * dx + dy * dy) / 50.0));
    }
    if (v >= 0.0) over(c, al, k, inY * clamp(px.x - x0 + 0.5, 0.0, 1.0) * clamp(xf - xs + 0.5, 0.0, 1.0));
    float rs = xf + 3.0, w = (x1 - rs) / 6.0;
    if (xs >= rs && xs <= x1 && w > 2.0) {
        float local = mod(xs - rs, w);
        over(c, al, OFF, inY * clamp(w - 2.0 - local + 0.5, 0.0, 1.0) * clamp(local + 0.5, 0.0, 1.0));
    }
}

void main() {
    vec2 px = v_uv * u_size;
    vec3 c = vec3(0.0);
    float al = 0.0;
    bar(px, u_y.x, u_v.x, u_warn.x, c, al);
    bar(px, u_y.y, u_v.y, u_warn.y, c, al);
    bar(px, u_y.z, u_v.z, u_warn.z, c, al);
    gl_FragColor = vec4(c, al);
}
`;

const COBARS = `// The Corsa theme's BC view gauges (GLSL ES 1.00), tools/gen_corsa.py: two slanted bars of glass segments in the G-meter's
// style (a pale blue rim, nothing inside until lit, a gap between segments), lit to the reading in the rev band's blue and red from the
// warning level up. Panel px through u_org; a bar whose y is below -100 is hidden (the BC view is off).
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_b0;       // bar: x0, x1, y0 (panel px), the reading 0..1 (below 0: unknown)
uniform vec4 u_b1;
uniform vec4 u_cfg;      // height, slant px, segments, gap px
uniform vec4 u_warn;     // the two warning levels 0..1 (over 1: none), 0, 0

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void bar(vec2 px, vec4 b, float warn, inout vec3 c, inout float al) {
    float h = u_cfg.x, sl = u_cfg.y, n = u_cfg.z, gap = u_cfg.w;
    float yy = px.y - b.z;
    if (b.z < -100.0 || yy < -1.0 || yy > h + 1.0) return;
    float v = clamp(yy / h, 0.0, 1.0);
    float xs = px.x - sl * (1.0 - v);                       // slanted: the top leans right
    float L = b.y - b.x, sw = L / n;
    float u = (xs - b.x) / L;
    if (u < -0.01 || u > 1.01) return;
    float k = floor((xs - b.x) / sw), lx = xs - b.x - k * sw;
    float e = min(min(yy, h - yy), min(lx - gap * 0.5, sw - gap * 0.5 - lx));   // px inside this segment
    float inside = clamp(e + 0.5, 0.0, 1.0) * step(0.0, k) * step(k, n - 1.0);
    if (inside <= 0.0) return;
    float mid = (k + 0.5) / n;
    bool lit = b.w >= 0.0 && mid <= b.w + 0.5 / n;
    vec3 fill = vec3(0.02, 0.07, 0.13);
    if (lit) {
        fill = mid >= warn ? mix(vec3(1.0, 0.55, 0.5), vec3(0.95, 0.1, 0.1), smoothstep(0.0, 0.5, v))
                           : mix(vec3(0.6, 0.88, 1.0), mix(vec3(0.04, 0.6, 0.98), vec3(0.0, 0.25, 0.85), v), smoothstep(0.0, 0.25, v));
    }
    if (lit) over(c, al, fill, inside);                      // an unlit segment is its rim alone, over the card
    over(c, al, lit ? vec3(0.85, 0.96, 1.0) : vec3(0.45, 0.78, 0.96), inside * clamp(1.6 - e, 0.0, 1.0) * (lit ? 0.7 : 0.9));   // the rim
}

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float al = 0.0;
    bar(px, u_b0, u_warn.x, c, al);
    bar(px, u_b1, u_warn.y, c, al);
    gl_FragColor = vec4(c, al);
}
`;

const COTYRE = `// The Corsa theme's tyres (GLSL ES 1.00), tools/gen_corsa.py: the car's four wheels tinted green while their pressure is
// at or over the layout's "low" (30 psi), red under it; a wheel without a reading keeps the artwork's white. The wheels'
// shading is the R8 asset u_mask (this layer's size); which wheel by its quarter round u_mid.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tyre;     // FL, FR, RL, RR: 1 at or over, 0 under, below 0 unknown
uniform vec2 u_mid;      // the car's middle in this layer (px): left / right, front / rear
uniform sampler2D u_mask;

void main() {
    float v = texture2D(u_mask, v_uv).r;
    vec2 p = v_uv * u_size;
    float s = p.y < u_mid.y ? (p.x < u_mid.x ? u_tyre.x : u_tyre.y) : (p.x < u_mid.x ? u_tyre.z : u_tyre.w);
    if (v < 0.01 || s < -0.5) { gl_FragColor = vec4(0.0); return; }
    vec3 k = s > 0.5 ? vec3(0.18, 0.92, 0.32) : vec3(1.0, 0.16, 0.13);
    vec3 col = k * (0.45 + 0.6 * v) + vec3(1.0) * 0.28 * smoothstep(0.85, 1.0, v);
    gl_FragColor = vec4(col, smoothstep(0.02, 0.25, v));
}
`;

const COFLAME = `// The Corsa theme's exhaust flames (GLSL ES 1.00), tools/gen_corsa.py: a short burst out of the four tips painted on
// the plate (tools/gen_corsa_pics.py TIPS) on each gear change, hud.js _flameTick: one fireball on an upshift, two or
// three pops on a downshift (a blip's crackle). Seen from behind and above, a flame coming back at the viewer is a
// ball growing on the tip's mouth with a tongue licking down and out. Nothing is drawn between bursts.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, the flames' size (0: 1), their heat (0: Corsa's)
uniform vec4 u_fire;     // the burst: time 0..1 (below 0: none), 1 a downshift, a seed 0..1, 0
uniform vec4 u_tipx;     // the four tips' x (panel px)
uniform vec4 u_tipy;     // their y, half width, half height, the car's middle x
uniform vec4 u_dir;      // the tongue's way: x outward (away from the car's middle), y (below 0: up); z > 0: the flames
                         // fade out above the line z px over the tips (0: no ceiling), 0

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float pop(float t, float at, float len) {
    float u = (t - at) / len;
    return u < 0.0 || u > 1.0 ? 0.0 : smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.3, 1.0, u));
}

// one tip's heat at p: k the burst's size now, side -1 / 1 (left / right of the car)
float tip(vec2 p, float x, float k, float side, float t, float seed) {
    vec2 q = p - vec2(x, u_tipy.x);
    float rx = u_tipy.y, ry = u_tipy.z;
    // the ball on the mouth
    float S = u_org.z > 0.0 ? u_org.z : 1.0;
    float R = 1.0 + 1.9 * k * S;
    float n = noise(vec2(atan(q.y, q.x) * 2.2 + seed * 17.0, t * 9.0 + x * 0.1));
    float d = length(vec2(q.x / rx, q.y / ry)) / (R * (0.85 + 0.3 * n));
    float ball = clamp(1.0 - d, 0.0, 1.0);
    // the tongue: down and a little outward (Corsa) or the layout's way (dir), longer as the burst grows
    vec2 dir = normalize(vec2(u_dir.x * side, u_dir.y));
    float a = dot(q, dir), b = dot(q, vec2(dir.y, -dir.x));
    float L = 46.0 * k * S;
    float tongue = 0.0;
    if (a > -ry && L > 1.0) {
        float f = clamp(a / L, 0.0, 1.0);
        float n1 = noise(vec2(a * 0.12 - t * 28.0, b * 0.12 + seed * 23.0 + x * 0.05));
        float n2 = noise(vec2(a * 0.3 - t * 50.0, b * 0.3 + seed * 7.0));
        float wid = rx * (1.0 + 1.4 * f * S);
        float bb = b + (n1 - 0.5) * 5.0 * f;
        float core = exp(-bb * bb / (wid * wid) * 1.6);
        tongue = core * (1.15 - f) * (0.55 + 0.5 * n1 + 0.35 * n2) * 1.2;
        tongue *= smoothstep(-ry, 0.0, a) * (1.0 - smoothstep(0.8, 1.0, f));
    }
    return max(ball * 1.25, tongue);
}

void main() {
    if (u_fire.x < 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = v_uv * u_size + u_org.xy;
    float t = u_fire.x;
    float k = u_fire.y > 0.5 ? max(max(pop(t, 0.0, 0.42), 0.8 * pop(t, 0.33, 0.36)), 0.65 * pop(t, 0.6, 0.4)) : pop(t, 0.0, 1.0);
    if (k < 0.004) { gl_FragColor = vec4(0.0); return; }
    float h = 0.0;
    float mid = u_tipy.w;
    h = max(h, tip(p, u_tipx.x, k, u_tipx.x < mid ? -1.0 : 1.0, t, u_fire.z));
    h = max(h, tip(p, u_tipx.y, k * 0.93, u_tipx.y < mid ? -1.0 : 1.0, t, u_fire.z + 0.13));
    h = max(h, tip(p, u_tipx.z, k * 0.96, u_tipx.z < mid ? -1.0 : 1.0, t, u_fire.z + 0.29));
    h = max(h, tip(p, u_tipx.w, k, u_tipx.w < mid ? -1.0 : 1.0, t, u_fire.z + 0.41));
    h = clamp(h * (1.0 + 0.35 * u_org.w), 0.0, 1.25);
    // a warm glow on the bumper round the tips
    float gl = 0.0;
    for (int i = 0; i < 2; i++) {
        float cx = i == 0 ? 0.5 * (u_tipx.x + u_tipx.y) : 0.5 * (u_tipx.z + u_tipx.w);
        vec2 g = (p - vec2(cx, u_tipy.x + 4.0)) / (vec2(40.0, 26.0) * (1.0 + 0.5 * u_org.w));
        gl = max(gl, exp(-dot(g, g) * 2.2));
    }
    gl *= k * (1.0 + 0.6 * u_org.w);
    // white-yellow core, orange, red edge; a blue lick at the mouth as it lights
    vec3 col = h > 0.75 ? mix(vec3(1.0, 0.62, 0.15), vec3(1.0, 0.95, 0.72), clamp((h - 0.75) / 0.4, 0.0, 1.0))
             : h > 0.35 ? mix(vec3(0.95, 0.22, 0.04), vec3(1.0, 0.62, 0.15), (h - 0.35) / 0.4)
             : vec3(0.85, 0.12, 0.03);
    float a = smoothstep(0.04, 0.6, h) * min(1.0, k * 2.5);
    if (u_dir.z > 0.0) {      // nothing climbing the bumper over the tips: faded out above the ceiling
        float cy = u_tipy.x - u_dir.z;
        float up = smoothstep(cy - 16.0, cy, p.y);
        a *= up;
        gl *= up;
    }
    float ga = 0.45 * gl * (1.0 - a);
    vec3 o = col * a + vec3(1.0, 0.42, 0.08) * ga;
    float oa = a + ga;
    gl_FragColor = vec4(oa > 0.0 ? o / oa : col, oa);
}
`;

const COTACH = `// The Corsa theme's live rev band (GLSL ES 1.00), layout made by tools/gen_corsa.py over the owner's artwork (the
// plate pictures, tools/gen_corsa_pics.py, which draws the band unlit with the same segments): the segments lit in blue
// from 0 to the revs (red at the shift flash), a red marker at the revs, the red zone (6400 up) brighter where the revs
// reach it. The band is an ellipse's ring: a pixel's phi (degrees, 0 at the top) and s (1 on the rim) place it; its
// outline (the plates' notches) is the R8 asset u_mask, this layer at half size. Panel px through u_org.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_rev;      // the shift point / 8000, 0, 0, the revs / 8000
uniform vec2 u_shift;    // hud.js _shiftNow: count, the flash on 0 / 1
uniform sampler2D u_mask;

const vec2 C = vec2(948.13, 622.34);       // the rim's ellipse: centre, half axes (gen_corsa_pics.py's, shrunk by its FIT 0.97
const vec2 A = vec2(916.19, 621.26);       // toward x 960, y 720)
const float PHI0 = -70.9, K = 17.9375;     // 0 rpm (degrees), degrees per 1000 rpm
const float RED = 6.4, SEG = 0.2;          // the red zone (thousands), a segment
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
vec3 blue(float u) {                       // the lit segment's colour, from its top (u 0) down
    vec3 k = mix(vec3(0.60, 0.88, 1.0), vec3(0.04, 0.71, 0.97), smoothstep(0.05, 0.09, u));
    k = mix(k, vec3(0.0, 0.59, 0.99), smoothstep(0.09, 0.35, u));
    k = mix(k, vec3(0.0, 0.39, 0.98), smoothstep(0.35, 0.55, u));
    k = mix(k, vec3(0.0, 0.22, 0.86), smoothstep(0.55, 0.8, u));
    return mix(k, vec3(0.0, 0.13, 0.63), smoothstep(0.8, 1.0, u));
}
vec3 red(float u) {
    vec3 k = mix(vec3(1.0, 0.62, 0.56), vec3(1.0, 0.25, 0.20), smoothstep(0.05, 0.09, u));
    k = mix(k, vec3(1.0, 0.13, 0.12), smoothstep(0.09, 0.45, u));
    return mix(k, vec3(0.55, 0.03, 0.06), smoothstep(0.6, 1.0, u));
}

void main() {
    float cov = texture2D(u_mask, v_uv).r;
    if (cov < 0.004) { gl_FragColor = vec4(0.0); return; }
    vec2 px = v_uv * u_size + u_org.xy;
    vec2 n = (px - C) / A;
    float s = length(n);
    float phi = degrees(atan(n.x, -n.y));
    float r = (phi - PHI0) / K;                                // thousands of rpm along the band
    float rev = clamp(u_rev.w, 0.0, 1.0) * 8.0;
    float st = 1.56833e-06 * phi * phi - 2.2784e-05 * phi + 0.975288;
    float u = clamp((st - s) / 0.135, 0.0, 1.0);
    float rad = radians(phi);
    float lp = s * length(vec2(A.x * cos(rad), A.y * sin(rad)));   // px per radian along the band
    float tip = radians((rev - r) * K) * lp;                  // px from here to the revs (> 0: lit)
    bool flash = u_shift.y > 0.5;
    vec3 c = vec3(0.0);
    float al = 0.0;
    if (rev > 0.02) {
        float lit = clamp(tip + 0.5, 0.0, 1.0);
        if (r < RED) over(c, al, flash ? red(u) : blue(u), lit);
        else over(c, al, mix(red(u), vec3(1.0, 0.78, 0.70), 0.32 * (1.0 - u)), lit);   // the red zone lit: hotter, paler on top
        // the dividers over the lit part
        float dd = radians((r / SEG - floor(r / SEG + 0.5)) * SEG * K) * lp;
        over(c, al, vec3(0.012, 0.03, 0.055), lit * clamp(2.1 - abs(dd), 0.0, 1.0));
        // the marker: a bright line just past the revs, red (white in the red zone)
        vec3 mk = r < RED ? vec3(1.0, 0.16, 0.14) : vec3(1.0, 0.94, 0.90);
        float m = clamp(tip + 4.5, 0.0, 1.0) * clamp(0.5 - tip, 0.0, 1.0);
        over(c, al, mk, m);
        over(c, al, mk, 0.35 * exp(-(tip + 2.0) * (tip + 2.0) / 18.0));
    }
    gl_FragColor = vec4(c, al * cov);
}
`;

const SPTACH = `// The Sportivo theme's live rev band (GLSL ES 1.00), layout made by tools/gen_sportivo.py over the owner's mockup (the
// plate pictures, tools/gen_sportivo_pics.py, which draws the band unlit with the same 250 rpm segments): the segments lit
// in blue from 0 to the revs (red at the shift flash), a red marker at the revs, the red zone (6500 up) brighter where the
// revs reach it. Rotondo's round tach uses it too, with 125 rpm segments (u_seg). The mockup's arc isn't an ellipse, so the band is placed round u_geo's centre by direction phi (degrees,
// 0 straight up) alone: the revs along it are piecewise linear in phi between the numbers' centres (u_k0 .. u_k2: phi at
// 0 .. 8); its outline (the numbers' notches) is the R8 asset u_mask and how deep a pixel sits in its segment u_depth,
// both this layer at half size. Panel px through u_org.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_rev;      // the shift point / 8000, 0, 0, the revs / 8000
uniform vec2 u_shift;    // hud.js _shiftNow: count, the flash on 0 / 1
uniform vec4 u_k0;       // phi at 0, 1, 2, 3 thousand
uniform vec4 u_k1;       // ... 4, 5, 6, 7
uniform vec4 u_geo;      // phi at 8, the centre x, y, the red zone (thousands)
uniform vec4 u_seg;      // a segment (thousands; 0: 0.25), 0, 0, 0
uniform sampler2D u_mask;
uniform sampler2D u_depth;

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
// one piece of the piecewise line: past a, i + the share of a .. b (and its degrees per thousand)
vec2 piece(float p, float a, float b, float i, vec2 r) { return p >= a ? vec2(i + (p - a) / (b - a), b - a) : r; }
vec2 rpmAt(float p) {                       // thousands at phi, and degrees per thousand there
    vec2 r = vec2((p - u_k0.x) / (u_k0.y - u_k0.x), u_k0.y - u_k0.x);
    r = piece(p, u_k0.y, u_k0.z, 1.0, r);
    r = piece(p, u_k0.z, u_k0.w, 2.0, r);
    r = piece(p, u_k0.w, u_k1.x, 3.0, r);
    r = piece(p, u_k1.x, u_k1.y, 4.0, r);
    r = piece(p, u_k1.y, u_k1.z, 5.0, r);
    r = piece(p, u_k1.z, u_k1.w, 6.0, r);
    r = piece(p, u_k1.w, u_geo.x, 7.0, r);
    return r;
}
float lerpK(float t, float a, float b, float i, float r) { return t >= i ? a + (b - a) * (t - i) : r; }
float phiAt(float t) {                      // phi at t thousand
    float p = u_k0.x + (u_k0.y - u_k0.x) * t;
    p = lerpK(t, u_k0.y, u_k0.z, 1.0, p);
    p = lerpK(t, u_k0.z, u_k0.w, 2.0, p);
    p = lerpK(t, u_k0.w, u_k1.x, 3.0, p);
    p = lerpK(t, u_k1.x, u_k1.y, 4.0, p);
    p = lerpK(t, u_k1.y, u_k1.z, 5.0, p);
    p = lerpK(t, u_k1.z, u_k1.w, 6.0, p);
    p = lerpK(t, u_k1.w, u_geo.x, 7.0, p);
    return p;
}
vec3 blue(float u) {                       // the lit segment's colour, from its top (u 0) down
    vec3 k = mix(vec3(0.70, 0.93, 1.0), vec3(0.10, 0.74, 1.0), smoothstep(0.03, 0.08, u));
    k = mix(k, vec3(0.0, 0.58, 1.0), smoothstep(0.08, 0.35, u));
    k = mix(k, vec3(0.0, 0.40, 0.98), smoothstep(0.35, 0.6, u));
    return mix(k, vec3(0.0, 0.20, 0.78), smoothstep(0.6, 1.0, u));
}
vec3 red(float u) {
    vec3 k = mix(vec3(1.0, 0.66, 0.62), vec3(1.0, 0.27, 0.24), smoothstep(0.03, 0.08, u));
    k = mix(k, vec3(1.0, 0.14, 0.14), smoothstep(0.08, 0.45, u));
    return mix(k, vec3(0.62, 0.04, 0.08), smoothstep(0.6, 1.0, u));
}

void main() {
    float cov = texture2D(u_mask, v_uv).r;
    if (cov < 0.004) { gl_FragColor = vec4(0.0); return; }
    float u = texture2D(u_depth, v_uv).r;
    vec2 px = v_uv * u_size + u_org.xy;
    vec2 q = px - u_geo.yz;
    float d = length(q);
    float phi = degrees(atan(q.x, -q.y));
    vec2 rk = rpmAt(phi);
    float r = rk.x;
    float SEG = u_seg.x > 0.0 ? u_seg.x : 0.25;
    float rev = clamp(u_rev.w, 0.0, 1.0) * 8.0;
    float lp = radians(1.0) * d;                                   // px per degree here
    float tip = (phiAt(rev) - phi) * lp;                           // px from here to the revs (> 0: lit)
    bool flash = u_shift.y > 0.5;
    vec3 c = vec3(0.0);
    float al = 0.0;
    if (rev > 0.02) {
        float lit = clamp(tip + 0.5, 0.0, 1.0);
        if (r < u_geo.w) over(c, al, flash ? red(u) : blue(u), lit);
        else over(c, al, mix(red(u), vec3(1.0, 0.8, 0.72), 0.34 * (1.0 - u)), lit);   // the red zone lit: hotter, paler on top
        // the dividers over the lit part
        float dd = (r / SEG - floor(r / SEG + 0.5)) * SEG * rk.y * lp;
        over(c, al, vec3(0.01, 0.03, 0.06), lit * clamp(2.0 - abs(dd), 0.0, 1.0));
        // the marker: a bright line just past the revs, red (white in the red zone)
        vec3 mk = r < u_geo.w ? vec3(1.0, 0.16, 0.14) : vec3(1.0, 0.94, 0.90);
        float m = clamp(tip + 5.0, 0.0, 1.0) * clamp(0.5 - tip, 0.0, 1.0);
        over(c, al, mk, m);
        over(c, al, mk, 0.35 * exp(-(tip + 2.5) * (tip + 2.5) / 18.0));
    }
    gl_FragColor = vec4(c, al * cov);
}
`;

const SWBAR = `// A fuel bar (GLSL ES 1.00): Arco's bottom left (tools/gen_arco.py): a white bar filled from the left to the reading in four
// pieces (a gap at each quarter, where the plate's track has a tick), a red marker at the reading; red from the warning level
// up. Same uniforms as cobars (u_b0: x0, x1, y0, the reading 0..1, below 0 unknown; u_cfg: height; u_warn.x the warning
// level 0..1, u_warn.y low fuel: 1 amber, 2 red, else white; the widget's "below"); one bar. Panel px through u_org.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;
uniform vec4 u_b0;
uniform vec4 u_cfg;      // height, the gaps' width px, 0, 0
uniform vec4 u_warn;

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    float h = u_cfg.x, L = u_b0.y - u_b0.x;
    float yy = px.y - u_b0.z, xx = px.x - u_b0.x;
    if (u_b0.z < -100.0 || u_b0.w < 0.0) { gl_FragColor = vec4(0.0); return; }
    float v = u_b0.w * L;                                      // px filled
    float q = L * 0.25, g = u_cfg.y * 0.5;
    float dq = abs(xx - floor(xx / q + 0.5) * q);              // px from the nearest quarter
    float body = clamp(yy + 0.5, 0.0, 1.0) * clamp(h - yy + 0.5, 0.0, 1.0) * clamp(xx + 0.5, 0.0, 1.0)
               * clamp(v - xx + 0.5, 0.0, 1.0) * clamp(dq - g + 0.5, 0.0, 1.0);
    bool warn = u_b0.w >= u_warn.x;
    vec3 col = warn ? vec3(1.0, 0.25, 0.25) : mix(vec3(1.0), vec3(0.80, 0.84, 0.90), clamp(yy / h, 0.0, 1.0));
    if (u_warn.y > 1.5) col = vec3(1.0, 0.12, 0.17);
    else if (u_warn.y > 0.5) col = vec3(1.0, 0.67, 0.12);
    // the marker: a red line at the reading, taller than the bar
    float mk = clamp(2.0 - abs(xx - v), 0.0, 1.0) * clamp(yy + 5.5, 0.0, 1.0) * clamp(h + 5.5 - yy, 0.0, 1.0);
    vec3 c = mix(col, vec3(0.95, 0.08, 0.1), mk);
    gl_FragColor = vec4(c, max(body, mk));
}
`;

const RTTACH = `// The Rettilineo theme's rev bar (GLSL ES 1.00), tools/gen_rettilineo.py: a straight bar along the top, slanted like the
// owner's mockup, drawn unlit on the plate (tools/gen_rettilineo_pics.py: navy, the red zone a dim red, a divider at each
// thousand); lit here from 0 to the revs in cyan (red at the shift flash), the red zone bright red where the revs reach
// it, a white edge at the revs. u_bar: 0 and 8 thousand along the bar's bottom line (x), its top and bottom lines (y),
// panel px through u_org; u_cfg: the slant (x per px up), the red zone (thousands), how far the bar runs past 0 and 8.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_rev;      // the shift point / 8000, 0, 0, the revs / 8000
uniform vec2 u_shift;    // hud.js _shiftNow: count, the flash on 0 / 1
uniform vec4 u_bar;      // x at 0, x at 8 (bottom line), y top, y bottom
uniform vec4 u_cfg;      // slant, red zone (thousands), overrun (thousands), 0

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    float sw = (u_bar.y - u_bar.x) / 8.0;
    float cs = 1.0 / sqrt(1.0 + u_cfg.x * u_cfg.x);             // px across the slant per px along x
    float r = (px.x - u_cfg.x * (u_bar.w - px.y) - u_bar.x) / sw;   // thousands here
    float v = clamp((px.y - u_bar.z) / (u_bar.w - u_bar.z), 0.0, 1.0);
    float rev = clamp(u_rev.w, 0.0, 1.0) * 8.0;
    if (rev < 0.02) { gl_FragColor = vec4(0.0); return; }
    // inside the frame, kept 2.5 px off its lines and ends
    float ins = min(min(px.y - u_bar.z, u_bar.w - px.y), (min(r + u_cfg.z, 8.0 + u_cfg.z - r)) * sw * cs) - 2.5;
    float tip = (rev - r) * sw * cs;                            // px across the slant to the revs (> 0: lit)
    float lit = clamp(tip + 0.5, 0.0, 1.0) * clamp(ins + 0.5, 0.0, 1.0);
    bool flash = u_shift.y > 0.5;
    bool redz = r >= u_cfg.y;
    vec3 k = mix(vec3(0.72, 0.97, 1.0), vec3(0.05, 0.82, 1.0), smoothstep(0.0, 0.25, v));
    k = mix(k, vec3(0.0, 0.48, 0.92), smoothstep(0.35, 1.0, v));
    vec3 rk = mix(vec3(1.0, 0.62, 0.6), vec3(1.0, 0.16, 0.2), smoothstep(0.0, 0.3, v));
    rk = mix(rk, vec3(0.75, 0.04, 0.1), smoothstep(0.5, 1.0, v));
    vec3 c = vec3(0.0);
    float al = 0.0;
    over(c, al, flash || redz ? rk : k, lit);
    // the dividers over the lit part
    float dd = (r - floor(r + 0.5)) * sw * cs;
    float on = step(0.5, floor(r + 0.5)) * step(floor(r + 0.5), 7.5);
    over(c, al, vec3(0.01, 0.03, 0.06), lit * on * clamp(1.6 - abs(dd), 0.0, 1.0));
    // the edge at the revs: white, a soft glow behind it
    float e = clamp(ins + 0.5, 0.0, 1.0);
    over(c, al, vec3(1.0, 0.98, 0.95), e * clamp(tip + 2.5, 0.0, 1.0) * clamp(0.5 - tip, 0.0, 1.0));
    over(c, al, flash || redz ? vec3(1.0, 0.5, 0.45) : vec3(0.6, 0.95, 1.0), e * 0.45 * exp(-(tip - 3.0) * (tip - 3.0) / 14.0) * step(0.0, tip));
    gl_FragColor = vec4(c, al);
}
`;

const SPBARS = `// The Sportivo theme's bars (GLSL ES 1.00), tools/gen_sportivo.py: up to two slanted bars drawn whole over the mockup's
// frames (u_g: top y, bottom y, left x and right x along the bottom, panel px; u_c: x per px up, the reading 0..1 (below
// 0: unknown, nothing lit), the style, the red zone's start). Style 0 (the Sport displays' torque and power, the bottom
// bar's fuel and coolant): lit red from the left, a silver track past it. Style 1 (the coolant and fuel gauges): lit
// white and ice blue from the bottom, a dark track with quarter marks, red past the red zone (lit) or a dim red (unlit);
// u_low: lit red while the reading is under it (the fuel). Panel px through u_org.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_g0;
uniform vec4 u_c0;
uniform vec4 u_g1;
uniform vec4 u_c1;
uniform vec4 u_low;      // the two bars' low marks (0: none)

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void bar(vec2 px, vec4 g, vec4 k, float low, inout vec3 c, inout float al) {
    float h = g.y - g.x;
    if (h <= 0.0 || px.y < g.x - 1.0 || px.y > g.y + 1.0) return;
    float up = g.y - px.y;                                   // px above the bottom
    float xs = px.x - k.x * up;                              // back along the slant to the bottom edge
    float e = min(min(up, px.y - g.x), min(xs - g.z, g.w - xs));
    float inside = clamp(e + 0.5, 0.0, 1.0);
    if (inside <= 0.0) return;
    float v = clamp(up / h, 0.0, 1.0);                       // 0 bottom .. 1 top
    float u = clamp((xs - g.z) / (g.w - g.z), 0.0, 1.0);     // 0 left .. 1 right
    vec3 col;
    if (k.z < 0.5) {
        // style 0: red from the left to the reading (its leading edge along the slant), silver past it
        float lit = k.y >= 0.0 ? clamp((k.y * (g.w - g.z) - (xs - g.z)) + 0.5, 0.0, 1.0) : 0.0;
        vec3 silver = mix(vec3(0.55, 0.62, 0.70), mix(vec3(0.96, 0.98, 1.0), vec3(0.80, 0.86, 0.92), smoothstep(0.5, 0.9, v)), smoothstep(0.0, 0.35, v));
        vec3 redk = mix(vec3(0.62, 0.02, 0.08), mix(vec3(1.0, 0.04, 0.16), vec3(1.0, 0.45, 0.50), smoothstep(0.6, 0.95, v)), smoothstep(0.0, 0.3, v));
        col = mix(silver, redk, lit);
    } else {
        // style 1: lit from the bottom; the track dark; quarter marks; red past the red zone
        float lit = k.y >= 0.0 ? clamp((k.y - v) * h + 0.5, 0.0, 1.0) : 0.0;
        vec3 ice = mix(vec3(0.62, 0.84, 1.0), vec3(0.97, 0.99, 1.0), smoothstep(0.0, 0.25, u) * (1.0 - 0.5 * smoothstep(0.75, 1.0, u)));
        ice = mix(vec3(0.45, 0.75, 0.98), ice, smoothstep(0.0, 0.12, v));
        bool hot = v >= k.w || (low > 0.0 && k.y >= 0.0 && k.y < low);
        vec3 on = hot ? mix(vec3(1.0, 0.12, 0.14), vec3(1.0, 0.45, 0.45), smoothstep(0.3, 0.0, u)) : ice;
        vec3 off = v >= k.w ? vec3(0.42, 0.06, 0.1) : mix(vec3(0.13, 0.22, 0.34), vec3(0.2, 0.3, 0.42), u);
        col = mix(off, on, lit);
        float qm = abs(fract(v * 4.0 + 0.5) - 0.5) * h / 4.0;   // px to the nearest quarter mark
        col = mix(col, col * 0.45, clamp(1.2 - qm, 0.0, 1.0) * step(0.05, v) * step(v, 0.95));
    }
    over(c, al, col, inside);
}

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float al = 0.0;
    bar(px, u_g0, u_c0, u_low.x, c, al);
    bar(px, u_g1, u_c1, u_low.y, c, al);
    gl_FragColor = vec4(c, al);
}
`;

const POTACH = `// The Polare theme's live tach (GLSL ES 1.00), layout made by tools/gen_polare.py over the owner's artwork (the
// plate pictures): the rev band (blue to the revs, the red zone dim until the revs reach it, all red at the shift flash),
// the needle, the gear's oval (red at the flash), and the speed sweep: a thin lit band on the speed ring's tick line
// from 0 to the speed (icy blue, red past about 100 mph), the ticks dimmed past the speed up to the 200 tick (a thin
// strip that keeps off the numbers), with a bright marker at the speed (the bezel stays lit). The geometry is the artwork's, in panel px (u_org: this
// layer's corner); angles in degrees clockwise from 3 o'clock, y down.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_rev;      // the shift point / 8000, 0, 0, the revs / 8000
uniform vec2 u_shift;    // hud.js _shiftNow: count, the flash on 0 / 1
uniform vec4 u_spd;      // the speed's angle on the ring (degrees), below 0: unknown; 0, 0, 0

const vec2 RC = vec2(960.0, 321.33);       // the rev ring's centre
const vec2 SC = vec2(960.0, 337.70);       // the speed ring's centre
const float R0 = 186.0, RK = 168.0;        // the rev scale: 0 at 186 degrees, 168 degrees to 8000
const vec3 RED = vec3(0.94, 0.086, 0.063);
void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
float ang(vec2 q) { float a = degrees(atan(q.y, q.x)); if (a < 90.0) a += 360.0; return a; }   // 90 .. 450
float ringR(float a) {                     // the speed ring's tick radius by angle (it is not quite round)
    float t = abs(a - 270.0);
    if (t < 23.1) return mix(293.3, 297.7, t / 23.1);
    if (t < 44.8) return mix(297.7, 303.5, (t - 23.1) / 21.7);
    if (t < 65.0) return mix(303.5, 300.7, (t - 44.8) / 20.2);
    if (t < 84.5) return mix(300.7, 293.3, (t - 65.0) / 19.5);
    return mix(293.3, 279.6, clamp((t - 84.5) / 20.8, 0.0, 1.0));
}

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float al = 0.0;
    bool flash = u_shift.y > 0.5;
    // the speed sweep
    vec2 qs = px - SC;
    float rs = length(qs), asp = ang(qs), rt = ringR(asp);
    if (u_spd.x >= 0.0 && px.y < 451.0) {
        float band = clamp((rs - (rt - 3.0)) / 1.5, 0.0, 1.0) * clamp((rt + 12.0 - rs) / 3.0, 0.0, 1.0) * clamp((376.8 - asp) / 0.8, 0.0, 1.0);   // ends at the 200 tick (375.3)
        over(c, al, vec3(0.0), 0.88 * band * clamp((asp - u_spd.x) / 1.2, 0.0, 1.0));
        // the lit sweep: a glowing band along the ring from 0 to the speed, blue on the left turning red on the right
        float lit = clamp((u_spd.x - asp) / 1.2, 0.0, 1.0) * step(164.0, asp);
        float sf = clamp((asp - 164.7) / 210.6, 0.0, 1.0);
        vec3 sk = mix(vec3(0.62, 0.80, 0.98), vec3(1.0, 0.22, 0.16), smoothstep(0.42, 0.62, sf));
        float dr2 = (rs - (rt + 2.0)) / 4.0;
        float core = clamp((rs - (rt - 2.0)) / 1.5, 0.0, 1.0) * clamp((rt + 6.0 - rs) / 1.5, 0.0, 1.0);
        over(c, al, sk, lit * clamp(0.35 * exp(-dr2 * dr2 * 0.5) + 0.7 * core, 0.0, 0.9));
        over(c, al, mix(sk, vec3(1.0), 0.6), lit * 0.6 * exp(-dr2 * dr2 * 3.0));
        float dq = (asp - u_spd.x) / 0.75;
        float tip = exp(-dq * dq) * clamp((rs - (rt - 14.0)) / 2.5, 0.0, 1.0) * clamp((rt + 12.0 - rs) / 2.5, 0.0, 1.0);
        float dg = (asp - u_spd.x) / 2.4, dr = (rs - rt) / 14.0;
        over(c, al, vec3(0.6, 0.8, 1.0), 0.35 * exp(-dg * dg) * exp(-dr * dr));
        over(c, al, vec3(1.0), tip);
    }
    // the rev band
    vec2 q = px - RC;
    float d = length(q), a = ang(q);
    float f = (a - R0) / RK;                                   // 0 .. 1 along the scale
    float radial = clamp((d - 174.3) / 4.0, 0.0, 1.0) * clamp((204.4 - d) / 2.0, 0.0, 1.0);
    float t = clamp((d - 174.3) / 30.0, 0.0, 1.0);
    float rev = u_rev.w;
    if (radial > 0.0 && f >= 0.0 && f <= 1.004) {
        float da = RK / 0.7;                                   // one degree of anti-aliasing, in scale fractions
        float lit = clamp((min(rev, 0.875) - f) * da, 0.0, 1.0);
        vec3 k = flash ? mix(vec3(0.745, 0.055, 0.047), vec3(1.0, 0.275, 0.22), t) : mix(vec3(0.031, 0.353, 0.941), vec3(0.275, 0.843, 1.0), t);
        if (f < 0.875) over(c, al, k, radial * lit * (0.35 + 0.65 * t * sqrt(t)));
        else over(c, al, RED, radial * (0.28 + 0.72 * clamp((rev - f) * da, 0.0, 1.0)) * (0.55 + 0.45 * t));
    }
    // the gear's oval
    vec2 e = (px - vec2(960.0, 437.2)) / vec2(69.0, 33.6);
    float el = length(e), ew = 3.2 / 50.0;
    over(c, al, flash ? vec3(1.0, 0.19, 0.157) : vec3(0.96, 0.97, 0.99), clamp((ew - abs(el - 1.0)) / (1.0 / 50.0) + 0.5, 0.0, 1.0));
    // the needle: a red wedge from the centre disc's edge to just short of the ticks
    float an = radians(R0 + clamp(rev, 0.0, 1.0) * RK);
    vec2 dir = vec2(cos(an), sin(an));
    float along = dot(q, dir), side = dot(q, vec2(-dir.y, dir.x));
    float hw = mix(7.0, 0.9, clamp((along - 115.0) / 74.0, 0.0, 1.0));
    float nd = clamp(along - 115.0 + 0.5, 0.0, 1.0) * clamp(189.0 - along + 0.5, 0.0, 1.0) * clamp(hw - abs(side) + 0.5, 0.0, 1.0);
    over(c, al, side < -hw * 0.25 ? vec3(1.0, 0.28, 0.235) : vec3(0.88, 0.086, 0.07), nd);
    gl_FragColor = vec4(c, al);
}
`;

const POBARS = `// The Polare theme's bars (GLSL ES 1.00), tools/gen_polare.py: up to three glossy slanted bars, each lit to its
// reading in cyan with joined segments and a thin frame, red from its warning level up; mode 1 (the fuel) starts with a
// low red step and is red up to its reserve. And the shift cue: the red light in the chevron beside the gauges flares at
// the shift flash (u_side: 1 the left chevron, 2 the right, 0 none). Panel px through u_org.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, the side, 0
uniform vec4 u_b0;       // bar: x0, x1, y0 (panel px), the reading 0..1 (below 0: unknown)
uniform vec4 u_b1;
uniform vec4 u_b2;
uniform vec4 u_cfg0;     // bar: height, slant px, segments, the mode (0 plain, 1 fuel)
uniform vec4 u_cfg1;
uniform vec4 u_cfg2;
uniform vec4 u_warn;     // the three warning levels 0..1 (over 1: none), 0
uniform vec2 u_shift;

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }

void bar(vec2 px, vec4 b, vec4 cfg, float warn, inout vec3 c, inout float al) {
    float h = cfg.x, sl = cfg.y, x0 = b.x, x1 = b.y;
    if (x1 <= x0) return;
    float yy = px.y - b.z, v = clamp(yy / h, 0.0, 1.0);
    float xs = px.x - sl * (1.0 - v);                       // slanted x: the top leans right
    float u = (xs - x0) / (x1 - x0);
    float inY = clamp(yy + 0.5, 0.0, 1.0) * clamp(h - yy + 0.5, 0.0, 1.0);
    float inX = clamp(xs - x0 + 0.5, 0.0, 1.0) * clamp(x1 - xs + 0.5, 0.0, 1.0);
    if (inY * inX <= 0.0) return;
    float g = 1.0 - abs(v - 0.3) * 1.5;
    vec3 cyan = vec3(0.04 + 0.235 * g, 0.55 + 0.314 * g, 1.0);
    vec3 red = vec3(0.843 + 0.157 * g, 0.07 + 0.216 * g, 0.055 + 0.176 * g);
    bool fuel = cfg.w > 0.5;
    float val = clamp(b.w, 0.0, 1.0);
    vec3 k = vec3(0.102, 0.114, 0.137);
    if (b.w >= 0.0 && u <= val) k = (fuel ? u < 0.2 : u >= warn) ? red : cyan;
    if (fuel && u < 0.1 && v < 0.5) { return; }             // the fuel's low first step
    float w = 1.0 / cfg.z, lu = mod(u, w) * (x1 - x0);
    if (u > w * 0.5 && lu < 1.6) k = vec3(0.016, 0.03, 0.063);   // the joints
    float edge = min(min(yy, h - yy), min(xs - x0, x1 - xs));
    if (edge < 1.0) k = mix(k, vec3(0.59, 0.63, 0.69), 0.8);     // the frame
    over(c, al, k, inY * inX);
}

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float al = 0.0;
    if (u_shift.y > 0.5 && u_org.z > 0.5) {
        float sx = u_org.z > 1.5 ? 1920.0 - px.x : px.x;
        vec2 p = vec2(sx, px.y);
        float d = min(seg(p, vec2(205.3, 270.9), vec2(164.6, 332.8)), seg(p, vec2(164.6, 332.8), vec2(189.3, 389.5)));
        over(c, al, vec3(1.0, 0.1, 0.08), 0.85 * exp(-d * d / 260.0) + 0.6 * exp(-d * d / 16.0));
    }
    bar(px, u_b0, u_cfg0, u_warn.x, c, al);
    bar(px, u_b1, u_cfg1, u_warn.y, c, al);
    bar(px, u_b2, u_cfg2, u_warn.z, c, al);
    gl_FragColor = vec4(c, al);
}
`;

const CINEEDLE = `// The Cinque theme's needles (GLSL ES 1.00), tools/gen_cinque.py: up to three white blades over the owner's mockup (the
// plate, tools/gen_cinque_pics.py, has its needles painted out), each from its gauge's inner circle (r0) to its ticks (r1),
// wide at the foot and thin at the tip, a pale blue edge and a soft blue glow round it; red past its warning level. The
// tach's ("citach", on its own layer) moves at the display's frame rate (hud.js _tachUniform), the rest at the readings'
// (cineedle). Panel px through u_org; a needle whose u_p.x is 0 isn't drawn.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_org;      // this layer's x, y on the panel, 0, 0
uniform vec4 u_n0;       // needle: its centre x, y (panel px), r0, r1
uniform vec4 u_n1;
uniform vec4 u_n2;
uniform vec4 u_p0;       // on (0 / 1), the foot's width px, hot (0 / 1), its direction (degrees, 0 straight up, + clockwise)
uniform vec4 u_p1;
uniform vec4 u_p2;

void over(inout vec3 c, inout float a, vec3 k, float v) { v = clamp(v, 0.0, 1.0); float n = v + a * (1.0 - v); c = n > 0.0 ? (k * v + c * a * (1.0 - v)) / n : c; a = n; }

void needle(vec2 px, vec4 n, vec4 p, inout vec3 c, inout float al) {
    if (p.x < 0.5) return;
    float ph = radians(p.w);
    vec2 u = vec2(sin(ph), -cos(ph));
    vec2 q = px - n.xy;
    float t = dot(q, u), s = dot(q, vec2(-u.y, u.x));
    float L = n.w - n.z;
    float f = clamp((t - n.z) / L, 0.0, 1.0);
    float hw = mix(p.y * 0.5, 0.9, f);
    // the glow: round the blade, strongest at its foot
    float tc = clamp(t, n.z, n.w);
    float dd = length(vec2(t - tc, max(abs(s) - hw, 0.0)));
    vec3 gk = p.z > 0.5 ? vec3(1.0, 0.18, 0.12) : vec3(0.15, 0.62, 1.0);
    over(c, al, gk, 0.55 * exp(-dd * dd / 30.0) * (1.0 - 0.5 * f));
    // the blade
    float cov = clamp(hw - abs(s) + 0.5, 0.0, 1.0) * clamp(t - n.z + 0.5, 0.0, 1.0) * clamp(n.w - t + 0.5, 0.0, 1.0);
    float e = abs(s) / max(hw, 0.6);
    vec3 core = p.z > 0.5 ? vec3(1.0, 0.42, 0.36) : vec3(0.98, 0.99, 1.0);
    vec3 edge = p.z > 0.5 ? vec3(0.9, 0.08, 0.06) : vec3(0.55, 0.8, 1.0);
    over(c, al, mix(core, edge, smoothstep(0.35, 1.0, e) * 0.8), cov);
}

void main() {
    vec2 px = v_uv * u_size + u_org.xy;
    vec3 c = vec3(0.0);
    float al = 0.0;
    needle(px, u_n0, u_p0, c, al);
    needle(px, u_n1, u_p1, c, al);
    needle(px, u_n2, u_p2, c, al);
    gl_FragColor = vec4(c, al);
}
`;

const LXDASH = `// M8 Cluster's R8 style (not upstream; layout made by tools/gen_r8.py) in one cluster-render "effect" layer (GLSL ES
// 1.00), with the Apex dash's uniforms (cdash, hud.js feeds both alike): a dark graphite ground, the panels' area a shade
// lighter with a faint grid, a header rule; one big round rev counter: a black middle in a thin grey ring, a wide grey scale
// band with fine white marks along its rim and a red zone, a slim red needle, the dial cut flat at the bottom strip
// (u_panels.w); segmented bars (style 0 across, style 5 upright, 6 a thin seek line), the tyre panel's tyres (red when low)
// and thin rule lines. The shift light lights the band's rim red, flashing. v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_tach;       // centre x, y, outer radius, band width (px)
uniform vec4 u_tachA;      // start angle (deg, clockwise from 3 o'clock), sweep (deg), thousands on the scale, revs 0..1
uniform vec2 u_zone;       // (unused here), red from (0..1 of the scale)
uniform vec4 u_panels;     // the lighter panel area: left x, right x, top y, the bottom strip's top y (the dial's cut)
uniform vec4 u_bar[8];     // style 0 / 6: left x, y, width; style 5: centre x, bottom y, height; w the value 0..1 (0 width: none)
uniform float u_barZ[8];   // red zone from (0..1; 1 = none; below 0: red under -z, a low fuel)
uniform float u_barH[8];   // half height (style 5: half width)
uniform float u_barS[8];   // 0 segments across, 5 segments upright, 6 a thin line with a dot
uniform vec4 u_line[8];    // rule lines: from x, y, to x, y (all 0 = none)
uniform float u_bgStyle;
uniform vec4 u_car;        // the tyre panel's car: centre x, y, half width, half length (0 = none)
uniform vec4 u_tyre;       // FL, FR, RL, RR: 0 no reading, 1 fine, 2 low
uniform vec4 u_mapHole;
uniform vec2 u_mapEdge;
uniform vec4 u_glow;
uniform float u_plain;
uniform vec2 u_shift;      // x the count (not drawn here), y 1 while the flash is on
uniform vec3 u_mark;       // the M tricolour in the dial's middle: top-left x, y, scale (0 = none; 1.3.0)

const vec3 RED = vec3(0.86, 0.07, 0.06);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
vec3 put(vec3 c, vec3 col, float a) { return mix(c, col, clamp(a, 0.0, 1.0)); }
float rboxd(vec2 p, vec2 c, vec2 h, float rad) {
    vec2 q = abs(p - c) - h + rad;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
float segd(vec2 p, vec2 a, vec2 b) {
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.001), 0.0, 1.0);
    return length(p - a - ba * h);
}
// a point of the mark (units: 20 tall, slanted 8 over its height) in px from the mark's top-left, at scale S
vec2 mk2(float x, float y, float S) { return vec2(x + 8.0 * (1.0 - y / 20.0), y) * S; }

void main() {
    vec2 p = v_uv * u_size;
    // the ground: graphite, darker to the screen's sides and top; the panels' area a shade lighter, a faint grid on it
    float side = smoothstep(0.0, 260.0, min(p.x, u_size.x - p.x));
    vec3 c = vec3(0.05, 0.052, 0.058) * (0.55 + 0.45 * side);
    float pan = rboxd(p, vec2((u_panels.x + u_panels.y) * 0.5, (u_panels.z + u_panels.w) * 0.5),
                      vec2((u_panels.y - u_panels.x) * 0.5, (u_panels.w - u_panels.z) * 0.5), 26.0);
    float inPan = 1.0 - smoothstep(-30.0, 4.0, pan);
    vec2 g = abs(fract(p / 30.0) - 0.5) * 30.0;
    float grid = (cov(g.x - 0.5) + cov(g.y - 0.5)) * 0.5;
    c += inPan * (vec3(0.04, 0.041, 0.046) + vec3(0.02) * grid);
    c = mix(c, vec3(0.0), u_plain * 0.5) + u_glow.rgb * u_glow.w * 0.0 + vec3(u_bgStyle * 0.0);

    vec2 d = p - u_tach.xy;
    float r = length(d), R = u_tach.z, Ri = R - u_tach.w;
    bool above = p.y < u_panels.w - 2.0;
    // the dial's soft shadow on the ground
    if (above) c *= 1.0 - 0.6 * (1.0 - smoothstep(R, R + 34.0, r));
    if (r < R + 8.0 && above) {
        float rel = mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0);
        float f = rel / u_tachA.y;
        float on = step(f, 1.0);
        // the needle's angle and frame (used by the middle's ring, which dips in for it, and by the needle itself)
        float a = radians(u_tachA.x + u_tachA.y * u_tachA.w);
        vec2 dir2 = vec2(cos(a), sin(a)), nrm = vec2(-dir2.y, dir2.x);
        float nside = dot(d, nrm), fwd = dot(d, dir2);
        float th = atan(d.y, d.x);
        // the middle: black right out to the band, a hint of light from the top; its ring a polished metal band with crisp
        // edges and light caught at two places round it (1.3.0, "digitally analog"), with a squared slot where
        // the needle meets it (the owner's photo), so the needle sits in a small dark notch and doesn't touch the ring
        // the middle's edge: a circle with a small slot cut into it where the needle points (straight sides, a flat
        // bottom, the needle on its centre line); the metal ring follows that edge, so it steps in round the slot
        // (1.3.0, the owner's reference measured: a small trapezoid step, the flat face parallel to the ring about two
        // needle widths long, about two thirds of a needle width deep, straight walls at 45 degrees, the corners only
        // just softened; the ring keeps its thickness through it)
        float hw = 11.0, dep = 7.0, sl = 1.0, fb = Ri - 1.0 - dep;
        float wa = (abs(nside) - hw - sl * (fwd - fb)) / sqrt(1.0 + sl * sl), wb = fb - fwd;
        float hc = clamp(0.5 + 0.5 * (wa - wb) / 1.5, 0.0, 1.0);
        float dBox = mix(wb, wa, hc) + 1.5 * hc * (1.0 - hc);
        float ea = r - (Ri - 1.0), eb = -dBox, hb = clamp(0.5 + 0.5 * (ea - eb) / 1.5, 0.0, 1.0);
        float dM = mix(eb, ea, hb) + 1.5 * hb * (1.0 - hb);
        c = put(c, vec3(0.012, 0.012, 0.014) + vec3(0.03) * clamp(-d.y / Ri, 0.0, 1.0) * (1.0 - r / Ri), cov(r - Ri));
        float rt = clamp(1.0 + dM / 6.0, 0.0, 1.0);
        float spec = pow(abs(cos(th + 2.25)), 14.0) + 0.55 * pow(abs(cos(th - 0.6)), 22.0);
        float prof = 0.62 + 0.5 * exp(-pow((rt - 0.3) / 0.16, 2.0)) - 0.3 * smoothstep(0.55, 1.0, rt);
        vec3 chrome = vec3(0.36, 0.37, 0.4) * prof + vec3(0.6, 0.61, 0.64) * spec * prof;
        c = put(c, chrome, cov(abs(dM + 3.0) - 3.0));
        c = put(c, vec3(0.015), cov(abs(dM + 6.5) - 0.8));
        c = put(c, vec3(0.03), cov(abs(dM - 0.4) - 0.6));
        // the band: grey, lighter outward and toward the top; the red zone; a dark rim with a fine light edge
        float band = cov(Ri - r) * cov(r - R);
        float tb = clamp((r - Ri) / (R - Ri), 0.0, 1.0);
        vec3 bc = mix(vec3(0.13, 0.135, 0.145), vec3(0.47, 0.475, 0.49), pow(tb, 1.4)) * (0.8 + 0.25 * clamp(-d.y / R + 0.5, 0.0, 1.0));
        // 1.3.0, after the owner's R8 photo: a darker ring round the middle for the curved "1/min x 1000", a fine edge on it,
        // and the outer track of marks set off from the numbers by a faint line
        bc *= mix(0.5, 1.0, smoothstep(Ri + 30.0, Ri + 36.0, r));
        bc = mix(bc, vec3(0.52, 0.53, 0.56), 0.5 * cov(abs(r - Ri - 33.0) - 0.5));
        bc = mix(bc, bc * 0.62, smoothstep(R - 34.0, R - 30.0, r));
        bc = mix(bc, vec3(0.5, 0.51, 0.54), 0.35 * cov(abs(r - R + 32.0) - 0.5));
        // the red zone: a dark red block behind the top numbers (not into the ring round the middle), lighter outward, and a
        // bright red line along the outer track under its marks
        bool zoneOn = on > 0.5 && f >= u_zone.y;
        if (zoneOn) {
            // (1.3.0, the owner's close-up: a deep red fill behind the numbers, darker inward, and a bright red arc as its
            // outer edge, with the marks crossing it)
            float zb = clamp((r - Ri - 36.0) / (R - Ri - 66.0), 0.0, 1.0);
            vec3 zc = mix(vec3(0.24, 0.01, 0.02), vec3(0.62, 0.03, 0.04), pow(zb, 0.9));
            bc = mix(bc, zc, cov(Ri + 36.0 - r) * cov(r - R + 30.0));
            bc = mix(bc, vec3(1.0, 0.08, 0.05), cov(abs(r - R + 29.0) - 2.2));
            c += vec3(0.9, 0.04, 0.03) * exp(-abs(r - R + 29.0) / 5.0) * 0.3 * band;
        }
        // a fine brushed grain round the band and a soft sheen where the light catches it (top left), so it reads as metal
        bc *= 1.0 + 0.03 * sin(r * 2.7) + 0.02 * sin(r * 6.1 + 1.3);
        bc += vec3(0.07) * pow(max(cos(th + 2.25), 0.0), 5.0) * (1.0 - step(0.5, float(zoneOn)) * 0.7);
        if (on < 0.5) bc *= 0.6;
        c = put(c, bc, band);
        // the outer bezel: a dark seam, then a polished metal ring with crisp edges and the same two catches of light
        c = put(c, vec3(0.02), cov(abs(r - R + 1.0) - 1.0));
        float bt = clamp((r - R) / 6.0, 0.0, 1.0);
        float bprof = 0.55 + 0.6 * exp(-pow((bt - 0.35) / 0.18, 2.0)) - 0.3 * smoothstep(0.6, 1.0, bt);
        c = put(c, (vec3(0.3, 0.31, 0.34) + vec3(0.65, 0.66, 0.7) * spec) * bprof, cov(abs(r - R - 3.0) - 3.0));
        c = put(c, vec3(0.02), cov(abs(r - R - 6.5) - 0.7));
        // the shift light: the band's rim, round the whole scale, flashing red
        c = put(c, vec3(1.0, 0.12, 0.08), u_shift.y * on * cov(r - R + 1.0) * cov(R - 26.0 - r));
        // marks along the rim: every 100 short and fine, every 500 longer, every 1000 long and bold
        float per = u_tachA.y / u_tachA.z;
        float m1 = abs(radians(mod(rel + per * 0.5, per) - per * 0.5)) * r;
        float m5 = abs(radians(mod(rel + per * 0.25, per * 0.5) - per * 0.25)) * r;
        float m0 = abs(radians(mod(rel + per * 0.05, per * 0.1) - per * 0.05)) * r;
        float ok = on * step(f, 1.0005);
        // in the red zone the marks go red, the bold one at each number stays white and reaches in across the red arc
        vec3 mk = zoneOn ? vec3(1.0, 0.2, 0.14) : vec3(0.93, 0.94, 0.96);
        float m1in = zoneOn ? 20.0 : 12.0;
        c = put(c, vec3(0.95, 0.96, 0.97), cov(m1 - 1.6) * cov(abs(r - (R - 3.0 - m1in)) - m1in) * ok);
        c = put(c, mk * 0.9, cov(m5 - 1.0) * cov(abs(r - (R - 11.0)) - 8.0) * ok);
        c = put(c, mk * 0.75, cov(m0 - 0.55) * cov(abs(r - (R - 8.0)) - 5.0) * ok);
        // the needle (1.3.0, after the owner's R8 photo): a red bar from the notch in the middle's ring out to the marks
        // (it starts square, a small dark gap short of the slot's bottom: it hovers, it doesn't touch the ring)
        float nst = Ri - 4.5;   // a thin dark gap (about a third of its width) short of the step's face
        vec2 n0 = u_tach.xy + dir2 * nst, n1 = u_tach.xy + dir2 * (R - 6.0);
        float along = clamp((fwd - nst) / (R - 6.0 - nst), 0.0, 1.0);
        float cut = cov(nst - fwd);
        // (the owner's close-up: a fuller bar in a darker red, a soft red glow round it, barely narrowing to the tip)
        float wdt = mix(5.4, 4.0, along);
        float nd = segd(p, n0, n1);
        c *= 1.0 - 0.4 * cov(segd(p - vec2(2.0, 3.0), n0, n1) - wdt - 2.5) * cut;
        c += vec3(0.75, 0.03, 0.03) * exp(-max(nd - wdt, 0.0) / 7.0) * 0.42 * smoothstep(0.0, 0.06, along) * cut;   // none in the slot
        c = put(c, vec3(0.7, 0.02, 0.03), cov(nd - wdt) * cut);
        c = put(c, vec3(0.86, 0.08, 0.07), cov(abs(nside) - wdt * 0.45) * cov(nd - wdt) * 0.6 * cut);
    }
    // bars
    for (int i = 0; i < 8; i++) {
        vec4 b = u_bar[i];
        if (b.z <= 0.0) continue;
        float hh = u_barH[i], rz = u_barZ[i], st = u_barS[i];
        if (st > 5.5) {
            // a thin line with a dot at the value (the song's place)
            float t = (p.x - b.x) / b.z;
            float in1 = step(0.0, t) * step(t, 1.0);
            float ln = cov(abs(p.y - b.y) - 1.0) * in1;
            c = put(c, vec3(0.3, 0.3, 0.33), ln);
            c = put(c, vec3(0.92, 0.93, 0.95), ln * step(t, b.w));
            c = put(c, vec3(0.95, 0.96, 0.98), cov(length(p - vec2(b.x + b.z * b.w, b.y)) - 5.0));
            continue;
        }
        float n = 10.0;
        // t along the bar 0..1 (upright: from the bottom), the segment's index and where in it
        float t = st > 4.5 ? (b.y - p.y) / b.z : (p.x - b.x) / b.z;
        float across = st > 4.5 ? abs(p.x - b.x) : abs(p.y - b.y);
        float k = floor(t * n), u = fract(t * n);
        float seg = step(0.0, t) * step(t, 1.0) * step(across, hh) * step(st > 4.5 ? 0.5 : 0.12, u);
        float mid = (k + 0.5) / n;
        bool red = rz >= 0.0 ? mid >= rz : mid < -rz;
        vec3 lit = red ? RED : vec3(0.9, 0.91, 0.93);
        vec3 off = red ? RED * 0.45 : vec3(0.24, 0.245, 0.26);
        c = put(c, mid <= b.w + 0.5 / n ? lit : off, seg);
    }
    // the tyres beside the car (an image over them): a thin grey outline, red when low
    if (u_car.z > 0.0) {
        vec2 cc = u_car.xy, hb = u_car.zw;
        for (int k = 0; k < 4; k++) {
            float sx = (k == 0 || k == 2) ? -1.0 : 1.0, sy = k < 2 ? -1.0 : 1.0;
            float s = k == 0 ? u_tyre.x : k == 1 ? u_tyre.y : k == 2 ? u_tyre.z : u_tyre.w;
            float td = rboxd(p, cc + vec2(sx * (hb.x + 3.0), sy * hb.y * 0.6), vec2(8.0, 22.0), 6.0);
            vec3 tcol = s > 1.5 ? vec3(0.9, 0.16, 0.14) : vec3(0.36, 0.37, 0.4);
            if (s > 1.5) c += tcol * exp(-abs(td) / 5.0) * 0.35;
            c = put(c, tcol, cov(abs(td) - 1.0) * step(1.5, s));
        }
    }
    for (int i = 0; i < 8; i++) {
        vec4 s = u_line[i];
        if (s.x == 0.0 && s.z == 0.0) continue;
        c = put(c, vec3(0.3, 0.305, 0.32), cov(segd(p, s.xy, s.zw) - 0.6));
    }
    // the M tricolour (1.3.0, in the dial's middle above the speed; an M text widget beside it): three slanted bars
    // the M tricolour and an M in neon (1.3.0, the owner's reference): slim slanted stripes, light blue, dark blue and red,
    // and a slim slanted M, each a glowing outline rather than filled
    if (u_mark.z > 0.0) {
        float S = u_mark.z;
        vec2 q = p - u_mark.xy;
        if (q.x > -16.0 && q.x < 70.0 * S + 16.0 && q.y > -16.0 && q.y < 20.0 * S + 16.0) {
            for (int k = 0; k < 4; k++) {
                float dd = 1e5;
                vec3 col = vec3(1.0);
                if (k < 3) {
                    float x0 = float(k) * 10.0;
                    dd = min(dd, segd(q, mk2(x0, 0.0, S), mk2(x0 + 6.0, 0.0, S)));
                    dd = min(dd, segd(q, mk2(x0 + 6.0, 0.0, S), mk2(x0 + 6.0, 20.0, S)));
                    dd = min(dd, segd(q, mk2(x0 + 6.0, 20.0, S), mk2(x0, 20.0, S)));
                    dd = min(dd, segd(q, mk2(x0, 20.0, S), mk2(x0, 0.0, S)));
                    col = k == 0 ? vec3(0.3, 0.75, 1.0) : (k == 1 ? vec3(0.22, 0.36, 1.0) : vec3(1.0, 0.16, 0.22));
                } else {
                    float o = 36.0;
                    dd = min(dd, segd(q, mk2(o + 0.0, 20.0, S), mk2(o + 0.0, 0.0, S)));
                    dd = min(dd, segd(q, mk2(o + 0.0, 0.0, S), mk2(o + 5.0, 0.0, S)));
                    dd = min(dd, segd(q, mk2(o + 5.0, 0.0, S), mk2(o + 11.0, 9.0, S)));
                    dd = min(dd, segd(q, mk2(o + 11.0, 9.0, S), mk2(o + 17.0, 0.0, S)));
                    dd = min(dd, segd(q, mk2(o + 17.0, 0.0, S), mk2(o + 22.0, 0.0, S)));
                    dd = min(dd, segd(q, mk2(o + 22.0, 0.0, S), mk2(o + 22.0, 20.0, S)));
                    dd = min(dd, segd(q, mk2(o + 22.0, 20.0, S), mk2(o + 17.5, 20.0, S)));
                    dd = min(dd, segd(q, mk2(o + 17.5, 20.0, S), mk2(o + 17.5, 8.0, S)));
                    dd = min(dd, segd(q, mk2(o + 17.5, 8.0, S), mk2(o + 11.0, 17.0, S)));
                    dd = min(dd, segd(q, mk2(o + 11.0, 17.0, S), mk2(o + 4.5, 8.0, S)));
                    dd = min(dd, segd(q, mk2(o + 4.5, 8.0, S), mk2(o + 4.5, 20.0, S)));
                    dd = min(dd, segd(q, mk2(o + 4.5, 20.0, S), mk2(o + 0.0, 20.0, S)));
                }
                c += col * exp(-max(dd - 1.0, 0.0) / 4.5) * 0.6;
                c = put(c, mix(col, vec3(1.0), k < 3 ? 0.3 : 0.75), cov(dd - 1.2));
            }
        }
    }
    float alpha = 1.0;
    if (u_mapHole.z > 0.0) {
        vec2 mh = p - u_mapHole.xy;
        float inside = u_mapEdge.x > 0.5 ? 1.0 - smoothstep(u_mapHole.z - u_mapEdge.x, u_mapHole.z, length(mh)) : clamp(u_mapHole.z - length(mh) + 0.5, 0.0, 1.0);
        if (u_mapEdge.y > 0.0) inside *= smoothstep(u_mapEdge.y + 2.0, u_mapEdge.y + 50.0, p.y);
        float foot = smoothstep(u_mapHole.z * 0.3, u_mapHole.z * 0.78, mh.y) * u_mapHole.w;
        alpha = 1.0 - inside * (1.0 - foot);
        c = mix(c, vec3(0.0), inside);
    }
    gl_FragColor = vec4(c, alpha);
}
`;

module.exports = { swbar: SWBAR, lxdash: LXDASH, cineedle: CINEEDLE, citach: CINEEDLE, rttach: RTTACH, sptach: SPTACH, spbars: SPBARS, cotach: COTACH, cobars: COBARS, cotyre: COTYRE, coflame: COFLAME, potach: POTACH, pobars: POBARS, crtach: CRTACH, crfuel: CRFUEL, crbars: CRBARS, pitach: PITACH, pibars: PIBARS, pityre: PITYRE, nobase: NOBASE, notach: NOTACH, noneedle: NONEEDLE, nobars: NOBARS, nomark: NOMARK, shiftbar: SHIFTBAR, arc: ARC, revbar: REVBAR, lights: LIGHTS, fill: FILL, box: BOX, grid: GRID, segbar: SEGBAR, mdash: MDASH, mtach: MTACH, sdash: SDASH, boxes: BOXES, atext: ATEXT, meter: METER, gmeter: GMETER, revarc: REVARC, tiles: TILES, ribbon: RIBBON, deco: DECO, mview: MVIEW, vdash: VDASH, cdash: CDASH, ldash: LDASH, gdash: GDASH, adash: ADASH, gtext: GTEXT, rdash: RDASH, rneedle: RNEEDLE, hfloor: HFLOOR, hdash: HDASH, gibase: GIBASE, giface: GIFACE, gineedle: GINEEDLE, gihv: GIHV, robase: ROBASE, ropod: ROPOD, rogear: ROGEAR, vibase: VIBASE, vitach: VITACH };

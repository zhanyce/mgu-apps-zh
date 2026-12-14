'use strict';
/*
 * panel_bg.js - the fullscreen park-mode backdrop as a cluster-render "effect" layer.
 *
 * Drawn by the GPU straight from this fragment shader, so it costs ZERO bytes of the
 * service's 16 MiB shared pixel memory (unlike an image layer, which is billed twice
 * its size). This is the same trick the cluster-themes app uses for its backdrop:
 * an opaque full-panel shader replaces BMW's gauges underneath, the animated icons
 * ride on top as a small (cheap) image layer.
 *
 * The shader is GLSL ES 1.00: v_uv comes from the service's vertex shader with
 * (0,0) at the TOP-left, u_size is the panel in px (1920x720).
 */

const BG_FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform highp float u_time;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// ring arc, angles in degrees (0 = +x axis, y grows downwards, so 90 is straight down)
float ringArc(vec2 p, vec2 c, float r, float a0, float a1) {
    vec2 d = p - c;
    float rdist = abs(length(d) - r);
    float a = degrees(atan(d.y, d.x));
    if (a < 0.0) a += 360.0;
    // angular feather so the arc ends fade instead of cut
    float feather = 2.0;
    float duty = smoothstep(a0 - feather, a0 + feather, a) * (1.0 - smoothstep(a1 - feather, a1 + feather, a));
    if (a < a0 - feather || a > a1 + feather) return 0.0;
    float ring = 1.0 - smoothstep(0.0, 2.2, rdist);
    return ring * duty;
}

void main() {
    vec2 p = v_uv * u_size;

    // deep navy, slightly lighter towards the top middle
    vec3 col = mix(vec3(0.016, 0.022, 0.052), vec3(0.055, 0.070, 0.125), clamp(1.0 - p.y / u_size.y, 0.0, 1.0) * 0.85);

    // vignette
    vec2 q = v_uv - 0.5;
    col *= 1.0 - 0.5 * dot(q * vec2(1.55, 1.85), q * vec2(1.55, 1.85));

    // two gauge arcs, echoing the stock cluster's shape, dim steel-blue
    float arcL = ringArc(p, vec2(500.0, 760.0), 330.0, 205.0, 335.0)
               + 0.55 * ringArc(p, vec2(500.0, 760.0), 292.0, 205.0, 335.0);
    float arcR = ringArc(p, vec2(1420.0, 760.0), 330.0, 205.0, 335.0)
               + 0.55 * ringArc(p, vec2(1420.0, 760.0), 292.0, 205.0, 335.0);
    col += vec3(0.32, 0.40, 0.62) * (arcL + arcR) * 0.85;

    // arc tick marks (every 6.5 degrees, a bit longer every 5th)
    vec2 dL = p - vec2(500.0, 760.0);
    vec2 dR = p - vec2(1420.0, 760.0);
    float aL = degrees(atan(dL.y, dL.x)); if (aL < 0.0) aL += 360.0;
    float aR = degrees(atan(dR.y, dR.x)); if (aR < 0.0) aR += 360.0;
    float rL = length(dL), rR = length(dR);
    float tL = step(205.0, aL) * step(aL, 335.0) * (step(abs(fract(aL / 6.5) - 0.5) * 6.5, 0.9) * step(296.0, rL) * step(rL, 318.0));
    float tR = step(205.0, aR) * step(aR, 335.0) * (step(abs(fract(aR / 6.5) - 0.5) * 6.5, 0.9) * step(296.0, rR) * step(rR, 318.0));
    col += vec3(0.42, 0.50, 0.72) * (tL + tR) * 0.8;

    // sparse static snow/bokeh specks, very dim, gently twinkling
    vec2 cell = floor(p / 46.0);
    float h = hash(cell);
    if (h < 0.17) {
        vec2 sp = cell * 46.0 + 7.0 + 32.0 * vec2(hash(cell + 1.7), hash(cell + 9.1));
        float d = length(p - sp);
        float tw = 0.55 + 0.45 * sin(u_time * (0.5 + h * 2.2) + h * 43.0);
        vec3 tint = h < 0.05 ? vec3(1.0, 0.55, 0.45) : (h < 0.10 ? vec3(0.55, 1.0, 0.65) : (h < 0.13 ? vec3(0.6, 0.75, 1.0) : vec3(1.0)));
        col += tint * (1.0 - smoothstep(0.0, 2.3, d)) * 0.38 * tw;
    }

    gl_FragColor = vec4(col, 1.0);   // opaque: BMW's gauges stay covered
}
`;

module.exports = { BG_FS: BG_FS };

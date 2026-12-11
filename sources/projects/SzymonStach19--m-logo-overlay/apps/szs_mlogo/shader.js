'use strict';
/**
 * shader.js - the logo layer's fragment shader (GLSL ES 1.00, Node 8 strings).
 *
 *   logoFs(strip, logo, halo)  the strip layer (strip: its rect on the panel): the logo (sampler u_logo, rgba8, straight alpha) drawn
 *                  into u_box = [x, y, w, h] of the layer (px, y down), fully transparent everywhere else. The logo is
 *                  only ever scaled down (the asset is its largest size), so each pixel averages 2 x 2 bilinear taps
 *                  (no mipmaps on the KOMBI), weighted by their alpha. Under it a black shadow: a baked mask (u_haloL soft, u_haloS a
 *                  dark halo as BMW's eDrive badge; u_shadow.z picks) sampled at p - u_shadow.xy, times u_shadow.w (0: none). u_bright
 *                  scales the colour, u_alive the alpha (the dead-man). 4 uniform vectors.
 */
const PREC = ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif'];
const f1 = (v) => (Math.round(v) === v ? v.toFixed(1) : String(Math.round(v * 1e4) / 1e4));
const v2 = (x, y) => 'vec2(' + f1(x) + ', ' + f1(y) + ')';

function logoFs(strip, logo, halo) {
    const k = v2(logo.w, logo.h), hp = v2(halo.pad, halo.pad), hs = v2(halo.w, halo.h);
    return PREC.concat([
        'varying vec2 v_uv;',
        'uniform sampler2D u_logo;',
        'uniform sampler2D u_haloL;',
        'uniform sampler2D u_haloS;',
        'uniform vec4 u_box;',
        'uniform vec4 u_shadow;',
        'uniform float u_bright;',
        'uniform float u_alive;',
        'vec4 tap(vec2 p) {',
        '    vec4 c = texture2D(u_logo, clamp((p - u_box.xy) / u_box.zw, 0.0, 1.0));',
        '    return vec4(c.rgb * c.a, c.a);',
        '}',
        'void main() {',
        '    vec2 p = v_uv * ' + v2(strip.w, strip.h) + ';',
        '    if (u_box.z <= 0.0) { gl_FragColor = vec4(0.0); return; }',
        '    vec2 t = (p - u_box.xy) / u_box.zw;',
        '    vec4 s = vec4(0.0);',
        '    if (t.x >= 0.0 && t.y >= 0.0 && t.x <= 1.0 && t.y <= 1.0)',
        '        s = 0.25 * (tap(p + vec2(-0.25, -0.25)) + tap(p + vec2(0.25, -0.25)) + tap(p + vec2(-0.25, 0.25)) + tap(p + vec2(0.25, 0.25)));',
        '    float sh = 0.0;',
        '    if (u_shadow.w > 0.0) {',
        '        vec2 m = ((p - u_shadow.xy - u_box.xy) / u_box.zw * ' + k + ' + ' + hp + ') / ' + hs + ';',
        '        if (m.x >= 0.0 && m.y >= 0.0 && m.x <= 1.0 && m.y <= 1.0)',
        '            sh = mix(texture2D(u_haloL, m).r, texture2D(u_haloS, m).r, u_shadow.z) * u_shadow.w;',
        '    }',
        '    float a = s.a + sh * (1.0 - s.a);',
        '    if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }',
        '    gl_FragColor = vec4(s.rgb / a * u_bright, a * u_alive);',
        '}',
    ]).join('\n');
}

module.exports = { logoFs, PREC };

'use strict';
/* fx.js - regime/vitesse sans image : petits layers effect pilotes par
 * uniforms. Une mise a jour = quelques centaines d'octets, aucun rendu JS.
 * FX_STAGE : 0 = ancien chemin, 1 = bandes + curseurs, 2 = + chiffres. */
var id8 = require('./id8');
var FX_STAGE = 2;

/* Un seul shader pour les deux bandes (droite = miroir x' = 1920 - x). */
var BAND_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec4 u_box;',      /* x, y, w, h du layer en pixels panel */
    'uniform float u_cut;',     /* y de la valeur */
    'uniform float u_mirror;',
    'uniform vec3 u_a0; uniform vec3 u_a1;',  /* au-dessus : haut, bas */
    'uniform vec3 u_b0; uniform vec3 u_b1;',  /* sous la valeur */
    'uniform vec3 u_tick;',
    'float chain(float y, float x0, float x1, float x2) {',
    '  return y <= 280.0 ? mix(x0, x1, (y - 70.0) / 210.0) : mix(x1, x2, (y - 280.0) / 336.0);',
    '}',
    'void main() {',
    '  vec2 p = u_box.xy + v_uv * u_box.zw;',
    '  float x = u_mirror > 0.5 ? 1920.0 - p.x : p.x;',
    '  float y = p.y;',
    '  float outL = chain(y, 238.5, 120.0, 306.0);',
    '  float lt = chain(y, 264.0, 145.5, 331.5);',
    '  float inL = chain(y, 294.0, 178.5, 378.0);',
    '  if (abs(y - u_cut) <= 2.0 && x >= outL - 2.0 && x <= inL + 2.0) {',
    '    gl_FragColor = vec4(1.0); return;',
    '  }',
    '  bool below = y >= u_cut;',
    /* 0.5.1 fade lisse (Alex : pixels manquants montee/descente,
     * pas smooth) : fondu doux sur 22 px autour du cut, bord externe
     * interpole lt->outL dans la meme zone, aucun saut dur. Le cut
     * lui-meme suit la valeur sans retard ajoute (lissage 55 ms
     * cote overlay, tick 33 ms). */
    '  float f = smoothstep(u_cut - 11.0, u_cut + 11.0, y);',
    '  float xo = mix(lt, outL, f);',
    '  float a = clamp((x - xo + 1.5) / 3.0, 0.0, 1.0) * clamp((inL - x + 1.5) / 3.0, 0.0, 1.0);',
    '  if (a <= 0.0 || y < 70.0 || y > 616.0) discard;',
    '  float t = (y - 70.0) / 546.0;',
    '  vec3 c = mix(mix(u_a0, u_a1, t), mix(u_b0, u_b1, t), f);',
    /* graduations sous la valeur (y = SPEED_Y / RPM_Y) */
    '  if (below && x >= lt - 9.7 && x <= lt + 1.5) {',
    '    float d = min(min(min(abs(y - 605.5), abs(y - 538.0)), min(abs(y - 475.0), abs(y - 412.0))),',
    '              min(min(abs(y - 346.0), abs(y - 280.0)), min(min(abs(y - 221.5), abs(y - 160.0)), abs(y - 98.5))));',
    '    if (d <= 1.5) c = u_tick;',
    '  }',
    '  gl_FragColor = vec4(c, a);',
    '}'
].join('\n');

/* Un chiffre : jusqu'a 10 segments (x0,y0,x1,y1) en pixels du layer. */
var DIGIT_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_size;',
    'uniform float u_hw;',
    'uniform vec4 u_s[10];',
    'void main() {',
    '  vec2 p = v_uv * u_size;',
    '  float a = 0.0;',
    '  for (int i = 0; i < 10; i++) {',
    '    vec4 s = u_s[i];',
    '    vec2 d = s.zw - s.xy;',
    '    float l = length(d);',
    '    if (l < 0.5) continue;',
    '    vec2 u = d / l;',
    '    vec2 q = p - s.xy;',
    '    float along = dot(q, u);',
    '    float across = abs(q.x * u.y - q.y * u.x);',
    '    float c = clamp((u_hw - across + 1.0) / 2.0, 0.0, 1.0)',
    '            * clamp(along + 0.5, 0.0, 1.0) * clamp(l - along + 0.5, 0.0, 1.0);',
    '    a = max(a, c);',
    '  }',
    '  if (a <= 0.0) discard;',
    '  gl_FragColor = vec4(1.0, 1.0, 1.0, a);',
    '}'
].join('\n');

var BAND_L = { x: 118, y: 68, w: 264, h: 550 };
var BAND_R = { x: 1538, y: 68, w: 264, h: 550 };
/* boites des deux nombres : droite = 556 / 1556, y = 272, h = 76 */
var SPD = { x: 312, y: 264, w: 256, h: 100 };
var RPM = { x: 1312, y: 264, w: 256, h: 100 };
var H = 76, W = H * 0.9, SW = 0.21 * H, GAP = 0.12 * H;

/* Meme geometrie que id8.glyphText (align right), en segments.
 * 0.5.1 cache : tick 33 ms, ne pas recalculer segments/pack/hex a
 * chaque tick (RSS 123 Mo, tick max 1111 ms en voiture 0.5.0). */
var segCache = {}, hexCache = {};
function digitSegments(str, right, top, box) {
    var cacheKey = str + '|' + right + '|' + top + '|' + box.x + ',' + box.y;
    if (segCache[cacheKey]) return segCache[cacheKey];
    var i, total = 0;
    function adv(ch) { return ch === '1' ? W * 0.62 : ch === ',' ? H * 0.2 : W; }
    for (i = 0; i < str.length; i++) total += adv(str[i]) + (i ? GAP : 0);
    var cx = right - total, out = [], comma = null;
    for (i = 0; i < str.length; i++) {
        var ch = str[i], a = adv(ch);
        if (ch === ',') {
            comma = [cx + SW * 0.9 - box.x, top + H - SW * 1.1 - box.y,
                     cx + SW * 0.1 - box.x, top + H + SW * 0.35 - box.y];
        } else {
            var segs = [];
            (id8.GLYPHS[ch] || []).forEach(function (pl) {
                var pts = pl.map(function (p) {
                    return [cx + SW / 2 + p[0] * (a - SW) - box.x, top + SW / 2 + p[1] * (H - SW) - box.y];
                });
                var closed = pl[0][0] === pl[pl.length - 1][0] && pl[0][1] === pl[pl.length - 1][1];
                var n = pts.length - 1;
                function dir(j) {
                    var dx = pts[j + 1][0] - pts[j][0], dy = pts[j + 1][1] - pts[j][1];
                    var l = Math.sqrt(dx * dx + dy * dy) || 1;
                    return [dx / l, dy / l];
                }
                /* prolongement d'onglet : hw*tan(angle/2), 0 aux bouts ouverts */
                function miter(j, m) {
                    var a = dir(j), b = dir(m);
                    var c = Math.max(-0.99, Math.min(1, a[0] * b[0] + a[1] * b[1]));
                    return Math.min(SW / 2, SW / 2 * Math.sqrt((1 - c) / (1 + c)));
                }
                for (var k = 0; k < n; k++) {
                    var d = dir(k);
                    var e0 = k > 0 ? miter(k - 1, k) : closed ? miter(n - 1, 0) : 0;
                    var e1 = k < n - 1 ? miter(k, k + 1) : closed ? miter(n - 1, 0) : 0;
                    segs.push([pts[k][0] - d[0] * e0, pts[k][1] - d[1] * e0,
                               pts[k + 1][0] + d[0] * e1, pts[k + 1][1] + d[1] * e1]);
                }
            });
            out.push(segs);
        }
        cx += a + GAP;
    }
    if (comma && out.length) out[0].push(comma);
    segCache[cacheKey] = out;
    return out;
}
function pack(segs) {
    if (segs._pack) return segs._pack;
    var v = [];
    for (var i = 0; i < 10; i++) {
        var s = segs[i] || [0, 0, 0, 0];
        for (var j = 0; j < 4; j++) v.push(Math.round(s[j] * 10) / 10);
    }
    segs._pack = v;
    return v;
}
function hex(h) {
    if (!hexCache[h]) hexCache[h] = [1, 3, 5].map(function (i) { return Math.round(parseInt(h.substr(i, 2), 16) / 255 * 1000) / 1000; });
    return hexCache[h];
}
function layer(r, z, fs) {
    return { target: 'panel', kind: 'effect', x: r.x, y: r.y, w: r.w, h: r.h,
             klass: 'content', z: z, fs: fs };
}
/* Layers ajoutes apres les layers existants, z entre tuiles (10-13) et strip (20). */
function layers(stage) {
    if (!stage) return [];
    var l = [layer(BAND_L, 14, BAND_FS), layer(BAND_R, 15, BAND_FS)];
    if (stage >= 2) [SPD, SPD, SPD, RPM, RPM].forEach(function (b) { l.push(layer(b, 16, DIGIT_FS)); });
    return l;
}
/* Liste des uniforms pour une valeur : [indexLayer, nom, valeurs, type]. */
function uniforms(speedKmh, rpm, stage, digSpeed, digRpm) { /* 0.6.0 bandes interpolees, chiffres reels */
    var speed = Math.max(0, Math.min(320, speedKmh));
    var k = Math.max(0, Math.min(8, rpm / 1000));
    var out = [];
    function band(i, r, cut, mirror, a0, a1, b0, b1) {
        out.push([i, 'u_box', [r.x, r.y, r.w, r.h]]);
        out.push([i, 'u_mirror', [mirror]]);
        out.push([i, 'u_a0', hex(a0)], [i, 'u_a1', hex(a1)], [i, 'u_b0', hex(b0)], [i, 'u_b1', hex(b1)]);
        out.push([i, 'u_tick', hex(mirror ? '#ffd5da' : '#0d4f8c')]);
        out.push([i, 'u_cut', [Math.round(cut * 10) / 10]]);
    }
    band(0, BAND_L, id8.scaleY(speed, id8.SPEED_SCALE, id8.SPEED_Y), 0, '#08203f', '#0c2a52', '#b2e8ff', '#72c6ff');
    band(1, BAND_R, id8.scaleY(k, id8.RPM_SCALE, id8.RPM_Y), 1, '#360a13', '#480d19', '#f12a40', '#e01530');
    if (stage >= 2) {
        var groups = [
            [2, 3, digitSegments(String(Math.round(digSpeed === null || digSpeed === undefined ? speed : digSpeed)), 556, 272, SPD), SPD],
            [5, 2, digitSegments(((digRpm === null || digRpm === undefined ? rpm : digRpm) / 1000).toFixed(1).replace('.', ','), 1556, 272, RPM), RPM]
        ];
        groups.forEach(function (g) {
            for (var n = 0; n < g[1]; n++) {
                var i = g[0] + n;
                out.push([i, 'u_size', [g[3].w, g[3].h]]);
                out.push([i, 'u_hw', [SW / 2]]);
                out.push([i, 'u_s', pack(g[2][n] || []), 'vec4']);
            }
        });
    }
    return out;
}
module.exports = { FX_STAGE: FX_STAGE, BAND_FS: BAND_FS, DIGIT_FS: DIGIT_FS,
                   layers: layers, uniforms: uniforms, digitSegments: digitSegments };

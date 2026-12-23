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
    'uniform vec3 u_set;',      /* repere limite fin : y exact, on, actif (vert BMW/gris) */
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
    '  if (u_set.y > 0.5 && abs(y - u_set.x) <= 1.5 && x >= outL + 3.0 && x <= inL - 3.0) {',
    '    gl_FragColor = vec4(u_set.z > 0.5 ? vec3(0.43, 0.70, 0.37) : vec3(0.55, 0.58, 0.62), 1.0); return;',
    '  }',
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
function uniforms(speedKmh, rpm, stage, digSpeed, digRpm, assist) { /* 0.6.0 bandes interpolees, chiffres reels */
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
    /* Barre limite +/- volant : setSpeed reel seulement, niveau
     * exact echelle gauche ; droite toujours off. */
    var setOn = assist && (assist.cruise || assist.limiter) &&
        assist.setSpeed !== null && assist.setSpeed !== undefined;
    out.push([0, 'u_set', setOn
        ? [Math.round(id8.scaleY(Math.max(0, Math.min(320, assist.setSpeed)), id8.SPEED_SCALE, id8.SPEED_Y) * 10) / 10,
           1, (assist.active || assist.limiter === 'active') ? 1 : 0]
        : [0, 0, 0]]);
    out.push([1, 'u_set', [0, 0, 0]]);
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
/* exports en fin de fichier, apres le bloc M */

'use strict';
/* fx_m.js - bloc a AJOUTER a la fin de fx.js (0.6.1) pour la variante 'm'.
 * Rien de l'ID8 Road n'est modifie : BAND_FS, DIGIT_FS, BAND_L/R, SPD, RPM,
 * digitSegments, layers(stage) et uniforms(...) restent octet pour octet.
 * - bande M : shader BAND_FS_M (remplissage sous le curseur + curseur blanc
 *   uniquement ; tout ce qui est au-dessus du curseur est statique en tuile).
 * - chiffres M : DIGIT_FS inchange, seule la table de segments change
 *   (montants epais = 2 segments paralleles de demi-largeur u_hw). */
/* id8 deja require en tete de fx.js */

var BAND_FS_M = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec4 u_box;',     /* x, y, w, h du layer en pixels panel */
    'uniform float u_cut;',    /* y de la valeur */
    'uniform float u_mirror;', /* 1 = droite (x\' = 1920 - x) */
    'uniform vec3 u_o;',       /* chaine exterieure : x a y70, y280, y616 */
    'uniform vec4 u_i;',       /* chaine interieure : x a y70, genou, y616 ; y du genou */
    'uniform vec2 u_e;',       /* debord du remplissage : cote exterieur, cote interieur */
    'uniform float u_sw;',     /* largeur de la bande foncee collee a l\'exterieur (0 = aucune) */
    'uniform vec3 u_g;',       /* rainure : decalage depuis l\'exterieur, demi-largeur, alpha */
    'uniform vec3 u_gc;',      /* couleur de la rainure */
    'uniform vec2 u_gy;',      /* y des deux arrets intermediaires du degrade */
    'uniform vec3 u_c0; uniform vec3 u_c1; uniform vec3 u_c2; uniform vec3 u_c3;',
    'uniform vec3 u_s0; uniform vec3 u_s1; uniform vec3 u_s2; uniform vec3 u_s3;',
    'uniform vec3 u_cur;',     /* curseur : debord exterieur, debord interieur, demi-hauteur */
    'uniform vec3 u_set;',     /* barre limite : y exact, on, actif */
    'vec3 ramp(float y, vec3 a, vec3 b, vec3 c, vec3 d) {',
    '  if (y <= u_gy.x) return mix(a, b, clamp((y - 70.0) / (u_gy.x - 70.0), 0.0, 1.0));',
    '  if (y <= u_gy.y) return mix(b, c, (y - u_gy.x) / (u_gy.y - u_gy.x));',
    '  return mix(c, d, clamp((y - u_gy.y) / (616.0 - u_gy.y), 0.0, 1.0));',
    '}',
    'void main() {',
    '  vec2 p = u_box.xy + v_uv * u_box.zw;',
    '  float x = u_mirror > 0.5 ? 1920.0 - p.x : p.x;',
    '  float y = p.y;',
    '  float xo = y <= 280.0 ? mix(u_o.x, u_o.y, (y - 70.0) / 210.0) : mix(u_o.y, u_o.z, (y - 280.0) / 336.0);',
    '  float xi = y <= u_i.w ? mix(u_i.x, u_i.y, (y - 70.0) / (u_i.w - 70.0)) : mix(u_i.y, u_i.z, (y - u_i.w) / (616.0 - u_i.w));',
    '  if (u_set.y > 0.5 && abs(y - u_set.x) <= 1.5 && x >= xo + 3.0 && x <= xi - 3.0) {',
    '    gl_FragColor = vec4(u_set.z > 0.5 ? vec3(0.43, 0.70, 0.37) : vec3(0.55, 0.58, 0.62), 1.0); return;',
    '  }',
    '  if (abs(y - u_cut) <= u_cur.z && x >= xo - u_cur.x && x <= xi + u_cur.y) {',
    '    gl_FragColor = vec4(1.0); return;',
    '  }',
    '  float a = clamp((x - (xo - u_e.x) + 0.75) / 1.5, 0.0, 1.0) * clamp(((xi + u_e.y) - x + 0.75) / 1.5, 0.0, 1.0)',
    '          * clamp(y - u_cut + 0.5, 0.0, 1.0);',
    '  if (a <= 0.0 || y < 70.0 || y > 616.0) discard;',
    '  vec3 c = ramp(y, u_c0, u_c1, u_c2, u_c3);',
    '  if (u_sw > 0.0) c = mix(c, ramp(y, u_s0, u_s1, u_s2, u_s3), clamp((xo + u_sw - x) + 0.5, 0.0, 1.0));',
    '  c = mix(c, u_gc, u_g.z * clamp(u_g.y - abs(x - xo - u_g.x) + 0.5, 0.0, 1.0));',
    '  gl_FragColor = vec4(c, a);',
    '}'
].join('\n');

/* Echelles M (positions mesurees sur la photo, valeurs en km/h). */
var SPEED_SCALE_M = [0, 30, 60, 90, 120, 150, 210, 270, 330]; /* maquette validee : 90 (photo illisible la) */
var RPM_SCALE_M = [0, 1, 2, 3, 4, 5, 6, 7, 8];
var SCALE_Y_M = [605, 535, 474, 414, 353, 292, 232, 171, 110]; /* 0.7.3 photo du haut */

var BAND_LM = { x: 140, y: 68, w: 280, h: 550 };
var BAND_RM = { x: 1500, y: 68, w: 280, h: 550 };
var SPD_M = { x: 320, y: 292, w: 270, h: 80 };
var RPM_M = { x: 1360, y: 292, w: 210, h: 80 };
var HM = 63.5, WM = 68, TV = 0.27 * HM, TH = 0.18 * HM, HW = TH / 2; /* 0.7.3 chiffres photo plus fins */

/* Table M : H = barre horizontale (x0, x1, y), V = montant (x, y0, y1),
 * D = diagonale (x haut, x bas). Meme table que la maquette. */
var GLYPHS_M = {
    '0': [['H', 0, 1, 0], ['H', 0, 1, 1], ['V', 0, 0, 1], ['V', 1, 0, 1]],
    '1': [['V', 1, 0, 1]],
    '2': [['H', 0, 1, 0], ['V', 1, 0, 0.5], ['H', 0, 1, 0.5], ['V', 0, 0.5, 1], ['H', 0, 1, 1]],
    '3': [['H', 0, 1, 0], ['V', 1, 0, 1], ['H', 0.3, 1, 0.5], ['H', 0, 1, 1]],
    '4': [['V', 0, 0, 0.62], ['H', 0, 1, 0.62], ['V', 0.72, 0, 1]],
    '5': [['H', 0, 1, 0], ['V', 0, 0, 0.5], ['H', 0, 1, 0.5], ['V', 1, 0.5, 1], ['H', 0, 1, 1]],
    '6': [['H', 0, 1, 0], ['V', 0, 0, 1], ['H', 0, 1, 0.5], ['V', 1, 0.5, 1], ['H', 0, 1, 1]],
    '7': [['H', 0, 1, 0], ['D', 1, 0.42]],
    '8': [['H', 0, 1, 0], ['H', 0, 1, 1], ['V', 0, 0, 1], ['V', 1, 0, 1], ['H', 0, 1, 0.5]],
    '9': [['H', 0, 1, 0], ['V', 0, 0, 0.5], ['H', 0, 1, 0.5], ['V', 1, 0, 1], ['H', 0, 1, 1]]
};
var segCacheM = {};
function advM(ch) { return ch === '1' ? WM * 0.57 : ch === ',' ? WM * 0.26 : WM; }
/* align : 'right' (x = bord droit) ou 'center' (x = centre). */
function digitSegmentsM(str, x, top, box, gapK, align) {
    var key = str + '|' + x + '|' + top + '|' + box.x + ',' + box.y + '|' + gapK + align;
    if (segCacheM[key]) return segCacheM[key];
    var gap = WM * gapK, total = 0, i;
    for (i = 0; i < str.length; i++) total += advM(str[i]) + (i ? gap : 0);
    var cx = (align === 'center' ? x - total / 2 : x - total) - box.x, y = top - box.y;
    var out = [], comma = null;
    for (i = 0; i < str.length; i++) {
        var ch = str[i], w = advM(ch);
        if (ch === ',') {
            comma = [cx + w * 0.65, y + HM - TH * 1.25, cx + w * 0.35, y + HM + TH * 0.9];
        } else {
            var segs = [];
            (GLYPHS_M[ch] || []).forEach(function (s) {
                if (s[0] === 'H') {
                    segs.push([cx + s[1] * (w - TV), y + s[3] * (HM - TH) + HW,
                               cx + s[2] * (w - TV) + TV, y + s[3] * (HM - TH) + HW]);
                } else if (s[0] === 'V') {
                    var xc = cx + s[1] * (w - TV), ya = y + s[2] * (HM - TH), yb = y + s[3] * (HM - TH) + TH;
                    segs.push([xc + HW, ya, xc + HW, yb], [xc + TV - HW, ya, xc + TV - HW, yb]);
                } else {
                    var xa = cx + s[1] * (w - TV), xb = cx + s[2] * (w - TV);
                    var len = Math.sqrt((xb - xa) * (xb - xa) + HM * HM), hx = HW * len / HM;
                    var sh = HW * Math.abs(xb - xa) / HM;   /* rentre le bout pour ne pas depasser H */
                    [xa + hx, xa + TV - hx].forEach(function (x0) {
                        var dx = (xb - xa) / len, dy = HM / len;
                        segs.push([x0 + dx * sh, y + dy * sh, x0 + (xb - xa) - dx * sh, y + HM - dy * sh]);
                    });
                }
            });
            out.push(segs);
        }
        cx += w + gap;
    }
    if (comma && out.length) out[0].push(comma);
    segCacheM[key] = out;
    return out;
}
var hexCacheM = {};
function hexM(h) {
    if (!hexCacheM[h]) hexCacheM[h] = [1, 3, 5].map(function (i) { return Math.round(parseInt(h.substr(i, 2), 16) / 255 * 1000) / 1000; });
    return hexCacheM[h];
}
function packM(segs) {
    if (segs._pack) return segs._pack;
    var v = [];
    for (var i = 0; i < 10; i++) {
        var s = segs[i] || [0, 0, 0, 0];
        for (var j = 0; j < 4; j++) v.push(Math.round(s[j] * 10) / 10);
    }
    segs._pack = v;
    return v;
}
function layerM(r, z, fs) {
    return { target: 'panel', kind: 'effect', x: r.x, y: r.y, w: r.w, h: r.h, klass: 'content', z: z, fs: fs };
}
/* Meme nombre, meme ordre et memes z que layers(stage) du Road : 2 bandes + 3 + 2 chiffres. */
function layersM(stage, digitFs) {
    if (!stage) return [];
    var l = [layerM(BAND_LM, 14, BAND_FS_M), layerM(BAND_RM, 15, BAND_FS_M)];
    if (stage >= 2) [SPD_M, SPD_M, SPD_M, RPM_M, RPM_M].forEach(function (b) { l.push(layerM(b, 16, digitFs)); });
    return l;
}
/* Constantes de bande : envoyees une fois (dedup fxLast cote overlay), seul u_cut change ensuite. */
var CONST_L = [
    ['u_box', [BAND_LM.x, BAND_LM.y, BAND_LM.w, BAND_LM.h]], ['u_mirror', [0]],
    ['u_o', [285, 175, 345]], ['u_i', [350, 240, 410, 300]], ['u_e', [2, 2]], ['u_sw', [0]],
    ['u_g', [11, 2, 0.55]], ['u_gc', hexM('#1d4f8f')], ['u_gy', [367, 533]],
    ['u_c0', hexM('#7ad2f6')], ['u_c1', hexM('#5bbcf1')], ['u_c2', hexM('#3f82d0')], ['u_c3', hexM('#366fbc')],
    ['u_s0', [0, 0, 0]], ['u_s1', [0, 0, 0]], ['u_s2', [0, 0, 0]], ['u_s3', [0, 0, 0]],
    ['u_cur', [6, 3, 2]]
];
var CONST_R = [
    ['u_box', [BAND_RM.x, BAND_RM.y, BAND_RM.w, BAND_RM.h]], ['u_mirror', [1]],
    ['u_o', [285, 175, 345]], ['u_i', [350, 240, 410, 300]], ['u_e', [3.5, 0]], ['u_sw', [20]],
    ['u_g', [18.5, 1.2, 0.6]], ['u_gc', hexM('#5e1414')], ['u_gy', [367, 450]],
    ['u_c0', hexM('#f2554c')], ['u_c1', hexM('#d93a37')], ['u_c2', hexM('#b32d2b')], ['u_c3', hexM('#902323')],
    ['u_s0', hexM('#c93229')], ['u_s1', hexM('#a5261f')], ['u_s2', hexM('#891d1a')], ['u_s3', hexM('#741c1c')],
    ['u_cur', [12, -4, 2.5]]
];
function uniformsM(speedKmh, rpm, stage, digSpeed, digRpm, assist) {
    var speed = Math.max(0, Math.min(330, speedKmh));
    var k = Math.max(0, Math.min(8, rpm / 1000));
    var out = [];
    CONST_L.forEach(function (u) { out.push([0, u[0], u[1]]); });
    CONST_R.forEach(function (u) { out.push([1, u[0], u[1]]); });
    out.push([0, 'u_cut', [Math.round(id8.scaleY(speed, SPEED_SCALE_M, SCALE_Y_M) * 10) / 10]]);
    out.push([1, 'u_cut', [Math.round(id8.scaleY(k, RPM_SCALE_M, SCALE_Y_M) * 10) / 10]]);
    var setOnM = assist && (assist.cruise || assist.limiter) &&
        assist.setSpeed !== null && assist.setSpeed !== undefined;
    out.push([0, 'u_set', setOnM
        ? [Math.round(id8.scaleY(Math.max(0, Math.min(330, assist.setSpeed)), SPEED_SCALE_M, SCALE_Y_M) * 10) / 10,
           1, (assist.active || assist.limiter === 'active') ? 1 : 0]
        : [0, 0, 0]]);
    out.push([1, 'u_set', [0, 0, 0]]);
    if (stage >= 2) {
        var groups = [
            [2, 3, digitSegmentsM(String(Math.round(Math.max(0, Math.min(330, digSpeed === null || digSpeed === undefined ? speed : digSpeed)))), 580, 300, SPD_M, 0.165, 'right'), SPD_M],
            [5, 2, digitSegmentsM((Math.max(0, Math.min(8000, digRpm === null || digRpm === undefined ? rpm : digRpm)) / 1000).toFixed(1).replace('.', ','), 1465, 300, RPM_M, 0.14, 'center'), RPM_M]
        ];
        groups.forEach(function (g) {
            for (var n = 0; n < g[1]; n++) {
                var i = g[0] + n;
                out.push([i, 'u_size', [g[3].w, g[3].h]]);
                out.push([i, 'u_hw', [HW]]);
                out.push([i, 'u_s', packM(g[2][n] || []), 'vec4']);
            }
        });
    }
    return out;
}
/* Dispatch variante : meme nombre/ordre/z de layers, Road inchange. */
function layersFor(stage, variant) {
    return variant === 'm' ? layersM(stage, DIGIT_FS) : layers(stage);
}
function uniformsFor(speedKmh, rpm, stage, digSpeed, digRpm, variant, assist) {
    return variant === 'm' ? uniformsM(speedKmh, rpm, stage, digSpeed, digRpm, assist)
                           : uniforms(speedKmh, rpm, stage, digSpeed, digRpm, assist);
}
module.exports = { FX_STAGE: FX_STAGE, BAND_FS: BAND_FS, DIGIT_FS: DIGIT_FS,
                   layers: layers, uniforms: uniforms, digitSegments: digitSegments,
                   BAND_FS_M: BAND_FS_M, layersM: layersM, uniformsM: uniformsM,
                   digitSegmentsM: digitSegmentsM, GLYPHS_M: GLYPHS_M,
                   SPEED_SCALE_M: SPEED_SCALE_M, RPM_SCALE_M: RPM_SCALE_M,
                   SCALE_Y_M: SCALE_Y_M, layersFor: layersFor, uniformsFor: uniformsFor };

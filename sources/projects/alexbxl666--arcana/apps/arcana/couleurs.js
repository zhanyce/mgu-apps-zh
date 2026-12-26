// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * couleurs.js - donnees et calculs de couleur ARCANA (sans dessin).
 * PALETTES et WHEEL sont repris a l'identique de la
 * version 0.4.5. Le rendu de la bande est dans bande.js, la logique
 * d'ecran dans main.js et screens.js.
 */
/* Palettes echantillonnees sur captures reelles du rendu vise :
 * 8 stops du bas (0) vers le haut (1), epaisseur/halo/intensite
 * par defaut 27/20/0.75 (Mono 0.65). Chiffres d'origine lisibles :
 * zones attenuees plus bas (KEEP_CLEAR). */
var PALETTES = [
    { id: 'mfade', name: 'M fade', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#f2a541'], [0.15, '#ee8f3a'], [0.3, '#e97a35'], [0.45, '#e36432'],
              [0.6, '#dd4c31'], [0.75, '#d63830'], [0.9, '#cf272e'], [1, '#c81f2c']] },
    { id: 'm', name: 'M stripes', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#6b9ae0'], [0.15, '#5a95e0'], [0.3, '#5a8fdb'], [0.45, '#536fcd'],
              [0.6, '#3031bf'], [0.75, '#5f2676'], [0.9, '#bc2c24'], [1, '#c12c23']] },
    { id: 'ice', name: 'Ice', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#bddbe6'], [0.15, '#a6c7d2'], [0.3, '#b9dbe5'], [0.45, '#91bfe4'],
              [0.6, '#58a1e2'], [0.75, '#3c76d8'], [0.9, '#1c39d6'], [1, '#1c39cf']] },
    { id: 'sunset', name: 'Sunset', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#dc9554'], [0.15, '#e39756'], [0.3, '#d78e48'], [0.45, '#c66751'],
              [0.6, '#d14467'], [0.75, '#a8348d'], [0.9, '#7626c3'], [1, '#7526cb']] },
    { id: 'aurora', name: 'Aurora', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#84d892'], [0.15, '#6fd487'], [0.3, '#76dc90'], [0.45, '#6abba0'],
              [0.6, '#5bb0bf'], [0.75, '#527dce'], [0.9, '#7f42e4'], [1, '#843ee0']] },
    { id: 'toxic', name: 'Toxic', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#d2e768'], [0.15, '#cde95f'], [0.3, '#caea61'], [0.45, '#b3ee72'],
              [0.6, '#76db54'], [0.75, '#62c05a'], [0.9, '#4ba06f'], [1, '#4aa06f']] },
    { id: 'mono', name: 'Mono', thickness: 27, halo: 20, intensity: 0.65,
      stops: [[0, '#ffe0b8'], [0.15, '#ffe0b8'], [0.3, '#ffe2bc'], [0.45, '#ffe4c1'],
              [0.6, '#ffe6c6'], [0.75, '#ffe9cc'], [0.9, '#ffecd2'], [1, '#ffedd5']] },
    { id: 'nuit', name: 'Nuit', thickness: 27, halo: 20, intensity: 0.75,
      stops: [[0, '#2b62e8'], [0.15, '#3355dd'], [0.3, '#3f47d4'], [0.45, '#5138d8'],
              [0.6, '#6a2fd9'], [0.75, '#8a2fd4'], [0.9, '#b52fc6'], [1, '#e23aa8']] }
];
PALETTES.forEach(function (pal) {
    pal.colors = [pal.stops[0][1], pal.stops[4][1], pal.stops[7][1]];
});
/* Roulette de couleurs (ecran central) : 24 pastilles nommees. */
var WHEEL = [
    ['Rouge', '#e5322d'], ['Corail', '#ff5a3c'], ['Orange', '#ff8a24'], ['Ambre', '#ffb020'],
    ['Jaune', '#ffe03a'], ['Citron', '#d2f04a'], ['Anis', '#a6e83c'], ['Vert', '#4fd655'],
    ['Émeraude', '#27c47a'], ['Menthe', '#5ee6b0'], ['Turquoise', '#2fd9cf'], ['Cyan', '#4fe4ff'],
    ['Ciel', '#48bdff'], ['Azur', '#3290f5'], ['Bleu', '#2b62e8'], ['Nuit', '#2334c4'],
    ['Indigo', '#5138d8'], ['Violet', '#7b2fe0'], ['Pourpre', '#a636d6'], ['Magenta', '#d93ad0'],
    ['Fuchsia', '#f23ea6'], ['Rose', '#ff5c8a'], ['Framboise', '#d92a56'], ['Blanc chaud', '#ffe0b8']
];
var MODES = [
    { id: 'solid', name: 'One colour' },
    { id: 'fade', name: 'Hue' },
    { id: 'preset', name: 'Presets' }
];
var DEFAULTS = {
    mode: 'preset', palette: 'sunset', from: 2, to: 17,
    thickness: 27, halo: 20, intensity: 0.75,
    offsetX: 0, offsetY: 0, scale: 1, protect: 0.9
};
/* Un cadran = deux arcs, du 0 (bas) vers le maximum (haut), repere panel
 * 1920x720, et les zones des chiffres [cx, cy, rx, ry] ou la bande s'attenue.
 *  m330   : compteur 330 / 8 (style M), mesure en voiture.
 *  std260 : compteur F40 de serie 260 / 7, forme relevee sur un visuel de face,
 *           puis controlee sur deux photos redressees d'une vraie F40 (ecart de
 *           2 a 3 px). Chiffres releves sur ces photos. A essayer en voiture. */
var CADRANS = {
    m330: { nom: '330 / 8 (style M)', arcs: [
        { center: [420, 345], points: [
            [380.2, 647.8], [321.9, 648.9], [292.3, 643.3], [262.7, 627.5], [224, 592.4], [183.6, 541.7],
            [144.3, 482.8], [111.1, 426.8], [93.3, 379.7], [89.1, 343.2], [94.9, 308.4], [110.9, 274.1],
            [144.8, 232.8], [194.5, 183.6], [245.6, 139.3], [294, 109], [351.4, 86.9], [417.6, 71.2],
            [487.2, 60.2], [558, 52.4], [629.2, 46.4], [672, 42.9], [695, 41.2], [711.2, 40.6]] },
        { center: [1500, 345], points: [
            [1538, 643.2], [1611.7, 644.4], [1642.2, 638], [1673.5, 620.7], [1712.7, 584.2], [1751.5, 533],
            [1787.4, 472.2], [1820.2, 408.3], [1839, 359.1], [1842.1, 328.9], [1835.9, 298.1], [1817.1, 261.4],
            [1781.9, 220.3], [1731.5, 179], [1672.5, 136.4], [1615.9, 100.5], [1565.8, 79.7], [1501.6, 66.5],
            [1429.9, 56.9], [1357.5, 50], [1284.7, 44.8], [1210.3, 40.3]] }
    ], chiffres: [
        [446, 583, 20, 20], [343, 583, 28, 20], [276, 514, 28, 20], [220, 429, 28, 20], [187, 343, 36, 20],
        [232, 263, 36, 20], [302, 202, 36, 20], [360, 153, 36, 20], [439, 127, 36, 20], [528, 110, 36, 20],
        [615, 103, 36, 20], [701, 98, 36, 20], [1211, 98, 20, 20], [1340, 105, 20, 20], [1463, 122, 20, 20],
        [1579, 166, 20, 20], [1675, 239, 20, 20], [1729, 335, 20, 20], [1686, 449, 20, 20], [1612, 559, 20, 20],
        [1493, 580, 20, 20]
    ] },
    std260: { nom: '260 / 7 (serie)', arcs: [
        { center: [420, 345], points: [
            [377, 646], [336.3, 648.4], [303.7, 645.3], [266.1, 631], [228, 603.9], [191.6, 562.7],
            [156, 506.3], [122.4, 446.5], [100, 392.4], [93.4, 351.2], [97.7, 311.9], [110.8, 277.7],
            [139.6, 239.4], [188.3, 191], [238.1, 147.2], [289.1, 114.3], [346, 90.2], [409.6, 73.4],
            [477.4, 62.9], [547.6, 56.3], [618.3, 50.9], [704.5, 42.2]] },
        { center: [1500, 345], points: [
            [1551, 643], [1595.6, 644.4], [1628.4, 641], [1665.9, 626.2], [1703.8, 598.6], [1739.9, 556.9],
            [1775.1, 499.9], [1808.2, 439.5], [1830.1, 384.9], [1836.2, 343.5], [1831.5, 304.2], [1818, 270],
            [1788.7, 231.8], [1739.3, 183.8], [1688.9, 140.4], [1637.3, 107.9], [1580, 84.3], [1516, 68.1],
            [1447.8, 58.3], [1377.3, 52.4], [1306.3, 47.7], [1213, 39.4]] }
    ], chiffres: [
        [385, 592, 18, 24], [283, 562, 28, 24], [204, 460, 28, 24], [155, 343, 30, 24], [248, 228, 40, 24],
        [369, 141, 36, 24], [522, 106, 38, 24], [696, 93, 38, 24], [1214, 89, 20, 24], [1396, 99, 20, 24],
        [1568, 134, 20, 24], [1700, 216, 24, 24], [1794, 335, 20, 24], [1740, 453, 20, 24], [1662, 560, 20, 24],
        [1537, 586, 20, 24]
    ] }
};
var ARCS = CADRANS.m330.arcs, KEEP_CLEAR = CADRANS.m330.chiffres;
var W = 1920, H = 720;
function clamp(v, a, b) {
    v = Number(v);
    if (!isFinite(v)) return a;
    return Math.max(a, Math.min(b, v));
}
function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
}
function paletteById(id) {
    for (var i = 0; i < PALETTES.length; i++) if (PALETTES[i].id === id) return PALETTES[i];
    for (var j = 0; j < PALETTES.length; j++) if (PALETTES[j].id === 'sunset') return PALETTES[j];
    return PALETTES[0];
}
function modeById(id) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i].id === id) return MODES[i];
    return MODES[2];
}
function wheelIndex(v, fallback) {
    v = Math.round(Number(v));
    if (!isFinite(v)) return fallback;
    return ((v % WHEEL.length) + WHEEL.length) % WHEEL.length;
}
/* Deux couleurs tirees d'une image RGBA (pochette) : la plus presente parmi
 * les couleurs vives, et une seconde bien differente. Image grise ou noire :
 * null, la couleur choisie par l'utilisateur reste. [bas, haut] du compteur. */
function couleursImage(rgba) {
    var CASES = 24, t = [], i, k, vif = 0, n = rgba.length / 4;
    for (i = 0; i < CASES; i++) t.push({ p: 0, r: 0, v: 0, b: 0 });
    for (i = 0; i < rgba.length; i += 4) {
        var R = rgba[i], V = rgba[i + 1], B = rgba[i + 2], max = Math.max(R, V, B), d = max - Math.min(R, V, B);
        if (max < 40 || d < 24) continue;
        var h = max === R ? ((V - B) / d + 6) % 6 : max === V ? (B - R) / d + 2 : (R - V) / d + 4;
        var poids = d / max * (max / 255), q = t[Math.floor(h * 4) % CASES];
        q.p += poids; q.r += R * poids; q.v += V * poids; q.b += B * poids; vif += poids;
    }
    if (vif < n * 0.02) return null;
    // Voisines regroupees, pour ne pas couper une teinte entre deux cases.
    var somme = function (j) { return t[j].p + 0.5 * (t[(j + 1) % CASES].p + t[(j + CASES - 1) % CASES].p); };
    var a = 0, b = -1;
    for (i = 1; i < CASES; i++) if (somme(i) > somme(a)) a = i;
    for (i = 0; i < CASES; i++) {
        var e = Math.abs(i - a); e = Math.min(e, CASES - e);
        if (e >= 3 && t[i].p > 0 && somme(i) >= 0.12 * somme(a) && (b < 0 || somme(i) > somme(b))) b = i;
    }
    // Rendue lumineuse et coloree : une teinte sombre ne se verrait pas.
    var vive = function (j, lum) {
        var q = t[j], x = [q.r / q.p, q.v / q.p, q.b / q.p], M = Math.max.apply(null, x);
        x = x.map(function (v) { return v / M; });
        var m = Math.min.apply(null, x);
        if (m > 0.5) x = x.map(function (v) { return 1 - (1 - v) * 0.5 / (1 - m); });
        return '#' + x.map(function (v) { return ('0' + Math.round(255 * lum * v).toString(16)).slice(-2); }).join('');
    };
    if (t[a].p <= 0) return null;
    var un = vive(a, 0.94), deux = b < 0 ? vive(a, 0.62) : vive(b, 0.94);
    var L = function (x) { return 0.3 * parseInt(x.slice(1, 3), 16) + 0.59 * parseInt(x.slice(3, 5), 16) + 0.11 * parseInt(x.slice(5, 7), 16); };
    return L(un) >= L(deux) ? [un, deux] : [deux, un];           // la plus claire en bas, comme les presets
}
function normalize(s) {
    s = s || {};
    var pal = paletteById(s.palette);
    var duo = s.mode === 'duo' && Array.isArray(s.duo) && s.duo.length === 2 &&
        s.duo.every(function (h) { return /^#[0-9a-f]{6}$/.test(h); }) ? s.duo.slice() : null;
    return {
        mode: duo ? 'duo' : modeById(s.mode).id,
        duo: duo,
        palette: pal.id,
        cadran: s.cadran === 'std260' ? 'std260' : 'm330',
        from: wheelIndex(s.from === undefined ? DEFAULTS.from : s.from, DEFAULTS.from),
        to: wheelIndex(s.to === undefined ? DEFAULTS.to : s.to, DEFAULTS.to),
        thickness: clamp(s.thickness === undefined ? pal.thickness : s.thickness, 8, 44),
        halo: clamp(s.halo === undefined ? pal.halo : s.halo, 0, 56),
        intensity: clamp(s.intensity === undefined ? pal.intensity : s.intensity, 0.15, 1),
        offsetX: clamp(s.offsetX || 0, -80, 80),
        offsetY: clamp(s.offsetY || 0, -60, 60),
        scale: clamp(s.scale === undefined ? 1 : s.scale, 0.9, 1.12),
        protect: 0.9,
        style: s.style === 'flash' ? 'flash' : 'doux',
        couvre: s.couvre !== false                 // 260 : anneau orange d'origine recouvert
    };
}
/* Stops effectifs selon le mode : preset echantillonne, couleur
 * unie (roulette De), ou degrade De -> Vers le long de l'arceau. */
/* Style flash : la meme teinte, saturee et lumineuse. Gris et blanc chaud (Mono)
 * inchanges : satures, ils deviendraient orange. */
function vive(hex) {
    var c = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16) / 255; });
    var M = Math.max.apply(null, c), m = Math.min.apply(null, c), s = M ? (M - m) / M : 0;
    if (s < 0.12 || (s < 0.36 && c[0] === M && c[1] >= c[2])) return hex;
    var S = 1 - Math.pow(1 - s, 2.2), V = Math.max(M, 0.96);
    return '#' + c.map(function (v) { return ('0' + Math.round(255 * V * (1 - S * (M - v) / (M - m))).toString(16)).slice(-2); }).join('');
}
function stopsFor(cal) {
    var st = stopsBruts(cal);
    return cal && cal.style === 'flash' ? st.map(function (q) { return [q[0], vive(q[1])]; }) : st;
}
function stopsBruts(cal) {
    cal = normalize(cal);
    if (cal.mode === 'duo') return [[0, cal.duo[0]], [1, cal.duo[1]]];
    if (cal.mode === 'preset') return paletteById(cal.palette).stops;
    if (cal.mode === 'solid') {
        return [[0, WHEEL[cal.from][1]], [1, WHEEL[cal.from][1]]];
    }
    return [[0, WHEEL[cal.from][1]], [1, WHEEL[cal.to][1]]];
}
function themeName(cal) {
    cal = normalize(cal);
    if (cal.mode === 'duo') return 'Pochette';
    if (cal.mode === 'preset') return paletteById(cal.palette).name;
    if (cal.mode === 'solid') return WHEEL[cal.from][0];
    return WHEEL[cal.from][0] + ' > ' + WHEEL[cal.to][0];
}
/* Couleurs seules : change quand un fondu est utile. */
function cleCouleurs(cal) { return JSON.stringify(stopsFor(cal)); }
/* Melange de deux tables de couleurs, k de 0 a 1. */
function melangeLUT(a, b, k) {
    return a.map(function (c, i) { return [0, 1, 2].map(function (j) { return c[j] + (b[i][j] - c[j]) * k; }); });
}
function keyOf(cal) {
    cal = normalize(cal);
    return [cal.mode, cal.palette, cal.from, cal.to, cal.thickness, cal.halo,
            cal.intensity, cal.offsetX, cal.offsetY, cal.scale, cal.cadran, cal.duo, cal.style, cal.couvre].join('|');
}
/* ---------- OKLab (borne, aucun NaN) ---------- */
function toLin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function toSrgb(c) {
    c = clamp(c, 0, 1);
    return 255 * clamp(c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055, 0, 1);
}
function hexToOklab(hex) {
    var rgb = [1, 3, 5].map(function (i) {
        return toLin(parseInt(hex.slice(i, i + 2), 16) / 255);
    });
    var r = rgb[0], g = rgb[1], b = rgb[2];
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToRgb(lab) {
    function safe(v, lo, hi) { return isFinite(v) ? clamp(v, lo, hi) : 0; }
    var L = safe(lab[0], 0, 1), a = safe(lab[1], -0.4, 0.4), b = safe(lab[2], -0.4, 0.4);
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    var s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
        .map(function (v) { return toSrgb(safe(v, 0, 1)); });
}
/* stops : [[position 0..1, '#rrggbb'], ...] tries. */
function makeLUT(stops) {
    var lab = stops.map(function (st) { return [st[0], hexToOklab(st[1])]; });
    var out = [];
    for (var i = 0; i < 256; i++) {
        var x = i / 255, k = 0;
        while (k < lab.length - 2 && x > lab[k + 1][0]) k++;
        var p0 = lab[k][0], p1 = lab[k + 1][0];
        var f = clamp((x - p0) / ((p1 - p0) || 1), 0, 1);
        out.push(oklabToRgb(lab[k][1].map(function (v, j) {
            return v + (lab[k + 1][1][j] - v) * f;
        })));
    }
    return out;
}
function lutHex(lut, p) {
    var c = lut[Math.round(clamp(p, 0, 1) * 255)];
    return '#' + c.map(function (v) {
        var s = Math.round(v).toString(16);
        return s.length < 2 ? '0' + s : s;
    }).join('');
}
/* ---------- geometrie ---------- */
function catmullRom(pts, steps) {
    steps = steps || 8;
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
        var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1],
            p3 = pts[i + 2] || p2;
        for (var s = 0; s < steps; s++) {
            var t = s / steps, pt = [];
            for (var j = 0; j < 2; j++) {
                pt.push(0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t +
                    (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t +
                    (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t));
            }
            out.push(pt);
        }
    }
    out.push(pts[pts.length - 1].slice());
    return out;
}
module.exports = {
    PALETTES: PALETTES, WHEEL: WHEEL, MODES: MODES, DEFAULTS: DEFAULTS,
    CADRANS: CADRANS, ARCS: ARCS, KEEP_CLEAR: KEEP_CLEAR, W: W, H: H,
    paletteById: paletteById, modeById: modeById, wheelIndex: wheelIndex,
    normalize: normalize, stopsFor: stopsFor, themeName: themeName, keyOf: keyOf, cleCouleurs: cleCouleurs, couleursImage: couleursImage, melangeLUT: melangeLUT, vive: vive,
    catmullRom: catmullRom, makeLUT: makeLUT, lutHex: lutHex
};

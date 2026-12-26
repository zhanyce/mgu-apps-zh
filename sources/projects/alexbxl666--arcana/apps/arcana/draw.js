// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * draw.js - dessin ecran central en liste d'operations, sans dependance.
 * La meme liste est rejouee sur le Canvas du kit dans la voiture
 * (replayKit) et convertie en SVG pour les apercus hors voiture
 * (toSvg) : l'apercu et le rendu reel partagent le meme code.
 * Aucun dessin compteur ici : au compteur, seule la bande couleurs
 * transparente (bande.js + overlay.js) est posee sur l'origine.
 */
var couleurs = require('./couleurs');
var ZONE = { x: 0, y: 0, w: 1920, h: 720 };

function ops() {
    var list = [];
    return {
        list: list,
        rect: function (x, y, w, h, c) { list.push({ k: 'rect', x: x, y: y, w: w, h: h, c: c }); },
        rrect: function (x, y, w, h, r, c) { list.push({ k: 'rrect', x: x, y: y, w: w, h: h, r: r, c: c }); },
        srrect: function (x, y, w, h, r, lw, c) { list.push({ k: 'srrect', x: x, y: y, w: w, h: h, r: r, lw: lw, c: c }); },
        circle: function (x, y, r, c) { list.push({ k: 'circle', x: x, y: y, r: r, c: c }); },
        arc: function (x, y, r0, r1, a0, a1, c) { list.push({ k: 'arc', x: x, y: y, r0: r0, r1: r1, a0: a0, a1: a1, c: c }); },
        line: function (x1, y1, x2, y2, lw, c) { list.push({ k: 'line', x1: x1, y1: y1, x2: x2, y2: y2, lw: lw, c: c }); },
        // Fond deja calcule, exactement a la taille du calque : copie directe.
        fond: function (r, rgba) { list.push({ k: 'fond', x: r.x, y: r.y, w: r.w, h: r.h, rgba: rgba }); },
        // Ligne en degrade de palette ; total = longueur qui vaut la palette entiere.
        degrade: function (x, y, w, h, total, lut) { list.push({ k: 'degrade', x: x, y: y, w: w, h: h, total: total, lut: lut }); },
        // Bande arrondie en degrade horizontal, couleurs regulierement espacees (16 au plus).
        rampe: function (x, y, w, h, r, c) { list.push({ k: 'rampe', x: x, y: y, w: w, h: h, r: r, stops: c }); },
        // Image RGBA carree n x n (pochette), aux coins a peine arrondis.
        image: function (x, y, n, rgba) { list.push({ k: 'image', x: x, y: y, n: n, rgba: rgba }); },
        poly: function (pts, c) { list.push({ k: 'poly', pts: pts, c: c }); },
        spoly: function (pts, lw, c, closed) { list.push({ k: 'spoly', pts: pts, lw: lw, c: c, closed: !!closed }); },
        text: function (s, x, y, size, c, o) {
            o = o || {};
            list.push({ k: 'text', s: String(s), x: x, y: y, size: size, c: c,
                        align: o.align || 'left', font: o.font || 'label', spacing: o.spacing || 0 });
        }
    };
}
/* ---------------- texte ---------------- */
/* Largeurs exactes avec les polices du kit ; estimation hors de la voiture. */
var polices = null;
try { polices = require('./kit/fonts'); } catch (e) { /* tests hors voiture */ }
function largeur(s, taille, police) {                    // police : nom, ou true pour le gras
    s = String(s);
    if (typeof police !== 'string') police = police ? 'bold' : 'label';
    var gras = police === 'bold', f = polices && polices.get(police, taille, s);
    return f ? polices.measure(f, s) * taille / f.size : s.length * taille * (gras ? 0.5 : 0.46);
}
/* Coupe a la fin avec "…" seulement si le texte ne tient vraiment pas. */
function tronquer(s, taille, max, gras) {
    s = String(s);
    if (largeur(s, taille, gras) <= max) return s;
    var a = 0, b = s.length - 1;                         // plus long debut qui tient avec "…"
    while (a < b) { var m = (a + b + 1) >> 1; if (largeur(s.slice(0, m).trim() + '…', taille, gras) <= max) a = m; else b = m - 1; }
    return s.slice(0, a).trim() + '…';
}
/* Lettres presentes dans les polices (tools/ajoute_accents.py). Le reste est
 * ramene a sa lettre de base, ou retire : jamais de "?" a l'ecran. */
var AFFICHABLE = /[\u0020-\u007e\u00a1-\u00ac\u00ae-\u017f\u0386-\u038a\u038c\u038e-\u03a1\u03a3-\u03ce\u0400-\u045f\u0490\u0491\u2013\u2014\u2018\u2019\u201c-\u201e\u2022\u2026\u20ac\u2122]/;
function lisible(s) {
    var out = '';
    s = String(s === null || s === undefined ? '' : s).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
        if (AFFICHABLE.test(s[i])) { out += s[i]; continue; }
        if (/[\u3000-\u9fff\uff00-\uffef]/.test(s[i])) {
            var font = polices && polices.get('label', 24, s[i]);
            if (font && font.glyphs[s.charCodeAt(i)]) out += s[i];
            continue;
        }
        if (/\s/.test(s[i])) { out += ' '; continue; }
        var base = s[i].normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
        for (var j = 0; j < base.length; j++) if (AFFICHABLE.test(base[j])) out += base[j];
    }
    return out.replace(/\s+/g, ' ').trim();
}
function alpha(hex, a) {
    var s = String(hex).replace('#', '');
    if (s.length === 3) s = s.split('').map(function (x) { return x + x; }).join('');
    var v = Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16);
    return '#' + s.slice(0, 6) + (v.length < 2 ? '0' + v : v);
}
/* ---------------- rejeu kit + SVG ---------------- */
function replayKit(cv, list, dx, dy) {
    dx = dx || 0; dy = dy || 0;
    list.forEach(function (op) {
        if (op.k === 'rect') cv.fillRect(op.x + dx, op.y + dy, op.w, op.h, op.c);
        else if (op.k === 'rrect') cv.roundRect(op.x + dx, op.y + dy, op.w, op.h, op.r, op.c);
        else if (op.k === 'srrect') cv.strokeRoundRect(op.x + dx, op.y + dy, op.w, op.h, op.r, op.lw, op.c);
        else if (op.k === 'circle') cv.circle(op.x + dx, op.y + dy, op.r, op.c);
        else if (op.k === 'arc') cv.arc(op.x + dx, op.y + dy, op.r0, op.r1, op.a0, op.a1, op.c);
        else if (op.k === 'line') cv.line(op.x1 + dx, op.y1 + dy, op.x2 + dx, op.y2 + dy, op.lw, op.c);
        else if (op.k === 'fond') {
            if (cv.d && cv.d.length === op.rgba.length && op.x + dx === 0 && op.y + dy === 0) cv.d.set(op.rgba);
        }
        else if (op.k === 'degrade') {
            for (var gx = 0; gx < op.w; gx += 4) cv.fillRect(op.x + dx + gx, op.y + dy, Math.min(4, op.w - gx), op.h, couleurs.lutHex(op.lut, Math.min(1, gx / op.total)));
        }
        else if (op.k === 'rampe') {
            if (cv.rampRect) cv.rampRect(op.x + dx, op.y + dy, op.w, op.h, op.r, op.stops);
            else for (var ri = 0; ri < op.stops.length; ri++) cv.fillRect(op.x + dx + op.w * ri / op.stops.length, op.y + dy, op.w / op.stops.length, op.h, op.stops[ri]);
        }
        else if (op.k === 'image') {
            if (cv.drawImage) cv.drawImage(op.rgba, op.n, op.n, op.x + dx, op.y + dy, op.n, op.n);
            // drawImage est opaque : les coins sont effaces directement dans les pixels.
            for (var iy = 0; cv.d && iy < 3; iy++) for (var ix = 0; ix < 3; ix++) {
                var m = Math.max(0, Math.min(1, 3.5 - Math.hypot(2.5 - ix, 2.5 - iy)));
                if (m >= 1) continue;
                [[ix, iy], [op.n - 1 - ix, iy], [ix, op.n - 1 - iy], [op.n - 1 - ix, op.n - 1 - iy]].forEach(function (q) {
                    var i = ((op.y + dy + q[1]) * (cv.w || cv.width) + op.x + dx + q[0]) * 4 + 3;
                    cv.d[i] = Math.round(cv.d[i] * m);
                });
            }
        }
        else if (op.k === 'poly') {
            var pts = op.pts.map(function (pt) { return [pt[0] + dx, pt[1] + dy]; });
            if (cv.convex) cv.convex(pts, op.c);
            else if (cv.quad && pts.length === 4) cv.quad(pts, op.c);
            else if (cv.quad) {
                /* Recorder ecran central du kit : pas de convex(), seulement
                 * quad() 4 points. Eventail de triangles degeneres, sinon
                 * crash a chaque frame de galerie (ecran noir 0.2.6). */
                for (var pi = 1; pi + 1 < pts.length; pi++) {
                    cv.quad([pts[0], pts[pi], pts[pi + 1], pts[pi + 1]], op.c);
                }
            }
        }
        else if (op.k === 'spoly') {
            var n = op.closed ? op.pts.length : op.pts.length - 1;
            for (var i2 = 0; i2 < n; i2++) {
                var a2 = op.pts[i2], b2 = op.pts[(i2 + 1) % op.pts.length];
                cv.line(a2[0] + dx, a2[1] + dy, b2[0] + dx, b2[1] + dy, op.lw, op.c);
            }
        }
        else if (op.k === 'text') {
            cv.text(op.s, op.x + dx, op.y + dy, op.size, op.c,
                    { align: op.align, font: op.font, spacing: op.spacing || 0, literal: true });
        }
    });
}
function svgColour(c) {
    var s = String(c);
    if (/^#[0-9a-fA-F]{8}$/.test(s)) {
        return { fill: s.slice(0, 7), opacity: (parseInt(s.slice(7), 16) / 255).toFixed(3) };
    }
    return { fill: s, opacity: '1' };
}
function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function toSvg(list, w, h, bg) {
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
               '" viewBox="0 0 ' + w + ' ' + h + '">'];
    if (bg) out.push('<rect width="' + w + '" height="' + h + '" fill="' + bg + '"/>');
    list.forEach(function (op) {
        var col = svgColour(op.c || '#ffffff');
        var fo = ' fill="' + col.fill + '" fill-opacity="' + col.opacity + '"';
        if (op.k === 'rampe') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '" rx="' + op.r + '" fill="' + op.stops[op.stops.length >> 1] + '"/>');
        else if (op.k === 'rect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '"' + fo + '/>');
        else if (op.k === 'rrect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '" rx="' + op.r + '"' + fo + '/>');
        else if (op.k === 'srrect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '" rx="' + op.r + '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '"/>');
        else if (op.k === 'circle') out.push('<circle cx="' + op.x + '" cy="' + op.y + '" r="' + op.r + '"' + fo + '/>');
        else if (op.k === 'arc') {
            /* anneau partiel : chemin en secteur, angles kit = degres depuis 12h, sens horaire */
            var a0 = (op.a0 - 90) * Math.PI / 180, a1 = (op.a1 - 90) * Math.PI / 180;
            var large = (op.a1 - op.a0) > 180 ? 1 : 0;
            function pt(r, a) { return (op.x + r * Math.cos(a)).toFixed(1) + ' ' + (op.y + r * Math.sin(a)).toFixed(1); }
            if (op.a1 - op.a0 >= 360) {
                out.push('<circle cx="' + op.x + '" cy="' + op.y + '" r="' + ((op.r0 + op.r1) / 2) +
                         '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity +
                         '" stroke-width="' + (op.r1 - op.r0) + '"/>');
            } else {
                out.push('<path d="M ' + pt(op.r1, a0) + ' A ' + op.r1 + ' ' + op.r1 + ' 0 ' + large + ' 1 ' + pt(op.r1, a1) +
                         ' L ' + pt(op.r0, a1) + ' A ' + op.r0 + ' ' + op.r0 + ' 0 ' + large + ' 0 ' + pt(op.r0, a0) + ' Z"' + fo + '/>');
            }
        }
        else if (op.k === 'line') out.push('<line x1="' + op.x1 + '" y1="' + op.y1 + '" x2="' + op.x2 + '" y2="' + op.y2 + '" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '" stroke-linecap="round"/>');
        else if (op.k === 'spoly') out.push('<polyline points="' + op.pts.concat(op.closed ? [op.pts[0]] : []).map(function (pt) { return pt[0].toFixed(1) + ',' + pt[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '"/>');
        else if (op.k === 'poly') out.push('<polygon points="' + op.pts.map(function (pt) { return pt[0].toFixed(1) + ',' + pt[1].toFixed(1); }).join(' ') + '"' + fo + '/>');
        else if (op.k === 'text') {
            var anchor = op.align === 'center' ? 'middle' : op.align === 'right' ? 'end' : 'start';
            out.push('<text x="' + op.x + '" y="' + op.y + '" font-size="' + op.size +
                     '" font-family="sans-serif" font-weight="' + (op.font === 'bold' ? '700' : '400') +
                     '" text-anchor="' + anchor + '"' +
                     (op.spacing ? ' letter-spacing="' + op.spacing + '"' : '') + fo + '>' + esc(op.s) + '</text>');
        }
    });
    out.push('</svg>');
    return out.join('\n');
}

module.exports = {
    ZONE: ZONE, ops: ops, alpha: alpha,
    replayKit: replayKit, toSvg: toSvg,
    largeur: largeur, tronquer: tronquer, lisible: lisible
};

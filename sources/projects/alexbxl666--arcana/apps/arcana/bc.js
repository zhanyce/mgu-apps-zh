// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * bc.js - menu BC droit ARCANA, logique pure et testable.
 * 0.5.0 : plus aucun "N" affiche en dur (ce n'etait pas le rapport reel),
 * textes ajustes a la largeur de la page.
 *
 * Pourquoi ces pages : des qu'un calque couvre le compteur, la voiture retire
 * son propre widget de droite (documentation cluster-render, "Preloading").
 * ARCANA dessine donc ce menu tant que la bande est affichee.
 *
 * Bouton BC (bit 0x40 de body.Light/IndicatorSteeringColumn, lecture seule) :
 *  - court (< 600 ms) : page suivante, la page reste affichee ;
 *  - long : rien (peut remettre a zero une valeur du compteur d'origine) ;
 *  - tres long (>= 2 s) : palette suivante, gare seulement ;
 *  - tenu plus de 10 s : ignore.
 * La derniere page est vide. Aucune donnee inventee : signal absent = '--'.
 */
var couleurs = require('./couleurs');
var draw = require('./draw');
var fond = require('./fond');
var traduire = require('./langue').traduire;

var SHORT_MS = 600;
var VERY_LONG_MS = 2000;
var STUCK_MS = 10000;
var PAGE_MS = 4000;          /* page Palette seulement, puis retour a la page choisie */
var MOVING_KMH = 3;
/* Rafraichissement en ms ; les autres pages : une fois par seconde. */
var CADENCE = { gforce: 200, moteur: 500 };
var PAGES = ['musique', 'moteur', 'temperatures', 'pneus', 'gforce', 'mode', 'vide'];
var PAGE_TITLES = {
    musique: 'Musique', gforce: 'G-force',
    moteur: 'Huile / boost', pneus: 'Pneus',
    temperatures: 'Températures', mode: 'Mode conduite',
    palette: 'Palette', vide: 'Aucune'
};
/* Zone menu : interieur gris du compte-tours, position mesuree en voiture
 * (0.5.2). Entre la carte et les chiffres 4/3/2, au-dessus de 0/1 et de la
 * strip basse. Aucun fond dessine. */
var PAGE_RECT = { x: 1392, y: 215, w: 284, h: 300 };

/* Calque droit : toute la plage du compte-tours, pour le fond de la page
 * Musique. Les autres pages n'en utilisent que PAGE_RECT. */
var CALQUE = { x: 1160, y: 96, w: 564, h: 490 };
/* Contour de cette plage, releve sur photos redressees du compteur. */
var PLAGE = [[1166, 108], [1262, 113], [1380, 120], [1470, 132], [1540, 152], [1600, 190], [1662, 250], [1706, 312],
    [1712, 372], [1694, 432], [1660, 498], [1628, 548], [1600, 570], [1566, 577], [1336, 577], [1364, 512], [1392, 438],
    [1407, 392], [1408, 342], [1392, 298], [1352, 236], [1310, 172], [1282, 144], [1250, 132], [1166, 116]];
var MUSIQUE = { cx: 1524, image: 196, titre: 372, artiste: 407, temps: 463, barre: 476, x0: 1404, x1: 1626 };

/* Les memes mesures pour chaque compteur. 330 : ci-dessus. 260 : relevees sur
 * deux photos redressees d'une F40 de serie. La partie grise y commence plus a
 * droite : la page prend exactement la place du widget musique d'origine, a
 * cheval sur le bord de la carte, d'ou une ombre douce sous les textes. */
var ZONES = {
    m330: { rect: PAGE_RECT, calque: CALQUE, plage: PLAGE, musique: MUSIQUE, bord: 12,
        /* Bas droit : le halo rouge du regime d'origine reste visible. */
        attenue: function (x, y) { return 1 - 0.6 * doux((x + y - 2085) / 90); },
        ombre: function (x, y) { return 1 - doux((Math.hypot((x - (MUSIQUE.cx - 24)) / 185, (y - 350) / 215) - 0.45) / 0.75); } },
    std260: { rect: { x: 1276, y: 215, w: 284, h: 300 }, calque: { x: 1220, y: 90, w: 552, h: 480 }, bord: 17,
        plage: [[1250, 94], [1380, 104], [1455, 113], [1528, 126], [1582, 143], [1627, 171], [1676, 208], [1711, 247], [1741, 278],
            [1761, 307], [1768, 336], [1764, 364], [1746, 404], [1721, 449], [1686, 507], [1651, 553], [1617, 582], [1585, 593],
            [1425, 593], [1442, 535], [1480, 455], [1495, 400], [1505, 345], [1495, 305], [1460, 250], [1420, 190], [1383, 137], [1362, 124], [1250, 105]],
        musique: { cx: 1418, image: 193, titre: 398, artiste: 438, temps: 490, barre: 499, x0: 1280, x1: 1538 },
        /* Tout s'efface avant l'aiguille au repos, '1/min' et le 0 d'origine. */
        attenue: function (x, y) { return (565 - y) / 130; },
        ombre: function (x, y) { return 1 - doux((Math.hypot((x - 1418) / 175, (y - 350) / 230) - 0.62) / 0.5); } }
};
function zone(cadran) { return cadran === 'std260' ? ZONES.std260 : ZONES.m330; }
function tronquer23(s, large) { return draw.tronquer(s, 23, large); }
function doux(t) { t = clamp01(t); return t * t * (3 - 2 * t); }

/* Ombre douce sous la page du 260 (une seule fois en memoire). */
var ombrePage = null;
function fondOmbre() {
    if (ombrePage) return ombrePage;
    var z = ZONES.std260, r = z.calque, px = Buffer.alloc(r.w * r.h * 4);
    for (var y = 0; y < r.h; y++) for (var x = 0; x < r.w; x++) {
        var X = x + r.x + 0.5, Y = y + r.y + 0.5;
        px[(y * r.w + x) * 4 + 3] = Math.round(225 * z.ombre(X, Y) * doux((562 - Y) / 50));
    }
    ombrePage = px;
    return px;
}

/* Fond facon constructeur : la pochette elle-meme, tres floue et assombrie
 * sous l'image et les textes. Calcule une seule fois par image. */
var masque = null, fondCache = { id: 0, rgba: null, cadran: '' };
function fondPochette(img, cadran) {
    if (fondCache.id === img.id && fondCache.cadran === cadran && fondCache.rgba) return fondCache.rgba;
    var z = zone(cadran);
    if (!masque || masque.cadran !== cadran) {
        masque = fond.creerMasque({ rect: z.calque, plage: z.plage, exterieur: [0, z.bord],
            chiffres: couleurs.CADRANS[cadran].chiffres.filter(function (c) { return c[0] > 1150; }),
            attenue: z.attenue, ombre: z.ombre });
        masque.cadran = cadran;
    }
    var px = fond.fondFlou(img, z.calque, masque, false);
    if (cadran === 'std260') {                            // la pochette floue posee sur l'ombre
        var om = fondOmbre();
        for (var i = 3; i < px.length; i += 4) {
            var a = px[i] / 255, b = om[i] / 255 * (1 - a), t = a + b;
            if (!t) continue;
            px[i - 3] = Math.round(px[i - 3] * a / t); px[i - 2] = Math.round(px[i - 2] * a / t); px[i - 1] = Math.round(px[i - 1] * a / t);
            px[i] = Math.round(t * 255);
        }
    }
    fondCache = { id: img.id, cadran: cadran, rgba: px };
    return fondCache.rgba;
}

function createDetector() {
    var downAt = null;
    return {
        /* feed(held, now) -> 'short' | 'long' | 'veryLong' |
         * 'stuck' | null. Polling 100 ms par main.js avec l'etat
         * tenu du modele ; action au relachement, donc un tres
         * long ne declenche pas aussi le long. */
        feed: function (held, now) {
            if (held) {
                if (downAt === null) downAt = now;
                return null;
            }
            if (downAt === null) return null;
            var heldMs = now - downAt;
            downAt = null;
            if (heldMs < 0 || heldMs > STUCK_MS) return 'stuck';
            if (heldMs < SHORT_MS) return 'short';
            if (heldMs < VERY_LONG_MS) return 'long';
            return 'veryLong';
        },
        heldMs: function (now) {
            return downAt === null ? null : Math.max(0, now - downAt);
        },
        reset: function () { downAt = null; }
    };
}

function parked(speedKmh) {
    return speedKmh !== null && speedKmh !== undefined &&
        isFinite(speedKmh) && speedKmh <= MOVING_KMH;
}

/* Decision pure : 'none', 'page-next', 'palette-next' ou 'blocked'. */
function decide(event, ctx) {
    ctx = ctx || {};
    if (!ctx.show) return 'none';
    if (event === 'short') return ctx.menuEnabled ? 'page-next' : 'none';
    if (event === 'veryLong') {
        if (!ctx.cycleEnabled) return 'none';
        return parked(ctx.speedKmh) ? 'palette-next' : 'blocked';
    }
    return 'none';
}

function nextPage(current) {
    var i = PAGES.indexOf(current);
    return PAGES[(i + 1) % PAGES.length];
}

var lisible = draw.lisible;
function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function numOrNull(v) {
    return (v === null || v === undefined || !isFinite(v)) ? null : Number(v);
}
function clamp01(v) { return Math.max(0, Math.min(1, v)); }

/* Reduit la taille jusqu'a "mini", puis coupe si le texte ne tient toujours pas. */
function ajuste(s, taille, largeur, mini, gras) {
    var t = taille;
    while (t > (mini || 18) && draw.largeur(s, t, gras) > largeur) t--;
    return { s: draw.tronquer(s, t, largeur, gras), t: t };
}

/* Deux lignes au plus, coupees entre les mots. */
function couper(s, taille, largeur) {
    if (!s) return [];
    if (draw.largeur(s, taille) <= largeur) return [s];
    var mots = s.split(' '), un = mots[0], i = 1;
    while (i < mots.length && draw.largeur(un + ' ' + mots[i], taille) <= largeur) un += ' ' + mots[i++];
    if (i >= mots.length) return [draw.tronquer(s, taille, largeur)];
    return [draw.tronquer(un, taille, largeur), draw.tronquer(mots.slice(i).join(' '), taille, largeur)];
}
/* Secondes -> 3:07, ou 1:03:07 au-dela d'une heure (podcast, livre audio). */
function minutes(s) {
    s = Math.max(0, Math.floor(s));
    var deux = function (n) { return ('0' + n).slice(-2); }, h = Math.floor(s / 3600);
    return h ? h + ':' + deux(Math.floor(s / 60) % 60) + ':' + deux(s % 60) : Math.floor(s / 60) + ':' + deux(s % 60);
}

/**
 * pageData(page, model, extra) -> donnees structurees de la page.
 * model : modele core (media{title,artist,progress}, rpm, oilC,
 * coolantC, outsideC, tpms{p,tgt,temp}, mode). extra :
 * { paletteName, modePaletteOn }. Valeur absente/perimee = null,
 * jamais remplacee par une valeur devinee.
 */
function pageData(page, model, extra) {
    model = model || {};
    extra = extra || {};
    var d = { id: page, title: PAGE_TITLES[page] || page, langue: extra.langue || 'zh-CN' };
    if (page === 'musique') {
        var m = model.media || null;
        d.mediaTitle = m && m.title ? clip(lisible(m.title), 80) || 'Titre en cours' : null;
        d.mediaArtist = m && m.artist ? clip(lisible(m.artist), 90) || null : null;
        d.radio = !!(m && m.radio);
        d.freq = d.radio && m.freq ? lisible(m.freq) : '';
        /* Radio qui envoie station, titre et artiste a part : une ligne chacun. */
        d.chanson = d.radio && m.chanson ? clip(lisible(m.chanson), 80) : null;
        /* Progression seulement si position/duree reelles recues
         * (core.decodeMedia) : sinon null, barre sans remplissage
         * ni pourcentage invente. */
        var tps = extra.temps || null;
        d.progress = tps ? clamp01(tps.part) : null;
        d.ecoule = tps ? minutes(tps.ecoule) : null;
        d.total = tps ? minutes(tps.total) : null;
        d.pochette = extra.pochette ? extra.pochette.id : 0;
    } else if (page === 'gforce') {
        var g = model.gforce || null;
        d.gLong = g ? numOrNull(g.long) : null;
        d.gLat = g ? numOrNull(g.lat) : null;
        d.gTotal = g ? numOrNull(g.total) : null;
    } else if (page === 'moteur') {
        d.oilC = numOrNull(model.oilC);
        d.oilFrac = d.oilC === null ? null : clamp01(d.oilC / 150);
        d.boost = numOrNull(model.boost);
        d.boostFrac = d.boost === null ? null : clamp01(d.boost / 2);
    } else if (page === 'pneus') {
        var t = model.tpms || null;
        d.tpms = (t && t.p && (t.p.fl !== null || t.p.fr !== null ||
                               t.p.rl !== null || t.p.rr !== null)) ? t : null;
    } else if (page === 'temperatures') {
        d.rows = [
            { label: 'HUILE', valueC: numOrNull(model.oilC),
              frac: model.oilC == null ? null : clamp01(model.oilC / 150) },
            { label: 'EAU', valueC: numOrNull(model.coolantC),
              frac: model.coolantC == null ? null : clamp01(model.coolantC / 130) },
            { label: 'EXTÉRIEUR', valueC: numOrNull(model.outsideC),
              frac: model.outsideC == null ? null
                  : clamp01((model.outsideC + 20) / 60) }
        ];
    } else if (page === 'palette') {
        d.paletteName = clip(extra.paletteName || '--', 26);
    } else { /* mode */
        d.mode = model.mode || null;
        d.paletteName = clip(extra.paletteName || '--', 26);
        d.modePaletteOn = !!extra.modePaletteOn;
    }
    return d;
}

/* Signature de la page affichee (overlay : redessin seulement si
 * elle change, rafraichie au plus 1 fois/s par main.js). */
function pageSig(d) {
    if (!d) return '';
    return JSON.stringify(d);
}

/* ---------- dessin carte droite (operations draw.js) ---------- */
function accentLut(colourSettings) {
    return couleurs.makeLUT(couleurs.stopsFor(colourSettings || {}));
}
function accentAt(lut, p) { return couleurs.lutHex(lut, p); }

/* Couleurs natives d'origine : blanc et gris, rien d'autre
 * pour les textes, labels, valeurs et silhouettes. */
var NATIF = { blanc: '#ffffff', label: '#aeb9c8', gris: '#8f9db2' };

/* Barre native : piste grise fine. accent=true seulement pour la
 * progression musique et les temperatures (remplissage degrade
 * palette) ; sinon remplissage blanc/gris d'origine. frac null =
 * piste seule, rien d'invente. */
function bar(o, lut, x, y, w, frac, accent, knob) {
    o.rrect(x, y, w, 5, 2, draw.alpha('#ffffff', 0.18));
    if (frac === null || frac === undefined) return;
    var f = clamp01(frac), fw = Math.max(5, w * f);
    if (!accent) {
        o.rrect(x, y, fw, 5, 2, draw.alpha('#ffffff', 0.85));
    } else {
        var seg = 24, i;
        for (i = 0; i < seg; i++) {
            var sx = x + fw * i / seg, sw = fw / seg + 1;
            o.rect(sx, y, sw, 5, accentAt(lut, (i + 0.5) / seg * f));
        }
    }
    if (knob) o.circle(x + fw, y + 2.5, 5, NATIF.blanc);
}
function fmtC(v) {
    return v === null || v === undefined ? '-- °C' : Math.round(v) + ' °C';
}
function fmtBar(v) {
    return v === null || v === undefined ? '--' : Number(v).toFixed(1);
}

/**
 * pageOps(data, colourSettings) -> liste d'operations panel
 * 1920x720, zone PAGE_RECT, design natif d'origine : aucun
 * fond, aucune carte, aucune bordure, textes blanc/gris. Seuls
 * accents palette : progression musique, barres temperatures,
 * points pneus, icone musique teintee (+ apercu page Palette).
 * Rejouee sur le Canvas du kit par overlay.js, convertie en SVG
 * pour l'apercu : meme code des deux cotes.
 */
function pageOps(d, colourSettings, pochette) {
    if (!d) return [];
    var cadran = colourSettings && colourSettings.cadran === 'std260' ? 'std260' : 'm330', G = zone(cadran);
    var o = draw.ops(), texte = o.text, r = G.rect, lut = accentLut(colourSettings);
    if (cadran === 'std260' && !(d.id === 'musique' && pochette && pochette.id === d.pochette && pochette.n === 144)) o.fond(G.calque, fondOmbre());
    // Titre et artiste ne sont jamais traduits (page musique).
    if (d.langue !== 'fr') o.text = function (s, x, y, t, c, opt) { texte(d.id === 'musique' && s !== 'Aucun titre' && s !== 'Titre en cours' ? s : traduire(s, d.langue), x, y, t, c, opt); };
    var cx = r.x + r.w / 2;
    /* Titre natif : petit label gris centre. La musique n'en a pas. */
    if (d.id !== 'musique') o.text(String(d.title || ''), cx, r.y + 34, 21, NATIF.label, { align: 'center' });
    if (d.id === 'musique') {
        /* Disposition du widget d'origine : pochette nette sur son propre flou,
         * titre, artiste, temps ecoule au bout d'une barre a coupe en biais.
         * Jamais une fausse pochette : sans image, une note sur fond sombre. */
        var u = G.musique, c = 144, px0 = u.cx - c / 2, py0 = u.image, large = 230;
        var vraie = !!(pochette && pochette.id === d.pochette && pochette.n === c);
        cx = u.cx;
        if (vraie) {
            o.fond(G.calque, fondPochette(pochette, cadran));
            o.image(px0, py0, c, pochette.rgba);
        } else if (d.radio && /[0-9A-Za-zÀ-ÿ]/.test(d.mediaTitle || '')) {
            /* Radio sans logo recu : l'initiale de la station sur les couleurs en cours.
             * Ce n'est pas le logo de la station, et cela n'y ressemble pas. */
            for (var g = 0; g < 24; g++) o.rect(px0, py0 + g * 6, c, 6, draw.alpha(accentAt(lut, 1 - g / 23), 0.85));
            o.srrect(px0, py0, c, c, 3, 1, draw.alpha('#ffffff', 0.2));
            var init = /^\d{2,3}/.exec(d.mediaTitle) || /[0-9A-Za-zÀ-ÿ]/.exec(d.mediaTitle), corps = init[0].length > 1 ? 50 : 78;
            o.circle(cx, py0 + 72, 52, '#0c0e12');
            o.text(init[0].toUpperCase(), cx, py0 + 72 + Math.round(corps * 0.35), corps, NATIF.blanc, { align: 'center', font: 'bold' });
        } else {
            o.rrect(px0, py0, c, c, 3, '#20242c');
            o.srrect(px0, py0, c, c, 3, 1, draw.alpha('#ffffff', 0.16));
            var ix = cx - 35, iy = py0 + 42;
            o.circle(ix + 13, iy + 52, 10, NATIF.label);
            o.circle(ix + 49, iy + 46, 10, NATIF.label);
            o.line(ix + 21, iy + 52, ix + 21, iy + 10, 4, NATIF.label);
            o.line(ix + 57, iy + 46, ix + 57, iy + 4, 4, NATIF.label);
            o.line(ix + 21, iy + 10, ix + 57, iy + 4, 6, NATIF.label);
        }
        var haut = d.mediaTitle || d.mediaArtist;
        var titre = ajuste(haut || 'Aucun titre', 32, large, 24, true);
        o.text(titre.s, cx, u.titre, titre.t, haut ? NATIF.blanc : NATIF.gris, { align: 'center', font: 'bold' });
        if (d.radio) {
            /* Station, puis ce qu'elle annonce (titre en cours) sur deux lignes au plus. */
            (d.chanson ? [tronquer23(d.chanson, large), tronquer23(d.mediaArtist || '', large)] : couper(d.mediaArtist || '', 23, large)).forEach(function (l, i) {
                o.text(l, cx, u.artiste + i * 29, 23, '#e6eaf0', { align: 'center' });
            });
            o.text('RADIO' + (d.freq && d.freq !== d.mediaTitle ? '  ' + d.freq : ''), cx, u.barre + 14, 19, NATIF.label, { align: 'center' });
        } else if (d.mediaTitle && d.mediaArtist) {
            var artiste = ajuste(d.mediaArtist, 26, large, 21);
            o.text(artiste.s, cx, u.artiste, artiste.t, '#e6eaf0', { align: 'center' });
        }
        /* Barre seulement si la voiture donne position ET duree. */
        if (d.progress !== null) {
            var L = u.x1 - u.x0, fin = Math.max(8, Math.round(L * d.progress)), hb = 15, y;
            o.rect(u.x0, u.barre + hb - 6, L, 6, draw.alpha('#ffffff', 0.32));
            for (y = 0; y < hb; y++) {                     /* coupe en biais, une ligne a la fois */
                var bout = fin - Math.round(y * 0.6);
                if (bout > 0) o.degrade(u.x0, u.barre + y, bout, 1, L, lut);
            }
            o.text(d.ecoule, u.x1, u.temps, 23, NATIF.blanc, { align: 'right' });
        }
    } else if (d.id === 'gforce') {
        if (d.gLong === null && d.gLat === null) {
            o.text('Aucune mesure reçue', cx, r.y + 130, 24, NATIF.blanc,
                   { align: 'center', font: 'bold' });
            o.text('signal accélération en attente', cx, r.y + 164, 19,
                   NATIF.gris, { align: 'center' });
        } else {
            /* cible native grise, point blanc : aucun accent */
            var gy = r.y + 148;
            [84, 56, 28].forEach(function (rr) {
                o.arc(cx, gy, rr - 2, rr, 0, 360, draw.alpha('#ffffff', 0.22));
            });
            o.line(cx - 84, gy, cx + 84, gy, 2, draw.alpha('#ffffff', 0.22));
            o.line(cx, gy - 84, cx, gy + 84, 2, draw.alpha('#ffffff', 0.22));
            var px = cx + Math.max(-1, Math.min(1, d.gLat || 0)) * 84;
            var py = gy - Math.max(-1, Math.min(1, d.gLong || 0)) * 84;
            o.circle(px, py, 15, draw.alpha(accentAt(lut, 0.75), 0.4));
            o.circle(px, py, 8, NATIF.blanc);
            o.text((d.gTotal === null ? '--' : d.gTotal.toFixed(2)) + ' g',
                   cx, r.y + 262, 27, NATIF.blanc,
                   { align: 'center', font: 'bold' });
        }
    } else if (d.id === 'moteur') {
        o.text('HUILE', r.x + 30, r.y + 100, 22, NATIF.label, { font: 'bold' });
        o.text(fmtC(d.oilC), r.x + r.w - 30, r.y + 100, 32, NATIF.blanc,
               { align: 'right', font: 'bold' });
        bar(o, lut, r.x + 30, r.y + 118, r.w - 60, d.oilFrac, true, false);
        o.text('BOOST', r.x + 30, r.y + 188, 22, NATIF.label, { font: 'bold' });
        o.text(d.boost === null ? '-- bar' : d.boost.toFixed(2) + ' bar',
               r.x + r.w - 30, r.y + 188, 32, NATIF.blanc,
               { align: 'right', font: 'bold' });
        bar(o, lut, r.x + 30, r.y + 206, r.w - 60, d.boostFrac, true, false);
        if (d.boost === null) {
            o.text('boost en attente du signal', cx, r.y + 250, 17,
                   NATIF.gris, { align: 'center' });
        }
    } else if (d.id === 'pneus') {
        if (!d.tpms) {
            o.text('Aucune pression reçue', cx, r.y + 130, 24, NATIF.blanc,
                   { align: 'center', font: 'bold' });
            o.text('signal TPMS en attente', cx, r.y + 164, 20,
                   NATIF.gris, { align: 'center' });
            o.text('le voyant BMW veille toujours', cx, r.y + 194, 18,
                   NATIF.gris, { align: 'center' });
        } else {
            var t = d.tpms;
            /* silhouette voiture native grise + 4 coins : pressions
             * blanches, temperatures grises, seuls les points aux
             * roues sont colores palette (gris si pression absente) */
            o.srrect(cx - 34, r.y + 66, 68, 168, 26, 2,
                     draw.alpha('#ffffff', 0.45));
            o.line(cx - 34, r.y + 124, cx + 34, r.y + 124, 2,
                   draw.alpha('#ffffff', 0.3));
            o.line(cx - 34, r.y + 192, cx + 34, r.y + 192, 2,
                   draw.alpha('#ffffff', 0.3));
            [['fl', cx - 66, r.y + 100, 'right', 0.85],
             ['fr', cx + 66, r.y + 100, 'left', 0.6],
             ['rl', cx - 66, r.y + 218, 'right', 0.35],
             ['rr', cx + 66, r.y + 218, 'left', 0.12]].forEach(function (c) {
                var p = t.p ? t.p[c[0]] : null;
                var temp = t.temp ? t.temp[c[0]] : null;
                o.text(fmtBar(p), c[1], c[2], 33, NATIF.blanc,
                       { align: c[3], font: 'bold' });
                o.text(temp === null || temp === undefined ? '-- °C'
                       : Math.round(temp) + ' °C',
                       c[1], c[2] + 27, 19, NATIF.label, { align: c[3] });
                var dotX = c[3] === 'right' ? cx - 49 : cx + 49;
                o.circle(dotX, c[2] - 12, 7,
                         p === null || p === undefined
                             ? draw.alpha('#ffffff', 0.3)
                             : NATIF.blanc);      // blanc : une couleur ferait croire a une alerte
            });
            o.text('bar', cx, r.y + 260, 18, NATIF.gris, { align: 'center' });
        }
    } else if (d.id === 'temperatures') {
        /* labels/valeurs natifs, barres accent palette */
        (d.rows || []).forEach(function (row, i) {
            var y = r.y + 92 + i * 70;
            o.text(row.label, r.x + 30, y, 22, NATIF.label, { font: 'bold' });
            o.text(fmtC(row.valueC), r.x + r.w - 30, y, 29, NATIF.blanc,
                   { align: 'right', font: 'bold' });
            bar(o, lut, r.x + 30, y + 15, r.w - 60, row.frac, true, false);
        });
    } else if (d.id === 'palette') {
        var nom = ajuste(d.paletteName, 38, r.w - 40, 22, true);
        o.text(nom.s, cx, r.y + 146, nom.t, NATIF.blanc,
               { align: 'center', font: 'bold' });
        /* apercu de la palette elle-meme : degrade conserve */
        bar(o, lut, r.x + 36, r.y + 184, r.w - 72, 1, true, false);
        o.text('suivante : bouton BC 2 s, garé', cx, r.y + 234, 18,
               NATIF.gris, { align: 'center' });
    } else { /* mode */
        o.text(d.mode || '--', cx, r.y + 136, 50, NATIF.blanc,
               { align: 'center', font: 'bold' });
        if (!d.mode) {
            o.text('mode en attente du signal', cx, r.y + 172, 19,
                   NATIF.gris, { align: 'center' });
        }
        var ligne = ajuste(d.langue !== 'fr' ? traduire('Palette ' + d.paletteName, d.langue) : 'Palette ' + d.paletteName, 25, r.w - 40, 19, true);
        o.text(ligne.s, cx, r.y + 212, ligne.t, NATIF.label,
               { align: 'center', font: 'bold' });
    }
    return o.list;
}

module.exports = {
    SHORT_MS: SHORT_MS, VERY_LONG_MS: VERY_LONG_MS, STUCK_MS: STUCK_MS,
    PAGE_MS: PAGE_MS, CADENCE: CADENCE, MOVING_KMH: MOVING_KMH,
    PAGES: PAGES, PAGE_TITLES: PAGE_TITLES, PAGE_RECT: PAGE_RECT, CALQUE: CALQUE, PLAGE: PLAGE, ZONES: ZONES,
    createDetector: createDetector, parked: parked, decide: decide,
    nextPage: nextPage, pageData: pageData, pageSig: pageSig,
    pageOps: pageOps, lisible: lisible, NATIF: NATIF
};

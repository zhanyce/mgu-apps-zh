'use strict';
/**
 * id8.js - ID8 Road, portage fidele de la maquette v10 validee par Alex
 * le 2026-12-22, corrige en v12 (0.2.3) : chevrons a deux angles
 * seulement par cote (entree haute en angle droit, diagonale droite
 * unique jusqu'a la pointe, aucun pli intermediaire - la v11 avait
 * recopie le pli en trop des deux cotes). En v13 (0.2.4) : barres
 * lumineuses exterieures bleue/rouge pleines entre chiffres d'echelle
 * et bande (polygones exacts v13, ~13,7 px perpendiculaires + halo
 * 17/22/30), bande sombre decalee vers l'interieur, graduations
 * raccourcies v13. Logo M compresse horizontalement a 70x32
 * (x 66,5..136,5, y 595..627, mesure sur la photo d'origine ;
 * la v13 l'avait laisse a 85x32, compression appliquee cote code).
 * En v14 (0.2.5) : petit tour interieur bleu lumineux sur tout le
 * tour, y compris a droite (avant : degrade bleu -> rouge, l'original
 * est bleu partout), segment jaune entre 6 et 7 le long de la barre
 * rouge exterieure (polygone exact v14) et petit segment rouge entre
 * 7 et 8 vu sur la photo d'origine (meme geometrie decalee d'un
 * intervalle, non ajoute par Perplexity). Logo M code inchange 70x32
 * (la v14 l'a laisse a 85x32).
 *
 * Les chiffres ne sont PAS dessines avec la police du kit : ce sont les
 * polygones vectoriels de la v10 (table GLYPHS ci-dessous, reprise de la
 * source), traces en quads convexes a bouts carres. Idem geometrie des
 * bandes, contour interieur, jauges essence/huile, logo M et barre basse :
 * coordonnees, tailles et couleurs reprises de la source 1920x720.
 * Les degrades SVG sont approches par bandes/quads colores interpoles
 * (le Canvas du kit ne connait que des couleurs pleines) et les traits
 * SVG a jointures en onglet par des quads de segment qui se recouvrent.
 *
 * Securite inchangee : sans vitesse ET regime frais, id8Ops retourne null
 * et le layer entier est cache (le compteur BMW d'origine reapparait).
 * Aucune valeur inventee : carburant, autonomie, temperature et rue ne
 * sont dessines que si le modele les fournit ; sans niveau carburant/
 * huile, la jauge reste une structure sombre non remplie. Le centre
 * reste transparent : la carte Waze y est hebergee (host).
 * Structure prete pour l'ID8 M : meme geometrie, variante a ajouter.
 */
var draw = require('./draw');

var SPEED_SCALE = [0, 30, 60, 90, 130, 160, 190, 260, 320];
var SPEED_Y = [605.5, 538, 475, 412, 346, 280, 221.5, 160, 98.5];
var RPM_SCALE = [0, 1, 2, 3, 4, 5, 6, 7, 8];
var RPM_Y = [605.5, 538, 475, 412, 346, 280, 221.5, 160, 98.5]; /* = SPEED_Y */
/* 0.3.8 reference Alex : carte LARGE derriere les digitaux, cotes
 * lisses/fumes en degrade, pas de fenetre rectangle dure.
 * 0.5.7 (Alex) : Waze descend jusqu'a la ligne bleue basse
 * y616 a gauche et a droite aussi, sans s'arreter au plateau de
 * la montee centrale y592 et sans bouger la hauteur du compteur.
 * Host 1344x530 a (288,86), layout assorti 1:1. 0.5.9 bonhomme
 * Waze a droite (Alex) : safe area etroite 8x380 centree x668
 * (astuce Maps on cluster MAP_ALONE, force la fleche au milieu
 * ecran x960) + nouveau nom road_center pour ne pas reutiliser
 * l'ancien layout de session ; le centre sous la montee est
 * rouvert sur le natif par les cutouts overlay.js. Panneaux
 * lateraux semi-transparents en degrade vers le centre par-dessus
 * la carte, digitaux lisibles sur voile fume local. */
var MAP_RECT = { x: 288, y: 86, w: 1344, h: 530 };
var MAP_LAYOUT = 'f40_widgets/road_center';

/* Ancres des etiquettes d'echelle v10 : vitesse alignee a droite,
 * regime aligne a gauche, centre vertical sur le trait de graduation. */
var SPEED_LABEL_X = [276, 241.5, 204, 168, 132, 103.5, 130.5, 166.5, 205.5];
var RPM_LABEL_X = [1644, 1679, 1716, 1752, 1788, 1816.5, 1789.5, 1753.5, 1714.5];
/* graduations v13 : raccourcies, sur la bande sombre decalee */
var SPEED_TICKS = [[317.4, 325.7], [280.1, 288.3], [245.2, 253.4], [210.3, 218.6],
                   [173.8, 182], [137.2, 145.5], [170.3, 178.5], [205, 213.2], [239.7, 247.9]];
var RPM_TICKS = [[1602.6, 1594.3], [1639.9, 1631.7], [1674.8, 1666.6], [1709.7, 1701.4],
                 [1746.2, 1738], [1782.8, 1774.5], [1749.7, 1741.5], [1715, 1706.8], [1680.3, 1672.1]];

/* v12 : deux angles seulement par cote, diagonales droites non pliees,
 * miroir exact gauche/droite (x' = 1920 - x) */
var OUT_L = [[238.5, 70], [120, 280], [306, 616]];
var IN_L = [[294, 70], [178.5, 280], [378, 616]];
var OUT_R = [[1681.5, 70], [1800, 280], [1614, 616]];
var IN_R = [[1626, 70], [1741.5, 280], [1542, 616]];

/* v13 : bande sombre decalee vers l'interieur (bord externe lt/rt),
 * barres lumineuses exterieures pleines entre chiffres et bande,
 * halos centres sur la barre. Miroir exact gauche/droite. */
var OUT_LT = [[264, 70], [145.5, 280], [331.5, 616]];
var OUT_RT = [[1656, 70], [1774.5, 280], [1588.5, 616]];
var BAR_L = [[238.5, 70], [120, 280], [306, 616], [321.8, 616], [135.8, 280], [254.2, 70]];
var BAR_R = [[1681.5, 70], [1800, 280], [1614, 616], [1598.2, 616], [1784.2, 280], [1665.8, 70]];
var HALO_L = [[246.4, 70], [127.9, 280], [313.9, 616]];
var HALO_R = [[1673.6, 70], [1792.1, 280], [1606.1, 616]];

/* Segments regime v14 / photo d'origine : jaune entre 6 et 7
 * (polygone exact v14, ~4,6 px perpendiculaires, dans l'espace sombre
 * entre bande et barre rouge), rouge entre 7 et 8 (meme polygone
 * decale d'un intervalle d'echelle : dy -61,5, dx -34,7 le long de la
 * diagonale). Toujours dessines, meme regime au-dela. */
var RPM_SEG_YELLOW = [[1717.5, 169.8], [1745, 218.5], [1739.8, 218.5], [1712.3, 169.8]];
var RPM_SEG_RED = [[1682.8, 108.3], [1710.3, 157], [1705.1, 157], [1677.6, 108.3]];

/* ID8 M 0.7.0 (maquette Perplexity validee par Alex, fragment fx_m.js
 * audite) : memes cadre/contour/jauges/logo/musique/panneaux que le
 * Road (moteur commun), bandes et digitaux M. Echelle gauche aux
 * valeurs de la maquette validee (90 ; la photo de reference est
 * illisible/garbled a cet endroit, suite logique 60-90-120), positions
 * SCALE_Y_M mesurees par Perplexity. READY de la photo remplace par
 * le mode de conduite reel, aucun etat invente, aucun D : MANUELLE.
 * Doit rester synchrone avec fx.js SPEED_SCALE_M/SCALE_Y_M (test). */
var SPEED_SCALE_M = [0, 30, 60, 90, 120, 150, 210, 270, 330];
var RPM_SCALE_M = [0, 1, 2, 3, 4, 5, 6, 7, 8];
var SCALE_Y_M = [605, 535, 474, 414, 353, 292, 232, 171, 110];
/* 0.7.3 photo du haut (Alex : "je veux celle du haut", pas la
 * maquette) : bandes plus fines et plus rentrees que la maquette,
 * apex a hauteur 150/120, liseré cyan interieur. Etiquettes photo
 * garbled (370, 50/80, double 6, 7/9) : valeurs logiques gardees. */
var OUT_M_L = [[285, 70], [175, 285], [345, 616]];
var IN_M_L = [[350, 70], [240, 300], [410, 616]];
var OUT_M_R = [[1635, 70], [1745, 285], [1575, 616]];
var IN_M_R = [[1570, 70], [1680, 300], [1510, 616]];

/* Petit tour interieur v10 : 3 polygones (ombre, bande sombre, trait clair). */
/* 0.4.7 bas d'avant 0.4.6 : cotes droits, seule petite montee
 * centrale en deux barres courtes comme le natif (x760->830,
 * plateau 830-1090 releve de 24 px, x1090->1160), pas de pente
 * des les cotes, infos dessous pas reexposees. */
var CONTOUR_A = [[295.8, 73], [182, 279.9], [379.7, 613], [760, 613], [830, 589], [1090, 589], [1160, 613], [1540.3, 613],
                 [1738, 279.9], [1624.2, 73]];
var CONTOUR_B = [[304.1, 87], [198.1, 279.7], [387.7, 599], [760, 599], [830, 575], [1090, 575], [1160, 599], [1532.3, 599],
                 [1721.9, 279.7], [1615.9, 87]];
var CONTOUR_C = [[298.7, 78], [187.7, 279.8], [382.6, 608], [760, 608], [830, 584], [1090, 584], [1160, 608], [1537.4, 608],
                 [1732.3, 279.8], [1621.3, 78]];

/* Chiffres vectoriels v10 (police v6 d'Alex) : polylignes normalisees. */
var GLYPHS = {
    '0': [[[0.07, 0], [0.93, 0], [1, 0.091], [1, 0.909], [0.93, 1], [0.07, 1], [0, 0.909], [0, 0.091], [0.07, 0]]],
    '1': [[[0.05, 0.25], [0.55, 0], [0.55, 1]]],
    '2': [[[0, 0], [1, 0], [1, 0.5], [0, 0.5], [0, 1], [1, 1]]],
    '3': [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.3, 0.5], [1, 0.5]]],
    '4': [[[0, 0], [0, 0.56], [1, 0.56]], [[0.74, 0], [0.74, 1]]],
    '5': [[[1, 0], [0, 0], [0, 0.5], [1, 0.5], [1, 1], [0, 1]]],
    '6': [[[1, 0], [0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]]],
    '7': [[[0, 0], [1, 0], [0.34, 1]]],
    '8': [[[0.07, 0], [0.93, 0], [1, 0.091], [1, 0.909], [0.93, 1], [0.07, 1], [0, 0.909], [0, 0.091], [0.07, 0]],
          [[0, 0.5], [1, 0.5]]],
    '9': [[[0, 1], [1, 1], [1, 0], [0, 0], [0, 0.5], [1, 0.5]]],
    '/': [[[0, 1], [1, 0]]],
    'N': [[[0, 1], [0, 0], [1, 1], [1, 0]]],
    '+': [[[0, 0.5], [1, 0.5]], [[0.5, 0.15], [0.5, 0.85]]],
    '-': [[[0, 0.5], [1, 0.5]]]
};

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function rgb(hex) {
    var s = hex.replace('#', '');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function mixHex(a, b, t) {
    var A = rgb(a), B = rgb(b), out = '#';
    for (var i = 0; i < 3; i++) {
        var v = Math.round(A[i] + (B[i] - A[i]) * clamp(t, 0, 1)).toString(16);
        out += v.length < 2 ? '0' + v : v;
    }
    return out;
}
/* Segment epais a bouts carres, en quad convexe (equivalent du trait SVG
 * linecap square ; le line() du kit a des bouts ronds). */
function strokeSeg(o, a, b, lw, c, extend) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len, hw = lw / 2;
    var px = -uy * hw, py = ux * hw;
    var ext = extend === undefined ? hw : extend;
    var ax = a[0] - ux * ext, ay = a[1] - uy * ext;
    var bx = b[0] + ux * ext, by = b[1] + uy * ext;
    o.poly([[ax + px, ay + py], [bx + px, by + py], [bx - px, by - py], [ax - px, ay - py]], c);
}
/* Polyligne epaisse ; colorAt(x, y) optionnel pour les degrades horizontaux
 * (segmente en troncons <= 90 px, couleur interpolee au milieu). */
function strokePath(o, pts, lw, c, closed, colorAt) {
    var n = closed ? pts.length : pts.length - 1;
    for (var i = 0; i < n; i++) {
        var a = pts[i], b = pts[(i + 1) % pts.length];
        var dx = b[0] - a[0], dy = b[1] - a[1];
        var len = Math.sqrt(dx * dx + dy * dy);
        var inGrad = Math.max(a[0], b[0]) > 1100 && Math.min(a[0], b[0]) < 1500;
        var steps = Math.max(1, Math.ceil(len / (colorAt && inGrad ? 30 : 60)));
        for (var j = 0; j < steps; j++) {
            var p0 = [a[0] + dx * j / steps, a[1] + dy * j / steps];
            var p1 = [a[0] + dx * (j + 1) / steps, a[1] + dy * (j + 1) / steps];
            /* pas d'extension aux sommets : carre de jointure a la place,
             * sinon les quads prolonges font des pointes aux angles */
            strokeSeg(o, p0, p1, lw,
                      colorAt ? colorAt((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2) : c, 0);
        }
    }
    var joints = closed ? pts : pts.slice(1, -1);
    joints.forEach(function (pt) {
        var hw = lw / 2;
        o.poly([[pt[0] - hw, pt[1] - hw], [pt[0] + hw, pt[1] - hw],
                [pt[0] + hw, pt[1] + hw], [pt[0] - hw, pt[1] + hw]],
               colorAt ? colorAt(pt[0], pt[1]) : c);
    });
}
/**
 * Chiffres v10 : glyphText(o, '87', x, yTop, h, couleur, opts)
 * opts : align 'right'|'left'|'center', ratio (largeur/hauteur de cellule),
 * sw (epaisseur/hauteur), gap (espace/hauteur). Meme formule que la source :
 * points a cx + s/2 + px*(a-s), y + s/2 + py*(h-s).
 */
function glyphText(o, str, x, y, h, c, opts) {
    opts = opts || {};
    var ratio = opts.ratio || 0.9, sw = (opts.sw || 0.21) * h, gap = (opts.gap || 0.12) * h;
    var w = h * ratio;
    function adv(ch) {
        if (ch === '/') return w * 0.55;
        if (ch === '1') return w * 0.62;
        if (ch === ',') return h * 0.2;
        if (ch === ':') return h * 0.204;
        return w;
    }
    var total = 0, i, ch;
    for (i = 0; i < str.length; i++) total += adv(str[i]) + (i ? gap : 0);
    var cx = opts.align === 'right' ? x - total : opts.align === 'center' ? x - total / 2 : x;
    var startOp = o.list.length;
    for (i = 0; i < str.length; i++) {
        ch = str[i];
        var a = adv(ch);
        if (ch === ',') {
            o.poly([[cx + sw * 0.2, y + h - sw * 1.1], [cx + sw * 1.2, y + h - sw * 1.1],
                    [cx + sw * 0.6, y + h + sw * 0.35], [cx - sw * 0.4, y + h + sw * 0.35]], c);
        } else if (ch === ':') {
            var s = h * 5.4 / 27;
            o.rect(cx + h * 1.475 / 27, y + h * 5.1 / 27, s * 4.9 / 5.4, s * 4.9 / 5.4, c);
            o.rect(cx + h * 1.475 / 27, y + h * 17 / 27, s * 4.9 / 5.4, s * 4.9 / 5.4, c);
        } else if (GLYPHS[ch]) {
            GLYPHS[ch].forEach(function (pl) {
                var pts = pl.map(function (p) {
                    return [cx + sw / 2 + p[0] * (a - sw), y + sw / 2 + p[1] * (h - sw)];
                });
                var closed = pl[0][0] === pl[pl.length - 1][0] && pl[0][1] === pl[pl.length - 1][1];
                strokePath(o, closed ? pts.slice(0, -1) : pts, sw, c, closed);
            });
        }
        cx += a + gap;
    }
    /* second passe identique : l'anti-aliasing convexe du kit laisse des
     * coutures aux recouvrements de quads, la repetition les sature */
    if (h >= 24) o.list.slice(startOp).forEach(function (op) { o.list.push(op); });
    return total;
}

function chainX(chain, y) {
    for (var i = 1; i < chain.length; i++) {
        if (y <= chain[i][1]) {
            var a = chain[i - 1], b = chain[i];
            return a[0] + (b[0] - a[0]) * (y - a[1]) / Math.max(1, b[1] - a[1]);
        }
    }
    return chain[chain.length - 1][0];
}
/* Bande laterale remplie en quads entre bord externe et interne, coupee a
 * la valeur, degrade vertical interpole par tranche (couleurs v10). */
function bandFill(o, outer, inner, cut, gradAbove, gradBelow, outerBelow) {
    var y0 = 70, y1 = 616, step = 16;
    for (var y = y0; y < y1; y += step) {
        var yb = Math.min(y1, y + step);
        var cuts = [y, yb];
        if (cut > y && cut < yb) cuts = [y, cut, yb];
        for (var i = 0; i + 1 < cuts.length; i++) {
            var ya = cuts[i], yc = cuts[i + 1], ym = (ya + yc) / 2;
            var g = ym >= cut ? gradBelow : gradAbove;
            var out = ym >= cut && outerBelow ? outerBelow : outer;
            o.poly([[chainX(out, ya), ya], [chainX(inner, ya), ya],
                    [chainX(inner, yc), yc], [chainX(out, yc), yc]],
                   mixHex(g[0], g[1], (ym - y0) / (y1 - y0)));
        }
    }
}
function scaleY(value, scale, ys) {
    var v = clamp(value, scale[0], scale[scale.length - 1]);
    for (var i = 1; i < scale.length; i++) {
        if (v <= scale[i]) {
            var t = (v - scale[i - 1]) / (scale[i] - scale[i - 1]);
            return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
        }
    }
    return ys[ys.length - 1];
}
function nearestIndex(value, scale) {
    var best = 0, bd = Infinity;
    for (var i = 0; i < scale.length; i++) {
        var d = Math.abs(scale[i] - value);
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}
/* Clip d'un polygone par le demi-plan y >= cut (below) ou y <= cut. */
function clipY(pts, cut, below) {
    var out = [];
    for (var i = 0; i < pts.length; i++) {
        var a = pts[i], b = pts[(i + 1) % pts.length];
        var ain = below ? a[1] >= cut : a[1] <= cut;
        var bin = below ? b[1] >= cut : b[1] <= cut;
        if (ain) out.push(a);
        if (ain !== bin) {
            var t = (cut - a[1]) / (b[1] - a[1]);
            out.push([a[0] + (b[0] - a[0]) * t, cut]);
        }
    }
    return out;
}
function bandXAt(band, y) {
    var xs = [];
    for (var i = 0; i < band.length; i++) {
        var a = band[i], b = band[(i + 1) % band.length];
        if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) {
            xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
        }
    }
    xs.sort(function (p, q) { return p - q; });
    return xs.length >= 2 ? [xs[0], xs[xs.length - 1]] : null;
}

/* Petite icone pompe v10 (corps, fenetre, socle, tuyau, fleche), 28x26. */
function pumpIcon(o, x, y, c, bg) {
    o.rrect(x, y, 13, 22, 2, c);
    o.rect(x + 2.5, y + 3, 8, 6, bg || '#08142a');
    o.rect(x - 1.5, y + 22, 16, 2.2, c);
    strokePath(o, [[x + 13.5, y + 6], [x + 16, y + 6], [x + 18, y + 8], [x + 18, y + 17],
                   [x + 19.2, y + 18.2], [x + 20.4, y + 17], [x + 20.4, y + 8], [x + 17.8, y + 5.4]],
               1.8, c, false);
    o.poly([[x + 21, y + 17], [x + 28, y + 21.5], [x + 21, y + 26]], c);
}

/* Jauges diagonales segmentees v10 : polygones exacts, du haut vers le bas.
 * Le segment median est en degrade blanc->gris, approche en 3 tranches. */
var GAUGE_L = [
    [[288, 380.5], [300.8, 400.3], [319.5, 400.3], [306.8, 380.5]],
    [[302.7, 403.3], [335.2, 453.8], [353.9, 453.8], [321.4, 403.3]],
    [[337.1, 456.7], [364.5, 499.3], [383.2, 499.3], [355.8, 456.7]],
    [[366.4, 502.3], [387.5, 534.9], [406.2, 534.9], [385.2, 502.3]],
    [[389.4, 537.9], [414.2, 576.5], [433, 576.5], [408.1, 537.9]]
];
var GAUGE_R = [
    [[1633.5, 385], [1620.9, 404.8], [1602.2, 404.8], [1614.8, 385]],
    [[1619, 407.8], [1586.9, 458.3], [1568.1, 458.3], [1600.3, 407.8]],
    [[1585, 461.2], [1557.9, 503.8], [1539.2, 503.8], [1566.2, 461.2]],
    [[1556, 506.8], [1535.2, 539.4], [1516.5, 539.4], [1537.3, 506.8]],
    [[1533.3, 542.4], [1508.8, 581], [1490, 581], [1514.6, 542.4]]
];
var GAUGE_COLS = ['#5c626c', '#ffffff', null, '#9ba0a9', '#6b707a'];
var GAUGE_TIP_L = [[406.6, 564.6], [414.2, 576.5], [433, 576.5], [425.3, 564.6]];
var GAUGE_TIP_R = [[1516.3, 569.1], [1508.8, 581], [1490, 581], [1497.6, 569.1]];
function gauge(o, segs, tip, frac) {
    var known = frac !== null && frac !== undefined;
    for (var i = 0; i < segs.length; i++) {
        /* segment i (0 = haut) rempli si le niveau atteint son bas */
        var filled = known && frac >= (segs.length - 1 - i) / segs.length;
        if (!filled) { o.poly(segs[i], known ? '#343a44' : '#20262f'); continue; }
        if (GAUGE_COLS[i]) { o.poly(segs[i], GAUGE_COLS[i]); continue; }
        /* degrade vertical #ffffff -> #9ba0a9 en tranches horizontales */
        var ys = segs[i].map(function (p) { return p[1]; });
        var yTop = Math.min.apply(null, ys), yBot = Math.max.apply(null, ys);
        for (var j = 0; j < 8; j++) {
            var ya = yTop + (yBot - yTop) * j / 8, yb = yTop + (yBot - yTop) * (j + 1) / 8;
            var part = clipY(clipY(segs[i], ya, true), yb, false);
            if (part.length >= 3) {
                o.poly(part, mixHex('#ffffff', '#9ba0a9', (j + 0.5) / 8));
            }
        }
    }
    o.poly(tip, known ? '#ee2236' : '#5a2028');
}
function tempIcon(o, x, y, c) {
    /* thermometre moteur : tube, reservoir, graduations froid/chaud */
    o.rrect(x, y, 9, 34, 4, c);
    o.circle(x + 4.5, y + 40, 9, c);
    o.rect(x + 2.5, y + 18, 4, 24, '#e22739');
    o.circle(x + 4.5, y + 40, 5, '#e22739');
    strokeSeg(o, [x + 13, y + 6], [x + 22, y + 6], 2.4, '#e22739');
    strokeSeg(o, [x + 13, y + 28], [x + 22, y + 28], 2.4, '#4aa6ee');
}
function gaugeLabels(o, side) {
    var g = { ratio: 1, sw: 0.2, gap: 0.15 };
    if (side === 'L') {
        strokeSeg(o, [280.5, 380.5], [408, 578.5], 1.6, '#dfe4ec');
        glyphText(o, '1', 326.6, 382, 18.75, '#ffffff', g);
        glyphText(o, '1/2', 377.6, 472, 18.75, '#ffffff', g);
        glyphText(o, '0', 431, 556, 18.75, '#ffffff', g);
        pumpIcon(o, 411, 511, '#ffffff');
    } else {
        strokeSeg(o, [1641, 385], [1515, 583], 1.6, '#dfe4ec');
        /* 0.3.8 : pas de bloc logo MOTEUR ; temperature integree a la
         * jauge (petit thermometre + degres a sa base, voir id8Ops). */
    }
}

/* Logo M : 4 polygones noirs bordes de gris, bas gauche. Compresse
 * horizontalement a 70x32 (x 66,5..136,5, y 595..627), mesure sur la
 * photo d'origine d'Alex (v12/v13 : 85x32, trop large d'environ 20 %). */
var LOGO_M = [
    [[66.5, 627], [72.3, 627], [82.1, 595], [76.3, 595]],
    [[75.6, 627], [81.4, 627], [91.2, 595], [85.4, 595]],
    [[84.7, 627], [90.5, 627], [100.3, 595], [94.5, 595]],
    [[95.4, 627], [105.2, 595], [111.8, 595], [116, 611], [129.9, 595],
     [136.5, 595], [126.7, 627], [120.1, 627], [126.4, 606.6], [114.9, 619.9],
     [111.6, 619.9], [108.3, 606.6], [102, 627]]
];
function logoM(o) {
    LOGO_M.forEach(function (pts) {
        /* le 4e polygone est concave : rempli en triangles depuis le sommet 0
         * (le Canvas du kit ne remplit que du convexe) */
        for (var i = 1; i + 1 < pts.length; i++) {
            o.poly([pts[0], pts[i], pts[i + 1]], '#000000');
        }
        strokePath(o, pts, 1.5, '#a9aeb7', true);
    });
}
/* Panneau limitation v10 : cercle blanc, anneau rouge, chiffres vectoriels. */
function limitSign(o, value) {
    o.circle(583.5, 677, 41.5, '#d3182b');
    o.circle(583.5, 677, 32.5, '#ffffff');
    var s = String(Math.round(value));
    var h = s.length <= 2 ? 22 : 17;
    glyphText(o, s, 583.5, 677 - h / 2, h, '#111111',
              { align: 'center', ratio: 0.8, sw: 0.2, gap: 0.12 });
}


/* --- ID8 M fidele photo du haut (0.7.3 locale, non publiee) ---
 * La 0.7.0 avait garde cadre/contour/jauges Road : apercu rejete par
 * Alex ("c'est pas la meme chose"). Ici : panneaux lateraux noirs
 * facettes coupant la carte en diagonale, aucun contour hexagonal
 * bleu, mode en bas a droite, jauges courtes de la maquette. */
function polyFan(o, pts, c, cx, cy) {
    for (var i = 0; i < pts.length; i++) {
        o.poly([[cx, cy], pts[i], pts[(i + 1) % pts.length]], c);
    }
}
var GLYPHS_M_ID8 = {
    '0': [['H',0,1,0],['H',0,1,1],['V',0,0,1],['V',1,0,1]],
    '1': [['V',1,0,1]],
    '2': [['H',0,1,0],['V',1,0,0.5],['H',0,1,0.5],['V',0,0.5,1],['H',0,1,1]],
    '3': [['H',0,1,0],['V',1,0,1],['H',0.3,1,0.5],['H',0,1,1]],
    '4': [['V',0,0,0.62],['H',0,1,0.62],['V',0.72,0,1]],
    '5': [['H',0,1,0],['V',0,0,0.5],['H',0,1,0.5],['V',1,0.5,1],['H',0,1,1]],
    '6': [['H',0,1,0],['V',0,0,1],['H',0,1,0.5],['V',1,0.5,1],['H',0,1,1]],
    '7': [['H',0,1,0],['D',1,0.42]],
    '8': [['H',0,1,0],['H',0,1,1],['V',0,0,1],['V',1,0,1],['H',0,1,0.5]],
    '9': [['H',0,1,0],['V',0,0,0.5],['H',0,1,0.5],['V',1,0,1],['H',0,1,1]]
};
/* Repli image des digitaux M : meme table que fx.digitSegmentsM,
 * montants epais pleins (pas les glyphes Road carres de la 0.7.0). */
function digitMText(o, str, x, top, align) {
    var HM = 63.5, WM = 68, TV = 0.27 * HM, TH = 0.18 * HM;
    var gap = WM * (align === 'center' ? 0.14 : 0.165), total = 0, i;
    function adv(ch) { return ch === '1' ? WM * 0.57 : ch === ',' ? WM * 0.26 : WM; }
    for (i = 0; i < str.length; i++) total += adv(str[i]) + (i ? gap : 0);
    var cx = align === 'center' ? x - total / 2 : x - total;
    for (i = 0; i < str.length; i++) {
        var ch = str[i], w = adv(ch);
        if (ch === ',') {
            o.poly([[cx + w * 0.35, top + HM - TH * 1.25], [cx + w * 0.85, top + HM - TH * 1.25],
                    [cx + w * 0.55, top + HM + TH * 0.9], [cx + w * 0.05, top + HM + TH * 0.9]], '#ffffff');
        } else {
            (GLYPHS_M_ID8[ch] || []).forEach(function (sg) {
                if (sg[0] === 'H') {
                    strokeSeg(o, [cx + sg[1] * (w - TV), top + sg[3] * (HM - TH) + TH / 2],
                              [cx + sg[2] * (w - TV) + TV, top + sg[3] * (HM - TH) + TH / 2], TH, '#ffffff', 0);
                } else if (sg[0] === 'V') {
                    var xc = cx + sg[1] * (w - TV) + TV / 2;
                    strokeSeg(o, [xc, top + sg[2] * (HM - TH)], [xc, top + sg[3] * (HM - TH) + TH], TV, '#ffffff', 0);
                } else {
                    strokeSeg(o, [cx + sg[1] * (w - TV) + TV / 2, top],
                              [cx + sg[2] * (w - TV) + TV / 2, top + HM], TV * 0.8, '#ffffff', 0);
                }
            });
        }
        cx += w + gap;
    }
}
function gaugeM(o, side, frac) {
    /* 0.7.2 : jauge fine CONTINUE comme la maquette (Alex a rejete
     * les 5 blocs rectangulaires/carrés de la 0.7.1). Un seul
     * parallelogramme incline, remplissage proportionnel, simples
     * separateurs fins en travers, aucun bloc empile. */
    var known = frac !== null && frac !== undefined;
    var top = side === 'L' ? [300, 415] : [1590, 415];
    var bot = side === 'L' ? [405, 575] : [1490, 575];
    var dx = bot[0] - top[0], dy = bot[1] - top[1];
    var len = Math.sqrt(dx * dx + dy * dy), px = -dy / len * 5, py = dx / len * 5;
    function pt(t, k) { return [top[0] + dx * t + px * k, top[1] + dy * t + py * k]; }
    o.poly([pt(0, -1), pt(0, 1), pt(1, 1), pt(1, -1)], known ? '#242b35' : '#1a2029');
    if (known && frac > 0) {
        var t0 = 1 - Math.max(0, Math.min(1, frac));
        o.poly([pt(t0, -1), pt(t0, 1), pt(1, 1), pt(1, -1)], '#e8edf4');
        o.poly([pt(Math.max(t0, 0.82), -1), pt(Math.max(t0, 0.82), 1), pt(1, 1), pt(1, -1)], '#9aa3ae');
    }
    [0.2, 0.4, 0.6, 0.8].forEach(function (t) {
        strokeSeg(o, pt(t, -1), pt(t, 1), 2, '#02040a', 0);
    });
    strokeSeg(o, pt(0.965, -1), pt(0.965, 1), 3, known ? '#ee2236' : '#5a2028', 0);
    strokeSeg(o, [top[0] - 15, top[1] - 2], [bot[0] - 15, bot[1] + 4], 1.5, '#dfe4ec', 0);
    var g = { ratio: 0.95, sw: 0.2, gap: 0.12 };
    if (side === 'L') {
        glyphText(o, '1', 335, 418, 18, '#ffffff', g);
        glyphText(o, '1/2', 378, 495, 18, '#ffffff', g);
        glyphText(o, '0', 435, 558, 18, '#ffffff', g);
        o.rrect(408, 528, 8, 13, 1.5, '#ffffff');
        o.rect(410, 531, 4, 4, '#02040a');
        o.poly([[419, 533], [426, 537], [419, 541]], '#ffffff');
    } else {
        glyphText(o, '1', 1555, 418, 18, '#ffffff', g);
        glyphText(o, '1/2', 1458, 495, 18, '#ffffff', g);
        glyphText(o, '0', 1442, 558, 18, '#ffffff', g);
        o.rrect(1512, 522, 5, 19, 2.5, '#ffffff');
        o.circle(1514, 545, 5, '#ffffff');
    }
}
/* Facette M : aplat bleu nuit + reflet diagonal doux (un degrade en
 * tranches laisse des bandes horizontales dans le Canvas du kit,
 * vues sur l'apercu 0.7.4). pts = [haut-gauche, haut-droite,
 * bas-droite, bas-gauche]. */
function facetM(o, pts, cTop, cBottom) {
    o.poly(pts, mixHex(cTop, cBottom, 0.4));
    var cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
    var cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
    o.poly([pts[0], pts[1], [cx, cy]], '#8fc0ee14');
    o.poly([pts[0], [cx, cy], pts[3]], '#8fc0ee0a');
    /* biseau : arete haute claire, arete gauche moyenne, droite sombre */
    strokeSeg(o, pts[0], pts[1], 2, '#33597e', 0);
    strokeSeg(o, pts[0], pts[3], 2, '#1d3c5c', 0);
    strokeSeg(o, pts[1], pts[2], 2, '#040b16', 0);
}
function panelsM(o) {
    /* 0.7.4 : formes geometriques EXACTES de la photo du haut
     * (Alex a entoure les trapèzes/triangles facettes gauche/droite,
     * 0.7.3 rejetee : facettes trop verticales, plates, reflets a
     * coupure horizontale, triangle droit resserre vers le bas).
     * Photo : en haut a gauche deux trapèzes bleu nuit separes par
     * une diagonale noire, diagonales fortes vers la gauche en
     * descendant ; en haut a droite deux facettes qui S'ELARGISSENT
     * vers le bas, separees par une diagonale noire descendant vers
     * la gauche ; en bas a gauche un grand triangle pointe en bas ;
     * en bas a droite un grand trapèze large sous le digital.
     * Bande noire des digitaux par-dessus, comme la photo.
     * Coordonnees mesurees sur la photo recalee 1920x720, bornees
     * aux tuiles existantes (gauche x<=608, droite x>=1312 dans le
     * trou centre y260-440) pour ne rien perdre en voiture. */
    polyFan(o, [[350,70],[665,70],[505,616],[410,616],[240,300]], '#02040a', 450, 340);
    /* haut gauche : trapèze A (parallelogramme penche), trapèze B */
    facetM(o, [[365,90],[548,90],[468,300],[285,300]], '#14304e', '#0a1e34');
    facetM(o, [[576,90],[658,90],[608,300],[496,300]], '#17375a', '#0c243e');
    /* bas gauche : grand triangle pointe en bas, coupe en deux
     * facettes par une diagonale noire */
    facetM(o, [[382,392],[520,392],[548,602],[472,602]], '#122c49', '#081a2e');
    facetM(o, [[548,392],[608,392],[600,602],[576,602]], '#153354', '#0a2038');
    /* bande noire digitaux gauche, bords diagonaux comme la photo */
    o.poly([[315,282],[608,282],[565,398],[360,398]], '#02040a');
    strokePath(o, [[665,70],[505,616]], 2, '#2c405a', false);

    polyFan(o, [[1255,70],[1570,70],[1680,300],[1510,616],[1415,616]], '#02040a', 1470, 340);
    /* haut droite : deux facettes elargies vers le bas */
    facetM(o, [[1362,90],[1472,90],[1402,300],[1314,300]], '#14304e', '#0a1e34');
    facetM(o, [[1498,90],[1582,90],[1642,300],[1430,300]], '#17375a', '#0c243e');
    /* bas droite : grand trapèze large (bord gauche borne a la
     * tuile droite jusqu'a y440, puis diagonale vers le bas) */
    facetM(o, [[1318,392],[1482,392],[1478,470],[1312,470]], '#122c49', '#0e2742');
    facetM(o, [[1312,470],[1478,470],[1468,602],[1232,602]], '#0e2742', '#081a2e');
    /* bande noire digitaux droite */
    o.poly([[1312,282],[1665,282],[1570,398],[1340,398]], '#02040a');
    strokePath(o, [[1255,70],[1415,616]], 2, '#2c405a', false);
}

/* Heure locale voiture (Europe/Paris) : l'unite tourne en UTC, getHours
 * donnait 14:13 pour 15:13 en voiture (photo 0.2.9). Regle DST UE :
 * dernier dimanche de mars 01:00 UTC -> +2, dernier dimanche
 * d'octobre 01:00 UTC -> +1. */
function parisHHMM(ms) {
    var d = new Date(ms), y = d.getUTCFullYear();
    function lastSunday(month) {
        var last = new Date(Date.UTC(y, month + 1, 0));
        return Date.UTC(y, month, last.getUTCDate() - last.getUTCDay(), 1);
    }
    var offset = (ms >= lastSunday(2) && ms < lastSunday(9)) ? 2 : 1;
    var local = new Date(ms + offset * 3600000);
    return ('0' + local.getUTCHours()).slice(-2) + ':' +
           ('0' + local.getUTCMinutes()).slice(-2);
}
/* 0.5.2 accents musique : l'atlas de police du kit n'a aucun glyphe
 * accentue (113 glyphes, fallback '?' : Yame affiche YAM? en voiture).
 * On dessine la lettre de base + l'accent en trait par-dessus, position
 * estimee par largeurs proportionnelles approchees. */
var ACCENTS = {
    '\u00e0':'a`','\u00e1':'a\'','\u00e2':'a^','\u00e3':'a~','\u00e4':'a"','\u00e5':'a\u00b0',
    '\u00e8':'e`','\u00e9':'e\'','\u00ea':'e^','\u00eb':'e"',
    '\u00ec':'i`','\u00ed':'i\'','\u00ee':'i^','\u00ef':'i"',
    '\u00f2':'o`','\u00f3':'o\'','\u00f4':'o^','\u00f5':'o~','\u00f6':'o"','\u00f8':'o/',
    '\u00f9':'u`','\u00fa':'u\'','\u00fb':'u^','\u00fc':'u"',
    '\u00fd':'y\'','\u00ff':'y"','\u00f1':'n~','\u00e7':'c,',
    '\u00c0':'A`','\u00c1':'A\'','\u00c2':'A^','\u00c3':'A~','\u00c4':'A"','\u00c5':'A\u00b0',
    '\u00c8':'E`','\u00c9':'E\'','\u00ca':'E^','\u00cb':'E"',
    '\u00cc':'I`','\u00cd':'I\'','\u00ce':'I^','\u00cf':'I"',
    '\u00d2':'O`','\u00d3':'O\'','\u00d4':'O^','\u00d5':'O~','\u00d6':'O"','\u00d8':'O/',
    '\u00d9':'U`','\u00da':'U\'','\u00db':'U^','\u00dc':'U"',
    '\u00dd':'Y\'','\u0178':'Y"','\u00d1':'N~','\u00c7':'C,',
    '\u00e6':'ae','\u00c6':'AE','\u0153':'oe','\u0152':'OE','\u00df':'ss'
};
function charW(ch, size, spacing) {
    var f = ch === ' ' ? 0.32 : 'iljI|'.indexOf(ch) >= 0 ? 0.30 :
        'ftr'.indexOf(ch) >= 0 ? 0.38 : ch === 'm' ? 0.86 : ch === 'w' ? 0.80 :
        ch === 'M' ? 0.90 : ch === 'W' ? 0.98 : ch >= '0' && ch <= '9' ? 0.57 :
        ch >= 'A' && ch <= 'Z' ? 0.69 : 0.56;
    return size * f + (spacing || 0);
}
function textAccents(o, str, cx, baseline, size, c, opts) {
    opts = opts || {};
    /* 0.5.5 apostrophe typographique (photo Alex : J?aimerais) :
     * l'atlas n'a que l'apostrophe ASCII, normaliser avant dessin. */
    str = String(str).replace(/[\u2018\u2019\u02bc\u2032`]/g, "'");
    var plain = '', marks = [], i, ch, rep;
    for (i = 0; i < str.length; i++) {
        ch = str[i]; rep = ACCENTS[ch];
        if (rep && rep.length === 2 && '`\'^"~/,'.indexOf(rep[1]) >= 0) {
            marks.push({ at: plain.length, kind: rep[1] });
            plain += rep[0];
        } else plain += rep || ch;
    }
    o.text(plain, cx, baseline, size, c, opts);
    if (!marks.length) return;
    var total = 0;
    for (i = 0; i < plain.length; i++) total += charW(plain[i], size, opts.spacing);
    total -= (opts.spacing || 0);
    marks.forEach(function (m) {
        var x = cx - total / 2, j;
        for (j = 0; j < m.at; j++) x += charW(plain[j], size, opts.spacing);
        x += charW(plain[m.at], size, 0) / 2;
        var top = baseline - size * 0.74, lw = Math.max(2, size * 0.09), d = size * 0.16;
        if (m.kind === "'") strokeSeg(o, [x - d * 0.6, top - d * 0.4], [x + d * 0.6, top - d * 1.5], lw, c, 0);
        else if (m.kind === '`') strokeSeg(o, [x - d * 0.6, top - d * 1.5], [x + d * 0.6, top - d * 0.4], lw, c, 0);
        else if (m.kind === '^') { strokeSeg(o, [x - d, top - d * 0.4], [x, top - d * 1.5], lw, c, 0); strokeSeg(o, [x, top - d * 1.5], [x + d, top - d * 0.4], lw, c, 0); }
        else if (m.kind === '"') { o.circle(x - d * 0.7, top - d, lw * 0.75, c); o.circle(x + d * 0.7, top - d, lw * 0.75, c); }
        else if (m.kind === '~') strokeSeg(o, [x - d, top - d * 0.9], [x + d, top - d * 0.9], lw, c, 0);
        else if (m.kind === '/') strokeSeg(o, [x - d, baseline], [x + d, baseline - size * 0.72], lw, c, 0);
        else if (m.kind === ',') strokeSeg(o, [x, baseline + size * 0.04], [x - d * 0.7, baseline + size * 0.24], lw, c, 0);
    });
}
function drawMedia(o, model) {
    /* Media texte epure 0.4.1 : visible aussi Waze allume, titre +
     * chanteur centres sur voile fume degrade (bords fondus, aucune
     * barre noire dure, photo 0.4.0 rejetee), fine ligne bleue. */
    if (model.media && (model.media.title || model.media.artist)) {
        var mTitle = String(model.media.title || model.media.artist);
        var mArtist = model.media.title ? String(model.media.artist || '') : '';
        if (mTitle.length > 40) mTitle = mTitle.slice(0, 39) + '…';
        if (mArtist.length > 46) mArtist = mArtist.slice(0, 45) + '…';
        var mW = Math.max(380, Math.min(780,
            Math.max(mTitle.length * 16.5, mArtist.length * 12.5) + 110));
        /* 0.6.1 musique tout en haut au milieu, juste sous le cadre
         * bleu (y70) : en bas elle etait pile sur le bonhomme Waze
         * centre (photo Alex 0.6.0). Voile des y~74, titre+chanteur
         * entiers dans la tuile haute centre (overlay TILES y40-260).
         * Rien d'autre ne bouge. */
        var mX = 960 - mW / 2, mY = mArtist ? 88 : 100, mH = mArtist ? 76 : 54;
        var veil = [[30, '08'], [22, '14'], [14, '22'], [7, '32'], [0, '44']];
        for (var vi = 0; vi < veil.length; vi++) {
            o.rrect(mX - veil[vi][0], mY - veil[vi][0] * 0.45,
                    mW + veil[vi][0] * 2, mH + veil[vi][0] * 0.9,
                    24 + veil[vi][0], '#02040a' + veil[vi][1]);
        }
        /* premium epure 0.4.3 : aucune icone melodie, titre centre,
         * chanteur en petites capitales espacees, aucun tiret (Alex 0.4.4). */
        textAccents(o, mTitle, 960, mArtist ? mY + 34 : mY + 37, 28, '#ffffff',
               { align: 'center', font: 'bold' });
        if (mArtist) {
            var mUp = mArtist.toUpperCase();
            textAccents(o, mUp, 960, mY + 63, 19, '#c3d2e6',
                   { align: 'center', spacing: 3 });
        }
    }
}
/* Assistance BMW premium epuree (Alex 2026-12-22 23h25 : logo
 * LIM/regulateur pas ca, trop de vert ensemble, piquant aux yeux).
 * Vrais pictogrammes BMW ID7 : limiteur = petit cadran ouvert +
 * LIM accole en bas a droite de l'arc ; regulateur = meme cadran
 * + consigne, sans texte SET. Hierarchie sobre : pictogramme et
 * chiffres blanc perle, vert sauge desature reserve au fin trait
 * actif sous le groupe et au repere dans la bande ; gris standby.
 * Lane assist : auto BMW entre les lignes, meme traitement. */
var BMW_PEARL = '#e9eef3', BMW_SAGE = '#6db35f';
var BMW_GREY = '#8b949d', BMW_RED = '#d96a6a';
function assistRow(variant) {
    return variant === 'm' ? { x: 400, cy: 266 } : { x: 392, cy: 240 };
}
function assistRowWidth(model) {
    if (!model.assist || (!model.assist.cruise && !model.assist.limiter)) return 0;
    var w = model.assist.cruise ? 34 : 58; /* cadran (+ LIM accole) */
    if (model.assist.setSpeed !== null && model.assist.setSpeed !== undefined) {
        var adjusting = !!model.assistAdjust;
        w += (adjusting ? 18 : 14) * String(Math.round(model.assist.setSpeed)).length + 6;
        /* La cible agrandie reste dans la rangee de gauche, au-dessus
         * de la vitesse actuelle : le symbole lane assist ne saute
         * pas lateralement pendant le reglage. */
    }
    return w;
}
/* Cadran BMW : arc ouvert en bas a droite, aiguille fine vers le
 * haut-droite, petit moyeu. Pas le gros compteur plein d'avant. */
function gaugeSymbol(o, cx, cy, col) {
    o.arc(cx, cy, 10.5, 13, -128, 52, col);
    strokeSeg(o, [cx - 1, cy + 1], [cx + 7.5, cy - 7.5], 2.6, col, 0);
    o.circle(cx - 1, cy + 1, 2.1, col);
}
/* Vrai symbole BMW F40 / ID7 d'alerte de sortie de voie : auto vue
 * de dessus, inclinee vers la droite, entre ligne pointillee a
 * gauche et ligne pleine a droite, deux vitres sombres. */
function laneDepartureSymbol(o, cx, cy, col, accent) {
    var i;
    for (i = 0; i < 4; i++) o.rrect(cx - 18, cy - 17 + i * 9, 3.5, 6, 1.5, accent);
    o.rrect(cx + 13.5, cy - 17, 3.5, 34, 1.5, accent);
    var a = 0.49, ca = Math.cos(a), sa = Math.sin(a);
    function pt(x, y) { return [cx + x * ca - y * sa, cy + x * sa + y * ca]; }
    function shape(pts, c) { o.poly(pts.map(function (q) { return pt(q[0], q[1]); }), c); }
    shape([[-5.5, -16], [5.5, -16], [8, -10], [8, 11], [5, 16],
           [-5, 16], [-8, 11], [-8, -10]], col);
    shape([[-5, -9], [5, -9], [5.5, -3.5], [-5.5, -3.5]], '#0a141f');
    shape([[-4.5, 8], [4.5, 8], [4, 12], [-4, 12]], '#0a141f');
}
function assistOps(o, model, variant) {
    if (!model.assist || (!model.assist.cruise && !model.assist.limiter)) return;
    var on = model.assist.active || model.assist.limiter === 'active';
    var col = on ? BMW_PEARL : BMW_GREY;
    var accent = on ? BMW_SAGE : BMW_GREY;
    var row = assistRow(variant), x = row.x;
    gaugeSymbol(o, x + 14, row.cy, col);
    if (!model.assist.cruise) {
        o.text('LIM', x + 24, row.cy + 12, 15, col, { font: 'bold', spacing: 0.5 });
        x += 58;
    } else x += 34;
    if (model.assist.setSpeed !== null && model.assist.setSpeed !== undefined) {
        /* Petit compteur BMW temporaire pendant le reglage +/- :
         * comme chez BMW, il ne montre jamais l'ecart. Il montre la
         * vitesse CIBLE elle-meme, qui monte ou baisse (90, 91, 100,
         * 99, 90...), agrandie brievement en blanc perle a gauche,
         * au-dessus de la vitesse actuelle en grand digital. Aucun
         * texte d'ecart, aucune pastille. */
        var adjusting = !!model.assistAdjust;
        var setText = String(Math.round(model.assist.setSpeed));
        o.text(setText, x, row.cy + (adjusting ? 11 : 9), adjusting ? 30 : 23, col, { font: 'bold' });
    }
    if (on) strokeSeg(o, [row.x + 2, row.cy + 19],
                      [row.x + assistRowWidth(model) - 2, row.cy + 19], 2, accent, 0);
    if (model.assist.setSpeed !== null && model.assist.setSpeed !== undefined) {
        var isM = variant === 'm';
        var ay = isM ? scaleY(clamp(model.assist.setSpeed, 0, 330), SPEED_SCALE_M, SCALE_Y_M)
                     : scaleY(clamp(model.assist.setSpeed, 0, 320), SPEED_SCALE, SPEED_Y);
        var xo = chainX(isM ? OUT_M_L : OUT_L, ay);
        var xi = chainX(isM ? IN_M_L : IN_L, ay);
        strokeSeg(o, [xo + 3, ay], [xi - 3, ay], 2.5, accent, 0);
    }
}
/* Lane assist a la suite, meme hierarchie : auto blanc perle,
 * lignes sauge seulement quand actif, gris standby, rouge warning. */
function laneAssistOps(o, model, variant) {
    var la = model.laneAssist;
    if (!la || !la.state) return;
    var active = la.state === 'active' || (la.state === 'lines' && la.left && la.right);
    var warn = la.state === 'warning' || la.handsOn;
    var col = warn ? BMW_RED : active ? BMW_PEARL : BMW_GREY;
    var accent = warn ? BMW_RED : active ? BMW_SAGE : BMW_GREY;
    var row = assistRow(variant);
    var cx = row.x + assistRowWidth(model) + 30;
    laneDepartureSymbol(o, cx, row.cy, col, accent);
}
function id8Ops(model, preset, part, fxStage) {
    var dyn = !!part && part.indexOf('dynamic') === 0, stat = part === 'static' || part === 'static-base';
    var baseOnly = part === 'static-base', volatileOnly = part === 'volatile';
    var dynL = part === 'dynamic' || part === 'dynamic-speed';
    var dynR = part === 'dynamic' || part === 'dynamic-rpm';
    if (!model || model.speedKmh === null || model.speedKmh === undefined ||
        model.rpm === null || model.rpm === undefined) return null;
    var o = draw.ops();
    var isM = !!(preset && preset.variant === 'm');
    var speed = clamp(model.speedKmh, 0, isM ? 330 : 320);
    var rpmK = clamp(model.rpm / 1000, 0, 8);
    var sy = isM ? scaleY(speed, SPEED_SCALE_M, SCALE_Y_M) : scaleY(speed, SPEED_SCALE, SPEED_Y);
    var ry = isM ? scaleY(rpmK, RPM_SCALE_M, SCALE_Y_M) : scaleY(rpmK, RPM_SCALE, RPM_Y);
    var i;

    /* 0.5.3 volatile seul (panneaux/feu/SET/gap/shift) : ces donnees
     * expirent toutes les 2,5-3,5 s et refaisaient tout le fond
     * statique (~950 ms de tick, coupure regime toutes les 3-4 s,
     * Diagnostic 0.5.2 fonds 21). Redessinees seules sur le fond en
     * cache, jamais de blocage du thread regime. */
    if (volatileOnly) {
        var vsigns = (model.signs || []).slice().sort(function (a, b) {
            var rank = { limit: 0, limit_end: 1, next_limit: 2 };
            return (rank[a.kind] === undefined ? 3 : rank[a.kind]) -
                   (rank[b.kind] === undefined ? 3 : rank[b.kind]);
        }).slice(0, 3);
        for (i = 0; i < vsigns.length; i++) draw.sign(o, vsigns[i], 664 + i * 78, 142, 64, preset);
        if (!baseOnly) assistOps(o, model, preset && preset.variant);
        if (!baseOnly && model.light) draw.trafficLight(o, model.light, 1248, 131, 56, preset) /* 0.6.0 feu Perplexity aime par Alex, petit propre */;
        laneAssistOps(o, model, preset && preset.variant);
        var vMedia = !!(model.media && (model.media.title || model.media.artist));
        if (model.shift && model.shift.flash) o.text("换挡", vMedia && model.gap ? 1030 : 960, vMedia ? 580 : 562, vMedia ? 34 : 40, '#e22739', { align: 'center', font: 'bold' });
        if (model.gap) o.text(Math.round(model.gap.gapM) + ' m', vMedia && model.shift && model.shift.flash ? 880 : 960, vMedia ? 578 : 530, 30, '#e6e9ef', { align: 'center', font: 'bold' });
        return o.list;
    }
    /* noir hors cadre hexagonal, centre transparent pour la carte hebergee */
    if (!dyn) {
        o.rect(0, 0, 1920, 70, '#02040a');
        o.poly([[0, 70], [297, 70], [178.5, 280], [0, 280]], '#02040a');
        o.poly([[0, 280], [178.5, 280], [354, 616], [0, 616]], '#02040a');
        o.poly([[1623, 70], [1920, 70], [1920, 280], [1741.5, 280]], '#02040a');
        o.poly([[1741.5, 280], [1920, 280], [1920, 616], [1566, 616]], '#02040a');
    }
    /* Panneaux instruments opaques (0.3.1) : fond suivant le contour
     * interieur + dosseret digital incline, plus le bord vertical droit
     * a x 576/1344 de la 0.3.0 qui rendait Waze rectangulaire. La carte
     * reste visible dans l'hexagone autour des digitaux, comme l'original,
     * mais jamais a travers les instruments ni les slots natifs lateraux. */
    /* Zones instruments laterales opaques integrees (0.3.7) : bord
     * interieur vertical x=600/1320 = bord exact de la fenetre carte.
     * Digitaux, jauges, icones et libelles sont dedans ; rien ne
     * depasse sur Waze, aucun rectangle/losange rapporte. */
    /* Panneaux lateraux fumes en degrade vers le centre (0.3.8) :
     * tranches verticales alpha decroissante, carte visible derriere
     * les digitaux comme la reference, aucun bord rectangle dur.
     * Voile local plus dense derriere digitaux/jauges pour lisibilite. */
    if (!dyn && isM) panelsM(o);
    for (var gx = 0; !dyn && !isM && gx < 78; gx++) {
        var gt = gx / 77;
        var ga = 0.94 - 0.82 * gt * gt * (3 - 2 * gt);
        var ghex = '#02040a' + ('0' + Math.round(ga * 255).toString(16)).slice(-2);
        o.rect(288 + gx * 4, 70, 4, 546, ghex);
        o.rect(1628 - gx * 4, 70, 4, 546, ghex);
    }
    for (var vx = 0; !dyn && !isM && vx < 60; vx++) {
        var va = 0.38 * Math.sin(Math.PI * (vx + 0.5) / 60);
        var vhex = '#02040a' + ('0' + Math.round(va * 255).toString(16)).slice(-2);
        o.rect(360 + vx * 4, 220, 4, 300, vhex);
        o.rect(1336 + vx * 4, 220, 4, 300, vhex);
    }
    /* 0.5.8 photo zoom Alex : Waze ressortait en pleine lumiere au
     * milieu gauche/droite sous la musique (carte descendue a y616
     * en 0.5.7). Fondu bas-centre statique x520-1400, y500-616 :
     * alpha croissant vers le bas, bords fondus vers les panneaux
     * fumes. La carte reste jusqu'a la ligne bleue sur les cotes
     * (x<520, x>1400) comme demande, et le natif sous la montee
     * reste visible : les cutouts service rouvrent cette zone
     * par-dessus ce voile. Aucun bord dur, aucun bloc noir. */
    var veilCols = [[520, 40, 0.18], [560, 40, 0.42], [600, 40, 0.68], [640, 40, 0.88],
                    [680, 560, 1], [1240, 40, 0.88], [1280, 40, 0.68], [1320, 40, 0.42],
                    [1360, 40, 0.18]];
    for (var by = 0; !dyn && !isM && by < 10; by++) {
        var bt = (by + 0.5) / 10;
        for (var bx = 0; bx < veilCols.length; bx++) {
            var ba = 0.84 * Math.pow(bt, 1.5) * veilCols[bx][2];
            if (ba < 0.02) continue;
            o.rect(veilCols[bx][0], 500 + by * 12, veilCols[bx][1], by === 9 ? 8 : 12,
                   '#02040a' + ('0' + Math.round(ba * 255).toString(16)).slice(-2));
        }
    }

    /* bandes : degrade fonce au-dessus, clair/vif en dessous de la valeur */
    /* 0.5.0 fx : bandes en effect uniforms, pas en image */
    if (isM) {
        /* Bande M : fond sombre plein en tuile statique (le shader
         * BAND_FS_M ne dessine que le remplissage sous le curseur),
         * rainure incluse. Repli image fxStage 0 : remplissage vif
         * sous la valeur par-dessus le fond sombre. */
        if (!dyn) {
            bandFill(o, OUT_M_L, IN_M_L, 617, ['#050d1a', '#081426'], ['#050d1a', '#081426']);
            bandFill(o, OUT_M_R, IN_M_R, 617, ['#160408', '#20060a'], ['#160408', '#20060a']);
        }
        if (!stat && !fxStage && (!dyn || dynL)) bandFill(o, OUT_M_L, IN_M_L, sy, ['#0a1c33', '#0d2748'], ['#7ad2f6', '#366fbc']);
        if (!stat && !fxStage && (!dyn || dynR)) bandFill(o, OUT_M_R, IN_M_R, ry, ['#2b0d12', '#3d1016'], ['#f2554c', '#902323']);
    } else {
        if (!stat && !fxStage && (!dyn || dynL)) bandFill(o, OUT_LT, IN_L, sy, ['#08203f', '#0c2a52'], ['#b2e8ff', '#72c6ff'], OUT_L);
        if (!stat && !fxStage && (!dyn || dynR)) bandFill(o, OUT_RT, IN_R, ry, ['#360a13', '#480d19'], ['#f12a40', '#e01530'], OUT_R);
    }

    /* cadre + petit tour interieur bleu lumineux sur tout le tour
     * (v14 : meme bleu et meme epaisseur a droite et en bas, liseré
     * sombre bleu aussi ; avant degrade bleu -> rouge a droite) */
    if (!dyn && isM) {
    /* M : aucun contour hexagonal Road. Traits de la maquette :
     * haut fin gris/rouge sombre, bas fin + montee centrale,
     * liseres exterieurs bleu/rouge, liseré cyan interieur droit,
     * tirets blancs 6-8, segments bas bleu/cyan. */
    strokeSeg(o, [285, 72], [760, 72], 2, '#4a86c4');
    strokeSeg(o, [1160, 72], [1635, 72], 2, '#8f2a30');
    strokePath(o, [[410,602],[760,602],[830,588],[1090,588],[1160,602],[1415,602]], 2, '#5a6b80', false);
    strokeSeg(o, [345, 612], [760, 612], 5, '#2f7fc4');
    strokeSeg(o, [1160, 612], [1575, 612], 5, '#a3232b');
    strokePath(o, OUT_M_L, 4, '#3f9be0', false);
    strokePath(o, IN_M_L, 3, '#8fb6d8', false);
    strokePath(o, OUT_M_R, 4, '#c1272f', false);
    strokePath(o, IN_M_R, 6, '#63c7ee', false);
    strokeSeg(o, [chainX(OUT_M_R, 205) - 16, 205], [chainX(OUT_M_R, 160) - 16, 160], 4, '#e8edf4', 0);
    strokeSeg(o, [chainX(OUT_M_R, 150) - 16, 150], [chainX(OUT_M_R, 112) - 16, 112], 4, '#e8edf4', 0);
    } else if (!dyn) { /* 0.4.5 contour/halos statiques, jamais par frame */
    strokeSeg(o, [238.5, 70], [1681.5, 70], 3, '#4aa6ee');
    strokePath(o, [[378,616],[760,616],[830,592],[1090,592],[1160,616],[1542,616]], 3, '#4aa6ee', false); /* 0.5.3 montee centrale d'avant 0.5.1 restauree, UN seul trait cyan : pas de fleches/rails paralleles */
    /* 0.5.1 deux barres bleues pas jolies (zoom Alex au-dessus
     * d'Epagny Metz-Tessy) : les contours A/B/C fermes tracaient
     * 3 rails paralleles le long du bas et de la montee. Contours
     * ouverts hors segment bas (indices 7->8->9->0->1->2) : le bas
     * ne garde qu'UN trait cyan fin, integre proprement. */
    [ [CONTOUR_A, 6, '#02040a'], [CONTOUR_B, 15, '#093254'],
      [CONTOUR_C, 10, '#64b2f438'], [CONTOUR_C, 4, '#64b2f4'] ].forEach(function (c) {
        var p = c[0];
        strokePath(o, [p[7], p[8], p[9], p[0], p[1], p[2]], c[1], c[2], false);
    });

    /* barres lumineuses exterieures v13, entre chiffres d'echelle et
     * bande : polygones pleins exacts (~13,7 px perpendiculaires),
     * halos 30/22/17 en opacites .09/.16/.28 comme la maquette.
     * Polygone concave decoupe en deux quads convexes (haut/bas). */
    [[HALO_L, '#5aa6f4'], [HALO_R, '#ff2b40']].forEach(function (h) {
        strokePath(o, h[0], 30, h[1] + '17', false);
        strokePath(o, h[0], 22, h[1] + '29', false);
        strokePath(o, h[0], 17, h[1] + '47', false);
    });
    o.poly([BAR_L[0], BAR_L[1], BAR_L[4], BAR_L[5]], '#5aa6f4');
    o.poly([BAR_L[1], BAR_L[2], BAR_L[3], BAR_L[4]], '#5aa6f4');
    o.poly([BAR_R[0], BAR_R[1], BAR_R[4], BAR_R[5]], '#ff2b40');
    o.poly([BAR_R[1], BAR_R[2], BAR_R[3], BAR_R[4]], '#ff2b40');

    /* segments regime v14 / original : jaune 6-7, rouge 7-8, le long
     * de la barre rouge exterieure, toujours visibles */
    o.poly(RPM_SEG_YELLOW, '#e8d64c');
    o.poly(RPM_SEG_RED, '#ff2b40');

    }
    /* graduations + trait blanc a la hauteur exacte de la valeur */
    var sScale = isM ? SPEED_SCALE_M : SPEED_SCALE, sY = isM ? SCALE_Y_M : SPEED_Y;
    var rScale = isM ? RPM_SCALE_M : RPM_SCALE, rY = isM ? SCALE_Y_M : RPM_Y;
    for (i = 0; i < sScale.length; i++) {
        if (dyn && !dynL) break;
        if (dyn && (fxStage || sY[i] < sy)) continue;
        if (isM) { /* maquette : aucun petit trait rectangle dans la bande */ }
        else strokeSeg(o, [SPEED_TICKS[i][0], SPEED_Y[i]], [SPEED_TICKS[i][1], SPEED_Y[i]], 3,
                  stat ? '#4aa6ee' : SPEED_Y[i] >= sy ? '#0d4f8c' : '#4aa6ee');
    }
    for (i = 0; i < rScale.length; i++) {
        if (dyn && !dynR) break;
        if (dyn && (fxStage || rY[i] < ry)) continue;
        if (isM) { /* maquette : aucun petit trait rectangle dans la bande */ }
        else strokeSeg(o, [RPM_TICKS[i][0], RPM_Y[i]], [RPM_TICKS[i][1], RPM_Y[i]], 3,
                  stat ? '#e0475a' : RPM_Y[i] >= ry ? '#ffd5da' : '#e0475a');
    }
    if (!stat && !fxStage && (!dyn || dynL)) strokeSeg(o, [chainX(isM ? OUT_M_L : OUT_L, sy), sy], [chainX(isM ? IN_M_L : IN_L, sy), sy], 4, '#ffffff');
    if (!stat && !fxStage && (!dyn || dynR)) strokeSeg(o, [chainX(isM ? OUT_M_R : OUT_R, ry), ry], [chainX(isM ? IN_M_R : IN_R, ry), ry], 4, '#ffffff');

    /* echelles en chiffres vectoriels, valeur proche en blanc vif */
    var nearS = nearestIndex(speed, sScale), nearR = nearestIndex(rpmK, rScale);
    var scaleGlyph = { ratio: 1.05, sw: 0.2, gap: 0.14 };
    for (i = 0; i < sScale.length; i++) {
        if (dyn && (!dynL || i !== nearS)) continue;
        glyphText(o, String(sScale[i]), isM ? chainX(OUT_M_L, sY[i]) - 18 : SPEED_LABEL_X[i],
                  sY[i] - (isM ? 12 : 10.875), isM ? 24 : 21.75,
                  !stat && i === nearS ? '#ffffff' : '#8e9db3',
                  { align: 'right', ratio: isM ? 0.95 : 1.05, sw: 0.2, gap: 0.14 });
    }
    for (i = 0; i < rScale.length; i++) {
        if (isM && rScale[i] === 0) continue; /* maquette : pas de 0 a droite, COMFORT en bas */
        if (dyn && (!dynR || i !== nearR)) continue;
        glyphText(o, String(rScale[i]), isM ? chainX(OUT_M_R, rY[i]) + 18 : RPM_LABEL_X[i],
                  rY[i] - (isM ? 12 : 10.875), isM ? 24 : 21.75,
                  !stat && i === nearR ? '#ffffff' : '#b08e96',
                  isM ? { ratio: 0.95, sw: 0.2, gap: 0.14 } : scaleGlyph);
    }
    if (!dyn) o.text('km/h', 252, 62, 18, '#8aa3c4');
    if (!dyn) o.text('1/min x 1000', 1668, 62, 18, '#c7a1a8', { align: 'right' });

    /* digitaux manuelle : aucun rapport D invente, jamais */
    if (isM) {
        /* digitaux M (fx stage2 : segments Perplexity) ; repli image
         * aux memes ancres 580/1465, top 300, h 63,5 (photo) */
        if (!stat && !(fxStage >= 2) && (!dyn || dynL)) digitMText(o, String(Math.round(speed)), 580, 300, 'right');
        if (!dyn) o.text('km/h', 455, 392, 20, '#8f9db2');
        if (!stat && !(fxStage >= 2) && (!dyn || dynR)) digitMText(o, rpmK.toFixed(1).replace('.', ','), 1465, 300, 'center');
        if (!dyn) o.text("手动挡", 1465, 392, 24, '#c7d2e0', { align: 'center', spacing: 2 });
    } else {
        if (!stat && !(fxStage >= 2) && (!dyn || dynL)) glyphText(o, String(Math.round(speed)), 556, 272, 76, '#ffffff',
                  { align: 'right', ratio: 0.9, sw: 0.21, gap: 0.12 });
        if (!dyn) o.text('km/h', 556, 386, 17, '#8f9db2', { align: 'right' });
        if (!stat && !(fxStage >= 2) && (!dyn || dynR)) glyphText(o, rpmK.toFixed(1).replace('.', ','), 1556, 272, 76, '#ffffff',
                  { align: 'right', ratio: 0.9, sw: 0.21, gap: 0.12 });
        if (!dyn) o.text("手动挡", 1552, 386, 26, '#8f9db2', { align: 'right', spacing: 1 });
    }
    if (!dyn && isM) o.text(model.mode || 'COMFORT', 1585, 612, 30,
           model.mode === 'SPORT' ? '#ff5a6a' : model.mode === 'ECO PRO' ? '#4ac8ee' : '#ffffff',
           { font: 'bold', spacing: 1 });
    else if (!dyn) o.text(model.mode || 'COMFORT', 1560, 132, 26,
           model.mode === 'SPORT' ? '#ff5a6a' : model.mode === 'ECO PRO' ? '#4ac8ee' : '#8f9db2',
           { align: 'right', spacing: 2 });

    if (dyn) { return o.list; } /* 0.4.5 dynamique minimal, musique statique */
    /* jauges essence / huile exactes v10 */
    if (isM) { gaugeM(o, 'L', model.fuel); gaugeM(o, 'R', model.oil); }
    else {
        gauge(o, GAUGE_L, GAUGE_TIP_L, model.fuel);
        gaugeLabels(o, 'L');
        gauge(o, GAUGE_R, GAUGE_TIP_R, model.oil);
        gaugeLabels(o, 'R');
    }
    /* 0.3.8 : aucun texte litres/temperature (mal positionnes,
     * Alex) ; jauges visuelles propres seulement. Valeurs au
     * Diagnostic. */

    /* panneaux / feu / shift discrets, seulement si donnee reelle (ou demo). */
    /* Panneaux TOUJOURS au-dessus de la carte quand le signal est
     * present, limitation comprise (0.3.6 la filtrait : invisible).
     * Limitation en premier, rangee centree en haut de la fenetre. */
    var signs = baseOnly ? [] : (model.signs || []).slice().sort(function (a, b) {
        var rank = { limit: 0, limit_end: 1, next_limit: 2 };
        return (rank[a.kind] === undefined ? 3 : rank[a.kind]) -
               (rank[b.kind] === undefined ? 3 : rank[b.kind]);
    }).slice(0, 3);
    /* 0.3.8 : limitation discrete en coin haut-gauche de la carte,
     * plus au milieu ; autres panneaux a sa suite, petits. */
    for (i = 0; i < signs.length; i++) {
        draw.sign(o, signs[i], 664 + i * 78, 142, 64, preset);
    }
    /* Regulateur / limiteur SET (signaux reels, core.decodeAssist) :
     * pastille discrete sous le digital vitesse, verte si actif,
     * grise en standby/override, consigne seulement si recue. */
    if (!baseOnly) assistOps(o, model, preset && preset.variant);
    if (stat || (!dyn && !stat)) drawMedia(o, model);
    if (!baseOnly && model.light) draw.trafficLight(o, model.light, 1248, 131, 56, preset) /* 0.6.0 feu Perplexity aime par Alex, petit propre */;
    if (!baseOnly && !stat) laneAssistOps(o, model, preset && preset.variant); /* volatile, pas fond statique */
    var hasMedia = !!(model.media && (model.media.title || model.media.artist));
    if (!baseOnly && model.shift && model.shift.flash) {
        o.text("换挡", hasMedia && model.gap ? 1030 : 960, hasMedia ? 580 : 562,
               hasMedia ? 34 : 40, '#e22739', { align: 'center', font: 'bold' });
    }
    if (!baseOnly && model.gap) {
        o.text(Math.round(model.gap.gapM) + ' m',
               hasMedia && model.shift && model.shift.flash ? 880 : 960,
               hasMedia ? 578 : 530, 30, '#e6e9ef', { align: 'center', font: 'bold' });
    }

    /* 0.3.4 voie concurrents : strip native KOMBI 646-720 laissee
     * libre (heure, autonomie, limitation, rue, rapport/N, temperature
     * natifs, boites noires absentes). Logo M garde au-dessus de 646. */
    logoM(o);
    if (model.demo) {
        o.rrect(900, 82, 120, 34, 8, '#ffb02ee8');
        o.text("演示", 960, 107, 24, '#111111', { align: 'center', font: 'bold' });
    }
    return o.list;
}

module.exports = {
    id8Ops: id8Ops, scaleY: scaleY, clipY: clipY, bandXAt: bandXAt,
    nearestIndex: nearestIndex, glyphText: glyphText, GLYPHS: GLYPHS,
    SPEED_SCALE: SPEED_SCALE, SPEED_Y: SPEED_Y,
    RPM_SCALE: RPM_SCALE, RPM_Y: RPM_Y, MAP_RECT: MAP_RECT, MAP_LAYOUT: MAP_LAYOUT,
    OUT_L: OUT_L, IN_L: IN_L, OUT_R: OUT_R, IN_R: IN_R, LOGO_M: LOGO_M,
    OUT_LT: OUT_LT, OUT_RT: OUT_RT, BAR_L: BAR_L, BAR_R: BAR_R,
    HALO_L: HALO_L, HALO_R: HALO_R,
    RPM_SEG_YELLOW: RPM_SEG_YELLOW, RPM_SEG_RED: RPM_SEG_RED,
    parisHHMM: parisHHMM, SPEED_SCALE_M: SPEED_SCALE_M, RPM_SCALE_M: RPM_SCALE_M, SCALE_Y_M: SCALE_Y_M,
    IN_M_L: IN_M_L, IN_M_R: IN_M_R, OUT_M_L: OUT_M_L, OUT_M_R: OUT_M_R,
    assistOps: assistOps, laneAssistOps: laneAssistOps,
    DESIGNS: [{ id: 'id8_road', variant: 'road' }, { id: 'id8_m', variant: 'm' }]
};

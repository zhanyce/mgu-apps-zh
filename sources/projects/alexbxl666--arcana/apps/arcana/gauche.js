// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * gauche.js - cote gauche du compteur (0.9.0). Deux choix independants,
 * eteints par defaut :
 *  - fond : flou de la pochette, ou couleurs de la bande ;
 *  - vue  : route, trajet, souplesse, horloge ou couple.
 *
 * Tout reste AU-DESSUS de la vitesse numerique d'origine : a trois chiffres
 * elle s'etale vers la gauche. Ligne blanche, chiffres, panneau et halo rouge
 * d'origine ne sont jamais couverts. Des que la voiture affiche son aide a la
 * voie, tout le cote gauche s'efface.
 *
 * Route (0.14.0) : la voiture de devant est dessinee si la camera la mesure.
 * C'est un dessin, pas une alerte : aucune distance chiffree, aucun conseil.
 */
const draw = require('./draw');
const couleurs = require('./couleurs');
const { creerMasque, fondFlou } = require('./fond');

const CALQUE = { x: 200, y: 100, w: 556, h: 236 };          // fond
const VUE = { x: 322, y: 166, w: 208, h: 158 };             // element, bien plus petit : il bouge
const PLAGE = [[747, 107], [743, 123], [653, 141], [630, 153], [547, 267], [518, 327], [515, 353], [530, 427], [597, 580],
    [373, 583], [327, 560], [263, 473], [220, 393], [209, 343], [220, 293], [287, 227], [373, 170], [493, 133]];
/* Les memes mesures pour chaque compteur. Sur le 260 (deux photos redressees
 * d'une F40 de serie) la partie grise est plus etroite : l'element se decale. */
const ZONES = {
    m330: { calque: CALQUE, vue: VUE, plage: PLAGE, bord: [9, 17], bas: 326, dx: 0, dy: 0, lueur: { x: 236, y: 418, w: 372, h: 160 }, vitesse: { haut: 336, x0: 285, x1: 700, droite: 618, unite: 634 } },
    std260: { calque: { x: 150, y: 92, w: 520, h: 228 }, vue: { x: VUE.x - 50, y: VUE.y - 6, w: VUE.w, h: VUE.h }, bas: 316, dx: -50, dy: -6,
        plage: [[660, 98], [655, 105], [575, 119], [552, 127], [538, 137], [500, 200], [458, 266], [430, 305], [417, 330], [415, 350],
            [425, 400], [480, 535], [503, 592], [385, 594], [330, 594], [303, 586], [266, 552], [226, 497], [199, 448], [176, 404],
            [159, 364], [156, 336], [162, 304], [184, 268], [219, 229], [262, 192], [313, 159], [362, 136], [440, 119], [540, 106]],
        bord: [13, 29], lueur: { x: 206, y: 408, w: 310, h: 170 }, vitesse: { haut: 321, x0: 375, x1: 700, droite: 530, unite: 545 } }
};
const zone = cset => ZONES[cset && cset.cadran === 'std260' ? 'std260' : 'm330'];
const FONDS = [['non', 'Sans'], ['pochette', 'Pochette'], ['couleur', 'Ma couleur']];
const VUES = [['rien', 'Rien'], ['route', 'Route'], ['trajet', 'Trajet'], ['souplesse', 'Souplesse'], ['horloge', 'Horloge'], ['couple', 'Couple']];
const CADENCE = { route: 200, couple: 200 };                // les autres : une fois par seconde
const CX = 426, CY = 245, R = 70;
const GRIS = '#aeb9c8', BLANC = '#ffffff';

const nombre = v => (typeof v === 'number' && isFinite(v) ? v : null);
const borne = (v, a, b) => Math.max(a, Math.min(b, v));
const absent = (drapeaux, bit) => typeof drapeaux === 'number' && ((drapeaux >> bit) & 1) === 1;

/* ---------- lignes de la route vues par la camera ---------- */
/* Une ligne : ecart lateral en metres (positif a gauche), cap en degres,
 * courbure en 1/m et sa variation. Une valeur marquee absente vaut 0, sauf
 * l'ecart : sans lui, pas de ligne. Une ligne douteuse n'est pas dessinee. */
function ligne(b, props) {
    if (!b || typeof b !== 'object' || b.statusMeasurement === 255 || b.statusMeasurement === 'SIGNAL_UNFILLED') return null;
    if ([2, 255, 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE'].indexOf(b.modelQualifier) >= 0) return null;
    const p = b.pointSegment1 || {}, base = b.baseSegment1 || {}, s = b.parametersSegment1 || {};
    const lu = (v, drapeaux, bit) => (absent(drapeaux, bit) ? null : nombre(v));
    const y = lu(p.y, p.commonPoint2DInvalidFlags, 1), sur = lu(b.existenceProbability, b.laneBoundaryInvalidFlags, 0);
    if (y === null || Math.abs(y) > 6 || (sur !== null && sur < 0.5)) return null;
    const cap = lu(base.angle, base.commonClothoidBaseInvalidFlags, 0), c = lu(base.curvature, base.commonClothoidBaseInvalidFlags, 1);
    const k = lu(s.curvatureChange, s.commonClothoidParametersInvalidFlags, 0), l = lu(s.validLength, s.commonClothoidParametersInvalidFlags, 1);
    if (Math.abs(cap || 0) > 12 || Math.abs(c || 0) > 0.03 || Math.abs(k || 0) > 0.002 || (l !== null && l < 3)) return null;
    const type = props && props.typeInfo ? props.typeInfo.type : '';
    return { y, a: (cap || 0) * Math.PI / 180, c: cap === null ? 0 : c || 0, k: cap === null ? 0 : k || 0,
        l: borne(l === null ? 25 : l, 8, 60), tirets: /DASHED|DOTTED/.test(String(type)) || type === 1 || type === 3 };
}
function decodeVoie(v) {
    const h = v && Array.isArray(v.laneBoundaryFront) ? v : v && typeof v === 'object' ? Object.keys(v).map(k => v[k]).find(x => x && Array.isArray(x.laneBoundaryFront)) : null;
    if (!h) return null;
    const p = Array.isArray(h.laneBoundaryPropertiesFront) ? h.laneBoundaryPropertiesFront : [];
    return { g: ligne(h.laneBoundaryFront[0], p[0]), d: ligne(h.laneBoundaryFront[1], p[1]) };
}

/* ---------- voiture de devant, mesuree par la voiture ---------- */
/* Deux champs du meme service : GapVehicleDrivingAhead (metres entiers) et
 * DataFrontVehicle (1/16 m, plus fin). undefined = champ sans rapport,
 * null = la voiture dit qu'il n'y a personne, sinon la distance en metres. */
const dedans = (v, champ) => (!v || typeof v !== 'object' ? null : v[champ] !== undefined ? v : Object.keys(v).map(k => v[k]).find(x => x && typeof x === 'object' && x[champ] !== undefined) || null);
const brut = v => (v && typeof v === 'object' ? (v.value !== undefined ? v.value : v.name) : v);
function decodeDevant(v) {
    const h = dedans(v, 'gapVehicleDrivingAhead');
    if (!h) return undefined;
    const e = brut(h.statusMeasurementVehicleDrivingAhead), m = nombre(brut(h.gapVehicleDrivingAhead));
    const mesure = typeof e === 'number' ? e >= 1 && e <= 4 : /GEMESSEN|PRAEDIZIERT/.test(String(e)) && !/KEIN|NICHT/.test(String(e));
    return mesure && m !== null && m > 0 && m < 250 ? m : null;
}
function decodeDevantFin(v) {
    const h = dedans(v, 'frontVehicleGapX');
    if (!h) return undefined;
    const q = brut(h.qualifierEventDataFunctionFrontVehicle), id = nombre(brut(h.frontVehicleObjectID)), x = nombre(brut(h.frontVehicleGapX));
    if (q === 2 || q === 15 || /NOT_AVAILABLE|UNBEFUELLT|INVALID|UNFILLED/.test(String(q)) || (id !== null && id >= 250)) return null;
    return x !== null && x > 0 && x < 4090 ? x / 16 : null;
}

/* Aide a la voie affichee par la voiture : true, false, ou null si inconnu. */
function decodeAide(v) {
    const h = v && v.steeringWheelDisplay !== undefined ? v : v && typeof v === 'object' ? Object.keys(v).map(k => v[k]).find(x => x && x.steeringWheelDisplay !== undefined) : null;
    if (!h) return null;
    const e = h.steeringWheelDisplay, nom = String(e && typeof e === 'object' ? (e.name !== undefined ? e.name : e.value) : e);
    // Etat inconnu (nombre brut) : on suppose affichee, le cote gauche s'efface.
    return !/^(NO_DISPLAY|NOT_DISPLAY|DISPLAY_OFF|OFF|NO_.*|SIGNAL_UNFILLED|INVALID|0|15|255)$/.test(nom);
}
/* Couple au vilebrequin : brut x 0,5 - 1023,5 Nm ; frein moteur = 0. */
function decodeCouple(v) {
    const n = nombre(v && typeof v === 'object' ? v.actualValueTorqueCrankshaft : v);
    return n === null || n < 0 || n >= 4095 ? null : Math.max(0, n * 0.5 - 1023.5);
}
/* Fuseau choisi dans la voiture -> minutes. Seule l'Europe est traitee ; ailleurs, heure du systeme. */
function decodeFuseau(v) {
    const z = v && nombre(v.statusTimeZonesId);
    if (z === null || z === undefined || z < 36 || z > 52) return null;
    return (z < 39 ? 0 : z < 43 ? 60 : 120) + (v.offsetWintertimeSummertimeUTC === 1 ? 60 : 0);
}

/* ---------- mesures dans le temps ---------- */
const AIDE_MS = 3000;          // l'aide disparue, on attend un peu avant de revenir
const NOUVEAU_MS = 20 * 60000; // arret plus long : nouveau trajet
const DEVANT_MS = 1500;        // sans nouvelle mesure, la voiture de devant disparait
const DEVANT_MAX = 80;         // plus loin, elle serait trop petite pour etre lue
function creerGauche() {
    let voie = null, voieAt = -1e12, recues = 0, aide = null, aideAt = -1e12, couple = null, coupleAt = -1e12, fuseau = null, echelle = 250;
    let avant = null, metres = 0, debut = null, dernier = null, brusque = 0, mesure = 0;
    let lisse = { g: null, d: null };
    let devant = null, devantAt = -1e12, finAt = -1e12, devantRecus = 0;
    function placer(m, t) {
        // Une autre voiture (saut) est placee aussitot, sinon le mouvement est adouci.
        devant = m === null ? null : devant === null || t - devantAt > DEVANT_MS || Math.abs(m - devant) > 8 ? m : devant + (m - devant) * 0.4;
        devantAt = t;
    }
    return {
        voie(v, t) {
            const n = decodeVoie(v); recues++;
            if (!n) return;
            voie = n; voieAt = t;
            for (const k of ['g', 'd']) {
                const a = lisse[k], b = n[k];
                lisse[k] = !b ? null : !a || Math.abs(a.y - b.y) > 1.2 ? Object.assign({}, b)
                    : { y: a.y + (b.y - a.y) * 0.35, a: a.a + (b.a - a.a) * 0.3, c: a.c + (b.c - a.c) * 0.2, k: a.k + (b.k - a.k) * 0.2, l: a.l + (b.l - a.l) * 0.2, tirets: b.tirets };
            }
        },
        devant(v, t) { const m = decodeDevant(v); if (m === undefined) return; devantRecus++; if (t - finAt > 900) placer(m, t); },
        devantFin(v, t) { const m = decodeDevantFin(v); if (m === undefined) return; devantRecus++; if (m !== null) finAt = t; if (m !== null || t - finAt < 900) placer(m, t); },
        aide(v, t) { const n = decodeAide(v); if (n === null) return; if (n || aide) aideAt = t; aide = n; },
        couple(v, t) { const n = decodeCouple(v); if (n !== null) { couple = n; coupleAt = t; while (n > echelle) echelle += 50; } },
        fuseau(v) { fuseau = decodeFuseau(v); },
        /* Toutes les 250 ms. Un trou de mesure (> 2 s) n'est jamais comble. */
        suivre(m, t) {
            const kmh = m.speedKmh, dt = avant === null ? 0 : t - avant;
            avant = t;
            if (kmh === null || kmh === undefined) return;
            const roule = kmh > 1;
            if (roule && (debut === null || (dernier !== null && t - dernier > NOUVEAU_MS))) { debut = t; metres = 0; mesure = 0; brusque = 0; }
            if (roule || m.rpm > 300) dernier = t;
            if (!roule || dt <= 0 || dt > 2000) return;
            metres += kmh / 3.6 * dt / 1000;
            const g = m.gforce && m.gforce.total;
            if (g === null || g === undefined) return;
            // Moyenne glissante d'environ deux minutes : 0,12 g et moins = souple, 0,45 g = brusque.
            const k = Math.min(1, dt / Math.min(120000, mesure + dt));
            brusque += (borne((g - 0.12) / 0.33, 0, 1) - brusque) * k; mesure += dt;
        },
        masque: t => aide === true || t - aideAt < AIDE_MS,
        donnees(id, t, langue) {
            const d = { id, langue: langue || 'zh-CN' }, r1 = x => Math.round(x * 10) / 10;
            if (id === 'route') {
                const ok = voie && t - voieAt < 1000, tr = l => l && { y: Math.round(l.y * 50) / 50, a: Math.round(l.a * 500) / 500, c: Math.round(l.c * 1e4) / 1e4, k: Math.round(l.k * 1e5) / 1e5, l: Math.round(l.l), tirets: l.tirets };
                d.g = ok ? tr(lisse.g) : null; d.d = ok ? tr(lisse.d) : null;
                d.devant = devant !== null && t - devantAt < DEVANT_MS && devant <= DEVANT_MAX ? (devant < 20 ? Math.round(devant * 4) / 4 : Math.round(devant)) : null;
            } else if (id === 'trajet') {
                const ms = debut === null ? null : dernier - debut;
                d.min = ms === null ? null : Math.floor(ms / 60000);
                d.km = ms === null ? null : r1(metres / 1000);
                d.moyenne = ms === null || ms < 60000 ? null : Math.round(metres / (ms / 1000) * 3.6);
            } else if (id === 'souplesse') d.note = mesure < 20000 ? null : Math.round(100 * (1 - brusque));
            else if (id === 'horloge') {
                const h = new Date(t);
                const s = fuseau === null ? h.getHours() * 3600 + h.getMinutes() * 60 + h.getSeconds() : ((Math.floor(t / 1000) + fuseau * 60) % 86400 + 86400) % 86400;
                d.s = s % 43200;
            } else if (id === 'couple') { d.nm = couple !== null && t - coupleAt < 2000 ? Math.round(couple) : null; d.max = echelle; }
            return d;
        },
        etat(t) {
            const l = t - voieAt < 1000 && voie ? (voie.g ? 'G' : '-') + (voie.d ? 'D' : '-') : recues ? 'perdues' : 'jamais';
            const v = t - devantAt < DEVANT_MS ? (devant === null ? 'personne' : Math.round(devant) + ' m') : devantRecus ? 'perdue' : 'jamais';
            return 'lignes ' + l + ', devant ' + v + ', aide ' + (aide === null ? 'jamais' : aide ? 'affichée' : 'cachée') + (couple === null ? '' : ', ' + Math.round(couple) + ' Nm');
        }
    };
}

/* ---------- dessin ---------- */
const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [CX + r * Math.cos(a), CY + r * Math.sin(a)]; };
function trait(o, r0, d0, r1, d1, w, c) { const a = pt(r0, d0), b = pt(r1, d1); o.line(a[0], a[1], b[0], b[1], w, c); }
function anneau(o, lut, a0, a1, part) {
    o.arc(CX, CY, R - 4, R - 1.5, a0, a1, draw.alpha(BLANC, 0.2));
    if (!(part > 0)) return;
    const n = Math.max(1, Math.round(part * 36)), fin = (a1 - a0) * part;
    for (let i = 0; i < n; i++) o.arc(CX, CY, R - 7, R, a0 + fin * i / n, a0 + fin * (i + 1) / n + (i < n - 1 ? 0.6 : 0), couleurs.lutHex(lut, (i + 0.5) / n * part));
}
/* L'arriere d'une voiture, en formes simples : x au milieu, y au sol, l en largeur. */
function dessinAuto(o, x, y, l) {
    const P = pts => pts.map(q => [x + q[0] * l, y + q[1] * l]), forme = (c, ...pts) => o.poly(P(pts), c);
    // Quatre points par forme : le moteur de l'ecran central les remplit d'un seul trait, sans couture.
    forme('#000000b8', [-0.56, -0.05], [0.56, -0.05], [0.5, 0.05], [-0.5, 0.05]);                                  // ombre
    for (const c of [-1, 1]) forme('#0b0d11', [c * 0.355 - 0.085, -0.2], [c * 0.355 + 0.085, -0.2], [c * 0.355 + 0.085, 0.01], [c * 0.355 - 0.085, 0.01]);   // roues
    forme('#dfe4ea', [-0.33, -0.75], [0.33, -0.75], [0.46, -0.44], [-0.46, -0.44]);                                // toit
    forme('#1a1f27', [-0.28, -0.7], [0.28, -0.7], [0.37, -0.47], [-0.37, -0.47]);                                  // lunette
    forme('#dfe4ea', [-0.46, -0.47], [0.46, -0.47], [0.5, -0.4], [-0.5, -0.4]);                                    // caisse
    forme('#dfe4ea', [-0.5, -0.41], [0.5, -0.41], [0.5, -0.19], [-0.5, -0.19]);
    forme('#8e97a3', [-0.5, -0.2], [0.5, -0.2], [0.45, -0.08], [-0.45, -0.08]);                                    // bas de caisse
    // Feux dessines, toujours pareils : ils ne disent pas si elle freine.
    for (const c of [-1, 1]) forme('#c5303a', [c * 0.47, -0.39], [c * 0.25, -0.36], [c * 0.25, -0.29], [c * 0.47, -0.28]);
}
function dessinRoute(o, d, lut) {
    const auto = typeof d.devant === 'number';
    if (!d.g && !d.d && !auto) { o.text('aucune ligne en vue', CX, CY + 6, 20, GRIS, { align: 'center' }); return; }
    const HORIZON = 176, RECUL = 6, HAUT = 1440, LARGE = 405;
    const ecart = (l, z) => l.y + l.a * z + l.c * z * z / 2 + l.k * z * z * z / 6;
    const point = (y, z) => [CX - y * LARGE / (z + RECUL), HORIZON + HAUT / (z + RECUL)];
    const tenu = p => p[0] > VUE.x + 5 && p[0] < VUE.x + VUE.w - 5 && p[1] < VUE.y + VUE.h - 3;
    const PAS = 26, z = i => 4 + 56 * Math.pow(i / PAS, 1.7);
    // Chaussee : seulement entre deux lignes reellement vues.
    if (d.g && d.d) for (let i = 0; i < PAS; i++) {
        if (z(i + 1) > Math.min(d.g.l, d.d.l)) break;
        const q = [point(ecart(d.g, z(i)), z(i)), point(ecart(d.d, z(i)), z(i)), point(ecart(d.d, z(i + 1)), z(i + 1)), point(ecart(d.g, z(i + 1)), z(i + 1))];
        if (q.every(tenu)) o.poly(q, draw.alpha(couleurs.lutHex(lut, i / PAS), 0.3 * (1 - i / PAS)));
    }
    for (const l of [d.g, d.d]) if (l) for (let i = 0; i < PAS; i++) {
        if (z(i + 1) > l.l || (l.tirets && Math.floor(z(i) / 4) % 2 === 0)) continue;
        const a = point(ecart(l, z(i)), z(i)), b = point(ecart(l, z(i + 1)), z(i + 1));
        if (tenu(a) && tenu(b)) o.line(a[0], a[1], b[0], b[1], Math.max(1.4, 42 / (z(i) + RECUL)), draw.alpha(BLANC, 1 - 0.75 * i / PAS));
    }
    if (!auto) return;
    // Au milieu de la voie vue ; sans lignes (elles sont cachees dans un bouchon), droit devant.
    const zv = Math.max(d.devant, 5.5), milieu = d.g && d.d ? (ecart(d.g, Math.min(zv, d.g.l)) + ecart(d.d, Math.min(zv, d.d.l))) / 2 : 0;
    const p = point(milieu, zv), l = Math.max(17, 1.85 * LARGE / (zv + RECUL));
    dessinAuto(o, borne(p[0], VUE.x + 6 + l / 2, VUE.x + VUE.w - 6 - l / 2), p[1], l);
}
function vueOps(d, cset) {
    if (!d) return [];
    const o = draw.ops(), brut = o.text, lut = couleurs.makeLUT(couleurs.stopsFor(cset || {}));
    if (d.langue !== 'fr') o.text = (s, x, y, t, c, opt) => brut(require('./langue').traduire(s, d.langue), x, y, t, c, opt);
    const centre = { align: 'center' }, gras = { align: 'center', font: 'bold' };
    if (d.id === 'route') dessinRoute(o, d, lut);
    else if (d.id === 'trajet') {
        const t = d.min === null ? '--' : d.min < 60 ? d.min + ' min' : Math.floor(d.min / 60) + ' h ' + ('0' + d.min % 60).slice(-2);
        o.text(t, CX, 222, 42, BLANC, gras);
        for (let i = 0; i < 24; i++) o.rect(CX - 84 + i * 7, 240, 7, 2, couleurs.lutHex(lut, (i + 0.5) / 24));
        o.text((d.km === null ? '--' : d.km < 100 ? d.km.toFixed(1).replace('.', d.langue !== 'fr' ? '.' : ',') : Math.round(d.km)) + ' km', CX - 48, 272, 22, BLANC, centre);
        o.text((d.moyenne === null ? '--' : d.moyenne) + ' km/h', CX + 48, 272, 22, BLANC, centre);
        o.text('distance', CX - 48, 293, 16, GRIS, centre);
        o.text('moyenne', CX + 48, 293, 16, GRIS, centre);
    } else if (d.id === 'souplesse') {
        anneau(o, lut, 0, 360, d.note === null ? 0 : d.note / 100);
        o.text(d.note === null ? '--' : String(d.note), CX, CY + 12, 48, BLANC, gras);
        o.text('souplesse', CX, CY + 37, 17, GRIS, centre);
    } else if (d.id === 'horloge') {
        for (let i = 0; i < 12; i++) trait(o, i % 3 ? R - 6 : R - 11, i * 30, R, i * 30, i % 3 ? 1.6 : 2.8, draw.alpha(BLANC, i % 3 ? 0.6 : 1));
        trait(o, -10, d.s / 120, 38, d.s / 120, 5, BLANC);
        trait(o, -10, d.s / 10, 56, d.s / 10, 3.2, BLANC);
        const ton = couleurs.lutHex(lut, 0.5);
        trait(o, -15, d.s * 6, 62, d.s * 6, 1.8, ton);
        o.circle(CX, CY, 4.5, ton);
    } else if (d.id === 'couple') {
        anneau(o, lut, -130, 130, d.nm === null ? 0 : borne(d.nm / d.max, 0, 1));
        o.text(d.nm === null ? '--' : String(d.nm), CX, CY + 12, 46, BLANC, gras);
        o.text('Nm', CX, CY + 38, 18, GRIS, centre);
    }
    const z = zone(cset);
    if (z.dx || z.dy) for (const p of o.list) {
        if (p.pts) p.pts = p.pts.map(a => [a[0] + z.dx, a[1] + z.dy]);
        if (p.x !== undefined) { p.x += z.dx; p.y += z.dy; }
        if (p.x1 !== undefined) { p.x1 += z.dx; p.x2 += z.dx; p.y1 += z.dy; p.y2 += z.dy; }
    }
    return o.list;
}

/* ---------- fond ---------- */
let masque = null;
function masqueFond(cadran) {
    const z = ZONES[cadran];
    if (masque && masque.cadran === cadran) return masque;
    masque = creerMasque({ rect: z.calque, plage: z.plage, chiffres: couleurs.CADRANS[cadran].chiffres.filter(c => c[0] < 800), exterieur: z.bord,
        // Fondu vers le bas : la vitesse d'origine commence juste dessous.
        attenue: (x, y) => borne((z.bas - y) / 80, 0, 1), ombre: (x, y) => borne(1.15 - Math.hypot((x - z.dx - CX) / 170, (y - z.dy - CY) / 120), 0, 0.55) });
    masque.cadran = cadran;
    return masque;
}
/* Image carree dont le flou sert de fond : la pochette, ou la palette de la bande. */
function sourceCouleur(cset) {
    const n = 12, lut = couleurs.makeLUT(couleurs.stopsFor(cset)), rgba = Buffer.alloc(n * n * 4, 255);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const c = lut[Math.round(255 * borne(0.55 + 0.45 * (1 - y / (n - 1)) - 0.25 * (1 - x / (n - 1)), 0, 1))], i = (y * n + x) * 4;
        rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2];
    }
    return { id: 'c' + couleurs.cleCouleurs(cset), n, rgba };
}
/* Sous la vitesse (0.15.0) : la meme couleur, en lueur. BMW peut y montrer des
 * symboles : elle reste donc tres transparente (38 % au plus), et s'arrete avant
 * les chiffres du bas, le halo rouge et le panneau de limitation. */
const LUEUR_ALPHA = 97;
let masqueBas = null, cacheBas = { id: null };
function lueurGauche(img, cset) {
    const cadran = cset && cset.cadran === 'std260' ? 'std260' : 'm330', z = ZONES[cadran], r = z.lueur;
    if (!masqueBas || masqueBas.cadran !== cadran) {
        masqueBas = creerMasque({ rect: r, plage: z.plage, chiffres: couleurs.CADRANS[cadran].chiffres.filter(c => c[0] < 800), exterieur: z.bord,
            attenue: (x, y) => Math.min(borne((y - r.y) / 34, 0, 1), borne((r.y + r.h - 10 - y) / 70, 0, 1)), ombre: () => 0 });
        masqueBas.cadran = cadran;
    }
    if (cacheBas.id !== img.id || cacheBas.cadran !== cadran) cacheBas = { id: img.id, cadran, rgba: fondFlou(img, r, masqueBas, true, { lum: 1, alpha: LUEUR_ALPHA }) };
    return cacheBas.rgba;
}
let cache = { id: null, rgba: null };
function fondGauche(img, cset) {
    const cadran = cset && cset.cadran === 'std260' ? 'std260' : 'm330';
    if (cache.id !== img.id || cache.cadran !== cadran) cache = { id: img.id, cadran, rgba: fondFlou(img, ZONES[cadran].calque, masqueFond(cadran), true) };
    return cache.rgba;
}

/* Valeurs d'exemple, pour l'apercu de l'ecran central seulement. */
const EXEMPLES = {
    route: { id: 'route', g: { y: 1.8, a: 0, c: -0.0028, k: 0, l: 60, tirets: false }, d: { y: -1.7, a: 0, c: -0.0028, k: 0, l: 60, tirets: true }, devant: 14 },
    trajet: { id: 'trajet', min: 24, km: 18.4, moyenne: 46 }, souplesse: { id: 'souplesse', note: 82 },
    horloge: { id: 'horloge', s: 36536 }, couple: { id: 'couple', nm: 146, max: 250 }
};
module.exports = { CALQUE, VUE, PLAGE, ZONES, zone, FONDS, VUES, CADENCE, EXEMPLES, decodeVoie, decodeDevant, decodeDevantFin, decodeAide, decodeCouple, decodeFuseau, creerGauche, vueOps, sourceCouleur, fondGauche, lueurGauche, LUEUR_ALPHA };

// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * screens.js - ecran central 1600x520 (0.17.0 : tout le menu a gauche).
 *
 * Un seul chemin : la partie a gauche (Couleur, Gauche, Centre, Droite, Reglages), les
 * sous-menus de Reglages au-dessus des choix, les choix dans un cadre en bas. Le menu
 * ouvert est rempli de la couleur de l'utilisateur ; le choix actif est encadre de blanc.
 * Toucher un cote du compteur dessine ouvre aussi sa partie.
 *
 * composer(etat, image) -> { ops, zones } : le dessin ET les zones tactiles
 * viennent de la meme description, ils ne peuvent pas diverger. image = la
 * pochette en cours, a part car trop lourde pour comparer deux etats.
 * Tout tient dans la zone visible x 24..1540, y 46..506.
 *
 * La voiture agrandit l'ecran de 1,16 : deux rectangles cote a cote y
 * laisseraient un trait sombre. Chaque morceau deborde donc de 1 px sur le
 * suivant, dessine par-dessus.
 */
const draw = require('./draw');
const couleurs = require('./couleurs');
const bande = require('./bande');
const gauche = require('./gauche');
const bc = require('./bc');
const { CHOIX: CENTRES } = require('./centre');
const { traduire, valeurDiag } = require('./langue');

let langue = 'fr';           // posee par composer(), le temps d'un dessin

const W = 1600, H = 520;
const SURE = { x0: 24, y0: 46, x1: 1540, y1: 506 };
const X0 = SURE.x0, X1 = SURE.x1;
const P0 = 270, MIL = (P0 + X1) / 2;        // debut et milieu du cadre des choix, a droite du menu

const C = { fond: '#000000', texte: '#ffffff', doux: '#969ca5', sombre: '#3a3e45', case: '#20242c', bouton: '#1b1f26', cadre: '#14171c', ambre: '#ffc45c', rouge: '#ff7a85' };

// Cles de reglage et paliers identiques a app.json.
const PARAMS = [
    { cle: 'colourThickness', champ: 'thickness', nom: 'Épaisseur', unite: ' px', paliers: [12, 16, 20, 24, 27, 30, 36, 44] },
    { cle: 'colourHalo', champ: 'halo', nom: 'Halo', unite: ' px', paliers: [0, 10, 20, 26, 36, 48] },
    { cle: 'colourIntensity', champ: 'intensity', nom: 'Intensité', unite: ' %', paliers: [40, 55, 65, 75, 85, 100], pct: true },
    { cle: 'colourOffsetX', champ: 'offsetX', nom: 'Gauche-droite', unite: ' px', paliers: [-12, -10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10, 12] },
    { cle: 'colourOffsetY', champ: 'offsetY', nom: 'Haut-bas', unite: ' px', paliers: [-12, -10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10, 12] },
    { cle: 'colourScale', champ: 'scale', nom: 'Taille', unite: ' %', paliers: [97, 98, 99, 100, 101, 102, 103], pct: true }
];
const BASCULES = [
    { cle: 'bcPages', nom: 'Page de droite' },
    { cle: 'bcCycle', nom: 'Palette par BC (2 s)' },
    { cle: 'nightDim', nom: 'Plus douce la nuit' }
];
// Interrupteurs coupes au depart ; les autres sont allumes tant qu'on ne les coupe pas.
const COUPES = ['driveModeAuto', 'bandeVivante', 'moteurFroid'];
/* Couleurs par mode de conduite : modes de core.decodeMode, cle de reglage, choix d'origine. */
const MODES = [
    { cle: 'modeComfort', nom: 'Comfort', modes: ['COMFORT', 'ADAPTIVE'], defaut: 'sunset' },
    { cle: 'modeSport', nom: 'Sport', modes: ['SPORT'], defaut: 'm' },
    { cle: 'modeEco', nom: 'Eco Pro', modes: ['ECO PRO'], defaut: 'ice' }
];
const choixModes = favoris => couleurs.PALETTES.map(p => p.id).concat([0, 1].filter(i => favoris && favoris[i]).map(i => 'fav' + (i + 1)), ['manuel']);
/* La bande vivante sur le compteur dessine : arrondie, pour ne redessiner que si ca se voit. */
const vieEcran = v => v && v.map(q => ({ niveau: Math.round(q.niveau * 40) / 40, reste: Math.round(q.reste * 10) / 10, mel: Math.round(q.mel * 5) / 5, force: q.force > 1.17 ? 1.35 : 1, teinte: q.teinte.map(c => Math.round(c * 5) / 5) }));
const DROITE = [['musique', 'Musique'], ['moteur', 'Huile'], ['temperatures', 'Températures'], ['pneus', 'Pneus'], ['gforce', 'G-force'], ['mode', 'Mode'], ['vide', 'Rien']];
const FONDS = { non: 'Sans fond', pochette: 'Pochette', couleur: 'Ma couleur' };
const valeurParam = (p, cset) => Math.round(p.pct ? cset[p.champ] * 100 : cset[p.champ]);
const palier = (p, cset) => { const v = valeurParam(p, cset); return p.paliers.reduce((m, s, i) => (Math.abs(s - v) < Math.abs(p.paliers[m] - v) ? i : m), 0); };

/* ---------- petits outils ---------- */
const rvb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + [0, 1, 2].map(i => ('0' + Math.round(Math.max(0, Math.min(255, c[i]))).toString(16)).slice(-2)).join('');
const eteint = (c, k) => (k >= 1 ? c : c.length > 7 ? draw.alpha(c.slice(0, 7), parseInt(c.slice(7), 16) / 255 * k) : hex(rvb(c).map(v => v * k)));

function texte(o, s, x, y, taille, couleur, opt) {
    opt = opt || {};
    const police = opt.police || 'label';
    let t = draw.lisible(traduire(s, langue));
    if (opt.max && opt.mini) while (taille > opt.mini && draw.largeur(t, taille, police) > opt.max) taille -= 2;
    if (opt.max) t = draw.tronquer(t, taille, opt.max, police);
    o.text(t, x, y, taille, couleur, { align: opt.align, font: police, spacing: opt.esp });
    o.list[o.list.length - 1].mw = Math.ceil(draw.largeur(t, taille, police) + (opt.esp || 0) * Math.max(0, t.length - 1));
}
/* Coupe entre les mots, sur trois lignes au plus. */
function lignes(s, taille, max) {
    const l = [''];
    for (const mot of draw.lisible(traduire(s, langue)).split(' ')) {
        const essai = l[l.length - 1] ? l[l.length - 1] + ' ' + mot : mot;
        if (draw.largeur(essai, taille) <= max || !l[l.length - 1]) l[l.length - 1] = essai; else l.push(mot);
    }
    return l.slice(0, 3);
}
/* Un mot a toucher : blanc et souligne s'il est choisi, gris sinon. */
function mot(o, s, x, y, taille, choisi, ton, opt) {
    opt = opt || {};
    texte(o, s, x, y, taille, choisi ? C.texte : C.doux, { align: opt.align || 'center', police: choisi ? 'bold' : 'label', max: opt.max });
    if (!choisi) return;
    const w = opt.trait || 48;
    o.rrect(opt.align === 'left' ? x : opt.align === 'right' ? x - w : x - w / 2, y + Math.round(taille * 0.52), w, 4, 2, ton);
}
const zone = (zones, x, y, w, h, a) => zones.push({ x, y, w, h, a });
function interrupteur(o, x, y, on, ton) {
    o.rrect(x, y, 72, 40, 20, on ? ton : C.sombre);
    o.circle(on ? x + 52 : x + 20, y + 20, 16, C.texte);
}
function chevron(o, x, y, c) { o.line(x, y, x + 8, y - 8, 3, c); o.line(x, y, x + 8, y + 8, 3, c); }
function plus(o, x, y, r, c) { o.line(x - r, y, x + r, y, 3, c); o.line(x, y - r, x, y + r, 3, c); }
function note(o, x, y, s, c) {
    o.circle(x - 7 * s, y + 10 * s, 5 * s, c); o.circle(x + 9 * s, y + 7 * s, 5 * s, c);
    o.line(x - 3 * s, y + 10 * s, x - 3 * s, y - 9 * s, 2.5 * s, c); o.line(x + 13 * s, y + 7 * s, x + 13 * s, y - 12 * s, 2.5 * s, c); o.line(x - 3 * s, y - 9 * s, x + 13 * s, y - 12 * s, 3.5 * s, c);
}
/* Repartit une liste sur la largeur du plateau. */
function rang(l, dessine) { const bord = i => Math.round(P0 + (X1 - P0) * i / l.length); l.forEach((x, i) => dessine(x, (bord(i) + bord(i + 1)) / 2, bord(i + 1) - bord(i), bord(i))); }
/* Noir ou blanc : ce qui se lit le mieux sur cette couleur. */
const sur = c => { const v = rvb(c); return 0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2] > 135 ? '#000000' : C.texte; };
/* Un menu : un bouton plein, rempli de la couleur choisie quand il est ouvert. */
function bouton(o, s, x, y, w, h, ouvert, ton, taille, align) {
    o.rrect(x, y, w, h, 12, ouvert ? ton : C.bouton);
    texte(o, s, align === 'left' ? x + 22 : x + w / 2, y + h / 2 + Math.round(taille * 0.35), taille, ouvert ? sur(ton) : C.texte, { align: align || 'center', police: ouvert ? 'bold' : 'label', max: w - 36, mini: 18 });
}
/* Un choix du cadre du bas : encadre de blanc quand il est actif. */
function choix(o, s, cx, p, x, y, h, taille, actif) {
    if (actif) o.srrect(x + 7, y, p - 14, h, 12, 3, C.texte);
    texte(o, s, cx, y + h / 2 + Math.round(taille * 0.35), taille, actif ? C.texte : C.doux, { align: 'center', police: actif ? 'bold' : 'label', max: p - 30, mini: 17 });
}
/* Trait de lumiere aux bouts ronds : une seule operation, au degrade lisse. */
const rampes = {};
function lumiere(o, cx, cy, w, h, cle, lut, k) {
    const id = cle + '|' + k;
    if (!rampes[id]) { const l = lut(); rampes[id] = Array.from({ length: 16 }, (_, i) => eteint(couleurs.lutHex(l, i / 15), k)); }
    o.rampe(Math.round(cx - w / 2), cy - h / 2, w, h, h / 2, rampes[id]);
}

/* ---------- le compteur dessine en grand ---------- */
const S = 0.56, OX = 782 - 965.5 * S, OY = 50 - 43 * S;
const CG = { x: 520, y: 188 }, CD = { x: 1044, y: 188 };   // centre de chaque cote
const lisse = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* La bande, avec son vrai profil : coeur puis halo, du plus profond au bord.
 * La ligne blanche reste a la place d'origine : on voit le calage bouger. */
let memoBande = { cle: '', list: [] };
function arceaux(cset, allume, s, ox, oy, vie) {
    const cle = [couleurs.keyOf(cset), allume, s, ox, oy, JSON.stringify(vie || null)].join('|');
    if (memoBande.cle === cle) return memoBande.list;
    const o = draw.ops(), p = bande.parametres(cset), lut = couleurs.makeLUT(couleurs.stopsFor(cset)), large = p.th + p.halo, N = 14;
    const X = x => Math.round((ox + x * s) * 10) / 10, Y = (y, e) => Math.round(Math.max(SURE.y0 + e / 2, oy + y * s) * 10) / 10;
    if (allume > 0) for (let n = N - 1; n >= 0; n--) {
        const dd = (n + 0.5) * large / N, e = Math.max(2, large / N * s * 1.6);
        const pr = dd < p.th ? 1 - p.pente * lisse(0, p.th, dd) : (1 - p.pente) * (1 - lisse(p.th, large, dd));
        bande.geometrie(cset).arcs.forEach((arc, cote) => { for (let i = 1; i < arc.pts.length; i++) {
            const a = arc.pts[i - 1], b = arc.pts[i], m = (a[2] + b[2]) / 2, q = vie && vie[cote];
            let nx = -(b[1] - a[1]), ny = b[0] - a[0];
            const l = Math.hypot(nx, ny) || 1, sens = nx * (arc.c[0] - a[0]) + ny * (arc.c[1] - a[1]) >= 0 ? 1 : -1;
            nx *= sens * dd / l; ny *= sens * dd / l;
            o.line(X(a[0] + nx), Y(a[1] + ny, e), X(b[0] + nx), Y(b[1] + ny, e), e,
                hex(lut[Math.round(m * 255)].map((v, j) => (q ? v + (q.teinte[j] * 255 - v) * q.mel : v) * Math.min(1, pr * p.intensite * 1.25 * (q ? (m > q.niveau ? q.reste : 1) * q.force : 1)) * allume)));
        } });
    }
    const fixe = couleurs.normalize(Object.assign({}, cset, { offsetX: 0, offsetY: 0, scale: 1 })), trait = eteint('#ebeef2', 0.35 + 0.6 * allume);
    for (const arc of bande.geometrie(fixe).arcs) for (let i = 1; i < arc.pts.length; i++) {
        o.line(X(arc.pts[i - 1][0]), Y(arc.pts[i - 1][1] - 1.5, 2.2), X(arc.pts[i][0]), Y(arc.pts[i][1] - 1.5, 2.2), 2.2, trait);
    }
    memoBande = { cle, list: o.list };
    return o.list;
}
/* La pochette, en cases de 2 px : le moteur de l'ecran central n'accepte pas
 * les images. Cases voisines de meme couleur reunies ; gardee en memoire. */
const memoImage = new Map();
function vignette(o, img, x, y, taille, k) {
    const n = Math.max(1, Math.round(taille / 2)), cle = [img.id, n, k].join('|');
    let cases = memoImage.get(cle);
    if (!cases) {
        const m = img.n, moyenne = (cx, cy) => {
            const s = [0, 0, 0], ax = Math.floor(cx * m / n), bx = Math.max(ax + 1, Math.floor((cx + 1) * m / n)), ay = Math.floor(cy * m / n), by = Math.max(ay + 1, Math.floor((cy + 1) * m / n));
            for (let v = ay; v < by; v++) for (let u = ax; u < bx; u++) for (let j = 0; j < 3; j++) s[j] += img.rgba[(v * m + u) * 4 + j];
            return s.map(v => v / ((bx - ax) * (by - ay)));
        };
        cases = [];
        for (let cy = 0; cy < n; cy++) for (let cx = 0, debut = 0, c = null; cx <= n; cx++) {
            const q = cx < n ? moyenne(cx, cy) : null;
            if (c && q && q.every((v, j) => Math.abs(v - c[j]) <= 5)) continue;
            if (c) cases.push([debut * 2, cy * 2, (cx - debut) * 2 + (cx < n ? 1 : 0), cy < n - 1 ? 3 : 2, hex(c.map(v => v * k))]);
            debut = cx; c = q;
        }
        if (memoImage.size > 5) memoImage.delete(memoImage.keys().next().value);
        memoImage.set(cle, cases);
    }
    x = Math.round(x); y = Math.round(y);
    for (const q of cases) o.rect(x + q[0], y + q[1], q[2], q[3], q[4]);
}
/* Dessin du compteur (1920x720) reduit et pose ici, plus ou moins allume. */
function poser(o, ops, s, ox, oy, k, img) {
    for (const p of ops) {
        if (p.k === 'fond') continue;
        const q = Object.assign({}, p);
        if (q.c) q.c = eteint(q.c, k);
        if (p.pts) q.pts = p.pts.map(a => [ox + a[0] * s, oy + a[1] * s]);
        for (const c of ['x', 'x1', 'x2']) if (p[c] !== undefined) q[c] = ox + p[c] * s;
        for (const c of ['y', 'y1', 'y2']) if (p[c] !== undefined) q[c] = oy + p[c] * s;
        for (const c of ['w', 'h', 'r', 'r0', 'r1', 'size', 'lw', 'total']) if (p[c] !== undefined) q[c] = p[c] * s;
        if (p.k === 'image') { if (img) vignette(o, img, q.x, q.y, p.n * s, k); continue; }
        if (p.k === 'degrade') {
            for (let i = 0; i < 24 && i * q.total / 24 < q.w; i++) {
                const d = i * q.total / 24;
                o.rect(q.x + d, q.y, Math.min(q.total / 24 + 1, q.w - d), Math.max(1, q.h) + 0.6, eteint(couleurs.lutHex(p.lut, (i + 0.5) / 24), k));
            }
            continue;
        }
        if (q.k === 'text') q.mw = Math.ceil(draw.largeur(q.s, q.size, q.font));
        o.list.push(q);
    }
}
const SANS_MESURE = { g: null, d: null, min: null, km: null, moyenne: null, note: null, nm: null, max: 250, s: 0 };
function coteGauche(o, e, k) {
    const vue = e.gaucheVue || 'rien', fond = e.gaucheFond || 'non', Z = gauche.zone(e.cset);
    // Le fond choisi : une lueur douce derriere l'element, aux deux couleurs du vrai fond.
    const teintes = fond === 'couleur' ? e.cset : fond === 'pochette' && e.fondDuo ? couleurs.normalize({ mode: 'duo', duo: e.fondDuo }) : null;
    if (teintes) {
        const lut = couleurs.makeLUT(couleurs.stopsFor(teintes));
        [[CG.x + 6, CG.y - 22, 1], [CG.x - 6, CG.y + 14, 0.6]].forEach(([x, y, part]) => {
            for (let r = 104; r > 14; r -= 6) o.circle(x, y, r, draw.alpha(couleurs.lutHex(lut, part), 0.034 * k));
        });
    }
    if (vue === 'rien') { if (!teintes) texte(o, 'Rien', CG.x, CG.y + 10, 26, eteint(C.doux, Math.max(k, 0.5)), { align: 'center' }); return; }
    const d = Object.assign({}, SANS_MESURE, e.gaucheDonnees && e.gaucheDonnees.id === vue ? e.gaucheDonnees : { id: vue }, { langue });
    poser(o, gauche.vueOps(d, e.cset), 1.02, CG.x - (426 + Z.dx) * 1.02, CG.y - (245 + Z.dy) * 1.02, k);
}
function coteDroit(o, e, k, img) {
    const id = e.droite || 'vide';
    if (id === 'vide') { texte(o, 'Rien', CD.x, CD.y + 10, 26, eteint(C.doux, Math.max(k, 0.5)), { align: 'center' }); return; }
    const d = e.droiteDonnees && e.droiteDonnees.id === id ? Object.assign({}, e.droiteDonnees, { langue }) : bc.pageData(id, {}, { langue });
    const G = bc.ZONES[e.cset.cadran], m = id === 'musique', s = m ? 0.62 : 0.74;
    const cx = m ? G.musique.cx : G.rect.x + G.rect.w / 2, cy = m ? G.musique.image + 151 : G.rect.y + 130;
    poser(o, bc.pageOps(d, e.cset, img), s, CD.x - cx * s, CD.y + 12 - cy * s, k, img);
}
const roue = e => e.page === 'couleurs' && !e.verrou && !e.pochetteAuto && /^(solid|fade)$/.test(e.cset.mode);
/* Le compteur dessine, un peu reduit quand il faut de la place dessous. */
function compteur(oo, zz, e, ton, img) {
    const r = e.page === 'reglages' ? 0.82 : roue(e) ? 0.88 : 1, o = r === 1 ? oo : draw.ops(), zones = [];
    dessinCompteur(o, zones, e, ton, img);
    const px = x => 782 + (x - 782) * r, py = y => 50 + (y - 50) * r;
    if (r !== 1) poser(oo, o.list, r, 782 * (1 - r), 50 * (1 - r), 1);
    for (const z of zones) zone(zz, px(z.x), py(z.y), z.w * r, z.h * r, z.a);
}
function dessinCompteur(o, zones, e, ton, img) {
    const p = e.page, tout = !!e.verrou, k = id => (tout || p === id ? 1 : 0.34), centre = tout || p === 'couleurs' || p === 'reglages' ? 1 : 0.4, milieu = p === 'centre' && !tout;
    for (const q of arceaux(e.cset, !e.actif ? 0 : centre === 1 ? 1 : 0.42, S, OX, OY, e.vie)) o.list.push(q);
    coteGauche(o, e, k('gauche') * (e.actif ? 1 : 0.6));
    coteDroit(o, e, k('droite') * (e.actif ? 1 : 0.6), img);
    // Au centre : le nom, puis Doux ou Flash.
    const blanc = eteint(C.texte, centre), info = message(e);
    if (milieu) dessinCentre(o, e, ton);
    else texte(o, couleurs.themeName(e.cset), 782, 206, 56, blanc, { align: 'center', police: 'light', max: 380, mini: 34 });
    if (info && !milieu) {
        const l = lignes(info.s, 21, 264);
        l.forEach((s, i) => texte(o, s, 782, 142 - (l.length - 1 - i) * 27, 21, info.alerte ? C.ambre : C.doux, { align: 'center', max: 264 }));
    }
    if (!milieu) [['doux', 'Doux', 712], ['flash', 'Flash', 852]].forEach(([id, nom, x]) => {
        const on = e.cset.style === id;
        texte(o, nom, x, 266, 26, on ? blanc : eteint(C.doux, centre < 1 ? 0.6 : 1), { align: 'center', police: on ? 'bold' : 'label' });
        if (on) o.rrect(x - 24, 280, 48, 4, 2, eteint(ton, centre));
        if (!e.verrou) zone(zones, x - 70, 228, 140, 76, { t: 'style', v: id });
    });
    zone(zones, 300, 60, 320, 300, { t: 'page', v: 'gauche' });
    zone(zones, 622, 60, 320, milieu ? 244 : 164, { t: 'page', v: milieu ? 'centre' : 'couleurs' });
    zone(zones, 944, 60, 320, 300, { t: 'page', v: 'droite' });
}
const PARTIES = [['couleurs', 'Couleur'], ['gauche', 'Gauche'], ['centre', 'Centre'], ['droite', 'Droite'], ['reglages', 'Réglages']];
function menu(o, zones, e, ton) {
    PARTIES.forEach(([id, nom], i) => {
        const y = SURE.y0 + i * 93;
        bouton(o, nom, X0, y, 226, 85, e.page === id, ton, 30, 'left');
        zone(zones, X0, y, 226, 88, { t: 'page', v: id });
    });
}
/* Le milieu du compteur, en dessin. Si l'outil n'obeit pas, ce qu'il montre vraiment. */
function dessinCentre(o, e, ton) {
    const c = e.centre || {}, id = !c.souci && c.choix && c.choix !== 'tel' ? c.choix : c.vu, x = 652, y = 118, w = 260, h = 158;
    if (id !== 'carte' && id !== 'virages') {
        texte(o, id === 'origine' ? 'BMW d\'origine' : 'Tel quel', 782, 206, 38, C.texte, { align: 'center', police: 'light', max: 270, mini: 26 });
        return;
    }
    o.rrect(x, y, w, h, 14, '#141920');
    const rue = (x1, y1, x2, y2, l, k) => o.line(x1, y1, x2, y2, l, k);
    rue(x + 14, y + 104, x + w - 14, y + 78, 6, '#2b323c'); rue(x + 58, y + 14, x + 76, y + h - 14, 6, '#2b323c'); rue(x + 206, y + 14, x + 190, y + h - 14, 6, '#2b323c');
    // L'itineraire : tout droit, puis a droite.
    rue(782, y + h - 34, 782, y + 88, 9, ton); rue(782, y + 88, x + w - 22, y + 77, 9, ton);
    o.poly([[782, y + h - 52], [796, y + h - 18], [782, y + h - 26], [768, y + h - 18]], C.texte);
    if (id !== 'virages') return;
    o.rrect(x + 10, y + 10, w - 20, 46, 10, '#05070a');
    rue(x + 34, y + 44, x + 34, y + 28, 5, C.texte); rue(x + 34, y + 28, x + 50, y + 28, 5, C.texte); o.poly([[x + 48, y + 18], [x + 62, y + 28], [x + 48, y + 38]], C.texte);
    texte(o, 'Virage', x + 78, y + 42, 24, C.texte, { police: 'bold', max: 150 });
}
/* Une seule information a la fois, au-dessus du nom : ce qui ne se voit pas ailleurs. */
function message(e) {
    if (e.message) return { s: e.message, alerte: e.alerte };
    if (e.pochetteAuto) return { s: e.duo ? 'Couleurs de la chanson en cours' : e.chanson ? 'Pochette sans couleur vive' : 'Pas encore de pochette' };
    const auto = /^mode conduite (.+)$/.exec(String(e.source));
    return auto ? { s: 'Selon conduite : ' + auto[1] } : null;
}
/* Toujours present, sur toutes les pages : le compteur d'origine d'un appui. */
function origine(o, zones, e, ton) {
    interrupteur(o, X1 - 72, 50, e.actif, ton);
    texte(o, e.actif ? 'Couleurs' : 'Origine', X1 - 88, 78, 24, C.texte, { align: 'right' });
    zone(zones, X1 - 220, 46, 220, 60, { t: 'origine' });
}

/* ---------- plateau du bas ---------- */
function plateauCouleurs(o, zones, e, ton, img) {
    const cset = e.cset, teinte = i => { const c = couleurs.WHEEL[i][1]; return cset.style === 'flash' ? couleurs.vive(c) : c; };
    if (e.pochetteAuto || cset.mode === 'preset' || cset.mode === 'duo') {
        const l = couleurs.PALETTES.map(p => ['preset', p.id, p.name]).concat([['mode', 'pochette', 'Pochette'], ['mode', 'solid', 'Une couleur'], ['mode', 'fade', 'Dégradé']]);
        rang(l, ([t, id, nom], cx, p, x) => {
            const on = t === 'preset' ? !e.pochetteAuto && cset.mode === 'preset' && cset.palette === id : id === 'pochette' && e.pochetteAuto, h = on ? 28 : 18, k = on ? 1 : 0.85;
            if (on) o.srrect(x + 3, 404, p - 6, 98, 12, 3, C.texte);
            if (t === 'preset') lumiere(o, cx, 442, 88, h, id + cset.style, () => couleurs.makeLUT(couleurs.stopsFor({ mode: 'preset', palette: id, style: cset.style })), k);
            else if (id === 'solid') lumiere(o, cx, 442, 88, h, 'roue', () => couleurs.makeLUT(couleurs.WHEEL.slice(0, 23).map((w, i) => [i / 22, w[1]])), k);
            else if (id === 'fade') lumiere(o, cx, 442, 88, h, 'fondu', () => couleurs.makeLUT(couleurs.stopsFor({ mode: 'fade', from: 11, to: 19 })), k);
            else {
                if (img) vignette(o, img, cx - 24, 418, 48, k);
                else {
                    o.rrect(cx - 24, 418, 48, 48, 2, C.case);
                    note(o, cx, 442, 1, C.doux);
                }
            }
            texte(o, nom, cx, 491, 21, on ? C.texte : C.doux, { align: 'center', police: on ? 'bold' : 'label', max: p - 14, mini: 16 });
            zone(zones, x, 400, p, 106, { t, v: id });
        });
        return;
    }
    // Une couleur, ou les deux bouts d'un degrade.
    const fondu = cset.mode === 'fade', p = (X1 - P0) / 12;
    couleurs.WHEEL.forEach((w, i) => {
        const col = i % 12, cy = i < 12 ? 416 : 476, cx = P0 + p * (col + 0.5) - (fondu ? 20 : 0), bas = cset.from === i, haut = fondu && cset.to === i;
        if (bas || haut) { o.circle(cx, cy, 27, fondu && !(bas && e.bout === 'from') && !(haut && e.bout === 'to') ? C.doux : C.texte); o.circle(cx, cy, 24, C.cadre); }
        o.circle(cx, cy, 20, teinte(i));
        if (fondu && (bas || haut)) texte(o, bas && haut ? 'Les deux' : haut ? 'Haut' : 'Bas', cx + 31, cy + 6, 18, C.texte, { police: 'bold', max: 38, mini: 11 });
        zone(zones, P0 + p * col, cy - 30, p, 60, { t: 'pastille', v: i });
    });
    bouton(o, '', P0, 334, 150, 46, false, ton, 24); chevron(o, P0 + 18, 357, C.texte);
    texte(o, 'Presets', P0 + 40, 365, 24, C.texte);
    zone(zones, P0, 326, 150, 59, { t: 'mode', v: 'preset' });
    // Le bout du degrade a changer, dans le meme sens que l'arc : le haut en haut.
    if (fondu) [['to', 'Haut', 1282], ['from', 'Bas', 1414]].forEach(([id, nom, x]) => {
        const on = e.bout === id;
        o.rrect(x, 334, 126, 46, 12, C.bouton);
        if (on) o.srrect(x + 1.5, 335.5, 123, 43, 12, 3, C.texte);
        o.circle(x + 26, 357, 14, teinte(cset[id]));
        texte(o, nom, x + 50, 365, 23, on ? C.texte : C.doux, { police: on ? 'bold' : 'label', max: 70, mini: 17 });
        zone(zones, x, 326, 126, 59, { t: 'bout', v: id });
    });
}
/* Deux favoris : vide, un appui enregistre l'ambiance affichee ; plein, un appui la remet. */
function favoris(o, zones, e, ton) {
    const l = [0, 1].map(i => (e.favoris || [])[i] || null);
    l.forEach((f, i) => {
        const y = 164 + i * 62, on = !!(f && f.actif), blanc = on || e.memo, cx = X1 - 50;
        texte(o, 'Favori ' + (i + 1), X1 - 116, y, 22, blanc ? C.texte : C.doux, { align: 'right', police: blanc ? 'bold' : 'label' });
        if (e.memo) o.srrect(X1 - 98, y - 24, 96, 32, 16, 2.5, C.texte);
        if (!f) { if (!e.memo) o.srrect(X1 - 98, y - 24, 96, 32, 16, 2, C.sombre); plus(o, cx, y - 8, 7, blanc ? C.texte : C.doux); }
        else {
            const h = e.memo ? 18 : on ? 26 : 14, w = e.memo ? 82 : 96;
            if (f.pochette) { o.rrect(X1 - 98, y - 24, 96, 32, 16, C.case); note(o, cx, y - 8, 0.8, blanc ? C.texte : C.doux); }
            else lumiere(o, cx, y - 8, w, h, couleurs.cleCouleurs(f), () => couleurs.makeLUT(couleurs.stopsFor(f)), on || e.memo ? 1 : 0.75);
        }
        zone(zones, 1290, y - 39, 250, 62, { t: 'favori', v: i });
    });
    if (!l[0] && !l[1]) return;
    mot(o, 'Remplacer', X1, 288, 22, !!e.memo, ton, { align: 'right', trait: 44 });
    zone(zones, 1290, 249, 250, 62, { t: 'memo' });
}
function plateauGauche(o, zones, e, ton) {
    const l = gauche.VUES.map(v => ['gaucheVue', v[0], v[1]]).concat(gauche.FONDS.map(f => ['gaucheFond', f[0], FONDS[f[0]]]));
    rang(l, ([cle, id, nom], cx, p, x) => {
        choix(o, nom, cx, p, x, 408, 88, 26, (e[cle] || (cle === 'gaucheVue' ? 'rien' : 'non')) === id);
        zone(zones, x, 410, p, 96, { t: 'gauche', cle, v: id });
    });
    o.rect(P0 + (X1 - P0) * gauche.VUES.length / l.length - 1, 427, 2, 50, C.sombre);
}
/* Trois choix, et une phrase sur ce que l'outil de la carte repond vraiment. */
const SOUCIS = {
    absent: 'Il faut Maps on cluster, dans le Store.', occupe: 'Une autre appli garde la commande de la carte.',
    refuse: 'La voiture refuse l\'accès à la carte.', arrete: 'L\'outil de la carte ne répond pas.', muet: 'L\'outil de la carte ne répond pas.'
};
function phraseCentre(c) {
    if (c.souci) return [SOUCIS[c.souci] || SOUCIS.muet, true];
    if (c.choix === 'tel' || !c.choix) return ['ARCANA ne change rien tant que tu ne choisis pas.', false];
    if (c.vu !== c.choix) return ['Envoi à l\'outil de la carte…', false];
    if (c.choix === 'origine') return ['La carte du téléphone est cachée.', false];
    if (c.choix === 'carte') return ['La carte du téléphone, sans message.', false];
    return [c.permis ? 'Les virages sont dessinés par l\'appli du téléphone.' : 'Virages de l\'outil : pas avec Waze en CarPlay.', false];
}
function plateauCentre(o, zones, e, ton) {
    const c = e.centre || {}, [phrase, alerte] = phraseCentre(c);
    rang(CENTRES, ([id, nom], cx, p, x) => {
        choix(o, nom, cx, p, x, 406, 62, 29, c.choix === id);
        zone(zones, x, 400, p, 76, { t: 'centre', v: id });
    });
    texte(o, phrase, MIL, 495, 21, alerte ? C.ambre : C.doux, { align: 'center' });
}
function plateauDroite(o, zones, e, ton) {
    rang(DROITE, ([id, nom], cx, p, x) => { choix(o, nom, cx, p, x, 408, 88, 26, (e.droite || 'vide') === id); zone(zones, x, 410, p, 96, { t: 'droite', v: id }); });
}
/* Ce que la bande fait en conduite : sept choix, tous coupes au depart. */
const NOMS_CHOIX = { fav1: 'Favori 1', fav2: 'Favori 2', manuel: 'Mes couleurs' };
const signe = (o, cx, dir, c) => (dir < 0 ? o.line(cx - 80, 470, cx - 62, 470, 3, c) : plus(o, cx + 71, 470, 9, c));
function plateauConduite(o, zones, e, ton) {
    const auto = !!e.bascules.driveModeAuto;
    const l = [{ cle: 'bandeVivante', nom: 'Suit l\'aiguille' }, { passage: true, nom: 'Passage de rapport' }, { cle: 'moteurFroid', nom: 'Moteur froid' }, { cle: 'driveModeAuto', nom: 'Couleurs par mode' }].concat(MODES);
    rang(l, (q, cx, p, x) => {
        const m = !!q.modes, ici = m && q.modes.indexOf(e.modeVu) >= 0;
        if (x > P0) o.rect(x, 414, 2, 76, C.sombre);
        texte(o, q.nom, cx, 428, 21, ici ? C.texte : C.doux, { align: 'center', police: ici ? 'bold' : 'label', max: p - 16, mini: 16 });
        if (!m && !q.passage) { interrupteur(o, cx - 36, 450, !!e.bascules[q.cle], ton); zone(zones, x, 400, p, 106, { t: 'bascule', cle: q.cle }); return; }
        if (q.passage) {
            texte(o, e.passage ? String(e.passage) : 'Non', cx, 480, 31, C.texte, { align: 'center', police: 'bold', max: 100 });
            signe(o, cx, -1, C.texte); signe(o, cx, 1, C.texte);
        } else {
            const v = ((e.modes || []).find(c => c[0] === q.cle) || [0, q.defaut])[1], pal = couleurs.PALETTES.find(c => c.id === v), f = v === 'manuel' ? e.mienne : /^fav/.test(v) ? (e.favoris || [])[Number(v[3]) - 1] : null;
            const c = pal ? { mode: 'preset', palette: v, style: e.cset.style } : f || e.cset;
            lumiere(o, cx, 456, 86, auto ? 24 : 12, 'md' + couleurs.cleCouleurs(c), () => couleurs.makeLUT(couleurs.stopsFor(c)), auto ? 1 : 0.5);
            texte(o, pal ? pal.name : NOMS_CHOIX[v], cx, 493, 20, auto ? C.texte : C.doux, { align: 'center', police: auto && ici ? 'bold' : 'label', max: p - 40, mini: 15 });
            chevron(o, cx - 75, 456, auto ? C.texte : C.doux); o.line(cx + 75, 456, cx + 67, 448, 3, auto ? C.texte : C.doux); o.line(cx + 75, 456, cx + 67, 464, 3, auto ? C.texte : C.doux);
        }
        [-1, 1].forEach(dir => zone(zones, dir < 0 ? x : cx, 400, p / 2, 106, q.passage ? { t: 'passage', dir } : { t: 'modeCouleur', cle: q.cle, dir }));
    });
}
function plateauReglages(o, zones, e, ton) {
    if (e.sous === 'conduite') { plateauConduite(o, zones, e, ton); return; }
    if (e.sous === 'options') {
        rang(BASCULES.concat([{ langue: true, nom: 'Langue' }]), (b, cx, p, x) => {
            if (x > P0) o.rect(x, 414, 2, 76, C.sombre);
            texte(o, b.nom, cx, 428, 21, C.doux, { align: 'center', max: p - 16 });
            if (b.langue) texte(o, langue === 'zh-CN' ? '简体中文' : langue === 'en' ? 'English' : 'Français', cx, 480, 30, C.texte, { align: 'center', police: 'bold' });
            else interrupteur(o, cx - 36, 450, !!e.bascules[b.cle], ton);
            zone(zones, x, 400, p, 106, b.langue ? { t: 'langue' } : { t: 'bascule', cle: b.cle });
        });
        return;
    }
    rang(PARAMS.concat([null]), (q, cx, p, x) => {
        if (!q) { texte(o, 'Recentrer', cx, 471, 25, C.texte, { align: 'center', max: p - 16 }); zone(zones, x + 6, 408, p - 6, 98, { t: 'recentrer' }); o.rect(x, 414, 2, 76, C.sombre); return; }
        if (x > P0) o.rect(x, 414, 2, 76, C.sombre);
        const i = palier(q, e.cset);
        texte(o, q.nom, cx, 428, 21, C.doux, { align: 'center', max: p - 12 });
        texte(o, valeurParam(q, e.cset) + q.unite, cx, 480, 31, C.texte, { align: 'center', police: 'bold', max: 100 });
        o.line(cx - 80, 470, cx - 62, 470, 3, i > 0 ? C.texte : C.sombre);
        plus(o, cx + 71, 470, 9, i < q.paliers.length - 1 ? C.texte : C.sombre);
        zone(zones, x, 408, p / 2 - 32, 98, { t: 'pas', cle: q.cle, dir: -1 });
        zone(zones, cx + 32, 408, p / 2 - 32, 98, { t: 'pas', cle: q.cle, dir: 1 });
    });
}
function sousMenu(o, zones, e, ton) {
    const l = e.verrou ? [['diag', 'Diagnostic']] : [['bande', 'Bande'], ['conduite', 'Conduite'], ['options', 'Options'], ['cadran', 'Compteur ' + (e.cset.cadran === 'std260' ? '260' : '330')], ['diag', 'Diagnostic']];
    l.forEach(([id, nom], i) => {
        const w = (X1 - P0 + 8) / 5, x = e.verrou ? X1 - w + 8 : P0 + i * w;
        bouton(o, nom, x, 341, w - 8, 46, (e.sous || 'bande') === id && !e.verrou, ton, 24);
        zone(zones, x, 337, w - 8, 58, id === 'bande' || id === 'options' || id === 'conduite' ? { t: 'sous', v: id } : { t: 'page', v: id });
    });
}
/* En roulant, ou vitesse inconnue : les choix laissent la place a une phrase. */
function pause(o, e, y, cx) {
    cx = cx || 782;
    o.srrect(cx - 13, y - 41, 26, 28, 8, 3, C.ambre); o.rrect(cx - 19, y - 27, 38, 26, 6, C.ambre);
    texte(o, 'En pause', cx, y + 29, 28, C.texte, { align: 'center', police: 'bold' });
    texte(o, /inconnue/.test(e.verrou) ? 'Vitesse inconnue : rien ne change par prudence.' : 'Les réglages reviennent à l\'arrêt.', cx, y + 54, 20, C.doux, { align: 'center' });
}

/* ---------- pages plein ecran ---------- */
function retour(o, zones) {
    chevron(o, X0 + 2, 72, C.doux);
    texte(o, 'Réglages', X0 + 22, 80, 24, C.doux);
    zone(zones, X0, 46, 200, 62, { t: 'page', v: 'reglages' });
}
/* Choix du compteur : au premier lancement, puis dans Reglages. */
function pageCadran(o, zones, e, ton) {
    if (e.cadran) { retour(o, zones); origine(o, zones, e, ton); }
    else {
        texte(o, 'ARCANA', X0, 78, 22, C.doux, { police: 'bold', esp: 5 });
        texte(o, langue === 'fr' ? '简体中文' : langue === 'en' ? 'Français' : 'English', X1, 78, 24, C.doux, { align: 'right' });
        zone(zones, X1 - 160, 46, 160, 60, { t: 'langue' });
    }
    texte(o, 'Quel compteur as-tu ?', 782, 92, 44, C.texte, { align: 'center', police: 'light' });
    texte(o, 'Regarde le dernier chiffre, tout en haut de l\'arc de gauche.', 782, 128, 22, C.doux, { align: 'center' });
    if (e.verrou) { pause(o, e, 300); return; }
    [['m330', '330', '8', 'Style M ou Alpina', 403], ['std260', '260', '7', 'F40 de série, à vérifier', 1161]].forEach(([id, a, b, nom, cx]) => {
        const s = 0.4, cs = couleurs.normalize(Object.assign({}, e.cset, { cadran: id, offsetX: 0, offsetY: 0, scale: 1 })), choisi = e.cadran === id;
        for (const q of arceaux(cs, e.cadran && !choisi ? 0.45 : 1, s, cx - 965.5 * s, 164 - 43 * s)) o.list.push(q);
        // Le maximum de chaque echelle, a sa place : en haut de l'arc.
        texte(o, a, cx - 134, 212, 36, C.texte, { align: 'center', police: 'bold' });
        texte(o, b, cx + 112, 212, 36, C.texte, { align: 'center', police: 'bold' });
        mot(o, 'Jusqu\'à ' + a, cx, 318, 36, choisi, ton, { trait: 60 });
        texte(o, nom, cx, 470, 24, choisi ? C.texte : C.doux, { align: 'center' });
        zone(zones, cx - 360, 146, 720, 360, { t: 'cadran', v: id });
    });
}
/* Diagnostic : [libelle, valeur, alerte]. */
function pageDiag(o, zones, e, ton) {
    retour(o, zones); origine(o, zones, e, ton);
    const liste = e.signaux || e.lecture;
    texte(o, e.lecture ? 'Réglage du compteur' : e.signaux ? 'Signaux radio' : 'Diagnostic', 782, 88, 44, C.texte, { align: 'center', police: 'light' });
    if (!e.verrou) {
        texte(o, liste ? 'Diagnostic' : 'Signaux radio', X1, 498, 22, C.texte, { align: 'right' });
        zone(zones, X1 - 220, 446, 220, 60, { t: e.lecture ? 'lecture' : 'signaux' });
        if (!e.signaux) {
            texte(o, e.lecture ? 'Relire' : 'Compteur', X1 - 260, 498, 22, C.texte, { align: 'right' });
            zone(zones, X1 - 450, 446, 220, 60, { t: e.lecture ? 'relire' : 'lecture' });
        }
    }
    if (liste) {
        const vx = e.lecture ? 300 : 512;
        (e.diag || []).slice(0, 12).forEach(([nom, valeur], i) => {
            texte(o, nom, X0, 138 + i * 27, 18, C.doux, { max: 500 });
            texte(o, e.lecture ? valeurDiag(valeur, langue) : valeur, X0 + vx, 138 + i * 27, 18, C.texte, { max: 1492 - vx });
        });
        texte(o, e.lecture ? 'Lecture seule : rien n\'est modifié. Aucun VIN demandé.' : 'Noms de signaux seulement, rien de personnel.', X0, 498, 19, C.doux);
        return;
    }
    (e.diag || []).slice(0, 24).forEach(([nom, valeur, alerte], i) => {
        const x = i < 12 ? X0 : 790, y = 140 + (i % 12) * 29.5;
        texte(o, nom, x, y, 19, C.doux, { max: 184 });
        texte(o, valeurDiag(valeur, langue), x + 192, y, 20, alerte ? C.rouge : C.texte, { max: 548 });
    });
    texte(o, 'Une photo de cet écran suffit. Aucun VIN, rien n\'est envoyé.', X0, 498, 19, C.doux);
}

function composer(e, img) {
    langue = e.langue || 'zh-CN';
    const o = draw.ops(), zones = [], ton = couleurs.lutHex(couleurs.makeLUT(couleurs.stopsFor(e.cset)), 0.55);
    img = img && img.rgba && img.n ? img : null;
    o.rect(0, 0, W, H, C.fond);
    if (e.page === 'cadran') pageCadran(o, zones, e, ton);
    else if (e.page === 'diag') pageDiag(o, zones, e, ton);
    else {
        menu(o, zones, e, ton);
        compteur(o, zones, e, ton, img);
        // Les choix, dans un cadre a part ; plus haut pour les deux rangees de couleurs.
        if (roue(e)) o.rrect(P0, 386, X1 - P0, 120, 16, C.cadre); else o.rrect(P0, 399, X1 - P0, 107, 16, C.cadre);
        origine(o, zones, e, ton);
        if (e.page === 'reglages') sousMenu(o, zones, e, ton);
        if (e.verrou) pause(o, e, 446, MIL);
        else if (e.page === 'gauche') plateauGauche(o, zones, e, ton);
        else if (e.page === 'centre') plateauCentre(o, zones, e, ton);
        else if (e.page === 'droite') plateauDroite(o, zones, e, ton);
        else if (e.page === 'reglages') plateauReglages(o, zones, e, ton);
        else { plateauCouleurs(o, zones, e, ton, img); favoris(o, zones, e, ton); }
    }
    // Anneau du controleur iDrive (Suivant).
    const z = e.focus === null || e.focus === undefined ? null : focusables(zones, e.page)[e.focus];
    if (z) {
        const x = Math.max(X0 + 2, z.x + 1), y = Math.max(SURE.y0 + 2, z.y + 1);
        o.srrect(x, y, Math.min(X1 - 2, z.x + z.w - 1) - x, Math.min(SURE.y1 - 2, z.y + z.h - 1) - y, 14, 3, C.texte);
    }
    return { ops: o.list, zones };
}
// Ordre du controleur : les choix de la page, puis la partie suivante du compteur.
const TOUR = ['gauche', 'couleurs', 'centre', 'droite', 'reglages'];
function focusables(zones, page) {
    const contenu = zones.filter(z => /^(preset|pastille|gauche|droite|centre)$/.test(z.a.t) || (z.a.t === 'mode' && z.a.v === 'pochette') || (z.a.t === 'pas' && z.a.dir > 0));
    const n = TOUR.indexOf(page), suite = zones.find(z => z.a.t === 'page' && (n < 0 || z.a.v === TOUR[(n + 1) % TOUR.length]));
    return suite ? contenu.concat([suite]) : contenu;
}
/* Ce que la molette de la console parcourt, dans l'ordre : le menu de gauche, les
 * sous-menus, les choix du cadre, puis le reste. Un cote du compteur dessine fait
 * la meme chose que son menu : il reste touchable au doigt, sans etre repete ici. */
function cibles(zones, page) {
    const vus = {}, plein = page === 'diag' || page === 'cadran';
    const rang = z => (plein ? (z.a.t === 'origine' ? 9 : 1) : z.x < P0 - 4 ? 0 : z.y >= 320 && z.y < 396 ? 1 : z.y >= 396 || z.a.t === 'pastille' ? 2 : z.a.t === 'style' ? 3 : z.a.t === 'origine' ? 5 : 4);
    return zones.map((z, i) => ({ z, i, r: rang(z), cle: JSON.stringify(z.a) }))
        .filter(q => (plein || q.r !== 4 || q.z.a.t !== 'page'))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .filter(q => (vus[q.cle] ? false : (vus[q.cle] = true)))
        .map(q => ({ x: q.z.x, y: q.z.y, w: q.z.w, h: q.z.h, a: q.z.a, cle: q.cle }));
}
function toucher(zones, x, y) {
    const z = zones.find(q => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    return z ? z.a : null;
}

module.exports = { W, H, SURE, C, PARAMS, BASCULES, COUPES, MODES, choixModes, vieEcran, DROITE, valeurParam, palier, composer, focusables, cibles, toucher };

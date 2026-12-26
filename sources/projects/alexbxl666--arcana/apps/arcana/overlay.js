// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * overlay.js - affichage compteur, par reconciliation.
 *
 * Toutes les 100 ms : "ce qui doit etre a l'ecran" est compare a "ce qui
 * a ete envoye", et seule la difference part. Il n'y a donc ni file de
 * frames, ni drapeau qui puisse mentir.
 *
 * Regles fail-safe :
 *  - "visibles" est la seule verite sur ce qui est affiche ; cacher
 *    envoie set 0 pour chacune de ces references, toujours ;
 *  - une reference n'est JAMAIS reutilisee : une erreur en retard ne
 *    peut pas condamner un layer neuf ;
 *  - un layer n'est montre qu'apres tout son contenu et 300 ms sans refus ;
 *  - coupure du service : tout est oublie, rien ne reapparait seul ;
 *  - la page BC est independante : son refus ne touche jamais la bande ;
 *  - reprises bornees : shader fin -> shader compact -> tuiles -> compteur
 *    d'origine (un refus de compilation saute directement aux tuiles).
 */
const couleurs = require('./couleurs');
const bande = require('./bande');
const bc = require('./bc');
const gauche = require('./gauche');
const draw = require('./draw');
const vie = require('./vie');
const { ClusterClient } = require('./cluster_client');

const TICK_MS = 100;
const WATCHDOG_MS = 2500;
const ACCEPT_MS = 300;
const K_EFFET = 16;                    // rectangles vises en shader
const K_IMAGE = 28;                    // tuiles visees en repli
const PLANS = [                        // du meilleur au plus prudent
    { mode: 'shader', nom: 'shader', k: K_EFFET, lim: bande.FIN, fs: bande.SHADER },
    { mode: 'shader', nom: 'shader compact', k: 4, lim: bande.COMPACT, fs: bande.SHADER_COMPACT },
    { mode: 'tuiles', nom: 'tuiles', k: K_IMAGE },
    { mode: 'tuiles', nom: 'tuiles compactes', k: 12 }
];
const BUDGET_IMAGE = 3 * 1024 * 1024; // octets du plafond partage, hors page BC
const REPRISES_IMAGE = [5000, 15000, 60000];
const MAX_INCIDENTS = 5;
const MAX_CALQUES = 62;
const MAX_ERREURS = 5;

const FONDU_MS = 500;                  // changement de couleur ou d'intensite
const OUVERTURE_MS = 900;              // premiere apparition, du bas vers le haut
const ANIM_MS = 40;
const VIE_MS = 50;                     // bande vivante : 20 fois par seconde, seulement si l'option est active

const cleParametres = p => [p.th, p.halo, p.intensite, p.pente, p.couvre].join('|');
const doux = k => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };

function loadCanvas() {
    try { return require('./kit/canvas').Canvas; } catch (e) { return null; }
}

function startOverlay(opts) {
    const log = opts.log || { info() {}, warn() {} };
    const now = opts.now || Date.now;
    const client = opts.client || new ClusterClient('arcana');
    const Canvas = opts.Canvas || loadCanvas();
    const bcActif = opts.bcEnabled || (() => false);
    const getDim = opts.getDim || (() => 1);          // attenuation de nuit, 1 = aucune
    const getVie = opts.getVie || (() => null);       // les deux arcs, voir vie.js
    const getPochette = opts.getPochette || (() => null);
    // Minuteries injectables pour les tests hors voiture.
    const chaque = opts.setInterval || setInterval, stopper = opts.clearInterval || clearInterval;

    let courante = null, suivante = null;   // bande affichee / bande en preparation
    let palette = { cle: null, lut: null, no: 0 };    // palette visee
    let fondu = null;                       // { de, t0 } pendant un changement de couleur
    let intensite = null;                   // { de, a, t0, v }
    let ouverture = null, dejaOuverte = false;   // instant de la premiere apparition
    let timerVie = null, arcsVie = null;
    let timerAnim = null, anime = null;     // anime : dernieres valeurs animees de la bande
    const visibles = new Set(), zones = [];
    let refSuivante = 1;
    let plan = 0, quarantaine = false, arret = null;
    let echecsImage = 0, incidents = 0, repriseA = 0;
    let stopped = false, dernierTickOk = 0, erreurs = 0, raison = '';
    const diag = { frames: 0, hideCount: 0, showCount: 0, watchdogTrips: 0, lastAlert: '', dernierEnvoi: 0, source: '' };

    /* ---------- primitives ---------- */
    function montrer(ref) {
        if (visibles.has(ref)) return;
        if (client.send({ op: 'set', ref, visible: 1 })) visibles.add(ref);
    }
    function masquer(ref) {
        if (!visibles.delete(ref)) return;
        client.send({ op: 'set', ref, visible: 0 });
    }
    function toutCacher(pourquoi) {
        if (visibles.size) { diag.hideCount++; log.info('overlay cache : ' + pourquoi); }
        for (const ref of [...visibles]) masquer(ref);
        raison = pourquoi;
    }
    function lacher(b) {
        if (!b) return;
        for (const l of b.layers) { masquer(l.ref); client.send({ op: 'drop', ref: l.ref }); }
    }
    function lacherBande() { lacher(courante); lacher(suivante); courante = suivante = null; }
    function lacherPage() { zones.forEach(z => z.lacher()); }
    function oublier() {      // coupure : le service a tout efface
        visibles.clear(); courante = suivante = null; fondu = null;
        zones.forEach(z => z.oublier());
    }

    /* ---------- construction d'une bande ---------- */
    /* Valeurs animees a l'instant t : couleurs, intensite, apparition.
     * Repli en tuiles : aucune animation, chaque image couterait trop. */
    function animer(cset, t) {
        const vivant = PLANS[plan].mode === 'shader' && visibles.size > 0;
        const cle = couleurs.cleCouleurs(cset);
        let lut = palette.lut;
        if (cle !== palette.cle) {
            const vieux = lut && fondu ? couleurs.melangeLUT(fondu.de, lut, doux((t - fondu.t0) / FONDU_MS)) : lut;
            palette = { cle, lut: couleurs.makeLUT(couleurs.stopsFor(cset)), no: palette.no + 1 };
            fondu = vivant && vieux ? { de: vieux, t0: t } : null;
            lut = palette.lut;
        }
        let etape = palette.no;
        if (fondu) {
            const k = (t - fondu.t0) / FONDU_MS;
            if (k >= 1 || k < 0 || !vivant) fondu = null;
            else { lut = couleurs.melangeLUT(fondu.de, palette.lut, doux(k)); etape = palette.no + ':' + Math.floor(t - fondu.t0); }
        }
        const p = bande.parametres(cset), but = Math.round(p.intensite * Math.min(1, Math.max(0.2, getDim())) * 1000) / 1000;
        if (!intensite || !vivant) intensite = { de: but, a: but, t0: t, v: but };
        else if (but !== intensite.a) intensite = { de: intensite.v, a: but, t0: t, v: intensite.v };
        const ki = (t - intensite.t0) / FONDU_MS;
        intensite.v = ki >= 1 || ki < 0 ? intensite.a : intensite.de + (intensite.a - intensite.de) * doux(ki);
        p.intensite = Math.round(intensite.v * 1000) / 1000;
        let ouvert = 1;
        if (!dejaOuverte && PLANS[plan].mode === 'shader') {
            ouvert = ouverture === null ? 0 : Math.round(doux((t - ouverture) / OUVERTURE_MS) * 1000) / 1000;
            if (ouvert >= 1) dejaOuverte = true;
        }
        rythme(!!fondu || intensite.v !== intensite.a || (!dejaOuverte && ouverture !== null));
        return { lut, cleLut: String(etape), p, ouvert };
    }
    // Pas de 40 ms pendant une animation, 100 ms le reste du temps.
    function rythme(rapide) {
        if (rapide && !timerAnim && !stopped) timerAnim = chaque(() => tick(), ANIM_MS);
        else if (!rapide && timerAnim) { stopper(timerAnim); timerAnim = null; }
    }

    function construire(cset, p, t) {
        const g = bande.geometrie(cset), essai = PLANS[plan], mode = essai.mode;
        const tuiles = mode === 'shader' ? bande.decouper(g, p, essai.k, essai.lim) : bande.tuilesImage(g, p, essai.k);
        if (mode === 'tuiles' && bande.octets(tuiles) > BUDGET_IMAGE) throw new Error('repli hors budget');
        // En repli, les texels sont deja calcules avec ces parametres.
        const initial = mode === 'tuiles' ? cleParametres(p) : null;
        const layers = tuiles.map(tu => ({ ref: refSuivante++, t: tu, geo: false, lut: null, param: initial, ouvert: null, vie: null, teinte: null }));
        for (const l of layers) {
            const m = { op: 'layer', ref: l.ref, target: 'panel', kind: mode === 'shader' ? 'effect' : 'image',
                'class': 'content', z: 10, x: l.t.x, y: l.t.y, w: l.t.w, h: l.t.h, visible: 0, exclusive: 0, contend: 0 };
            if (mode === 'shader') m.fs = essai.fs;
            else Object.assign(m, { iw: l.t.w, ih: l.t.h, opacity: 1, fps: 5, sampling: 'nearest' });
            client.send(m);
        }
        return { mode, nom: essai.nom, lim: essai.lim, g, p, cset, cle: bande.cleGeometrie(cset), layers,
            declareeA: t, octets: mode === 'tuiles' ? bande.octets(tuiles) : 0 };
    }

    /* Niveau, teinte et force d'un rectangle (vie.js). Envoyes seulement s'ils changent. */
    function poserVie(b, l) {
        const P = b.g.arcs[l.t.arc].pts, q = vie.pourTuile(arcsVie ? arcsVie[l.t.arc] : vie.REPOS, P[l.t.premier][2], P[l.t.premier + l.t.n][2]);
        const v = bande.texte(q.vie), c = bande.texte(q.teinte), u = (nom, x) => client.send({ op: 'uniform', ref: l.ref, name: nom, type: bande.TYPES[nom], v: x });
        // Couleur de melange d'abord : jamais une image avec l'ancienne.
        if (l.teinte !== c && (l.teinte === null || q.vie[2] > 0)) { if (!u('uTeinteV', c)) return false; l.teinte = c; }
        if (l.vie !== v) { if (!u('uVie', v)) return false; l.vie = v; }
        return true;
    }
    function rythmeVie(actif) {
        if (actif && !timerVie && !stopped) timerVie = chaque(battreVie, VIE_MS);
        else if (!actif && timerVie) { stopper(timerVie); timerVie = null; }
    }
    /* Entre deux tours de boucle : rien d'autre que ces deux valeurs. */
    function battreVie() {
        if (stopped || quarantaine || !client.ready || !visibles.size || client.busy()) return;
        try {
            arcsVie = getVie(now());
            for (const b of [courante, suivante]) if (b && b.mode === 'shader') for (const l of b.layers) if (l.vie !== null && !poserVie(b, l)) return;
        } catch (e) { arcsVie = null; diag.lastAlert = 'vie : ' + (e && e.message || e); }
    }

    /* Envoie ce qui manque a une bande. true quand tout est a jour. */
    function alimenter(b, a) {
        const p = a.p, lut = a.lut, cleLut = a.cleLut, cleParam = cleParametres(p), shader = b.mode === 'shader';
        for (const l of b.layers) {
            if (shader && l.vie === null && (client.busy() || !poserVie(b, l))) return false;
            if (l.lut === cleLut && l.param === cleParam && (!shader || l.ouvert === a.ouvert)) continue;
            if (client.busy()) return false;
            if (b.mode === 'shader') {
                const u = nom => client.send({ op: 'uniform', ref: l.ref, name: nom, type: bande.TYPES[nom], v: bande.texte(bande.uniforme(nom, b.g, p, l.t, lut, b.lim, a.ouvert)) });
                if (!l.geo) { if (!bande.UNI_GEOMETRIE.every(u)) return false; l.geo = true; }
                if (l.param !== cleParam && (!u('uParam') || !u('uStyle'))) return false;
                if (l.ouvert !== a.ouvert) { if (!u('uOuvert')) return false; l.ouvert = a.ouvert; }
                if (l.lut !== cleLut && !u('uLut')) return false;
            } else {
                // L'intensite modifie l'alpha : recalcul des texels de cette tuile.
                if (l.param !== cleParam) { Object.assign(l.t, bande.rasteriser(b.g, p, l.t)); l.param = cleParam; l.lut = null; }
                if (!client.frame(l.ref, [{ x: 0, y: 0, w: l.t.w, h: l.t.h }], bande.colorer(l.t, lut))) return false;
            }
            l.lut = cleLut; l.param = cleParam;
            diag.frames++; diag.dernierEnvoi = now();
        }
        return true;
    }

    /* ---------- bande ---------- */
    function reconcilierBande(cset, model, source, t) {
        // En roulant, seules les couleurs automatiques (mode de conduite, pochette) peuvent changer.
        if (courante && model.moving && !/^(mode conduite|pochette)/.test(String(source))) {
            // Sauf l'anneau du 260 : si les chiffres ne peuvent plus etre teintes, il redevient d'origine aussitot.
            cset = cset.couvre === courante.cset.couvre ? courante.cset : couleurs.normalize(Object.assign({}, courante.cset, { couvre: cset.couvre }));
        }
        const cle = bande.cleGeometrie(cset);
        if (arret && arret !== cle) arret = null;           // nouveau reglage : nouvel essai
        if (arret) { raison = 'bande arretee apres refus repetes'; return; }

        const cible = suivante || courante;
        if (!cible || cible.cle !== cle) {
            if (t < repriseA) return;
            lacher(suivante); suivante = null;
            // Shader (0 octet) : l'ancienne bande reste jusqu'a ce que la neuve soit prete.
            if (PLANS[plan].mode === 'tuiles') lacherBande();
            suivante = construire(cset, bande.parametres(cset), t);
        }
        const b = suivante || courante;
        anime = animer(cset, t);
        if (!alimenter(b, anime) || t - b.declareeA < ACCEPT_MS) return;
        b.cset = cset;
        const neufs = b.layers.filter(l => !visibles.has(l.ref));
        if (neufs.length) { diag.showCount++; raison = ''; }
        for (const l of neufs) montrer(l.ref);
        if (ouverture === null && visibles.size) { ouverture = t; if (b.mode === 'shader') rythme(true); else dejaOuverte = true; }
        if (b === suivante) { lacher(courante); courante = suivante; suivante = null; }
        if (t - b.declareeA > 10000) { incidents = 0; echecsImage = 0; }
    }

    /* ---------- images : page de droite, fond et element de gauche ---------- */
    /* Trois zones independantes : l'une peut echouer sans toucher aux autres,
     * ni a la bande. ops(donnees, cset) -> operations draw.js.
     * rects : la place du calque sur chaque compteur (330 et 260). */
    function creerZone(rects, plan, ops, suitPalette) {
        const e = { ref: null, sig: null, declareeA: 0, echecs: 0, repriseA: 0 };
        let r = rects.m330, toile = null, pixels = null;
        const vider = () => { e.ref = null; e.sig = null; pixels = null; };
        function dessiner(donnees, cset) {
            if (!toile) toile = new Canvas(r.w, r.h);
            toile.clear([0, 0, 0, 0]);
            draw.replayKit(toile, ops(donnees, cset), -r.x, -r.y);
            return Buffer.from(Buffer.from(toile.d.buffer, toile.d.byteOffset, toile.d.byteLength));
        }
        /* Seul le rectangle qui a change part : une seconde de musique ne
         * coute que la barre de progression. */
        function envoyer(px) {
            let x0 = 0, y0 = 0, x1 = r.w, y1 = r.h;
            if (pixels && pixels.length === px.length) {
                const ligne = r.w * 4;
                const pareil = y => px.compare(pixels, y * ligne, (y + 1) * ligne, y * ligne, (y + 1) * ligne) === 0;
                while (y0 < r.h && pareil(y0)) y0++;
                if (y0 === r.h) return true;                       // rien de visible n'a change
                while (pareil(y1 - 1)) y1--;
                x0 = r.w; x1 = 0;
                for (let y = y0; y < y1; y++) for (let x = 0; x < r.w; x++) {
                    const i = (y * r.w + x) * 4;
                    if (px.readUInt32LE(i) !== pixels.readUInt32LE(i)) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; }
                }
            }
            const w = x1 - x0, h = y1 - y0, bout = Buffer.alloc(w * h * 4);
            for (let y = 0; y < h; y++) px.copy(bout, y * w * 4, ((y0 + y) * r.w + x0) * 4, ((y0 + y) * r.w + x1) * 4);
            if (!client.frame(e.ref, [{ x: x0, y: y0, w, h }], bout)) return false;
            pixels = px; diag.frames++;
            return true;
        }
        return {
            ref: () => e.ref,
            octets: () => (e.ref !== null ? r.w * r.h * 8 : 0),
            oublier: vider,
            refus() { visibles.delete(e.ref); vider(); e.echecs++; e.repriseA = now() + 30000; },
            lacher() {
                if (e.ref !== null) { masquer(e.ref); client.send({ op: 'drop', ref: e.ref }); }
                vider();
            },
            reconcilier(actif, donnees, cle, cset, t) {
                if (!actif || !Canvas) { this.lacher(); return; }
                const place = rects[cset.cadran] || rects.m330;
                if (place !== r) { this.lacher(); r = place; toile = null; }      // autre compteur : autre calque
                if (e.ref === null) {
                    if (t < e.repriseA || e.echecs >= 3) return;
                    e.ref = refSuivante++; e.declareeA = t; e.sig = null; pixels = null;
                    client.send({ op: 'layer', ref: e.ref, target: 'panel', kind: 'image', 'class': 'content', z: plan,
                        x: r.x, y: r.y, w: r.w, h: r.h, iw: r.w, ih: r.h, visible: 0, exclusive: 0, contend: 0,
                        opacity: 1, fps: 5, sampling: 'nearest' });
                }
                if (!donnees) { masquer(e.ref); return; }
                const sig = cle + (suitPalette ? '|' + couleurs.keyOf(cset) : '');
                if (sig !== e.sig) {
                    if (client.busy()) return;
                    if (!envoyer(dessiner(donnees, cset))) return;
                    e.sig = sig;
                }
                if (t - e.declareeA >= ACCEPT_MS) montrer(e.ref);
            }
        };
    }
    const droite = creerZone({ m330: bc.ZONES.m330.calque, std260: bc.ZONES.std260.calque }, 12, (d, cset) => bc.pageOps(d, cset, getPochette()), true);
    const fondG = creerZone({ m330: gauche.ZONES.m330.calque, std260: gauche.ZONES.std260.calque }, 11,
        (img, cset) => [Object.assign({ k: 'fond', rgba: gauche.fondGauche(img, cset) }, gauche.zone(cset).calque)], false);
    const lueurG = creerZone({ m330: gauche.ZONES.m330.lueur, std260: gauche.ZONES.std260.lueur }, 11,
        (img, cset) => [Object.assign({ k: 'fond', rgba: gauche.lueurGauche(img, cset) }, gauche.zone(cset).lueur)], false);
    const vueG = creerZone({ m330: gauche.ZONES.m330.vue, std260: gauche.ZONES.std260.vue }, 12, (d, cset) => gauche.vueOps(d, cset), true);
    zones.push(droite, fondG, lueurG, vueG);

    /* ---------- chiffres du compteur 260 ---------- */
    /* Independant de la bande. Un refus : chiffres et anneau d'origine reviennent. */
    const chiffres = (() => {
        let layers = [], cle = null, declareeA = 0, echecs = 0, repriseA = 0;
        const vider = () => { layers = []; cle = null; };
        const occupes = () => (courante ? courante.layers.length : 0) + (suivante ? suivante.layers.length : 0) + 3;
        return {
            ref: () => null, octets: () => 0, oublier: vider,
            contient: ref => layers.some(l => l.ref === ref),
            possible: () => !!(client.hello && client.hello.render_state) && PLANS[plan].mode === 'shader' && echecs < 3 && now() >= repriseA,
            refus() { this.lacher(); echecs++; repriseA = now() + 30000; },
            lacher() { for (const l of layers) { masquer(l.ref); client.send({ op: 'drop', ref: l.ref }); } vider(); },
            reconcilier(t) {
                const voulue = this.possible() && courante && courante.cset.couvre && anime ? bande.chiffres(courante.cset) : [];
                // 64 calques au plus par application : la bande passe d'abord.
                if (!voulue.length || occupes() + voulue.length > MAX_CALQUES) { this.lacher(); return; }
                // Epaisseur, halo ou style ne deplacent pas les chiffres : rien a refaire.
                const place = JSON.stringify(voulue);
                if (cle !== place) {
                    this.lacher(); cle = place; declareeA = t;
                    layers = voulue.map(q => ({ ref: refSuivante++, prog: q.prog, sig: null, q }));
                    for (const l of layers) {
                        client.send({ op: 'layer', ref: l.ref, target: 'panel', kind: 'effect', 'class': 'content', z: 13, x: l.q.x, y: l.q.y, w: l.q.w, h: l.q.h,
                            visible: 0, exclusive: 0, contend: 0, blend: 'min', fs: bande.SHADER_CHIFFRE });
                    }
                }
                if (client.busy()) return;
                const a = anime;
                for (const l of layers) {
                    const v = bande.texte(bande.teinte(a.lut, l.prog, a.ouvert));
                    if (v === l.sig) continue;
                    if (!client.send({ op: 'uniform', ref: l.ref, name: 'uTeinte', type: 'vec3', v })) return;
                    l.sig = v;
                }
                if (t - declareeA >= ACCEPT_MS) for (const l of layers) montrer(l.ref);
            }
        };
    })();
    zones.push(chiffres);

    /* ---------- erreurs du service ---------- */
    client.on('serviceError', ev => {
        try {
            diag.lastAlert = (ev.op ? ev.op + ' : ' : '') + (ev.reason || ev.ev);
            log.warn('cluster-render : ' + diag.lastAlert);
            if (ev.ev === 'quarantine') { quarantaine = true; toutCacher('quarantaine'); lacherBande(); lacherPage(); return; }
            const zone = zones.find(z => (z.contient ? z.contient(ev.ref) : z.ref() !== null && z.ref() === ev.ref));
            if (zone) { zone.refus(); return; }
            const b = [courante, suivante].find(x => x && x.layers.some(l => l.ref === ev.ref));
            if (!b) return;                                   // erreur d'un layer deja abandonne
            toutCacher('refus du service');
            const declaration = ev.op === 'layer' || ev.op === 'uniform';
            const cle = b.cle, mode = b.mode, motif = String(ev.reason || '');
            lacherBande();
            if (declaration && mode === 'shader') {
                // Compilation refusee : un autre shader ne passera pas non plus.
                plan = /compil|shader|glsl|program|link/i.test(motif) ? 2 : plan + 1;
                repriseA = 0; return;
            }
            // Calques refuses pour une autre raison que la memoire : en demander moins.
            if (declaration && plan === 2 && !/memory|full/i.test(motif)) { plan = 3; repriseA = 0; return; }
            if (declaration) {
                if (echecsImage >= REPRISES_IMAGE.length) { arret = cle; return; }
                repriseA = now() + REPRISES_IMAGE[echecsImage++];
            } else {
                if (++incidents > MAX_INCIDENTS) { arret = cle; return; }
                repriseA = now() + 1000 * incidents;
            }
        } catch (e) { log.warn('erreur service : ' + e); }
    });
    client.on('down', () => { oublier(); raison = 'service coupe'; });
    client.on('ready', () => { quarantaine = false; });

    /* ---------- boucle ---------- */
    function tick() {
        if (stopped) return;
        const t = now();
        try {
            if (t < dernierTickOk) dernierTickOk = t;
            const model = opts.getModel();
            const off = !!opts.isOff();
            if (off) { toutCacher('compteur d\'origine demande'); lacherBande(); lacherPage(); }
            else if (!model || model.speedKmh === null || model.speedKmh === undefined) toutCacher('vitesse inconnue ou perimee');
            else if (!client.ready) raison = 'service indisponible';
            else if (!quarantaine) {
                const eff = opts.getColourSettings();
                const demande = eff.settings || eff;
                // Sans le melange "min", l'anneau orange ne peut pas etre couvert proprement.
                const cset = couleurs.normalize(Object.assign({}, demande, { couvre: demande.cadran !== 'std260' || chiffres.possible() }));
                diag.source = String(eff.source || 'manuel');
                arcsVie = getVie(t); rythmeVie(!!arcsVie && PLANS[plan].mode === 'shader');
                if (arcsVie || timerVie) battreVie();
                reconcilierBande(cset, model, diag.source, t);
                chiffres.reconcilier(t);
                droite.reconcilier(bcActif(), model.bcPage || null, bc.pageSig(model.bcPage), cset, t);
                // Cote gauche : hors service = aucune memoire ; efface pendant l'aide a la voie.
                const g = model.gauche || {};
                fondG.reconcilier(!!g.fondActif, g.fond || null, g.fond ? String(g.fond.id) : '', cset, t);
                lueurG.reconcilier(!!g.fondActif, g.fond || null, g.fond ? String(g.fond.id) : '', cset, t);
                vueG.reconcilier(!!g.vueActive, g.vue || null, JSON.stringify(g.vue || null), cset, t);
            }
            dernierTickOk = t; erreurs = 0;
        } catch (e) {
            erreurs++;
            if (erreurs <= 3) log.warn('overlay : ' + (e && e.stack || e));
            diag.lastAlert = String(e && e.message || e);
            toutCacher('erreur interne');
            if (erreurs >= MAX_ERREURS) { repriseA = t + 8000; erreurs = 0; lacherBande(); }
        }
    }

    try { client.connect(); }
    catch (e) { diag.lastAlert = 'cluster-render indisponible : ' + e; log.warn(diag.lastAlert); }
    const timer = chaque(tick, TICK_MS);
    const garde = chaque(() => {
        if (visibles.size && now() - dernierTickOk > WATCHDOG_MS) { diag.watchdogTrips++; toutCacher('watchdog'); }
    }, 500);
    tick();

    return {
        stop() {
            stopped = true;
            stopper(timer); stopper(garde); if (timerAnim) stopper(timerAnim); if (timerVie) stopper(timerVie);
            try { toutCacher('arret'); lacherBande(); lacherPage(); client.close(); } catch (e) { /* fin de vie */ }
        },
        status() {
            const b = suivante || courante;
            return {
                shown: visibles.size > 0, visibles: visibles.size, ready: client.ready, connects: client.connects,
                mode: arret ? 'arret' : b ? b.mode : 'aucun', rendu: arret ? 'arret' : b ? b.nom : 'aucun',
                layers: b ? b.layers.length : 0,
                imageBytes: (b ? b.octets : 0) + zones.reduce((n, z) => n + z.octets(), 0),
                framesSent: diag.frames, lastFrameAgeMs: diag.dernierEnvoi ? now() - diag.dernierEnvoi : null,
                lastError: client.lastError, lastAlert: diag.lastAlert, hideReason: raison,
                hideCount: diag.hideCount, showCount: diag.showCount, watchdogTrips: diag.watchdogTrips,
                pendingBytes: client.pendingBytes(), colourSource: diag.source, bcPage: droite.ref(),
                targets: client.hello && client.hello.targets || null,
                backend: client.hello && client.hello.backend || null
            };
        },
        _tick: tick
    };
}

module.exports = { startOverlay, FONDU_MS, OUVERTURE_MS, TICK_MS, WATCHDOG_MS, ACCEPT_MS, K_EFFET, K_IMAGE, BUDGET_IMAGE };

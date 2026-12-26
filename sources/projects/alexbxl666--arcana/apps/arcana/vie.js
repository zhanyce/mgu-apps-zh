// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * vie.js - la bande qui vit avec la voiture (0.16.0). Trois options, coupees au depart :
 *
 *  - vivante : la couleur s'allume jusqu'a l'aiguille (vitesse a gauche, regime a droite) ;
 *  - passage : pres du regime choisi l'arc de droite rougit, au regime les deux sont
 *    rouges. Lumiere fixe, jamais de clignotement ;
 *  - froid   : l'arc de droite reste bleute tant que l'huile n'est pas chaude.
 *
 * Rien n'est invente : une mesure absente ou perimee rend la bande normale.
 * Les graduations sont relevees sur photos redressees : la valeur est placee sur
 * l'arc par rapport a elles, car l'echelle BMW n'est pas reguliere.
 */
const bande = require('./bande');

/* [valeur, x, y] de chaque graduation, sur le panneau 1920 x 720. */
const ECHELLES = {
    m330: [
        [[0, 366, 642], [30, 259, 625], [60, 182, 545], [90, 130, 446], [120, 95, 344], [150, 134, 252], [180, 210, 178], [210, 297, 118], [240, 394, 86], [270, 495, 69], [300, 599, 58], [330, 702, 48]],
        [[0, 1554, 637], [1000, 1692, 597], [2000, 1785, 476], [3000, 1837, 334], [4000, 1762, 208], [5000, 1645, 119], [6000, 1506, 74], [7000, 1360, 56], [8000, 1211, 45]]
    ],
    std260: [
        [[0, 378, 645], [20, 242, 597], [40, 157, 477], [60, 102, 342], [80, 137, 264], [100, 197, 202], [120, 267, 150], [140, 340, 107], [170, 431, 84], [200, 521, 71], [230, 614, 64], [260, 706, 52]],
        [[0, 1555, 642], [1000, 1689, 591], [2000, 1774, 472], [3000, 1825, 336], [4000, 1730, 195], [5000, 1581, 99], [6000, 1401, 66], [7000, 1219, 50]]
    ]
};
const PLEIN = 2;               // niveau au-dela du bout : toute la bande allumee
const RESTE = 0.32;            // lumiere gardee apres l'aiguille
const APPROCHE = 500;          // tr/min avant le passage ou l'arc commence a rougir
const RETOUR = 200;            // le rouge s'eteint un peu plus bas : pas de va-et-vient
const TIEDE = 50, CHAUD = 70;  // huile, en degres : bleu jusqu'a 50, fondu, plus rien a 70
const ROUGE = [1, 0.13, 0.1], BLEU = [0.36, 0.74, 1];
const REPOS = { niveau: PLEIN, reste: 1, mel: 0, force: 1, teinte: BLEU };
// Memes paliers que app.json ; 0 = option coupee.
const PASSAGES = [0, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5250, 5500, 5750, 6000, 6250, 6500, 6750, 7000];

/* Position 0..1 de chaque graduation sur la polyligne de la bande. */
function reperes(cadran) {
    return bande.CADRANS[cadran].map((arc, a) => ECHELLES[cadran][a].map(([v, x, y]) => {
        let best = Infinity, prog = 0;
        for (let i = 0; i < arc.pts.length - 1; i++) {
            const A = arc.pts[i], B = arc.pts[i + 1], dx = B[0] - A[0], dy = B[1] - A[1];
            const t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (y - A[1]) * dy) / (dx * dx + dy * dy || 1)));
            const d = Math.hypot(x - A[0] - dx * t, y - A[1] - dy * t);
            if (d < best) { best = d; prog = A[2] + (B[2] - A[2]) * t; }
        }
        return [v, prog];
    }));
}
const memo = {};
function placer(cadran, arc, valeur) {
    const l = (memo[cadran] = memo[cadran] || reperes(cadran))[arc];
    if (valeur <= l[0][0]) return l[0][1];
    for (let i = 1; i < l.length; i++) if (valeur <= l[i][0]) return l[i - 1][1] + (l[i][1] - l[i - 1][1]) * (valeur - l[i - 1][0]) / (l[i][0] - l[i - 1][0]);
    return l[l.length - 1][1];
}

/* mesures : { vitesse, rpm, huile } (null si absentes). options : { vivante, passage, froid, cadran }. */
function creerVie() {
    let t0 = null, rouge = false;
    const v = [Object.assign({}, REPOS), Object.assign({}, REPOS)];
    /* Les deux arcs a l'instant t, adoucis ; null si aucune option n'est active et que tout est revenu au repos. */
    return function vie(mesures, options, t) {
        const dt = t0 === null ? 1e6 : Math.max(0, t - t0), actif = !!(options.vivante || options.passage || options.froid);
        t0 = t;
        const m = mesures || {}, P = options.passage || 0, rpm = typeof m.rpm === 'number' ? m.rpm : null;
        rouge = P > 0 && rpm !== null && rpm >= P - (rouge ? RETOUR : 0);
        const monte = P > 0 && rpm !== null ? Math.max(0, Math.min(1, (rpm - P + APPROCHE) / APPROCHE)) : 0;
        const bleu = options.froid && typeof m.huile === 'number' ? Math.max(0, Math.min(1, (CHAUD - m.huile) / (CHAUD - TIEDE))) * 0.9 : 0;
        [m.vitesse, rpm].forEach((valeur, a) => {
            const suit = options.vivante && typeof valeur === 'number' && !rouge, q = v[a];
            const but = { niveau: suit ? placer(options.cadran === 'std260' ? 'std260' : 'm330', a, valeur) : PLEIN, reste: suit ? RESTE : 1, mel: 0, force: 1 };
            let teinte = null;
            if (rouge) { but.mel = 1; but.force = 1.35; teinte = ROUGE; }
            else if (a === 1 && monte > 0) { but.mel = Math.max(Math.sqrt(monte) * 0.9, bleu); teinte = bleu ? BLEU.map((c, i) => c + (ROUGE[i] - c) * monte) : ROUGE; }
            else if (a === 1 && bleu > 0) { but.mel = bleu; teinte = BLEU; }
            // Le niveau suit vite, sans a-coup ; entrer ou sortir du mode est plus doux.
            const vers = (x, y, tau) => x + (y - x) * (1 - Math.exp(-dt / tau));
            if (teinte) q.teinte = q.mel < 0.02 ? teinte : q.teinte.map((c, i) => Math.round(vers(c, teinte[i], 90) * 50) / 50);
            if (suit && q.niveau >= PLEIN) q.niveau = 1.05;
            q.niveau = suit ? vers(q.niveau, but.niveau, 80) : PLEIN;
            q.reste = vers(q.reste, but.reste, 160); q.mel = vers(q.mel, but.mel, but.mel > q.mel ? 60 : 180); q.force = vers(q.force, but.force, 100);
            for (const k of ['reste', 'mel', 'force']) if (Math.abs(q[k] - but[k]) < 0.004) q[k] = but[k];
        });
        if (!actif && v.every(q => q.reste === 1 && q.mel === 0 && q.force === 1)) return null;
        return v;
    };
}
/* Uniforms d'un rectangle : le niveau est ramene a la partie de l'arc qu'il couvre, donc
 * un rectangle loin de l'aiguille ne recoit rien de nouveau. */
function pourTuile(q, a, b) {
    const n = q.niveau >= PLEIN ? PLEIN : Math.max(a - 0.03, Math.min(b + 0.03, Math.round(q.niveau * 400) / 400)), r = x => Math.round(x * 100) / 100;
    return { vie: [n, r(q.reste), r(q.mel), r(q.force)], teinte: q.teinte };
}
module.exports = { ECHELLES, PLEIN, RESTE, REPOS, PASSAGES, ROUGE, BLEU, placer, creerVie, pourTuile };

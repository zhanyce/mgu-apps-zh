// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * compteur.js : demande au compteur comment il est regle (style, echelle, compte-tours).
 *
 * LECTURE SEULE. Une seule adresse (0x60, le compteur), un seul service (0x22, lire),
 * trois identifiants : F150 (type de module), 3000 et 3001 (reglages d'affichage).
 * Le VIN (F190) n'est jamais demande, et une suite qui y ressemble est masquee.
 * Seulement a la demande, a l'arret. La place exacte du reglage dans ces octets n'est
 * pas encore connue : cette version montre et compare, elle ne decide rien.
 */
const fs = require('fs'), path = require('path');
const ADRESSE = 0x60, LIRE = Object.freeze([0xF150, 0x3000, 0x3001]), MAX = 8, PAR_LIGNE = 32;
const REFUS = { 0x11: 'non géré', 0x12: 'non géré', 0x21: 'occupé', 0x22: 'pas maintenant', 0x31: 'inconnu ici', 0x33: 'protégé', 0x7E: 'protégé', 0x7F: 'protégé' };
const hexa = n => ('0' + n.toString(16).toUpperCase()).slice(-2), nomDe = d => hexa(d >> 8) + hexa(d & 255);
const octets = t => String(t || '').match(/../g) || [];

/** Octets en texte ; toute suite de 17 caracteres qui a la forme d'un VIN est masquee. */
function propre(liste) {
    const t = Buffer.from(liste).toString('latin1'), cache = {}, r = /(?=([A-HJ-NPR-Z0-9]{17}))/g;
    let m;
    while ((m = r.exec(t))) { for (let i = 0; i < 17; i++) cache[m.index + i] = 1; r.lastIndex = m.index + 1; }
    return liste.map((b, i) => cache[i] ? '--' : hexa(b)).join('');
}
/** Reponse d'un module : { ok, hex } ou { ok: false, pourquoi }. */
function decoder(uds, did) {
    if (!uds) return { ok: false, pourquoi: 'pas de réponse' };
    if (uds[0] === 0x7F) return { ok: false, pourquoi: (REFUS[uds[2]] || 'refusé') + ' (' + hexa(uds[2] || 0) + ')' };
    if (uds[0] !== 0x62 || uds[1] !== did >> 8 || uds[2] !== (did & 255) || uds.length < 4) return { ok: false, pourquoi: 'réponse illisible' };
    return { ok: true, hex: propre(Array.prototype.slice.call(uds, 3)) };
}
/** Octets qui changent d'une lecture a l'autre : [{ bloc, place, valeurs }]. */
function differences(lectures) {
    const l = [];
    ['3000', '3001'].forEach(bloc => {
        const t = lectures.map(x => octets(x[bloc])), n = Math.max.apply(null, [0].concat(t.map(x => x.length)));
        for (let i = 0; i < n; i++) {
            const v = t.map(x => x[i] || '..');
            if (v.some(x => x !== v[0])) l.push({ bloc, place: i, valeurs: v });
        }
    });
    return l;
}
/** opts : { ouvrir() -> lien en lecture seule, dossier, permis(), log, change() } */
function creerCompteur(opts) {
    const fichier = opts.dossier && path.join(opts.dossier, 'compteur.json'), log = opts.log;
    let lectures = [], etat = 'pas encore lu', refus = {}, enCours = false, derniere = -1, lien = null, ferme = false;
    try {
        const v = JSON.parse(fs.readFileSync(fichier, 'utf8'));
        if (Array.isArray(v)) lectures = v.filter(x => x && ['F150', '3000', '3001'].every(k => typeof x[k] === 'string' && /^([0-9A-F]{2}|--)*$/.test(x[k]))).slice(-MAX);
        derniere = lectures.length - 1;
    } catch (e) { /* jamais lu */ }
    function garder(r) {
        const i = lectures.findIndex(x => x['3000'] === r['3000'] && x['3001'] === r['3001'] && x.F150 === r.F150);
        if (i >= 0) { derniere = i; return 'identique à la lecture ' + (i + 1); }
        lectures.push(r); if (lectures.length > MAX) lectures.shift();
        derniere = lectures.length - 1;
        try { fs.writeFileSync(fichier + '.tmp', JSON.stringify(lectures)); fs.renameSync(fichier + '.tmp', fichier); } catch (e) { return 'lecture ' + lectures.length + ', non enregistrée'; }
        return 'lecture ' + lectures.length + ' enregistrée';
    }
    async function lire() {
        if (enCours || ferme) return;
        if (!opts.permis()) { etat = 'à l\'arrêt seulement'; opts.change(); return; }
        enCours = true; etat = 'lecture…'; refus = {}; opts.change();
        const r = { F150: '', '3000': '', '3001': '' };
        try {
            if (!lien) { const l = opts.ouvrir(); await l.init(); if (!l.ready) throw new Error('lien absent'); lien = l; }
            lien.wake(ADRESSE);
            for (const did of LIRE) {
                let d = null;
                for (let essai = 0; essai < 2 && !(d && d.ok); essai++) {
                    if (ferme) return;
                    if (!opts.permis()) throw new Error('la voiture roule');
                    d = decoder(await lien.read(ADRESSE, did, 3000), did);
                    if (!d.ok && !/pas de réponse|occupé/.test(d.pourquoi)) break;
                }
                if (d.ok) r[nomDe(did)] = d.hex; else refus[nomDe(did)] = d.pourquoi;
            }
            etat = r['3000'] || r['3001'] ? garder(r) : 'le compteur ne donne pas son réglage';
        } catch (e) { etat = 'impossible : ' + String(e && e.message || e).slice(0, 60); if (log) log.warn('compteur : ' + e); } finally { enCours = false; if (!ferme) opts.change(); }
    }
    function lignes() {
        const l = [['Lecture', etat], ['Gardées', lectures.length ? lectures.length + ' sur ' + MAX + ', affichée : ' + (derniere + 1) : 'aucune']], r = lectures[derniere] || {};
        l.push(['Module F150', refus.F150 || octets(r.F150).join(' ') || 'en attente']);
        ['3000', '3001'].forEach((b, k) => {
            const o = octets(r[b]), max = k ? 4 : 2;
            if (refus[b] || !o.length) { l.push(['Réglage ' + b, refus[b] || 'en attente']); return; }
            for (let i = 0; i < Math.min(max, Math.ceil(o.length / PAR_LIGNE)); i++) {
                const reste = i === max - 1 ? o.length - max * PAR_LIGNE : 0;
                l.push([i ? '  à partir de ' + i * PAR_LIGNE : 'Réglage ' + b + ' (' + o.length + ' octets)', o.slice(i * PAR_LIGNE, (i + 1) * PAR_LIGNE).join(' ') + (reste > 0 ? ' +' + reste : '')]);
            }
        });
        const d = lectures.length > 1 ? differences(lectures) : [], place = 12 - l.length;
        const t = d.map(x => x.bloc + ' n°' + x.place + ' : ' + x.valeurs.join(' '));
        if (!t.length) l.push(['Ce qui change', lectures.length > 1 ? 'rien' : 'il faut deux lectures']);
        else {
            const par = Math.max(1, Math.min(4, Math.floor(36 / (6 + lectures.length * 2))));
            for (let i = 0; i < place && i * par < t.length; i++) l.push([i ? '' : 'Ce qui change (' + t.length + ')', t.slice(i * par, (i + 1) * par).join('   |   ')]);
        }
        return l.slice(0, 12);
    }
    return { lire, lignes, etat: () => etat, lectures: () => lectures.slice(), fermer() { ferme = true; if (lien) lien.cancel(); } };
}
module.exports = { ADRESSE, LIRE, propre, decoder, differences, creerCompteur };

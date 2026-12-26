// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * catalogue.js - noms des signaux « radio » que la voiture connait (0.16.1).
 *
 * L'ecran envoie le titre et l'artiste de la radio, pas toujours la station. La
 * voiture garde la liste de ses signaux dans un fichier : on y cherche ceux de la
 * radio, a la demande, pour le Diagnostic. Lecture seule ; ce fichier ne contient
 * que des noms de signaux, aucune valeur et rien de personnel.
 */
const fs = require('fs');
const FICHIER = '/etc/oap/someip/someip-interfaces.json', MAX_OCTETS = 24 * 1024 * 1024, MAX = 12;
const MOTS = /station|radio|tuner|broadcast|sender/i;

/* Fin de l'objet JSON qui commence en i ; les accolades dans un texte ne comptent pas. */
function finObjet(s, i) {
    for (let n = 0, texte = false; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (texte) { if (c === 92) i++; else if (c === 34) texte = false; }
        else if (c === 34) texte = true;
        else if (c === 123) n++;
        else if (c === 125 && --n === 0) return i + 1;
    }
    return -1;
}
/* -> [[interface, 'champ (rs), champ (s)']]. Un signal a la fois : le fichier pese 5 Mo. */
function chercher(s) {
    const res = [], debut = /"(de\.bmw\.[\w.]+)"\s*:\s*\{/g;
    for (let m = debut.exec(s); m; m = debut.exec(s)) {
        const a = m.index + m[0].length - 1, b = finObjet(s, a);
        if (b < 0) break;
        debut.lastIndex = b;
        const bloc = s.slice(a, b);
        if (!MOTS.test(m[1]) && !MOTS.test(bloc)) continue;
        let d; try { d = JSON.parse(bloc); } catch (e) { continue; }
        const f = d.fields || d.attributes, objet = f && typeof f === 'object' && !Array.isArray(f) ? f : {};
        const direct = MOTS.test(m[1]), champs = Object.keys(objet).filter(k => direct || MOTS.test(k) || MOTS.test(JSON.stringify(objet[k])));
        if (!direct && !champs.length) continue;
        const droits = q => (q && q.getter && q.getter.id ? 'r' : '') + (q && q.notifier ? 's' : '');
        const poids = k => (/station/i.test(k) ? 0 : /current|active|name|info/i.test(k) ? 1 : 2);
        res.push({ nom: m[1], direct, champs: champs.sort((x, y) => poids(x) - poids(y)).map(k => k + ' (' + droits(objet[k]) + ')') });
    }
    const note = r => (r.champs.some(c => /station/i.test(c)) ? 0 : 2) + (r.direct ? 0 : 1);
    return res.sort((x, y) => note(x) - note(y)).slice(0, MAX).map(r => [r.nom.replace(/^de\.bmw\.(infotainment\.)?/, ''), r.champs.join(', ') || 'aucun champ']);
}
/* rendre(lignes) une seule fois, jamais d'exception. */
function lire(rendre, fichier) {
    fichier = fichier || FICHIER;
    fs.stat(fichier, (e, st) => {
        if (e) return rendre([['Catalogue', 'illisible : ' + e.code]]);
        if (st.size > MAX_OCTETS) return rendre([['Catalogue', 'trop gros']]);
        fs.readFile(fichier, 'utf8', (e2, s) => {
            let l;
            try { l = e2 ? [['Catalogue', 'illisible : ' + e2.code]] : chercher(s); } catch (x) { l = [['Catalogue', 'illisible']]; }
            rendre(l.length ? l : [['Catalogue', 'aucun signal radio']]);
        });
    });
}
/* Noms sous lesquels la voiture publie un signal ; ['1'] si on ne sait pas. */
function instances(iface, rendre, fichier, max) {
    fs.readFile(fichier || FICHIER, 'utf8', (e, s) => {
        let l = [];
        try {
            const i = e ? -1 : s.search(/"instanceIDs"\s*:\s*\{/), a = i < 0 ? -1 : s.indexOf('{', i), b = a < 0 ? -1 : finObjet(s, a);
            const v = b > 0 ? JSON.parse(s.slice(a, b))[iface] : null;
            if (v && typeof v === 'object') l = Array.isArray(v) ? v.map(String) : Object.keys(v);
        } catch (x) { l = []; }
        rendre(l.length ? l.slice(0, max || 4) : ['1']);
    });
}
module.exports = { chercher, lire, instances };

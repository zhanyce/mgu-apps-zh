// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * feux.js - ce que la camera dit des feux tricolores. OBSERVATION SEULEMENT :
 * rien n'est affiche au compteur. Les codes de couleur ne sont pas documentes
 * et changent d'une voiture a l'autre : le meme code peut etre vert ici et
 * rouge ailleurs. On note donc les codes vus, et les suites "code a l'arret
 * > code au depart" (a un vrai feu : rouge > vert), pour savoir si c'est
 * fiable sur cette voiture. Aucune position ni heure n'est gardee.
 */
const ARRET_MS = 4000, VU_MS = 1500, PAIRES_MAX = 12;
const nombre = v => { v = v && typeof v === 'object' ? (v.value !== undefined ? v.value : v.name) : v; const n = Number(v); return v === null || v === undefined || v === '' || !isFinite(n) ? null : n; };

function creerFeux(sauve) {
    let bmw = 0, bmwDernier = '', vus = new Map();
    let arretDepuis = null, codeArret = null, codeRecent = null, codeAt = -1e12;
    const codes = {}, paires = {};
    let service = false;             // la camera a propose le service au moins une fois
    try {
        const s = JSON.parse(sauve || '{}');
        service = !!s && s.service === true;
        for (const [de, vers] of [[s.codes, codes], [s.paires, paires]]) {
            for (const k of Object.keys(de || {}).slice(0, 20)) if (/^\d{1,3}(>\d{1,3})?$/.test(k) && Number.isInteger(de[k]) && de[k] > 0) vers[k] = de[k];
        }
    } catch (e) { /* illisible : on repart de zero */ }
    // Le feu le plus proche de l'axe de la voiture parmi ceux vus a l'instant.
    function devant(t) {
        let choix = null;
        for (const [id, f] of vus) {
            if (t - f.t > VU_MS) { vus.delete(id); continue; }
            if (!choix || f.cote < choix.cote) choix = f;
        }
        return choix ? choix.code : null;
    }
    const plusVus = (o, n) => Object.keys(o).sort((a, b) => o[b] - o[a]).slice(0, n);
    return {
        prevision(v) {                                        // affichage BMW, s'il existe
            const x = v && typeof v === 'object' ? v.dispForesightEvent : v, s = String(x && typeof x === 'object' ? x.name || x.value : x), n = nombre(x);
            if (/^AMPEL/.test(s) || (n >= 12 && n <= 18)) { bmw++; bmwDernier = s.replace('AMPEL_', ''); }
        },
        camera(v, t) {
            v = v && v.trafficLightColor === undefined && typeof v === 'object' ? Object.values(v).find(x => x && typeof x === 'object' && x.trafficLightColor !== undefined) : v;
            const code = v && nombre(v.trafficLightColor);
            if (code === null || code === undefined || code < 0 || code > 255) return;
            codes[code] = (codes[code] || 0) + 1;
            const y = nombre(v.trafficLightPositionY);
            vus.set(String(nombre(v.trafficLightID)), { code, t, cote: y === null ? 1e6 : Math.abs(y) });
            if (vus.size > 32) vus.delete(vus.keys().next().value);
            codeRecent = devant(t); codeAt = t;
        },
        disponible(oui) { if (oui) service = true; },
        // Appele souvent : note le code a l'arret, puis celui au depart.
        vitesse(kmh, t) {
            if (kmh === null || kmh === undefined) { arretDepuis = null; codeArret = null; return; }
            const code = t - codeAt <= VU_MS ? codeRecent : null;
            if (kmh < 1) {
                if (arretDepuis === null) { arretDepuis = t; codeArret = null; }
                if (codeArret === null && t - arretDepuis >= ARRET_MS) codeArret = code;
            } else if (kmh > 3 && arretDepuis !== null) {
                if (codeArret !== null && code !== null && code !== codeArret) {
                    const k = codeArret + '>' + code;
                    if (paires[k] || Object.keys(paires).length < PAIRES_MAX) paires[k] = (paires[k] || 0) + 1;
                }
                arretDepuis = null; codeArret = null;
            }
        },
        texte() {
            if (!bmw && !Object.keys(codes).length) return service ? 'service présent, aucun feu vu' : 'service absent';
            const p = plusVus(paires, 2).map(k => k + ' x' + paires[k]).join(' '), c = plusVus(codes, 4).join(',');
            return (bmw ? 'BMW ' + bmw + ' ' + bmwDernier + ' ' : '') + (c ? 'codes ' + c : '') + (p ? ' suites ' + p : '');
        },
        memoire: () => JSON.stringify({ codes, paires, service }),
        // Change quand il y a quelque chose de neuf a garder.
        nouveautes: () => [Object.keys(codes).sort().join(','), Object.keys(paires).map(k => k + paires[k]).sort().join(','), service].join('|')
    };
}
module.exports = { creerFeux };

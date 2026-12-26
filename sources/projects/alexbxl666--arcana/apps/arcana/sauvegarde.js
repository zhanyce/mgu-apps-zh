// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * sauvegarde.js - copie de secours des reglages, dans le dossier de l'application.
 *
 * Le kit ecrit settings.json a chaque choix et le relit au demarrage : la voiture
 * retrouve donc tout. Mais il l'ecrit d'un trait : une coupure de courant pile a
 * cet instant laisserait un fichier vide, et tous les choix seraient perdus. La
 * copie, elle, est ecrite a cote puis mise en place d'un coup : elle est toujours
 * entiere. Elle ne sert que si settings.json est illisible ou absent.
 */
const fs = require('fs'), path = require('path');
const DELAI_MS = 1500;

const lire = f => { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; } };

function creerSauvegarde(dossier, settings, log) {
    if (!dossier) return { fermer() {} };
    const principal = path.join(dossier, 'settings.json'), copie = path.join(dossier, 'reglages-copie.json');
    let attente = null;
    function ecrire() {
        clearTimeout(attente); attente = null;
        const v = lire(principal);
        if (!v) return;
        try {
            const tmp = copie + '.tmp', fd = fs.openSync(tmp, 'w');
            try { fs.writeSync(fd, JSON.stringify(v)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            fs.renameSync(tmp, copie);
        } catch (e) { log.warn('copie des reglages : ' + e); }
    }
    const secours = lire(principal) ? null : lire(copie);
    if (secours) {
        log.warn('reglages illisibles : copie de secours reprise');
        Object.keys(secours).forEach(k => { if (settings.get(k) !== secours[k]) settings.set(k, secours[k]); });
    }
    settings.onChange(() => { if (attente === null) attente = setTimeout(ecrire, DELAI_MS); });
    return { fermer() { if (attente !== null) ecrire(); } };
}
module.exports = { creerSauvegarde, DELAI_MS };

// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * centre.js - ce qui s'affiche au milieu du compteur (0.14.0).
 *
 * ARCANA ne dessine pas la carte : elle demande a l'outil « waze-on-cluster »
 * (celui de Maps on cluster ou de Cluster functions) de la montrer ou non, et
 * de laisser ou non l'application du telephone y dessiner ses virages. C'est un
 * echange local entre deux programmes de l'ecran : ni reseau, ni calculateur.
 *
 * Trois regles :
 *  - rien n'est envoye tant que l'utilisateur n'a rien choisi (« tel quel ») ;
 *  - la ligne n'accepte qu'une application a la fois : ARCANA l'ouvre, regle,
 *    attend la confirmation, puis la libere aussitot ;
 *  - ce qui est annonce a l'ecran est ce que l'outil a confirme, pas la demande.
 */
const net = require('net');
const fs = require('fs');

const LIGNE = '/dev/shm/waze-on-cluster/ctl.sock';
const ETAT = '/run/waze-on-cluster/status.json';      // etat public de l'outil, relu sans prendre la ligne
const CHOIX = [['origine', 'BMW d\'origine'], ['carte', 'Carte seule'], ['virages', 'Carte + virages']];
const ATTENTE_MS = 2500, SILENCE_MS = 600, REPRISES = [3000, 10000, 30000, 60000], LIGNE_MAX = 64 * 1024;

const connu = id => CHOIX.some(c => c[0] === id);
/* Ce que montre l'outil : { choix, virages } ou null si l'etat n'est pas lisible. */
function lireEtat(s) {
    if (!s || typeof s !== 'object' || (s.cluster !== 0 && s.cluster !== 1)) return null;
    const appli = s.carplay_card === 1, permis = s.carplay_card === 0 || appli;
    const mode = appli ? 'phone' : typeof s.turn_card === 'string' ? s.turn_card : null;
    return { choix: s.cluster === 0 ? 'origine' : mode === 'none' || mode === 'off' ? 'carte' : 'virages', mode, permis, carte: s.state === 'showing' };
}
/* Les virages : dessines par l'application du telephone si le CarPlay le permet
 * (seul moyen avec Waze), sinon par l'outil, en haut de la carte. */
const modeVoulu = (choix, e) => (choix === 'carte' ? 'none' : e.permis ? 'phone' : 'top');
function ordres(choix, e) {
    if (choix === 'origine') return e.choix === 'origine' ? [] : [{ cmd: 'cluster', on: '0' }];
    const l = [], mode = modeVoulu(choix, e);
    if (e.choix === 'origine') l.push({ cmd: 'cluster', on: '1' });
    // Maps on cluster ne connait que « off » ; Cluster functions a aussi « none », qui cache en plus le cadre BMW.
    if (mode === 'none' && e.mode !== null && e.mode !== 'none' && e.mode !== 'off') l.push({ cmd: 'turn_card', mode: 'off' });
    if (e.mode !== null && e.mode !== mode) l.push({ cmd: 'turn_card', mode });
    return l;
}

function creerCentre(opt) {
    const log = opt.log, ligne = opt.ligne || LIGNE, fichier = opt.etat || ETAT, prevenir = opt.surChangement || (() => {});
    const reprises = opt.reprises || REPRISES, attente = opt.attente || ATTENTE_MS;
    let choix = 'tel', vu = null, souci = null, sock = null, garde = null, silence = null, reprise = null, essais = 0, fini = false, permisVu = false;

    function noter(s) { if (souci !== s) { souci = s; if (s) log.info('centre : ' + s); prevenir(); } }
    function fermer() {
        clearTimeout(garde); clearTimeout(silence); garde = null;
        const s = sock; sock = null;
        if (s) { s.removeAllListeners(); s.on('error', () => {}); s.end(); const t = setTimeout(() => s.destroy(), 200); if (t.unref) t.unref(); }
    }
    /* Quelques essais espaces, puis on laisse tranquille jusqu'au prochain choix. */
    function echec(raison) {
        fermer(); noter(raison);
        if (fini || essais >= reprises.length) return;
        reprise = setTimeout(regler, reprises[essais++]);
        if (reprise.unref) reprise.unref();
    }
    function regler() {
        clearTimeout(reprise); reprise = null; fermer();
        if (fini || choix === 'tel') return;
        let tampon = '', envoye = false;
        const s = sock = net.connect(ligne);
        s.setEncoding('utf8');
        garde = setTimeout(() => echec('muet'), attente);
        s.on('error', e => { if (sock === s) echec(e.code === 'ENOENT' ? 'absent' : e.code === 'EACCES' ? 'refuse' : 'arrete'); });
        s.on('close', () => { if (sock === s) echec('arrete'); });
        s.on('data', d => {
            tampon += d;
            if (tampon.length > LIGNE_MAX) { echec('muet'); return; }
            for (let i; sock === s && (i = tampon.indexOf('\n')) >= 0;) {
                const l = tampon.slice(0, i); tampon = tampon.slice(i + 1);
                let m = null;
                try { m = JSON.parse(l); } catch (e) { /* ligne illisible : ignoree */ }
                if (!m || m.ev !== 'status') continue;
                if (m.reason === 'busy') { echec('occupe'); return; }
                const e = lireEtat(m);
                if (!e) continue;
                vu = e; permisVu = e.permis;
                const reste = ordres(choix, e);
                const fait = () => { essais = 0; fermer(); noter(null); prevenir(); };
                if (!reste.length) { fait(); return; }
                // Une seule demande : ensuite, on attend que l'outil confirme.
                if (!envoye) { envoye = true; reste.forEach(o => s.write(JSON.stringify(o) + '\n')); }
                // « off » sans autre reponse : cet outil n'a pas « none », la carte est deja sans message.
                clearTimeout(silence);
                if (choix === 'carte' && e.choix === 'carte') silence = setTimeout(() => { if (sock === s) fait(); }, SILENCE_MS);
            }
        });
    }
    return {
        /* Choix de l'utilisateur, ou choix garde au demarrage. */
        choisir(id) { choix = connu(id) ? id : 'tel'; essais = 0; if (choix === 'tel') { clearTimeout(reprise); fermer(); noter(null); } else regler(); },
        /* Relecture tranquille de l'etat public. Le CarPlay qui vient de se
         * connecter peut offrir les virages de l'application : on regle une fois. */
        relire() {
            fs.readFile(fichier, 'utf8', (err, txt) => {
                if (err || fini || sock) return;
                let e = null;
                try { e = lireEtat(JSON.parse(txt)); } catch (x) { /* fichier en cours d'ecriture */ }
                if (!e) return;
                const change = JSON.stringify(e) !== JSON.stringify(vu), arrive = e.permis && !permisVu;
                vu = e; permisVu = e.permis;
                if (change) prevenir();
                if (arrive && choix === 'virages' && !reprise && e.mode !== 'phone') { essais = 0; regler(); }
            });
        },
        /* Pour l'ecran : le choix, ce que l'outil montre vraiment, et le souci eventuel. */
        etat() { return { choix, vu: vu && vu.choix, permis: !!(vu && vu.permis), carte: !!(vu && vu.carte), souci, enCours: !!sock }; },
        texte() {
            const mot = { origine: 'BMW', carte: 'carte seule', virages: 'carte et virages' };
            return (souci ? { absent: 'outil absent', occupe: 'ligne occupée', refuse: 'accès refusé', arrete: 'outil arrêté', muet: 'outil muet' }[souci] : vu ? 'outil OK' : choix === 'tel' ? 'tel quel' : 'en attente') +
                (vu ? ', ' + mot[vu.choix] + (vu.mode ? ' (' + vu.mode + ')' : '') + ', virages appli ' + (vu.permis ? 'OUI' : 'non') : '');
        },
        fermer() { fini = true; clearTimeout(reprise); fermer(); }
    };
}
module.exports = { CHOIX, lireEtat, ordres, creerCentre };

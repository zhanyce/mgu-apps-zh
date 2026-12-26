// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * station.js - station de radio en cours, FM, DAB ou AM : nom, onde et image (0.19.0).
 *
 * Messages du tuner (TunerFmAmDab et sa fiche TunerFmAmDabMetadata), vus en voiture :
 * { stationListEntry: { stationLongName, stationShortName, waveBand, frequencyKhz, id,
 *   stationIconPicture: { format, data }, albumCoverPicture ... }, pictureSlideShow ... }.
 * L'image peut etre a trois endroits : l'icone de la station, le diaporama que
 * diffusent les radios DAB+, ou la pochette. Toutes sont lues, aucune n'est
 * devinee : PNG ou JPEG seulement.
 */
const { vignette, TAILLE } = require('./media');
const BASE = 'fmamdab.tunerfmamdab.TunerFmAmDab';
const INTERFACES = ['de.bmw.infotainment.tuner.' + BASE, 'de.bmw.tuner.' + BASE];
const FICHES = INTERFACES.map(i => i + 'Metadata');
// Le premier champ couvre toutes les ondes ; les autres ne servent que s'il se tait.
const CHAMPS = ['currentStationFmDabAm', 'currentStationFmDab', 'currentStationAm'];
const FRAIS_MS = 45000, DIAPO_MS = 20000;
const AUTRE = /artist|title|radiotext|pty|genre|ensemble|region|language|country|logo|image|picture|slide|url|path|type|state|status/i;
const SUR = /station_?(long_?|short_?)?name|program(me)?_?service|service_?(name|label)|ps_?name/i, SIMPLE = /^(name|ps|label|short_?name|long_?name|display_?name)$/i;
const propre = s => s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
const valable = s => s.length >= 2 && s.length <= 32 && /[A-Za-zÀ-ÿ]/.test(s) && !/^[A-Z0-9]+_[A-Z0-9_]+$/.test(s) && !/^\W*(FM|AM|DAB\+?)?\W*[\d.,]+\W*(MHz|kHz)?\W*$/i.test(s);
const ONDES = ['', 'FM', 'AM', 'DAB', 'DAB', '', '', '', ''], ONDE_DE = { WB_FM: 'FM', WB_MW: 'AM', WB_DAB: 'DAB', WB_FM_DAB: 'DAB' };
const nombre = v => { const n = v && typeof v === 'object' ? Number(v.value) : Number(v); return v !== null && v !== '' && isFinite(n) ? n : 0; };
/* Meme cle quelles que soient les majuscules, les accents et les espaces. */
const cleNom = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* Nom de la station dans un message, ou ''. */
function nomStation(v) {
    let note = 0, nom = '';
    (function voir(x, cle, prof) {
        if (typeof x === 'string') {
            const s = propre(x), n = SUR.test(cle) ? (/short/i.test(cle) ? 2 : 3) : SIMPLE.test(cle) ? 1 : 0;
            if (n > note && valable(s)) { note = n; nom = s; }
            return;
        }
        if (!x || typeof x !== 'object' || Buffer.isBuffer(x) || ArrayBuffer.isView(x) || prof > 5) return;
        // Texte enveloppe : { stationName: { value: 'X' } } garde la cle du dessus.
        for (const k of Object.keys(x).slice(0, 60)) if (!AUTRE.test(k)) voir(x[k], /^(value|text|string|_value|\d+)$/i.test(k) ? cle : k, prof + 1);
    })(v, '', 0);
    return nom;
}
/* Onde, frequence FM lisible et identite : une station FM change parfois de frequence ou fait defiler son nom. */
function identite(v) {
    const e = (v && v.stationListEntry) || v || {}, w = e.waveBand && typeof e.waveBand === 'object' ? (e.waveBand.name || e.waveBand.value) : e.waveBand;
    const onde = ONDE_DE[w] || (typeof w === 'number' ? ONDES[w] : '') || '', k = nombre(e.frequencyKhz), id = nombre(e.id);
    const freq = k >= 87000 && k <= 108500 ? (k / 1000).toFixed(1) + ' MHz' : '';
    return { onde: onde || (freq ? 'FM' : ''), freq, id, cle: id ? onde + '#' + id : k ? onde + '@' + k : '' };
}
const octetsDe = x => {
    if (!x) return null;
    if (Buffer.isBuffer(x)) return x;
    if (ArrayBuffer.isView(x)) return Buffer.from(x.buffer, x.byteOffset, x.byteLength);
    if (Array.isArray(x)) return Buffer.from(x);
    return typeof x === 'object' ? octetsDe(x.data !== undefined ? x.data : x.bytes) : null;
};
const SORTES = [['icone', /station_?(icon|logo)/i], ['diapo', /slide_?show/i], ['pochette', /album_?cover/i]];
/* { icone, diapo, pochette } : les octets trouves, null si la place existe mais est vide. */
function images(v) {
    const res = {};
    (function voir(x, prof) {
        if (!x || typeof x !== 'object' || prof > 4 || Buffer.isBuffer(x) || ArrayBuffer.isView(x) || Array.isArray(x)) return;
        for (const k of Object.keys(x).slice(0, 80)) {
            const s = SORTES.find(q => q[1].test(k));
            if (!s) { voir(x[k], prof + 1); continue; }
            const b = octetsDe(x[k]);
            if (b && b.length) res[s[0]] = b; else if (res[s[0]] === undefined) res[s[0]] = null;
        }
    })(v, 0);
    return res;
}
/* L'image elle-meme : certains messages posent un en-tete devant. */
function nettoyer(b) {
    for (let i = 0; i < Math.min(b.length - 8, 512); i++) {
        if ((b[i] === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47) || (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff)) return i ? b.slice(i) : b;
    }
    return null;
}

/* redemander() : relire le tuner. */
function creerStation(opts) {
    opts = opts || {};
    const maintenant = opts.now || Date.now, redemander = opts.redemander || (() => {});
    let st = null, recuA = -1e12, rang = 9, rangA = -1e12, brutNom = '';
    let vues = {}, numero = 0, montree = '';
    const tailles = { tuner: {}, fiche: {} };
    const fraiche = t => !!st && t - recuA < FRAIS_MS;

    function noter(sorte, octets, t) {
        const q = vues[sorte] || (vues[sorte] = { octets: null, img: null, a: -1e12, attente: null, erreur: '' });
        if (q.octets && q.octets.equals(octets)) return;
        // Restee de la station d'avant : le tuner change le nom avant l'image.
        if (st.avant[sorte] && st.avant[sorte].equals(octets)) return;
        // Un diaporama peut defiler : au plus une image toutes les 20 s, pour ne pas distraire.
        if (sorte === 'diapo' && q.img && t - q.a < DIAPO_MS) return;
        const copie = Buffer.from(octets), ici = vues;
        q.octets = copie; q.a = t;
        // Hors du signal : le decodage ne retarde ni la vitesse ni le bouton BC.
        setImmediate(() => {
            if (ici !== vues || q.octets !== copie) return;
            try {
                const nue = nettoyer(copie);
                if (!nue) throw new Error('ni PNG ni JPEG');
                q.img = { id: 'station' + (++numero), rgba: vignette(nue, true), n: TAILLE }; q.erreur = '';
            } catch (e) { q.erreur = copie.length + ' octets, début ' + copie.slice(0, 12).toString('hex') + ' : ' + (e && e.message || e); }
        });
    }
    return {
        /* champ : nom du champ lu. fiche : message Metadata, il complete l'image, jamais le nom. */
        recevoir(v, t, champ, fiche) {
            if (!v || typeof v !== 'object') return;
            const n = nomStation(v), q = identite(v), im = images(v), lieu = tailles[fiche ? 'fiche' : 'tuner'];
            Object.keys(im).forEach(k => { lieu[k] = Math.max(lieu[k] || 0, im[k] ? im[k].length : 0); });
            if (!fiche) {
                const r = Math.max(0, CHAMPS.indexOf(champ));
                if (r > rang && t - rangA < FRAIS_MS) return;             // le champ principal parle deja
                const nom = n || q.freq;
                if (!nom) { if (r <= rang) st = null; return; }
                rang = r; rangA = t; recuA = t;
                const cle = q.cle || cleNom(nom);
                if (!st || st.cle !== cle) {
                    const avant = {}; Object.keys(vues).forEach(k => { avant[k] = vues[k].octets; });
                    st = { cle, noms: {}, avant }; vues = {};
                    redemander();
                }
                // Nom qui defile en FM : celui qui revient le plus souvent.
                st.noms[nom] = (st.noms[nom] || 0) + 1;
                const l = Object.keys(st.noms); if (l.length > 20) st.noms = { [st.nom]: 5 };
                st.nom = !st.nom || st.noms[nom] > (st.noms[st.nom] || 0) ? nom : st.nom;
                st.onde = q.onde; st.freq = q.freq; st.id = q.id; brutNom = n;
            } else if (!st || (n && cleNom(n) !== cleNom(st.nom) && cleNom(n) !== cleNom(brutNom)) || (q.cle && q.cle !== st.cle)) return;   // autre station
            Object.keys(im).forEach(k => { if (im[k]) noter(k, im[k], t); });
        },
        nom: t => (fraiche(t) ? st.nom : ''),
        /* « DAB » ou « FM 99.5 MHz », pour la derniere ligne de la page. */
        onde: t => (fraiche(t) ? (st.freq && st.freq !== st.nom ? 'FM ' + st.freq : st.onde) : ''),
        /* ecran : image que BMW montre sur l'ecran central. Du plus sur au moins sur. */
        image(t, ecran) {
            if (!fraiche(t)) return null;
            const de = k => vues[k] && vues[k].img;
            const l = [['icône de la station', de('icone')], ['écran BMW', ecran], ['diaporama DAB+', de('diapo')], ['pochette du tuner', de('pochette')]].find(q => q[1]);
            montree = l ? l[0] : 'aucune';
            return l ? l[1] : null;
        },
        manque: t => fraiche(t) && !Object.keys(vues).some(k => vues[k].img),
        lignes(t) {
            const o = q => ['icône', 'diapo', 'pochette'].map(k => { const v = q[k === 'icône' ? 'icone' : k]; return k + ' ' + (v === undefined ? '-' : v); }).join(', ');
            const err = Object.keys(vues).filter(k => vues[k].erreur).map(k => k + ' ' + vues[k].erreur)[0];
            return [
                ['Station', fraiche(t) ? st.nom + (this.onde(t) ? ', ' + this.onde(t) : '') + ', id ' + st.id : 'en attente'],
                ['Image', this.image(t, null) ? montree : 'aucune image reçue'],
                ['Octets tuner', o(tailles.tuner)], ['Octets fiche', o(tailles.fiche)]
            ].concat(err ? [['Non lue', err]] : []);
        }
    };
}

/* Abonne tout ce que la voiture connait, relit quand il manque une image. -> { etats, demander, fermer } */
function brancher(signaux, instances, station, log) {
    const lecteurs = [], etats = {}, delais = [];
    let ferme = false;
    const court = i => (/Metadata$/.test(i) ? 'fiche' : 'tuner');
    function ouvrir(iface) {
        let cfg = null;
        try { cfg = signaux.loadConfig ? signaux.loadConfig(iface) : null; } catch (e) { if (!etats[court(iface)]) etats[court(iface)] = 'absent de cette voiture'; return; }
        const suite = l => l.slice(0, 4).forEach(inst => {
            const fiche = court(iface) === 'fiche', connus = cfg && cfg.fields ? CHAMPS.filter(c => cfg.fields[c]) : CHAMPS, h = {};
            connus.forEach(c => { h[c] = v => { try { etats[court(iface)] = 'reçu (' + inst + ')'; station.recevoir(v, Date.now(), c, fiche); } catch (e) { log.warn('station : ' + e); } }; });
            etats[court(iface)] = 'demandé (' + inst + ')';
            Promise.resolve().then(() => signaux.watch(iface, inst, h, log)).then(r => {
                if (r && r.error) { etats[court(iface)] = 'refusé : ' + String(r.error).slice(0, 60); return; }
                if (r && r.proxy && r.proxy.getValue) { lecteurs.push({ r, h, fiche }); demander(true); }
            }).catch(e => { etats[court(iface)] = 'refusé : ' + String(e && e.message || e).slice(0, 60); });
        });
        const c = cfg && cfg.instances && typeof cfg.instances === 'object' ? Object.keys(cfg.instances) : [];
        if (c.length) suite(c); else instances(iface, suite);
    }
    /* Une image pese lourd : 5 s pour repondre, contre 1 s pour un signal ordinaire. */
    function demander(tout) {
        if (ferme) return;
        lecteurs.forEach(q => Object.keys(q.h).forEach((c, i) => {
            if (!tout && !q.fiche && i > 0) return;
            if (q[c]) return;
            q[c] = true;
            const fini = () => { q[c] = false; };
            try { Promise.resolve(q.r.proxy.getValue(c, 5000)).then(v => { if (v && !ferme) q.h[c](v); }).then(fini, fini); } catch (e) { fini(); }
        }));
    }
    INTERFACES.concat(FICHES).forEach(ouvrir);
    let tour = 0;
    const veille = setInterval(() => { tour++; demander(station.manque(Date.now()) && tour % 3 === 0); }, 10000);
    return {
        etats, demander,
        // Nouvelle station : l'image arrive un peu apres le nom.
        bientot() { delais.splice(0).forEach(clearTimeout); [700, 3000, 8000].forEach(ms => delais.push(setTimeout(() => demander(true), ms))); },
        fermer() { ferme = true; clearInterval(veille); delais.forEach(clearTimeout); }
    };
}
module.exports = { INTERFACES, FICHES, CHAMPS, FRAIS_MS, DIAPO_MS, nomStation, identite, images, nettoyer, cleNom, creerStation, brancher };

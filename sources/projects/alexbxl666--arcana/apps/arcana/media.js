// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * media.js - ce que la voiture donne en plus du titre : pochette et temps.
 *
 * Pochette : HmiMediaState.coverArt, une image JPEG ou PNG (album, ou logo
 * de la station) qui arrive en morceaux ; a defaut, le fichier nomme par
 * CarPlay. Elle est reduite a TAILLE x TAILLE puis l'original est oublie.
 * Rien n'est enregistre, rien n'est envoye. Une pochette n'est jamais
 * montree sous un autre titre que le sien : dans le doute, vignette neutre.
 */
const fs = require('fs'), zlib = require('zlib');

const TAILLE = 144, OCTETS_MAX = 1536 * 1024, PIXELS_MAX = 1600 * 1600;
const AVANCE_MS = 1500;      // l'image peut arriver un peu avant son titre
const TEMPS_PERIME_MS = 30000;

const nombre = v => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; };
const nomDe = v => String(v && typeof v === 'object' ? (v.name !== undefined ? v.name : v.value) : v === undefined || v === null ? '' : v);
const estJpeg = b => b.length > 4 && b[0] === 0xff && b[1] === 0xd8;
const estPng = b => b.length > 33 && b.readUInt32BE(0) === 0x89504e47;

/* ---------- PNG : toutes profondeurs, entrelace ou non ---------- */
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
function decoderPng(b) {
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20), prof = b[24], type = b[25], canaux = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (!canaux || [1, 2, 4, 8, 16].indexOf(prof) < 0 || b[28] > 1 || !w || !h || w * h > PIXELS_MAX) throw new Error('PNG non gere');
    const morceaux = []; let palette = null, transp = null;
    for (let i = 8; i + 12 <= b.length;) {
        const n = b.readUInt32BE(i), nom = b.toString('latin1', i + 4, i + 8), corps = b.slice(i + 8, i + 8 + n);
        if (nom === 'IDAT') morceaux.push(corps); else if (nom === 'PLTE') palette = corps; else if (nom === 'tRNS') transp = corps;
        if (nom === 'IEND') break;
        i += 12 + n;
    }
    if (type === 3 && !palette) throw new Error('PNG incomplet');
    const bits = canaux * prof, pas = Math.max(1, bits >> 3), passes = (b[28] ? PASSES : [[0, 0, 1, 1]]).map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, w: Math.max(0, Math.ceil((w - x0) / dx)), h: Math.max(0, Math.ceil((h - y0) / dy)) })).filter(p => p.w && p.h);
    const besoin = passes.reduce((s, p) => s + p.h * (Math.ceil(p.w * bits / 8) + 1), 0);
    const brut = zlib.inflateSync(Buffer.concat(morceaux), { maxOutputLength: besoin + 65536 }), data = Buffer.alloc(w * h * 4);
    if (brut.length < besoin) throw new Error('PNG incomplet');
    const max = (1 << Math.min(prof, 8)) - 1;
    let pos = 0;
    for (const p of passes) {
        const ligne = Math.ceil(p.w * bits / 8);
        let haut = Buffer.alloc(ligne);
        for (let y = 0; y < p.h; y++) {
            const f = brut[pos], l = Buffer.from(brut.slice(pos + 1, pos + 1 + ligne)); pos += ligne + 1;
            for (let x = 0; x < ligne; x++) {
                const g = x >= pas ? l[x - pas] : 0, u = haut[x], c = x >= pas ? haut[x - pas] : 0;
                if (f === 1) l[x] += g; else if (f === 2) l[x] += u; else if (f === 3) l[x] += (g + u) >> 1;
                else if (f === 4) { const e = g + u - c, dg = Math.abs(e - g), du = Math.abs(e - u), dc = Math.abs(e - c); l[x] += dg <= du && dg <= dc ? g : du <= dc ? u : c; }
            }
            haut = l;
            // 16 bits : l'octet fort suffit. Moins de 8 bits : plusieurs points par octet.
            const lu = (x, k) => (prof === 8 ? l[x * canaux + k] : prof === 16 ? l[(x * canaux + k) * 2] : (l[(x * prof) >> 3] >> (8 - prof - (x * prof) % 8)) & max);
            for (let x = 0; x < p.w; x++) {
                const o = ((p.y0 + y * p.dy) * w + p.x0 + x * p.dx) * 4, a = lu(x, 0);
                if (type === 3) { data[o] = palette[a * 3]; data[o + 1] = palette[a * 3 + 1]; data[o + 2] = palette[a * 3 + 2]; data[o + 3] = transp && a < transp.length ? transp[a] : 255; }
                else if (canaux <= 2) { data[o] = data[o + 1] = data[o + 2] = prof < 8 ? Math.round(a * 255 / max) : a; data[o + 3] = canaux === 2 ? lu(x, 1) : 255; }
                else { data[o] = a; data[o + 1] = lu(x, 1); data[o + 2] = lu(x, 2); data[o + 3] = canaux === 4 ? lu(x, 3) : 255; }
            }
        }
    }
    return { width: w, height: h, data };
}
/* Carre central, reduit par moyenne ; la transparence tombe sur un fond sombre.
 * entier : toute l'image, avec des marges (un logo n'est pas toujours carre). */
function reduire(img, n, entier) {
    const cote = Math[entier ? 'max' : 'min'](img.width, img.height), x0 = Math.floor((img.width - cote) / 2), y0 = Math.floor((img.height - cote) / 2), d = img.data, out = Buffer.alloc(n * n * 4);
    const pas = cote / n, fond = [0x2a, 0x2f, 0x38];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const ax = x0 + Math.floor(x * pas), bx = Math.max(ax + 1, x0 + Math.floor((x + 1) * pas));
        const ay = y0 + Math.floor(y * pas), by = Math.max(ay + 1, y0 + Math.floor((y + 1) * pas));
        const s = [0, 0, 0]; let c = 0;
        for (let v = ay; v < by; v++) for (let u = ax; u < bx; u++) {
            const i = (v * img.width + u) * 4, a = u < 0 || v < 0 || u >= img.width || v >= img.height ? 0 : d[i + 3] / 255;
            for (let k = 0; k < 3; k++) s[k] += (a ? d[i + k] * a : 0) + fond[k] * (1 - a);
            c++;
        }
        const o = (y * n + x) * 4;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(s[k] / c);
        out[o + 3] = 255;
    }
    return out;
}
function vignette(octets, entier) {
    if (!octets || octets.length > OCTETS_MAX) throw new Error('image trop grosse');
    let img;
    if (estPng(octets)) img = decoderPng(octets);
    else if (estJpeg(octets)) img = require('./jpeg_js')(octets, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: PIXELS_MAX / 1e6, maxMemoryUsageInMB: 64 });
    else throw new Error('ni JPEG ni PNG');
    return reduire(img, TAILLE, entier);
}

/* ---------- temps de lecture ---------- */
function temps(v) {
    if (!v || typeof v !== 'object' || v.hasProgress === false) return null;
    let a = nombre(v.elapsed), b = nombre(v.total);
    if (a === null || b === null || a < 0 || b <= 0) return null;
    if (b > 21600) { a /= 1000; b /= 1000; }                  // millisecondes
    return b > 21600 ? null : { ecoule: Math.min(a, b), total: b };
}

function creerMedia(opts) {
    const now = opts.now || Date.now, log = opts.log || { info() {}, warn() {} };
    const plusTard = opts.setTimeout || setTimeout, lire = opts.lire || (f => new Promise((ok, ko) => fs.readFile(f, (e, b) => (e ? ko(e) : ok(b)))));
    let titre = '', titreAt = -1e12, premier = true;
    let partie = null, image = null, imageAt = -1e12, numero = 0, etat = 'en attente';
    let fichier = '', demander = null, enCours = null;
    let t = null, tAt = -1e12, lecture = null, sansTemps = false, sansTempsAt = -1e12, fichierOk = true, imageCarplay = false;
    const recus = [];                                 // derniers messages d'image, pour le Diagnostic
    const noter = s => { if (recus[recus.length - 1] !== s) { recus.push(s); if (recus.length > 5) recus.shift(); } };

    function recevoir(octets, source) {
        const at = now(), copie = Buffer.from(octets);
        enCours = copie;
        // Hors du signal : le decodage ne retarde ni la vitesse ni le bouton BC.
        setImmediate(() => {
            if (enCours !== copie) return;                     // une image plus recente est arrivee
            enCours = null;
            try {
                const rgba = vignette(copie);
                if (!image || !image.rgba.equals(rgba)) image = { id: ++numero, rgba, n: TAILLE };
                imageAt = at; imageCarplay = source === 'CarPlay'; etat = 'OUI, ' + source + ' ' + Math.round(copie.length / 1024) + ' Kio';
            } catch (e) { etat = 'illisible : ' + (e && e.message || e); log.warn('pochette ' + etat); }
        });
    }
    const valable = () => !!image && imageAt >= titreAt - AVANCE_MS;

    function coverArt(v) {
        if (!v || typeof v !== 'object' || /FOND/.test(nomDe(v.sink)) || v.sink === 1 || v.sink === 2) return;   // ecrans arriere
        const brut = v.coverArt, b = Buffer.isBuffer(brut) ? brut : ArrayBuffer.isView(brut) || Array.isArray(brut) ? Buffer.from(brut) : null;
        const total = nombre(v.totalSize) > 0 ? nombre(v.totalSize) : b ? b.length : 0, pos = nombre(v.offset) > 0 ? nombre(v.offset) : 0;
        noter([nomDe(v.sink) || '-', 'id ' + (nomDe(v.coverArtId) || '-'), (b ? b.length : 0) + '/' + total + ' @' + pos].join(' '));
        // Un message vide n'efface pas une image en cours d'arrivee : la suite peut encore venir.
        if (!total || !b || !b.length) { if (!valable()) etat = 'aucune pour ce titre'; return; }
        if (total > OCTETS_MAX) { partie = null; etat = 'trop grosse'; return; }
        const cle = [nomDe(v.coverArtId), nomDe(v.trackId), total].join(':');
        if (pos >= total) return;
        // Les morceaux peuvent arriver dans le desordre : chacun a sa place, l'image sort une fois complete.
        if (!partie || partie.cle !== cle) partie = { cle, buf: Buffer.alloc(total), bouts: [] };
        b.copy(partie.buf, pos, 0, total - pos);
        partie.bouts.push([pos, Math.min(total, pos + b.length)]);
        partie.bouts.sort((x, y) => x[0] - y[0]);
        const suite = partie.bouts.reduce((fin, q) => (q[0] <= fin ? Math.max(fin, q[1]) : fin), 0);
        if (partie.bouts.length > 4096) partie = null;
        else if (suite >= total) { const fini = partie.buf; partie = null; recevoir(fini, 'écran'); }
    }
    function lireFichier() {
        const f = fichier;
        if (!fichierOk || valable() || !/^\/(var|tmp|dev\/shm)\/[^\0]+$/.test(f) || f.indexOf('..') >= 0) return;
        Promise.resolve().then(() => lire(f)).then(b => { if (f === fichier && !valable()) recevoir(b, 'CarPlay'); }).catch(() => {});
    }
    function carplay(liste) {
        const l = Array.isArray(liste) ? liste : liste && Array.isArray(liste.currentItemMetadata) ? liste.currentItemMetadata : [];
        const e = l.find(x => x && /^(COVER_FILE|17)$/.test(nomDe(x.key).toUpperCase()));
        const v = e && (e.value && typeof e.value === 'object' ? Object.values(e.value).find(x => typeof x === 'string') : e.value);
        fichier = typeof v === 'string' ? v.replace(/^file:\/\//, '') : '';
    }
    // Appele avec ce qui joue ; un changement relance la recherche d'image. deCarplay :
    // le fichier de CarPlay n'est lu que si c'est bien sa chanson, jamais pour la radio.
    function morceau(cle, deCarplay) {
        fichierOk = deCarplay !== false;
        if (cle === titre) return;
        // Radio : la station est connue apres coup. Le logo recu depuis que la radio joue est le bon.
        const arrive = /^radio\|/.test(cle) && !/^radio\|/.test(titre) && sansTemps && !imageCarplay;
        titre = cle; titreAt = premier ? titreAt : arrive ? Math.min(now(), sansTempsAt) : now();
        if (!premier) t = null;
        premier = false;
        [1200, 3000].forEach(ms => plusTard(() => {
            if (titre !== cle || valable()) return;
            if (demander) { try { Promise.resolve(demander()).then(v => { if (titre === cle) coverArt(v); }).catch(() => {}); } catch (e) { /* facultatif */ } }
            lireFichier();
        }, ms));
    }
    return {
        coverArt, carplay, morceau,
        // L'ecran dit "pas de temps" (radio) : celui de CarPlay, en arriere-plan, est ignore.
        progression(v, deCarplay) {
            if (!deCarplay) { const n = !!v && v.hasProgress === false; if (n && !sansTemps) sansTempsAt = now(); sansTemps = n; }
            else if (sansTemps) return;
            t = temps(v); tAt = now();
        },
        // Vrai seulement si l'ecran central dit lui-meme qu'il n'y a pas de temps.
        sansTemps: () => sansTemps,
        recus: () => recus.slice(),
        lecture(v) { const n = nombre(v && typeof v === 'object' ? v.playerState : v), s = nomDe(v && v.playerState !== undefined ? v.playerState : v); lecture = n !== null ? n === 1 : /PAUSE|STOP|IDLE/i.test(s) ? false : /PLAY/i.test(s) ? true : null; },
        demanderAvec(fn) { demander = fn; },
        pochette: () => (valable() ? image : null),
        // Secondes entre deux envois comptees seulement si la lecture est confirmee.
        temps() {
            const age = now() - tAt;
            if (!t || age > TEMPS_PERIME_MS) return null;
            const e = Math.min(t.total, t.ecoule + (lecture === true ? age / 1000 : 0));
            return { ecoule: e, total: t.total, part: e / t.total };
        },
        etat: () => etat
    };
}
module.exports = { creerMedia, vignette, decoderPng, temps, TAILLE };

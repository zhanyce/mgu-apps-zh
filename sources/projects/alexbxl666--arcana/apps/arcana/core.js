// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * core.js - noyau fonctionnel ARCANA, sans dependance affichage.
 * Transforme les valeurs brutes SOME/IP (telles que le kit les livre)
 * en un modele sur, avec peremption par source :
 *  - aucune donnee perimee n'est presentee comme reelle ;
 *  - aucun signal invente : absent/perime = null / « non disponible » ;
 *  - lecture seule : rien n'est ecrit vers la voiture, aucun VIN lu.
 *
 * Sources (memes declarations que l'application deja installee sur la
 * voiture d'Alex, voir app.json) :
 *  vitesse  Vehicle2.statusCarSpeed2            x0.015625 km/h, 65535 = invalide
 *  regime   CDS.statusEngineSpeed2              actualValueRPMEngineCrankshaft x0.25
 *  temper.  CDS.statusEngineTemperature         brut - 48, 255 invalide
 *  mode     FES.statusFESVehicleDynamicSwitchHMI  codes 1-3 Sport,
 *           4-6 Comfort, 7-9 Eco Pro, 10 Adaptive (noms aussi acceptes)
 *  media    HmiMediaState.playerMetadata (HMI_CID) +
 *           MediaPlayer.currentItemMetadata (CarPlayMedia) : titre/artiste
 *  bouton BC body.Light.IndicatorSteeringColumn  bit 0x40
 *           (operationColumnStalks), actif tant que tenu.
 * Signaux optionnels (declares _optional dans app.json, menu BC
 * compteur a droite ; absents/refuses/perimes = null, jamais
 * inventes, l'installation ne depend pas d'eux) :
 *  tpms     vehicle.TPMS statusTyrePressure / statusTargetTyrePressure
 *           / statusTyreTemperature (memes declarations et decodage
 *           que l'application deja installee sur la voiture d'Alex)
 *  gforce   vehicle.CDS2 statusLongitudinal/LateralAcceleration-
 *           MassCenter, champs *AccelerationCentreOfGravity,
 *           (brut x 0,002 - 65) / 9,81, en g, 65535 invalide
 *  boost    FES statusSwitchDriveDynamicSport2, champ
 *           displayBoostPressure, brut x 0,01 bar, 255 invalide
 *           (displaySportPowertrain porte la puissance affichee,
 *           pas le boost : ne pas le brancher pour ca)
 *  outside  infrastructure.EnvironmentalInformation
 *           ExteriorTemperature, temperatureExterior x 0,5 - 40,
 *           255 invalide (declaration des manifestes communautaires)
 * Sans eux, le Diagnostic affiche
 * « non disponible », jamais une valeur devinee.
 */
var couleurs = require('./couleurs');

/* Peremption par source. tpms : meme delai que l'app installee
 * (les capteurs n'emettent qu'en roulant, par intermittence).
 * gforce/boost : signaux rapides, perimes vite plutot que figes.
 * outside : broadcast lent, 5 min. */
var TIMEOUTS = { speed: 2500, rpm: 3000, temps: 60000, mode: 300000, media: 900000,
                 tpms: 600000, gforce: 3000, boost: 5000, outside: 300000 };
var MOVING_KMH = 3;          // au-dessus : plus aucun changement de reglage
var VIDE_MS = 20000;          // ecran sans titre depuis ce temps : musique arretee
var BC_DEBOUNCE_MS = 400;    // deux cycles BC ne peuvent pas se suivre de plus pres

function isNum(v) { return typeof v === 'number' && isFinite(v); }
/* Un enum SOME/IP arrive en nombre, en nom, ou en { value } selon le service. */
function num(v, names) {
    if (isNum(v)) return v;
    if (v && typeof v === 'object') return num(v.value !== undefined ? v.value : v._value, names);
    if (typeof v === 'string') {
        if (names && names[v] !== undefined) return names[v];
        var n = Number(v);
        return v.trim() !== '' && isFinite(n) ? n : null;
    }
    return null;
}
function holder(v, key, depth) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    if (v[key] !== undefined) return v;
    if ((depth || 0) >= 2) return null;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
        var f = holder(v[keys[i]], key, (depth || 0) + 1);
        if (f) return f;
    }
    return null;
}

/* ---------------- decodages unitaires (testes) ---------------- */

function decodeSpeed(v) {
    var raw = v && typeof v === 'object' ? num(v.speedVehicleCentreOfGravity) : num(v);
    if (raw === null || raw < 0 || raw >= 65535) return null;
    var kmh = raw * 0.015625;
    return kmh <= 400 ? kmh : null;
}
function decodeRpm(v) {
    var raw = v && typeof v === 'object' ? num(v.actualValueRPMEngineCrankshaft) : num(v);
    if (raw === null || raw < 0 || raw >= 65535) return null;
    var rpm = raw * 0.25;
    return rpm <= 12000 ? rpm : null;
}
/* Temperatures moteur CDS statusEngineTemperature :
 * temperatureEngineDrive = refroidissement,
 * temperatureEngineOilDrive = huile, brut - 48, 255 invalide. */
function decodeTemps(v) {
    var h = holder(v, 'temperatureEngineOilDrive') || holder(v, 'temperatureEngineDrive') || v;
    if (!h || typeof h !== 'object') return null;
    function temp(raw) {
        var n = num(raw);
        if (n === null || n < 0 || n >= 255) return null;
        var c = n - 48;
        return c >= -40 && c <= 180 ? c : null;
    }
    var oil = temp(h.temperatureEngineOilDrive);
    var coolant = temp(h.temperatureEngineDrive);
    return oil === null && coolant === null ? null : { oilC: oil, coolantC: coolant };
}
/* Mode conduite reel FES, declare rs (type exact des manifestes
 * communautaires ; en broadcast il avait fait refuser une installation). */
function decodeMode(v) {
    var h = holder(v, 'actualValueModeDrivingExperience') || v;
    var raw = h && typeof h === 'object' ? h.actualValueModeDrivingExperience : h;
    var n = num(raw);
    if (n === null) {
        var str = String(raw || '').toUpperCase();
        if (/SPORT|BOOST/.test(str)) return 'SPORT';
        if (/ECO/.test(str)) return 'ECO PRO';
        if (/COMFORT|ADAPTIV/.test(str)) return 'COMFORT';
        return null;
    }
    if (n >= 1 && n <= 3) return 'SPORT';
    if (n >= 4 && n <= 6) return 'COMFORT';
    if (n >= 7 && n <= 9) return 'ECO PRO';
    if (n === 10) return 'ADAPTIVE';
    return null;
}
/* Bouton BC du commodo gauche : bit 0x40 de
 * body.Light/IndicatorSteeringColumn (operationColumnStalks),
 * actif tant que tenu. Detection deja presente en Diagnostic dans
 * l'application installee ; l'action (cycle palettes a l'arret) est
 * nouvelle ici et reste a prouver voiture garee. Le BC natif
 * change aussi ses pages : cette application ne peut ni l'empecher
 * ni le masquer, les deux effets coexistent. */
function decodeStalk(v) {
    var h = holder(v, 'operationColumnStalks') || v;
    var n = h && typeof h === 'object' ? num(h.operationColumnStalks) : num(h);
    if (n === null || n < 0 || n > 255) return null;
    return { byte: n, bc: (n & 0x40) !== 0 };
}
/* Pressions pneus TPMS optionnelles, decodage identique a
 * l'application deja installee : de.bmw.infotainment.vehicle.TPMS,
 * membres rs. statusTyrePressure actualValuePressureTyreFLH/FRH/
 * RLH/RRH : 0,1 x brut dans l'unite pression de la voiture (bar,
 * psi ou kPa, plages sans recouvrement), >= 65532 = aucune donnee.
 * statusTargetTyrePressure targetPressureTyre* : meme echelle.
 * statusTyreTemperature actualValueTemperatureTyre* : degres
 * voiture + 40, 65535 = aucune donnee. Rien n'est invente : champ
 * absent/invalide = null par coin, aucun coin valide = null. */
var TPMS_CORNERS = [['fl', 'FLH'], ['fr', 'FRH'], ['rl', 'RLH'], ['rr', 'RRH']];
function tpmsBar(raw) {
    var n = num(raw);
    if (n === null || n <= 0 || n >= 65532) return null;
    var v = n * 0.1;
    if (v >= 0.5 && v <= 6) return v;              /* bar */
    if (v > 6 && v <= 60) return v / 14.5038;      /* psi -> bar */
    if (v > 60 && v <= 600) return v * 0.01;       /* kPa -> bar */
    return null;
}
function decodeTpms(v, kind) {
    if (!v || typeof v !== 'object') return null;
    var prefix = kind === 'tgt' ? 'targetPressureTyre'
        : kind === 'temp' ? 'actualValueTemperatureTyre'
        : 'actualValuePressureTyre';
    var h = holder(v, prefix + 'FLH') || v;
    var out = {}, any = false;
    TPMS_CORNERS.forEach(function (c) {
        var raw = h[prefix + c[1]];
        var val;
        if (kind === 'temp') {
            var n = num(raw);
            val = (n === null || n >= 65535) ? null : n - 40;
            if (val !== null && (val < -40 || val > 150)) val = null;
        } else val = tpmsBar(raw);
        out[c[0]] = val;
        if (val !== null) any = true;
    });
    return any ? out : null;
}
/* G-force CDS2 optionnelle : statusLongitudinalAcceleration-
 * MassCenter / statusLateralAccelerationMassCenter, champs
 * longitudinal/lateralAccelerationCentreOfGravity.
 * g = (brut x 0,002 - 65) / 9,81 ; 65535 = aucune donnee.
 * Plausibilite : au-dela de 3 g ce n'est plus une mesure de
 * conduite (brut 0 vaudrait -6,6 g) : rejete, jamais affiche. */
function decodeGforce(v, axis) {
    var field = axis === 'lat' ? 'lateralAccelerationCentreOfGravity'
                               : 'longitudinalAccelerationCentreOfGravity';
    var raw;
    if (v && typeof v === 'object') {
        var h = holder(v, field) || v;
        raw = num(h[field]);
    } else raw = num(v);
    if (raw === null || raw < 0 || raw >= 65535) return null;
    var g = (raw * 0.002 - 65) / 9.81;
    return g >= -3 && g <= 3 ? g : null;
}
/* Boost FES optionnel : statusSwitchDriveDynamicSport2, champ
 * displayBoostPressure, brut x 0,01, 255 = aucune donnee.
 * Unite : celle des sport displays de la voiture, donc bar sur
 * une voiture reglee en bar (cas d'Alex, Europe) ; sur une
 * voiture reglee en psi le pas vaut 0,1 psi et la valeur lue ici
 * serait fausse : le signal d'unites n'est pas branche, ne pas
 * presenter ce chiffre comme universel. 0 est une vraie valeur
 * (pas de suralimentation), pas une absence. */
function decodeBoost(v) {
    var raw;
    if (v && typeof v === 'object') {
        var h = holder(v, 'displayBoostPressure') || v;
        raw = num(h.displayBoostPressure);
    } else raw = num(v);
    if (raw === null || raw < 0 || raw >= 255) return null;
    return raw * 0.01;
}
/* Temperature exterieure optionnelle :
 * de.bmw.infrastructure.EnvironmentalInformation, membre
 * ExteriorTemperature (broadcast 's'), champ temperatureExterior,
 * brut x 0,5 - 40 degres C, 255 = aucune donnee. */
function decodeOutside(v) {
    var raw;
    if (v && typeof v === 'object') {
        var h = holder(v, 'temperatureExterior') || v;
        raw = num(h.temperatureExterior);
    } else raw = num(v);
    if (raw === null || raw < 0 || raw >= 255) return null;
    var c = raw * 0.5 - 40;
    return c >= -40 && c <= 60 ? c : null;
}
/* Media texte reel : titre + artiste seulement, aucune pochette,
 * aucune parole, aucun reseau. */
function mediaText(v) {
    var x = v, i, keys, k;
    for (i = 0; i < 3 && x && typeof x === 'object' && !Array.isArray(x); i++) {
        keys = Object.keys(x); k = null;
        keys.forEach(function (q) { if (!k && typeof x[q] === 'string') k = q; });
        if (k) { x = x[k]; break; }
        if (!keys.length) break;
        x = x[keys[0]];
    }
    if (typeof x !== 'string' && typeof x !== 'number') return '';
    return String(x).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
        .replace(/\s+/g, ' ').trim().slice(0, 120);
}
function mediaRole(v) {
    var raw = v && typeof v === 'object' ? (v.name !== undefined ? v.name : v.value) : v;
    var t = String(raw === undefined || raw === null ? '' : raw).toUpperCase();
    if (t === '3' || /(^|_)TITLE$/.test(t)) return 'title';
    if (t === '5' || /(^|_)ARTIST$/.test(t)) return 'artist';
    if (t === '7' || /(^|_)ALBUM$/.test(t)) return 'album';
    return null;
}
function mediaJunk(t) {
    return /^(screen mirroring|aucune information disponible\.?|no information available\.?|unknown( artist| title)?|inconnu|sans titre|not available|--|n\/a)$/i.test(String(t || '').trim());
}
/* Jour / nuit envoye par la voiture (1 ou TAG, 2 ou NACHT), sinon null. */
function decodeNuit(v) {
    var x = v && typeof v === 'object' ? v.dayNightChangeOver : v;
    x = x && typeof x === 'object' ? (x.name !== undefined ? x.name : x.value) : x;
    if (x === 2 || /^(NACHT|NIGHT)$/i.test(String(x))) return true;
    if (x === 1 || /^(TAG|DAY)$/i.test(String(x))) return false;
    return null;
}
function decodeMedia(v, source) {
    var out = { title: '', artist: '', source: source || 'hmi' };
    if (source === 'carplay') {
        var list = Array.isArray(v) ? v : holder(v, 'currentItemMetadata');
        if (!Array.isArray(list)) return null;
        list.forEach(function (e) {
            var r = e && mediaRole(e.key);
            if ((r === 'title' || r === 'artist') && !out[r]) out[r] = mediaText(e.value);
        });
    } else {
        var d = holder(v, 'firstLineText') || holder(v, 'secondLineText') || v;
        if (!d || typeof d !== 'object') return null;
        [['firstLineText', 'firstLineType', 'title'],
         ['secondLineText', 'secondLineType', 'artist']].forEach(function (line) {
            var ty = d[line[1]], role = { 1: 'artist', 2: 'album', 3: 'title' }[ty] || mediaRole(ty) || line[2];
            var txt = mediaText(d[line[0]]);
            if (txt && (role === 'title' || role === 'artist') && !out[role]) out[role] = txt;
        });
    }
    if (mediaJunk(out.title)) out.title = '';
    if (mediaJunk(out.artist)) out.artist = '';
    return out.title || out.artist ? out : null;
}

/* Ecran central : ce qui joue VRAIMENT, toutes sources. Pour la radio, les
 * lignes ne sont pas typees : station, puis texte (titre en cours), parfois la
 * frequence. -> { title, artist, album, radio, freq } ou null. */
var FREQUENCE = /^\W*(((FM|AM|DAB\+?)\s*)\d{2,4}([.,]\d{1,2})?|\d{2,4}([.,]\d{1,2})?\s*(MHz|kHz|FM|AM)|\d{2,3}[.,]\d{1,2})\W*$/i;
function decodeEcran(v) {
    var d = holder(v, 'firstLineText') || holder(v, 'threeRowText') || holder(v, 'secondLineText') || v;
    if (!d || typeof d !== 'object') return null;
    var role = function (t) { return { 1: 'artist', 2: 'album', 3: 'title' }[t] || mediaRole(t); };
    var l1 = mediaText(d.firstLineText), l2 = mediaText(d.secondLineText), r1 = role(d.firstLineType), r2 = role(d.secondLineType);
    var trois = typeof d.threeRowText === 'string' ? d.threeRowText.split(/[\r\n]+/).map(mediaText) : [mediaText(d.threeRowText)];
    var u = d.uiType, ui = String(u && typeof u === 'object' ? (u.name !== undefined ? u.name : u.value) : u || '').toUpperCase();
    var lignes = [l1, l2].concat(trois).filter(function (x, i, l) { return x && !mediaJunk(x) && l.indexOf(x) === i; });
    if (!lignes.length) return null;
    if (/THREE_ROWS|RADIO|TUNER/.test(ui) || (!r1 && !r2 && lignes.some(function (x) { return FREQUENCE.test(x); }))) {
        var bandes = /^(FM|AM|DAB\+?|UKW)$/i;
        var freq = lignes.filter(function (x) { return FREQUENCE.test(x); })[0] || '';
        var noms = lignes.filter(function (x) { return !FREQUENCE.test(x) && !bandes.test(x); });
        return { title: noms[0] || freq, artist: noms.slice(1, 3).join(' - '), album: '', radio: true, freq: noms.length ? freq : '' };
    }
    /* reste : le texte que l'ecran donne EN PLUS du titre et de l'artiste. Album pour
     * une chanson ; pour une radio qui type ses lignes, c'est la station (voir radioTypee). */
    var reste = [[l1, r1], [l2, r2]].filter(function (x) { return x[0] && !x[1] && (r1 || r2); }).map(function (x) { return x[0]; }).concat(trois)
        .filter(function (x) { return x && !mediaJunk(x); });
    var out = { title: '', artist: '', album: '', radio: false, freq: '', reste: reste };
    [[l1, r1, 'title'], [l2, r2, 'artist']].forEach(function (x) {
        var k = x[1] || (r1 || r2 ? null : x[2]);
        if (x[0] && k && !mediaJunk(x[0]) && !out[k]) out[k] = x[0];
    });
    if (!r1 && !r2 && !out.title) out.title = lignes[0];
    return out.title || out.artist || out.album ? out : null;
}
/* Certaines radios (DAB, 0.15.0) arrivent comme une chanson : titre et artiste
 * types. Elles se reconnaissent a l'absence de temps, annoncee par l'ecran. La
 * station n'est affichee que si l'ecran la donne : jamais devinee. */
function radioTypee(ecran) {
    if (!ecran || ecran.radio || !ecran.title) return ecran;
    var connus = [ecran.title, ecran.artist].map(function (x) { return String(x || '').toLowerCase(); });
    var l = (ecran.reste || []).filter(function (x) { return connus.indexOf(x.toLowerCase()) < 0; });
    var freq = l.filter(function (x) { return FREQUENCE.test(x); })[0] || '';
    var station = l.filter(function (x) { return !FREQUENCE.test(x) && !/^(FM|AM|DAB\+?|UKW)$/i.test(x); })[0] || '';
    return station ? { title: station, chanson: ecran.title, artist: ecran.artist, album: '', radio: true, freq: freq } : ecran;
}
/* Source choisie sur l'ecran central (HmiMediaState.menu) : FM, AM, CARPLAY, USB... ou ''. */
var GENRES = ['', '', '', 'PRESETS', 'SDARS', 'FM', 'AM', 'TRF', 'RADIO', 'TV', 'ONLINE_ENTERTAINMENT', 'MUSIC_COLLECTION', 'USB', 'SMARTPHONE', 'BLUETOOTH', 'MIRACAST', 'CARPLAY', 'DISC', 'HDMI_MHL'];
var RADIOS = /^(FM|AM|TRF|RADIO|PRESETS|SDARS|DAB|FM_DAB)$/;
function decodeSource(v) {
    if (!v || typeof v !== 'object' || !Array.isArray(v.menuEntries)) return '';
    var id = function (x) { return x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x); };
    var choix = id(v.selectedEntryId), l = v.menuEntries.filter(function (e) { return e && typeof e === 'object' && choix && id(e.id) === choix; });
    if (l.length !== 1) return '';                    // deux entrees pour un choix : on ne tranche pas
    var k = l[0].iconKind; if (k && typeof k === 'object') k = k.name !== undefined ? k.name : k.value;
    k = isNum(k) ? GENRES[k] || '' : String(k || '').toUpperCase();
    return /^(UNDEFINED|NO_ICON|MEDIA_OVERVIEW)?$/.test(k) ? '' : k;
}
/* L'ecran central decide. CarPlay continue d'envoyer sa chanson en arriere-plan
 * pendant la radio : il ne sert qu'a completer la MEME chanson, ou si l'ecran
 * ne dit rien. cle : change quand la pochette doit changer. */
/* station : { nom, onde } donnes par le tuner. radio : vrai seulement si l'ecran dit a la fois
 * « source radio » et « pas de temps ». Faux ne prouve rien : on se fie alors a l'absence de temps. */
function choisirMedia(ecran, cp, sansTemps, station, radio) {
    var pareil = function (a, b) { return !!a && !!b && a.toLowerCase() === b.toLowerCase(); };
    var fini = function (m) { m.cle = m.radio ? 'radio|' + m.title : m.title + '|' + m.artist; return m; };
    if (typeof station === 'string') station = { nom: station, onde: '' };
    var nom = station && station.nom, onde = (station && station.onde) || '';
    // La radio joue, l'ecran n'a pas de texte (souvent en FM) : la station seule, jamais la chanson CarPlay en pause.
    if (!ecran && radio === true) return nom ? fini({ title: nom, chanson: '', artist: '', radio: true, freq: onde, carplay: false }) : null;
    if (!ecran) return cp ? fini({ title: cp.title, artist: cp.artist, radio: false, freq: '', carplay: true }) : null;
    var titre = ecran.title, meme = !!cp && !ecran.radio && (titre ? pareil(titre, cp.title) : pareil(ecran.artist, cp.artist));
    // Texte reste de CarPlay alors que la radio vient de commencer.
    if (radio === true && meme && nom) return fini({ title: nom, chanson: '', artist: '', radio: true, freq: onde, carplay: false });
    if (nom && ecran.radio && !pareil(ecran.title, nom)) ecran = { title: nom, chanson: FREQUENCE.test(ecran.title) ? '' : ecran.title, artist: ecran.artist, radio: true, freq: onde || ecran.freq };
    else if (ecran.radio && nom && onde) ecran = { title: ecran.title, chanson: ecran.chanson, artist: ecran.artist, radio: true, freq: onde };
    if (sansTemps && !meme) {
        ecran = radioTypee(ecran);
        // Le tuner donne la station que l'ecran ne donne pas.
        if (nom && !ecran.radio) ecran = { title: nom, chanson: pareil(titre, nom) ? '' : titre, artist: ecran.artist, radio: true, freq: onde };
        else if (onde && !ecran.freq) ecran.freq = onde;
    }
    if (ecran.radio) return fini({ title: ecran.title, chanson: ecran.chanson || '', artist: ecran.artist, radio: true, freq: ecran.freq, carplay: false });
    if (!titre && meme) titre = cp.title;
    var artiste = ecran.artist || (meme ? cp.artist : '');
    return fini({ title: titre || artiste || ecran.album, artist: titre ? artiste : '', radio: false, freq: '', carplay: meme });
}

/* ---------------- decisions pures (testees) ---------------- */

/* Changement de reglage/palette : bloque en roulant et vitesse
 * inconnue, par prudence. Le retour a l'origine (off) reste toujours
 * possible : il ne passe pas par cette porte. */
function canChange(speedKmh) {
    if (speedKmh === null || speedKmh === undefined) {
        return { ok: false, why: 'vitesse inconnue, changement bloqué par prudence' };
    }
    if (speedKmh > MOVING_KMH) {
        return { ok: false, why: 'en roulant (' + Math.round(speedKmh) + ' km/h), arrête-toi pour changer' };
    }
    return { ok: true, why: 'à l\'arrêt' };
}

/* Palette selon mode conduite reel (reglage on/off, defaut off).
 * Appliquee seulement si le signal FES est frais : absent ou perime,
 * on garde le choix manuel, on n'invente aucun mode. L'epaisseur, le
 * halo, l'intensite et la calibration de l'utilisateur sont conserves,
 * seuls le mode (Presets) et la palette sont imposes. */
var DRIVE_MODE_PALETTES = { 'COMFORT': 'sunset', 'SPORT': 'm', 'ECO PRO': 'ice', 'ADAPTIVE': 'sunset' };
/* choix(mode) : couleurs voulues pour ce mode (0.16.0), {} = les couleurs manuelles.
 * Epaisseur et halo ne changent jamais ici : la bande garde sa forme en roulant. */
function effectiveColourSettings(base, model, autoOn, choix) {
    var cal = couleurs.normalize(base);
    if (!autoOn || !model || !model.modeFresh || !model.mode ||
            !DRIVE_MODE_PALETTES[model.mode]) {
        return { settings: cal, source: 'manuel', palette: cal.palette };
    }
    var voulu = (choix && choix(model.mode)) || { mode: 'preset', palette: DRIVE_MODE_PALETTES[model.mode] };
    var eff = couleurs.normalize(Object.assign({}, cal, voulu, { thickness: cal.thickness, halo: cal.halo }));
    return { settings: eff, source: 'mode conduite ' + model.mode, palette: eff.palette };
}

/* Bouton BC : cycle des palettes Presets, a l'arret seulement.
 * Bloque en roulant, vitesse inconnue, affichage off, reglage BC off,
 * et en rafale (debounce). Un appui tenu ne compte qu'une fois (front
 * montant cote etat). Si la palette automatique par mode conduite est
 * active, l'appui BC est un choix manuel : il la desactive
 * (turnAutoOff) pour que la palette choisie reste celle affichee.
 * La calibration (decalages/echelle) n'est jamais touchee. */
function bcCycle(current, speedKmh, opts) {
    opts = opts || {};
    if (!opts.enabled) return { ok: false, why: 'cycle BC desactive dans les reglages' };
    if (opts.show === false) return { ok: false, why: 'affichage off : BC sans effet' };
    var gate = canChange(speedKmh);
    if (!gate.ok) return { ok: false, why: gate.why };
    if (opts.now !== undefined && opts.lastCycleAt &&
            opts.now - opts.lastCycleAt < BC_DEBOUNCE_MS) {
        return { ok: false, why: 'appuis trop rapproches' };
    }
    var cal = couleurs.normalize(current);
    var idx = -1;
    if (cal.mode === 'preset') {
        couleurs.PALETTES.forEach(function (p, i) { if (p.id === cal.palette) idx = i; });
    }
    var next = couleurs.PALETTES[(idx + 1) % couleurs.PALETTES.length];
    return {
        ok: true, why: 'palette suivante a l\'arret',
        patch: { mode: 'preset', palette: next.id, thickness: next.thickness,
                 halo: next.halo, intensity: next.intensity },
        turnAutoOff: !!opts.autoOn
    };
}

/* ---------------- etat complet ---------------- */

function createState(opts) {
    opts = opts || {};
    var now0 = opts.now || Date.now;
    var s = {
        speed: null, speedAt: 0, rpm: null, rpmAt: 0,
        temps: null, tempsAt: 0, mode: null, modeAt: 0,
        ecran: null, ecranAt: 0, ecranVide: 0, carplay: null, carplayAt: 0,
        tpmsP: null, tpmsPAt: 0, tpmsTgt: null, tpmsTgtAt: 0,
        tpmsTemp: null, tpmsTempAt: 0,
        gLong: null, gLongAt: 0, gLat: null, gLatAt: 0,
        boost: null, boostAt: 0, outside: null, outsideAt: 0,
        stalkByte: null, bcHeld: false, bcCount: 0, bcAt: 0,
        sub: {}
    };
    return {
        /* L'ecran annonce lui-meme "pas de temps" : radio. */
        sansTemps: function (v) { s.sansTemps = v === true; },
        station: function (lire) { s.station = lire; },
        source: function (v) { var k = decodeSource(v); if (k) { s.source = k; } return s.source || ''; },
        setSub: function (key, status) { s.sub[key] = status; },
        feed: function (key, value, now) {
            now = now || now0();
            try {
                if (key === 'speed') { var v1 = decodeSpeed(value); if (v1 !== null) { s.speed = v1; s.speedAt = now; } }
                else if (key === 'rpm') { var v2 = decodeRpm(value); if (v2 !== null) { s.rpm = v2; s.rpmAt = now; } }
                else if (key === 'temps') { var v3 = decodeTemps(value); if (v3) { s.temps = v3; s.tempsAt = now; } }
                else if (key === 'mode') { var vm = decodeMode(value); if (vm) { s.mode = vm; s.modeAt = now; } }
                else if (key === 'mediaHmi') {
                    /* Une valeur vide d'un instant n'efface rien ; vide depuis 20 s, plus rien ne joue. */
                    var ve = decodeEcran(value);
                    if (ve) { s.ecran = ve; s.ecranAt = now; s.ecranVide = 0; }
                    else if (!s.ecranVide) s.ecranVide = now;
                    else if (now - s.ecranVide >= VIDE_MS) s.ecran = null;
                }
                else if (key === 'mediaCarplay') {
                    var vc = decodeMedia(value, 'carplay');
                    if (vc) {
                        /* Envoi partiel de la meme chanson : l'artiste deja recu reste. */
                        if (!vc.artist && s.carplay && vc.title && vc.title === s.carplay.title) vc.artist = s.carplay.artist;
                        s.carplay = vc; s.carplayAt = now;
                    }
                }
                /* Signaux optionnels menu BC : memes cles feed que
                 * l'app installee pour le TPMS. Une valeur invalide
                 * ne remplace rien : la derniere valide perime
                 * d'elle-meme via TIMEOUTS, jamais figee. */
                else if (key === 'tpmsP' || key === 'tpmsTgt' || key === 'tpmsTemp') {
                    var vtp = decodeTpms(value,
                        key === 'tpmsTgt' ? 'tgt' : key === 'tpmsTemp' ? 'temp' : 'p');
                    if (vtp) { s[key] = vtp; s[key + 'At'] = now; }
                }
                else if (key === 'gLong' || key === 'gLat') {
                    var vg = decodeGforce(value, key === 'gLat' ? 'lat' : 'long');
                    if (vg !== null) { s[key] = vg; s[key + 'At'] = now; }
                }
                else if (key === 'boost') {
                    var vb = decodeBoost(value);
                    if (vb !== null) { s.boost = vb; s.boostAt = now; }
                }
                else if (key === 'outside') {
                    var vo = decodeOutside(value);
                    if (vo !== null) { s.outside = vo; s.outsideAt = now; }
                }
                else if (key === 'stalk') {
                    var vst = decodeStalk(value);
                    if (vst) {
                        var rising = vst.bc && !s.bcHeld;
                        if (rising) { s.bcCount++; s.bcAt = now; }
                        s.bcHeld = vst.bc; s.stalkByte = vst.byte;
                    }
                }
            } catch (e) { /* une valeur inattendue ne doit jamais tuer l'app */ }
        },
        model: function (now) {
            var fresh = function (at, key) { return at > 0 && now - at <= TIMEOUTS[key]; };
            var speed = fresh(s.speedAt, 'speed') ? s.speed : null;
            var temps = fresh(s.tempsAt, 'temps') ? s.temps : null;
            var modeFresh = fresh(s.modeAt, 'mode') && !!s.mode;
            /* Optionnels : null si absents ou perimes, par source.
             * tpms/gforce ne sont des objets que si au moins une
             * sous-source est fraiche ; chaque sous-champ perime
             * independamment (null), jamais complete par invention. */
            var tpms = (fresh(s.tpmsPAt, 'tpms') || fresh(s.tpmsTgtAt, 'tpms') ||
                        fresh(s.tpmsTempAt, 'tpms')) ? {
                p: fresh(s.tpmsPAt, 'tpms') ? s.tpmsP : null,
                tgt: fresh(s.tpmsTgtAt, 'tpms') ? s.tpmsTgt : null,
                temp: fresh(s.tpmsTempAt, 'tpms') ? s.tpmsTemp : null
            } : null;
            var gLong = fresh(s.gLongAt, 'gforce') ? s.gLong : null;
            var gLat = fresh(s.gLatAt, 'gforce') ? s.gLat : null;
            var gforce = (gLong === null && gLat === null) ? null : {
                long: gLong, lat: gLat,
                total: (gLong === null || gLat === null) ? null
                    : Math.sqrt(gLong * gLong + gLat * gLat)
            };
            return {
                now: now,
                speedKmh: speed,
                rpm: fresh(s.rpmAt, 'rpm') ? s.rpm : null,
                oilC: temps ? temps.oilC : null,
                coolantC: temps ? temps.coolantC : null,
                mode: modeFresh ? s.mode : null,
                modeFresh: modeFresh,
                media: choisirMedia(fresh(s.ecranAt, 'media') ? s.ecran : null, fresh(s.carplayAt, 'media') ? s.carplay : null, s.sansTemps, s.station ? s.station(now) : null, s.sansTemps && RADIOS.test(s.source || '')),
                /* Menu BC compteur (droite) : tpms {p,tgt,temp} en
                 * bar / bar / degres C par coin {fl,fr,rl,rr},
                 * gforce {long,lat,total} en g, boost en bar,
                 * outsideC en degres C. Tous null si absent/perime :
                 * l'affichage montre alors « non disponible ». */
                tpms: tpms,
                gforce: gforce,
                boost: fresh(s.boostAt, 'boost') ? s.boost : null,
                outsideC: fresh(s.outsideAt, 'outside') ? s.outside : null,
                moving: speed !== null && speed > MOVING_KMH,
                bc: { held: s.bcHeld, count: s.bcCount, byte: s.stalkByte },
                ages: {
                    speed: s.speedAt ? now - s.speedAt : null,
                    rpm: s.rpmAt ? now - s.rpmAt : null,
                    temps: s.tempsAt ? now - s.tempsAt : null,
                    mode: s.modeAt ? now - s.modeAt : null,
                    tpms: Math.max(s.tpmsPAt, s.tpmsTgtAt, s.tpmsTempAt)
                        ? now - Math.max(s.tpmsPAt, s.tpmsTgtAt, s.tpmsTempAt) : null,
                    gforce: Math.max(s.gLongAt, s.gLatAt)
                        ? now - Math.max(s.gLongAt, s.gLatAt) : null,
                    boost: s.boostAt ? now - s.boostAt : null,
                    outside: s.outsideAt ? now - s.outsideAt : null
                }
            };
        },
        diag: function (now) {
            return {
                sub: s.sub,
                speed: s.speed, rpm: s.rpm, temps: s.temps,
                mode: s.mode,
                /* Bruts decodes optionnels (Diagnostic) : la
                 * fraicheur se lit dans ages, model() fait foi. */
                tpms: { p: s.tpmsP, tgt: s.tpmsTgt, temp: s.tpmsTemp },
                gforce: { long: s.gLong, lat: s.gLat },
                boost: s.boost, outsideC: s.outside,
                bc: { held: s.bcHeld, count: s.bcCount, byte: s.stalkByte },
                ages: {
                    speed: s.speedAt ? now - s.speedAt : null,
                    rpm: s.rpmAt ? now - s.rpmAt : null,
                    temps: s.tempsAt ? now - s.tempsAt : null,
                    mode: s.modeAt ? now - s.modeAt : null,
                    tpms: Math.max(s.tpmsPAt, s.tpmsTgtAt, s.tpmsTempAt)
                        ? now - Math.max(s.tpmsPAt, s.tpmsTgtAt, s.tpmsTempAt) : null,
                    gforce: Math.max(s.gLongAt, s.gLatAt)
                        ? now - Math.max(s.gLongAt, s.gLatAt) : null,
                    boost: s.boostAt ? now - s.boostAt : null,
                    outside: s.outsideAt ? now - s.outsideAt : null
                }
            };
        }
    };
}

module.exports = {
    TIMEOUTS: TIMEOUTS, MOVING_KMH: MOVING_KMH,
    BC_DEBOUNCE_MS: BC_DEBOUNCE_MS,
    DRIVE_MODE_PALETTES: DRIVE_MODE_PALETTES,
    num: num, holder: holder,
    decodeSpeed: decodeSpeed, decodeRpm: decodeRpm, decodeTemps: decodeTemps,
    decodeNuit: decodeNuit, decodeMode: decodeMode, decodeMedia: decodeMedia, decodeEcran: decodeEcran, choisirMedia: choisirMedia, radioTypee: radioTypee, decodeStalk: decodeStalk,
    decodeTpms: decodeTpms, decodeGforce: decodeGforce,
    decodeBoost: decodeBoost, decodeOutside: decodeOutside,
    canChange: canChange, effectiveColourSettings: effectiveColourSettings,
    bcCycle: bcCycle,
    createState: createState
};

// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * ARCANA - bande coloree seule sur les arceaux du compteur d'origine.
 * Lecture seule sur la voiture : aucun signal n'est ecrit, aucun VIN lu, aucun reseau,
 * aucune telemetrie. Reglages bloques en roulant ou vitesse inconnue,
 * retour au compteur d'origine toujours possible.
 *
 * main.js : signaux, reglages, saisies. Le dessin est dans screens.js,
 * le compteur dans overlay.js.
 */
const mgu = require('./kit/mgu');
const { creerCompteur } = require('./compteur');
const core = require('./core');
const draw = require('./draw');
const couleurs = require('./couleurs');
const screens = require('./screens');
const bc = require('./bc');
const { startOverlay } = require('./overlay');
const { creerMedia } = require('./media');
const { creerFeux } = require('./feux');
const gauche = require('./gauche');
const { creerCentre, CHOIX: CENTRES } = require('./centre');
const { creerSauvegarde } = require('./sauvegarde');
const { creerVie, PASSAGES } = require('./vie');
const catalogue = require('./catalogue');
const tuner = require('./station');

const VERSION = '0.20.0';
/* Ce que l'ecran central envoie pour ce qui joue, tel quel : sur une photo du
 * Diagnostic, on voit ou la voiture range le nom de la station. */
function texteBrut(v) {
    let d = v;
    for (let i = 0; i < 2 && d && typeof d === 'object' && d.firstLineText === undefined && d.threeRowText === undefined; i++) d = Object.values(d).find(x => x && typeof x === 'object');
    if (!d || typeof d !== 'object') return 'en attente';
    const nu = x => String(x && typeof x === 'object' ? (x.name !== undefined ? x.name : x.value) : x === undefined || x === null ? '' : x).replace(/\s+/g, ' ').trim();
    const court = x => { const s = draw.lisible(nu(x)); return s.length > 16 ? s.slice(0, 15) + '…' : s || '-'; };
    return [nu(d.firstLineType) + ':' + court(d.firstLineText), nu(d.secondLineType) + ':' + court(d.secondLineText), '3:' + court(d.threeRowText), 'ui ' + nu(d.uiType)].join(' | ');
}
const CLES = { mode: 'colourMode', palette: 'colourPalette', from: 'colourFrom', to: 'colourTo', intensity: 'colourIntensity' };

mgu.run({
    async start(ctx) {
        const settings = ctx.settings, log = ctx.log;
        const state = core.createState();
        const secours = creerSauvegarde(ctx.dataDir, settings, log);   // avant toute lecture d'un reglage

        /* ---------- signaux (memes declarations qu'en 0.4.5) ---------- */
        function watch(iface, handlers, label, opts) {
            state.setSub(label, 'en cours');
            let pending;
            try {
                pending = ctx.signals.watch(iface, (opts && opts.instance) || '1', handlers, log, opts || {});
            } catch (e) {
                state.setSub(label, 'refuse : ' + e);
                log.warn(label + ' : ' + e);
                return null;
            }
            return Promise.resolve(pending)
                .then(s => {
                    s = s || {};
                    state.setSub(label, s.error ? 'refuse : ' + s.error : 'abonne');
                    if (s.error) log.warn(label + ' : ' + s.error);
                    return s;
                })
                .catch(e => { state.setSub(label, 'refuse : ' + e); });
        }
        const safe = (label, fn) => (...args) => {
            try { return fn(...args); }
            catch (e) { log.warn(label + ' : ' + (e && e.stack || e)); }
        };
        let surBoutonBc = () => {};             // branche plus bas, une fois le menu pret
        const media = creerMedia({ log });
        let nuit = null, mediaBrut = null;
        const feed = key => v => state.feed(key, v, Date.now());

        watch('de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: feed('speed') }, 'vitesse', { pollMs: 100 });
        watch('de.bmw.infotainment.vehicle.CDS', { statusEngineSpeed2: feed('rpm') }, 'regime', { pollMs: 100 });
        watch('de.bmw.infotainment.vehicle.CDS', { statusEngineTemperature: feed('temps') }, 'temperatures', { pollMs: 30000 });
        watch('de.bmw.body.Light', { IndicatorSteeringColumn: v => { feed('stalk')(v); surBoutonBc(); } }, 'bouton BC commodo');
        watch('de.bmw.infotainment.drivingexcitement.FES', { statusFESVehicleDynamicSwitchHMI: feed('mode') }, 'mode conduite', { pollMs: 6100 });
        watch('de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', { playerMetadata: v => { mediaBrut = v; feed('mediaHmi')(v); } }, 'media titre/artiste', { instance: 'HMI_CID', pollMs: 5000 });
        // Abonnement a part : une pochette arrive en gros morceaux, elle ne doit pas etre relue sans cesse.
        const suiviImage = watch('de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', { coverArt: safe('pochette', v => media.coverArt(v)), menu: safe('source', v => { sourceMedia = state.source(v); }), trackProgress: safe('temps', v => { media.progression(v); state.sansTemps(media.sansTemps()); }) }, 'pochette et temps', { instance: 'HMI_CID' });
        if (suiviImage) suiviImage.then(s => { if (s && s.proxy && s.proxy.getValue) media.demanderAvec(() => s.proxy.getValue('coverArt', 2500)); });
        watch('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', {
            currentItemMetadata: v => { feed('mediaCarplay')(v); safe('pochette CarPlay', media.carplay)(v); },
            currentItemTime: safe('temps CarPlay', v => media.progression(v, true)), playerState: safe('lecture', v => media.lecture(v))
        }, 'media CarPlay', { instance: 'CarPlayMedia', pollMs: 7300 });
        watch('de.bmw.infotainment.vehicle.Vehicle', { statusDayNightChangeOver: v => { const n = core.decodeNuit(v); if (n !== null) nuit = n; } }, 'jour ou nuit', { pollMs: 60000 });
        /* Station en cours, FM, DAB ou AM. Hors de « Signaux refuses » : une voiture peut ne pas l'avoir. */
        let tunerBranche = null, sourceMedia = '';
        const station = tuner.creerStation({ redemander: () => { if (tunerBranche) tunerBranche.bientot(); } });
        state.station(t => ({ nom: station.nom(t), onde: station.onde(t) }));
        // Reglage du compteur : une question en lecture seule, a la demande et a l'arret (compteur.js).
        const lecteur = creerCompteur({ dossier: ctx.dataDir, log, permis: () => gate().ok, change: () => peindre(), ouvrir: () => global.lienDeTest || new (require('./kit/readonly-diag').ReadOnlyDiag)(ctx.signals, log) });
        const stationDepart = setTimeout(() => { tunerBranche = tuner.brancher(ctx.signals, (i, f) => catalogue.instances(i, f, global.catalogueDeTest), station, log); }, 5000);
        // A la radio : l'image de la station. Sinon, la pochette.
        let radioEnCours = false;
        const pochette = () => (radioEnCours ? station.image(Date.now(), media.pochette()) : media.pochette());
        // Feux vus par la camera : observes pour le Diagnostic, jamais affiches au compteur.
        const feux = creerFeux(settings.get('feuxVus'));
        watch('de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', { displayForesight: safe('feux BMW', v => feux.prevision(v)) }, 'feux BMW');
        try {
            if (ctx.signals.proxy && ctx.signals.on) {
                ctx.signals.proxy('de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy', '1')
                    .then(p => { if (ctx.signals.onAvailable) ctx.signals.onAvailable(p, oui => feux.disponible(oui)); return p; })
                    .then(p => ctx.signals.on(p, 'RecognitionTrafficLightCamera', v => feux.camera(v, Date.now()), log))
                    .catch(e => log.info('feux camera absents : ' + e));
            }
        } catch (e) { log.info('feux camera absents : ' + e); }
        // Cote gauche du compteur : lignes de la route, aide a la voie, couple, fuseau.
        const cote = gauche.creerGauche();
        watch('de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateralCoordinated', { displaySteeringWheel: safe('aide a la voie', v => cote.aide(v, Date.now())) }, 'aide a la voie');
        watch('de.bmw.infotainment.drivingexcitement.FES', { statusActualValueTorque2: safe('couple', v => cote.couple(v, Date.now())) }, 'couple', { pollMs: 400 });
        watch('de.bmw.infotainment.KombiIF', { timeDateUTC: safe('fuseau', v => cote.fuseau(v)) }, 'fuseau horaire', { pollMs: 60000 });
        try {
            if (ctx.signals.proxy && ctx.signals.on) {
                ctx.signals.proxy('de.bmw.environmentalmodel.LaneBoundaries', '1')
                    .then(p => ctx.signals.on(p, 'LaneBoundaries', safe('lignes', v => cote.voie(v, Date.now())), log))
                    .catch(e => log.info('lignes de la route absentes : ' + e));
            }
        } catch (e) { log.info('lignes de la route absentes : ' + e); }
        // La voiture de devant, pour l'element Route.
        watch('de.bmw.dass.GapVehicleAhead', {
            GapVehicleDrivingAhead: safe('voiture devant', v => cote.devant(v, Date.now())),
            DataFrontVehicle: safe('voiture devant', v => cote.devantFin(v, Date.now()))
        }, 'voiture devant');
        let feuxNotes = feux.nouveautes();
        const feuxVitesse = setInterval(() => { const t = Date.now(), m = state.model(t); feux.vitesse(m.speedKmh, t); cote.suivre(m, t); }, 250);
        const feuxGarde = setInterval(() => {
            // Ecrit seulement s'il y a du nouveau (code, suite ou service), pas a chaque message.
            const n = feux.nouveautes();
            if (n === feuxNotes) return;
            feuxNotes = n; settings.set('feuxVus', feux.memoire());
        }, 60000);
        // Second chemin du bouton BC : le compteur annonce le changement de sa propre page.
        let pageBmw = null, surChoixBmw = () => {};
        watch('de.bmw.infotainment.KombiIF', { statusKombiSelection: v => {
            if (!v || typeof v !== 'object') return;
            const sig = v.statusActivationInstrumentPackContent + ':' + v.statusActivationInstrumentPackBC, avant = pageBmw;
            if (/^(65535|undefined):/.test(sig)) return;
            pageBmw = sig;
            if (avant !== null && avant !== sig) surChoixBmw();
        } }, 'choix du compteur');
        watch('de.bmw.infotainment.vehicle.TPMS', {
            statusTyrePressure: feed('tpmsP'), statusTargetTyrePressure: feed('tpmsTgt'), statusTyreTemperature: feed('tpmsTemp')
        }, 'pressions pneus TPMS', { pollMs: 30000 });
        watch('de.bmw.infotainment.vehicle.CDS2', {
            statusLongitudinalAccelerationMassCenter: feed('gLong'), statusLateralAccelerationMassCenter: feed('gLat')
        }, 'g-force', { pollMs: 200 });
        watch('de.bmw.infotainment.drivingexcitement.FES', { statusSwitchDriveDynamicSport2: feed('boost') }, 'boost', { pollMs: 500 });
        watch('de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: feed('outside') }, 'temperature exterieure', { pollMs: 60000 });

        let awake = null;
        try {
            awake = require('./kit/awake').watch(ctx, log, {
                sample() { const m = state.model(Date.now()); return { speed: m.speedKmh, rpm: m.rpm }; }
            });
        } catch (e) { log.warn('awake indisponible : ' + e); }

        /* ---------- reglages ---------- */
        const colourSettings = () => couleurs.normalize({
            mode: settings.get('colourMode'), palette: settings.get('colourPalette'),
            from: settings.get('colourFrom'), to: settings.get('colourTo'),
            thickness: settings.get('colourThickness'), halo: settings.get('colourHalo'),
            intensity: (settings.get('colourIntensity') || 75) / 100,
            offsetX: settings.get('colourOffsetX') || 0, offsetY: settings.get('colourOffsetY') || 0,
            scale: (settings.get('colourScale') || 100) / 100, cadran: settings.get('cadran'), style: settings.get('colourStyle')
        });
        // Couleurs de la pochette : l'ancienne reste 6 s, le temps que la suivante arrive.
        const pochetteAuto = () => settings.get('coverAuto') === 'on';
        /* « Couleurs de la pochette » eclaire tout : la bande ET le cote gauche (0.15.0).
         * gaucheAuto retient que c'est ce mode qui a allume la gauche : en le quittant,
         * elle s'eteint. Un choix fait a la main a gauche est toujours respecte. */
        const pochettePartout = on => {
            if (on) { if ((settings.get('gaucheFond') || 'non') === 'non') { settings.set('gaucheAuto', 'on'); settings.set('gaucheFond', 'pochette'); } }
            else if (settings.get('gaucheAuto') === 'on') { settings.set('gaucheAuto', 'off'); if (settings.get('gaucheFond') === 'pochette') settings.set('gaucheFond', 'non'); }
            if (settings.get('coverAuto') !== (on ? 'on' : 'off')) settings.set('coverAuto', on ? 'on' : 'off');
        };
        // Mode deja choisi avant la 0.15.0 : la gauche s'allume une fois, puis suit les choix.
        if (pochetteAuto() && settings.get('gaucheAuto') === undefined) pochettePartout(true);
        let duo = null, duoId = 0, duoAt = 0;
        function duoActuel() {
            const img = pochette(), t = Date.now();
            if (img) {
                if (img.id !== duoId) { duoId = img.id; duo = couleurs.couleursImage(img.rgba); }
                duoAt = t;
            } else if (t - duoAt > 6000) { duo = null; duoId = 0; }
            return duo;
        }
        const effective = () => {
            const base = colourSettings(), d = pochetteAuto() ? duoActuel() : null;
            if (d) return { settings: couleurs.normalize(Object.assign({}, base, { mode: 'duo', duo: d })), source: 'pochette', palette: base.palette };
            return core.effectiveColourSettings(base, state.model(Date.now()), settings.get('driveModeAuto') === 'on', couleurDuMode);
        };
        /* Chaque mode de conduite a son choix : un preset, un favori, ou les couleurs
         * choisies a la main. Favori vide entre-temps : le preset d'origine du mode. */
        const choixMode = cle => { const v = settings.get(cle); return screens.choixModes(favoris()).indexOf(v) >= 0 ? v : screens.MODES.find(m => m.cle === cle).defaut; };
        function couleurDuMode(mode) {
            const m = screens.MODES.find(x => x.modes.indexOf(mode) >= 0);
            if (!m) return null;
            const v = choixMode(m.cle), f = /^fav[12]$/.test(v) ? favoris()[Number(v[3]) - 1] : null;
            if (v === 'manuel') return {};
            if (f) return { mode: f.mode, palette: f.palette, from: f.from, to: f.to, style: f.style, intensity: f.intensity / 100 };
            return { mode: 'preset', palette: v };
        }
        /* Bande vivante, passage et moteur froid. Une vie pour le compteur, une pour l'ecran. */
        const vieCompteur = creerVie(), vieEcran = creerVie(), oui = cle => settings.get(cle) === 'on';
        const vieDe = (vie, t) => {
            const m = state.model(t);
            return vie({ vitesse: m.speedKmh, rpm: m.rpm, huile: m.oilC }, { vivante: oui('bandeVivante'), passage: Number(settings.get('passage')) || 0, froid: oui('moteurFroid'), cadran: settings.get('cadran') }, t);
        };
        const cadranChoisi = () => /^(m330|std260)$/.test(settings.get('cadran'));
        // Compteur pas encore choisi : rien n'est dessine, plutot qu'une bande mal placee.
        const langue = () => settings.get('langue') || 'zh-CN';
        const isOff = () => !cadranChoisi() || settings.get('show') === 'off' || !!(awake && awake.parked());
        const gate = () => core.canChange(state.model(Date.now()).speedKmh);

        // Milieu du compteur : l'outil de la carte est regle sur le choix garde, une fois au demarrage.
        let centreChange = () => {};
        const choixCentre = () => (CENTRES.some(c => c[0] === settings.get('centre')) ? settings.get('centre') : 'tel');
        const centre = creerCentre({ log, ligne: global.ligneCentreDeTest, etat: global.etatCentreDeTest, surChangement: () => centreChange() });
        const centreDepart = setTimeout(() => centre.choisir(choixCentre()), 4000);     // l'outil demarre en meme temps que nous
        const centreVeille = setInterval(() => centre.relire(), 5000);

        const view = { page: cadranChoisi() ? 'couleurs' : 'cadran', sous: 'bande', memo: false, bout: 'from', message: '', alerte: false, messageAt: 0, focus: null };
        // Le choix se voit sur le compteur dessine : un message seulement pour ce qui ne s'y voit pas.
        const MESSAGE_MS = 7000;
        const dire = (message, alerte) => { view.message = message; view.alerte = !!alerte; view.messageAt = Date.now(); };
        const lignesRadio = () => station.lignes(Date.now()).concat([
            ['Tuner', tunerBranche ? Object.keys(tunerBranche.etats).map(k => k + ' ' + tunerBranche.etats[k]).join(', ') || 'absent' : 'en attente'],
            ['Source', sourceMedia || 'inconnue'], ['Écran BMW', media.etat() + ' | ' + (media.recus().join(' | ') || 'aucun message')]
        ]).concat(signauxRadio || []);
        function regler(fn) {
            const g = gate();
            if (!g.ok) { dire(''); return false; }           // l'ecran affiche deja "En pause"
            fn();
            return true;
        }
        // Une couleur choisie s'applique aussitot et l'emporte sur la palette automatique.
        function choisirCouleur(patch) {
            return regler(() => {
                const autoCoupe = settings.get('driveModeAuto') === 'on';
                if (autoCoupe) settings.set('driveModeAuto', 'off');
                if (pochetteAuto()) pochettePartout(false);
                Object.keys(patch).forEach(k => settings.set(CLES[k], patch[k]));
                settings.set('show', 'on');
                dire(autoCoupe ? 'Couleurs par mode coupées.' : '');
            });
        }
        // Epaisseur et halo de l'utilisateur conserves ; l'intensite suit la
        // palette seulement si elle n'a pas ete personnalisee.
        function patchPreset(id) {
            const cur = colourSettings();
            const patch = { mode: 'preset', palette: id };
            if (Math.abs(cur.intensity - couleurs.paletteById(cur.palette).intensity) < 0.005) {
                patch.intensity = Math.round(couleurs.paletteById(id).intensity * 100);
            }
            return patch;
        }
        const indexPalier = param => screens.palier(param, colourSettings());
        /* Deux favoris : toute l'ambiance d'un coup (couleurs, Doux ou Flash, pochette,
         * epaisseur, halo, intensite). Pas le calage : il depend de la voiture, pas du gout. */
        const CLES_FAVORI = { mode: 'colourMode', palette: 'colourPalette', from: 'colourFrom', to: 'colourTo', style: 'colourStyle', thickness: 'colourThickness', halo: 'colourHalo', intensity: 'colourIntensity' };
        const ambiance = (c, pochette) => { const f = {}; Object.keys(CLES_FAVORI).forEach(k => { f[k] = k === 'intensity' ? Math.round(c[k] * 100) : c[k]; }); f.pochette = !!pochette; return f; };
        // Ce que l'on voit maintenant, palette selon conduite comprise.
        const actuelle = () => ambiance(pochetteAuto() ? colourSettings() : effective().settings, pochetteAuto());
        function favoris() {
            let l = null;
            // 'favoris' : les cases des versions 0.7 a 0.12, une couleur ou un degrade seulement.
            for (const cle of ['mesFavoris', 'favoris']) {
                try { l = JSON.parse(settings.get(cle) || 'null'); } catch (e) { l = null; }
                if (Array.isArray(l)) { if (cle === 'favoris') l = l.filter(Boolean); break; }
            }
            return [0, 1].map(i => {
                const f = Array.isArray(l) ? l[i] : null;
                if (!f || !/^(solid|fade|preset)$/.test(f.mode)) return null;
                return ambiance(couleurs.normalize(Object.assign({}, f, { intensity: f.intensity === undefined ? undefined : Number(f.intensity) / 100 })), f.pochette === true);
            });
        }
        function garderFavori(i) {
            regler(() => {
                const l = favoris(); l[i] = actuelle();
                settings.set('mesFavoris', JSON.stringify(l)); view.memo = false; dire('Favori ' + (i + 1) + ' enregistré.');
            });
        }
        function rappelerFavori(f) {
            regler(() => {
                const poser = (k, v) => { if (settings.get(k) !== v) settings.set(k, v); };
                poser('driveModeAuto', 'off');
                Object.keys(CLES_FAVORI).forEach(k => poser(CLES_FAVORI[k], f[k]));
                if (pochetteAuto() !== f.pochette) pochettePartout(f.pochette); poser('show', 'on'); dire('');
            });
        }
        let signauxRadio = null;                    // noms lus dans le catalogue de la voiture, a la demande
        function agir(a) {
            const cur = colourSettings();
            if (a.t !== 'favori' && a.t !== 'memo') view.memo = false;
            // Changer la langue ne change rien au compteur : possible avant tout autre choix.
            if (a.t === 'langue') { regler(() => { settings.set('langue', langue() === 'en' ? 'fr' : langue() === 'fr' ? 'zh-CN' : 'en'); dire(''); }); return; }
            if (a.t === 'cadran') {
                regler(() => { settings.set('cadran', a.v); view.page = 'couleurs'; dire('Compteur ' + (a.v === 'std260' ? '260' : '330') + ' choisi. Vérifie que la bande suit les arcs.'); });
                return;
            }
            if (!cadranChoisi() && a.t !== 'page' && a.t !== 'origine') { view.page = 'cadran'; return; }
            if (a.t === 'memo') { regler(() => { view.memo = !view.memo; dire(view.memo ? 'Touche le favori à remplacer.' : ''); }); return; }
            if (a.t === 'favori') {
                const f = favoris()[a.v];
                if (view.memo || !f) garderFavori(a.v); else rappelerFavori(f);
                return;
            }
            if (a.t === 'signaux') {
                view.signaux = !view.signaux;
                if (view.signaux && !signauxRadio) { signauxRadio = [['Catalogue', 'lecture…']]; catalogue.lire(l => { signauxRadio = l; peindre(); }, global.catalogueDeTest); }
                return;
            }
            if (a.t === 'lecture') { view.lecture = !view.lecture; view.signaux = false; if (view.lecture && !lecteur.lectures().length) lecteur.lire(); return; }
            if (a.t === 'relire') { lecteur.lire(); return; }
            if (a.t === 'page') { view.signaux = view.lecture = false; view.page = a.v; view.focus = null; dire(''); }
            else if (a.t === 'sous') { view.sous = a.v; view.focus = null; dire(''); }
            else if (a.t === 'origine') {
                if (settings.get('show') === 'off') regler(() => { settings.set('show', 'on'); dire(''); });
                else { settings.set('show', 'off'); dire('Compteur d\'origine.'); }
            } else if (a.t === 'style') {
                regler(() => {
                    settings.set('colourStyle', a.v); settings.set('show', 'on'); dire('');
                });
            } else if (a.t === 'gauche') {
                regler(() => {
                    if (a.cle === 'gaucheFond') settings.set('gaucheAuto', 'off');
                    settings.set(a.cle, a.v); settings.set('show', 'on'); dire('');
                });
            } else if (a.t === 'centre') {
                // Ne touche pas aux couleurs : la carte appartient a un autre outil.
                regler(() => { clearTimeout(centreDepart); if (settings.get('centre') !== a.v) settings.set('centre', a.v); centre.choisir(a.v); dire(''); });
            } else if (a.t === 'droite') {
                // La meme page que le bouton BC, choisie au doigt.
                regler(() => {
                    clearTimeout(pageTimer); pageChoisie = a.v; paletteJusqua = 0; donneesId = null;
                    settings.set('pageBC', a.v); settings.set('bcPages', 'on'); settings.set('show', 'on'); dire('');
                });
            } else if (a.t === 'mode' && a.v === 'pochette') regler(() => {
                settings.set('driveModeAuto', 'off'); pochettePartout(true); settings.set('show', 'on'); dire('');
            });
            else if (a.t === 'mode') { view.focus = null; view.bout = 'from'; choisirCouleur({ mode: a.v }); }
            else if (a.t === 'preset') choisirCouleur(patchPreset(a.v));
            else if (a.t === 'bout') view.bout = a.v;
            else if (a.t === 'pastille') choisirCouleur({ [cur.mode === 'fade' ? view.bout : 'from']: a.v });
            else if (a.t === 'pas') regler(() => {
                const p = screens.PARAMS.find(x => x.cle === a.cle);
                const i = Math.max(0, Math.min(p.paliers.length - 1, indexPalier(p) + a.dir));
                settings.set(p.cle, p.paliers[i]); dire('');
            });
            else if (a.t === 'recentrer') regler(() => {
                settings.set('colourOffsetX', 0); settings.set('colourOffsetY', 0); settings.set('colourScale', 100);
                dire('Bande recentrée.');
            });
            else if (a.t === 'passage') regler(() => {
                // En boucle : de « Non », moins donne le regime le plus haut.
                const n = PASSAGES.length, i = Math.max(0, PASSAGES.indexOf(Number(settings.get('passage')) || 0));
                settings.set('passage', PASSAGES[(i + a.dir + n) % n]); settings.set('show', 'on'); dire('');
            });
            else if (a.t === 'modeCouleur') regler(() => {
                const l = screens.choixModes(favoris()), n = l.length;
                settings.set(a.cle, l[(l.indexOf(choixMode(a.cle)) + a.dir + n) % n]);
                // Choisir la couleur d'un mode, c'est vouloir les couleurs par mode.
                if (!oui('driveModeAuto')) settings.set('driveModeAuto', 'on');
                if (pochetteAuto()) pochettePartout(false);
                settings.set('show', 'on'); dire('');
            });
            else if (a.t === 'bascule') regler(() => {
                const on = settings.get(a.cle) === 'on' || (screens.COUPES.indexOf(a.cle) < 0 && settings.get(a.cle) !== 'off');
                settings.set(a.cle, on ? 'off' : 'on');
                if (a.cle === 'driveModeAuto' && !on) pochettePartout(false);
                dire('');
            });
        }

        /* ---------- menu BC et palette par appui tres long ---------- */
        // La page choisie reste affichee. Seule la page Palette est temporaire.
        let lastBcCycleAt = 0, paletteJusqua = 0, pageTimer = null;
        // La derniere page choisie revient au demarrage suivant.
        let pageChoisie = bc.PAGES.indexOf(settings.get('pageBC')) >= 0 ? settings.get('pageBC') : bc.PAGES[0];
        let donneesPage = null, donneesId = null, donneesAt = 0, donneesImage = 0;
        const menuDroit = () => settings.get('bcPages') !== 'off';
        const choixFond = () => (gauche.FONDS.some(f => f[0] === settings.get('gaucheFond')) ? settings.get('gaucheFond') : 'non');
        const choixVue = () => (gauche.VUES.some(f => f[0] === settings.get('gaucheVue')) ? settings.get('gaucheVue') : 'rien');
        let vueData = null, vueAt = 0, fondImage = null, fondAt = 0, palFond = null;
        function coteGauche(t) {
            const f = choixFond(), v = choixVue(), permis = cadranChoisi() && settings.get('show') !== 'off';
            const g = { fondActif: permis && f !== 'non', vueActive: permis && v !== 'rien', fond: null, vue: null };
            if (cote.masque(t)) return g;
            if (g.fondActif && f === 'couleur') {
                const cs = effective().settings, cle = couleurs.cleCouleurs(cs);
                if (!palFond || palFond.cle !== cle) palFond = { cle, img: gauche.sourceCouleur(cs) };
                g.fond = palFond.img;
            } else if (g.fondActif) {
                // Meme regle que la bande : l'ancienne pochette tient 6 s, le temps que la suivante arrive.
                const img = pochette();
                if (img) { fondImage = img; fondAt = t; } else if (t - fondAt > 6000) fondImage = null;
                g.fond = fondImage;
            }
            if (g.vueActive) {
                if (!vueData || vueData.id !== v || vueData.langue !== langue() || t - vueAt >= (gauche.CADENCE[v] || 1000)) { vueData = cote.donnees(v, t, langue()); vueAt = t; }
                g.vue = vueData;
            }
            return g;
        }
        const donneesDroite = (id, model) => bc.pageData(id, model, {
            paletteName: couleurs.themeName(effective().settings), modePaletteOn: settings.get('driveModeAuto') === 'on',
            temps: model.media && model.media.radio ? null : media.temps(), pochette: pochette(), langue: langue()
        });
        function currentModel() {
            const model = state.model(Date.now()), t = Date.now();
            radioEnCours = !!(model.media && model.media.radio);
            if (model.media) media.morceau(model.media.cle, model.media.carplay);
            model.gauche = coteGauche(t);
            const id = t < paletteJusqua ? 'palette' : pageChoisie;
            if (!menuDroit() || settings.get('show') === 'off' || id === 'vide') { donneesId = null; return model; }
            const img = pochette(), noImage = img ? img.id : 0;
            if (id !== donneesId || langue() !== (donneesPage && donneesPage.langue) || noImage !== donneesImage || t - donneesAt >= (bc.CADENCE[id] || 1000)) {
                donneesImage = noImage;
                donneesId = id; donneesAt = t;
                donneesPage = donneesDroite(id, model);
            }
            model.bcPage = donneesPage;
            return model;
        }
        function bcAction(event, model) {
            const action = bc.decide(event, {
                menuEnabled: menuDroit(), cycleEnabled: settings.get('bcCycle') !== 'off',
                show: settings.get('show') !== 'off', speedKmh: model.speedKmh
            });
            if (action === 'none') return;
            log.info('BC ' + event + ' -> ' + action);
            if (action === 'blocked') { dire('BC : palette bloquée en roulant.', true); return; }
            if (action === 'page-next') {
                pageChoisie = bc.nextPage(pageChoisie); paletteJusqua = 0;
                clearTimeout(pageTimer);                      // une seule ecriture, une fois la page trouvee
                pageTimer = setTimeout(() => settings.set('pageBC', pageChoisie), 3000);
                return;
            }
            const res = core.bcCycle(colourSettings(), model.speedKmh, {
                enabled: true, show: true, autoOn: settings.get('driveModeAuto') === 'on',
                now: Date.now(), lastCycleAt: lastBcCycleAt
            });
            if (res.ok && choisirCouleur(patchPreset(res.patch.palette))) {
                lastBcCycleAt = Date.now();
                paletteJusqua = Date.now() + bc.PAGE_MS; donneesId = null;
            }
        }
        const bcDetector = bc.createDetector();
        // Sur chaque changement du signal, pas par sondage : un appui bref n'est jamais rate.
        surBoutonBc = safe('BC', () => {
            const model = state.model(Date.now());
            const event = bcDetector.feed(!!(model.bc && model.bc.held), Date.now());
            if (!event || (event === 'short' && Date.now() - appuiBmwAt < 1200)) return;   // deja compte par l'autre chemin
            if (event === 'short') appuiAt = Date.now();
            bcAction(event, model); peindre();
        });
        let appuiAt = 0, appuiBmwAt = 0;
        surChoixBmw = safe('BC compteur', () => {
            const t = Date.now(), model = state.model(t);
            // Des que le commodo repond, lui seul compte : le compteur peut changer de page de lui-meme.
            if ((model.bc && model.bc.count) || t - appuiAt < 1200 || t - appuiBmwAt < 250) return;
            appuiBmwAt = t;
            if (bcDetector.heldMs(t) > bc.SHORT_MS) return;        // appui long en cours
            bcAction('short', model); peindre();
        });

        let overlay;
        try {
            overlay = startOverlay({
                log, getModel: currentModel, getColourSettings: effective, isOff,
                bcEnabled: menuDroit, getPochette: () => pochette(),
                getVie: t => vieDe(vieCompteur, t),
                getDim: () => (nuit === true && settings.get('nightDim') !== 'off' ? 0.7 : 1)
            });
        } catch (e) {
            log.warn('overlay indisponible au demarrage : ' + e);
            dire('Compteur indisponible : affichage d\'origine.', true);
            overlay = { stop() {}, status: () => ({ shown: false, ready: false, lastError: String(e), mode: 'arret' }) };
        }

        /* ---------- ecran central ---------- */
        const age = ms => ms === null || ms === undefined ? 'jamais' : ms < 1000 ? '< 1 s' : Math.round(ms / 1000) + ' s';
        const val = (v, unite, dec) => v === null || v === undefined ? 'en attente' : Number(v).toFixed(dec || 0) + unite;
        function diagLignes(now) {
            const m = state.model(now), g = state.diag(now), o = overlay.status();
            const refus = Object.keys(g.sub || {}).filter(k => g.sub[k] !== 'abonne');
            const p = m.tpms && m.tpms.p;
            return [
                ['Version', VERSION],
                ['Service', o.ready ? 'prêt (' + (o.connects || 0) + ' connexion)' : 'PAS PRÊT', !o.ready],
                ['Rendu', (o.rendu || o.mode) + ', ' + (o.layers || 0) + ' calques', o.mode === 'arret'],
                ['Calque', o.shown ? 'affiché (' + o.visibles + ')' : 'caché : ' + (o.hideReason || 'en préparation')],
                ['Mémoire image', Math.round((o.imageBytes || 0) / 1024) + ' Kio'],
                ['Envois', (o.framesSent || 0) + ', dernier ' + age(o.lastFrameAgeMs)],
                // En rouge seulement si le probleme dure : une erreur passee et reparee reste lisible, sans alarmer.
                ['Dernière erreur', o.lastAlert || o.lastError || 'aucune', !!(o.lastAlert || o.lastError) && !(o.ready && o.shown)],
                ['Masquages', (o.hideCount || 0) + ', watchdog ' + (o.watchdogTrips || 0)],
                ['Feux caméra', feux.texte()],
                ['Cible', ((/panel:\d+x\d+/.exec(o.targets) || [])[0] || o.targets || '?') + ' / ' + (o.backend || '?')],
                ['Palette', couleurs.themeName(effective().settings) + ' (' + effective().source + ')'],
                ['Vitesse', val(m.speedKmh, ' km/h', 1) + ', âge ' + age(g.ages.speed), m.speedKmh === null],
                ['Régime', val(m.rpm, ' tr/min') + ', âge ' + age(g.ages.rpm)],
                ['Températures', val(m.oilC, '°') + ' / ' + val(m.coolantC, '°') + ' / ' + val(m.outsideC, '°')],
                ['Pneus', p ? 'AV ' + val(p.fl, '', 1) + ' / ' + val(p.fr, '', 1) + ', AR ' + val(p.rl, '', 1) + ' / ' + val(p.rr, ' bar', 1) : 'en attente'],
                ['Gauche', cote.etat(now)],
                ['Centre', centre.texte()],
                ['Boost / g', val(m.boost, ' bar', 2) + ' / ' + val(m.gforce && m.gforce.total, ' g', 2)],
                ['Média', (m.media ? (m.media.radio ? 'Radio ' : '') + m.media.title : 'en attente') + (media.temps() ? ', temps OK' : ', sans temps')],
                ['Écran média', texteBrut(mediaBrut) + (media.sansTemps() ? ', radio' : '')],
                ['Mode / jour', (m.mode || 'en attente') + ' / ' + (nuit === null ? 'en attente' : nuit ? 'nuit' : 'jour')],
                ['Bouton BC', (g.bc ? g.bc.count : 0) + ' appuis, page ' + (menuDroit() ? bc.PAGE_TITLES[pageChoisie] : 'off')],
                ['Pochette', media.etat()],
                ['Signaux refusés', refus.length ? refus.join(', ') : 'aucun', refus.length > 0]
            ];
        }
        function favorisEcran() {
            const ici = JSON.stringify(actuelle());
            return favoris().map(f => f && Object.assign({ actif: JSON.stringify(f) === ici }, f));
        }
        // Les deux cotes du compteur dessine montrent les vraies valeurs du moment, jamais un exemple.
        function etatEcran() {
            const g = gate(), eff = effective(), t = Date.now(), recent = t - view.messageAt < MESSAGE_MS || view.memo;
            const grand = view.page !== 'diag' && view.page !== 'cadran', img = pochette(), vue = choixVue(), fond = choixFond(), page = menuDroit() ? pageChoisie : 'vide';
            return {
                page: view.page, sous: view.sous, bout: view.bout, message: recent ? view.message : '', alerte: recent && view.alerte, focus: view.focus,
                cset: eff.settings, source: eff.source, actif: settings.get('show') !== 'off', verrou: g.ok ? null : g.why,
                bascules: {
                    bcPages: menuDroit(), bcCycle: settings.get('bcCycle') !== 'off',
                    driveModeAuto: oui('driveModeAuto'), nightDim: settings.get('nightDim') !== 'off',
                    bandeVivante: oui('bandeVivante'), moteurFroid: oui('moteurFroid')
                },
                passage: Number(settings.get('passage')) || 0, vie: grand ? screens.vieEcran(vieDe(vieEcran, t)) : null, modeVu: view.page === 'reglages' ? state.model(t).mode : null,
                mienne: view.page === 'reglages' ? (c => ({ mode: c.mode, palette: c.palette, from: c.from, to: c.to, style: c.style }))(colourSettings()) : null,
                modes: view.page === 'reglages' ? screens.MODES.map(m => [m.cle, choixMode(m.cle)]) : null,
                pochetteAuto: pochetteAuto(), duo: pochetteAuto() ? duoActuel() : null, chanson: img ? img.id : 0,
                gaucheFond: fond, gaucheVue: vue, fondDuo: grand && fond === 'pochette' ? duoActuel() : null,
                gaucheDonnees: grand && vue !== 'rien' ? cote.donnees(vue, t, langue()) : null,
                droite: page, droiteDonnees: grand && page !== 'vide' ? donneesDroite(page, state.model(t)) : null,
                centre: view.page === 'centre' ? centre.etat() : null,
                langue: langue(), favoris: grand ? favorisEcran() : null, memo: view.memo, cadran: cadranChoisi() ? settings.get('cadran') : null,
                signaux: !!view.signaux, lecture: !!view.lecture, diag: view.page !== 'diag' ? null : view.lecture ? lecteur.lignes() : view.signaux ? lignesRadio() : diagLignes(Date.now())
            };
        }
        let zones = [], lastSig = null, lastPaintAt = 0, paintErrors = 0, regardAt = 0, rythme = 500;
        // Appelee apres chaque saisie (retour immediat), et deux fois par seconde pour les valeurs.
        function peindre() {
            try {
                regardAt = Date.now();
                const etat = etatEcran(), sig = JSON.stringify(etat), now = Date.now();
                if (sig === lastSig && now - lastPaintAt < 30000) return undefined;
                const scene = screens.composer(etat, pochette());
                const cv = ctx.canvas(screens.W, screens.H);
                draw.replayKit(cv, scene.ops, 0, 0);
                rythme = cv.place === null ? 5000 : 500;     // sans carte graphique, un dessin coute cher
                // Molette de la console : tourner va d'un bouton a l'autre, appuyer le choisit.
                if (cv.target) screens.cibles(scene.zones, etat.page).forEach(c => cv.target(c.x, c.y, c.w, c.h, safe('molette', () => { view.focus = null; agir(c.a); peindre(); }), c.cle, 12));
                zones = scene.zones; lastSig = sig; lastPaintAt = now; paintErrors = 0;
                const envoi = ctx.ui.image('MAIN_GFX', cv);
                // Si le kit rend une promesse, un rejet ne doit pas arreter l'application.
                if (envoi && envoi.catch) envoi.catch(e => { lastSig = null; log.warn('ecran central : ' + e); });
                return envoi;
            } catch (e) {
                if (++paintErrors <= 3) log.warn('ecran central : ' + (e && e.stack || e));
                lastSig = null;
                return undefined;
            }
        }
        // Le kit appelle cette boucle jusqu'a 60 fois par seconde : presque toujours, rien a faire.
        ctx.loop('MAIN', 1, () => (Date.now() - regardAt < rythme ? undefined : peindre()));

        centreChange = () => { if (view.page === 'centre') peindre(); };
        // La ou la molette parcourt la page, ces deux boutons du bas ne servent plus.
        if (ctx.hideButton) { ctx.hideButton('BTN_NEXT'); ctx.hideButton('BTN_DIAG'); }
        ctx.ui.onClick('BTN_NEXT', safe('BTN_NEXT', () => {
            if (view.page === 'diag') { view.page = 'couleurs'; view.focus = null; peindre(); return; }
            let cibles = screens.focusables(zones, view.page);
            const courant = view.focus === null ? null : cibles[view.focus];
            // Sur un reglage : Suivant monte d'un palier, puis passe au suivant au maximum.
            if (courant && courant.a.t === 'pas') {
                const p = screens.PARAMS.find(x => x.cle === courant.a.cle);
                if (indexPalier(p) < p.paliers.length - 1 && gate().ok) { agir(courant.a); peindre(); return; }
            }
            if (!cibles.length) return;
            view.focus = view.focus === null ? 0 : (view.focus + 1) % cibles.length;
            const a = cibles[view.focus].a;
            if (a.t === 'page' || a.t === 'preset' || a.t === 'pastille' || a.t === 'mode' || a.t === 'gauche' || a.t === 'droite' || a.t === 'centre') agir(a);
            peindre();
        }));
        ctx.ui.onClick('BTN_DIAG', safe('BTN_DIAG', () => {
            view.page = view.page === 'diag' ? 'couleurs' : 'diag'; view.focus = null; peindre();
        }));
        if (ctx.onTap) {
            ctx.onTap(safe('tap ecran central', (x, y) => {
                const a = screens.toucher(zones, x, y);
                if (!a) return;
                view.focus = null;
                agir(a);
                peindre();
            }));
        }

        /* Reglages modifies hors de cet ecran en roulant : annules. */
        const GUARDED = ['colourMode', 'colourPalette', 'colourFrom', 'colourTo', 'colourThickness', 'colourHalo',
            'colourIntensity', 'colourOffsetX', 'colourOffsetY', 'colourScale', 'bcCycle', 'bcPages', 'driveModeAuto', 'modeComfort', 'modeSport', 'modeEco', 'bandeVivante', 'passage', 'moteurFroid', 'nightDim', 'cadran', 'coverAuto', 'colourStyle', 'gaucheFond', 'gaucheVue', 'centre'];
        const lastSettings = {};
        let reverting = false;
        GUARDED.forEach(k => { lastSettings[k] = settings.get(k); });
        settings.onChange((k, v) => {
            if (reverting || GUARDED.indexOf(k) < 0) return;
            try {
                if (!gate().ok && v !== lastSettings[k]) {
                    log.warn('reglage ' + k + ' refuse en roulant/vitesse inconnue');
                    reverting = true;
                    try { settings.set(k, lastSettings[k]); } finally { reverting = false; }
                    dire('Réglages bloqués en roulant.', true);
                    return;
                }
                lastSettings[k] = v;
            } catch (e) { log.warn('reglage ' + k + ' : ' + e); }
        });

        if (ctx.app && ctx.app.on) {
            ctx.app.on('shutdown', () => {
                clearTimeout(pageTimer); clearTimeout(stationDepart); if (tunerBranche) tunerBranche.fermer(); lecteur.fermer(); clearInterval(feuxVitesse); clearInterval(feuxGarde); clearTimeout(centreDepart); clearInterval(centreVeille); centre.fermer();
                // Page changee juste avant de couper le contact : gardee aussi.
                if (settings.get('pageBC') !== pageChoisie) settings.set('pageBC', pageChoisie);
                secours.fermer();
                try { overlay.stop(); } catch (e) { /* fin */ }
            });
        }
        log.info('ARCANA ' + VERSION + ' demarre, palette ' + couleurs.themeName(colourSettings()));
    }
});

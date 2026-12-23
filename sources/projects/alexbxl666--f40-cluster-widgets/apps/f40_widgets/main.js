'use strict';
/**
 * F40 Widgets - galerie de designs sur l'ecran central + widgets compteur.
 * Lecture seule : aucun signal n'est ecrit, aucun VIN lu, aucun reseau.
 * Changement de design bloque en roulant (sauf retour BMW/off), demo
 * uniquement garee et etiquetee, overlay fail-safe (overlay.js).
 */
var fs = require('fs');
var path = require('path');
var mgu = require('./kit/mgu');
var core = require('./core');
var draw = require('./draw');
var presets = require('./presets');
var screens = require('./screens');
var startOverlay = require('./overlay').startOverlay;

var VERSION = '0.7.4';

mgu.run({
    async start(ctx) {
        var settings = ctx.settings, log = ctx.log;
        var stateFile = path.join(ctx.dataDir, 'f40-widgets.json');
        var saved = {};
        try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch (e) { saved = {}; }
        var favourites = Array.isArray(saved.favourites) ? saved.favourites : [];
        function persist() {
            try {
                fs.writeFileSync(stateFile, JSON.stringify({
                    favourites: favourites,
                    learnedLight: state.learner.learned()
                }));
            } catch (e) { log.warn('sauvegarde etat : ' + e); }
        }
        var state = core.createState({ learnedLight: saved.learnedLight });

        /* ---------- signaux : champs (watch) et broadcasts (proxy+on) ---------- */
        function watch(iface, handlers, label, opts) {
            state.setSub(label, "进行中");
            return ctx.signals.watch(iface, (opts && opts.instance) || '1', handlers, log, opts || {})
                .then(function (s) {
                    state.setSub(label, s.error ? "已拒绝：" + s.error : 'abonne');
                    if (s.error) log.warn(label + ' : ' + s.error);
                    return s;
                })
                .catch(function (e) { state.setSub(label, "已拒绝：" + e); });
        }
        function broadcast(iface, members, label) {
            state.setSub(label, "进行中");
            return ctx.signals.proxy(iface, '1').then(function (p) {
                if (ctx.signals.onAvailable) {
                    ctx.signals.onAvailable(p, function (on) {
                        state.setSub(label, on ? "已连接" : "未连接");
                    }).catch(function () {});
                }
                var chain = Promise.resolve();
                var ok = 0;
                members.forEach(function (m) {
                    chain = chain.then(function () {
                        return ctx.signals.on(p, m.name, function (v) {
                            state.feed(m.key, v, Date.now());
                        }, log).then(function () { ok++; })
                        .catch(function (e) { log.warn(label + '.' + m.name + ' : ' + e); });
                    });
                });
                return chain.then(function () {
                    state.setSub(label, ok === members.length ? 'abonne'
                        : ok ? "部分可用 " + ok + '/' + members.length : 'refuse');
                });
            }).catch(function (e) {
                state.setSub(label, "不可用或已拒绝：" + String(e && e.message || e).slice(0, 90));
                log.warn(label + ' : ' + e);
            });
        }

        /* 0.4.1 latence regime ~2 s constatee gare : c'etait pollMs.
         * Vitesse/regime prioritaires relus a 80 ms, temperatures a part
         * a 5 s pour ne pas charger le meme watch rapide. */
        watch('de.bmw.infotainment.vehicle.Vehicle2', {
            statusCarSpeed2: function (v) { state.feed('speed', v, Date.now()); }
        }, 'vitesse', { pollMs: 100 }); /* 0.5.0 latence: poll complement push, garde une lecture en vol */
        watch('de.bmw.infotainment.vehicle.CDS', {
            statusEngineSpeed2: function (v) { state.feed('rpm', v, Date.now()); }
        }, 'regime', { pollMs: 100 });
        watch('de.bmw.infotainment.vehicle.CDS', {
            statusEngineTemperature: function (v) { state.feed('temps', v, Date.now()); }
        }, 'temperatures', { pollMs: 30000 }); /* 0.5.3 jauge lente, moins de polls synchrones */
        watch('de.bmw.infotainment.KombiIF', {
            statusRangeTankStatus: function (v) { state.feed('tank', v, Date.now()); },
            statusMenuCCMessage: function (v) { state.feed('checkControl', v, Date.now()); }
        }, 'carburant+autonomie+checkcontrol', { pollMs: 15000 });
        /* Lane assist : symbole volant BMW (etat lateral reel).
         * Optionnel : absent = repli lignes camera, rien invente. */
        watch('de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateralCoordinated', {
            displaySteeringWheel: function (v) { state.feed('laneAssist', v, Date.now()); }
        }, "方向盘车道辅助");
        /* Bouton BC commodo : detection Diagnostic seulement,
         * aucune page maison avant validation garee d'Alex. */
        watch('de.bmw.body.Light', {
            IndicatorSteeringColumn: function (v) { state.feed('stalk', v, Date.now()); }
        }, "拨杆行车电脑按键");
        watch('de.bmw.dass.GapVehicleAhead', {
            GapVehicleDrivingAhead: function (v) { state.feed('gapCoarse', v, Date.now()); },
            DataFrontVehicle: function (v) { state.feed('gapFine', v, Date.now()); }
        }, "前车");
        watch('de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', {
            displayForesight: function (v) { state.feed('foresight', v, Date.now()); },
            displayDriverAssistanceLongitudinal: function (v) { state.feed('assist', v, Date.now()); }
        }, "原厂信号灯与定速限速");
        watch('de.bmw.infotainment.fasus.FASuS', {
            displayDriverAssistenceSystemLongitudinalGuidance: function (v) {
                state.feed('assistFasus', v, Date.now());
            }
        }, "定速限速 FASuS");
        broadcast('de.bmw.environmentalmodel.SignRecognitionFrontCamera',
            [{ name: 'TrafficSignRecognitionFrontCamera', key: 'signs' }], "摄像头路标");
        broadcast('de.bmw.dass.TrafficSignRecognition',
            [{ name: 'TrafficSignRecognition', key: 'fused' }], "当前限速");
        broadcast('de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy',
            [{ name: 'RecognitionTrafficLightCamera', key: 'lightCam' }], "摄像头信号灯");
        /* Mode conduite reel : FES declare rs, type exact des
         * manifestes communautaires (en broadcast, refus 0.2.5).
         * Repli reglage manuel si aucun signal. */
        watch('de.bmw.infotainment.drivingexcitement.FES', {
            statusFESVehicleDynamicSwitchHMI: function (v) { state.feed('mode', v, Date.now()); }
        }, "驾驶模式", { pollMs: 6100 }); /* 0.5.2 polls desynchronises, plus de coupure 2 s */
        /* Media texte titre/chanteur (0.4.1), manifeste exact
         * communautaire, optionnel, sans pochette/progression. */
        watch('de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', {
            playerMetadata: function (v) { state.feed('mediaHmi', v, Date.now()); }
        }, "歌曲与歌手", { instance: 'HMI_CID', pollMs: 5000 });
        watch('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', {
            currentItemMetadata: function (v) { state.feed('mediaCarplay', v, Date.now()); }
        }, "手机互联媒体", { instance: 'CarPlayMedia', pollMs: 7300 });
        broadcast('de.bmw.environmentalmodel.LaneBoundaries',
            [{ name: 'LaneBoundaries', key: 'lane' }], 'voie');
        /* etat voiture : laisser dormir la voiture verrouillee (kit awake) */
        var awake = null;
        try {
            awake = require('./kit/awake').watch(ctx, log, {
                sample: function () {
                    var m = state.model(Date.now(), {});
                    return { speed: m.speedKmh, rpm: m.rpm };
                }
            });
        } catch (e) { log.warn('awake indisponible : ' + e); }

        /* ---------- reglages -> modele ---------- */
        function modelSettings() {
            return {
                showSigns: settings.get('signs') !== 'off',
                showLight: settings.get('light') !== 'off',
                lightCodes: settings.get('lightCodes') || 'auto',
                showLane: settings.get('lane') !== 'off',
                showGap: settings.get('gap') !== 'off',
                showShift: settings.get('shift') !== 'off',
                shiftRpm: settings.get('shiftRpm'),
                driveMode: settings.get('driveMode'),
                tankLitres: settings.get('tankLitres')
            };
        }
        function activeId() {
            return settings.get('show') === 'off' ? presets.OFF_ID
                : (presets.byId(settings.get('preset')) ? settings.get('preset') : presets.DEFAULT_ID);
        }
        function demoOn(model) {
            return settings.get('demo') === 'on' && !model.moving &&
                model.speedKmh !== null && model.speedKmh <= core.MOVING_KMH;
        }
        function currentModel() {
            var model = state.model(Date.now(), modelSettings());
            if (demoOn(model)) return core.demoModel(Date.now());
            if (settings.get('demo') === 'on' && model.moving) {
                settings.set('demo', 'off');   // la demo ne survit jamais au depart
                log.info('demo coupee : voiture en mouvement');
            }
            return model;
        }

        var overlay = startOverlay({
            log: log,
            getModel: currentModel,
            getPreset: function () { return presets.byId(activeId()); },
            isOff: function () {
                return activeId() === presets.OFF_ID || (awake && awake.parked());
            }
        });

        /* ---------- galerie / diagnostic ---------- */
        var view = { mode: 'gallery', page: 0, selectedId: activeId(), message: '' };
        function items() { return screens.galleryList(favourites); }
        function select(id) {
            view.selectedId = id;
            var list = items();
            for (var i = 0; i < list.length; i++) {
                if (list[i].id === id) view.page = Math.floor(i / screens.PER_PAGE);
            }
        }
        function apply(id) {
            var model = state.model(Date.now(), modelSettings());
            var gate = core.canApply(id, model.speedKmh, presets.OFF_ID);
            if (!gate.ok) {
                view.message = "已阻止：" + gate.why + '.';
                log.info('changement refuse : ' + gate.why);
                return false;
            }
            if (id === presets.OFF_ID) settings.set('show', 'off');
            else { settings.set('preset', id); settings.set('show', 'on'); }
            view.message = "已应用：" + screens.nameOf(id) + "，请查看仪表。";
            log.info('design applique : ' + id);
            return true;
        }
        ctx.ui.onClick('BTN_APPLY', function () {
            if (view.mode === 'diag') { view.mode = 'gallery'; return; }
            apply(view.selectedId);
        });
        ctx.ui.onClick('BTN_NEXT', function () {
            var list = items();
            var idx = 0;
            for (var i = 0; i < list.length; i++) if (list[i].id === view.selectedId) idx = i;
            select(list[(idx + 1) % list.length].id);
            view.message = '';
        });
        ctx.ui.onClick('BTN_DIAG', function () {
            view.mode = view.mode === 'diag' ? 'gallery' : 'diag';
        });
        if (ctx.onTap) {
            ctx.onTap(function (x, y) {
                if (view.mode !== 'gallery') return;
                var list = items();
                for (var i = 0; i < screens.PER_PAGE; i++) {
                    var r = screens.cardRect(i);
                    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
                        var item = list[view.page * screens.PER_PAGE + i];
                        if (!item) return;
                        if (x > r.x + r.w - 72 && y < r.y + 72) { toggleFavourite(item.id); return; }
                        if (view.selectedId === item.id) apply(item.id);  // 2e touche = appliquer
                        else { select(item.id); view.message = item.name + " 已选中，再次点击或按“应用”。"; }
                        return;
                    }
                }
            });
        }
        /* favori : touche le coin haut-droit (etoile) d'une carte. */
        function toggleFavourite(id) {
            if (id === presets.OFF_ID) return;
            var i = favourites.indexOf(id);
            if (i >= 0) favourites.splice(i, 1); else favourites.unshift(id);
            persist();
            view.message = (i >= 0 ? "已取消收藏：" : "已收藏：") + screens.nameOf(id);
        }
        /* Reglages modifies en roulant : on refuse tout sauf off/demo off. */
        var lastSettings = {};
        ['preset', 'driveMode', 'signs', 'light', 'lightCodes', 'lane', 'gap', 'shift', 'shiftRpm']
            .forEach(function (k) { lastSettings[k] = settings.get(k); });
        settings.onChange(function (k, v) {
            if (lastSettings[k] === undefined) return;
            var model = state.model(Date.now(), modelSettings());
            if (model.moving && v !== lastSettings[k]) {
                log.warn('reglage ' + k + ' refuse en roulant');
                settings.set(k, lastSettings[k]);
                view.message = "行驶时无法修改设置。";
                return;
            }
            lastSettings[k] = v;
            if (k === 'preset') select(v);
        });

        /* Statut Waze on cluster, pour le diagnostic (lecture seule).
         * 0.3.5 : raison idle explicite. Host live + etat idle = le
         * producteur ne fournit aucune image (Waze pas au premier plan
         * CarPlay, ou layout en attente de reconnexion du telephone),
         * pas un refus du host. Champs optionnels selon version. */
        function wazeStatus() {
            try {
                var s = JSON.parse(fs.readFileSync('/run/waze-on-cluster/status.json', 'utf8'));
                var out = 'etat ' + (s.state || '?') + ' · cible ' + (s.target || '?') +
                    (s.hud_state ? ' · hud ' + s.hud_state : '');
                if (s.layouts_pending) out += ' · layout en attente reconnexion iPhone';
                var layout = s.layout || s.active_layout || s.host_layout;
                if (layout) out += " · 布局 " + layout;
                if (s.reason || s.error) out += ' · ' + (s.reason || s.error);
                if (s.state === 'idle') {
                    out += ' · aucune image producteur (pas de carte BMW native hebergeable) : fond propre affiche, ouvrir Waze CarPlay + reconnecter iPhone';
                }
                return out;
            } catch (e) { return "找不到状态文件，请检查仪表地图是否运行"; }
        }

        var lastPersistCheck = 0, loopCount = 0, lastPaintSig = null, lastPaintAt = 0;
        /* 0.4.8 crash/latence : avec le renderer GPU, ctx.loop tourne a
         * chaque refresh (jusqu'a 60/s) malgre fps=1 : la galerie
         * rejouait ~1290 ops ID8 60x/s sur le thread du compteur.
         * Repaint seulement si la vue change (diag : 1/s). */
        ctx.loop('MAIN', 1, function () {
            loopCount++;
            var now = Date.now();
            var paintSig = view.mode === 'diag' ? 'diag|' + Math.floor(now / 1000)
                : ['gal', view.page, view.selectedId, view.message, activeId(),
                   favourites.join(','), settings.get('demo')].join('|');
            if (paintSig === lastPaintSig && now - lastPaintAt < 30000) return; /* 0.5.2 galerie statique, pas de repaint periodique */
            lastPaintSig = paintSig; lastPaintAt = now;
            if (now - lastPersistCheck > 5000) {
                lastPersistCheck = now;
                if (state.learner.takeDirty()) { persist(); log.info('codes feu appris sauvegardes'); }
            }
            var cv = ctx.canvas(screens.W, screens.H);
            var list;
            if (view.mode === 'diag') {
                list = screens.diagOps({
                    version: 'v' + VERSION,
                    presetName: screens.nameOf(activeId()),
                    model: state.model(now, modelSettings()),
                    diag: state.diag(now),
                    overlay: overlay.status(),
                    waze: wazeStatus(),
                    settingsLine: 'show=' + settings.get('show') + ' preset=' + settings.get('preset') +
                        ' demo=' + settings.get('demo') + ' feu=' + settings.get('lightCodes') +
                        ' shift=' + settings.get('shiftRpm') + " 转/分"
                });
            } else {
                var model = state.model(now, modelSettings());
                list = screens.galleryOps({
                    items: items(), page: view.page, selectedId: view.selectedId,
                    activeId: activeId(), favourites: favourites,
                    moving: model.moving, speedKmh: model.speedKmh,
                    message: view.message, demoOn: demoOn(model)
                }, core.demoModel(now));
            }
            draw.replayKit(cv, list, 0, 0);
            return ctx.ui.image('MAIN_GFX', cv);
        });

        if (ctx.app && ctx.app.on) {
            ctx.app.on('shutdown', function () { overlay.stop(); persist(); });
        }
        log.info('F40 Widgets ' + VERSION + ' demarre, design ' + activeId());
    }
});

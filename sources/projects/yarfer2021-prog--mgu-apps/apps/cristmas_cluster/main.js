'use strict';

// CristmasCluster: animated holiday lights on the instrument cluster.
// Two modes:
//   park  - full-panel takeover with animated indicator icons (parked only, 0 km/h + P).
//           Falls back to a smaller layer if the renderer's pixel memory cannot fit 1920x720;
//           falls back to the garland strip if even a small layer is refused.
//   drive - thin transparent garland strip along the top edge (safe while driving;
//           BMW's cluster stays fully visible underneath).
// Icons and the garland are decorative only and are never warnings.
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { ClusterRender } = require('./cluster_render_client');
const { makeArtwork, scaleArtwork, updateIcons, W, H } = require('./show');
const garland = require('./garland');
const { MapCtl } = require('./waze');
const { isSafelyParked, hasPanelTarget } = require('./safety');

const { BG_FS } = require('./panel_bg');

// Upload-resolution fallback ladder for the full-panel show. The DISPLAY is always the full
// 1920x720 panel (the icon layer stretches; the opaque background is a shader, so it costs no
// pixel memory). Only the image layer's iw/ih shrink: one 1920x720 RGBA frame costs
// 1920*720*4*2 = 11 MB of the service's 16 MiB shared pixel memory (images count twice), so it
// may never fit under BMW's own load. Start at 0.75 and step down on refusal or stall.
const FALLBACK_SCALES = [0.75, 0.6, 0.5, 0.4, 0.3];

mgu.run({
    async start(ctx) {
        const ui = ctx.ui, log = ctx.log, settings = ctx.settings;
        const car = new Car(ctx, ['speed', 'gear'], { pollMs: 3000 });
        const cr = new ClusterRender('cristmas_cluster');
        const mapCtl = new MapCtl({ dataDir: ctx.dataDir, log: ctx.log });

        // If we paused the map on a previous run and never restored it (crash / killed),
        // put it back now that the lights are off at startup.
        mapCtl.on();

        let requested = false;          // user toggled lights on
        let mode = 'off';               // 'off' | 'park' | 'drive'
        let parkedFresh = false;        // cached isSafelyParked()
        let parkBlocked = false;        // panel refused this session until we leave park mode or user re-toggles
        let artworkCache = null;        // full-size artwork, computed once per session
        let layerRef = 0;               // active image layer ref
        let bgLayerRef = 0;             // fullscreen shader backdrop behind the icon layer (park only)
        let layerKind = null;           // 'panel' | 'garland'
        let panelView = null;           // { pixels, icons, w, h, scale } for the panel mode
        let parkScaleIndex = 0;         // which ladder step we are on
        let panelReady = false;         // layer accepted and shown
        let rendererState = 'checking';
        let rendererTargets = '';
        let rendererBudget = '';
        let rendererLayerState = 'off';
        let layerCreatedAt = 0;
        let showInstallHelp = false;
        let notice = 'Decorative lights. The full show starts only while parked.';
        let cursor = 0;
        let phase = 0;
        let garlandT0 = 0;
        let lastGarlandDraw = 0;
        let garlandRetry = 0;             // automatic garland rebuilds after a renderer stall (max 1)
        let gstrip = null;                // garland delta renderer (createRenderer)
        let animTimer = null;
        const rendererCheckStarted = Date.now();

        function parkedNow() {
            parkedFresh = isSafelyParked(car.data(), Date.now());
            return parkedFresh;
        }

        function desiredMode() {
            if (!requested) return 'off';
            const d = settings.get('whileDriving') || 'garland';
            if (parkedNow()) return parkBlocked ? (d === 'garland' ? 'drive' : 'off') : 'park';
            return d === 'garland' ? 'drive' : 'off';
        }

        function clearLayer() {
            clearImageLayer();
            if (bgLayerRef) {
                const old = bgLayerRef;
                bgLayerRef = 0;
                try { cr.set(old, { visible: false }); } catch (_) {}
                try { cr.drop(old); } catch (_) {}
            }
        }

        // Drop just the icon image (used when stepping down the upload ladder mid-retry).
        function clearImageLayer() {
            if (!layerRef) return;
            const old = layerRef;
            layerRef = 0; panelView = null; panelReady = false; rendererLayerState = 'off';
            gstrip = null;
            try { cr.set(old, { visible: false }); } catch (_) {}
            try { cr.drop(old); } catch (_) {}
        }

        // Fullscreen opaque backdrop for park mode: an effect (shader) layer costs NO pixel
        // memory, so the panel is always fully covered even when the icon image has to shrink.
        function ensurePanelBg() {
            if (bgLayerRef) return true;
            const ref = cr.effect({ target: 'panel', klass: 'overlay', z: 10,
                x: 0, y: 0, w: W, h: H, fs: BG_FS, time: true });
            if (!ref) { log.warn('panel backdrop: effect layer refused by the client'); return false; }
            bgLayerRef = ref;
            cr.uniform(ref, 'u_size', [W, H]);
            log.info('panel backdrop (fullscreen shader) created');
            return true;
        }

        function pauseMap() {
            if (settings.get('pauseMap') === false) return; // user opted out in settings
            mapCtl.off();
        }
        function resumeMap() {
            mapCtl.on();   // no-op unless WE paused it
        }

        function stopAll(reason, nextMode) {
            if (animTimer) { clearInterval(animTimer); animTimer = null; }
            clearLayer();
            garlandRetry = 0;
            resumeMap();                   // give the cluster back to the map
            requested = false;               // stopping must survive the next tick()
            mode = nextMode || 'off';
            if (reason) { notice = reason; }
            updateButtons();
        }

        // ---------- panel (park) mode ----------

        function tryParkScale(idx) {
            if (mode !== 'park') return; // mode changed while we were working
            parkScaleIndex = idx;
            const scale = FALLBACK_SCALES[idx];
            if (!artworkCache) artworkCache = makeArtwork(settings.get('brightness') || 'normal');
            panelView = scaleArtwork(artworkCache, scale);
            const iw = panelView.w, ih = panelView.h;   // upload resolution (small)
            ensurePanelBg();                             // fullscreen opaque shader backdrop behind the icons
            const ref = cr.image({ target: 'panel', klass: 'overlay', z: 20,
                x: 0, y: 0, w: W, h: H, iw: iw, ih: ih, sampling: 'bilinear', visible: true });
            if (!ref) {
                // client-side refusal (bad size): try next step
                if (idx + 1 < FALLBACK_SCALES.length) return tryParkScale(idx + 1);
                return fallbackToGarland('Panel layer refused by the app itself.');
            }
            layerRef = ref;
            layerKind = 'panel';
            rendererLayerState = 'requesting';
            layerCreatedAt = Date.now();
            if (!cr.pixels(ref, null, panelView.pixels)) {
                log.warn('panel image rejected by client at scale ' + scale);
                if (idx + 1 < FALLBACK_SCALES.length) { clearImageLayer(); return tryParkScale(idx + 1); }
                return fallbackToGarland('Panel image rejected by the renderer.');
            }
            log.info('park layer created fullscreen, upload ' + scale + 'x (' + iw + 'x' + ih + ')');
        }

        function fallbackToGarland(reason) {
            parkBlocked = true; // stop the panel ladder from re-running every tick
            clearLayer();
            log.warn('panel fallback: ' + reason + ((settings.get('whileDriving') || 'garland') === 'garland' ? ' -> trying garland strip' : ' -> lights off (garland disabled in settings)'));
            const d = settings.get('whileDriving') || 'garland';
            if (d === 'garland' && startGarland('(reduced) ' + reason)) {
                ensureAnimTimer();
                return;
            }
            requested = false;
            mode = 'off';
            notice = 'Not enough cluster graphics memory. Close other cluster apps, or set While driving to garland, and retry.';
            updateButtons();
        }

        // ---------- garland (drive) mode ----------

        function startGarland(extraNote) {
            gstrip = garland.createRenderer();
            const frame = gstrip.frame(0, settings.get('brightness') || 'normal');
            const buf = frame.buf;
            const ref = cr.image({ target: 'panel', klass: 'overlay', z: 30,
                x: 0, y: 0, w: garland.W, h: garland.H, iw: garland.W, ih: garland.H, visible: true });
            if (!ref) {
                mode = 'off';
                requested = false;
                notice = (extraNote ? extraNote + ' ' : '') + 'Garland layer could not be created.';
                updateButtons();
                return false;
            }
            layerRef = ref;
            layerKind = 'garland';
            panelView = null;
            rendererLayerState = 'requesting';
            layerCreatedAt = Date.now();
            garlandT0 = Date.now();
            lastGarlandDraw = 0;
            if (!cr.pixels(ref, null, buf)) {
                clearLayer();
                mode = 'off';
                requested = false;
                notice = (extraNote ? extraNote + ' ' : '') + 'Garland image rejected.';
                updateButtons();
                return false;
            }
            mode = 'drive';
            notice = (extraNote ? extraNote + ' ' : '') + 'Garland on the top edge. Full show returns when parked.';
            updateButtons();
            return true;
        }

        function enterMode(next) {
            clearLayer();
            mode = next;
            cursor = 0;
            phase = 0;
            if (next === 'park') {
                tryParkScale(parkScaleIndex);
                if (mode === 'park' && layerRef) {
                    notice = 'Lights on. Turn them off before driving.' + (panelView && panelView.scale < 1 ? ' (fullscreen, upload ' + Math.round(panelView.scale * 100) + '%)' : '');
                }
            } else if (next === 'drive') {
                startGarland('');
            }
            ensureAnimTimer();
            updateButtons();
        }

        function ensureAnimTimer() {
            if (animTimer) return;
            animTimer = setInterval(tick, 100);
        }

        function tick() {
            // validity checks
            if (!requested) return;
            if (!cr.ready) { if (mode !== 'off') stopAll('Lights stopped: cluster renderer disconnected.'); return; }
            if (rendererLayerState !== 'shown' && Date.now() - layerCreatedAt > 10000 && mode !== 'off') {
                if (mode === 'park') {
                    // refused or never confirmed: try smaller scale before giving up
                    if (parkScaleIndex + 1 < FALLBACK_SCALES.length) {
                        const next = parkScaleIndex + 1;
                        log.warn('panel layer not confirmed; retrying at scale ' + FALLBACK_SCALES[next]);
                        clearImageLayer();
                        tryParkScale(next);
                    } else {
                        fallbackToGarland('Renderer did not confirm the panel layer.');
                    }
                } else {
                    stopAll('Renderer did not confirm the garland layer.');
                }
                return;
            }
            // mode transitions on parked/driving change
            const want = desiredMode();
            if (want !== mode) {
                clearLayer();
                // Leaving park mode re-enables a fresh full-size attempt next time we park.
                if (mode === 'park' && want !== 'park') { parkBlocked = false; parkScaleIndex = 0; artworkCache = null; }
                mode = 'off';
                if (want === 'park') { parkScaleIndex = 0; } // fresh full-size attempt each time we park
                enterMode(want);
                if (mode === 'off' && requested) updateButtons();
                return;
            }
            if (mode === 'park' && panelView) {
                phase++;
                const batch = Math.min(16, panelView.icons.length - cursor);
                const upd = updateIcons(panelView, cursor, batch, phase,
                    settings.get('animation') || 'chase', settings.get('brightness') || 'normal');
                if (upd.rects.length && !cr.pixels(layerRef, upd.rects, upd.bytes)) {
                    stopAll('Renderer rejected an animation update.');
                }
                cursor += batch;
                if (cursor >= panelView.icons.length) cursor = 0;
            } else if (mode === 'drive') {
                const now = Date.now();
                if (now - lastGarlandDraw >= 250 && gstrip) {
                    lastGarlandDraw = now;
                    const d = gstrip.delta((now - garlandT0) / 1000, settings.get('brightness') || 'normal');
                    if (!d) return;
                    // first call returns a full frame (no prev buffer); later calls send only the changed bulbs
                    if (d.rects === null) {
                        if (!cr.pixels(layerRef, null, d.buf)) stopAll('Renderer rejected the garland update.');
                    } else if (d.rects.length && !cr.pixels(layerRef, d.rects, d.bytes)) {
                        stopAll('Renderer rejected the garland update.');
                    }
                }
            }
        }

        function updateButtons() {
            const label = requested
                ? (mode === 'drive' ? 'Lights: On (garland)' : 'Lights: On (park)')
                : 'Lights: Off';
            ui.text('BTN_TOGGLE', label);
            ui.text('BTN_RENDER_HELP', cr.ready ? 'Renderer status' : 'Get cluster-render');
        }

        cr.on('ready', () => {
            const targetList = String(cr.targets || '');
            rendererState = hasPanelTarget(targetList) ? 'ready' : 'unsupported';
            log.info('cluster-render ready: ' + (cr.targets || 'unknown') + '; panel=' + rendererState);
            updateButtons();
            if (requested) { // try again now that we know targets
                const want = desiredMode();
                if (want !== mode) { clearLayer(); mode = 'off'; if (want === 'park') parkScaleIndex = 0; enterMode(want); }
            }
        });
        cr.on('disconnected', () => {
            rendererState = 'missing';
            if (requested) stopAll('Lights stopped: cluster renderer disconnected.');
            updateButtons();
        });
        cr.on('budget', (capKb, maxKb, reason) => {
            rendererBudget = 'budget ' + capKb + '/' + maxKb + ' KB/s' + (reason ? ' (' + reason + ')' : '');
            log.info('renderer ' + rendererBudget);
        });
        cr.on('layer', (layerRefEvent, state, reason) => {
            if (layerRefEvent === bgLayerRef) {
                if (['error', 'hidden', 'stalled', 'suspended'].indexOf(state) >= 0) {
                    // backdrop trouble must never kill the show: drop it and keep the icons
                    log.warn('panel backdrop ' + state + (reason ? ' (' + reason + ')' : '') + '; continuing without it');
                    const old = bgLayerRef; bgLayerRef = 0;
                    try { cr.set(old, { visible: false }); } catch (_) {}
                    try { cr.drop(old); } catch (_) {}
                }
                return;
            }
            if (layerRefEvent !== layerRef) return;
            rendererLayerState = state;
            if (state === 'shown') garlandRetry = 0;
            if (['error', 'hidden', 'stalled', 'suspended'].indexOf(state) >= 0 && requested) {
                if (mode === 'park' && state === 'stalled') {
                    // Budget starvation (another cluster app drawing): fall back to a
                    // smaller layer, then to the garland, instead of going dark.
                    if (parkScaleIndex + 1 < FALLBACK_SCALES.length) {
                        const next = parkScaleIndex + 1;
                        log.warn('panel layer stalled; retrying at scale ' + FALLBACK_SCALES[next]);
                        clearImageLayer();
                        tryParkScale(next);
                        return;
                    }
                    fallbackToGarland('Renderer stalled the panel layer.');
                    return;
                }
                if (mode === 'drive' && state === 'stalled' && garlandRetry < 1) {
                    // The garland is the smallest layer we can offer; rebuild it once
                    // before giving up (the stall may have been a transient budget dip).
                    garlandRetry++;
                    log.warn('garland layer stalled by renderer; rebuilding once (' + (reason || 'no reason given') + ')');
                    clearLayer();
                    startGarland('(after renderer stall) ');
                    return;
                }
                stopAll('Lights stopped by renderer (' + state + (reason ? ': ' + reason : '') + ').');
            }
        });
        cr.on('refused', (op, layerRefEvent, reason) => {
            if (layerRefEvent !== layerRef || !requested) return;
            const why = reason || 'pixel memory full';
            if (mode === 'park' && parkScaleIndex + 1 < FALLBACK_SCALES.length) {
                log.warn('panel layer refused at scale ' + FALLBACK_SCALES[parkScaleIndex] + ' (' + why + '); retrying smaller');
                const next = parkScaleIndex + 1;
                clearImageLayer();
                tryParkScale(next);
            } else if (mode === 'park') {
                fallbackToGarland('Renderer refused the panel layer (' + why + ').');
            } else {
                stopAll('Renderer refused the garland layer (' + why + ').');
            }
        });
        cr.connect();

        ui.onClick('BTN_TOGGLE', () => {
            if (requested) { stopAll('Lights switched off.'); return; }
            if (!cr.ready || rendererState !== 'ready') {
                showInstallHelp = true;
                notice = rendererState === 'unsupported'
                    ? 'Renderer found, but it does not provide the panel target.'
                    : 'cluster-render is not detected or is not running.';
                updateButtons();
                return;
            }
            requested = true;
            parkBlocked = false;   // fresh attempt every time the user switches the lights on
            pauseMap();            // free the cluster's upload budget for our layer(s)
            const want = desiredMode();
            if (want === 'off') {
                // not parked and garland disabled in settings: nothing to draw, give the map back
                requested = false;
                resumeMap();
                notice = 'Park and stop (0 km/h) for the full show, or enable "While driving: garland" in Settings.';
                updateButtons();
                return;
            }
            if (want === 'park') parkScaleIndex = 0;
            mode = 'off';
            enterMode(want);
            updateButtons();
        });
        ui.onClick('BTN_RENDER_HELP', () => {
            showInstallHelp = !showInstallHelp;
            notice = showInstallHelp
                ? (cr.ready ? 'Renderer status: ' + rendererState + '; targets ' + rendererTargetsOrDash() + '.' : 'Install Cluster renderer from the MGU Store, then return here.')
                : 'Renderer status: ' + rendererState + '.';
            updateButtons();
        });

        function rendererTargetsOrDash() { return cr.targets || rendererTargets || 'none reported'; }

        // One-line status for the maps-on-cluster integration (for the main screen).
        function mapLine() {
            try {
                if (settings.get('pauseMap') === false) return 'sharing (pause disabled in Settings)';
                if (mapCtl.pausedByUs()) return 'paused while lights are on';
                const st = mapCtl.status();
                if (!st) return 'not detected';
                return st.cluster ? 'showing' : 'not on cluster';
            } catch (e) {
                return 'unknown';
            }
        }

        updateButtons();

        ctx.loop('MAIN', 4, async () => {
            const t = ctx.theme();
            const cv = ctx.canvas(1600, 520).clear(t.bg);
            const parked = parkedNow();
            cv.text('CristmasCluster', 56, 72, 36, t.text, { literal: true });
            cv.text('Animated holiday lights for the instrument cluster', 56, 126, 23, t.text, { literal: true });
            cv.text('Status: ' + (requested ? (mode === 'drive' ? 'ON (garland)' : 'ON (park)') : 'OFF'), 56, 205, 28, requested ? '#35d98b' : t.text, { literal: true });
            cv.text('Vehicle: ' + (parked ? 'Park - 0 km/h (live)' : 'in motion / not confirmed parked'), 56, 255, 23, t.text, { literal: true });
            cv.text('cluster-render: ' + (cr.ready ? rendererState : (Date.now() - rendererCheckStarted > 5000 ? 'not detected / not running' : 'checking...')),
                56, 305, 21, cr.ready && rendererState === 'ready' ? '#35d98b' : t.warn, { literal: true });
            cv.text('Map on cluster: ' + mapLine(), 56, 333, 17, t.dim, { literal: true });
            if (showInstallHelp && cr.ready) {
                cv.text('Backend: ' + (cr.backend || 'unknown') + (rendererBudget ? ' · ' + rendererBudget : ''), 56, 355, 21, t.text, { literal: true });
                cv.text('Targets: ' + rendererTargetsOrDash(), 56, 388, 21, t.text, { literal: true });
                cv.text('Layer: ' + rendererLayerState + (mode === 'park' && panelView && panelView.scale < 1 ? ' (upload ' + Math.round(panelView.scale * 100) + '%, fullscreen)' : ''), 56, 421, 21, t.text, { literal: true });
                if (rendererState === 'unsupported') cv.text('Update Cluster renderer in MGU Store for panel:1920x720.', 56, 454, 17, t.warn, { literal: true });
            } else if (showInstallHelp || (!cr.ready && Date.now() - rendererCheckStarted > 5000)) {
                cv.text('To get the required renderer:', 56, 355, 21, t.text, { literal: true });
                cv.text('MGU Store → Sources → add robertnisipeanu/idrive-apps', 56, 391, 19, t.text, { literal: true });
                cv.text('Find "Cluster renderer" → Install, then return here.', 56, 424, 19, t.text, { literal: true });
                cv.text('Source: github.com/robertnisipeanu/idrive-apps', 56, 457, 17, t.text, { literal: true });
            } else {
                cv.text(notice, 56, 355, 21, t.warn, { literal: true });
                cv.text('Full show replaces the cluster while parked. Garland mode stays on the top edge while driving.',
                    56, 420, 19, t.text, { literal: true });
            }
            await ui.image('MAIN_GFX', cv);
        });

        function shutdown() {
            try { stopAll('App stopped.'); } catch (_) {}
            try { cr.close(); } catch (_) {}
            process.exit(0);
        }
        process.on('SIGTERM', shutdown);
        process.on('SIGINT', shutdown);
    }
});

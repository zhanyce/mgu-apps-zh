'use strict';
/**
 * overlay.js - boucle d'affichage compteur, fail-safe.
 *
 * - Voie concurrents (0.3.4, transition 0.3.5) : backdrop effect
 *   content exclusive+contend opaque jusqu'a y=640, masque strip 0.4.1
 *   (photo 0.4.0 : ligne native complete, demi-panneau rouge/blanc,
 *   trait rouge sous M, element bleu extreme droite a masquer entierement,
 *   pas d'encoche), strip KOMBI 640-720 libre hors ces zones (supprime les boites noires
 *   rapport/mode et ne coupe plus ceinture/assistance,
 *   prouve Cluster Layouts/My-Cluster/Cluster-3D), tuiles image content
 *   pleine resolution opaques au-dessus de la carte hebergee.
 * - Rien a montrer, donnee perimee, erreur de dessin, watchdog : tout
 *   est cache immediatement.
 * - Redessin seulement si la signature visible change, envoi des seuls
 *   blocs modifies par tuile (budget upload partage).
 */
var draw = require('./draw');
var fx = require('./fx'); /* 0.5.0 effects uniforms regime/vitesse (Perplexity, audite) */
var id8 = require('./id8');
var ClusterClient = require('./cluster_client').ClusterClient;

/* 0.3.3, refonte apres photo voiture 0.3.2 (qualite effondree en
 * demi-resolution, image figee, natif visible au centre) :
 * - un layer EFFECT plein panel, shader opaque hors hexagone et dans
 *   la bande haute native, transparent dans la fenetre carte : zero
 *   memoire pixel, masque le compteur natif sans couvrir les voyants
 *   (dessines par le KOMBI au-dessus de la classe overlay) ;
 * - tuiles image CIBLEES pleine resolution (iw=w, ih=h, nearest) sur
 *   les instruments, digitaux, signes et barre basse seulement :
 *   somme iw*ih*8 = ~6,6 Mo, sous le plafond partage 16 Mo avec marge
 *   (plein panel 11 Mo refuse en 0.2.8, bandes 8,1 Mo encore pleines
 *   en 0.3.0 avec carte/HUD/autres apps). */
/* Backdrop opaque plein panel jusqu'a 646 exactement (0.3.5 : la
 * bande 646-662 a encoche de la 0.3.4 coupait la zone ceinture/
 * assistance de la strip native, photo voiture). Aucun discard, la
 * carte hebergee passe juste au-dessus de l'ancre exclusive, les
 * tuiles instruments opaques la decouper en hexagone. Sans carte
 * live, le backdrop couvre le natif central au lieu de le laisser
 * voir. Transition nette a 646 : hexagone, fond noir, strip native. */
/* Fond propre sans producteur carte (0.3.6) : le host ne deplace que
 * l'image du producteur Maps on cluster (CarPlay/Android Auto) ; la
 * navigation BMW native n'est pas un producteur cluster-render
 * hebergeable. Sans image, ce shader dessine un fond carte discret
 * dans la fenetre centrale au lieu du noir catastrophique ; des que
 * Waze fournit une image, elle couvre ce fond. */
var MASK_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'float lineDist(vec2 p, vec2 a, vec2 b) {',
    '  vec2 pa = p - a; vec2 ba = b - a;',
    '  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);',
    '  return length(pa - ba * h);',
    '}',
    'void main() {',
    '  vec2 p = v_uv * vec2(1920.0, 640.0);',
    /* 0.5.3 montee centrale d'avant 0.5.1 restauree (Alex : bas
     * remis droit a tort en 0.5.2) : droite y616, diagonale
     * x760->830 jusqu'a y592, plateau 830-1090, x1090->1160.
     * 0.5.7 (Alex) : base 0.5.6 propre conservee, compteur non
     * remonte, mais la seule zone sous cette montee devient
     * transparente (discard sous riseY, x760-1160) pour voir le
     * natif dessous entier (voiture, ceinture, total km, rue).
     * Aucun patch lignes : fleches/lignes natives acceptees.
     * Rien d'autre ne bouge : apostrophe, latence, musique. */
    '  float riseY = 616.0;',
    '  if (p.x > 760.0 && p.x < 830.0) riseY = 616.0 - (p.x - 760.0) * 24.0 / 70.0;',
    '  else if (p.x >= 830.0 && p.x <= 1090.0) riseY = 592.0;',
    '  else if (p.x > 1090.0 && p.x < 1160.0) riseY = 592.0 + (p.x - 1090.0) * 24.0 / 70.0;',
    '  if (p.y > 640.0) discard;',
    '  if (p.x > 760.0 && p.x < 1160.0 && p.y > riseY) discard;',
    '  vec3 col = vec3(0.008, 0.016, 0.039);',
    '  float win = step(288.0, p.x) * step(p.x, 1632.0) * step(86.0, p.y) * step(p.y, 616.0);' /* 0.5.7 fond carte jusqu'a la ligne bleue basse y616 */,
    '  vec3 mapCol = mix(vec3(0.055, 0.085, 0.13), vec3(0.02, 0.04, 0.075), v_uv.y);',
    '  float road = 0.0;',
    '  road = max(road, smoothstep(9.0, 3.0, lineDist(p, vec2(288.0, 430.0), vec2(1632.0, 300.0))));',
    '  road = max(road, smoothstep(7.0, 2.0, lineDist(p, vec2(620.0, 616.0), vec2(980.0, 86.0))));',
    '  road = max(road, smoothstep(7.0, 2.0, lineDist(p, vec2(1250.0, 616.0), vec2(1080.0, 86.0))));',
    '  road = max(road, smoothstep(5.0, 1.5, lineDist(p, vec2(288.0, 220.0), vec2(1632.0, 470.0))));',
    '  mapCol += vec3(0.16, 0.24, 0.36) * road;',
    '  float route = smoothstep(6.0, 2.0, lineDist(p, vec2(960.0, 616.0), vec2(960.0, 180.0)));',
    '  mapCol += vec3(0.0, 0.38, 0.48) * route;',
    '  col = mix(col, mapCol, win);',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
].join('\n');

/* Masque strip native 0.4.1 (photos Alex 0.4.0, zooms gauche/droite) :
 * layer effect separe y=636..720, zero memoire pixel, opaque noir
 * seulement sur les restes de l'ancien compteur : ligne horizontale
 * native complete gauche->droite (bande y<=666, au-dessus des textes
 * strip), demi-panneau rouge/blanc centre-gauche (x 505..645,
 * y<=690, ceinture a x~653 preservee), trait rouge sous le M et
 * element bleu/blanc extreme droite (bande + x>=1780). Tout le reste
 * discard : autonomie, heure, ceinture, rue, N et temperature natifs
 * restent visibles. Aucune encoche : le panneau est masque, pas revele. */
var STRIP_MASK_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'void main() {',
    '  vec2 p = v_uv * vec2(1920.0, 84.0) + vec2(0.0, 636.0);',
    /* 0.4.9 : fenetre centrale transparente x760-1160 (montee) : ni
     * bande ni masque voiture au centre, le natif dessous passe entier
     * (total km/rue). Ligne/panneau/extreme droite masques hors centre. */
    '  float centreWin = step(760.0, p.x) * step(p.x, 1160.0);',
    '  float band = step(p.y, 666.0) * (1.0 - centreWin);',
    '  float sign = step(505.0, p.x) * step(p.x, 645.0) * step(p.y, 690.0);',
    '  float right = step(1780.0, p.x) * step(p.y, 690.0);',
    /* 0.5.3 centre discard sous la montee restauree, total km/rue natifs nets dessous, pas de voile grise. */
    '  if (centreWin > 0.5) discard;',
    '  if (max(band, max(sign, right)) < 0.5) discard;',
    '  gl_FragColor = vec4(vec3(0.004, 0.006, 0.012), 1.0);',
    '}'
].join('\n');
/* Tuiles pleine resolution 0.3.7 couvrant toutes les ops ID8
 * jusqu'a 646 : zones laterales entieres (libelles y=62, digitaux,
 * jauges, icones), haut centre (panneaux/feu/demo/contour), bas
 * centre (shift/distance/contour). Somme iw*ih*8 ~7,4 Mo, plafond
 * partage 16 Mo. Aucune tuile sur la strip native 646-720. */
var TILES = [
    { x: 0,    y: 40,  w: 608, h: 600 },
    { x: 1312, y: 40,  w: 608, h: 600 },
    { x: 608,  y: 40,  w: 704, h: 220 }, /* 0.5.9 trou tuile feu/distance : feu y88-224 + distance y250 dans la tuile (avant trou centre y200-440) */
    { x: 608,  y: 440, w: 704, h: 200 } /* 0.5.1 etendue haut : titre musique y452 dans une tuile (trou centre 200-536 = titre cache 0.5.0) */
];
var TILE_SCALE = 1;
/* 0.5.7 (Alex) : Waze descend jusqu'a y616 a gauche/droite, mais
 * le centre sous la montee doit rester transparent sur le natif
 * entier. La carte hebergee est un rectangle au-dessus du
 * backdrop : son discard ne suffit plus, on rouvre la fenetre par
 * cutouts service (rectangles en escalier sous les diagonales,
 * tops 3 px sous le trait bleu pour ne pas le couper, aucun patch
 * lignes, fleches natives acceptees). Effaces au hide/off. */
var CUTOUT_RECTS = [
    { x: 783, y: 611, w: 24, h: 5 },
    { x: 807, y: 603, w: 23, h: 13 },
    { x: 830, y: 594, w: 260, h: 22 },
    { x: 1090, y: 603, w: 23, h: 13 },
    { x: 1113, y: 611, w: 24, h: 5 }
];
/* 0.4.5 zones dynamiques seulement (bandes+digitaux), en coords panel */
var DYN_RECTS = [{x:140,y:60,w:250,h:570},{x:340,y:240,w:268,h:160},{x:1530,y:60,w:250,h:570},{x:1312,y:240,w:268,h:160}];
function copyRect(dst, src, W, r){ for(var y=0;y<r.h;y++){ var i=((r.y+y)*W+r.x)*4; dst.set(src.subarray(i,i+r.w*4), i); } }
var VOL_RECTS = [{x:370,y:205,w:270,h:80},{x:620,y:70,w:700,h:190},{x:820,y:496,w:280,h:92},{x:100,y:70,w:330,h:550}]; /* volatile; symboles assistance au-dessus vitesse + repere SET toute echelle */
/* Check Control natif : fenetre pop-up BMW (rect communaute
 * My-Cluster/james10424, mesure approximative photo, a tester
 * gare porte ouverte). Cutout seulement quand KombiIF liste
 * un nouveau message ; sinon aucun trou dans le compteur. */
var CC_RECT = { x: 740, y: 570, w: 580, h: 150 };
var TICK_MS = 16; // 0.5.9 interpolation regime tick 16 ms (Perplexity audite) : fade exponentiel 55 ms inchange, uniforms dedupes
var WATCHDOG_MS = 4000;     // pas de tick frais depuis 2 s -> cache

/* 0.6.0 fusion Perplexity 0.5.2 utile : interpolation lineaire entre
 * echantillons reels, jamais extrapolation, saut si trou/ecart. */
var INTERP_K = 1.3;
function makeInterp(snap, dead) {
    return { v0: null, v1: null, t0: 0, D: 100, at: 0, ema: null, disp: null, snap: snap, dead: dead };
}
function interpStep(st, target, at, t, dtMs) {
    if (target === null || target === undefined) { st.disp = null; st.v1 = null; return null; }
    var stamp = at || 0;
    if (st.disp === null || st.v1 === null) {
        st.disp = st.v0 = st.v1 = target; st.t0 = t; st.at = stamp || t; return target;
    }
    var fresh = stamp ? stamp !== st.at : target !== st.v1;
    if (fresh) {
        var when = stamp || t, gap = when - st.at;
        st.at = when;
        if (gap > 0 && gap < 400) st.ema = st.ema === null ? gap : st.ema + (gap - st.ema) * 0.25;
        if (gap >= 400 || gap < 0 || Math.abs(target - st.disp) > st.snap) {
            st.disp = st.v0 = st.v1 = target; st.t0 = t; return target;
        }
        if (Math.abs(target - st.v1) >= st.dead) {
            st.v0 = st.disp; st.v1 = target;
            st.t0 = t - Math.min(20, Math.max(0, dtMs || 0));
            st.D = Math.max(16, Math.min(150, INTERP_K * (st.ema === null ? 100 : st.ema)));
        }
    }
    var k = Math.min(1, Math.max(0, (t - st.t0) / st.D));
    st.disp = st.v0 + (st.v1 - st.v0) * k;
    return st.disp;
}
function hyst(shownVal, raw, step, margin) {
    if (raw === null || raw === undefined) return null;
    var cand = Math.round(raw / step) * step;
    if (shownVal === null || shownVal === undefined) return cand;
    return cand !== shownVal && Math.abs(raw - shownVal) >= step / 2 + margin ? cand : shownVal;
}

function loadCanvas() {
    try { return require('./kit/canvas').Canvas; } catch (e) { return null; }
}

/* Rectangle englobant des pixels differents entre deux buffers RGBA. */
function diffRect(a, b, w, h) {
    if (!a || a.length !== b.length) return { x: 0, y: 0, w: w, h: h };
    var x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (var y = 0; y < h; y++) {
        var row = y * w * 4;
        for (var x = 0; x < w; x++) {
            var i = row + x * 4;
            if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
    }
    if (x1 < 0) return null;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function extractRect(buf, w, r) {
    var out = Buffer.alloc(r.w * r.h * 4);
    for (var y = 0; y < r.h; y++) {
        var src = ((r.y + y) * w + r.x) * 4;
        buf.copy(out, y * r.w * 4, src, src + r.w * 4);
    }
    return out;
}
/* 0.5.9 fond/frames par tranches cote allocations : un seul buffer
 * pour tous les rects d'une tuile, au lieu d'un extractRect par rect
 * + Buffer.concat (GC/RSS). Memes octets, meme ordre. */
function packRects(buf, w, rects) {
    var total = 0, i, y;
    for (i = 0; i < rects.length; i++) total += rects[i].w * rects[i].h * 4;
    var out = Buffer.alloc(total), off = 0;
    for (i = 0; i < rects.length; i++) {
        var r = rects[i];
        for (y = 0; y < r.h; y++) {
            var src = ((r.y + y) * w + r.x) * 4;
            buf.copy(out, off, src, src + r.w * 4); off += r.w * 4;
        }
    }
    return out;
}

/* Rectangles modifies par blocs 32x16 dans une tuile : le diff global
 * englobant envoyait presque tout le panel a chaque changement de
 * vitesse/regime (photo 0.3.2 : upload sature, image figee). Ici seuls
 * les blocs reellement differents partent, fusionnes par ligne. */
function tileDiffRects(a, b, w, t) {
    if (!a) return [{ x: 0, y: 0, w: t.w, h: t.h }];
    var rects = [], BW = 4, BH = 2; // 0.4.9 blocs 4x2 : simulation coup de gaz 30,3 -> 23,9 Ko/frame (-21% upload)
    var a32 = new Uint32Array(a.buffer, a.byteOffset, a.length / 4);
    var b32 = new Uint32Array(b.buffer, b.byteOffset, b.length / 4);
    for (var by = 0; by < t.h; by += BH) {
        var bh = Math.min(BH, t.h - by), run = -1;
        for (var bx = 0; bx <= t.w; bx += BW) {
            var changed = false;
            if (bx < t.w) {
                var bw = Math.min(BW, t.w - bx);
                outer: for (var y = 0; y < bh; y++) {
                    var row = (t.y + by + y) * w + t.x + bx;
                    for (var x = 0; x < bw; x++) {
                        if (a32[row + x] !== b32[row + x]) { changed = true; break outer; }
                    }
                }
            }
            if (changed && run < 0) run = bx;
            if (!changed && run >= 0) {
                rects.push({ x: run, y: by, w: bx - run, h: bh });
                run = -1;
            }
        }
    }
    /* 0.4.6 fusion verticale : moins de rects/messages service a haut regime */
    var merged=[];
    rects.sort(function(a,b){return a.x-b.x||a.w-b.w||a.y-b.y;}).forEach(function(r){
      var last=merged[merged.length-1];
      if(last&&last.x===r.x&&last.w===r.w&&last.y+last.h===r.y) last.h+=r.h; else merged.push({x:r.x,y:r.y,w:r.w,h:r.h});
    });
    return merged;
}

/* Demi-resolution : conserve pour compatibilite tests, plus utilise. */
function downsample2(buf, w, h) {
    var ow = Math.floor(w / 2), oh = Math.floor(h / 2);
    var out = Buffer.alloc(ow * oh * 4);
    for (var y = 0; y < oh; y++) {
        for (var x = 0; x < ow; x++) {
            var o = (y * ow + x) * 4;
            for (var c = 0; c < 4; c++) {
                var a = ((y * 2) * w + x * 2) * 4 + c;
                out[o + c] = (buf[a] + buf[a + 4] + buf[a + w * 4] +
                              buf[a + w * 4 + 4]) >> 2;
            }
        }
    }
    return out;
}

/**
 * startOverlay({ log, getModel, getPreset, isOff, now, Canvas, client })
 * getModel() -> modele core ; getPreset() -> preset actif ; isOff() -> bool.
 */
function startOverlay(opts) {
    var log = opts.log || { info: function () {}, warn: function () {} };
    var now = opts.now || Date.now;
    var Canvas = opts.Canvas || loadCanvas();
    var client = opts.client || new ClusterClient('f40_widgets');
    var zone = draw.ZONE;
    var canvas = Canvas ? new Canvas(zone.w, zone.h) : null;
    var lastSent = null;       // Buffer RGBA de la derniere frame envoyee
    var lastFrameAt = 0;
    var shown = false;
    var errors = 0;
    var timer = null;
    var stopped = false;
    var layerState = '';
    var lastSignature = null, framesSent = 0, lastTickAt = 0, watchdogTimer = null, lastCutoutKey = null;
    var lastAssistSet = null, lastAssistFn = '', lastAssistSource = '';
    var assistAdjustUntil = 0; /* cible +/- temporairement agrandie */
    var dispSpeed = null, dispRpm = null, dispAt = 0; // interpolation 0.6.0
    var ipSpeed = makeInterp(40, 0.1), ipRpm = makeInterp(3000, 6);
    var digSpeed = null, digRpm = null, rssAt = 0;
    var staticBuf = null, staticSig = null, volatileSig = null; // cache fond 0.4.4, volatile separe 0.5.3
    var lastSpeedInt = null, lastRpmBand = null; // 0.4.8 dynamique par cote (repli image)
    var fxStage = opts.fxStage === undefined ? fx.FX_STAGE : opts.fxStage;
    var fxLast = {}, fxSent = 0, lastFxAt = 0;
    var tickMaxMs = 0, staticRedraws = 0, fullResends = 0, rssMaxMB = 0, lagMaxMs = 0, prevTick = 0;

    client.on('ready', function (hello) {
        log.info('cluster-render pret : ' + (hello && hello.targets || "未知目标"));
        lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null; fxLast = {}; // renvoi complet apres reconnexion
    });
    client.on('down', function () { shown = false; lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null; });
    client.on('serviceError', function (msg, ev) {
        log.warn("仪表渲染：" + msg);
        /* 0.5.0 effet fx refuse : repli ancien chemin image, compteur garde */
        if (fxStage && ev && ev.ref >= 7 && (ev.op === 'layer' || ev.op === 'uniform')) {
            log.warn('fx desactive : ' + msg);
            fxStage = 0; if (client.removeFrom) client.removeFrom(7);
            staticBuf = null; lastSent = null; lastSignature = null; volatileSig = null;
            lastSpeedInt = null; lastRpmBand = null;
        }
        var st = client.status ? client.status() : {};
        /* 0.4.3 anti-flicker : erreur frame transitoire = renvoi
         * complet au prochain tick, compteur garde affiche ; seul un
         * layer refuse cache (fail-safe). */
        if (st.layersFailed) {
            shown = false; lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null;
        } else { lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null; }
    });
    client.on('hosting', function (ev) {
        log.info('hosting carte : ' + ev.state + (ev.reason ? ' ' + ev.reason : ''));
    });
    client.on('layerRetry', function () { lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null; });
    client.on('layer', function (ev) { layerState = String(ev.state || ev.reason || ''); });

    /* Backdrop content exclusive+contend d'abord (ancre : carte juste
     * au-dessus), tuiles content au-dessus de la carte. Refs 1..7. */
    /* 0.7.0 variante fx courante (Road/M) : layers crees pour le
     * preset actif au demarrage, recrees au changement de design. */
    var fxVariant = (opts.getPreset && opts.getPreset() &&
                     opts.getPreset().variant === 'm') ? 'm' : 'road';
    function fxLayerOpts(variant) { return fx.layersFor(fxStage, variant); }
    var layerOpts = [{ target: 'panel', kind: 'effect', x: 0, y: 0,
                       w: 1920, h: 640, klass: 'content', z: 0,
                       exclusive: 1, contend: 1, othersFps: 15, fs: MASK_FS }]
        .concat(TILES.map(function (t, ti) {
            return { target: 'panel', x: t.x, y: t.y, w: t.w, h: t.h,
                     iw: t.w, ih: t.h, klass: 'content', z: 10 + ti,
                     opacity: 1, fps: 20, sampling: 'nearest' /* 0.4.9 fps tuiles >= tick, pas de goulot 15fps */ };
        }))
        .concat([{ target: 'panel', kind: 'effect', x: 0, y: 636,
                   w: 1920, h: 84, klass: 'content', z: 20,
                   fs: STRIP_MASK_FS }])
        .concat(fxLayerOpts(fxVariant)); /* refs 7..13, z14-16 sous strip */
        /* 0.4.8 masque strip 0.4.5 restaure : ligne/panneau/voiture
         * natifs masques, autonomie/heure/ceinture/rue/N/temperature
         * seuls visibles, infos dessous pas toutes reexposees. */
    if (client.setLayers) client.setLayers(layerOpts);
    else client.setLayer(layerOpts[1]);
    client.connect();

    function hide(why) {
        lastCutoutKey = null;
        lastAssistSet = null; lastAssistFn = ''; lastAssistSource = '';
        assistAdjustUntil = 0;
        if (shown && client.clearCutouts) client.clearCutouts();
        if (shown && client.unhostMap) client.unhostMap();
        if (shown) {
            client.setVisible(false);
            shown = false;
            if (why) log.info('overlay cache : ' + why);
        }
    }
    function tick() {
        if (stopped) return;
        var t = now();
        if (prevTick && t - prevTick - TICK_MS > lagMaxMs) lagMaxMs = t - prevTick - TICK_MS;
        prevTick = t;
        var started = Date.now();
        try {
            if (!canvas) { hide("缺少画布"); return; }
            if (opts.isOff()) { hide("恢复原厂仪表"); return; }
            var model = opts.getModel();
            var preset = opts.getPreset();
            if (!model || !preset) { hide("无样式"); return; }
            /* Signature quantifiee : aucun redessin ni envoi si rien de
             * visible ne change. Le renvoi complet force a chaque
             * dixieme de regime (0.3.1) saturait l'upload partage
             * (5500 Ko/s) : image figee, 0,0 au ralenti (photo 0.3.2). */
            /* Lissage prudent : approche exponentielle vers la valeur
             * reelle recue, jamais d'extrapolation au-dela, convergence
             * puis arret si le signal se tait (aucune fausse valeur
             * durable) ; grand saut = snap immediat. */
            var dtMs = dispAt ? Math.min(250, Math.max(1, t - dispAt)) : 50;
            dispAt = t;
            var fxPossible = fxStage > 0 && preset.kind === 'id8' && typeof client.uniform === 'function';
            if (fxPossible) {
                dispSpeed = interpStep(ipSpeed, model.speedKmh, model.speedAt, t, dtMs);
                dispRpm = interpStep(ipRpm, model.rpm, model.rpmAt, t, dtMs);
                digSpeed = hyst(digSpeed, model.speedKmh, 1, 0.15);
                digRpm = hyst(digRpm, model.rpm, 100, 12);
            } else {
                dispSpeed = model.speedKmh; dispRpm = model.rpm;
                digSpeed = model.speedKmh; digRpm = model.rpm;
                ipSpeed.disp = null; ipRpm.disp = null;
            }
            var speedInt = digSpeed === null || digSpeed === undefined ? null : Math.round(digSpeed);
            var rpmBand = digRpm === null || digRpm === undefined ? null : Math.round(digRpm / 100);
            var rpmTenth = rpmBand;
            /* 0.5.0 fx : regime/vitesse en uniforms chaque tick, hors
             * signature image ; champs non dessines retires de la
             * signature (range/temp/rue/litres refaisaient le fond). */
            var useFx = fxStage > 0 && preset.kind === 'id8' &&
                typeof client.uniform === 'function' && speedInt !== null && rpmBand !== null;
            /* Changement Road<->M : shaders fx differents, recreer les
             * 7 layers fx (refs 7..13) avant tout uniform. Changement
             * de design bloque en roulant cote main, donc garé. Sans
             * replaceFrom (ancien client) : repli image fxStage 0. */
            var wantVariant = preset.variant === 'm' ? 'm' : 'road';
            if (useFx && wantVariant !== fxVariant) {
                if (client.replaceFrom) {
                    client.replaceFrom(7, fxLayerOpts(wantVariant), shown);
                    fxVariant = wantVariant; fxLast = {};
                    staticSig = null; volatileSig = null; lastSignature = null;
                } else { fxStage = 0; useFx = false; if (client.removeFrom) client.removeFrom(7); }
            }
            if (useFx) {
                fx.uniformsFor(dispSpeed, dispRpm, fxStage, digSpeed, digRpm, fxVariant, model.assist) /* 0.6.0 bandes interpolees tick16, chiffres reels */.forEach(function (u) {
                    var key = u[0] + u[1], val = u[2].join(' ');
                    if (fxLast[key] === val) return;
                    if (client.uniform(7 + u[0], u[1], u[2], u[3])) {
                        fxLast[key] = val; fxSent++; lastFxAt = now();
                    }
                });
            }
            /* 0.5.3 signature scindee : base (mode/musique/jauges,
             * rare) vs volatile (panneaux/feu/SET/gap/shift, expire
             * toutes les 2,5-3,5 s). Avant, chaque expiration
             * refaisait tout le fond statique et bloquait le regime
             * ~950 ms toutes les 3-4 s (Diagnostic 0.5.2 : fonds 21,
             * tick max 952, retard 978, RSS 140). Chaines manuelles
             * quantifiees, aucun JSON.stringify par tick, minute
             * retiree (aucune horloge dessinee, strip native). */
            /* Petit compteur consigne +/- (Alex 23h28-23h32) : comme
             * chez BMW, aucun ecart affiche. Seul le changement reel
             * de setSpeed, meme fonction et meme source, agrandit
             * brievement la vitesse CIBLE a gauche (90 -> 91 -> 100,
             * puis 99 -> 90 en baissant), pendant que la vitesse
             * actuelle reste en grand digital dessous. Volatile
             * seulement, aucun redessin du fond. */
            var assistFn = model.assist ? (model.assist.cruise || model.assist.limiter || '') : '';
            var assistSet = model.assist && model.assist.setSpeed != null
                ? Math.round(model.assist.setSpeed) : null;
            var assistSource = model.assist ? (model.assist.source || '') : '';
            if (assistSet !== null && lastAssistSet !== null &&
                    assistFn && assistFn === lastAssistFn &&
                    assistSource === lastAssistSource &&
                    assistSet !== lastAssistSet &&
                    Math.abs(assistSet - lastAssistSet) <= 30) {
                assistAdjustUntil = t + 1600;
            }
            lastAssistSet = assistSet; lastAssistFn = assistFn;
            lastAssistSource = assistSource;
            var assistAdjust = assistSet !== null && t < assistAdjustUntil
                ? { target: assistSet } : null;
            var volSig = (model.signs || []).map(function (sg) {
                    return sg.kind + ':' + (sg.value == null ? '' : sg.value) + ':' +
                        (sg.distM == null ? '' : Math.round(sg.distM / 50));
                }).join(',') + '|' +
                (model.light ? model.light.colour + ':' + (model.light.code == null ? '' : model.light.code) +
                    ':' + (model.light.distM == null ? '' : Math.round(model.light.distM / 50)) : '') + '|' +
                (model.assist ? (model.assist.cruise || '') + (model.assist.limiter || '') +
                    (model.assist.active ? '1' : '0') + ':' +
                    (model.assist.setSpeed == null ? '' : Math.round(model.assist.setSpeed)) : '') + '|' +
                (model.gap ? Math.round(model.gap.gapM) : '') + '|' +
                (model.shift && model.shift.flash ? 1 : 0) + '|' +
                (model.laneAssist ? model.laneAssist.state + (model.laneAssist.handsOn ? 'H' : '') +
                    (model.laneAssist.left ? 'L' : '') + (model.laneAssist.right ? 'R' : '') : '') + '|' +
                (model.checkControl && model.checkControl.open ? 'cc' : '') + '|' +
                (assistAdjust ? 'adj' + assistAdjust.target : '');
            var baseSig = [preset.id, model.mode || '',
                model.demo ? 1 : 0, model.neutral ? 1 : 0,
                model.fuel == null ? '' : Math.round(model.fuel * 20),
                model.oil == null ? '' : Math.round(model.oil * 20),
                model.media ? (model.media.title || '') + '\n' + (model.media.artist || '') : '',
                useFx ? 'fx' + fxStage : ''
            ].join('|');
            var signature = [useFx && fxStage >= 2 ? '' : speedInt,
                useFx && fxStage >= 2 ? '' : rpmTenth, baseSig, volSig].join('|');
            lastTickAt = t;
            /* Check Control : ouvrir/fermer la fenetre native sans
             * attendre un redessin (pop-up BMW par-dessus, pas un
             * message dessine par nous). */
            if (shown && client.setCutouts) {
                var ccKey = model.checkControl && model.checkControl.open ? 'cc' : '';
                if (ccKey !== lastCutoutKey) {
                    lastCutoutKey = ccKey;
                    client.setCutouts(ccKey ? CUTOUT_RECTS.concat([CC_RECT]) : CUTOUT_RECTS);
                }
            }
            if (signature === lastSignature && shown && lastSent) return;
            /* Backpressure : ne pas produire de diff tant que la FIFO
             * n'est pas videe, sinon diffs perimes empiles. La signature
             * reste sale, prochain tick avec valeurs fraiches. */
            var cst0 = client.status ? client.status() : {};
            if (cst0.pendingBytes > 16 * 1024) return; // anti-latence: jamais de frames perimees empilees
            var qmodel = Object.assign({}, model, {
                speedKmh: speedInt, rpm: rpmBand === null ? null : rpmBand * 100,
                assistAdjust: assistAdjust
            });
            /* 0.4.4 cause latence prouvee hors voiture : redessin complet
             * 1292 ops (995 polygones, degrades fumes) = 60-150 ms sur VM
             * rapide a chaque changement de regime, donc bien plus sur
             * l'unite voiture ; les signaux etaient frais (27 ms) mais le
             * rendu bloquait le thread. Fond statique mis en cache (tout
             * sauf vitesse/regime), par frame : copie du fond + ops
             * dynamiques minimales (bandes, contour, digitaux). */
            var staticHit = false, dynSide = null, volOnly = false;
            if (preset.kind === 'id8') {
                if (!lastSent) fullResends++;
                if (baseSig !== staticSig || !staticBuf) {
                    var sList = draw.overlayOps(qmodel, preset, 'static-base', useFx ? fxStage : 0); staticRedraws++;
                    if (!sList) { hide("无可显示内容"); return; }
                    canvas.clear([0, 0, 0, 0]);
                    draw.replayKit(canvas, sList, -zone.x, -zone.y);
                    if (!staticBuf || staticBuf.length !== canvas.d.length) staticBuf = Buffer.alloc(canvas.d.length);
                    staticBuf.set(canvas.d); /* 0.5.3 buffer reutilise, RSS */
                    staticSig = baseSig;
                    draw.replayKit(canvas, draw.overlayOps(qmodel, preset, 'volatile', useFx ? fxStage : 0) || [], -zone.x, -zone.y);
                    volatileSig = volSig;
                } else {
                    staticHit = true;
                    var onlyRpm = lastSent && speedInt === lastSpeedInt && rpmBand !== lastRpmBand;
                    var onlySpeed = lastSent && rpmBand === lastRpmBand && speedInt !== lastSpeedInt;
                    dynSide = onlyRpm ? 'rpm' : onlySpeed ? 'speed' : null;
                    (dynSide === 'rpm' ? DYN_RECTS.slice(2) : dynSide === 'speed' ? DYN_RECTS.slice(0, 2) : DYN_RECTS)
                        .forEach(function(r){ copyRect(canvas.d, staticBuf, zone.w, r); });
                    /* 0.5.3 volatile seul : restaurer ses zones depuis
                     * le fond en cache, redessiner panneaux/feu/SET/
                     * gap/shift, differ seulement ces zones. Le fond
                     * complet n'est plus refait a chaque expiration
                     * 2,5-3,5 s, le regime fx n'est plus bloque. */
                    if (volSig !== volatileSig) {
                        volOnly = true;
                        VOL_RECTS.forEach(function(r){ copyRect(canvas.d, staticBuf, zone.w, r); });
                        draw.replayKit(canvas, draw.overlayOps(qmodel, preset, 'volatile', useFx ? fxStage : 0) || [], -zone.x, -zone.y);
                        volatileSig = volSig;
                    }
                }
                if (!useFx || fxStage < 2) {
                    var dList = draw.overlayOps(qmodel, preset, dynSide ? 'dynamic-' + dynSide : 'dynamic', useFx ? fxStage : 0);
                    if (!dList) { hide("无可显示内容"); return; }
                    draw.replayKit(canvas, dList, -zone.x, -zone.y);
                }
            } else {
                var list = draw.overlayOps(qmodel, preset);
                if (!list) { hide("无可显示内容"); return; }
                canvas.clear([0, 0, 0, 0]);
                draw.replayKit(canvas, list, -zone.x, -zone.y);
            }
            var buf = Buffer.from(canvas.d.buffer, canvas.d.byteOffset, canvas.d.byteLength);
            var sent = true, anyRect = false;
            for (var i = 0; i < TILES.length; i++) {
                if (volOnly && staticHit && lastSent && ((useFx && fxStage >= 2) || !dynSide)) {
                    var vt = TILES[i], vrects = [];
                    VOL_RECTS.forEach(function (vr) {
                        var x0 = Math.max(vr.x, vt.x), y0 = Math.max(vr.y, vt.y);
                        var x1 = Math.min(vr.x + vr.w, vt.x + vt.w), y1 = Math.min(vr.y + vr.h, vt.y + vt.h);
                        if (x1 <= x0 || y1 <= y0) return;
                        tileDiffRects(lastSent, buf, zone.w, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
                            .forEach(function (r) { vrects.push({ x: x0 - vt.x + r.x, y: y0 - vt.y + r.y, w: r.w, h: r.h }); });
                    });
                    if (!vrects.length) continue;
                    anyRect = true;
                    if (!client.pixels(vrects, packRects(buf, zone.w, vrects.map(function (r) {
                        return { x: vt.x + r.x, y: vt.y + r.y, w: r.w, h: r.h };
                    })), i + 2)) sent = false;
                    continue;
                }
                if (staticHit && lastSent && i >= 2 && !volOnly) continue;
                if (dynSide === 'rpm' && i === 0) continue;
                if (dynSide === 'speed' && i === 1) continue;
                var tile = TILES[i];
                var rects;
                if (staticHit && lastSent && i < 2) {
                    rects = [];
                    DYN_RECTS.slice(i*2, i*2+2).forEach(function(dr){
                        tileDiffRects(lastSent, buf, zone.w, dr).forEach(function(r){
                            rects.push({x: dr.x-tile.x+r.x, y: dr.y-tile.y+r.y, w:r.w, h:r.h});
                        });
                    });
                } else rects = tileDiffRects(lastSent, buf, zone.w, tile);
                if (!rects.length) continue;
                anyRect = true;
                if (!client.pixels(rects, packRects(buf, zone.w, rects.map(function (r) {
                    return { x: tile.x + r.x, y: tile.y + r.y, w: r.w, h: r.h };
                })), i + 2)) sent = false;
            }
            if (!sent) {
                /* transitoire : garder la derniere frame affichee,
                 * renvoi complet au prochain tick (pas de flicker) */
                lastSent = null; lastSignature = null; volatileSig = null; lastSpeedInt = null; lastRpmBand = null; return;
            }
            if (staticHit && lastSent) { var lb=lastSent;
                (dynSide === 'rpm' ? DYN_RECTS.slice(2) : dynSide === 'speed' ? DYN_RECTS.slice(0, 2) : DYN_RECTS)
                    .forEach(function(r){ copyRect(lb, buf, zone.w, r); });
                if (volOnly) VOL_RECTS.forEach(function(r){ copyRect(lb, buf, zone.w, r); });
            } else {
                if (!lastSent || lastSent.length !== buf.length) lastSent = Buffer.alloc(buf.length);
                lastSent.set(buf); /* 0.5.3 buffer reutilise, RSS 140 Mo en 0.5.2 */
            }
            lastSpeedInt = speedInt; lastRpmBand = rpmBand;
            lastSignature = signature;
            if (anyRect) { lastFrameAt = now(); framesSent++; }
            if (!shown) {
                if (preset.kind === 'id8' && client.setCutouts) {
                    lastCutoutKey = model.checkControl && model.checkControl.open ? 'cc' : '';
                    client.setCutouts(lastCutoutKey ? CUTOUT_RECTS.concat([CC_RECT]) : CUTOUT_RECTS);
                }
                client.setVisible(true); shown = true;
                var cst = client.status ? client.status() : {};
                if (preset.kind === 'id8' && client.hostMap && !cst.layersFailed) {
                    client.hostMap(id8.MAP_RECT, id8.MAP_LAYOUT);
                }
            }
            errors = 0;
            var spent = Date.now() - started;
            if (spent > tickMaxMs) tickMaxMs = spent;
            if (t - rssAt >= 1000) { /* 0.6.0 RSS 1/s, pas chaque tick 16 */
                rssAt = t;
                var rss = Math.round(process.memoryUsage().rss / 1048576);
                if (rss > rssMaxMB) rssMaxMB = rss;
            }
        } catch (e) {
            errors++;
            /* garder la derniere frame si erreur isolee ; cacher
             * seulement si les erreurs persistent (valeur perimee) */
            if (errors >= 25) hide("持续显示错误");
            if (errors <= 3) log.warn('overlay : ' + (e && e.stack || e));
            /* anti boucle de crash : apres 25 erreurs, pause courte 1 s (pas 10 s de flicker) */
            if (errors >= 25 && timer) {
                clearInterval(timer);
                timer = setTimeout(function () {
                    errors = 0;
                    if (!stopped) timer = setInterval(tick, TICK_MS);
                }, 1000);
            }
        }
    }
    timer = setInterval(tick, TICK_MS);
    watchdogTimer = setInterval(function () {
        if (!stopped && shown && lastTickAt && now() - lastTickAt > WATCHDOG_MS) {
            hide('watchdog tick bloque');
        }
    }, 1000);
    tick();

    return {
        stop: function () {
            stopped = true;
            if (timer) clearInterval(timer);
            if (watchdogTimer) clearInterval(watchdogTimer);
            try { if (client.clearCutouts) client.clearCutouts(); if (client.unhostMap) client.unhostMap(); client.setVisible(false); client.dropLayer(); client.close(); } catch (e) {}
            shown = false;
        },
        hideNow: function () { hide('demande'); },
        status: function () {
            var cs = client.status();
            return {
                shown: shown, canvasOk: !!canvas, layerState: layerState,
                ready: cs.ready, connects: cs.connects, lastError: cs.lastError,
                layersTotal: cs.layersTotal, layersFailed: cs.layersFailed,
                targets: cs.hello && cs.hello.targets || null,
                backend: cs.hello && cs.hello.backend || null,
                framesSent: framesSent,
                fxStage: fxStage, fxSent: fxSent, fxVariant: fxVariant,
                lastFxAgeMs: lastFxAt ? Math.max(0, now() - lastFxAt) : null,
                tickMaxMs: tickMaxMs, lagMaxMs: lagMaxMs, staticRedraws: staticRedraws,
                fullResends: fullResends, rssMaxMB: rssMaxMB,
                sampleMsRpm: ipRpm.ema === null ? null : Math.round(ipRpm.ema),
                sampleMsSpeed: ipSpeed.ema === null ? null : Math.round(ipSpeed.ema),
                pendingBytes: cs.pendingBytes || 0,
                pendingMessages: cs.pendingMessages || 0,
                blocked: !!cs.blocked,
                hosting: cs.hosting || null,
                hostEvent: cs.hostEvent || null,
                hostSent: !!cs.hostSent,
                hostLayers: !!cs.hostLayers, hostLayout: !!cs.hostLayout, cutout: !!cs.cutoutSupported,
                budget: cs.budget || null, tickMs: TICK_MS,
                dispSpeed: dispSpeed, dispRpm: dispRpm,
                lastFrameAgeMs: lastFrameAt && isFinite(now() - lastFrameAt) ? Math.max(0, now() - lastFrameAt) : null
            };
        },
        _tick: tick, _client: client
    };
}

module.exports = { startOverlay: startOverlay, diffRect: diffRect, TILES: TILES,
                   TILE_SCALE: TILE_SCALE, MASK_FS: MASK_FS, STRIP_MASK_FS: STRIP_MASK_FS,
                   tileDiffRects: tileDiffRects, DYN_RECTS: DYN_RECTS, VOL_RECTS: VOL_RECTS, CUTOUT_RECTS: CUTOUT_RECTS, CC_RECT: CC_RECT,
                   downsample2: downsample2,
                   extractRect: extractRect, packRects: packRects, makeInterp: makeInterp, interpStep: interpStep, hyst: hyst, TICK_MS: TICK_MS, WATCHDOG_MS: WATCHDOG_MS };

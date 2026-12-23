'use strict';
/**
 * core.js - noyau fonctionnel, sans aucune dependance voiture ni affichage.
 * Il transforme les valeurs brutes SOME/IP (telles que le kit les livre) en un
 * modele sur a dessiner, avec peremption par source. Regles de securite :
 *  - aucune donnee perimee n'est presentee comme reelle (timeout par source) ;
 *  - aucune couleur de feu n'est affirmee sans source sure (prevision BMW,
 *    code appris sur cette voiture, ou reglage force par Alex) ;
 *  - aucun rapport de boite automatique, jamais ;
 *  - le mode demo est un modele separe, etiquete, jamais melange au reel.
 *
 * Sources (noms verifies dans les projets ouverts, voir docs/SIGNAUX.md) :
 *  vitesse  Vehicle2.statusCarSpeed2            x0.015625 km/h, 65535 = invalide
 *  regime   CDS.statusEngineSpeed2              actualValueRPMEngineCrankshaft x0.25
 *  panneaux SignRecognitionFrontCamera / TrafficSignRecognitionFrontCamera
 *           (liste camera : type, valeur, location.x = distance m)
 *  fusion   TrafficSignRecognition / TrafficSignRecognition (broadcast)
 *           presentClassLimitSpeed x5, nextClassLimitSpeed x5,
 *           presentWithdrawalLimitSpeed, recognitionNoPassing
 *  feu BMW  TrafficSignDisplayControl.displayForesight (dispForesightEvent
 *           12 rouge, 13 rouge+orange, 14 orange, 15..18 vert)
 *  feu cam  TrafficLightRecognitionFrontCameraLegacy /
 *           RecognitionTrafficLightCamera (trafficLightColor = code brut,
 *           signification variable selon voiture : apprise ou forcee)
 *  voie     LaneBoundaries / LaneBoundaries (laneBoundaryFront[0]=gauche,
 *           [1]=droite, pointSegment1.y = ecart lateral m, angle en degres)
 *  devant   GapVehicleAhead GapVehicleDrivingAhead (m entiers) +
 *           DataFrontVehicle (frontVehicleGapX en 1/16 m)
 */

var TIMEOUTS = {
    speed: 3000, rpm: 3000, signs: 3500, fused: 6000, foresight: 6000,
    lightCam: 2500, lane: 1800, gap: 2500, tank: 180000, temps: 60000, assist: 10000, mode: 300000, media: 900000,
    laneAssist: 900000, checkControl: 900000
};
var MOVING_KMH = 3;          // au-dessus : plus aucun changement de design
var SIGN_TYPES = { 5: 'limit', 20: 'stop', 21: 'giveway' };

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
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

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

/* Temperatures moteur CDS statusEngineTemperature : champs et echelle
 * du kit communautaire MIT (temperatureEngineDrive = refroidissement,
 * temperatureEngineOilDrive = huile, brut - 48, 255 invalide). */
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
function leaves(v, out, key) {
    out = out || [];
    if (v && typeof v === 'object') {
        Object.keys(v).forEach(function (k) { leaves(v[k], out, k); });
    } else out.push({ key: key || '', v: v });
    return out;
}
/* Carburant KombiIF statusRangeTankStatus : noms de champs variables
 * selon voiture, donc selection par nom comme les apps installees
 * (autonomie km, niveau litres ; moities gauche/droite ignorees si le
 * niveau total est present). Aucune valeur devinee. */
function decodeTank(v) {
    var rangeKm = null, litres = null, halfLitres = null, pct = null;
    leaves(v).forEach(function (l) {
        var n = num(l.v), key = String(l.key).toLowerCase();
        if (n === null || n < 0 || n >= 65534) return;
        if (/range|reichweite/.test(key)) {
            if (!/elec|(^|[^a-z])ev|hv|bev|batt|edrive|total|gesamt|overall|sum/.test(key) &&
                    n <= 2000) rangeKm = n;
        } else if (/percent|prozent|pct/.test(key) && /fuel|tank|kraftstoff/.test(key)) {
            if (n <= 100) pct = n;
        } else if (/level|fill|inhalt|volume|liter/.test(key) &&
                /fuel|tank|kraftstoff/.test(key) && n <= 90) {
            if (/left|right|links|rechts/.test(key)) halfLitres = n;
            else litres = n;
        }
    });
    if (litres === null) litres = halfLitres;
    return rangeKm === null && litres === null && pct === null ? null
        : { rangeKm: rangeKm, litres: litres, pct: pct };
}

function signKind(type) {
    var n = num(type);
    if (n !== null && SIGN_TYPES[n]) return SIGN_TYPES[n];
    var s = String(type || '').toUpperCase();
    if (/STOP/.test(s)) return 'stop';
    if (/GIVE_WAY|YIELD|CEDEZ/.test(s)) return 'giveway';
    if (/END.*(OVERTAK|PASSING)|OVERTAK.*END/.test(s)) return 'no_overtaking_end';
    if (/NO_OVERTAK|NO_PASSING|OVERTAK.*PROHIB/.test(s)) return 'no_overtaking';
    if (/WITHDRAWAL|END.*LIMIT/.test(s)) return 'limit_end';
    if (/SPEED_LIMIT/.test(s)) return 'limit';
    if (/TRAFFIC_LIGHT/.test(s)) return 'light_ahead';
    return null;   // inconnu : diagnostic seulement, jamais dessine comme un panneau sur
}
/* Liste camera -> panneaux tries par distance. */
function decodeCameraSigns(v) {
    var h = holder(v, 'trafficSign');
    if (!h) return null;
    var head = h.trafficSignRecognition || {};
    var entries = Array.isArray(h.trafficSign) ? h.trafficSign : [];
    var count = num(head.numberSigns);
    count = Math.min(count === null ? entries.length : count, entries.length, 12);
    var unit = num(head.speedLimitUnit, { KM_H: 1, MPH: 2 });
    var out = [];
    for (var i = 0; i < count; i++) {
        var s = entries[i] || {};
        if (s.type === 255 || s.type === 'SIGNAL_UNFILLED' || s.type === 0 || s.type === undefined) continue;
        var kind = signKind(s.type);
        var loc = s.location || {};
        var x = num(loc.x), y = num(loc.y);
        var dist = (x !== null && x > 0.5 && x < 250 && (y === null || Math.abs(y) < 60)) ? x : null;
        var value = num(s.value);
        if (kind === 'limit' && (value === null || value <= 0 || value > 200)) kind = null;
        out.push({ kind: kind, type: String(s.type), value: value, distM: dist,
                   unit: unit === 2 ? 'mph' : 'km/h' });
    }
    out.sort(function (a, b) {
        return (a.distM === null ? 999 : a.distM) - (b.distM === null ? 999 : b.distM);
    });
    return out;
}
/* Fusion DASS : limitation presente/suivante, fin de limitation, depassement. */
function decodeFusedSigns(v) {
    var h = holder(v, 'presentClassLimitSpeed') || v;
    if (!h || typeof h !== 'object') return null;
    function cls(x) { var n = num(x); return (n !== null && n >= 1 && n <= 40) ? n * 5 : null; }
    function flag(x) {
        var n = num(x);
        if (n !== null) return n === 1;
        return /^(TRUE|YES|ACTIVE|PRESENT)$/i.test(String(x || ''));
    }
    return {
        limit: cls(h.presentClassLimitSpeed),
        nextLimit: cls(h.nextClassLimitSpeed),
        limitEnd: flag(h.presentWithdrawalLimitSpeed),
        nextLimitEnd: flag(h.nextWithdrawalLimitSpeed),
        noPassing: flag(h.recognitionNoPassing),
        unit: num(h.unitOfMeasurementSpeedLimit) === 2 ? 'mph' : 'km/h',
        raw: {
            presentClassLimitSpeed: num(h.presentClassLimitSpeed),
            nextClassLimitSpeed: num(h.nextClassLimitSpeed),
            presentWithdrawalLimitSpeed: h.presentWithdrawalLimitSpeed,
            recognitionNoPassing: h.recognitionNoPassing,
            displaySpeedNPIDistance: num(h.displaySpeedNPIDistance)
        }
    };
}
var FORESIGHT = { AMPEL_ROT: 12, AMPEL_ROT_GELB: 13, AMPEL_GELB: 14, AMPEL_GRUEN: 15,
                  AMPEL_GRUEN_PULSIEREND: 16, AMPEL_GRUEN_SCHILD_RECHTS_OBEN: 17,
                  AMPEL_GRUEN_SCHILD_RECHTS_UNTEN: 18 };
function decodeForesight(v) {
    var h = holder(v, 'dispForesightEvent') || v;
    var n = h && typeof h === 'object' ? num(h.dispForesightEvent, FORESIGHT) : num(h, FORESIGHT);
    if (n === 12) return 'red';
    if (n === 13) return 'redyellow';
    if (n === 14) return 'yellow';
    if (n !== null && n >= 15 && n <= 18) return 'green';
    return null;
}
function decodeCameraLight(v) {
    var h = holder(v, 'trafficLightColor');
    if (!h) return null;
    var id = num(h.trafficLightID), code = num(h.trafficLightColor);
    var x = num(h.trafficLightPositionX), y = num(h.trafficLightPositionY);
    return {
        present: id !== null && id !== 63 && code !== null && code !== 15,
        id: id, code: code, arrow: num(h.trafficLightArrow),
        quality: num(h.qualityRecognitionTrafficLight),
        distM: (x !== null && x > 0.5 && x <= 200 && (y === null || Math.abs(y) <= 30)) ? x : null,
        asideM: y
    };
}
/* Codes camera forces : 'b' = 0 rouge / 2 vert (verifie sur une G12),
 * 'a' = 0 aucun / 3 vert. Tout autre code allume = orange probable, marque
 * comme incertain par l'appelant. 'auto' n'affirme rien sans apprentissage. */
function cameraLightColour(code, mode, learned) {
    if (code === null || code === 15) return null;
    if (mode === 'b') return code === 0 ? 'red' : code === 2 ? 'green' : 'yellow?';
    if (mode === 'a') return code === 0 ? null : code === 3 ? 'green' : 'red?';
    if (learned && learned.green !== null && learned.green !== undefined) {
        if (code === learned.green) return 'green';
        if ((learned.red || []).indexOf(code) >= 0) return 'red';
        if ((learned.yellow || []).indexOf(code) >= 0) return 'yellow';
        if (code === 0 && (learned.red || []).indexOf(0) < 0) return null;
    }
    return 'unknown';
}
function invalidFlag(flags, bit) {
    return isNum(flags) && ((flags >> bit) & 1) === 1;
}
function decodeLane(v) {
    var h = holder(v, 'laneBoundaryFront');
    if (!h || !Array.isArray(h.laneBoundaryFront)) return null;
    var props = Array.isArray(h.laneBoundaryPropertiesFront) ? h.laneBoundaryPropertiesFront : [];
    function line(i) {
        var b = h.laneBoundaryFront[i];
        if (!b || typeof b !== 'object') return null;
        if (b.statusMeasurement === 255 || b.statusMeasurement === 'SIGNAL_UNFILLED') return null;
        var q = b.modelQualifier;
        if (q === 2 || q === 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE' || q === 255) return null;
        var start = b.pointSegment1 || {}, base = b.baseSegment1 || {};
        if (invalidFlag(start.commonPoint2DInvalidFlags, 1)) return null;
        var y = num(start.y);
        if (y === null || Math.abs(y) > 12) return null;
        var prob = invalidFlag(b.laneBoundaryInvalidFlags, 0) ? null : num(b.existenceProbability);
        if (prob !== null && prob < 0.35) return null;
        var deg = invalidFlag(base.commonClothoidBaseInvalidFlags, 0) ? null : num(base.angle);
        if (deg !== null && Math.abs(deg) > 15) return null;
        var info = (props[i] && props[i].typeInfo) || {};
        var type = String(info.type || '');
        return {
            y: y, deg: deg || 0, prob: prob,
            dashed: /DASHED|DOTTED/.test(type) || num(info.type) === 1 || num(info.type) === 3,
            predicted: /PREDICTED/.test(String(b.statusMeasurement || ''))
        };
    }
    var left = line(0), right = line(1);
    if (!left && !right) return null;
    var road = h.laneRecognitionFront || {};
    var width = invalidFlag(road.laneRecognitionInvalidFlags, 0) ? null : num(road.widthEgoLane);
    return { left: left, right: right,
             width: (width !== null && width > 1.8 && width < 7) ? width : null };
}
/* Voiture devant : deux messages, le fin (1/16 m) prefere quand il est frais. */
function createGap() {
    var gapM = null, gapT = 0, fineT = 0, obj = null, rel = null, refM = null, refT = 0;
    function clear() { gapM = null; gapT = 0; fineT = 0; obj = null; rel = null; refM = null; }
    function set(m, fine, id, now) {
        if (!isNum(m) || m < 0.4 || m > 260) return;
        if (isNum(id) && obj !== null && id !== obj) { rel = null; refM = null; }
        if (isNum(id)) obj = id;
        if (refM === null || now - refT > 2200) { refM = m; refT = now; }
        else if (now - refT >= 240) {
            var kmh = (m - refM) / ((now - refT) / 1000) * 3.6;
            if (Math.abs(kmh) <= 140) rel = rel === null ? kmh : rel * 0.6 + kmh * 0.4;
            refM = m; refT = now;
        }
        gapM = m; gapT = now;
        if (fine) fineT = now;
    }
    return {
        coarse: function (v, now) {
            if (!v || typeof v !== 'object') return;
            var st = v.statusMeasurementVehicleDrivingAhead;
            var measured = (isNum(st) && st >= 1 && st <= 4) ||
                (typeof st === 'string' && /GEMESSEN|PRAEDIZIERT/.test(st) && !/KEIN/.test(st));
            if (!measured) { if (now - fineT > 600) clear(); return; }
            var g = num(v.gapVehicleDrivingAhead);
            if (now - fineT >= 900 && g !== null && g > 0 && g < 250) set(g, false, null, now);
        },
        fine: function (v, now) {
            if (!v || typeof v !== 'object') return;
            var q = v.qualifierEventDataFunctionFrontVehicle;
            var id = num(v.frontVehicleObjectID), gx = num(v.frontVehicleGapX);
            var invalid = q === 2 || q === 15 ||
                (typeof q === 'string' && /NOT_AVAILABLE|UNBEFUELLT|INVALID/.test(q));
            if (invalid || (id !== null && id >= 250) || (gx !== null && (gx <= 0 || gx >= 4090))) {
                clear(); return;
            }
            if (gx !== null) set(gx / 16, true, id, now);
        },
        now: function (now, speedKmh) {
            if (gapM === null || now - gapT > TIMEOUTS.gap) return null;
            var sec = (isNum(speedKmh) && speedKmh >= 12)
                ? clamp(gapM / (speedKmh / 3.6), 0.1, 9.9) : null;
            return { gapM: gapM, sec: sec, relKmh: rel, ageMs: now - gapT };
        },
        raw: function () { return { gapM: gapM, obj: obj }; }
    };
}

/* Apprentissage des codes feu camera sur CETTE voiture : arrete >= 4 s devant
 * un feu puis reparti, le code au depart est le vert, celui a l'arret le rouge.
 * Deux votes d'avance exiges avant d'affirmer une couleur. */
function createLightLearner(saved) {
    var learned = (saved && typeof saved === 'object')
        ? { green: isNum(saved.green) ? saved.green : null,
            red: Array.isArray(saved.red) ? saved.red.slice() : [],
            yellow: Array.isArray(saved.yellow) ? saved.yellow.slice() : [] }
        : { green: null, red: [], yellow: [] };
    var votes = { green: {}, red: {}, yellow: {} };
    var runs = [], stoodSince = null, dirty = false;
    function winner(kind) {
        var v = votes[kind], codes = Object.keys(v).sort(function (a, b) { return v[b] - v[a]; });
        return codes.length && v[codes[0]] - (v[codes[1]] || 0) >= 2 ? Number(codes[0]) : null;
    }
    return {
        note: function (code, speedKmh, now) {
            if (speedKmh !== null && speedKmh <= 1) {
                if (stoodSince === null) stoodSince = now;
            } else if (speedKmh !== null && speedKmh > 3 && stoodSince !== null) {
                var stoodMs = now - stoodSince;
                stoodSince = null;
                if (stoodMs >= 4000 && code !== null && code !== 15) {
                    var i = runs.length - 1;
                    while (i >= 0 && runs[i].code === code) i--;
                    var between = (i >= 0 && runs[i].to - runs[i].from <= 3500) ? runs[i--] : null;
                    var red = i >= 0 ? runs[i] : null;
                    if (red && red.to - red.from >= 4000 && red.code !== code) {
                        votes.green[code] = (votes.green[code] || 0) + 1;
                        votes.red[red.code] = (votes.red[red.code] || 0) + 1;
                        if (between && between.code !== code && between.code !== red.code) {
                            votes.yellow[between.code] = (votes.yellow[between.code] || 0) + 1;
                        }
                        var g = winner('green'), r = winner('red'), y = winner('yellow');
                        if (g !== null && g !== learned.green) { learned.green = g; dirty = true; }
                        if (r !== null && r !== learned.green && learned.red.indexOf(r) < 0) {
                            learned.red.push(r); dirty = true;
                        }
                        if (y !== null && y !== learned.green && learned.yellow.indexOf(y) < 0) {
                            learned.yellow.push(y); dirty = true;
                        }
                    }
                }
            }
            if (code === null || code === 15) return;
            var last = runs[runs.length - 1];
            if (last && last.code === code) last.to = now;   // meme code consecutif : meme phase
            else runs.push({ code: code, from: now, to: now });
            while (runs.length > 8) runs.shift();
        },
        learned: function () { return learned; },
        takeDirty: function () { var d = dirty; dirty = false; return d; }
    };
}

/* Regulateur / limiteur SET : signaux d'affichage BMW verifies dans
 * Cluster functions (manifeste exact) : TrafficSignDisplayControl.
 * displayDriverAssistanceLongitudinal, repli FASuS. Aucune consigne
 * inventee : vitesse seulement si le signal la donne. */
function decodeAssist(v, source) {
    if (!v || typeof v !== 'object') return null;
    var out = { cruise: null, limiter: null, active: false, setSpeed: null, source: source || 'long' };
    if (source === 'fasus') {
        var h = holder(v, 'activeFunctionDriverAssistenceSystemLDM') || v;
        if (h.activeFunctionDriverAssistenceSystemLDM === 'XCC_AKTIV') { out.cruise = 'CC'; out.active = true; }
        if (h.activeFunctionDriverAssistenceSystemLDM === 'SLD_AKTIV') { out.limiter = 'active'; out.active = true; }
        if (h.displayRequestSpeed && isNum(num(h.valueRequestSpeed))) out.setSpeed = num(h.valueRequestSpeed);
        if (out.setSpeed !== null && (out.setSpeed <= 0 || out.setSpeed > 300)) out.setSpeed = null;
        return out;
    }
    var l = holder(v, 'dispXCC') || holder(v, 'dispSLD') || v;
    if (l.invalidFlag) { out.invalid = true; return out; }
    var x = l.dispXCC || {}, sld = l.dispSLD || {}, rq = l.dispRequestedSpeed || {};
    if (x.dispXCCStatus === 'DISP_ACC' || x.dispXCCStatus === 'DISP_XCC') {
        out.cruise = x.dispXCCStatus === 'DISP_ACC' ? 'ACC' : 'CC';
        out.active = !!x.functionActive;
    }
    if (sld.dispSLDStatus === 'SLD_ACTIVE') { out.limiter = 'active'; out.active = true; }
    else if (sld.dispSLDStatus === 'SLD_STANDBY') out.limiter = 'standby';
    if (rq.dispRequestedSpeedStatus && rq.dispRequestedSpeedStatus !== 'NO_DISP_OF_REQUESTED_SPEED' &&
            isNum(num(l.valueRequestedSpeed))) out.setSpeed = num(l.valueRequestedSpeed);
    if (out.setSpeed !== null && (out.setSpeed <= 0 || out.setSpeed > 300)) out.setSpeed = null;
    return out;
}

/* Lane assist : etat d'affichage BMW du symbole volant
 * (DisplayDriverAssistanceLateralCoordinated.displaySteeringWheel,
 * manifeste Cluster functions exact). Vert = guidage lateral actif,
 * gris = affiche mais indisponible/standby, warning = alerte BMW.
 * Aucun etat deduit ici : les lignes camera sont un repli separe,
 * etiquete source 'camera' dans le modele, jamais 'actif'. */
function decodeLaneAssist(v) {
    var h = holder(v, 'steeringWheelDisplay') || holder(v, 'steeringWheelColor') || v;
    if (!h || typeof h !== 'object') return null;
    var disp = String(h.steeringWheelDisplay || '');
    if (disp && disp !== 'DISPLAY') return { state: null, blink: false, handsOn: false, source: 'lateral' };
    var col = String(h.steeringWheelColor || '');
    var state = col === 'DISPLAY_ACTIVE_GUIDING' ? 'active'
        : col === 'DISPLAY_WARNING' ? 'warning'
        : disp === 'DISPLAY' ? 'standby' : null;
    if (!state) return null;
    return { state: state, blink: h.steeringWheelAnimation === 'BLINKING',
             handsOn: h.handsOnSymbol === 'DISPLAY', source: 'lateral' };
}
/* Check Control : liste KombiIF du compteur natif
 * (statusMenuCCMessage, numberCheckControlMessage1-3 ; 0 aucun,
 * 65534 vide, 65535 indisponible). On ne dessine pas le message :
 * on rouvre une fenetre (cutout) pour le pop-up BMW natif. */
function decodeCheckControl(v) {
    var h = holder(v, 'numberCheckControlMessage1') || v;
    if (!h || typeof h !== 'object') return null;
    var ids = [];
    [1, 2, 3].forEach(function (i) {
        var n = num(h['numberCheckControlMessage' + i]);
        if (n !== null && n > 0 && n < 65534) ids.push(n);
    });
    return ids;
}
/* Bouton BC du commodo gauche : bit 0x40 de
 * body.Light/IndicatorSteeringColumn (operationColumnStalks),
 * actif tant que tenu (Cluster functions / Button-Tester).
 * Diagnostic seulement pour l'instant : aucune page BC maison
 * tant qu'Alex n'a pas valide la detection garé. */
function decodeStalk(v) {
    var h = holder(v, 'operationColumnStalks') || v;
    var n = h && typeof h === 'object' ? num(h.operationColumnStalks) : num(h);
    if (n === null || n < 0 || n > 255) return null;
    return { byte: n, bc: (n & 0x40) !== 0 };
}

/* Media texte reel (0.4.0, fusion sources 0.4.1) : HmiMediaState/HMI_CID playerMetadata
 * (toutes sources) et MediaPlayer/CarPlayMedia currentItemMetadata
 * (CarPlay), manifestes communautaires exacts, interfaces optionnelles.
 * Titre + chanteur seulement, aucune pochette demandee. */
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
            var role = mediaRole(d[line[1]]) || line[2];
            var txt = mediaText(d[line[0]]);
            if (txt && (role === 'title' || role === 'artist') && !out[role]) out[role] = txt;
        });
    }
    if (mediaJunk(out.title)) out.title = '';
    if (mediaJunk(out.artist)) out.artist = '';
    return out.title || out.artist ? out : null;
}

/* ---------------- etat complet ---------------- */

function createState(opts) {
    opts = opts || {};
    var now0 = opts.now || Date.now;
    var gap = createGap();
    var learner = createLightLearner(opts.learnedLight);
    var s = {
        speed: null, speedAt: 0, rpm: null, rpmAt: 0, mode: null, modeAt: 0,
        signs: null, signsAt: 0, fused: null, fusedAt: 0,
        foresight: null, foresightAt: 0, lightCam: null, lightCamAt: 0,
        lane: null, laneAt: 0, tank: null, tankAt: 0, temps: null, tempsAt: 0,
        assist: null, assistAt: 0, assistLong: null, assistLongAt: 0,
        assistFasus: null, assistFasusAt: 0, media: null, mediaAt: 0,
        laneAssist: null, laneAssistAt: 0, ccIds: [], ccOpen: false,
        ccOpenFor: [], ccCloseAt: null, ccAt: 0,
        stalkByte: null, bcHeld: false, bcCount: 0, bcAt: 0,
        raw: {}, counts: {}, sub: {}
    };
    function note(key, value) {
        s.counts[key] = (s.counts[key] || 0) + 1;
        /* 0.5.2 : ne jamais JSON.stringify les metadonnees media
         * completes (pochette possible) a chaque poll, ca bloquait
         * le thread ~toutes les 2 s. Brut media non journalise. */
        if (key === 'mediaHmi' || key === 'mediaCarplay') {
            s.raw[key] = 'media recu (brut non journalise)';
            return;
        }
        try {
            var t = JSON.stringify(value);
            s.raw[key] = t && t.length > 420 ? t.slice(0, 420) + '...' : t;
        } catch (e) { s.raw[key] = String(value); }
    }
    return {
        learner: learner,
        setSub: function (key, status) { s.sub[key] = status; },
        feed: function (key, value, now) {
            now = now || now0();
            note(key, value);
            try {
                if (key === 'speed') { var v1 = decodeSpeed(value); if (v1 !== null) { s.speed = v1; s.speedAt = now; } }
                else if (key === 'rpm') { var v2 = decodeRpm(value); if (v2 !== null) { s.rpm = v2; s.rpmAt = now; } }
                else if (key === 'signs') { var v3 = decodeCameraSigns(value); if (v3) { s.signs = v3; s.signsAt = now; } }
                else if (key === 'fused') { var v4 = decodeFusedSigns(value); if (v4) { s.fused = v4; s.fusedAt = now; } }
                else if (key === 'foresight') { s.foresight = decodeForesight(value); s.foresightAt = now; }
                else if (key === 'lightCam') {
                    var v5 = decodeCameraLight(value);
                    if (v5) {
                        s.lightCam = v5; s.lightCamAt = now;
                        learner.note(v5.present ? v5.code : null,
                            (now - s.speedAt <= TIMEOUTS.speed) ? s.speed : null, now);
                    }
                }
                else if (key === 'mode') { var vm = decodeMode(value); if (vm) { s.mode = vm; s.modeAt = now; } }
                else if (key === 'lane') { var v6 = decodeLane(value); if (v6) { s.lane = v6; s.laneAt = now; } }
                else if (key === 'tank') { var v7 = decodeTank(value); if (v7) { s.tank = v7; s.tankAt = now; } }
                else if (key === 'temps') { var v8 = decodeTemps(value); if (v8) { s.temps = v8; s.tempsAt = now; } }
                else if (key === 'assist' || key === 'assistFasus') {
                    /* 0.5.8 priorite comme Cluster functions : long valide
                     * d'abord (meme vide = tout off), FASuS seulement si
                     * long absent/invalide/perime. Avant, un long vide ou
                     * invalide ecrasait un FASuS actif. */
                    var v9 = decodeAssist(value, key === 'assistFasus' ? 'fasus' : 'long');
                    if (v9) {
                        if (key === 'assist') { s.assistLong = v9; s.assistLongAt = now; }
                        else { s.assistFasus = v9; s.assistFasusAt = now; }
                    }
                }
                else if (key === 'mediaHmi' || key === 'mediaCarplay') {
                    var vm2 = decodeMedia(value, key === 'mediaCarplay' ? 'carplay' : 'hmi');
                    if (vm2) {
                        /* 0.4.1 photo voiture : seulement "Eva" affiche,
                         * une source partielle ecrasait l'autre. Fusion :
                         * titre different = nouveau morceau (pas d'ancien
                         * chanteur), sinon titre/chanteur se completent. */
                        var prev = s.media;
                        if (prev && vm2.title && prev.title && vm2.title !== prev.title) {
                            s.media = vm2;
                        } else if (prev) {
                            s.media = { title: vm2.title || prev.title || '',
                                        artist: vm2.artist || prev.artist || '',
                                        source: vm2.source };
                        } else s.media = vm2;
                        s.mediaAt = now;
                    }
                    /* HMI vide transitoire : ne pas effacer un titre
                     * CarPlay frais, le timeout media s'en charge. */
                }
                else if (key === 'laneAssist') {
                    var vla = decodeLaneAssist(value);
                    if (vla) { s.laneAssist = vla.state ? vla : null; s.laneAssistAt = now; }
                }
                else if (key === 'checkControl') {
                    var ids = decodeCheckControl(value);
                    if (ids) {
                        var freshIds = ids.filter(function (n) { return s.ccIds.indexOf(n) < 0; });
                        s.ccIds = ids; s.ccAt = now;
                        if (freshIds.length) {
                            s.ccOpenFor = freshIds; s.ccOpen = true;
                            /* 275 reste liste apres son pop-up (communaute) :
                             * fenetre fermee apres 12 s si toujours liste. */
                            s.ccCloseAt = freshIds.every(function (n) { return n === 275; })
                                ? now + 12000 : null;
                        } else if (s.ccOpen && !s.ccOpenFor.some(function (n) {
                                return ids.indexOf(n) >= 0; })) {
                            s.ccOpen = false; s.ccCloseAt = null; s.ccOpenFor = [];
                        }
                    }
                }
                else if (key === 'stalk') {
                    var vst = decodeStalk(value);
                    if (vst) {
                        if (vst.bc && !s.bcHeld) { s.bcCount++; s.bcAt = now; }
                        s.bcHeld = vst.bc; s.stalkByte = vst.byte;
                    }
                }
                else if (key === 'gapCoarse') gap.coarse(holder(value, 'gapVehicleDrivingAhead') || value, now);
                else if (key === 'gapFine') gap.fine(holder(value, 'frontVehicleGapX') || value, now);
            } catch (e) { /* une valeur inattendue ne doit jamais tuer l'app */ }
        },
        /* Modele a dessiner. settings: { lightCodes, showSigns, showLight,
         * showLane, showGap, showShift, shiftRpm } */
        model: function (now, settings) {
            settings = settings || {};
            var fresh = function (at, key) { return at > 0 && now - at <= TIMEOUTS[key]; };
            var speed = fresh(s.speedAt, 'speed') ? s.speed : null;
            var rpm = fresh(s.rpmAt, 'rpm') ? s.rpm : null;
            var signs = [];
            if (settings.showSigns !== false && fresh(s.signsAt, 'signs') && s.signs) {
                signs = s.signs.filter(function (x) { return x.kind; }).slice(0, 3);
            }
            var fused = fresh(s.fusedAt, 'fused') ? s.fused : null;
            /* La fusion complete la camera : prochaine limitation, fin de
             * limitation, interdiction de depasser - sans doubler un panneau
             * camera deja affiche. */
            if (settings.showSigns !== false && fused) {
                var has = function (kind, value) {
                    return signs.some(function (x) {
                        return x.kind === kind && (value === undefined || x.value === value);
                    });
                };
                if (fused.noPassing && !has('no_overtaking')) {
                    signs.push({ kind: 'no_overtaking', value: null, distM: null, fused: true });
                }
                if (fused.limitEnd && !has('limit_end')) {
                    signs.push({ kind: 'limit_end', value: fused.limit, distM: null, fused: true });
                } else if (fused.limit !== null && !has('limit', fused.limit) && !signs.length) {
                    signs.push({ kind: 'limit', value: fused.limit, distM: null, fused: true });
                }
                if (fused.nextLimit !== null && fused.nextLimit !== fused.limit &&
                        !has('limit', fused.nextLimit)) {
                    signs.push({ kind: 'next_limit', value: fused.nextLimit, distM: null, fused: true });
                }
                signs = signs.slice(0, 4);
            }
            var light = null;
            if (settings.showLight !== false) {
                if (fresh(s.foresightAt, 'foresight') && s.foresight) {
                    light = { colour: s.foresight, source: 'bmw', distM: null };
                } else if (fresh(s.lightCamAt, 'lightCam') && s.lightCam && s.lightCam.present) {
                    var colour = cameraLightColour(s.lightCam.code,
                        settings.lightCodes || 'auto', learner.learned());
                    /* 0.6.0 feu seulement reel (Alex) : couleur connue
                     * seulement, jamais unknown/? dessine. */
                    if (colour === 'red' || colour === 'yellow' || colour === 'green' ||
                            colour === 'redyellow') {
                        light = { colour: colour, source: 'camera', code: s.lightCam.code,
                                  distM: s.lightCam.distM };
                    }
                }
                /* 0.6.0 aucun feu de panneau/inconnu : seulement foresight BMW ou camera apprise, disparition immediate des que la source dit plus de feu. */
            }
            var shiftAt = isNum(settings.shiftRpm) ? settings.shiftRpm : 5800;
            var tank = fresh(s.tankAt, 'tank') ? s.tank : null;
            var temps = fresh(s.tempsAt, 'temps') ? s.temps : null;
            var tankLitres = settings.tankLitres === 50 ? 50 : 42;
            var fuel = tank ? (tank.pct !== null && tank.pct !== undefined
                ? clamp(tank.pct / 100, 0, 1)
                : tank.litres !== null && tank.litres !== undefined
                    ? clamp(tank.litres / tankLitres, 0, 1) : null) : null;
            var oilC = temps ? temps.oilC : null;
            var assist = (fresh(s.assistLongAt, 'assist') && s.assistLong && !s.assistLong.invalid)
                ? s.assistLong
                : (fresh(s.assistFasusAt, 'assist') && s.assistFasus) ? s.assistFasus
                : (fresh(s.assistLongAt, 'assist') && s.assistLong && !s.assistLong.invalid)
                    ? s.assistLong : null;
            var coolantC = temps ? temps.coolantC : null;
            var laneNow = (settings.showLane !== false && fresh(s.laneAt, 'lane')) ? s.lane : null;
            /* Lane assist : signal volant BMW d'abord ; repli lignes
             * camera detectees (etat 'lines', pas 'actif' invente). */
            var laneAssist = null;
            if (settings.showLane !== false) {
                if (fresh(s.laneAssistAt, 'laneAssist') && s.laneAssist) laneAssist = s.laneAssist;
                else if (laneNow && (laneNow.left || laneNow.right)) {
                    laneAssist = { state: 'lines', blink: false, handsOn: false,
                                   left: !!laneNow.left, right: !!laneNow.right, source: 'camera' };
                }
            }
            var ccOpen = s.ccOpen && fresh(s.ccAt, 'checkControl') &&
                !(s.ccCloseAt !== null && now >= s.ccCloseAt);
            return {
                demo: false, now: now, speedKmh: speed, rpm: rpm,
                speedAt: s.speedAt, rpmAt: s.rpmAt, /* 0.6.0 interpolation echantillons reels */
                mode: fresh(s.modeAt, 'mode') && s.mode ? s.mode
                    : (settings.driveMode === 'SPORT' || settings.driveMode === 'ECO PRO')
                        ? settings.driveMode : 'COMFORT',
                fuel: fuel, fuelLitres: tank ? tank.litres : null,
                oil: oilC === null ? null : clamp((oilC - 50) / 100, 0, 1),
                oilC: oilC, coolantC: coolantC,
                rangeKm: tank ? tank.rangeKm : null, tempC: coolantC,
                neutral: false, street: null,
                assist: assist,
                media: fresh(s.mediaAt, 'media') ? s.media : null,
                moving: speed !== null && speed > MOVING_KMH,
                signs: signs, light: light,
                lane: laneNow, laneAssist: laneAssist,
                checkControl: { open: !!ccOpen, ids: s.ccIds.slice() },
                bc: { held: s.bcHeld, count: s.bcCount },
                gap: settings.showGap === false ? null : gap.now(now, speed),
                shift: (settings.showShift === false || rpm === null) ? null : {
                    rpm: rpm, at: shiftAt,
                    level: clamp((rpm - 2500) / Math.max(500, shiftAt - 2500), 0, 1.15),
                    flash: rpm >= shiftAt
                },
                ages: {
                    speed: s.speedAt ? now - s.speedAt : null,
                    rpm: s.rpmAt ? now - s.rpmAt : null,
                    signs: s.signsAt ? now - s.signsAt : null,
                    fused: s.fusedAt ? now - s.fusedAt : null,
                    foresight: s.foresightAt ? now - s.foresightAt : null,
                    lightCam: s.lightCamAt ? now - s.lightCamAt : null,
                    lane: s.laneAt ? now - s.laneAt : null,
                    tank: s.tankAt ? now - s.tankAt : null,
                    temps: s.tempsAt ? now - s.tempsAt : null,
                    assist: Math.max(s.assistLongAt, s.assistFasusAt) ? now - Math.max(s.assistLongAt, s.assistFasusAt) : null,
                    mode: s.modeAt ? now - s.modeAt : null,
                    media: s.mediaAt ? now - s.mediaAt : null,
                    laneAssist: s.laneAssistAt ? now - s.laneAssistAt : null,
                    checkControl: s.ccAt ? now - s.ccAt : null
                }
            };
        },
        diag: function (now) {
            return {
                sub: s.sub, counts: s.counts, raw: s.raw,
                speed: s.speed, rpm: s.rpm, signs: s.signs, fused: s.fused,
                foresight: s.foresight, lightCam: s.lightCam, lane: s.lane,
                tank: s.tank, temps: s.temps, assist: s.assistLong || s.assistFasus, mode: s.mode, media: s.media,
                laneAssist: s.laneAssist, ccIds: s.ccIds, ccOpen: s.ccOpen,
                bc: { held: s.bcHeld, count: s.bcCount, byte: s.stalkByte },
                gapRaw: gap.raw(), learned: learner.learned(),
                ages: {
                    speed: s.speedAt ? now - s.speedAt : null,
                    rpm: s.rpmAt ? now - s.rpmAt : null,
                    signs: s.signsAt ? now - s.signsAt : null,
                    fused: s.fusedAt ? now - s.fusedAt : null,
                    foresight: s.foresightAt ? now - s.foresightAt : null,
                    lightCam: s.lightCamAt ? now - s.lightCamAt : null,
                    lane: s.laneAt ? now - s.laneAt : null,
                    tank: s.tankAt ? now - s.tankAt : null,
                    temps: s.tempsAt ? now - s.tempsAt : null,
                    assist: Math.max(s.assistLongAt, s.assistFasusAt) ? now - Math.max(s.assistLongAt, s.assistFasusAt) : null,
                    mode: s.modeAt ? now - s.modeAt : null,
                    media: s.mediaAt ? now - s.mediaAt : null,
                    laneAssist: s.laneAssistAt ? now - s.laneAssistAt : null,
                    checkControl: s.ccAt ? now - s.ccAt : null
                }
            };
        }
    };
}

/* Mode conduite reel FES statusFESVehicleDynamicSwitchHMI, declare
 * rs (type exact des manifestes communautaires ; en broadcast il
 * avait fait refuser la 0.2.5). Codes 1-3 Sport, 4-6 Comfort,
 * 7-9 Eco Pro, 10 Adaptive, noms aussi acceptes. */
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
/* Modele demo : deterministe, etiquete DEMO, uniquement a l'arret (main.js
 * coupe la demo des que la voiture bouge). */
function demoModel(now) {
    var t = (now % 24000) / 24000;
    var rpm = 900 + 5200 * Math.abs(Math.sin(t * Math.PI * 2));
    return {
        demo: true, now: now, speedKmh: 87, rpm: 4000, moving: false,
        mode: 'COMFORT', fuel: 0.62, fuelLitres: 26, oil: 0.55, oilC: 105,
        coolantC: 92, rangeKm: 625, tempC: 92,
        neutral: true, street: null,
        assist: { cruise: 'CC', limiter: null, active: true, setSpeed: 50, source: 'demo' },
        media: { title: "演示歌曲", artist: "演示歌手", source: 'demo' },
        signs: [
            { kind: 'limit', value: 50, distM: 80 },
            { kind: 'stop', value: null, distM: 120 },
            { kind: 'next_limit', value: 30, distM: null }
        ],
        light: { colour: t < 0.45 ? 'red' : t < 0.55 ? 'redyellow' : 'green', source: 'demo', distM: 65 },
        lane: { left: { y: 1.8, deg: 0.4, prob: 0.95, dashed: true },
                right: { y: -1.7, deg: 0.4, prob: 0.95, dashed: false }, width: 3.5 },
        gap: { gapM: 24, sec: 1.7, relKmh: -4 },
        laneAssist: { state: 'active', blink: false, handsOn: false, source: 'demo' },
        checkControl: { open: false, ids: [] }, bc: { held: false, count: 0 },
        shift: { rpm: rpm, at: 5800, level: clamp((rpm - 2500) / 3300, 0, 1.15), flash: rpm >= 5800 },
        ages: {}
    };
}

/* Changement de design : bloque en roulant, sauf retour BMW/off d'urgence.
 * Vitesse inconnue (pas encore recue) = bloque aussi, par prudence, sauf off. */
function canApply(presetId, speedKmh, offId) {
    if (presetId === offId) return { ok: true, why: "可随时关闭" };
    if (speedKmh === null || speedKmh === undefined) {
        return { ok: false, why: "车速未知，无法切换" };
    }
    if (speedKmh > MOVING_KMH) {
        return { ok: false, why: "行驶中（" + Math.round(speedKmh) + " 公里/小时），请停车后再切换" };
    }
    return { ok: true, why: "已停车" };
}

module.exports = {
    TIMEOUTS: TIMEOUTS, MOVING_KMH: MOVING_KMH,
    num: num, holder: holder, clamp: clamp,
    decodeSpeed: decodeSpeed, decodeRpm: decodeRpm, decodeTank: decodeTank,
    decodeTemps: decodeTemps, decodeAssist: decodeAssist, signKind: signKind,
    decodeCameraSigns: decodeCameraSigns, decodeFusedSigns: decodeFusedSigns,
    decodeForesight: decodeForesight, decodeCameraLight: decodeCameraLight,
    cameraLightColour: cameraLightColour, decodeLane: decodeLane,
    decodeMode: decodeMode, decodeMedia: decodeMedia,
    decodeLaneAssist: decodeLaneAssist, decodeCheckControl: decodeCheckControl, decodeStalk: decodeStalk, createGap: createGap, createLightLearner: createLightLearner,
    createState: createState, demoModel: demoModel, canApply: canApply
};

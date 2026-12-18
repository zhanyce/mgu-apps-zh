// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD app's own screen: pure drawing from the state, so the head unit and the screenshots draw the same.
 *
 *   draw(cv, f, st, t, act)
 *     f:   the HUD frame now (hud-draw.js), the demo's or the car's
 *     st:  { page: 'main' | 'help' | 'settings', tab, topic, settings, status, statusColor, demo, report }
 *     act: { tab(i), help(), settings(), back(), topic(i), set(key, v), nudge(key, d), demoOff(), snapshot(), example() }
 *
 * HUD: the glass as the driver sees it (left), the layouts as picture tiles and what goes on the glass (right).
 * Position: the same glass with the picture's frame, and its size and place.
 */
function ui() { try { return require('./garage_ui'); } catch (e) { return require('../../lib/ui'); } }
const UI = ui();
const REC = (function () { try { return require('./kit/record'); } catch (e) { return require('../../kit/runtime/record'); } })();
const { Canvas } = (function () { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();
const H = require('./hud-draw');
const PV = require('./preview');
const ART = require('./art');
const UNITS = (function () { try { return require('./garage_units'); } catch (e) { return require('../../lib/units'); } })();
const C = UI.C, T = UI.CONTENT_TOP, L = UI.MARGIN, R = UI.W - UI.MARGIN;
// the shared control face of the OS X pass (lib/ui.js: buttons, pickers, inset fields)
const ctlFace = UI.ctlFace;
const lit = { literal: true };
const TITLE = 'HUD';
const TABS = ['HUD', 'Position', 'Setup'];

const LAYOUTS = [['drive', 'Drive', 'Your values'], ['track', 'Track', 'Shift lights'], ['turn', 'Turn', 'Next turn'], ['minimal', 'Minimal', 'Gear, speed']];
const MODE_CHOICES = [['same', 'As set'], ['drive', 'Drive'], ['track', 'Track'], ['minimal', 'Minimal'], ['hidden', 'Hidden']];
/** The choices from a to b in steps, as [v, '+20 px']. */
function ARROW_STEPS(r, step) { const out = []; for (let v = r[0]; v <= r[1]; v += step) out.push([v, (v > 0 ? '+' : '') + v + ' px']); return out; }
// no rev settings (owner 2026-12-02 01:54): the redline, the scale and the shift point come from the engine found
const APP_ROWS = [
    // the one Units choice of every Garage app (lib/units.js, T52)
    UNITS.ROW,
    // Pressure and Torque beside Units, shared with the other Garage apps; the frame stays in bar and Nm (T245, T720)
    ...(UNITS.PRESS_ROW ? [UNITS.PRESS_ROW, UNITS.TORQUE_ROW] : []),
    { key: 'speedAs', label: 'Speed', hint: 'The dashboard reads a little above the true speed', type: 'choice', default: 'true', options: [['true', 'True speed'], ['dash', 'As the dashboard']] },
    // the road's limit from an OpenStreetMap map pack in the car (limit.js, T303): off until turned on, no cameras
    { key: 'clusterLook', label: 'Instrument cluster', hint: 'Our own dials, or six values between BMW\'s. BMW\'s gear, lamps and messages stay', type: 'choice', default: 'off', options: [['off', 'BMW\'s own'], ['theme', 'Our dials'], ['tiles', 'Six values']] },
    { key: 'clusterWhen', label: 'Cluster picture in', hint: 'Comfort and Eco Pro give BMW\'s cluster back', type: 'choice', default: 'sport', options: [['sport', 'Sport only'], ['always', 'Every mode']] },
    // T456 (I404): the light of our dials; By drive mode is red in Sport, silver in Comfort, teal in Eco Pro
    { key: 'clusterColour', label: 'Dial colour', hint: 'The light of our dials on the cluster. Warnings stay amber and red', type: 'choice', default: 'ice', options: [['ice', 'Ice blue'], ['mode', 'By drive mode'], ['amber', 'Amber'], ['green', 'Green'], ['white', 'White']] },
    // T215: a small blue thermometer on BMW's own cluster while the oil is cold; the HUD comes first (F214)
    { key: 'clusterCold', label: 'Cold engine mark', hint: 'A blue thermometer and the oil temperature on BMW\'s cluster while the engine runs and the oil is under 90 °C. Shown while the HUD is off or on the glass', type: 'bool', default: false },
    // T437: the next turn on a card low in BMW's cluster, over the map; the HUD comes first (F214)
    { key: 'clusterTurn', label: 'Turn on cluster', hint: 'The next turn, its distance and the road on a card low in the middle of BMW\'s cluster while a route runs. Shown while the HUD is off or on the glass', type: 'bool', default: false },
    // T400: the diesel filter's regeneration on a card low in BMW's cluster, from what Exhaust reads; the HUD comes first
    { key: 'clusterRegen', label: 'Filter cleaning on cluster', hint: 'A diesel\'s particulate filter: while it cleans itself, when the car asks for it, and when the next one is near, on a card low in the middle of BMW\'s cluster. Needs Exhaust running. Shown while the HUD is off or on the glass', type: 'bool', default: false },
    // T280: temperatures with their last two minutes in the middle of BMW's cluster; the HUD comes first (F214)
    { key: 'clusterCentre', label: 'Cluster Centre', hint: 'Oil, coolant, gearbox oil and outside temperature with a line of their last two minutes, in the middle of BMW\'s cluster (set it to Map view). Shown while the HUD is off or on the glass', type: 'choice', default: 0, options: [[0, 'Off'], [2, 'Two values'], [4, 'Four values']] },
    // the M cars' yellow band on the revs once the engine is warm (I451): from the shift point, or this far before it
    { key: 'shiftBand', label: 'Yellow band', hint: 'Warm engine: the revs from here to the red zone in yellow', type: 'choice', default: 0, options: [['off', 'Off'], [0, 'At the shift point'], [500, '500 rpm before'], [1000, '1000 rpm before'], [1500, '1500 rpm before']] },
    // T433: the Track layout's lights as today's segments, or ten lamps in stages (blue building, green to shift, red at the limit)
    { key: 'shiftLights', label: 'Shift lights', hint: 'Track layout: segments, or ten lamps in stages: blue builds, green to shift, red at the limit', type: 'choice', default: 'segments', options: [['segments', 'Segments'], ['stages', 'Stages']] },
    // T199: the layout per drive mode, as set by default; a new mode counts after 6 s, one change in 20 s at most
    { key: 'modeComfort', label: 'HUD in Comfort', hint: 'The layout in this drive mode. A new mode counts after 6 s', type: 'choice', default: 'same', options: MODE_CHOICES },
    { key: 'modeEco', label: 'HUD in Eco Pro', hint: 'Eco Pro, and the hybrids\' and electric cars\' saving modes', type: 'choice', default: 'same', options: MODE_CHOICES },
    { key: 'modeSport', label: 'HUD in Sport', type: 'choice', default: 'same', options: MODE_CHOICES },
    { key: 'modeSportPlus', label: 'HUD in Sport plus', type: 'choice', default: 'same', options: MODE_CHOICES },
    // T199: each drive mode keeps its own size and position, set on the Position tab while in that mode
    { key: 'placePerMode', label: 'Place per drive mode', hint: 'Each drive mode keeps its own size and position: set them on Position while in that mode', type: 'bool', default: false },
    // T118: the time from a standstill to 100 km/h (60 mph), for 5 s over the picture, against the drive's best
    { key: 'launchTime', label: 'Launch time', hint: '0 to 100 km/h (0 to 60 mph) on the HUD for 5 s after a start from standing', type: 'bool', default: true },
    // T87: a large warning while the coolant or the engine oil is too hot (warn.js), over every layout
    { key: 'engineWarn', label: 'Engine warnings', hint: 'Large on the HUD while the coolant or the oil is too hot', type: 'bool', default: true },
    // T588: a full pull with clearly less torque than an earlier one this drive, same gear and revs (power.js)
    { key: 'powerMark', label: 'Less power mark', hint: 'On a full pull with clearly less torque than earlier this drive, same gear and revs', type: 'bool', default: true },
    // T196, T367: oil and water only while cold, warming or hot; the outside air at 3 °C and under
    { key: 'hudTemps', label: 'Temperatures', hint: 'Oil and water on the HUD: always, or only while cold, warming or hot', type: 'choice', default: 'always', options: [['always', 'Always'], ['matter', 'When they matter'], ['warm', 'Until warm']] },
    // T197: a small tyre picture only when one is off the car's own target pressure
    { key: 'hudTyre', label: 'Low tyre', hint: 'A small tyre picture when one is off its pressure', type: 'bool', default: true },
    // T397: D before the gear (D3)
    { key: 'gearLetter', label: 'Drive letter', hint: 'D before the gear, as D3', type: 'bool', default: false },
    // T213, T440: the turn signal as arrows on the HUD; a change lights both for 15 s while the car stands
    { key: 'turnArrows', label: 'Turn arrows', hint: 'Arrows on the HUD while the indicator flashes. A change shows them 15 s while you stand', type: 'bool', default: true },
    { key: 'arrowColor', label: 'Arrow colour', hint: 'The flashing arrow', type: 'choice', default: 'green', options: [['green', 'Green'], ['white', 'White'], ['yellow', 'Yellow'], ['orange', 'Orange'], ['blue', 'Light blue']] },
    { key: 'arrowOther', label: 'Other arrow', hint: 'The arrow that does not flash, and the flashing one between flashes', type: 'choice', default: 'gray', options: [['gray', 'Gray'], ['white', 'White'], ['off', 'Off']] },
    { key: 'arrowY', label: 'Arrows up or down', hint: 'From the middle of the picture', type: 'choice', default: 0, options: ARROW_STEPS([-80, 80], 20) },
    { key: 'arrowGap', label: 'Arrows wider', hint: 'Further apart, or closer together with a minus', type: 'choice', default: 0, options: ARROW_STEPS([-80, 20], 20) },
    { key: 'arrowSize', label: 'Arrow size', type: 'choice', default: 100, options: [70, 80, 90, 100, 110, 120, 130, 140, 150, 160].map((v) => [v, v + ' %']) },
    { key: 'arrowBright', label: 'Arrow brightness', hint: 'Full green can dazzle at night', type: 'choice', default: 70, options: [30, 40, 50, 60, 70, 80, 90, 100].map((v) => [v, v + ' %']) },
    { key: 'speedLimit', label: 'Speed limit', hint: 'From an OpenStreetMap map in the car. No cameras', type: 'bool', default: false },
    { key: 'limitOver', label: 'Limit in red over', hint: 'How far over the limit the sign turns red', type: 'choice', default: 10, options: [[5, '5 km/h'], [10, '10 km/h'], [15, '15 km/h'], [20, '20 km/h']] },
];
const DEFAULTS = { hudOn: 'off', hudLayout: 'drive', navTurn: true, hudSize: 100, hudX: 0, hudY: 0 };
UI.DISPLAY_SETTINGS.concat(APP_ROWS).forEach((r) => { DEFAULTS[r.key] = r.default; });

const INFO = {
    glass: { label: 'On the glass', title: 'What the HUD shows', draw: ART.glassArt,
        text: 'The HUD as you see it through the windscreen: everything is light and black is clear glass.\n\n' +
            'Calls, messages and the lists you open with the steering wheel come first: the app steps aside and comes back a moment after.\n\n' +
            'After a start it comes about half a minute after the car\'s display. How to use says more.' },
    layout: { label: 'Layout', title: 'Four ways to use the glass', draw: ART.layoutArt,
        text: 'Drive: the gear, up to four values and the revs with your shift point.\n\n' +
            'Track: twelve shift lights, the gear, the lap time and the delta to your best.\n\n' +
            'Turn: the next turn with its distance and street, while a route runs.\n\nMinimal: the gear and the speed.' },
    position: { label: 'Position', title: 'Where it sits on the glass', draw: ART.positionArt,
        text: 'Every HUD shows a slightly different part of its picture, and every driver sits a little differently. Move the picture and change its size until all of it is in view and it does not cover BMW\'s own speed and limit sign.' },
    setup: { label: 'Setup', title: 'The Garage apps\' switches in one place',
        text: 'Each Garage app can offer some of its on and off settings here. A switch changes that app\'s own setting, as its Settings would, within about two seconds.\n\n' +
            'An app shows here once it has been opened since the car started. Nothing is sent to the car and no button of the car is used.' },
};
const TOPICS = [
    { title: 'Put it on the glass', draw: ART.showArt, note: 'New, seen on one car so far: start with Test.',
        text: 'On the HUD page, Show on the HUD: Off shows the picture in the app only. Test puts a frame on the glass, so you can set its place. On puts your picture there. Test ends by itself once the car drives or after 90 s, and the HUD goes to On.\n\nShow an example, under the picture on the HUD page, puts a sample turn card and values on the glass for 10 s, so you can set the place against a real looking picture. It is a sample, never your car\'s values: it ends at once when the car moves, and a second tap ends it.\n\nWhile Test is on, the page shows the frame the HUD gets and seven lines on how it went: a photo of them helps a report, and Save these lines keeps them as a file in the app\'s data folder (diag, the newest 10; no position, no VIN).\n\nEverything is light: black is clear glass, and the picture fades out towards the edge of the HUD\'s window.' },
    { title: 'Drive', draw: ART.driveArt,
        text: 'The gear big in the middle, up to four values beside it and the revs as a bar: a yellow mark at your shift point, the red zone always shown.\n\nWhile the oil is cold the red zone starts lower and climbs as it warms.\n\nThe gear is the car\'s own. A manual that does not send it gets it from the revs and the speed, in mint.' },
    { title: 'Track', draw: ART.trackArt, note: 'Only on a closed track, never on the road.',
        text: 'Twelve shift lights count you into the shift and all flash at it. Beside them the gear, the lap time and how far you are ahead of or behind your best.\n\nShift lights in Settings, Stages: ten lamps, faint blue at rest, brighter blue building over the last 2000 rpm, all green just before the shift point and all red, flashing, at the limit.' },
    { title: 'Turn', draw: ART.turnArt,
        text: 'While a route runs (BMW\'s navigation, Android Auto or CarPlay): the next turn, its distance and its street, with road numbers (A4, E19) as plates, in the colours of the country\'s own signs where the speed limit map knows the country. A phone that sends no turns (Waze): the distance left, where it sends that, with the arrival time beside it once the car passes one on. The arrival time shows on the turn card when the phone\'s time and the car\'s clock agree.\n\nThe switch The next turn while a route runs, on the HUD page, turns it on and off.' },
    { title: 'Minimal', draw: ART.minimalArt, text: 'The gear and the speed, with the revs as a fine scale under them. For when less is more.' },
    { title: 'Calls come first', draw: ART.glassArt,
        text: 'Calls, messages and the lists you open with the steering wheel (the media source, playlists, recent calls) come first: our picture steps aside and comes back a moment after. While a call rings it stays off until 2 seconds after the ringing stops; during the call it is back.\n\nWhile The next turn is on, our picture stays during a route; off, the car\'s or the phone\'s own turn card has the HUD.\n\niDrive 8 picks by itself what it shows. If it does not bring our picture back, the app offers it again after 8 seconds, then less and less often.' },
    { title: 'Where it sits', draw: ART.positionArt,
        text: 'Every HUD shows a slightly different part of its picture, and every driver sits a little differently.\n\nSet Show on the HUD to Test, open Position, and move the picture and change its size until all of it is in view and BMW\'s own speed and limit sign stay free. Back to the middle starts again.\n\niDrive 8 gives apps only one part of the HUD, over its own speed, not the whole width. The picture fills that part.' },
    { title: 'After the car starts', draw: ART.startArt,
        text: 'The picture comes about half a minute after the car\'s display is up. It goes as soon as the car switches off, and none comes while the car is starting or switching off.\n\nIf that display drops out twice just after something was put on the HUD, Cluster renderer turns the HUD off to protect the car, until it is updated in the Store. The line under the picture then says so.' },
    { title: 'Speed limit', draw: ART.limitArt, note: 'Off until you turn it on. No speed cameras.',
        text: 'With Speed limit on in Settings, a round sign shows the limit of the road you are on, from an OpenStreetMap map stored in the car. Your position stays in memory and is never logged.\n\nThe map of your region is fetched once, the first time you drive there with the internet on (a phone by USB or its hotspot, through the MGU Store). Only the map is asked for; nothing about the car is sent. The HUD page says how it goes.\n\n' +
            'A red ring is a limit someone mapped. A grey ring is the country\'s usual limit for that kind of road, because nobody mapped one, or a limit that changes with the time or the weather. The number turns red when you are over it by the margin you set (Limit in red over).\n\n' +
            'Map limits can be wrong or out of date. The signs on the road always come first.\n\nMap data (c) OpenStreetMap contributors, ODbL.' },
    { title: 'Instrument cluster', draw: ART.clusterArt, note: 'Off until you turn it on. Not tried on a car yet.',
        text: 'Instrument cluster in Settings puts our own picture on the cluster: our dials (Our dials), or six values between BMW\'s dials with the tyre pressures under them (Six values). Cluster picture in says when: in Sport only, or in every mode. Dial colour picks the light of our dials: ice blue, amber, green, white, or by drive mode (red in Sport, silver in Comfort, teal in Eco Pro); warnings stay amber and red.\n\n' +
            'BMW\'s warning lamps, its gear and its Check Control messages always stay in sight: they are left free, and a renderer that cannot leave them free gets no picture from us. Nothing is drawn small.\n\n' +
            'While the oil is cold, the revs above the safe limit glow amber and the limit moves up as the oil warms, as on the HUD.\n\n' +
            'The picture comes two minutes after the car\'s display is up, to protect the cluster. It needs Cluster renderer from the Store. With its usual settings the cluster and the HUD share one place, so the HUD picture may wait while ours is on the cluster.' },
    UI.DEMO_TOPIC,
];
const HELP_TOPICS = TOPICS.concat([UI.REPORT_TOPIC, UI.DATA_TOPIC]);

/** A layout's picture on a dark tile: the HUD picture as it is, black being the glass. */
const TILE_ID = { drive: 0x6b0d0011, track: 0x6b0d0012, turn: 0x6b0d0013, minimal: 0x6b0d0014 };
const tileKey = {};
function layoutTile(cv, x, y, w, h, id, name, sub, on, f, onPress) {
    const key = JSON.stringify(f);
    if (tileKey[id] !== key) {
        const c = new Canvas(H.IW, H.IH);
        H.draw(c, Object.assign({}, f, { layout: id }));
        REC.setImage(TILE_ID[id], H.IW, H.IH, c.d);
        tileKey[id] = key;
    }
    // the tile a control face (it is a choice), the picture on its own dark glass (black is the glass)
    // in the OS X look the same glass tile as every other tile of the app (UI.osxFace), else a control face
    if (!(UI.osxFace && UI.osxFace(cv, x, y, w, h, on))) ctlFace(cv, x, y, w, h, 'ctl');
    const ih = Math.round((w - 16) * H.IH / H.IW);
    cv.roundRect(x + 8, y + 8, w - 16, ih, 6, [3, 10, 24, 235]);
    if (cv.image) cv.image(TILE_ID[id], x + 8, y + 8, w - 16, ih);
    if (on) cv.strokeRoundRect(x, y, w, h, 8, 2, C.accent);
    cv.text(name, x + 14, y + ih + 34, 18, on ? C.accent : C.text, { font: 'bold', literal: true });
    UI.fitText(cv, sub, x + 14, y + ih + 56, 14, C.sub || C.dim, lit, w - 28);
    if (cv.target) cv.target(x, y, w, h, onPress, 'hudlay|' + id, 10);
}

/** Where the picture sits in the preview (0..1), from the size and position settings. */
function placeOf(s) {
    return { cx: 0.5 + (Number(s.hudX) || 0) / 600, cy: 0.62 + (Number(s.hudY) || 0) / 500, s: 0.62 * (Number(s.hudSize) || 100) / 100 };
}

/** The line under the glass: what the HUD says now (glass.js says(): cluster-render's target state), as [text, colour]. */
function glassLine(glass, s) {
    const g = String(glass || 'off');
    // F214: something other than BMW's own content holds the HUD (another app's picture, or its panel on the shared
    // scene): named as the renderer names it, so the driver knows which one to turn off
    const holder = (/ behind (\S+)/.exec(g) || [])[1];
    const other = holder && holder !== 'stock' && holder !== 'p96_hud' && !/^shown/.test(g);
    return s.hudOn === 'off' ? ['Off: shown here only', C.dim]
        : g === 'blocked' ? ['The renderer turned the HUD off. Update Cluster renderer in the Store', C.red]
        : g === 'wait' ? ['Waiting for the car\'s display to be ready', C.amber]
        : g === 'held: switching off' ? ['Off while the car switches off', C.dim]
        : g === 'held: starting' ? ['Waiting for the car to be ready to drive', C.amber]
        : g === 'held: call' ? ['Giving way to a ringing call', C.amber]
        : g === 'held: mode' ? ['Hidden in this drive mode (Settings, HUD in each mode)', C.dim]
        : g === 'held: kill file' ? ['Off: the file DISABLE is in the app\'s folder', C.amber]
        : g === 'held: errors' ? ['Stopped after repeated errors: turn Show on the HUD off and on', C.red]
        // F381: the cluster's display service gone; only a sleeping car brings it back (F369: no HUD place for apps)
        : g === 'dcsm' ? ['The cluster\'s display service stopped. It comes back after the car is off and locked a few minutes', C.amber]
        : g === 'noslot' ? ['This car\'s cluster gives apps no place on the HUD (seen on a Z4 and on F-series cars)', C.amber]
        // F409: the renderer never answered; on 2019 head unit software it cannot run (vsomeip 2, it needs 3)
        : g === 'silent' ? ['Cluster renderer does not answer. If it is installed, this car\'s software is likely too old for it (2019 software lacks a library it needs): a car software update brings it', C.amber]
        : /^refused: /.test(g) ? ['Cluster renderer will not draw: ' + g.slice(9), C.red]
        // T424: the Test pattern is called shown only once the renderer confirms this test's own frame
        : g === 'test: sent' ? ['Test pattern sent, waiting for the HUD to confirm it', C.amber]
        : g === 'test: no answer' ? ['Test pattern not shown: Cluster renderer has not answered in 10 s (Store: Cluster renderer)', C.red]
        : /^test: not shown: /.test(g) ? ['Test pattern not shown in 10 s. The HUD says: ' + g.slice(17), C.red]
        : /^shown/.test(g) ? [s.hudOn === 'test' ? 'Test pattern on the HUD' : 'On the HUD now', C.green]
        : other ? ['The HUD is held by ' + holder + ': ours comes back when it lets go', C.amber]
        : /yield|^parked/.test(g) ? ['Giving way to the car\'s own HUD content', C.amber]
        : g === 'off' ? ['Waiting for cluster-render (Store: Cluster renderer)', C.amber]
        : ['HUD: ' + g, C.amber];
}

/*
 * The Test pattern on the app's screen (T424, I370): the very picture the HUD gets (glass.js testPattern, the whole HUD
 * scene with the frame where the picture sits), drawn once per place, and beside it the seven lines of glass.diag(), one
 * photo for a report. No position, no VIN.
 */
const TEST_ID = 0x6b0d0015;
let testKey = '';
function testSample(cv, x, y, w, h, st) {
    const G = require('./glass'), sc = st.scene || G.SCENE, s = st.settings;
    // the picture on top, the seven lines under it at the card's full width (a longer language stays on one line each)
    const lines = st.diag || [], step = 19, ph = Math.max(60, Math.min(Math.round(w * sc.h / sc.w), h - 7 * step - 10)), pw = Math.round(ph * sc.w / sc.h);
    const r = G.rectOf({ size: s.hudSize, x: s.hudX, y: s.hudY }, sc), key = [sc.w, sc.h, r.x, r.y, r.w, r.h].join(',');
    if (key !== testKey) { REC.setImage(TEST_ID, sc.w, sc.h, G.testPattern(r, sc).d); testKey = key; }
    cv.roundRect(x, y, pw, ph, 6, [0, 0, 0, 255]);
    if (cv.image) cv.image(TEST_ID, x, y, pw, ph);
    lines.forEach((ln, i) => UI.fitText(cv, ln, x, y + ph + 22 + i * step, 13, i === 4 && /confirmed/.test(ln) ? C.green : C.text, lit, w));
}

/** The map limits' caution (T364, I286), in red on the HUD page while a map's limits are in use. */
const CAUTION = 'Map limits can be wrong or out of date: the signs on the road come first';

function pageHud(cv, f, st, act) {
    const s = st.settings, lw = UI.pw(760), hh = UI.hh();
    UI.card(cv, L, T, lw, hh, 'On the glass', { info: INFO.glass });
    if (s.hudOn === 'test') {
        testSample(cv, L + 20, T + 56, lw - 40, hh - 150, st);
        // the seven lines kept as a file (T387, I342); after a press, where they went
        UI.textAction(cv, L + 20, T + hh - 52, 'go', st.snapSaid || 'Save these lines', act.snapshot, 'hudsnap');
    }
    else {
        PV.draw(cv, L + 20, T + 56, lw - 40, hh - 140, Object.assign({}, f, { layout: s.hudLayout }), placeOf(s));
        // Show an example (T177, I118): a sample turn card and values on the glass for 10 s, to set its place by
        UI.textAction(cv, L + 20, T + hh - 66, 'go', st.exampleLeft ? 'Example on the HUD: ' + st.exampleLeft + ' s, tap to end' : 'Show an example', act.example, 'hudexample');
    }
    const on = glassLine(st.glass, s);
    UI.fitText(cv, on[0], L + 20, T + hh - 20, 14, on[1], lit, lw - 40);
    // what the cluster says now (panel.js), while Instrument cluster is on
    if (s.clusterLook === 'theme' || s.clusterLook === 'tiles') {
        const p = String(st.panel || 'off');
        const cl = p === 'nocut' ? ['Cluster: this renderer cannot keep BMW\'s gear and messages free, so nothing is shown. Update Cluster renderer', C.amber]
            : p === 'blocked' ? ['Cluster: the renderer turned pictures off. Update Cluster renderer in the Store', C.red]
            : p === 'flashing' ? ['Cluster: the car kept taking our picture away, so it rests for 5 minutes, then until the drive mode changes', C.amber]
            : p === 'wait' ? ['Cluster: waiting for the car\'s display (two minutes after it is up)', C.amber]
            : /^shown/.test(p) ? ['Cluster: our picture is on', C.green]
            : p === 'off' ? ['Cluster: ' + (s.clusterWhen === 'always' ? 'waiting for the car' : 'shown in Sport'), C.dim]
            : ['Cluster: ' + p, C.amber];
        UI.fitText(cv, cl[0], L + 20, T + hh - 40, 14, cl[1], lit, lw - 40);
    } else if (s.clusterRegen === true && (st.regenMark === 'shown' || (s.clusterTurn !== true && s.clusterCold !== true && !(Number(s.clusterCentre) > 0)))) {
        // the filter cleaning card on BMW's cluster (regenmark.js, T400)
        const m = String(st.regenMark || 'off');
        const cl = m === 'held: HUD' ? ['Filter cleaning on cluster: off for this drive, the HUD comes first', C.dim]
            : m === 'blocked' ? ['Filter cleaning on cluster: the renderer turned pictures off. Update Cluster renderer in the Store', C.red]
            : m === 'wait' ? ['Filter cleaning on cluster: waiting for the car\'s display (two minutes after it is up)', C.amber]
            : m === 'shown' ? ['Filter cleaning on cluster: on the cluster', C.green]
            : ['Filter cleaning on cluster: shown while Exhaust sees a cleaning run, asked or near', C.dim];
        UI.fitText(cv, cl[0], L + 20, T + hh - 40, 14, cl[1], lit, lw - 40);
    } else if (s.clusterTurn === true && (s.clusterCold !== true || st.turnMark === 'shown')) {
        // the turn card on BMW's cluster (turnmark.js, T437); the cold mark's line while no turn is up
        const m = String(st.turnMark || 'off');
        const cl = m === 'held: HUD' ? ['Turn on cluster: off for this drive, the HUD comes first', C.dim]
            : m === 'blocked' ? ['Turn on cluster: the renderer turned pictures off. Update Cluster renderer in the Store', C.red]
            : m === 'wait' ? ['Turn on cluster: waiting for the car\'s display (two minutes after it is up)', C.amber]
            : m === 'shown' ? ['Turn on cluster: the next turn is on the cluster', C.green]
            : ['Turn on cluster: shown while a route runs', C.dim];
        UI.fitText(cv, cl[0], L + 20, T + hh - 40, 14, cl[1], lit, lw - 40);
    } else if (Number(s.clusterCentre) > 0 && s.clusterCold !== true) {
        // Cluster Centre on BMW's cluster (centre.js, T280)
        const m = String(st.centre || 'off');
        const cl = m === 'held: HUD' ? ['Cluster Centre: off for this drive, the HUD comes first', C.dim]
            : m === 'blocked' ? ['Cluster Centre: the renderer turned pictures off. Update Cluster renderer in the Store', C.red]
            : m === 'wait' ? ['Cluster Centre: waiting for the car\'s display (two minutes after it is up)', C.amber]
            : m === 'shown' ? ['Cluster Centre: on the cluster. Set the cluster\'s middle to Map view to see it whole', C.green]
            : ['Cluster Centre: shown once the car sends a temperature', C.dim];
        UI.fitText(cv, cl[0], L + 20, T + hh - 40, 14, cl[1], lit, lw - 40);
    } else if (s.clusterCold === true) {
        // the cold engine mark on BMW's cluster (coldmark.js, T215)
        const m = String(st.coldMark || 'off');
        const cl = m === 'held: HUD' ? ['Cold mark: off for this drive, the HUD comes first', C.dim]
            : m === 'blocked' ? ['Cold mark: the renderer turned pictures off. Update Cluster renderer in the Store', C.red]
            : m === 'wait' ? ['Cold mark: waiting for the car\'s display (two minutes after it is up)', C.amber]
            : m === 'shown' ? ['Cold mark: on the cluster while the oil warms up', C.green]
            : ['Cold mark: shown while the engine runs and the oil is under 90 °C', C.dim];
        UI.fitText(cv, cl[0], L + 20, T + hh - 40, 14, cl[1], lit, lw - 40);
    }
    const x = L + lw + 14, w = R - x;
    UI.card(cv, x, T, w, hh, 'Layout', { info: INFO.layout });
    // the tiles a line taller when a sub needs two lines (a longer language), so it stays inside them
    const n = LAYOUTS.length, tw = (w - 40 - 12 * (n - 1)) / n, two = LAYOUTS.some((l) => UI.wrap(cv, l[2], 14, tw - 28).length > 1);
    const th = Math.round((tw - 16) * H.IH / H.IW) + 72 + (two ? 18 : 0);
    // the tiles show one still example (st.tileFrame) where the app gives one: drawn once, not every frame (D36)
    LAYOUTS.forEach((l, i) => layoutTile(cv, x + 20 + i * (tw + 12), T + 52, tw, th, l[0], l[1], l[2], s.hudLayout === l[0], st.tileFrame || f, () => act.set('hudLayout', l[0])));
    let ry = T + 52 + th + 42;
    cv.text('Show on the HUD', x + 20, ry + 6, 16, C.dim, lit);
    UI.segmented(cv, x + w - 20, ry, [['off', 'Off'], ['on', 'On'], ['test', 'Test']], s.hudOn, (v) => act.set('hudOn', v), 'hudon');
    ry += 56;
    cv.text('The next turn while a route runs', x + 20, ry + 6, 16, C.dim, lit);
    UI.toggle(cv, x + w - 20, ry, s.navTurn !== false, (v) => act.set('navTurn', v), 'hudnav');
    // I392: the two car settings that leave the turn empty; no app named, as Waze's beta now gives CarPlay its turns
    if (st.navMute) UI.wrap(cv, 'No arrow: the phone guides but the car gets no turns. In iDrive, keep BMW\'s turn instructions on and the cluster\'s centre area on something other than Off or Assisted Driving View.', 14, w - 40).forEach((ln, i) => cv.text(ln, x + 20, ry + 44 + i * 19, 14, C.amber, lit));
    // Speed limit (limit.js, mapget.js): the map's state, and the map's attribution (ODbL) while a map is in use
    if (s.speedLimit === true && st.mapLine) {
        const ml = UI.wrap(cv, st.mapLine[0], 13, w - 40).slice(0, 3);
        ml.forEach((ln, i) => cv.text(ln, x + 20, T + hh - 20 - (ml.length - 1 - i) * 18, 13, st.mapLine[1] === 'warn' ? C.amber : C.dim, lit));
        // the red caution while the map's limits are used (T364, I286): above the map's line, where the turn note leaves room
        if (st.mapLine[2] === 'map' && !st.navMute) UI.fitText(cv, CAUTION, x + 20, T + hh - 20 - ml.length * 18 - 4, 14, C.red, lit, w - 40);
        // the driver's correction of the road the car is on (T364, I286): its sign hidden there, or shown again
        if (st.mapLine[2] === 'map' && !st.navMute && (st.limitFix === true || st.limitFix === false)) {
            UI.textAction(cv, x + 20, T + hh - 20 - ml.length * 18 - 34, st.limitFix ? 'reset' : 'go', st.limitFix ? 'Show the limit on this road again' : 'Wrong limit: hide it on this road', act.limitFix, 'hudlimfix');
        }
    }
}

function pagePosition(cv, f, st, act) {
    const s = st.settings, lw = UI.pw(760), hh = UI.hh();
    UI.card(cv, L, T, lw, hh, 'On the glass', { info: INFO.position });
    const bx = L + 20, by = T + 56, bw = lw - 40, bh = hh - 106, p = placeOf(s);
    PV.draw(cv, bx, by, bw, bh, Object.assign({}, f, { layout: s.hudLayout }), p);
    // the picture's frame, so its edge shows while it is moved
    const fw = bw * p.s, fh = fw * H.IH / H.IW;
    cv.strokeRoundRect(bx + bw * p.cx - fw / 2, by + bh * p.cy - fh / 2, fw, fh, 8, 1.5, UI.withAlpha(C.accent, 0.7));
    const x = L + lw + 14, w = R - x;
    UI.card(cv, x, T, w, hh, 'Position', { info: INFO.position });
    // OS X sliders (UI rework 2026-12-11): the explanation under the title, a slider per value, the reset as a text action
    const small = st.scene && st.scene.w < 480, ix = x + 24, iw = w - 48;
    UI.explain(cv, ix, T + 66, iw, st.placeMode ? 'The place in ' + st.placeMode + ': each drive mode keeps its own.' : small ? 'iDrive 8 gives apps one part of the HUD, over its speed: the picture moves inside it.' : 'Set Show on the HUD to Test to see the frame on the glass while you move it.');
    const LIM = { hudSize: [60, 140], hudX: [-200, 200], hudY: [-160, 160] };
    const rows = [['hudSize', 'Size', '%', 10], ['hudX', 'Left and right', 'px', 10], ['hudY', 'Up and down', 'px', 10]];
    rows.forEach((r, i) => {
        const v = Number(s[r[0]]) || 0, l = LIM[r[0]];
        UI.sliderRow(cv, ix, T + 112 + i * Math.min(60, Math.floor((hh - 112 - 52) / 3)), iw, { name: r[1], text: (r[0] !== 'hudSize' && v > 0 ? '+' : '') + v + ' ' + r[2], part: (v - l[0]) / (l[1] - l[0]),
            from: r[0] === 'hudSize' ? 0 : 0.5, key: 'hud' + r[0], onMinus: () => act.nudge(r[0], -r[3]), onPlus: () => act.nudge(r[0], r[3]) });
    });
    UI.textAction(cv, ix, T + hh - 24, 'reset', 'Back to the middle', act.recentre, 'hudcentre');
}

function head(cv, st, act) {
    UI.background(cv);
    UI.tabs(cv, TABS, st.tab, { onSelect: act.tab });
    UI.title(cv, TITLE, null, null, { clock: false });
    UI.header(cv, { status: st.status, statusColor: st.statusColor, demo: !!st.demo, onDemo: act.demoOff, onHelp: act.help, onSettings: act.settings });
}

/**
 * The frame in the shared Units choice (lib/units.js, T52): the speed and the readouts in °C, bar and km/h converted
 * for the screen and the glass; the frame itself stays metric. u: of() or the setting's value. The turn's distance is
 * the car's own text in the car's own unit and stays as it is.
 */
function shown(f, u) {
    if (!f) return f;
    const U = u && u.temp ? u : UNITS.of(u);
    if (U.value === 'metric' && U.pressU === 'bar') return f;
    const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));
    const conv = (r) => {
        const v = num(r.value);
        if (v === null || !isFinite(v)) return r;
        if (r.unit === '°C') return Object.assign({}, r, { value: String(Math.round(U.temp(v))), unit: U.tempU });
        if (r.unit === 'bar') return Object.assign({}, r, { value: U.press(v).toFixed(U.pressD), unit: U.pressU });
        if (r.unit === 'km/h') return Object.assign({}, r, { value: String(Math.round(U.speed(v))), unit: U.speedU });
        return r;
    };
    const out = Object.assign({}, f, { readouts: (f.readouts || []).map(conv) });
    // the sign in the driver's unit, to the nearest 5 (a limit of 50 km/h reads 30 mph); 255 is no limit and stays
    if (f.limit && f.limit.limit !== 255) out.limit = Object.assign({}, f.limit, { limit: Math.round(U.speed(f.limit.limit) / 5) * 5 });
    if (f.warn && f.warn.unit === '°C' && typeof f.warn.value === 'number') out.warn = Object.assign({}, f.warn, { value: U.temp(f.warn.value), unit: U.tempU });
    if (typeof f.speed === 'number' && isFinite(f.speed) && !f.speedUnit) { out.speed = U.speed(f.speed); out.speedUnit = U.speedU; }
    return out;
}

/**
 * Setup (T477, I417): the on and off switches the other Garage apps offer (lib/ui.js T627: each app publishes the ones
 * marked "menu" in its app.json). A tap asks that app to change its own setting; the app takes it within 2 s and its
 * new value shows here. Settings only: nothing is sent to the car. st.switches: [{ app, label, items: [{ key, label,
 * value }] }]; st.asked: { 'app/key': value } while an ask is under way.
 */
function switchRows(list) {
    const rows = [];
    (list || []).forEach((a) => {
        const items = (a.items || []).filter((it) => it && typeof it.key === 'string');
        if (!items.length) return;
        rows.push({ head: String(a.label || a.app) });
        // a value the app did not publish is not known: shown as --, never as off (F268, T725)
        items.forEach((it) => rows.push({ app: a.app, key: it.key, label: String(it.label || it.key), value: typeof it.value === 'boolean' ? it.value : null }));
    });
    return rows;
}
function pageSetup(cv, f, st, act) {
    const hh = UI.hh(), w = R - L;
    UI.card(cv, L, T, w, hh, 'Switches of the Garage apps', { info: INFO.setup });
    const rows = switchRows(st.switches), ix = L + 24, iw = w - 48;
    if (!rows.length) {
        UI.explain(cv, ix, T + 66, iw, 'No Garage app offers a switch here yet. An app that does shows its on and off settings here once it has been opened since the car started.');
        return;
    }
    UI.explain(cv, ix, T + 66, iw, 'A switch changes that app\'s own setting, as its Settings would. Nothing is sent to the car.');
    // two columns, each row 46 high; what does not fit says how many more
    const top = T + 112, step = 46, per = Math.max(1, Math.floor((hh - (top - T) - 20) / step)), cw = (iw - 40) / 2;
    const fit = rows.slice(0, per * 2), more = rows.filter((r) => !r.head).length - fit.filter((r) => !r.head).length;
    fit.forEach((r, i) => {
        const cx = ix + (i >= per ? cw + 40 : 0), cy = top + (i % per) * step + step / 2;
        if (r.head) { UI.fitText(cv, r.head, cx, cy + 6, 15, C.dim, lit, cw); return; }
        const id = r.app + '/' + r.key, asked = st.asked && Object.prototype.hasOwnProperty.call(st.asked, id), on = asked ? st.asked[id] : r.value;
        UI.fitText(cv, r.label, cx + 12, cy + 6, 16, asked ? C.dim : C.text, lit, cw - 90);
        if (on === null) { UI.fitText(cv, '--', cx + cw - 60, cy + 6, 16, C.dim, lit, 60); return; }
        UI.toggle(cv, cx + cw, cy, on, (v) => act.flip(r.app, r.key, v), 'hudsw|' + id);
    });
    if (more > 0) UI.fitText(cv, 'and ' + more + ' more in the apps\' own Settings', ix, T + hh - 18, 13, C.dim, lit, iw);
}

/**
 * Units with the Pressure and Torque choices beside it (lib/units.js fromSettings, T720), from a getter of the
 * settings; an older units.js: Units alone.
 */
function unitsOf(get) {
    return UNITS.fromSettings ? UNITS.fromSettings({ get: get }) : UNITS.of(get('units'));
}

const PAGES = [pageHud, pagePosition, pageSetup];
function draw(cv, f, st, t, act) {
    const sv = st.settings || {}, u = unitsOf((k) => sv[k]);
    f = shown(f, u);
    if (st.tileFrame) st = Object.assign({}, st, { tileFrame: shown(st.tileFrame, u) });
    if (st.page === 'help') {
        UI.howToUse(cv, HELP_TOPICS, st.topic || 0, t, { title: TITLE, onSelect: act.topic, onBack: act.back, onSettings: act.settings });
    } else if (st.page === 'settings' && st.report && st.report.active()) {
        UI.reportPage(cv, st.report, t, { title: TITLE, onHelp: () => { st.report.close(); act.help(); } });
    } else if (st.page === 'settings') {
        UI.settingsPage(cv, APP_ROWS, st.settings, act.set, { title: TITLE, appLabel: 'HUD', onBack: act.back, onHelp: act.help,
            onReport: st.report ? () => st.report.open() : null, onLog: st.report ? () => st.report.openLog() : null });
    } else {
        head(cv, st, act);
        PAGES[st.tab || 0](cv, f, st, act);
    }
    UI.overlay(cv, t);
}

module.exports = { draw, shown, unitsOf, glassLine, switchRows, TABS, TOPICS, APP_ROWS, INFO, DEFAULTS, LAYOUTS, TITLE, placeOf };

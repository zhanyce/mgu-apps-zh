'use strict';
/**
 * styles.js - the looks, the colour schemes and the one-tap setups.
 *
 * Colours are sRGB 0..255. The background is always pure black: the cluster lifts anything darker than mid grey.
 *   tail, head   the rev arc where it starts and at the needle        hot    past the redline
 *   speed, gear  the big digits                                       cold   still warming up: BMW M's light blue
 *   go           cruise control holding the speed
 *   empty, full  the fuel bar's E and F: BMW M's red and light blue, in every scheme
 *   alt          a second accent; stripe: the three palette places of the M stripe by the mode name
 *   lights       the three groups of shift lights (left, middle, right; or outside in)
 */
const WHITE = [244, 246, 248], RED = [255, 46, 38];
const M1 = [79, 180, 255], M2 = [38, 84, 228], M3 = [232, 38, 45];      // BMW M: light blue, dark blue, red
const BASE = {
    line: [112, 116, 122], alt: WHITE, text: WHITE, hot: RED, cold: M1,
    warn: [255, 208, 0], go: [64, 220, 104], empty: M3, full: M1, speed: WHITE, gear: WHITE, bar: [226, 222, 212], stripe: null,
};
const S = (o) => Object.assign({}, BASE, o);

const ALL = {
    teal: S({ name: 'Electric teal', accent: [40, 226, 206], tail: [10, 96, 98], head: [64, 240, 220], speed: [84, 236, 220], lights: [[40, 226, 206], [40, 226, 206], WHITE], bar: [64, 224, 208] }),
    ice: S({ name: 'Ice white', accent: [150, 196, 255], tail: [58, 84, 124], head: [214, 232, 255], gear: [255, 138, 30], lights: [[150, 196, 255], WHITE, RED] }),
    arctic: S({ name: 'Arctic', accent: [140, 220, 255], tail: [36, 92, 124], head: [224, 246, 255], gear: [140, 220, 255], lights: [[140, 220, 255], WHITE, RED] }),
    vfd: S({      // the blue-green of an old dashboard's vacuum fluorescent display, on everything
        name: 'Display blue', accent: [60, 214, 255], tail: [8, 70, 96], head: [110, 232, 255], gear: [60, 214, 255], speed: [110, 232, 255],
        text: [150, 236, 255], bar: [196, 244, 255], line: [40, 96, 116], lights: [[60, 214, 255], [60, 214, 255], RED],
    }),
    amber: S({ name: 'Artura amber', accent: [255, 138, 30], tail: [150, 132, 104], head: [255, 246, 226], gear: [255, 138, 30], lights: [[52, 220, 96], RED, [56, 120, 255]] }),
    m: S({ name: 'M Tricolour', accent: M1, tail: M2, head: M1, alt: M2, hot: M3, lights: [M1, M2, M3], stripe: ['ACCENT', 'ALT', 'HOT'] }),
    mred: S({ name: 'M Competition', accent: M3, tail: [96, 10, 16], head: [255, 70, 60], gear: [255, 58, 50], alt: M2, lights: [M3, M3, M1], stripe: ['COLD', 'ALT', 'ACCENT'] }),
    mblue: S({ name: 'M Performance', accent: M1, tail: [16, 40, 130], head: [120, 206, 255], gear: M1, alt: M2, hot: M3, lights: [M2, M1, M3], stripe: ['ACCENT', 'ALT', 'HOT'] }),
    lemans: S({ name: 'Le Mans', accent: [110, 190, 236], tail: [20, 64, 104], head: [160, 214, 246], gear: [255, 126, 24], alt: [255, 126, 24], lights: [[110, 190, 236], [255, 126, 24], RED] }),
    riviera: S({ name: 'Riviera', accent: [86, 162, 236], tail: [22, 40, 118], head: [130, 192, 250], alt: [30, 60, 190], hot: [232, 40, 44], lights: [[86, 162, 236], [40, 84, 230], [232, 40, 44]], stripe: ['ACCENT', 'ALT', 'HOT'] }),
    papaya: S({ name: 'Papaya', accent: [255, 128, 0], tail: [124, 48, 0], head: [255, 150, 30], gear: [255, 128, 0], lights: [[255, 128, 0], [255, 128, 0], WHITE] }),
    mclaren: S({      // the 720S and the Senna: orange glow and gear, green gauges, green, red and blue shift blocks
        name: 'McLaren orange', accent: [255, 124, 0], tail: [120, 34, 0], head: [255, 146, 24], gear: [255, 140, 16], bar: [78, 206, 70], lights: [[52, 220, 96], RED, [56, 120, 255]],
    }),
    silver: S({ name: 'Silver & orange', accent: [255, 138, 30], tail: [120, 130, 144], head: [240, 250, 255], gear: [255, 150, 30], bar: [214, 224, 236], lights: [[52, 220, 96], RED, [56, 120, 255]] }),       // the 750S
    red: S({ name: 'Red', accent: [255, 60, 50], tail: [90, 6, 8], head: [255, 84, 66], gear: [255, 60, 50], lights: [[52, 220, 96], [255, 196, 0], RED] }),
    nightred: S({      // all red: what the eyes keep their night sight with
        name: 'Night red', accent: [255, 44, 32], tail: [72, 0, 0], head: [255, 64, 50], gear: [255, 54, 40], speed: [255, 84, 70],
        text: [255, 112, 96], bar: [255, 134, 112], line: [116, 34, 30], lights: [[255, 44, 32], [255, 44, 32], [255, 140, 120]],
    }),
    green: S({ name: 'Racing green', accent: [70, 224, 120], tail: [6, 78, 40], head: [120, 240, 150], gear: [70, 224, 120], lights: [[70, 224, 120], [255, 196, 0], RED] }),
    lime: S({ name: 'Acid lime', accent: [176, 255, 0], tail: [44, 84, 0], head: [206, 255, 96], gear: [176, 255, 0], lights: [[176, 255, 0], [255, 196, 0], RED] }),
    nightgreen: S({      // the green of an '80s cluster at night
        name: 'Night green', accent: [80, 232, 120], tail: [8, 70, 30], head: [130, 255, 160], gear: [80, 232, 120], speed: [130, 250, 160],
        text: [160, 244, 180], bar: [110, 222, 140], line: [40, 96, 60], lights: [[80, 232, 120], [80, 232, 120], RED],
    }),
    violet: S({ name: 'Violet', accent: [184, 120, 255], tail: [64, 26, 130], head: [210, 160, 255], gear: [184, 120, 255], lights: [[184, 120, 255], [255, 90, 200], WHITE] }),
    synth: S({ name: 'Synthwave', accent: [255, 64, 200], tail: [76, 20, 140], head: [255, 96, 220], gear: [255, 64, 200], speed: [120, 224, 255], alt: [140, 84, 255], lights: [[140, 84, 255], [255, 64, 200], [120, 224, 255]] }),
    royal: S({      // purple ring, gold gear, a bronze stripe
        name: 'Purple & gold', accent: [150, 90, 236], tail: [54, 20, 104], head: [196, 150, 255], gear: [236, 184, 80], alt: [205, 127, 50],
        lights: [[150, 90, 236], [236, 184, 80], RED], stripe: ['ACCENT', 'GEAR', 'ALT'],
    }),
    gold: S({ name: 'Black & gold', accent: [236, 192, 84], tail: [92, 70, 22], head: [252, 224, 150], gear: [236, 192, 84], bar: [236, 214, 160], lights: [[236, 192, 84], [236, 192, 84], RED] }),
    nardo: S({ name: 'Nardo', accent: [255, 212, 0], tail: [70, 74, 80], head: [196, 202, 208], gear: [255, 212, 0], bar: [186, 192, 198], warn: [255, 146, 0], lights: [[196, 202, 208], [255, 212, 0], RED] }),
    mono: S({ name: 'Monochrome', accent: WHITE, tail: [84, 86, 90], head: WHITE, lights: [WHITE, WHITE, RED] }),
    classic: S({
        name: 'BMW orange', accent: [255, 110, 20], tail: [120, 36, 0], head: [255, 120, 24], gear: [255, 110, 20], speed: [255, 122, 30],
        text: [255, 150, 70], bar: [255, 150, 50], warn: [255, 236, 40], lights: [[255, 110, 20], [255, 110, 20], RED],
    }),
};
/** In the order the Colours page shows them: blues and whites, oranges and golds, the M sets and other stripes, reds, greens, the rest. */
const SCHEMES = {};
['teal', 'ice', 'silver', 'arctic', 'vfd', 'amber', 'mclaren', 'papaya', 'classic', 'gold', 'nardo', 'm', 'mblue', 'mred', 'riviera', 'lemans', 'red', 'nightred', 'green', 'lime', 'nightgreen', 'violet', 'synth', 'royal', 'mono']
    .forEach((k) => { SCHEMES[k] = ALL[k]; });
/** Each look's own colours ("Match the look"). */
const OWN = { electric: 'teal', comfort: 'ice', sport: 'amber', track: 'm', s720: 'mclaren', senna: 'mclaren', s750: 'silver', m8: 'm', r8: 'mred' };

/** Colours for the dark, in place of each drive mode's own: 'day' keeps those. */
const NIGHT = 'colourNight';

const MODES = ['eco', 'comfort', 'sport', 'plus', 'individual'];
const MODE_NAMES = { eco: 'Eco Pro', comfort: 'Comfort', sport: 'Sport', plus: 'Sport Plus', individual: 'Sport Individual' };
const LOOKS = { electric: 'Electric', comfort: 'Comfort', sport: 'Sport', track: 'Track', s720: '720S', senna: 'Senna', s750: '750S', m8: 'M8', r8: 'R8', off: "BMW's own" };
/** BMW Cluster: the looks drawn by the M8 Cluster engine (shared/hud.js) instead of this one (dash.js hands them over). */
const EXTERNAL = { m8: 'm8', r8: 'r8' };
const PANELS = { tyres: 'Tyres', perf: 'Performance', gforce: 'G-force', trip: 'Trip', list: 'My list', off: 'Empty' };
/** The right side: the look's own, or any of them in any look (scene.js RIGHT_OF). */
const RIGHTS = { look: 'As the look has it', bars: 'Framed bars', plain: 'Plain bars (750S)', curved: 'Car (720S)', boxes: 'Car (Senna)', off: 'Empty' };
const SLOTS = ['bar1', 'bar2', 'bar3', 'bar4', 'read1', 'read2', 'list1', 'list2', 'list3', 'list4', 'list5'];

/** 'look' + 'plus' -> the setting's key, 'lookPlus'. */
const key = (what, mode) => what + mode[0].toUpperCase() + mode.slice(1);
/** A value for every drive mode: one for all, or a list in MODES order. */
function every(what, v) {
    const o = {};
    MODES.forEach((m, i) => { o[key(what, m)] = Array.isArray(v) ? v[i] : v; });
    return o;
}
function slots(list) { const o = {}; SLOTS.forEach((s, i) => { o[s] = list[i]; }); return o; }

/** The settings a setup covers. Units and the engine's data belong to the car and stay as they are. */
const COVERS = [].concat(MODES.map((m) => key('look', m)), MODES.map((m) => key('colour', m)), MODES.map((m) => key('panel', m)), MODES.map((m) => key('right', m)), SLOTS, ['centre', 'shiftStyle', 'shiftRow', 'powerArc']);

/** look, colour, panel, right: one value, or one per drive mode (eco, comfort, sport, plus, individual). */
function setup(id, name, line, o) {
    return { id, name, line, set: Object.assign(every('look', o.look), every('colour', o.colour), every('panel', o.panel), every('right', o.right || 'look'), slots(o.slots), { centre: o.centre, shiftStyle: o.shift, shiftRow: !!o.row, powerArc: o.arc !== false }) };
}
const SETUPS = [
    setup('artura', 'Artura', 'A look for every drive mode, M colours in Sport Plus', {
        look: ['electric', 'comfort', 'sport', 'track', 'track'], colour: ['own', 'own', 'own', 'm', 'mred'], panel: ['trip', 'trip', 'perf', 'tyres', 'gforce'], centre: 'look', shift: 'blocks',
        slots: ['coolant', 'oil', 'boost', 'fuel', 'range', 'trans', 'power', 'torque', 'boost', 'intake', 'tyreLow'],
    }),
    setup('track', 'Track day', 'Oil, water, trans, boost, tyres and GT shift lights', {
        look: 'track', colour: ['m', 'm', 'm', 'm', 'mred'], panel: 'tyres', centre: 'gear', shift: 'gt', row: true, arc: false,
        slots: ['oil', 'coolant', 'trans', 'boost', 'intake', 'fuel', 'oil', 'trans', 'intake', 'peakG', 'peakSpeed'],
    }),
    setup('canyon', 'Canyon', 'G-force, boost and temps around the Sport dial', {
        look: 'sport', colour: ['own', 'own', 'own', 'm', 'mred'], panel: 'gforce', centre: 'gear', shift: 'gt', row: true,
        slots: ['oil', 'coolant', 'trans', 'boost', 'peakG', 'fuel', 'gLat', 'peakG', 'boost', 'trans', 'tyreHot'],
    }),
    setup('drag', 'Drag', 'Big speed; power, torque, boost and their peaks', {
        look: 'track', colour: 'mred', panel: 'perf', centre: 'speed', shift: 'gt', row: true,
        slots: ['trans', 'oil', 'boost', 'power', 'peakBoost', 'intake', 'peakPower', 'peakTorque', 'peakBoost', 'peakSpeed', 'timing'],
    }),
    setup('cruise', 'Road trip', 'Calm ring, trip, range and fuel', {
        look: 'comfort', colour: ['teal', 'ice', 'ice', 'mblue', 'mblue'], panel: 'trip', centre: 'speed', shift: 'off', arc: false,
        slots: ['coolant', 'oil', 'fuel', 'trans', 'range', 'tyreLow', 'tripKm', 'tripMin', 'tripAvg', 'range', 'tyreLow'],
    }),
    setup('watch', 'Engine watch', 'Temperatures, pressures and timing, for a warm-up or a tune', {
        look: 'sport', colour: ['teal', 'ice', 'own', 'm', 'mred'], panel: 'list', centre: 'look', shift: 'blocks',
        slots: ['oil', 'coolant', 'trans', 'intake', 'power', 'torque', 'boost', 'timing', 'rail', 'throttle', 'volts'],
    }),
    setup('super', 'Super Series', '720S, Senna and 750S looks, one for each kind of drive', {
        look: ['s750', 's750', 's720', 'senna', 's750'], colour: 'own', panel: ['trip', 'trip', 'gforce', 'list', 'perf'], centre: 'look', shift: 'blocks',
        slots: ['oil', 'coolant', 'trans', 'fuel', 'boost', 'range', 'boost', 'power', 'torque', 'sprint', 'peakBrake'],
    }),
    setup('retro', 'BMW orange', 'Classic orange lighting on every look', {
        look: ['comfort', 'comfort', 'sport', 'sport', 'sport'], colour: 'classic', panel: ['trip', 'trip', 'perf', 'perf', 'gforce'], centre: 'look', shift: 'blocks',
        slots: ['coolant', 'oil', 'boost', 'fuel', 'range', 'trans', 'power', 'torque', 'boost', 'intake', 'range'],
    }),
];

/** The scheme a look shows for a colour setting, dimmed to `bright` percent. */

/**
 * "Colour the gauges too": the numbers and labels (text), the bars, the big speed and the frame lines (line), each in another
 * colour of the set's own palette - its shift lights, gear, stripe - the way BMW orange colours its gauges. Frame lines
 * may take a set's red or yellow, darkened: they never mean a warning. Teal, Arctic and Black & gold have one colour
 * of their own, so they get a second that suits them.
 */
const TINT = {
    teal: { text: [255, 176, 130], bar: [64, 224, 208], line: [24, 110, 104] },                              // coral numbers on teal
    ice: { text: [255, 178, 110], bar: [150, 196, 255], speed: [230, 240, 255], line: [58, 84, 124] },        // its orange gear
    arctic: { text: [255, 222, 160], bar: [140, 220, 255], speed: [224, 246, 255], line: [36, 92, 124] },     // low sun on ice
    vfd: { text: [150, 236, 255], bar: [110, 250, 200], speed: [110, 232, 255], line: [30, 90, 110] },         // blue numbers, green phosphor bars
    amber: { text: [255, 230, 200], bar: [255, 150, 60], speed: [255, 244, 228], line: [150, 132, 104] },     // cream, orange, warm grey
    mclaren: { text: [255, 228, 200], bar: [255, 140, 40], speed: [255, 240, 224], line: [140, 62, 8] },       // cream, orange, bronze lines
    silver: { text: [255, 212, 164], bar: [214, 224, 236], speed: [240, 250, 255], line: [84, 94, 110] },      // orange-tinted numbers, silver bars
    papaya: { text: [255, 236, 214], bar: [255, 140, 40], speed: [255, 236, 214], line: [30, 70, 160] },      // McLaren blue lines
    classic: { text: [255, 150, 70], bar: [255, 204, 150], line: [120, 30, 20] },                              // its red needle's colour on the lines
    gold: { text: [252, 232, 180], bar: [236, 192, 84], speed: [255, 240, 200], line: [120, 30, 26] },        // champagne, gold, and its red
    nardo: { text: [255, 230, 120], bar: [186, 192, 198], speed: [255, 226, 90], line: [110, 100, 30] },      // yellow numbers, grey bars
    m: { text: [170, 210, 255], bar: [60, 100, 240], line: [130, 24, 30] },                                  // light blue, dark blue, red
    mblue: { text: [190, 226, 255], bar: [70, 110, 245], speed: [210, 236, 255], line: [24, 50, 140] },
    mred: { text: [180, 220, 255], bar: [255, 120, 110], line: [30, 60, 150] },                                // blue numbers, red bars, dark blue lines
    riviera: { text: [220, 235, 255], bar: [60, 80, 220], line: [120, 24, 28] },
    lemans: { text: [255, 170, 90], bar: [160, 214, 246], speed: [200, 230, 250], line: [40, 96, 140] },      // Gulf: blue bars, orange numbers
    red: { text: [255, 232, 226], bar: [255, 110, 96], speed: [255, 226, 220], line: [20, 100, 44] },         // its green light on the lines
    nightred: { text: [255, 96, 80], bar: [255, 160, 100], line: [116, 34, 30] },                             // red numbers, red-orange bars
    green: { text: [255, 236, 150], bar: [110, 230, 150], speed: [220, 255, 228], line: [30, 100, 60] },      // its yellow light on the numbers
    lime: { text: [255, 240, 160], bar: [176, 255, 0], speed: [236, 255, 190], line: [70, 110, 10] },
    nightgreen: { text: [160, 244, 180], bar: [200, 255, 120], line: [40, 96, 60] },
    violet: { text: [255, 170, 230], bar: [184, 120, 255], speed: [230, 210, 255], line: [80, 40, 150] },      // violet bars, pink numbers
    synth: { text: [150, 236, 255], bar: [160, 110, 255], line: [90, 40, 170] },                              // purple bars and lines, cyan numbers
    royal: { text: [244, 208, 140], bar: [160, 104, 246], speed: [250, 226, 176], line: [120, 72, 32] },        // gold numbers, purple bars, bronze lines
    mono: { bar: [176, 180, 186], line: [120, 30, 30] },                                                      // grey bars, its red on the lines
};
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

/** A set with its gauge palette on. A text or bar colour too near the warning yellow, the red or the warming-up blue is lightened until it isn't. */
function tinted(s) {
    const t = TINT[Object.keys(SCHEMES).find((k) => SCHEMES[k] === s)];
    if (!t) return s;
    const safe = (c) => {
        for (let k = 0.1; k <= 1 && (far(c, s.hot) < 64 || far(c, s.warn) < 64 || far(c, s.cold) < 64); k += 0.1) c = mix(c, WHITE, k);
        return c;
    };
    const o = Object.assign({}, s, t);
    ['text', 'bar'].forEach((n) => { if (t[n]) o[n] = safe(t[n]); });
    return o;
}

function scheme(look, colour, bright, tint) {
    const base = SCHEMES[colour] || SCHEMES[OWN[look]] || SCHEMES.amber, k = (bright || 100) / 100;
    const s = tint ? tinted(base) : base;
    const dim = (c) => c.map((v) => Math.round(v * k)), out = {};
    Object.keys(s).forEach((n) => { const v = s[n]; out[n] = !Array.isArray(v) || n === 'stripe' ? v : Array.isArray(v[0]) ? v.map(dim) : dim(v); });
    return out;
}

/** The turn signals: this bright in every scheme, whatever the brightness is set to. */
const TURN = [40, 255, 100];

module.exports = { TURN, NIGHT, SCHEMES, OWN, MODES, MODE_NAMES, LOOKS, EXTERNAL, PANELS, RIGHTS, SLOTS, SETUPS, COVERS, key, scheme, tinted };

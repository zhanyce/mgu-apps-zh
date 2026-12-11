'use strict';
/**
 * scenes.js - what each light shows at a moment. Pure: a scene and a light in, { rgb, bright } out.
 *
 * A scene: { kind, upper: { rgb, bright }, lower: { rgb, bright }, speed }
 *   solid      upper and lower lights each their own colour (the same colour for both: one colour)
 *   breathing  the colour slowly brighter and dimmer
 *   rainbow    the whole cabin through every colour
 *   fade       slowly from the upper colour to the lower one and back
 *   wave       a band of colour rolling from one side of the cabin to the other (bus by bus)
 *   welcome    a sweep of the colour from the dash to the rear, once (then solid)
 *   pulse      red for 1.5 s, then the colour (Sport)
 * speed: 1 slow, 2 normal, 3 fast.
 *
 * Queensland Motorsport's kinds (qm_cabin.js; this file is the MGU App Kit's Ambient config scenes.js, MIT):
 *   zones      the dash, the doors, the floor (footwells, pockets, handles) and the console each their own colour
 *              (scene.zones: { dash, doors, floor, console }: rgb)
 *   cycle      the cabin stepping through scene.palette (rgb list), one colour every 2.5 s
 *   flash      the colour on and off
 *   police     the driver's side red, the passenger's blue, swapping
 *   candy      Christmas red and white (the easter egg)
 */
const KINDS = ['solid', 'breathing', 'rainbow', 'fade', 'wave'];
const ONCE = { welcome: 2600, pulse: 2000 };
const NAMES = { solid: 'Solid', breathing: 'Breathing', rainbow: 'Rainbow', fade: 'Smooth fade', wave: 'Colour wave', welcome: 'Welcome sweep', pulse: 'Sport pulse' };
const PERIOD = { 1: 1.6, 2: 1, 3: 0.55 };      // x the base time of each animation

function hsv(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}
function hueOf(rgb) {
    const [r, g, b] = rgb.map((x) => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
}
/** A hue picked on the ring: within 5 degrees of red, yellow, green, cyan, blue or magenta, exactly that one (a
 * finger is not that precise, and a little green in a red shows orange on the car's LEDs); others as they are. */
function snapHue(h) {
    const s = (Math.round(h / 60) * 60) % 360;
    return Math.abs(((h - s + 540) % 360) - 180) <= 5 ? s : (h + 360) % 360;
}
/** The < / > buttons: the next multiple of 15 degrees (d +-15), so red, green and blue come up exactly. */
const stepHue = (h, d) => ((Math.round((h + d) / 15) * 15) % 360 + 360) % 360;
const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
const hex = (rgb) => '#' + rgb.map((x) => ('0' + Math.max(0, Math.min(255, x | 0)).toString(16)).slice(-2)).join('');

/** The time a once-only scene lasts (ms), 0 for one that runs on. */
const lasts = (scene) => ONCE[scene && scene.kind] || 0;
/** Whether a scene moves (the lights are written over and over). */
const moves = (scene) => !!scene && scene.kind !== 'solid' && scene.kind !== 'zones';

/* a light's zone, by its name (amb_lin.js PLACES / G11) */
function zoneOf(light) {
    const n = String(light.name || '');
    if (/^Dash/i.test(n)) return 'dash';
    if (/Console|Centre stack|Cupholder|Gear selector|tray/i.test(n)) return 'console';
    if (/Footwell|pocket|handle|seat back|bottom/i.test(n)) return 'floor';
    if (/door|B-pillar|blade|Sunroof/i.test(n)) return 'doors';
    return light.part === 'lower' ? 'floor' : 'doors';
}

/*
 * The decor lights (the strip under each door's accent, the dash decor, the console decor) are upper lights; with the
 * setting decorWith = 'lower' they go with the lower ones, as BMW's own menu has them (a G01: upper = the door lines,
 * lower = decor, footwells, pockets, #140).
 */
let decorLower = false;
function setDecor(v) { decorLower = v === 'lower'; }
const partOf = (light) => (light.part === 'upper' && decorLower && /\bdecor\b/i.test(light.name || '') ? 'lower' : light.part);

/** What a light shows: the scene, the light ({ part, name, y }), t ms since the scene started. */
function lightAt(scene, light, t) {
    const own = scene[partOf(light) === 'upper' ? 'upper' : 'lower'] || scene.upper;
    const base = scene.upper, k = PERIOD[scene.speed] || 1;
    switch (scene.kind) {
    case 'breathing': {
        const f = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / (4000 * k));
        return { rgb: own.rgb, bright: Math.round(own.bright * (0.12 + 0.88 * f)) };
    }
    case 'rainbow':
        return { rgb: hsv((t / (12000 * k) * 360) % 360, 1, 1), bright: base.bright };
    case 'fade': {
        const f = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / (8000 * k));
        return { rgb: mix(scene.upper.rgb, scene.lower.rgb, f), bright: Math.round(scene.upper.bright + (scene.lower.bright - scene.upper.bright) * f) };
    }
    case 'wave': {
        // the base colour's hue, a band 120 degrees wide rolling from one LIN bus to the other (on a G20 the passenger's
        // doors, then the dash and the driver's doors): every light of a bus one colour, so a frame is one write a bus
        // (NAD 0) and the wave stays smooth; a light without a bus (the picture's) by where it sits, front to rear
        const at = typeof light.bus === 'number' ? light.bus * 0.25 : light.y;
        const h = hueOf(base.rgb) + 60 * Math.sin(2 * Math.PI * (t / (5000 * k) - at));
        return { rgb: hsv((h + 360) % 360, 1, 1), bright: base.bright };
    }
    case 'zones': {
        const z = scene.zones && scene.zones[zoneOf(light)];
        return z ? { rgb: z, bright: base.bright } : own;
    }
    case 'cycle': {
        const P = scene.palette && scene.palette.length ? scene.palette : [base.rgb];
        return { rgb: P[Math.floor(t / (2500 * k)) % P.length], bright: base.bright };
    }
    case 'flash':
        // (on and off as a whole frame: every light of a bus is one write, NAD 0)
        return Math.floor(t / (600 * k)) % 2 === 0 ? { rgb: own.rgb, bright: own.bright } : { rgb: own.rgb, bright: 0 };
    case 'police': {
        const ph = Math.floor(t / (900 * k)) % 2, left = (typeof light.x === 'number' ? light.x : 0.5) < 0.5;
        return { rgb: (left ? ph === 0 : ph === 1) ? [254, 0, 0] : [0, 40, 254], bright: base.bright };
    }
    case 'candy': {
        // Christmas (QM's easter egg, 10 s): the whole cabin flashing red / white (every light the same colour: one
        // write a bus a beat, so the beat keeps up), every fourth beat the two sides split red and white; the last
        // 1.5 s a white glow fading down before the light goes back to what it was
        const end = scene.ms || 10000;
        if (t > end - 1500) return { rgb: [254, 254, 254], bright: Math.round(base.bright * Math.max(0.15, (end - t) / 1500)) };
        const beat = Math.floor(t / 650), side = typeof light.bus === 'number' ? light.bus : (light.x < 0.5 ? 0 : 1);
        if (beat % 4 === 3) return { rgb: side ? [254, 0, 0] : [254, 254, 254], bright: base.bright };
        return { rgb: beat % 2 ? [254, 254, 254] : [254, 0, 0], bright: base.bright };
    }
    case 'welcome': {
        // the lights come on from the dash to the rear
        const front = t / ONCE.welcome * 1.4 - 0.2, f = Math.max(0, Math.min(1, (front - light.y) / 0.2));
        return { rgb: own.rgb, bright: Math.round(own.bright * f) };
    }
    case 'pulse': {
        // one long red: the lights are written one after the other, quick flashes would never reach them all
        return t < 1500 ? { rgb: [255, 0, 0], bright: 100 } : own;
    }
    default:
        return own;
    }
}

module.exports = { zoneOf, KINDS, NAMES, lightAt, setDecor, partOf, lasts, moves, hsv, hueOf, snapHue, stepHue, hex, mix };

'use strict';
/**
 * qm_cabin.js - Queensland Motorsport "Cabin light": any colour on the car's ambient light, by zone, still or moving,
 * and boost-reactive.
 *
 * Unlike the boost light (qm_ambient.js: the numbered colours of BMW's menu, through a head unit setter that not
 * every iDrive 8 takes), this drives the ambient light modules themselves: the body controller (BDC) has each light
 * module on its two LIN buses, and a diagnostic write gives one (or every one on a bus) any colour and brightness for
 * up to 254 s, after which the module goes back to the car's own colour by itself. The engine is the MGU App Kit's
 * Ambient config (cauliflowermossgrape/idrive7-apps, MIT, car-tested on a G20): amb_lin.js (the bytes), amb_lights.js
 * (finding the lights, pacing the writes: ~200 ms each through the head unit's gateway, one at a time, a whole bus in
 * one write), amb_scenes.js (what each light shows; QM added zones, cycle, flash and police).
 *
 * Modes (setting cabinMode): off (the car's own light; nothing sent), solid, zones (dash / doors / floor / console),
 * breathing, rainbow, cycle, fade (colour 1 to colour 2), wave, flash, police, boost (colour 1 calm, through orange
 * to red as boost rises, a red flash at the shift point with cabinShift).
 * Data: nothing at all while off. A still colour: two writes, renewed every 40 s. A moving one: a few writes a
 * second while it runs. Held (no writes) while the light show or the fault scan use the same link (hold()).
 * Its own diagnostic link, guarded (qm_guard.js) to reading plus exactly these writes: 2E DA5E / 2E E3D1 with the
 * 7 light bytes (NAD, on, brightness, red, green, blue, seconds).
 *
 *   const cab = new Cabin({ signals, log, settings, data: () => ({ boost, boostMax, rpm, red, demo }) });
 *   cab.status() -> one line for the settings page          cab.hold(key, on)
 */
const { Diag } = require('./kit/diag');
const QMGuard = require('./qm_guard');
const { Lights } = require('./amb_lights');
const S = require('./amb_scenes');

/* the colours offered (red, green, blue; at most FE: FF means "no change" to a light module) */
const PALETTE = [
    ['QM Gold', [254, 170, 10]], ['Red', [254, 0, 0]], ['Orange', [254, 80, 0]], ['Yellow', [254, 220, 0]],
    ['Lime', [140, 254, 0]], ['Green', [0, 220, 40]], ['Cyan', [0, 220, 254]], ['Ice blue', [120, 200, 254]],
    ['Blue', [0, 40, 254]], ['Purple', [130, 0, 254]], ['Pink', [254, 0, 140]], ['White', [254, 254, 254]],
];
const hexOf = (rgb) => '#' + rgb.map((x) => ('0' + x.toString(16)).slice(-2)).join('');
const SWATCH = PALETTE.map((p) => hexOf(p[1]));
/* a colour setting: '1'..'12' (PALETTE) or 'h<degrees>' (any hue, from the colour slider) -> rgb */
const hueRGB = (h) => S.hsv(((h % 360) + 360) % 360, 1, 1).map((x) => Math.min(254, x));
const colourOf = (v, d) => {
    const m = /^h(\d{1,3})$/.exec(String(v));
    if (m) return hueRGB(Number(m[1]));
    const i = (Number(v) || d) - 1; return (PALETTE[i] || PALETTE[d - 1])[1];
};

/** Exactly the light writes (the BDC's ambient modules), at whatever address the body module answers. */
function CABIN_WRITES(target, sid, data) {
    const d = Array.prototype.slice.call(data || []);
    if ((sid & 0xFF) !== 0x2E || d.length !== 9) return false;
    return (d[0] === 0xDA && d[1] === 0x5E) || (d[0] === 0xE3 && d[1] === 0xD1);
}

const isNum = (x) => typeof x === 'number' && isFinite(x);

class Cabin {
    constructor(o) {
        this.signals = o.signals; this.log = o.log; this.settings = o.settings; this.data = o.data || (() => ({}));
        this.lights = null; this.found = false; this.finding = false; this.ours = false;
        this.key = ''; this.boostStep = -1; this.shiftAt = 0; this.wasRed = false;
        this.timer = setInterval(() => { try { this.tick(); } catch (e) { this.log.warn('cabin: ' + (e && e.message || e)); } }, 250);
        if (this.timer.unref) this.timer.unref();
        this.settings.onChange((k) => { if (/^cabin(?!Known|Fails)/.test(k)) { this.key = ''; this.boostStep = -1; this.tick(); } });
        // the Christmas easter egg's lights ready before it is needed: with no lights known yet, find them once, 30 s
        // after the start (reads only), so the red and white starts with the animation, not seconds after it
        const pre = setTimeout(() => {
            const known = this.settings.get('cabinKnown');
            if (this.settings.get('cabinXmas') !== false && !(Array.isArray(known) && known.length)) this.ensure();
        }, 30000);
        if (pre.unref) pre.unref();
    }
    mode() { return this.settings.get('cabinMode') || 'off'; }

    /* the light modules: the link and the lights, made the first time a mode is picked (nothing sent before) */
    ensure() {
        if (this.lights || this.starting) return;
        // the diagnostic link opened first (its proxy: init), then the lights on it
        this.starting = true;
        const d = new Diag(this.signals, this.log);
        QMGuard.guard(d, this.log, CABIN_WRITES);
        d.init().then(() => { this.starting = false; this._lightsOn(d); }, (e) => { this.starting = false; this.log.warn('cabin: link: ' + (e && e.message || e)); });
    }
    _lightsOn(d) {
        const known = this.settings.get('cabinKnown'), fails = Number(this.settings.get('cabinFails')) || 0;
        this.lights = new Lights({ diag: d, log: this.log, known: Array.isArray(known) ? known : null, writeFirst: fails >= 2 });
        this.lights.on('found', (l) => {
            this.found = true;
            try { this.settings.set('cabinKnown', l.map((x) => ({ bus: x.bus, nad: x.nad, loc: x.loc, name: x.name, part: x.part, x: x.x, y: x.y, blind: !!x.blind }))); } catch (e) { /* kept for this run */ }
        });
        // lights known from an earlier start: used at once (a colour goes out straight away), read again later, as
        // the reads hold the gateway for seconds; none known yet: read now
        const go = () => { this.finding = true; this.lights.find().then((l) => {
            this.finding = false;
            const n = (l && l.length) || 0;
            this.settings.set('cabinFails', n ? 0 : fails + 1);
            this.log.info('cabin: ' + n + ' light modules');
            this.key = ''; this.tick();
        }, (e) => { this.finding = false; this.log.warn('cabin: find: ' + (e && e.message || e)); }); };
        if (Array.isArray(known) && known.length) setTimeout(go, 15000); else go();
        this.key = ''; this.tick();          // (known lights: the colour asked for goes out now)
    }

    /* the scene the settings ask for (boost: the colour for the boost now), and its key (a new scene only when it changes) */
    scene(s) {
        const m = this.mode(), g = (k, d) => colourOf(this.settings.get(k), d);
        const bright = Math.max(10, Math.min(100, Number(this.settings.get('cabinBright')) || 100));
        const sp = { slow: 1, normal: 2, fast: 3 }[this.settings.get('cabinSpeed')] || 2;
        const c1 = g('cabinColour', 1), c2 = g('cabinColour2', 9);
        const sc = { kind: m, upper: { rgb: c1, bright }, lower: { rgb: c2, bright }, speed: sp };
        if (m === 'solid') sc.lower = sc.upper;
        if (m === 'zones') sc.zones = { dash: g('cabinDash', 1), doors: g('cabinDoors', 9), floor: g('cabinFloor', 2), console: g('cabinConsole', 7) };
        if (m === 'cycle') sc.palette = PALETTE.map((p) => p[1]);
        if (m === 'boost') {
            // calm: colour 1; boost from 30 % of the gauge: towards orange, red from 85 % (6 steps: a write only on a step)
            const f = isNum(s.boost) ? s.boost / (s.boostMax || 37) : 0, step = Math.max(0, Math.min(5, Math.floor((f - 0.3) / 0.11) + 1));
            const to = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
            const rgb = step <= 0 ? c1 : step < 4 ? to(c1, [254, 80, 0], step / 3) : to([254, 80, 0], [254, 0, 0], (step - 3) / 2);
            sc.kind = 'solid'; sc.upper = sc.lower = { rgb, bright };
            this.boostStep = step;
            return { sc, key: 'boost|' + step + '|' + rgb.join(',') + '|' + bright };
        }
        return { sc, key: JSON.stringify(sc) };
    }

    /** The Christmas easter egg: red and white for ms (whatever the mode, unless cabinXmas is off), then back. */
    xmas(ms) {
        if (this.settings.get('cabinXmas') === false) return;
        this.ensure();
        this.xmasUntil = Date.now() + (ms || 10000);
        this.key = ''; this.tick();
    }

    tick() {
        require('./amb_lin').setOrder(this.settings.get('cabinOrder'));     // (red showing as blue: 'bgr')
        if (this.xmasUntil) {
            if (Date.now() < this.xmasUntil) {
                if (this.key !== 'xmas' && this.lights) {
                    const b = Math.max(10, Math.min(100, Number(this.settings.get('cabinBright')) || 100));
                    this.key = 'xmas'; this.ours = true;
                    this.lights.show({ kind: 'candy', ms: Math.max(2000, this.xmasUntil - Date.now()), upper: { rgb: [254, 0, 0], bright: b }, lower: { rgb: [254, 254, 254], bright: b }, speed: 2 });
                }
                return;
            }
            this.xmasUntil = 0; this.key = '';
            if (this.mode() === 'off' && this.lights) { this.lights.carColour(); this.ours = false; this.log.info('cabin: christmas over, the car\'s own light back'); return; }
        }
        const m = this.mode();
        if (m === 'off') {
            if (this.ours && this.lights) { this.lights.carColour(); this.ours = false; this.key = ''; this.log.info('cabin: the car\'s own light back'); }
            return;
        }
        this.ensure();
        if (!this.lights) return;                    // (the link still opening)
        const s = this.data() || {};
        if (s.demo) return;
        const { sc, key } = this.scene(s);
        if (key !== this.key) { this.key = key; this.lights.show(sc); this.ours = true; }
        // boost mode: a red flash at the shift point (once a pull, at most every 3 s)
        if (m === 'boost' && this.settings.get('cabinShift') !== false && isNum(s.rpm) && isNum(s.red)) {
            const red = s.rpm >= s.red;
            if (red && !this.wasRed && Date.now() - this.shiftAt > 3000) { this.shiftAt = Date.now(); this.lights.flash([254, 0, 0], 700); }
            this.wasRed = red;
        }
    }

    /** Hold the writes (key: who asks) while something else uses the body controller's link; only a change is passed on. */
    hold(key, on) {
        this._held = this._held || {};
        if (!this.lights || !!this._held[key] === !!on) return;
        this._held[key] = !!on;
        const r = this.lights.hold(key, !!on);
        if (r && r.catch) r.catch(() => { /* resolved either way */ });
    }

    status() {
        const m = this.mode();
        if (m === 'off') return 'Off: the car\'s own ambient light';
        if (!this.lights || this.finding) return this.starting ? 'Opening the link to the body controller...' : 'Finding the light modules (a few seconds)...';
        const L = this.lights, n = L.lights.length;
        if (!n) return 'No light modules answered: tap Look again in a minute';
        if (L.held) return 'Paused while the light show or the fault scan use the link';
        return n + (L.blind ? ' light groups' : ' light modules') + ' · ' + (S.moves(L.scene) ? 'moving, ' + L.rate.toFixed(1) + ' writes/s' : 'still colour (renewed every 40 s)');
    }
    /**
     * The light modules found (the live list, else the one kept from the last drive): [{ bus, nad, loc, name, part }].
     * Shown on the settings page, so an owner can tell us what their car has (an XM's roof lights, a code QM has no
     * name for yet).
     */
    /** What the body module answered this start (amb_lights probeLines), for the Lights found card. */
    probeLines() { return this.lights && this.lights.probeLines ? this.lights.probeLines() : []; }
    foundList() {
        const live = this.lights && this.lights.lights;
        if (live && live.length) return live;
        const k = this.settings.get('cabinKnown');
        return Array.isArray(k) ? k : [];
    }
    lookAgain() { if (this.lights && !this.finding) { this.finding = true; this.lights.find({ force: true }).then(() => { this.finding = false; this.key = ''; }, () => { this.finding = false; }); } }
    stop() { clearInterval(this.timer); if (this.lights) { if (this.ours) this.lights.carColour(); this.lights.stop(); } }
}

module.exports = { Cabin, PALETTE, SWATCH, CABIN_WRITES, colourOf, hueRGB, hexOf };

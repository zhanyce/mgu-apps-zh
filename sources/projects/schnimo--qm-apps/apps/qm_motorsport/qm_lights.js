'use strict';
/**
 * qm_lights.js - the Queensland Motorsport LIGHTS page: the car's own outside lights flashed for meets and videos.
 * FOR PRIVATE PROPERTY ONLY: hidden behind its setting (lightsEnable, off by default) and only while parked.
 *
 * The lamp control is the MGU App Kit's Ambient config strobe (MIT, cauliflowermossgrape/idrive7-apps, strobe.js and
 * lamps.js unchanged): the body controller's own light functions (LEUCHTEN_FUNKTION 2E D542, BDC / BDC_G11 / BDC_G05:
 * each flash at most 150 ms, switched off by the car itself, so nothing stays on if the app stops), else the LED
 * headlight units' channels (never above the car's own lamp test current, an LED temperature stop) or the body
 * controller's lamp outputs. At most 30 s a press, then a rest, at most 2 minutes in any 10.
 *
 *   Police · Strobe · In turn : the strobe patterns      Light show : every outside light in turn, 15 s
 *   Stealth : the LED headlights dark while parked (FLM01 / FLE headlights), handed back at the end or on Stop
 *
 * Its own diagnostic link, guarded (qm_guard.js) to reading plus exactly the requests strobe.js / lamps.js send
 * (LIGHT_WRITES below), opened when the page is first used with the setting on.
 */
const { Lamps, FNS } = require('./lamps');
const { F, PROBE } = require('./strobe');
const PROBE_NAMES = PROBE.map((n) => 'fn' + ('0' + n.toString(16).toUpperCase()).slice(-2));
const HAZARD_DEFAULT = 0x12;
// (1.0.4: a new key, so a pick saved by a late tap in 1.0.1-1.0.3 (the next number) is dropped and 0x12 counts again)
const HAZARD_KEY = 'hazardFnPick';
const GRACE_MS = 1500;      // a tap this soon after the next number starts still picks the one before (reaction time)
const hx2 = (n) => ('0' + n.toString(16).toUpperCase()).slice(-2);
const FN_NAME = { high: 'HIGH BEAM', cornL: 'CORNER LIGHT L', cornR: 'CORNER LIGHT R', fog: 'FRONT FOG', indL: 'INDICATOR L', indR: 'INDICATOR R',
    parkL: 'PARK LIGHT L', parkR: 'PARK LIGHT R', brake: 'BRAKE LIGHTS', reverse: 'REVERSE', rearFog: 'REAR FOG' };
const { Diag } = require('./kit/diag');
const QMGuard = require('./qm_guard');

const GOLD = '#f5b814', CREAM = '#f4f0e6', DIM = '#9ea2a9', RED = '#e5172f', ORANGE = '#ff7a1a', GREEN = '#3ddc84';
const BDC = 0x40, HEADS = [0x43, 0x44];

/** Exactly the writes the lamp control sends; anything else stays refused (qm_guard). */
function LIGHT_WRITES(target, sid, data) {
    const t = target & 0xFF, s = sid & 0xFF, d = Array.prototype.slice.call(data || []);
    const starts = (a) => a.every((b, i) => d[i] === b);
    if (s === 0x10) return (t === BDC || HEADS.indexOf(t) >= 0) && d.length === 1 && (d[0] === 0x01 || d[0] === 0x03);
    if (s === 0x3E) return (t === BDC || HEADS.indexOf(t) >= 0) && d.length === 1 && d[0] === 0x00;
    if (t === BDC) {
        if (s === 0x2E) return (starts([0xD5, 0x42]) && d.length === 6) || starts([0x45, 0x30]);      // a light function / the disco job
        if (s === 0x2F) return starts([0x45, 0x01]) || starts([0xE3, 0xB5]);                          // a lamp output on / off / back
        return false;
    }
    if (HEADS.indexOf(t) >= 0 && s === 0x31) {
        return starts([0x01, 0x30, 0x00]) || starts([0x01, 0xA5, 0x43, 0xFF]) || starts([0x01, 0xA5, 0x4B]) || starts([0x02, 0x30, 0x00]);
    }
    return false;
}

class Lights {
    constructor(o) {
        this.signals = o.signals; this.log = o.log; this.settings = o.settings; this.parked = o.parked; this.stopped = o.stopped || (() => false);
        this.lamps = null; this.finding = false; this.found = false; this.err = '';
        this.probing = false; this.lastProbe = null;
        // the car's own hazard function: 0x12 (found on a G8x BDC, Dec 2026), or the one picked with FIND HAZARDS;
        // a car that refuses it falls back to both indicators (lamps.js)
        const hz = +this.settings.get(HAZARD_KEY);
        F.hazard = PROBE.indexOf(hz) >= 0 ? hz : HAZARD_DEFAULT;
    }
    /** The car's own hazard function number, once found (null: two indicator functions, which go left then right). */
    get hazardFn() { return F.hazard || null; }
    /** One step of hazards: the car's own function once found, else both indicators. */
    hazardStep() { return F.hazard ? ['hazard'] : ['indL', 'indR']; }
    /**
     * FIND HAZARDS: the light function numbers the known table leaves out, one at a time (3 flashes each, a pause),
     * the number on screen; the ones the car refuses are skipped. The driver taps HAZARDS = <number> when both
     * indicators flash together, and the light show uses it from then on.
     */
    findHazards() {
        if (!this.lamps || this.lamps.running) return;
        const seq = [];
        PROBE_NAMES.forEach((f) => { seq.push([f], [f], [f], [], [], []); });      // 3 flashes, then a pause before the next number
        this.probing = true; this.lastProbe = null;
        this.lamps.play(seq, { beatMs: 450, loops: 1, skip: true }).catch((e) => this.log.warn('lights: ' + e)).then(() => { this.probing = false; });
    }
    /**
     * The number FIND HAZARDS is on now: { n, i, refused, pick }, or null; remembered 3 s for a late tap. pick: the
     * number the HAZARDS = button saves: the one before for the first GRACE_MS of a new number (a tap a moment late
     * still saves the number that flashed), refused numbers never.
     */
    probingNow() {
        const now = Date.now();
        if (this.probing && this.lamps && this.lamps.running === 'sequence' && this.lamps.beat != null) {
            const i = Math.floor(this.lamps.beat / 6), name = PROBE_NAMES[i];
            if (name) {
                const refused = !!(this.lamps.refused && this.lamps.refused[name]);
                if (!this.lastProbe || this.lastProbe.i !== i) {
                    const prev = this.lastProbe && !this.lastProbe.refused ? this.lastProbe.n : null;
                    this.lastProbe = { n: PROBE[i], i, refused, since: now, prev };
                }
                this.lastProbe.refused = refused; this.lastProbe.at = now;
            }
        }
        const p = this.lastProbe;
        if (!p || now - p.at >= 3000) return null;
        p.pick = now - p.since < GRACE_MS && p.prev != null ? p.prev : p.refused ? null : p.n;
        return p;
    }
    pickHazard(n) {
        if (PROBE.indexOf(n) < 0) return;
        F.hazard = n; this.settings.set(HAZARD_KEY, n);
        this.log.info('lights: hazards are light function 0x' + hx2(n));
        this.stop();
    }
    enabled() { return this.settings.get('lightsEnable') === true; }
    /** null: may run; else why not (strobe.js asks before and during each run) */
    gate() {
        if (!this.enabled()) return 'switched off in Settings';
        if (this.stopped()) return 'Stop all is on';
        const p = this.parked();
        return p === true ? null : p === false ? 'only while parked' : 'speed not known yet';
    }
    get running() { return this.lamps ? this.lamps.running : null; }
    get note() { return this.lamps ? this.lamps.note : null; }
    async ensure() {
        if (this.finding || !this.enabled()) return;
        // (1.0.5) found nothing (or the link failed): asked again on the next visit after 15 s, not never; a car
        // asked while the transport was busy at the head unit's start, or held by the sleep guard, stayed on
        // "No lamp control answered" until the app restarted
        if (this.lamps && this.lamps.kind) return;
        if ((this.lamps || this.err) && Date.now() - (this.lastFind || 0) < 15000) return;
        this.lamps = null; this.err = ''; this.found = false; this.lastFind = Date.now();
        this.finding = true;
        try {
            // one link for every attempt (a retry asks again over it, no second subscription)
            if (!this.diag) {
                const nd = new Diag(this.signals, this.log);
                QMGuard.guard(nd, this.log, LIGHT_WRITES);
                await nd.init();
                this.diag = nd;
            }
            const d = this.diag;
            this.lamps = new Lamps({ diag: d, log: this.log, allowed: () => this.gate() });
            await this.lamps.find();
            try { await this.lamps.findHeads(); } catch (e) { this.log.warn('lights: heads: ' + e); }
            this.found = true;
            this.log.info('lights: ' + (this.lamps.kindName || this.lamps.kind || 'nothing found'));
        } catch (e) { this.err = String(e.message || e); this.log.warn('lights: ' + this.err); }
        this.finding = false;
    }
    /**
     * Police, In turn and the light show play as sequences on the body controller's own light functions (the same
     * way as Light Music, which works on the cars tested): only the 11 lights a car switches, no headlight units
     * held and no emergency-stop signal, which some body controllers refuse. Strobe stays as it was (it works).
     * A car without the light functions (kind not 'fn') keeps the kit's headlight-channel strobe and show.
     */
    _seq(seq, beatMs, loops) { this.lamps.play(seq, { beatMs, loops }).catch((e) => this.log.warn('lights: ' + e)); }
    strobe(pattern) {
        if (!this.lamps || this.lamps.running) return;
        if (this.lamps.kind === 'fn' && pattern === 'police')
            return this._seq([['cornL'], [], ['cornL'], [], ['cornL'], [], ['cornR'], [], ['cornR'], [], ['cornR'], [], ['high'], [], ['high'], []], 150, 10);
        if (this.lamps.kind === 'fn' && pattern === 'alternate')
            return this._seq([['indL', 'cornL'], [], ['indR', 'cornR'], []], 250, 10);
        this.lamps.start({ pattern, lights: 'all', rate: 'fast' }).catch((e) => this.log.warn('lights: ' + e));
    }
    show() {
        if (!this.lamps || this.lamps.running) return;
        if (this.lamps.kind !== 'fn') { this.lamps.show({ rate: 'normal' }).catch((e) => this.log.warn('lights: ' + e)); return; }
        const one = ['high', 'cornL', 'cornR', 'fog', 'indL', 'indR', 'parkL', 'parkR', 'brake', 'reverse', 'rearFog'];
        const seq = [];
        one.forEach((f) => seq.push([f]));                                                     // chase front to back
        one.slice().reverse().forEach((f) => seq.push([f]));                                  // and back
        for (let i = 0; i < 4; i++) seq.push(['indL', 'parkL'], ['indR', 'parkR']);             // left right
        for (let i = 0; i < 6; i++) seq.push(['high'], []);                                    // strobe
        seq.push(['brake', 'rearFog'], [], ['brake', 'rearFog'], [], ['high', 'fog'], []);     // finale
        this._seq(seq, 200, 1);
    }
    /**
     * Aeroplane: random lights flashing, plane style: a double strobe of the high beam every few steps and one or
     * two random lights between, a new random pattern each press (played as a sequence: the body controller only).
     */
    aeroplane() {
        if (!this.lamps || this.lamps.running) return;
        const ALL = ['cornL', 'cornR', 'fog', 'indL', 'indR', 'parkL', 'parkR', 'brake', 'reverse', 'rearFog'];
        const pick = () => ALL[Math.floor(Math.random() * ALL.length)];
        const seq = [];
        for (let i = 0; i < 32; i++) {
            if (i % 8 === 0 || i % 8 === 2) seq.push(['high']);                      // the double strobe
            else if (Math.random() < 0.75) seq.push(Math.random() < 0.35 ? [pick(), pick()].filter((v, k, a) => a.indexOf(v) === k) : [pick()]);
            else seq.push([]);
        }
        this.lamps.play(seq, { beatMs: 180, loops: 5 }).catch((e) => this.log.warn('lights: ' + e));
    }
    /** Slow hazard: the hazards blink once (400 ms), off 3 s, blink again, for the 30 s of a press. */
    slowHazard() {
        if (!this.lamps || this.lamps.running) return;
        this.lamps.play([this.hazardStep(), [], [], []], { beatMs: 850, loops: 10, flashMs: 400 }).catch((e) => this.log.warn('lights: ' + e));
    }
    stealth() { if (this.lamps && !this.lamps.running) this.lamps.stealth({}).catch((e) => this.log.warn('lights: ' + e)); }
    stop() { if (this.lamps) this.lamps.stop(); }
    /** Why the lights must wait now (the rest after a run, or the flashing budget), or null. */
    /** The rest and the flashing budget from the settings (lightsRest, lightsBudget), put on the lamp control. */
    _limits() {
        if (!this.lamps) return;
        const r = this.settings.get('lightsRest'), b = +this.settings.get('lightsBudget') || 2;
        this.lamps.restMax = r === 'short' ? 10000 : r === 'medium' ? 20000 : 0;
        this.lamps.budgetMs = Math.max(1, Math.min(5, b)) * 60000;
    }
    resting() {
        this._limits();
        const r = this.lamps && !this.lamps.running && typeof this.lamps._resting === 'function' ? this.lamps._resting() : null;
        if (!r) return null;
        // short, to fit the panel: 'cooling down 22 s' after a run; 'cooling down 3 min' after 2 min of flashing in 10
        const sec = /rest (\d+) s more/.exec(r), min = /rest (\d+) min/.exec(r);
        return 'cooling down ' + (sec ? sec[1] + ' s' : min ? min[1] + ' min' : '');
    }
    /**
     * Test each light: every light the body controller switches, one at a time (a flash a second, a gap between),
     * its name on the screen, so the driver sees which ones this car really flashes. A refusal stops it with the
     * light it stopped at.
     */
    testLights() {
        if (!this.lamps || this.lamps.running) return;
        const seq = [];
        FNS.forEach((f) => { seq.push([f], [f], []); });
        this.testing = true;
        this.lamps.play(seq, { beatMs: 400, loops: 1 }).catch((e) => this.log.warn('lights: ' + e)).then(() => { this.testing = false; });
    }
    /** The light the test is on now (its name), or null. */
    testingNow() {
        if (!this.testing || !this.lamps || this.lamps.running !== 'sequence' || this.lamps.beat == null) return null;
        const i = Math.floor(this.lamps.beat / 3);
        return FN_NAME[FNS[i]] + '  (' + (i + 1) + ' of ' + FNS.length + ')';
    }
    stealthOk() { return !!(this.lamps && (this.lamps.headKind === 'flm' || this.lamps.headKind === 'fle')); }
}

/* ---------------- the page ---------------- */
let OFFX = 0;
function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function button(cv, x, y, w, h, text, fill, tc, run, key, size) {
    const s = h * 0.25;
    cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], fill);
    cv.text(text, x + w / 2 + s / 2, y + h / 2 + 7, size || 20, tc, { align: 'center', font: 'bold', spacing: 0.15 });
    if (run && typeof cv.target === 'function') cv.target(x + OFFX, y, w + s, h, run, key, 6, s);
}

function drawLights(cv, t, G, L, lay) {
    lay = lay || {};
    OFFX = lay.offX || 0;
    const W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8;
    const lx = 24, lw = 520, rx = lx + lw + 24, rw = W - 24 - rx;
    panel(cv, lx, top, lw, bot - top);
    cv.text('LIGHT SHOW', lx + 26, top + 44, 28, CREAM, { font: 'bold', spacing: 0.1 });
    cv.text('PRIVATE PROPERTY ONLY', lx + 26, top + 76, 16, ORANGE, { font: 'bold', spacing: 0.3 });
    const lines = ['Illegal on public roads.', 'Parked only, someone in the car.', '30 s max a press, then a rest.', 'The car switches each light off itself:', 'nothing stays on.'];
    lines.forEach((l, i) => cv.text(l, lx + 26, top + 116 + i * 24, 17, '#cfcbc2'));
    const why = L.gate(), run = L.running, rest = L.resting(), testNow = L.testingNow(), probe = L.probingNow();
    let state, sc;
    if (!L.enabled()) { state = 'Switch on in Settings: Light show'; sc = DIM; }
    else if (L.finding) { state = 'Finding the lamp control...'; sc = GOLD; }
    else if (L.err) { state = 'Lamp control not reached: ' + L.err; sc = ORANGE; }
    else if (L.found && !(L.lamps && L.lamps.kind)) { state = 'No lamp control answered on this car'; sc = ORANGE; }
    else if (testNow) { state = 'Testing: ' + testNow; sc = GOLD; }
    else if (L.probing && probe) { state = 'Function ' + hx2(probe.n) + (probe.refused ? ' · not on this car' : '') + '  (' + (probe.i + 1) + ' of ' + PROBE.length + ')'; sc = GOLD; }
    else if (run) { state = (run === 'show' ? 'Light show' : run === 'stealth' ? 'Stealth' : run === 'sequence' ? 'Sequence' : 'Strobe') + ' running'; sc = GREEN; }
    else if (why) { state = 'Ready when ' + why.replace('only while parked', 'parked'); sc = ORANGE; }
    else if (rest) { state = 'Lights ' + rest; sc = ORANGE; }
    else { state = 'Ready · ' + (L.lamps.kindName || L.lamps.kind); sc = GREEN; }
    cv.fillRect(lx + 26, bot - 92, lw - 52, 2, '#26292f');
    cv.circle(lx + 36, bot - 58, 7, sc);
    let st1 = state; while (st1.length > 8 && cv.textWidth(st1, 16, { font: 'bold' }) > lw - 78) st1 = st1.slice(0, -4) + '...';
    cv.text(st1, lx + 52, bot - 52, 16, sc === DIM ? DIM : CREAM, { font: 'bold' });
    if (L.note) cv.text(String(L.note).slice(0, 60), lx + 26, bot - 24, 15, /refused|not started|stopped:/i.test(String(L.note)) ? ORANGE : DIM);
    // test each light (the body controller's light functions): which ones this car really flashes
    const fnOk1 = L.lamps && L.lamps.kind === 'fn', canT = L.enabled() && fnOk1 && !why && !rest && !run;
    const hw = (lw - 52 - 18 - 14) / 2 - 7;
    button(cv, lx + 26, bot - 168, hw, 54, testNow ? 'TESTING...' : 'TEST LIGHTS', canT ? '#1e2126' : '#17191c', canT || testNow ? CREAM : '#4a4e55', canT ? () => L.testLights() : null, 'lt.test', 17);
    // FIND HAZARDS: while it runs (and 3 s after a number), the button saves the number on screen as the hazards
    const pick = probe ? probe.pick : null;
    if (pick != null) button(cv, lx + 26 + hw + 28, bot - 168, hw, 54, 'HAZARDS = ' + hx2(pick), GOLD, '#111111', () => L.pickHazard(pick), 'lt.hz', 17);
    else button(cv, lx + 26 + hw + 28, bot - 168, hw, 54, L.probing ? 'FINDING...' : 'FIND HAZARDS', canT ? '#1e2126' : '#17191c', canT || L.probing ? CREAM : '#4a4e55', canT ? () => L.findHazards() : null, 'lt.find', 17);
    cv.text(L.probing ? 'Tap HAZARDS = when both indicators flash together' : L.hazardFn ? 'Hazards: the car\'s own (function ' + hx2(L.hazardFn) + ')' : 'Hazards: not found yet (left, right)', lx + 26, bot - 180, 13, L.probing || !L.hazardFn ? DIM : GREEN);

    panel(cv, rx, top, rw, bot - top);
    const can = L.enabled() && L.lamps && L.lamps.kind && !why && !rest;
    const go = (k, fn) => (can && !run ? fn : null);
    const bw = (rw - 48 - 3 * 18) / 4, bh = 88, by = top + 60, fnOk0 = L.lamps && L.lamps.kind === 'fn';
    [['POLICE', 'police', () => L.strobe('police')], ['STROBE', 'both', () => L.strobe('both')], ['IN TURN', 'alternate', () => L.strobe('alternate')], ['SLOW HAZARD', 'hazard', () => L.slowHazard(), true]].forEach((b, i) => {
        const ok = can && !run && (!b[3] || fnOk0);
        button(cv, rx + 24 + i * (bw + 18), by, bw, bh, b[0], ok ? '#1e2126' : '#17191c', ok ? CREAM : '#4a4e55', b[3] && !fnOk0 ? null : go(b[1], b[2]), 'lt.' + b[1], 21);
    });
    const by2 = by + bh + 22, bw2 = (rw - 48 - 2 * 18) / 3;
    button(cv, rx + 24, by2, bw2, bh, 'LIGHT SHOW · 15 S', can && !run ? GOLD : '#17191c', can && !run ? '#111111' : '#4a4e55', go('show', () => L.show()), 'lt.show', 22);
    const fnOk = L.lamps && L.lamps.kind === 'fn';
    button(cv, rx + 24 + bw2 + 18, by2, bw2, bh, 'AEROPLANE', can && !run && fnOk ? '#1e2126' : '#17191c', can && !run && fnOk ? CREAM : '#4a4e55', fnOk ? go('plane', () => L.aeroplane()) : null, 'lt.plane', 22);
    const st = L.stealthOk();
    button(cv, rx + 24 + 2 * (bw2 + 18), by2, bw2, bh, 'STEALTH', can && !run && st ? '#1e2126' : '#17191c', can && !run && st ? CREAM : '#4a4e55', st ? go('stealth', () => L.stealth()) : null, 'lt.stealth', 22);
    if (L.lamps && L.lamps.kind && !st) cv.text('Stealth needs FLM01 / FLE LED headlights', rx + 24 + 2 * (bw2 + 18) + bw2 / 2, by2 + bh + 22, 13, DIM, { align: 'center' });
    if (L.lamps && L.lamps.kind && !fnOk) cv.text('Aeroplane / slow hazard need the body controller\'s light functions', rx + 24 + bw2 + 18 + bw2 / 2, by2 + bh + 22, 13, DIM, { align: 'center' });
    // STOP, always there while something runs
    const sy = bot - 100;
    button(cv, rx + 24, sy, rw - 48 - 22, 74, run ? 'STOP' : 'STOP (nothing running)', run ? RED : '#17191c', run ? '#ffffff' : '#4a4e55', run ? () => L.stop() : null, 'lt.stop', 26);
}

module.exports = { Lights, drawLights, LIGHT_WRITES };

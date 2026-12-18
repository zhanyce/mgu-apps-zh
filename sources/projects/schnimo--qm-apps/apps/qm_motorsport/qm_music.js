'use strict';
/**
 * qm_music.js - the Queensland Motorsport LIGHT MUSIC page: your own light show on a beat grid, played in time
 * with a song's tempo. FOR PRIVATE PROPERTY ONLY, parked (the same gate as the LIGHTS tab, qm_lights.js).
 *
 *   The grid : the car's lights (rows) x 16 steps (columns); tap a square to light that light on that step.
 *   Tempo    : BPM with - / +, or TAP along with the song (the average of the last taps); a step is a beat, or half a
 *              beat (1/8). The app can't hear the music: set the tempo, start the song and PLAY together.
 *   Six slots: start as the kit's six sequences; FILL makes one from the kit's effects (Wig-Wag, Chase, Knight Rider
 *              ...); CLEAR empties it. Saved in <dataDir>/lightmusic.json.
 * Played by the kit's lamps.js (MIT): each step the body controller's own light functions (switched off by the car),
 * at most 30 s a run, then a rest; the car takes about 5 light switches a second, so a busy step can run long.
 * The sequences and effects are the kit's presets.js (MIT, from Exterior Lights by Paget96, PR #254).
 */
const fs = require('fs');
const path = require('path');
const QMSave = require('./qm_save');      // files kept whole through a power cut
const P = require('./presets');
const { F } = require('./strobe');

const GOLD = '#f5b814', CREAM = '#f4f0e6', DIM = '#9ea2a9', RED = '#e5172f', ORANGE = '#ff7a1a', GREEN = '#3ddc84';
const SHORT = { high: 'HIGH BEAM', cornL: 'CORNER L', cornR: 'CORNER R', fog: 'FOG', indL: 'INDICATOR L', indR: 'INDICATOR R', hazard: 'HAZARDS',
    parkL: 'PARK L', parkR: 'PARK R', brake: 'BRAKE', reverse: 'REVERSE', rearFog: 'REAR FOG' };
const ROWC = { high: '#f4f0e6', cornL: '#f4f0e6', cornR: '#f4f0e6', fog: '#f4f0e6', indL: '#ff9a2e', indR: '#ff9a2e', hazard: '#ff9a2e', parkL: '#f4f0e6', parkR: '#f4f0e6',
    brake: '#ff3b3b', reverse: '#f4f0e6', rearFog: '#ff3b3b' };

class Music {
    constructor(o) {
        this.lights = o.lights; this.log = o.log; this.file = path.join(o.dataDir, 'lightmusic.json');
        this.slots = P.load(path.join(o.dataDir, 'lightmusic-presets.json'));
        this.bpm = this.slots.map((s) => Math.round(60000 / s.beatMs));
        this.half = this.slots.map(() => false);
        try {
            const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            if (Array.isArray(d.slots)) this.slots = P.DEFAULTS.map((def, i) => (d.slots[i] ? { name: d.slots[i].name || def.name, beatMs: def.beatMs, beats: P.clean(d.slots[i], def).beats } : P.clean(null, def)));
            if (Array.isArray(d.bpm)) d.bpm.forEach((b, i) => { if (b >= 40 && b <= 400) this.bpm[i] = b; });
            if (Array.isArray(d.half)) d.half.forEach((h, i) => { this.half[i] = !!h; });
        } catch (e) { /* the starting sequences */ }
        this.sel = 0; this.taps = []; this.effect = -1;
    }
    save() {
        try { QMSave.write(this.file, JSON.stringify({ slots: this.slots.map((s) => ({ name: s.name, beats: s.beats })), bpm: this.bpm, half: this.half })); }
        catch (e) { this.log.warn('music: save: ' + e); }
    }
    get slot() { return this.slots[this.sel]; }
    stepMs() { return Math.round(60000 / this.bpm[this.sel] / (this.half[this.sel] ? 2 : 1)); }
    toggle(beat, fn) { if (this.playing()) return; P.toggle(this.slot, beat, fn); this.save(); }
    setBpm(b) { this.bpm[this.sel] = Math.max(40, Math.min(400, Math.round(b))); this.save(); }
    tap() {
        const now = Date.now();
        if (this.taps.length && now - this.taps[this.taps.length - 1] > 2000) this.taps = [];
        this.taps.push(now);
        this.taps = this.taps.slice(-6);
        if (this.taps.length >= 3) {
            const iv = []; for (let i = 1; i < this.taps.length; i++) iv.push(this.taps[i] - this.taps[i - 1]);
            this.setBpm(60000 / (iv.reduce((a, b) => a + b, 0) / iv.length));
        }
    }
    fill() {
        if (this.playing()) return;
        this.effect = (this.effect + 1) % P.EFFECTS.length;
        P.fill(this.slot, P.EFFECTS[this.effect][0]);
        this.save();
    }
    clear() { if (this.playing()) return; this.slot.beats = this.slot.beats.map(() => []); this.slot.name = 'My show ' + (this.sel + 1); this.save(); }
    playing() { return this.lights.running === 'sequence'; }
    play() {
        const L = this.lights;
        if (!L.lamps || L.running) return;
        const ms = this.stepMs(), beatMs = Math.max(150, Math.min(1000, ms));
        const loops = Math.max(1, Math.min(10, Math.ceil(30000 / (P.BEATS * beatMs))));
        L.lamps.play(P.expand(this.slot.beats, !!F.hazard), { beatMs, loops }).catch((e) => this.log.warn('music: ' + e));
    }
}

/* ---------------- the page ---------------- */
let OFFX = 0;
const target = (cv, x, y, w, h, run, key, r, sl) => { if (run && typeof cv.target === 'function') cv.target(x + OFFX, y, w, h, run, key, r == null ? 6 : r, sl); };
function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function button(cv, x, y, w, h, text, fill, tc, run, key, size) {
    const s = h * 0.25;
    cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], fill);
    cv.text(text, x + w / 2 + s / 2, y + h / 2 + 7, size || 18, tc, { align: 'center', font: 'bold', spacing: 0.15 });
    target(cv, x, y, w + s, h, run, key, 6, s);
}

function drawMusic(cv, t, G, M, lay) {
    lay = lay || {};
    OFFX = lay.offX || 0;
    const L = M.lights, W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8;
    const why = L.gate(), rest = L.resting(), ready = L.enabled() && L.lamps && L.lamps.kind === 'fn' && !why && !rest, playing = M.playing(), busy = !!L.running;

    /* ---- left: the six shows, fill / clear, the state ---- */
    const lx = 24, lw = 330;
    panel(cv, lx, top, lw, bot - top);
    cv.text('LIGHT MUSIC', lx + 24, top + 42, 26, CREAM, { font: 'bold', spacing: 0.1 });
    cv.text('PRIVATE PROPERTY ONLY', lx + 24, top + 68, 14, ORANGE, { font: 'bold', spacing: 0.3 });
    const sh = 38;
    M.slots.forEach((s, i) => {
        const y = top + 86 + i * (sh + 6), on = i === M.sel;
        cv.fillRect(lx + 20, y, lw - 40, sh, on ? '#2e2509' : '#1a1d21');
        cv.fillRect(lx + 20, y, 4, sh, on ? GOLD : '#30343b');
        cv.text(s.name, lx + 36, y + 25, 16, on ? GOLD : CREAM, { font: 'bold' });
        cv.text(M.bpm[i] + ' BPM', lx + lw - 32, y + 25, 13, DIM, { align: 'right', font: 'bold' });
        target(cv, lx + 20, y, lw - 40, sh, playing ? null : () => { M.sel = i; M.effect = -1; }, 'mu.s' + i);
    });
    const fy = top + 86 + 6 * (sh + 6) + 6, fw = (lw - 40 - 10 - 12) / 2;
    button(cv, lx + 20, fy, fw, 40, 'FILL', '#1e2126', playing ? '#4a4e55' : GOLD, playing ? null : () => M.fill(), 'mu.fill', 15);
    button(cv, lx + 20 + fw + 22, fy, fw, 40, 'CLEAR', '#1e2126', playing ? '#4a4e55' : CREAM, playing ? null : () => M.clear(), 'mu.clear', 15);
    let state, sc;
    if (!L.enabled()) { state = 'Switch on in Settings: Light show'; sc = DIM; }
    else if (L.finding) { state = 'Finding the lamp control...'; sc = GOLD; }
    else if (L.lamps && L.lamps.kind && L.lamps.kind !== 'fn') { state = 'Needs the body controller\'s light functions'; sc = ORANGE; }
    else if (L.found && !(L.lamps && L.lamps.kind)) { state = 'No lamp control answered'; sc = ORANGE; }
    else if (why) { state = 'Ready when ' + why.replace('only while parked', 'parked'); sc = ORANGE; }
    else if (rest) { state = 'Lights ' + rest; sc = ORANGE; }
    else if (playing) { state = 'Playing'; sc = GREEN; }
    else { state = 'Ready'; sc = GREEN; }
    cv.circle(lx + 32, bot - 30, 6, sc);
    let st1 = state; while (st1.length > 8 && cv.textWidth(st1, 14, { font: 'bold' }) > lw - 66) st1 = st1.slice(0, -4) + '...';
    cv.text(st1, lx + 46, bot - 24, 14, sc === DIM ? DIM : CREAM, { font: 'bold' });

    /* ---- right: tempo, play, the grid ---- */
    const rx = lx + lw + 24, rw = W - 24 - rx;
    panel(cv, rx, top, rw, bot - top);
    const by = top + 54;      // (the EXHAUST / LIGHTS / LIGHT MUSIC tabs above, main.js)
    cv.text(String(M.bpm[M.sel]), rx + 26, by + 46, 50, GOLD, { font: 'num' });
    cv.text('BPM', rx + 30 + cv.textWidth(String(M.bpm[M.sel]), 50, { font: 'num' }), by + 46, 16, DIM, { font: 'bold', spacing: 0.2 });
    let bx = rx + 190;
    const small = (txt, run, key, w) => { button(cv, bx, by + 8, w, 44, txt, '#1e2126', run ? CREAM : '#4a4e55', run, key, 17); bx += w + 22; };
    small('-', playing ? null : () => M.setBpm(M.bpm[M.sel] - 2), 'mu.minus', 54);
    small('+', playing ? null : () => M.setBpm(M.bpm[M.sel] + 2), 'mu.plus', 54);
    const tapLit = M.taps.length && Date.now() - M.taps[M.taps.length - 1] < 150;
    button(cv, bx, by + 8, 96, 44, 'TAP', tapLit ? GOLD : '#2a2d33', tapLit ? '#111111' : CREAM, () => M.tap(), 'mu.tap', 17); bx += 118;
    const half = M.half[M.sel];
    button(cv, bx, by + 8, 92, 44, half ? '1/8' : '1/4', '#1e2126', CREAM, playing ? null : () => { M.half[M.sel] = !half; M.save(); }, 'mu.half', 17); bx += 114;
    const pw = rx + rw - 24 - 12 - bx;
    button(cv, bx, by + 4, pw, 52, playing ? 'STOP' : 'PLAY', playing ? RED : ready && !busy ? GOLD : '#17191c', playing ? '#ffffff' : ready && !busy ? '#111111' : '#4a4e55',
        playing ? () => L.stop() : ready && !busy ? () => M.play() : null, 'mu.play', 22);
    // the grid
    const gx = rx + 24, gy = by + 70, labW = 130, n = P.BEATS, cols = rw - 48 - labW, cw = cols / n;
    const rows = P.LIGHTS, rh = Math.min(34, (bot - 30 - gy) / rows.length), lit = M.slot.beats;
    const ph = playing && L.lamps && L.lamps.beat != null ? L.lamps.beat : -1;
    // the steps sit in a dark well of their own: the glass and its lines don't run through them, and an empty step
    // (a mid navy square with a fine light edge) reads clearly against it
    const wx = gx + labW - 6, wy = gy - 10, ww = n * cw + 12, wh = rows.length * rh + 14;
    cv.roundRect(wx, wy, ww, wh, 6, [4, 9, 22, 236]);
    cv.strokeRoundRect(wx, wy, ww, wh, 6, 1, [86, 128, 210, 90]);
    for (let c = 0; c < n; c++) {
        const x = gx + labW + c * cw;
        if (c % 4 === 0 && c) cv.fillRect(Math.round(x) - 1, gy - 6, 2, rows.length * rh + 6, [64, 104, 186, 210]);
        if (c === ph) cv.fillRect(x, gy - 6, cw, rows.length * rh + 6, [245, 184, 20, 40]);
    }
    rows.forEach((r, ri) => {
        const y = gy + ri * rh;
        cv.text(SHORT[r[0]] || r[1], gx, y + rh / 2 + 5, 13, '#bdb9b0', { font: 'bold', spacing: 0.15 });
        for (let c = 0; c < n; c++) {
            const x = gx + labW + c * cw, on = lit[c].indexOf(r[0]) >= 0;
            if (on) cv.roundRect(x + 3, y + 3, cw - 6, rh - 6, 4, c === ph ? '#ffffff' : ROWC[r[0]]);
            else { cv.roundRect(x + 3, y + 3, cw - 6, rh - 6, 4, [30, 52, 100, 255]); cv.strokeRoundRect(x + 3, y + 3, cw - 6, rh - 6, 4, 1, [110, 156, 236, 120]); }
            target(cv, x + 1, y + 1, cw - 2, rh - 2, playing ? null : () => M.toggle(c, r[0]), 'mu.g' + ri + '.' + c, 4);
        }
    });
    const busyStep = lit.reduce((a, b) => Math.max(a, P.cost(b, !!F.hazard)), 0), ms = M.stepMs();
    if (busyStep * 200 > ms) cv.text('Busy steps (' + busyStep + ' lights) play a little slow', rx + 26, bot - 8, 13, ORANGE);
    if (!F.hazard && lit.some((b) => b.indexOf('hazard') >= 0)) cv.text('Hazards play left then right until the car\'s own is found: LIGHTS tab, FIND HAZARDS', rx + rw - 26, bot - 8, 13, ORANGE, { align: 'right' });
}

module.exports = { Music, drawMusic };

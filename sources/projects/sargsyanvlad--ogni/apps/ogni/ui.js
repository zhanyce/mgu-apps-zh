'use strict';
/**
 * ui.js - Ogni's pages on the BMW screen (the kit's 1600 x 520 canvas). Drawing only: main.js hands in the state
 * (a view model) and the actions; every control here is drawn by Ogni itself, so the page looks the same with the
 * GPU renderer (touch: the cv.target areas) and without it (the HMI bar's buttons and the phone).
 *
 *   draw(cv, t, v, a)    v: view model (main.js view()), a: actions
 */
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const qr = require('./kit/qr');
const W = require('./welcome');

const PAGES = ['Show', 'Lights', 'Welcome', 'Phone', 'Car'];
const RED = '#ef2b2d', OK = '#38d27a', WARN = '#ffb020';
const BODY = '#18202d', GLASS = '#0d1522', EDGE = '#2a3546';
const TOP = G.TOP, BOTTOM = G.BOTTOM;

/* ---------- small pieces ---------- */

/** A touch / controller target, where the canvas takes them (the kit's recorder does; a plain canvas does not). */
function tap(cv, x, y, w, h, run, key, r) { if (typeof cv.target === 'function') cv.target(x, y, w, h, run, key, r); }

function card(cv, x, y, w, h, title, t) {
    cv.card(x, y, w, h, 12, [[0, '#121924'], [1, '#0a0e15']]);
    cv.strokeRoundRect(x, y, w, h, 12, 1, '#ffffff14');
    if (title) cv.text(title.toUpperCase(), x + 20, y + 30, 16, t.dim, { font: 'bold', spacing: 1.2 });
}

function btn(cv, t, x, y, w, h, label, run, o) {
    const opt = o || {}, c = opt.color || RED, r = Math.min(10, h / 2);
    if (opt.primary && !opt.busy) {
        for (let i = 3; i >= 1; i--) cv.roundRect(x - i * 3, y - i * 3, w + i * 6, h + i * 6, r + i * 3, withAlpha(c, 0.05 * (4 - i)));
        cv.card(x, y, w, h, r, [[0, withAlpha(c, 0.95)], [1, withAlpha(c, 0.6)]]);
        cv.strokeRoundRect(x, y, w, h, r, 1, withAlpha('#ffffff', 0.5));
    } else {
        cv.roundRect(x, y, w, h, r, opt.busy ? '#ffffff08' : '#ffffff12');
        cv.strokeRoundRect(x, y, w, h, r, 1, opt.busy ? '#ffffff14' : withAlpha(opt.color || '#ffffff', 0.35));
    }
    const size = opt.size || Math.min(26, h * 0.42);
    cv.text(label, x + w / 2, y + h / 2 + size * 0.36, size, opt.busy ? withAlpha(t.dim, 0.7) : opt.primary ? '#ffffff' : (opt.color || t.text),
        { align: 'center', font: 'bold', spacing: opt.primary ? 1.5 : 0.3 });
    if (run && !opt.busy) tap(cv, x, y, w, h, run, opt.key || label, r);
}

/** A row of choices: items [{ label, on, run }]. */
function seg(cv, t, x, y, w, h, items, key) {
    cv.roundRect(x, y, w, h, 8, '#00000080');
    cv.strokeRoundRect(x, y, w, h, 8, 1, '#ffffff22');
    const iw = (w - 8) / items.length;
    items.forEach((it, i) => {
        const ix = x + 4 + i * iw;
        if (it.on) {
            cv.roundRect(ix, y + 4, iw, h - 8, 6, '#ffffff1c');
            cv.fillRect(ix + 10, y + h - 7, iw - 20, 2, RED);
        }
        cv.text(it.label, ix + iw / 2, y + h / 2 + 7, 19, it.on ? t.text : t.dim, { align: 'center', font: 'bold' });
        if (it.run) tap(cv, ix, y, iw, h, it.run, key + ':' + i, 6);
    });
}

function dot(cv, x, y, ok) { cv.circle(x, y, 7, ok ? OK : withAlpha(WARN, 0.9)); if (ok) cv.circle(x, y, 12, withAlpha(OK, 0.15)); }

function noteLine(cv, t, x, y, w, note, kind) {
    const c = kind === 'warn' ? WARN : kind === 'ok' ? OK : t.dim;
    cv.text(fitText(cv, note || '', 20, w), x, y, 20, c, { font: 'bold' });
}

function fitText(cv, s, size, w, opt) {
    let out = String(s);
    if (cv.textWidth(out, size, opt) <= w) return out;
    while (out.length > 1 && cv.textWidth(out + '...', size, opt) > w) out = out.slice(0, -1);
    return out + '...';
}

/* ---------- the car from above, front at the top ---------- */

/** A lit lamp: its own shape white-hot, a bloom of its colour around it that follows the shape. */
function glow(cv, cx, cy, w, h, colour, k) {
    const r0 = Math.min(w, h) / 2;
    for (let i = 4; i >= 1; i--) {
        const g = i * 5;
        cv.roundRect(cx - w / 2 - g, cy - h / 2 - g, w + 2 * g, h + 2 * g, r0 + g, withAlpha(colour, 0.07 * k * (5 - i)));
    }
    cv.roundRect(cx - w / 2 - 2, cy - h / 2 - 2, w + 4, h + 4, r0 + 2, withAlpha(colour, 0.75 * k));
    cv.roundRect(cx - w / 2 + 1, cy - h / 2 + 1, Math.max(2, w - 2), Math.max(2, h - 2), Math.max(1, r0 - 1), withAlpha('#ffffff', Math.min(1, 0.5 + 0.5 * k)));
}

/** The spots of a lamp lit now: all of them, one side's ('id@L' / 'id@R': the high beam on one side), or none. */
function litSpots(l, lit) {
    if (lit.has(l.id)) return l.spots;
    if (lit.has(l.id + '@L')) return l.spots.filter((s) => s[0] < 0.5);
    if (lit.has(l.id + '@R')) return l.spots.filter((s) => s[0] >= 0.5);
    return null;
}

/**
 * lamps: every lamp of the car (dim outlines), lit: Set of lamp ids lit now ('fn.high@L': that side only), mark: a
 * lamp id to point out. beams: draws the light ahead when a front lamp is lit.
 */
function drawCar(cv, t, x, y, w, h, lamps, lit, mark, beams) {
    const P = (fx, fy) => [x + fx * w, y + fy * h];
    // light ahead of the car, on the side (or sides) lit
    const front = lamps.filter((l) => l.zone === 'front' && litSpots(l, lit));
    if (beams && front.length) {
        const k = front.some((l) => l.key === 'high' || l.kind === 'flm') ? 1 : 0.6;
        const xs = [];
        front.forEach((l) => litSpots(l, lit).forEach((s) => { const fx = s[0] < 0.5 ? 0.24 : 0.76; if (xs.indexOf(fx) < 0) xs.push(fx); }));
        xs.forEach((fx) => {
            const a = P(fx - 0.09, 0.03), b = P(fx + 0.09, 0.03);
            const spread = w * 0.55, top = Math.max(TOP + 10, y - h * 0.45);
            cv.fill([a, b, [b[0] + spread * (fx < 0.5 ? 0.2 : 0.6), top], [a[0] - spread * (fx < 0.5 ? 0.6 : 0.2), top]], withAlpha('#dfeaff', 0.08 * k));
            cv.fill([a, b, [b[0] + spread * 0.15, top + 30], [a[0] - spread * 0.15, top + 30]], withAlpha('#dfeaff', 0.07 * k));
        });
    }
    // wheels, just showing past the body
    [[0.13, 0.25], [0.74, 0.86]].forEach((p) => [-0.035, 0.965].forEach((fx) => cv.roundRect(x + fx * w, y + p[0] * h, w * 0.07, (p[1] - p[0]) * h, 5, '#06080c')));
    // body: an SUV from above, a little wider at the wheels, rounded at both ends
    const outline = [[0.2, 0.0], [0.8, 0.0], [0.93, 0.025], [0.985, 0.09], [1.0, 0.2], [1.0, 0.8], [0.985, 0.93], [0.93, 0.985], [0.78, 1.0],
        [0.22, 1.0], [0.07, 0.985], [0.015, 0.93], [0.0, 0.8], [0.0, 0.2], [0.015, 0.09], [0.07, 0.025]].map((p) => P(p[0], p[1]));
    cv.fill(outline, BODY);
    cv.polyline(outline.concat([outline[0]]), 1.5, EDGE);
    // hood with its two creases, a sheen down the middle
    cv.fill([P(0.12, 0.04), P(0.88, 0.04), P(0.86, 0.25), P(0.14, 0.25)], '#1d2636');
    cv.line(x + w * 0.33, y + h * 0.05, x + w * 0.37, y + h * 0.24, 1.2, '#ffffff14');
    cv.line(x + w * 0.67, y + h * 0.05, x + w * 0.63, y + h * 0.24, 1.2, '#ffffff14');
    // grille: two openings at the front edge, no badge
    cv.roundRect(x + w * 0.36, y + h * 0.006, w * 0.12, h * 0.022, 3, '#05070b');
    cv.roundRect(x + w * 0.52, y + h * 0.006, w * 0.12, h * 0.022, 3, '#05070b');
    // windscreen, roof with its glass panel, side windows, rear window
    cv.quad([P(0.15, 0.255), P(0.85, 0.255), P(0.8, 0.36), P(0.2, 0.36)], GLASS);
    cv.quad([P(0.2, 0.362), P(0.8, 0.362), P(0.81, 0.74), P(0.19, 0.74)], '#141c29');
    cv.roundRect(x + w * 0.29, y + h * 0.4, w * 0.42, h * 0.2, 6, '#0a1019');
    cv.roundRect(x + w * 0.29, y + h * 0.4, w * 0.42, h * 0.05, 6, '#ffffff0a');
    cv.quad([P(0.105, 0.37), P(0.175, 0.37), P(0.175, 0.73), P(0.11, 0.72)], GLASS);
    cv.quad([P(0.825, 0.37), P(0.895, 0.37), P(0.89, 0.72), P(0.825, 0.73)], GLASS);
    cv.quad([P(0.19, 0.745), P(0.81, 0.745), P(0.84, 0.83), P(0.16, 0.83)], GLASS);
    // tailgate edge, mirrors
    cv.line(x + w * 0.1, y + h * 0.9, x + w * 0.9, y + h * 0.9, 1, '#ffffff10');
    cv.quad([P(0.0, 0.29), P(-0.09, 0.3), P(-0.09, 0.33), P(0.0, 0.335)], BODY);
    cv.quad([P(1.0, 0.29), P(1.09, 0.3), P(1.09, 0.33), P(1.0, 0.335)], BODY);
    // every lamp's place, dim
    const seen = {};
    lamps.forEach((l) => l.spots.forEach((s) => {
        const k = Math.round(s[0] * 200) + ':' + Math.round(s[1] * 200);
        if (seen[k]) return;
        seen[k] = true;
        const sw = Math.max(6, s[2] * w), sh = Math.max(5, s[3] * h);
        cv.roundRect(x + s[0] * w - sw / 2, y + s[1] * h - sh / 2, sw, sh, Math.min(sw, sh) / 2, withAlpha(s[4], 0.16));
    }));
    // what is lit
    lamps.forEach((l) => {
        const spots = litSpots(l, lit);
        if (spots) spots.forEach((s) => glow(cv, x + s[0] * w, y + s[1] * h, Math.max(6, s[2] * w), Math.max(5, s[3] * h), s[4], 1));
    });
    if (mark) {
        const l = lamps.find((m) => m.id === mark);
        if (l) l.spots.forEach((s) => {
            const cx = x + s[0] * w, cy = y + s[1] * h, r = Math.max(14, Math.max(s[2] * w, s[3] * h) * 0.8);
            cv.arc(cx, cy, r, r + 2.5, 0, 360, RED);
        });
    }
}

/* ---------- pages ---------- */

const DISCLAIMER = [
    'Shows run while the car drives, on the high beam, fog and cornering lights only: never the headlamp LEDs,',
    'brake lights or indicators.',
    'Using it on public roads is not acceptable: it confuses and dazzles other road users and breaks traffic rules.',
    'Whoever switches it on takes full responsibility for what follows.',
];

/** Track mode switched on, its disclaimer not yet accepted: the disclaimer over the effects, and two answers. */
function trackAsk(cv, t, a) {
    const x = 380, y = TOP, w = 1196, h = BOTTOM - TOP;
    cv.card(x, y, w, h, 12, [[0, '#2a0b0e'], [1, '#12070a']]);
    cv.strokeRoundRect(x, y, w, h, 12, 2, RED);
    cv.fillRect(x + 24, y + 26, 6, 40, RED);
    cv.text('TRACK MODE: CLOSED TRACKS ONLY', x + 46, y + 56, 30, '#ffffff', { font: 'bold', spacing: 1.2 });
    DISCLAIMER.forEach((l, i) => cv.text(l, x + 46, y + 116 + i * 38 + (i >= 2 ? 16 : 0), 22, i >= 2 ? '#ffd2d4' : t.text, { font: i >= 2 ? 'bold' : 'label' }));
    btn(cv, t, x + 46, y + 330, 480, 80, 'I accept', a.trackAccept, { primary: true, size: 30, key: 'trackok' });
    btn(cv, t, x + 560, y + 330, 480, 80, 'Track mode off', a.trackOff, { color: '#ffffff', size: 26, key: 'trackoff' });
    cv.text('Asked again at every start of Ogni.', x + 46, y + 448, 18, t.dim);
}

function pageShow(cv, t, v, a) {
    // the car, lit as the show (or its preview) lights it
    const track = v.track && v.track.active;
    card(cv, 24, TOP, 340, BOTTOM - TOP, track ? 'Track mode' : v.running ? 'On the car' : v.scanned ? 'Preview' : 'Preview (before a scan)', t);
    if (track) cv.fillRect(24 + 20, TOP + 38, 120, 3, RED);
    drawCar(cv, t, 99, 186, 190, 312, v.lamps, v.litShow, null, true);
    if (v.track && v.track.on && !v.track.accepted && !v.running) { trackAsk(cv, t, a); return; }
    // effects: four to a row, three rows
    card(cv, 380, TOP, 750, BOTTOM - TOP, 'Effect', t);
    const cw = 171, ch = 128, gx = 398, gy = 86;
    v.effects.forEach((e, i) => {
        const cx = gx + (i % 4) * (cw + 10), cy = gy + Math.floor(i / 4) * (ch + 10), on = e.id === v.prefs.effect, off = !!e.why;
        cv.roundRect(cx, cy, cw, ch, 10, on ? withAlpha(RED, 0.16) : '#ffffff08');
        cv.strokeRoundRect(cx, cy, cw, ch, 10, on ? 2 : 1, on ? RED : '#ffffff18');
        if (on) cv.fillRect(cx + 14, cy + ch - 5, cw - 28, 3, RED);
        cv.text(fitText(cv, e.name, 21, cw - 26, { font: 'bold' }), cx + 14, cy + 36, 21, off ? withAlpha(t.dim, 0.8) : t.text, { font: 'bold' });
        wrap(cv, e.why || e.blurb, cx + 14, cy + 64, cw - 26, 16, 20, off ? withAlpha(WARN, 0.85) : t.dim, 3);
        tap(cv, cx, cy, cw, ch, () => a.pick(e.id), 'fx:' + e.id, 10);
    });
    // how, and go
    card(cv, 1146, TOP, 430, BOTTOM - TOP, 'How', t);
    const p = v.prefs;
    cv.text('Speed', 1166, 106, 18, t.dim, { font: 'bold' });
    seg(cv, t, 1166, 114, 390, 46, [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']].map((x) => ({ label: x[1], on: p.speed === x[0], run: () => a.set('speed', x[0]) })), 'speed');
    cv.text('Length', 1166, 190, 18, t.dim, { font: 'bold' });
    seg(cv, t, 1166, 198, 390, 46, [15, 30, 60].map((s) => ({ label: s + ' s', on: p.seconds === s, run: () => a.set('seconds', s) })), 'len');
    if (track) {
        // no headlamp LEDs in track mode: what it lights instead of their brightness
        cv.roundRect(1166, 258, 390, 72, 8, withAlpha(RED, 0.16));
        cv.strokeRoundRect(1166, 258, 390, 72, 8, 1, withAlpha(RED, 0.7));
        cv.text('TRACK MODE · closed tracks only', 1182, 286, 18, '#ffffff', { font: 'bold', spacing: 0.6 });
        cv.text(fitText(cv, 'High beam, fog and cornering lights only', 17, 360), 1182, 314, 17, '#ffd2d4');
    } else {
        cv.text('Headlamp LED brightness', 1166, 274, 18, t.dim, { font: 'bold' });
        seg(cv, t, 1166, 282, 390, 46, [20, 40, 60, 80, 100].map((s) => ({ label: s + '%', on: p.pwm === s, run: () => a.set('pwm', s) })), 'pwm');
    }
    const why = v.running ? null : v.why || (v.scanned ? null : 'Scan the car first (Car page)');
    noteLine(cv, t, 1166, 362, 390, v.running ? v.note : why || v.note, v.running ? v.noteKind : why ? 'warn' : v.noteKind);
    if (v.running) btn(cv, t, 1166, 376, 390, 84, 'STOP', a.stop, { color: '#ffffff', size: 34, key: 'stop' });
    else btn(cv, t, 1166, 376, 390, 84, 'START', a.start, { primary: true, busy: !!why, size: 34, key: 'start' });
    // the light switch: the strobes flash the high beam over the car's own low beam; the rest want the car's dark
    cv.text(fitText(cv, 'Light switch on low beam for the strobes:', 15, 390), 1166, 484, 15, withAlpha(t.dim, 0.85));
    cv.text(fitText(cv, 'the low beam stays on. At 0 for the others.', 15, 390), 1166, 503, 15, withAlpha(t.dim, 0.85));
}

function wrap(cv, text, x, y, w, size, lh, colour, maxLines) {
    const words = String(text || '').split(/\s+/);
    let line = '', n = 0;
    for (let i = 0; i < words.length; i++) {
        const test = line ? line + ' ' + words[i] : words[i];
        if (cv.textWidth(test, size) > w && line) {
            if (n === maxLines - 1) { cv.text(fitText(cv, test, size, w), x, y + n * lh, size, colour); return; }
            cv.text(line, x, y + n * lh, size, colour);
            n++; line = words[i];
        } else line = test;
    }
    if (line) cv.text(line, x, y + n * lh, size, colour);
}

function pageLights(cv, t, v, a) {
    const lamps = v.lampList, sel = v.selLamp, rows = 9, rh = 45;
    card(cv, 24, TOP, 820, BOTTOM - TOP, 'Lights (' + lamps.length + ')', t);
    if (!lamps.length) cv.text('No light unit found: open the Car page and scan.', 44, 120, 22, t.dim, { font: 'bold' });
    const from = Math.max(0, Math.min(Math.max(0, lamps.length - rows), sel - Math.floor(rows / 2)));
    lamps.slice(from, from + rows).forEach((l, k) => {
        const i = from + k, y = 86 + k * rh, on = i === sel;
        if (on) { cv.roundRect(36, y, 796, rh - 4, 8, withAlpha(RED, 0.14)); cv.fillRect(36, y + 8, 4, rh - 20, RED); }
        cv.text(fitText(cv, l.label, 21, 440), 54, y + 29, 21, t.text, { font: on ? 'bold' : 'label' });
        cv.text(fitText(cv, l.unit + (l.showable ? '' : ' · test only'), 16, 170), 510, y + 28, 16, t.dim);
        const r = l.result, c = r === 'seen' ? OK : r ? WARN : t.dim;
        const tag = r === 'seen' ? 'lit' : r === 'none' ? 'nothing' : r === 'noise' ? 'odd' : 'not tested';
        cv.roundRect(700, y + 10, 118, 26, 13, withAlpha(c, 0.14));
        cv.text(tag, 759, y + 29, 16, c, { align: 'center', font: 'bold' });
        tap(cv, 36, y, 796, rh - 4, () => a.selectLamp(i), 'lamp:' + l.id, 8);
    });
    if (lamps.length > rows) {
        const h = BOTTOM - TOP - 40, bh = Math.max(30, h * rows / lamps.length), by = TOP + 20 + (h - bh) * (from / (lamps.length - rows));
        cv.roundRect(836, by, 4, bh, 2, '#ffffff33');
    }
    card(cv, 860, TOP, 716, BOTTOM - TOP, 'Test', t);
    const l = lamps[sel];
    drawCar(cv, t, 900, 96, 130, 216, v.lamps, v.litShow, l && l.id, false);
    if (!l) return;
    cv.text(fitText(cv, l.label, 26, 500), 1066, 112, 26, t.text, { font: 'bold' });
    cv.text(l.unit + (l.support === 'car' ? ' · driven on a car before' : ' · from BMW data, not yet on a car'), 1066, 142, 17, t.dim);
    wrap(cv, 'Test lights this one lamp for 2 seconds. Watch the car, then say what you saw. ' +
        (l.kind === 'fn' ? 'The body controller\'s functions join the shows unless marked "Nothing".' : 'LED channels and rear lights join the shows only once seen lit.'),
        1066, 180, 490, 17, 23, t.dim, 4);
    if (v.ask && v.ask.id === l.id) {
        cv.text('What did you see?', 1066, 300, 22, RED, { font: 'bold' });
        btn(cv, t, 1066, 318, 160, 64, 'Lit', () => a.mark(l.id, 'seen'), { color: OK, key: 'seen' });
        btn(cv, t, 1236, 318, 160, 64, 'Nothing', () => a.mark(l.id, 'none'), { key: 'none' });
        btn(cv, t, 1406, 318, 150, 64, 'Odd', () => a.mark(l.id, 'noise'), { color: WARN, key: 'noise' });
    } else {
        btn(cv, t, 1066, 318, 490, 64, v.running === 'test' ? 'Testing...' : 'Test this light', () => a.test(l.id), { primary: true, busy: !!(v.running || v.testWhy), key: 'test' });
    }
    if (!(v.ask && v.ask.id === l.id)) noteLine(cv, t, 1066, 420, 490, v.running ? v.note : v.testWhy || v.note, v.running ? v.noteKind : v.testWhy ? 'warn' : v.noteKind);
    cv.text('Turn the controller or tap a row to pick a light.', 1066, 470, 16, withAlpha(t.dim, 0.8));
}

function pageWelcome(cv, t, v, a, now) {
    const w = v.welcome;
    card(cv, 24, TOP, 1072, BOTTOM - TOP, 'Welcome light, as the headlamps hold it', t);
    const sides = ['L', 'R'].filter((s) => w.sides[s] && w.sides[s].seqs);
    if (!sides.length) {
        const err = ['L', 'R'].map((s) => w.sides[s] && w.sides[s].error).filter(Boolean);
        wrap(cv, err.length ? 'Could not read: ' + err.join('; ') : 'Not read yet. Read it from the car: two plain reads per headlamp, nothing is written. Every read is kept as a backup in the app.',
            48, 120, 1000, 22, 30, err.length ? WARN : t.dim, 4);
    } else {
        const len = Math.max(1, Math.max.apply(null, sides.map((s) => W.lengthMs(w.view[s])))), play = (now % (len + 1500));
        sides.forEach((s, k) => {
            const y0 = 108 + k * 200, seqs = w.view[s], x0 = 48, cw = 800, chh = 140;
            cv.text((s === 'L' ? 'Left' : 'Right') + ' headlamp · ' + (w.sides[s].unit || '') + ' · ' + seqs.length + ' sequences · ' + (len / 1000).toFixed(1) + ' s',
                x0, y0, 18, t.dim, { font: 'bold' });
            cv.roundRect(x0, y0 + 12, cw, chh, 8, '#00000066');
            seqs.forEach((q, i) => {
                const pts = [], c = ['#81c4ff', '#ef2b2d', '#f4f7fb', '#ffb020', '#38d27a', '#c04cdc', '#3d9bff', '#ff7a7a'][i % 8];
                for (let ms = 0; ms <= len; ms += Math.max(20, len / 160)) pts.push([x0 + 6 + (cw - 12) * ms / len, y0 + 12 + chh - 8 - (chh - 16) * W.levelAt(q, ms) / W.MAX_B]);
                cv.polyline(pts, 2, withAlpha(c, 0.9));
            });
            const px = x0 + 6 + (cw - 12) * Math.min(1, play / len);
            cv.fillRect(px, y0 + 14, 2, chh - 4, withAlpha('#ffffff', play <= len ? 0.8 : 0.2));
            // the headlamp lit as the sequences are now
            const lvl = Math.min(1, seqs.reduce((m, q) => Math.max(m, W.levelAt(q, Math.min(play, len))), 0) / W.MAX_B);
            const hx = x0 + cw + 90, hy = y0 + 12 + chh / 2;
            cv.roundRect(hx - 70, hy - 26, 140, 52, 24, '#0b0f16');
            if (lvl > 0.02) glow(cv, hx, hy, 120 * (0.4 + 0.6 * lvl), 18, '#dfeaff', lvl);
        });
    }
    card(cv, 1112, TOP, 464, BOTTOM - TOP, 'Change, then export', t);
    btn(cv, t, 1132, 90, 424, 56, w.reading ? 'Reading...' : 'Read from the car', a.welcomeRead, { primary: true, busy: !!w.reading || !!v.running, key: 'wread' });
    cv.text('Speed', 1132, 178, 18, t.dim, { font: 'bold' });
    seg(cv, t, 1132, 186, 424, 42, [[0.5, '0.5x'], [0.75, '0.75x'], [1, '1x'], [1.5, '1.5x'], [2, '2x']].map((x) => ({ label: x[1], on: w.speed === x[0], run: () => a.welcomeSet('speed', x[0]) })), 'wspeed');
    cv.text('Brightest', 1132, 250, 18, t.dim, { font: 'bold' });
    seg(cv, t, 1132, 258, 424, 42, [50, 75, 100].map((p) => ({ label: p + '%', on: w.peak === p, run: () => a.welcomeSet('peak', p) })), 'wpeak');
    seg(cv, t, 1132, 312, 424, 42, [{ label: 'Each side its own', on: !w.mirror, run: () => a.welcomeSet('mirror', false) },
        { label: 'Right = left', on: !!w.mirror, run: () => a.welcomeSet('mirror', true) }], 'wmirror');
    btn(cv, t, 1132, 366, 424, 52, 'Export for BimmerCode / E-Sys', a.welcomeExport, { busy: !sides.length, key: 'wexport' });
    wrap(cv, w.note || 'Ogni never writes coding. Export, check, keep your backup, write with your coding tool. Then test with "Welcome light (the car\'s own)" on Lights.',
        1132, 444, 424, 15, 20, w.noteKind === 'warn' ? WARN : w.noteKind === 'ok' ? OK : t.dim, 3);
}

/** One link of the chain from the phone to Ogni: a dot, what it is, and how it stands (or what to do). */
function chainLine(cv, t, y, ok, title, detail, kind) {
    dot(cv, 592, y - 7, ok);
    cv.text(title, 612, y, 20, t.text, { font: 'bold' });
    const tw = cv.textWidth(title, 20, { font: 'bold' });
    if (detail) cv.text(fitText(cv, detail, 18, 940 - tw), 624 + tw, y, 18, ok ? t.dim : kind === 'dim' ? t.dim : WARN);
}

const ago = (ms) => (ms < 60000 ? Math.max(1, Math.round(ms / 1000)) + ' s ago' : Math.round(ms / 60000) + ' min ago');

function pagePhone(cv, t, v, a, at) {
    const r = v.remote, h = r.helper || {}, seen = r.seen || { n: 0 }, now = at || Date.now();
    card(cv, 24, TOP, 520, BOTTOM - TOP, 'Scan with the phone', t);
    if (r.url && r.listening) {
        const size = drawQr(cv, qrCode(r.url), 24 + 260, 78, 352);
        // the address to type, when the camera will not open it: the token on its own line
        const cut = r.url.indexOf('?');
        cv.text(r.url.slice(0, cut), 284, 78 + size + 30, 22, t.text, { align: 'center', font: 'bold' });
        cv.text(fitText(cv, r.url.slice(cut), 20, 480), 284, 78 + size + 58, 20, t.text, { align: 'center', font: 'bold' });
    } else cv.text(r.error ? 'Phone server: ' + r.error : 'Starting the phone server...', 48, 140, 22, WARN, { font: 'bold' });
    card(cv, 560, TOP, 1016, BOTTOM - TOP, 'Phone remote', t);
    [
        '1  Connect the phone to the car\'s Wi-Fi: the network wireless CarPlay uses, or the car\'s hotspot.',
        '2  Not the phone\'s own hotspot: on that network the phone cannot reach apps on the car.',
        '3  Scan the code (or type the address). The phone gets the same buttons and the same checks.',
    ].forEach((line, i) => cv.text(fitText(cv, line, 19, 966), 584, 104 + i * 32, 19, t.text));
    let y = 222;
    const line = (ok, title, detail, kind) => { chainLine(cv, t, y, ok, title, detail, kind); y += 46; };
    line(r.listening, 'Phone server in Ogni', r.listening ? 'listening on port ' + (r.url ? r.url.split(':')[2].split('/')[0] : '') : r.error || 'not listening');
    line(!!h.ready, 'Phone port (Store tool ogni-net)', h.ready ? 'open on the car\'s Wi-Fi' + (h.version ? ' · ' + h.version : '') : h.error || 'not open');
    line(!!r.wifi, 'Car\'s Wi-Fi', r.wifi ? 'wlan_bridge ' + r.wifi : 'no address: switch the car\'s hotspot on, or connect wireless CarPlay');
    if (h.ready) {
        const p = h.packets;
        line(p > 0, 'Reached the port', p === null || p === undefined ? 'not counted (ogni-net before 0.1.1)' : p > 0 ? p + ' packets' : 'nothing yet: is the phone on the car\'s Wi-Fi?', p === null || p === undefined ? 'dim' : null);
    }
    line(seen.n > 0 && seen.last === 'answered', 'Requests in Ogni',
        seen.n ? seen.n + ', the last ' + ago(now - seen.at) + ': ' + seen.last : 'none yet', seen.n ? null : 'dim');
    if (r.uplink) line(false, 'Car online through ' + r.uplink.iface, 'a phone there (its hotspot) cannot reach Ogni: use the car\'s Wi-Fi');
    else line(r.phones > 0, r.phones > 0 ? r.phones + ' phone' + (r.phones > 1 ? 's' : '') + ' connected' : 'No phone connected', null);
}

let qrCache = { url: null, q: null };
function qrCode(url) {
    if (qrCache.url !== url) qrCache = { url: url, q: qr.encode(Buffer.from(url), { ecl: 'L' }) };
    return qrCache.q;
}

/**
 * A QR code, black on white with its quiet zone (4 modules), centred on cx from top y, at most box page px a side.
 * The page is scaled onto the screen (cv.textScale screen px a page px, 1.165 on the car's full layout): each module
 * is a whole number of screen pixels and a row's dark run one rect, so no light seams between modules to trip a
 * phone's reader (as the kit's QR log draws its codes). Returns the side drawn, page px.
 */
function drawQr(cv, q, cx, y, box) {
    const sc = cv.textScale || 1, n = q.size + 8, dev = Math.max(1, Math.floor(box * sc / n)), side = dev * n / sc;
    const ox = Math.round((cx - side / 2) * sc), oy = Math.round(y * sc);
    const at = (o, k) => (o + k * dev) / sc;
    cv.fillRect(at(ox, 0), at(oy, 0), side, side, '#ffffff');
    for (let yy = 0; yy < q.size; yy++) {
        for (let xx = 0; xx < q.size;) {
            if (!q.get(xx, yy)) { xx++; continue; }
            let e = xx;
            while (e < q.size && q.get(e, yy)) e++;
            cv.fillRect(at(ox, xx + 4), at(oy, yy + 4), (e - xx) * dev / sc, dev / sc, '#000000');
            xx = e;
        }
    }
    return side;
}

function pageCar(cv, t, v, a) {
    card(cv, 24, TOP, 520, BOTTOM - TOP, v.track && v.track.active ? 'May Ogni light the lamps? (track mode)' : 'May Ogni light the lamps?', t);
    v.checks.forEach((c, i) => { dot(cv, 52, 92 + i * 44, c[1]); cv.text(fitText(cv, c[0], 21, 440), 74, 99 + i * 44, 21, c[1] ? t.text : WARN); });
    const g = v.guardSnap;
    cv.text('Speed ' + (g.speed === null ? '--' : g.speed + ' km/h') + '   ·   selector ' + (g.stage || g.selection || '--'), 52, 340, 19, t.dim, { font: 'bold' });
    wrap(cv, 'Shows only parked in P, standing still, on private ground, with nobody in front of the car. Do not look into the headlights.',
        52, 390, 470, 17, 23, withAlpha(t.dim, 0.9), 4);
    card(cv, 560, TOP, 520, BOTTOM - TOP, 'Light units', t);
    const sc = v.scan;
    if (!sc) cv.text(v.scanning ? 'Scanning...' : 'Not scanned yet.', 584, 100, 21, t.dim, { font: 'bold' });
    else {
        let y = 98;
        sc.units.forEach((u) => {
            cv.text(u.name, 584, y, 22, t.text, { font: 'bold' });
            cv.text('0x' + hex(u.addr) + ' · ' + (u.support === 'car' ? 'driven on a car before' : 'from BMW data'), 760, y, 17, t.dim);
            y += 34;
        });
        (sc.others || []).forEach((u) => {
            // headlamps not driven channel by channel, but held a side at a time for the strobes
            const held = sc.hold && (hex(u.addr) === '43' || hex(u.addr) === '44');
            cv.text(u.name + ' (0x' + hex(u.addr) + ', ' + u.index + '): ' + (held ? 'held a side at a time' : 'not driven'), 584, y, 17, held ? t.dim : WARN);
            y += 28;
        });
        if (!sc.units.length) { cv.text('No light unit Ogni drives answered.', 584, y, 19, WARN); y += 30; }
        if (sc.fnRead) { cv.text(fitText(cv, 'Body controller light functions: ' + sc.fnRead, 17, 470), 584, y, 17, WARN); y += 28; }
        // the strobes' sides: the headlamps held a side at a time, or both sides together
        cv.text(fitText(cv, sc.hold ? 'Headlamps ' + sc.hold.name + ': high beam a side at a time' : 'Headlamps: no side of their own (high beam both sides)', 17, 470),
            584, y, 17, sc.hold ? OK : t.dim);
        y += 28;
        cv.text('Scanned ' + new Date(sc.at).toLocaleString(), 584, Math.max(y + 10, 380), 16, t.dim);
    }
    btn(cv, t, 584, 410, 472, 70, v.scanning ? 'Scanning...' : 'Scan again (reads only)', a.scan, { busy: !!v.scanning || !!v.running, key: 'scan' });
    card(cv, 1096, TOP, 480, BOTTOM - TOP, 'Last requests', t);
    (v.trace || []).slice(-11).forEach((l, i) => {
        const c = /^(NRC|no answer|not permitted|transport)/.test(l.res || '') ? WARN : t.dim;
        cv.text(hex(l.addr) + '  ' + fitText(cv, l.req, 15, 230), 1116, 94 + i * 36, 15, t.text);
        cv.text(fitText(cv, (l.res || '') + (l.ms ? ' · ' + l.ms + ' ms' : ''), 14, 200), 1360, 94 + i * 36, 14, c);
    });
}

/* an address as two hex digits: a number, or already hex (main.js state() hands the scan's addresses in as '40') */
const hex = (n) => (typeof n === 'string' ? n : (n < 16 ? '0' : '') + Number(n).toString(16).toUpperCase());

function draw(cv, t, v, a, now) {
    const at = now || Date.now();
    if (v.page === 0) pageShow(cv, t, v, a);
    else if (v.page === 1) pageLights(cv, t, v, a);
    else if (v.page === 2) pageWelcome(cv, t, v, a, at);
    else if (v.page === 3) pagePhone(cv, t, v, a, at);
    else pageCar(cv, t, v, a);
    G.frame(cv, t, PAGES, v.page, [v.track && v.track.active && { text: 'TRACK', color: RED },
        v.running && { text: v.running === 'show' ? 'SHOW' : 'TEST', color: RED },
        !v.running && v.why && { text: 'LOCKED', color: 'warn' }]);
}

module.exports = { draw, drawCar, drawQr, PAGES };

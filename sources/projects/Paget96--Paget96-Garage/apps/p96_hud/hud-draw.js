// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD picture: light on black (black is clear glass), in the OS X look of the Garage apps.
 *
 *   draw(cv, f)   cv: a canvas of IW x IH (kit canvas.js Canvas); f: the frame (below)
 *
 * The picture fills the part of the HUD scene a driver sees (on a G21 about x 120..680, y 120..360 of the
 * 800 x 480 scene: Redline's test pattern), drawn in a design space of DW x DH and scaled to it. Everything
 * fades out towards the rim (fade()), as OS X's content does; nothing has a hard frame.
 *
 * Layouts (f.layout):
 *   drive  the gear with OS X's glow line, up to four readouts, the rev bar
 *   track  the shift lights as a segment bar, the gear, lap time and delta on glass tiles, the revs
 *   turn   the next turn's card (arrow, distance, street) with the gear and the rev bar under it
 *   minimal  only the gear, the speed and a thin tick scale of the revs (owner's picture h-09)
 *
 * The rev bar follows Redline's drawBar (MIT, cauliflowermossgrape, apps/redline/hud-draw.js): 500 rpm slanted
 * segments, the red zone always tinted, a mark at the shift point and one at the redline, the segments in the
 * low colour below the shift point, mid past it, high in the red zone, a thin line where the revs peaked; here
 * with the 1000 rpm numbers over it so the driver reads where the revs are.
 *
 * f = { layout, gear, rpm, shift, redline, max, peak, readouts: [{ label, value, unit, tone }],
 *       lap: { name, time, delta }, cue: { from, at, shift, limiter }, blink, turn: { dir, dist, unit, road, eta },
 *       (turn.plates: null | [{ num, kind: 'europe' | 'road', color?: 'blue' | 'red' | 'green' | 'yellow' }] and turn.name: the road's numbers as plates, nav.js, T438)
 *       mode, cold: null | { rpm, by, word, redline } (cold.js: redline is then the safe limit, cold.redline the engine's;
 *       word: why the shift point is lowered, from lib/warmup.js shift, I54),
 *       limit: null | { limit (km/h or the driver's unit, 255 none), inferred, over } (limit.js: the road's speed limit),
 *       letter: null | 'D' | 'S' | 'M' (the drive letter before the gear, T397),
 *       tyre: null | { wheels, value, unit, tone } (a tyre off its pressure, lowtyre.js, T197: Drive and Minimal),
 *       arrows: null | the turn signal arrows (turnArrows below, indicator.js, T213),
 *       lightStyle: 'segments' | 'stages' (the Track layout's shift lights, T433), blink4: the 4 Hz flash at the limit,
 *       down: null | [4, 3] the gears to shift down to while braking with hand shifting (downshift.js, T118),
 *       launch: null | { label, time, delta } (the launch time for 5 s, over every layout, launch.js, T118),
 *       power: null | { pct } (less torque than earlier this drive on a full pull, power.js, T588),
 *       warn: null | { title, value, unit, advice, flash } (a large engine warning over everything, warn.js, T87) }
 */
const { Canvas, ScaledCanvas } = (function () { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();

const IW = 560, IH = 240;              // the picture on the glass
const DW = 800, DH = 343;              // the design space it is drawn in (0.7)
const K = IW / DW;

// OS X: a light cyan accent, mint second lines, white values; the data colours of the dark theme
const P = { acc: '#86e3f4', sub: '#a8f0ea', text: '#f2f8ff', low: '#86e3f4', mid: '#ffdc94', high: '#ff7a6c', good: '#92f0b8',
    off: [120, 170, 220, 46], line: [150, 210, 250, 70], tile: [40, 128, 215, 6] };
// a road number plate's colour by the country's own signs (nav.js platesIn, T438), bright enough for the glass
const PLATE_C = { blue: '#7fb2ff', red: P.high, green: P.good, yellow: P.mid };
const isNum = (x) => typeof x === 'number' && isFinite(x);
const lit = (o) => Object.assign({ literal: true }, o || {});
const T = (cv, s, x, y, size, c, o) => cv.text(String(s), x, y, size, c, lit(o));
const Fonts = (function () { try { return require('./kit/fonts'); } catch (e) { try { return require('../../kit/runtime/fonts'); } catch (x) { return null; } } })();
/*
 * A road name only when our fonts draw every letter of it (I119): the car's fonts have Latin, accented Latin as its
 * base letter, and Chinese; a name in Cyrillic, Greek, Hebrew, Arabic, Thai, Korean and the like would come out as
 * question marks, so it is left out and the turn shows the arrow and the distance.
 */
function drawable(s, size) {
    if (!Fonts) return true;
    const f = Fonts.get('label', size, s);
    if (!f) return false;
    for (const ch of s) { const cp = ch.codePointAt(0); if (cp !== 63 && Fonts.code(f, cp) === 63) return false; }
    return true;
}

// the gear white; an estimate from revs and speed (a manual whose cluster sends none) in the second colour
const gearCol = (f) => (f.gearGuessed ? P.sub : P.text);

/** OS X's tab underline: a cyan line with a soft glow. */
function glowLine(cv, x, y, w) {
    for (let i = 6; i >= 1; i--) cv.roundRect(x - i, y - i / 2, w + 2 * i, 3 + i, (3 + i) / 2, [134, 227, 244, 14]);
    cv.roundRect(x, y, w, 3, 1.5, P.acc);
}
/** OS X glass on the glass: no frame, a soft shade fading out at its rim, its top edge brightest in the middle. */
function tile(cv, x, y, w, h) {
    for (let i = 0; i < 12; i++) cv.roundRect(x + i * 1.5, y + i * 1.5, w - i * 3, h - i * 3, 18 - i, P.tile);
    for (let k = 0; k < 40; k++) {
        const f = k / 39;
        cv.fillRect(x + 18 + f * (w - 36), y + 1, (w - 36) / 39 + 1, 1.5, [190, 235, 255, Math.round(70 * Math.sin(Math.PI * f))]);
    }
}
/** A readout as OS X writes values: the label in mint, the value white, the unit in mint under it. */
function readout(cv, x, y, r) {
    const col = r.tone === 'cold' ? P.acc : r.tone === 'warm' ? P.mid : r.tone === 'hot' ? P.high : P.text;
    T(cv, r.label, x, y, 22, P.sub, { align: 'center' });
    T(cv, r.value == null ? '--' : r.value, x, y + 50, 50, col, { font: 'bold', align: 'center' });
    if (r.unit) T(cv, r.unit, x, y + 78, 20, P.sub, { align: 'center' });
}

/** The colour of a 500 rpm segment starting at r (Redline's rule). */
function segCol(r, f) {
    if (f.cue && f.cue.limiter) return f.blink ? P.high : [255, 122, 108, 90];
    return r >= f.redline ? P.high : r + 250 >= f.shift ? P.mid : P.low;
}
/**
 * Where the yellow shift band starts (I451, like M cars): at the shift point, or lead rpm before it (the setting Yellow
 * band: 'off', 0, 500, 1000, 1500), up to the red zone; none while the oil is cold (cold.js lowers the scale then).
 */
function bandOf(f, lead) {
    if (!f || lead === 'off' || f.cold || !isNum(f.shift) || !isNum(f.redline)) return null;
    const at = Math.max(0, f.shift - (Number(lead) || 0));
    return at < f.redline ? at : null;
}
const BAND = [255, 220, 148, 70], RED_ZONE = [255, 122, 108, 70];
/** The rev bar in (x, y, w, h) with its 1000 rpm numbers over it. */
function tach(cv, x, y, w, h, f) {
    const max = f.max || 8000, rpm = isNum(f.rpm) ? f.rpm : 0;
    const slant = Math.round(h * 0.4), X = (r) => x + Math.min(1, Math.max(0, r / max)) * (w - slant);
    const seg = (a, b, c) => { const xa = X(a) + 2, xb = X(b) - 2; if (xb > xa) cv.quad([[xa + slant, y], [xb + slant, y], [xb, y + h], [xa, y + h]], c); };
    const band = isNum(f.band) ? f.band : null;
    for (let r = 0; r < max; r += 500) {
        if (band === null || r >= f.redline || r + 500 <= band) seg(r, r + 500, r >= f.redline ? RED_ZONE : P.off);
        else {
            // the band's part of this segment in yellow, the rest as usual
            if (band > r) seg(r, band, P.off);
            seg(Math.max(r, band), Math.min(r + 500, f.redline), BAND);
            if (f.redline < r + 500) seg(f.redline, r + 500, RED_ZONE);
        }
        if (rpm > 50 && r + 250 <= rpm) seg(r, Math.min(r + 500, rpm), segCol(r, f));
    }
    if (isNum(f.shift) && f.shift < f.redline) cv.roundRect(X(f.shift) + slant - 1.5, y - 10, 3, 8, 1.5, P.mid);
    cv.roundRect(X(f.redline) + slant - 1.5, y - 10, 3, 8, 1.5, P.high);
    // cold oil (cold.js): the red zone starts at the safe limit; the engine's own redline keeps a dim mark
    if (f.cold && isNum(f.cold.redline) && f.cold.redline > f.redline) cv.roundRect(X(f.cold.redline) + slant - 1.5, y - 10, 3, 8, 1.5, P.sub);
    for (let k = 0; k * 1000 <= max; k++) {
        const r = k * 1000, on = r <= rpm;
        T(cv, k, X(r) + slant, y - 16, 20, r >= f.redline ? P.high : on ? P.text : P.sub, { align: 'center', font: on ? 'bold' : 'label' });
    }
    if (isNum(f.peak) && f.peak > rpm + 50) { const px = X(Math.min(f.peak, max)); cv.line(px + slant, y, px, y + h, 2, P.text); }
}
/** While it warms: why the shift point and the red zone are lowered, in a word (lib/warmup.js shift, I54). */
function coldWord(cv, x, y, f, align) {
    if (f.cold && f.cold.word) T(cv, f.cold.word, x, y, 18, P.mid, { font: 'bold', align: align || 'left' });
    // in the same place (a pull is only judged warm): less torque than earlier this drive (power.js, T588)
    else if (f.power && isNum(f.power.pct)) T(cv, 'LESS POWER -' + f.power.pct + ' %', x, y, 18, P.mid, { font: 'bold', align: align || 'left' });
    // the warm-up limit just lifted: READY for a few seconds (cold.js ReadyFlash, T387)
    else if (f.ready) T(cv, 'READY', x, y, 18, P.good, { font: 'bold', align: align || 'left' });
}
/** The revs as a number: big digits with "rpm" under them; f.rpmDigits is the held number (digits.js, T697). */
function rpmText(cv, x, y, f, align) {
    const v = isNum(f.rpm) ? Math.round((isNum(f.rpmDigits) ? f.rpmDigits : f.rpm) / 10) * 10 : null;
    T(cv, v == null ? '--' : v.toLocaleString('en-US').replace(/,/g, ' '), x, y, 30, f.cue && f.cue.limiter && f.blink ? P.high : P.text, { font: 'bold', align: align || 'left' });
    T(cv, 'rpm', x, y + 20, 18, P.sub, { align: align || 'left' });
}
/**
 * The shift lights in stages (T433, I376; the setting Shift lights: Stages): ten lamps always faint blue, brighter blue
 * building left to right over the last STAGE_RPM before the shift point, all green from GREEN_RPM before it, all red at the
 * limit (the cold guard's while the oil is cold), flashing four times a second (f.blink4).
 */
const STAGE_RPM = 2000, GREEN_RPM = 100;
const STAGE_FAINT = [42, 74, 115, 255], STAGE_BLUE = [[58, 111, 176], [158, 210, 255]];
function stagedLights(cv, x, y, w, h, f) {
    const n = 10, gap = 10, sw = (w - gap * (n - 1)) / n, cue = f.cue || {};
    const rpm = isNum(cue.rpm) ? cue.rpm : isNum(f.rpm) ? f.rpm : 0, at = isNum(cue.at) ? cue.at : f.shift;
    const limit = !!cue.limiter || (isNum(f.redline) && isNum(f.rpm) && f.rpm >= f.redline);
    const green = !limit && isNum(at) && (cue.shift || rpm >= at - GREEN_RPM);
    const on = isNum(at) ? Math.max(0, Math.min(n, Math.ceil((rpm - (at - STAGE_RPM)) / STAGE_RPM * n))) : 0;
    for (let i = 0; i < n; i++) {
        let c = STAGE_FAINT;
        if (limit) c = f.blink4 === false ? STAGE_FAINT : P.high;
        else if (green) c = P.good;
        else if (i < on) { const q = n > 1 ? i / (n - 1) : 0, a = STAGE_BLUE[0], b = STAGE_BLUE[1]; c = [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * q)).concat([255]); }
        cv.roundRect(x + i * (sw + gap), y, sw, h, 4, c);
    }
}
/** The shift lights as OS X's segment bar: they count in from f.cue.from to f.cue.at, all flash at the shift. */
function lights(cv, x, y, w, h, f) {
    if (f.lightStyle === 'stages') { stagedLights(cv, x, y, w, h, f); return; }
    const n = 12, gap = 6, sw = (w - gap * (n - 1)) / n, cue = f.cue || {};
    // cue.rpm: the revs a little ahead on a fast pull (shiftcue.js, T227), else the revs as they are
    const flash = cue.shift || cue.limiter, rpm = isNum(cue.rpm) ? cue.rpm : isNum(f.rpm) ? f.rpm : 0;
    const k = cue.at > cue.from ? Math.max(0, Math.min(1, (rpm - cue.from) / (cue.at - cue.from))) : 0;
    const on = Math.ceil(k * (n - 1));
    for (let i = 0; i < n; i++) {
        const q = i / (n - 1), c = q < 0.5 ? P.low : q < 0.84 ? P.mid : P.high;
        const col = flash ? (f.blink ? P.high : P.off) : i < on ? c : P.off;
        cv.roundRect(x + i * (sw + gap), y, sw, h, 3, col);
    }
}
/** A turn arrow (right; mir -1 for left) in a box at (x, y) of 48 px. */
function arrow(cv, x, y, dir, c) {
    const d = String(dir || '');
    const m = /LEFT/.test(d) ? -1 : 1, cx = x + 24;
    if (!/LEFT|RIGHT/.test(d)) {
        cv.line(cx, y + 46, cx, y + 12, 7, c); cv.triangle([[cx - 14, y + 16], [cx, y], [cx + 14, y + 16]], c);
        return;
    }
    cv.line(cx - m * 10, y + 46, cx - m * 10, y + 18, 7, c); cv.line(cx - m * 10 - m * 0.5, y + 18, cx + m * 10, y + 18, 7, c);
    cv.triangle([[cx + m * 8, y + 4], [cx + m * 24, y + 18], [cx + m * 8, y + 32]], c);
}

// the drive letter's colour (T397): D in the HUD's blue, S yellow, M red
const LETTER = { D: P.acc, S: P.mid, M: P.high };
/**
 * The gear centred on x at size, with its drive letter before it where the frame has one (T397: D3); in D with no gear
 * the letter alone; the gears to shift down to beside it while braking with hand shifting (T118), at ds times their
 * size (0: none). Returns the centre x of the gear number, for the glow line under it.
 */
function gearText(cv, x, y, size, f, ds) {
    const k = ds === undefined ? 1 : ds;
    const L = f.letter && LETTER[f.letter] ? f.letter : null;
    if (!L) { T(cv, f.gear == null ? '-' : f.gear, x, y, size, gearCol(f), { font: 'bold', align: 'center' }); if (k) downArrows(cv, x, y, size, f, k); return x; }
    if (f.gear == null) { T(cv, L, x, y, size, LETTER[L], { font: 'bold', align: 'center' }); return x; }
    T(cv, L, x - size * 0.4, y, size * 0.58, LETTER[L], { font: 'bold', align: 'center' });
    T(cv, f.gear, x + size * 0.25, y, size, gearCol(f), { font: 'bold', align: 'center' });
    if (k) downArrows(cv, x + size * 0.25, y, size, f, k);
    return x + size * 0.25;
}
/**
 * The gears to shift down to while braking (T118, downshift.js): a green arrow down with each gear's number, stacked to
 * the right of the gear number drawn centred on x at size, the next gear down at the top; k: their size against the gear's.
 */
function downArrows(cv, x, y, size, f, k) {
    if (!Array.isArray(f.down) || !f.down.length || !isNum(f.gear)) return;
    const s = size / 120 * k, step = 40 * s, n = Math.min(3, f.down.length), top = y - size * 0.36 - (n - 1) * step / 2;
    for (let i = 0; i < n; i++) {
        const cy = top + i * step, ax = x + size * 0.3 + 18 * s;
        cv.triangle([[ax, cy - 15 * s], [ax + 40 * s, cy - 15 * s], [ax + 20 * s, cy + 15 * s]], P.good);
        T(cv, f.down[i], ax + 52 * s, cy + 11 * s, 30 * s, P.good, { font: 'bold', align: 'left' });
    }
}
function gear(cv, x, y, f) {
    // the gears to shift down to (T118) take the drive letter's room: the gear centred, the arrows a little smaller
    const down = Array.isArray(f.down) && f.down.length > 0;
    const gx = gearText(cv, x, y, 120, down ? Object.assign({}, f, { letter: null }) : f, 0.8);
    glowLine(cv, gx - 34, y + 16, 68);
}
/**
 * A tyre off its pressure (T197, lowtyre.js): the car from above in a box about 64 x 90 around (x, y) at its top, the
 * tyres lit red or orange, the worst one's pressure under it. t: { wheels: { FL: 'high' | 'mid' | null }, value, unit, tone }.
 */
function tyrePic(cv, x, y, t) {
    const body = [150, 210, 250, 110];
    cv.strokeRoundRect(x - 18, y, 36, 62, 10, 2, body);
    const at = { FL: [x - 27, y + 6], FR: [x + 17, y + 6], RL: [x - 27, y + 36], RR: [x + 17, y + 36] };
    Object.keys(at).forEach((w) => {
        const c = t.wheels[w] === 'high' ? P.high : t.wheels[w] === 'mid' ? P.mid : [150, 210, 250, 120];
        cv.roundRect(at[w][0], at[w][1], 10, 20, 3, c);
    });
    if (t.value != null) T(cv, t.value + (t.unit ? ' ' + t.unit : ''), x, y + 88, 22, t.tone === 'high' ? P.high : P.mid, { font: 'bold', align: 'center' });
}
/**
 * The speed limit sign (limit.js), light on the glass like everything else: a ring and the number. A mapped limit has
 * the red ring; the country's usual limit for that road, because nothing is mapped, or a limit with a condition, a
 * grey one (I286, F309). Over the limit
 * by the driver's margin the number turns red too. No limit (a German motorway): the ring with a slash.
 */
function sign(cv, x, y, r, s) {
    const ring = s.inferred || s.limit === 255 ? [176, 190, 200, 255] : P.high;
    cv.circle(x, y, r, ring);
    cv.circle(x, y, r - Math.max(5, r * 0.16), BLACK);
    if (s.limit === 255) { cv.line(x - r * 0.55, y + r * 0.55, x + r * 0.55, y - r * 0.55, Math.max(4, r * 0.12), P.text); return; }
    const n = String(s.limit), size = n.length > 2 ? r * 0.82 : r * 1.0;
    T(cv, n, x, y + size * 0.36, size, s.over ? P.high : P.text, { font: 'bold', align: 'center' });
}
const hasSign = (f) => !!(f.limit && f.limit.limit);
function drive(cv, f) {
    const cx = 400;
    gear(cv, cx, 160, f);
    // the sign takes the fourth readout's place, a low tyre (T197) the one before it
    const ty = f.tyre ? 1 : 0, sg = hasSign(f) ? 1 : 0;
    const rs = (f.readouts || []).slice(0, 4 - sg - ty), at = [cx - 330, cx - 170, cx + 170, cx + 330];
    if (sg) sign(cv, at[3], 122, 44, f.limit);
    if (ty) tyrePic(cv, at[3 - sg], 72, f.tyre);
    rs.forEach((r, i) => readout(cv, at[i], 82, r));
    // a thin line between two filled places, and beside the gear when both sides have something
    const occ = at.map((x, i) => i < rs.length || (sg && i === 3) || (ty && i === 3 - sg));
    const both = (occ[0] || occ[1]) && (occ[2] || occ[3]);
    [occ[0] && occ[1], both, both, occ[2] && occ[3]].forEach((on, i) => { if (on) cv.fillRect([cx - 250, cx - 90, cx + 90, cx + 250][i], 76, 1.5, 84, P.line); });
    tach(cv, cx - 320, 234, 560, 16, f);
    coldWord(cv, cx - 320, 274, f);
    rpmText(cv, cx + 262, 252, f);
}
function track(cv, f) {
    const cx = 400, lap = f.lap || {};
    lights(cv, cx - 330, 36, 660, 22, f);
    // the gears to shift down to (T118) fit between the gear and the Delta tile only small and with the gear centred
    const down = Array.isArray(f.down) && f.down.length > 0;
    const gx = gearText(cv, cx, 186, 128, down ? Object.assign({}, f, { letter: null }) : f, 0.72);
    glowLine(cv, gx - 34, 202, 68);
    T(cv, lap.name || 'Lap', cx - 306, 120, 22, P.sub);
    T(cv, lap.time || '--', cx - 306, 174, 48, P.text, { font: 'bold' });
    T(cv, 'Delta', cx + 124, 120, 22, P.sub);
    const dl = lap.delta, dcol = !isNum(dl) ? P.text : dl <= 0 ? P.good : P.high;
    T(cv, isNum(dl) ? (dl > 0 ? '+' : '') + dl.toFixed(2) : '--', cx + 124, 174, 48, dcol, { font: 'bold' });
    tach(cv, cx - 320, 262, 560, 12, f);
    coldWord(cv, cx - 320, 298, f);
    rpmText(cv, cx + 262, 278, f);
}
function turn(cv, f) {
    const cx = 400, t = f.turn || {};
    arrow(cv, cx - 200, 94, t.dir, P.acc);
    T(cv, (t.dist == null ? '--' : t.dist) + (t.unit ? ' ' + t.unit : ''), cx - 130, 124, 44, P.text, { font: 'bold' });
    // the road's numbers as plates (T438), E-roads green, then the rest of the name
    let rx = cx - 130;
    (t.plates || []).forEach((p) => {
        const c = p.kind === 'europe' ? P.good : PLATE_C[p.color] || P.text, w = cv.textWidth(p.num, 22, lit({ font: 'bold' })) + 16;
        cv.strokeRoundRect(rx, 138, w, 30, 6, 2, c);
        T(cv, p.num, rx + w / 2, 160, 22, c, { font: 'bold', align: 'center' });
        rx += w + 8;
    });
    const name = t.plates && t.plates.length ? t.name : t.road;
    if (name && drawable(name, 24)) T(cv, name, rx, 160, 24, P.sub);
    if (t.eta) T(cv, t.eta, cx + 210, 124, 20, P.sub, { align: 'right' });
    if (hasSign(f)) sign(cv, cx + 300, 126, 40, f.limit);
    gearText(cv, cx - 270, 266, 64, f, 0);    // too small for the downshift arrows
    tach(cv, cx - 220, 252, 470, 14, f);
    coldWord(cv, cx - 220, 290, f);
    rpmText(cv, cx + 262, 264, f);
}

/**
 * The turn signal arrows (T213, T440), pointing out at both sides of the picture. a: { left, right: 'lit' | 'dim' | null,
 * color: [r, g, b], dim: [r, g, b] | null, bright: 0.3..1, dy (px up), gap (px wider), size (percent) }.
 */
const ARROW_Y = 176, ARROW_TIP = 70;
function turnArrows(cv, a) {
    const h = 36 * (Number(a.size) || 100) / 100, cy = ARROW_Y - (Number(a.dy) || 0), g = Number(a.gap) || 0;
    const k = Math.max(0.3, Math.min(1, Number(a.bright) || 1));
    const col = (c) => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k), 255];
    [['left', ARROW_TIP - g, 1], ['right', DW - ARROW_TIP + g, -1]].forEach((s) => {
        const st = a[s[0]], c = st === 'lit' ? a.color : st === 'dim' ? a.dim : null;
        if (!c) return;
        const tip = s[1], m = s[2], cc = col(c);
        cv.triangle([[tip, cy], [tip + m * h, cy - h / 2], [tip + m * h, cy + h / 2]], cc);
        const x0 = m > 0 ? tip + h - 1 : tip - h - h * 0.8 + 1;
        cv.fillRect(x0, cy - h * 0.2, h * 0.8, h * 0.4, cc);
    });
}

/** The rim fade: every pixel's light times an ellipse that is 1 in the middle and 0 at the picture's edge. */
let MASK = null, EDGE = null;
function fade(cv) {
    const w = cv.w, h = cv.h, d = cv.d;
    if (!MASK || MASK.length !== w * h) {
        MASK = new Uint8Array(w * h);
        const edge = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2);
                const r = Math.sqrt(dx * dx * 0.88 + dy * dy * 0.45);
                const a = r < 0.82 ? 1 : r > 1.0 ? 0 : 1 - (r - 0.82) / 0.18;
                MASK[y * w + x] = Math.round(255 * a * a * (3 - 2 * a));
                if (MASK[y * w + x] !== 255) edge.push(y * w + x);
            }
        }
        // only the rim is touched each frame (D36): the middle stays as drawn
        EDGE = Int32Array.from(edge);
    }
    for (let k = 0; k < EDGE.length; k++) {
        const i = EDGE[k], m = MASK[i], p = i * 4;
        d[p] = d[p] * m / 255; d[p + 1] = d[p + 1] * m / 255; d[p + 2] = d[p + 2] * m / 255; d[p + 3] = d[p + 3] * m / 255;
    }
}

/** A thin tick scale for the minimal layout (owner's picture h-09): a tick each 250 rpm, taller each 1000, lit up to
 * the revs in the low / mid / high colours, the numbers under the thousands. */
function ticks(cv, x, y, w, f) {
    const max = f.max || 8000, rpm = isNum(f.rpm) ? f.rpm : 0, n = max / 250;
    for (let i = 0; i <= n; i++) {
        const r = i * 250, tx = x + w * r / max, big = r % 1000 === 0, h = big ? 22 : 12;
        const c = r <= rpm ? segCol(r, f) : r >= f.redline ? [255, 122, 108, 110] : isNum(f.band) && r >= f.band ? [255, 220, 148, 110] : P.off;
        cv.fillRect(tx - 1.5, y + 22 - h, 3, h, c);
        if (big) T(cv, r / 1000, tx, y + 48, 20, r >= f.redline ? P.high : r <= rpm ? P.text : P.sub, { align: 'center' });
    }
}
function minimal(cv, f) {
    const cx = 400;
    const gx = gearText(cv, cx - 130, 170, 110, f);
    glowLine(cv, gx - 30, 186, 60);
    // above where the left turn arrow comes
    if (f.tyre) tyrePic(cv, cx - 300, 66, f.tyre);
    T(cv, isNum(f.speed) ? Math.round(f.speed) : '--', cx + 150, 170, 110, P.text, { font: 'bold', align: 'right' });
    T(cv, f.speedUnit || 'km/h', cx + 162, 170, 24, P.sub);
    if (hasSign(f)) sign(cv, cx + 300, 132, 44, f.limit);
    ticks(cv, cx - 280, 214, 560, f);
    coldWord(cv, cx, 300, f, 'center');
}

/** The launch time (launch.js, T118) for its 5 s, over the layout: f.launch { label, time (s), delta (s) | null }. */
function launchCard(cv, f) {
    const l = f.launch, cx = 400;
    T(cv, l.label, cx, 118, 30, P.sub, { align: 'center' });
    T(cv, l.time.toFixed(2) + ' s', cx, 200, 80, P.text, { font: 'bold', align: 'center' });
    if (isNum(l.delta)) T(cv, (l.delta > 0 ? '+' : '') + l.delta.toFixed(2) + ' to your best', cx, 250, 28, l.delta <= 0 ? P.good : P.high, { font: 'bold', align: 'center' });
    else T(cv, 'Your first this drive', cx, 250, 24, P.sub, { align: 'center' });
}

/** A large engine warning (warn.js, T87) over every layout: the title flashing, the value, what to do. */
function warnCard(cv, f) {
    const w = f.warn, cx = 400;
    T(cv, w.title, cx, 120, 52, w.flash ? P.high : P.mid, { font: 'bold', align: 'center' });
    if (isNum(w.value)) T(cv, Math.round(w.value) + ' ' + (w.unit || ''), cx, 210, 80, P.text, { font: 'bold', align: 'center' });
    T(cv, w.advice, cx, 262, 26, P.sub, { align: 'center' });
}

const LAYOUTS = { drive, track, turn, minimal };
/** The layout to draw for a saved choice: one this app no longer has (Map, until 0.1.147) shows as Minimal. */
const layoutOf = (chosen) => (LAYOUTS[chosen] ? chosen : 'minimal');
// what never moves and is the dearest to draw, under everything else: the glass tiles, drawn once a layout (a tile is
// 12 soft shades over each other, most of a picture's time when it was drawn 30 times a second)
const STILL = {
    track: (cv) => { tile(cv, 70, 82, 230, 120); tile(cv, 500, 82, 230, 120); },
    turn: (cv) => { tile(cv, 170, 60, 460, 132); },
};
const BLACK = [0, 0, 0, 255], stills = {};
/** The canvas seen in the design space. */
function scaled(canvas) {
    if (!canvas._p96s) { canvas._p96s = new ScaledCanvas(1, 1, K); canvas._p96s.w = DW; canvas._p96s.h = DH; canvas._p96s.canvas = canvas; }
    return canvas._p96s;
}
/** The picture of a layout before its values: black, with its tiles. */
function start(canvas, layout) {
    if (!STILL[layout]) { canvas.clear(BLACK); return; }
    let s = stills[layout];
    if (!s || s.w !== canvas.w || s.h !== canvas.h) {
        s = stills[layout] = new Canvas(canvas.w, canvas.h);
        s.clear(BLACK);
        STILL[layout](scaled(s));
    }
    canvas.d.set(s.d);
}
function draw(canvas, f) {
    if (f.warn && f.warn.title) {
        canvas.clear(BLACK);
        warnCard(scaled(canvas), f);
        fade(canvas);
        return canvas;
    }
    if (f.launch && isNum(f.launch.time)) {
        canvas.clear(BLACK);
        launchCard(scaled(canvas), f);
        fade(canvas);
        return canvas;
    }
    start(canvas, f.layout);
    (LAYOUTS[f.layout] || drive)(scaled(canvas), f);
    // the turn arrows over every layout but Track (its lap tiles sit where they would)
    if (f.arrows && f.layout !== 'track') turnArrows(scaled(canvas), f.arrows);
    fade(canvas);
    return canvas;
}

module.exports = { draw, IW, IH, DW, DH, LAYOUTS: Object.keys(LAYOUTS), layoutOf, segCol, bandOf, drawable, arrow, P, LETTER, STAGE_RPM, GREEN_RPM };

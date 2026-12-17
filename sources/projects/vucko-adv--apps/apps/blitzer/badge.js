'use strict';
/**
 * badge.js - the warning drawn on the cluster: a W x H RGBA picture (straight alpha) of the view alerts.js or roads.js
 * gives, in the look the user chose on Dec 13 2026 ("Blitzer 2", cluster-design/blitzer/modern).
 *
 *   draw(canvas, view, lang) -> the canvas, drawn
 *   key(view, lang)          -> a string that changes only when the picture would (distance in 10 m / 0.1 km steps)
 *
 * Calm until it matters: a graphite card whose only colour is the road sign while you are under the limit; at the
 * limit (not yet past the tolerance) your speed and the ring turn amber; over it the whole card turns red and the
 * overspeed is a chip. Left, the pod: the limit as the road sign with a ring round it (a camera's empties toward it, a
 * section's fills to its end), or the kind's glyph. Middle, a small label (what, or a motorway's shield and where to)
 * and the big number (metres to the camera, or the section's average). Right, your speed ("TI"), or the overspeed, or
 * for a section the distance left and the most you can still average to its end and stay under the limit.
 * The kit's fonts have no Č Ć Š Ž Đ: words go plain on the cluster (plain()).
 */
const W = 560, H = 132, PX = 66, PY = 66, X = 146, RX = W - 30;
const C = { glass0: [27, 31, 37, 244], glass1: [16, 19, 23, 244], hi: [255, 255, 255, 26], text: [238, 241, 244, 255],
    dim: [169, 177, 187, 255], faint: [110, 119, 130, 255], track: [255, 255, 255, 22], glyphBg: [255, 255, 255, 14],
    glyphRim: [255, 255, 255, 36], amber: [255, 178, 26, 255], red: [255, 61, 51, 255], red0: [76, 19, 17, 246],
    red1: [44, 10, 8, 246], redText: [255, 180, 174, 255], violet: [166, 139, 255, 255], sign: [227, 32, 27, 255],
    white: [255, 255, 255, 255], ink: [17, 17, 17, 255], shield: [27, 122, 58, 255], pod: [18, 21, 26, 255] };
const WORDS = {
    sr: { fixed: 'RADAR', mobile: 'MOBILNI RADAR MOGUC', red: 'SEMAFOR KAMERA', unknown: 'KAMERA', section: 'PROSECNA BRZINA', over: 'USPORI', to: 'DO PETLJE', still: 'JOS', you: 'TI', past: 'PREKO', avgPast: 'PROSEK PREKO', most: 'NAJVISE', bump: 'LEZECI POLICAJAC', school: 'SKOLA, DECA' },
    en: { fixed: 'SPEED CAMERA', mobile: 'MOBILE CAMERA MAYBE', red: 'RED-LIGHT CAMERA', unknown: 'CAMERA', section: 'AVERAGE SPEED', over: 'SLOW DOWN', to: 'TO', still: '', you: 'YOU', past: 'OVER', avgPast: 'AVERAGE OVER', most: 'AT MOST', bump: 'SPEED BUMP', school: 'SCHOOL ZONE' },
};
const words = (lang) => WORDS[lang] || WORDS.sr;
const plain = (s) => String(s).replace(/[ČĆ]/g, 'C').replace(/[čć]/g, 'c').replace(/Š/g, 'S').replace(/š/g, 's').replace(/Ž/g, 'Z').replace(/ž/g, 'z').replace(/Đ/g, 'Dj').replace(/đ/g, 'dj');
const alpha = (c, a) => [c[0], c[1], c[2], Math.round(c[3] * a)];

function distText(d, step) {
    // (0.5.0) 50 m steps: every step is a new picture for the cluster; (0.6.2) 10 m when the cluster writes the number
    // itself (a text layer)
    const k = step || 50;
    return d < 1000 ? Math.max(0, Math.round(d / k) * k) + ' m' : (Math.round(d / 100) / 10).toFixed(1) + ' km';
}
/** the number and its unit apart, for the big readout */
function distParts(d, step) { const s = distText(d, step).split(' '); return [s[0], s[1]]; }

const isCam = (v) => v.mode === 'cam';
/** at the limit but not past the tolerance: amber */
function near(v) {
    if (v.over || !v.limit) return false;
    return (isCam(v) ? v.kmh : v.avg) >= v.limit;
}
/** how far over (km/h, at least 1), for the chip */
function overBy(v) { return Math.max(1, Math.round((isCam(v) ? v.kmh : v.avg) - v.limit)); }
/**
 * A section's most: the highest average over the rest of it that keeps the whole section under the limit (km/h), or
 * null (no limit, no length, or already past keeping it).
 */
function most(v) {
    if (isCam(v) || !v.limit || !(v.len > 0) || !(v.avg > 0)) return null;
    const done = Math.max(0, v.len - v.remain), left = (v.len / v.limit - done / v.avg) * 3.6;      // seconds still to spend
    if (left <= 0 || v.remain <= 0) return null;
    return Math.min(250, Math.floor(v.remain / left * 3.6 + 1e-9));
}

function key(v, lang) {
    if (!v) return '';
    return ident(v, lang) + '|' + [v.over && v.limit ? overBy(v) : 0, Math.round(v.kmh || 0), ringKey(v),
        isCam(v) ? distText(v.d) : Math.round(v.avg) + '|' + distText(v.remain) + '|' + most(v)].join('|');
}

/** (0.5.0) what the warning is, without its numbers: while it stays, only the texts and the ring change */
function ident(v, lang) {
    return v ? [lang, v.key, v.mode, v.kind, v.limit, v.over ? 1 : near(v) ? 2 : 0, v.ref, v.to, isCam(v) ? '' : most(v) == null ? 0 : 1].join('|') : '';
}
/** the part of the picture that changes while a warning stays, when the renderer has no text layers: all of it */
const LIVE = { x: 0, y: 0, w: W, h: H };
/** (Blitzer 2) the ring's square round the sign, sent alone when only the ring changed (the texts are text layers) */
const BAR = { x: PX - 56, y: PY - 56, w: 112, h: 112 };
/** the ring in RING_STEPS: it changes the picture only when this does */
const RING_STEPS = 48;
function ringKey(v) { return v.limit ? Math.round(RING_STEPS * frac(v)) : -1; }
const barKey = ringKey;

/** the ring: a camera's empties toward it (full at 1 km), a section's fills to its end */
function frac(v) {
    if (isCam(v)) return Math.max(0, Math.min(1, v.d / 1000));
    return v.len > 0 ? Math.max(0, Math.min(1, 1 - v.remain / v.len)) : 0;
}

/**
 * (0.6.2) The texts that change while a warning stays, as the cluster's text layers draw them: { num, unit, chip,
 * remain, you }, each { str, x, y (the baseline), size, font, color, align } or null. draw() with { texts: false }
 * leaves them out of the picture. c measures the number, for the unit's place.
 */
function texts(c, v, lang, step) {
    const w = words(lang), over = v.over && v.limit;
    const [num, unit] = isCam(v) ? distParts(v.d, step) : [String(Math.round(v.avg)), 'km/h'];
    const nw = c.textWidth(num, 58, { font: 'num', literal: true });
    const T = { num: { str: num, x: X, y: 100, size: 58, font: 'num', color: C.text, align: 'left' },
        unit: { str: unit, x: X + nw + 6, y: 100, size: 24, font: 'label', color: over ? C.redText : C.dim, align: 'left' },
        chip: null, remain: null, you: null };
    if (over) T.chip = { str: '+' + overBy(v), x: RX - 48, y: 96, size: 32, font: 'bold', color: C.white, align: 'center' };
    if (!isCam(v) && !over) T.remain = { str: plain((w.still ? w.still + ' ' : '') + distText(v.remain)).toUpperCase(), x: RX, y: 40, size: 18, font: 'label', color: C.faint, align: 'right' };
    if (!over) {
        const m = isCam(v) ? (v.kmh != null ? Math.round(v.kmh) : null) : most(v);
        if (m != null) T.you = { str: String(m), x: RX, y: 100, size: 40, font: 'num', color: isCam(v) && near(v) ? C.amber : C.text, align: 'right' };
    }
    return T;
}

function sign(c, limit, r) {
    c.circle(PX, PY, r, C.sign);
    c.circle(PX, PY, r * 0.76, C.white);
    const t = String(limit);
    c.text(t, PX, PY + r * 0.33, t.length > 2 ? r * 0.72 : r * 0.88, C.ink, { font: 'bold', align: 'center', literal: true });
}

// the kind's glyph in a soft square, where there is no limit to show
function glyph(c, g, acc) {
    c.roundRect(PX - 38, PY - 38, 76, 76, 22, C.glyphRim);
    c.roundRect(PX - 37, PY - 37, 74, 74, 21, C.pod);
    c.roundRect(PX - 37, PY - 37, 74, 74, 21, C.glyphBg);
    const s = 0.72, ink = C.text;
    if (g === 'light') {
        c.roundRect(PX - 13, PY - 28, 26, 56, 9, C.dim);
        c.roundRect(PX - 12, PY - 27, 24, 54, 8, [11, 13, 16, 255]);
        c.circle(PX, PY - 15, 6.5, C.red);
        c.circle(PX, PY, 6.5, [90, 69, 19, 255]);
        c.circle(PX, PY + 15, 6.5, [18, 61, 37, 255]);
    } else if (g === 'bump' || g === 'school') {
        c.convex([[PX, PY - 27], [PX + 28, PY + 21], [PX - 28, PY + 21]], C.sign);
        c.convex([[PX, PY - 16], [PX + 19, PY + 16], [PX - 19, PY + 16]], C.white);
        if (g === 'bump') {
            c.roundRect(PX - 15, PY + 9, 30, 3, 1.5, C.ink);
            const hump = [];
            for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; hump.push([PX - 8 * Math.cos(a), PY + 10 - 7 * Math.sin(a)]); }
            c.convex(hump, C.ink);
        } else {
            [[-5, 0], [5, 2]].forEach(([dx, dy]) => {
                c.circle(PX + dx, PY - 4 + dy, 2.6, C.ink);
                c.roundRect(PX + dx - 2, PY + dy, 4, 9, 1.5, C.ink);
            });
        }
    } else if (g === 'mobile') {
        c.convex([[PX - 18 * s * 1.3, PY + 15], [PX - 8, PY - 5], [PX - 2, PY - 5], [PX - 11, PY + 15]], ink);
        c.convex([[PX - 8, PY - 5], [PX + 9, PY - 5], [PX + 5, PY + 3], [PX - 11, PY + 3]], ink);
        c.arc(PX + 3, PY - 3, 12, 15, 0, 90, acc, { round: true });
        c.arc(PX + 3, PY - 3, 21, 24, 0, 90, alpha(acc, 0.6), { round: true });
    } else if (g === 'section') {
        c.circle(PX - 18, PY, 6, ink); c.circle(PX + 18, PY, 6, ink);
        for (let x = PX - 9; x < PX + 10; x += 6) c.roundRect(x, PY - 1.5, 3, 3, 1.5, C.dim);
    } else {
        // a camera
        c.roundRect(PX - 20, PY - 11, 40, 26, 6, ink);
        c.roundRect(PX - 8, PY - 17, 16, 7, 2.5, ink);
        c.circle(PX, PY + 2, 8.5, C.pod);
        c.circle(PX, PY + 2, 4.5, C.amber);
    }
}

/** the pod: the sign with its ring, or the glyph */
function pod(c, v, ring) {
    if (v.limit) {
        if (ring) {
            const f = frac(v), col = v.over ? C.red : near(v) ? C.amber : C.text;
            c.arc(PX, PY, 49, 53, 0, 360, v.over ? [255, 255, 255, 30] : C.track);
            if (f > 0.005) c.arc(PX, PY, 49, 53, 0, Math.min(360, 360 * f), col, { round: true });
        }
        sign(c, v.limit, 40);
        return;
    }
    const g = v.kind === 'red' ? 'light' : v.kind === 'mobile' ? 'mobile' : v.kind === 'bump' ? 'bump' : v.kind === 'school' ? 'school' : isCam(v) ? 'camera' : 'section';
    glyph(c, g, C.violet);
}

/** what the label says */
function label(v, w) {
    if (v.over && v.limit) return isCam(v) ? w.over : w.section;
    if (!isCam(v)) return w.section;
    if (v.kind === 'red') return w.red;
    if (v.kind === 'mobile') return w.mobile;
    if (v.kind === 'bump') return w.bump;
    if (v.kind === 'school') return w.school;
    return v.limit ? w.fixed : w.unknown;
}

function draw(c, v, lang, opts) {
    const withTexts = !opts || opts.texts !== false;
    const w = words(lang), over = !!(v.over && v.limit);
    c.clear([0, 0, 0, 0]);
    // the card: graphite, or red over the limit (a faint red halo round it)
    if (over) {
        [[8, 0.10], [5, 0.16]].forEach(([g, a]) => c.strokeRoundRect(4 - g / 2 + 2, 4 - g / 2 + 2, W - 8 + g - 4, H - 8 + g - 4, 30, g, alpha(C.red, a)));
        c.card(4, 4, W - 8, H - 8, 28, [[0, C.red0], [1, C.red1]]);
        c.strokeRoundRect(4, 4, W - 8, H - 8, 28, 2.5, C.red);
    } else {
        c.card(4, 4, W - 8, H - 8, 28, [[0, C.glass0], [1, C.glass1]]);
        c.strokeRoundRect(4, 4, W - 8, H - 8, 28, 1.5, v.kind === 'mobile' && isCam(v) ? alpha(C.violet, 0.45) : [255, 255, 255, 16]);
        c.roundRect(32, 5, W - 64, 1, 0.5, C.hi);
    }
    pod(c, v, true);

    // the label row: a motorway's shield and where to, or what it is
    const lc = over ? C.redText : C.dim;
    if (v.mode === 'road' && v.ref && !over) {
        c.roundRect(X, 20, 44, 24, 5, C.white);
        c.roundRect(X + 1.5, 21.5, 41, 21, 4, C.shield);
        c.text(v.ref, X + 22, 38, 18, C.white, { font: 'bold', align: 'center', literal: true });
        if (v.to) c.text(plain(w.to + ' ' + v.to).toUpperCase(), X + 54, 38, 18, lc, { font: 'label', literal: true, spacing: 1.5 });
    } else {
        c.text(plain(label(v, w)), X, 38, 18, lc, { font: 'label', literal: true, spacing: 1.5 });
    }

    // the right side's still words, and the chip's pill
    if (over) {
        c.text(isCam(v) ? w.past : w.avgPast, RX, 40, 16, C.redText, { font: 'label', align: 'right', literal: true, spacing: 1.5 });
        c.roundRect(RX - 96, 58, 96, 48, 15, C.red);
    } else if (isCam(v)) {
        if (v.kmh != null) c.text(w.you, RX, 40, 16, C.faint, { font: 'label', align: 'right', literal: true, spacing: 1.5 });
    } else if (most(v) != null) {
        c.text(w.most, RX, 62, 16, C.faint, { font: 'label', align: 'right', literal: true, spacing: 1.5 });
    }

    if (withTexts) {
        const T = texts(c, v, lang);
        ['num', 'unit', 'chip', 'remain', 'you'].forEach((n) => { const t = T[n]; if (t) c.text(t.str, t.x, t.y, t.size, t.color, { font: t.font, align: t.align, literal: true }); });
    }
    return c;
}

/** the view's colour for the page around it: red over the limit, amber at it, else the app's amber */
function accent(v) {
    return v && v.over && v.limit ? '#ff3d33' : '#ffb21a';
}

/**
 * (0.8.0) The HUD's warning: the sign (or the kind's glyph) and the distance beside it, no card (black is clear on the
 * HUD); the number red while over. HW x HH; hudKey: what changes its picture.
 */
const HW = 300, HH = 132;
function hudKey(v, lang) {
    if (!v) return '';
    return [lang, v.key, v.mode, v.kind, v.limit, v.over ? 1 : 0, isCam(v) ? distText(v.d) : Math.round(v.avg)].join('|');
}
function drawHud(c, v, lang) {
    c.clear([0, 0, 0, 0]);
    if (v.limit) sign(c, v.limit, 44);
    else pod(c, v, false);
    const [num, unit] = isCam(v) ? distParts(v.d) : [String(Math.round(v.avg)), 'km/h'];
    c.text(num, 134, 86, 56, v.over ? C.red : C.text, { font: 'num', literal: true });
    c.text(unit, 134 + c.textWidth(num, 56, { font: 'num', literal: true }) + 6, 86, 24, C.dim, { font: 'label', literal: true });
    return c;
}

/** the pod alone (the sign, or the kind's glyph), on an H x H canvas: the page's Drive tab */
function podOnly(c, v) { c.clear([0, 0, 0, 0]); pod(c, v, false); return c; }

module.exports = { pod: podOnly, draw, key, ident, texts, barKey, LIVE, BAR, W, H, distText, plain, accent, HW, HH, hudKey, drawHud, near, most };

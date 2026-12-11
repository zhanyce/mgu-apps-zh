'use strict';

// Compact vector previews for the BMW-inspired X5 cluster layouts.
const ACCENT = {
    x5_apex: '#4fb4ff',
    x5_halo: '#377dff',
    x5_classic: '#a9d7ff',
    x5_vantage: '#0099e0',
};
const FG = '#f4f7fb', DIM = '#9aa8bb', TRACK = '#455161', RED = '#e82e38';
const MSTRIPE = ['#4fb4ff', '#3057c9', RED];

function draw(cv, name, x, y, w, h) {
    const s = Math.min(w / 888, h / 333), ox = x + (w - 888 * s) / 2, oy = y + (h - 333 * s) / 2;
    const X = (v) => ox + v * s, Y = (v) => oy + v * s, A = ACCENT[name] || '#4fb4ff';
    const text = (str, tx, ty, px, c, align, font) => cv.text(str, X(tx), Y(ty), Math.max(7, px * s), c || FG,
        { align: align || 'center', font: font || 'label', literal: true });
    const line = (x1, y1, x2, y2, width, c) => cv.line(X(x1), Y(y1), X(x2), Y(y2), Math.max(1, width * s), c);
    const arc = (cx, cy, r, start, sweep, lit, c, width) => {
        const px = width || 8, r0 = Math.max(0, (r - px / 2) * s), r1 = (r + px / 2) * s;
        cv.arc(X(cx), Y(cy), r0, r1, start, start + sweep, TRACK, { round: true });
        if (lit > 0) cv.arc(X(cx), Y(cy), r0, r1, start, start + sweep * Math.min(1, lit), c || A, { round: true });
    };
    const dial = (cx, cy, r, label, value, c, progress) => {
        arc(cx, cy, r, 225, 270, progress == null ? 0.68 : progress, c || A, Math.max(5, r * 0.1));
        text(label, cx, cy - 29, Math.max(10, r * 0.22), DIM, 'center', 'bold');
        text(value, cx, cy + 12, Math.max(17, r * 0.40), FG, 'center', 'bold');
    };
    const speed = (cx, cy, px) => {
        text('128', cx, cy, px, FG, 'center', 'bold');
        text('km/h', cx, cy + px * 0.38, Math.max(12, px * 0.19), DIM);
    };
    const logo = (tx, ty) => {
        MSTRIPE.forEach((c, i) => line(tx + i * 8, ty + 10, tx + i * 8 + 7, ty - 2, 5, c));
        text('M POWER', tx + 42, ty + 7, 14, FG, 'left', 'bold');
    };

    // A clean black instrument field with a restrained M tricolour wordmark.
    cv.fillRect(X(40), Y(32), Math.max(2, 3 * s), Math.max(10, 20 * s), A);
    line(58, 50, 830, 50, 1.4, '#ffffff30');
    text('X5 DRIVER DISPLAY', 810, 43, 11, A, 'right');
    text('5:34 PM', 810, 82, 17, FG, 'right', 'bold');
    logo(78, 70);

    if (name === 'x5_apex') {
        // M Digital: the angular speed and rev chevrons from BMW's M cluster language.
        const blue = '#4b8fff', red = '#e82e38';
        cv.polyline([[246, 91], [207, 118], [207, 244], [273, 282], [345, 282]].map((p) => [X(p[0]), Y(p[1])]), Math.max(2, 5 * s), blue);
        cv.polyline([[642, 91], [681, 118], [681, 244], [615, 282], [543, 282]].map((p) => [X(p[0]), Y(p[1])]), Math.max(2, 5 * s), red);
        line(248, 102, 354, 102, 2, blue); line(640, 102, 534, 102, 2, red);
        line(278, 278, 374, 278, 2, blue); line(610, 278, 514, 278, 2, red);
        for (let i = 0; i < 26; i++) {
            const yy = 122 + i * 4.5, xx = 216 + Math.abs(yy - 218) * 0.2;
            cv.fillRect(X(xx), Y(yy), Math.max(2, 3 * s), Math.max(2, 2 * s), i > 22 ? red : blue);
            cv.fillRect(X(888 - xx - 3), Y(yy), Math.max(2, 3 * s), Math.max(2, 2 * s), i > 22 ? red : blue);
        }
        dial(136, 190, 37, 'BATTERY', '72%', blue); dial(752, 190, 37, 'RANGE', '330', blue);
        text('M POWER', 444, 82, 15, FG, 'center', 'bold');
        text('128', 444, 173, 68, FG, 'center', 'bold'); text('km/h', 444, 199, 14, DIM);
        text('D3', 444, 235, 29, blue, 'center', 'bold'); text('COMFORT', 444, 260, 11, DIM);
        text('FUEL  72%', 250, 302, 11, FG); text('OIL  88°', 638, 302, 11, FG);
    } else if (name === 'x5_halo') {
        // M Track: two clear, independent gauges; the center remains reserved for Waze.
        dial(300, 174, 81, 'SPEED', '128', A, 0.7);
        arc(588, 174, 81, 225, 270, 0.67, RED, 10);
        text('ENGINE RPM', 588, 163, 10, DIM, 'center', 'bold');
        text('4200', 588, 191, 22, FG, 'center', 'bold');
        dial(110, 183, 38, 'BATTERY', '72%', A); dial(778, 183, 38, 'RANGE', '330', A);
        text('D', 444, 244, 31, A, 'center', 'bold'); text('COMFORT', 444, 270, 11, DIM);
        text('ENGINE  92°', 300, 306, 12, FG); text('OIL  88°', 588, 306, 12, FG);
    } else if (name === 'x5_classic') {
        // E46-inspired analogue twin dials, with a clear centre and restrained chrome-blue trim.
        dial(265, 183, 91, 'SPEED', '128', '#dce7f3', 0.7);
        dial(623, 183, 91, 'RPM x1000', '4.2', RED, 0.56);
        dial(112, 185, 34, 'BATTERY', '72%', '#77ccff'); dial(776, 185, 34, 'RANGE', '330', '#77ccff');
        text('E46  M3', 444, 98, 16, FG, 'center', 'bold'); text('D3', 444, 204, 34, RED, 'center', 'bold');
        text('COMFORT', 444, 235, 11, DIM); text('ENGINE  92°  ·  OIL  88°', 444, 302, 11, FG);
    } else if (name === 'x5_vantage') {
        // M Hybrid: Waze has a reserved central window; speed and gear sit below it.
        dial(163, 178, 48, 'BATTERY', '72%', A); dial(725, 178, 48, 'RANGE', '330', A);
        cv.strokeRoundRect(X(300), Y(80), 288 * s, 116 * s, 16 * s, Math.max(1, 2 * s), '#657488');
        cv.fillRect(X(310), Y(90), 268 * s, 96 * s, '#070b10');
        cv.polyline([[335, 164], [375, 139], [409, 149], [450, 116], [492, 132], [550, 101]].map((p) => [X(p[0]), Y(p[1])]), Math.max(2, 5 * s), '#82c9f3');
        cv.polyline([[355, 98], [390, 127], [382, 155], [411, 180]].map((p) => [X(p[0]), Y(p[1])]), Math.max(1, 3 * s), '#4e7187');
        speed(444, 232, 48); text('D', 444, 282, 23, A, 'center', 'bold');
        text('ENGINE  92°  ·  OIL  88°', 444, 312, 11, FG);
    } else {
        speed(444, 160, 64); text('D', 444, 230, 32, A, 'center', 'bold');
    }
    return true;
}

module.exports = { draw };

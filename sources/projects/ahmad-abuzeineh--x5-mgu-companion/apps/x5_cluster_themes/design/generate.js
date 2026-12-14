'use strict';

// Source of truth for the X5 driver's new cluster designs. Run with:
//   node apps/x5_cluster_themes/design/generate.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Canvas } = require('../../../kit/runtime/canvas');

const ROOT = path.resolve(__dirname, '..');
const APP_FILE = path.join(ROOT, 'app.json');
const LAYOUT_DIR = path.join(ROOT, 'hud', 'layouts');
const PREVIEW_DIR = path.join(ROOT, 'hud', 'previews');
const designs = [
    { id: 'x5_apex', name: 'M Digital', tag: 'G05 646 · fuel / oil', color: '#4fb4ff', kind: 'digital', widgetEnd: 646 },
    { id: 'x5_halo', name: 'M Track', tag: '720 · cover BMW strip', color: '#377dff', kind: 'twin', widgetEnd: 720 },
    { id: 'x5_classic', name: 'E46 Classic', tag: '590 · safe baseline', color: '#a9d7ff', kind: 'classic', widgetEnd: 590 },
    { id: 'x5_vantage', name: 'Hybrid Map', tag: 'G05 646 · map + temps', color: '#e82e38', kind: 'map', widgetEnd: 646 },
];
// A G05 X5 xDrive45e layout measured by another ID7 cluster app puts the OEM
// information strip at y=646. Compare measured edge, full-panel coverage, and a
// conservative control so the car photos tell us which boundary works on this X5.
const BMW_STRIP_Y = 646;
const CONSERVATIVE_WIDGET_END_Y = 590;

const text = (id, x, y, w, h, value, font, color, align, toggle) => {
    const out = { id, type: 'text', z: 5, x, y, w, h, text: value, font, color: color || 'fg', align: align || 'center' };
    if (toggle) out.toggle = toggle;
    return out;
};
const arc = (id, x, y, size, signal, max, color, width, toggle) => {
    const out = { id, type: 'arc', class: 'content', z: 2, x, y, w: size, h: size, signal, min: 0, max, color,
        start: 225, sweep: 270, width: width || 9, trackColor: 'arcTrack' };
    if (toggle) out.toggle = toggle;
    return out;
};

function base(d, widgets, mapHole) {
    const background = { id: 'background', type: 'fill', class: 'content', z: 0, x: 0, y: 0, w: 1920, h: 720, color: 'bg' };
    if (mapHole) {
        background.holeWhen = 'mapUp';
        background.hole = mapHole;
        background.holeInset = 8;
        background.holeRadius = 28;
    }
    const result = {
        schemaVersion: 2,
        name: d.name,
        theme: d.id,
        // Keep the left, centre and right readouts in separate compact image sheets.
        // A single transparent sheet spanning most of the cluster wastes pixel memory
        // and can be refused when another cluster app is active.
        imageConnections: 3,
        packWaste: 12,
        _about: 'Compare G05 measured 646px edge, full 720px coverage, and 590px safe control.',
        bottomStrip: {
            background: 'background', visibleHeight: d.widgetEnd, coveredHeight: d.widgetEnd === 720 ? 720 : BMW_STRIP_Y,
            overlayVisibleHeight: d.widgetEnd, overlayCoveredHeight: d.widgetEnd === 720 ? 720 : BMW_STRIP_Y, clear: [0, 0, 0, 0],
        },
        widgets: [background].concat(widgets),
    };
    if (widgets.some((w) => w.id === 'digital_dash')) result.bottomStrip.overlay = 'digital_dash';
    return result;
}

function batteryDial(x, y, size, prefix) {
    const compact = size <= 130;
    return [
        arc(prefix + '_ring', x, y, size, 'hvSoc', 100, 'accent', 9, 'showBattery'),
        text(prefix + '_label', x, y + size * 0.19, size, compact ? 20 : 30, 'BATTERY', 'r_label', 'dim', 'center', 'showBattery'),
        text(prefix + '_value', x, y + size * (compact ? 0.44 : 0.40), size, compact ? 38 : 55, '{{hvSoc}}%', 'c_val', 'fg', 'center', 'showBattery'),
    ];
}

function rangeDial(x, y, size, prefix) {
    const compact = size <= 130;
    return [
        arc(prefix + '_ring', x, y, size, 'range', 600, 'accent', 8),
        text(prefix + '_label', x, y + size * 0.19, size, compact ? 20 : 30, 'RANGE', 'r_label', 'dim'),
        text(prefix + '_value', x, y + size * (compact ? 0.38 : 0.40), size, compact ? 38 : 55, '{{range}}', 'c_val', 'fg'),
        text(prefix + '_unit', x, y + size * (compact ? 0.70 : 0.73), size, compact ? 20 : 30, '{{u:distLc}}', 'r_label', 'dim'),
    ];
}

function infoWidgets() {
    return [
        // The instrument hood drops over the far-right edge. Keep the clock below that contour.
        text('clock', 1510, 145, 270, 38, '{{time}} {{ampm}}', 'c_val', 'fg', 'right', 'showClock'),
        text('coolant', 600, 540, 330, 26, 'ENGINE  {{coolant}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'),
        text('oil', 990, 540, 330, 26, 'OIL  {{oil}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'),
    ];
}

function mPowerWidgets() {
    return [
        text('m_power_wordmark', 1220, 95, 190, 38, 'M POWER', 'c_val', 'fg', 'left'),
        { id: 'm_power_stripe', type: 'stripe', class: 'content', z: 4, x: 1222, y: 138, w: 96, h: 8 },
    ];
}

function widgetsFor(d) {
    const w = [];
    const widgetEnd = d.widgetEnd || CONSERVATIVE_WIDGET_END_Y;
    w.push(...mPowerWidgets());
    if (d.kind === 'digital') {
        // One compositor effect draws the angular blue/red instrument frame and segmented scales.
        // Dynamic text and the two side gauges are packed separately by the renderer.
        w.push({
            id: 'digital_dash', type: 'sdash', class: 'content', z: 1, x: 0, y: 0, w: 1920, h: widgetEnd,
            // Keep the two scales tight around the centre lane. This leaves BMW's right gear
            // bracket and the optional M-car windows free instead of drawing a scale beneath them.
            geo: [150, 330, 570, 720], k: [-0.2, 0.05, 28], band: 40, inner: 54,
            scale: [500, 165], ticks: [26, 20], rpmMax: 8000,
            fuelSeg: [440, 606, 320, 616], oilSeg: [1480, 606, 1600, 616],
            // Live fuel/oil bars use the measured band above BMW's own strip.
            strip: [0, 0, 0, 0], topEnd: 790,
            holeWhen: 'mapUp', hole: [700, 160, 520, 290], holeInset: 8, holeRadius: 28,
            clear: [0, 0, 0, 0],
        });
        w.push(...batteryDial(95, 215, 188, 'digital_battery'));
        w.push(...rangeDial(1680, 300, 180, 'digital_range'));
        w.push(text('m_digital_title', 820, 204, 280, 34, 'M DIGITAL', 'c_val', 'fg', 'center'));
        w.push(text('clock', 1420, 140, 280, 38, '{{time}} {{ampm}}', 'c_val', 'fg', 'right', 'showClock'));
        w.push(text('speed', 800, 382, 320, 100, '{{speed}}', 'n_speed', 'fg', 'center', '!mapUp'));
        w.push(text('speed_unit', 810, 484, 300, 22, '{{u:speedLc}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('gear', 800, 510, 140, 50, '{{gearnum}}', 'n_gear', 'accent', 'center', '!mapUp'));
        w.push(text('mode', 950, 525, 210, 24, '{{mode}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('map_speed', 800, 451, 320, 58, '{{speed}}', 'c_speed', 'fg', 'center', 'mapUp'));
        w.push(text('map_speed_unit', 820, 510, 280, 22, '{{u:speedLc}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('map_gear', 800, 535, 140, 44, '{{gearnum}}', 'n_gear', 'accent', 'center', 'mapUp'));
        w.push(text('map_mode', 950, 545, 210, 24, '{{mode}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('coolant', 80, 482, 300, 34, 'ENGINE  {{coolant}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        w.push(text('oil', 1540, 482, 300, 34, 'OIL  {{oil}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        w.push(text('fuel_label', 305, 582, 150, 20, 'FUEL', 'r_label', 'dim', 'center'));
        w.push(text('oil_label', 1465, 582, 150, 20, 'OIL', 'r_label', 'dim', 'center'));
    } else if (d.kind === 'twin') {
        // M Track: a rev arc around a large central speed. With Waze open, the arc and
        // primary readout yield the centre to the map; compact speed/gear return below it.
        w.push(arc('rev_ring', 845, 382, 200, 'rpm', 7000, 'accent', 12, '!mapUp'));
        w.push(...batteryDial(335, 238, 220, 'sport_battery'));
        w.push(...rangeDial(1680, 300, 180, 'sport_range'));
        // Keep the numeric tach beside the speed ring; putting it in the ring makes it
        // collide with the speed digits at normal (and map) speeds.
        w.push(text('rpm_label', 1200, 470, 190, 24, 'ENGINE RPM', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('rpm_value', 1200, 496, 190, 40, '{{rpm}}', 'c_val', 'fg', 'center', '!mapUp'));
        w.push(text('speed', 790, 405, 340, 84, '{{speed}}', 'n_speed', 'fg', 'center', '!mapUp'));
        w.push(text('speed_unit', 815, 490, 290, 20, '{{u:speedLc}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('gear', 800, 520, 140, 48, '{{gearnum}}', 'n_gear', 'accent', 'center', '!mapUp'));
        w.push(text('mode', 950, 532, 200, 24, '{{mode}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('map_speed', 800, 451, 320, 58, '{{speed}}', 'c_speed', 'fg', 'center', 'mapUp'));
        w.push(text('map_speed_unit', 820, 510, 280, 22, '{{u:speedLc}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('map_gear', 800, 535, 140, 44, '{{gearnum}}', 'n_gear', 'accent', 'center', 'mapUp'));
        w.push(text('map_mode', 950, 545, 210, 24, '{{mode}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('clock', 1420, 140, 280, 38, '{{time}} {{ampm}}', 'c_val', 'fg', 'right', 'showClock'));
        w.push(text('coolant', 190, 600, 350, 30, 'ENGINE  {{coolant}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        w.push(text('oil', 1380, 600, 350, 30, 'OIL  {{oil}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        if (widgetEnd === 720) {
            // Full-panel experiment: replace the factory bottom row with a compact,
            // readable footer so this option doesn't leave a blank band at the bottom.
            w.push(text('footer_time', 75, 674, 300, 26, '{{time}} {{ampm}}', 'r_label', 'fg', 'left', 'showClock'));
            w.push(text('footer_range', 410, 674, 330, 26, 'RANGE  {{range}} {{u:distLc}}', 'r_label', 'fg', 'center'));
            w.push(text('footer_outside', 1510, 674, 330, 26, 'OUTSIDE  {{ambient}}°{{u:temp}}', 'r_label', 'fg', 'right'));
        }
    } else if (d.kind === 'classic') {
        // E46-inspired twin instruments, leaving the centre clear for the map or the gear readout.
        w.push(arc('classic_speed_ring', 225, 135, 390, 'speed', 260, 'accent', 11));
        w.push(arc('classic_rpm_ring', 1670, 300, 190, 'rpm', 8000, 'hot', 11));
        w.push(text('classic_speed_label', 270, 244, 300, 28, 'SPEED', 'r_label', 'dim'));
        w.push(text('classic_speed', 270, 274, 300, 95, '{{speed}}', 'c_speed', 'fg'));
        w.push(text('classic_speed_unit', 285, 372, 270, 24, '{{u:speedLc}}', 'r_label', 'dim'));
        w.push(text('classic_rpm_label', 1668, 332, 194, 24, 'ENGINE RPM', 'r_label', 'dim'));
        w.push(text('classic_rpm', 1668, 356, 194, 48, '{{rpm}}', 'c_val', 'fg'));
        w.push(text('classic_rpm_unit', 1668, 404, 194, 22, 'RPM', 'r_label', 'dim'));
        w.push(text('classic_gear', 840, 414, 240, 70, '{{gearnum}}', 'n_gear', 'accent', 'center', '!mapUp'));
        w.push(text('classic_mode', 770, 488, 380, 26, '{{mode}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('classic_map_speed', 800, 451, 320, 58, '{{speed}}', 'c_speed', 'fg', 'center', 'mapUp'));
        w.push(text('classic_map_unit', 820, 510, 280, 18, '{{u:speedLc}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('classic_map_gear', 800, 535, 140, 44, '{{gearnum}}', 'n_gear', 'accent', 'center', 'mapUp'));
        w.push(text('classic_map_mode', 950, 545, 210, 24, '{{mode}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(...batteryDial(55, 450, 125, 'classic_battery'));
        w.push(...rangeDial(1690, 450, 125, 'classic_range'));
        w.push(text('clock', 1420, 140, 280, 38, '{{time}} {{ampm}}', 'c_val', 'fg', 'right', 'showClock'));
        w.push(text('coolant', 470, 550, 300, 30, 'ENGINE  {{coolant}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        w.push(text('oil', 1160, 550, 300, 30, 'OIL  {{oil}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
    } else {
        // Map first: its own window, twin hybrid gauges at the sides, and speed/gear below the map.
        w.push(...batteryDial(265, 220, 220, 'map_battery'));
        w.push(...rangeDial(1680, 300, 180, 'map_range'));
        w.push(arc('speed_ring', 845, 382, 200, 'speed', 260, 'accent', 12, '!mapUp'));
        w.push(text('speed', 790, 405, 340, 84, '{{speed}}', 'n_speed', 'fg', 'center', '!mapUp'));
        w.push(text('speed_unit', 815, 490, 290, 20, '{{u:speedLc}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('gear', 800, 520, 140, 48, '{{gearnum}}', 'n_gear', 'accent', 'center', '!mapUp'));
        w.push(text('mode', 950, 532, 200, 24, '{{mode}}', 'r_label', 'dim', 'center', '!mapUp'));
        w.push(text('map_speed', 800, 451, 320, 58, '{{speed}}', 'c_speed', 'fg', 'center', 'mapUp'));
        w.push(text('map_speed_unit', 820, 510, 280, 22, '{{u:speedLc}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('map_gear', 800, 535, 140, 44, '{{gearnum}}', 'n_gear', 'accent', 'center', 'mapUp'));
        w.push(text('map_mode', 950, 545, 210, 24, '{{mode}}', 'r_label', 'dim', 'center', 'mapUp'));
        w.push(text('clock', 1420, 140, 280, 38, '{{time}} {{ampm}}', 'c_val', 'fg', 'right', 'showClock'));
        w.push(text('coolant', 190, 600, 350, 30, 'ENGINE  {{coolant}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
        w.push(text('oil', 1380, 600, 350, 30, 'OIL  {{oil}}°{{u:temp}}', 'r_label', 'fg', 'center', 'showTemps'));
    }
    return w;
}

function validateCarGeometry(d, widgets) {
    const reserved = [
        ['BMW top cowl', [730, 0, 460, 128]],
        ['BMW gear bracket', [1410, 262, 252, 192]],
        ['BMW eDrive readout', [1770, 170, 150, 95]],
        ['BMW bottom strip', [0, BMW_STRIP_Y, 1920, 720 - BMW_STRIP_Y]],
        // Conservative M-car windows reported by Cluster Layouts users; map pixels are
        // intentionally exempt because the map occupies the instrument's centre window.
        ['M-car window 1', [793, 289, 246, 92]],
        ['M-car window 2', [1223, 328, 171, 78]],
    ];
    const overlaps = (a, b) => a.x < b[0] + b[2] && a.x + a.w > b[0] && a.y < b[1] + b[3] && a.y + a.h > b[1];
    for (const w of widgets) {
        if (w.type === 'fill' || w.type === 'sdash') continue; // intentional opaque dashboard surfaces
        const maxY = d.widgetEnd || CONSERVATIVE_WIDGET_END_Y;
        if (w.y < 0 || w.x < 0 || w.x + w.w > 1920 || w.y + w.h > maxY) {
            throw new Error(d.name + ': ' + w.id + ' goes outside the visible dashboard area');
        }
        if (w.id.indexOf('map_') === 0 || w.id.indexOf('classic_map_') === 0) continue;
        const zone = reserved.find((entry) => !(d.widgetEnd === 720 && entry[0] === 'BMW bottom strip') && overlaps(w, entry[1]));
        if (zone) throw new Error(d.name + ': ' + w.id + ' overlaps ' + zone[0]);
    }
    const labels = widgets.filter((w) => w.type === 'text');
    const mutuallyExclusive = (a, b) => (a.toggle === 'mapUp' && b.toggle === '!mapUp') || (a.toggle === '!mapUp' && b.toggle === 'mapUp');
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j];
        if (mutuallyExclusive(a, b)) continue;
        if (overlaps(a, [b.x, b.y, b.w, b.h])) throw new Error(d.name + ': text ' + a.id + ' overlaps text ' + b.id);
    }
}

function preview(d, width, height) {
    const cv = new Canvas(width, height), s = width / 888, accent = d.color;
    const fg = '#f5f7fb', dim = '#9aa8bb', track = '#303b49';
    const t = (str, x, y, size, color, align, font) => cv.text(str, x * s, y * s, size * s, color || fg,
        { align: align || 'center', font: font || 'label', literal: true });
    const r = (x, y, w, h, rad, color, sw) => cv.strokeRoundRect(x * s, y * s, w * s, h * s, rad * s, (sw || 2) * s, color);
    const f = (x, y, w, h, color) => cv.fillRect(x * s, y * s, w * s, h * s, color);
    const line = (x1, y1, x2, y2, width, color) => cv.line(x1 * s, y1 * s, x2 * s, y2 * s, width * s, color);
    const ring = (cx, cy, rad, start, end, color, width) => {
        cv.arc(cx * s, cy * s, (rad - width / 2) * s, (rad + width / 2) * s, start, end, color, { round: true });
    };
    const dial = (cx, cy, rad, label, value, color) => {
        ring(cx, cy, rad, 0, 360, track, 4);
        ring(cx, cy, rad, 225, 465, color, 5);
        t(label, cx, cy - 25, 10, dim, 'center', 'bold');
        t(value, cx, cy + 12, 18, fg, 'center', 'num');
    };
    cv.clear('#000000');
    f(38, 30, 3, 250, accent);
    f(75, 63, 738, 2, '#29333f');
    t('M POWER', 566, 49, 17, '#c4cfdd', 'left', 'bold');
    t('X5 DRIVER DISPLAY', 810, 54, 11, accent, 'right', 'label');
    t('5:34 PM', 810, 88, 17, fg, 'right', 'bold');
    const mstripe = (x, y, ww) => {
        f(x, y, ww / 3, 7, '#4fb4ff'); f(x + ww / 3, y, ww / 3, 7, '#3057c9'); f(x + 2 * ww / 3, y, ww / 3, 7, '#e82e38');
    };
    mstripe(566, 65, 44);
    if (d.kind === 'digital') {
        const blue = '#4b8fff', red = '#e82e38';
        cv.polyline([[333, 71], [333, 274], [359, 288], [385, 288]].map((p) => [p[0] * s, p[1] * s]), Math.max(2, 5 * s), blue);
        cv.polyline([[555, 71], [555, 274], [529, 288], [503, 288]].map((p) => [p[0] * s, p[1] * s]), Math.max(2, 5 * s), red);
        line(333, 71, 444, 71, 2, blue); line(555, 71, 444, 71, 2, red);
        line(358, 288, 408, 288, 2, blue); line(530, 288, 480, 288, 2, red);
        for (let i = 0; i < 26; i++) {
            const yy = 83 + i * 7.1;
            f(343, yy, 3, 3, i > 22 ? red : blue); f(542, yy, 3, 3, i > 22 ? red : blue);
        }
        dial(87, 143, 39, 'BATTERY', '72%', blue); dial(818, 180, 39, 'RANGE', '330', blue);
        t('M DIGITAL', 444, 100, 16, fg, 'center', 'bold');
        t('128', 444, 211, 62, fg, 'center', 'num'); t('km/h', 444, 232, 13, dim);
        t('D3', 444, 257, 27, blue, 'center', 'bold'); t('COMFORT', 444, 278, 10, dim);
        t('FUEL  72%', 244, 286, 10, fg); t('OIL  88°', 644, 286, 10, fg);
    } else if (d.kind === 'twin') {
        ring(444, 236, 60, 0, 360, track, 4); ring(444, 236, 60, 225, 465, accent, 6);
        dial(206, 161, 50, 'BATTERY', '72%', accent); dial(818, 180, 39, 'RANGE', '330', accent);
        t('ENGINE RPM', 600, 220, 10, dim); t('4200', 600, 239, 17, fg, 'center', 'num');
        t('128', 444, 226, 47, fg, 'center', 'num'); t('km/h', 444, 244, 11, dim);
        t('D3', 444, 267, 23, accent, 'center', 'num'); t('COMFORT', 444, 286, 9, dim);
        t('ENGINE  92°', 278, 286, 10, fg); t('OIL  88°', 636, 286, 10, fg);
    } else if (d.kind === 'classic') {
        dial(194, 153, 88, 'SPEED', '128', '#dce7f3', 0.7);
        dial(816, 183, 44, 'RPM x1000', '4.2', '#e82e38', 0.56);
        dial(54, 251, 29, 'BATTERY', '72%', '#77ccff'); dial(814, 260, 29, 'RANGE', '330', '#77ccff');
        t('E46  M3', 444, 75, 14, fg, 'center', 'bold'); t('D3', 444, 218, 32, '#e82e38', 'center', 'bold');
        t('COMFORT', 444, 247, 10, dim); t('ENGINE  92°', 248, 286, 11, fg); t('OIL  88°', 632, 286, 11, fg);
    } else {
        dial(173, 153, 48, 'BATTERY', '72%', accent); dial(818, 180, 39, 'RANGE', '330', accent);
        r(324, 74, 240, 134, 18, '#526072', 1);
        f(332, 82, 224, 118, '#070b10');
        const road = '#7192a6';
        cv.polyline([[335 * s, 164 * s], [375 * s, 139 * s], [409 * s, 149 * s], [450 * s, 116 * s], [492 * s, 132 * s], [550 * s, 101 * s]], 5 * s, road);
        cv.polyline([[355 * s, 98 * s], [389 * s, 127 * s], [382 * s, 155 * s], [411 * s, 180 * s]], 3 * s, '#546e82');
        t('128', 444, 244, 42, fg, 'center', 'num'); t('km/h', 444, 260, 11, dim);
        t('D3', 444, 280, 21, accent, 'center', 'num'); t('ENGINE  92°', 274, 288, 10, fg); t('OIL  88°', 624, 288, 10, fg);
    }
    // Show the fixed G05 factory overlays so the picker preview matches the on-car composition.
    f(338, 0, 213, 59, '#020304');
    f(652, 121, 117, 89, '#07090d'); r(652, 121, 117, 89, 8, '#202630', 1);
    f(818, 79, 70, 44, '#090c11'); r(818, 79, 70, 44, 6, '#252b34', 1);
    f(0, 299, 888, 34, '#11161d'); line(0, 299, 888, 299, 2, '#303b49');
    t('7:53', 64, 320, 10, dim, 'left'); t('P', 444, 320, 12, fg, 'center', 'bold');
    t('RANGE 321 km', 820, 320, 10, dim, 'right');
    const png = zlib.deflateSync(Buffer.from(cv.d));
    return { w: width, h: height, z: png.toString('base64') };
}

function writeJson(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n'); }

const mapHole = [700, 160, 520, 290];
for (const d of designs) {
    const widgets = widgetsFor(d);
    validateCarGeometry(d, widgets);
    writeJson(path.join(LAYOUT_DIR, d.id + '.json'), base(d, widgets, mapHole));
    writeJson(path.join(PREVIEW_DIR, d.id + '.json'), { big: preview(d, 888, 333), small: preview(d, 280, 105) });
}
for (const dir of [LAYOUT_DIR, PREVIEW_DIR]) {
    const keep = new Set(designs.map((d) => d.id + '.json'));
    for (const file of fs.readdirSync(dir)) {
        if (/\.json$/i.test(file) && !keep.has(file)) fs.unlinkSync(path.join(dir, file));
    }
}

const app = JSON.parse(fs.readFileSync(APP_FILE, 'utf8'));
app.title = 'X5 Driver Display';
app.description = 'Four sporty cluster designs; compare measured G05 646px, full 720px, and safe 590px coverage';
app.version = '1.8.3';
app.screens[0].title = 'X5 Driver Display';
app.screens[0].buttons = [];
const extras = [
    { key: 'showClock', label: 'Show clock on the cluster', type: 'bool', default: true },
    { key: 'showBattery', label: 'Show hybrid battery gauge', type: 'bool', default: true },
    { key: 'showTemps', label: 'Show engine and oil temperature', type: 'bool', default: true },
];
app.settings = app.settings.filter((s) => !extras.some((x) => x.key === s.key));
// This app intentionally has no holiday option: seasonal bulb strings looked decorative rather than sporty.
app.settings = app.settings.filter((s) => s.key !== 'holiday');
const mapIndex = app.settings.findIndex((s) => s.key === 'mapInTheme');
app.settings.splice.apply(app.settings, [mapIndex < 0 ? app.settings.length : mapIndex + 1, 0].concat(extras));
const layouts = [['off', "BMW's original display"], ...designs.map((d) => [d.id, d.name])];
const migrateDefaults = new Set(['hudLayout', 'byMode', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric', 'autoStart', 'demo']);
app.settings = app.settings.filter((s) => s.key !== 'keepStrip');
for (const setting of app.settings) {
    if (migrateDefaults.has(setting.key)) setting.reset = 2;
    if (['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].includes(setting.key)) {
        setting.options = ['inHybrid', 'inElectric'].includes(setting.key)
            ? [['same', 'Same as the drive-mode design'], ...layouts]
            : layouts;
    }
    if (setting.key === 'hudLayout') { setting.label = 'Driver display design'; setting.default = 'x5_apex'; }
    if (setting.key === 'inComfort') setting.default = 'x5_halo';
    if (setting.key === 'inSport') setting.default = 'x5_apex';
    if (setting.key === 'inEco') setting.default = 'x5_halo';
    if (setting.key === 'inHybrid') setting.default = 'x5_vantage';
    if (setting.key === 'inElectric') setting.default = 'x5_halo';
    if (setting.key === 'autoStart') setting.default = false;
    if (setting.key === 'demo') { setting.default = 'off'; setting.label = 'Demo data (preview only)'; }
}
fs.writeFileSync(APP_FILE, JSON.stringify(app, null, 2) + '\n');

console.log('Generated ' + designs.length + ' redesigned X5 dashboards and previews.');

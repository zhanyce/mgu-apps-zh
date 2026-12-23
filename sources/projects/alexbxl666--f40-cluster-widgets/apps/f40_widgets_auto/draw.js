'use strict';
/**
 * draw.js - dessin en liste d'operations, sans dependance.
 * La meme liste est rejouee sur le Canvas du kit dans la voiture
 * (replayKit) et convertie en SVG pour les apercu hors voiture (toSvg),
 * donc l'apercu de la galerie et le rendu reel partagent le meme code.
 *
 * Geometrie panel 1920x720, d'apres la photo du compteur M d'Alex :
 *   arc vitesse gauche  x ~60..640    arc compte-tours droit x ~1280..1860
 *   logo M haut centre  y ~70..120    bande voyants bas      y > 640
 *   limitation bas gauche, N + temperature bas droite : jamais couverts.
 * Zone de dessin autorisee : x 560..1360, y 16..636. Le layer cluster-render
 * couvre exactement cette zone (800x660 a x=560), le reste du compteur BMW
 * n'est physiquement pas touche.
 */
var ZONE = { x: 0, y: 0, w: 1920, h: 720 };
var RED = '#e22739', GREEN = '#2fd27a', AMBER = '#ffb02e', WHITE = '#ffffff';

function ops() {
    var list = [];
    return {
        list: list,
        rect: function (x, y, w, h, c) { list.push({ k: 'rect', x: x, y: y, w: w, h: h, c: c }); },
        rrect: function (x, y, w, h, r, c) { list.push({ k: 'rrect', x: x, y: y, w: w, h: h, r: r, c: c }); },
        srrect: function (x, y, w, h, r, lw, c) { list.push({ k: 'srrect', x: x, y: y, w: w, h: h, r: r, lw: lw, c: c }); },
        circle: function (x, y, r, c) { list.push({ k: 'circle', x: x, y: y, r: r, c: c }); },
        arc: function (x, y, r0, r1, a0, a1, c) { list.push({ k: 'arc', x: x, y: y, r0: r0, r1: r1, a0: a0, a1: a1, c: c }); },
        line: function (x1, y1, x2, y2, lw, c) { list.push({ k: 'line', x1: x1, y1: y1, x2: x2, y2: y2, lw: lw, c: c }); },
        poly: function (pts, c) { list.push({ k: 'poly', pts: pts, c: c }); },
        spoly: function (pts, lw, c, closed) { list.push({ k: 'spoly', pts: pts, lw: lw, c: c, closed: !!closed }); },
        text: function (s, x, y, size, c, o) {
            o = o || {};
            list.push({ k: 'text', s: String(s), x: x, y: y, size: size, c: c,
                        align: o.align || 'left', font: o.font || 'label', spacing: o.spacing || 0 });
        }
    };
}
function alpha(hex, a) {
    var s = String(hex).replace('#', '');
    if (s.length === 3) s = s.split('').map(function (x) { return x + x; }).join('');
    var v = Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16);
    return '#' + s.slice(0, 6) + (v.length < 2 ? '0' + v : v);
}
function card(o, x, y, w, h, preset) {
    if (preset.bg > 0.03) {
        o.rrect(x, y, w, h, preset.radius, alpha(preset.palette.card, preset.bg));
        o.srrect(x, y, w, h, preset.radius, 2, alpha(preset.palette.accent, 0.35));
    }
}
function distText(m) {
    if (m === null || m === undefined) return '';
    return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1) + ' km';
}

/* Un panneau centre en (cx, cy), taille s (diametre). */
function sign(o, sg, cx, cy, s, preset) {
    var r = s / 2, p = preset.palette;
    if (sg.kind === 'limit' || sg.kind === 'next_limit' || sg.kind === 'limit_end') {
        o.circle(cx, cy, r, WHITE);
        o.arc(cx, cy, r * 0.78, r, 0, 360, sg.kind === 'limit_end' ? '#8a8f98' : RED);
        if (sg.value !== null && sg.value !== undefined) {
            o.text(sg.value, cx, cy + s * 0.16, s * 0.42, '#111111', { align: 'center', font: 'bold' });
        }
        if (sg.kind === 'limit_end') {
            o.line(cx - r * 0.7, cy + r * 0.7, cx + r * 0.7, cy - r * 0.7, s * 0.09, '#8a8f98');
        }
        if (sg.kind === 'next_limit') {
            o.text('→', cx, cy - r - 6, s * 0.3, p.accent, { align: 'center', font: 'bold' });
        }
    } else if (sg.kind === 'stop') {
        var pts = [];
        for (var i = 0; i < 8; i++) {
            var a = Math.PI / 8 + i * Math.PI / 4;
            pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
        o.poly(pts, RED);
        o.text('STOP', cx, cy + s * 0.11, s * 0.3, WHITE, { align: 'center', font: 'bold' });
    } else if (sg.kind === 'giveway') {
        o.poly([[cx - r, cy - r * 0.8], [cx + r, cy - r * 0.8], [cx, cy + r * 0.95]], RED);
        o.poly([[cx - r * 0.62, cy - r * 0.52], [cx + r * 0.62, cy - r * 0.52], [cx, cy + r * 0.5]], WHITE);
    } else if (sg.kind === 'no_overtaking' || sg.kind === 'no_overtaking_end') {
        o.circle(cx, cy, r, WHITE);
        o.arc(cx, cy, r * 0.78, r, 0, 360, sg.kind === 'no_overtaking_end' ? '#8a8f98' : RED);
        carGlyph(o, cx - s * 0.2, cy, s * 0.3, '#111111');
        carGlyph(o, cx + s * 0.2, cy, s * 0.3, sg.kind === 'no_overtaking_end' ? '#8a8f98' : RED);
        if (sg.kind === 'no_overtaking_end') {
            o.line(cx - r * 0.7, cy + r * 0.7, cx + r * 0.7, cy - r * 0.7, s * 0.09, '#8a8f98');
        }
    } else if (sg.kind === 'light_ahead') {
        o.poly([[cx, cy - r], [cx - r * 0.95, cy + r * 0.8], [cx + r * 0.95, cy + r * 0.8]], WHITE);
        o.poly([[cx, cy - r * 0.72], [cx - r * 0.68, cy + r * 0.58], [cx + r * 0.68, cy + r * 0.58]], '#111111');
        o.circle(cx, cy - r * 0.28, s * 0.09, RED);
        o.circle(cx, cy + r * 0.08, s * 0.09, AMBER);
        o.circle(cx, cy + r * 0.44, s * 0.09, GREEN);
    }
    var d = distText(sg.distM);
    if (d) o.text(d, cx, cy + r + s * 0.3, Math.max(20, s * 0.26), p.text, { align: 'center', font: 'bold' });
}
function carGlyph(o, cx, cy, w, c) {
    var h = w * 0.62;
    o.rrect(cx - w / 2, cy - h / 2, w, h, w * 0.18, c);
    o.rrect(cx - w * 0.32, cy - h * 0.85, w * 0.64, h * 0.5, w * 0.14, c);
}
/* Petit feu vertical centre en (cx, cy), hauteur h. colour peut etre
 * 'red' 'redyellow' 'yellow' 'green' 'yellow?' 'red?' 'unknown'. */
function trafficLight(o, light, cx, cy, h, preset) {
    var w = h * 0.36, p = preset.palette;
    card(o, cx - w / 2 - 8, cy - h / 2 - 8, w + 16, h + 16, preset);
    var cols = ['red', 'yellow', 'green'];
    var lit = { red: light.colour === 'red' || light.colour === 'redyellow' || light.colour === 'red?',
                yellow: light.colour === 'yellow' || light.colour === 'redyellow' || light.colour === 'yellow?',
                green: light.colour === 'green' };
    var fill = { red: RED, yellow: AMBER, green: GREEN };
    for (var i = 0; i < 3; i++) {
        var y = cy - h / 2 + h * (0.18 + i * 0.32);
        o.circle(cx, y, h * 0.13, lit[cols[i]] ? fill[cols[i]] : alpha('#5a6572', 0.55));
        if (lit[cols[i]]) o.arc(cx, y, h * 0.13, h * 0.16, 0, 360, alpha(fill[cols[i]], 0.5));
    }
    if (light.colour === 'unknown' && light.code !== undefined && light.code !== null) {
        o.text("代码 " + light.code, cx, cy + h / 2 + 34, 22, p.dim, { align: 'center' });
    } else if (/\?$/.test(light.colour || '')) {
        o.text('?', cx + w / 2 + 18, cy - h / 2 + 24, 30, AMBER, { align: 'center', font: 'bold' });
    }
    var d = distText(light.distM);
    if (d) o.text(d, cx, cy + h / 2 + 34, 24, p.text, { align: 'center', font: 'bold' });
}
/* Voie + voiture devant dans le rect (x,y,w,h). lane peut etre null (seule la
 * distance est alors montree, jamais une voie inventee). */
function laneView(o, model, x, y, w, h, preset, full) {
    var p = preset.palette;
    card(o, x, y, w, h, preset);
    var cx = x + w / 2, horizon = y + h * 0.16, base = y + h - 8;
    var halfBase = w * 0.34, halfTop = w * 0.07;
    var shift = 0;
    if (model.lane && model.lane.left && model.lane.right) {
        var mid = (model.lane.left.y + model.lane.right.y) / 2;
        shift = Math.max(-w * 0.12, Math.min(w * 0.12, -mid * w * 0.06));
    }
    function lineAt(side, dashed, predicted, colour) {
        var xb = cx + shift + side * halfBase, xt = cx + shift * 0.4 + side * halfTop;
        var c = predicted ? alpha(colour, 0.45) : colour;
        if (!dashed) { o.line(xb, base, xt, horizon, full ? 7 : 5, c); return; }
        for (var i = 0; i < 4; i++) {
            var t0 = i / 4, t1 = t0 + 0.13;
            o.line(xb + (xt - xb) * t0, base + (horizon - base) * t0,
                   xb + (xt - xb) * t1, base + (horizon - base) * t1, full ? 7 : 5, c);
        }
    }
    if (model.lane) {
        if (model.lane.left) lineAt(-1, model.lane.left.dashed, model.lane.left.predicted, p.text);
        if (model.lane.right) lineAt(1, model.lane.right.dashed, model.lane.right.predicted, p.text);
    } else {
        o.text("暂无车道数据", cx, horizon + 26, 22, p.dim, { align: 'center' });
    }
    /* voiture devant, taille selon la distance (bornee) */
    if (model.gap) {
        var g = model.gap.gapM;
        var t = Math.max(0, Math.min(1, 1 - (g - 5) / 95));   // 5 m -> grand, 100 m -> petit
        var cw = w * (0.1 + 0.24 * t), ch = cw * 0.62;
        var cy = horizon + (base - horizon) * (0.22 + 0.42 * t);
        var danger = model.gap.sec !== null && model.gap.sec < 1.0;
        var warn = model.gap.sec !== null && model.gap.sec < 1.6;
        carGlyph(o, cx + shift * 0.7, cy, cw, danger ? RED : warn ? AMBER : p.accent);
        var label = model.gap.sec !== null
            ? model.gap.sec.toFixed(1) + ' s · ' + Math.round(g) + ' m'
            : (g < 10 ? g.toFixed(1) : Math.round(g)) + ' m';
        o.text(label, cx, y + 34, full ? 34 : 28, danger ? RED : warn ? AMBER : p.text,
               { align: 'center', font: 'bold' });
        if (model.gap.relKmh !== null && model.gap.relKmh !== undefined &&
                Math.abs(model.gap.relKmh) >= 3) {
            o.text((model.gap.relKmh > 0 ? '+' : '') + Math.round(model.gap.relKmh) + ' km/h',
                   cx, y + 66, 22, model.gap.relKmh <= -10 ? RED : p.dim, { align: 'center' });
        }
    }
    /* notre voiture, en bas */
    carGlyph(o, cx, base - h * 0.09, w * 0.2, p.dim);
}
function shiftLights(o, model, x, y, w, preset) {
    if (!model.shift) return;
    var p = preset.palette, n = 9, level = model.shift.level;
    var flashOn = !model.shift.flash || (Math.floor(model.now / 160) % 2 === 0);
    if (preset.shift === 'dots') {
        for (var i = 0; i < n; i++) {
            var on = level * n > i && flashOn;
            var c = i < 5 ? GREEN : i < 7 ? AMBER : RED;
            o.circle(x + w * (i + 0.5) / n, y + 14, 11, on ? c : alpha('#5a6572', 0.4));
        }
        return;
    }
    if (preset.shift === 'arc') {
        for (var j = 0; j < n; j++) {
            var a = -70 + j * (140 / (n - 1));
            var on2 = level * n > j && flashOn;
            var c2 = j < 5 ? GREEN : j < 7 ? AMBER : RED;
            o.arc(x + w / 2, y + 190, 168, 186, a - 6, a + 6, on2 ? c2 : alpha('#5a6572', 0.35));
        }
        return;
    }
    /* barre */
    var segW = w / n;
    for (var k = 0; k < n; k++) {
        var on3 = level * n > k && flashOn;
        var c3 = k < 5 ? GREEN : k < 7 ? AMBER : RED;
        o.rrect(x + k * segW + 3, y, segW - 6, 22, 6, on3 ? c3 : alpha('#5a6572', 0.35));
    }
    if (model.shift.flash && flashOn) {
        o.text("换挡", x + w / 2, y + 58, 34, RED, { align: 'center', font: 'bold' });
    }
    void p;
}

/* Overlay compteur complet, coordonnees panel absolues (zone 560..1360).
 * Retourne null si rien a montrer (le layer doit alors etre cache). */
function overlayOps(model, preset, part, fxStage) {
    if (preset && preset.kind === 'id8') return require('./id8').id8Ops(model, preset, part, fxStage);
    var o = ops(), p = preset.palette;
    var cx = 960;   // centre panel
    var anything = false;
    if (preset.shift !== 'off' && model.shift) {
        shiftLights(o, model, 700, preset.shift === 'arc' ? 6 : 22, 520, preset);
        anything = true;
    }
    /* panneaux */
    var signs = preset.signs === 'off' ? [] : model.signs;
    var s = 92 * preset.signScale;
    if (signs.length) {
        anything = true;
        var totalW = signs.length * (s + 26) - 26;
        var i, sx, sy;
        if (preset.signs === 'left' || preset.signs === 'right') {
            sx = preset.signs === 'left' ? 640 : 1280;
            for (i = 0; i < signs.length; i++) {
                sign(o, signs[i], sx, 210 + i * (s + 44), s, preset);
            }
        } else {
            sy = preset.signs === 'bottom' ? 540 : 172;
            for (i = 0; i < signs.length; i++) {
                sign(o, signs[i], cx - totalW / 2 + s / 2 + i * (s + 26), sy, s, preset);
            }
        }
    }
    /* feu */
    if (preset.light !== 'off' && model.light) {
        anything = true;
        if (preset.light === 'top') {
            trafficLight(o, model.light, cx + 300, 172, 150, preset);
        } else if (signs.length && preset.signs !== 'left' && preset.signs !== 'right') {
            var totalW2 = signs.length * (s + 26) - 26;
            trafficLight(o, model.light, cx + totalW2 / 2 + 78,
                         preset.signs === 'bottom' ? 540 : 172, Math.max(96, s * 1.15), preset);
        } else {
            trafficLight(o, model.light, 1246, 210, 132, preset);
        }
    }
    /* voie / distance */
    if (preset.lane !== 'off' && (model.lane || model.gap)) {
        anything = true;
        if (preset.lane === 'full') laneView(o, model, 700, 330, 520, 290, preset, true);
        else if (preset.lane === 'strip') laneView(o, model, 740, 452, 440, 172, preset, false);
        else {  // icons : distance seule, petite carte
            if (model.gap) {
                card(o, 800, 548, 320, 76, preset);
                carGlyph(o, 856, 586, 54, p.accent);
                var label = model.gap.sec !== null
                    ? model.gap.sec.toFixed(1) + ' s · ' + Math.round(model.gap.gapM) + ' m'
                    : Math.round(model.gap.gapM) + ' m';
                o.text(label, 990, 600, 36, p.text, { align: 'center', font: 'bold' });
            } else if (model.lane) {
                laneView(o, model, 810, 520, 300, 104, preset, false);
            }
        }
    }
    /* ligne data */
    if (preset.data && (model.speedKmh !== null || model.rpm !== null)) {
        anything = true;
        card(o, 710, 252, 500, 64, preset);
        var parts = [];
        if (model.speedKmh !== null) parts.push(Math.round(model.speedKmh) + ' km/h');
        if (model.rpm !== null) parts.push(Math.round(model.rpm) + " 转/分");
        if (model.gap) parts.push(Math.round(model.gap.gapM) + ' m');
        o.text(parts.join('   '), cx, 296, 36, p.text, { align: 'center', font: 'bold' });
    }
    if (model.demo) {
        anything = true;
        o.rrect(586, 84, 150, 38, 10, alpha(AMBER, 0.92));
        o.text("演示", 661, 112, 28, '#111111', { align: 'center', font: 'bold' });
    }
    return anything ? o.list : null;
}

/* ---------------- apercu compteur (galerie + SVG) ----------------
 * Mini compteur M schematique : arcs lateraux, logo M, centre selon preset,
 * puis les widgets du preset en petit. Coordonnees locales (x,y,w,h). */
function clusterPreview(o, x, y, w, h, preset, model) {
    var p = preset.palette;
    if (preset.kind === 'id8') {
        o.rrect(x, y, w, h, h * 0.08, '#05070a');
        var sx0 = w / 1920, sy0 = h / 720;
        var list0 = overlayOps(model, preset) || [];
        list0.forEach(function (op) { o.list.push(scaleOp(op, x, y, sx0, sy0)); });
        return;
    }
    o.rrect(x, y, w, h, h * 0.08, '#05070a');
    var sx = w / 1920, sy = h / 720;
    function X(v) { return x + v * sx; }
    function Y(v) { return y + v * sy; }
    /* arcs M : vitesse gauche, compte-tours inverse droite */
    o.arc(X(430), Y(360), 300 * sx, 322 * sx, -168, -12, '#39424f');
    o.arc(X(1490), Y(360), 300 * sx, 322 * sx, 12, 168, '#39424f');
    o.arc(X(430), Y(360), 300 * sx, 322 * sx, -168, -95, '#e8edf4');
    o.arc(X(1490), Y(360), 300 * sx, 322 * sx, 95, 168, '#e8edf4');
    o.text('330', X(560), Y(120), Math.max(9, 30 * sx), '#aeb9c8', { align: 'center' });
    o.text('0', X(520), Y(560), Math.max(9, 30 * sx), '#aeb9c8', { align: 'center' });
    o.text('8', X(1330), Y(120), Math.max(9, 30 * sx), '#aeb9c8', { align: 'center' });
    o.text('0', X(1400), Y(560), Math.max(9, 30 * sx), '#aeb9c8', { align: 'center' });
    o.text('50', X(430), Y(390), Math.max(12, 64 * sx), WHITE, { align: 'center', font: 'bold' });
    o.text('M', X(960), Y(112), Math.max(11, 44 * sx), p.accent, { align: 'center', font: 'bold' });
    /* centre selon preset */
    if (preset.center === 'waze_big') {
        o.poly([[X(700), Y(170)], [X(1220), Y(170)], [X(1330), Y(570)], [X(590), Y(570)]], '#16283d');
        o.line(X(700), Y(540), X(960), Y(300), Math.max(2, 16 * sx), '#3d6ea5');
        o.line(X(960), Y(300), X(1220), Y(210), Math.max(2, 16 * sx), '#3d6ea5');
        o.text('Waze', X(960), Y(390), Math.max(11, 40 * sx), '#bcd6f2', { align: 'center', font: 'bold' });
    } else if (preset.center === 'waze_small') {
        o.rrect(X(800), Y(240), 320 * sx, 300 * sy, 14 * sx, '#16283d');
        o.line(X(830), Y(510), X(960), Y(340), Math.max(2, 14 * sx), '#3d6ea5');
        o.text('Waze', X(960), Y(410), Math.max(10, 34 * sx), '#bcd6f2', { align: 'center', font: 'bold' });
    } else if (preset.center === 'orig') {
        carGlyph(o, X(960), Y(360), 300 * sx, '#7d8a9c');
        o.text("车辆与电台", X(960), Y(500), Math.max(9, 28 * sx), '#8fa0b5', { align: 'center' });
    } else {
        o.rrect(X(700), Y(220), 520 * sx, 320 * sy, 14 * sx, alpha(p.card, 0.9));
        o.text('DATA', X(960), Y(400), Math.max(11, 44 * sx), p.accent, { align: 'center', font: 'bold' });
    }
    /* widgets du preset, meme logique qu'en vrai mais mise a l'echelle */
    var sub = ops();
    var list = overlayOps(model, preset);
    if (list) {
        list.forEach(function (op) { sub.list.push(scaleOp(op, x, y, sx, sy)); });
        sub.list.forEach(function (op) { o.list.push(op); });
    }
    /* bande basse voyants, jamais couverte */
    o.rect(x, Y(648), w, h - 648 * sy, '#0a0d12');
    o.circle(X(470), Y(682), Math.max(3, 17 * sx), RED);
    o.text('N', X(1300), Y(694), Math.max(9, 32 * sx), WHITE, { align: 'center', font: 'bold' });
}
function scaleOp(op, x, y, sx, sy) {
    var c = Object.assign({}, op);
    var s = Math.min(sx, sy);
    if (c.x !== undefined) c.x = x + c.x * sx;
    if (c.y !== undefined) c.y = y + c.y * sy;
    if (c.w !== undefined) c.w *= sx;
    if (c.h !== undefined) c.h *= sy;
    if (c.r !== undefined) c.r *= s;
    if (c.r0 !== undefined) c.r0 *= s;
    if (c.r1 !== undefined) c.r1 *= s;
    if (c.lw !== undefined) c.lw = Math.max(1, c.lw * s);
    if (c.size !== undefined) c.size = Math.max(7, c.size * s);
    if (c.spacing !== undefined) c.spacing *= s;
    if (c.x1 !== undefined) { c.x1 = x + c.x1 * sx; c.x2 = x + c.x2 * sx; c.y1 = y + c.y1 * sy; c.y2 = y + c.y2 * sy; }
    if (c.pts) c.pts = c.pts.map(function (pt) { return [x + pt[0] * sx, y + pt[1] * sy]; });
    return c;
}

/* ---------------- rejeu kit + SVG ---------------- */
function replayKit(cv, list, dx, dy) {
    dx = dx || 0; dy = dy || 0;
    list.forEach(function (op) {
        if (op.k === 'rect') cv.fillRect(op.x + dx, op.y + dy, op.w, op.h, op.c);
        else if (op.k === 'rrect') cv.roundRect(op.x + dx, op.y + dy, op.w, op.h, op.r, op.c);
        else if (op.k === 'srrect') cv.strokeRoundRect(op.x + dx, op.y + dy, op.w, op.h, op.r, op.lw, op.c);
        else if (op.k === 'circle') cv.circle(op.x + dx, op.y + dy, op.r, op.c);
        else if (op.k === 'arc') cv.arc(op.x + dx, op.y + dy, op.r0, op.r1, op.a0, op.a1, op.c);
        else if (op.k === 'line') cv.line(op.x1 + dx, op.y1 + dy, op.x2 + dx, op.y2 + dy, op.lw, op.c);
        else if (op.k === 'poly') {
            var pts = op.pts.map(function (pt) { return [pt[0] + dx, pt[1] + dy]; });
            if (cv.convex) cv.convex(pts, op.c);
            else if (cv.quad) {
                /* Recorder ecran central du kit : pas de convex(), seulement
                 * quad() 4 points. Eventail de triangles degeneres, sinon
                 * crash a chaque frame de galerie (ecran noir 0.2.6). */
                for (var pi = 1; pi + 1 < pts.length; pi++) {
                    cv.quad([pts[0], pts[pi], pts[pi + 1], pts[pi + 1]], op.c);
                }
            }
        }
        else if (op.k === 'spoly') {
            var n = op.closed ? op.pts.length : op.pts.length - 1;
            for (var i2 = 0; i2 < n; i2++) {
                var a2 = op.pts[i2], b2 = op.pts[(i2 + 1) % op.pts.length];
                cv.line(a2[0] + dx, a2[1] + dy, b2[0] + dx, b2[1] + dy, op.lw, op.c);
            }
        }
        else if (op.k === 'text') {
            cv.text(op.s, op.x + dx, op.y + dy, op.size, op.c,
                    { align: op.align, font: op.font, spacing: op.spacing || 0, literal: true });
        }
    });
}
function svgColour(c) {
    var s = String(c);
    if (/^#[0-9a-fA-F]{8}$/.test(s)) {
        return { fill: s.slice(0, 7), opacity: (parseInt(s.slice(7), 16) / 255).toFixed(3) };
    }
    return { fill: s, opacity: '1' };
}
function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function toSvg(list, w, h, bg) {
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
               '" viewBox="0 0 ' + w + ' ' + h + '">'];
    if (bg) out.push('<rect width="' + w + '" height="' + h + '" fill="' + bg + '"/>');
    list.forEach(function (op) {
        var col = svgColour(op.c || '#ffffff');
        var fo = ' fill="' + col.fill + '" fill-opacity="' + col.opacity + '"';
        if (op.k === 'rect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '"' + fo + '/>');
        else if (op.k === 'rrect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '" rx="' + op.r + '"' + fo + '/>');
        else if (op.k === 'srrect') out.push('<rect x="' + op.x + '" y="' + op.y + '" width="' + op.w + '" height="' + op.h + '" rx="' + op.r + '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '"/>');
        else if (op.k === 'circle') out.push('<circle cx="' + op.x + '" cy="' + op.y + '" r="' + op.r + '"' + fo + '/>');
        else if (op.k === 'arc') {
            /* anneau partiel : chemin en secteur, angles kit = degres depuis 12h, sens horaire */
            var a0 = (op.a0 - 90) * Math.PI / 180, a1 = (op.a1 - 90) * Math.PI / 180;
            var large = (op.a1 - op.a0) > 180 ? 1 : 0;
            function pt(r, a) { return (op.x + r * Math.cos(a)).toFixed(1) + ' ' + (op.y + r * Math.sin(a)).toFixed(1); }
            if (op.a1 - op.a0 >= 360) {
                out.push('<circle cx="' + op.x + '" cy="' + op.y + '" r="' + ((op.r0 + op.r1) / 2) +
                         '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity +
                         '" stroke-width="' + (op.r1 - op.r0) + '"/>');
            } else {
                out.push('<path d="M ' + pt(op.r1, a0) + ' A ' + op.r1 + ' ' + op.r1 + ' 0 ' + large + ' 1 ' + pt(op.r1, a1) +
                         ' L ' + pt(op.r0, a1) + ' A ' + op.r0 + ' ' + op.r0 + ' 0 ' + large + ' 0 ' + pt(op.r0, a0) + ' Z"' + fo + '/>');
            }
        }
        else if (op.k === 'line') out.push('<line x1="' + op.x1 + '" y1="' + op.y1 + '" x2="' + op.x2 + '" y2="' + op.y2 + '" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '" stroke-linecap="round"/>');
        else if (op.k === 'spoly') out.push('<polyline points="' + op.pts.concat(op.closed ? [op.pts[0]] : []).map(function (pt) { return pt[0].toFixed(1) + ',' + pt[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + col.fill + '" stroke-opacity="' + col.opacity + '" stroke-width="' + op.lw + '"/>');
        else if (op.k === 'poly') out.push('<polygon points="' + op.pts.map(function (pt) { return pt[0].toFixed(1) + ',' + pt[1].toFixed(1); }).join(' ') + '"' + fo + '/>');
        else if (op.k === 'text') {
            var anchor = op.align === 'center' ? 'middle' : op.align === 'right' ? 'end' : 'start';
            out.push('<text x="' + op.x + '" y="' + op.y + '" font-size="' + op.size +
                     '" font-family="sans-serif" font-weight="' + (op.font === 'bold' ? '700' : '400') +
                     '" text-anchor="' + anchor + '"' +
                     (op.spacing ? ' letter-spacing="' + op.spacing + '"' : '') + fo + '>' + esc(op.s) + '</text>');
        }
    });
    out.push('</svg>');
    return out.join('\n');
}

module.exports = {
    ZONE: ZONE, ops: ops, alpha: alpha, card: card, sign: sign,
    trafficLight: trafficLight, laneView: laneView, shiftLights: shiftLights,
    overlayOps: overlayOps, clusterPreview: clusterPreview,
    replayKit: replayKit, toSvg: toSvg, distText: distText
};

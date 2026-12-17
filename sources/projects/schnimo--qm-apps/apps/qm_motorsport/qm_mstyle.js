'use strict';
/**
 * qm_mstyle.js - the M Sport look (BMW M cluster style: M blue on navy, red for the tach side), for QM.
 *
 * QM draws with a small fixed palette (QM gold, neutral greys, warm cream text), much of it written
 * straight into the page modules. Rather than edit every module, the colours are swapped as they are
 * drawn: every draw call of the GPU recorder and the software canvas passes its colour through remap()
 * while the style is on. Status colours (green / orange / white) are kept; red gets the M cluster's.
 * The map has no chains (no target is also a key), so a colour passing twice stays the same.
 *
 * Kit widgets read the theme object (qm_dash.js QM_MSPORT, already in these colours); their cached
 * layers are keyed by the theme's name, so they redraw on a switch. QM's own layers (G.layer) get the
 * style in their key here.
 *
 *   install(G)       once, at start (G = kit gauges)
 *   enable(bool)     M Sport on / off
 *   on()             whether it's on
 *   remap(c)         a colour as the style draws it
 */
const R = require('./kit/record');
const C = require('./kit/canvas');

const MAP = {
    // QM gold -> M blue
    f5b814: '2c8dff', ffd24d: '7cc0ff', ffc21a: '4aa3ff', ffd21e: '4aa3ff', '2e2509': '0b1d3d', '2a230b': '0a1a37', fff3cf: 'd8ebff',
    // warm cream / greys of the text -> cool white / blue greys
    f4f0e6: 'eef4ff', cfcbc2: 'c6d2e6', d9d5cc: 'd3dcec', '9ea2a9': '8fa3c4', '9aa2ab': '8aa0c2', '6b6f76': '5f7394', '5a5e66': '4f6488', '4a4e55': '3f5378',
    // neutral panels and backgrounds -> navy, same lightness steps
    // (cards, buttons and cells - the 17..26 greys - sit a clear step above the glass: lighter navy, and CARD_SRC below
    // gives them a fine edge, so a card never melts into its panel)
    '0b0c0e': '03060c', '0f1114': '060c18', 111111: '081224', '15171b': '0a1630', '17191c': '172a52', '191b1f': '182c55', '1a1d21': '192e58',
    '1a1c20': '192d57', '1b1e23': '1a2f5a', '1e2126': '1b315e', '1f2226': '1c3260', 121417: '08122a', '22252a': '1d3463', '24272c': '1e3665',
    '26292f': '20396b', '2a2d33': '24417a', '30343b': '284886', '3a3d44': '2d5092',
    // the cold-temperature blue would sit too close to the accent: cyan; red: the M cluster's
    '5aa9ff': '41d6ff', e5172f: 'ff1e3c',
    // the cluster widget / HUD: warm label greys, the warm glow, the bright reds; orange (the warm LED step) -> M violet,
    // so the LED ramps run white, blue, violet, red as the M tricolour
    bdb9b0: 'b9c6da', 121418: '08122a', '8a7a4a': '6f81a3', '8c9097': '8597b4', '2a2208': '0a1a3c', '1b1d21': '1a2f5a', ff5a4e: 'ff3b4e', ff7a1a: 'a04ad8', ff9a4a: 'b77ae6',
};

let enabled = true, installed = false;     // M Sport is the app's one look (main.js holds it on)
const hx = (n) => (n & 255).toString(16).padStart(2, '0');

/**
 * A neutral grey the map doesn't name (panels, tracks, cells, dim text): the same lightness as a navy / blue-grey,
 * more blue the darker it is, as the map's own steps. Black stays black; light greys and colours are left alone.
 */
function cool(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn > 14 || mx > 200 || mx < 3) return null;
    const L = (r + g + b) / 3, k = Math.max(0, Math.min(1, (L - 20) / 120));
    return [Math.round(Math.min(255, L * (0.55 + 0.4 * k))), Math.round(Math.min(255, L * (1 + 0.05 * k))), Math.round(Math.min(255, L * (1.8 - 0.6 * k)))];
}
function remap(c) {
    if (!enabled || c == null) return c;
    if (typeof c === 'string') {
        if (c[0] !== '#' || (c.length !== 7 && c.length !== 9)) return c;
        const k = c.slice(1, 7).toLowerCase();
        if (k === 'ff7a1a' && c.length === 9 && parseInt(c.slice(7), 16) < 128) return '#ff2b3d' + c.slice(7);   // an orange tint: red
        const m = MAP[k];
        if (m) return '#' + m + c.slice(7);
        const g = cool(parseInt(k.slice(0, 2), 16), parseInt(k.slice(2, 4), 16), parseInt(k.slice(4, 6), 16));
        return g ? '#' + hx(g[0]) + hx(g[1]) + hx(g[2]) + c.slice(7) : c;
    }
    if (Array.isArray(c) && c.length >= 3 && typeof c[0] === 'number' && typeof c[1] === 'number') {
        const k = hx(c[0]) + hx(c[1]) + hx(c[2]);
        // orange: an LED step turns M violet, but a see-through orange tint (a warning chip's ground) turns red
        if (k === 'ff7a1a' && c.length > 3 && c[3] < 128) return [255, 43, 61, c[3]];
        const m = MAP[k];
        if (!m) { const g = cool(c[0], c[1], c[2]); return g ? [g[0], g[1], g[2], c.length > 3 ? c[3] : 255] : c; }
        const v = parseInt(m, 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255, c.length > 3 ? c[3] : 255];
    }
    return c;
}
// text: the gold family (and the M blue it becomes) is hard to read as text on navy, so text in it is white;
// other colours go through the map as for shapes
const TEXT_RED = new Set(['ff7a1a', 'ff9a4a', 'ffb27a']);     // warnings (orange): a light M red, readable on navy
const TEXT_WHITE = new Set(['111111', 'f5b814', 'ffd24d', 'ffc21a', 'ffd21e', '2c8dff', '2f74ff', '4aa3ff', '1f6fe0', '3b82e8', '2460e8']);
/**
 * Dim text a step lighter: the blue-greys (labels, captions, units, a control that can't be used now) were hard to
 * read on the navy glass. Lifted a fifth of the way to white, so the order (white > labels > captions > off) stays
 * and nothing coloured (status green, red, cyan) changes.
 */
const LIFT = 0.24;
function lift(c) {
    let v = null, str = typeof c === 'string';
    if (str && c[0] === '#' && (c.length === 7 || c.length === 9)) v = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    else if (Array.isArray(c) && c.length >= 3 && typeof c[0] === 'number') v = [c[0], c[1], c[2]];
    if (!v) return c;
    const L = (v[0] + v[1] + v[2]) / 3, spread = Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]);
    if (!(v[2] >= v[1] && v[1] >= v[0] - 4) || spread > 80 || L < 60 || L > 205) return c;
    const n = v.map((x) => Math.round(x + (240 - x) * LIFT));
    if (str) return '#' + hx(n[0]) + hx(n[1]) + hx(n[2]) + c.slice(7);
    return [n[0], n[1], n[2], c.length > 3 ? c[3] : 255];
}
function textColour(c) {
    if (!enabled || c == null) return c;
    return lift(textColour0(c));
}
function textColour0(c) {
    let h = null, a = null;
    if (typeof c === 'string' && c[0] === '#' && (c.length === 7 || c.length === 9)) { h = c.slice(1, 7).toLowerCase(); a = c.length === 9 ? c.slice(7) : ''; }
    else if (Array.isArray(c) && c.length >= 3 && typeof c[0] === 'number') h = hx(c[0]) + hx(c[1]) + hx(c[2]);
    if (h && TEXT_WHITE.has(h)) return typeof c === 'string' ? '#ffffff' + a : [255, 255, 255, c.length > 3 ? c[3] : 255];
    if (h && TEXT_RED.has(h)) return typeof c === 'string' ? '#ff6b78' + a : [255, 107, 120, c.length > 3 ? c[3] : 255];
    return remap(c);
}
// gradient stops ([[pos, colour], ...]) or a ramp (a list of colours)
function stops(st) {
    if (!enabled || !Array.isArray(st)) return st;
    return st.map((s) => (Array.isArray(s) && s.length === 2 && typeof s[0] === 'number' && typeof s[1] !== 'number' ? [s[0], remap(s[1])] : remap(s)));
}

// method -> [colour argument index, kind]
const SPEC = {
    clear: [0], fillRect: [4], roundRect: [5], strokeRoundRect: [6], line: [5], polyline: [2], quad: [1], fill: [1], stroke: [2],
    fillUnder: [2], text: [4, 'text'], convex: [1], triangle: [1], fillPolys: [1],
    gradientRect: [4, 'stops'], card: [5, 'stops'], rampRect: [5, 'stops'], arc: [6, 'arc'],
};

const M = require('./qm_motion');
let depth = 0;
// the fills that are cards, buttons or cells: a fine edge round them and a lit top line (when big enough to be a card)
const CARD_SRC = new Set(['17191c', '191b1f', '1a1d21', '1a1c20', '1b1d21', '1b1e23', '1e2126', '1f2226', '22252a', '26292f', '2a2d33', '30343b']);
const EDGE = [104, 150, 232, 78], TOPLIT = [160, 198, 255, 70];
function hexOf(c) {
    if (typeof c === 'string' && c[0] === '#' && c.length >= 7) return c.slice(1, 7).toLowerCase();
    if (Array.isArray(c) && c.length >= 3 && typeof c[0] === 'number') return hx(c[0]) + hx(c[1]) + hx(c[2]);
    return null;
}
/** The card's outline as points (closed), or null when it isn't one (too small, a bar, a track). */
function cardOutline(name, a) {
    let pts = null;
    if (name === 'fillRect' || name === 'roundRect') { const x = a[0], y = a[1], w = a[2], h = a[3]; if (!(w >= 36 && h >= 24)) return null; pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }
    else if ((name === 'quad' || name === 'fill') && Array.isArray(a[0]) && a[0].length >= 3 && Array.isArray(a[0][0])) {
        pts = a[0];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        pts.forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
        if (!(x1 - x0 >= 36 && y1 - y0 >= 24)) return null;
    }
    return pts;
}
/** A colour (hex, [r,g,b(,a)] or packed) with its alpha times f. */
function fadeCol(c, f) {
    if (c == null) return c;
    let v;
    if (typeof c === 'number') v = R.unpack(c);
    else if (Array.isArray(c) || typeof c === 'string') v = C.rgba(c);
    else return c;
    return [v[0], v[1], v[2], Math.round((v[3] == null ? 255 : v[3]) * f)];
}
function fadeStops(st, f) {
    if (!Array.isArray(st)) return st;
    return st.map((s) => (Array.isArray(s) && s.length === 2 && typeof s[0] === 'number' && typeof s[1] !== 'number' ? [s[0], fadeCol(s[1], f)] : fadeCol(s, f)));
}
function wrap(proto) {
    if (!proto) return;
    Object.keys(SPEC).forEach((name) => {
        const orig = proto[name];
        if (typeof orig !== 'function' || orig.__qmStyle) return;
        const [i, kind] = SPEC[name];
        const fn = function () {
            const f = M.fadeNow(this);
            // nothing to change, or a canvas drawing through another (ScaledCanvas -> Canvas): as it is, once
            if ((!enabled && f >= 1) || depth > 0) return orig.apply(this, arguments);
            const a = Array.prototype.slice.call(arguments);
            if (enabled) {
                if (kind === 'stops') a[i] = stops(a[i]);
                else if (kind === 'text') a[i] = textColour(a[i]);
                else {
                    a[i] = remap(a[i]);
                    if (kind === 'arc' && a[7] && a[7].ramp) a[7] = Object.assign({}, a[7], { ramp: stops(a[7].ramp) });
                }
            }
            if (f < 1) {      // a fade (qm_motion.js): the colour's alpha scaled, as drawn
                if (kind === 'stops') a[i] = fadeStops(a[i], f);
                else {
                    a[i] = fadeCol(a[i], f);
                    if (kind === 'arc' && a[7] && a[7].ramp) a[7] = Object.assign({}, a[7], { ramp: fadeStops(a[7].ramp, f) });
                }
            }
            depth++;
            try {
                const r = orig.apply(this, a);
                // a card: its edge and lit top line (drawn through the plain methods, at the same fade)
                if (enabled && (name === 'fillRect' || name === 'roundRect' || name === 'quad' || name === 'fill') && typeof this.stroke === 'function') {
                    const src = hexOf(arguments[i]), pts = src && CARD_SRC.has(src) ? cardOutline(name, arguments) : null;
                    if (pts) {
                        const al = (c) => [c[0], c[1], c[2], Math.round(c[3] * Math.min(1, f))];
                        this.stroke(pts.concat([pts[0]]), 1, al(EDGE));
                        // the top edge: the topmost side of the shape
                        let ti = 0;
                        for (let k = 1; k < pts.length; k++) { const y = (pts[k][1] + pts[(k + 1) % pts.length][1]) / 2; if (y < (pts[ti][1] + pts[(ti + 1) % pts.length][1]) / 2) ti = k; }
                        this.stroke([pts[ti], pts[(ti + 1) % pts.length]], 1.2, al(TOPLIT));
                    }
                }
                return r;
            } finally { depth--; }
        };
        fn.__qmStyle = true;
        proto[name] = fn;
    });
}

function install(G) {
    if (installed) return;
    installed = true;
    wrap(R.Recorder && R.Recorder.prototype);
    wrap(C.Canvas && C.Canvas.prototype);
    wrap(C.ScaledCanvas && C.ScaledCanvas.prototype);
    // QM's own cached layers: keyed by the style too, so a switch redraws them
    if (G && typeof G.layer === 'function' && !G.layer.__qmStyle) {
        const orig = G.layer;
        G.layer = function (key, w, h, draw, textScale) { return orig.call(this, key + (enabled ? '|ms' : ''), w, h, draw, textScale); };
        G.layer.__qmStyle = true;
    }
    // QM's pictures (turbo, exhaust tips) on the glass panels: their backgrounds keyed to the glass (qm_mglass.js)
    require('./qm_mglass').installImages(R, C);
    // the kit's panels (the pages kept from M Vitals): the M Sport glass under each (qm_mglass.js), via the kit's hook
    if (G && !G.panelUnder) G.panelUnder = (cv, x, y, w, h) => { if (enabled) require('./qm_mglass').glass(cv, x, y, w, h, 0, false); };
    // the kit's panel titles as QM's own: capitals, Inter Medium, tracked, dimmed, smaller where a long one would run
    // past the panel (as the M cluster labels its readouts)
    if (G && !G.panelTitle) G.panelTitle = (cv, s, x, y, maxW, t) => {
        if (!enabled) { cv.text(s, x, y, 26, t.text, { font: 'bold' }); return; }
        const u = s.toUpperCase(), o = { font: 'bold', spacing: 0.3 }, w = cv.textWidth(u, 19, o);
        cv.text(u, x, y - 6, w > maxW ? Math.max(12, Math.floor(19 * maxW / w)) : 19, '#9ea2a9', o);
    };
}

function enable(v) { enabled = !!v; }
function on() { return enabled; }

module.exports = { install, enable, on, remap, MAP };

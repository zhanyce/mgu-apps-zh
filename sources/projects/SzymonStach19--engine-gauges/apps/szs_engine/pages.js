'use strict';
/**
 * pages.js - the engine gauges on the centre display (the kit's 1600 x 520 page: a record.js Recorder or a canvas.js
 * Canvas; the same calls). Five round sport dials in a row: the biggest in the middle, smaller ones beside it, the
 * smallest at the edges (config.layout says which gauge goes where); under them a row of tiles (config.tiles): engine
 * readiness (the oil's warm-up to full power), the turbo cool-down, power, the HV battery's temperature and charge (rpm
 * can go in instead), each with a flat scale.
 * Dial rings in BMW M's colours (M light blue -> M red along the scale), a red rim over the hot zone, a white marker.
 * Pure drawing: no I/O, Node 8.
 *
 *   TABS                 the page tabs (the kit's tab bar: G.frame)
 *   draw(i, cv, t, m)    m = { gauges: { <kind>: { v, src, peak } } (also power, rpm, soc, hvtemp for the tiles), cool: cooldown state, cfg, parked,
 *                              sweep: null or 0..1 (the needle check when the app opens: every dial's needle runs up
 *                              and back, the values wait), font: the number font (default 'dial') }
 */
const G = require('./kit/gauges');
const V = require('./vitals');

const TABS = ['Silnik'];
const W = 1600;
const C = { bg: '#000000', card: '#111113', edge: '#1e1e21', text: '#f2f2f2', sub: '#9b9b9f', faint: '#5f5f63', track: '#242427',
    warn: '#e0a14b', crit: '#e7222e' };
// BMW M's colours along a scale: M light blue, M blue (lifted to read on black), into M red
const M_RAMP = ['#81c4ff', '#3f7fc8', '#2c5fa8', '#b03a5a', '#e7222e'];
/**
 * The colours by driving mode (m.theme: vitals.themeOf): hybrid as it always was, sport reddish (the background, the
 * cards and the rings from light coral to M red), electric bluish (the rings from ice to deep blue). The warnings
 * (hot, critical) keep their own colours in every one.
 */
const THEMES = {
    hybrid: { bg: '#000000', card: '#111113', track: '#242427', edge: '#1e1e21', hot: '#e7222e', ramp: ['#81c4ff', '#3f7fc8', '#2c5fa8', '#b03a5a', '#e7222e'] },
    sport: { bg: '#0b0303', card: '#170a0b', track: '#2d1517', edge: '#2a1416', hot: '#e7222e', ramp: ['#ffc2b5', '#f58f80', '#ec5f55', '#e23a3d', '#e7222e'] },
    electric: { bg: '#01040b', card: '#0a1019', track: '#17233a', edge: '#16233a', hot: '#6fc3ff', ramp: ['#d6efff', '#9fd4ff', '#6fb2f2', '#4a8fde', '#2c64c4'] },
};
function applyTheme(name) {
    const th = THEMES[name] || THEMES.hybrid;
    C.bg = th.bg; C.card = th.card; C.track = th.track; C.edge = th.edge; C.powerHot = th.hot;
    M_RAMP.length = 0; Array.prototype.push.apply(M_RAMP, th.ramp);
}
const M_LIGHT = M_RAMP[0];
const LEVEL = { cold: M_LIGHT, ok: C.sub, high: C.crit, hot: C.warn, crit: C.crit, none: C.faint };
// each gauge: its name under the dial and its unit
const KINDS = {
    oil: { name: 'Olej', unit: '°C' }, coolant: { name: 'Płyn chł.', unit: '°C' }, boost: { name: 'Doładowanie', unit: 'bar' },
    torque: { name: 'Moment', unit: 'Nm' }, iat: { name: 'Dolot', unit: '°C' }, gearbox: { name: 'Skrzynia', unit: '°C' }, hpfp: { name: 'Wtrysk', unit: 'bar' }, timing: { name: 'Zapłon', unit: '°' },
};
// the five places: radius (biggest in the middle), set out from the centre with the same gap between every two rings;
// all rings centred at DIAL_Y
// the places by how many dials there are: radius (biggest in the middle), set out from the centre with the same gap
// between every two rings; all rings centred at DIAL_Y
const LAYOUTS = { 3: { radii: [130, 150, 130], gap: 110 }, 5: { radii: [104, 104, 138, 104, 104], gap: 85 } };
const RING_GAP = LAYOUTS[5].gap;
function slotsOf(n) {
    const L = LAYOUTS[n] || LAYOUTS[5], R = L.radii, mid = (R.length - 1) / 2, out = R.map((r) => ({ x: 800, r }));
    for (let i = mid + 1; i < R.length; i++) out[i].x = out[i - 1].x + R[i - 1] + L.gap + R[i];
    for (let i = mid - 1; i >= 0; i--) out[i].x = out[i + 1].x - R[i + 1] - L.gap - R[i];
    return out;
}
const SLOTS = slotsOf(5);
const DIAL_Y = 206;

const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const KM_PER_KW = 1.35962;
const alpha = (hex, a) => hex + ('0' + Math.round(clamp(a, 0, 1) * 255).toString(16)).slice(-2);
function hexMix(a, b, k) {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
    return '#' + A.map((v, i) => ('0' + Math.round(v + (B[i] - v) * k).toString(16)).slice(-2)).join('');
}
function mAt(f) {
    const x = clamp(f, 0, 1) * (M_RAMP.length - 1), i = Math.min(M_RAMP.length - 2, Math.floor(x));
    return hexMix(M_RAMP[i], M_RAMP[i + 1], x - i);
}
/** n decimals with a Polish comma */
const dec = (x, n) => x.toFixed(n === undefined ? 1 : n).replace('.', ',');
const text = (cv, s, x, y, size, c, align, font, spacing) => cv.text(String(s), x, y, size, c, { align: align || 'left', font: font || 'label', spacing });
const caps = (cv, s, x, y, size, c, align) => text(cv, String(s).toUpperCase(), x, y, size, c || C.sub, align, 'bold', 1.5);

/**
 * The M stripes: three equal parallelograms, light blue, dark blue, red, leaning right and touching (the colours of
 * BMW M, drawn here, no artwork copied). x, y: the top left; h: the height. Returns the width.
 */
function stripe(cv, x, y, h, leanK) {
    const w = Math.round(h * 0.42), lean = Math.round(h * (leanK || 0.36));
    ['#81c4ff', '#16588e', '#e7222e'].forEach((c, i) => {
        const x0 = x + i * w;
        cv.quad([[x0 + lean, y], [x0 + lean + w, y], [x0 + w, y + h], [x0, y + h]], c);
    });
    return 3 * w + lean;
}

/** A small segmented bar (the cool-down's heat): each segment in the M colour of its place. */
function segs(cv, x, y, w, h, n, f, gap) {
    const g = gap === undefined ? 5 : gap, sw = (w - g * (n - 1)) / n, sl = Math.min(8, h * 0.6), lit = clamp(f, 0, 1) * n;
    for (let i = 0; i < n; i++) {
        const x0 = x + i * (sw + g), k = clamp(lit - i, 0, 1), col = mAt(n > 1 ? i / (n - 1) : 0);
        const q = [[x0 + sl, y], [x0 + sw, y], [x0 + sw - sl, y + h], [x0, y + h]];
        cv.quad(q, C.track);
        if (k > 0) cv.quad(q, k >= 1 ? col : alpha(col, 0.25 + 0.75 * k));
    }
}

const A0 = -135, A1 = 135;
/** the ticks [value, label] and zones of a gauge's scale */
function scaleOf(kind, g) {
    if (kind === 'boost') return { red: g.high, ticks: [[g.bar[0], dec(g.bar[0])], [0, '0'], [g.high, dec(g.high)], [g.bar[1], dec(g.bar[1])]] };
    if (kind === 'timing') return { cold: g.low, ticks: [[g.bar[0], String(g.bar[0])], [0, '0'], [20, '20'], [g.bar[1], String(g.bar[1])]] };
    if (kind === 'hpfp') return { red: g.high, ticks: [[0, '0'], [g.bar[1] / 2, String(g.bar[1] / 2)], [g.bar[1], String(g.bar[1])]] };
    if (kind === 'torque') return { red: g.high, ticks: [[0, '0'], [g.bar[1] / 2, String(g.bar[1] / 2)], [g.bar[1], String(g.bar[1])]] };
    return { red: g.hot, cold: g.cold, ticks: [[g.bar[0], String(g.bar[0])], [g.hot, String(g.hot)], [g.bar[1], String(g.bar[1])]] };
}
function valueText(kind, v) {
    if (!isNum(v)) return '--';
    if (kind === 'boost') return (v < -0.05 ? '-' : '') + dec(Math.abs(v));
    if (kind === 'timing') return (v < -0.25 ? '-' : '') + dec(Math.abs(v));
    return String(Math.round(v));
}

/**
 * One round sport dial at (cx, cy), radius r: the scale as a ring of segments in M colours (lit up to the value), a
 * red rim over the hot zone (blue over the cold one), the limits' numbers outside, a white marker at the value, the
 * value big in the middle with its unit, and under the ring the gauge's name and what the value means.
 * sweep (0..1, the needle check) sets the needle instead of the value, and the value waits.
 */
function dial(cv, cx, cy, r, kind, e, cfg, sweep, font) {
    const g = cfg.gauges[kind], k = KINDS[kind] || { name: kind, unit: '' }, sc = scaleOf(kind, g);
    const v = sweep === null && e && isNum(e.v) ? e.v : null, st = V.gauge(kind, v, cfg);
    const fOf = (x) => clamp((x - g.bar[0]) / (g.bar[1] - g.bar[0]), 0, 1), at = (x) => A0 + (A1 - A0) * fOf(x);
    const f = sweep !== null ? sweep : v === null ? null : fOf(v);
    const n = Math.round(r / 4.2), step = (A1 - A0) / n, ring = Math.round(r * 0.19), gapDeg = 1.2 * 104 / r;
    for (let i = 0; i < n; i++) {
        const a = A0 + i * step, lit = f !== null && (i + 0.5) / n <= f;
        cv.arc(cx, cy, r - ring, r, a + gapDeg, a + step - gapDeg, lit ? mAt(i / (n - 1)) : C.track);
    }
    const rim0 = r + Math.max(4, r * 0.05), rim1 = rim0 + Math.max(3, r * 0.035);
    if (sc.red !== undefined) cv.arc(cx, cy, rim0, rim1, at(sc.red), A1, C.crit);
    if (sc.cold !== undefined) cv.arc(cx, cy, rim0, rim1, A0, at(sc.cold), alpha(M_LIGHT, 0.7));
    const ts = Math.max(15, Math.round(r * 0.15));
    sc.ticks.forEach((tk) => {
        const a = at(tk[0]) * Math.PI / 180, tr = rim1 + ts * 0.95;
        text(cv, tk[1], cx + Math.sin(a) * tr, cy - Math.cos(a) * tr + ts * 0.36, ts, C.faint, 'center', 'label');
    });
    if (f !== null) {
        const a = (A0 + (A1 - A0) * f) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), o = r * 0.28;
        cv.line(cx + s * (r - o), cy - c * (r - o), cx + s * (rim1 + 2), cy - c * (rim1 + 2), Math.max(3, r * 0.045), '#ffffff');
    }
    // the value in the middle (nothing during the needle check), the unit under it
    const val = sweep !== null ? '' : valueText(kind, v), vs = Math.round(r * (val.length >= 4 ? 0.46 : 0.56));
    const col = v === null ? C.faint : st.level === 'crit' || st.level === 'high' ? LEVEL[st.level] : st.level === 'hot' ? C.warn : C.text;
    if (val) text(cv, val, cx, cy + vs * 0.36, vs, col, 'center', font);
    text(cv, k.unit, cx, cy + r * 0.47, Math.max(15, Math.round(r * 0.17)), C.sub, 'center', 'label');
    // under the ring: the name, then what the value means (or the drive's peak while it is fine), the source
    const ns = Math.max(15, Math.round(r * 0.135)), ny = cy + r * 0.86 + ns * 0.4;
    caps(cv, k.name, cx, ny, ns, C.text, 'center');
    if (sweep !== null) return;
    const note = v === null ? 'brak danych' : st.level !== 'ok' ? st.text : e && isNum(e.peak) ? 'maks. ' + valueText(kind, e.peak) + ' ' + k.unit : st.text;
    text(cv, note + (e && (e.src === 'dme' || e.src === 'egs') ? '  ·  ' + e.src.toUpperCase() : ''), cx, ny + ns + 10, ns, st.level === 'ok' || v === null ? C.faint : LEVEL[st.level], 'center', 'label');
}

/**
 * The power dial (the centre), unlike the others: two full rings. The outer ring (M colours) is the combustion engine's
 * kW, the inner ring (blue) the electric motor's (the HV battery's voltage x current); each has its own white marker.
 * Recuperation fills the inner ring in M light blue ("odzysk"). The middle shows the two together; under the ring
 * the share of each, or the turbo cool-down while the car stands and it waits.
 */
function powerDial(cv, cx, cy, r, gs, cfg, sweep, font, m) {
    const T = cfg.tileScale, e = gs.power, el = gs.ekw;
    const v = sweep === null && e && isNum(e.v) ? Math.max(0, e.v) : null, ev = sweep === null && el && isNum(el.v) ? el.v : null;
    const regen = ev !== null && ev < -1;
    // the needle check, each ring on its own timing (fractions of sweepMs): both start together; the electric motor's is
    // up first (as an electric motor gives its torque at once), waits, and comes back first; the engine's goes up
    // slower and comes back later
    const ph = m && isNum(m.sweepPhase) ? m.sweepPhase : null, smooth = (q) => { q = clamp(q, 0, 1); return q * q * (3 - 2 * q); };
    const run = (p, top, down, end) => (p < top ? smooth(p / top) : p < down ? 1 : smooth((end - p) / (end - down)));
    const fE = sweep !== null ? (ph === null ? sweep : run(ph, 0.5, 0.55, 1)) : v === null ? null : clamp(v / T.powerKw, 0, 1);
    const fM = sweep !== null ? (ph === null ? sweep : run(ph, 0.35, 0.45, 0.85)) : ev === null ? null : clamp(Math.abs(ev) / T.eKw, 0, 1);
    const outer = Math.round(r * 0.15), r2 = r - outer - Math.round(r * 0.06), inner = Math.round(r * 0.11);
    // one ring of segments from -135 to +135 degrees, lit up to f; colour(i, n) for a lit segment
    function ring(rOut, w, f, colour) {
        const n = Math.round(rOut / 4.2), step = 270 / n, gap = 1.2 * 104 / rOut;
        for (let i = 0; i < n; i++) {
            const a = -135 + i * step, lit = f !== null && (i + 0.5) / n <= f;
            cv.arc(cx, cy, rOut - w, rOut, a + gap, a + step - gap, lit ? colour(i, n) : C.track);
        }
    }
    ring(r, outer, fE, (i, n) => mAt(i / (n - 1)));
    ring(r2, inner, fM, (i, n) => (regen ? M_LIGHT : hexMix('#2c5fa8', M_LIGHT, i / (n - 1))));
    const rim1 = r + Math.max(4, r * 0.05) + Math.max(3, r * 0.035), ts = Math.max(15, Math.round(r * 0.15));
    const mark = (f, r0, r1) => { const a = (-135 + 270 * f) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a); cv.line(cx + s * r0, cy - c * r0, cx + s * r1, cy - c * r1, Math.max(3, r * 0.04), '#ffffff'); };
    if (fE !== null) mark(fE, r - outer - 4, rim1 - 2);
    if (fM !== null) mark(fM, r2 - inner - 4, r2 + 4);
    // the battery's limit now (what the electric motor could take at most): a grey tick on the inner ring
    const av = gs.avail;
    if (sweep === null && av && isNum(av.v)) {
        const fa = clamp(av.v / T.eKw, 0, 1), a = (-135 + 270 * fa) * Math.PI / 180, si = Math.sin(a), co = Math.cos(a);
        cv.line(cx + si * (r2 - inner - 8), cy - co * (r2 - inner - 8), cx + si * (r2 + 2), cy - co * (r2 + 2), Math.max(3, r * 0.03), C.sub);
    }
    // the outer ring's scale (the engine's kW)
    const tick = (deg, label) => { const a = deg * Math.PI / 180, tr = rim1 + ts * 0.8; text(cv, label, cx + Math.sin(a) * tr, cy - Math.cos(a) * tr + ts * 0.36, ts, C.faint, 'center', 'label'); };
    tick(-135, '0'); tick(-67.5, String(Math.round(T.powerKw / 4))); tick(67.5, String(Math.round(T.powerKw * 3 / 4))); tick(135, String(T.powerKw));
    // the middle: both together, in kW or KM (config.powerUnit)
    const km = cfg.powerUnit === 'KM', u = (x) => (km ? x * KM_PER_KW : x);
    const total = v === null && ev === null ? null : (v || 0) + Math.max(0, ev || 0);
    const val = sweep !== null ? '' : total === null ? '--' : String(Math.round(u(total))), vs = Math.round(r * (val.length >= 4 ? 0.36 : 0.44));
    // the total turns reddish the more power there is (bluish in the electric theme): white up to 30 % of the most the
    // two can give, the theme's hot colour at full
    const hot = total === null ? 0 : clamp((total / (T.powerKw + T.eKw) - 0.3) / 0.7, 0, 1);
    if (val) text(cv, val, cx, cy + vs * 0.36, vs, total === null ? C.faint : hexMix('#f2f2f2', C.powerHot || '#e7222e', hot), 'center', font);
    text(cv, km ? 'KM' : 'kW', cx, cy + r * 0.36, Math.max(15, Math.round(r * 0.14)), C.sub, 'center', 'label');
    // who gives what, inside the rings under the total: "182  64" (the engine grey, the electric motor blue; with
    // recuperation the blue one is what comes back, the inner ring lit light blue)
    if (sweep === null && (v !== null || ev !== null)) {
        const ps = Math.max(16, Math.round(r * 0.16)), pe = v === null ? '--' : String(Math.round(u(v)));
        const pm = ev === null ? '--' : String(Math.round(u(Math.abs(ev)))), w2 = Math.round(ps * 1.1);
        const w1 = cv.textWidth(pe, ps, { font: 'bold' }), w3 = cv.textWidth(pm, ps, { font: 'bold' });
        const px = cx - (w1 + w2 + w3) / 2, py = cy + r * 0.62;
        text(cv, pe, px, py, ps, C.sub, 'left', 'bold');               // the engine in grey
        text(cv, pm, px + w1 + w2, py, ps, M_LIGHT, 'left', 'bold');   // the electric motor in blue (its ring)
    }
    const ns = Math.max(15, Math.round(r * 0.135)), ny = cy + r * 0.86 + ns * 0.4;
    caps(cv, 'Moc', cx, ny + 10, ns, C.text, 'center');
    if (sweep !== null) return;
    // the turbo cool-down, only while it waits and the car stands (when switching off comes up): under the name,
    // in orange, counting down
    const cool = m && m.cool, wait = cool && cool.sec > 0 && cool.why !== 'off' && cfg.coolBanner && m.parked !== false;
    if (wait) text(cv, (cool.why === 'hot' ? 'Gorący silnik: poczekaj ' : 'Poczekaj ') + cool.sec + ' s przed wyłączeniem', cx, ny + 38, ns + 2, C.warn, 'center', 'bold');
}

/**
 * The power dial in halves (the styles 'white' and 'glow'): the left half fills upwards with the engine's kW, the right
 * half with the electric motor's. 'white': white / silver segments with a thin M stripe under the dial; 'glow': the
 * M colours, bigger, with a soft glow around the ring.
 */
function powerHalves(cv, cx, cy, r0, gs, cfg, sweep, font, m, style) {
    const r = style === 'glow' ? Math.round(r0 * 1.1) : r0, T = cfg.tileScale, e = gs.power, el = gs.ekw;
    const v = sweep === null && e && isNum(e.v) ? Math.max(0, e.v) : null, ev = sweep === null && el && isNum(el.v) ? el.v : null;
    const regen = ev !== null && ev < -1;
    const fE = sweep !== null ? sweep : v === null ? null : clamp(v / T.powerKw, 0, 1);
    const fM = sweep !== null ? sweep : ev === null ? null : clamp(Math.abs(ev) / T.eKw, 0, 1);
    const ring = Math.round(r * 0.19), n = Math.round(r / 4.2 / 2), step = 135 / n, gap = 1.2 * 104 / r;
    if (style === 'glow') for (let k = 4; k >= 1; k--) cv.arc(cx, cy, r - ring - k * 5, r + k * 5, -135, 135, alpha('#3f7fc8', 0.035));
    const white = (i) => hexMix('#8f949a', '#ffffff', i / (n - 1));
    for (let i = 0; i < n; i++) {
        const a = -135 + i * step, b = 135 - (i + 1) * step;
        const litE = fE !== null && (i + 0.5) / n <= fE, litM = fM !== null && (i + 0.5) / n <= fM;
        cv.arc(cx, cy, r - ring, r, a + gap, a + step - gap, litE ? (style === 'white' ? white(i) : mAt(i / (n - 1))) : C.track);
        cv.arc(cx, cy, r - ring, r, b + gap, b + step - gap, litM ? (regen ? M_LIGHT : style === 'white' ? white(i) : mAt(i / (n - 1) * 0.6)) : C.track);
    }
    const rim1 = r + Math.max(4, r * 0.05) + Math.max(3, r * 0.035), ts = Math.max(15, Math.round(r * 0.15));
    const mark = (deg) => { const a = deg * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), o = r * 0.28; cv.line(cx + s * (r - o), cy - c * (r - o), cx + s * (rim1 + 2), cy - c * (rim1 + 2), Math.max(3, r * 0.045), style === 'white' ? '#e7222e' : '#ffffff'); };
    if (fE !== null) mark(-135 + 135 * fE);
    if (fM !== null) mark(135 - 135 * fM);
    const tick = (deg, label) => { const a = deg * Math.PI / 180, tr = rim1 + ts * 0.95; text(cv, label, cx + Math.sin(a) * tr, cy - Math.cos(a) * tr + ts * 0.36, ts, C.faint, 'center', 'label'); };
    tick(-135, '0'); tick(-67.5, String(Math.round(T.powerKw / 2))); tick(135, '0'); tick(67.5, String(Math.round(T.eKw / 2)));
    const km = cfg.powerUnit === 'KM', u = (x) => (km ? x * KM_PER_KW : x);
    const total = v === null && ev === null ? null : (v || 0) + Math.max(0, ev || 0);
    const val = sweep !== null ? '' : total === null ? '--' : String(Math.round(u(total))), vs = Math.round(r * (val.length >= 4 ? 0.46 : 0.56));
    if (val) text(cv, val, cx, cy + vs * 0.36, vs, total === null ? C.faint : C.text, 'center', font);
    text(cv, km ? 'KM' : 'kW', cx, cy + r * 0.47, Math.max(15, Math.round(r * 0.17)), C.sub, 'center', 'label');
    const ns = Math.max(15, Math.round(r * 0.135)), ny = cy + r * 0.86 + ns * 0.4;
    if (style === 'white') {
        // the M stripes before the name, the two centred together
        const tw = cv.textWidth('MOC', ns, { font: 'bold', spacing: 1.5 }), sw = Math.round(ns * 0.9 * 0.42) * 3 + Math.round(ns * 0.9 * 0.36), x0 = cx - (sw + 10 + tw) / 2;
        stripe(cv, x0, ny - Math.round(ns * 0.9) + 2, Math.round(ns * 0.9));
        caps(cv, 'Moc', x0 + sw + 10, ny, ns, C.text, 'left');
    }
    else caps(cv, 'Moc', cx, ny, ns, C.text, 'center');
    if (sweep !== null) return;
    const left = 'silnik ' + (v === null ? '--' : Math.round(u(v))), right = regen ? 'odzysk ' + Math.round(u(-ev)) : 'elektryk ' + (ev === null ? '--' : Math.round(u(ev)));
    const sw = cv.textWidth(left + '   ', ns, { font: 'label' }), rw = cv.textWidth(right, ns, { font: 'label' }), x0 = cx - (sw + rw) / 2;
    text(cv, left, x0, ny + ns + 12, ns, C.sub, 'left', 'label');
    text(cv, right, x0 + sw, ny + ns + 12, ns, regen ? M_LIGHT : C.sub, 'left', 'label');
}

/**
 * The HV battery dial: its charge as a ring (M light blue), the charge in the middle, the pack voltage under it, and
 * under the ring the lowest voltage of this drive (the drop under load) or the temperature when it limits the power.
 */
function batDial(cv, cx, cy, r, gs, cfg, sweep, font) {
    const e = gs.soc, hv = gs.hvv, t = gs.hvtemp, v = sweep === null && e && isNum(e.v) ? e.v : null;
    const f = sweep !== null ? sweep : v === null ? null : clamp(v / 100, 0, 1);
    const n = Math.round(r / 4.2), step = 270 / n, ring = Math.round(r * 0.19), gap = 1.2 * 104 / r;
    for (let i = 0; i < n; i++) {
        const a = -135 + i * step, lit = f !== null && (i + 0.5) / n <= f;
        cv.arc(cx, cy, r - ring, r, a + gap, a + step - gap, lit ? hexMix('#2c5fa8', M_LIGHT, i / (n - 1)) : C.track);
    }
    const rim0 = r + Math.max(4, r * 0.05), rim1 = rim0 + Math.max(3, r * 0.035), ts = Math.max(15, Math.round(r * 0.15));
    const tick = (deg, label) => { const a = deg * Math.PI / 180, tr = rim1 + ts * 0.95; text(cv, label, cx + Math.sin(a) * tr, cy - Math.cos(a) * tr + ts * 0.36, ts, C.faint, 'center', 'label'); };
    tick(-135, '0'); tick(0, '50'); tick(135, '100');
    if (f !== null) { const a = (-135 + 270 * f) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), o = r * 0.28; cv.line(cx + s * (r - o), cy - c * (r - o), cx + s * (rim1 + 2), cy - c * (rim1 + 2), Math.max(3, r * 0.045), '#ffffff'); }
    const val = sweep !== null ? '' : v === null ? '--' : String(Math.round(v)), vs = Math.round(r * 0.56);
    if (val) text(cv, val, cx, cy + vs * 0.36, vs, v === null ? C.faint : C.text, 'center', font);
    const hvv = hv && isNum(hv.v) ? hv.v : null;
    text(cv, sweep === null && hvv !== null ? '%  ·  ' + Math.round(hvv) + ' V' : '%', cx, cy + r * 0.47, Math.max(15, Math.round(r * 0.17)), C.sub, 'center', 'label');
    const ns = Math.max(15, Math.round(r * 0.135)), ny = cy + r * 0.86 + ns * 0.4;
    caps(cv, 'Bateria HV', cx, ny, ns, C.text, 'center');
    if (sweep !== null) return;
    const T = cfg.hvTemp, tv = t && isNum(t.v) ? t.v : null, limit = tv !== null && (tv < T.cold || tv > T.warm);
    const note = limit ? (tv < T.cold ? 'zimna: mniej mocy' : 'ciepła: mniej mocy') : hv && isNum(hv.low) && hvv !== null && hv.low < hvv - 1 ? 'min ' + Math.round(hv.low) + ' V' : '';
    if (note) text(cv, note, cx, ny + ns + 10, ns, limit ? (tv < T.cold ? M_LIGHT : C.warn) : C.faint, 'center', 'label');
}

/** What the cool-down says, in words. */
function coolWords(s) {
    if (!s || s.why === 'nodata') return { head: 'Turbo: brak danych o obciążeniu', sub: 'potrzebne doładowanie albo moment obrotowy silnika', c: C.faint };
    if (s.why === 'off') return { head: 'Silnik spalinowy zgaszony', sub: 'turbo jeszcze ciepłe (ok. ' + s.sec + ' s), pompa elektryczna dochładza', c: C.sub };
    if (s.sec > 0) {
        return { head: 'Poczekaj ' + s.sec + ' s przed wyłączeniem', c: C.warn,
            sub: s.why === 'hot' ? 'olej albo płyn gorący: niech silnik popracuje na wolnych obrotach' : 'po mocnej jeździe: wolne obroty albo spokojna jazda chłodzą turbo' };
    }
    return { head: 'Możesz wyłączyć silnik', sub: 'turbo nie potrzebuje dochładzania', c: C.text };
}


/** A tile of the bottom row: near-black with a hairline edge, the name in capitals, a detail on the right of it. */
function tile(cv, x, y, w, h, name, detail, mark) {
    cv.roundRect(x, y, w, h, 14, C.card);
    cv.strokeRoundRect(x, y, w, h, 14, 1, C.edge);
    let nx = x + 18;
    if (mark) nx += stripe(cv, x + 18, y + 15, 14) + 10;
    caps(cv, name, nx, y + 28, 14, C.sub);
    // the detail only when it fits beside the name (a narrow tile drops it rather than overlap)
    const nw = cv.textWidth(String(name).toUpperCase(), 14, { font: 'bold', spacing: 1.5 });
    if (detail && nx + nw + 12 + cv.textWidth(detail, 15, { font: 'label' }) <= x + w - 18) text(cv, detail, x + w - 18, y + 28, 15, C.faint, 'right', 'label');
}
/** A number in the dials' figures with its unit after it, at baseline b; returns the right end. */
function figure(cv, s, unit, x, b, size, col, font) {
    text(cv, s, x, b, size, col, 'left', font);
    const nw = cv.textWidth(s, size, { font });
    if (unit) text(cv, unit, x + nw + 6, b, Math.round(size * 0.42), col === C.text ? C.sub : col, 'left', 'bold');
    return x + nw + 6 + (unit ? cv.textWidth(unit, Math.round(size * 0.42), { font: 'bold' }) : 0);
}

const TILE = { y: 392, h: 116, gap: 12 };
const TILE_V = 80;           // the value's baseline in a tile
/** The bottom row of tiles (config.tiles: [kind, width units]); each tile: name, value, a flat segment scale. */
function tiles(cv, m, font) {
    const list = m.cfg.tiles || [], units = list.reduce((a, t) => a + t[1], 0), x0 = 24, room = W - 48 - TILE.gap * (list.length - 1);
    let x = x0;
    list.forEach((t) => {
        const w = room * t[1] / units, fn = TILES[t[0]] || (/^t:/.test(t[0]) ? tempTile(t[0].slice(2)) : null);
        if (fn) fn(cv, x, TILE.y, w, TILE.h, m, font);
        x += w + TILE.gap;
    });
}
/** A straight scale of segments, as a dial's ring laid flat: lit up to f in the M colour of each place. */
function hbar(cv, x, y, w, h, n, f, colour) {
    const g = 4, sw = (w - g * (n - 1)) / n, lit = clamp(f, 0, 1) * n;
    for (let i = 0; i < n; i++) {
        const x0 = x + i * (sw + g), k = clamp(lit - i, 0, 1), col = colour || mAt(n > 1 ? i / (n - 1) : 0);
        cv.fillRect(x0, y, sw, h, C.track);
        if (k > 0) cv.fillRect(x0, y, sw, h, k >= 1 ? col : alpha(col, 0.25 + 0.75 * k));
    }
}
// each tile's scale along its bottom
const bar = (cv, x, y, w, h, f, colour) => hbar(cv, x + 18, y + h - 22, w - 36, 7, Math.max(8, Math.round((w - 36) / 18)), f, colour);

/** A temperature tile ('t:<kind>'): the value in the dials' figures, its zone as colour and word, a flat scale. */
const TEMP_NAMES = { oil: 'Olej', coolant: 'Płyn', iat: 'Dolot', gearbox: 'Skrzynia', hvtemp: 'Temp. baterii' };
function tempTile(kind) {
    return (cv, x, y, w, h, m, font) => {
        const cfg = m.cfg, e = (m.gauges || {})[kind], v = e && isNum(e.v) ? e.v : null;
        // the battery's zones from config.hvTemp (cold / warm: less power), the rest from config.gauges
        const z = kind === 'hvtemp' ? { bar: cfg.hvTemp.bar, cold: cfg.hvTemp.cold, hot: cfg.hvTemp.warm, crit: Infinity } : cfg.gauges[kind];
        const lvl = v === null ? 'none' : v >= z.crit ? 'crit' : v >= z.hot ? 'hot' : v < z.cold ? 'cold' : 'ok';
        const word = { none: '', ok: '', cold: kind === 'oil' ? 'do ' + cfg.coldOil.rpmHint + ' obr.' : kind === 'hvtemp' ? 'mniej mocy' : 'zimny', hot: kind === 'hvtemp' ? 'mniej mocy' : 'gorący', crit: 'za gorący' }[lvl];
        // the normal range top right (the state instead, in its colour, when out of it)
        tile(cv, x, y, w, h, TEMP_NAMES[kind] || kind, word ? '' : 'norma ' + z.cold + '–' + z.hot + ' °C');
        if (word) text(cv, word, x + w - 18, y + 28, 15, LEVEL[lvl], 'right', 'label');
        figure(cv, v === null ? '--' : String(Math.round(v)), '°C', x + 18, y + TILE_V, 44, v === null ? C.faint : lvl === 'ok' ? C.text : LEVEL[lvl], font);
        bar(cv, x, y, w, h, v === null ? 0 : (v - z.bar[0]) / (z.bar[1] - z.bar[0]));
    };
}

const TILES = {
    /** the oil's warm-up to full power */
    ready(cv, x, y, w, h, m, font) {
        const gs = m.gauges || {}, oil = gs.oil && gs.oil.v, rd = V.readiness(isNum(oil) ? oil : null, m.cfg), full = m.cfg.gauges.oil.cold;
        tile(cv, x, y, w, h, 'Gotowość', rd && rd.ready ? 'pełna moc' : 'do ' + full + ' °C');
        if (!rd) figure(cv, '--', '', x + 18, y + TILE_V, 44, C.faint, font);
        else if (!rd.ready) figure(cv, '-' + rd.left, '°C', x + 18, y + TILE_V, 44, M_LIGHT, font);
        else text(cv, 'Gotowy', x + 18, y + TILE_V - 4, 30, C.text, 'left', 'bold');
        bar(cv, x, y, w, h, rd ? rd.f : 0);
    },
    /** the turbo cool-down: the seconds big while it waits */
    /** the turbo, small: its heat (the cool-down's model) as the scale, OK or the seconds to wait */
    turbo(cv, x, y, w, h, m, font) {
        const s = m.cool, wait = s && s.sec > 0 && s.why !== 'off', known = s && s.why !== 'nodata';
        tile(cv, x, y, w, h, 'Turbo', wait ? '' : known ? 'ciepło ' + Math.round(s.heat * 100) + ' %' : '');
        if (wait) text(cv, 'poczekaj', x + w - 18, y + 28, 15, C.warn, 'right', 'label');
        if (wait) figure(cv, String(s.sec), 's', x + 18, y + TILE_V, 44, C.warn, font);
        else if (known) text(cv, 'OK', x + 18, y + TILE_V - 2, 36, C.text, 'left', 'bold');      // the dials' figures have no letters
        else text(cv, '--', x + 18, y + TILE_V, 44, C.faint, 'left', font);
        bar(cv, x, y, w, h, s ? s.heat : 0);
    },
    cool(cv, x, y, w, h, m, font) {
        const s = m.cool, wd = coolWords(s), wait = s && s.sec > 0 && s.why !== 'off';
        tile(cv, x, y, w, h, 'Dochładzanie turbo', s && isNum(s.load) ? 'obciążenie ' + Math.round(s.load * 100) + ' %' : '', true);
        if (wait) {
            const r = figure(cv, String(s.sec), 's', x + 18, y + TILE_V, 44, C.warn, font);
            const room = x + w - 18 - (r + 18), long = s.why === 'hot' ? 'gorący silnik: poczekaj' : 'poczekaj przed wyłączeniem';
            text(cv, cv.textWidth(long, 22, { font: 'bold' }) <= room ? long : 'poczekaj', r + 18, y + TILE_V - 4, 22, C.text, 'left', 'bold');
        } else text(cv, wd.head, x + 18, y + TILE_V - 4, 26, wd.c, 'left', 'bold');
        bar(cv, x, y, w, h, s ? s.heat : 0);
    },
    /** the engine's power, from its torque and rpm */
    /**
     * Power: the combustion engine (torque x rpm) and the electric motor (the HV battery's voltage x current) side by
     * side; a negative electric power is recuperation ("odzysk")
     */
    power(cv, x, y, w, h, m, font) {
        const gs = m.gauges || {}, T = m.cfg.tileScale, e = gs.power, el = gs.ekw;
        const v = e && isNum(e.v) ? e.v : null, ev = el && isNum(el.v) ? el.v : null, regen = ev !== null && ev < -1;
        const half = (w - 36 - 24) / 2, x2 = x + 18 + half + 24;
        tile(cv, x, y, w, h, 'Silnik', '');
        caps(cv, regen ? 'Odzysk' : 'Elektryk', x2, y + 28, 14, regen ? M_LIGHT : C.sub);
        if (e && isNum(e.peak)) text(cv, 'maks. ' + Math.round(e.peak), x + 18 + half, y + 28, 15, C.faint, 'right', 'label');
        cv.fillRect(Math.round(x2 - 12), y + 16, 1, h - 32, '#1e1e21');          // a hairline between the two halves
        figure(cv, v === null ? '--' : String(Math.round(v)), 'kW', x + 18, y + TILE_V, 44, v === null ? C.faint : C.text, font);
        figure(cv, ev === null ? '--' : String(Math.round(Math.abs(ev))), 'kW', x2, y + TILE_V, 44, ev === null ? C.faint : regen ? M_LIGHT : C.text, font);
    },
    rpm(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).rpm, v = e && isNum(e.v) ? e.v : null, T = m.cfg.tileScale;
        tile(cv, x, y, w, h, 'Obroty', e && isNum(e.peak) ? 'maks. ' + Math.round(e.peak / 100) * 100 : '');
        figure(cv, v === null ? '--' : String(Math.round(v / 10) * 10), 'obr.', x + 18, y + TILE_V, 44, v === null ? C.faint : v >= T.rpmRed ? C.crit : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : v / T.rpm);
    },
    /** the HV battery's voltage (SME), the lowest of this drive beside it (the drop under load) */
    hvv(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).hvv, v = e && isNum(e.v) ? e.v : null, T = m.cfg.hvv;
        tile(cv, x, y, w, h, 'Napięcie HV', e && isNum(e.low) && v !== null && e.low < v - 1 ? 'min ' + Math.round(e.low) : '');
        figure(cv, v === null ? '--' : String(Math.round(v)), 'V', x + 18, y + TILE_V, 44, v === null ? C.faint : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : (v - T.bar[0]) / (T.bar[1] - T.bar[0]), M_LIGHT);
    },
    /** the energy in the HV battery now: its charge x the usable energy (kWh) */
    energy(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).soc, v = e && isNum(e.v) ? e.v : null, B = m.cfg.battery;
        tile(cv, x, y, w, h, 'Energia', '');
        figure(cv, v === null ? '--' : dec(v / 100 * B.usableKwh), 'kWh', x + 18, y + TILE_V, 44, v === null ? C.faint : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : v / 100, M_LIGHT);
    },
    /** the power the HV battery can give now (its discharge limit x voltage): what the electric motor can still add */
    avail(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).avail, v = e && isNum(e.v) ? e.v : null, B = m.cfg.battery, T = m.cfg.tileScale;
        const low = v !== null && v < T.eKw * 0.6;
        tile(cv, x, y, w, h, 'Moc z baterii', low ? 'ograniczona' : '');
        if (low) text(cv, 'ograniczona', x + w - 18, y + 28, 15, C.warn, 'right', 'label');
        figure(cv, v === null ? '--' : String(Math.round(v)), 'kW', x + 18, y + TILE_V, 44, v === null ? C.faint : low ? C.warn : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : v / B.availKw, M_LIGHT);
    },
    /** the ignition timing (DME): under config.gauges.timing.low the DME is pulling it (knock) */
    timing(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).timing, v = e && isNum(e.v) ? e.v : null, g = m.cfg.gauges.timing, pulled = v !== null && v < g.low;
        tile(cv, x, y, w, h, 'Zapłon', pulled ? '' : 'norma ' + g.normal[0] + '–' + g.normal[1] + '°');
        if (pulled) text(cv, 'cofnięty', x + w - 18, y + 28, 15, C.warn, 'right', 'label');
        if (e && e.off) text(cv, 'silnik wył.', x + 18, y + TILE_V - 4, 26, C.faint, 'left', 'bold');   // driving electric
        else figure(cv, v === null ? '--' : (v < -0.25 ? '-' : '') + dec(Math.abs(v)), '°', x + 18, y + TILE_V, 44, v === null ? C.faint : pulled ? C.warn : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : (v - g.bar[0]) / (g.bar[1] - g.bar[0]));
    },
    /** the HV battery's temperature: cold or warm, the electric drive gives less */
    hvtemp(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).hvtemp, v = e && isNum(e.v) ? e.v : null, T = m.cfg.hvTemp;
        const note = v === null ? '' : v < T.cold ? 'zimna' : v > T.warm ? 'ciepła' : '';
        tile(cv, x, y, w, h, 'Temp. bat. HV', note);
        const col = v === null ? C.faint : v < T.cold ? M_LIGHT : v > T.warm ? C.warn : C.text;
        figure(cv, v === null ? '--' : String(Math.round(v)), '°C', x + 18, y + TILE_V, 44, col, font);
        bar(cv, x, y, w, h, v === null ? 0 : (v - T.bar[0]) / (T.bar[1] - T.bar[0]));
    },
    /** the fuel used since the trip started: the trip computer's average, l/100 km, and the trip's km */
    fuel(cv, x, y, w, h, m, font) {
        const gs = m.gauges || {}, e = gs.fuel, k = gs.tripkm, v = e && isNum(e.v) ? e.v : null, km = k && isNum(k.v) ? k.v : null;
        tile(cv, x, y, w, h, 'Spalanie', km === null ? 'od startu' : 'od startu · ' + Math.round(km) + ' km');
        figure(cv, v === null ? '--' : dec(v), 'l/100', x + 18, y + TILE_V, 44, v === null ? C.faint : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : v / m.cfg.fuelBar);
    },
    /** the HV battery's charge (what the electric motor can still add) */
    soc(cv, x, y, w, h, m, font) {
        const e = (m.gauges || {}).soc, v = e && isNum(e.v) ? e.v : null;
        tile(cv, x, y, w, h, 'Bateria HV', '');
        figure(cv, v === null ? '--' : String(Math.round(v)), '%', x + 18, y + TILE_V, 44, v === null ? C.faint : C.text, font);
        bar(cv, x, y, w, h, v === null ? 0 : v / 100, M_LIGHT);     // one colour: a full battery is not a red zone
    },
};

function engine(cv, t, m) {
    const layout = (m.cfg.layout || []).slice(0, 5), SL = slotsOf(layout.length), gs = m.gauges || {}, sweep = isNum(m.sweep) ? m.sweep : null;
    const font = m.font || 'dial';
    layout.forEach((kind, i) => {
        // a gauge the car does not send gives its place to its fallback (the gearbox oil -> the ignition timing)
        const fb = m.cfg.fallback && m.cfg.fallback[kind], has = gs[kind] && isNum(gs[kind].v);
        const k = fb && !has && sweep === null ? fb : kind;
        if (k === 'power' && (m.cfg.powerStyle === 'white' || m.cfg.powerStyle === 'glow')) powerHalves(cv, SL[i].x, DIAL_Y, SL[i].r, gs, m.cfg, sweep, font, m, m.cfg.powerStyle);
        else if (k === 'power') powerDial(cv, SL[i].x, DIAL_Y, SL[i].r, gs, m.cfg, sweep, font, m);
        else if (k === 'hvbat') batDial(cv, SL[i].x, DIAL_Y, SL[i].r, gs, m.cfg, sweep, font);
        else dial(cv, SL[i].x, DIAL_Y, SL[i].r, k, gs[k], m.cfg, sweep, font);
    });
    tiles(cv, m, font);
}

/** The needle check: where the needles stand at phase p (0..1 of sweepMs): up to full and back, eased; null after. */
function sweepAt(p) {
    if (!isNum(p) || p < 0 || p >= 1) return null;
    const q = p < 0.5 ? p * 2 : (1 - p) * 2;
    return q * q * (3 - 2 * q);
}

const PAGES = [engine];
function draw(i, cv, t, m) {
    applyTheme(m.theme);
    cv.fillRect(0, 0, W, 520, C.bg);
    (PAGES[clamp(i | 0, 0, PAGES.length - 1)])(cv, t, m);
    // no badge in the tab bar: the cool-down shows in its own tile
    G.frame(cv, Object.assign({}, t, { bg: C.bg, sel: M_LIGHT, selText: C.text, dim: C.sub }), TABS, i, []);
}

module.exports = { THEMES, TABS, draw, coolWords, sweepAt, mAt, stripe, COLORS: C, KINDS };

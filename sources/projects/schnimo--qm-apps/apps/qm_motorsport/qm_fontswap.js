'use strict';
/**
 * qm_fontswap.js - QM's type in the BMW M iDrive 8 cluster style (qm_font_m.js, SIL OFL), for this app only:
 *   'num', 'light', 'gear'  Michroma, upright, tabular digits: hero numbers and live readouts (speed, gear, boost,
 *                           power, torque, temperatures ...), so live numbers stay aligned and never jitter
 *   'mslant'                Michroma slanted 12 degrees: drive and drivetrain modes (in capitals), gauge scale
 *                           numbers, trip values
 *   'label', 'bold'         Inter Regular / Medium: units, small status badges, titles and secondary labels
 * (tools/bake_qm_fonts.py makes qm_font_m.js.)
 *
 * Wraps the kit's fonts.get(), which both drawing and measuring go through (canvas.js, record.js), so every page
 * switches at once and text widths stay right. The kit's own font files are untouched, and other apps (each runs its
 * own copy of the kit) keep theirs. The atlases carry their own family names (qmm_*) and cache key: the renderer
 * shares glyph atlases between apps by family + size.
 *
 * A string with a character the family lacks (an arrow, a check, CJK, Cyrillic ...) is drawn whole in the kit's
 * font, as before. 'mslant' with the swap off: the kit's 'bold'.
 *
 *   require('./qm_fontswap').install()      once, at start
 *   require('./qm_fontswap').enable(bool)    switch at run time
 */
const zlib = require('zlib');
const Fonts = require('./kit/fonts');

let FONT = null, installed = false, enabled = true;
const fams = Object.create(null);

function fam(name) {
    if (fams[name] !== undefined) return fams[name];
    const j = FONT && FONT[name === 'gear_barlow' ? 'gear' : name];
    fams[name] = j ? j.sizes.map((s) => ({
        size: s.size, ascent: s.ascent, descent: s.descent, atlasW: s.atlasW, atlasH: s.atlasH,
        glyphs: s.glyphs, _alpha: s.alpha, alpha: null, family: j.family, cacheKey: j.cacheKey,
    })) : null;
    return fams[name];
}
/** Every character of text is in the atlas (a space needs none). */
function holds(f, text) {
    const g = f.glyphs, s = String(text);
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c !== 32 && !g[c]) return false;
    }
    return true;
}

/*
 * The weights (the M cluster's hierarchy):
 *   Michroma        the number itself, and indicator words (AUTO, OPEN, ON ...), upright; modes and scales slanted
 *   Inter Medium    ('bold') titles and labels in capitals, buttons, small status badges, values in words
 *   Inter Regular   ('label') units, captions and the lines that explain
 * A unit drawn on its own in 'bold' is set in Regular: a unit is never heavier than its number.
 */
const UNIT = /^\s*(°C|°F|°|psi|PSI|bar|BAR|kPa|hPa|kW|KW|hp|HP|PS|Nm|NM|lb-ft|lbft|km\/h|KM\/H|mph|MPH|1\/min|rpm|RPM|k rpm|%|g|G|V|A|ms|s|l|L|mm|cm|km|mi|BPM|bpm|kg|lb|% E|psi abs|Nm front|°C gearbox|Nm torque)\s*$/;

/*
 * A number with its unit in one string ('15.9 psi', '132°C', '169k rpm', '18°C · 2.08 : 1') drawn in the Michroma
 * number faces ('num', 'light'): the number stays in Michroma, the unit (letters, °, %, ·) goes in Inter Regular at
 * UNIT_K of the size on the same baseline, tight against the number. Drawing and measuring both split the same way,
 * so layouts that measure first stay right. Words alone (AUTO), numbers alone and the slanted modes are left whole.
 */
const SPLIT = { num: 1, light: 1 };
const UNIT_K = 0.6;
function runsOf(str) {
    const s = String(str);
    if (!/[0-9]/.test(s) || !/[A-Za-z°%µ]/.test(s)) return null;
    const out = [];
    let cur = '', kind = null;
    for (const ch of s) {
        const k = /[A-Za-z°%µ·\/]/.test(ch) ? 'u' : /[0-9.,:+\-−]/.test(ch) ? 'n' : null;      // a space joins the run it is in
        const use = k || kind || 'n';
        if (kind && use !== kind) { out.push([cur, kind]); cur = ''; }
        kind = use; cur += ch;
    }
    if (cur) out.push([cur, kind]);
    // a number's own '/' ('1/min': keep the 1 with its unit is fine) - spaces at a number run's end go to the unit
    for (let i = 0; i < out.length - 1; i++) {
        const m = /^(.*?)(\s+)$/.exec(out[i][0]);
        if (out[i][1] === 'n' && m && m[1]) { out[i][0] = m[1]; out[i + 1][0] = m[2] + out[i + 1][0]; }
    }
    return out.length > 1 ? out : null;
}
function splitText(P) {
    const oText = P.text, oWidth = P.textWidth;
    if (typeof oText !== 'function' || typeof oWidth !== 'function' || P.__qmSplit) return;
    P.__qmSplit = true;
    const parts = (str, size, opts) => {
        const fam0 = (opts && opts.font) || 'label';
        if (!enabled || !SPLIT[fam0] || (opts && opts.literal === false)) return null;
        const r = runsOf(str);
        if (!r) return null;
        const sp = (opts && opts.spacing) || 0;
        return r.map((p) => {
            const unit = p[1] === 'u', sz = unit ? size * UNIT_K : size;
            const o = Object.assign({}, opts, { font: unit ? 'label' : fam0, align: 'left', spacing: unit ? 0 : sp });
            return { s: p[0], sz, o };
        });
    };
    P.textWidth = function (str, size, opts) {
        const ps = parts(str, size, opts);
        if (!ps) return oWidth.call(this, str, size, opts);
        let w = 0;
        ps.forEach((p) => { w += oWidth.call(this, p.s, p.sz, p.o); });
        return w;
    };
    P.text = function (str, x, y, size, c, opts) {
        const ps = parts(str, size, opts);
        if (!ps) return oText.call(this, str, x, y, size, c, opts);
        let w = 0;
        ps.forEach((p) => { p.w = oWidth.call(this, p.s, p.sz, p.o); w += p.w; });
        const al = opts && opts.align;
        let pen = al === 'center' ? x - w / 2 : al === 'right' ? x - w : x;
        ps.forEach((p) => { oText.call(this, p.s, pen, y, p.sz, c, p.o); pen += p.w; });
        return w;
    };
}

function install() {
    if (installed) return;
    try { FONT = require('./qm_font_m'); } catch (e) { return; }
    installed = true;
    try {
        const C = require('./kit/canvas'), R = require('./kit/record');
        [C.Canvas, C.ScaledCanvas, R.Recorder].forEach((K) => { if (K && K.prototype) splitText(K.prototype); });
    } catch (e) { /* no split: numbers keep their units in Michroma */ }
    const orig = Fonts.get;
    Fonts.get = function (name, size, text) {
        if (name === 'bold' && text !== undefined && UNIT.test(String(text))) name = 'label';
        const f = enabled ? fam(name || 'label') : null;
        if (!f) return orig(name === 'mslant' ? 'bold' : name, size, text);
        let best = null;
        for (const x of f) if (x.size >= size && (!best || x.size < best.size)) best = x;
        if (!best) best = f[f.length - 1];
        if (text !== undefined && !holds(best, text)) return orig(name === 'mslant' ? 'bold' : name, size, text);
        if (!best.alpha) best.alpha = zlib.inflateSync(Buffer.from(best._alpha, 'base64'));
        return best;
    };
}

function enable(on) { enabled = !!on; }

module.exports = { install, enable };

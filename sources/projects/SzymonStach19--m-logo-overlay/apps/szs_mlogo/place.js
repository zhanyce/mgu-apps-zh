'use strict';
/**
 * place.js - where the logo sits (Home: Height, Left / right), kept in the app's own file, not in app.json's settings.
 * The kit makes every app.json number setting a drop-down in BMW's settings menu with one row per value; 10 px steps
 * across the panel would be well over a hundred rows, and the 73-row list of 0.1.2 left the iDrive controller dead in
 * the app. So these two live in <data dir>/place.json, changed only by the Home page's - / + buttons. Node 8.
 *
 *   createPlace({ fs, dir, cfg, legacy, log })  legacy: { logoLift } saved by 0.1.x (used when there is no file yet)
 *   p.has(key)          the key is one of ours (logoLift, logoShift)
 *   p.values()          { logoLift, logoShift }, each within its range and on its step
 *   p.steps(key)        every value of key's range (the Home stepper walks them)
 *   p.set(key, value)   snapped and clamped, saved (write to .tmp, then rename); false when unchanged. Never throws
 *   p.file              the file's path
 */
const path = require('path');

const KEYS = { logoLift: 'lift', logoShift: 'shift' };

function createPlace(o) {
    const fs = o.fs, R = o.cfg.place, log = o.log || { warn() {} };
    const file = path.join(o.dir || '.', 'place.json');
    const fit = (key, x) => {
        const r = R[KEYS[key]], n = Number(x);
        if (typeof x !== 'number' || !isFinite(n)) return r.def;
        const v = r.min + Math.round((n - r.min) / r.step) * r.step;
        return Math.max(r.min, Math.min(r.max, v));
    };
    const vals = { logoLift: R.lift.def, logoShift: R.shift.def };
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { saved = null; }
    const src = saved && typeof saved === 'object' ? saved : (o.legacy || {});
    Object.keys(KEYS).forEach((k) => { if (src[k] !== undefined) vals[k] = fit(k, src[k]); });

    function save() {
        try {
            fs.writeFileSync(file + '.tmp', JSON.stringify(vals));
            fs.renameSync(file + '.tmp', file);
        } catch (e) { log.warn('place: not saved (' + e + ')'); }
    }
    return {
        file,
        has: (key) => Object.prototype.hasOwnProperty.call(KEYS, key),
        values: () => ({ logoLift: vals.logoLift, logoShift: vals.logoShift }),
        steps(key) {
            const r = R[KEYS[key]], out = [];
            for (let v = r.min; v <= r.max; v += r.step) out.push(v);
            return out;
        },
        set(key, value) {
            if (!Object.prototype.hasOwnProperty.call(KEYS, key)) return false;
            const v = fit(key, value);
            if (v === vals[key]) return false;
            vals[key] = v;
            save();
            return true;
        },
    };
}

module.exports = { createPlace, KEYS };

'use strict';
/**
 * units.js - the readings are kept in US units (feed.js); this is where Settings' "Units" turns them into metric ones.
 *
 *   units(metric).of('mph', 54)   -> 86.9            units(metric).name('mph') -> 'km/h'
 *   units(metric).text('mph', v)  -> '87' or '--'    units(metric).places('mph') -> 0
 *   units(metric).all(d)          -> feed.now() with every reading and the dials in the units shown
 */
// US unit: [metric unit, factor, offset, decimals US, decimals metric]
const RULES = {
    mph: ['km/h', 1.609344, 0, 0, 0], mi: ['km', 1.609344, 0, 0, 0], '\u00b0F': ['\u00b0C', 5 / 9, -32 * 5 / 9, 0, 0], gal: ['L', 3.785411784, 0, 1, 0],
    hp: ['PS', 1.01387, 0, 0, 0], 'lb-ft': ['Nm', 1.355818, 0, 0, 0], psi: ['bar', 0.0689476, 0, 1, 2], 'psi tire': ['bar', 0.0689476, 0, 0, 1],
    mpg: ['L/100 km', 0, 0, 1, 1],
};
const NAME = { 'psi tire': 'psi' };
const L100 = 235.2146;              // miles a US gallon x liters for 100 km

/** What each reading of feed.now() is in. */
const KIND = {
    speed: 'mph', oil: '\u00b0F', coolant: '\u00b0F', intake: '\u00b0F', outside: '\u00b0F', fuel: 'gal', range: 'mi', odo: 'mi', hp: 'hp', torque: 'lb-ft', boost: 'psi', avg: 'mpg', instant: 'mpg', air: 'psi',
};

class Units {
    constructor(metric) { this.metric = metric; }
    of(u, v) {
        if (v === null || v === undefined) return null;
        const r = RULES[u];
        if (!r || !this.metric) return v;
        if (u === 'mpg') return v > 0 ? L100 / v : null;
        return v * r[1] + r[2];
    }
    name(u) { const r = RULES[u]; return r && this.metric ? r[0] : NAME[u] || u; }
    places(u) { const r = RULES[u]; return r ? r[this.metric ? 4 : 3] : 0; }
    /** The number as it is written; places: more or fewer decimals than usual. */
    text(u, v, places) {
        const x = this.of(u, v);
        if (x === null) return '--';
        const s = x.toFixed(places === undefined ? this.places(u) : places);
        return /^-0\.?0*$/.test(s) ? s.slice(1) : s;
    }
    /** feed.now(), in the units shown: the readings, the dials' ends and the tank. */
    all(d) {
        const o = Object.assign({}, d, { units: this });
        if (this.metric) {
            Object.keys(KIND).forEach((k) => { if (k in d) o[k] = this.of(KIND[k], d[k]); });
            o.tires = d.tires && d.tires.map((t) => ({ p: this.of('psi tire', t.p), t: this.of('\u00b0F', t.t) }));
        }
        o.dials = d.dials.shown(this.metric);
        return o;
    }
    peaks(p) { const o = {}; Object.keys(p).forEach((k) => { o[k] = this.of(KIND[k], p[k]); }); return o; }
}

const US = new Units(false), METRIC = new Units(true);
/** 15447 -> '15,447' */
const commas = (s) => String(s).replace(/\B(?=(\d{3})+$)/g, ',');
const units = (metric) => (metric ? METRIC : US);

module.exports = { units, commas, KIND };

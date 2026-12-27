'use strict';
/**
 * cars.js - which car this is, and what its dials and fuel bar go by.
 *
 *   identify(vin)          the car of a VIN from models.json (NHTSA's model codes, tools/make_models.py), or null.
 *                          Nothing of the VIN is kept: only the model found goes further.
 *   named(id)              the car picked in Settings ("Car model")
 *   new Dials(car, gearbox, own)   the dials' ends and the tank for a car (null: a safe general range, no tank); own: numpad.js's { hpmax, tqmax }
 *
 * A car: { title: 'M3', chassis: 'G80' or '', hp, gearbox: 'M' manual, 'A' automatic, '' not certain }.
 * Torque and tank are only here where a source gives them (docs/SOURCES.md); no figure is guessed.
 */
const fs = require('fs'), path = require('path');
const { dialEnd } = require('./numpad');

// lb-ft by gearbox, and US gallons
const TORQUE = { G80: { M: 406, A: 479 }, G82: { M: 406, A: 479 }, G83: { A: 479 }, G87: { M: 406, A: 443 }, G90: { A: 738 }, G99: { A: 738 } };
const TANK = { G80: 15.6, G82: 15.6, G87: 13.7 };

// Settings: a car's stock horsepower as in models.json (the most any year has), by gearbox where it differs
const PICK = {
    g80: ['M3', 'G80', { M: 473, A: 523, '': 523 }], g82: ['M4', 'G82', { M: 473, A: 543, '': 543 }], g83: ['M4', 'G83', { A: 523, '': 523 }],
    g87: ['M2', 'G87', { '': 473 }], f87: ['M2', 'F87', { '': 444 }], f90: ['M5', 'F90', { '': 627 }], g90: ['M5', 'G90', { '': 717 }], g99: ['M5', 'G99', { '': 717 }],
    f91: ['M8', 'F91', { '': 617 }], f92: ['M8', 'F92', { '': 617 }], f93: ['M8', 'F93', { '': 617 }], f97: ['X3 M', 'F97', { '': 473 }], f98: ['X4 M', 'F98', { '': 473 }],
    f95: ['X5 M', 'F95', { '': 617 }], f96: ['X6 M', 'F96', { '': 617 }], g09: ['XM', 'G09', { '': 738 }], bmw: ['BMW', '', { '': 0 }],
};
// sold with an automatic only (docs/SOURCES.md)
const AUTO_ONLY = ['G83', 'F90', 'G90', 'G99', 'F91', 'F92', 'F93', 'F97', 'F98', 'F95', 'F96', 'G09'];

let table = null;
function models() {
    if (!table) {
        try { table = JSON.parse(fs.readFileSync(path.join(__dirname, 'models.json'), 'utf8')).cars || {}; } catch (e) { table = {}; }
    }
    return table;
}

const YEARS = 'ABCDEFGHJKLMNPRSTVWXY123456789';         // a VIN's 10th character: A = 2010 ... 9 = 2039
function yearOf(c) { const i = YEARS.indexOf(c); return i < 0 ? 0 : 2010 + i; }

function identify(vin) {
    const v = typeof vin === 'string' ? vin.trim().toUpperCase() : '';
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) return null;
    const codes = (models()[v.slice(0, 3)] || {})[yearOf(v[9])];
    if (!codes) return null;
    const code = v.slice(3, 8);
    let hit = codes[code];
    if (!hit) {
        // rows for several codes at once ("?" stands for any character): only when they all name the same car
        const all = Object.keys(codes).filter((k) => k.indexOf('?') >= 0 && Array.prototype.every.call(k, (c, i) => c === '?' || c === code[i])).map((k) => codes[k]);
        if (all.length && all.every((x) => x[0] === all[0][0] && x[3] === all[0][3])) hit = all[0].slice(0, 2).concat(all.every((x) => x[2] === all[0][2]) ? all[0][2] : '', all[0][3]);
    }
    return hit ? { title: hit[0], hp: hit[1], gearbox: hit[2], chassis: hit[3] } : null;
}

function named(id, gearbox) {
    const p = PICK[id];
    if (!p) return null;
    const box = AUTO_ONLY.indexOf(p[1]) >= 0 ? 'A' : '';
    const g = gearbox || box;
    return { title: p[0], chassis: p[1], hp: p[2][g] || p[2][''], gearbox: box };
}

/** What Overview calls the car: "G80 M3", "330i", or "BMW". */
const nameOf = (car) => (!car || !car.title ? 'BMW' : car.chassis ? car.chassis + ' ' + car.title : car.title);

/** The next hundred over a stock figure with a quarter to spare (a tune, a warm day); past 1000 the scale goes by 200. */
const roomy = (x) => { const h = Math.max(300, Math.ceil(x * 1.25 / 100 - 0.001) * 100); return h > 1000 ? Math.ceil(h / 200) * 200 : h; };
class Dials {
    constructor(car, gearbox, own) {
        const tq = car && TORQUE[car.chassis] ? TORQUE[car.chassis][gearbox || car.gearbox] || Math.max.apply(null, Object.keys(TORQUE[car.chassis]).map((k) => TORQUE[car.chassis][k])) : 0;
        const hp = car && car.hp || 0, end = (h, t) => ({ hp: hp ? roomy(hp * h) : 800, torque: tq ? roomy(tq * t) : t > 1 ? 1000 : 800 });          // (a torque no source gives: the general range)
        Object.assign(this, end(1, 1), { boost: 30, tank: car && TANK[car.chassis] || 0 });
        // in PS, Nm, bar and liters: ends of their own, so those scales have round numbers too
        this.metric = Object.assign(end(1.01387, 1.355818), { boost: 2, tank: Math.round(this.tank * 3.785411784) });
        // the car's own ends, and over them the ones set in Settings
        [this, this.metric].forEach((d, i) => { d.auto = { hp: d.hp, torque: d.torque }; if (own) { d.hp = dialEnd(own.hpmax, 'hpmax', i === 1) || d.hp; d.torque = dialEnd(own.tqmax, 'tqmax', i === 1) || d.torque; } });
    }
    shown(metric) { return metric ? this.metric : this; }
}

module.exports = { identify, named, nameOf, Dials, models, yearOf, TORQUE, TANK, PICK };

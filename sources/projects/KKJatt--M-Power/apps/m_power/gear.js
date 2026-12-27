'use strict';
/**
 * gear.js - the car's own gear, never a guess.
 *
 * On an automatic: VehicleInformation.statusGearboxDrive, then DataPowerTrain2. On a manual, in this order: reverse from
 * DataPowerTrain2 (it says R while reverse is in, and nothing otherwise), the cluster's display data (currentGear),
 * the cluster's gear (Powertrain.dataDisplayGearboxSecure), and the engine computer's own gear (boost.js, asked for only
 * while none of the others tells one). DisplayDataServer2 is only on the check page until it is
 * confirmed on a manual. A number not in the kit's tables shows as "--", with the raw number on the check page.
 */
const Car = require('./kit/car');

const letter = (g, stage, top) => {
    if (g === -1 || stage === 'R') return 'R';
    if (g >= 1 && g <= top) return String(g);
    if (stage === 'P' || stage === 'N') return stage;
    return null;
};
const STAGE = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };

/** What each source's value means: { text ('P', 'R', 'N', '1' ...) or null, auto (only an automatic says this) } */
const READ = {
    box: (v) => {
        const g = v ? Car.gearOf(v.statusActualGearDrive) : undefined, s = v ? STAGE[v.statusActualStageDrive] : undefined;
        return { text: letter(g, s, 10), auto: s === 'P' || s === 'D' };
    },
    select: (v) => {
        const x = v ? Car.selectionOf(v.statusGearSelectionDrive) : undefined;
        return { text: x ? letter(x.gear, x.stage, 9) : null, auto: !!x && (x.stage === 'P' || x.stage === 'D') };
    },
    data: (v) => { const x = v ? Car.dataGearOf(v.currentGear) : undefined; return { text: x ? letter(x.gear, x.stage, 9) : null, auto: false }; },
    cluster: (v) => { const x = v ? Car.displayGearOf(v) : undefined; return { text: x ? letter(x.gear, x.stage, 9) : null, auto: !!x && (x.stage === 'P' || x.stage === 'D') }; },
    // on an automatic 20 was 1st and each gear one more: shown on the check page, used nowhere
    engine: (v) => ({ text: v && v.gear >= 1 && v.gear <= 8 ? String(v.gear) : null, auto: false }),
    data2: (v) => { const n = v ? Number(v.gear) : NaN; return { text: n >= 20 && n <= 28 ? String(n - 19) + '?' : null, auto: false }; },
};
/** The raw value of a source, for the check page. */
const RAW = {
    box: (v) => [v.statusActualGearDrive, v.statusActualStageDrive].map(String).join(' / '),
    select: (v) => String(v.statusGearSelectionDrive),
    data: (v) => String(v.currentGear),
    cluster: (v) => [v.dummy1 !== undefined ? v.dummy1 : v.displayGear, v.dummy4 !== undefined ? v.dummy4 : v.displayPositionGearbox].map(String).join(' / '),
    engine: (v) => [v.gear, v.inner].map((x) => (x === null || x === undefined ? '--' : String(x))).join(' / '),
    data2: (v) => String(v.gear),
};
const SOURCES = ['box', 'select', 'data', 'cluster', 'data2'];             // (the car's signals; 'engine' is asked for)
const NAMES = { box: 'Gearbox', select: 'Gear selection', data: 'Display data', cluster: 'Cluster gear', engine: 'Engine computer', data2: 'Display data 2' };

class Gear {
    constructor() { this.known = {}; this.autoSeen = false; this.manualSeen = false; }

    /** A source's value came. */
    note(src, v) {
        const x = READ[src](v);
        if (x.text !== null) this.known[src] = true;
        if (x.auto) this.autoSeen = true;
        if (src === 'data' && /^[1-7]$/.test(x.text || '')) this.manualSeen = true;
    }
    /** The gearbox the signals show, where the model code does not say: 'A', 'M' or ''. */
    seen() { return this.autoSeen ? 'A' : this.manualSeen ? 'M' : ''; }

    /**
     * get(src): that source's value while it is current, else null. box: 'M', 'A' or '' (not known yet).
     * -> { text: 'N' ... or null, from: the source used or null }
     */
    now(get, box) {
        const use = (src) => { const v = get(src); return v === null || v === undefined ? null : READ[src](v); };
        const pick = (src, x) => ({ text: x.text, from: src });
        if (box === 'A') {
            const b = use('box'); if (b && (b.text !== null || this.known.box)) return pick('box', b);
            const s = use('select'); if (s && s.text !== null) return pick('select', s);
            return { text: null, from: null };
        }
        const s = use('select'), d = use('data'), c = use('cluster');
        if (box === '' && !d && !c) {
            const b = use('box'); if (b && b.text !== null) return pick('box', b);
        }
        // reverse: nothing else tells it on a manual (display data in a forward gear is the newer word then)
        if (s && s.text === 'R' && !(d && /^[1-9]$/.test(d.text || ''))) return pick('select', s);
        // a source that has told a gear before is believed when it says something unknown: "--", not the next source's
        // (but the engine computer's: that one is asked now, and it says which gear is really in)
        const e = use('engine');
        if (e && e.text !== null && !(d && d.text !== null) && !(c && c.text !== null)) return pick('engine', e);
        if (d && (d.text !== null || this.known.data)) return pick('data', d);
        if (c && (c.text !== null || this.known.cluster)) return pick('cluster', c);
        return { text: null, from: null };
    }
}

module.exports = { Gear, READ, RAW, SOURCES, NAMES };

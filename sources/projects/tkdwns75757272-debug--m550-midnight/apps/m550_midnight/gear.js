'use strict';

// Passive, change-only notifications. Wire enums follow bimmer-lab/apps
// kit/runtime/car.js and shared/hud.js, MIT. Never estimate a gear from speed.
// The caller owns the provider lifecycle: clear on shutdown or loss of VehicleInformation.
function token(value) {
    if (typeof value === 'string') return value.trim().toUpperCase();
    return Number.isInteger(value) ? String(value) : '';
}
function enumOf(map, value) {
    const key = token(value);
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
}
const stages = {P:'P', R:'R', N:'N', D:'D', 1:'P', 2:'R', 3:'N', 4:'D'};
const selections = {N:'N', R:'R', P:'P', NP:'NP', 1:'N', 2:'R', 3:'P', 4:'NP'};
const programs = {D:'D', D_PROGRAMM:'D', D_MINUS_PROGRAMM:'D',
    S:'S', S_MINUS_PROGRAMM:'S', M:'M', M_MINUS_PROGRAMM:'M'};
function displayProgram(value) {
    const n = token(value);
    return n === '0' ? 'D' : n === '1' ? 'S' : n === '2' ? 'M' : enumOf(programs, n);
}
// Secondary evidence only on cars without a usable MDrive programme. Do not
// convert SPORT/SPORT+ drive-mode settings into a shifter position.
function selectorProgram(v) {
    let found = null;
    for (const key of Object.keys(v)) {
        if (!/gearbox|selector|lever|shifter|program|tiptronic|manual/i.test(key)) continue;
        if (/fes|experience|dynamic|chassis|engine|available|enabled/i.test(key)) continue;
        const val = v[key], name = token(val);
        let p = enumOf(programs, name);
        if (name === 'MANUAL' || name === 'TIPTRONIC') p = 'M';
        if (name === 'DS' || name === 'SPORT') p = 'S';
        if (val === true || val === 1) {
            if (/manual|tiptronic/i.test(key)) p = 'M';
            if (/sport/i.test(key)) p = 'S';
        }
        if (p && found && p !== found) return null;
        if (p) found = p;
    }
    return found;
}
function sample(stage, gear, program) {
    return {stage:stage || null, gear:gear || null, program:program || null};
}
function gearbox(v) {
    if (!v || typeof v !== 'object') return sample();
    const s = enumOf(stages, v.statusActualStageDrive);
    const x = token(v.statusActualGearDrive);
    const n = /^G[1-8]$/.test(x) ? Number(x.slice(1)) :
        /^(?:[3-9]|10)$/.test(x) ? Number(x) - 2 : null;
    const engaged = n ? 'D' : (x === 'R' || x === '1') ? 'R' :
        (x === 'N_OR_P' || x === '2') ? 'NP' : null;
    if (s && engaged && s !== engaged && !(engaged === 'NP' && (s === 'N' || s === 'P'))) return sample();
    if (s === 'P' && !engaged && Object.prototype.hasOwnProperty.call(v,'statusActualGearDrive')) return sample();
    const stage = s || engaged;
    return sample(stage, n, stage === 'D' ? selectorProgram(v) : null);
}
function train(v) {
    const x = token(v && typeof v === 'object' ? v.statusGearSelectionDrive : null);
    const n = /^_[1-8]$/.test(x) ? Number(x.slice(1)) :
        /^(?:[5-9]|1[0-2])$/.test(x) ? Number(x) - 4 : null;
    return n ? sample('D',n) : sample(enumOf(selections,x));
}
function blank() {
    return {stage:null,gear:null,program:null,label:null,park:false};
}
module.exports = function create() {
    let box, power, mode, last;
    function clear() { box = power = mode = null; last = -Infinity; }
    clear();
    function accepts(t) {
        if (!Number.isFinite(t) || t < 0 || t < last) return false;
        last = t;
        return true;
    }
    function note(v, t, isBox) {
        if (!accepts(t)) return;
        const next = isBox ? gearbox(v) : train(v);
        if (isBox) box = next;
        else power = next;
        // A previous manual programme cannot survive a shift into P/R/N.
        if (next.stage !== 'D') mode = null;
    }
    function read(t) {
        if (!accepts(t)) return blank();
        // A never-sent field is optional. An invalid, ambiguous or conflicting
        // report is evidence against guessing a position, especially Park.
        const s = (box || power || {}).stage;
        if (!s || s === 'NP' || (power && s !== power.stage)) return blank();
        if (s !== 'D') return {stage:s,gear:null,program:null,label:s,park:s==='P'};
        const a = box && box.gear, b = power && power.gear;
        const gear = a && b && a !== b ? null : a || b || null;
        const p = mode || (box && box.program) || 'D';
        return {stage:'D',gear:gear,program:p,label:p+(gear || ''),park:false};
    }
    return {
        box(v,t) { note(v,t,true); },
        powertrain(v,t) { note(v,t,false); },
        program(v,t) {
            if (!accepts(t)) return;
            const p = displayProgram(v && typeof v === 'object' ? v.displayProgramGearbox : null);
            // Ignore parked programme notifications left over from a previous drive.
            mode = ((box && box.stage === 'D') || (power && power.stage === 'D') || (!box && !power)) ? p : null;
        },
        read:read, clear:clear
    };
};

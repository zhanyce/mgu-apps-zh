'use strict';

// SGBD indexes from Hubert Rybak's Diesel (apps/hr_diesel/dde.js).
function family(id) {
    if ([0x0F1FE8,0x0F1FF0,0x0F1FF4,0x0F1FF8,0x0F2670,0x0F2674,0x0F2678,0x0F267C].includes(id)) return 'd83';
    if ([0x0F1F70,0x0F1F80,0x0F1F90,0x0F1FA0].includes(id)) return 'd7x';
    if (id === 0x0F2C80) return 'd94';
    return null;
}
function flagActive(mode, treatment) {
    return !!((Number.isInteger(mode) && mode !== 0xffffffff && (mode & 2)) ||
        (Number.isInteger(treatment) && treatment !== 255 && (treatment & 1)));
}
// A stuck high optional flag must not mark every drive as a regeneration.
// Learn the low baseline separately per signal and engine unit.
function observe(flags, d) {
    if (!family(d.variant)) return false;
    if (flags.id !== d.variant) {
        flags.id = d.variant;
        flags.mode = flags.after = false;
    }
    if (Number.isInteger(d.opMode) && !(d.opMode & 2)) flags.mode = true;
    if (Number.isInteger(d.afterTreatment) && !(d.afterTreatment & 1)) flags.after = true;
    return flagActive(flags.mode ? d.opMode : null, flags.after && family(d.variant) === 'd83' ? d.afterTreatment : null);
}
function regenerationState(raw, preDpfC, active) {
    if (active === true) return 'running';
    switch (raw) {
    case 0: return 'idle';
    case 1:
    case 6: return Number.isFinite(preDpfC) && preDpfC > 470 ? 'running' : 'requested';
    case 2:
    case 4: return 'running';
    default: return null;
    }
}
module.exports = { regenerationState, family, flagActive, observe };

'use strict';

const MAX_SOC_AGE_SEC = 120;

function isNum(value) {
    return typeof value === 'number' && isFinite(value);
}

function batteryView(snapshot) {
    const age = snapshot && isNum(snapshot.socAgeSec) ? Math.max(0, snapshot.socAgeSec) : null;
    const value = snapshot && isNum(snapshot.soc) && snapshot.soc >= 0 && snapshot.soc <= 100
        ? snapshot.soc : null;

    if (age === null) return { soc: null, ageSec: null, status: 'Waiting for battery data' };
    if (age >= MAX_SOC_AGE_SEC) return { soc: null, ageSec: age, status: 'Battery data is stale' };
    if (value === null) return { soc: null, ageSec: age, status: 'Battery data unavailable' };
    return { soc: value, ageSec: age, status: 'Battery data live' };
}

module.exports = { batteryView: batteryView, MAX_SOC_AGE_SEC: MAX_SOC_AGE_SEC };

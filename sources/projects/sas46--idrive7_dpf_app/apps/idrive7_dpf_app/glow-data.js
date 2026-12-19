'use strict';

// EdiabasX SG_FUNKTIONEN, D83BX7C0 and D75BX7A0. Temperatures in Celsius.
const signals = {
    count: { did: '5956', bytes: 1, min: 3, max: 6 },
    state: { did: '56D2', bytes: 2, max: 65534 },
    draw: { did: '56DD', bytes: 2, factor: 0.1, max: 2000 },
    shared: { did: '56DF', bytes: 2, factor: 0.1, offset: -273.14, min: -60, max: 1500 },
    target: { did: '56E2', bytes: 2, factor: 0.1, offset: -3549, min: -60, max: 1500 },
    power: { did: '56E3', bytes: 2, factor: 0.05, offset: -1638.35, min: 0, max: 1600 }
};
for (let i = 0; i < 6; i++) {
    signals['plug' + i] = { did: (0x56E4 + i).toString(16).toUpperCase(),
        bytes: 2, offset: -33040.14, min: -60, max: 1500 };
}

function cylinders(value) {
    return [3, 4, 6].includes(Number(value)) ? Number(value) : null;
}

function monitor(reader, now, log) {
    const retry = {};
    let count = null;
    async function read(key) {
        const signal = signals[key];
        if (retry[key] > now()) return null;
        const value = await reader.read(Object.assign({ timeoutMs: 650 }, signal));
        const reply = reader.raws[reader.key(signal)];
        if (value === null) {
            retry[key] = now() + (reply.why.indexOf('NRC 31') === 0 ? 60000 : 10000);
            log.info('Glow plugs ' + signal.did + ': ' + (reply.why || 'unavailable'));
        }
        return value;
    }
    async function sample(layout, active) {
        const result = { temperatures: [] };
        const manual = cylinders(layout);
        if (!manual && !count && active()) count = cylinders(await read('count'));
        result.count = manual || count;
        if (active()) result.power = await read('power');
        if (result.power == null && active()) result.draw = await read('draw');
        if (active()) result.state = await read('state');
        if (active()) result.target = await read('target');
        for (let i = 0; i < result.count && active(); i++) {
            result.temperatures.push(await read('plug' + i));
        }
        if (!result.temperatures.some(Number.isFinite) && active()) result.shared = await read('shared');
        return result;
    }
    sample.layout = layout => cylinders(layout) || count;
    return sample;
}

function demoSample(layout, seconds, powerPercent) {
    const count = cylinders(layout) || 4;
    const manual = Number.isFinite(powerPercent);
    const heat = manual ? Math.max(0, Math.min(100, powerPercent)) / 100 : (1 - Math.cos(seconds * Math.PI / 9)) / 2;
    const temperatures = Array.from({ length: count }, (_, i) =>
        60 + heat * (1020 + 26 * Math.sin((manual ? 0 : seconds) + i * 1.8)));
    return { count, temperatures, target: 60 + heat * 1040, power: heat * 95 * count };
}

module.exports = { monitor, demoSample, signals, cylinders };

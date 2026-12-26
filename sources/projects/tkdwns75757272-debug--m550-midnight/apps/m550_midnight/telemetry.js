'use strict';

// Secondary instrument data only. Units and enums follow bimmer-lab/apps
// (MIT, bfecc14) kit/runtime/car.js and shared/hud.js. No diagnostic fallback.
const corners = ['FL', 'FR', 'RL', 'RR'];
const empty = () => [null, null, null, null];
const raw = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
const scaled = (v, max, factor, offset) => raw(v, max) ? v * factor + offset : null;
function name(v) {
    return typeof v === 'string' ? v.trim().toUpperCase() : Number.isInteger(v) ? String(v) : '';
}
function modeOf(v) {
    switch (name(v)) {
    case '2': case 'SPORT_EXPERT': case 'SPORT_PLUS': case 'SPORT+': return 'sportplus';
    case '1': case '3': case 'SPORT_DYNAMIC': case 'SPORT': case 'SPORT_STANDARD': case 'SPORT_INDIVIDUAL': return 'sport';
    case '4': case '5': case '6': case 'COMFORT': case 'COMFORT_PLUS': case 'COMFORT_INDIVIDUAL': return 'comfort';
    case '7': case '8': case '9': case 'ECO': case 'ECO_PRO': case 'ECO_PRO_EFFICIENT':
    case 'ECO_PRO_PLUS': case 'ECO_PRO_INDIVIDUAL': return 'eco';
    default: return null;
    }
}
function unit(v, names) {
    const id = name(v);
    for (let i = 0; i < names.length; i++) if (id === names[i] || id === String(i + 1)) return names[i];
    return null;
}
function tyres(v, prefix, limit, convert) {
    return corners.map(function (k) {
        const n = v[prefix + k + 'H'];
        return raw(n, limit) ? convert(n) : null;
    });
}

module.exports = function telemetry(bg, now, duringShow) {
    const data = Object.create(null);
    let epoch = 0;
    const providers = [];
    let peak = null;
    function clear(source) {
        source.keys.forEach(k => { delete data[k]; });
        if (source.keys.indexOf('boost') >= 0) peak = null;
        if (source.keys.indexOf('pu') >= 0) { delete data.pressure; delete data.rubber; }
    }
    function get(k, t) {
        const r = data[k];
        if (!r || !active(r.source) || !Number.isFinite(t) || t < r.at || t >= r.end) return null;
        return r.value;
    }
    function active(source) {
        const s = source.sub;
        return !!s && !s.error && s.available === true;
    }
    // watch performs a getter on availability, then notifies on change. Polling
    // is only for interfaces with getters. Invalidate a whole source on loss.
    function watch(iface, keys, pollMs, fields) {
        const source = {keys: keys, sub: null, next: 0};
        const versions = Object.create(null);
        providers.push(source);
        const handlers = {};
        const fail = function () { clear(source); };
        Object.keys(fields).forEach(function (field) {
            versions[field]=0;
            handlers[field] = function (v) {
                versions[field]++;
                try {
                    if (duringShow && !duringShow()) return;
                    const t = now();
                    if (!Number.isFinite(t) || (source.sub && !active(source))) { clear(source); return; }
                    const put = function (k, value, ttl) {
                        data[k] = {at: t, end: t + ttl, value: value, source: source};
                    };
                    fields[field](v && typeof v === 'object' ? v : {}, put, t);
                } catch (_) { clear(source); }
            };
        });
        try {
            // In the car, limit periodic reads to the active display.
            // The kit's default polling timer would run for the lifetime of the app.
            if (duringShow && pollMs) {
                source.poll = function (t) {
                    if (!active(source) || t < source.next) return;
                    const p = source.sub.proxy;
                    if (!p || !p.getValue) return;
                    source.next = t + pollMs;
                    Object.keys(handlers).forEach(function (k) {
                        try {
                            const token=++versions[k], cycle=epoch;
                            p.getValue(k, 700).then(function (v) {
                                if (duringShow() && epoch===cycle && versions[k]===token && now() - t < 600) handlers[k](v);
                            }).catch(function () {});
                        } catch (_) {}
                    });
                };
            }
            const sub = bg.signals.watch(iface, '1', handlers, bg.log, !duringShow && pollMs ? {pollMs: pollMs} : undefined);
            Promise.resolve(sub).then(function (s) {
                source.sub = s;
                if (!active(source)) clear(source);
            }).catch(fail);
        } catch (_) { fail(); }
    }

    watch('de.bmw.infotainment.vehicle.CDS', ['rpm', 'oil', 'coolant'], 500, {
        statusEngineSpeed2(v, put) {
            put('rpm', scaled(v.actualValueRPMEngineCrankshaft, 65535, 0.25, 0), 1150);
        },
        statusEngineTemperature(v, put) {
            put('oil', scaled(v.temperatureEngineOilDrive, 255, 1, -48), 10000);
            put('coolant', scaled(v.temperatureEngineDrive, 255, 1, -48), 10000);
        }
    });
    watch('de.bmw.infotainment.drivingexcitement.FES', ['boost', 'mode'], 800, {
        statusSwitchDriveDynamicSport2(v, put) {
            const bar = scaled(v.displayBoostPressure, 255, 0.01, 0);
            put('boost', bar, 1700);
            if (bar !== null && (peak === null || bar > peak)) peak = bar;
        },
        statusFESVehicleDynamicSwitchHMI(v, put) {
            put('mode', modeOf(v.actualValueModeDrivingExperience), 30000);
        }
    });
    watch('de.bmw.infotainment.KombiIF', ['range', 'fuel'], 15000, {
        statusRangeTankStatus(v, put) {
            put('range', raw(v.range, 4095) ? v.range : null, 45000);
            put('fuel', raw(v.fluidLevelFuelTank, 255) ? v.fluidLevelFuelTank : null, 45000);
        }
    });
    watch('de.bmw.infrastructure.EnvironmentalInformation', ['ambient'], 0, {
        ExteriorTemperature(v, put) { put('ambient', scaled(v.temperatureExterior, 255, 0.5, -40), 180000); }
    });
    watch('de.bmw.infotainment.vehicle.Vehicle', ['pu', 'tu'], 30000, {
        statusNewCurrentUnitsStatusExt(v, put, t) {
            const pu = unit(v.unitOfMeasurementAirPressure, ['BAR', 'KPA', 'PSI']);
            const tu = unit(v.unitOfMeasurementTemperature, ['C', 'F']);
            if (pu !== get('pu', t)) delete data.pressure;
            if (tu !== get('tu', t)) delete data.rubber;
            put('pu', pu, 75000);
            put('tu', tu, 75000);
        }
    });
    watch('de.bmw.infotainment.vehicle.TPMS', ['pressure', 'rubber'], 10000, {
        statusTyrePressure(v, put, t) {
            const u = get('pu', t);
            const divisor = u === 'PSI' ? 14.5038 : u === 'KPA' ? 100 : 1;
            put('pressure', u ? tyres(v, 'actualValuePressureTyre', 65532, x => x / 10 / divisor) : null, 25000);
        },
        statusTyreTemperature(v, put, t) {
            const u = get('tu', t);
            put('rubber', u ? tyres(v, 'actualValueTemperatureTyre', 65535,
                x => u === 'F' ? (x - 40 - 32) * 5 / 9 : x - 40) : null, 25000);
        }
    });

    function read() {
        let t = NaN;
        try {
            t = now();
            // The initial notification may arrive before watch resolves.
            providers.forEach(function (s) { if (s.sub && !active(s)) clear(s); });
        } catch (_) { providers.forEach(clear); }
        const boost = get('boost', t);
        const p = get('pu', t) && get('pressure', t);
        const temp = get('tu', t) && get('rubber', t);
        return {
            rpm: get('rpm', t), oil: get('oil', t), coolant: get('coolant', t),
            boost: boost, peak: boost === null ? null : peak,
            pressure: p ? p.slice() : empty(), rubber: temp ? temp.slice() : empty(),
            ambient: get('ambient', t), range: get('range', t), fuel: get('fuel', t),
            mode: get('mode', t)
        };
    }
    return {
        read: read,
        poll: function () {
            const t = now();
            providers.forEach(function (s) { if (s.poll) s.poll(t); });
        },
        reset: function () {
            epoch++;
            peak = null;
            if (duringShow) providers.forEach(function (s) { clear(s); s.next = 0; });
        }
    };
};

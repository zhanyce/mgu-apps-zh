'use strict';
/**
 * vitals.js - the car's raw engine values, scaled, and what each gauge says about them. Pure, Node 8, never throws.
 *
 *   scale(sc, raw)            raw x factor + offset, or null (invalid / not a number); sc = config.scaling.<key>
 *   decodeTemps(v, S)         CDS.statusEngineTemperature -> { coolant, oil } (deg C, null each when not sent)
 *   decodeBoost(v, S, psi)    FES.statusSwitchDriveDynamicSport2 -> bar over the outside air, or null
 *                             (psi: the car is set to psi, the sport display then sends 0.1 psi steps [U])
 *   decodeSoc(v, S)           Efficiencytainment2.statusChargeOfBatteryHybrid -> HV charge 0..100 %, or null; the raw value
 *                             is 0..255 (S.soc: raw x 100 / 255; on the car raw 115 with 21 km electric range)
 *   decodeHvTemp(v, S)        Efficiencytainment2.statusBatteryTemperature -> deg C, or null
 *   decodeTripAvg(v)          KombiIF.statusBordcomputerAverage -> the trip computer's average consumption, l/100 km
 *                             (consumptionAverage1BC1, 0.1 steps in the car's unit; as M Hybrid Cluster reads it), or null
 *   decodeTripKm(v)           KombiIF.statusBordcomputerTravelData -> the trip's distance (wayPassed, km), or null
 *   powerKw(torque, rpm)      the engine's power from crankshaft torque (Nm) and rpm, kW (never negative), or null
 *   decodeDriveMode(v)        FES.statusFESVehicleDynamicSwitchHMI -> the mode's name (PHEV_SPORT_PLUS, PHEV_HYBRID_ECO, ...)
 *                             or null (wire numbers as Eco Quest reads them; PHEV_HYBRID_ECO seen on the car)
 *   themeOf(name)             -> 'sport' | 'electric' | 'hybrid': the screen's colours for a driving mode
 *   createStore(staleMs, carStaleMs)  the latest value of each gauge with its time and source: put(k, v, src, now) /
 *                             get(k, now). A value from the car's own signals keeps for carStaleMs (they are sent only
 *                             when they change: a steady charge or oil temperature is not sent again), one read from a
 *                             control unit (polled) for staleMs
 *   readiness(oil, cfg)       { f: 0..1 of the oil's warm-up to full power, ready, left: deg C still missing } or null
 *   gauge(kind, v, cfg)       { f: 0..1 along the bar, level: 'cold'|'ok'|'high'|'hot'|'crit'|'none', text }
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PSI_PER_BAR = 14.5038;

function scale(sc, raw) {
    if (!sc || !isNum(raw) || raw === sc.invalid || (sc.invalidFrom !== undefined && raw >= sc.invalidFrom)) return null;
    return raw * sc.factor + (sc.offset || 0);
}

function decodeTemps(v, S) {
    const out = { coolant: null, oil: null };
    if (!v || typeof v !== 'object') return out;
    const c = scale(S.temp, v.temperatureEngineDrive), o = scale(S.temp, v.temperatureEngineOilDrive);
    out.coolant = isNum(c) && c > -40 && c < 160 ? c : null;
    out.oil = isNum(o) && o > -40 && o < 170 ? o : null;
    return out;
}

function decodeBoost(v, S, psi) {
    const b = scale(S.boost, v && typeof v === 'object' ? v.displayBoostPressure : v);
    if (!isNum(b)) return null;
    const bar = psi ? b * 10 / PSI_PER_BAR : b;
    return bar > -1.05 && bar < 4 ? bar : null;
}

function decodeSoc(v, S) {
    let x = v;
    if (v && typeof v === 'object') {
        x = v.displayChargingConditionHighVoltageStorage;
        if (x === undefined) {          // a list under some key, as the binding sometimes hands records over
            const k = Object.keys(v).filter((n) => Array.isArray(v[n]) && v[n][0] && v[n][0].displayChargingConditionHighVoltageStorage !== undefined)[0];
            x = k ? v[k][0].displayChargingConditionHighVoltageStorage : undefined;
        }
    }
    if (!isNum(x) || x < 0 || x > 255) return null;
    const pct = S && S.soc ? x * S.soc.factor + (S.soc.offset || 0) : x;
    return clamp(pct, 0, 100);
}

function decodeHvTemp(v, S) {
    const raw = v && typeof v === 'object' ? v.actualValueTemperatureHighVoltageStorage : v, t = scale(S.batteryTemp, raw);
    return isNum(t) && t > -40 && t < 85 ? t : null;
}

// the trip computer's consumption unit (statusUnitOfMeasurementConsumptionBC, a number or its name) -> l/100 km
const CONS_L100 = { 1: (x) => x, 2: (x) => 282.481 / x, 3: (x) => 235.215 / x, 4: (x) => 100 / x,
    VERBRAUCH_IN_L_S_100KM: (x) => x, VERBRAUCH_IN_MPG_UK: (x) => 282.481 / x, VERBRAUCH_IN_MPG_US: (x) => 235.215 / x, VERBRAUCH_IN_KM_S_L: (x) => 100 / x };
function decodeTripAvg(v) {
    const c = v && v.consumptionAverage1BC1, u = v && v.statusUnitOfMeasurementConsumptionBC;
    const f = CONS_L100[u === undefined || u === null ? 1 : u];
    if (!f || !isNum(c) || c <= 0 || c >= 65535) return null;
    const l = f(c * 0.1);
    return isNum(l) && l >= 0 && l < 100 ? l : null;
}
function decodeTripKm(v) {
    const w = v && v.wayPassed;
    return isNum(w) && w >= 0 && w < 65535 ? w : null;
}

function powerKw(torque, rpm) {
    return isNum(torque) && isNum(rpm) ? Math.max(0, torque) * rpm / 9549 : null;
}

// actualValueModeDrivingExperience: wire numbers -> names (a name may also come as it is)
const MODES = {
    1: 'SPORT_DYNAMIC', 2: 'SPORT_EXPERT', 3: 'SPORT_INDIVIDUAL', 4: 'COMFORT', 5: 'COMFORT_PLUS', 6: 'COMFORT_INDIVIDUAL',
    7: 'ECO_PRO_EFFICIENT', 8: 'ECO_PRO_PLUS', 9: 'ECO_PRO_INDIVIDUAL', 10: 'ADAPTIVE', 15: 'PHEV_SPORT_STANDARD',
    16: 'PHEV_SPORT_INDIVIDUAL', 17: 'PHEV_HYBRID_STANDARD', 18: 'PHEV_HYBRID_ECO', 19: 'PHEV_HYBRID_COMFORT',
    20: 'PHEV_ELECTRIC_STANDARD', 21: 'PHEV_ELECTRIC_INDIVIDUAL', 23: 'PHEV_SPORT_PLUS', 28: 'BOOST',
};
function decodeDriveMode(v) {
    const raw = v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = isNum(raw) ? raw : /^\d+$/.test(String(raw)) ? Number(raw) : null;
    return n !== null ? MODES[n] || null : String(raw).toUpperCase();
}
function themeOf(name) {
    const m = String(name || '');
    if (/SPORT|BOOST/.test(m)) return 'sport';
    if (/ELECTRIC/.test(m)) return 'electric';
    return 'hybrid';
}

function createStore(staleMs, carStaleMs) {
    const vals = {};
    const fresh = (e, now) => e && now >= e.at && now - e.at <= (e.src === 'car' && carStaleMs ? carStaleMs : staleMs);
    return {
        put(k, v, src, now) { if (isNum(v)) vals[k] = { v, src, at: now }; },
        /** the value while fresh, else null */
        get(k, now) { const e = vals[k]; return fresh(e, now) ? e.v : null; },
        /** the entry while fresh: { v, src, at } */
        entry(k, now) { const e = vals[k]; return fresh(e, now) ? e : null; },
        /** when the value from src last came (0: never) */
        lastFrom(k, src) { const e = vals[k]; return e && e.src === src ? e.at : 0; },
    };
}

function readiness(oil, cfg) {
    if (!isNum(oil)) return null;
    const full = cfg.gauges.oil.cold, f = clamp((oil - cfg.warmFrom) / (full - cfg.warmFrom), 0, 1);
    return { f, ready: oil >= full, left: Math.max(0, Math.ceil(full - oil)) };
}

function gauge(kind, v, cfg) {
    const g = cfg.gauges[kind];
    if (!g || !isNum(v)) return { f: 0, level: 'none', text: 'brak danych' };
    const f = clamp((v - g.bar[0]) / (g.bar[1] - g.bar[0]), 0, 1);
    if (kind === 'timing') return v < g.low ? { f, level: 'hot', text: 'zapłon cofnięty' } : { f, level: 'ok', text: 'wyprzedzenie' };
    if (kind === 'hpfp') return { f, level: v >= g.high ? 'high' : 'ok', text: v >= g.high ? 'pełne obciążenie' : 'wtrysk' };
    if (kind === 'torque') return { f, level: v >= g.high ? 'high' : 'ok', text: v >= g.high ? 'pełna moc' : v < 20 ? 'bez obciążenia' : 'obciążenie' };
    if (kind === 'iat' && v >= g.hot && v < g.crit) return { f, level: 'hot', text: 'ciepłe powietrze' };
    if (kind === 'iat' && v < g.hot) return { f, level: v < g.cold ? 'cold' : 'ok', text: v < g.cold ? 'mroźne powietrze' : 'w normie' };
    if (kind === 'boost') {
        if (v >= g.high) return { f, level: 'high', text: 'pełne doładowanie' };
        if (v > 0.15) return { f, level: 'ok', text: 'doładowanie' };
        return { f, level: 'ok', text: v < -0.15 ? 'podciśnienie' : 'bez doładowania' };
    }
    if (v >= g.crit) return { f, level: 'crit', text: 'za gorący, zwolnij' };
    if (v >= g.hot) return { f, level: 'hot', text: 'gorący' };
    if (v < g.cold) {
        if (kind === 'oil') return { f, level: 'cold', text: 'zimny, do ' + cfg.coldOil.rpmHint + ' obr.' };
        return { f, level: 'cold', text: 'rozgrzewa się' };
    }
    return { f, level: 'ok', text: 'w normie' };
}

module.exports = { decodeDriveMode, themeOf, scale, decodeTemps, decodeBoost, decodeSoc, decodeHvTemp, decodeTripAvg, decodeTripKm, powerKw, createStore, readiness, gauge, PSI_PER_BAR };

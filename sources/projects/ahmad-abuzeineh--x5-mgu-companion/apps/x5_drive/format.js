'use strict';

const KM_PER_MILE = 1.609344;

function isNum(value) { return typeof value === 'number' && isFinite(value); }

function formatDistance(km, mph) {
    const mainUnit = mph ? 'mi' : 'km';
    if (!isNum(km)) return { value: '--', unit: mainUnit };
    const value = mph ? km / KM_PER_MILE : km;
    if (value > 0 && value < 0.1) {
        return { value: String(Math.round(value * (mph ? 5280 : 1000))), unit: mph ? 'ft' : 'm' };
    }
    return { value: value < 10 ? value.toFixed(2) : value.toFixed(1), unit: mainUnit };
}

function formatDuration(seconds) {
    if (!isNum(seconds)) return '--';
    const whole = Math.max(0, Math.floor(seconds));
    if (whole < 60) return whole + ' s';
    const hours = Math.floor(whole / 3600), minutes = Math.floor((whole % 3600) / 60);
    return hours ? hours + 'h ' + String(minutes).padStart(2, '0') + 'm' : minutes + ' min';
}

module.exports = { formatDistance: formatDistance, formatDuration: formatDuration };

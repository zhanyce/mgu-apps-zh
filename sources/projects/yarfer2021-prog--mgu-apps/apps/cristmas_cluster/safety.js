'use strict';

const MAX_SPEED_SAMPLE_AGE_MS = 5000;

function isSafelyParked(data, now) {
    if (!data || data.demo || data.stage !== 'P' || typeof data.speed !== 'number' ||
        !Number.isFinite(data.speed) || data.speed !== 0) return false;
    const sampleAt = data.receivedAt && data.receivedAt.speed;
    if (typeof sampleAt !== 'number' || !Number.isFinite(sampleAt)) return false;
    const age = Number(now) - sampleAt;
    return Number.isFinite(age) && age >= 0 && age <= MAX_SPEED_SAMPLE_AGE_MS;
}

function hasPanelTarget(targets) {
    return String(targets || '').split(',').some((target) => /^\s*panel:1920x720\s*$/.test(target));
}

module.exports = { isSafelyParked, hasPanelTarget, MAX_SPEED_SAMPLE_AGE_MS };

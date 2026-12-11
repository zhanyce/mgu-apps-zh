'use strict';
/*
 * drive_modes.js - the driving experience switch (Fahrerlebnisschalter) as a sound setting.
 *
 * The car reports the selected mode in
 *   de.bmw.infotainment.drivingexcitement.FES.statusFESVehicleDynamicSwitchHMI
 *   (member: actualValueModeDrivingExperience)
 * Numbers are the ones the other kit apps use: 1-3, 15, 16, 23, 28 = Sport / Boost,
 * 7-9 = Eco Pro, 4-6 and 10 = Comfort / Adaptive, 17-22 = hybrid / electric (like Comfort).
 * Strings are matched as a fallback (SPORT_PLUS, SPORT, ECO_PRO, COMFORT ...).
 * Read only: nothing is written to the car.
 *
 * Each mode re-voices the engine that is selected in the app: factory-like and quiet in Eco Pro,
 * full exhaust character in Sport+. The tuning numbers are multipliers on the user's own tuning
 * (1 = as stored), so a saved "pops 1.5" stays 1.5 x the mode factor.
 */
const E = require('./engines');

const IFACE = 'de.bmw.infotainment.drivingexcitement.FES';

const PRESETS = {
    eco: { label: 'Eco Pro', volume: 0.55, character: 'subtle', tune: { pops: 0, bangs: 0, intake: 0.75, rasp: 0.75 } },
    comfort: { label: 'Comfort', volume: 0.80, character: 'subtle', tune: { pops: 0.75, bangs: 0.5, intake: 1 } },
    sport: { label: 'Sport', volume: 1.00, character: 'detailed', tune: { pops: 1.25, bangs: 1.25, intake: 1.25 } },
    sportplus: { label: 'Sport+', volume: 1.00, character: 'detailed', tune: { pops: 1.75, bangs: 1.75, intake: 1.5, rasp: 1.25 } }
};

const SPORT_CODES = [1, 2, 3, 15, 16, 23, 28];
const ECO_CODES = [7, 8, 9];

/** Raw signal value -> 'eco' | 'comfort' | 'sport' | 'sportplus' | null. */
function modeOf(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const n = Number(raw);
    if (!isNaN(n)) {
        if (SPORT_CODES.indexOf(n) >= 0) return 'sport';
        if (ECO_CODES.indexOf(n) >= 0) return 'eco';
        if ((n >= 4 && n <= 6) || n === 10 || (n >= 17 && n <= 22)) return 'comfort';
        return null;
    }
    const w = String(raw).toUpperCase();
    if (/SPORT.?PLUS|SPORT\+|BOOST/.test(w)) return 'sportplus';
    if (/SPORT/.test(w)) return 'sport';
    if (/ECO/.test(w)) return 'eco';
    if (/COMFORT|ADAPTIV|HYBRID|ELECTRIC|TRAFFIC/.test(w)) return 'comfort';
    return null;
}

function preset(mode) { return PRESETS[mode] || null; }

/** Short name for the car screen (ASCII only: the renderer's fonts have no umlauts). */
function label(mode) { const p = preset(mode); return p ? p.label : 'unknown'; }

/** Volume factor for a mode (1 = no change). */
function gain(mode) { const p = preset(mode); return p ? p.volume : 1; }

/**
 * Mode tuning as multipliers on the user's tuning. Returns a cleaned tune for the profile
 * ({ key: 0..2 } in 0.25 steps) so it can go straight into the synthesizer.
 */
function tuneFor(profile, userTune, mode) {
    const p = preset(mode);
    if (!p) return userTune || {};
    const merged = {};
    Object.keys(p.tune).forEach((k) => {
        const base = userTune && typeof userTune[k] === 'number' ? userTune[k] : 1;
        merged[k] = base * p.tune[k];
    });
    return E.cleanTune(profile, merged);
}

module.exports = { IFACE, PRESETS, modeOf, preset, label, gain, tuneFor };

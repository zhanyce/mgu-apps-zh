'use strict';
/**
 * options.js - the settings only our own page shows (page.js). They are saved next to the stock ones, in the app's
 * data/settings.json, but stay out of app.json: BMW's settings list needs a string for every choice of every
 * setting and the head unit takes 1024 in all.
 */
const styles = require('./styles');
const gauges = require('./gauges');
const tz = require('./tz');

const DEF = styles.SETUPS[0].set, LIST = {};
const choice = (key, label, options, def) => { LIST[key] = { key, label, type: 'choice', default: def, options }; };
const bool = (key, label, def) => { LIST[key] = { key, label, type: 'bool', default: def }; };
const num = (key, label, unit, steps, def) => { LIST[key] = { key, label, type: 'number', unit, default: def, steps }; };
const range = (a, b, s) => { const o = []; for (let v = a; v <= b + 1e-9; v += s) o.push(Math.round(v * 100) / 100); return o; };
const pairs = (o, name) => Object.keys(o).map((k) => [k, name ? o[k][name] : o[k]]);

choice('follow', 'Look to show', [['auto', 'Follow the drive mode']].concat(styles.MODES.map((m) => [m, 'Always ' + styles.MODE_NAMES[m]])), 'auto');
styles.MODES.forEach((m) => {
    const name = styles.MODE_NAMES[m], add = (what, label, options) => { const k = styles.key(what, m); choice(k, name + ': ' + label, options, DEF[k]); };
    add('look', 'look', pairs(styles.LOOKS));
    add('colour', 'colours', [['own', 'Match the look']].concat(pairs(styles.SCHEMES, 'name')));
    add('panel', 'left panel', pairs(styles.PANELS));
    add('right', 'right panel', pairs(styles.RIGHTS));
});
choice(styles.NIGHT, 'Colours after dark', [['day', 'Same as by day']].concat(pairs(styles.SCHEMES, 'name')), 'day');
const values = [['off', 'Empty']].concat(pairs(gauges.LIST, 'name'));
styles.SLOTS.forEach((k) => choice(k, k, values, DEF[k]));
choice('centre', 'The middle', [['look', 'As the look has it'], ['speed', 'Big speed'], ['gear', 'Big gear'], ['power', 'Power meter'], ['shift', 'Shift focus'], ['minimal', 'Minimal']], DEF.centre);
choice('needle', 'Rev needle', [['quick', 'Quick'], ['balanced', 'Balanced'], ['smooth', 'Smooth']], 'balanced');      // glide.js FEEL
num('bright', 'Brightness', '%', [100, 85, 70, 55, 40], 100);
num('brightNight', 'Brightness in the dark', '%', [100, 85, 70, 55, 40], 70);      // when the car's light sensor says night; the turn signals stay at full
bool('tint', 'Colour the gauges too', false);      // numbers, bars and lines in the colour set's main colour
bool('tintNight', 'Colour the gauges too after dark', false);
bool('turnArrows', 'Turn signals next to the rev counter', true);

num('redline', 'Redline', 'rpm', range(4000, 8500, 250), 7000);
num('yellowBefore', 'Yellow zone', 'rpm', [0, 250, 500, 750, 1000, 1250, 1500, 2000], 1000);
num('cutPast', 'Fuel cutoff, striped red from', 'rpm', [-1, 0, 100, 200, 300, 400, 500, 600, 700, 800, 1000], 200);      // past the redline, so it moves along with that setting; -1: not shown
num('shiftBefore', 'Shift point', 'rpm', [0, 100, 200, 300, 400, 500, 750, 1000], 300);
num('shiftFrom', 'Shift lights start', 'rpm', [0, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000], 0);      // before the shift point; 0: at 62 % of it
choice('shiftStyle', 'Shift lights', [['blocks', 'Left to right'], ['gt', 'Outside in (GT)'], ['off', 'Off']], DEF.shiftStyle);
bool('shiftRow', 'Shift lights over the round dials too', DEF.shiftRow);
bool('powerArc', 'Power arc under the dial', DEF.powerArc);
num('engineKw', 'Most power', 'kW', range(80, 560, 10), 280);
num('engineNm', 'Most torque', 'Nm', range(200, 1000, 25), 500);
num('boostMax', 'Full boost', 'bar', [0].concat(range(0.6, 2.8, 0.1)), 0);      // 0: learnt from the car (feed.js boostTop)
bool('boostFx', 'Full boost animation', true);
choice('fuelRow', 'Fuel and range, bottom left', [['off', 'Off'], ['auto', 'Where not shown already'], ['on', 'Always']], 'auto');
num('tankLitres', 'Fuel tank', 'L', range(35, 90, 1), 59);
// the car says how warm things are, not how warm they may get. Oil and water: what B58 owners and tuners report;
// transmission and intake: cautious guesses (docs/guide.md has the sources). The driver can change them; yellow starts a little before (gauges.js warn)
num('warnOil', 'Engine oil: red from', '°C', range(110, 150, 5), 130);
num('warnCoolant', 'Water: red from', '°C', [100, 105, 110, 113, 115, 117, 120, 125, 130], 117);
// what is normal once warm: the middle of the bar (gauges.js norm). 104.5 is 220 °F, the rest are whole degrees
const normal = (a, b) => range(a, b, 1).concat(a < 104 ? [104.5] : []).sort((x, y) => x - y);
num('normOilLo', 'Engine oil: normal from', '°C', normal(85, 115), 104.5);
num('normOilHi', 'Engine oil: normal to', '°C', normal(95, 125), 113);
num('normWaterLo', 'Water: normal from', '°C', normal(85, 115), 105);
num('normWaterHi', 'Water: normal to', '°C', normal(95, 125), 113);
num('warnTrans', 'Transmission oil: red from', '°C', range(100, 150, 5), 120);
num('warnIntake', 'Intake air: red from', '°C', range(40, 90, 5), 65);
num('tyreFront', 'Front tyres should have', 'bar', [0].concat(range(1.6, 3.6, 0.1)), 0);      // 0: what the car asks for
num('tyreRear', 'Rear tyres should have', 'bar', [0].concat(range(1.6, 3.6, 0.1)), 0);
bool('cruise', 'Cruise control under the speed', true);
num('peakHold', 'Peaks are kept for', 's', [0, 5, 30, 60, 300, 600, 1800], 0);      // 0: until they are reset (feed.js peaks)
bool('bcReset', 'BC button on the stalk clears the peaks', true);
num('timeZone', 'Time zone', '', [tz.AUTO].concat(Object.keys(tz.ZONES).map(Number), range(-720, 840, 60), [210, 270, 330, 345, 570]), tz.AUTO);

// the M8 and R8 looks' own settings (m_options.js), for this page and the engine that draws them (shared/hud.js)
const M = require('./m_options');
Object.keys(M).forEach((k) => { if (!LIST[k]) LIST[k] = M[k]; });

module.exports = LIST;

'use strict';
// node tools/blitzer/test_position.js - the car's position from several Store-found sources (position.js), with a fake
// signals module: a still destination, a moving position in 2^31-per-180 units, an event in degrees under another key.
const { Position } = require('../../apps/blitzer/position');
const handlers = {}, events = {};
const signals = {
    watch: (iface, inst, h) => { Object.assign(handlers, h); return Promise.resolve({ error: null }); },
    proxy: () => Promise.resolve({}),
    on: (px, name, fn) => { events[name] = fn; return Promise.resolve(); },
};
const log = { info: () => {}, warn: (m) => console.log('warn', m) };
const sources = [
    { iface: 'x.Positioning', inst: '1', name: 'currentPosition', lat: 'wgs84.latitude', lon: 'wgs84.longitude' },
    { iface: 'x.Positioning', inst: '1', name: 'lastDestination', lat: 'wgs84.latitude', lon: 'wgs84.longitude' },
    { iface: 'x.Gnss', inst: 'Main_Instance', name: 'gnssData', event: true, lat: 'data.lat', lon: 'data.lon' },
];
const p = new Position({ signals, log }, sources);
const fixes = [];
p.on('fix', (f) => fixes.push(f));
p.start();
let fail = 0;
const ok = (what, c) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) fail++; };
setImmediate(() => {
    const k = 2147483648 / 180, at = (lat, lon) => ({ wgs84: { latitude: Math.round(lat * k), longitude: Math.round(lon * k) } });
    handlers.lastDestination(at(43.89, 20.35));             // Cacak, still
    for (let i = 0; i < 5; i++) handlers.currentPosition(at(44.66 + i * 0.0002, 20.20));
    handlers.lastDestination(at(43.89, 20.35));
    const last = fixes[fixes.length - 1];
    ok('the moving source is used: ' + last.src, last.src === 'Positioning.currentPosition');
    ok('2^31 per 180 read as Serbia: ' + last.lat.toFixed(4) + ', ' + last.lon.toFixed(4), Math.abs(last.lat - 44.6608) < 0.001 && Math.abs(last.lon - 20.2) < 0.001);
    ok('the destination never moved the car', fixes.slice(1).every((f) => f.lat > 44));
    events.gnssData({ data: { lat: 44.70, lon: 20.21 } });
    ok('another source with fewer moves is not used', fixes[fixes.length - 1].src === 'Positioning.currentPosition');
    events.gnssData({ wrapped: { Latitude: 44.701, Longitude: 20.211 } });
    ok('a pair found by its names when the path misses', sources[2].count === 2);
    console.log(p.sourceLines().join('\n'));
    process.exit(fail ? 1 : 0);
});

'use strict';
/* turns.js - one of the phone's turns (nav.js) as the turn card shows it: { icon, dist, unit, exit, road, m, long, lanes, then }. */
const { metres } = require('./nav');

const MILE = 1609.344, FOOT = 0.3048;

/* which picture of the atlas. A direction the car does not name is the "follow the route" dot, never a guessed arrow */
const TURN = { STRAIGHT_ON: 'straight', LEFT: 'turnL', SLIGHT_LEFT: 'slightL', HARD_LEFT: 'sharpL', RIGHT: 'turnR', SLIGHT_RIGHT: 'slightR', HARD_RIGHT: 'sharpR', UTURN_RIGHT: 'uturnR', UTURN_LEFT: 'uturnL' };
const BRANCH = { BRANCH_LEFT: 'slightL', BRANCH_RIGHT: 'slightR', HIGHWAY_IN_LEFT: 'slightL', HIGHWAY_IN_RIGHT: 'slightR', HIGHWAY_IN_STRAIGHT: 'straight', HIGHWAY_OUT_LEFT: 'slightL', HIGHWAY_OUT_RIGHT: 'slightR', HIGHWAY_OUT_STRAIGHT: 'straight',
  FORK_LEFT: 'forkL', FORK_RIGHT: 'forkR', TRIPLE_FORK_LEFT: 'forkL', TRIPLE_FORK_RIGHT: 'forkR', TRIPLE_FORK_STRAIGHT: 'straight', OVERPASS: 'straight', UNDERPASS: 'straight' };
const SIDE = { keep: { LEFT: 'forkL', RIGHT: 'forkR' }, lanechange: { LEFT: 'slightL', RIGHT: 'slightR' }, destination: { LEFT: 'arriveL', RIGHT: 'arriveR', CENTER: 'arrive', NOT_DIGITIZED: 'arrive' } };

function iconOf(m) {
  if (m.kind === 'turn') return TURN[m.dir] || 'follow';
  if (m.kind === 'branch') return BRANCH[m.dir] || 'follow';
  if (m.kind === 'transport') return 'ferry';
  if (m.kind === 'roundabout') return typeof m.exitAngle === 'number' ? (m.side === 'left' ? 'roundL' : 'roundR') + Math.round(m.exitAngle / 45) % 8 : 'follow';
  return (SIDE[m.kind] || {})[m.dir] || 'follow';
}

/* The lanes at the turn, left to right: { ways: ['straight', 'slightR'], take: 'slightR' }, take: '' for one that leads elsewhere.
 * Null when none of them is better than the others: then there is nothing to say. More lanes than there is room for: the ones to take and those beside them */
const WAY = Object.assign({}, TURN, { HARD_LEFT: 'turnL', HARD_RIGHT: 'turnR' }), ROOM = 8;
function lanesOf(m, room) {
  const L = m.lanes; if (!L || !L.lanes || L.lanes.length < 2) return null;
  const lit = L.lanes.some((l) => l.hi), name = (d) => WAY[d] || '', order = (w) => ['uturnL', 'turnL', 'slightL', 'straight', 'slightR', 'turnR', 'uturnR'].indexOf(w);
  const all = L.lanes.map((l, i) => { const go = lit ? l.hi : i === L.rec, take = name(l.follow), ways = (l.follows || [l.follow]).concat(l.others).map(name).filter((w, j, a) => w && a.indexOf(w) === j).sort((a, b) => order(a) - order(b)); return { ways, take: go ? take || ways[0] || '' : '' }; });
  if (!all.some((l) => l.take) || all.every((l) => l.take)) return null;
  let a = 0, b = all.length; while (b - a > (room || ROOM)) { if (all[a].take && !all[b - 1].take) b--; else if (!all[a].take && all[b - 1].take) a++; else if (all.slice(a, b).findIndex((l) => l.take) > all.slice(a, b).reverse().findIndex((l) => l.take)) a++; else b--; }
  return all.slice(a, b);
}

const nth = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
/* "Exit 14B US-101 N": the number has its own place on the card */
const EXIT = /^\s*(?:exit|ausfahrt|sortie|salida|uscita)\s+(\d{1,4}\s?-?\s?[A-Z]{0,2})(?=$|[\s,:/-])[\s,:/-]*/i;

/* The way to the turn. The phone's own words stand if it counts as the driver does. Otherwise the same way in the driver's
 * unit, in steps as coarse as the phone's: 0.5 mi is 800 m, 130 m is 450 ft */
function wayTo(m, us) {
  const own = { dist: m.dist ? String(m.dist).replace(',', '.') : '', unit: m.unit || '' }, d = metres(m), step = (v, n) => String(Math.max(n, Math.round(v / n) * n));
  if (d === null || us === /^(mi|ft|yd)$/.test(m.unit)) return own;
  if (us) return d >= 0.095 * MILE ? { dist: (d / MILE).toFixed(d < 99.95 * MILE ? 1 : 0), unit: 'mi' } : { dist: step(d / FOOT, 50), unit: 'ft' };
  return d >= 950 ? { dist: (d / 1000).toFixed(d < 99950 ? 1 : 0), unit: 'km' } : { dist: step(d, d >= 225 ? 50 : 10), unit: 'm' };
}

/* us: the driver counts in miles and feet */
function turnOf(m, us) {
  if (!m) return null;
  let road = String(m.road || '').trim(), exit = m.badge || '';
  if (m.kind !== 'roundabout') { const x = EXIT.exec(road); if (x) { exit = exit || x[1].replace(/\s/g, '').toUpperCase(); road = road.slice(x[0].length).trim(); } }
  if (exit && road.toUpperCase().indexOf(exit + ' ') === 0) road = road.slice(exit.length + 1).trim();
  if (!road) road = m.kind === 'roundabout' && m.exit ? nth(m.exit) + ' exit' : m.kind === 'destination' ? (m.flag === false ? 'Stop' : 'Destination') : m.kind === 'transport' ? (m.dir === 'CAR_TRAIN' ? 'Car train' : 'Ferry') : '';
  const d = metres(m), way = wayTo(m, us), highway = m.kind === 'branch' && /HIGHWAY|FORK/.test(String(m.dir));
  return { icon: iconOf(m), dist: way.dist, unit: way.unit, exit: exit.slice(0, 6), road, m: d, long: highway || !!exit, dtd: m.dtd, lanes: lanesOf(m, m.then ? 6 : 8), then: m.then && iconOf(m.then) !== 'follow' ? iconOf(m.then) : '' };
}

module.exports = { turnOf, wayTo, iconOf, lanesOf };

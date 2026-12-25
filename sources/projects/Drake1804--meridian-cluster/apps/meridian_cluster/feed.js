'use strict';
/* feed.js - what the car says, in plain units. It only listens: nothing here writes to the car.
 *
 * A value the car does not send, or stops sending, is null here, and its place on the screen stays empty. The first value
 * of every signal goes to the app's log as it came, so that a drive shows what this car really has.
 *
 * Switched off, the car's units go to sleep one after the other. As long as somebody sits in it, the last values stay.
 * Who gets in finds them asleep: the speed is 0 then until the car says another one, everything else waits for its value.
 *
 *   const feed = new Feed({ signals, log, onSpeed, onRpm });
 *   feed.start(); feed.tick(); feed.car.oil ... feed.speed(), feed.rpm() */
const { mono } = require('./motion');
const { Messages } = require('./messages');

const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', KOMBI = 'de.bmw.infotainment.KombiIF';

/* ---------- reading one value ---------- */
const num = (v) => { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; };
const get = (o, k) => (o !== null && typeof o === 'object' ? o[k] : undefined);
const NONE = 4093;                                           // range and average come in 12 bits: from here on they mean "nothing to say"
const scaled = (v, factor, none) => { const n = num(v); return n === null || n < 0 || n >= none ? null : n * factor; };

const CONDITION = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const ON = [7, 8, 10];                                       // the ignition is on, the engine starts, ready to drive
const INSIDE = [12, 5], LEFT = [1, 2, 3];                    // being switched off, and off with somebody in the car. Then: nobody is in it
const STAY = 1800000;                                        // half an hour: the car calls itself left after some minutes. This is for one that never says so
const STAGE = { 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const PSI = 0.0689476;                                       // one psi in bar
const DOOR = { statusDoorSwitchDRD: 'FL', statusDoorSwitchPSD: 'FR', statusDoorSwitchDRDR: 'RL', statusDoorSwitchPSDR: 'RR' };
const open = (x) => x === 1 || x === true || (typeof x === 'string' && /(^|_)(OFFEN|OPEN|GEOEFFNET)$/i.test(x) && !/(NICHT|NOT|KEINE?)_?(OFFEN|OPEN|GEOEFFNET)$/i.test(x));

const read = {
  kmh: (v) => scaled(get(v, 'speedVehicleCentreOfGravity'), 0.015625, 65535),
  rpm: (v) => scaled(get(v, 'actualValueRPMEngineCrankshaft'), 0.25, 65535),
  water: (v) => { const n = num(get(v, 'temperatureEngineDrive')); return n === null || n < 1 || n >= 254 ? null : n - 48; },
  oil: (v) => { const n = num(get(v, 'temperatureEngineOilDrive')); return n === null || n < 1 || n >= 254 ? null : n - 48; },
  outside: (v) => { const n = num(get(v, 'temperatureExterior')); return n === null || n < 1 || n >= 254 ? null : n / 2 - 40; },
  condition: (v) => { const c = get(v, 'statusConditionVehicle'), n = CONDITION[c] || num(c); return n === null || n < 1 || n >= 15 ? null : n; },
  stage: (v) => { const s = get(v, 'statusActualStageDrive'); return typeof s === 'string' && /^[PRND]$/.test(s) ? s : STAGE[num(s)] || null; },
  liters: (v) => { const n = num(get(v, 'fluidLevelFuelTank')); return n === null || n < 0 || n > 150 ? null : n; },
  rangeKm: (v) => { const n = num(get(v, 'range')); return n === null || n < 0 || n >= NONE ? null : n; },
  /* the odometer, in whole kilometers. 0 and a full 24 bits: the car has not filled it in */
  mileage: (v) => { const n = num(get(v, 'mileageKilometre')); return n === null || n < 1 || n >= 16777215 ? null : n; },
  /* the trip computer's average, whatever unit it is in, as liters per 100 km. Cars name the unit, VERBRAUCH_IN_MPG_US, or give its number */
  average: (v) => {
    const raw = num(get(v, 'consumptionAverage1BC1')), unit = String(get(v, 'statusUnitOfMeasurementConsumptionBC')).toUpperCase();
    if (raw === null || raw <= 0 || raw >= NONE) return null;
    const x = raw * 0.1;
    return /^1$|100_?KM$/.test(unit) ? x : /^2$|MPG_?UK$/.test(unit) ? 282.481 / x : /^3$|MPG_?US$/.test(unit) ? 235.215 / x : /^4$|KM_?S?_?L$/.test(unit) ? 100 / x : null;
  },
  /* sport, calm, or null while the car gives no mode */
  mode: (v) => {
    const m = get(v, 'actualValueModeDrivingExperience'), n = num(m);
    if (typeof m === 'string' && n === null) return /SPORT/.test(m) ? 'sport' : /SIGNAL|INVALID|INIT|UNFILLED/.test(m) || !m ? null : 'calm';
    return n === null || n <= 0 ? null : [1, 2, 3, 15, 16, 23, 28].indexOf(n) >= 0 ? 'sport' : n < 31 ? 'calm' : null;
  },
  /* cruise control: { set, on } or null. The set speed comes with its two halves swapped */
  cruise: (v) => {
    const f = get(v, 'activeFunctionDriverAssistenceSystemLDM'), x = num(get(v, 'displayXCC')) || 0, how = num(get(v, 'displayRequestSpeed')), raw = num(get(v, 'valueRequestSpeed'));
    if (raw === null || raw <= 0 || raw >= 0xfff) return null;
    const set = ((raw & 0xff) << 4) | ((raw >> 8) & 0xf);
    const known = typeof f === 'string' ? /^(XCC|SLD|LIM|ACC|DCC)/.test(f) : x > 0;
    if (!known || set < 5 || set > 250) return null;
    return { set, on: /^XCC|^ACC|^DCC/.test(String(f)) ? (x & 8) !== 0 : how !== 6 };
  },
  /* a speed limit from the camera: { value, us } or null. Only with a unit the car names itself */
  camera: (v) => {
    const slots = get(v, 'trafficSign'), unit = String(get(get(v, 'trafficSignRecognition'), 'speedLimitUnit') || '');
    const us = /MPH|MILE|MI_H/i.test(unit) ? true : /KM/i.test(unit) ? false : null;
    if (!Array.isArray(slots) || us === null) return null;
    const signs = slots.filter((s) => get(s, 'type') === 'SPEED_LIMIT' && num(s.value) >= (us ? 10 : 20) && num(s.value) <= 150 && (!s.firstSupplementalType || /^(NO|NONE|SIGNAL|UNFILLED|0)/.test(String(s.firstSupplementalType))));
    signs.sort((a, b) => (num(b.timestampSec) || 0) - (num(a.timestampSec) || 0) || (num(get(a.location, 'x')) || 0) - (num(get(b.location, 'x')) || 0));
    return signs.length ? { value: num(signs[0].value), us } : null;
  },
  ends: (v) => { const slots = get(v, 'trafficSign'); return Array.isArray(slots) && slots.some((s) => /WITHDRAWAL/.test(String(get(s, 'type')))); },
  /* the other source gives a class in steps of 5 and no unit */
  signClass: (v) => { const n = num(get(v, 'presentClassLimitSpeed')); return n === null || n < 4 || n > 26 ? null : n * 5; },
  /* the limit after this one, as a class like that one, or null. A withdrawn limit comes first: it says what counts from there */
  nextClass: (v) => { let n = null; ['nextWithdrawalLimitSpeed', 'nextClassLimitSpeed'].some((k) => { const x = num(get(v, k)); n = x === null || x < 4 || x > 26 || x % 1 ? null : x * 5; return n !== null; }); return n; },
  /* the four tires in bar: front left, front right, rear left, rear right. The car counts in tenths, of a bar or, set to it, of a psi.
   * All four are in the same unit, so the highest one tells which: a flat tire's 90 is no 9 bar. Numbers that fit neither mean nothing */
  tires: (v, name) => {
    const all = ['FLH', 'FRH', 'RLH', 'RRH'].map((k) => { const n = num(get(v, name + k)); return n === null || n < 5 || n >= 65535 ? null : n; }), top = Math.max.apply(null, all);
    const unit = top >= 10 && top <= 60 ? 0.1 : top >= 150 && top <= 870 ? 0.1 * PSI : 0;
    return unit ? all.map((n) => (n === null ? null : n * unit)) : null;
  },
  /* what stands open: FL, FR, RL, RR, trunk, hood. The doors' names are known, the other two are found by what they are called */
  doors: (v) => {
    if (v === null || typeof v !== 'object') return null; const out = {};
    Object.keys(v).forEach((k) => {
      if (!open(v[k])) return; if (DOOR[k]) out[DOOR[k]] = 1; else if (/lock|verrieg|sicher|scheibe|window|wiper|rollo|blind/i.test(k)) return;
      else if (/heck|tailgate|trunk|kofferraum/i.test(k)) out.trunk = 1; else if (/haube|frontklappe|bonnet|hood/i.test(k)) out.hood = 1;
    });
    return ['FL', 'FR', 'RL', 'RR', 'trunk', 'hood'].filter((k) => out[k]);
  },
  /* the volume of the speakers in front, 0 to 100 */
  volume: (v) => { const sink = get(v, 'sinkID'), n = num(get(v, 'volume')); return (sink !== undefined && num(sink) !== 1) || n === null || n < 0 || n > 100 ? null : Math.round(n); },
  /* how far the trip computer has counted since its last reset, in whole km */
  way: (v) => { const n = num(get(v, 'wayPassed')); return n === null || n < 0 || n >= 65535 ? null : n; },
  /* arrival, from the phone's route: seconds and meters, each may be missing */
  goal: (v) => {
    const s = num(get(v, 'travelTime')); let m = null;
    ['distance', 'remainingDistance', 'distanceToDestination', 'formattedDistance'].some((k) => { const d = get(v, k); m = num(d); ['value', 'distance', 'rawDistance'].forEach((q) => { if (m === null) m = num(get(d, q)); }); return m !== null; });
    return { s: s === null || s <= 0 || s > 345600 ? null : s, m: m === null || m <= 0 || m > 2e7 ? null : m };
  }
};

/* ---------- all of it, kept up to date ---------- */
class Feed {
  constructor(o) {
    this.o = o; this.log = o.log; this.subs = []; this.stopped = false; this.said = {}; this.lines = {};
    this.car = { kmh: null, rpm: null, oil: null, water: null, outside: null, condition: null, stage: null, liters: null, rangeKm: null, mileage: null, average: null, way: null, tires: null, wanted: null, doors: [], sport: null, cruise: null, limit: null, next: null, goal: { s: null, m: null, at: 0 } };
    this.at = { kmh: 0, rpm: 0 }; this.limitTill = 0; this.next = { n: null, till: 0 }; this.class_ = { n: null, key: '', at: 0, done: false, sum: 0 }; this.classUs = null;      // classUs: whether the car's speed classes are mph, once the camera has shown it
    this.trip = { km: 0, ms: 0, idle: 0, from: null }; this.rough = 0;      // from: the trip computer when this drive began. rough: how far its rounding can be off
    this.volume = { n: null, at: -1e9 };                     // at: when somebody turned it
    this.messages = new Messages();
    this.steady = null; this.cruiseUs = null;                // cruise control's own unit, found out by comparing it with the speed
    this.modeSeen = null; this.modeAt = 0; this.ticked = 0;
    this.sought = { at: -1e9, busy: false };                 // the app's own questions for the speed
    this.gone = {};                                          // since when a value has not come any more that is still in car
    this.off = null; this.vague = false;                     // off: since when the car is switched off with somebody in it. vague: its last word about that was no word
    this.came = false; this.was = null; this.turned = -1e9;  // came: somebody has got in and has not seen the theme yet. was: the car's last word about its state, turned: when that changed
    this.fresh = false; this.bye = false; this.door = { open: false, at: -1e9, used: true };      // fresh: somebody has got in and has not been welcomed yet. bye: just switched off, and nobody has said goodbye. door: is one of the four open, since when that is so, and whether one was since the car was left. A car may take somebody for being in it as soon as it is unlocked
  }

  start() {
    const c = this.car, now = mono;
    const first = (name, f) => (v) => { if (!this.said[name]) { this.said[name] = true; this.note(name, v); } f(v); };
    const watch = (key, iface, inst, handlers, clear, opts) => {
      const h = {}; Object.keys(handlers).forEach((k) => { h[k] = first(key + '.' + k, handlers[k]); });
      const sub = { key, iface, res: null, was: false, clear }; this.subs.push(sub);
      Promise.resolve().then(() => this.o.signals.watch(iface, inst, h, this.log, opts)).then((res) => {
        if (this.stopped) { if (res.shutdown) res.shutdown(); return; }
        sub.res = res; if (res.error) this.log.info('car: no ' + key + ' (' + String(res.error).slice(0, 160) + ')');
      }).catch((e) => this.log.warn('car: ' + key + ' ' + e));
    };
    const none = () => {};

    this.heard = first('speed.statusCarSpeed2', (v) => {
      const n = read.kmh(v), t = now();
      if (n !== null && c.kmh !== null && this.at.kmh) this.trip.km += c.kmh * Math.min(1500, t - this.at.kmh) / 3600000;
      this.put('kmh', n); this.at.kmh = t; if (this.o.onSpeed) this.o.onSpeed(n);
    });
    watch('speed', V2, '1', { statusCarSpeed2: this.heard }, () => this.put('kmh', null));      // the first one: seek() counts on it
    watch('engine', CDS, '1', {
      statusEngineSpeed2: (v) => { c.rpm = read.rpm(v); this.at.rpm = now(); if (this.o.onRpm) this.o.onRpm(c.rpm); },
      statusEngineTemperature: (v) => { this.put('oil', read.oil(v)); this.put('water', read.water(v)); }
    }, () => { c.rpm = null; this.put('oil', null); this.put('water', null); if (this.o.onRpm) this.o.onRpm(null); });
    watch('condition', 'de.bmw.infrastructure.VehicleCondition', '1', { VehicleCondition: (v) => { this.few('state', get(v, 'statusConditionVehicle')); this.state(read.condition(v)); } }, () => this.state(null));
    watch('outside', 'de.bmw.infrastructure.EnvironmentalInformation', '1', { ExteriorTemperature: (v) => this.put('outside', read.outside(v)) }, () => this.put('outside', null));
    watch('fuel', KOMBI, '1', {
      statusRangeTankStatus: (v) => { this.put('liters', read.liters(v)); this.put('rangeKm', read.rangeKm(v)); this.put('mileage', read.mileage(v)); },
      statusBordcomputerAverage: (v) => { this.put('average', read.average(v)); const n = num(get(v, 'consumptionAverage1BC1')); this.rough = n > 0 ? 0.5 / n : 0; }
    }, () => ['liters', 'rangeKm', 'mileage', 'average'].forEach((k) => this.put(k, null)), { pollMs: 10000 });
    watch('trip computer', KOMBI, '1', { statusBordcomputerTravelData: (v) => {
      const n = read.way(v); if (n !== null && c.way !== null && n < c.way) this.trip.from = { way: 0, liters: 0, km: Math.max(0, this.trip.km - n) };      // somebody, or the car itself, has reset it
      this.put('way', n);
    } }, () => this.put('way', null));
    watch('tires', 'de.bmw.infotainment.vehicle.TPMS', '1', {
      statusTyrePressure: (v) => { this.few('tires', v); this.put('tires', read.tires(v, 'actualValuePressureTyre')); }, statusTargetTyrePressure: (v) => { this.few('tires should be', v); this.put('wanted', read.tires(v, 'targetPressureTyre')); }
    }, () => { this.put('tires', null); this.put('wanted', null); });
    watch('doors', 'de.bmw.body.DoorsWindowsRoofMirrors', '1', { CentralLockingSystemAndPanelStatus: (v) => { const d = read.doors(v); this.few('open', d); if (d) this.opened(d); } }, () => this.opened([]));
    watch('volume', 'org.genivi.am.commandinterface.CommandControl', '1', { volumeChanged: (v) => {      // the first word is only how loud it is, nobody has turned anything
      const n = read.volume(v), was = this.volume; if (n !== null && n !== was.n) this.volume = { n, at: was.n === null ? -1e9 : now() };
    } }, () => { this.volume = { n: null, at: -1e9 }; });
    watch('gear', 'de.bmw.infrastructure.VehicleInformation', '1', { statusGearboxDrive: (v) => { c.stage = read.stage(v); } }, () => { c.stage = null; });
    watch('mode', 'de.bmw.infotainment.drivingexcitement.FES', '1', { statusFESVehicleDynamicSwitchHMI: (v) => {
      const m = read.mode(v); this.few('mode', get(v, 'actualValueModeDrivingExperience'));
      if (m !== this.modeSeen) { this.modeSeen = m; this.modeAt = now(); }
    } }, () => { this.modeSeen = null; c.sport = null; });
    watch('cruise', 'de.bmw.infotainment.fasus.FASuS', '1', { displayDriverAssistenceSystemLongitudinalGuidance: (v) => {
      this.few('cruise', v); const was = c.cruise; c.cruise = read.cruise(v);
      if (!was || !c.cruise || was.set !== c.cruise.set || was.on !== c.cruise.on) this.steady = null;
    } }, () => { c.cruise = null; });
    watch('camera', 'de.bmw.environmentalmodel.SignRecognitionFrontCamera', '1', { TrafficSignRecognitionFrontCamera: (v) => {
      const s = read.camera(v); if (s) { this.few('camera', s); c.limit = s; this.limitTill = now() + 600000; } else if (read.ends(v)) c.limit = null;
    } }, () => { c.limit = null; });
    watch('sign', 'de.bmw.dass.TrafficSignRecognition', '1', { TrafficSignRecognition: (v) => {      // no unit here: it only goes to the log until a drive shows what it means
      this.few('sign class', get(v, 'presentClassLimitSpeed'));
      const n = this.class_.n = read.signClass(v); if (this.o.metric && this.o.metric() && n !== null) { c.limit = { value: n, us: false, guess: true }; this.limitTill = now() + 120000; }
    } }, () => { this.class_.n = null; });
    // apart from cruise control's, which comes from the same service: there are cars that refuse this one
    watch('next limit', 'de.bmw.infotainment.fasus.FASuS', '1', { statusNextSpeedLimitRecognition: (v) => { this.few('next limit', v); this.next = { n: read.nextClass(v), till: now() + 20000 }; } }, () => { this.next = { n: null, till: 0 }; });
    watch('messages', 'de.bmw.infotainment.checkcontrol.CheckControlMaster', '1', { basicList: (v) => this.messages.list(v) }, () => this.messages.clear());
    watch('new messages', 'de.bmw.infotainment.KombiInterface_2', '1', { ccList: (v) => this.messages.colors(v), newCCMessage: (v) => this.messages.announce(v) }, none);
    watch('reset', 'de.bmw.infotainment.resetlogic.ResetLogic', '1', { averageConsumption: none, currentConsumption: none }, none);
    watch('route', 'de.bmw.infotainment.navigation.guiding.Guidance', 'Main_Instance', { finalDestinationInfo: (v) => { const g = read.goal(v); c.goal = { s: g.s, m: g.m, at: now() }; } }, () => { c.goal = { s: null, m: null, at: 0 }; });
  }

  stop() { this.stopped = true; this.subs.forEach((s) => { try { if (s.res && s.res.shutdown) s.res.shutdown(); } catch (e) { /* gone */ } }); this.subs = []; }

  /* A value has come, or null for one that stops. While the car stands still it is kept for a moment, and as long as somebody
   * sits in the switched off car: tick() lets it go. */
  put(k, v) {
    const c = this.car;
    if (v !== null || c[k] === null) { c[k] = v; delete this.gone[k]; } else if (!this.gone[k]) this.gone[k] = mono();
  }

  /* the car's own state. Once it is off, "no value" does not mean that it is on again */
  state(n) {
    const c = this.car, now = mono(); this.vague = n === null; if (n === null && this.isOff()) return;
    if (n !== c.condition) this.turned = now; c.condition = n;
    if (INSIDE.indexOf(n) >= 0) { if (!this.off) { this.off = { at: now, wall: Date.now() }; this.bye = ON.indexOf(this.was) >= 0; } }
    else if (this.off) { this.off = null; this.bye = false; Object.keys(this.gone).forEach((k) => { this.gone[k] = now; }); }      // its units wake up now: what they said last holds for a moment more
    if (n === null) return;
    this.came = n === 5 && (this.came || this.was === null || LEFT.indexOf(this.was) >= 0);
    if (LEFT.indexOf(n) >= 0) { this.fresh = false; if (LEFT.indexOf(this.was) < 0) this.door.used = !this.said['doors.CentralLockingSystemAndPanelStatus']; } else if (this.came || LEFT.indexOf(this.was) >= 0) this.fresh = true; this.was = n;
    if (this.came && c.kmh === null) { c.kmh = 0; this.gone.kmh = now; }       // the speed may still sleep. Switched off, the car stands
  }
  opened(d) { const open = d.some((k) => k.length === 2); if (open !== this.door.open) this.door = { open, at: mono(), used: open || this.door.used }; this.car.doors = d; }
  /* The cluster takes its screen back for an open door, about eight seconds for each. One that is said to be open for longer than anybody gets in or out does not count */
  ajar() { return this.door.open && mono() - this.door.at < 60000; }
  /* nobody needs to see the gauges at once: it does not roll, and no gear is in */
  standing() { const g = this.car.stage; return this.still() && (this.isOff() || g === null || g === 'P'); }
  isOn() { const n = this.car.condition; return n !== null ? ON.indexOf(n) >= 0 : this.running() || null; }      // null: nobody has said
  isOff() { const n = this.car.condition; return n !== null && ON.indexOf(n) < 0; }
  still() { const v = this.car.kmh; return v !== null && v < 3; }
  /* the driver has got out. The speed may be asleep by then, but it must not roll */
  left() { const v = this.car.kmh; return LEFT.indexOf(this.car.condition) >= 0 && (v === null || v < 3); }
  /* switched off, standing, and somebody still in it. By two clocks: one of them does not count the hours the head unit sleeps */
  resting() { const o = this.off; return o !== null && this.still() && mono() - o.at < STAY && Math.abs(Date.now() - o.wall) < STAY; }

  /* A speed class is a number without a unit, the camera names its own: when both have settled on the same sign, the class is
   * known too. The two do not come at once, and 55 is also what 35 mph are in km/h: so it takes two signs that agree, and one
   * that does not puts it in doubt again */
  classes(now) {
    const L = this.car.limit, k = this.class_, key = L && !L.guess && k.n !== null ? L.value + (L.us ? ' mph ' : ' km/h ') + k.n : ''; if (key !== k.key) { k.key = key; k.at = now; k.done = false; }
    if (!key || k.done || now - k.at < 3000) return; k.done = true;
    const kmh = L.us ? L.value * 1.609344 : L.value, mph = L.us ? L.value : L.value / 1.609344, way = Math.abs(k.n - mph) < 1 ? 1 : Math.abs(k.n - kmh) < 3 ? -1 : 0; if (!way) return;
    k.sum = k.sum * way < 0 ? way : Math.max(-2, Math.min(2, k.sum + way)); const us = k.sum === 2 ? true : k.sum === -2 ? false : null;
    if (us !== this.classUs) { this.classUs = us; this.log.info('car: speed classes are ' + (us === null ? 'in doubt again' : us ? 'mph' : 'km/h')); }
  }
  /* the next limit in the unit of the sign that counts now, or null while nobody knows what the class means */
  ahead(n) {
    const L = this.car.limit, us = this.classUs !== null ? this.classUs : this.o.metric && this.o.metric() ? false : null; if (n === null || !L || us === null) return null;
    return { value: us === L.us ? n : Math.round(n * (L.us ? 1 / 1.609344 : 1.609344) / 5) * 5, us: L.us };
  }

  /* The car says its speed only when that changes, and the kit reads it once, when the service comes. If that reading fails, a
   * parked car would stay without a speed, and BMW's gauges there, until it rolls. So the app asks again, once a second, but
   * only while it has none: a speed that has stopped coming on the road must not look alive because of an old answer */
  seek(now) {
    const c = this.car, q = this.sought, s = this.subs[0], p = s && s.res && s.res.available && s.res.proxy, none = () => c.kmh === null || this.gone.kmh !== undefined;
    if (!p || !p.getValue || q.busy || now - q.at < 1000 || this.isOff() || !none()) return;
    q.busy = true; q.at = now;
    Promise.resolve().then(() => p.getValue('statusCarSpeed2', 3000)).then((v) => { q.busy = false; if (!this.stopped && none()) this.heard(v); }).catch(() => { q.busy = false; });
  }

  /* What this drive alone has used, in liters per 100 km: { l, sure }, or null. The trip computer gives an average and a distance
   * since its last reset. Reset for this drive, its average is the answer. Otherwise two readings make the difference, and
   * both are rounded: long after a reset that is more than a short drive burns, and then nobody can say. sure: good enough
   * for a decimal */
  used() {
    const t = this.trip, c = this.car, f = t.from; if (!f || c.average === null || c.way === null || t.km < 1) return null;
    const km = t.km - f.km, all = c.average * c.way / 100, l = all - f.liters, off = this.rough * (all + f.liters) + c.average * 0.006;
    if (f.km > Math.max(0.5, t.km * 0.05) || Math.abs(c.way - f.way - km) > Math.max(1.5, km * 0.05)) return null;
    if (f.way === 0) return { l: c.average, sure: true };
    return l <= 0 || off > l * 0.06 ? null : { l: l / km * 100, sure: off < l * 0.02 };
  }

  /* for the app's page: what has come from the car since the app runs, and what has not */
  report() {
    const names = [['车速', 'speed.statusCarSpeed2'], ['转速', 'engine.statusEngineSpeed2'], ['油温和水温', 'engine.statusEngineTemperature'], ['车外温度', 'outside.ExteriorTemperature'], ['续航里程', 'fuel.statusRangeTankStatus'], ['油耗', 'fuel.statusBordcomputerAverage'],
      ['电源状态', 'condition.VehicleCondition'], ['驾驶模式', 'mode.statusFESVehicleDynamicSwitchHMI'], ['定速控制', 'cruise.displayDriverAssistenceSystemLongitudinalGuidance'], ['限速', 'camera.TrafficSignRecognitionFrontCamera'], ['原车消息', 'messages.basicList'], ['到达时间', 'route.finalDestinationInfo'],
      ['轮胎', 'tires.statusTyrePressure'], ['车门', 'doors.CentralLockingSystemAndPanelStatus'], ['音量', 'volume.volumeChanged'], ['前方限速', 'next limit.statusNextSpeedLimitRecognition'], ['行程电脑', 'trip computer.statusBordcomputerTravelData']];
    const got = names.filter((n) => this.said[n[1]]).map((n) => n[0]);
    return { got, not: names.map((n) => n[0]).filter((n) => got.indexOf(n) < 0) };
  }

  /* what the log keeps of a value: its first 400 letters. Of the route only its numbers: where it goes is nobody's business */
  note(name, v) {
    const hide = name.indexOf('route.') === 0 ? (k, x) => (typeof x === 'string' ? '(text)' : /lat|lon/i.test(k) ? '(place)' : x) : undefined;
    let s; try { s = JSON.stringify(v, hide); } catch (e) { s = '(unreadable)'; } this.log.info('car: first ' + name + ' ' + String(s).slice(0, 400));
  }
  /* and the first changes of the ones nobody has seen in a car like this */
  few(name, v) {
    const L = this.lines[name] = this.lines[name] || { n: 0, last: '' }; let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); }
    if (L.n < 40 && s !== L.last) { L.n++; L.last = s; this.log.info('car: ' + name + ' ' + String(s).slice(0, 300)); }
  }

  /* about ten times a second */
  tick() {
    const now = mono(), dt = this.ticked ? Math.min(1000, now - this.ticked) : 0, c = this.car; this.ticked = now;
    this.subs.forEach((s) => {
      if (!s.res) return;
      const on = !!s.res.available;
      if (on !== s.was) { s.was = on; if (!on) { this.log.info('car: ' + s.key + ' stopped'); s.clear(); } }
    });
    const keep = this.still(), rest = this.resting();
    Object.keys(this.gone).forEach((k) => { if (!keep || (!rest && now - this.gone[k] > 2500)) { c[k] = null; delete this.gone[k]; } });      // the word that the car is off may come a little after
    if (this.vague && this.isOff() && this.speed() >= 3) { c.condition = null; this.off = null; }     // it drives, so it cannot be off
    if (this.modeSeen !== null && now - this.modeAt > 1200) c.sport = this.modeSeen === 'sport';      // the switch runs through other modes on its way
    if (this.fresh && !keep && c.kmh !== null) this.fresh = false;                                // it drives: too late for a welcome
    this.seek(now); this.classes(now); c.next = this.ahead(this.next.n);
    if (this.next.n !== null && (now > this.next.till || !c.limit || (c.next && c.next.value === c.limit.value))) { this.next.n = null; c.next = null; }      // it is told once: it has come by then, or it was on another road
    if (c.limit && now > this.limitTill) c.limit = null;                                         // an old sign may belong to another road
    // the trip: since the car was started, and again after it stood switched off for a quarter of an hour
    const awake = c.condition === null ? this.speed() > 0 || this.running() : c.condition === 10 || c.condition === 8;
    if (awake) { if (this.trip.idle > 900000) this.trip = { km: 0, ms: 0, idle: 0, from: null }; this.trip.idle = 0; this.trip.ms += dt; } else this.trip.idle += dt;
    if (!this.trip.from && awake && c.average !== null && c.way !== null) this.trip.from = { way: c.way, liters: c.average * c.way / 100, km: this.trip.km };
    this.learn(now);
  }

  /* Cruise control does not say whether its number is mph or km/h. While it holds the car at a steady speed the two can be told apart. */
  learn(now) {
    const c = this.car; if (this.cruiseUs !== null || !c.cruise || !c.cruise.on || c.kmh === null || c.kmh < 30) { this.steady = null; return; }
    const s = this.steady;
    if (!s || Math.max(s.hi, c.kmh) - Math.min(s.lo, c.kmh) > 2) { this.steady = { t: now, lo: c.kmh, hi: c.kmh }; return; }
    s.lo = Math.min(s.lo, c.kmh); s.hi = Math.max(s.hi, c.kmh);
    if (now - s.t < 5000) return;
    const r = c.kmh / c.cruise.set, km = r > 0.9 && r < 1.06, mi = r > 1.45 && r < 1.7;
    if (km || mi) { this.cruiseUs = mi; this.o.cruise.learned(mi); this.log.info('car: cruise control counts in ' + (mi ? 'mph' : 'km/h') + ' (' + c.cruise.set + ' at ' + c.kmh.toFixed(1) + ' km/h)'); }
    this.steady = null;
  }

  /* its unit, true for mph: found out on this drive, on an earlier one, or else taken to be the driver's own */
  cruiseIn(us) { const was = this.o.cruise.known(); return this.cruiseUs !== null ? this.cruiseUs : was !== null ? was : us; }

  /* Signals only come when a value changes. A moving car changes its speed all the time, so silence means trouble; a standing one is quiet. */
  speed() { const c = this.car; return c.kmh === null || (c.kmh >= 3 && mono() - this.at.kmh > 2500) ? null : c.kmh; }
  rpm() { const c = this.car; return c.rpm === null || (c.rpm >= 300 && mono() - this.at.rpm > 2500) ? null : c.rpm; }
  running() { const r = this.rpm(); return r !== null && r >= 400; }
}

module.exports = { Feed, read };

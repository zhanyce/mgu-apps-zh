// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Datalog pages, drawn with the Paget96 Garage UI (lib/ui.js, layout B): Now, Runs, Correction, Boost, Tyres,
 * Temps, Log and Compare, then How to use and Settings. draw(cv, model, t) draws one frame of whatever the model's
 * ui shows; every control writes to model.ui or the settings.
 *
 * Data colours are fixed (C.orange, C.blue, C.green, C.amber, C.red, C.text), never C.accent (owner, D14). Every
 * card has its (i) (INFO), every chart its axes, every number glides (lib/ui.js).
 */
function lib() {
    try { return require('./garage_ui'); }
    catch (e) { return require('../../lib/ui'); }
}
const UI = lib();
const C = UI.C;
// the shared control face of the OS X pass (lib/ui.js: buttons, pickers, inset fields)
const ctlFace = UI.ctlFace;
const M = require('./maths');
const { column } = require('./runs');
const { sheet, power: hpOf } = require('./dyno');
const XVM = require('./xdview');   // the xDrive page's split estimate (T745)
const { INFO, TOPICS } = require('./info');
const { APP_ROWS } = require('./model');
const XD = require('./xdrive');
const DS = require('./stability');
const ART = require('./art');
const FM = require('./fuelmix');
const DR = require('./driftpage');
const SLW = require('./startlights').armWhy;
const DH = require('./drifthud');
const LP = require('./lapspage');
const WR = require('./warnings');
const BR = require('./brakes');
const RL = require('./rolling');
const DME = require('./dme');
const CAP = require('./capture');
function need(local, repo) {
    try { return require(local); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require(repo); }
}
const E = need('./garage_engine', '../../lib/engine');
const UNITS = need('./garage_units', '../../lib/units');
const Clip = need('./garage_clip', '../../lib/clip');
const SB = need('./garage_shiftband', '../../lib/shiftband');
const GA = need('./kit/gauges', '../../kit/runtime/gauges');
/**
 * Engine speed digits as the kit gauges write them with hold: true (T695, I226): the value of `key` taken at most every
 * 200 ms and held in between, so the number does not flicker at 60 fps; a bar or needle beside it reads the live value.
 */
function heldRpm(key, v) {
    // a missing value goes through too: the kit forgets the held one, so the next value shows at once
    return typeof GA.hold === 'function' ? GA.hold('dlrpm|' + key, isNum(v) ? v : null, 200) : v;
}

const NAME = 'DATALOG';
// Compare lives inside Log (owner, 2026-11-26 23:56): pick A and B in the list, compare right there
// Warm-up second, under Now (owner, Q7 and Q8, 2026-12-02)
const TABS = ['Now', 'Warm-up', 'Cockpit', 'Runs', 'Laps', 'Lap times', 'Drift', 'Steering', 'Dyno', 'Shifts', 'Bottleneck', 'Correction', 'Tyres', 'xDrive', 'Incline', 'Boost', 'Temps', 'Fuel mix', 'Engine', 'Log', 'Clips']
    // Incline (T447) and Steering (T278) only once the menu has an icon of its own for each (ICON_OF in lib/ui.js, lane A's)
    .filter((n) => (n !== 'Incline' && n !== 'Steering') || UI.iconFor(n) !== 'list');
/** Warm-up needs a combustion engine that reports its engine oil, its gearbox oil or its coolant. */
function hasWarmup(m) {
    const p = m.car ? m.car() : null;
    return !(p && p.engine === false) && ['oil', 'gearbox', 'coolant'].some((k) => m.has(k));
}
/** A petrol engine, as the engine unit answered it (OBD fuel type, lib/engine.js): E85 is petrol's, never a diesel's. */
function hasPetrol(m) {
    const p = m.car ? m.car() : null;
    return !!(p && p.engine !== false && p.petrol);
}
/**
 * The tabs this car gets (owner rule, 2026-11-26 18:21: show only what the car supports): Dyno needs torque,
 * Correction an air value, Tyres the tyre sensors, Boost the manifold and outside pressure, Temps a temperature,
 * Bottleneck the engine unit's torque or boost (what it judges under load), Warm-up an engine temperature.
 * Now, Runs and Log need only the speed. The demo shows all of them.
 */
function tabsFor(m) {
    const need = {
        'Warm-up': () => hasWarmup(m),
        Dyno: () => m.has('torque'), Correction: () => m.has('intake') || m.has('outside') || m.has('charge') || m.has('kPa'),
        Tyres: () => m.has('tyres'), Boost: () => m.has('boost'),
        Temps: () => ['oil', 'coolant', 'gearbox', 'intake', 'charge', 'egt'].some((k) => m.has(k)),
        Bottleneck: () => m.has('torque') || m.has('boost'),
        Cockpit: () => ['tyres', 'kPa', 'pedal', 'boost'].some((k) => m.has(k)),
        // the lap timer (T96): the car's position
        Laps: () => m.has('position'), 'Lap times': () => m.has('position'),
        // Drift (T75): the yaw rate, the sideways g and the steering wheel
        Drift: () => m.has('slip'),
        // Steering (T278): the steering wheel at least; the turn and the g come once the car sends them
        Steering: () => m.has('steer'),
        // Shifts, the shift times (T200): the gear and the revs
        Shifts: () => m.has('gear') && m.has('rpm'),
        // Fuel mix (I49): a petrol engine; never a diesel, an electric car or one whose fuel is not known yet
        'Fuel mix': () => hasPetrol(m),
        // Engine (T321): once the engine unit gave a value, or in the demo
        Engine: () => m.isDemo() || !!(m.engineView && (m.engineView().rows || []).some((r) => r.raw)),
        // xDrive (owner 2026-12-10): only a car whose transfer case answered (xdview.js); never a rear wheel drive car
        xDrive: () => m.isDemo() || !!(m.xdv && m.xdv.view().has === true),
        // Incline (T447): only a car whose airbag unit is the one the read is known on (incline.js)
        Incline: () => m.isDemo() || !!(m.incline && m.incline.view().has === true),
        // Clips (T58): while Clip recording is on, or when clips are saved
        Clips: () => m.isDemo() || m.setting('clipRec') === 'on' || (m.clips && m.clips().length > 0),
    };
    return TABS.filter((n) => !need[n] || need[n]());
}
const T = UI.CONTENT_TOP, L = UI.MARGIN, R = UI.W - UI.MARGIN, CW = R - L;
const isNum = (x) => typeof x === 'number' && isFinite(x);

/* ---------- units ---------- */

/** The fuel's air to fuel ratio at lambda 1: diesel 14.5; petrol 14.7, with the engine's own ethanol share toward E100's 9.0. */
function stoichOf(m) {
    const car = m.car ? m.car() : null;
    if (car && car.diesel) return 14.5;
    const e = m.has && m.has('ethanol') && m.v && isNum(m.v.ethanol) ? Math.max(0, Math.min(100, m.v.ethanol)) / 100 : 0;
    return 14.7 * (1 - e) + 9.0 * e;
}

/**
 * Converters for the Units set of every Garage app (lib/units.js): Units, Power, Pressure, Torque and Mixture (T221,
 * T245). Values stay metric inside (power worked out in hp from Nm, bar, Nm, lambda) and saved runs keep them; only
 * the screen converts.
 */
function units(m) {
    const u = UNITS.of(m.setting('units'), m.setting(UNITS.POWER_KEY), { press: m.setting(UNITS.PRESS_KEY), torque: m.setting(UNITS.TORQUE_KEY), mix: m.setting(UNITS.MIX_KEY) }), imp = u.imperial;
    return {
        imp: imp, mph: !!u.miles,
        // power: the dyno works in mechanical hp (dyno.js); shown in the driver's Power choice, the other unit beside it
        hp: u.hp, powerU: u.powerU, powerOfHp: (h) => u.power(isNum(h) ? h * UNITS.KW_PER_HP : null), powerOfKw: u.power,
        otherPower: (h) => (isNum(h) ? (u.hp ? Math.round(h * UNITS.KW_PER_HP) + ' kW' : Math.round(h) + ' hp') : ''),
        torque: u.torque, torqueU: u.torqueU,
        otherTorque: (nm) => (isNum(nm) ? (u.torqueU === 'lb-ft' ? Math.round(nm) + ' Nm' : Math.round(nm * 0.737562) + ' lb-ft') : ''),
        // lambda, or AFR with this fuel's own ratio at lambda 1 (stoichOf)
        afr: u.afr, mixU: u.mixU, mixD: u.mixD, mix: (l) => u.mix(l, stoichOf(m)),
        speed: u.speed, speedU: u.speedU,
        press: u.press, pressU: u.pressU, pressD: u.pressD,
        temp: u.temp, tempU: u.tempU,
        dtemp: u.dtemp,
        baro: (kPa) => (isNum(kPa) ? (imp ? kPa * 0.2953 : kPa * 10) : null), baroU: imp ? 'inHg' : 'hPa', baroD: imp ? 2 : 0,
        // the least a small chart's range spans, per unit (owner, 2026-11-26 20:16): a wobble of a degree or a hPa stays small
        tempSpan: imp ? 10 : 6, baroSpan: imp ? 0.3 : 10, pressSpan: u.psi ? 7 : 0.5,
        dist: (len) => (u.miles ? { 201: '1/8 mile', 402: '1/4 mile', 804: '1/2 mile', 1000: '0.62 mile' }[len] : M.LENGTH_NAME[len]),
        height: (met) => Math.round(u.miles ? met * 3.28084 : met) + (u.miles ? ' ft' : ' m'),
    };
}

/* ---------- small helpers ---------- */

const secs = (s) => (isNum(s) ? s.toFixed(2) : '--');
const fix = (v, d) => (isNum(v) ? v.toFixed(d) : '--');
const signed = (v, d) => (isNum(v) ? (Math.abs(v) < 0.5 * Math.pow(10, -d) ? (0).toFixed(d) : (v >= 0 ? '+' : '-') + Math.abs(v).toFixed(d)) : '--');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => (n < 10 ? '0' : '') + n;
function dayName(ms, now) {
    const d = UI.T.carTime(ms), n = UI.T.carTime(now || Date.now());   // the car's day (the head unit keeps UTC)
    if (d.toDateString() === n.toDateString()) return 'Today';
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
}
const clock = (ms) => { const d = UI.T.carTime(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); };
/** At most n values of a list, evenly picked (a chart's per-frame cost stays low). */
function thin(a, n) {
    if (!a || a.length <= n) return a || [];
    const out = [];
    for (let i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]);
    return out;
}
/** x labels 0 s .. end for a run of `secsLong` seconds. */
function runLabels(secsLong) {
    const st = secsLong > 16 ? 4 : 2, out = [];
    const end = Math.max(st, Math.ceil(secsLong / st) * st);
    for (let s = 0; s <= end + 1e-6; s += st) out.push(s + ' s');
    return { labels: out, end: end };
}
/**
 * A run's trace column at even steps from 0 to `end` seconds (at most 66 points), read between the trace's rows by
 * their own times; null past the run's end.
 */
function traceOver(run, name, end) {
    const col = column(run, name), ts = column(run, 't'), n = 66, out = [];
    for (let i = 0; i < n; i++) {
        const s = end * i / (n - 1);
        let v = null;
        if (ts.length && s <= ts[ts.length - 1] + 1e-6) {
            let k = 0;
            while (k < ts.length - 2 && ts[k + 1] < s) k++;
            const a = col[k], b = col[k + 1], ta = ts[k], tb = ts[k + 1];
            if (isNum(a) && isNum(b) && tb > ta) v = a + (b - a) * Math.max(0, Math.min(1, (s - ta) / (tb - ta)));
            else v = isNum(a) ? a : isNum(b) ? b : null;
        }
        out.push(v);
    }
    return out;
}
/** Text in a cell, right aligned. */
const rtext = (cv, s, x, y, size, c, font) => cv.text(s, x, y, size, c, { align: 'right', font: font || 'label', literal: true });
const ltext = (cv, s, x, y, size, c, font, w) => UI.fitText(cv, s, x, y, size, c, { font: font || 'label', literal: true }, w);

/* ---------- the frame around every page ---------- */

function head(cv, m) {
    UI.background(cv);
    const tabs = tabsFor(m);
    if (tabs.indexOf(m.ui.page) < 0) m.ui.page = 'Now';
    UI.tabs(cv, tabs, tabs.indexOf(m.ui.page), { onSelect: (i) => { m.ui.page = tabs[i]; } });
    UI.title(cv, NAME);
    UI.header(cv, {
        // xDrive switched off (xdrive.js): the status pill says so while it is; in the header menu layout the kit's
        // header carries the same mark (main.js badges)
        // the driver's own warning (T590): WARNING in the pill while one is on and not muted
        status: m.ui.xdOff ? 'xDrive OFF' : warnOn(m) ? 'WARNING' : m.isLive() ? 'LIVE' : 'WAIT', statusColor: m.ui.xdOff || warnOn(m) ? 'bad' : m.isLive() ? 'ok' : 'dim',
        // the DEMO pill in LIVE's place while the demo is on; tapped, the demo goes off at once (D26)
        demo: m.isDemo() && !m.ui.xdOff, onDemo: () => { if (m.settings && m.settings.set) m.settings.set('demo', 'off', 'user'); },
        onHelp: () => { m.ui.view = 'help'; }, onSettings: () => { m.ui.view = 'settings'; },
    });
}

/** A warning of the driver's own on now and not muted (T590). */
function warnOn(m) { return !!(m.warnings && m.warnings().some((w) => !w.muted)); }
/** The Now page card of one of the driver's own warnings (T590): the value, the limit, a tap mutes it. */
function warnCard(m, w, U) {
    const val = w.temp ? U.temp(w.v) : w.press ? U.press(w.v) : w.v, lim = w.temp ? U.temp(w.limit) : w.press ? U.press(w.limit) : w.limit;
    const unit = w.temp ? U.tempU : w.press ? U.pressU : '', d = w.temp ? 0 : w.press ? U.pressD : 1;
    return { label: w.label, value: val, decimals: d, unit: unit, color: w.muted ? 'dim' : 'amber', info: INFO.myWarnings,
        sub: (w.below ? 'under your ' : 'over your ') + fix(lim, d) + ' ' + unit + (w.muted ? ', muted' : ', tap to mute'),
        go: w.muted ? null : () => m.muteWarning(w.key) };
}

/* ---------- Now ---------- */

function runWords(m, now) {
    const log = m.log(), st = log.state;
    if (st === 'run') return { text: 'RUNNING', color: 'accent' };
    if (st === 'ready') return { text: 'READY: go when you want', color: 'ok' };
    return { text: m.v.speed > 0.5 ? 'stop the car to arm' : 'arming...', color: 'dim' };
}
function trend(a, k) {
    const v = (a || []).filter(isNum);
    if (v.length < 10) return 'steady';
    const d = v[v.length - 1] - v[0];
    return Math.abs(d) < k ? 'steady' : d > 0 ? 'rising' : 'falling';
}
/**
 * [value key, card] to the card, marked old (dim, OLD) while the engine unit has not sent that value for a few
 * seconds (main.js m.oldKeys, lib/live.js T51). Never with the demo.
 */
function oldMark(m) {
    const old = !m.isDemo() && m.oldKeys ? m.oldKeys : {};
    return (c) => (c[0] && old[c[0]] ? Object.assign({ old: true }, c[1]) : c[1]);
}
function pageNow(cv, m, t) {
    const v = m.v, U = units(m), h = m.h1, log = m.log(), now = m.lastT || Date.now();
    const target = m.boostTarget(), boost = m.has('boost'), ring = boost || m.has('speed');
    // the ring with room for its scale labels on both sides, so it touches neither the menu nor the cards
    const RP = 48, rr = Math.min(150, Math.round(UI.hh() * 0.3)), RING = { r: rr, cx: L + RP + rr - 22, right: L + 2 * (RP + rr) };   // the ring the same distance from the menu's line as from the cards (owner 2026-12-01 23:20)
    if (!boost && ring) {
        // no boost to show (an electric car, a car without the engine unit's values): the speed ring in its place
        UI.ring(cv, RING.cx, T + Math.round(UI.hh() / 2), RING.r, { value: U.speed(v.speed), min: 0, max: U.speed(250), decimals: 0, unit: U.speedU, label: 'Speed', color: 'accent',
            scale: { step: U.imp ? 50 : 50, decimals: 0 }, info: INFO.run });
    }
    if (boost) {
        UI.ring(cv, RING.cx, T + Math.round(UI.hh() / 2), RING.r, {
            value: U.press(v.boost), min: U.press(-1) < 0 ? U.press(-1) : -1, max: U.press(m.boostTop()), decimals: U.pressD,
            // the app's colour while boost is where the car means it to be (its own full boost is normal, not red);
            // amber only past the target by more than 0.1 bar, an overboost (owner 2026-12-02 00:17)
            unit: U.pressU + ', target ' + fix(U.press(target), U.pressD), label: 'Boost', color: isNum(v.boost) && isNum(target) && v.boost > target + 0.1 ? 'amber' : 'accent',
            scale: U.imp ? { step: 10, decimals: 0 } : { step: 0.5, decimals: 1 }, target: U.press(target), info: INFO.boost,
        });
    }
    // the boost ring opens the Boost page
    if (boost && cv.target && tabsFor(m).indexOf('Boost') >= 0) cv.target(RING.cx - rr, T + Math.round(UI.hh() / 2) - rr, 2 * rr, 2 * rr, () => { m.ui.page = 'Boost'; }, 'go|boost', rr);
    const outsideGap = isNum(v.intake) && isNum(v.outside) ? v.intake - v.outside : null;
    const chargeGap = isNum(v.charge) && isNum(v.intake) ? v.charge - v.intake : null;
    const rw = runWords(m, now), last = log.last, running = log.state === 'run';
    // after hard driving, while the car stands: the turbo cool-down count leads the cards (T92), a hint only
    const cool = m.coolDown ? m.coolDown() : null;
    const lastSpeeds = last ? thin(column(last, 'v'), 40).map(U.speed) : null;
    // [the value the card needs, the card]: only the ones this car reports, in this order, as many as fit
    const cards = [
        ['kPa', { label: 'Ambient pressure', value: U.baro(v.kPa), decimals: U.baroD, unit: U.baroU, sub: trend(h.kPa, 0.05), color: 'dim',
            history: h.kPa.map(U.baro), minSpan: U.baroSpan, info: INFO.ambient, seq: m.seq1 }],
        ['intake', { label: 'Intake air', value: U.temp(v.intake), decimals: 0, unit: U.tempU, color: 'ok',
            sub: isNum(outsideGap) ? 'after filter, ' + signed(U.dtemp(outsideGap), 0) + ' vs outside' : 'after the filter',
            history: h.intake.map(U.temp), minSpan: U.tempSpan, info: INFO.intake, seq: m.seq1 }],
        [null, { label: 'Run', value: running ? log.elapsed(now) : last ? last.result[M.finalKey(last.length)] : null, decimals: 2, unit: 's',
            sub: running ? 'RUNNING  ' + Math.round(U.speed(v.speed) || 0) + ' ' + U.speedU : rw.text, color: rw.color,
            history: running ? null : lastSpeeds, spanLabel: 'last run', nowLabel: U.speedU, minSpan: 20, smooth: !running, info: INFO.run }],
        ['charge', { label: 'Charge air', value: U.temp(v.charge), decimals: 0, unit: U.tempU, color: M.zone('charge', v.charge),
            sub: isNum(chargeGap) ? signed(U.dtemp(chargeGap), 0) + ' over intake' : 'before the throttle',
            history: h.charge.map(U.temp), minSpan: U.tempSpan, info: INFO.charge, seq: m.seq1 }],
        ['oil', { label: 'Engine oil', value: U.temp(v.oil), decimals: 0, unit: U.tempU, color: M.zone('oil', v.oil), sub: M.zoneWords('oil', v.oil),
            history: h.oil.map(U.temp), minSpan: U.tempSpan, info: INFO.oil, seq: m.seq1 }],
        ['gearbox', { label: 'Gearbox', value: U.temp(v.gearbox), decimals: 0, unit: U.tempU, color: M.zone('gearbox', v.gearbox), sub: M.zoneWords('gearbox', v.gearbox),
            history: h.gearbox.map(U.temp), minSpan: U.tempSpan, info: INFO.gearbox, seq: m.seq1 }],
        ['coolant', { label: 'Coolant', value: U.temp(v.coolant), decimals: 0, unit: U.tempU, color: M.zone('coolant', v.coolant), sub: M.zoneWords('coolant', v.coolant),
            history: h.coolant.map(U.temp), minSpan: U.tempSpan, info: INFO.coolant, seq: m.seq1 }],
        ['outside', { label: 'Outside air', value: U.temp(v.outside), decimals: 0, unit: U.tempU, sub: 'mirror sensor', color: 'info',
            history: h.outside.map(U.temp), minSpan: U.tempSpan, info: INFO.outside, seq: m.seq1 }],
        ['tyres', (function () {
            const tp = (v.tyres || {}).p || {}, ks = M.WHEELS.filter((k) => isNum(tp[k]));
            const lo = ks.length ? ks.reduce((a, k) => (tp[k] < tp[a] ? k : a), ks[0]) : null;
            return { label: 'Tyres', value: lo ? U.press(tp[lo]) : null, decimals: U.pressD, unit: U.pressU, color: 'ok',
                sub: lo ? 'lowest: ' + lo + ', of the four' : 'from the tyre sensors', info: INFO.tyresNow };
        })()],
    ].filter((c) => !c[0] || m.has(c[0])).map(oldMark(m));
    // the driver's own warnings on now lead the cards, at most two (T590)
    (m.warnings ? m.warnings() : []).slice(0, 2).reverse().forEach((w) => cards.unshift(warnCard(m, w, U)));
    if (cool) {
        cards.unshift(cool.done ? { label: 'Turbo cool-down', value: 'OK', unit: '', sub: 'fine to switch off', color: 'ok', info: INFO.coolDown }
            : { label: 'Turbo cool-down', value: cool.left, decimals: 0, unit: 's', sub: 'keep idling, then switch off', color: 'amber', info: INFO.coolDown });
    }
    // with the boost ring: 3 x 2 cards beside it; without: 4 x 2 over the whole width
    // (three cards or fewer: one row, each the full height, so the page is not half empty)
    // (four cards beside the ring: two by two, so none is left alone on a row)
    const cols = ring ? (cards.length === 4 ? 2 : 3) : 4, x0 = ring ? RING.right : L, gap = 18, w = Math.floor((R - x0 - (cols - 1) * gap) / cols), one = cards.length <= cols, gh = one ? UI.hh() : Math.floor((UI.hh() - 14) / 2);
    // a tap on a card opens its own page (owner, 2026-12-01 19:01): temperatures on Temps, the run on Runs, tyres on Tyres
    const go = (page) => () => { if (tabsFor(m).indexOf(page) >= 0) m.ui.page = page; };
    const GO = { 'Intake air': 'Temps', 'Charge air': 'Temps', 'Engine oil': 'Temps', Gearbox: 'Temps', Coolant: 'Temps', 'Outside air': 'Temps', Run: 'Runs', Tyres: 'Tyres' };
    cards.slice(0, cols * 2).forEach((g, i) => UI.stat(cv, x0 + (i % cols) * (w + gap), T + Math.floor(i / cols) * (gh + 14), w, gh, GO[g.label] && !('go' in g) ? Object.assign({ go: go(GO[g.label]) }, g) : g));
}

/* ---------- Cockpit ---------- */

function car3d() { try { return require('./garage_car3d'); } catch (e) { return require('../../lib/car3d'); } }
/** Height above the sea from the outside air pressure (kPa), standard air: within some 100 m with the weather. */
function altitudeOf(kPa) { return isNum(kPa) && kPa > 30 ? 44330 * (1 - Math.pow(kPa / 101.325, 0.1903)) : null; }
/**
 * Cockpit, in the tiles of the car's own M Cockpit (owner 2026-12-01 20:50: "ovo je perfektno za nase kartice ... i
 * koliko je nagazena pedala gasa"): the tyres on the car from above, the height with its lowest and highest of this
 * drive, the accelerator, boost, the G forces, the coolant. Only the tiles this car's values allow.
 */
/* the Cockpit's sets (cockpit.js): which is shown, where its names and tiles are for main.js's touch (hold a name,
   drag a tile), and the dialogs */
const CKS = require('./cockpit');
const CK = { tabs: [], grid: [], pal: [], gridBox: null, palBox: null, drag: null, over: null };
function sets(m) {
    if (!m.cockpit) m.cockpit = new CKS.Sets(m.o && m.o.dataDir ? require('path').join(m.o.dataDir, 'datalog_cockpit.json') : null);
    return m.cockpit;
}
/** What a plain tile shows for key: { value, unit, decimals, caption, art | icon, go page }. */
function tileSpec(m, key) {
    const v = m.v, U = units(m), t = CKS.BY[key], h = m.h1;
    const temp = (val, cap, go) => ({ value: U.temp(val), unit: U.tempU, caption: cap, go: go || 'Temps' });
    const o = {
        alt: () => { const alts = (h.kPa || []).map(altitudeOf).filter(isNum); return { value: altitudeOf(v.kPa), unit: ' m', caption: 'from the air pressure',
            left: [alts.length ? Math.round(Math.min.apply(null, alts)) : null, 'min'], right: [alts.length ? Math.round(Math.max.apply(null, alts)) : null, 'max'] }; },
        pedal: () => ({ value: isNum(v.pedal) ? Math.max(0, Math.min(100, v.pedal)) : null, unit: '%', caption: 'accelerator', artValue: v.pedal }),
        steer: () => ({ value: isNum(v.steer) ? Math.round(v.steer) : null, unit: '°', caption: 'steering wheel', artValue: v.steer }),
        boost: () => ({ value: U.press(v.boost), decimals: U.pressD, unit: ' ' + U.pressU, caption: 'boost', go: 'Boost' }),
        speed: () => ({ value: U.speed(v.speed), unit: ' ' + U.speedU, caption: 'speed' }),
        // the digits held 200 ms (T695, I226): at 60 fps a gliding engine speed flickered; the bar under it stays live
        rpm: () => ({ value: heldRpm('ck', v.rpm), smooth: false, unit: ' rpm', caption: 'engine speed' }),
        // the car's own shift arrow (T398) in the caption while it sends one
        gear: () => { const sh = m.shift ? m.shift() : null; return { value: v.gear, caption: sh ? 'shift ' + sh : v.gearGuessed ? 'gear, estimated' : 'gear', color: sh === 'up' ? 'green' : sh === 'down' ? 'amber' : undefined }; },
        torque: () => ({ value: U.torque(v.torque), unit: ' ' + U.torqueU, caption: 'torque' }),
        coolant: () => temp(v.coolant, 'coolant'), oil: () => temp(v.oil, 'engine oil'), gearbox: () => temp(v.gearbox, 'gearbox oil'),
        intake: () => temp(v.intake, 'intake air'), charge: () => temp(v.charge, 'charge air'), outside: () => temp(v.outside, 'outside air'),
        egt: () => temp(v.egt, 'exhaust gas'),
        lambda: () => ({ value: U.mix(v.lambda), decimals: U.mixD, caption: U.afr ? 'air to fuel' : 'lambda' }),
        knock: () => ({ value: v.knock, decimals: 1, unit: '°', caption: 'knock retard' }),
        rail: () => ({ value: U.press(v.rail), unit: ' ' + U.pressU, caption: 'fuel pressure' }),
        // T119: OBD 0A and 0E, in the driver's pressure unit and degrees before top dead centre
        fuelLow: () => ({ value: U.press(v.fuelLow), decimals: U.pressD, unit: ' ' + U.pressU, caption: 'low side fuel pressure' }),
        timing: () => ({ value: v.timing, decimals: 1, unit: '°', caption: 'ignition timing' }),
        // the fuel use (T107, T225): per distance above 5 km/h, per hour beside it; standing, per hour only
        fuelRate: () => {
            const lh = isNum(v.fuelRate) ? v.fuelRate : null, d = FM.per100(lh, v.speed), gal = 3.785411784;
            const hour = lh === null ? null : U.imp ? lh / gal : lh, hourU = U.imp ? 'gal/h' : 'l/h';
            if (d === null) return { value: hour, decimals: 1, unit: ' ' + hourU, caption: isNum(lh) ? 'fuel use, standing' : 'fuel use' };
            return { value: U.imp ? 235.215 / d : d, decimals: 1, unit: U.imp ? ' mpg' : ' l/100 km', caption: 'fuel use now', left: [isNum(hour) ? hour.toFixed(1) : null, hourU] };
        },
    }[key];
    const g = o ? o() : { caption: t ? t.name.toLowerCase() : key };
    // the fuel and air tiles' fixed marks with the engine running (T119, I106)
    const tn = WR.tone(key, v);
    if (tn && !g.color) g.color = tn;
    if (t && t.art && UI.TILE_ART[t.art]) g.art = UI.TILE_ART[t.art]; else if (t) g.icon = t.icon;
    // no value from this car so far: the tile stays and says so; never seen is not proof the car lacks it (F268, T723)
    const has = key === 'alt' ? m.has('kPa') : m.has(key);
    if (!has) { g.value = null; g.caption = (g.caption || '') + ', no value yet'; g.go = null; }
    return g;
}
/** One tile of a set, whole in its place (x, y, w, h); opts.edit: no taps through to other pages. */
function cockpitTile(cv, m, key, x, y, w, h, opts) {
    opts = opts || {};
    const v = m.v, U = units(m);
    const go = (page) => (opts.edit || tabsFor(m).indexOf(page) < 0 ? null : () => { m.ui.page = page; });
    if (key === 'slip' || key === 'power') {
        const en = UI.enter(x, y);
        if (en.a < 1) cv.alpha(en.a);
        if (key === 'slip') DR.slipTile(cv, m, x, y + en.dy, w, h); else DR.powerTile(cv, m, x, y + en.dy, w, h, m.powerTop());
        if (en.a < 1) cv.alpha(1);
        const g = go(key === 'slip' ? 'Drift' : 'Dyno');
        if (g && cv.target) cv.target(x, y, w, h, g, 'go|' + key, 6);
        return;
    }
    if (key === 'wheels') {
        // the four wheel speeds round the car from above; a wheel that turns faster than the car goes is lit
        const en = UI.enter(x, y), ws = v.wheels;
        y += en.dy;
        if (en.a < 1) cv.alpha(en.a);
        UI.tileFace(cv, x, y, w, h);
        const spin = (k) => ws && isNum(v.speed) && ws[k] > Math.max(v.speed + 4, v.speed * 1.08), lit = {};
        M.WHEELS.forEach((k) => { if (spin(k)) lit[k] = [255, 176, 64]; });
        const drawn = car3d().drawCar(cv, { x: x + w * 0.26, y: y + 24, w: w * 0.48, h: h - 70 }, { yaw: 0, pitch: 0 }, { up: true, floor: false, fit: true, tyres: lit });
        const big = Math.max(20, Math.min(30, w / 9));
        M.WHEELS.forEach((k, i) => {
            const hub = drawn.at && drawn.at(k), left = i % 2 === 0, wy = hub ? hub.y : y + h * (i < 2 ? 0.25 : 0.7), tx = left ? x + 18 : x + w - 18;
            cv.text(ws ? String(Math.round(UI.glide('dlckw|' + k, U.speed(ws[k])))) : '--', tx, wy + 8, big, spin(k) ? C.amber : C.strong, { font: 'bold', align: left ? 'left' : 'right', literal: true });
        });
        cv.text(ws ? U.speedU + ', each wheel' : m.has('wheels') ? 'wheel speeds' : 'wheel speeds, drive straight a while', x + w / 2, y + h - 12, 14, C.dim, { font: 'label', align: 'center', literal: true });
        if (en.a < 1) cv.alpha(1);
        return;
    }
    if (key === 'tyres') {
        // the tyres: the car from above, nose up, each tyre's pressure and temperature at its corner with a line to it
        const en = UI.enter(x, y), ty = v.tyres || { p: {}, t: {} };
        y += en.dy;
        if (en.a < 1) cv.alpha(en.a);
        UI.tileFace(cv, x, y, w, h);
        const box = { x: x + w * 0.26, y: y + 24, w: w * 0.48, h: h - 48 };
        const drawn = car3d().drawCar(cv, box, { yaw: 0, pitch: 0 }, { up: true, floor: false, fit: true });
        const cx = x + w / 2, cy = y + h / 2, dy = h * 0.27, big = Math.max(20, Math.min(30, w / 9));
        [['FL', -1, -1], ['FR', 1, -1], ['RL', -1, 1], ['RR', 1, 1]].forEach((q) => {
            const hub = drawn.at && drawn.at(q[0]), k = q[0], sx = q[1], wy = hub ? hub.y : cy + q[2] * dy, tx = sx < 0 ? x + 18 : x + w - 18, al = sx < 0 ? 'left' : 'right';
            const pv = isNum(ty.p[k]) ? UI.glide('dlck|' + k, U.press(ty.p[k])) : null;
            const s = isNum(pv) ? pv.toFixed(Math.min(1, U.pressD)) : '--';
            const sw = cv.textWidth(s, big, { font: 'bold', literal: true }), uw = cv.textWidth(U.pressU, 16, { font: 'bold', literal: true });
            const vx = sx < 0 ? tx : tx - sw - uw - 3;
            cv.text(s, vx, wy + q[2] * 22, big, C.strong, { font: 'bold', literal: true });
            cv.text(U.pressU, vx + sw + 3, wy + q[2] * 22, 16, C.strong, { font: 'bold', literal: true });
            if (m.has('tyreTemp')) cv.text(isNum(ty.t[k]) ? Math.round(U.temp(ty.t[k])) + U.tempU : '--', tx, wy - q[2] * 34, 16, C.soft, { font: 'bold', align: al, literal: true });
            const lx0 = sx < 0 ? x + 18 : (hub ? hub.x + 8 : cx + w * 0.08), lx1 = sx < 0 ? (hub ? hub.x - 8 : cx - w * 0.08) : x + w - 18;
            cv.roundRect(lx0, wy + (q[2] < 0 ? 8 : -10), lx1 - lx0, 2.5, 1.2, withA(C.strong, 0.82));
        });
        if (en.a < 1) cv.alpha(1);
        const g = go('Tyres');
        if (g && cv.target) cv.target(x, y, w, h, g, 'go|tyres', 6);
        return;
    }
    if (key === 'g') {
        // the G meter: where the car's weight goes, a dot in a ring of rings, long and lat either side, the total under it
        const gen = UI.enter(x, y), gx = x, gy = y + gen.dy, gw = w, rh = h;
        if (gen.a < 1) cv.alpha(gen.a);
        UI.tileFace(cv, gx, gy, gw, rh);
        // braking on top (Settings, G meter, T554): the dot goes up on a brake, as the weight goes to the front wheels
        const up = m.setting('gTop') === 'brake' ? -1 : 1;
        const gl = (isNum(v.gLong) ? v.gLong : 0) * up, gt = isNum(v.gLat) ? v.gLat : 0, gc = { x: gx + gw / 2, y: gy + rh * 0.42 }, gr = Math.min(rh * 0.3, 60, gw * 0.16);
        for (let k = 3; k >= 1; k--) cv.arc(gc.x, gc.y, gr * k / 3 - 0.75, gr * k / 3 + 0.75, 0, 360, withA(C.accent, 0.18 + 0.12 * (3 - k)));
        cv.line(gc.x - gr - 12, gc.y, gc.x + gr + 12, gc.y, 1.5, withA(C.accent, 0.4));
        cv.line(gc.x, gc.y - gr - 12, gc.x, gc.y + gr + 12, 1.5, withA(C.accent, 0.4));
        [-1, 1].forEach((s) => cv.stroke([[gc.x + s * (gr + 26), gc.y - 14], [gc.x + s * (gr + 14), gc.y], [gc.x + s * (gr + 26), gc.y + 14]], 2.5, C.accent));
        const dx = gc.x + UI.glide('dlck|gx', Math.max(-1, Math.min(1, gt))) * gr, dyy = gc.y - UI.glide('dlck|gy', Math.max(-1, Math.min(1, gl))) * gr;
        // where the dot was in the last second and a half
        (m.gTrail || []).forEach((q, i, a) => { if (i % 2 === 0) cv.circle(gc.x + Math.max(-1, Math.min(1, q[0])) * gr, gc.y - Math.max(-1, Math.min(1, q[1] * up)) * gr, 2.5, withA(C.accent, Math.round(40 * (i + 1) / a.length) / 100)); });
        for (let k = 4; k >= 1; k--) cv.circle(dx, dyy, 4 + k * 3, withA(C.accent, 0.12));
        cv.circle(dx, dyy, 6, UI.mix(C.accent, '#ffffff', 0.5));
        const gtxt = (val, cap, sx) => {
            cv.text(isNum(val) ? Math.abs(val).toFixed(2) : '--', sx, gc.y - 2, 22, C.strong, { font: 'bold', align: 'center', literal: true });
            cv.text(cap, sx, gc.y + 20, 15, C.soft, { font: 'label', align: 'center', literal: true });
        };
        gtxt(v.gLong, 'long', gx + gw * 0.15); gtxt(v.gLat, 'lat', gx + gw * 0.85);
        // the peak hold (T356): the most of each since the last tap on the tile, which clears it
        const pk = m.gPeak || {}, ptxt = (val, sx) => { if (isNum(val)) cv.text('max ' + val.toFixed(2), sx, gc.y + 40, 13, C.dim, { font: 'label', align: 'center', literal: true }); };
        if (rh >= 150) { ptxt(pk.long, gx + gw * 0.15); ptxt(pk.lat, gx + gw * 0.85); }
        if (!opts.edit && cv.target && m.gPeakReset) cv.target(x, y, w, h, () => m.gPeakReset(), 'ck|gpeak', 6);
        const total = isNum(v.gLong) && isNum(v.gLat) ? Math.hypot(v.gLong, v.gLat) : null;
        const ts = isNum(total) ? total.toFixed(2) : '--', tw = cv.textWidth(ts, 32, { font: 'bold', literal: true });
        cv.text(ts, gc.x - (tw + 16) / 2, gy + rh * 0.86, 32, C.strong, { font: 'bold', literal: true });
        cv.text('G', gc.x - (tw + 16) / 2 + tw + 3, gy + rh * 0.86, 18, C.strong, { font: 'bold', literal: true });
        if (isNum(pk.total) && rh >= 150 && gw >= 260) cv.text('max ' + pk.total.toFixed(2), gx + gw - 14, gy + rh * 0.86, 13, C.dim, { font: 'label', align: 'right', literal: true });
        if (gen.a < 1) cv.alpha(1);
        return;
    }
    const g = tileSpec(m, key);
    const bar = (key === 'rpm' || key === 'boost') && h >= 140 && m.has(key) ? key : null;
    // a tile with a bar: its caption moves up 10 px to make room (a blank caption keeps the value where every tile has it)
    UI.tile(cv, x, y, w, h, Object.assign({}, g, { key: 'ck|' + key, go: g.go ? go(g.go) : null }, bar ? { caption: ' ' } : {}));
    if (bar) tileBar(cv, m, bar, x, y, w, h, g.caption);
}
/**
 * The bar along the bottom of the Engine speed and Boost tiles (T543, T544; Q79, owner 2026-12-15 12:45: as drawn in
 * reports/garage/2026-12-11-datalog-revbar-preview.html). Engine speed: 0 to the end of the rev scale, white, then the
 * yellow shift band (lib/shiftband.js, the Yellow band setting) up to the redline, then red; with the oil cold, red from
 * the safe limit of the Warm-up page and no yellow. Boost: 0 to the car's top boost. Both: a white tick at the peak of
 * the last 3 s and the number in the top right corner, then they follow the live value down.
 */
const UPSHIFT_COL = { 'SPOT ON': C.green, EARLY: C.text, LATE: C.amber, 'COLD REV': C.amber, LIMITER: C.red };
function tileBar(cv, m, key, x, y, w, h, caption) {
    const en = UI.enter(x, y), v = m.v, U = units(m);
    y += en.dy;
    if (en.a < 1) cv.alpha(en.a);
    cv.text(caption, x + w / 2, y + h - 22, 14, C.dim, { font: 'label', align: 'center', literal: true });
    const bx = x + 20, bw = w - 40, by = y + h - 14, bh = 6;
    const live = key === 'rpm' ? v.rpm : v.boost;
    let top, red = null, band = null, mark = null;
    if (key === 'rpm') {
        const st = m.warmup(), cold = st.cold && hasWarmup(m);
        top = st.max > 0 ? st.max : st.redline;
        red = cold ? st.rpm : st.redline;
        band = SB.bandOf({ shift: st.shift ? st.shift.rpm : null, redline: st.redline, cold: cold }, m.setting(SB.KEY));
        mark = cold ? C.amber : C.red;
    } else top = m.boostTop();
    if (!(top > 0)) { if (en.a < 1) cv.alpha(1); return; }
    const fx = (q) => bx + bw * Math.max(0, Math.min(1, q / top));
    const val = isNum(live) ? UI.glide('dlckbar|' + key, Math.max(0, live)) : 0;
    const band8 = SB.COLOUR.slice(0, 3);
    // the track: dim, the band and the red zone tinted
    cv.roundRect(bx, by, bw, bh, 3, withA(C.strong, 0.16));
    if (isNum(band)) cv.roundRect(fx(band), by, fx(isNum(red) ? red : top) - fx(band), bh, 0, band8.concat([SB.COLOUR[3]]));
    if (isNum(red)) cv.roundRect(fx(red), by, bx + bw - fx(red), bh, 0, withA(C.red, 0.4));
    // the fill: white, yellow inside the band, red past the red line
    const seg = (a, b, col) => { if (b > a) cv.roundRect(fx(a), by, fx(b) - fx(a), bh, 0, col); };
    const a0 = isNum(band) ? band : isNum(red) ? red : top, r0 = isNum(red) ? red : top;
    seg(0, Math.min(val, a0), withA(C.strong, 0.9));
    if (isNum(band)) seg(band, Math.min(val, r0), band8.concat([235]));
    if (isNum(red)) seg(red, Math.min(val, top), C.red);
    if (mark && isNum(red)) cv.roundRect(fx(red) - 1.5, by - 5, 3, bh + 10, 1.5, mark);
    // the peak: a tick on the bar and the number, held 3 s
    if (!m.ckPeak) m.ckPeak = new CKS.Peak(3000);
    const pk = m.ckPeak.feed(key + (m.isDemo && m.isDemo() ? '|demo' : ''), isNum(live) ? Math.max(0, live) : null);
    // the word for the last upshift, held 3 s (T282): SPOT ON, EARLY, LATE, COLD REV or LIMITER, top left; it wins
    // over the PEAK number when a narrow tile has no room for both
    const up = key === 'rpm' && m.upshift ? m.upshift() : null, F16 = { font: 'bold', literal: true };
    const upW = up ? cv.textWidth(up.word, 16, F16) : 0;
    // the car's own shift arrow (T398) where the upshift word sits, while there is no word
    const sh = key === 'rpm' && !up && m.shift ? m.shift() : null;
    if (sh) cv.text(sh === 'up' ? 'SHIFT UP' : 'SHIFT DOWN', x + 16, y + 30, 16, sh === 'up' ? C.green : C.amber, F16);
    if (up) cv.text(up.word, x + 16, y + 30, 16, UPSHIFT_COL[up.word] || C.strong, F16);
    if (isNum(pk)) {
        cv.roundRect(fx(pk) - 1.5, by - 6, 3, bh + 12, 1.5, C.strong);
        const s = 'PEAK ' + (key === 'rpm' ? rpmText(pk) : U.press(pk).toFixed(U.pressD) + ' ' + U.pressU);
        const leftW = up ? upW : sh ? cv.textWidth(sh === 'up' ? 'SHIFT UP' : 'SHIFT DOWN', 16, F16) : 0;
        if (!leftW || leftW + cv.textWidth(s, 16, F16) + 48 <= w) cv.text(s, x + w - 16, y + 30, 16, C.strong, { font: 'bold', align: 'right', literal: true });
    }
    if (en.a < 1) cv.alpha(1);
}

/**
 * Cockpit, in the tiles of the car's own M Cockpit (owner 2026-12-01 20:50): a set of tiles, its name and the other
 * sets above it as the car's Set 1, Set 2 and + (owner 23:56). A tap on a name shows that set, + makes a new one and
 * opens it to fill; holding a name (or Arrange) orders, renames, deletes and edits the sets.
 */
function pageCockpit(cv, m, t) {
    const S = sets(m), H = UI.hh(), gap = 14;
    if (m.ui.cedit != null && S.list[m.ui.cedit]) return cockpitEditor(cv, m, t, S);
    m.ui.cedit = null;
    // the names of the sets, the shown one lit with a glowing line under it; + at the end
    CK.tabs = []; CK.grid = []; CK.pal = [];
    const ty = T, th = 44, names = S.list.map((s) => s.name).concat(S.list.length < CKS.MAX_SETS ? ['+'] : []);
    const aw = Math.ceil(cv.textWidth('Arrange', 17, { font: 'bold' })) + 44;
    let x = L + 8;
    names.forEach((n, i) => {
        const plus = n === '+' && i === S.list.length, size = plus ? 28 : 21, w = plus ? 44 : Math.ceil(cv.textWidth(n, size, { font: 'label', literal: true })) + 36;
        if (x + w > R - aw - 20) return;
        const on = !plus && i === S.sel, cx = x + w / 2;
        cv.text(n, cx, ty + (plus ? 32 : 28), size, on ? C.accent : C.soft, { font: plus ? 'light' : 'label', align: 'center', literal: true });
        if (on) UI.glowLine(cv, cx, ty + 40, 32);
        const run = plus ? () => { const k = S.add(); if (k >= 0) m.ui.cedit = k; } : () => S.select(i);
        CK.tabs.push({ x: x, y: ty, w: w, h: th, i: plus ? -1 : i });
        if (cv.target) cv.target(x, ty, w, th, run, 'cktab|' + i, 6);
        x += w + 10;
    });
    // Arrange: the same as holding a name, for the knob and for anyone who does not know to hold
    UI.button(cv, R - aw, ty, 'Arrange', () => { m.ui.carr = true; }, { key: 'ckarrange' });
    cv.text('Hold a set to arrange it', R - aw - 16, ty + 28, 16, C.dim, { font: 'label', align: 'right', literal: true });
    // the tiles
    const top = ty + th + 12, hh = T + H - top, cols = CKS.COLS, rows = CKS.ROWS;
    const w = Math.floor((CW - (cols - 1) * gap) / cols), rh = Math.floor((hh - (rows - 1) * gap) / rows);
    const set = S.cur(), places = CKS.layout(set.tiles);
    places.forEach((p) => cockpitTile(cv, m, p.key, L + p.c * (w + gap), top + p.r * (rh + gap), p.w * w + (p.w - 1) * gap, p.h * rh + (p.h - 1) * gap));
    if (!places.length) {
        // an empty set says what to do with it, and opens its tiles
        UI.rowTile(cv, L, top, CW, Math.min(120, hh), { icon: '+', outline: true, title: 'Add tiles to ' + set.name, sub: 'Pick from ' + CKS.TILES.length + ' tiles and put them in the order you like', onPress: () => { m.ui.cedit = S.sel; }, key: 'ckempty' });
    }
    // the dialogs open and close with the motion table (OS X step 5): the last one fades out instead of vanishing
    UI.dialogHold(cv, 'dlcockpit', m.ui.cname ? renameDialog(cv, m, t, S) : m.ui.carr ? arrangeDialog(cv, m, t, S) : null, t);
}

/** The tiles of a set, picked and ordered by dragging (a level down: the < goes back to the Cockpit). */
function cockpitEditor(cv, m, t, S) {
    const i = m.ui.cedit, set = S.list[i], H = UI.hh(), gap = 10;
    if (UI.setUp) UI.setUp(() => { m.ui.cedit = null; CK.drag = null; }, 'Tiles of ' + set.name);
    CK.tabs = []; CK.grid = []; CK.pal = [];
    // left: the set as it will look, a little smaller; free places outlined
    const lw = Math.floor(CW * 0.6), hint = 46, cols = CKS.COLS, rows = CKS.ROWS;
    const w = Math.floor((lw - (cols - 1) * gap) / cols), rh = Math.floor((H - hint - (rows - 1) * gap) / rows);
    CK.gridBox = { x: L, y: T, w: lw, h: rows * rh + (rows - 1) * gap };
    const used = Array.from({ length: rows }, () => new Array(cols).fill(false)), places = CKS.layout(set.tiles);
    places.forEach((p) => { for (let r = p.r; r < p.r + p.h; r++) for (let c = p.c; c < p.c + p.w; c++) used[r][c] = true; });
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!used[r][c]) cv.strokeRoundRect(L + c * (w + gap) + 1, T + r * (rh + gap) + 1, w - 2, rh - 2, 6, 1.5, withA(C.accent, 0.35));
    places.forEach((p, k) => {
        const x = L + p.c * (w + gap), y = T + p.r * (rh + gap), pw = p.w * w + (p.w - 1) * gap, ph = p.h * rh + (p.h - 1) * gap;
        const lifted = CK.drag && CK.drag.from === 'grid' && CK.drag.key === p.key;
        if (lifted && cv.alpha) cv.alpha(0.3);
        cockpitTile(cv, m, p.key, x, y, pw, ph, { edit: true });
        if (lifted && cv.alpha) cv.alpha(1);
        // where a tile dragged in goes: in front of the one under the finger
        if (CK.over === k && CK.drag && !lifted) cv.strokeRoundRect(x - 3, y - 3, pw + 6, ph + 6, 8, 3, C.accent);
        // its own take-away button, top right
        const bx = x + pw - 22, by = y + 22;
        ctlFace(cv, bx - 15, by - 15, 30, 30, 'ctl');
        cv.line(bx - 6, by - 6, bx + 6, by + 6, 2.4, C.text); cv.line(bx + 6, by - 6, bx - 6, by + 6, 2.4, C.text);
        if (cv.target) cv.target(bx - 22, by - 22, 44, 44, () => S.take(i, p.key), 'ckx|' + p.key, 22);
        CK.grid.push({ x, y, w: pw, h: ph, key: p.key, idx: k, xb: { x: bx - 22, y: by - 22, w: 44, h: 44 } });
    });
    if (CK.over === places.length && CK.drag) cv.strokeRoundRect(L, T, lw, CK.gridBox.h, 8, 2, withA(C.accent, 0.6));
    const full = !CKS.TILES.some((tl) => set.tiles.indexOf(tl.key) < 0 && CKS.fits(set.tiles, tl.key));
    UI.fitText(cv, !places.length ? 'Drag tiles here from the list, or tap them: they fill the cockpit in order.'
        : full ? 'The cockpit is full: x takes a tile away, or drag one onto a tile to put it in its place.'
            : 'Drag a tile onto the cockpit, or tap it. Drag a tile to move it; x takes it away.',
        L, T + H - 14, 17, C.soft, { font: 'label', literal: true }, lw);
    // right: every tile, two columns; the ones in the set ticked, the ones with no room left dimmed
    const px = L + lw + 24, pw = R - px, pcol = 2, ih = Math.floor((H - 40) / Math.ceil(CKS.TILES.length / pcol)), cw = Math.floor((pw - 10) / pcol);
    CK.palBox = { x: px, y: T, w: pw, h: H };
    cv.text('Tiles', px, T + 22, 18, C.sub, { font: 'label', literal: true });
    cv.text(set.tiles.length + ' in this set', px + pw, T + 22, 16, C.dim, { font: 'label', align: 'right', literal: true });
    CKS.TILES.forEach((tl, k) => {
        const x = px + (k % pcol) * (cw + 10), y = T + 36 + Math.floor(k / pcol) * ih, inSet = set.tiles.indexOf(tl.key) >= 0, room = inSet || CKS.fits(set.tiles, tl.key);
        if (inSet) UI.listBand(cv, x + 8, y + 2, cw - 8, ih - 4);
        const col = inSet ? C.accent : room ? C.text : withA(C.text, 0.42);
        if (tl.art && UI.TILE_ART[tl.art]) UI.TILE_ART[tl.art](cv, x + 20, y + ih / 2, ih * 0.62, 0); else UI.drawIcon(cv, tl.icon, x + 20, y + ih / 2, Math.min(22, ih * 0.55), col);
        UI.fitText(cv, tl.name + (tl.span[0] > 1 ? ', wide' : tl.span[1] > 1 ? ', tall' : ''), x + 42, y + ih / 2 + 6, 17, col, { font: 'label', literal: true }, cw - 70);
        if (inSet) cv.stroke([[x + cw - 26, y + ih / 2], [x + cw - 20, y + ih / 2 + 6], [x + cw - 10, y + ih / 2 - 6]], 2.4, C.accent);
        const run = () => { if (inSet) S.take(i, tl.key); else if (room) S.insert(i, tl.key); };
        if (cv.target) cv.target(x, y, cw, ih, run, 'ckpal|' + tl.key, 4);
        CK.pal.push({ x, y, w: cw, h: ih, key: tl.key });
    });
    // the tile under the finger while it is dragged
    if (CK.drag && CK.drag.moved) {
        const tl = CKS.BY[CK.drag.key], dw = 220, dh = 52, dx = CK.drag.x - dw / 2, dy = CK.drag.y - dh / 2;
        ctlFace(cv, dx, dy, dw, dh, 'ctl'); cv.strokeRoundRect(dx, dy, dw, dh, 8, 2, C.accent);
        UI.drawIcon(cv, tl.icon, dx + 28, dy + dh / 2, 22, C.accent);
        UI.fitText(cv, tl.name, dx + 52, dy + dh / 2 + 6, 18, C.text, { font: 'label', literal: true }, dw - 64);
    }
    if (m.ui.cname) renameDialog(cv, m, t, S);
    else if (m.ui.carr) arrangeDialog(cv, m, t, S);
}

/** The sets in order (held name or Arrange): each one up or down, renamed, its tiles edited, deleted. */
function arrangeDialog(cv, m, t, S) {
    const n = S.list.length, rowH = 52;
    return {
        label: 'Cockpit', title: 'Your sets', w: 900, h: 214 + n * rowH,
        body: (c, x, y, w) => {
            S.list.forEach((s, i) => {
                const yy = y + i * rowH, on = i === S.sel;
                if (on) UI.listBand(c, x - 4, yy, w + 16, rowH - 6);
                UI.fitText(c, s.name + '  (' + s.tiles.length + ' tiles)', x, yy + 31, 19, on ? C.accent : C.text, { font: 'label', literal: true }, w - 520);
                let bx = x + w;
                const btn = (label, run, key) => { const bw = Math.ceil(c.textWidth(label, 17, { font: 'bold' })) + 44; bx -= bw; UI.button(c, bx, yy + 1, label, run, { key }); bx -= 10; };
                btn('Delete', n > 1 ? () => S.remove(i) : null, 'ckdel|' + i);
                btn('Tiles', () => { m.ui.carr = false; m.ui.cedit = i; }, 'cked|' + i);
                btn('Rename', () => { m.ui.cname = { i: i, text: s.name }; }, 'ckren|' + i);
                bx -= 44; UI.squareButton(c, bx, yy + 1, 44, 'down', i < n - 1 ? () => S.move(i, 1) : null, 'ckdn|' + i);
                bx -= 54; UI.squareButton(c, bx, yy + 1, 44, 'up', i > 0 ? () => S.move(i, -1) : null, 'ckup|' + i);
            });
        },
        buttons: [{ label: 'Restore the ready sets', run: () => S.restore() }, { label: 'Done', kind: 'primary', run: () => { m.ui.carr = false; } }],
    };
}

/** A set's new name, typed on the screen (the head unit gives an app no keyboard of its own). */
const KEYS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
function renameDialog(cv, m, t, S) {
    const e = m.ui.cname;
    return {
        label: 'Rename', title: '', w: 900, h: 420,
        body: (c, x, y, w) => {
            const fy = y - 30;
            ctlFace(c, x, fy, w, 52, 'field');
            const tw = c.text(e.text || ' ', x + 18, fy + 35, 24, C.text, { font: 'label', literal: true });
            if (Math.floor(Date.now() / 500) % 2) c.fillRect(x + 20 + (typeof tw === 'number' ? tw : c.textWidth(e.text, 24, { font: 'label' })), fy + 12, 2, 28, C.accent);
            c.text(e.text.length + ' / ' + CKS.NAME_MAX, x + w - 16, fy + 33, 16, C.dim, { font: 'label', align: 'right', literal: true });
            const kw = Math.floor((w - 9 * 6) / 10), kh = 44;
            KEYS.forEach((row, r) => {
                const rx = x + (w - (row.length * (kw + 6) - 6)) / 2;
                row.split('').forEach((ch, k) => {
                    const kx = rx + k * (kw + 6), ky = fy + 66 + r * (kh + 6), lower = e.text.length > 0 && e.text[e.text.length - 1] !== ' ', shown = lower ? ch.toLowerCase() : ch;
                    ctlFace(c, kx, ky, kw, kh, 'ctl');
                    c.text(shown, kx + kw / 2, ky + 29, 20, C.text, { font: 'label', align: 'center', literal: true });
                    if (c.target) c.target(kx, ky, kw, kh, () => { if (e.text.length < CKS.NAME_MAX) e.text += shown; }, 'ckkey|' + ch, 4);
                });
            });
            // space and delete either side of the last row of letters (one row less: the dialog fits a short screen)
            const sy = fy + 66 + 3 * (kh + 6), rx3 = x + (w - (7 * (kw + 6) - 6)) / 2, sw = rx3 - x - 12, dx = rx3 + 7 * (kw + 6) + 6, dw = x + w - dx;
            ctlFace(c, x, sy, sw, kh, 'ctl');
            c.text('space', x + sw / 2, sy + 29, 18, C.soft, { font: 'label', align: 'center', literal: true });
            if (c.target) c.target(x, sy, sw, kh, () => { if (e.text && e.text.length < CKS.NAME_MAX && !/ $/.test(e.text)) e.text += ' '; }, 'ckkey|space', 4);
            ctlFace(c, dx, sy, dw, kh, 'ctl');
            c.text('delete', dx + dw / 2, sy + 29, 18, C.soft, { font: 'label', align: 'center', literal: true });
            if (c.target) c.target(dx, sy, dw, kh, () => { e.text = e.text.slice(0, -1); }, 'ckkey|del', 4);
        },
        buttons: [{ label: 'Cancel', run: () => { m.ui.cname = null; } }, { label: 'Save', kind: 'primary', run: () => { S.rename(e.i, e.text); m.ui.cname = null; } }],
    };
}
const withA = (c, a) => UI.withAlpha(c, a);

/* ---------- Runs ---------- */

/** A run's time beside its time on a flat road (T57): '12.84 s   flat 12.61 s', the raw time alone on a flat or unknown road. */
function withFlat(run, key, raw) {
    if (!isNum(raw)) return '--';
    // the grade as it changed along the run where the run has it (T283), else the run's mean grade
    const g = run ? run.grade : null, f = isNum(g) && Math.abs(g) >= 0.003 ? (run.flat && isNum(run.flat[key]) ? run.flat[key] : M.flatTime(key, raw, g, run.window)) : null;
    return secs(raw) + ' s' + (isNum(f) ? '   flat ' + secs(f) + ' s' : '');
}
/** The splits of a run as rows [label, value text]. fit: the rows the card has room for (optional). */
function splitRows(run, U, fit) {
    const rows = [];
    M.splitsFor(run ? run.length : 402, run ? run.window : null, { mph: U.mph }).forEach((s) => {
        if (run && s.key === M.finalKey(run.length)) return;
        const raw = run && run.result ? run.result[s.key] : null;
        rows.push([s.label, withFlat(run, s.key, raw)]);
    });
    const fk = run ? M.finalKey(run.length) : 'd402';
    // the road (T57): its grade from the car's acceleration sensor, and the run's time on a flat road; never guessed
    if (run) {
        const g = run.grade, f = isNum(g) && Math.abs(g) >= 0.003 ? M.flatTime(fk, run.result[fk], g) : null;
        rows.push(['Road', isNum(g) ? M.slopeWords(g) + (isNum(run.climb) && Math.abs(run.climb) >= 1 ? ' (' + U.height(Math.abs(run.climb)) + ')' : '') + (isNum(f) ? ', flat ' + secs(f) + ' s' : '') : 'slope unknown, times as driven']);
    }
    const trap = run && run.trap ? run.trap[fk] : null;
    rows.push(['Trap speed', isNum(trap) ? fix(U.speed(trap), 1) + ' ' + U.speedU : '--']);
    if (run && isNum(run.vmax)) rows.push(['Top speed', fix(U.speed(run.vmax), 1) + ' ' + U.speedU]);
    // how exact the time is (T423): the plus-minus from the speed's gaps, and a speed signal that starts late
    if (run && isNum(run.pm)) rows.push(['Timing', '± ' + secs(run.pm) + ' s' + (run.short ? ', may read up to 0.16 s short' : '')]);
    if (run && isNum(run.spin)) rows.push(['Wheelspin', run.spin >= 10 ? 'about ' + run.spin + ' % in the first 3 s' : 'little or none']);
    rows.push(['Reaction', run && isNum(run.reaction) ? secs(run.reaction) + ' s' : '--']);
    if (run && isNum(run.response)) rows.push(['Off the lights', Math.round(run.response * 1000) + ' ms']);
    // more rows than the card has room for (a long run with the driver's own window): pairs share a row
    if (fit && rows.length > fit) {
        const pair = (a, b, label) => {
            const i = rows.findIndex((r) => r[0] === a), j = rows.findIndex((r) => r[0] === b);
            if (i < 0 || j < 0 || rows.length <= fit) return;
            rows[i] = [label, rows[i][1] + ', ' + rows[j][1]];
            rows.splice(j, 1);
        };
        pair('Trap speed', 'Top speed', 'Trap, top speed');
        pair('Reaction', 'Off the lights', 'Reaction, off the lights');
        // still short of room: the timing row goes first (the run's file keeps it)
        if (rows.length > fit) { const i = rows.findIndex((r) => r[0] === 'Timing'); if (i >= 0) rows.splice(i, 1); }
    }
    return rows;
}
/** The big card of one run: its time, the corrected time and the splits. live: the run going on now. */
function runCard(cv, m, x, y, w, h, run, opts) {
    opts = opts || {};
    const U = units(m), log = m.log(), now = m.lastT || Date.now(), running = opts.live && log.state === 'run';
    const len = run ? run.length : m.setting('runLength');
    UI.card(cv, x, y, w, h, (opts.label || ('Last run, ' + U.dist(len))) + (run && run.rollout ? ', rollout' : ''), { info: INFO.lastRun });
    cv.strokeRoundRect(x, y, w, h, 22, 1.5, opts.outline || C.orange);
    const fk = M.finalKey(len);
    const time = running ? log.elapsed(now) : run ? run.result[fk] : null;
    const key = 'dlrun|' + x + '|' + y;
    const shown = isNum(time) ? (running ? time : UI.glide(key, time)) : null;
    const tw = cv.text(isNum(shown) ? shown.toFixed(2) : '--', x + 20, y + 128, 92, isNum(shown) ? C.text : C.dim, { font: 'num', literal: true });
    cv.text('s', x + 34 + tw, y + 124, 24, C.dim, { literal: true });
    if (running) ltext(cv, 'RUNNING  ' + Math.round(U.speed(m.v.speed) || 0) + ' ' + U.speedU + ', ' + Math.round(log.live().dist) + ' m', x + 20, y + 160, 18, C.orange, 'bold');
    else if (run && isNum(run.cf)) {
        // the long form where the card is wide, the short one where it is not
        const full = 'in standard air (25 °C, 99 kPa): ' + secs(M.correctTime(time, run.cf, true)) + ' s, so hot and cold days compare';
        ltext(cv, cv.textWidth(full, 18) <= w - 40 ? full : 'in standard air: ' + secs(M.correctTime(time, run.cf, true)) + ' s', x + 20, y + 160, 18, C.green);
    }
    else if (run && m.has('intake') && m.has('kPa')) ltext(cv, 'no air data for this run: not corrected', x + 20, y + 160, 18, C.dim);
    else ltext(cv, 'Stop the car, wait for READY, then go.', x + 20, y + 160, 18, C.dim);
    const rows = running ? [] : splitRows(run, U, Math.floor((h - 226) / 30) + 1);
    const top = y + 206, pitch = Math.min(38, (h - 226) / Math.max(1, rows.length - 1));
    rows.forEach((r, i) => {
        const ry = top + i * pitch;
        ltext(cv, r[0], x + 20, ry, 18, C.dim);
        rtext(cv, r[1], x + w - 20, ry, 20, C.text, 'bold');
        if (i < rows.length - 1) cv.fillRect(x + 20, ry + pitch / 2 - 2, w - 40, 1, C.hair);
    });
    if (running) {
        const live = log.live().result, done = M.splitsFor(len, log.win, { mph: U.mph }).filter((s) => isNum(live[s.key]));
        done.forEach((s, i) => {
            const ry = top + i * 38;
            ltext(cv, s.label, x + 20, ry, 18, C.dim);
            rtext(cv, secs(live[s.key]) + ' s', x + w - 20, ry, 20, C.text, 'bold');
        });
    }
}
/** A list of runs as a table: #, raw, corrected, trap, air, pill. onPick(run) makes each row a target. */
function runTable(cv, m, x, y, w, runs, opts) {
    opts = opts || {};
    const U = units(m), len = runs.length ? runs[runs.length - 1].length : m.setting('runLength');
    const limit = m.setting('slopeLimit'), best = M.bestRun(runs, len, true, limit);
    const ab = !!opts.pickAB, k = Math.min(1, w / 970), cols = [20, 78, 228, 388, 548].map((c) => x + Math.round(c * k)).concat([x + w - (ab ? 250 : 120)]);
    // columns only for what this car reports: corrected needs the intake air and the outside pressure
    const hasCorr = m.has('intake') && m.has('kPa'), hasAir = m.has('intake') || m.has('charge');
    [['#', 0, true], [U.dist(len), 1, true], ['std. air', 2, hasCorr], ['trap', 3, true], ['air', 4, hasAir]].forEach((c) => { if (c[2]) ltext(cv, c[0], cols[c[1]], y, 15, C.dim, 'bold'); });
    const shown = runs.slice(-(opts.max || 5));
    const first = runs.length - shown.length;
    shown.forEach((r, i) => {
        const ry = y + 38 + i * 52, fk = M.finalKey(r.length), raw = r.result[fk];
        const isBest = r === best, sel = opts.selected === r.at;
        if (sel) UI.listBand(cv, x + 18, ry - 32, w - 28, 46); else if (isBest) cv.roundRect(x + 10, ry - 32, w - 20, 46, 18, [70, 210, 130, 28]);
        ltext(cv, String(first + i + 1), cols[0], ry, 20, C.dim);
        ltext(cv, secs(raw) + ' s', cols[1], ry, 20, C.text);
        if (hasCorr) ltext(cv, isNum(r.cf) ? secs(M.correctTime(raw, r.cf, true)) + ' s' : '--', cols[2], ry, 20, C.text, 'bold');
        ltext(cv, fix(U.speed(r.trap && r.trap[fk]), 1), cols[3], ry, 20, C.text);
        if (hasAir) ltext(cv, [m.has('intake') ? r.intake : undefined, m.has('charge') ? r.charge : undefined].filter((x) => x !== undefined)
            .map((x) => fix(U.temp(x), 0) + ' ' + U.tempU).join(' / '), cols[4], ry, k < 1 ? 17 : 20, C.text);
        if (isBest) UI.pill(cv, cols[5], ry - 24, 'best', 'ok');
        // the small targets before the row's: the first target that holds the tap wins
        if (M.tooSteep(r, limit)) UI.pill(cv, cols[5] - 4, ry - 24, 'downhill', 'warm');
        else if (!isBest && M.heatSoaked(r)) {
            // a tap on the pill says what heat soak is, drawn (the row's own tap opens the run)
            // where the air column leaves no room, the short word (the tap still explains it)
            const roomy = cols[5] - 20 - cols[4] >= 190;
            // the info mark drawn as the app's own (i), not a letter that read as part of the word ("soaki", UI pass 2026-12-10)
            const px = roomy ? cols[5] - 20 : cols[5] + 30, pw = UI.pill(cv, px, ry - 24, roomy ? 'heat soak' : 'soak', 'warm');
            cv.arc(px + pw + 16, ry - 9, 10, 11.5, 0, 360, C.amber);
            cv.text('i', px + pw + 16, ry - 3.5, 15, C.amber, { font: 'label', align: 'center', literal: true });
            if (cv.target) cv.target(cols[5] - 30, ry - 32, 140, 46, () => UI.openInfo(INFO.heatSoak), 'dlsoak|' + r.at, 18);
        }
        if (ab) {
            const ui = m.ui;
            [['A', 'cmpA', 'cmpB', C.blue], ['B', 'cmpB', 'cmpA', C.orange]].forEach((q, k) => {
                const bx = x + w - 92 + k * 46, on = ui[q[1]] === r.at;
                cv.circle(bx, ry - 9, 18, on ? q[3] : C.row);
                if (!on) cv.arc(bx, ry - 9, 16.5, 18, 0, 360, q[3]);
                cv.text(q[0], bx, ry - 3, 16, on ? C.dark : q[3], { font: 'bold', align: 'center', literal: true });
                if (cv.target) cv.target(bx - 22, ry - 31, 44, 44, () => { ui[q[1]] = on ? null : r.at; if (!on && ui[q[2]] === r.at) ui[q[2]] = null; }, 'dlab|' + q[0] + '|' + r.at, 22);
            });
        }
        if (opts.onPick && cv.target) cv.target(x + 10, ry - 32, w - (ab ? 130 : 20), 46, () => opts.onPick(r), 'dlrow|' + r.at, 18);
    });
    return shown.length;
}
function pageRuns(cv, m) {
    const log = m.log(), runs = m.sessionRuns();
    runCard(cv, m, L, T, UI.pw(560), UI.hh(), log.last, { live: true });
    const x = L + UI.pw(574), w = R - x, lt = m.lights;
    // the start lights, offered while the car stands READY; while they run they take the list's place
    // (only with the engine running and a forward gear in, T478; the button says what is missing)
    if (log.state === 'ready' && lt.phase === 'off') {
        const why = m.isDemo() ? null : SLW(m.v), lab = why ? 'Lights: ' + why : 'Start lights';
        const bw = Math.ceil(cv.textWidth(lab, 17, { font: 'label' })) + 48;
        UI.button(cv, L + UI.pw(560) - 20 - bw, T + 84, lab, () => lt.arm(Date.now(), m.setting('lightsKind')), { key: 'dllights', disabled: !!why });
    }
    if (lt.phase !== 'off') { DR.lightsCard(cv, m, x, T, w, UI.hh(), { info: INFO.startLights }); return; }
    // the right card shows the runs, the brake tests (T116) or the rolling times (T117); a button above the card's
    // corner goes to the next view: Runs today, Brakes, Rolling, and round again
    const view = m.ui.runsView === 'brakes' || m.ui.runsView === 'rolling' ? m.ui.runsView : 'runs';
    const next = view === 'runs' ? 'brakes' : view === 'brakes' ? 'rolling' : 'runs';
    const other = next === 'brakes' ? 'Brakes' : next === 'rolling' ? 'Rolling' : 'Runs today';
    const tw = Math.ceil(cv.textWidth(other, 17, { font: 'label' })) + 48;
    const swap = () => UI.button(cv, x + w - 76 - tw, T + 14, other, () => { m.ui.runsView = next; }, { key: 'dlrunsview' });
    if (view === 'brakes') { brakesCard(cv, m, x, T, w, UI.hh()); swap(); return; }
    if (view === 'rolling') { rollingCard(cv, m, x, T, w, UI.hh()); swap(); return; }
    UI.card(cv, x, T, w, UI.hh(), 'Runs today', { info: INFO.runsToday });
    swap();
    if (!runs.length) ltext(cv, 'No runs in this session yet. Stop, wait for READY, go.', x + 20, T + 110, 20, C.dim);
    else runTable(cv, m, x, T + 60, w, runs, { max: 5 });
    // what "std. air" means, said where the column is (owner, 2026-11-26 23:52: "sta je corrected, nema objasnjenja")
    const hasCorr = runs.some((r) => isNum(r.cf));
    // what "std. air" means and the rest, wrapped to the card from its bottom up
    const air = m.has('intake') && m.has('charge') ? 'Air: intake after the filter / charge air before the throttle. ' : '';
    const foot = (hasCorr ? 'Std. air: the time this run would take in standard air (25 °C, 99 kPa, SAE J1349): warm air costs power, so runs on hot and cold days compare fairly. ' : '') + air + (m.setting('rollout') === true ? 'Times start after the first 30 cm (rollout).' : 'Times start when the car moves.');
    const fl = UI.wrap(cv, foot, 15, w - 40);
    fl.forEach((ln, i) => ltext(cv, ln, x + 20, UI.bottom() - 20 - (fl.length - 1 - i) * 21, 15, C.dim));
}

/* ---------- Brakes (T116, brakes.js): 100 or 200 to 0 km/h, 60 or 100 to 0 mph, from any stop ---------- */

/** The right card of the Runs page in its Brakes view: the last stop, the best from each start speed, the newest five. */
function brakesCard(cv, m, x, y, w, h) {
    const U = units(m), b = m.brakes(), st = BR.starts(U.mph), now = m.lastT || Date.now();
    const kmh = (s) => Math.round(U.speed(s)) + ' ' + U.speedU;
    const dist = (d) => (U.mph ? (d * 3.28084).toFixed(0) + ' ft' : d.toFixed(1) + ' m');
    const last = b.stops[b.stops.length - 1] || null;
    UI.card(cv, x, y, w, h, 'Brakes', { info: INFO.brakes });
    let yy = y + 104;
    if (last) {
        ltext(cv, secs(last.time) + ' s', x + 20, yy, 40, C.accent, 'bold');
        // the highest brake pressure the DSC gave during the stop (T250), when it was read
        rtext(cv, dist(last.dist) + (isNum(last.peakG) ? ', ' + last.peakG.toFixed(2) + ' g' : '') +
            (isNum(last.peakBar) ? ', ' + Math.round(U.press(last.peakBar)) + ' ' + U.pressU : ''), x + w - 20, yy, 20, C.text, 'bold');
        ltext(cv, 'Last stop: ' + kmh(last.from) + ' to 0, ' + dayName(last.at, now) + ' ' + clock(last.at), x + 20, yy + 28, 15, C.soft, null, w - 40);
        // the road (T283): its grade from the car's acceleration sensor, and the same stop on a flat road
        if (isNum(last.grade)) {
            ltext(cv, M.slopeWords(last.grade) + (isNum(last.flatTime) ? ': on a flat road ' + secs(last.flatTime) + ' s, ' + dist(last.flatDist) : ''),
                x + 20, yy + 50, 15, Math.abs(last.grade) >= 0.003 ? C.amber : C.dim, null, w - 40);
            yy += 18;
        }
    } else {
        UI.wrap(cv, 'No stop yet. From ' + kmh(st[0]) + ' or more, brake to a standstill: Datalog times it by itself.', 17, w - 40)
            .slice(0, 2).forEach((ln, i) => ltext(cv, ln, x + 20, yy - 20 + i * 22, 17, C.soft));
    }
    yy += 66;
    st.forEach((s) => {
        const bs = b.best(s, m.setting('slopeLimit'));
        ltext(cv, 'Best ' + kmh(s) + ' to 0', x + 20, yy, 17, C.soft, null, w * 0.5);
        rtext(cv, bs ? secs(bs.time) + ' s, ' + dist(bs.dist) : '--', x + w - 20, yy, 18, bs ? C.green : C.dim, 'bold');
        yy += 30;
    });
    b.stops.slice(-5, -1).reverse().forEach((s) => {
        if (yy > y + h - 40) return;
        ltext(cv, kmh(s.from) + ' to 0, ' + clock(s.at), x + 20, yy, 15, C.dim, null, w * 0.5);
        rtext(cv, secs(s.time) + ' s, ' + dist(s.dist), x + w - 20, yy, 16, C.text);
        yy += 24;
    });
    ltext(cv, 'Only on closed roads or a strip. Never in traffic.', x + 20, y + h - 16, 15, C.amber, 'bold', w - 40);
}

/* ---------- Rolling times (T117, rolling.js): 100 to 200 and 200 to 250 km/h from any pull ---------- */

/** The right card of the Runs page in its Rolling view: the last pull, the best through each window, the newest few. */
function rollingCard(cv, m, x, y, w, h) {
    const U = units(m), r = m.rolls(), ws = RL.windows(U.mph), now = m.lastT || Date.now();
    const span = (s) => Math.round(U.speed(s.from)) + ' to ' + Math.round(U.speed(s.to)) + ' ' + U.speedU;
    const last = r.times[r.times.length - 1] || null;
    UI.card(cv, x, y, w, h, 'Rolling', { info: INFO.rolling });
    let yy = y + 104;
    if (last) {
        ltext(cv, secs(last.time) + ' s', x + 20, yy, 40, C.accent, 'bold');
        rtext(cv, span(last), x + w - 20, yy, 20, C.text, 'bold');
        ltext(cv, 'Last pull: ' + dayName(last.at, now) + ' ' + clock(last.at) + (last.pedal ? '' : ', pedal not read'), x + 20, yy + 28, 15, C.soft, null, w - 40);
        // the road (T283): its grade from the car's acceleration sensor, and the same pull on a flat road
        if (isNum(last.grade)) {
            ltext(cv, M.slopeWords(last.grade) + (isNum(last.flatTime) ? ': on a flat road ' + secs(last.flatTime) + ' s' : ''),
                x + 20, yy + 50, 15, Math.abs(last.grade) >= 0.003 ? C.amber : C.dim, null, w - 40);
            yy += 18;
        }
    } else {
        UI.wrap(cv, 'No pull yet. Accelerate through ' + span({ from: ws[0][0], to: ws[0][1] }) + ' or ' + span({ from: ws[1][0], to: ws[1][1] }) + ': Datalog times it by itself.', 17, w - 40)
            .slice(0, 2).forEach((ln, i) => ltext(cv, ln, x + 20, yy - 20 + i * 22, 17, C.soft));
    }
    yy += 66;
    ws.forEach((wd) => {
        const bs = r.best(wd[0], wd[1], m.setting('slopeLimit'));
        ltext(cv, 'Best ' + span({ from: wd[0], to: wd[1] }), x + 20, yy, 17, C.soft, null, w * 0.5);
        rtext(cv, bs ? secs(bs.time) + ' s' : '--', x + w - 20, yy, 18, bs ? C.green : C.dim, 'bold');
        yy += 30;
    });
    r.times.slice(-5, -1).reverse().forEach((s) => {
        if (yy > y + h - 40) return;
        ltext(cv, span(s) + ', ' + clock(s.at), x + 20, yy, 15, C.dim, null, w * 0.5);
        rtext(cv, secs(s.time) + ' s', x + w - 20, yy, 16, C.text);
        yy += 24;
    });
    ltext(cv, 'Only on closed roads or a strip. Never in traffic.', x + 20, y + h - 16, 15, C.amber, 'bold', w - 40);
}

/* ---------- Laps and Lap times (T96): lapspage.js ---------- */

function pageLaps(cv, m) { LP.pageLaps(cv, m, { U: units(m), info: INFO }); }
function pageLapTimes(cv, m, t) {
    LP.pageTimes(cv, m, { U: units(m), info: INFO });
    UI.dialogHold(cv, 'dllapnew', m.ui.lapnew ? LP.newSession(m) : null, t);
}

/* ---------- Drift (T75): drifthud.js ---------- */

function pageDrift(cv, m) {
    const now = m.lastT || Date.now();
    DH.pageDrift(cv, m, { U: units(m), info: INFO, when: (ms) => (dayName(ms, now) === 'Today' ? clock(ms) : dayName(ms, now)) });
}

/* ---------- Shifts (T200, shifts.js): upshift and kickdown times, by gearbox oil, the pull per gear ---------- */

const sec = (x) => x.toFixed(2) + ' s';
function shiftsUp(cv, x, y, w, h, D) {
    UI.card(cv, x, y, w, h, 'Upshifts under load', { info: INFO.shifts });
    const c1 = x + 150, c2 = x + 200, c3 = x + w - 190, c4 = x + w - 100, c5 = x + w - 20, hy = y + 58;
    ltext(cv, 'CHANGE', x + 20, hy, 13, C.dim, 'bold');
    rtext(cv, 'SHIFTS', c1, hy, 13, C.dim, 'bold');
    ltext(cv, 'AVERAGE', c2, hy, 13, C.dim, 'bold');
    rtext(cv, 'BEST 10 %', c4, hy, 13, C.dim, 'bold');
    rtext(cv, 'LAST', c5, hy, 13, C.dim, 'bold');
    const rows = D.ups.slice(0, Math.max(1, Math.floor((h - 92) / 26))), pitch = Math.min(40, (h - 92) / rows.length);
    rows.forEach((r, i) => {
        const ry = y + 92 + i * pitch;
        cv.line(x + 16, ry - pitch / 2 - 4, x + w - 16, ry - pitch / 2 - 4, 1, C.hair);
        ltext(cv, r.ch, x + 20, ry, 19, C.text, 'bold');
        rtext(cv, r.n ? String(r.n) : '--', c1, ry, 18, r.n ? C.soft : C.dim);
        if (r.avg != null) {
            rtext(cv, sec(r.avg), c3 - 10, ry, 19, C.text, 'num');
            UI.bar(cv, c2, ry - 10, Math.max(10, c3 - c2 - 84), 10, Math.min(1, r.avg / 0.5), r.avg > 0.3 ? C.amber : C.green, 'shup' + i);
        } else ltext(cv, 'not seen yet', c2, ry, 16, C.dim);
        rtext(cv, r.best != null ? sec(r.best) : '--', c4, ry, 18, r.best != null ? C.green : C.dim, 'num');
        rtext(cv, r.last != null ? sec(r.last) : '--', c5, ry, 18, r.last != null ? C.soft : C.dim, 'num');
    });
}
function shiftsKick(cv, x, y, w, h, D) {
    UI.card(cv, x, y, w, h, 'Kickdown', { info: INFO.kickdown });
    if (!D.kick.some((r) => r.n || r.held)) {
        UI.wrap(cv, 'No kickdown yet. With the oil warm, press the pedal fully from a steady speed.', 16, w - 40).slice(0, 3)
            .forEach((ln, i) => ltext(cv, ln, x + 20, y + 72 + i * 22, 16, C.dim));
        return;
    }
    const hy = y + 62;
    ltext(cv, 'MODE', x + 20, hy, 12, C.dim, 'bold');
    rtext(cv, 'AVERAGE', x + w - 170, hy, 12, C.dim, 'bold');
    rtext(cv, 'BEST', x + w - 96, hy, 12, C.dim, 'bold');
    rtext(cv, 'HELD', x + w - 20, hy, 12, C.dim, 'bold');
    const rows = D.kick.slice(0, Math.max(1, Math.floor((h - 96) / 22))), pitch = Math.min(30, (h - 96) / rows.length);
    rows.forEach((r, i) => {
        const ry = y + 94 + i * pitch, any = r.n || r.held;
        ltext(cv, r.mode, x + 20, ry, 16, any ? C.text : C.dim, 'bold', w - 230);
        rtext(cv, r.avg != null ? sec(r.avg) : '--', x + w - 170, ry, 16, r.avg != null ? C.text : C.dim, 'num');
        rtext(cv, r.best != null ? sec(r.best) : '--', x + w - 96, ry, 16, r.best != null ? C.green : C.dim, 'num');
        rtext(cv, any ? r.held + ' of ' + (r.n + r.held) : '--', x + w - 20, ry, 15, any ? C.soft : C.dim);
    });
}
function shiftsOil(cv, x, y, w, h, D, U) {
    UI.card(cv, x, y, w, h, 'By gearbox oil', { info: INFO.oilBands });
    // the bands in the driver's units: 40, 70 and 100 degrees C
    const deg = (c) => Math.round(U.temp(c)) + ' ' + U.tempU, band = [
        'under ' + deg(40), deg(40) + ' to ' + deg(70), deg(70) + ' to ' + deg(100), 'over ' + deg(100)];
    const pitch = Math.min(30, (h - 70) / D.oil.length);
    D.oil.forEach((r, i) => {
        const ry = y + 62 + i * pitch;
        ltext(cv, band[i] || r.band, x + 20, ry, 14, r.n ? C.soft : C.dim, null, w - 110);
        rtext(cv, r.avg != null ? sec(r.avg) : '--', x + w - 20, ry, 15, r.avg != null ? C.text : C.dim, 'num');
        if (r.avg != null) UI.bar(cv, x + 20, ry + 4, w - 40, 6, Math.min(1, r.avg / 0.5), r.avg > 0.3 ? C.amber : C.green, 'shoil' + i);
    });
    if (D.gearbox != null) ltext(cv, 'Now ' + deg(D.gearbox), x + 20, y + h - 12, 13, C.dim);
}
function shiftsPull(cv, x, y, w, h, D) {
    UI.card(cv, x, y, w, h, 'Pull per gear', { info: INFO.pullGrid });
    const gx = x + 40, gy = y + 58, gw = w - 56, rows = D.pull.length, cols = D.pull[0].length;
    const cw = gw / cols, chh = Math.max(4, Math.min(16, (h - 58 - 40) / rows));
    let max = 0;
    D.pull.forEach((r) => r.forEach((g) => { if (g != null && g > max) max = g; }));
    D.pull.forEach((r, gi) => {
        ltext(cv, String(gi + 1), x + 20, gy + gi * chh + chh - 3, 12, C.dim, 'bold');
        r.forEach((g, ci) => {
            const cx = gx + ci * cw, cy = gy + gi * chh;
            if (g == null || !(max > 0)) { cv.roundRect(cx + 1, cy + 1, cw - 2, chh - 2, 2, C.track); return; }
            cv.alpha(0.2 + 0.8 * g / max);
            cv.roundRect(cx + 1, cy + 1, cw - 2, chh - 2, 2, C.orange);
            cv.alpha(1);
        });
    });
    const by = gy + rows * chh + 16;
    ['2', '3', '4', '5', '6'].forEach((k, i) => cv.text(k, gx + (i * 4) * cw, by, 12, C.dim, { align: 'center', font: 'label', literal: true }));
    ltext(cv, 'x 1 000 rpm, a row per gear', gx, by + 18, 12, C.dim, null, w - 60);
}
function pageShifts(cv, m) {
    const D = m.shifts(), U = units(m);
    const lw = UI.pw(760), gap = 14, x2 = L + lw + gap, w2 = R - x2, kh = Math.round(UI.hh() * 0.47), bw = Math.floor((w2 - gap) * 0.42);
    shiftsUp(cv, L, T, lw, UI.hh(), D);
    shiftsKick(cv, x2, T, w2, kh, D);
    shiftsOil(cv, x2, T + kh + gap, bw, UI.hh() - kh - gap, D, U);
    shiftsPull(cv, x2 + bw + gap, T + kh + gap, w2 - bw - gap, UI.hh() - kh - gap, D);
}

/* ---------- Dyno ---------- */

const ORD = (g) => g + (g === 1 ? 'st' : g === 2 ? 'nd' : g === 3 ? 'rd' : 'th');
/** "5 000": rpm with a thin space every three digits, as on a dyno sheet. */
const rpmText = (r) => String(Math.round(r / 50) * 50).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function pageDyno(cv, m) {
    const U = units(m), pull = m.shownPull(), now = m.lastT || Date.now();
    // the engine unit's curve, or the one from the car's motion (T125) once the Peak power card was tapped to it
    const eng = sheet(pull), mo = m.motionSheet ? m.motionSheet(pull) : null, hasMo = !!(mo && !mo.why && eng);
    const useMo = hasMo && m.ui.dynoSrc === 'motion', sh = useMo ? mo : eng;
    const lw = UI.pw(1100);
    let baseNote = '';
    // torque and power in the driver's Torque and Power choices (T221, T245); the sheet itself works in Nm and hp
    const tq = (nm) => U.torque(nm), tqU = U.torqueU, pw = (h) => U.powerOfHp(h), pwU = U.powerU;
    if (!sh) {
        UI.card(cv, L, T, lw, UI.hh(), 'Dyno sheet', { info: INFO.dyno });
        UI.wrap(cv, 'No pull yet. In 2nd or 3rd gear, from about 2 000 rpm, go full throttle up to the shift point. Only on a closed road or strip.', 20, lw - 40)
            .forEach((ln, i) => ltext(cv, ln, L + 20, T + 110 + i * 30, 20, C.dim));
    } else {
        const xs = sh.rpm.map((r) => r / 1000);
        // a pinned baseline pull (T125, I111): drawn faint behind, worked out the same way (engine unit or motion)
        const base = m.dynoBase ? m.dynoBase() : null, isBase = !!(base && base.at === pull.at);
        const bs = base && !isBase ? (useMo ? m.motionSheet(base) : sheet(base)) : null, bsh = bs && !bs.why && bs.rpm.length > 1 ? bs : null;
        const bxs = bsh ? bsh.rpm.map((r) => r / 1000) : [];
        const lo = Math.floor(Math.min(xs[0], bxs.length ? bxs[0] : Infinity)), hi = Math.ceil(Math.max(xs[xs.length - 1], bxs.length ? bxs[bxs.length - 1] : -Infinity)), ticks = [];
        for (let k = lo; k <= hi; k++) ticks.push(k);
        let label = (useMo ? 'From the motion: ' : 'Dyno sheet: ') + (pull.at > now - 2 * 3600 * 1000 ? 'pull' : 'last pull') + ' in ' + ORD(pull.gear) + ' gear, ' + dayName(pull.at, now).replace('Today', 'today') + ' ' + clock(pull.at);
        const bl = isBase ? 'Unpin baseline' : 'Pin as baseline', bw = Math.ceil(cv.textWidth(bl, 17, { font: 'label' })) + 48;
        // the faint curves named in the label where it still clears the pin button
        const when = base ? dayName(base.at, now).replace('Today', 'today') + ' ' + clock(base.at) : '';
        const withBase = label + ', faint: ' + when;
        if (bsh && 20 + cv.textWidth(withBase, 19, { font: 'label' }) + 16 < lw - 76 - bw) label = withBase;
        const ip = sh.power.indexOf(sh.peakPower.v), it = sh.torque.indexOf(sh.peakTorque.v);
        // the gain at the peaks against the baseline, in the marks: "+12" or "-4", "same" within half a unit
        const gain = (d) => (Math.round(d) === 0 ? ' (same)' : ' (' + (d > 0 ? '+' : '') + Math.round(d) + ')');
        const gp = bsh ? gain(pw(sh.peakPower.v) - pw(bsh.peakPower.v)) : '', gt = bsh ? gain(tq(sh.peakTorque.v) - tq(bsh.peakTorque.v)) : '';
        UI.dualChart(cv, L, T, lw, UI.hh(), xs,
            { values: sh.power.map(pw), color: 'accent', unit: pwU, min: 0 },
            { values: sh.torque.map(tq), color: 'info', unit: tqU, min: 0 },
            { label: label, info: INFO.dyno, xTicks: ticks, xRange: [lo, hi], xUnit: 'x 1 000 rpm',
                behind: bsh ? [{ side: 'left', values: bsh.power.map(pw), xs: bxs }, { side: 'right', values: bsh.torque.map(tq), xs: bxs }] : [],
                marks: [{ side: 'left', i: ip, text: Math.round(pw(sh.peakPower.v)) + ' ' + pwU + ' @ ' + rpmText(sh.peakPower.rpm) + gp },
                    { side: 'right', i: it, text: Math.round(tq(sh.peakTorque.v)) + ' ' + tqU + ' @ ' + rpmText(sh.peakTorque.rpm) + gt }] });
        // pin this pull as the baseline, or unpin it; the faint curves are named under the button
        if (m.togglePin) UI.button(cv, L + lw - 76 - bw, T + 14, bl, () => m.togglePin(pull), { key: 'dlpin' });
        baseNote = isBase ? 'This pull is the baseline: the next ones are drawn over it, their gain at the peaks in brackets.'
            : bsh ? 'Faint: the baseline, ' + ORD(base.gear) + ' gear ' + when + '. In brackets: the gain at the peaks.'
                : base ? 'The baseline of ' + when + ' cannot be drawn on this sheet.' : '';
    }
    // the right column reads like a dyno screen (owner, 2026-11-26 23:53): what the engine does now (gear, rpm, torque,
    // power in hp and kW), then the peaks of the pull with the rpm they came at, in both units
    const x = L + lw + 14, w = R - x, gap = 12, ch = Math.floor((UI.hh() - 2 * gap) / 3);
    const v = m.v || {}, liveTq = isNum(v.torque) ? v.torque : null, liveRpm = isNum(v.rpm) ? v.rpm : null;
    const liveHp = liveTq != null && liveRpm != null ? Math.max(0, hpOf(liveTq, liveRpm)) : null;
    UI.card(cv, x, T, w, ch, 'Now', { info: INFO.dyno });
    const cell = (cx, label, val, unit, col) => {
        ltext(cv, label, cx, T + 56, 14, C.dim, 'bold');
        const tw = cv.text(val == null ? '--' : String(val), cx, T + 96, 30, val == null ? C.dim : col, { font: 'num', literal: true });
        if (unit && val != null) ltext(cv, unit, cx + tw + 6, T + 96, 15, C.dim);
    };
    const cw = Math.floor((w - 40) / 4);
    cell(x + 20, v.gearGuessed ? 'GEAR, EST.' : 'GEAR', isNum(v.gear) && v.gear > 0 ? v.gear : null, '', C.text);
    cell(x + 20 + cw, 'RPM', liveRpm != null ? Math.round(liveRpm) : null, '', C.text);
    cell(x + 20 + 2 * cw, 'TORQUE', liveTq != null ? Math.round(tq(liveTq)) : null, tqU, C.blue);
    cell(x + 20 + 3 * cw, 'POWER', liveHp != null ? Math.round(pw(liveHp)) : null, pwU, C.accent);
    if (liveHp != null) ltext(cv, U.otherPower(liveHp), x + 20 + 3 * cw, T + 118, 14, C.dim);
    // how to make a pull, where there is room for it (the full screen on the car has it)
    // with a baseline pinned (T125), what the faint curves are takes its place
    const howLines = ch >= 170 ? UI.wrap(cv, baseNote || 'How: 2nd or 3rd gear, from about 2 000 rpm, full throttle to the shift point, only on a closed road.', 14, w - 40) : [];
    // only where it clears the kW line under the cells
    if (ch - 16 - (howLines.length - 1) * 18 - 14 > 124) howLines.forEach((ln, i, all) => ltext(cv, ln, x + 20, T + ch - 16 - (all.length - 1 - i) * 18, 14, C.dim));
    const corr = sh && sh.corrected ? 'corrected, ' : '';
    // with a curve from the motion: a tap switches the sheet between the two; where they part, the engine's figure is off
    const flip = hasMo ? () => { m.ui.dynoSrc = useMo ? 'engine' : 'motion'; } : null;
    const off = hasMo ? Math.round((mo.peakPower.v / eng.peakPower.v - 1) * 100) : null;
    const powSub = !sh ? 'at the engine, estimated'
        : useMo ? Math.round(pw(mo.peakWheel.v)) + ' ' + pwU + ' at the wheels, ' + (off === 0 ? 'as the engine unit' : Math.abs(off) + ' % ' + (off > 0 ? 'over' : 'under') + ' it') + ', tap: engine unit'
            : U.otherPower(sh.peakPower.v) + ' at ' + rpmText(sh.peakPower.rpm) + ' rpm, ' + corr + (hasMo ? 'motion ' + Math.round(pw(mo.peakPower.v)) + ' ' + pwU + ', tap' : 'est.');
    UI.stat(cv, x, T + ch + gap, w, ch, { label: useMo ? 'Peak power, motion' : 'Peak power', value: sh ? pw(sh.peakPower.v) : null, decimals: 0, unit: pwU,
        sub: powSub, color: 'accent', info: INFO.peakPower, go: flip });
    UI.stat(cv, x, T + 2 * (ch + gap), w, ch, { label: 'Peak torque', value: sh ? tq(sh.peakTorque.v) : null, decimals: 0, unit: tqU,
        sub: sh ? U.otherTorque(sh.peakTorque.v) + ' at ' + rpmText(sh.peakTorque.rpm) + ' rpm' : 'from the engine unit', color: 'info', info: INFO.peakTorque, go: flip });
}

/* ---------- Correction ---------- */

function airChart(cv, m, x, y, w, h, info) {
    const U = units(m), last = m.log().last, lastRun = !!(last && last.trace && last.trace.length > 2);
    let series, xl;
    if (lastRun) {
        const rl = runLabels(last.trace[last.trace.length - 1][0]);
        series = [
            { name: 'outside', color: 'info', values: traceOver(last, 'outside', rl.end).map(U.temp) },
            { name: 'after filter', color: 'ok', values: traceOver(last, 'intake', rl.end).map(U.temp) },
            { name: 'before throttle', color: 'warm', values: traceOver(last, 'charge', rl.end).map(U.temp) },
        ];
        xl = rl.labels;
    } else {
        series = [
            { name: 'outside', color: 'info', values: m.h1.outside.map(U.temp) },
            { name: 'after filter', color: 'ok', values: m.h1.intake.map(U.temp) },
            { name: 'before throttle', color: 'warm', values: m.h1.charge.map(U.temp) },
        ];
        xl = ['-60 s', '-45 s', '-30 s', '-15 s', 'now'];
    }
    const key = { outside: 'outside', 'after filter': 'intake', 'before throttle': 'charge' };
    series = series.filter((sr) => m.has(key[sr.name]));
    UI.chart(cv, x, y, w, h, series, { label: last ? 'Air temperatures over the last run' : 'Air temperatures, last minute', yTicks: 3, yUnit: U.tempU,
        xLabels: xl, legend: 'right', note: series.length > 1 ? 'gaps: engine bay heat and intercooler heat soak' : '', info: info, fill: false,
        minSpan: U.tempSpan, seq: lastRun ? null : m.seq1, slots: lastRun ? null : 60, every: 1000 });
}
function pageCorrection(cv, m) {
    const v = m.v, U = units(m), h = m.h1, ch = Math.round(UI.hh() * 0.46);
    const gapOut = isNum(v.intake) && isNum(v.outside) ? v.intake - v.outside : null;
    const gapCh = isNum(v.charge) && isNum(v.outside) ? v.charge - v.outside : null;
    const vs = (g) => (isNum(g) ? ', ' + signed(U.dtemp(g), 0) + ' vs outside' : '');
    // only the cards this car reports; the correction card needs the intake air and the outside pressure
    const cards = [
        ['outside', { label: 'Outside air', value: U.temp(v.outside), decimals: 0, unit: U.tempU, sub: 'mirror sensor, reference', color: 'info', history: h.outside.map(U.temp), minSpan: U.tempSpan, info: INFO.outside }],
        ['intake', { label: 'Intake air', value: U.temp(v.intake), decimals: 0, unit: U.tempU, sub: 'after filter' + vs(gapOut), color: 'ok', history: h.intake.map(U.temp), minSpan: U.tempSpan, info: INFO.intake }],
        ['charge', { label: 'Charge air', value: U.temp(v.charge), decimals: 0, unit: U.tempU, sub: 'before throttle' + vs(gapCh), color: 'warm', history: h.charge.map(U.temp), minSpan: U.tempSpan, info: INFO.charge }],
        ['kPa', { label: 'Ambient pressure', value: U.baro(v.kPa), decimals: U.baroD, unit: U.baroU, sub: 'from the engine unit', color: C.text, history: h.kPa.map(U.baro), minSpan: U.baroSpan, info: INFO.ambient }],
    ].filter((c) => m.has(c[0])).map(oldMark(m));
    const corr = m.has('intake') && m.has('kPa'), n = cards.length + (corr ? 1 : 0), gap = 14, cw = (CW - (n - 1) * gap) / Math.max(1, n);
    cards.forEach((g, i) => UI.stat(cv, L + i * (cw + gap), T, cw, ch, Object.assign({ seq: m.seq1 }, g)));
    if (corr) {
        // the correction factor now
        const x = L + cards.length * (cw + gap), cf = M.sae(v.intake, v.kPa), da = M.densityAltitude(v.intake, v.kPa);
        UI.card(cv, x, T, R - x, ch, 'Correction', { info: INFO.correction });
        const f = isNum(cf) ? UI.glide('dlcf', cf) : null;
        cv.text(isNum(f) ? 'x ' + f.toFixed(3) : '--', x + 20, T + 92, 46, isNum(f) ? C.text : C.dim, { font: 'num', literal: true });
        ltext(cv, 'SAE J1349', x + 20, T + 120, 16, C.dim);
        ltext(cv, isNum(da) ? 'density alt. ' + (U.imp ? Math.round(da * 3.28084) + ' ft' : Math.round(da) + ' m') : 'density alt. --', x + 20, T + 144, 16, C.dim);
        ltext(cv, M.airWords(cf), x + 20, T + 167, 15, isNum(cf) && Math.abs(cf - 1) > 0.003 ? C.amber : C.green);
    }
    airChart(cv, m, L, T + ch + 14, CW, UI.hh() - ch - 14, INFO.airChart);
}

/* ---------- Boost ---------- */

/** The wastegate's colour in the card and the chart (a fixed data colour, never the accent). */
const WG_COL = C.green;

/**
 * The samples the wastegate story is told from: the last run's trace when it has the wastegate, else the last minute.
 * { pairs: [[boost, wastegate], ...], from: 'last run' | 'last minute', target }
 */
function wastegateSamples(m) {
    const last = m.log().last, h = m.h1;
    const wg = column(last, 'wastegate');
    if (wg.some(isNum)) {
        const b = column(last, 'boost');
        return { pairs: b.map((x, i) => [x, wg[i]]), from: 'last run', target: isNum(last.boostTarget) ? last.boostTarget : m.boostTarget() };
    }
    return { pairs: h.boost.map((x, i) => [x, h.wastegate[i]]), from: 'last minute', target: isNum(m.v.boostTarget) ? m.v.boostTarget : m.boostTarget() };
}

/** The Wastegate card: the position now, closed / open in words, and when it opens and closes from the live data. */
function wastegateCard(cv, m, x, y, w, h) {
    const v = m.v, U = units(m);
    UI.card(cv, x, y, w, h, 'Wastegate', { info: INFO.wastegate });
    const pos = isNum(v.wastegate) ? UI.glide('dlwg', v.wastegate) : null;
    const vw = cv.text(isNum(pos) ? String(Math.round(pos)) : '--', x + 20, y + 80, 48, isNum(pos) ? C.text : C.dim, { font: 'num', literal: true });
    ltext(cv, '% open', x + 28 + vw, y + 76, 18, C.dim);
    cv.text(M.wastegateState(v.wastegate), x + w - 20, y + 76, 17, isNum(v.wastegate) ? WG_COL : C.dim, { font: 'bold', align: 'right', literal: true });
    if (m.has('wastegate2')) {
        // two turbos, each with its wastegate: bank 1 and bank 2, a bar each
        UI.bar(cv, x + 20, y + 88, w - 40, 8, isNum(v.wastegate) ? v.wastegate / 100 : 0, WG_COL, 'dlwg' + Math.round(x));
        UI.bar(cv, x + 20, y + 102, w - 40, 8, isNum(v.wastegate2) ? v.wastegate2 / 100 : 0, WG_COL, 'dlwg2' + Math.round(x));
    } else UI.bar(cv, x + 20, y + 94, w - 40, 10, isNum(v.wastegate) ? v.wastegate / 100 : 0, WG_COL, 'dlwg' + Math.round(x));
    const sm = wastegateSamples(m);
    ltext(cv, 'closed', x + 20, y + 122, 12, C.dim);
    cv.text(m.has('wastegate2') ? 'bank 1, bank 2 ' + (isNum(v.wastegate2) ? Math.round(v.wastegate2) + ' %' : '--') : isNum(v.wgDuty) ? 'actuator ' + Math.round(v.wgDuty) + ' %' : sm.from, x + w / 2, y + 122, 12, C.dim, { align: 'center', literal: true });
    cv.text('open', x + w - 20, y + 122, 12, C.dim, { align: 'right', literal: true });
    const story = M.wastegateStory(sm.pairs, sm.target);
    // a run starts at the launch: how it sits at idle comes from the last minute
    if (story.idle === null && sm.from === 'last run') story.idle = M.wastegateStory(m.h1.boost.map((b, i) => [b, m.h1.wastegate[i]])).idle;
    const st = M.wastegateWords(story, (b) => fix(U.press(b), U.pressD) + ' ' + U.pressU);
    const col = st.level === 'warm' ? C.amber : st.level === 'dim' ? C.dim : C.soft;
    let size = 15, step = 21, lines = UI.wrap(cv, st.text, size, w - 40, 'label');
    if (lines.length > 2) { size = 13; step = 17; lines = UI.wrap(cv, st.text, size, w - 40, 'label'); }
    const y0 = lines.length > 2 ? y + 142 : y + 148;
    lines.forEach((ln, i) => ltext(cv, ln, x + 20, y0 + i * step, size, col));
}

function pageBoost(cv, m) {
    const v = m.v, U = units(m), h = m.h1, wg = m.has('wastegate'), n = wg ? 5 : 4;
    const ch = Math.round(UI.hh() * 0.46), last = m.log().last, gap = 16, cw = Math.floor((CW - (n - 1) * gap) / n);
    const target = m.boostTarget();
    const cards = [
        { label: m.has('boost2') ? 'Boost, bank 1' : 'Boost', value: U.press(v.boost), decimals: U.pressD, unit: U.pressU,
            subColor: isNum(v.banksApart) ? 'warm' : null,
            sub: isNum(v.banksApart) ? 'bank 2 is ' + fix(U.press(Math.abs(v.banksApart)), U.pressD) + ' ' + U.pressU + (v.banksApart < 0 ? ' lower' : ' higher') : m.has('boost2') ? 'bank 2 ' + (isNum(v.boost2) ? fix(U.press(v.boost2), U.pressD) + ' ' + U.pressU : '--') : m.car().turbos === 2 ? 'two turbos, one manifold' : 'manifold minus outside', color: 'accent', history: h.boost.map(U.press), minSpan: U.pressSpan, info: INFO.boost },
        { label: 'Manifold pressure', value: U.press(v.manifold), decimals: U.pressD, unit: U.pressU + ' abs', sub: 'what the engine gets', color: C.text, history: h.manifold.map(U.press), minSpan: U.pressSpan, info: INFO.manifold },
        { label: 'Outside pressure', value: U.press(v.ambient), decimals: U.pressD, unit: U.pressU + ' abs', sub: 'weather and altitude', color: 'info', history: h.ambient.map(U.press), minSpan: U.pressSpan, info: INFO.ambient },
    ];
    cards.forEach((g, i) => UI.stat(cv, L + i * (cw + gap), T, cw, ch, Object.assign({ seq: m.seq1 }, g)));
    const x = L + 3 * (cw + gap), tpw = wg ? cw : R - x;
    UI.card(cv, x, T, tpw, ch, 'Target and peak', { info: INFO.targetPeak });
    const tw = cv.text(fix(U.press(target), U.pressD), x + 20, T + 92, 46, C.text, { font: 'num', literal: true });
    ltext(cv, U.pressU + ' target', x + 40 + tw, T + 88, 18, C.dim);
    const peak = last ? last.boostPeak : null, reach = last ? M.timeToTarget(last.trace, target, 2) : null;
    ltext(cv, 'peak last run ' + (isNum(peak) ? fix(U.press(peak), U.pressD) + ' ' + U.pressU : '--'), x + 20, T + 130, 18, C.text);
    ltext(cv, !last ? 'no run yet' : isNum(reach) ? 'reached target in ' + reach.toFixed(1) + ' s' : 'did not reach the target', x + 20, T + 158, 17, !last ? C.dim : isNum(reach) ? C.green : C.amber);
    if (wg) wastegateCard(cv, m, L + 4 * (cw + gap), T, R - (L + 4 * (cw + gap)), ch);
    // pressure over the last run, else the last minute; the wastegate on its own axis on the right (0 to 100 %)
    let series, xl, label;
    const lastRun = !!(last && last.trace && last.trace.length > 2);
    if (lastRun) {
        const rl = runLabels(last.trace[last.trace.length - 1][0]);
        series = [
            { name: 'manifold (abs)', color: C.text, values: traceOver(last, 'manifold', rl.end).map(U.press) },
            { name: 'outside (abs)', color: 'info', values: traceOver(last, 'ambient', rl.end).map(U.press) },
            { name: 'boost', color: 'accent', values: traceOver(last, 'boost', rl.end).map(U.press) },
        ];
        if (m.has('boost2') && column(last, 'boost2').some(isNum)) series.push({ name: 'boost bank 2', color: 'warm', values: traceOver(last, 'boost2', rl.end).map(U.press) });
        if (wg && column(last, 'wastegate').some(isNum)) series.push({ name: 'wastegate (%)', color: WG_COL, axis: 'right', values: traceOver(last, 'wastegate', rl.end) });
        xl = rl.labels; label = 'Pressure over the last run';
    } else {
        series = [
            { name: 'manifold (abs)', color: C.text, values: h.manifold.map(U.press) },
            { name: 'outside (abs)', color: 'info', values: h.ambient.map(U.press) },
            { name: 'boost', color: 'accent', values: h.boost.map(U.press) },
        ];
        if (m.has('boost2')) series.push({ name: 'boost bank 2', color: 'warm', values: h.boost2.map(U.press) });
        if (wg) series.push({ name: 'wastegate (%)', color: WG_COL, axis: 'right', values: h.wastegate });
        xl = ['-60 s', '-45 s', '-30 s', '-15 s', 'now']; label = 'Pressure, last minute';
    }
    // two banks: their two boost lines in place of the manifold (its card is above), so the legend keeps four lines
    if (m.has('boost2')) { series = series.filter((q) => q.name !== 'manifold (abs)'); series.forEach((q) => { if (q.name === 'boost') q.name = 'boost bank 1'; }); }
    const withWg = series.some((q) => q.axis === 'right');
    UI.chart(cv, L, T + ch + 14, CW, UI.hh() - ch - 14, series, { label: withWg ? label + ' and the wastegate' : label, yTicks: 4, yUnit: U.pressU, xLabels: xl, legend: 'right',
        note: withWg ? null : 'boost = manifold minus outside', info: withWg ? INFO.pressureWgChart : INFO.pressureChart, fill: false,
        minSpan: U.pressSpan, seq: lastRun ? null : m.seq1, slots: lastRun ? null : 60, every: 1000,
        right: withWg ? { min: 0, max: 100, unit: '%', color: WG_COL } : null });
}

/* ---------- Tyres ---------- */

function tyreColour(p, target) {
    if (!isNum(p)) return C.dim;
    const d = Math.abs(p - target);
    return p < 1.6 || d > 0.3 ? C.red : d > 0.1 ? C.amber : C.green;
}
function pageTyres(cv, m) {
    const U = units(m), ty = m.v.tyres || { p: {}, t: {} }, p = ty.p || {}, tt = ty.t || {}, target = m.setting('tyreTarget');
    // left: the car from above, each tyre's pressure and temperature
    const lw = UI.pw(700);
    UI.card(cv, L, T, lw, UI.hh(), 'Tyres now', { info: INFO.tyresNow });
    const cx = L + lw / 2, cy = T + Math.round(UI.hh() / 2) + 8;
    const ck = Math.min(1.5, (UI.hh() - 60) / 310);
    const WH = [['FL', -1, -1], ['FR', 1, -1], ['RL', -1, 1], ['RR', 1, 1]], cols = {};
    WH.forEach((w) => { cols[w[0]] = tyreColour(p[w[0]], target); });
    UI.carWithTyres(cv, cx, cy, ck, cols);
    WH.forEach((w) => {
        const k = w[0], wy = cy + w[2] * 92 * ck;
        const tx = cx + w[1] * 112 * ck, al = w[1] < 0 ? 'right' : 'left';
        const pv = isNum(p[k]) ? UI.glide('dlty|' + k, U.press(p[k])) : null;
        cv.text(isNum(pv) ? pv.toFixed(U.pressD) + ' ' + U.pressU : '--', tx, wy - 2, 28, C.text, { align: al, font: 'bold', literal: true });
        cv.text((m.has('tyreTemp') ? (isNum(tt[k]) ? Math.round(U.temp(tt[k])) + ' ' + U.tempU : '--') + '  ' : '') + k, tx, wy + 26, 16, C.dim, { align: al, literal: true });
    });
    // right top: cold to hot this session
    const x = L + lw + 14, w = R - x, ch = Math.round(UI.hh() * 0.47);
    UI.card(cv, x, T, w, ch, 'Cold to hot, this session', { info: INFO.coldHot });
    const cold = m.cold || {};
    M.WHEELS.forEach((k, i) => {
        const ry = T + 65 + i * 30;
        ltext(cv, k, x + 20, ry + 6, 16, C.dim, 'bold');
        UI.bar(cv, x + 70, ry - 5, w - 290, 12, isNum(p[k]) ? (p[k] - 1) / 2 : 0, tyreColour(p[k], target), 'dlcold' + k);
        rtext(cv, isNum(cold[k]) && isNum(p[k]) ? fix(U.press(cold[k]), U.pressD) + ' > ' + fix(U.press(p[k]), U.pressD) : '--', x + w - 20, ry + 6, 17, C.text);
    });
    // right bottom: the note
    const ny = T + ch + 14;
    UI.card(cv, x, ny, w, UI.bottom() - ny, 'Note', { info: INFO.tyreNote });
    const note = M.tyreNote(p);
    ltext(cv, note.text, x + 20, ny + 72, 21, note.odd ? C.amber : C.green);
    UI.wrap(cv, 'Target from your Settings: ' + fix(U.press(target), U.pressD) + ' ' + U.pressU + ' hot. The car sends ' + (m.has('tyreTemp') ? 'pressure and temperature' : 'the pressure') + ' from its tyre sensors (TPMS), about once a minute.', 17, w - 40)
        .forEach((ln, i) => ltext(cv, ln, x + 20, ny + 112 + i * 25, 17, C.dim));
}

/* ---------- Steering (T278, I209): the steering wheel, the front wheels, the turn against the steering, sideways g ---------- */

const RAD = Math.PI / 180;
function pageSteering(cv, m, t) {
    const s = m.steerNow || { wheel: null, road: null, ratio: 15.5, learned: false, ready: false, turn: null, asked: null, how: null, g: null };
    const pk = m.steerPeak || { left: 0, right: 0, turn: 0 };
    const lw = UI.pw(700), hh = UI.hh(), cx = L + lw / 2;
    UI.card(cv, L, T, lw, hh, 'Steering wheel', { info: INFO.steerWheel });
    // the wheel, turned as the driver has it (+ left: turned to the left, counter-clockwise on the screen), below the numbers
    const rr = Math.max(40, Math.min(lw * 0.2, (hh - 220) / 2)), cy = T + 150 + rr, a = isNum(s.wheel) ? UI.glide('dlstw', s.wheel) : 0;
    const rot = (deg, r) => ({ x: cx + r * Math.sin((-a + deg) * RAD), y: cy - r * Math.cos((-a + deg) * RAD) });
    const ring = isNum(s.wheel) ? C.soft : C.dim;
    cv.arc(cx, cy, rr - 5, rr + 5, 0, 360, ring);
    [90, 270, 180].forEach((d) => { const p = rot(d, rr - 4), q = rot(d, 18); cv.line(q.x, q.y, p.x, p.y, 6, ring); });
    cv.circle(cx, cy, 20, ring);
    const top = rot(0, rr); cv.circle(top.x, top.y, 7, C.accent);      // the top of the wheel
    cv.text(isNum(s.wheel) ? Math.abs(Math.round(s.wheel)) + '°' : '--', L + 24, T + 92, 52, C.text, { font: 'num', literal: true });
    ltext(cv, !isNum(s.wheel) ? 'the car sends no steering angle' : Math.abs(s.wheel) < 2 ? 'straight' : (s.wheel > 0 ? 'left' : 'right'), L + 24, T + 124, 18, C.dim, 'label', lw * 0.4);
    rtext(cv, isNum(s.road) ? Math.abs(s.road).toFixed(1) + '°' : '--', L + lw - 24, T + 92, 36, C.text, 'bold');
    rtext(cv, 'front wheels', L + lw - 24, T + 124, 18, C.dim, 'label');
    // the EPS's own pinion angle as a second source (T745), only while it gives one; not confirmed on a car of ours
    const ep = !m.isDemo() && m.eps ? m.eps.view() : null;
    if (ep && isNum(ep.deg)) ltext(cv, 'EPS pinion ' + Math.abs(ep.deg).toFixed(0) + '°, not confirmed', L + 24, T + 148, 15, C.dim, 'label', lw * 0.6);
    cv.text('ratio 1:' + s.ratio.toFixed(1) + (s.learned ? ', learned on this car' : ', usual for a BMW until learned in gentle corners'),
        cx, T + hh - 14, 15, C.dim, { font: 'label', align: 'center', literal: true });
    // right top: how fast the car turns against what the steering asks for
    const x = L + lw + 14, w = R - x, h1 = Math.round(hh * 0.5);
    UI.card(cv, x, T, w, h1, 'Turn rate', { info: INFO.steerTurn });
    const col = s.how === 'understeer' ? C.amber : s.how === 'oversteer' ? C.red : s.how ? C.green : C.dim;
    const tw = cv.text(isNum(s.turn) ? Math.abs(s.turn).toFixed(1) : '--', x + 20, T + 92, 44, C.text, { font: 'num', literal: true });
    cv.text('°/s', x + 30 + tw, T + 90, 20, C.dim, { font: 'label', literal: true });
    ltext(cv, isNum(s.asked) && isNum(s.turn) ? 'the steering asks ' + Math.abs(s.asked).toFixed(1) + ' °/s' : s.ready ? 'drive to see it' : 'learning the car in a few gentle corners', x + 20, T + 124, 17, C.dim, 'label', w - 40);
    ltext(cv, s.how === 'understeer' ? 'Understeer: turns less than steered' : s.how === 'oversteer' ? 'Oversteer: turns more than steered'
        : s.how ? 'Turns as steered' : '--', x + 20, T + h1 - 26, 22, col, 'bold', w - 40);
    // right bottom: the sideways g, and the peaks of this start
    const y2 = T + h1 + 14, h2 = UI.bottom() - y2;
    UI.card(cv, x, y2, w, h2, 'Sideways g', { info: INFO.steerG });
    cv.text(isNum(s.g) ? Math.abs(s.g).toFixed(2) : '--', x + 20, y2 + 92, 44, C.text, { font: 'num', literal: true });
    rtext(cv, isNum(s.g) && Math.abs(s.g) >= 0.02 ? (s.g > 0 ? 'to the left' : 'to the right') : 'g', x + w - 20, y2 + 88, 18, C.dim, 'label');
    ltext(cv, 'Highest this start: left ' + pk.left.toFixed(2) + ' g, right ' + pk.right.toFixed(2) + ' g, turn ' + pk.turn.toFixed(0) + ' °/s', x + 20, y2 + h2 - 26, 16, C.dim, 'label', w - 40);
}

/* ---------- Incline (T447, I394): pitch and roll from the airbag unit's sensor, reads only (incline.js) ---------- */

const IN = require('./incline');
function inclineNow(m, t) {
    if (m.isDemo()) return { has: true, pitch: 6 * Math.sin(t * 0.5), roll: 4 * Math.sin(t * 0.37), old: false, zero: null, why: null, demo: true };
    return m.incline ? m.incline.view() : { has: null, pitch: null, roll: null, old: false, zero: null, why: null };
}
function pageIncline(cv, m, t) {
    const v = inclineNow(m, t), hw = Math.round((CW - 14) / 2), ch = UI.hh() - 120, by = T + ch + 14;
    const col = v.old ? C.dim : C.text;
    [['Pitch', 'side', v.pitch, INFO.inclinePitch], ['Roll', 'rear', v.roll, INFO.inclineRoll]].forEach((c, i) => {
        const x = L + i * (hw + 14), ok = isNum(c[2]);
        UI.card(cv, x, T, hw, ch, c[0], { info: c[3] });
        const k = Math.min(1.3, (hw - 60) / 360, (ch - 150) / 150);
        ART.tiltCar(cv, x + hw / 2, T + ch - 70, k, ok ? c[2] : 0, c[1]);
        cv.text(ok ? (c[2] > 0 ? '+' : '') + c[2].toFixed(1) + '°' : '--', x + 24, T + 92, 52, col, { font: 'num', literal: true });
        const word = !ok ? (m.isDemo() ? '' : v.why || 'reading') : Math.abs(c[2]) < 0.5 ? 'level'
            : c[1] === 'side' ? (c[2] > 0 ? 'nose up, ' : 'nose down, ') + Math.abs(IN.grade(c[2])).toFixed(0) + ' %'
            : c[2] > 0 ? 'right side down' : 'left side down';
        ltext(cv, word + (v.old ? ' (old)' : ''), x + 24, T + 124, 18, C.dim, 'label', hw - 48);
    });
    // below: the zero and where it comes from
    UI.card(cv, L, by, CW, UI.bottom() - by, null);
    const zx = L + 20, zy = by + Math.round((UI.bottom() - by - 52) / 2);
    const zw = UI.button(cv, zx, zy, 'Zero here', () => { const r = m.incline ? m.incline.zero() : 'Not on this car'; m.ui.incMsg = r || 'Zero set: this ground reads 0 now'; },
        { key: 'dlinczero', disabled: !!v.demo || v.pitch === null });
    let x2 = zx + zw + 14;
    if (v.zero) x2 += UI.button(cv, x2, zy, 'Clear zero', () => { m.incline.clearZero(); m.ui.incMsg = 'Zero cleared'; }, { key: 'dlincclear' }) + 14;
    ltext(cv, m.ui.incMsg || (v.demo ? 'Demo: a car on a hump and a camber.' : 'From the airbag unit\'s sensor while this page is open; nothing over ' + IN.MAX_KMH + ' km/h. Not checked on a car of ours yet.'),
        x2 + 6, zy + 33, 17, C.dim, 'label', R - x2 - 26);
}

/* ---------- xDrive (owner 2026-12-10): the drivetrain, only on a car whose transfer case answers (xdview.js) ---------- */

const XV = require('./xdview');
/** The xDrive page's values: the car's (xdview.js and the wheels), or the demo's. */
function xdNow(m) {
    if (m.isDemo()) return { has: true, vtg: '0F2A10', dsc: '0F2850', state: 'normal' };
    return m.xdv ? m.xdv.view() : { has: null, vtg: null, dsc: null, state: null };
}
function pageXdrive(cv, m, t) {
    const U = units(m), v = m.v, x0 = xdNow(m), on = x0.state === 'normal', off = x0.state === 'off';
    // the car's wheel speeds, or the brake unit's own when the car sends none (T449)
    const fromDsc = !v.wheels && !!x0.wheels, wh = v.wheels || x0.wheels || null, ax = XV.axles(wh, v.speed);
    const weak = x0.weak || [], braking = x0.braking || [];
    // left: the drivetrain from above: the engine and gearbox, the rear axle always driven, the front axle through the
    // transfer case while xDrive is normal; each wheel's speed at its corner
    const lw = UI.pw(700);
    UI.card(cv, L, T, lw, UI.hh(), 'Drivetrain', { info: INFO.xdriveTrain });
    const cx = L + lw / 2, cy = T + Math.round(UI.hh() / 2) + 10, k = Math.min(1.25, (UI.hh() - 70) / 320);
    UI.carTop(cv, cx, cy, k);
    const fy = cy - 98 * k, ry = cy + 96 * k, tc = cy - 10 * k, half = 66 * k;
    const live = C.accent, dim = UI.withAlpha(C.soft, 0.45), pulse = 0.65 + 0.35 * Math.sin(t * 4);
    const front = on ? UI.withAlpha(live, pulse) : off ? UI.withAlpha(C.red, 0.7) : dim;
    // the rear: prop shaft from the transfer case, the rear axle
    cv.line(cx, tc, cx, ry, 8 * k, UI.withAlpha(live, pulse));
    cv.line(cx - half, ry, cx + half, ry, 8 * k, UI.withAlpha(live, pulse));
    // the front: the shaft forward from the transfer case, the front axle
    cv.line(cx, tc, cx, fy, 7 * k, front);
    cv.line(cx - half, fy, cx + half, fy, 7 * k, front);
    // the transfer case
    cv.roundRect(cx - 16 * k, tc - 12 * k, 32 * k, 24 * k, 6 * k, on ? C.accent : off ? C.red : dim);
    const big = 26;
    M.WHEELS.forEach((w, i) => {
        const left = i % 2 === 0, wy = i < 2 ? fy : ry, tx = left ? cx - half - 36 * k : cx + half + 36 * k;
        const ws = wh && isNum(wh[w]) ? Math.round(UI.glide('dlxdw|' + w, U.speed(wh[w]))) : null;
        // a weak sensor (the brake unit's quality 10 to 50 %) is drawn dim; the car braking this wheel by itself in red
        const brk = braking.indexOf(w) >= 0, col = brk ? C.red : weak.indexOf(w) >= 0 ? C.dim : C.strong;
        cv.text(ws === null ? '--' : String(ws), tx, wy + 9, big, col, { font: 'bold', align: left ? 'right' : 'left', literal: true });
        cv.text(brk ? w + ' braked' : weak.indexOf(w) >= 0 ? w + ' weak' : w, tx, wy + 32, 15, brk ? C.red : C.dim, { font: 'label', align: left ? 'right' : 'left', literal: true });
    });
    // the car's own torque split (T121), only when the car sends it valid: the share at each axle
    const rs = m.isDemo() ? (on ? 62 : 100) : isNum(v.rearShare) ? v.rearShare : null;
    if (rs !== null) {
        cv.text(Math.round(100 - rs) + ' %', cx, fy - 14 * k, 20, C.strong, { font: 'bold', align: 'center', literal: true });
        cv.text(Math.round(rs) + ' %', cx, ry + 30 * k, 20, C.strong, { font: 'bold', align: 'center', literal: true });
    }
    // no split from the car: the transfer case's front axle torque (T318), in Nm only: the whole drive torque is not
    // known (a plug-in hybrid's motor), so no %; an open clutch sends it all to the rear
    const fnm = rs === null && isNum(x0.front) ? x0.front : null;
    if (fnm !== null) {
        cv.text(x0.frontOpen ? 'clutch open' : Math.round(U.torque(fnm)) + ' ' + U.torqueU, cx, fy - 14 * k, 20, x0.frontOpen ? C.dim : C.strong, { font: 'bold', align: 'center', literal: true });
        if (x0.frontOpen) cv.text('all to the rear', cx, ry + 30 * k, 20, C.strong, { font: 'bold', align: 'center', literal: true });
        // with a known gear and the engine's torque: the share at the rear as an estimate (T745), never on a hybrid
        else {
            const car = m.car ? m.car() : null;
            const est = XVM.splitEstimate(fnm, v.torque, v.gearGuessed ? null : v.gear, !!(car && car.hybrid));
            if (est !== null) cv.text('about ' + est + ' % rear, est.', cx, ry + 30 * k, 18, C.dim, { font: 'bold', align: 'center', literal: true });
        }
    }
    // the caption: the most important part first, a part that does not fit the card is left off
    const cap = [wh ? U.speedU + ', each wheel' + (fromDsc ? ' from the brake unit' : '') : 'wheel speeds come once the car drives'];
    if (braking.length) cap.push('red: the car brakes it by itself');
    if (rs !== null) cap.push('% of the torque to each axle, as the car says');
    else if (fnm !== null) cap.push('torque to the front axle, as the transfer case says');
    while (cap.length > 1 && cv.textWidth(cap.join('; '), 15) > lw - 40) cap.pop();
    cv.text(cap.join('; '), cx, T + UI.hh() - 14, 15, C.dim, { font: 'label', align: 'center', literal: true });
    // right top: xDrive's state as the DSC says it
    const x = L + lw + 14, w = R - x, h1 = Math.round(UI.hh() * 0.33);
    UI.card(cv, x, T, w, h1, 'State of xDrive', { info: INFO.xdriveState });
    cv.text(on ? 'Normal' : off ? 'Off' : '--', x + 20, T + 86, 44, on ? C.green : off ? C.red : C.dim, { font: 'bold', literal: true });
    // the mode as the car sends it (T121), red when the car says xDrive is derated or off
    const awd = m.isDemo() ? { mode: '4WD', derated: false } : v.awd || null;
    if (awd) cv.text((awd.mode || 'xDrive') + (awd.derated ? ' derated' : ''), x + w - 20, T + 86, 22, awd.derated ? C.red : C.strong, { font: 'bold', align: 'right', literal: true });
    ltext(cv, on ? 'all four wheels can be driven' : off ? 'rear-wheel drive until it is back' : 'asking the DSC', x + 20, T + 116, 17, C.dim, 'label', w - 40);
    // right middle: the axles
    const y2 = T + h1 + 14, h2 = Math.round(UI.hh() * 0.26);
    UI.card(cv, x, y2, w, h2, 'Front and rear axle', { info: INFO.xdriveAxles });
    if (ax) {
        const d = U.speed(ax.diff), dd = Math.abs(d) < 0.5 ? 'the same' : (d > 0 ? '+' : '') + d.toFixed(1) + ' ' + U.speedU;
        ltext(cv, 'Front ' + Math.round(U.speed(ax.front)) + ' ' + U.speedU + ', rear ' + Math.round(U.speed(ax.rear)) + ' ' + U.speedU, x + 20, y2 + 60, 20, C.text, 'label', w - 40);
        ltext(cv, 'Front minus rear: ' + dd, x + 20, y2 + 88, 18, C.dim, 'label', w - 40);
    } else {
        ltext(cv, 'Shown while the car drives over ' + Math.round(U.speed(10)) + ' ' + U.speedU + '.', x + 20, y2 + 64, 18, C.dim, 'label', w - 40);
    }
    // right bottom: the units found, and the xDrive off switch
    const y3 = y2 + h2 + 14, h3 = UI.bottom() - y3;
    UI.card(cv, x, y3, w, h3, 'Units', { info: INFO.xdriveUnits });
    const dv = x0.dsc && XD.VARIANTS[x0.dsc];
    ltext(cv, 'Transfer case: ' + (x0.vtg || '--'), x + 20, y3 + 64, 17, C.text, 'label', w - 40);
    ltext(cv, 'DSC: ' + (x0.dsc ? (dv ? dv.name + ' (' + x0.dsc + ')' : x0.dsc) : '--'), x + 20, y3 + 92, 17, C.text, 'label', w - 40);
    ltext(cv, 'xDrive off by Cancel hold: ' + (m.setting(XD.SETTING) === true ? 'On' : 'Off') + ' (Settings)', x + 20, y3 + 120, 17, C.dim, 'label', w - 40);
}

/* ---------- Bottleneck (T36): what holds the car back under hard load ---------- */

const BN_COL = { limit: C.red, watch: C.amber, ok: C.green, nodata: C.dim };
const BN_STATE = { limit: 'holds it back', watch: 'close to its limit', ok: 'keeps up', nodata: 'not reported' };
/** The live values each check is judged on: [field, label, kind] (kind: temp, press, pct, deg, num, rpm). */
const BN_LIVE = {
    turbo: [['boost', 'Boost', 'press'], ['boostTarget', 'Target', 'press'], ['wastegate', 'Wastegate open', 'pct'], ['rpm', 'Revs', 'rpm']],
    intercooler: [['charge', 'Charge air', 'temp'], ['outside', 'Outside', 'temp'], ['intake', 'Intake air', 'temp'], ['pedal', 'Pedal', 'pct']],
    power: [['torque', 'Torque', 'nm'], ['rpm', 'Revs', 'rpm'], ['charge', 'Charge air', 'temp'], ['pedal', 'Pedal', 'pct']],
    intake: [['intake', 'Intake air', 'temp'], ['outside', 'Outside', 'temp'], ['speed', 'Speed', 'speed']],
    knock: [['knock', 'Pulled back', 'deg'], ['charge', 'Charge air', 'temp'], ['rpm', 'Revs', 'rpm'], ['torque', 'Torque', 'nm']],
    spark: [['rpm', 'Revs', 'rpm'], ['boost', 'Boost', 'press'], ['knock', 'Pulled back', 'deg']],
    fuel: [['rail', 'Fuel rail', 'rail'], ['lambda', 'Lambda', 'lambda'], ['rpm', 'Revs', 'rpm'], ['pedal', 'Pedal', 'pct']],
    exhaust: [['egt', 'Exhaust gas', 'temp'], ['boost', 'Boost', 'press'], ['wastegate', 'Wastegate open', 'pct'], ['rpm', 'Revs', 'rpm']],
    cooling: [['coolant', 'Coolant', 'temp'], ['oil', 'Engine oil', 'temp'], ['speed', 'Speed', 'speed']],
    gearbox: [['gearbox', 'Gearbox oil', 'temp'], ['speed', 'Speed', 'speed'], ['gear', 'Gear', 'num']],
};
function bnValue(U, kind, x) {
    if (!isNum(x)) return '--';
    if (kind === 'temp') return Math.round(U.temp(x)) + ' ' + U.tempU;
    if (kind === 'press') return fix(U.press(x), U.pressD) + ' ' + U.pressU;
    if (kind === 'pct') return Math.round(x) + ' %';
    if (kind === 'deg') return x.toFixed(1) + '°';
    if (kind === 'rpm') return Math.round(x / 10) * 10 + ' rpm';
    if (kind === 'nm') return Math.round(U.torque(x)) + ' ' + U.torqueU;
    if (kind === 'rail') return Math.round(U.press(x)) + ' ' + U.pressU;
    if (kind === 'lambda') return U.mix(x).toFixed(U.mixD) + (U.afr ? ' AFR' : '');
    if (kind === 'speed') return Math.round(U.speed(x)) + ' ' + U.speedU;
    return String(Math.round(x));
}

function pageBottleneck(cv, m, t) {
    const U = units(m), v = m.v, ui = m.ui;
    const fmt = { temp: (c) => Math.round(U.temp(c)) + ' ' + U.tempU, dtemp: (c) => Math.round(U.dtemp(c)) + ' ' + U.tempU, press: (b) => fix(U.press(b), U.pressD) + ' ' + U.pressU };
    const d = m.limits().verdict(fmt), lw = UI.pw(760);
    UI.card(cv, L, T, lw, UI.hh(), 'What holds it back', { info: INFO.bottleneck });
    const hard = isNum(v.pedal) && v.pedal >= 85;
    ltext(cv, d.stretches ? 'From ' + d.stretches + (d.stretches === 1 ? ' hard pull, ' : ' hard pulls, ') + d.hardSeconds + ' s at full throttle' : 'Waits for a hard pull: full throttle for 3 s or more',
        L + 24, T + 62, 15, C.dim);
    if (hard) {
        // a hard pull going on: it is being measured now (the user sees it happen)
        const a = 0.55 + 0.45 * Math.sin(t * 6);
        cv.circle(L + lw - 30, T + 57, 6, [70, 210, 130, Math.round(255 * a)]);
        rtext(cv, 'measuring this pull', L + lw - 44, T + 62, 15, C.green);
    }
    // the first upgrade, big
    const by = T + 78;
    if (d.first) {
        cv.roundRect(L + 14, by, lw - 28, 62, 18, [255, 75, 60, 40]);
        ltext(cv, 'Upgrade first: ' + d.first.label, L + 30, by + 26, 19, C.text, 'bold');
        ltext(cv, d.first.upgrade, L + 30, by + 49, 14, C.soft, null, lw - 60);
    } else {
        ctlFace(cv, L + 14, by, lw - 28, 62, 'field');
        ltext(cv, d.stretches ? 'Nothing holds it back yet' : 'Nothing to judge yet', L + 30, by + 26, 19, d.stretches ? C.green : C.dim, 'bold');
        ltext(cv, d.stretches ? 'Amber rows are close to their limit; more hard pulls make it surer.' : 'Every value below is judged only under hard load, never at a cruise.', L + 30, by + 49, 14, C.dim);
    }
    // every check, worst first, two columns; tap one to see it on the right
    if (!d.checks.some((c) => c.key === ui.bnSel)) ui.bnSel = d.checks[0].key;
    const cw = (lw - 40) / 2, ry0 = by + 76, rh = Math.min(42, (T + UI.hh() - 12 - ry0) / 5);
    d.checks.forEach((c, i) => {
        const cx = L + 14 + Math.floor(i / 5) * (cw + 12), ry = ry0 + (i % 5) * rh, sel = c.key === ui.bnSel;
        if (sel) UI.listBand(cv, cx + 8, ry, cw - 8, rh - 4);
        cv.circle(cx + 18, ry + rh / 2 - 2, 6, BN_COL[c.state]);
        ltext(cv, c.label, cx + 34, ry + rh / 2 - 6, 16, c.state === 'nodata' ? C.dim : C.text, c.state === 'limit' ? 'bold' : null, cw - 40);
        ltext(cv, BN_STATE[c.state], cx + 34, ry + rh / 2 + 12, 12, BN_COL[c.state]);
        if (cv.target) cv.target(cx, ry, cw, rh - 4, () => { ui.bnSel = c.key; }, 'dlbn|' + c.key, 14);
    });
    // the one chosen: why, the evidence, what to do, and its values now
    const x = L + lw + 14, w = R - x, c = d.checks.filter((q) => q.key === ui.bnSel)[0];
    UI.card(cv, x, T, w, UI.hh(), c.label, { info: INFO.bottleneckOne });
    cv.circle(x + 30, T + 57, 6, BN_COL[c.state]);
    ltext(cv, BN_STATE[c.state].charAt(0).toUpperCase() + BN_STATE[c.state].slice(1), x + 44, T + 62, 15, BN_COL[c.state], 'bold');
    let y = T + 92;
    const lines = UI.wrap(cv, c.words, 17, w - 48, 'bold');
    lines.forEach((ln, j) => { ltext(cv, ln, x + 24, y + j * 23, 17, C.text, j ? null : 'bold'); });
    y += lines.length * 23;
    if (c.evidence) { ltext(cv, c.evidence, x + 24, y + 2, 14, C.amber, null, w - 48); y += 22; }
    if (c.state !== 'nodata' && c.state !== 'ok') {
        UI.wrap(cv, 'What to do: ' + c.upgrade, 15, w - 48).forEach((ln, j) => { ltext(cv, ln, x + 24, y + 12 + j * 20, 15, C.soft); });
        y += 48;
    }
    // the judged value, one bar a hard pull (newest right), with the watch and limit lines
    const sr = c.state === 'nodata' ? null : m.limits().series(c.key, 24), lyTop = T + UI.hh() - 72;
    if (sr && sr.values.some(isNum)) {
        const gy = y + 26, gh = lyTop - gy - 22, gx = x + 24, gw = w - 48;
        if (gh >= 40) {
            const conv = (q) => (sr.kind === 'temp' ? U.temp(q) : sr.kind === 'dtemp' ? U.dtemp(q) : sr.kind === 'press' || sr.kind === 'rail' ? U.press(q) : sr.kind === 'nm' ? U.torque(q) : sr.kind === 'lambda' ? U.mix(q) : q);
            const unit = sr.kind === 'temp' || sr.kind === 'dtemp' ? U.tempU : sr.kind === 'press' || sr.kind === 'rail' ? U.pressU : sr.kind === 'deg' ? '°' : sr.kind === 'pct' ? '%' : sr.kind === 'nm' ? U.torqueU : sr.kind === 'lambda' && U.afr ? 'AFR' : '';
            const vals = sr.values.map((q) => (isNum(q) ? conv(q) : null)), hi = isNum(sr.hi) ? conv(sr.hi) : null, lo = isNum(sr.lo) ? conv(sr.lo) : null;
            const nums = vals.filter(isNum), top = Math.max.apply(null, nums.concat(hi != null ? [hi * 1.15] : [])) || 1;
            const bot = sr.kind === 'temp' || sr.kind === 'nm' ? Math.min.apply(null, nums) * 0.9 : Math.min(0, Math.min.apply(null, nums));
            const yOf = (q) => gy + gh - (q - bot) / Math.max(1e-9, top - bot) * gh;
            ltext(cv, 'Each hard pull: ' + sr.label + (unit ? ', ' + unit : ''), gx, gy - 8, 13, C.dim);
            const bw = Math.min(28, gw / vals.length - 4);
            vals.forEach((q, i) => {
                if (!isNum(q)) return;
                const bx = gx + gw - (vals.length - i) * (bw + 4), yy = yOf(q);
                const col = hi != null && q >= hi ? C.red : lo != null && q >= lo ? C.amber : sr.kind === 'nm' ? C.blue : C.green;
                cv.roundRect(bx, yy, bw, Math.max(2, gy + gh - yy), 4, col);
            });
            [[lo, C.amber], [hi, C.red]].forEach((ln) => { if (ln[0] != null && ln[0] > bot && ln[0] < top) cv.line(gx, yOf(ln[0]), gx + gw, yOf(ln[0]), 1.5, ln[1]); });
            const last = nums[nums.length - 1];
            ltext(cv, 'last ' + (sr.kind === 'press' ? last.toFixed(U.pressD) : sr.kind === 'deg' ? last.toFixed(1) : Math.round(last)) + (unit ? ' ' + unit : ''), gx, gy + gh + 16, 12, C.dim);
        }
    }
    // its values now, as they come
    const live = (BN_LIVE[c.key] || []).filter((q) => m.has(q[0]));
    const lyB = T + UI.hh() - 14, n = Math.max(1, live.length), lwid = (w - 48) / n;
    live.forEach((q, i) => {
        const lx = x + 24 + i * lwid;
        ctlFace(cv, lx, lyB - 44, lwid - 10, 44, 'field');
        ltext(cv, q[1], lx + 12, lyB - 27, 12, C.dim);
        ltext(cv, bnValue(U, q[2], v[q[0]]), lx + 12, lyB - 8, 17, C.text, 'bold');
    });
}

/* ---------- Temps ---------- */

/**
 * A petrol engine's cooling beside the coolant (T102): what the engine unit aims the coolant at, how far its map
 * thermostat heats, and the electric fan. Only what this car gave; null when it gave none.
 */
function coolingWords(m, U) {
    const v = m.v, out = [], val = (k) => (m.has(k) && isNum(v[k]) ? v[k] : null);
    const tg = val('coolantTarget'), th = val('thermostat'), fan = val('fan'), rpm = val('fanRpm');
    if (tg !== null) out.push('target ' +Math.round(U.temp(tg)) + ' ' + U.tempU);
    if (th !== null) out.push('thermostat ' + Math.round(th) + ' %');
    if (fan !== null) out.push('fan ' + Math.round(fan) + ' %' + (rpm !== null && rpm > 0 ? ', ' + Math.round(rpm) + ' rpm' : ''));
    else if (rpm !== null) out.push('fan ' + Math.round(rpm) + ' rpm');
    return out.length ? out.join('   ') : null;
}

/**
 * How far from a card's right edge a button above its corner ends (T546): clear of the (i), and in the demo clear of
 * the DEMO tag beside it too (lib/ui.js demoTag: right aligned 50 from the edge, 13 bold).
 */
function cornerOff(cv) {
    return UI.isDemoShown() ? 50 + Math.ceil(cv.textWidth(UI.DEMO_MARK, 13, { font: 'bold' })) + 24 : 76;
}
function pageTemps(cv, m) {
    const v = m.v, U = units(m), lw = UI.pw(900);
    // the drives before and after a marked change (T546): the whole page while open, Back to the temperatures
    if (m.ui.tempsView === 'ba' && m.drives) {
        const bw = Math.ceil(cv.textWidth('Back', 17, { font: 'label' })) + 48;
        beforeAfterCard(cv, m, L, T, CW, UI.hh(), bw);
        UI.button(cv, R - cornerOff(cv) - bw, T + 14, 'Back', () => { m.ui.tempsView = null; }, { key: 'dltempsview' });
        return;
    }
    UI.card(cv, L, T, lw, UI.hh(), 'Temperatures', { info: INFO.temps });
    const rows = [['Engine oil', 'oil', v.oil], ['Coolant', 'coolant', v.coolant], ['Gearbox oil', 'gearbox', v.gearbox],
        ['Intake air', 'intake', v.intake], ['Charge air', 'charge', v.charge], ['Exhaust gas (EGT)', 'egt', v.egt]].filter((r) => m.has(r[1]));
    // the last row's bar inside the card too (its bar sits 14 to 24 under the row's line)
    const pitch = Math.min(56, (UI.hh() - 72 - 40) / Math.max(1, rows.length - 1));
    rows.forEach((r, i) => {
        const ry = T + 72 + i * pitch, z = M.ZONES[r[1]], lo = z.cold != null ? z.cold - 50 : 0;
        ltext(cv, r[0], L + 20, ry, 19, C.soft);
        if (isNum(r[2])) rtext(cv, Math.round(U.temp(UI.glide('dltemp|' + r[1], r[2]))) + ' ' + U.tempU, L + lw - 20, ry, 22, C.text, 'bold');
        else rtext(cv, '--', L + lw - 20, ry, 22, C.dim, 'bold');
        UI.bar(cv, L + UI.pw(272), ry + 14, lw - 292, 10, isNum(r[2]) ? (r[2] - lo) / (z.max - lo) : 0, M.zone(r[1], r[2]), 'dltb' + r[1]);
        if (r[1] === 'coolant') { const c = coolingWords(m, U); if (c) ltext(cv, c, L + UI.pw(272), ry, 15, C.dim, null, lw - UI.pw(272) - 130); }
    });
    const cx = L + lw + 14, cw = R - cx, h = m.h10;
    UI.chart(cv, cx, T, cw, UI.hh(), [
        { k: 'oil', name: 'oil', color: 'ok', values: h.oil.map(U.temp) },
        { k: 'gearbox', name: 'gearbox', color: 'info', values: h.gearbox.map(U.temp) },
        { k: 'charge', name: 'charge air', color: 'warm', values: h.charge.map(U.temp) },
        { k: 'coolant', name: 'coolant', color: C.text, values: h.coolant.map(U.temp) },
    ].filter((sr) => m.has(sr.k)).slice(0, 3), { label: 'Last 10 minutes', yTicks: 5, yUnit: U.tempU, xLabels: ['-10 min', '-8', '-6', '-4', '-2', 'now'], info: INFO.tempsChart, fill: false,
        seq: m.seq10, slots: 120, every: 5000, minSpan: U.tempSpan });
    // the button that opens Before and after (T546), above the chart's corner
    const tw = Math.ceil(cv.textWidth('Before and after', 17, { font: 'label' })) + 48;
    if (m.drives) UI.button(cv, cx + cw - cornerOff(cv) - tw, T + 14, 'Before and after', () => { m.ui.tempsView = 'ba'; }, { key: 'dltempsview' });
}

/* ---------- Before and after (T546, I454, beforeafter.js): the drives before a marked change against those after ---------- */

/**
 * The card: Mark a change (a first tap asks for a second within 5 s), then Metric | Before | After | Normal spread |
 * Result. A change counts only above the spread of the drives before; what depends on traffic says Changed or Same.
 */
function beforeAfterCard(cv, m, x, y, w, h, backW) {
    const U = units(m), d = m.drives(), now = m.lastT || Date.now(), c = d.compare();
    UI.card(cv, x, y, w, h, 'Before and after', { info: INFO.beforeAfter });
    // Mark a change beside Back above the card's corner, the state under the card's label
    const mw = Math.ceil(cv.textWidth('Mark a change', 17, { font: 'label' })) + 48;
    UI.button(cv, x + w - cornerOff(cv) - backW - 12 - mw, y + 14, 'Mark a change', () => d.press(m.lastT || Date.now()), { key: 'dlbamark' });
    let yy = y + 92;
    const sw = w - 40;
    if (d.armed(now)) ltext(cv, 'Tap again within 5 s to mark', x + 20, yy, 17, C.amber, 'bold', sw);
    else if (c.mark !== null) ltext(cv, 'Change marked ' + dayName(c.mark, now) + ' ' + clock(c.mark) + ': ' + c.before + ' drives before, ' + c.after + ' after', x + 20, yy, 16, C.soft, null, sw);
    else ltext(cv, 'Fit a part, a map or new oil, then mark the change before you drive off.', x + 20, yy, 16, C.soft, null, sw);
    yy += 40;
    if (!c.rows) {
        UI.wrap(cv, c.reason + '.', 20, w - 40).slice(0, 2).forEach((ln, i) => ltext(cv, ln, x + 20, yy + 16 + i * 26, 20, C.dim, 'bold'));
        UI.wrap(cv, 'Drives of 3 minutes or more count. The drives before the mark set what is normal for your car.', 15, w - 40)
            .slice(0, 3).forEach((ln, i) => ltext(cv, ln, x + 20, yy + 76 + i * 21, 15, C.dim));
        return;
    }
    // every cell as text first, so each column is as wide as its widest cell
    const temp = (v) => Math.round(U.temp(v)) + ' ' + U.tempU, dtemp = (v) => '+/- ' + Math.max(1, Math.round(U.dtemp(v))) + ' ' + U.tempU;
    const press = (v) => fix(U.press(v), U.pressD) + ' ' + U.pressU, dpress = (v) => '+/- ' + fix(U.press(v), U.pressD) + ' ' + U.pressU;
    const cells = c.rows.map((r) => {
        if (r.traffic) return { r: r, res: r.changed ? 'Changed' : 'Same' };
        const isT = r.key !== 'boost';
        return { r: r, bef: isT ? temp(r.before) : press(r.before), aft: isT ? temp(r.after) : press(r.after),
            spr: isT ? dtemp(r.spread) : dpress(r.spread), res: r.changed ? 'Changed' : 'Within normal spread' };
    });
    const G = w > 900 ? 56 : 16, widest = (k, head, size, font) => cells.reduce((a, q) => (q[k] ? Math.max(a, cv.textWidth(q[k], size, { font: font })) : a), cv.textWidth(head, 13, { font: 'label' }));
    const resR = x + w - 20, sprR = resR - widest('res', 'Result', 14, 'bold') - G, aftR = sprR - widest('spr', 'Normal spread', 15, 'label') - G;
    const befR = aftR - widest('aft', 'After', 16, 'bold') - G, mx = x + 20, mW = befR - widest('bef', 'Before', 16, 'bold') - G - mx;
    [['Metric', mx, false], ['Before', befR, true], ['After', aftR, true], ['Normal spread', sprR, true], ['Result', resR, true]].forEach((q) => {
        if (q[2]) rtext(cv, q[0], q[1], yy, 13, C.dim); else ltext(cv, q[0], q[1], yy, 13, C.dim);
    });
    // every row in the card: closer together when there are many
    const first = yy + 30, pitch = Math.min(32, (y + h - 16 - first) / Math.max(1, cells.length - 1));
    cells.forEach((q, i) => {
        const r = q.r, ry = first + i * pitch;
        if (ry > y + h - 12) return;
        if (r.traffic) {
            const nw = cv.textWidth('not compared', 15, { font: 'label' });
            ltext(cv, r.label, mx, ry, 15, C.soft, null, sprR - nw - G - mx);
            rtext(cv, 'not compared', sprR, ry, 15, C.dim);
        } else {
            ltext(cv, r.label, mx, ry, 15, C.soft, null, mW);
            rtext(cv, q.bef, befR, ry, 16, C.text, 'bold');
            rtext(cv, q.aft, aftR, ry, 16, C.text, 'bold');
            rtext(cv, q.spr, sprR, ry, 15, C.dim);
        }
        rtext(cv, q.res, resR, ry, 14, r.changed ? C.amber : r.traffic ? C.soft : C.green, 'bold');
    });
}

/* ---------- Warm-up (T43, D34: every number from lib/warmup.js through m.warmup()) ---------- */

const WARM_NAME = { oil: 'Engine oil', coolant: 'Coolant', gearbox: 'Gearbox oil' };
const HOLDS = { oil: 'the engine oil', gearbox: 'the gearbox oil', coolant: 'the coolant (no oil value)' };
/** The minutes words: 0 warm, a number "in about N min", null not warming yet. */
const etaWords = (e) => (e === 0 ? 'warm' : isNum(e) ? 'warm in about ' + e + ' min' : 'not warming yet');
let lastWhy = '';         // the reason line as it fades out
/*
 * Back to Now once warm (T356, I277): watched cold on this page, then everything that frees the revs is warm, the page
 * goes back to Now JUMP_MS later; a tap on the ring stays. Leaving the page, or 2 s without drawing it, starts over, so a
 * car that is warm when the page is opened never jumps. Returns the seconds left, or null when no jump is coming.
 */
const JUMP_MS = 5000;
function warmJump(m, st, now) {
    let j = m.ui.warmJump;
    if (!j || now - (j.seen || 0) > 2000 || now < (j.seen || 0)) j = m.ui.warmJump = { cold: false, at: 0 };
    j.seen = now;
    if (j.stay || !st.known) return null;
    if (st.cold) { j.cold = true; j.at = 0; return null; }
    if (!j.cold) return null;
    if (!j.at) j.at = now;
    if (now - j.at >= JUMP_MS) { m.ui.warmJump = null; m.ui.page = 'Now'; return null; }
    return Math.ceil((JUMP_MS - (now - j.at)) / 1000);
}
function pageWarmup(cv, m, t) {
    const U = units(m), st = m.warmup(), W = M.W, eta = st.eta || {}, parts = st.parts;
    const back = warmJump(m, st, Date.now());
    const hh = UI.hh(), RP = 48, rr = Math.min(150, Math.round(hh * 0.3)), cx = L + RP + rr - 22, cy = T + Math.round(hh / 2), x0 = L + 2 * (RP + rr);
    /* the ring: the safe limit now, the red part up to the redline not allowed yet. It ends at the redline, so "full
       revs allowed" is the whole ring (owner 2026-12-03 20:23: allowed now, yet the ring stopped at 6 500 of 8 000) */
    const top = st.redline > 0 ? st.redline : st.max, scale = [];
    for (let v = 0; v <= top - 400; v += 1000) scale.push(v);
    scale.push(top);
    const sv = UI.glide('dlwu|red', st.rpm, null, 16), a = (v) => -135 + 270 * Math.max(0, Math.min(1, v / top));
    /* the lines under the number stay inside the ring (owner 2026-12-10 01:32: "held by the engine oil" ran into the ring's
       ends): with the reason line shown the number and its unit slide up 52 px, with the shift line alone 24 px, and the
       reason fades in as they go; hidden, all slides back down. k eases 0 to 1 in 450 ms (UI.anim). */
    const why = st.known === false ? 'no temperature yet' : st.by ? 'held by ' + HOLDS[st.by] : st.cold ? '' : 'everything warm';
    if (why) lastWhy = why;
    const k = UI.anim('dlwu|why', why ? 1 : 0, 450), lift = 24 + 28 * k;
    UI.ring(cv, cx, cy, rr, { value: st.rpm, min: 0, max: top, decimals: 0, text: rpmText(sv), unit: 'rpm', label: 'Safe limit now',
        color: st.cold ? 'warm' : 'ok', scale: scale, info: INFO.warmLimit, lift: lift });
    if (sv < st.redline - 25) cv.arc(cx, cy, rr - 7, rr + 7, a(sv), a(st.redline), UI.withAlpha(C.red, 0.55), { round: true });
    const wy = cy + 76 - lift;
    // one line each, never wrapped (a second line ran into the ring); the page's type has a least size, so room is made by the lift
    const line = (str, y, size, col) => cv.text(str, cx, y, size, col, { font: 'bold', align: 'center', literal: true });
    if (k > 0.01 && lastWhy) {
        if (k < 0.999 && cv.alpha) cv.alpha(k);
        line(lastWhy, wy + 8 * (1 - k), 17, st.cold || !why ? C.amber : C.green);
        if (k < 0.999 && cv.alpha) cv.alpha(1);
    }
    // the shift point now, lowered while the oil is cold, and why in a word: the HUD's shift cue shows the same (I54)
    const sh = st.shift || { rpm: st.redline, cold: false, word: null }, sy = wy + 24 * k;
    // (the word, COLD GEARBOX, only when the reason line above does not already say it)
    line('shift ' + rpmText(sh.rpm) + ' rpm' + (sh.cold && sh.word && !(why && st.by) ? '  ' + sh.word : ''), sy, 16, sh.cold ? C.amber : C.soft);
    cv.text(back !== null ? 'Back to Now in ' + back + ' s, tap to stay' : 'redline ' + rpmText(st.redline) + ' rpm', cx,
        Math.min(cy + rr + 46, T + hh - 6), 15, back !== null ? C.green : C.dim, { align: 'center', literal: true });
    if (back !== null && cv.target) cv.target(cx - rr, cy - rr, 2 * rr, 2 * rr + 50, () => { m.ui.warmJump = { stay: true, seen: Date.now() }; }, 'go|warmstay', rr);
    /* one card for each part this car reports */
    const gap = 18, ks = ['oil', 'coolant', 'gearbox'].filter((k) => parts[k]), th = Math.floor((hh - 14) * 0.56), bh = hh - 14 - th;
    const cw = ks.length ? Math.floor((R - x0 - (ks.length - 1) * gap) / ks.length) : 0;
    ks.forEach((k, i) => {
        const p = parts[k], x = x0 + i * (cw + gap), y = T, col = p.warm ? C.green : C.amber, e = eta[k];
        UI.card(cv, x, y, cw, th, WARM_NAME[k], { info: INFO.warmPart });
        const val = U.temp(UI.glide('dlwu|' + k, p.c)), vs = String(Math.round(val));
        cv.text(vs, x + 22, y + 94, 52, C.text, { font: 'num', literal: true });
        cv.text(U.tempU, x + 30 + cv.textWidth(vs, 52, { font: 'num' }), y + 94, 18, C.dim, { literal: true });
        rtext(cv, Math.round(p.f * 100) + ' % warm', x + cw - 22, y + 90, 18, col, 'bold');
        UI.bar(cv, x + 22, y + 112, cw - 44, 10, p.f, p.warm ? 'ok' : 'warm', 'dlwu' + k);
        ltext(cv, Math.round(U.temp(W.FROM[k])) + ' ' + U.tempU, x + 22, y + 142, 13, C.dim);
        rtext(cv, 'warm at ' + Math.round(U.temp(W.WARM[k])) + ' ' + U.tempU, x + cw - 22, y + 142, 13, C.dim);
        const role = st.by === k ? 'holds the rev limit now' : k === 'coolant' ? 'warms first; the revs follow the oils' : p.warm ? 'warm' : 'the revs follow it too';
        ltext(cv, role, x + 22, y + 170, 15, st.by === k ? C.amber : C.soft, 'label', cw - 44);
        ltext(cv, etaWords(e), x + 22, y + th - 18, 19, e === 0 ? C.green : isNum(e) ? C.amber : C.dim, 'bold', cw - 44);
    });
    /* full revs: when both oils are warm */
    const by = T + th + 14, fw = Math.floor((R - x0 - gap) * 0.55), aw = R - x0 - gap - fw;
    UI.card(cv, x0, by, fw, bh, 'Full revs', { info: INFO.warmEta });
    // the parts that free the revs: the oils, or the coolant on a car that reports neither oil
    const gates = ['oil', 'gearbox'].filter((k) => parts[k]), gk = gates.length ? gates : ['coolant'].filter((k) => parts[k]);
    const cold = gk.filter((k) => !parts[k].warm), left = cold.map((k) => eta[k]);
    let big, bc;
    if (!st.cold) { big = 'allowed now'; bc = C.green; }
    else if (!cold.length || left.some((e) => !isNum(e))) { big = 'not known yet'; bc = C.dim; }
    else { big = 'in about ' + Math.max.apply(null, left) + ' min'; bc = C.amber; }
    ltext(cv, big, x0 + 22, by + 82, 34, bc, 'bold', fw - 44);
    const sub = !st.cold ? 'Warm: the redline, ' + rpmText(st.redline) + ' rpm.'
        : !gk.length ? 'No engine temperature read yet: the cold limit holds until one is.'
        : rpmText(st.redline) + ' rpm once ' + gk.map((k) => 'the ' + WARM_NAME[k].toLowerCase() + ' is at ' + Math.round(U.temp(W.WARM[k])) + ' ' + U.tempU).join(' and ') + '.';
    UI.wrap(cv, sub, 16, fw - 44).slice(0, 2).forEach((ln, i) => ltext(cv, ln, x0 + 22, by + 114 + i * 22, 16, C.soft));
    if (st.cold && gk.length) ltext(cv, 'A guess from the last two minutes of warming.', x0 + 22, by + bh - 14, 14, C.dim, 'label', fw - 44);
    /* the safe advice, as many as fit */
    const ax = x0 + fw + gap;
    const cool = isNum(st.cool) && st.cool > 0;
    UI.card(cv, ax, by, aw, bh, cool ? 'Before you switch off' : 'While it warms', { info: cool ? INFO.warmCool : INFO.warmAdvice });
    let ly = by + 70;
    // after hard use (lib/warmup.js cooldown, T620): the turbo's cool-down first, our own numbers and not BMW's
    if (cool) {
        ltext(cv, 'Let it idle ' + st.cool + ' s', ax + 22, ly + 6, 26, C.amber, 'bold', aw - 44);
        UI.wrap(cv, 'or drive gently that long, so the turbo cools. Our numbers, not BMW figures.', 15, aw - 44).slice(0, 2)
            .forEach((ln, i) => ltext(cv, ln, ax + 22, ly + 34 + i * 20, 15, C.soft));
        return;
    }
    W.ADVICE.some((s) => {
        const lines = UI.wrap(cv, s, 15, aw - 70);
        if (ly + (lines.length - 1) * 20 > by + bh - 12) return true;
        cv.circle(ax + 30, ly - 5, 3, C.soft);
        lines.forEach((ln, i) => ltext(cv, ln, ax + 44, ly + i * 20, 15, C.soft));
        ly += lines.length * 20 + 10;
        return false;
    });
}

/* ---------- Log ---------- */

function pageLog(cv, m) {
    const U = units(m), log = m.log(), ses = M.sessions(log.runs), ui = m.ui, now = m.lastT || Date.now();
    if (ui.logCompare) { pageCompare(cv, m); return; }      // the whole page, with Back to the log
    const lw = UI.pw(560);
    UI.card(cv, L, T, lw, UI.hh(), 'Sessions', { info: INFO.logSessions, infoIcon: true });
    if (!ses.length) ltext(cv, 'No runs saved yet.', L + 20, T + 110, 20, C.dim);
    if (ui.logSession >= ses.length) ui.logSession = 0;
    const per = 4, off = Math.min(ui.logOff, Math.max(0, ses.length - per));
    ses.slice(off, off + per).forEach((s, k) => {
        const i = off + k, ry = T + 58 + k * 68, sel = i === ui.logSession, len = s.runs[s.runs.length - 1].length;
        const best = M.bestRun(s.runs, len, true, m.setting('slopeLimit')), fk = M.finalKey(len);
        if (sel) UI.listBand(cv, L + 18, ry, lw - 28, 60);
        ltext(cv, dayName(s.start, now) + ', ' + clock(s.start), L + 26, ry + 27, 19, C.text, 'bold');
        ltext(cv, s.runs.length + (s.runs.length === 1 ? ' run, ' : ' runs, ') + U.dist(len) + ', air ' + fix(U.temp(s.runs[0].intake), 0) + ' ' + U.tempU + ', ' + fix(U.baro(s.runs[0].kPa), U.baroD) + ' ' + U.baroU, L + 26, ry + 50, 15, C.dim);
        rtext(cv, best ? secs(best.result[fk]) + ' s' : '--', L + lw - 26, ry + 38, 22, sel ? C.green : C.text, 'bold');
        if (cv.target) cv.target(L + 10, ry, lw - 20, 60, () => { ui.logSession = i; ui.logRun = null; }, 'dlses|' + i, 20);
    });
    if (ses.length > per) {
        const by = UI.bottom() - 58;
        if (off > 0) UI.button(cv, L + 20, by, 'Newer', () => { ui.logOff = Math.max(0, off - per); }, { key: 'dlnewer' });
        if (off + per < ses.length) UI.button(cv, L + lw - 130, by, 'Older', () => { ui.logOff = off + per; }, { key: 'dlolder' });
    }
    // right: the runs of the session, or the run opened
    const x = L + lw + 14, w = R - x, s = ses[ui.logSession];
    const open = ui.logRun != null ? m.runAt(ui.logRun) : null;
    if (open) { runDetail(cv, m, x, T, w, UI.hh(), open, s); return; }
    UI.card(cv, x, T, w, UI.hh(), s ? 'Runs, ' + dayName(s.start, now) + ' ' + clock(s.start) : 'Runs', { info: INFO.logRuns, infoIcon: true });
    if (s) {
        runTable(cv, m, x, T + 60, w, s.runs, { max: 5, pickAB: true, onPick: (r) => { ui.logRun = r.at; } });
        const pair = m.comparePair(), can = pair[0] && pair[1] && pair[0] !== pair[1];
        const bw = UI.button(cv, x + w - 20 - 230, UI.bottom() - 58, 'Compare A and B', can ? () => { ui.logCompare = true; } : null, { key: 'dlcmp', filled: can, w: 230 });
        UI.wrap(cv, (s.runs.length > 5 ? 'The newest 5 of ' + s.runs.length + '. ' : '') + 'Tap a run to open it, A and B to compare two' + (ui.cmpA == null && ui.cmpB == null ? ' (else the best and the last)' : '') + '.', 15, w - 40 - 250).forEach((ln, i, a) => ltext(cv, ln, x + 20, UI.bottom() - 30 - (a.length - 1 - i) * 20, 15, C.dim));
        void bw;
    }
}
/**
 * A saved run read again from its trace (T247, I182): the time to every 10 mph or 10 km/h it reached and the longer
 * windows the timer does not take (60 to 130 mph; 100 to 200 and 200 to 300 km/h), as many as fit (the windows first).
 */
function runSplits(cv, U, x, y, w, h, run) {
    UI.card(cv, x, y, w, h, 'Splits from the trace', { info: INFO.runSplits });
    // every speed the car sent when the run kept them (T247), else the trace every 0.2 s
    const sp = M.runSpeeds(run), tr = sp.rows, step = U.mph ? 16.09344 : 10;
    const wins = U.mph ? [[60, 130]] : [[100, 200], [200, 300]];
    // the windows first, so a long run's many steps never push them out
    const rows = [];
    wins.forEach((p) => {
        const k = U.mph ? 1.609344 : 1, t = M.traceWindow(tr, p[0] * k, p[1] * k);
        if (t !== null) rows.push([p[0] + ' - ' + p[1] + ' ' + U.speedU, t]);
    });
    M.speedSplits(tr, step).forEach((q) => rows.push(['0 - ' + Math.round(U.speed(q.v)) + ' ' + U.speedU, q.t]));
    if (!rows.length) { ltext(cv, 'This run kept no speeds to read.', x + 20, y + 90, 17, C.dim, 'label', w - 40); return; }
    const top = y + 64, rh = 26, foot = 30, per = Math.max(1, Math.floor((h - (top - y) - foot) / rh));
    const cols = Math.min(3, Math.ceil(rows.length / per)), colW = (w - 40) / cols;
    rows.slice(0, per * cols).forEach((r, i) => {
        const c = Math.floor(i / per), cx = x + 20 + c * colW, ry = top + (i % per) * rh;
        ltext(cv, r[0], cx, ry, 16, C.soft, 'label', colW - 70);
        rtext(cv, secs(r[1]) + ' s', cx + colW - 12, ry, 16, C.text, 'bold');
    });
    const from = sp.raw ? 'every speed the car sent' + (sp.rate ? ', ' + sp.rate + ' a second' : '') : 'the speed kept every 0.2 s';
    ltext(cv, 'Worked out from ' + from + '.', x + 20, y + h - 14, 14, C.dim, 'label', w - 40);
}
function runDetail(cv, m, x, y, w, h, run, s) {
    const U = units(m), ui = m.ui, idx = s ? s.runs.indexOf(run) + 1 : 0;
    const half = Math.round(w * 0.5);
    runCard(cv, m, x, y, half, h, run, { label: 'Run ' + (idx || '') + ', ' + clock(run.at), outline: C.hair });
    const cx = x + half + 14, cw = w - half - 14;
    const rl = runLabels(run.trace && run.trace.length ? run.trace[run.trace.length - 1][0] : 12);
    const withBoost = m.has('boost'), ch = withBoost ? (h - 74) / 2 : h - 60;
    if (ui.logSplits) runSplits(cv, U, cx, y, cw, h - 60, run);
    else UI.chart(cv, cx, y, cw, ch, [{ name: 'speed', color: C.text, values: traceOver(run, 'v', rl.end).map(U.speed) }],
        { label: 'Speed', yTicks: withBoost ? 2 : 4, yUnit: U.speedU, xLabels: withBoost ? [rl.labels[0], rl.labels[rl.labels.length - 1]] : rl.labels, info: INFO.lastRun, fill: false,
            xMarks: (run.shifts || []).filter((q) => q[0] > 0 && q[0] < rl.end).map((q) => ({ at: q[0] / rl.end, text: String(q[1]) })) });
    if (withBoost && !ui.logSplits) {
        UI.chart(cv, cx, y + ch + 14, cw, ch, [{ name: 'boost', color: 'accent', values: traceOver(run, 'boost', rl.end).map(U.press) }],
            { label: 'Boost', yTicks: 2, yUnit: U.pressU, xLabels: [rl.labels[0], rl.labels[rl.labels.length - 1]], info: INFO.boost, fill: false });
    }
    const by = y + h - 46;
    let bx = cx;
    // four buttons in the half: a smaller letter and gap where the half is narrow, so the last one stays inside
    const narrow = cw < 440, bs = narrow ? 15 : undefined, gp = narrow ? 10 : 12;
    bx += UI.button(cv, bx, by, 'Back', () => { ui.logRun = null; ui.logSplits = false; }, { key: 'dlback', size: bs }) + gp;
    bx += UI.button(cv, bx, by, ui.logSplits ? 'Charts' : 'Splits', () => { ui.logSplits = !ui.logSplits; }, { key: 'dlsplits', filled: !!ui.logSplits, size: bs }) + gp;
    bx += UI.button(cv, bx, by, ui.cmpA === run.at ? 'Run A' : 'Set as A', () => { ui.cmpA = run.at; if (ui.cmpB === run.at) ui.cmpB = null; }, { key: 'dlA', filled: ui.cmpA === run.at, size: bs }) + gp;
    UI.button(cv, bx, by, ui.cmpB === run.at ? 'Run B' : 'Set as B', () => { ui.cmpB = run.at; if (ui.cmpA === run.at) ui.cmpA = null; }, { key: 'dlB', filled: ui.cmpB === run.at, size: bs });
}

/* ---------- Compare ---------- */

function pageCompare(cv, m) {
    const U = units(m), pair = m.comparePair(), a = pair[0], b = pair[1], now = m.lastT || Date.now();
    const lw = UI.pw(560);
    UI.card(cv, L, T, lw, UI.hh(), 'Run A vs run B', { info: INFO.compare });
    if (!a || !b || a === b) {
        ltext(cv, 'Two runs are needed: pick A and B in the list.', L + 20, T + 110, 18, C.dim);
        UI.button(cv, L + 20, UI.bottom() - 58, 'Back to the log', () => { m.ui.logCompare = false; }, { key: 'dlcmpback' });
        return;
    }
    const cA = L + UI.pw(250), cB = L + UI.pw(380), cD = L + lw - 20;
    const tag = (r, col, cx) => {
        cv.roundRect(cx - 98, T + 44, 18, 6, 3, col);
        rtext(cv, dayName(r.at, now).replace('Today', 'today') + ' ' + clock(r.at), cx, T + 52, 13, C.dim);
    };
    rtext(cv, 'A', cA, T + 80, 18, C.blue, 'bold'); rtext(cv, 'B', cB, T + 80, 18, C.orange, 'bold'); rtext(cv, 'B - A', cD, T + 80, 16, C.dim, 'bold');
    tag(a, C.blue, cA); tag(b, C.orange, cB);
    const fa = M.finalKey(a.length), fb = M.finalKey(b.length);
    const rows = [[U.dist(a.length) + ' time', a.result[fa], b.result[fb], 1]];
    const hasCorr = m.has('intake') && m.has('kPa');
    if (hasCorr) rows.push(['corrected', M.correctTime(a.result[fa], a.cf, true), M.correctTime(b.result[fb], b.cf, true), 1]);
    // the driver's own window only where both runs timed the same one
    const sameWin = a.window && b.window && String(a.window) === String(b.window) ? a.window : null;
    M.splitsFor(Math.min(a.length, b.length), sameWin, { mph: U.mph }).forEach((sp) => { if (sp.key !== fa && sp.key !== fb) rows.push([sp.label, a.result[sp.key], b.result[sp.key], 1]); });
    rows.push(['trap ' + U.speedU, U.speed(a.trap && a.trap[fa]), U.speed(b.trap && b.trap[fb]), -1]);
    rows.push(['reaction', a.reaction, b.reaction, 1]);
    // the time on a flat road (T57): only where the road was measured; a flat road keeps the raw time
    // (with the grade as it changed along the run where the run has it, T283)
    const flat = (r, k) => (isNum(r.grade) ? (Math.abs(r.grade) < 0.003 ? r.result[k] : r.flat && isNum(r.flat[k]) ? r.flat[k] : M.flatTime(k, r.result[k], r.grade)) : null);
    if (isNum(a.grade) || isNum(b.grade)) rows.splice(hasCorr ? 2 : 1, 0, ['flat road', flat(a, fa), flat(b, fb), 1]);
    UI.button(cv, L + 20, UI.bottom() - 58, 'Back to the log', () => { m.ui.logCompare = false; }, { key: 'dlcmpback' });
    const pitch = Math.min(40, (UI.hh() - 180) / rows.length);
    rows.forEach((r, i) => {
        const ry = T + 118 + i * pitch, d = isNum(r[1]) && isNum(r[2]) ? r[2] - r[1] : null;
        ltext(cv, r[0], L + 20, ry, 17, C.dim);
        const dec = r[3] < 0 ? 1 : 2;
        rtext(cv, fix(r[1], dec), cA, ry, 19, C.text, i < 2 ? 'bold' : 'label');
        rtext(cv, fix(r[2], dec), cB, ry, 19, C.text, i < 2 ? 'bold' : 'label');
        const better = isNum(d) && (r[3] > 0 ? d < -0.005 : d > 0.05), worse = isNum(d) && (r[3] > 0 ? d > 0.005 : d < -0.05);
        rtext(cv, signed(d, dec), cD, ry, 19, better ? C.green : worse ? C.red : C.dim, 'bold');
    });
    // right: boost of both runs, charge air of both, the air difference
    const x = L + lw + 14, w = R - x, top = Math.round(UI.hh() * 0.47);
    const endA = a.trace && a.trace.length ? a.trace[a.trace.length - 1][0] : 12, endB = b.trace && b.trace.length ? b.trace[b.trace.length - 1][0] : 12;
    const rl = runLabels(Math.max(endA, endB));
    const top2 = m.has('boost') ? ['boost', 'Boost', U.press, U.pressU, INFO.cmpBoost] : ['v', 'Speed', U.speed, U.speedU, INFO.compare];
    UI.chart(cv, x, T, w, top, [
        { name: 'A', color: 'info', values: traceOver(a, top2[0], rl.end).map(top2[2]) },
        { name: 'B', color: 'accent', values: traceOver(b, top2[0], rl.end).map(top2[2]) },
    ], { label: top2[1], yTicks: 3, yUnit: top2[3], xLabels: rl.labels, legend: 'right', info: top2[4], fill: false });
    const y2 = T + top + 14, h2 = UI.bottom() - y2, airCard = m.has('intake') || m.has('kPa'), cw2 = airCard ? Math.round(w * 0.55) : w;
    if (m.has('charge')) {
        UI.chart(cv, x, y2, airCard ? cw2 : w, h2, [
            { name: 'A', color: 'info', values: traceOver(a, 'charge', rl.end).map(U.temp) },
            { name: 'B', color: 'accent', values: traceOver(b, 'charge', rl.end).map(U.temp) },
        ], { label: 'Charge air', yTicks: 3, yUnit: U.tempU, xLabels: [rl.labels[0], rl.labels[rl.labels.length - 1]], info: INFO.cmpCharge, fill: false });
    }
    if (!airCard) return;
    const ax = m.has('charge') ? x + cw2 + 14 : x, aw = R - ax;
    UI.card(cv, ax, y2, aw, h2, 'Air difference', { info: INFO.cmpAir });
    const lines = [
        ['intake', fix(U.temp(a.intake), 0), fix(U.temp(b.intake), 0), U.tempU, 'intake'],
        ['pressure', fix(U.baro(a.kPa), U.baroD), fix(U.baro(b.kPa), U.baroD), U.baroU, 'kPa'],
        ['factor', fix(a.cf, 3), fix(b.cf, 3), '', 'cf'],
    ].filter((l) => l[4] === 'cf' ? m.has('intake') && m.has('kPa') : m.has(l[4]));
    lines.forEach((l, i) => {
        const ry = y2 + 64 + i * 28;
        ltext(cv, l[0], ax + 20, ry, 16, C.dim);
        rtext(cv, l[1], ax + Math.round(aw * 0.62), ry, 17, C.blue, 'bold');
        rtext(cv, l[2] + (l[3] ? ' ' + l[3] : ''), ax + aw - 20, ry, 17, C.orange, 'bold');
    });
    const raw = isNum(a.result[fa]) && isNum(b.result[fb]) ? b.result[fb] - a.result[fa] : null;
    const corr = hasCorr && rows[1][1] != null && rows[1][2] != null ? rows[1][2] - rows[1][1] : null;
    const air = isNum(raw) && isNum(corr) ? raw - corr : null;
    const words = !isNum(air) ? 'no air data for one of the runs' : 'the air explains ' + signed(air, 2) + ' s of ' + signed(raw, 2) + ' s';
    UI.wrap(cv, words, 15, aw - 40).forEach((ln, i) => ltext(cv, ln, ax + 20, y2 + 160 + i * 20, 15, C.amber));
}

/* ---------- Fuel mix (I49): the engine's ethanol share when it reports one, else the E85 blend calculator ---------- */

/** The calculator's inputs, kept while Datalog runs (the tank size is a setting). Percent. */
const FUEL_IN = [
    ['level', 'Fuel in the tank now', 25, 0, 100, 5],
    ['now', 'Its ethanol share', 10, 0, 100, 5],
    ['to', 'Fill up to', 100, 5, 100, 5],
    ['target', 'Ethanol share wanted', 30, 0, 100, 5],
    ['e85', 'E85 at the pump', 85, 50, 100, 1],
    ['petrol', 'Ethanol in the petrol', 5, 0, 10, 5],
];
const GAL = 3.785411784;
/** The engine's ethanol share now, or null (only a real reading; the demo never has one). */
function ethanolNow(m) {
    if (m.isDemo()) return null;
    if (m.has('ethanol') && isNum(m.v.ethanol)) return m.v.ethanol;
    const x = m.ui.mhd;                  // an MHD map's sensor share (mhd.js, T326), only while the switch is on
    return x && isNum(x.can) ? x.can : null;
}
/** The MHD line under the share, or the reason there is none yet ('' while the switch is off). */
function mhdLine(x) {
    if (!x) return '';
    if (isNum(x.can)) {
        const v = x.verdict === 'noflex' ? ' The map has no flex fuel: it runs as on petrol.'
            : x.verdict === 'blending' ? ' Still blending, or the map does not follow the sensor yet.' : '';
        return 'From the MHD map: the sensor reads E' + x.can + ', the map uses E' + x.active + '.' + v;
    }
    const why = { probe: 'Looking for an MHD map in the engine unit.', nomhd: 'No MHD map found in the engine unit.',
        svk: 'Reading which map the engine unit runs.', capped: 'Waiting: at most 18 setup requests an hour go to the engine unit.', unsupported: 'This map family (' + (x.family || '?') + ') is not supported yet.',
        busy: 'The engine unit has no free read block now (the MHD app may use them). Trying again.' };
    return why[x.state] || 'Setting up the read block in the engine unit.';
}
function fuelInputs(m) {
    const f = m.ui.fuel || (m.ui.fuel = {});
    FUEL_IN.forEach((r) => { if (!isNum(f[r[0]])) f[r[0]] = r[2]; });
    const eth = ethanolNow(m);
    return Object.assign({}, f, { tank: Number(m.setting('tankSize')) || 60, now: eth != null ? eth : f.now, sensor: eth != null });
}
function pageFuel(cv, m) {
    const U = units(m), lw = UI.pw(560), rx = L + lw + 14, rw = R - rx, H = UI.hh();
    const vol = (l) => (U.imp ? (l / GAL).toFixed(1) + ' gal' : l.toFixed(1) + ' l');
    const inp = fuelInputs(m), res = FM.blend(inp), eth = ethanolNow(m);
    // left: the share in the tank, from the engine only
    UI.card(cv, L, T, lw, H, 'Ethanol in the tank', { info: INFO.ethanol });
    if (eth != null) {
        ltext(cv, 'E' + Math.round(UI.glide('dleth', eth)), L + 22, T + 104, 52, C.green, 'bold');
        rtext(cv, eth.toFixed(1) + ' %', L + lw - 22, T + 104, 22, C.text, 'bold');
        UI.bar(cv, L + 22, T + 124, lw - 44, 10, eth / 100, C.green, 'dlethbar');
        const fromMhd = !(m.has('ethanol') && isNum(m.v.ethanol));
        UI.wrap(cv, fromMhd ? mhdLine(m.ui.mhd) : 'Read from the engine unit (an ethanol sensor or a flex fuel kit).', 15, lw - 44)
            .slice(0, 2).forEach((ln, i) => ltext(cv, ln, L + 22, T + 160 + i * 19, 15, C.dim));
    } else {
        ltext(cv, '--', L + 22, T + 104, 52, C.dim, 'bold');
        const why = m.ui.mhd ? mhdLine(m.ui.mhd) : m.has('ethanol') ? 'The engine unit has not sent the share yet.' : 'This engine does not report the ethanol share. Set what is in the tank in the calculator.';
        UI.wrap(cv, why, 16, lw - 44)
            .slice(0, 3).forEach((ln, i) => ltext(cv, ln, L + 22, T + 136 + i * 21, 16, C.soft));
    }
    // the result of the calculator, under it
    const ry = T + 222;
    ltext(cv, (inp.to < 100 ? 'To have E' + Math.round(inp.target) + ' with the tank at ' + inp.to + ' %' : 'To fill up to E' + Math.round(inp.target)), L + 22, ry, 16, C.soft);
    if (res.reach === 'full') ltext(cv, inp.to < 100 ? 'Nothing to add for that level.' : 'The tank is full.', L + 22, ry + 36, 22, C.text, 'bold', lw - 44);
    else {
        ltext(cv, 'E85', L + 22, ry + 36, 19, C.green, 'bold'); rtext(cv, vol(res.e85), L + lw - 22, ry + 36, 24, C.green, 'bold');
        ltext(cv, 'Petrol', L + 22, ry + 68, 19, C.orange, 'bold'); rtext(cv, vol(res.petrol), L + lw - 22, ry + 68, 24, C.orange, 'bold');
    }
    const note = res.reach === 'low' ? 'Already over the target: petrol only gets closest.' : res.reach === 'high' ? 'E85 only cannot reach the target.' : '';
    ltext(cv, 'Mix after: E' + Math.round(res.result) + (note ? '. ' + note : ''), L + 22, ry + 104, 15, res.reach === 'ok' || res.reach === 'full' ? C.dim : C.amber, null, lw - 44);
    // the fuel quality the engine adapted to (T190, T607): the raw numbers as the engine unit sends them, once it did;
    // what they mean is not confirmed, so no words like low or high and no newest entry (the (i) says so)
    const fq = m.v.fuelQ, fa = m.v.fuelAdapt;
    if ((fq || isNum(fa)) && ry + 152 <= T + H - 6) {
        ltext(cv, 'Fuel quality adapted to: ' + (isNum(fa) ? 'raw ' + fa : '--'), L + 22, ry + 130, 15, C.soft, null, lw - 44);
        if (fq) ltext(cv, 'History as sent: ' + fq.entries.map((e) => e.q).join('  ') + ', counters ' + fq.counts.join(', '), L + 22, ry + 152, 15, C.dim, null, lw - 44);
    }
    // right: the inputs
    UI.card(cv, rx, T, rw, H, 'E85 blend calculator', { info: INFO.blend });
    const pitch = Math.min(52, (H - 80) / 7), set = (k, val) => { if (m.settings) m.settings.set(k, val); };
    const tank = Number(m.setting('tankSize')) || 60, cy0 = T + 74;
    ltext(cv, 'Fuel tank', rx + 22, cy0 + 6, 18, C.soft, null, rw - 250);
    // the same row as in Settings (T574): stored in litres, shown and stepped in whole gallons for Imperial
    const tr = APP_ROWS.filter((r) => r.key === 'tankSize')[0], mu = UNITS.rowIn(tr, m.setting('units'));
    const row = mu ? mu.row : tr, shown = mu ? mu.show(tank) : tank;
    const step = (dir) => {
        const nv = Math.min(row.max, Math.max(row.min, Math.round(shown) + dir * row.step));
        set('tankSize', mu ? mu.store(nv) : nv);
    };
    UI.stepper(cv, rx + rw - 18, cy0, shown, { decimals: row.decimals, unit: row.unit, key: 'dlfuel|tank|' + row.unit,
        onMinus: () => step(-1), onPlus: () => step(1) });
    FUEL_IN.forEach((r, i) => {
        const cy = cy0 + (i + 1) * pitch, k = r[0];
        ltext(cv, r[1], rx + 22, cy + 6, 18, C.soft, null, rw - 250);
        if (k === 'now' && inp.sensor) { rtext(cv, 'from the engine', rx + rw - 22, cy + 6, 17, C.green); return; }
        const f = m.ui.fuel;
        UI.stepper(cv, rx + rw - 18, cy, f[k], { decimals: 0, unit: '%', key: 'dlfuel|' + k,
            onMinus: () => { f[k] = Math.max(r[3], f[k] - r[5]); }, onPlus: () => { f[k] = Math.min(r[4], f[k] + r[5]); } });
    });
}

/* ---------- Clips (T58, I48): the last minute saved on a hard event, and its replay ---------- */

const CLIP_WHY = { 'hard brake': 'Hard brake', 'high g': 'Large g' };
function pageClips(cv, m, t) {
    const U = units(m), ui = m.ui, clips = m.clips().slice().reverse(), now = m.lastT || Date.now(), lw = UI.pw(520);
    const rec = m.clipRecorder(), on = m.setting('clipRec') === 'on';
    UI.card(cv, L, T, lw, UI.hh(), 'Clips', { info: INFO.clips, infoIcon: true });
    const state = !on ? 'Recording is off (Settings).' : rec.pending ? 'Saving: ' + (CLIP_WHY[rec.pending.reason] || rec.pending.reason).toLowerCase() + '...' : 'Recording the last minute.';
    ltext(cv, state, L + 22, T + 84, 16, on ? (rec.pending ? C.amber : C.green) : C.dim, null, lw - 44);
    if (!clips.length) UI.wrap(cv, on ? 'No clip yet. A hard brake or a large g saves the last minute here.' : 'No clips saved.', 17, lw - 44).forEach((ln, i) => ltext(cv, ln, L + 22, T + 130 + i * 23, 17, C.soft));
    const per = 4, off = Math.min(ui.clipOff || 0, Math.max(0, clips.length - per));
    if (ui.clipAt == null || !clips.some((c) => c.at === ui.clipAt)) { ui.clipAt = clips.length ? clips[0].at : null; ui.clipPlay = null; }
    clips.slice(off, off + per).forEach((c, k) => {
        const ry = T + 104 + k * 68, sel = c.at === ui.clipAt, p = c.peaks || Clip.peaks(c);
        if (sel) UI.listBand(cv, L + 18, ry, lw - 28, 60);
        ltext(cv, dayName(c.at, now) + ', ' + clock(c.at) + '  ' + (CLIP_WHY[c.reason] || c.reason), L + 26, ry + 27, 19, C.text, 'bold', lw - 160);
        ltext(cv, 'top ' + fix(U.speed(p.speed), 0) + ' ' + U.speedU + ', brake ' + fix(p.brake, 2) + ' g' + (isNum(p.boost) ? ', boost ' + fix(U.press(p.boost), U.pressD) + ' ' + U.pressU : ''), L + 26, ry + 50, 15, C.dim, null, lw - 52);
        rtext(cv, fix(p.g, 2) + ' g', L + lw - 26, ry + 38, 22, sel ? C.green : C.text, 'bold');
        if (cv.target) cv.target(L + 10, ry, lw - 20, 60, () => { ui.clipAt = c.at; ui.clipPlay = null; }, 'dlclip|' + c.at, 20);
    });
    if (clips.length > per) {
        const by = UI.bottom() - 58;
        if (off > 0) UI.button(cv, L + 20, by, 'Newer', () => { ui.clipOff = Math.max(0, off - per); }, { key: 'dlclnewer' });
        if (off + per < clips.length) UI.button(cv, L + lw - 130, by, 'Older', () => { ui.clipOff = off + per; }, { key: 'dlclolder' });
    }
    // right: the replay of the clip picked
    const x = L + lw + 14, w = R - x, c = clips.filter((k) => k.at === ui.clipAt)[0], H = UI.hh();
    UI.card(cv, x, T, w, 236, c ? 'Replay, ' + clock(c.at) : 'Replay', { info: INFO.replay, infoIcon: true });
    if (!c) { ltext(cv, 'Pick a clip on the left.', x + 22, T + 104, 18, C.dim); return; }
    const len = Clip.length(c), pl = ui.clipPlay, wall = Date.now();
    let s = pl ? (pl.run ? pl.from + (wall - pl.t) / 1000 : pl.from) : len;
    if (pl && pl.run && s >= len) { s = len; ui.clipPlay = { run: false, from: len, t: wall }; }
    s = Math.max(0, Math.min(len, s));
    const val = (k) => { const v = Clip.at(c, k, s); return isNum(v) ? v : null; };
    const cells = [['Speed', fix(U.speed(val('speed')), 0), U.speedU], ['Revs', fix(heldRpm('replay', val('rpm')), 0), 'rpm'], ['g along', fix(val('gLong'), 2), 'g'], ['g across', fix(val('gLat'), 2), 'g']];
    if (c.ch.boost && c.ch.boost.some(isNum)) cells.push(['Boost', fix(U.press(val('boost')), U.pressD), U.pressU]);
    const cw = (w - 44) / cells.length;
    cells.forEach((cl, i) => {
        const cx = x + 22 + i * cw;
        ltext(cv, cl[0], cx, T + 82, 15, C.dim, null, cw - 8);
        ltext(cv, cl[1], cx, T + 120, 30, C.text, 'bold', cw - 8);
        ltext(cv, cl[2], cx, T + 142, 14, C.soft, null, cw - 8);
    });
    // where in the clip: the event is marked, the bar fills to the playhead
    const ev = (c.at - c.start) / 1000, bx = x + 22, bw = w - 44 - 150, by = T + 176;
    UI.bar(cv, bx, by, bw, 10, len > 0 ? s / len : 0, C.orange, 'dlclipbar');
    if (len > 0) cv.roundRect(bx + bw * Math.max(0, Math.min(1, ev / len)) - 2, by - 6, 4, 22, 2, C.red);
    ltext(cv, fix(s - ev, 1) + ' s from the event', bx, by + 42, 15, C.dim, null, bw);
    const playing = !!(pl && pl.run);
    UI.button(cv, x + w - 22 - 130, by - 16, playing ? 'Pause' : 'Play', () => {
        if (playing) ui.clipPlay = { run: false, from: s, t: Date.now() };
        else ui.clipPlay = { run: true, from: s >= len ? 0 : s, t: Date.now() };
    }, { key: 'dlclipplay', filled: !playing, w: 130 });
    if (playing) UI.motion();
    // the whole clip: speed and the g forces
    const n = 60, tt = [];
    for (let i = 0; i < n; i++) tt.push(len * i / (n - 1));
    const col = (k, f) => tt.map((ts) => { const v = Clip.at(c, k, ts); return isNum(v) ? f(v) : null; });
    const gTot = tt.map((ts) => { const a = Clip.at(c, 'gLong', ts), b = Clip.at(c, 'gLat', ts); return isNum(a) || isNum(b) ? Math.sqrt((a || 0) * (a || 0) + (b || 0) * (b || 0)) : null; });
    const sp = col('speed', (v) => U.speed(v)), top = Math.max.apply(null, sp.filter(isNum).concat([1]));
    UI.chart(cv, x, T + 250, w, H - 250, [
        { name: 'speed', color: 'ok', values: sp },
        { name: 'g x ' + Math.round(top / 2), color: 'warm', values: gTot.map((g) => (isNum(g) ? g * Math.round(top / 2) : null)) },
    ], { label: 'The whole clip', yTicks: 4, yUnit: U.speedU, min: 0, xLabels: ['-' + Math.round(len) + ' s', 'end'], info: INFO.replay, fill: false });
    void t;
}

/* ---------- xDrive by Cancel hold (I50, xdrive.js) ---------- */

/** The DSC as found, for the warnings: "DSC_G30N (0F2850)", or a line saying it is not found yet. */
function xdriveDsc(m) {
    const d = m.xd && m.xd.dscName();
    return d ? 'DSC found on this car: ' + d + '.' : 'The DSC is identified once this is on; before xDrive goes off you will see which one was found.';
}
/** The warning before the switch goes on. Confirmed, the switch is on; Cancel leaves it Off. */
function xdriveWarning(m) {
    const close = () => { m.ui.xwarn = false; };
    return { label: 'Drivetrain', labelColor: 'bad', h: 520, title: 'Turn on xDrive off by Cancel hold?',
        text: 'Holding the cruise control Cancel key for 4 seconds while the car stands still in P switches xDrive off, ' +
            'and the same hold switches it back on. With xDrive off the car is rear-wheel drive: it grips less, and DSC ' +
            'and traction control behave differently. Use it only on a closed road or a track.\n\n' + xdriveDsc(m) + ' ' +
            'Supported: DSC_G30N (0F2850), and DSC_G20 (0F2510) with the engine off, until the next ignition. ' +
            'Paget96 Garage has not tested this on your car. Every command is read back from the DSC.',
        note: 'Stationary only. Never while driving.',
        buttons: [{ label: 'Cancel', run: close },
            { label: 'I understand, turn on', kind: 'bad', run: () => { if (m.settings) m.settings.set(XD.SETTING, true, 'user'); close(); } }] };
}
/** What a 4 s hold did (xdrive.js fire()), or the question before xDrive goes off. */
function xdriveMessage(m) {
    const r = m.ui.xmsg || {};
    if (r.ask) {
        const close = () => { m.ui.xmsg = null; if (m.xd) m.xd.cancelConfirm(); };
        return { label: 'Drivetrain', labelColor: 'bad', h: 480, title: 'Switch xDrive off?',
            text: 'DSC found on this car: ' + (r.dsc || 'unknown') + '. Switching xDrive off was researched on this DSC by ' +
                'other drivers; Paget96 Garage has not tested it on this car.\n\nThe car becomes rear-wheel drive until you ' +
                'hold Cancel 4 s again. Closed road or track only.',
            note: 'Stationary in P. Checked again before it is sent.',
            buttons: [{ label: 'Cancel', run: close },
                { label: 'Switch xDrive off', kind: 'bad', run: () => { m.ui.xmsg = null; if (m.xd) m.xd.confirmOff(); } }] };
    }
    const bad = r.mismatch || (r.sent && !r.ok);
    return { label: 'Drivetrain', labelColor: bad ? 'bad' : 'warm', h: 320, title: r.mismatch ? 'Read back did not match' : 'xDrive',
        text: String(r.text || ''), buttons: [{ label: 'OK', kind: 'primary', run: () => { m.ui.xmsg = null; } }] };
}

/** The warning before the DSC and DTC buttons of the Drift page go on (T138, stability.js). */
function dscWarning(m) {
    const close = () => { m.ui.dwarn = false; };
    return { label: 'Drift', labelColor: 'bad', h: 480, title: 'Turn on the DSC and DTC buttons?',
        text: 'The Drift page gets buttons for DSC on, DTC and DSC off, as the car\'s own DSC button. With DTC the car lets the ' +
            'wheels slip more; with DSC off nothing catches a slide. Use them only on a closed course.\n\nDTC and DSC off work only ' +
            'while the car stands still, DSC on always. Every new start of the car begins with DSC on.',
        note: 'Not tried on a car yet. The DSC button in the car always works.',
        buttons: [{ label: 'Cancel', run: close },
            { label: 'I understand, turn on', kind: 'bad', run: () => { if (m.settings) m.settings.set(DS.SETTING, true, 'user'); close(); } }] };
}

/* ---------- Engine: every value the engine unit answers (T321, I245) ---------- */

/** The Engine page's line per value: its label and how its number is written (dme.js DIDS names). */
const ENGINE_ROWS = { intake: ['Intake air', 'temp'], charge: ['Charge air', 'temp'], manifold: ['Manifold, abs', 'press'], kPa: ['Outside pressure', 'kPa'],
    boostTargetAbs: ['Boost target, abs', 'press'], torque: ['Torque', 'Nm'], pedal: ['Pedal', '%'], egt: ['Exhaust gas', 'temp'], wastegate: ['Wastegate open', '%'],
    wgDuty: ['Wastegate duty', '%'], knock: ['Knock, pulled back', 'deg'], lambda: ['Lambda', 'lambda'], rail: ['Fuel rail', 'rail'] };
const LINK_TINT = { LIVE: 'ok', 'NO ANSWER': 'bad', 'NO LINK': 'bad', DEMO: 'warm', WAITING: 'dim' };
/** How long the engine unit's link may take to open before the page says NO LINK (T758). */
const OPEN_MS = 10000;
/** The Engine page's chip before the link is open: NO LINK after a failed open or one pending OPEN_MS, else WAITING. */
function engineLinkState(failAt, openSince, now) {
    return failAt || (openSince && now - openSince >= OPEN_MS) ? 'NO LINK' : 'WAITING';
}
const hex2 = (b) => ('0' + (b & 255).toString(16)).slice(-2).toUpperCase();
/** One value as the page writes it, in the units set. */
function engineValue(U, kind, v) {
    if (!isNum(v)) return '--';
    if (kind === 'temp') return fix(U.temp(v), 0) + ' ' + U.tempU;
    if (kind === 'press') return fix(U.press(v), U.pressD) + ' ' + U.pressU;
    if (kind === 'rail') return fix(U.press(v), 0) + ' ' + U.pressU;
    if (kind === 'kPa') return fix(v, 1) + ' kPa';
    if (kind === 'Nm') return fix(U.torque(v), 0) + ' ' + U.torqueU;
    if (kind === 'lambda') return fix(U.mix(v), U.mixD) + (U.afr ? ' AFR' : '');
    if (kind === '%') return fix(v, 1) + ' %';
    if (kind === 'deg') return fix(v, 1) + ' °';
    return fix(v, 3);
}
/** The bytes that came, or the reason none did (dme.js note). */
function engineWhy(r) {
    if (r.raw) return r.raw.map(hex2).join(' ') + (r.why ? ', no value' : '') + (r.via ? ' (' + r.via + ')' : '');
    if (r.why === 'refused' && r.code != null) return 'refused, code ' + hex2(r.code);
    if (r.why === 'demo') return 'demo, nothing is read';
    return r.why || '--';
}
function pageEngine(cv, m) {
    if (m.ui.engCap) { pageCapture(cv, m); return; }
    const U = units(m), ui = m.ui, ev = (m.engineView && m.engineView()) || { state: 'WAITING', rows: [] };
    const state = LINK_TINT[ev.state] ? ev.state : 'WAITING';
    const rows = ev.rows && ev.rows.length ? ev.rows : Object.keys(DME.DIDS).map((k) => ({ id: k, name: DME.DIDS[k].name, raw: null, value: null, why: state === 'DEMO' ? 'demo' : state === 'NO LINK' ? 'no link' : 'reading' }));
    UI.card(cv, L, T, CW, UI.hh(), 'Engine unit, value by value', { info: INFO.engineUnit, infoIcon: true });
    const pwid = Math.ceil(cv.textWidth(state, 15, { font: 'bold' })) + 28;
    UI.pill(cv, R - 64 - pwid, T + 14, state, LINK_TINT[state]);
    const c1 = L + UI.pw(300), c2 = L + UI.pw(560), c3 = L + UI.pw(590), rowH = 30, y0 = T + 92;
    const per = Math.max(1, Math.floor((UI.bottom() - 70 - y0) / rowH)), off = Math.min(ui.engOff || 0, Math.max(0, rows.length - per));
    [['Value', L + 26], ['Identifier', c1], ['Bytes, or why none', c3]].forEach((h) => ltext(cv, h[0], h[1], T + 70, 14, C.dim));
    rtext(cv, 'Reads', c2, T + 70, 14, C.dim);
    rows.slice(off, off + per).forEach((r, k) => {
        const y = y0 + k * rowH, d = ENGINE_ROWS[r.name] || [r.name, ''], has = isNum(r.value);
        ltext(cv, d[0], L + 26, y, 17, C.text, null, c1 - L - 36);
        ltext(cv, r.id, c1, y, 17, C.dim, null, c2 - c1 - 110);
        rtext(cv, has ? engineValue(U, d[1], r.value) : '--', c2, y, 17, has ? C.text : C.dim, has ? 'bold' : null);
        const bad = !r.raw && (r.why === 'refused' || r.why === 'no answer' || r.why === 'busy');
        ltext(cv, engineWhy(r), c3, y, 16, r.raw ? C.text : bad ? C.amber : C.dim, null, R - 20 - c3);
    });
    const by = UI.bottom() - 58;
    if (off > 0) UI.button(cv, L + 20, by, 'Up', () => { ui.engOff = Math.max(0, off - per); }, { key: 'dlengup' });
    if (off + per < rows.length) UI.button(cv, R - 130, by, 'More', () => { ui.engOff = off + per; }, { key: 'dlengmore' });
    // Capture (T353): every value the car sends, 30 s on a standing car
    UI.button(cv, L + 150, by, 'Capture 30 s', m.capture && !m.isDemo() ? () => { ui.engCap = true; ui.capOff = 0; m.capture.start(); } : null, { key: 'dlengcap' });
}
/** The value of a capture row as text: numbers trimmed to what they need, enum names as they came. */
const capNum = (v) => (isNum(v) ? (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(+v.toPrecision(6))) : v == null ? '--' : String(v).length > 12 ? String(v).slice(0, 11) + '...' : String(v));
function pageCapture(cv, m) {
    const ui = m.ui, cv0 = m.capture ? m.capture.view() : { state: 'idle', rows: [], left: 0 };
    const say = { running: 'Capturing, ' + cv0.left + ' s left. Keep the car standing.', moved: 'The car moved: a capture runs only on a standing car.',
        nospeed: 'No speed from the car: a capture starts only on a car known to stand.',
        done: cv0.rows.length ? cv0.rows.length + ' values' + (cv0.rows.length >= CAP.MAX_ROWS ? ' (the first ' + CAP.MAX_ROWS + ')' : '') + ' in 30 s.' : 'Nothing came in 30 s.',
        idle: 'Not started.' }[cv0.state] || '';
    UI.card(cv, L, T, CW, UI.hh(), 'Capture, every value the car sent', { info: INFO.capture, infoIcon: true });
    ltext(cv, say, L + 26, T + 70, 16, cv0.state === 'moved' || cv0.state === 'nospeed' ? C.amber : C.dim, null, CW - 60);
    const c1 = L + UI.pw(760), c2 = L + UI.pw(1000), c3 = L + UI.pw(1240), c4 = R - 24, rowH = 28, y0 = T + 124;
    const per = Math.max(1, Math.floor((UI.bottom() - 70 - y0) / rowH)), rows = cv0.rows, off = Math.min(ui.capOff || 0, Math.max(0, rows.length - per));
    ltext(cv, 'Value', L + 26, T + 100, 14, C.dim);
    [['First', c1], ['Least', c2], ['Most', c3], ['Came', c4]].forEach((h) => rtext(cv, h[0], h[1], T + 100, 14, C.dim));
    rows.slice(off, off + per).forEach((r, k) => {
        const y = y0 + k * rowH, txt = r.min == null && r.texts.length > 1;
        ltext(cv, r.key, L + 26, y, 15, C.text, null, c1 - L - 26 - UI.pw(150));
        rtext(cv, capNum(r.first), c1, y, 15, C.text);
        rtext(cv, txt ? r.texts.length + ' names' : capNum(r.min), c2, y, 15, C.dim);
        rtext(cv, txt ? '' : capNum(r.max), c3, y, 15, C.dim);
        rtext(cv, String(r.count), c4, y, 15, r.count ? C.text : C.dim, 'bold');
    });
    const by = UI.bottom() - 58;
    UI.button(cv, L + 20, by, 'Back', () => { if (m.capture) m.capture.stop(); ui.engCap = false; }, { key: 'dlcapback' });
    if (off > 0) UI.button(cv, L + 150, by, 'Up', () => { ui.capOff = Math.max(0, off - per); }, { key: 'dlcapup' });
    if (off + per < rows.length) UI.button(cv, R - 130, by, 'More', () => { ui.capOff = off + per; }, { key: 'dlcapmore' });
    if (cv0.state !== 'running') UI.button(cv, L + 280, by, 'Again', m.capture && !m.isDemo() ? () => { ui.capOff = 0; m.capture.start(); } : null, { key: 'dlcapagain' });
}

/* ---------- one frame ---------- */

const PAGES = { Now: pageNow, 'Warm-up': pageWarmup, Cockpit: pageCockpit, Runs: pageRuns, Laps: pageLaps, 'Lap times': pageLapTimes, Drift: pageDrift, Steering: pageSteering, Dyno: pageDyno, Shifts: pageShifts, Bottleneck: pageBottleneck, Correction: pageCorrection, Tyres: pageTyres, xDrive: pageXdrive, Incline: pageIncline, Boost: pageBoost, Temps: pageTemps, 'Fuel mix': pageFuel, Engine: pageEngine, Log: pageLog, Compare: pageCompare, Clips: pageClips };

/** Draw one frame of what model.ui shows. t: seconds (the animations). */
function draw(cv, m, t) {
    const ui = m.ui;
    ART.setEngine(m.car());
    if (ui.view === 'help') {
        const topics = TOPICS.filter((tp) => !tp.needs || (tp.needs === 'warmup' ? hasWarmup(m) : tp.needs === 'petrol' ? hasPetrol(m) : tp.needs === 'xdrive' ? tabsFor(m).indexOf('xDrive') >= 0 : tp.needs === 'incline' ? tabsFor(m).indexOf('Incline') >= 0 : m.has(tp.needs))).concat([UI.DEMO_TOPIC, UI.REPORT_TOPIC, UI.DATA_TOPIC]);
        if (ui.topic >= topics.length) ui.topic = 0;
        UI.howToUse(cv, topics, ui.topic, t, { title: NAME, onSelect: (i) => { ui.topic = i; },
            onBack: () => { ui.view = 'main'; }, onSettings: () => { ui.view = 'settings'; } });
    } else if (ui.view === 'settings' && m.report && m.report.active()) {
        UI.reportPage(cv, m.report, t, { title: NAME, onHelp: () => { m.report.close(); ui.view = 'help'; } });
    } else if (ui.view === 'settings') {
        const vals = {};
        UI.DISPLAY_SETTINGS.concat(APP_ROWS).forEach((r) => { vals[r.key] = m.setting(r.key); });
        vals.demoCar = m.setting('demoCar');
        const rows = (m.isDemo() ? [E.DEMO_ROW] : []).concat(APP_ROWS.filter((r) => (r.key === 'boostTarget' || r.key === 'boostMax' ? m.has('boost') : r.key === 'tyreTarget' ? m.has('tyres') : r.key === 'tankSize' ? hasPetrol(m) : true)))
            // the xDrive switch's line under it: what the hold does now, while it is on (the status readout)
            .map((r) => (r.key === XD.SETTING && m.xd && (m.xd.on || m.xd.view().off) ? Object.assign({}, r, { hint: m.xd.view().text }) : r))
            // the driver's own warnings (T590): only for a value this car shows; temperatures named in °F for Imperial
            .filter((r) => { const w = WR.ROWS.filter((x) => x.key === r.key)[0]; return !w || m.has(w.value === 'tyreLow' ? 'tyres' : w.value); })
            .map((r) => (r.warnTemp && units(m).imp ? Object.assign({}, r, { options: r.options.map((o) => (o[0] ? [o[0], Math.round(units(m).temp(o[0])) + ' ' + units(m).tempU] : o)) }) : r));
        UI.settingsPage(cv, rows, vals, (k, val) => {
            // xDrive by Cancel hold (I50): turning it on asks first; it stays Off until the warning is confirmed
            if (k === XD.SETTING && val === true && m.setting(k) !== true) { ui.xwarn = true; return; }
            if (k === DS.SETTING && val === true && m.setting(k) !== true) { ui.dwarn = true; return; }
            if (m.settings) m.settings.set(k, val);
        }, { car: true, title: NAME, appLabel: 'Datalog',
            onBack: () => { ui.view = 'main'; }, onHelp: () => { ui.view = 'help'; }, onReport: m.report ? () => m.report.open() : null, onLog: m.report ? () => m.report.openLog() : null });
        UI.dialogHold(cv, 'dlxdrive', ui.xwarn ? xdriveWarning(m) : null, t);
        UI.dialogHold(cv, 'dldsc', ui.dwarn ? dscWarning(m) : null, t);
        UI.dialogHold(cv, 'dlxdfire', ui.xmsg ? xdriveMessage(m) : null, t);
    } else {
        head(cv, m);
        PAGES[ui.page](cv, m, t);
        UI.dialogHold(cv, 'dldsc', ui.dwarn ? dscWarning(m) : null, t);
        UI.dialogHold(cv, 'dlxdfire', ui.xmsg ? xdriveMessage(m) : null, t);
    }
    UI.overlay(cv, t);
}

module.exports = { draw, TABS, tabsFor, NAME, units, splitRows, PAGES, CK, sets, fuelInputs, coolingWords, warnOn, tileSpec, heldRpm, engineLinkState, OPEN_MS };

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
// The reading plan (which values, how often, the stretch learning between two charge readings) follows eDrive's
// main.js and live.js (idrive7-apps, Copyright (c) 2026 cauliflowermossgrape, MIT License; see NOTICE).
'use strict';
/**
 * Electric: the car's wiring. Broadcast signals and read-only UDS replies go into live values, model.js learns
 * from them, pages.js draws them. Electric only reads, but for the driving mode of a plug-in hybrid, and that only when
 * the driver turned it on in Settings (modes.js: Battery Control at every start, Sport at a low charge).
 *
 * Signals (each optional): speed (Vehicle2), engine speed (CDS: a hybrid's engine on or off), outside
 * (EnvironmentalInformation), climate on / A/C / blower (ClimateMaster, Climate2), seat and wheel heating (Climate,
 * SteeringWheelClimate), the battery's temperature (Efficiencytainment2), the driving mode (FES, MDrive), the trip
 * computer's average and the cluster's clock, for the car's time zone (KombiIF), the car locked and left (VehicleCondition).
 * Reads (kit/readonly-diag.js, which refuses anything that is not a read; identifiers in app.json config):
 *   the charge every 15 s (5 s while a page is shown), the pack's voltage and current every second while shown
 *   (every 5 s while driving, for this drive's energy), cells, temperatures and limits every 5 s while the Battery
 *   page is shown, the usable energy once a minute (an EV), the health once a week; on a car without a high-voltage
 *   battery the 48 V battery and converter. Nothing while the car is locked and left, or parked for 3 minutes with
 *   the app unused for 10, so the car can sleep.
 * For other apps: /tmp/p96-electric.json (lib/engine.js ELECTRIC_SHARE) with the charge, the range and charging.
 * The battery's unit is asked by one of our apps at a time (lib/battshare.js, T711, I217): a charge or a pack voltage and
 * current another of our apps read in the last 3 s is taken instead of asking, the car is asked only when no other app
 * of ours is asking it, and what Electric read is put there for the others (model.js hvShared, hvReadings).
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mgu = require('./kit/mgu');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const Sleep = require('./kit/sleep');
const durable = (function () { try { return require('./kit/durable'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('../../kit/runtime/durable'); } })();
const UI = require('./garage_ui');
const E = require('./garage_engine');
const Report = require('./garage_report');
const { DriveMode } = require('./garage_drivemode');
const M = require('./model');
const Modes = require('./modes');
const P = require('./pages');
const G = (function () { try { return require('./garage_guard'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('../../lib/guard'); } })();
const BS = (function () { try { return require('./garage_battshare'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('../../lib/battshare'); } })();

const KW_HIST = 120;
const SOH_EVERY = 7 * 86400000;

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        // a timer or callback of the app's own that throws or rejects is logged (once a minute per name, with the count) and
        // keeps running: uncaught, the app ends, and on the head unit a crash wipes its data folder (F229, F286, T659)
        const guard = new G.Guard(log, { tag: 'electric' });
        const safe = (name, fn) => guard.wrap(name, fn);
        UI.attach(ctx);
        const cfg = ctx.spec.config || {}, SC = cfg.scaling || {};
        const sc = (k, raw) => M.Car.scaled(SC[k], raw);
        const val = (k) => { const v = settings.get(k); return v !== undefined && v !== null ? v : P.DEFAULTS[k]; };
        const now = () => Date.now();
        // the read pacing and the parked rule run on a steady clock: the head unit's own clock can be set back by years (F401)
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };
        UI.T.source(() => val('timeZone'));
        const usingDemo = () => UI.demoOn(val('demo'));

        /* ---------- saved: what this car answered and learned ---------- */
        const FILE = path.join(ctx.dataDir, 'electric.json');
        let saved = {};
        try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (e) { /* first start */ }
        const st = { range: saved.range || {}, charges: saved.charges || {}, drives: saved.drives || {}, starts: saved.starts || [],
            tank: saved.tank || {}, soh: saved.soh, sohT: saved.sohT || 0, sohHist: saved.sohHist || [], cap: saved.cap, pick: saved.pick || {}, sign: saved.sign || {} };
        const detect = new M.Detect({ get: () => saved.facts || null, set: () => { dirty = true; } });
        const model = new M.RangeModel(st.range), charges = new M.Charges(st.charges), drives = new M.Drives(st.drives), tank = new M.Tank(st.tank);
        // the power's sign: app.json's until the charge level has shown which way this car counts the current (F427)
        const signer = new M.PowerSign(st.sign, cfg.powerSign);
        let dirty = false, savedAt = 0;
        function save() {
            if (!dirty) return;
            dirty = false; savedAt = mono();
            try {
                // flushed to the disk before the swap: the car sends no stop when it switches off (kit/durable.js, F215)
                durable.writeWhole(FILE, JSON.stringify({ v: 1, facts: detect.facts, range: st.range, charges: st.charges, drives: st.drives, tank: st.tank, starts: st.starts,
                    soh: st.soh, sohT: st.sohT, sohHist: st.sohHist, cap: st.cap, pick: st.pick, sign: st.sign }), { fs });
            } catch (e) { log.warn('save: ' + e); }
        }
        const kind = () => M.kindOf(val('drive'), detect.facts, null);

        /* ---------- the driving mode switched for the driver (modes.js), off until turned on in Settings ---------- */
        const FES = 'de.bmw.infotainment.drivingexcitement.FES';
        const modes = new Modes.ModeSwitch({ log: log, justBooted: () => os.uptime() < 300, write: (v) => {
            const s = subs.filter((q) => q.iface === FES && q.proxy)[0];
            return s ? ctx.signals.set(s.proxy, 'fesVehicleDynamicSwitchHMI', v, 4000) : Promise.reject(new Error('the car\'s mode switch is not there'));
        } });
        const carState = (v) => { const n = Sleep.stateOf(v); if (n !== null) { live.left = n <= 3; modes.car(n, now()); } };

        /* ---------- live values from the signals ---------- */
        const live = { soc: null, socT: 0, outside: null, speed: null, speedT: 0, rpm: null, rpmT: 0, climate: null, ac: null, blower: null,
            seats: {}, wheel: null, batt: null, mode: null, fuelAvg: null, left: false, kw: null, kwT: 0, packV: null, amps: null,
            cells: null, cellsAsked: false, coolant: null, limits: null, usable: null, stored: null, b48: null, dc: null, v12: null, lastMove: 0, pace: null,
            packVT: 0, carSoc: null, carSocT: 0 };
        const driveMode = new DriveMode();       // the mode shown (lib/drivemode.js)
        const kwHist = [];
        // the power as fast as the cluster's eDRIVE needle, learned from the pack's own readings (model.js FastKw, I186)
        const fast = new M.FastKw();
        let needleSeen = false, carSocSeen = false;
        // a raw value written to the log when it changes, at most 50 lines a start per name (T90)
        const rawLast = {}, rawCount = {};
        const rawLog = (name, v) => {
            if (kind() === 'bev' || kind() === 'none') return;
            let j; try { j = JSON.stringify(v); } catch (e) { return; }
            if (j === undefined || rawLast[name] === j || (rawCount[name] || 0) >= 50) return;
            rawLast[name] = j; rawCount[name] = (rawCount[name] || 0) + 1;
            log.info(name + ': ' + (j.length > 300 ? j.slice(0, 300) + '...' : j));
        };
        let kwSeq = 0, lastCar = 0;
        const entries = (v, key, out) => {
            out = out || [];
            if (v && typeof v === 'object') { if (key in v) out.push(v); else Object.keys(v).forEach((k) => entries(v[k], key, out)); }
            return out;
        };
        const one = (v, key) => { const e = entries(v, key)[0]; return e ? e[key] : undefined; };
        const onOff = (x) => (x === true || x === 1 || /(_EIN|_ON|^EIN|^ON)$/.test(String(x)) ? true : x === false || x === 0 || /(_AUS|_OFF|^AUS|^OFF)$/.test(String(x)) ? false : null);
        const anyOn = (v, key) => { const xs = entries(v, key).map((e) => onOff(e[key])).filter((x) => x !== null); return xs.length ? xs.some((x) => x) : null; };
        // the stretch since the last charge reading: km, and whether the engine ran or the climate changed (what it may teach)
        const seg = { km: 0, engine: false, engineAll: false, climate: null, mixed: false, comfort: 0 };
        const climateNow = () => (live.ac ? 'ac' : live.climate);
        const climateSet = () => { const c = climateNow(); if (c !== null && seg.climate !== null && c !== seg.climate) seg.mixed = true; };
        let lastSpeedT = 0;
        // a plug-in hybrid's charge against where its engine starts: true more than 3 points above it, false at it,
        // null without a charge of the last minute (I172)
        const chargeLeft = (t) => {
            if (kind() !== 'phev' || !M.isNum(live.soc) || !(t - live.socT < 60000)) return null;
            return live.soc > M.reserveOf('phev', val('reserve'), val('evReserve'), st.starts) + 3;
        };
        // moving only on a speed the car sent in the last 5 s: one that never came, or stopped coming, is not moving (F249).
        // Vehicle2 is re-read every second, so a car that drives keeps it fresh
        const moving = (t) => M.isNum(live.speed) && live.speed > 3 && t - live.speedT < 5000;
        const watches = [
            ['de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: (v) => { const a = sc('ambient', v && v.temperatureExterior); if (a !== null) live.outside = a; } }],
            ['de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: (v) => {
                const k = v && v.speedVehicleCentreOfGravity, t = now();
                live.speed = M.Car.speedKmh(k);
                if (!M.isNum(live.speed)) return;
                lastCar = t; live.speedT = t;
                const engineOn = M.isNum(live.rpm) && live.rpm > 400 && t - live.rpmT < 5000;
                if (lastSpeedT) {
                    const dt = M.clamp(t - lastSpeedT, 0, 2000);
                    seg.km += live.speed * dt / 3600000;
                    if (live.speed > 3 && !engineOn) live.pace = live.pace === null ? live.speed : live.pace + (live.speed - live.pace) * (dt / 1000) / (dt / 1000 + 300);
                }
                if (live.speed > 3) live.lastMove = mono();
                lastSpeedT = t;
                drives.feed(t, { speed: live.speed, rpm: kind() === 'bev' ? null : live.rpm, kw: M.isNum(live.kw) && t - live.kwT < 10000 ? live.kw : null, bev: kind() === 'bev',
                    oil: live.oil, coolant: live.coolant12, fuelL: live.fuelL, left: chargeLeft(t) });
            } }],
            ['de.bmw.infotainment.vehicle.CDS', { statusEngineTemperature: (v) => {
                const o = v && v.temperatureEngineOilDrive, c = v && v.temperatureEngineDrive;
                const oc = E.engineTemp(o, 'oil'), cc = E.engineTemp(c, 'coolant');   // F307: out of range is no value
                if (oc !== null) live.oil = oc;
                if (cc !== null) live.coolant12 = cc;
            }, statusEngineSpeed2: (v) => {
                if (kind() === 'bev') { live.rpm = null; return; }
                const r = sc('rpm', v && v.actualValueRPMEngineCrankshaft);
                if (r === null || r < 0 || r > 12000) return;
                const was = live.rpm;
                live.rpm = r; live.rpmT = now();
                if (r > 400) seg.engine = true; else if (r < 300) seg.engineAll = false;
                // an engine start while driving at a low charge: where this car stops driving on electricity
                if (M.isNum(was) && was < 300 && r > 600 && M.isNum(live.speed) && live.speed > 3 && M.isNum(live.soc) && now() - live.socT < 60000) {
                    const s = M.engineStart(st.starts, live.soc);
                    if (s !== st.starts) { st.starts = s; dirty = true; }
                }
            } }],
            ['de.bmw.infotainment.climate.climatemaster.ClimateMaster', {
                statusClimateSystemOn: (v) => { const on = anyOn(v, 'airConditioningOn'); if (on !== null) { live.climate = on; climateSet(); } },
                statusAirCondAC: (v) => { const on = anyOn(v, 'acButton'); if (on !== null) { live.ac = on; climateSet(); } },
            }],
            ['de.bmw.infotainment.climate.Climate2', { statusAirConditionDRStatus: (v) => { const b = M.Car.blower(one(v, 'statusBlowerSettingDR')); if (b !== null) live.blower = b; } }],
            ['de.bmw.infotainment.climate.Climate', {
                statusSeatHeatingDR: (v) => { const l = M.Car.seat(one(v, 'statusSeatHeaterDR')); if (l !== null) live.seats.DR = l; },
                statusSeatHeatingPS: (v) => { const l = M.Car.seat(one(v, 'statusSeatHeaterPS')); if (l !== null) live.seats.PS = l; },
            }],
            ['de.bmw.body.steeringwheelcomfort.SteeringWheelClimate', { heatingState: (v) => { const h = one(v, 'heating'); if (typeof h === 'boolean') live.wheel = h; } }],
            ['de.bmw.infotainment.drivingexcitement.Efficiencytainment2', { statusBatteryTemperature: (v) => {
                const e = entries(v, 'actualValueTemperatureHighVoltageStorage')[0];
                if (e) live.batt = { avg: sc('batteryTemp', e.actualValueTemperatureHighVoltageStorage), min: sc('batteryTemp', e.actualValueTemperatureHighVoltageStorageMinimum),
                    max: sc('batteryTemp', e.actualValueTemperatureHighVoltageStorageMaximum) };
            }, statusPowerRelativHybrid: (v) => {
                // the cluster's eDRIVE needle: electric drive and recuperation as shares of their most, sent as it moves
                const e = entries(v, 'displayActualValuePowerRelativeDrivingElectric')[0];
                if (!e || kind() === 'none') return;
                if (!needleSeen) { needleSeen = true; log.info('eDRIVE needle: drive ' + e.displayActualValuePowerRelativeDrivingElectric + ', recuperation ' + e.displayActualValuePowerRelativeRecuperation); }
                fast.needle(e.displayActualValuePowerRelativeDrivingElectric, e.displayActualValuePowerRelativeRecuperation, now());
            }, statusChargeOfBatteryHybrid: (v) => {
                // the car's own charge: a second source, shown only while ours is silent, not confirmed, never learned from (T108)
                const raw = one(v, 'displayChargingConditionHighVoltageStorage');
                if (raw === undefined) return;
                if (!carSocSeen) { carSocSeen = true; log.info('car charge (Efficiencytainment2): raw ' + JSON.stringify(raw)); }
                const p = M.carSocPct(raw);
                if (p !== null) { live.carSoc = p; live.carSocT = now(); }
            } }],
            // a plug-in hybrid's engine start reason and coasting: their values are not known yet, so only the raw
            // value goes to the log as it changes, nothing shown (T90, I68)
            ['de.bmw.infotainment.drivingexcitement.Efficiencytainment', {
                statusReasonPowerUpCombustionEngine: (v) => rawLog('engine start reason', v),
                statusPowerTrainSailing: (v) => rawLog('coasting', v),
            }],
            [FES, { statusFESVehicleDynamicSwitchHMI: (v) => {
                const raw = (v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v);
                modes.mode(raw, now());      // the switch goes by the car's own mode only, never by M Drive's setting
                if (M.driveModeOf(raw)) { driveMode.fromCar(raw, true); live.mode = M.driveModeOf(driveMode.now()); }
            } }],
            // an M car's own engine setting: the usual mode above can stay at Comfort there (F121)
            ['de.bmw.infotainment.misc.MDrive', { controlDisplayMSystems: (v) => { if (driveMode.fromM(v)) live.mode = M.driveModeOf(driveMode.now()); } }],
            ['de.bmw.infotainment.KombiIF', { statusRangeTankStatus: (v) => {
                const l = M.Car.fuelL(v && v.fluidLevelFuelTank);
                if (l === null || kind() === 'bev') return;
                live.fuelL = l;
                if (tank.reading(live.fuelL, now(), UI.T.carTime)) dirty = true;
            }, statusBordcomputerAverage: (v) => {
                if (!v || !{ 1: true, VERBRAUCH_IN_L_S_100KM: true }[v.statusUnitOfMeasurementConsumptionBC]) return;
                live.fuelAvg = E.fuelAvgL100(v.consumptionAverage1BC1);   // 2093 and up: no value (F358)
            }, statusShowTimeDate: (v) => UI.T.cluster(v) }],   // the cluster's clock: Time zone Auto (lib/cartime.js)
            ['de.bmw.infrastructure.VehicleCondition', {
                // 1 to 3: parked, nobody in the car; a car may send only one of the two fields (kit/sleep.js)
                VehicleCondition: carState, vehicleConditionNoCrc: carState,
            }],
        ];
        // Vehicle2: the car sends its speed only when it changes, so at a steady speed the km went uncounted (F315)
        const POLL = { Vehicle2: 1000, Climate: 15000, SteeringWheelClimate: 15000, ClimateMaster: 10000, Climate2: 10000, KombiIF: 15000, Efficiencytainment2: 30000 };
        // re-read only while Electric is shown (T706, kit signals.js hiddenPoll): the blower, which nothing learns from.
        // Every field a drive's consumption, the range learning, the charge log, the tank, the mode switch or the car's
        // clock uses keeps its re-read while hidden; a change the car sends still comes in either way.
        const SHOWN_ONLY = { Climate2: true };
        const subs = [];
        // every watch answered (an error too) and nothing came: the header says so instead of waiting for ever (F249)
        let settled = 0;
        watches.forEach((w) => {
            const short = w[0].split('.').pop();
            const opts = POLL[short] ? (SHOWN_ONLY[short] ? { pollMs: POLL[short], hiddenPoll: false } : { pollMs: POLL[short] }) : undefined;
            ctx.signals.watch(w[0], '1', w[1], log, opts)
                .then((s) => { settled++; subs.push(s); log.info('signal ' + short + (s.error ? ' error: ' + s.error : ' subscribed')); })
                .catch((e) => { settled++; log.warn('signal ' + short + ': ' + (e && e.message || e)); });
        });

        /* ---------- the screen state ---------- */
        const V = { page: 'main', tab: 0, topic: 0 };
        let shown = false, lastUser = mono();
        const touch = () => { lastUser = mono(); };
        const tabName = () => { const t = P.tabsFor({ kind: kind(), settings: { readings: val('readings') } }); return t[Math.min(V.tab, t.length - 1)]; };

        /* ---------- reading the car ---------- */
        let link = null, linkFailed = false, busy = false;
        const raws = {};
        const back = new M.Backoff();
        const due = {};
        const pinAt = {};               // name -> when a candidate last gave its value (T761)
        const every = (k, ms) => { const t = mono(); if (due[k] && t - due[k] < ms) return false; due[k] = t; return true; };
        async function getLink() {
            if (link || linkFailed) return link;
            const l = new ReadOnlyDiag(ctx.signals, log);
            try { await l.init(); link = l; } catch (e) { linkFailed = true; log.warn('diagnostic link: ' + e); }
            return link;
        }
        /** One candidate: the reply (or null), noted for the Readings page. */
        async function ask(name, c) {
            const ecu = c.ecu == null ? cfg.ecu : c.ecu, did = parseInt(c.did, 16), id = ('0' + ecu.toString(16)).slice(-2).toUpperCase() + ' ' + c.did;
            const accept = (u) => (u[0] === 0x62 && ((u[1] << 8) | u[2]) === did) || (u[0] === 0x7F && u[1] === 0x22);
            let r = null;
            try { r = await link.physical(ecu, 0x22, [did >> 8, did & 0xFF], c.timeoutMs || 1500, accept); } catch (e) { r = null; }
            raws[name] = { name: name, id: id, ok: !!(r && r[0] === 0x62), bytes: r ? r.map((b) => ('0' + b.toString(16)).slice(-2).toUpperCase()).join(' ') : '',
                why: !r ? 'no reply' : r[0] === 0x7F ? 'refused (NRC ' + ('0' + r[2].toString(16)).slice(-2).toUpperCase() + ')' : '' };
            return r;
        }
        /** A value's candidates, the one that answered last first: { value (fields or a number or an array), outcome }. */
        async function read(name, list, shape) {
            list = list || [];
            // the one that answered in the last 35 s is the only one asked: a miss stays a miss (M.readOrder, T761)
            const order = M.readOrder(list.length, st.pick[name] || 0, pinAt[name], mono());
            let outcome = 'none';
            for (let k = 0; k < order.length; k++) {
                if (live.left) break;           // locked and left during a round: the rest of it is not asked
                const i = order[k], c = list[i];
                if (!back.due(name + i, mono())) continue;
                const r = await ask(name, c), o = M.outcomeOf(r);
                if (o !== 'none') outcome = outcome === 'value' ? outcome : o;
                let v = null;
                if (r && r[0] === 0x62) {
                    if (c.array) v = M.decodeArray(r, c);
                    else if (c.fields) v = M.decodeFields(r, c);
                    else { const x = M.decodeFields(r, { did: c.did, fields: { v: c } }); v = x ? x.v : null; }
                }
                back.note(name + i, v !== null, mono(), r);
                if (v !== null) { raws[name].value = v; pinAt[name] = mono(); if (st.pick[name] !== i) { st.pick[name] = i; dirty = true; } return { value: v, outcome: 'value' }; }
                if (shape === 'first' && o === 'value') return { value: null, outcome: o };
            }
            return { value: null, outcome: outcome };
        }
        const kppNow = () => M.kwhPerPct(kind(), kind() === 'bev' ? val('newKwhEv') : val('newKwh'), M.sohOf(kind(), st.soh, live.usable, val('newKwhEv')), live.usable);
        const comfortNow = () => M.comfortKw(live.seats, live.wheel);
        function onSoc(soc, t) {
            const prev = charges.st.lastSoc, h = (t - (charges.st.lastSocT || t)) / 3600000, bev = kind() === 'bev';
            const awake = bev ? t - live.speedT < 5000 : t - live.rpmT < 5000;
            const held = !bev && M.isNum(prev) && Math.min(prev, soc) <= M.HOLD_TOP + 1;
            const climate = seg.mixed ? 'mixed' : seg.climate;
            if (!held && M.isNum(prev) && h > 0 && h < 120 / 3600 && awake && !charges.st.session) {
                model.scale = bev ? M.clamp(0.12 / Math.max(0.01, kppNow()), 0.05, 1) : 1;
                if (!seg.engine) model.learn(prev - soc, h, seg.km, live.outside, kppNow(), climate, (seg.comfort + comfortNow()) / 2);
                else if (!bev && seg.engineAll) model.learnEngine(prev - soc, h, seg.km);
                dirty = true;
            }
            const engine = M.isNum(live.rpm) && live.rpm > 400 && t - live.rpmT < 5000;
            seg.km = 0; seg.engine = engine; seg.engineAll = engine; seg.climate = climateNow(); seg.mixed = false; seg.comfort = comfortNow();
            if (charges.reading(soc, t, { moving: moving(t), engine: engine, kwhPerPct: kppNow(), kw: M.isNum(live.kw) && t - live.kwT < 10000 ? live.kw : null,
                battT: live.batt ? live.batt.avg : null })) dirty = true;
            live.soc = soc; live.socT = t; modes.charge(soc, t);
            const signWas = signer.sign;
            if (signer.soc(soc)) {
                dirty = true;
                if (signer.sign !== signWas) log.info('power sign learned from the charge level: ' + signer.sign + ' (app.json ' + signer.start + ')');
            }
            if (dirty && mono() - savedAt > 120000) save();
        }
        /* ---------- one reader of the battery's unit among our apps (lib/battshare.js, T711, I217) ---------- */
        const ME = 'p96_electric', share = new BS.BattShare({ app: ME }), mine = {};
        /** A group (model.js HV_GROUPS) another of our apps read in the last 3 s, or null. */
        const others = (group) => { try { return M.hvShared(share.list('', BS.FRESH_MS), group, now(), ME); } catch (e) { return null; } };
        const putMine = () => { try { const r = M.hvReadings(mine, now()); if (Object.keys(r).length) share.put(r); } catch (e) { /* the others read for themselves */ } };
        // this round's claim: null not asked yet, true Electric may ask the car, false another of our apps is asking it
        let claim = null;
        const mayAsk = () => { if (claim === null) { try { claim = share.claim(); } catch (e) { claim = true; } } return claim; };
        // a value due while another app asks: due again at the next tick, never a whole interval later
        const turn = (k) => { if (mayAsk()) return true; due[k] = 0; return false; };
        async function poll() {
            if (busy || usingDemo() || linkFailed) return;
            const m = mono(), allowed = M.readsAllowed({ left: live.left, now: m, lastMove: live.lastMove, lastUser: shown ? m : lastUser });
            if (!allowed) return;
            busy = true;
            try {
                if (!(await getLink())) return;
                const k = kind(), name = shown ? tabName() : null;
                if (k === 'unknown' || M.hasHv(k)) {
                    if (every('soc', shown ? 5000 : 15000)) {
                        const o = others('soc');
                        // (another of our apps read the high voltage battery's charge: this car has one)
                        if (o) { detect.hv('value', false); onSoc(o.values.hvSoc, now()); }
                        else if (turn('soc')) {
                            const r = await read('soc', cfg.soc, 'first');
                            detect.hv(r.outcome, false);
                            if (M.isNum(r.value)) { onSoc(r.value, now()); mine.hvSoc = r.value; mine.hvSocT = now(); putMine(); }
                        }
                    }
                    if (M.hasHv(kind())) {
                        if ((kind() === 'bev' || detect.facts.hybrid) && every('energy', 60000) && turn('energy')) {
                            const r = await read('energy', cfg.energy);
                            if (r.value) { live.usable = r.value.cap; live.stored = r.value.stored; detect.energy(r.value.cap); if (M.isNum(r.value.cap)) st.cap = r.value.cap; }
                        }
                        const wantPower = shown && (name === 'Energy' || name === 'Range') ? 1000 : moving(now()) ? 5000 : 15000;
                        const o = every('power', wantPower) ? others('power') : undefined;
                        if (o !== undefined && (o || turn('power'))) {
                            let v = null, a = null;
                            if (o) { v = o.values.hvV; a = o.values.hvA; }
                            else {
                                const vr = await read('hvV', cfg.hvV), ir = await read('hvI', cfg.hvI);
                                v = vr.value && vr.value.v; a = ir.value && ir.value.a;
                                // a busy miss of the voltage takes the last one for 10 s: the pack's voltage moves slowly (I186)
                                if (M.isNum(v)) live.packVT = now();
                                else if (M.isNum(a) && M.isNum(live.packV) && now() - live.packVT < 10000) v = live.packV;
                                if (M.isNum(v) && M.isNum(a)) { mine.hvV = v; mine.hvA = a; mine.hvPowT = now(); putMine(); }
                            }
                            if (M.isNum(v)) live.packV = v;
                            signer.power(now(), M.powerKw(v, a, 1));
                            const kw = M.clampKw(M.powerKw(v, a, signer.sign), live.limits);  // F90: never past the pack's limits
                            if (M.isNum(kw)) {
                                live.kw = kw; live.kwT = now(); if (charges.power(live.kwT, kw, live.batt ? live.batt.avg : null)) dirty = true;
                                // learned only from our own reading, on electricity, rolling: the needle shows the motor (I186)
                                const t2 = live.kwT, eng = M.isNum(live.rpm) && live.rpm >= 350 && t2 - live.rpmT < 5000;
                                fast.reading(kw, t2, !o && !eng && M.isNum(live.speed) && live.speed > 1.5 && t2 - live.speedT < 5000);
                            }
                        }
                        if (shown && name === 'Battery' && every('slow', 5000) && turn('slow')) {
                            const cv = await read('cellV', cfg.cellV);
                            live.cellsAsked = true;
                            if (Array.isArray(cv.value)) live.cells = cv.value;
                            const ct = await read('cellT', cfg.cellT); if (ct.value) live.batt = { avg: ct.value.avg, min: ct.value.min, max: ct.value.max };
                            const co = await read('coolant', cfg.coolant); if (co.value) live.coolant = co.value.t;
                            const li = await read('limits', cfg.limits);
                            if (li.value && M.isNum(live.packV)) live.limits = { chargeKw: li.value.chargeA * live.packV / 1000, dischargeKw: li.value.dischargeA * live.packV / 1000 };
                        }
                        // the drive motor, its inverter and the charger (T591): their identifiers are not yet confirmed on a car,
                        // so they are asked only while the Readings page is shown, and shown there decoded beside their bytes
                        if (shown && name === 'Readings' && every('drive', 5000) && turn('drive')) {
                            await read('motorT', cfg.motorT); await read('inverterT', cfg.inverterT); await read('charger', cfg.charger);
                        }
                        // a health saved under a date still to come (the clock was wrong then, or is now) counts as old
                        if (kind() === 'phev' && (st.sohT > now() || now() - st.sohT > SOH_EVERY) && every('soh', 3600000) && turn('soh')) {
                            const r = await read('soh', cfg.soh);
                            if (M.isNum(r.value)) { st.soh = r.value; st.sohT = now(); st.sohHist = M.sohMonth(st.sohHist, now(), r.value, UI.T.carTime); dirty = true; }
                        }
                        if (kind() === 'bev' && M.isNum(live.usable) && every('sohev', SOH_EVERY)) {
                            const s = M.sohOf('bev', null, live.usable, val('newKwhEv'));
                            if (M.isNum(s)) { st.sohHist = M.sohMonth(st.sohHist, now(), s, UI.T.carTime); dirty = true; }
                        }
                    }
                }
                if ((kind() === 'mhev' || (detect.facts.noHybrid && !detect.facts.no48)) && every('b48', shown ? 5000 : 30000) && turn('b48')) {
                    const r = await read('b48', cfg.b48, 'first');
                    detect.b48(r.outcome, false);
                    if (r.value) live.b48 = r.value;
                    if (kind() === 'mhev') { const d = await read('dc48', cfg.dc48); if (d.value) { live.dc = d.value; live.v12 = d.value.v12; } }
                }
            } catch (e) { log.warn('read: ' + e); }
            finally {
                busy = false;
                if (claim) { try { share.release(); } catch (e) { /* old after 2.5 s anyway */ } }
                claim = null;
            }
        }

        /* ---------- this drive's energy, the power trace, the shared file ---------- */
        const energy = new M.DriveEnergy();
        let histAt = 0, shareAt = 0;
        const SHARE = E.ELECTRIC_SHARE;
        const state = () => buildState(now());
        setInterval(safe('drive energy', () => {
            const t = now();
            if (!usingDemo()) {
                const kwOk = M.isNum(live.kw) && t - live.kwT < 10000;
                if (kind() === 'phev') modes.tick(t, { start: val('bcStart') === true, low: val('lowMode'), at: val('lowAt') });
                energy.feed(t, kwOk ? live.kw : null, moving(t), live.climate === false ? 0 : null);
            }
            if (t - histAt >= 1000) {
                histAt = t;
                const d = usingDemo() ? M.Demo.values(t, P.DEMO_KIND[val('demoCar')] || 'phev').kw : (M.isNum(live.kw) && t - live.kwT < 10000 ? live.kw : null);
                kwHist.push(d); if (kwHist.length > KW_HIST) kwHist.shift(); kwSeq++;
            }
            if (t - shareAt >= 10000 && !usingDemo() && M.hasHv(kind()) && M.isNum(live.soc)) {
                shareAt = t;
                const S = state();
                try {
                    durable.writeWhole(SHARE, JSON.stringify({ t: t, kind: S.kind, soc: live.soc, range: S.est ? S.est.mid : null, charging: !!S.charging,
                        kw: live.kw, eta: S.charging ? M.chargeEta(live.soc, Number(val('target')) || 80, -live.kw, S.kpp) : null, target: Number(val('target')) || 80 }), { fs });
                } catch (e) { /* another app reads it when it can */ }
            }
            return poll();
        }), 250);
        setInterval(safe('save', () => { if (drives.cur) dirty = true; save(); }), 60000);

        /* ---------- the state the pages draw ---------- */
        function buildState(t) {
            const st2 = {};
            Object.keys(P.DEFAULTS).forEach((k) => { st2[k] = val(k); });
            if (usingDemo()) {
                const S = P.sample(t, P.DEMO_KIND[val('demoCar')] || 'phev', true, st2);
                S.kwHist = kwHist.slice(); S.kwSeq = kwSeq;
                return S;
            }
            const k = kind(), v = Object.assign({}, live), bev = k === 'bev', newKwh = bev ? val('newKwhEv') : val('newKwh');
            if (!(t - live.kwT < 10000)) v.kw = null;
            const sh = M.socShown(k, live.soc, live.socT, live.carSoc, live.carSocT, t);
            v.soc = sh.soc; v.socCar = sh.car;
            // while shown and a reading is fresh: the needle's fast value, smooth between the readings (I186). No needle,
            // a needle 2 s old, a fit not learned yet: the reading as before
            const fk = shown && M.isNum(v.kw) ? fast.now(t) : null;
            if (M.isNum(fk)) { v.kw = M.clampKw(fk, live.limits); v.kwFast = true; }
            v.climate = live.ac ? 'ac' : live.climate;
            v.modeBy = modes.did;
            const soh = M.sohOf(k, st.soh, live.usable, val('newKwhEv')), kpp = M.kwhPerPct(k, newKwh, soh, live.usable);
            const reserve = M.reserveOf(k, val('reserve'), val('evReserve'), st.starts);
            const pace = live.lastMove && mono() - live.lastMove < 15 * 60000 ? live.pace : null;
            const est = M.hasHv(k) ? M.estimate(model, { kind: k, soc: v.soc, tC: live.outside, climate: v.climate, pace: pace, comfortKw: comfortNow(),
                reserve: reserve, kwhPerPct: kpp, range20: val('range20'), usable: live.usable }) : null;
            const isMoving = moving(t);
            const S = {
                kind: k, demo: false, status: lastCar || subs.some((s) => s.available) ? 'LIVE' : settled >= watches.length && !live.socT ? 'NO ANSWER' : 'WAIT', now: t, settings: st2, v: v, est: est, kpp: kpp, newKwh: newKwh,
                soh: soh, reserve: reserve, charge: charges.shown(t, kpp), charging: M.flowOf(v.kw, isMoving) === 'charge', log: charges.log,
                totals: M.logTotals(charges.log, t, val('price'), UI.T.carTime), drives: drives, energy: { used: energy.used, regen: energy.regen, net: energy.net,
                    climate: energy.climate, peak: energy.peak, peakRegen: energy.peakRegen }, kwHist: kwHist.slice(), kwSeq: kwSeq, bands: model.bands(), sohHist: st.sohHist,
                tank: kind() === 'phev' ? { days: tank.days(t), note: tank.note(t), month: monthFuel(t) } : {},
                raws: Object.keys(raws).map((n) => raws[n]), report: null,
            };
            S.has = (key) => (key === 'soc' ? M.isNum(v.soc) : key === 'kw' ? M.isNum(v.kw) : key === 'batt' ? !!(v.batt && M.isNum(v.batt.avg)) : key === 'limits' ? !!v.limits
                : key === 'mode' ? !!v.mode : key === 'cellsAsked' ? live.cellsAsked : v[key] != null);
            return S;
        }

        function monthFuel(t) { const d = UI.T.carTime(t); return tank.st.months[d.getFullYear() + '-' + (d.getMonth() + 1)] || 0; }
        const report = Report.forApp(ctx);
        const tabsNow = () => P.tabsFor({ kind: usingDemo() ? P.DEMO_KIND[val('demoCar')] || 'phev' : kind(), settings: { readings: val('readings') } });
        const go = (i) => { const n = tabsNow().length; V.page = 'main'; V.tab = (i + n) % n; touch(); };
        const act = {
            tab: (i) => go(i),
            help: () => { V.page = 'help'; touch(); },
            settings: () => { V.page = 'settings'; touch(); },
            back: () => { V.page = 'main'; touch(); },
            topic: (i) => { V.topic = i; touch(); },
            set: (k, x) => { settings.set(k, x, 'user'); touch(); },
            demoOff: () => { settings.set('demo', 'off', 'user'); touch(); },
        };
        ui.onClick('BTN_PAGE', () => go(V.tab + 1));
        ui.onClick('BTN_PREV', () => go(V.tab - 1));
        ui.onClick('BTN_SETTINGS', () => { V.page = V.page === 'settings' ? 'main' : 'settings'; touch(); });
        ctx.onTab((i) => {
            const pick = UI.menuPick(tabsNow(), i);
            if (pick === 'help' || pick === 'settings') { V.page = pick; touch(); } else if (pick >= 0) go(pick);
        });
        ui.onVisible((name, on) => { if (name === 'MAIN') { shown = on; if (on) touch(); else save(); } });
        if (ui.isVisible('MAIN')) { shown = true; touch(); }

        let last = 0;
        const t0 = now();
        async function render() {
            const t = now(), fps = UI.frameFps(val('fps'), t);
            if (!shown || (t >= last && t - last < 1000 / fps - 4)) return;      // (t before last: the clock was set back)
            last = t;
            const S = buildState(t);
            S.report = report;
            // draw only what changed (D36): the page and the values it shows, rounded as drawn
            const sig = UI.frameSig([V.page, V.tab, V.topic, S.kind, S.demo, S.status, S.settings, M.isNum(S.v.soc) ? Math.round(S.v.soc * 10) : null,
                M.isNum(S.v.kw) ? Math.round(S.v.kw * 10) : null, S.est ? Math.round(S.est.mid || 0) : null, S.log.length, kwSeq, S.charging]);
            if (!UI.frameDue(sig, t)) return;
            const cv = UI.zoom(ctx.canvas(UI.RW, UI.RH));
            if (cv.chrome) cv.chrome.tabs = UI.menu(tabsNow(), V.tab, V.page);
            P.draw(cv, S, V, (t - t0) / 1000, act);
            UI.frameDrawn(cv, sig, t);
            await ui.image('MAIN_GFX', cv);
        }
        ctx.loop('MAIN', 60, render);
        process.on('exit', safe('save at exit', () => { drives.finish(); dirty = true; save(); }));
        log.info('Electric started, system: ' + kind());
    },
});

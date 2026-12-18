// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Standby: the car's wiring. The car's broadcast signals go into live values, the pages (pages.js) draw them.
 * Standby writes nothing to the car, ever.
 *
 * Signals (all read only, each optional: a card shows once its value has come):
 *   EnvironmentalInformation.ExteriorTemperature         outside
 *   CDS.statusBattery2                                   12 V charge in % (the car's own figure)
 *   KombiIF.statusRangeTankStatus                        range, fuel in the tank, the odometer (trips.js)
 *   KombiIF.statusBordcomputerAverage                    the trip computer's average consumption (trip 1)
 *   KombiIF.statusShowTimeDate                           the cluster's clock, for the car's time zone (lib/cartime.js)
 *   Vehicle2.statusCarSpeed2                             speed, for this drive, today and the night clock
 *   Vehicle.statusDayNightChangeOver                     the car's day / night, for the night colour
 *   DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus2  doors, bonnet, boot and lock as one message (I125)
 *   DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus   the same until that one came; windows and sunroof
 *   Climate.statusSeatHeatingDR / PS, SteeringWheelClimate.heatingState, ClimateMaster, Climate2   comfort states
 *   Climate2.statusTemperatureInside, ClimateMaster.statusTemperature   the cabin temperature and the set one (Cabin card)
 *   CDS.statusEngineSpeed2                               the engine speed, for the valet log only (valet.js)
 *   MediaPlayer currentItemMetadata, currentItemTime, playerState, one watch per source: the Now playing page only
 *                                                        (nowplaying.js); nothing is ever sent to the player
 *   VehicleCondition.VehicleCondition                    locked and left: no request at all, so the car can sleep; the ignition
 *                                                        off after a drive: the parking note's card (parked.js, kept here only)
 * From the Electric app (lib/engine.js electricShare, a file it writes): a hybrid's or an electric car's charge, electric
 * range and charging. A petrol or diesel car has no such file: nothing changes for it.
 * One diagnostic read: the 12 V voltage has no broadcast signal (F8), so it is read (22 5853, or F442 where a car
 * has no 5853, lib/volts.js) through the kit's ReadOnlyDiag (which refuses anything that is not a read), every 10 s and only while the Clock or Glance page is
 * on the screen.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const Sleep = require('./kit/sleep');
const durable = require('./kit/durable');   // a save that survives a power cut (F402)
const UI = require('./garage_ui');
const E = require('./garage_engine');
const Report = require('./garage_report');
const Volts = require('./garage_volts');
const BS = require('./garage_battshare');   // one battery reader per car among our own apps (T710, I217)
const M = require('./model');
const P = require('./pages');
const Trips = require('./trips');
const PK = require('./parked');
const WH = require('./wheelheat');
const { WheelHeat } = WH;
const VL = require('./valet');
const NP = require('./nowplaying');
let G; try { G = require('./garage_guard'); } catch (e) { G = require('../../lib/guard'); }   // built app, repo

const HIST_MS = 10000, HIST_N = 60;          // 10 minutes of outside and battery, one sample each 10 s
const VOLT_MS = 10000;

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        // a timer or callback of our own that throws or rejects is logged (lib/guard.js, F229, F286) and keeps running:
        // uncaught, the kit ends the app, and on the head unit a crash can wipe its data folder
        const guard = new G.Guard(log, { tag: 'standby' });
        const safe = (name, fn) => guard.wrap(name, fn);
        UI.attach(ctx);         // the layout setting, and touch in the Standard layout
        const cfg = ctx.spec.config || {}, S = cfg.scaling || {};
        const sc = (k, raw) => M.scaled(S[k], raw);   // the car's fields are mapped in model.js, each tested (F230)
        const val = (k) => {
            const v = settings.get(k);
            return v !== undefined && v !== null ? v : P.DEFAULTS[k];
        };
        const now = () => Date.now();
        // the read pacing runs on a steady clock: the head unit's own clock can be set back by years (F401)
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };
        UI.T.source(() => val('timeZone'));   // times shown in the car's zone (Display card, Time zone)

        /* ---------- saved: what this car reports, today's drives ---------- */
        const FILE = path.join(ctx.dataDir, 'standby.json');
        let saved = {}, written = null;   // written: the text last in the file, so the same text is never written again
        try { written = fs.readFileSync(FILE, 'utf8'); saved = JSON.parse(written) || {}; } catch (e) { /* first start */ }
        const seen = new M.Seen(saved.seen);
        const drives = new M.Drives(saved.drives);
        // the parking note (parked.js): kept here only, never written to the log
        const parked = new PK.Parked(saved.parked);
        let demoPark = null;
        // the valet log (T188, valet.js): kept here only, the PIN as a salted hash, never written to the log
        const valet = new VL.Valet(saved.valet);
        let demoValet = null;
        // the trip book in its own file: written when a drive ends or the tank changes, not every minute
        const BOOK = path.join(ctx.dataDir, 'trips.json');
        let savedBook = null;
        try { savedBook = JSON.parse(fs.readFileSync(BOOK, 'utf8')); } catch (e) { /* first start */ }
        const book = new Trips.Book(savedBook, UI.T.carTime);
        const booking = () => val('trips') !== false;
        // a drive the head unit did not see to its end (it lost power): it is in today's list, not yet in the book
        if (booking()) drives.list.forEach((d) => book.add(d));
        function saveBook() {
            if (!book.dirty) return;
            book.dirty = false;
            try { durable.writeWhole(BOOK, JSON.stringify(book)); } catch (e) { log.warn('trips: ' + e); }
        }
        let dirty = false;
        function save() {
            saveBook();
            if (!dirty && !seen.dirty && !parked.dirty && !valet.dirty) return;
            dirty = false; seen.dirty = false; parked.dirty = false; valet.dirty = false;
            const text = JSON.stringify({ seen: seen.list(), drives: drives.toJSON(), parked: parked.toJSON(), valet: valet.toJSON() });
            if (text === written) return;   // nothing changed since the last write: spare the head unit's storage
            try { durable.writeWhole(FILE, text); written = text; }
            catch (e) { log.warn('save: ' + e); }
        }

        /* ---------- live values ---------- */
        const live = { outside: null, volts: null, charge: null, range: null, fuelL: null, fuelAvg: null, speed: null, carNight: null,
            odo: null, doors: null, windows: null, locked: null, seats: {}, wheel: null, climate: null, ac: null, blower: null, left: false, cond: null, electric: null,
            cabin: null, cabinSet: null, rpm: null };
        let rpmAt = 0;
        const hist = { outside: [], volts: [], seq: 0 };
        let lastCar = 0;
        const fuelMean = new M.FuelMean();
        // F276: the car sends its speed only when it changes, so an old speed is fed on, but not once the car went silent:
        // no signal at all for 30 s, or no speed for 10 min (then a drive cut off while moving ends at its last sign of life)
        let speedAt = 0, busAt = 0;              // when the car last sent its speed, and any signal
        const BUS_QUIET_MS = 30000, SPEED_OLD_MS = 600000;
        const speedNow = (t) => (t - busAt <= BUS_QUIET_MS && t - speedAt <= SPEED_OLD_MS ? live.speed : null);
        const put = (k, v) => { live[k] = v; busAt = now(); if (v !== null && v !== undefined) { seen.mark(k); lastCar = now(); } };
        // the doors' messages (model.js panelOf): whether the one message has said the doors, bonnet or boot yet
        const panelSeen = { two: false };
        const panel = (p) => {
            ['doors', 'hood', 'roof', 'trunk'].forEach((k) => { if (k in p) put(k, p[k]); });
            if (p.windows) live.windows = p.windows;
            if ('locked' in p) live.locked = p.locked;
        };
        const onOff = (x) => (x === true || x === 1 || /(_EIN|_ON|^EIN|^ON)$/.test(String(x)) ? true : x === false || x === 0 || /(_AUS|_OFF|^AUS|^OFF)$/.test(String(x)) ? false : null);
        const entries = (v, key, out) => {
            out = out || [];
            if (v && typeof v === 'object') { if (key in v) out.push(v); else Object.keys(v).forEach((k) => entries(v[k], key, out)); }
            return out;
        };
        const anyOn = (v, key) => {
            const xs = entries(v, key).map((e) => onOff(e[key])).filter((x) => x !== null);
            return xs.length ? xs.some((x) => x) : null;
        };
        const CONS_L100 = { 1: true, VERBRAUCH_IN_L_S_100KM: true };

        const watches = [
            ['de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: (v) => put('outside', sc('ambient', v && v.temperatureExterior)) }],
            ['de.bmw.infotainment.vehicle.CDS', { statusBattery2: (v) => {
                const c = M.chargeOf(v);
                if (c !== null) put('charge', c);
            },
            // the engine speed, for the valet log only (raw x 0.25 rpm, 65535 no value)
            statusEngineSpeed2: (v) => {
                live.rpm = M.rpmOf(v);
                rpmAt = now();
            } }],
            ['de.bmw.infotainment.KombiIF', {
                statusRangeTankStatus: (v) => {
                    if (!v) return;
                    const km = E.rangeKm(v.range);
                    if (km) put('range', km);
                    // the mean of 10 s with a 0.6 l step (model.js FuelMean), so the litres do not jump with the sloshing
                    const l = M.fuelLOf(v);
                    if (l !== null) put('fuelL', fuelMean.push(l, now()));
                    const odo = Trips.odoOf(v.mileageKilometre);
                    if (odo !== null) live.odo = odo;
                },
                statusBordcomputerAverage: (v) => {
                    // only in l/100 km: the page writes that unit
                    if (!v || !CONS_L100[v.statusUnitOfMeasurementConsumptionBC]) return;
                    live.fuelAvg = E.fuelAvgL100(v.consumptionAverage1BC1);   // 2093 and up: no value (F358)
                },
                statusShowTimeDate: (v) => UI.T.cluster(v),   // the cluster's clock: Time zone Auto (lib/cartime.js)
            }],
            ['de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: (v) => {
                put('speed', M.speedOf(v));
                speedAt = now();
            } }],
            ['de.bmw.infotainment.vehicle.Vehicle', { statusDayNightChangeOver: (v) => { const n = M.nightOf(v); if (n !== null) live.carNight = n; } }],
            // doors, bonnet and boot from the one message once it came, else from the older one (model.js panelOf, I125)
            ['de.bmw.body.DoorsWindowsRoofMirrors', {
                CentralLockingSystemAndPanelStatus: (v) => panel(M.panelOf(v, false, panelSeen)),
                CentralLockingSystemAndPanelStatus2: (v) => panel(M.panelOf(v, true, panelSeen)),
            }],
            ['de.bmw.infotainment.climate.Climate', {
                statusSeatHeatingDR: (v) => { const l = M.seatLevel(M.one(v, 'statusSeatHeaterDR')); if (l !== null) { live.seats.DR = l; put('seats', live.seats); } },
                statusSeatHeatingPS: (v) => { const l = M.seatLevel(M.one(v, 'statusSeatHeaterPS')); if (l !== null) { live.seats.PS = l; put('seats', live.seats); } },
            }],
            ['de.bmw.body.steeringwheelcomfort.SteeringWheelClimate', { heatingState: (v) => {
                const h = M.one(v, 'heating'); if (typeof h === 'boolean') put('wheel', h);
                // a level, where the car sends one with the state (unsure which cars do): shown under the wheel
                const l = M.wheelLevelOf(v); if (l !== null) put('wheelLevel', l);
            } }],
            ['de.bmw.infotainment.climate.climatemaster.ClimateMaster', {
                statusClimateSystemOn: (v) => { const on = anyOn(v, 'airConditioningOn'); if (on !== null) put('climate', on); },
                statusAirCondAC: (v) => { const on = anyOn(v, 'acButton'); if (on !== null) live.ac = on; },
                // the set temperature, the driver's zone first (model.js setPointOf): the Cabin card's colour
                statusTemperature: (v) => { const s = M.setPointOf(v); if (s !== null) live.cabinSet = s; },
            }],
            ['de.bmw.infotainment.climate.Climate2', {
                statusAirConditionDRStatus: (v) => {
                    const b = M.blowerOf(v);
                    if (b !== null) live.blower = b;
                },
                // the cabin temperature (I183): raw x 0.1 + 6.0 °C, 251 and up no value
                statusTemperatureInside: (v) => { const c = M.cabinOf(v); if (c !== null) put('cabin', c); },
            }],
            ['de.bmw.infrastructure.VehicleCondition', {
                // 1 to 3: parked, nobody in the car; a car may send only one of the two fields (kit/sleep.js)
                // and 5 or 12 (ignition off, drive ended) after a drive: the parking note's card (parked.js)
                VehicleCondition: (v) => { const n = Sleep.stateOf(v); if (n !== null) { live.left = n <= 3; live.cond = n; } },
                vehicleConditionNoCrc: (v) => { const n = Sleep.stateOf(v); if (n !== null) { live.left = n <= 3; live.cond = n; } },
            }],
        ];
        const POLL = { Climate: 15000, SteeringWheelClimate: 15000, ClimateMaster: 10000, Climate2: 10000, KombiIF: 15000 };
        // seat heating, the blower and the cabin are only drawn: not re-read while Standby is hidden, read once when shown
        // (T707); the wheel heating's two watches and KombiIF (range, fuel, odometer for the trip book) keep their re-reads
        const HIDDEN_PAUSE = { Climate: true, Climate2: true };
        const watchOpts = (short) => (!POLL[short] ? undefined : HIDDEN_PAUSE[short] ? { pollMs: POLL[short], hiddenPoll: false } : { pollMs: POLL[short] });
        // steering wheel heating from a favourite button (T329, wheelheat.js): its fields ride on the same two watches
        const wheel = new WheelHeat({ signals: ctx.signals, log, now });
        const wh = wheel.handlers();
        watches.forEach((w) => {
            const add = w[0] === WH.CLIMATE ? wh.climate : w[0] === WH.BODY ? wh.body : null;
            if (!add) return;
            Object.keys(add).forEach((f) => { const own = w[1][f]; w[1][f] = own ? (v) => { own(v); add[f](v); } : add[f]; });
        });
        const subs = [], t0 = now();
        watches.forEach((w) => {
            const short = w[0].split('.').pop();
            ctx.signals.watch(w[0], '1', w[1], log, watchOpts(short))
                .then((s) => { subs.push(s); if (w[0] === WH.CLIMATE) wheel.attach('climate', s); else if (w[0] === WH.BODY) wheel.attach('body', s); log.info('signal ' + short + (s.error ? ' error: ' + s.error : ' subscribed')); })
                .catch((e) => log.warn('signal ' + short + ': ' + (e && e.message || e)));
        });
        // Now playing (T442, nowplaying.js): each source's watch only listens, nothing is sent to the player
        const player = new NP.Player(), media = {};
        NP.SOURCES.forEach((src) => {
            ctx.signals.watch(NP.IFACE, src, player.handlers(src, now), log)
                .then((s) => { media[src] = s; if (s.error) log.info('media ' + src + ': ' + s.error); })
                .catch((e) => log.warn('media ' + src + ': ' + (e && e.message || e)));
        });
        // the album cover: the file the player names, read only for the song shown and only when its size is at most 2 MB
        const coverLoad = (path, max) => new Promise((ok, no) => {
            const fs = require('fs');
            // the file system's callbacks go through the guard too (T693): a throw in one is logged and the cover fails
            fs.stat(path, safe('cover stat', (e, s) => {
                try {
                    if (e) return no(e);
                    if (!s.isFile()) return no(new Error('not a file'));
                    if (s.size > max) return ok({ length: s.size });   // too large: Cover says so, nothing is read
                    fs.readFile(path, safe('cover read', (e2, buf) => (e2 ? no(e2) : ok(buf))));
                } catch (x) { no(x); throw x; }   // the cover fails, the guard logs it
                return undefined;
            }));
        });
        const cover = new NP.Cover(coverLoad);
        let coverErr = null;
        const playing = (t) => {
            const p = player.shown(t, (src) => !!(media[src] && media[src].available));
            if (st.page === 'main' && P.TABS[st.tab] === P.PLAYING_TAB) cover.want(p);   // read only while the page shows
            if (cover.error !== coverErr) { coverErr = cover.error; if (coverErr) log.info('cover: ' + coverErr); }
            if (p) p.coverImg = cover.img;
            return p;
        };
        const carPresent = () => lastCar > 0 || subs.some((s) => s.available);
        // Demo data is On or Off, Off by default; it never turns on by itself (owner, 2026-11-26 20:20, D26)
        const usingDemo = () => UI.demoOn(val('demo'));

        /* ---------- the screen state ---------- */
        const st = { page: 'main', tab: 0, topic: 0, settings: {}, status: 'WAIT', statusColor: 'dim', demo: false, now: 0, menuA: 1, nightP: 0 };
        st.report = Report.forApp(ctx);  // Settings, Send a report (lib/report.js)
        let lastTap = now(), shown = false;
        const touch = () => { lastTap = now(); };

        /* ---------- the 12 V voltage: one read, only while Clock or Glance is shown ---------- */
        const source = new Volts.Volts();
        let link = null, linkFailed = false, voltAt = 0, reading = false;
        const wantVolts = () => shown && st.page === 'main' && (st.tab === 0 || st.tab === 1) && !live.left && !usingDemo() && !linkFailed;
        // shared with our other apps (lib/battshare.js): a reading one of them put in the last 3 s is taken instead of
        // asking the car, and the car is asked only while no other app of ours is asking it (T710, I217)
        const share = new BS.BattShare({ app: 'p96_standby' });
        const BUSY_RETRY_MS = 1000;
        async function readVolts() {
            if (reading || !wantVolts() || (voltAt && mono() - voltAt < VOLT_MS)) return;
            reading = true; voltAt = mono();
            try {
                const got = share.take();
                if (got && M.isNum(got.readings.volts)) { put('volts', got.readings.volts); return; }
                // another app is asking now: try again in a second, its reading is there by then
                if (!share.claim()) { voltAt = mono() - VOLT_MS + BUSY_RETRY_MS; return; }
                try {
                    if (!link) {
                        link = new ReadOnlyDiag(ctx.signals, log);
                        try { await link.init(); } catch (e) { linkFailed = true; log.warn('engine unit link: ' + e); return; }
                    }
                    const v = await source.read((unit, did) => link.read(unit, did));
                    if (M.isNum(v)) { put('volts', v); share.put({ volts: v, source: source.source ? source.source.id : null }); }
                } finally { share.release(); }
            } catch (e) { log.warn('12 V read: ' + e); }
            finally { reading = false; }
        }

        /* ---------- the clock: drives, histories, saving ---------- */
        let demoDrives = null, histAt = 0, shareAt = 0;
        const demoCar = () => E.demoCar(val('demoCar'));
        // a roll in the car park was taken off the list again: no trip either
        function ended(d) {
            if (drives.list.indexOf(d) < 0) return;
            if (booking()) { book.add(d); saveBook(); }
            parked.park(d);        // the drive was kept: the parking note's card comes (if it has not yet)
        }
        setInterval(safe('clock', () => {
            const t = now();
            if (!usingDemo()) {
                const was = drives.cur;
                // a speed the car stopped sending is not fed on: a drive cut off while moving ends instead of adding km
                drives.feed(t, speedNow(t), live.outside, live.fuelAvg);
                const c = drives.cur;
                if (booking()) book.level(live.fuelL, t, c ? c.km : 0);
                if (c && c !== was) { book.mark(c); c.odo0 = live.odo; }
                if (c) c.odo1 = live.odo;
                if (was && !c) ended(was);
                parked.feed(t, drives.cur, live.cond);
                // the valet log: the speed as the drives take it, the engine speed while the car still talks
                if (valet.on) valet.feed(t, speedNow(t), t - busAt <= BUS_QUIET_MS && t - rpmAt <= SPEED_OLD_MS ? live.rpm : null);
                if (parked.dirty || valet.dirty) save();    // the card came or went, a limit passed: kept at once, the head unit may switch off soon
            }
            const m = mono();
            if (!histAt || m - histAt >= HIST_MS) {
                histAt = m;
                const d = usingDemo() ? M.Demo.values(t, demoCar()) : live;
                ['outside', 'volts'].forEach((k) => { hist[k].push(M.isNum(d[k]) ? d[k] : null); if (hist[k].length > HIST_N) hist[k].shift(); });
                hist.seq++;
            }
            readVolts();
            // the Electric app's charge, range and charging (a plug-in hybrid or an electric car); never there on a petrol car
            if (!shareAt || m - shareAt >= 10000) { shareAt = m; live.electric = E.electricShare(fs, t); if (live.electric) { seen.mark('electric'); lastCar = t; } }
        }), 250);
        setInterval(safe('save', () => { if (drives.cur || drives.list.length) dirty = true; save(); }), 60000);

        /* ---------- the parking note: the car's, or the demo's (in memory only) ---------- */
        function park() {
            if (!usingDemo()) return parked;
            if (!demoPark) demoPark = new PK.Parked({ start: 1, at: now() - 25 * 60000, km: 14.2, text: '' });
            return demoPark;
        }
        const parkShown = () => (val('parkNote') !== false ? park().shown() : null);
        /** The valet log: the car's, or the demo's (in memory only). */
        function vlt() {
            if (!usingDemo()) return valet;
            if (!demoValet) demoValet = VL.demo(now());
            return demoValet;
        }
        const limits = () => ({ speed: val('valetSpeed'), rpm: val('valetRpm'), dist: val('valetDist') });

        /* ---------- the values the pages draw ---------- */
        function values(t) {
            if (usingDemo()) {
                const d = M.Demo.values(t, demoCar());
                if (!demoDrives) demoDrives = M.Demo.drives(t);
                d.outsideHist = hist.outside.length > 1 ? hist.outside : [d.outside + 1.5, d.outside];
                d.voltsHist = hist.volts.length > 1 ? hist.volts : [d.volts, d.volts];
                d.book = M.Demo.book(t, demoCar()); d.drives = demoDrives; d.histSeq = hist.seq;
                d.parked = parkShown();
                d.valet = vlt().report();
                d.playing = NP.demo(t);
                d.has = (k) => d[k] !== undefined && d[k] !== null;
                return d;
            }
            const v = Object.assign({}, live);
            v.outsideHist = hist.outside; v.voltsHist = hist.volts; v.histSeq = hist.seq; v.drives = drives; v.book = book;
            v.parked = parkShown();
            v.valet = valet.report();
            v.playing = playing(t);
            v.has = (k) => seen.has(k) && live[k] !== null && live[k] !== undefined;
            return v;
        }

        const go = (i) => { st.page = 'main'; st.tab = (i + P.TABS.length) % P.TABS.length; touch(); };
        const act = {
            tab: (i) => go(i),
            help: () => { st.page = 'help'; touch(); },
            settings: () => { st.page = 'settings'; touch(); },
            back: () => { st.page = 'main'; touch(); },
            topic: (i) => { st.topic = i; },
            set: (k, v) => settings.set(k, v, 'user'),
            wake: () => touch(),
            // the DEMO pill (or badge, with the menu hidden): tapped or pressed, the demo goes off at once
            demoOff: () => { settings.set('demo', 'off', 'user'); touch(); },
            // the parking note's keyboard (pages.js noteDialog): the text lives in st.noteEdit until Save
            noteOpen: () => { const p = parkShown(); if (p) { st.noteEdit = { text: p.text }; touch(); } },
            noteKey: (k) => { if (st.noteEdit) { st.noteEdit.text = UI.keyPress(st.noteEdit.text, k, PK.MAX); touch(); } },
            noteSave: () => { if (st.noteEdit) { park().write(st.noteEdit.text); st.noteEdit = null; save(); touch(); } },
            noteCancel: () => { st.noteEdit = null; touch(); },
            noteRemove: () => { park().remove(); st.noteEdit = null; save(); touch(); },
            // the valet log's PIN pad (pages.js pinDialog): the digits live in st.pin until OK, never in the log
            valetOn: () => { if (!vlt().on) { st.pin = { mode: 'new', text: '', first: null, msg: '' }; touch(); } },
            valetOff: () => { if (vlt().on) { st.pin = { mode: 'stop', text: '', msg: '' }; touch(); } },
            valetClear: () => { if (vlt().clear()) save(); touch(); },
            pinKey: (k) => {
                const p = st.pin;
                if (!p) return;
                if (k === 'delete') p.text = p.text.slice(0, -1);
                else if (/^[0-9]$/.test(k) && p.text.length < 4) p.text += k;
                touch();
            },
            pinCancel: () => { st.pin = null; touch(); },
            pinOk: () => {
                const p = st.pin, v = vlt();
                if (!p) return;
                touch();
                if (p.mode !== 'stop' && p.text.length !== 4) { p.msg = 'Four digits'; return; }
                if (p.mode === 'new') { st.pin = { mode: 'again', text: '', first: p.text, msg: '' }; return; }
                if (p.mode === 'again') {
                    if (p.text !== p.first) { st.pin = { mode: 'new', text: '', first: null, msg: 'The two differed' }; return; }
                    v.start(p.text, limits(), now()); st.pin = null; save(); return;
                }
                const r = v.stop(p.text, now(), mono());
                if (r === 'ok') { st.pin = null; save(); return; }
                save();    // the wrong try is kept (F455): a restart gives no fresh tries
                p.text = '';
                p.msg = r === 'wait' || v.waitS(mono()) > 0 ? '' : 'Wrong PIN, ' + v.triesLeft() + ' left';
            },
        };
        ui.onClick('BTN_PAGE', () => go(st.tab + 1));
        ui.onClick('BTN_PREV', () => go(st.tab - 1));
        ui.onClick('BTN_SETTINGS', () => { st.page = st.page === 'settings' ? 'main' : 'settings'; touch(); });
        ctx.onTab((i) => {
            const pick = UI.menuPick(P.TABS, i);
            if (pick === 'more') touch(); else if (pick === 'help' || pick === 'settings') { st.page = pick; touch(); } else if (pick >= 0) go(pick);
        });
        /** Standby opened (a favourite button, or the tile): what "When Standby opens" says to the wheel heating. */
        function openAction() {
            const act = val('openWheel');
            if (act !== 'toggle' && act !== 'on') return;
            if (usingDemo()) return;
            // right after a start the car may not have said yet whether it has the heating: wait for it a little
            const t1 = mono();
            const go = safe('openWheel', () => {
                if (!wheel.has()) { if (mono() - t1 < 5000) setTimeout(go, 300); return undefined; }
                return wheel.press(act).then((r) => { st.wheelMsg = { text: r.text, ok: r.ok, t: now() }; touch(); });
            });
            go();
        }
        ui.onVisible((name, on) => { if (name === 'MAIN') { shown = on; if (on) { touch(); openAction(); } else save(); } });
        if (ui.isVisible('MAIN')) { shown = true; touch(); openAction(); }

        const keys = Object.keys(P.DEFAULTS);
        let last = 0;
        async function render() {
            const t = now(), fps = UI.frameFps(val('fps'), t);
            if (t >= last && t - last < 1000 / fps - 4) return;      // (t before last: the clock was set back)
            last = t;
            keys.forEach((k) => { st.settings[k] = val(k); });
            const d = usingDemo();
            const on = d || carPresent();
            st.demo = d; st.status = on ? 'LIVE' : 'WAIT'; st.statusColor = on ? 'ok' : 'dim'; st.now = t;
            st.hasWheel = !d && wheel.has();
            // the clock was set back (F401): the menu's delay and the wheel's message count from now, not for the hours it went back
            if (lastTap > t) lastTap = t;
            if (st.wheelMsg && st.wheelMsg.t > t) st.wheelMsg.t = t;
            if (st.wheelMsg && t - st.wheelMsg.t > 4500) st.wheelMsg = null;
            st.menuA = M.menuAlpha(lastTap, t, st.settings.menuDelay);
            st.nightP = UI.anim('sbnight', M.isNight(String(st.settings.night), d ? null : live.carNight, UI.T.carTime(t)) ? 1 : 0, 1500);
            // draw only what changed (D36): the page's state; values that move show within REST_MS, then keep drawing
            // the seconds and the blinking colon: a frame on every new second, not up to REST_MS late
            const tick = st.page === 'main' && st.tab === 0 && st.settings.secs !== 'none' ? Math.floor(t / 1000) : 0;
            // Now playing: the light drifts while a song plays (two steps a second, as the page backgrounds do), the bar and
            // the words show on each change
            const np = st.page === 'main' && P.TABS[st.tab] === P.PLAYING_TAB ? (d ? NP.demo(t) : playing(t)) : null;
            const npSig = np ? [np.title, np.artist, np.album, np.state, np.playing ? Math.floor(t / 500) : Math.floor((np.elapsed || 0) / 1000), player.dirty, cover.ver] : null;
            const msgA = st.wheelMsg ? UI.anim('sbwheelmsg', t - st.wheelMsg.t < 4000 ? 1 : 0, 250) : 0;
            // the open keyboard's text and the parking note: a key press or a new card shows at once
            // the PIN pad: its countdown after 5 wrong PINs; only the number of digits goes into the signature
            if (st.pin) st.pin.wait = vlt().waitS(mono());
            const sig = UI.frameSig([st.page, st.tab, st.topic, st.settings, st.status, st.demo, tick, st.hasWheel, st.wheelMsg && st.wheelMsg.text, Math.round(msgA * 20),
                st.noteEdit, parkShown(), st.pin && [st.pin.mode, st.pin.text.length, st.pin.msg, st.pin.wait], vlt().sig(), npSig]);
            if (!UI.frameDue(sig, t)) return;
            const v = values(t);
            const cv = UI.zoom(ctx.canvas(UI.RW, UI.RH));
            // where the kit runs the screen, it draws the tabs and routes their taps to ctx.onTab (F10)
            if (cv.chrome) cv.chrome.tabs = UI.menu(P.TABS, st.tab, st.page);
            P.draw(cv, v, st, (t - t0) / 1000, act);
            if (st.wheelMsg && msgA > 0.01) P.wheelNote(cv, st.wheelMsg, msgA);
            UI.frameDrawn(cv, sig, t);
            await ui.image('MAIN_GFX', cv);
        }
        ctx.loop('MAIN', 60, render);   // the most; render() paces itself (UI.frameFps)
        // a drive under way when Standby stops ends here; ended() also brings the parking note's card for it
        // guarded (T693): a throw here is logged, the exit goes on as planned
        process.on('exit', safe('exit', () => { const c = drives.cur; drives.finish(); if (c) ended(c); dirty = true; save(); }));
        log.info('Standby started' + (seen.list().length ? ', this car reports: ' + seen.list().join(' ') : ''));
    },
});

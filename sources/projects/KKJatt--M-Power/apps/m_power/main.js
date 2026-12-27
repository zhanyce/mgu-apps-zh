'use strict';
/**
 * M Power - horsepower, torque, boost and gear for BMW M cars, and the car at a glance.
 * Copyright (C) 2026 jsktut. Built on JattTube by KKJatt. GPL-3.0-or-later.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { setImage } = require('./kit/record');
const { Pen } = require('./pen');
const { Pictures } = require('./pictures');
const { Feed } = require('./feed');
const { checkSheet, checking } = require('./check');
const { look, seatSheet, paintSheet, lightSheet, lightName } = require('./colors');
const over = require('./overview');
const over7 = require('./overview7');
const pow = require('./power');
const dat = require('./data');
const fx = require('./effects');
const { travel } = require('./shifter');
const { dialSheet, dialName } = require('./numpad');
const { units } = require('./units');
const { steady } = require('./kit/steady');

const TABS = ['Overview', 'Power', 'Data'], OVERVIEW = 0, POWER = 1, DATA = 2;
const MODE = ['overview', 'power', 'data'];
const DATA_MS = 33;                 // the Data page is drawn at most this often: its bars move smoothly, and it stays light on the car
const BARS_MS = 2500;               // full screen: how long the car's bars stay after a tap
const INTRO_MS = 950, LIGHTS_MS = 480, SWEEP_MS = 1500;
const BAR_MS = 260;                 // the bar of the MPG right now: calm, it is a small thing
const GLIDE_MS = 32;                // a scale's time constant: 95 % of the way in about 0.1 s

mgu.run({
    async start(ctx) {
        const { settings, display, ui, log } = ctx;
        const feed = new Feed(ctx, () => { const sdk = require('oap-sdk'), f = sdk.getVin; return typeof f === 'function' ? f() : f && typeof f.getVin === 'function' ? f.getVin() : Promise.reject(new Error('no getVin')); });
        const pics = new Pictures(setImage, log);
        let page = OVERVIEW, visible = ui.isVisible('MAIN'), barsT = 0, introT = 0, introDone = false, sweepT = 0, swept = false;
        let last = '', needles = { hp: null, torque: null, boost: null }, hands = {}, glideT = 0, L = null, pen = null, idle = 0;
        let heat = 0, heatT = 0, slip = 0, spun = null, knob = null, liveT = 0, part = null, partT = 0;
        const animated = () => !!settings.get('animations');

        /* ---------------- which iDrive, and where a page may draw ---------------- */
        const id8 = () => { const s = display.gpu && display.gpu.screen; return s && display.active() ? s.w === 2880 : !!ui.id8; };
        const knowScreen = () => { const v = id8(); if (settings.values._id8 !== v) { settings.values._id8 = v; } return v; };
        const place = (cv) => {
            const a = display.pageArea();
            if (a) {
                // the page's 0,0 is the surface's own: x from the left edge (iDrive 7: the back arrow's column is L.left wide)
                L = { w: a.x + a.w, h: a.y + a.h, left: a.x, id8: a.id8, whole: a.whole, statusX: a.status };
                pen = new Pen(cv, -a.ox / a.scale, -a.oy / a.scale, 1 / a.scale);
            } else {
                // no renderer: the same page, smaller, under the kit's plain tabs
                const eight = id8();
                L = eight ? { w: 2880, h: 850, left: 0, id8: true, whole: false, statusX: 0 } : { w: 1920, h: 570, left: 0, id8: false, whole: false, statusX: 0 };
                pen = new Pen(cv, 0, 44, 1600 / L.w);
            }
        };

        /* ---------------- full screen (iDrive 8) ---------------- */
        const wantFull = () => knowScreen() && !!settings.get('fullscreen') && display.own() && !display.sheet && steady() - barsT >= BARS_MS;
        const bars = () => { barsT = steady(); display.fullscreen(false); last = ''; };
        display.onOutside = () => { barsT = steady(); };          // the car's own strips were touched
        display.onWake = bars;                                      // the controller
        display.beforeSheet = () => { if (display.screen && display.screen.chrome === false) bars(); };
        ctx.onTap(() => { if (knowScreen() && settings.get('fullscreen')) bars(); });

        /* ---------------- pages ---------------- */
        const go = (i) => {
            i = Math.max(OVERVIEW, Math.min(DATA, i));
            if (i === page) return;
            page = i; last = '';
            if (i === POWER && !swept) { swept = true; if (animated()) sweepT = steady(); }
            needles = { hp: null, torque: null, boost: null }; hands = {}; heat = heatT = slip = 0; knob = null; part = null;
            asks();
            loop.kick();
        };
        ctx.onTab((i) => go(i));
        display.onSwipe = (dir) => {
            if (display.sheet) return;
            if (settings.get('fullscreen') && steady() - barsT < BARS_MS) barsT = steady();
            // past Data comes Settings, as in the bar
            if (dir > 0 && page === DATA) { if (display.hasSettings()) display._click('BTN_SETTINGS'); return; }
            go(page + dir);
        };
        display.onHold = (x, y) => {
            if (page === OVERVIEW || !L || !pen) return false;
            const q = pen.from(x, y), k = (page === POWER ? pow : dat).gaugeAt(L, q.x, q.y);
            if (!k) return false;
            feed.resetPeak(k); last = ''; loop.kick();
            return true;
        };
        display.tag = () => (settings.get('demo') ? 'DEMO' : null);

        /* ---------------- what is asked of the car: only for the page shown ---------------- */
        const asks = () => {
            const open = !!display.sheet && !!display.active('MAIN');         // (without the renderer the page itself is shown)
            feed.mode(!visible ? 'off' : checking() ? 'check' : open ? 'off' : MODE[page]);
        };
        ui.onVisible((name, on) => {
            if (name !== 'MAIN') return;
            visible = on; last = '';
            if (!on) { needles = { hp: null, torque: null, boost: null }; hands = {}; introT = 0; }
            asks();
        });
        const every = setInterval(asks, 250);
        if (every.unref) every.unref();
        settings.onChange((k) => { last = ''; if (k === 'units') needles = { hp: null, torque: null, boost: null }; hands = {}; loop.kick(); });
        ctx.onLayout(() => { last = ''; });

        /* ---------------- a frame ---------------- */
        const NEEDLES = ['hp', 'torque', 'boost'];
        /** The scales glide to the newest reading; a reading that comes or goes is there or gone at once. */
        const glide = (d, now) => {
            const dt = Math.max(0, Math.min(200, now - glideT)), k = 1 - Math.exp(-dt / GLIDE_MS);
            glideT = now;
            NEEDLES.forEach((n) => {
                const to = d[n], max = d.dials[n], was = needles[n];
                if (to === null) { needles[n] = null; return; }
                const goal = Math.max(0, Math.min(max, to));
                if (was === null) { needles[n] = goal * k; return; }
                const v = was + (goal - was) * k;
                needles[n] = Math.abs(goal - v) < max * 0.0008 ? goal : v;
            });
        };
        /** The Data page's bars and dot, the same way. */
        const follow = (to, now) => {
            const k = 1 - Math.exp(-Math.max(0, Math.min(200, now - glideT)) / GLIDE_MS), o = {};
            glideT = now;
            Object.keys(to).forEach((n) => { const was = hands[n], g = to[n]; o[n] = g === null ? null : was === null || was === undefined ? g : Math.abs(g - was) < 0.002 ? g : was + (g - was) * k; });
            return o;
        };
        /** What moves by itself on Power: the heat of the two large dials (torque glows with horsepower, and near its own end), the wheelspin sign, the shifter's knob. */
        const alive = (d, now) => {
            const dt = Math.max(0, Math.min(100, now - liveT)), moving = animated();
            liveT = now;
            const want = (n) => (needles[n] === null || sweepT ? 0 : fx.heatOf(needles[n] / d.dials[n])), hp = want('hp');
            heat = fx.warm(heat, hp, dt);
            heatT = fx.warm(heatT, needles.torque === null ? 0 : Math.max(hp, want('torque')), dt);
            if (d.slip > 0) spun = d.slip;
            slip = fx.warm(slip, d.slip > 0 ? 1 : 0, dt);
            knob = d.box === 'M' ? travel(moving ? knob : null, d.gear, dt) : null;
            return { now, heat, heatT, slip, moving, knob };
        };
        const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));

        const loop = ctx.loop('MAIN', 5, async () => {
            const now = steady();
            display.fullscreen(wantFull(), true);
            if (display.sheet && display.active('MAIN')) { last = ''; return undefined; }        // (the page is drawn anew after it)
            const t = ctx.theme(), U = units(settings.get('units') === 'metric'), d = U.all(feed.now()), peaks = U.peaks(feed.peaks()), gpu = display.active('MAIN');
            // the headlights, then the page: once, on the first open
            let veil = 0, lights = 0;
            if (!introDone) {
                if (!animated() || !gpu) introDone = true;
                else {
                    if (!introT) introT = now;
                    const e = now - introT;
                    if (e >= INTRO_MS) introDone = true;
                    else { veil = 1 - ease((e - LIGHTS_MS) / (INTRO_MS - LIGHTS_MS)); lights = ease(e / (LIGHTS_MS * 0.8)); }
                }
            }
            if ((page === DATA || (page === OVERVIEW && introDone)) && last && now - idle < DATA_MS) return undefined;
            let key, shown = needles, live = null;
            if (page === POWER) {
                glide(d, now);
                shown = needles;
                if (sweepT) {
                    // the scales alone go up and back; the numbers are the car's all the while
                    const e = (now - sweepT) / SWEEP_MS;
                    if (e >= 1 || !gpu) sweepT = 0;
                    else {
                        const f = e < 0.5 ? ease(e * 2) : 1 - ease(e * 2 - 1);
                        shown = {};
                        NEEDLES.forEach((n) => { shown[n] = Math.max(f * d.dials[n], needles[n] || 0); });
                    }
                }
                live = alive(d, now); if (slip > 0) d.slip = spun;
                const s = pow.texts(d), pk = peaks;
                key = [s.hp, s.torque, s.boost, s.gear].concat(NEEDLES.map((n) => (shown[n] === null ? '-' : (shown[n] / d.dials[n]).toFixed(4))), NEEDLES.map((n) => (pk[n] === null ? '-' : (pk[n] / d.dials[n]).toFixed(4))), d.box, heat.toFixed(2), heatT.toFixed(2), slip.toFixed(2), (heat > 0 || heatT > 0 || slip > 0) && live.moving ? now : 0, knob ? knob.x.toFixed(2) + knob.y.toFixed(2) : '-').join();
            } else if (page === DATA) {
                hands = follow(dat.goals(d), now);
                key = JSON.stringify([dat.texts(d), Object.keys(hands).map((n) => (hands[n] === null ? '-' : hands[n].toFixed(3))), NEEDLES.map((n) => (peaks[n] === null ? '-' : (peaks[n] / d.dials[n]).toFixed(3)))]);
            } else {
                const s = over.texts(d), dt = Math.max(0, Math.min(1000, now - partT)); partT = now;
                part = s.part === null ? null : part === null || !animated() ? s.part : Math.abs(s.part - part) < 0.003 ? s.part : part + (s.part - part) * (1 - Math.exp(-dt / BAR_MS));
                s.part = part === null ? null : Math.round(part * 320);
                key = JSON.stringify(s);
            }
            const all = [page, t.name, key, d.demo, d.dials.hp, d.dials.torque, d.dials.tank, U.metric, veil.toFixed(3), lights.toFixed(3), gpu, display.place && display.place.h, display.whole].join('|');
            // nothing new: nothing is drawn (a frame now and then without the renderer, whose picture the HMI may drop)
            if (all === last && (gpu || now - idle < 4000)) return undefined;
            last = all; idle = now;

            const cv = ctx.canvas(1600, 520);
            place(cv);
            pics.load(L.id8, L.h > 800); pics.tint(look(settings, t)); pics.lights(t);
            if (page === POWER) pow.power(pen, t, d, L, shown, peaks, live);
            else if (page === DATA) dat.data(pen, t, d, L, hands, peaks);
            else {
                (L.id8 ? over.wide : over7.compact)(pen, t, d, L, pics, { lights: 0, part });
                if (veil > 0) {
                    pen.alpha(veil); pen.rect(0, 0, L.w, L.h, t.bg1); pen.alpha(1);
                    (L.id8 ? over : over7).lightsOnly(pen, t, L, pics, lights * veil);
                }
            }
            display.veil = veil;
            if (cv.chrome || !gpu) G.frame(cv, t, TABS, page, []);
            return ui.image('MAIN_GFX', cv);
        });

        // the car's own colours: a page each, with the car beside the choices
        const paint = { settings, pics, id8: () => knowScreen() };
        ctx.settingsRow({ key: 'paint', label: 'Car color', open: () => paintSheet(paint) });
        ctx.settingsRow({ key: 'seats', label: 'Seat color', open: () => seatSheet(paint) });
        ctx.settingsRow({ key: 'lights', label: 'Headlight color', value: () => lightName(settings), open: () => lightSheet(paint) });
        // the ends of the two large dials, on a number pad
        [['hpmax', 'hp', 'hp'], ['tqmax', 'torque', 'lb-ft']].forEach(([key, dial, u]) => {
            const metric = () => settings.get('units') === 'metric', unit = () => units(metric()).name(u), own = () => feed.dials().shown(metric()).auto[dial];
            ctx.settingsRow({ key, label: key, value: () => dialName(settings, key, own(), unit()), open: () => dialSheet({ settings, key, unit, auto: own }) });
        });
        ctx.settingsRow({ label: 'Check page', value: 'Every signal, boost test and gear test', open: () => checkSheet(feed, { version: ctx.spec.version, id8: () => knowScreen() }) });
        knowScreen();
        asks();
    },
});

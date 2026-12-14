// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Video: the car's wiring. Links are kept in links.json in the app's data folder (model.js), added from a phone over
 * the local network while Add a link is on the screen (phone.js), and drawn by pages.js. Nothing is asked of any control
 * unit and nothing is written to the car.
 *
 * Signals (all read only, each optional):
 *   Vehicle2.statusCarSpeed2              the picture only while the car stands (model.js Park); no speed: sound only
 *   Vehicle.statusDayNightChangeOver      Sunrise / sunset
 *   KombiIF.statusShowTimeDate            the cluster's clock, for the car's time zone (lib/cartime.js)
 *   ComfortFunctionIuK, FES               the ambient colour (the shared look)
 *
 * The player itself (decoding, the picture to the renderer, the sound to the car) is a native program that comes in
 * its own step; player.js is how the app speaks to it. Until the program is there, Play says so and nothing else
 * changes. The picture is allowed only while parked, checked four times a second whether the screen shows or not.
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const UI = require('./garage_ui');
const Report = require('./garage_report');
const M = require('./model');
const P = require('./pages');
const { PhonePage } = require('./phone');
const PL = require('./player');
const { spawn } = require('child_process');

const PLAYER = 'p96-player';   // the native player, beside main.js once it is built

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        UI.attach(ctx);
        const val = (k) => { const v = settings.get(k); return v !== undefined && v !== null ? v : P.DEFAULTS[k]; };
        const now = () => Date.now();
        UI.T.source(() => val('timeZone'));
        const usingDemo = () => UI.demoOn(val('demo'));

        /* ---------- the links kept in the car ---------- */
        const FILE = path.join(ctx.dataDir, 'links.json');
        let saved = null;
        try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { /* first start */ }
        const links = new M.Links(saved);
        let demo = null, dirty = false;
        function save() {
            if (!dirty) return;
            dirty = false;
            try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(links.toJSON())); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log.warn('save: ' + e); }
        }
        const shownLinks = () => (usingDemo() ? (demo = demo || M.Demo.links()) : links);

        /* ---------- the car's speed, for the picture ---------- */
        const park = new M.Park();
        let heard = false;
        const watches = [
            ['de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: (v) => {
                const k = v && v.speedVehicleCentreOfGravity;
                park.feed(typeof k !== 'number' ? null : k * 0.015625, now());
                heard = true;
            } }],
            ['de.bmw.infotainment.KombiIF', { statusShowTimeDate: (v) => UI.T.cluster(v) }],
        ];
        watches.forEach((w) => {
            const short = w[0].split('.').pop();
            ctx.signals.watch(w[0], '1', w[1], log, { pollMs: short === 'Vehicle2' ? 1000 : 15000 })
                .then((s) => log.info('signal ' + short + (s.error ? ' error: ' + s.error : ' subscribed')))
                .catch((e) => log.warn('signal ' + short + ': ' + (e && e.message || e)));
        });

        /* ---------- the phone page, only while Add a link is on the screen ---------- */
        let added = null;
        const phone = new PhonePage({ log: log, folders: M.FOLDERS, onAdd: (o) => {
            const r = links.add(o, now());
            added = { ok: r.ok, why: r.why, name: r.ok ? r.link.name : '', at: now() };
            if (r.ok) { dirty = true; save(); log.info('link added by phone: ' + r.link.kind); }
            return { ok: r.ok, why: r.why, name: r.ok ? r.link.name : '' };
        } });
        let phoneTry = 0;

        /* ---------- the player ---------- */
        let hasPlayer = false, lookedAt = 0;
        const playerReady = () => {
            if (now() - lookedAt > 10000) { lookedAt = now(); hasPlayer = fs.existsSync(path.join(__dirname, PLAYER)); }
            return hasPlayer;
        };
        const pl = new PL.Player({ log: log, start: () => (playerReady() ? PL.program(path.join(__dirname, PLAYER), spawn) : null) });
        const player = () => (playerReady() ? { ready: true, id: pl.id, active: pl.busy() || pl.state === 'failed', state: pl.state, at: pl.at,
            dur: pl.dur, live: pl.live, says: pl.says(now()) } : { ready: false, why: 'The player comes in a later version of Video: links can be kept already.' });
        // where a link stopped, kept every 10 s while it plays and when it stops (only the car's own links, not the demo's)
        let keptAt = 0;
        function keep(force) {
            const t = now();
            if (!pl.id || usingDemo() || (!force && t - keptAt < 10000)) return;
            keptAt = t;
            if (links.position(pl.id, pl.state === 'ended' ? pl.dur : pl.at, pl.live ? 'live' : pl.dur, t)) { dirty = true; if (force) save(); }
        }
        function stopPlayer() { if (pl.id) { keep(true); pl.stop(); } }
        // the picture only while parked, the player's retries and the place it stopped: whether the screen shows or not
        setInterval(() => {
            const t = now();
            pl.picture(park.state(t) === 'parked');
            pl.tick(t);
            if (pl.busy()) keep(false);
            if (pl.state === 'ended') { keep(true); pl.state = 'idle'; }
        }, 250);

        /* ---------- the screen ---------- */
        const V = { page: 'main', tab: 0, filter: 'All', more: 0, sel: null, topic: 0, ask: null, typed: null };
        let shown = false, askAt = 0;
        const go = (i) => { V.page = 'main'; V.tab = (i + P.TABS.length) % P.TABS.length; V.sel = null; };
        const own = () => !usingDemo();
        const act = {
            tab: (i) => go(i),
            help: () => { V.page = 'help'; },
            settings: () => { V.page = 'settings'; },
            back: () => { V.page = 'main'; },
            topic: (i) => { V.topic = i; },
            set: (k, x) => settings.set(k, x, 'user'),
            demoOff: () => settings.set('demo', 'off', 'user'),
            filter: (f) => { V.filter = f; V.more = 0; },
            more: (d) => { V.more = Math.max(0, V.more + d); },
            open: (id) => { V.page = 'video'; V.sel = id; V.ask = null; },
            close: () => { stopPlayer(); V.page = 'main'; V.sel = null; V.ask = null; },
            fav: (id) => { if (own() && links.favourite(id)) { dirty = true; save(); } else if (!own()) shownLinks().favourite(id); },
            remove: (id) => {
                // a second tap within 4 s removes it: nothing goes by one touch
                if (V.ask !== id || now() - askAt > 4000) { V.ask = id; askAt = now(); return; }
                if (pl.id === id) pl.stop();
                if (own() ? links.remove(id) : shownLinks().remove(id)) { if (own()) { dirty = true; save(); } }
                act.close();
            },
            // the same link again pauses or goes on; another one (or one that failed) starts where it stopped
            play: (id) => {
                const l = shownLinks().get(id);
                if (!playerReady() || !l) return;
                if (pl.id === l.id && (pl.state === 'playing' || pl.state === 'paused')) { pl.toggle(); return; }
                stopPlayer();
                const at = val('resume') !== false ? shownLinks().resumeAt(l.id) : 0;
                if (pl.open(l, at, now())) log.info('play: ' + l.kind + (at ? ', from the place it stopped' : ''));
            },
            skip: (d) => { pl.skip(d); },
            // previous or next in the list My links shows; Previous a few seconds in starts this one again
            step: (id, d) => {
                const fs = shownLinks().filters(), list = shownLinks().shown(fs.indexOf(V.filter) >= 0 ? V.filter : 'All');
                const to = PL.neighbour(list, id, d, pl.id === id ? pl.at : 0);
                if (!to) return;
                if (to === id) { if (pl.id === id) pl.seek(0); return; }
                const was = pl.id === id && pl.busy();
                stopPlayer();
                V.sel = to; V.ask = null;
                if (was) act.play(to);
            },
            // an address typed on the screen: the same check as one from the phone (model.js Links.add)
            type: () => { V.page = 'type'; V.typed = { text: '', caps: false, sym: false, why: null }; },
            typeKey: (k) => { const e = V.typed; if (e) { e.text = M.typeKey(e.text, k); e.why = null; } },
            typeCaps: () => { const e = V.typed; if (e) { e.caps = !e.caps; e.sym = false; } },
            typeSym: () => { const e = V.typed; if (e) e.sym = !e.sym; },
            typeCancel: () => { V.page = 'main'; V.tab = 1; V.typed = null; },
            typeSave: () => {
                const e = V.typed;
                if (!e || !e.text) return;
                const r = shownLinks().add({ url: e.text }, now());
                if (!r.ok) { e.why = r.why; return; }
                if (own()) { dirty = true; save(); log.info('link typed: ' + r.link.kind); }
                added = { ok: true, why: null, name: r.link.name, at: now() };
                act.typeCancel();
            },
        };
        ui.onClick('BTN_PAGE', () => go(V.tab + 1));
        ui.onClick('BTN_PREV', () => go(V.tab - 1));
        ui.onClick('BTN_SETTINGS', () => { V.page = V.page === 'settings' ? 'main' : 'settings'; });
        ctx.onTab((i) => {
            const pick = UI.menuPick(P.TABS, i);
            if (pick === 'help' || pick === 'settings') V.page = pick; else if (pick >= 0) go(pick);
        });
        ui.onVisible((name, on) => { if (name === 'MAIN') { shown = on; if (!on) { phone.stop(); save(); } } });
        if (ui.isVisible('MAIN')) shown = true;

        // the phone page runs only while Add a link is on the screen; when the car has no network, it looks again every 5 s
        setInterval(() => {
            const want = shown && !usingDemo() && V.page === 'main' && V.tab === 1;
            // leaving the page also clears a page closed by wrong codes: the next visit gets a new code
            if (!want) { if (phone.running() || phone.closed) phone.stop(); return; }
            if (!phone.running() && now() - phoneTry > 5000) { phoneTry = now(); phone.start(); }
        }, 500);

        const keys = Object.keys(P.DEFAULTS);
        const t0 = now();
        let last = 0;
        async function render() {
            const t = now(), fps = UI.frameFps(val('fps'), t);
            if (!shown || (t >= last && t - last < 1000 / fps - 4)) return;
            last = t;
            const st = {};
            keys.forEach((k) => { st[k] = val(k); });
            const d = usingDemo(), L2 = shownLinks();
            const S = { links: L2, status: d || heard ? 'LIVE' : 'WAIT', statusColor: d || heard ? 'ok' : 'dim', demo: d, now: t, settings: st,
                // the demo shows the parked page without a speed, never while the car moves
                park: d && park.state(t) === 'unknown' ? 'parked' : park.state(t), phone: { address: phone.address(), on: phone.running(),
                    why: phone.closed ? 'Too many wrong codes: open this page again for a new one.' : null },
                added: added, player: player(), report: report };
            if (V.ask && t - askAt > 4000) V.ask = null;
            const ty = V.page === 'type' && V.typed ? [V.typed.text, V.typed.caps, V.typed.sym, V.typed.why] : null;
            const ps = S.player, pv = [ps.state, Math.floor(ps.at || 0), ps.dur, ps.says];
            const sig = UI.frameSig([V.page, V.tab, V.filter, V.more, V.sel, V.topic, V.ask, ty, st, S.status, d, S.park, S.phone.address, added && added.at, pv,
                L2.list.length, L2.list.map((l) => l.id + (l.fav ? '*' : '')).join(',')]);
            if (!UI.frameDue(sig, t)) return;
            const cv = UI.zoom(ctx.canvas(UI.RW, UI.RH));
            if (cv.chrome) cv.chrome.tabs = UI.menu(P.TABS, V.tab, V.page === 'video' || V.page === 'type' ? 'main' : V.page);
            P.draw(cv, S, V, (t - t0) / 1000, act);
            UI.frameDrawn(cv, sig, t);
            await ui.image('MAIN_GFX', cv);
        }
        const report = Report.forApp(ctx);
        ctx.loop('MAIN', 60, render);
        process.on('exit', () => { stopPlayer(); phone.stop(); save(); });
        log.info('Video started, ' + links.list.length + ' link(s)');
    },
});

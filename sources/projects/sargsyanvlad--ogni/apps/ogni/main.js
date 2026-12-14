'use strict';
/**
 * Ogni - light shows on the car's own exterior lights, a phone remote, and the headlamps' welcome light (read,
 * kept, shown, changed and exported; never written). For a BMW with iDrive 7 (MGU), parked in P only.
 *
 * Pages: Show (pick an effect, start / stop, a live picture of the car), Lights (test every lamp once and say what
 * was seen), Welcome (the headlamps' welcome light), Phone (the QR code for the phone remote), Car (the checks,
 * the light units found, the last requests).
 *
 * Everything that reaches the car goes through one Link (uds.js: Ogni's own telegrams only) and, when it lights
 * anything, through the Runner (runner.js) and its Guard (guard.js). The phone page and the BMW screen call the
 * same act(): the phone is a second set of buttons with the same checks.
 */
const path = require('path');
const mgu = require('./kit/mgu');
const { Diag } = require('./kit/diag');
const C = require('./catalog');
const { Link } = require('./uds');
const { Guard } = require('./guard');
const { Runner } = require('./runner');
const FX = require('./effects');
const W = require('./welcome');
const { Store } = require('./store');
const { scan } = require('./scan');
const { Remote } = require('./remote');
const UI = require('./ui');
const { qrPhoneSheet } = require('./qrphone');

const SPEEDS = ['slow', 'normal', 'fast'], SECONDS = [15, 30, 60], PWMS = [20, 40, 60, 80, 100];
const WSPEEDS = [0.5, 0.75, 1, 1.5, 2], WPEAKS = [50, 75, 100];
/* For the picture before the first scan: a G05's body controller and LED headlamps (functions only, as untested). */
const DEMO_UNITS = [C.unitFor(0x40, '0F2680'), C.unitFor(0x43, '0F26C8'), C.unitFor(0x44, '0F26D8')];

/** The app's core, shared by the BMW screen and the phone: built once (background, or the first start). */
async function core(bg) {
    const log = bg.log, settings = bg.settings;
    const store = new Store(bg.dataDir, log);
    const diag = await new Diag(bg.signals, log).init();
    diag.quiet = true; diag.busyLog = false;
    const link = new Link({ diag, log });
    const listeners = [];
    const kick = () => listeners.forEach((fn) => { try { fn(); } catch (e) { /* a screen gone */ } });

    const st = {
        units: store.units(), scanning: false, ask: null, trackAccepted: false,
        welcome: { sides: {}, reading: false, speed: 1, peak: 100, mirror: false, note: null, noteKind: 'dim' },
    };
    /*
     * Track mode: off at every start of the app, whatever it was; switched on in Settings it does nothing until its
     * disclaimer is accepted on the screen or the phone (act 'trackaccept'). Switching it off ends a track show.
     */
    if (settings.get('track') === true) { settings.set('track', false, 'app'); log.info('track mode: off at start'); }
    const trackOn = () => settings.get('track') === true;
    const trackActive = () => trackOn() && st.trackAccepted;
    const mode = () => (trackActive() ? 'track' : 'park');

    const guard = new Guard({ allowed: () => settings.get('allowed') === true, track: trackActive, link: link, onChange: kick });
    try { await guard.watch(bg.signals, log); } catch (e) { log.warn('guard: ' + (e && e.message || e)); }
    const runner = new Runner({ link: link, guard: guard, log: log, store: store });
    runner.on('change', kick);
    if (settings.onChange) settings.onChange((k, v) => {
        if (k !== 'track') return;
        st.trackAccepted = false;
        if (v !== true && runner.running === 'show' && runner.mode === 'track') runner.stop();
        log.info('track mode ' + (v === true ? 'switched on: waiting for the disclaimer' : 'off'));
        kick();
    });

    let lamps = [], byId = {};
    const relamp = () => {
        lamps = st.units ? C.lampsFor(st.units.units) : [];
        byId = {}; lamps.forEach((l) => { byId[l.id] = l; });
    };
    relamp();
    const rig = (m) => FX.rigOf(lamps, store.resultMap(), (m || mode()) === 'track');
    /* the headlamps can be held a side at a time (scan: catalog HOLD); parked shows only */
    const holdFor = (m) => ((m || mode()) === 'park' && st.units && st.units.hold ? st.units.hold : null);
    runner.on('tested', (id) => { st.ask = { id: id, label: byId[id] ? byId[id].label : id }; kick(); });

    if (bg.onPanic) bg.onPanic((on) => { guard.panic = !!on; if (on) runner.stop(); kick(); });

    // a run the app did not end (a crash, a restart): its lamps off and the sessions left, once the link is up
    const recover = () => runner.recover(byId).then((did) => { if (did) log.info('recovered an unfinished run'); }, () => null);
    if (link.available) recover(); else if (diag.on) diag.on('available', function once(a) { if (a) { diag.removeListener('available', once); recover(); } });

    /* ---------- welcome light ---------- */
    function welcomeView(side) {
        const s = st.welcome.sides[side];
        if (!s || !s.seqs) return null;
        const src = st.welcome.mirror && side === 'R' && st.welcome.sides.L && st.welcome.sides.L.seqs ? st.welcome.sides.L.seqs : s.seqs;
        return W.transform(src, { speed: st.welcome.speed, peak: st.welcome.peak });
    }
    function exportText(side) {
        const s = st.welcome.sides[side], seqs = welcomeView(side);
        if (!s || !seqs) return null;
        try { return W.exportText(side, s.unit, W.serialize(seqs)); } catch (e) { return 'Cannot export: ' + e.message; }
    }
    async function welcomeRead() {
        if (st.welcome.reading || runner.running) return { ok: false, error: runner.running ? 'A ' + runner.running + ' is running' : 'Reading already' };
        st.welcome.reading = true; st.welcome.note = 'Reading the headlamps (two reads each)...'; st.welcome.noteKind = 'dim'; kick();
        const units = st.units ? st.units.units : [];
        const kept = [];
        try {
            for (const side of ['L', 'R']) {
                const addr = C.FLM[side], u = units.find((x) => x.addr === addr);
                const r = await W.readSide(link, addr);
                if (!r.ok) { st.welcome.sides[side] = { error: r.why, unit: u ? u.name : null }; continue; }
                const parsed = W.parse(r.bytes);
                const name = store.keepWelcome(side, { at: Date.now(), side: side, addr: addr, unit: u ? u.name : null, index: u ? u.index : null,
                    r3009: W.hex(W.split(r.bytes).r3009), r300A: W.hex(W.split(r.bytes).r300A), sha256: W.sha(r.bytes), error: parsed.error });
                if (name) kept.push(name);
                st.welcome.sides[side] = parsed.error ? { error: 'unexpected data: ' + parsed.error, unit: u ? u.name : null, at: Date.now() }
                    : { seqs: parsed.seqs, unit: u ? u.name : null, at: Date.now(), bytes: r.bytes };
            }
            st.welcome.note = kept.length ? 'Read and kept as a backup (' + kept.length + ' file' + (kept.length > 1 ? 's' : '') + ' in the app\'s folder).' : 'Nothing could be read.';
            st.welcome.noteKind = kept.length ? 'ok' : 'warn';
        } finally {
            st.welcome.reading = false; kick();
        }
        return { ok: kept.length > 0, error: kept.length ? null : st.welcome.note };
    }

    /* ---------- the actions, for the screen and the phone ---------- */
    async function act(name, body) {
        const b = body || {}, prefs = store.prefs();
        switch (name) {
        case 'prefs': {
            const p = {};
            if (b.effect !== undefined && FX.EFFECTS.some((e) => e.id === b.effect)) p.effect = b.effect;
            if (SPEEDS.indexOf(b.speed) >= 0) p.speed = b.speed;
            if (SECONDS.indexOf(Number(b.seconds)) >= 0) p.seconds = Number(b.seconds);
            if (PWMS.indexOf(Number(b.pwm)) >= 0) p.pwm = Number(b.pwm);
            store.setPrefs(p); kick();
            return { ok: true };
        }
        case 'start': {
            if (b.effect || b.speed || b.seconds || b.pwm) await act('prefs', b);
            const p = store.prefs(), fx = FX.EFFECTS.find((e) => e.id === p.effect);
            if (!fx) return { ok: false, error: 'pick an effect' };
            if (trackOn() && !st.trackAccepted) return { ok: false, error: 'Accept the track mode disclaimer first' };
            const m = mode();
            const why = runner.whyNot(m) || (lamps.length ? fx.needs(rig(m)) : 'Scan the car first (Car page)');
            if (why) { runner._say('Not started: ' + why, 'warn'); return { ok: false, error: why }; }
            if (m === 'track') log.warn('track mode show: ' + fx.id + ' (closed tracks only; the user accepted the disclaimer)');
            runner.play(fx, rig(m), { speed: p.speed, seconds: p.seconds, pwm: p.pwm, mode: m, hold: holdFor(m) }).catch((e) => log.error('show: ' + (e && e.stack || e)));
            return { ok: true };
        }
        case 'stop':
            runner.stop(); st.ask = null; kick();
            return { ok: true };
        case 'trackaccept':
            if (!trackOn()) return { ok: false, error: 'Switch track mode on in Settings first' };
            st.trackAccepted = true;
            log.warn('track mode: disclaimer accepted (' + (b.from === 'phone' ? 'phone' : 'screen') + ')');
            runner._say('Track mode on: high beam, fog and cornering lights only', 'warn');
            return { ok: true };
        case 'trackoff':
            settings.set('track', false, 'user');
            return { ok: true };
        case 'test': {
            const l = byId[b.id];
            if (!l) return { ok: false, error: 'unknown light' };
            const why = runner.whyNot('park');
            if (why) return { ok: false, error: why };
            st.ask = null;
            runner.test(l, { pwm: prefs.pwm }).catch((e) => log.error('test: ' + (e && e.stack || e)));
            return { ok: true };
        }
        case 'mark': {
            if (!byId[b.id] || ['seen', 'none', 'noise'].indexOf(b.r) < 0) return { ok: false, error: 'bad mark' };
            store.setResult(b.id, b.r);
            if (st.ask && st.ask.id === b.id) st.ask = null;
            runner._say(byId[b.id].label + ': ' + (b.r === 'seen' ? 'lit' : b.r === 'none' ? 'nothing' : 'odd'), 'dim');
            return { ok: true };
        }
        case 'scan': {
            if (st.scanning || runner.running) return { ok: false, error: 'busy' };
            st.scanning = true; kick();
            try {
                const s = await scan(link, log);
                if (s.units.length || !st.units) { st.units = s; store.setUnits(s); relamp(); }
                else runner._say('Scan found no light unit: kept the last result', 'warn');
            } catch (e) {
                runner._say('Scan failed: ' + (e && e.message || e), 'warn');
            } finally { st.scanning = false; kick(); }
            return { ok: true };
        }
        case 'welcomeread': return welcomeRead();
        case 'welcomeset':
            if (b.k === 'speed' && WSPEEDS.indexOf(Number(b.v)) >= 0) st.welcome.speed = Number(b.v);
            if (b.k === 'peak' && WPEAKS.indexOf(Number(b.v)) >= 0) st.welcome.peak = Number(b.v);
            if (b.k === 'mirror') st.welcome.mirror = !!b.v;
            kick();
            return { ok: true };
        case 'welcomeexport': {
            const files = [];
            ['L', 'R'].forEach((s) => {
                const text = exportText(s);
                if (text) { const f = store.writeText('ogni-welcome-' + (s === 'L' ? 'left' : 'right') + '.txt', text); if (f) files.push(f); }
            });
            st.welcome.note = files.length ? 'Exported: download it on the phone (Welcome page), or from the app\'s folder.' : 'Read the welcome light first.';
            st.welcome.noteKind = files.length ? 'ok' : 'warn'; kick();
            return { ok: files.length > 0 };
        }
        default:
            return { ok: false, error: 'unknown action ' + name };
        }
    }

    /* ---------- what the screen and the phone show ---------- */
    function effectsView(r, m) {
        const hold = !!holdFor(m) && !!r['fn.high'];
        return FX.EFFECTS.map((e) => ({ id: e.id, name: e.name, blurb: e.blurbFor && lamps.length ? e.blurbFor(r, hold) : e.blurb,
            why: lamps.length ? e.needs(r) : null }));
    }
    function state() {
        const m = mode(), r = rig(m), res = store.resultMap(), w = st.welcome;
        return {
            version: bg.spec && bg.spec.version, running: runner.running, note: runner.note, noteKind: runner.noteKind,
            why: trackOn() && !st.trackAccepted ? 'Accept the track mode disclaimer first' : runner.whyNot(m), testWhy: runner.whyNot('park'),
            checks: guard.checks(m), lit: Array.from(runner.lit).map((id) => id.split('@')[0]), prefs: store.prefs(), ask: st.ask,
            track: { on: trackOn(), accepted: st.trackAccepted, active: trackActive(), running: runner.mode === 'track',
                lamps: C.TRACK_LAMPS.map((id) => (byId[id] ? byId[id].label : id.replace('fn.', ''))) },
            effects: effectsView(r, m), scanned: lamps.length > 0,
            lamps: lamps.map((l) => ({ id: l.id, label: l.label, unit: l.unit, kind: l.kind, showable: l.showable, result: res[l.id] || null, usable: !!r[l.id] })),
            scan: st.units ? { at: st.units.at, units: st.units.units.map((u) => ({ addr: C.hex2(u.addr), name: u.name, support: u.support })),
                others: (st.units.others || []).map((u) => ({ addr: C.hex2(u.addr), name: u.name, index: u.index })), fnRead: st.units.fnRead,
                hold: st.units.hold || null } : null,
            welcome: ['L', 'R'].reduce((o, s) => {
                const x = w.sides[s], v = welcomeView(s);
                if (x) o[s] = x.error ? { error: x.error, unit: x.unit } : { unit: x.unit, seqs: v.length, lengthMs: W.lengthMs(v), when: new Date(x.at).toLocaleTimeString() };
                return o;
            }, {}),
        };
    }

    const remote = new Remote({ log: log, api: { state: state, act: act, exportText: exportText } });
    remote.start().then(() => kick());

    return {
        store: store, link: link, guard: guard, runner: runner, remote: remote, st: st, act: act, state: state,
        lamps: () => lamps, rig: rig, holdFor: holdFor, effectsView: effectsView, welcomeView: welcomeView,
        onChange: (fn) => listeners.push(fn), kick: kick,
    };
}

mgu.run({
    async background(bg) { return core(bg); },
    async start(ctx) {
        const { ui, log } = ctx;
        const app = ctx.background || await core(ctx);
        ctx.ogni = app;                 // the bench's handle (test/e2e.test.js); nothing on the car reads it
        let page = 0, sel = 0, drawPending = false;

        /* the effect's picture before it runs: its frames on this car (or a G05's body controller before a scan) */
        function previewLit(now, track) {
            const lamps = app.lamps().length ? app.lamps() : C.lampsFor(DEMO_UNITS);
            const r = FX.rigOf(lamps, app.store.resultMap(), track), fx = FX.EFFECTS.find((e) => e.id === app.store.prefs().effect);
            if (!fx || fx.needs(r)) return new Set();
            const hold = !!app.holdFor(track ? 'track' : 'park') && !!r['fn.high'];
            const frames = fx.frames(r, { speed: app.store.prefs().speed, rnd: FX.seeded(7), hold: hold }), round = FX.roundMs(frames);
            return FX.litAt(frames, now % round, hold);
        }

        function view(now) {
            const s = app.state(), lamps = app.lamps().length ? app.lamps() : C.lampsFor(DEMO_UNITS);
            const res = app.store.resultMap();
            const lampList = app.lamps().map((l) => ({ id: l.id, label: l.label, unit: l.unit, kind: l.kind, showable: l.showable, support: l.support, result: res[l.id] || null }));
            sel = Math.max(0, Math.min(sel, lampList.length - 1));
            const w = app.st.welcome;
            return Object.assign(s, {
                page: page, lamps: lamps, lampList: lampList, selLamp: sel, scanning: app.st.scanning,
                litShow: app.runner.running ? app.runner.lit : previewLit(now, s.track.active), guardSnap: app.guard.snapshot(),
                trace: app.link.trace.slice(-12),
                welcome: { sides: w.sides, view: { L: app.welcomeView('L'), R: app.welcomeView('R') }, reading: w.reading, speed: w.speed,
                    peak: w.peak, mirror: w.mirror, note: w.note, noteKind: w.noteKind },
                remote: app.remote.status(),
            });
        }

        const fire = (name, body) => app.act(name, body).then((r) => { if (r && r.ok === false && r.error) log.info(name + ': ' + r.error); kick(); }, (e) => log.warn(name + ': ' + e));
        const actions = {
            pick: (id) => fire('prefs', { effect: id }),
            set: (k, v) => fire('prefs', { [k]: v }),
            start: () => fire('start'),
            stop: () => fire('stop'),
            test: (id) => fire('test', { id: id }),
            mark: (id, r) => fire('mark', { id: id, r: r }),
            selectLamp: (i) => { sel = i; kick(); },
            scan: () => fire('scan'),
            welcomeRead: () => fire('welcomeread'),
            welcomeSet: (k, v) => fire('welcomeset', { k: k, v: v }),
            welcomeExport: () => fire('welcomeexport'),
            trackAccept: () => fire('trackaccept', { from: 'screen' }),
            trackOff: () => fire('trackoff'),
        };

        /* the HMI bar: two buttons that change with the page (for the software renderer and the controller) */
        let labels = {};
        const asking = (v) => page === 0 && v.track.on && !v.track.accepted && !v.running;
        function barLabels(v) {
            const ask = v.ask && v.lampList[sel] && v.ask.id === v.lampList[sel].id;
            const go = asking(v) ? 'I accept' : page === 1 ? (ask ? 'Lit' : 'Test light') : page === 2 ? 'Read welcome' : page === 4 ? 'Scan' : v.running ? 'Stop' : 'Start';
            const next = asking(v) ? 'Track mode off' : page === 1 ? (ask ? 'Nothing' : 'Next light') : page === 2 ? 'Export' : 'Next effect';
            if (labels.go !== go) { labels.go = go; ui.text('BTN_GO', go); }
            if (labels.next !== next) { labels.next = next; ui.text('BTN_NEXT', next); }
        }
        ui.onClick('BTN_GO', () => {
            const v = view(Date.now()), l = v.lampList[sel];
            if (asking(v)) return actions.trackAccept();
            if (page === 1 && l) return v.ask && v.ask.id === l.id ? actions.mark(l.id, 'seen') : actions.test(l.id);
            if (page === 2) return actions.welcomeRead();
            if (page === 4) return actions.scan();
            return v.running ? actions.stop() : actions.start();
        });
        ui.onClick('BTN_NEXT', () => {
            const v = view(Date.now()), l = v.lampList[sel];
            if (asking(v)) return actions.trackOff();
            if (page === 1) { if (l && v.ask && v.ask.id === l.id) return actions.mark(l.id, 'none'); sel = (sel + 1) % Math.max(1, v.lampList.length); return kick(); }
            if (page === 2) return actions.welcomeExport();
            const ids = FX.EFFECTS.map((e) => e.id), i = ids.indexOf(app.store.prefs().effect);
            return actions.pick(ids[(i + 1) % ids.length]);
        });
        ui.onClick('BTN_PAGE', () => { page = (page + 1) % UI.PAGES.length; kick(); });
        ctx.onTab((i) => { page = i; kick(); });
        // Settings > QR log for phone (qrphone.js): the log as text codes a phone's camera reads (the kit's QR log, binary,
        // needs a photo and a decoder); where the kit draws the settings (the GPU renderer)
        if (ctx.settingsRow) {
            ctx.settingsRow({ label: 'QR log for phone', value: 'The log as codes a phone camera reads and copies',
                open: () => qrPhoneSheet({ file: path.join(ctx.dataDir, ctx.spec.id + '.log'), app: ctx.spec.id, version: ctx.spec.version }) });
        }

        async function render() {
            drawPending = false;
            const now = Date.now(), v = view(now), t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
            UI.draw(cv, t, v, actions, now);
            barLabels(v);
            await ui.image('MAIN_GFX', cv);
        }
        function kick() { if (!drawPending) { drawPending = true; setImmediate(() => { if (loop) loop.kick(); else render().catch(() => null); }); } }
        app.onChange(kick);
        const loop = ctx.loop('MAIN', 10, render);
        render().then(() => log.info('first frame done')).catch((e) => log.warn('first render: ' + e));
    },
});

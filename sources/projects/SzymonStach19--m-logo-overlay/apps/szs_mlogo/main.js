'use strict';
/**
 * M Logo Overlay - the M logo on BMW's own instrument cluster, for the plug-in hybrids that cannot code it on.
 * One layer on the cluster-render service's `panel` target (stages.js) over the whole panel, transparent
 * everywhere but the logo, so the stock cluster shows through. The logo's height, position across and size are live uniforms (Home:
 * Height, Left / right, Size), so moving it needs no rebuild. Built and confirmed by cluster-render's status (output.js, Horology
 * Cluster's car-proven sequence), shown with u_alive 1 and the dead-man animation.
 * The logo is the least important thing on the cluster: another app's layer on the panel or the HUD (or the HUD wanted)
 * drops it, and it asks again cfg.yield.yieldMs after they are gone. BMW holding the panel, the kill file, a recent
 * error, or the drive mode (When to show) drop it too. Default off.
 * Every callback goes through safety.guard: nothing may throw out of the main loop.
 */
const fs = require('fs');
const mgu = require('./kit/mgu');
const L = require('./logic');
const ST = require('./stages');
const RD = require('./renderer');
const { createSafety } = require('./safety');
const { createOutput } = require('./output');
const { createDiag } = require('./diaglog');
const { ClusterRender } = require('./cluster_render_client');
const { createUi } = require('./ui');
const { createPlace } = require('./place');
const P = require('./pages');

const FES = 'de.bmw.infotainment.drivingexcitement.FES';
/** Test hooks (never used on the car). */
const hooks = {};

module.exports = { hooks };
mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        try {
            const cfg = require('./config');
            const safety = createSafety({ cfg, log });
            const guard = safety.guard;
            const killPath = safety.killFile(ctx.dataDir);
            log.info('kill switch file: ' + killPath);
            const diag = createDiag(ctx.dataDir, cfg.diagLogKb);
            diag('start: M Logo Overlay ' + ((ctx.spec && ctx.spec.version) || '?') + ', node ' + process.version);
            const schema = settings.schema || (ctx.spec && ctx.spec.settings) || [];
            // Height and Left / right: the app's own file (place.js), so BMW's settings menu has no huge drop-downs
            const legacy = {};
            try { const old = settings.get('logoLift'); if (typeof old === 'number') legacy.logoLift = old; } catch (e) { /* none saved */ }
            const place = createPlace({ fs, dir: ctx.dataDir, cfg, legacy, log });
            const get = (k) => (place.has(k) ? place.values()[k] : settings.get(k));
            const warned = Object.create(null);
            const read = () => {
                const r = L.readSettings(get, schema);
                r.bad.forEach((k) => { if (!warned[k]) { warned[k] = true; log.warn('settings: ' + k + ' was not valid, using ' + JSON.stringify(r.values[k])); } });
                return Object.assign({}, r.values, place.values());
            };
            let v = read();
            const memory = ST.memoryOf(cfg);

            /* ---------- the drive mode (only for When to show) ---------- */
            let carMode = null, fesState = 'waiting', killed = safety.pollKill(fs, killPath);
            if (ctx.signals) {
                Promise.resolve(ctx.signals.watch(FES, '1', {
                    statusFESVehicleDynamicSwitchHMI: guard('drive mode', (x) => {
                        fesState = 'present';
                        const raw = x && x.actualValueModeDrivingExperience, m = L.driveModeOf(raw);
                        if (m === carMode) return;
                        carMode = m;
                        log.info('car drive mode ' + JSON.stringify(raw) + ' -> ' + (m || 'none'));
                        tick(); changed();
                    }),
                }, log)).then(guard('watch FES', (res) => { if (res && res.error && fesState !== 'present') fesState = 'unoffered'; }), () => { fesState = 'unoffered'; });
            } else fesState = 'unoffered';

            /* ---------- the layer ---------- */
            const crSocket = process.env.MLOGO_CR_SOCKET || undefined;
            const output = createOutput({
                ClusterRender, socketPath: crSocket, log, cfg, guard, diag, stages: () => ST.logoStages(cfg),
                fault: (msg) => guard('cluster-render', () => { throw new Error(msg); })(),
            });
            let release = null;
            const checkRelease = (why) => {
                release = { pending: true, why };
                RD.verifyRelease({ ClusterRender, socketPath: crSocket, log, diag, guard, cfg }, why, (r) => { release = r; changed(); });
            };
            const active = (st) => st.shown || ['waiting', 'handover', 'confirming', 'writing'].indexOf(st.build.state) >= 0;
            const frame = () => { const box = L.boxOf(v, ST.LOGO, cfg); return { box, shadow: L.shadowOf(v, box), level: L.levelOf(v) }; };
            let since = null, dec = { want: false, reason: 'off' }, heldUntil = null, yieldUntil = null, statusAt = -Infinity, sigKey = '';

            function rearm() {
                const want = v.logoOn === true && !killed && !safety.tripped();
                if (want) output.arm('logo');
                else if (output.status().armed) {
                    const why = v.logoOn !== true ? 'logo off' : killed ? 'kill file' : 'stopped after errors';
                    output.disarm(why);
                    since = null;
                    checkRelease(why);
                }
            }
            function sigNow() {
                const st = output.status();
                return { mode: carMode, fes: fesState, link: st.link, target: st.target, hud: st.targets.hud ? st.targets.hud.state : null,
                    lastError: st.lastError, others: st.others, busy: st.busy, killed, tripped: safety.tripped(), build: st.build,
                    release: release && (release.pending || !st.release || release.at >= st.release.at) ? release : st.release };
            }
            const placeSteps = { logoLift: place.steps('logoLift'), logoShift: place.steps('logoShift') };
            const model = () => ({ get, schema, cfg, reason: dec.reason, version: (ctx.spec && ctx.spec.version) || '', sig: sigNow(), memory, place: place.values(), placeSteps });

            function tick() {
                const now = Date.now(), st = output.status();
                // other apps show up in the renderer's status: asked every few seconds while connected
                if (st.link === 'ready' && (now - statusAt >= cfg.yield.statusMs || now < statusAt)) { statusAt = now; output.requestStatus(); }
                const r = L.decide({
                    logoOn: v.logoOn, killed, tripped: safety.tripped(), lastErrorAt: safety.lastErrorAt(), mode: carMode, when: v.whenToShow,
                    link: st.link, target: st.target, heldUntil, others: st.others.length, busy: st.busy, yieldUntil,
                }, now, since, cfg);
                since = r.since;
                const before = dec.reason;
                dec = r;
                if (!r.want && active(st)) {
                    output.drop(r.reason);
                    if (r.reason === 'held') { heldUntil = now + cfg.renderer.heldBackoffMs; log.info('logo: BMW took the panel: asking again in ' + cfg.renderer.heldBackoffMs / 1000 + ' s'); }
                    if (r.reason === 'other') log.info('logo: gave way to ' + (st.others.join(', ') || st.busy));
                }
                if (r.reason === 'other' && (st.others.length || st.busy)) yieldUntil = now + cfg.yield.yieldMs;
                if (r.want && !st.shown) output.show(frame());
                else if (r.want) output.update(frame());
                output.tick(Date.now());
                const key = JSON.stringify(sigNow());
                if (r.reason !== before || key !== sigKey) { sigKey = key; changed(); }
                if (r.reason !== before) log.info('logo: ' + (L.REASONS[r.reason] || r.reason));
            }
            const loop = guard('logo', () => {
                const k = safety.pollKill(fs, killPath);
                if (k !== killed) { killed = k; log.warn(k ? 'kill file found: logo off' : 'kill file gone: logo allowed'); rearm(); changed(); }
                tick();
            });
            safety.onError(() => { if (active(output.status())) output.drop('error'); since = null; });
            safety.onTrip(() => { if (output.disarm('stopped after errors')) checkRelease('stopped after errors'); since = null; changed(); });

            /* ---------- settings pages ---------- */
            const pages = createUi();
            let drawQueued = false;
            const draw = guard('draw', () => {
                drawQueued = false;
                if (!ui.isVisible('MAIN')) return undefined;
                const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
                pages.draw(cv, t, model(), act);
                return ui.image('MAIN_GFX', cv);
            });
            function changed() { if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); } }
            const act = (writes) => guard('ui ' + writes.map((w) => w[0]).join(' '), () => {
                let moved = false;
                writes.forEach((w) => { if (place.has(w[0])) moved = place.set(w[0], w[1]) || moved; else settings.set(w[0], w[1]); });
                if (moved) { v = read(); tick(); changed(); }    // a new place goes out at once (a live uniform)
            });
            hooks.act = act;      // the tests press the Home buttons through this

            let wasOn = v.logoOn === true;
            settings.onChange(guard('settings', (key, value) => {
                v = read();
                if (key === 'logoOn') {
                    if (value === true && !wasOn && safety.tripped()) { safety.reset(); log.info('safety reset by the logo switch'); }
                    wasOn = value === true;
                }
                rearm();
                tick();           // a new height or size goes out at once (a live uniform)
                changed();
            }));
            ui.onClick('BTN_LOGO', guard('logo on/off', () => settings.cycle('logoOn')));
            if (ctx.hideButton) ['BTN_LOGO', 'BTN_ALL'].forEach((b) => ctx.hideButton(b));
            ui.onClick('BTN_ALL', guard('settings button', () => ui.open && ui.open('SETTINGS')));
            ui.onVisible(guard('visible', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            if (ctx.onTab) ctx.onTab(guard('tab', (i) => { pages.tab(i); changed(); }));
            if (ctx.onLayout) ctx.onLayout(guard('layout', changed));
            if (ui.onFocus) ui.onFocus(guard('focus', (name, on) => { if (name === 'MAIN' && on) changed(); }));

            process.on('exit', () => { try { output.disarm('exit'); } catch (e) { /* exiting */ } });
            setInterval(loop, cfg.safety.tickMs);
            setInterval(guard('alive', () => output.pump(Date.now())), cfg.safety.alivePumpMs);
            rearm();
            changed();
            log.info('started: logo ' + (v.logoOn ? 'on' : 'off') + ', height ' + v.logoLift + ' px, size ' + v.logoSize + ' px, when ' + v.whenToShow +
                ', shadow ' + v.shadow + ', brightness ' + v.bright + ' %, renderer memory ' + (memory / 1048576).toFixed(2) + ' MiB');
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});

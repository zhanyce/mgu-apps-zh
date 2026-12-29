'use strict';
/**
 * BMW Cluster (bmwApps): supercrossed's Artura Cluster (MIT) with Rawnaz's M8 and R8 looks (M8 Cluster, after
 * bimmer-lab's Cluster Themes, MIT) for BMW iDrive 7, drawn through cluster-render.
 *
 * dash.js draws the Artura looks and picks the look for each drive mode; for the looks "m8" and "r8" it steps aside
 * and hands them to the M8 Cluster engine (shared/hud.js, its layouts in hud/), which draws nothing otherwise.
 * page.js is the settings page on the centre screen. Both start with the car (app.json "autostart") and keep
 * running when the page is closed.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const Dash = require('./dash');
const Page = require('./page');
const HudApp = require('./hud');

/** The M8 and R8 engine, or null when it could not start (the Artura looks still run). */
function startHud(ctx) {
    try {
        const hud = new HudApp(ctx);
        hud.forced = null;                                 // nothing until the dash hands it a look (hud.force)
        hud.start();
        return hud;
    } catch (e) {
        ctx.log.error('the M8 and R8 looks could not start: ' + (e && e.stack || e));
        return null;
    }
}

/**
 * One drawing on the cluster at a time (from M8 Cluster 0.22.0): each process that starts writes its pid to
 * data/running.json; an older one that sees a newer pid there stops drawing and stays idle (it never exits on its
 * own: an unexpected exit counts as a crash on the car).
 */
function claimCluster(ctx, parts) {
    const file = path.join(ctx.dataDir, 'running.json');
    try { fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() })); } catch (e) { ctx.log.warn('running.json: ' + e); return; }
    const t = setInterval(() => {
        try {
            const o = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (o && o.pid && o.pid !== process.pid) {
                ctx.log.info('a newer copy of the app (pid ' + o.pid + ') draws the cluster now: this one stops drawing');
                clearInterval(t);
                parts.forEach((p) => { try { if (p) p.stop(); } catch (e) { /* stopping anyway */ } });
            }
        } catch (e) { /* no file for a moment: next time */ }
    }, 2000);
}

/** The dash and the M8 and R8 engine, joined: the dash says which look, the engine draws M8 and R8. */
function startAll(ctx) {
    const hud = startHud(ctx);
    let dash = null;
    try {
        dash = new Dash(ctx);
        if (hud) {
            dash.external = (look) => hud.force(look);
            let hudStatus = '';
            hud.onStatus((s) => { hudStatus = s; dash.status(); });
            dash.externalStatus = () => 'M8 Cluster engine: ' + (hudStatus || 'starting');
        }
        dash.start();
    } catch (e) {
        ctx.log.error('the dash could not start: ' + (e && e.stack || e));
        dash = null;
    }
    claimCluster(ctx, [dash, hud]);
    process.on('exit', () => [dash, hud].forEach((p) => { try { if (p) p.stop(); } catch (e) { /* ending anyway */ } }));
    return dash ? { dash, hud } : null;
}

mgu.run({
    background(bg) {
        if (bg.settings.get('autoStart') === false) { bg.log.info('start with the car is off: waiting to be opened'); return null; }
        return startAll(bg);
    },
    start(ctx) {
        const all = ctx.background || startAll(ctx);
        if (all) new Page(ctx, all.dash, all.hud).start();
    },
});

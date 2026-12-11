'use strict';
const mgu = require('./kit/mgu');
const HudApp = require('./hud');
const Page = require('./page');

function startHud(ctx) {
    try {
        const hud = new HudApp(ctx);
        hud.start();
        process.on('exit', () => { try { hud.stop(); } catch (e) { /* exiting anyway */ } });
        return hud;
    } catch (e) {
        ctx.log.error('Cluster failed to start: ' + (e && e.stack || e));
        return null;
    }
}

mgu.run({
    start(ctx) {
        const hud = startHud(ctx);
        if (!hud) return;
        new Page(ctx, hud, {
            title: ctx.spec.title,
            what: 'cluster',
            tabs: ['settings'],
            settings: ['hudLayout', 'units', 'tempUnits', 'tankLitres', 'redline', 'nightDim', 'keepStrip', 'demo'],
        }).start();
    },
});

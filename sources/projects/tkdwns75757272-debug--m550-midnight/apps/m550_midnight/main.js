'use strict';
const mgu=require('./kit/mgu');
const {t}=require('./kit/i18n');
const controller=require('./driver');

mgu.run({
    background(bg) {
        // A v1 welcome preference is NOT permission to start the live panel.
        return bg.settings.get('twinV2')===true ? controller(bg) : null;
    },
    start(ctx) {
        const d=ctx.background || controller(ctx);
        d.observe(msg=>Promise.resolve(ctx.ui.text('STATUS',t(msg))).catch(()=>{}));
        ctx.ui.onClick('PREVIEW',d.preview);
        ctx.ui.onClick('ENABLE',d.enable);
        ctx.ui.onClick('STOP',d.stop);
    }
});

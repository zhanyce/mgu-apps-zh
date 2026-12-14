'use strict';
var mgu=require('./kit/mgu'),client=require('./client'),home=require('./widget'),statusView=require('./status-view');
mgu.run({start:function(ctx){
    var manager=home.create(ctx,client);
    var statusCells={};
    async function status(){
        var v=statusView.view(manager.snapshot());
        await Promise.all([['PREPARED',v.prepared],['NATIVE',v.native],['STATUS',v.status]].map(function(pair){
            var c=ctx.ui.comp(pair[0]);
            if(!c||statusCells[pair[0]]===pair[1])return Promise.resolve();
            return c.setValue(0,'Text',pair[1],'StringId').then(function(){statusCells[pair[0]]=pair[1];});
        }));
    }
    ctx.ui.onClick('REFRESH',async function(){await manager.refresh(true);await manager.tick();await status();});
    ctx.loop('MAIN',0.2,status);manager.start();
    return manager.refresh(true).then(status);
}});

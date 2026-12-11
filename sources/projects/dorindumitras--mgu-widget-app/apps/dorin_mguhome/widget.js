'use strict';
var Canvas=require('./kit/canvas').Canvas,png=require('./png');
function draw(icon){
    var cv=new Canvas(768,512).clear('#080d16');cv.gradientRect(0,0,768,512,[[0,'#18283b'],[1,'#03070d']]);
    if(icon){var size=210,x=440,y=202;
        for(var py=0;py<size;py++)for(var px=0;px<size;px++){
            var src=(Math.floor(py*icon.h/size)*icon.w+Math.floor(px*icon.w/size))*4,dst=((y+py)*768+x+px)*4,alpha=icon.data[src+3]/255;
            for(var c=0;c<3;c++)cv.d[dst+c]=Math.round(icon.data[src+c]*alpha+cv.d[dst+c]*(1-alpha));
        }
    }else{for(var r=0;r<2;r++)for(var col=0;col<2;col++)cv.roundRect(470+col*76,226+r*76,60,60,12,r===0&&col===0?'#44c3ff':'#31485f');}
    return cv;
}
function create(ctx,client,options){
    options=options||{};var states=[],records=[],pending=null,lastRefresh=0,error=null,metadataError=null,publicationError=null,nativeCount=0,poolFull=false,language='en_GB',busy=null,timer=null;
    var spec=ctx.spec.startWidget;
    function find(id){return records.find(function(r){return r.componentId===id;});}
    function metadataKey(r){return r ? r.label || r.title : null;}
    function snapshot(){return{submittedCount:records.filter(function(r){var state=states.find(function(s){return s.id===r.componentId;});return r.available&&state&&state.metadata===metadataKey(r);}).length,count:records.filter(function(r){return r.available;}).length,nativeCount:nativeCount,error:error,metadataError:metadataError,publicationError:publicationError,
        widgetConnection:states.some(function(s){return !!s.widget.comp;}),sdkSupported:ctx.widgetSupportAvailable!==false,language:language,poolFull:poolFull};}
    function refresh(force){
        if(pending)return pending;if(!force&&Date.now()-lastRefresh<(error?1000:10000))return Promise.resolve();
        pending=Promise.resolve().then(async function(){
            try{var units=typeof ctx.app.getCurrentVehicleUnits==='function'?await ctx.app.getCurrentVehicleUnits():ctx.app.currentVehicleUnits;
                var selected=String(units.getLanguage()).replace('-','_');if(/^[a-z]{2}_[A-Z]{2}$/.test(selected))language=selected;
            }catch(e){}
            var response=await client.request('providers',{language:language,force:force===true},5000);
            if(!response||response.schema!==1||!Array.isArray(response.records))throw Error('INVALID_PROVIDERS');
            records=response.records;nativeCount=response.nativeCount||0;poolFull=response.poolFull===true;metadataError=response.metadataError;error=null;
        }).catch(function(e){error=e.code||e.message;ctx.log.warn('providers: '+error);}).then(function(){lastRefresh=Date.now();pending=null;});return pending;
    }
    async function launch(state){
        // The service resolves this stable slot against the current catalog.
        // A cold tap does not have to wait for the app's first refresh.
        var r=find(state.id);
        var name=r?r.appId:String(state.id);
        var started=Date.now();
        try{
            var result=await client.request('launchProvider',{componentId:state.id,language:language},50000);
            state.phase=result.lastError==='APP_CLOSED_DURING_LAUNCH'?'open_from_apps':result.lastError?'error':'ready';
            if(ctx.log.info)ctx.log.info('widget launch '+name+' '+(Date.now()-started)+' ms '+(result.lastError||'opened'));
        }catch(e){
            state.phase=e.message==='APP_MISSING'?'missing':'error';
            ctx.log.warn('launch '+name+': '+e.message);
        }
    }
    spec.pool.forEach(function(slot,index){
        var widget=index===0?ctx.widget:ctx.createWidget(Object.assign({},spec,{componentName:slot.componentName}));
        var state={id:slot.componentId,widget:widget,phase:'ready',values:{},frames:{},metadata:null,decoded:null,iconKey:null,component:null};states.push(state);
        widget.onChange(function(reason){
            if(reason==='ready'){
                state.values={};
                state.frames={};
            }else if(reason==='removed'){
                var placed=new Set(widget.instances().map(function(i){return String(i.spawnId);}));
                Object.keys(state.values).forEach(function(id){
                    if(!placed.has(id)){delete state.values[id];delete state.frames[id];}
                });
            }
        });
        widget.onTap(function(){
            if(state.launching)return state.launching;
            state.launching=launch(state).catch(function(e){ctx.log.warn(e.message);}).then(function(){state.launching=null;});
            return state.launching;
        });
    });
    async function icon(state,r){
        if(!r||!r.available)return;
        var key=r.appId+'|'+r.entryName+'|'+r.version;if(state.iconKey===key)return;
        var encoded=null;
        if(state.iconRetryAt>Date.now())return;
        try{encoded=await client.request('icon',{target:{appId:r.appId,entryName:r.entryName}},3000);}
        catch(e){state.iconRetryAt=Date.now()+30000;ctx.log.warn('icon '+r.appId+': '+e.message);return;}
        state.iconKey=key;state.decoded=null;
        if(encoded){try{state.decoded=await png.decode(encoded);}catch(e){/* Native selection icon can still support this PNG format. */}}
        state.frames={};
    }
    async function metadata(){
        if(error)return;
        var changes=[],stringsByBundle=new Map();
        states.forEach(function(s){
            var c=s.widget.comp;if(!c)return;
            if(s.component!==c){s.component=c;s.metadata=undefined;}
            var r=find(s.id),signature=metadataKey(r);
            if(!r)return;
            if(s.metadata===signature)return;
            var sid='SID_MH_PROVIDER_'+s.id;
            var bundle=c.getStringBundle(),strings=stringsByBundle.get(bundle);
            if(!strings){strings={};stringsByBundle.set(bundle,strings);}
            strings[sid]=r.label||r.title;
            changes.push({state:s,component:c,sid:sid,signature:signature});
        });
        await Promise.all(Array.from(stringsByBundle.entries()).map(function(entry){return entry[0].setStrings(entry[1]);}));
        await Promise.all(changes.map(async function(change){
            var c=change.component;
            if(change.state.metadata==null){
                await c.setProperty('Visible',1,'UInt');
                await c.setValue('Widget',spec.layout||'LT_Table_OnlineApps_DriveRecorderWidget','Text');
                await c.setValue('SelectionName',change.sid,'StringId');
                await c.setValue('SelectionIcon','mgu_home_provider'+change.state.id+'.png','ResourceId');
            }
        }));
        var rhmi=ctx.app.startWidgetRhmiApplication;if(changes.length&&rhmi)await rhmi.flush();
        changes.forEach(function(c){c.state.metadata=c.signature;});publicationError=null;
    }
    async function render(s){
        var r=find(s.id),w=s.widget,instances=w.instances();
        if(!r||!instances.length)return;
        for(var i=0;i<instances.length;i++){
            var inst=instances[i];if(inst.visible===false)continue;
            var phase=!r.available?'missing':s.phase;
            var cells={Title:[r.title,'Text'],TextRecordings:[r.detail||'','Text'],
                TextCam:['SID_MH_OPEN','StringId'],TimeElapsed:['SID_MH_'+phase.toUpperCase(),'StringId']};
            var previous=s.values[inst.spawnId]||(s.values[inst.spawnId]={});
            for(var name of Object.keys(cells)){
                var cell=cells[name],signature=JSON.stringify(cell);
                if(previous[name]===signature)continue;
                await w.set(inst.spawnId,name,cell[0],cell[1]);
                previous[name]=signature;
            }
            if(inst.big){
                await icon(s,r);
                var frameKey=s.iconKey||'default';
                if(s.frames[inst.spawnId]!==frameKey){await w.image(inst.spawnId,draw(s.decoded));s.frames[inst.spawnId]=frameKey;}
            }else delete s.frames[inst.spawnId];
        }
    }
    function tick(){
        if(busy)return busy;
        busy=Promise.resolve().then(function(){return refresh(false);}).then(metadata).then(function(){return Promise.all(states.map(render));})
            .catch(function(e){publicationError=e.code||e.message;ctx.log.warn('widget update: '+e.message);}).then(function(){busy=null;});return busy;
    }
    function start(){if(timer)return;function next(){tick().then(function(){if(timer)timer=setTimeout(next,1000);});}timer=setTimeout(next,0);}
    function stop(){clearTimeout(timer);timer=null;}
    return{refresh:refresh,tick:tick,snapshot:snapshot,start:start,stop:stop};
}
module.exports={create:create,draw:draw};

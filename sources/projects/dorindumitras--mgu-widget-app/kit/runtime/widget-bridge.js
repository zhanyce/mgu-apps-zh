'use strict';
// Own compatibility layer for the widget callbacks exposed by different SDKs.
// The SDK creates the delegated RHMI app; this layer forwards MainApp events.
function handlerName(app){
    return ['createStartWidgetRhmiApplication','_createStartWidgetRhmiApplication'].find(function(name){return typeof app[name]==='function';})||null;
}
function install(app,log){
    log=log||{info:function(){},warn:function(){}};
    if(app.__mguHomeWidgetBridge)return true;
    var name=handlerName(app);if(!name){log.warn('widget: this SDK exposes no known widget callback');return false;}
    var original=app[name],widgetIds=new Set();
    if(typeof app.on==='function')app.on('startWidgetInitialized',function(rhmi){
        if(!rhmi||typeof rhmi.parseUserEvent!=='function'||rhmi.__mguHomeForwardedEvents)return;
        var parse=rhmi.parseUserEvent;
        // MainApp owns native widget events and forwards them through
        // AppStatus. Some SDKs also subscribe to the delegated notify stream.
        // Keep that second path from delivering the same tap twice. Preserve
        // application-level notifications such as RESTORE_HMI.
        rhmi.parseUserEvent=function(event){
            if(event&&event.eventType!=='RESTORE_HMI'&&widgetIds.has(Number(event.sourceId)))return;
            return parse.call(this,event);
        };
        rhmi.__mguHomeForwardedEvents=true;
    });
    function component(self,id){
        var sw=self.startWidgetRhmiApplication,n=Number(id);
        return sw&&Number.isInteger(n)&&n>=0&&n<=0xffffffff?sw.getById(n):null;
    }
    function replay(self,cfg){
        // Components is a complete snapshot for CREATE, not an incremental
        // event stream. Reconfigure each component separately, including empty
        // snapshots, so identical spawn IDs in other components remain separate.
        Object.keys(cfg.components||{}).forEach(function(id){var c=component(self,id);if(!c)return;
            if(typeof c.configure==='function')c.configure(cfg.components[id]);
            else c.spawnedInstances=Object.assign({},cfg.components[id]);
        });
        (cfg.events||[]).forEach(function(ev){
            var c=component(self,ev.componentId);if(!c)return;
            if(ev.type!=='create'&&(!Number.isInteger(ev.spawnId)||ev.spawnId<0||ev.spawnId>0xffffffff))return;
            var instances=c.spawnedInstances||(c.spawnedInstances={});
            function instance(){return instances[ev.spawnId]||(instances[ev.spawnId]={});}
            if(ev.type==='create')c.emit('create',{widgetSize:ev.widgetSize});
            else if(ev.type==='created'){
                var current=instance();current.context=ev.context;if(ev.widgetSize!==undefined)current.widgetSize=ev.widgetSize;
                c.emit('created',{spawnId:ev.spawnId,context:ev.context,widgetSize:ev.widgetSize});
            }else if(ev.type==='resize'){instance().widgetSize=ev.widgetSize;c.emit('resize',{spawnId:ev.spawnId,widgetSize:ev.widgetSize});}
            else if(ev.type==='action')c.emit('action',{spawnId:ev.spawnId,context:ev.context});
            else if(ev.type==='visible')c.emit('visible',{spawnId:ev.spawnId,visible:ev.visible});
            else if(ev.type==='focus')c.emit('focus',{spawnId:ev.spawnId,focus:ev.focus});
            else if(ev.type==='destroyed'||ev.type==='abort'){delete instances[ev.spawnId];c.emit(ev.type,{spawnId:ev.spawnId});}
        });
    }
    app[name]=function(raw){
        var self=this,cfg;
        try{cfg=JSON.parse(raw&&raw.configData);if(!cfg||typeof cfg!=='object')throw Error('INVALID_WIDGET_CONFIG');}
        catch(e){log.warn('widget config: '+e.message);return Promise.resolve({});}
        if(cfg.command==='SEND_EVENTS'){
            Object.keys(cfg.rhmiEvents||{}).forEach(function(id){var c=component(self,id);if(!c)return;
                (cfg.rhmiEvents[id]||[]).forEach(function(ev){try{
                    if(c._rhmiEventsForwarding===true&&typeof c.parseForwardedRhmiUserEvent==='function')c.parseForwardedRhmiUserEvent(ev);
                    else if(typeof c.parseUserEvent==='function')c.parseUserEvent(ev);
                }catch(e){log.warn('widget event: '+e.message);}});
            });return Promise.resolve({});
        }
        if(cfg.command!==undefined&&cfg.command!=='CREATE_START_WIDGET_RHMI_APP'){
            log.warn('widget: unsupported configuration command');return Promise.resolve({});
        }
        cfg.events=Array.isArray(cfg.events)?cfg.events:[];cfg.components=cfg.components||{};
        widgetIds=new Set(Object.keys(cfg.components).map(Number));
        // The SDK already replays create/created/action on initialization.
        // Give it an empty list, then replay the original complete list once
        // after its initialized event attached every widget listener.
        var initial=Object.assign({},raw,{configData:JSON.stringify(Object.assign({},cfg,{events:[]}))});
        return Promise.resolve().then(function(){return original.call(self,initial);}).then(function(result){
            if(self.startWidgetRhmiApplication)replay(self,cfg);else log.warn('widget: delegated RHMI initialization is still unavailable');
            return result||{};
        });
    };
    app.__mguHomeWidgetBridge={handler:name};log.info('widget bridge attached: '+name);return true;
}
module.exports={install:install,handlerName:handlerName};

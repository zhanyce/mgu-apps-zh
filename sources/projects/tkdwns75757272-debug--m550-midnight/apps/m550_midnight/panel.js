'use strict';

// Independent content only. No HUD, no exclusive ownership of the panel,
// no contending for a locked slot. Keep the bottom strip and optical cutouts.
// A short renderer-side alpha animation expires unless refreshed by the app.
// Lost process/transport cannot keep renewing an old speed from this client.
const ClusterRender=require('./cluster_render_client').ClusterRender;
const art=require('./display');
const fs=[
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform sampler2D u_frame;',
    'uniform float u_live;',
    'uniform float u_show;',
    'void main(){vec4 p=texture2D(u_frame,v_uv);',
    'gl_FragColor=vec4(p.rgb,p.a*u_live*u_show);}'
].join('\n');
module.exports=function createPanel(env) {
    const cr=new ClusterRender('m550_midnight');
    const choice=env.get('look');
    let done=false, ready=false, current=null, wantIntro=env.intro;
    let lastTick=env.now(), deadline=lastTick+11500, lastSent=-Infinity;
    let blockedAt=null, budget=2600, seq=-1, draw=null, paused=false;
    let announce=false, previewUntil=null;
    function drop(o) {
        if (!o) return;
        try { if (o.ref) cr.drop(o.ref); } catch (_) {}
        try { if (o.asset) cr.drop(o.asset); } catch (_) {}
    }
    function remove() {
        const old=current;
        current=null;draw=null;paused=false;
        drop(old);
    }
    function close() {
        if (done) return;
        done=true;
        remove();
        try { cr.close(); } catch (_) {}
    }
    function cancel(s) {
        if (done) return;
        close();
        env.end(s);
    }
    function guard(fn) {
        if (done) return;
        try {
            const m=env.mode();
            if (m==='off' || (!env.live && m!=='park')) return cancel('Stopped - check signals');
            fn(m);
        } catch (e) {
            env.warn(e);
            cancel('Display unavailable');
        }
    }
    function send(rect,b) {
        if (done || !current) return;
        const m=env.mode();
        if (m==='off' || m==='yield' || ((current.intro || !env.live) && m!=='park')) return cancel('Signal changed');
        if (!cr.pixels(current.asset,rect,b)) throw Error('Pixel upload refused');
    }
    function pulse(t) {
        const o=current;
        if (!o || t-o.beat<145 || paused) return;
        o.beat=t;
        // The final key stays at zero, even if the app stops ticking.
        o.anim=cr.animate(o.ref,{anim:o.anim,property:'uniform',name:'u_live',
            keys:'0:1 1:1 510:1 540:0',loop:false,interp:'linear'});
        if (!o.anim) throw Error('No expiry support');
    }
    function present(intro,t) {
        const prior=current;
        const o={intro:intro,ref:0,asset:0,anim:0,at:null,beat:-Infinity};
        current=o;
        paused=false;
        try {
            o.asset=cr.asset({target:'panel',format:'rgba8',w:intro?432:864,h:intro?134:268,sampling:'bilinear'});
            if (!o.asset) throw Error('Texture unavailable');
            o.ref=cr.effect({target:'panel',klass:'content',z:40,x:96,y:96,w:1728,h:536,fs:fs,
                exclusive:false,contend:false});
            if (!o.ref) throw Error('Panel unavailable');
            cr.bind(o.ref,'u_frame',o.asset);
            cr.uniform(o.ref,'u_live',[0]);
            cr.uniform(o.ref,'u_show',[1]);
            pulse(t);
            lastSent=t;
            if (intro) {
                seq=0;
                send(null,art.frame(0));
            } else {
                wantIntro=false;
                draw=art.dial();
                draw(env.data(),choice,send);
            }
        } finally { drop(prior); }
    }
    function interrupt(hide) {
        if (done) return;
        wantIntro=false;
        if (!current) return;
        if (current.intro) {
            // Immediately relinquish the animation. Wait for consistent selectors.
            remove();deadline=env.now()+4000;
        } else if (hide && !paused) {
            paused=true;
            cr.uniform(current.ref,'u_show',[0]);
        }
    }
    function onTick(mode) {
        const t=env.now();
        if (t<lastTick || t-lastTick>470) return cancel('Stopped - timing gap');
        lastTick=t;
        if (mode!=='park') interrupt(mode==='yield');
        if (mode==='yield') {
            // Hide immediately on ambiguous selectors. Release for sustained R.
            if (current && t-current.beat>=360) remove();
            deadline=t+4000;
            return;
        }
        if ((!current || current.at===null) && t>=deadline) return cancel('Panel timeout');
        if (!ready) return;
        if (cr.blocked) {
            if (blockedAt===null) blockedAt=t;
            if (t-blockedAt>300) cancel('Stopped - display link slow');
            return;
        }
        blockedAt=null;
        if (!current) return present(wantIntro && mode==='park',t);
        if (current.at===null) { pulse(t);return; }
        if (current.intro) {
            const dt=t-current.at;
            if (dt>=art.length) {
                deadline=t+3100;
                return present(false,t);
            }
            const rate=Math.max(3,Math.min(art.fps,Math.floor(.67*budget*1024/(432*134*4))));
            const i=Math.floor(dt*art.fps/1000);
            if (i>seq && t-lastSent>=1000/rate-8) { seq=i;lastSent=t;send(null,art.frame(i)); }
        } else {
            if (!env.live && previewUntil!==null && t>=previewUntil) return cancel('Preview complete');
            const ms=budget<1000 ? 100 : budget<1800 ? 75 : 50;
            if (paused || t-lastSent>=ms-2) {
                lastSent=t;
                draw(env.data(),choice,send);
                if (paused && current) {
                    paused=false;current.beat=-Infinity;
                    cr.uniform(current.ref,'u_show',[1]);
                }
            }
        }
        pulse(t);
    }
    cr.on('ready',()=>guard(m=>{
        if (ready || cr.backend!=='id7' || String(cr.targets).split(',').indexOf('panel:1920x720')<0)
            return cancel('Requires ID7 panel 1920 x 720');
        ready=true;
        if (m!=='yield') present(wantIntro && m==='park',env.now());
    }));
    cr.on('layer',(id,state,reason)=>{
        if (done || !current || (id!==current.ref && id!==current.asset)) return;
        if (state==='error' || state==='suspended' || state==='hidden' || /locked|warning|door open/i.test(reason||'')) {
            return cancel('Panel busy - returned');
        }
        if (id!==current.ref) return;
        if (state==='shown') {
            guard(m=>{
                if (current.at!==null) return;
                if (m!=='park' && current.intro) return interrupt(true);
                const t=env.now();
                if (t>=deadline) return cancel('Display timeout');
                current.at=t;
                if (!announce) { announce=true;env.presented(); }
                if (!env.live && !current.intro) previewUntil=t+15000;
                env.status(current.intro?'Midnight welcome':(env.live?'Twin dials active':'Preview - 15 s in P'));
            });
        } else if (current.at!==null || (state!=='waiting' && state!=='stalled')) cancel('Returned to cluster');
    });
    cr.on('target',(name,state,holder,reason,guideOff,disabled)=>{
        if (name!=='panel' || done) return;
        if (disabled || /locked|warning|door open/i.test(reason||'') || (current && current.at!==null && state!=='shown'))
            cancel('Panel busy - returned');
    });
    cr.on('budget',cap=>{if (Number.isFinite(cap) && cap>0) budget=cap;});
    cr.on('refused',()=>cancel('Renderer refused layer'));
    cr.on('disconnected',()=>cancel('Display disconnected'));
    cr.on('error',()=>cancel('Display unavailable'));
    return {open:()=>guard(()=>cr.connect()),close:close,tick:()=>guard(onTick),interrupt:interrupt};
};

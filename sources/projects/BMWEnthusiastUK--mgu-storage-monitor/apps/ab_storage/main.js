'use strict';
/** MGU Storage Monitor 1.4.0 — read-only, Node 8 compatible. */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const W = 1600, H = 520;
const C = { bg:'#060B10', panel:'#101C26', panel2:'#0B151D', edge:'#315063', blue:'#1D9CF2', cyan:'#71DCEB', green:'#35F269', white:'#F5F8FB', muted:'#A8BAC9', subtle:'#728A9B' };
function parseDf(output) {
    const lines = String(output).trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const fields = lines[lines.length - 1].trim().split(/\s+/);
    if (fields.length < 6) return null;
    const total = Number(fields[1]), used = Number(fields[2]), avail = Number(fields[3]);
    if (![total, used, avail].every(function(n){return isFinite(n)&&n>=0&&Math.floor(n)===n;}) || total<=0 || used>total || avail>total || used+avail>total+1024) return null;
    return {device:fields[0],totalKB:total,usedKB:used,availKB:avail,mount:fields.slice(5).join(' ')};
}
function inspect(target,runner) { try {return parseDf((runner||cp.execFileSync)('df',['-Pk','--',target],{encoding:'utf8',timeout:2500}));}catch(e){return null;} }
function readVolumes(dataDir,runner) {
    const targets=[{label:'APP DATA STORAGE',target:dataDir},{label:'VAR OPT STORAGE',target:'/var/opt'}], seen={}, result=[];
    targets.forEach(function(item){const v=inspect(item.target,runner);if(!v){result.push({label:item.label,error:'Not accessible'});return;}const k=v.device+'|'+v.mount;if(seen[k])return;seen[k]=true;v.label=item.label;result.push(v);});
    return result;
}
function readVolumesAsync(dataDir,runner) {
    const exec=runner||cp.execFile, targets=[{label:'APP DATA STORAGE',target:dataDir},{label:'VAR OPT STORAGE',target:'/var/opt'}];
    return Promise.all(targets.map(function(item){return new Promise(function(resolve){try{exec('df',['-Pk','--',item.target],{encoding:'utf8',timeout:2500},function(err,out){const v=err?null:parseDf(out);if(v)v.label=item.label;resolve(v||{label:item.label,error:'Not accessible'});});}catch(e){resolve({label:item.label,error:'Not accessible'});}});})).then(function(vs){const seen={};return vs.filter(function(v){if(v.error)return true;const k=v.device+'|'+v.mount;if(seen[k])return false;seen[k]=true;return true;});});
}
function fmt(kb){return (kb*1024/1000000000).toFixed(2);}
function txt(cv,s,x,y,size,color,font,align){cv.text(String(s),x,y,size,color||C.white,{font:font||'label',align:align||'left',literal:true});}
function storageNumber(cv,value,x,y,color){
    const digits=fmt(value);
    txt(cv,digits,x,y,44,color,'num');
    const digitWidth=cv.textWidth(digits,44,{font:'num',literal:true});
    txt(cv,'GB',x+digitWidth+12,y,27,color,'bold');
}
function panel(cv,x,y,w,h){cv.roundRect(x,y,w,h,17,C.panel2);cv.strokeRoundRect(x,y,w,h,17,2,C.edge);}
function disk(cv,x,y){
    // Simple storage-drive outline (avoids the overlapping rings of the old icon).
    cv.strokeRoundRect(x-24,y+6,48,62,9,4,C.blue);
    cv.line(x-15,y+45,x+15,y+45,2,C.blue);
    cv.circle(x+12,y+56,3,C.cyan);
}
function draw(cv,v){
    cv.clear(C.bg);
    panel(cv,96,65,1408,365);
    disk(cv,156,91);
    txt(cv,'MGU App Storage',213,101,37,C.white,'bold');
    txt(cv,'Live filesystem storage',213,147,24,C.muted);
    const cx=443,cy=288,outer=132,inner=106;
    cv.arc(cx,cy,inner,outer,0,360,'#233845');
    if(v){
        // df reports total blocks, used blocks, and blocks available to users.
        // The remainder is filesystem overhead/reserved space, not app usage.
        const total=v.totalKB, used=v.usedKB, free=v.availKB;
        const reserved=Math.max(0,total-used-free);
        const freePct=free/total, usedPct=used/total, reservedPct=reserved/total;
        const usedEnd=360*usedPct, reservedEnd=360*(usedPct+reservedPct);
        if(used>0)cv.arc(cx,cy,inner,outer,0,usedEnd,C.blue);
        if(reserved>0)cv.arc(cx,cy,inner,outer,usedEnd,reservedEnd,'#718492');
        if(free>0)cv.arc(cx,cy,inner,outer,reservedEnd,360,C.green);
        txt(cv,(free*1024/1e9).toFixed(1)+' GB',cx,250,49,C.cyan,'bold','center');
        txt(cv,'FREE',cx,310,34,C.green,'bold','center');
        txt(cv,'('+(freePct*100).toFixed(1)+'%)',cx,349,27,C.green,'bold','center');
        cv.line(748,188,748,400,2,C.edge);
        txt(cv,'TOTAL STORAGE',822,173,26,C.muted,'bold');
        storageNumber(cv,total,822,208,C.white);
        txt(cv,'USED',822,277,26,C.muted,'bold');
        storageNumber(cv,used,822,313,C.white);
        txt(cv,'FREE',1190,277,26,C.muted,'bold');
        storageNumber(cv,free,1190,313,C.green);
        txt(cv,'RESERVED / SYSTEM',822,376,21,C.muted,'bold');
        txt(cv,fmt(reserved)+' GB',1105,376,22,C.muted,'bold');
    } else {
        txt(cv,'Storage information unavailable',cx,275,27,C.muted,'bold','center');
        txt(cv,'Unable to read storage figures',822,260,30,C.muted);
    }
    txt(cv,'Read-only  •  Live storage data',104,478,22,C.muted);
    G.frame(cv,{bg:C.bg,sel:C.blue,accent:C.blue,text:C.white,dim:C.muted,tick:C.edge},['MGU Storage Monitor v1.4.0'],0);
}

mgu.run({async start(ctx){
    const ui=ctx.ui,log=ctx.log;
    let visible=false,generation=0,busy=false,timer=null;
    async function render(){
        if(!visible||busy)return;
        busy=true;const g=generation;
        try{
            const volumes=await readVolumesAsync(ctx.dataDir);
            if(!visible||g!==generation)return;
            // The app data directory and /var/opt normally share the same filesystem.
            // Prefer the explicitly established /var/opt mount when available.
            const volume=volumes.find(function(v){return !v.error&&v.mount==='/var/opt';}) ||
                volumes.find(function(v){return !v.error;});
            const cv=ctx.canvas(W,H);
            draw(cv,volume);
            await ui.image('MAIN_GFX',cv);
        }catch(e){log.warn('storage display: '+e);}
        finally{busy=false;}
    }
    ui.onVisible(function(name,on){
        if(name!=='MAIN')return;
        if(timer){clearInterval(timer);timer=null;}
        generation++;visible=!!on;
        if(on){render();timer=setInterval(render,30000);}
    });
}});
module.exports={parseDf:parseDf,inspect:inspect,readVolumes:readVolumes,readVolumesAsync:readVolumesAsync,fmt:fmt,draw:draw};

'use strict';
function state(d, limits){
 if(!d||d.lost)return 'UNKNOWN';
 if(d.fault||d.FAULT===true)return 'FAULT';
 if(d.rpm===0)return 'ENGINE_OFF';
 if(d.inhibited)return 'INHIBITED';
 for(const flag of ['ACTIVE_INTERRUPTED','ACTIVE_COMPLETED','ACTIVE_RUNNING','ACTIVE_REQUESTED','PASSIVE_REGEN_CONFIRMED','HIGH_LOAD'])if(d[flag]===true)return flag;
 if(d.heating)return 'WARM_UP';
 if(d.demo&&d.passiveConditions)return 'PASSIVE_CONDITIONS';
 if(d.rpm>0 && limits && limits.validated && d.cut && d.substrate>=limits.hot && d.lambda>=limits.lean && d.flow>0)return 'PASSIVE_CONDITIONS';
 return d.normal?'NORMAL':'UNKNOWN';
}
function tracker(){
 const log=[], stats={passive:0,hotCut:0,peak:null,trend:[],pressure:[]};
 let session,last,previous;
 function update(d,time,limits){
    const status=state(d,limits);
    const dt=last!=null&&time-last<5000?(time-last)/1000:0;
    last=time;
    if(!dt||status==='UNKNOWN'||status==='ENGINE_OFF')session=null;
    if(status==='ACTIVE_RUNNING'){
        if(!session)session={start:time,soot:d.soot,km:d.km,peak:d.substrate,dp:d.dp};
        if(Number.isFinite(d.substrate))session.peak=Math.max(session.peak||0,d.substrate);
    }else if(session){
        if(status==='ACTIVE_COMPLETED'||status==='ACTIVE_INTERRUPTED'){
            log.unshift({...session,status,finishKm:d.km,finishFuel:d.fuel,end:d.soot,seconds:(time-session.start)/1000,
              distance:Number.isFinite(d.km)&&d.km>=session.km?d.km-session.km:null,reason:d.reason});
            log.length=Math.min(30,log.length);
        }
        session=null;
    }
    if(status==='PASSIVE_CONDITIONS'&&previous===status)stats.passive+=dt;
    if((d.demo&&d.hotCut)||(limits&&limits.validated&&d.cut&&d.rpm>0&&d.substrate>=limits.hot))stats.hotCut+=dt;
    previous=status;
    if(Number.isFinite(d.substrate))stats.peak=Math.max(stats.peak||0,d.substrate);
    if(Number.isFinite(d.soot)){stats.trend.push(d.soot);if(stats.trend.length>150)stats.trend.shift();}
    if(Number.isFinite(d.back)&&d.flow>0){
        if(!stats.flow)stats.flow=d.flow;
        if(Math.abs(d.flow/stats.flow-1)<.05){stats.pressure.push(d.back);if(stats.pressure.length>150)stats.pressure.shift();}
    }
    return status;
 }
 return {update,stats,log,get status(){return previous;}};
}
module.exports={state,tracker};

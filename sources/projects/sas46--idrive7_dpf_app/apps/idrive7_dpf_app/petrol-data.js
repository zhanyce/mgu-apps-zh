'use strict';
// Standard OBD service 01. Require PID support before querying individual readings.
const fields={
 rpm:['0C',2,.25,0,'rpm'], engineLoad:['04',1,100/255,0,'%'], coolant:['05',1,1,-40,'°C'],
 timing:['0E',1,.5,-64,'°BTDC'], pressure:['0B',1,1,0,'kPa'], intake:['0F',1,1,-40,'°C'],
 air:['10',2,.01,0,'g/s'], throttle:['11',1,100/255,0,'%'],ambient:['33',1,1,0,'kPa'],
 rail:['23',2,.1,0,'bar'],lambda:['24',2,1/32768,0,'λ'], target:['44',2,1/32768,0,'λ'],
 oil:['5C',1,1,-40,'°C'],cat:['3C',2,.1,-40,'°C']
};
function create(link,now,two=()=>false) {
 const dme=require('./petrol-dids').create(link,now,two);
 const {DidReader}=require('./kit/dids');
 const allowed=new Set([0,32,64,...Object.keys(fields).map(k=>parseInt(fields[k][0],16))]);
 const reader=new DidReader({physical:(ecu,sid,data,ms,match)=>{
    if(ecu!==18||sid!==1||data.length!==1||!allowed.has(data[0])) throw Error('Unsupported request');
    return link.diag.physical(ecu,sid,data,ms,match,{maxRetries:0});
 }},{ecu:18});
 const values={},raw={},masks={},retry={};
 let cursor=0;
 async function read(key,spec){
    const [obd,bytes,factor,offset,unit]=spec;
    const c={obd,bytes,factor,offset,timeoutMs:1000};
    let v=await reader.read(c);
    const r=reader.raws[reader.key(c)];
    if(!r.bytes||r.bytes.split(' ').length!==(obd==='24'?6:bytes+2))v=null;
    raw[obd]={bytes:r.bytes||r.why,value:v,unit,key};
    return v;
 }
 async function poll(active,keys,bank){
    if(!active()||!keys.length)return;
    await dme.poll(active,keys,bank);
    if(!active()||!keys.some(k=>fields[k]))return;
    const wanted=['rpm',...keys.filter(k=>fields[k]&&k!=='rpm')];
    for(const k of ['rpm',...wanted.slice(1).map((_,i)=>wanted[1+(i+cursor)%(wanted.length-1)]).slice(0,4)]){
        const id=parseInt(fields[k][0],16),base=Math.floor((id-1)/32)*32;
        for(let b=0;b<=base;b+=32){
            if(!active()||(b&&!(masks[b-32]&1)))break;
            if(masks[b]==null){
                if(now()<retry[b])break;
                masks[b]=await read('support',[b.toString(16).padStart(2,'0'),4,1,0,'']);
                if(masks[b]==null){retry[b]=now()+30000;return;}
            }
        }
        if(!active())return;
        if(!(masks[base] & (1<<(32-id+base)))||now()<retry[k])continue;
        const value=await read(k,fields[k]);
        if(!active())return;
        values[k]={value,time:now()};
        if(k==='rpm'&&value==null){for(const key of Object.keys(values))delete values[key];}
        if(value==null){retry[k]=now()+30000;break;}
    }
    cursor+=4;
 }
 function snapshot(full=true){
    const d=dme.snapshot(full);
    if(!full)return d;
    Object.assign(d.raw,raw);
    for(const k of Object.keys(values))if(now()-values[k].time<15000)d[k]=values[k].value;
    return d;
 }
 return {poll,snapshot};
}
module.exports={fields,create};

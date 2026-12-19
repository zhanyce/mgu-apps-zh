'use strict';
// ISTA T_GRTB.ZUORDNUNGSTABELLEUDS, ADR_INDEX 12. See PETROL_DME_MAPPING.md.
const indexes={
 DME_BX8:'1D20 1D22 1D24 1D26',
 DME8FF_R:'2422 2424 2426 2427 2428 2429 242A 242C 242E 2460 25A0 25A2 26B4 26B8 26BC 26E0 26E4 26E8 2930',
 DME98_R:'2E00',DME9FF_R:'28E0',DME9X2:'3690'
};
const families=new Map();
for(const name of Object.keys(indexes))for(const id of indexes[name].split(' '))families.set(parseInt('0F'+id,16),name);
const word=(id,unit,scale=1,offset=0,signed=true,size=2)=>({id,unit,scale,offset,signed,size});
const ca=id=>word(id,'°CA',.1);
const lift=id=>word(id,'mm',.001,0,false);
const temp=id=>word(id,'°C',.1,-273.14);
const old={inActual:ca(0x452e),outActual:ca(0x452c),inTarget:ca(0x452b),outTarget:ca(0x452a),
 lift:lift(0x4602),liftTarget:lift(0x4603),dp:word(0x57cc,'mbar')};
const recent={soot:word(0xef41,'g',1/128000,0,false,4),ash:word(0xef40,'g',1/128),
 substrate:word(0xee2d,'°C',.1),dp:word(0x4d44,'mbar'),
 inActual:word(0x4f96,'°CA',.1,0,false),outActual:word(0x4f97,'°CA',.1,0,false),
 lift:lift(0xef81),regen:word(0xe854,'',1,0,false,7)};
const maps={
 DME_BX8:{...old,soot:word(0x5774,'g',.001),filterTemp:temp(0x579b)},
 DME8FF_R:{...old,soot:word(0x5444,'g',.01),ash:word(0x5446,'g',1/128),substrate:temp(0x54b6),
 inlet:temp(0x55c8),outlet:temp(0x55ce)},
 DME98_R:{...recent,inTarget:old.inTarget,outTarget:old.outTarget,lift:old.lift,liftTarget:old.liftTarget,
 inlet:temp(0x55c8),outlet:temp(0x55ce)},
 DME9FF_R:recent,DME9X2:recent
};
const second={soot:word(0x5445,'g',.01),ash:word(0x5447,'g',1/128),dp:word(0x5586,'mbar'),
 inlet:temp(0x55cb),outlet:temp(0x55d1),filterTemp:temp(0x579e)};
const idSpec=word(0xf150,'',1,0,false,3);
function decode(spec,b){
 if(!b||b.length!==3+spec.size||b[0]!==98||b[1]!==spec.id>>8||b[2]!== (spec.id&255))return null;
 const p=Buffer.from(b).slice(3);
 if(spec.id===0xe854){
    if(p[0]===255&&p[1]===255||!(p[0]&1))return null;
    if(!(p[1]&1))return 'NORMAL';
    return !(p[0]&2)?null:p[1]&2?'ACTIVE_RUNNING':'PASSIVE_REGEN_CONFIRMED';
 }
 const v=spec.signed?p.readIntBE(0,spec.size):p.readUIntBE(0,spec.size);
 if(!spec.signed&&v===2**(spec.size*8)-1)return null;
 return v*spec.scale+spec.offset;
}
function create(link,now,two){
 let family,expires=0,cursor=0,variant,dual=false;
 const cache=new Map(),raw={};
 function clear(){cache.clear();for(const id of Object.keys(raw))delete raw[id];}
 async function read(key,spec,active,bank){
    const id=spec.id,hi=id>>8,lo=id&255;
    let b;
    try{
        b=await link.diag.physical(18,34,[hi,lo],1000,
         u=>u[0]===98&&u[1]===hi&&u[2]===lo||u[0]===127&&u[1]===34,{maxRetries:0});
    }catch(_){b=null;}
    if(!active())return null;
    const value=decode(spec,b);
    raw[id.toString(16).toUpperCase()]={key,bank,value,unit:spec.unit,bytes:b?(Buffer.from(b).toString('hex').toUpperCase().match(/../g)||[]).join(' ')||'--':'--'};
    if(spec!==idSpec)cache.set(id,{key,value,bank,t:now(),retry:value==null?now()+30000:0});
    return value;
 }
 async function poll(active,keys,widgetBank){
    if(!active()||!keys.length)return;
    if(now()>=expires){
        const id=await read('variant',idSpec,active);
        if(!active())return;
        if(variant!==id){clear();cursor=0;}
        variant=id;family=families.get(id);expires=now()+(id==null?10000:60000);
        raw.F150={key:'variant',bytes:id==null?'--':'62 F1 50 '+id.toString(16).padStart(6,'0').toUpperCase().match(/../g).join(' '),value:family||'--',unit:''};
    }
    const map=maps[family];
    if(!map)return;
    dual=family==='DME8FF_R'&&two();
    const selected=widgetBank==null?null:dual?widgetBank:0;
    const list=[];
    for(const k of new Set(keys)){
        if(selected!==null){
            const perBank=second[k]||k==='substrate';
            const spec=selected && perBank?second[k]:map[k];
            if(!spec)continue;
            // Request only the displayed temperature, falling back after a failed read.
            if(k==='inlet' && list.some(([,s])=>s===map.substrate||s===map.filterTemp||s===second.filterTemp))continue;
            if((k==='substrate'||k==='filterTemp') && cache.has(spec.id) && cache.get(spec.id).retry>now())continue;
            list.push([k,spec,perBank?selected:0]);
            continue;
        }
        if(map[k])list.push([k,map[k],0]);
        if(dual&&second[k])list.push([k,second[k],1]);
    }
    for(let i=0,n=0;i<list.length&&n<4&&active();i++){
        const [key,spec,bank]=list[cursor++%list.length],prev=cache.get(spec.id);
        if(prev&&prev.retry>now())continue;
        n++;
        await read(key,spec,active,bank);
    }
 }
 function snapshot(full=true){
    const d=full?{raw:{...raw}}:{},banks=[{},{}];
    if(now()>=expires||!family)return d;
    for(const r of cache.values()){
        if(r.value==null||now()-r.t>=15000)continue;
        if(r.key==='regen'){
            if(r.value==='NORMAL')d.normal=true;else d[r.value]=true;
            d.opfTimestamp=r.t;
        }else if(second[r.key]||r.key==='substrate')banks[r.bank][r.key]=r.value;
        else d[r.key]=r.value;
    }
    if(dual&&two())d.banks=banks;else Object.assign(d,banks[0]);
    return d;
 }
 return {poll,snapshot};
}
module.exports={create,decode,maps,second,families};

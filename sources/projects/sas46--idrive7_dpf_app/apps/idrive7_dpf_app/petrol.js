'use strict';
const {t:translate}=require('./kit/i18n');
const ID7=require('./id7'),{tracker,state}=require('./opf-status'),ign=require('./ignition');
const groups={
 OPF:'soot calc measured load ash dp back inlet outlet substrate filterTemp flow status inhibited',
 Combustion:'rpm engineLoad coolant oil lambda target timing rail cut heating cat',
 VANOS:'inTarget inActual outTarget outActual inDev outDev lift liftTarget overlap internal residual pressure exhaust',
 'Air / Turbo':'air intake ambient boost boostTarget throttle wastegate flow',
 Ignition:'timing dwell injection rail railTarget target lambda knock misfire rough'
};
const names={regen:'OPF regeneration status',variant:'DME',filterTemp:'OPF temperature',soot:'OPF soot mass',calc:'Calculated soot mass',measured:'Measured soot mass',load:'OPF load',ash:'OPF ash mass',dp:'OPF differential pressure',back:'Exhaust backpressure',inlet:'Before OPF',outlet:'After OPF',substrate:'Modeled OPF temperature',flow:'Exhaust mass flow',inhibited:'Regeneration inhibited',rpm:'Engine speed',engineLoad:'Engine load',coolant:'Engine coolant',oil:'Oil temperature',lambda:'Lambda actual',target:'Lambda target',timing:'Ignition timing',rail:'Rail pressure (gauge)',cut:'Fuel cut-off',heating:'Catalyst heating',cat:'Catalyst temperature',inTarget:'Intake VANOS target',inActual:'Intake VANOS actual',outTarget:'Exhaust VANOS target',outActual:'Exhaust VANOS actual',inDev:'Intake deviation',outDev:'Exhaust deviation',lift:'Valvetronic lift',liftTarget:'Target lift',overlap:'Valve overlap',internal:'Internal EGR',residual:'Residual gas fraction',pressure:'Intake pressure (abs)',exhaust:'Exhaust manifold (abs)',air:'Air mass',intake:'Intake temperature',ambient:'Ambient pressure (abs)',boost:'Boost (relative)',boostTarget:'Target boost (relative)',throttle:'Throttle position',wastegate:'Wastegate position',dwell:'Coil dwell',injection:'Injection duration',railTarget:'Rail pressure target',knock:'Knock correction',misfire:'Misfire counter',rough:'Rough running',distance:'Since active regeneration',status:'OPF regeneration status'};
const units={filterTemp:'C',soot:'g',calc:'g',measured:'g',load:'%',ash:'g',dp:'mbar',back:'mbar',inlet:'C',outlet:'C',substrate:'C',flow:'kg/h',rpm:'rpm',engineLoad:'%',coolant:'C',oil:'C',timing:'°BTDC',rail:'bar',cat:'C',pressure:'kPa',exhaust:'kPa',air:'g/s',intake:'C',ambient:'kPa',boost:'kPa',boostTarget:'kPa',throttle:'%',wastegate:'%',dwell:'ms',injection:'ms',railTarget:'bar',knock:'°',inActual:'°CA',outActual:'°CA',inDev:'°',outDev:'°',inTarget:'°CA',outTarget:'°CA',lift:'mm',liftTarget:'mm',overlap:'°CA',internal:'%',residual:'%'};
function create(settings,now){
 let latest={},vanos,sim=require('./opf-flow').simulation(),thermal={},lastBank,lastGroup;
 const slow=()=>settings.get('animationSpeed')==='slow';
 const modeled=()=>settings.get('showModel')!==false;
 const pressure=()=>require('./vanos-kinematics').calibration(opts.scenario||'return',opts);

 let histories=[tracker(),tracker()];
 let page='Overview',view='OPF',bank=0,group=0,opts={},data={},history=histories[0],trace=[],last=-Infinity,angle=0,prev=0;
 const demo=()=>settings.get('demo')==='on';
 let activeModel=null;
 function suspend(){
    if(activeModel==='Ignition')ign.release();
    if(activeModel==='VANOS')require('./vanos').release();
    activeModel=null;
 }
 function reset(){suspend();vanos=null;sim=require("./opf-flow").simulation();lastBank=lastGroup=null;bank=group=0;trace=[];last=-Infinity;histories=[tracker(),tracker()];history=histories[0];data={};view='OPF';page='Overview';angle=prev=0;}
 function dual(live){
    return demo()?!!opts.dual:Array.isArray(live.banks)&&live.banks.length===2;
 }
 function sample(live,index=bank){
    const t=now()/1000;
    if(!demo()){const b=live.banks&&live.banks[index]||{};const merged=Object.assign({},live,b);const status=state(merged);if(!modeled())merged.substrate=null;return Object.assign(merged,{status});}
    const mode=opts.mode||'NORMAL',stop=mode==='ENGINE_OFF',cut=mode==='PASSIVE_CONDITIONS';
    if(mode==='UNKNOWN')return {status:mode,lost:true};
    const h=thermal.substrate, factor=thermal.remaining,cal=pressure();
    const d={demo:true,rpm:stop?0:opts.rpm||1800,km:thermal.km,fuel:thermal.fuel,soot:((opts.mass==null?3:opts.mass)+index*.3)*factor,load:(opts.load==null?42:opts.load)*factor,
      dp:stop?0:14+index*3,back:22,substrate:h,inlet:thermal.inlet,outlet:h-30,ash:5,flow:stop?0:68,lambda:cut?1.4:1+.018*Math.sin(t),
      target:1,timing:12,cut,heating:mode==='WARM_UP',inhibited:mode==='INHIBITED',normal:true,engineLoad:32,oil:93,coolant:88,rail:186,
      intake:32,air:21,pressure:cal.pi,exhaust:cal.pe,ambient:101,throttle:23,injection:2.1,dwell:2.8,cat:502,inTarget:cal.open,outTarget:cal.close,liftTarget:cal.lift};
    d.inActual=d.inTarget;d.outActual=d.outTarget;d.lift=d.liftTarget;
    d.overlap=require('./vanos-kinematics').cycle(0,cal).overlap;
    if(cut)d.injection=0;
    if(stop)d.engineLoad=0;
    d.calc=d.soot;d[mode]=true;d.status=mode;
    d.passiveConditions=cut;d.hotCut=cut;
    if(mode==='ACTIVE_INTERRUPTED')d.reason='Demo';
    if(stop){d.timing=d.dwell=d.injection=d.lambda=d.target=null;}
    const order=require('./engine-profile').orders[settings.get('sparkLayout')]||[1,3,4,2];
    if(!stop)d.cylinders=order.map((_,i)=>({timing:12+Math.sin(t+i),knock:0,misfire:0,rough:null}));
    if(!modeled())d.substrate=null;
    return d;
 }
 function tick(live,record=true){
    if(demo())thermal=sim(opts,now());
    const pref=dual(live)?Number(settings.get('opfBank'))||1:0;
    if(pref!==lastBank){bank=pref===2?1:0;lastBank=pref;trace=[];last=-Infinity;}
    const g=settings.get('petrolGroup');
    if(g!==lastGroup){lastGroup=g;group=Math.max(0,Object.keys(groups).indexOf(g)+1);}
    if(bank&&!dual(live)){bank=0;trace=[];last=-Infinity;}
    latest=live;data=sample(live);
    const due=now()-last>=1000;
    if(demo()){
        history=histories[bank];
        if(due||history.status!==data.status){
            history.update({...data,substrate:thermal.substrate},now(),null);
            if(dual(live))histories[1-bank].update({...sample(live,1-bank),substrate:thermal.substrate},now(),null);
        }
        if(Number.isFinite(data.km)){
            // Simulated prior trips keep the demo populated before the first full cycle.
            const completed=history.log.filter(r=>r.status==='ACTIVE_COMPLETED');
            const lastEvent=completed[0] || {finishKm:-118,finishFuel:-8.85};
            data.distance=Math.max(0,data.km-lastEvent.finishKm);
            data.fuelSince=Math.max(0,data.fuel-lastEvent.finishFuel);
            const intervals=completed.slice(0,5).map((r,i)=>r.finishKm-
                (completed[i+1]?completed[i+1].finishKm:-118));
            data.avgInterval=intervals.length?intervals.reduce((a,b)=>a+b,0)/intervals.length:384;
        }
    }
    if(!due)return;
    last=now();
    if(!record)return;
    trace.push({time:last,d:data});while(trace.length&&last-trace[0].time>300000)trace.shift();
 }
 function rawGroup(){
    const titles=Object.keys(groups);
    return titles[group-1]||titles[0];
 }
 function rawKeys(){
    return groups[rawGroup()].split(' ').map(k=>k==='status'?'regen':k);
 }
 function draw(cv,P,tab,refresh,T,tU,dist,du){
    const next=tab==='3D VIEW'?view:null;
    if(next!==activeModel){suspend();activeModel=next;}
    page=tab;const d=data,W=cv.w,extra=W-1600;
    const txt=(s,x,y,size=23,c=P.text,style)=>cv.text(String(s),x,y,size,c,style);
    const button=(label,x,y,w,fn,on)=>{
        cv.roundRect(x,y,w,52,5,on?P.deep:'#1b222a');
        txt(label,x+w/2,y+34,22,P.text,{align:'center'});
        if(cv.own)cv.target(x,y,w,52,()=>{fn();return refresh();},label);
    };
    const convert=(k,v)=>!Number.isFinite(v)?null:units[k]==='C'?T(v):k==='distance'?dist(v):v;
    const unit=k=>units[k]==='C'?tU():k==='distance'?du():units[k]||'';
    const value=k=>k==='substrate'&&!modeled()?'--':k==='status'&&d.status==='PASSIVE_CONDITIONS'&&!settings.get('passiveIndicator')?'--':typeof d[k]==='boolean'?(d[k]?'Yes':'No'):typeof d[k]==='string'?d[k].replace(/_/g,' '):convert(k,d[k])==null?'--':Number(convert(k,d[k]).toFixed(k==='lambda'?3:2))+' '+unit(k);
    const paired=dual(latest);
    function art(x,y,b=d,zoom=1){
        require('./opf-art').drawDpf(cv,P,x,y,{...b,tDpf:b.inlet,T,tUnit:tU()},zoom);
    }
    if(tab==='Overview'){
        const w=750+extra*.64;
        ID7.card(cv,P,40,46,w,196);
        txt(names.soot,64,88);txt(value('soot'),64,143,44);
        txt(names.load,40+w-210,88);txt(value('load'),40+w-210,143,38);
        if(Number.isFinite(d.load))ID7.slantBar(cv,P,64,166,w-46,23,{value:d.load,min:0,max:100,ticks:4});
        const heatKey=Number.isFinite(d.substrate)?'substrate':Number.isFinite(d.filterTemp)?'filterTemp':'inlet';
        const temp=convert(heatKey,d[heatKey]);
        txt(names[heatKey],64,290,24,P.text2);
        ID7.value(cv,P,64,342,temp,tU(),46);
        txt(names.dp,40+w-24,290,22,P.text2,{align:'right'});
        txt(value('dp'),40+w-24,342,36,P.text,{align:'right'});
        // Display range only. OPF state is determined independently in opf-status.
        ID7.slantBar(cv,P,64,360,w-48,26,{value:temp,min:T(0),max:T(1000),zoneFrom:T(750),
            zoneColor:'#e8291c',ticks:4,key:'opf-temp-'+bank+'-'+heatKey+'-'+tU()});
        const footer=[
            [names.distance,Number.isFinite(d.distance)?Math.round(dist(d.distance))+' '+du():'--'],
            ['Fuel',Number.isFinite(d.fuelSince)?d.fuelSince.toFixed(1)+' l':'--'],
            ['Average',Number.isFinite(d.avgInterval)?Math.round(dist(d.avgInterval))+' '+du():'--']
        ];
        footer.forEach(([label,v],i)=>{
            const pos=64+(w-48)*[0,.45,.75][i];
            txt(label,pos,461,20,P.dim);
            txt(v,pos,497,27,P.text2);
        });
        const x=W-770-extra*.18;
        art(x,48);
        if(paired)button('OPF 1-2',x+12,380,142,()=>{bank=1-bank;trace=[];last=-Infinity;tick(latest);},true);
        txt(paired?'OPF Bank '+(bank+1):'OPF',x+728,412,24,P.text,{font:'bold',align:'right'});
        txt(value('status'),W-720-extra*.18,478,30,P.warn);
    }else if(tab==='3D VIEW'){
        ['OPF','Ignition','VANOS'].forEach((s,i)=>button(s,32,55+i*67,210,()=>view=s,view===s));
        if(view==='VANOS'){
            if(!vanos)vanos=require('./vanos').create();
            return vanos(cv,P,d,settings,opts,now(),demo());
        }
        if(view==='OPF'){
            const n=paired?2:1,slot=(W-268)/n;
            const layout=demo()?opts.layoutP||'floor':null;
            for(let i=0;i<n;i++){
                const cx=252+slot*(i+.5),b=paired?sample(latest,i):d;
                const z=Math.min(slot/710,layout ? .93:1.10);
                txt(paired?'OPF Bank '+(i+1):'OPF',cx,layout?43:53,23,P.text,{font:'bold',align:'center'});
                art(cx-370*z,layout?168:90,b,z);
                require('./opf-flow').flow(cv,P,cx,slot,b,now()/(slow()?3500:1000),layout,settings.get('showGas')!==false);
            }
            return settings.get('showGas')!==false&&d.flow>0&&d.rpm>0;
        }
        else{
            let engine=settings.get('sparkLayout');
            if(engine==='Auto')engine=demo()?'B48':null;
            const fire=d.rpm>0&&!d.cut;
            const time=now();if(d.rpm>0)angle=(angle+Math.min(100,time-prev)*.006*d.rpm/(slow()?110:32))%720;prev=time;
            if(engine)ign.draw(cv,P,270,W-300,engine,angle,fire&&demo(),demo()&&d.rpm>0&&settings.get("showGas")!==false);
            if(engine==='N63'||engine==='S63'){txt('Bank 1',255,97,17);txt('Bank 2',255,315,17);}
            txt(engine||'--',40,274,26);txt(value('rpm'),40,307);
            txt(names.timing,40,346,20,P.dim);txt(value('timing'),40,384);
            txt('Lambda actual',40,428,20,P.dim);txt(value('lambda'),40,463);
            txt('Coil dwell',W/2-210,489);txt(value('dwell'),W/2-60,489);
            txt('Injection duration',W/2+90,489);txt(value('injection'),W/2+345,489);
            return d.rpm>0&&!!engine;
        }
    }else if(tab==='Live data'){
        if(settings.get('raw')){
            const title=rawGroup(),titles=Object.keys(groups);
            button(translate(title)+'  >',40,8,310,()=>group=(titles.indexOf(title)+1)%titles.length+1,true);
            txt('UDS 22 / OBD 01',380,43,21,P.dim);
            const raw=d.raw||{},rows=[];
            for(const k of ['variant',...rawKeys()]){
                const ids=Object.keys(raw).filter(id=>raw[id].key===k && (!raw[id].bank||paired));
                if(ids.length){
                    for(const id of ids){
                        const a=raw[id];
                        const valid=k==='variant'||(k==='regen'&&latest.opfTimestamp!=null)||Number.isFinite((latest.banks&&latest.banks[a.bank]||{})[k])||Number.isFinite(latest[k]);
                        const decoded=!valid||a.value==null?'--':typeof a.value==='string'?a.value:Number(a.value.toFixed(4))+' '+a.unit;
                        const bankTag=paired&&['soot','ash','dp','inlet','outlet','filterTemp','substrate'].includes(k)?' B'+(a.bank+1):'';
                        rows.push([id+bankTag,a.bytes,names[k]||k,decoded]);
                    }
                }else if(d.demo && k!=='variant')rows.push(['--','DEMO',names[k]||k,value(k==='regen'?'status':k)]);
            }
            if(!rows.length)txt('--',45,126);
            rows.forEach(([id,bytes,label,val],i)=>{
                const x=40+Math.floor(i/10)*W/2,y=100+i%10*41;
                txt(id+'  '+bytes,x,y,15,P.dim);
                txt(label,x+308,y,16);
                txt(val,x+W/2-68,y,16,P.text2,{align:'right'});
                cv.fillRect(x,y+9,W/2-74,1,P.line);
            });
            return false;
        }
        const pad=extra*.62;
        const choose=(a,b)=>Number.isFinite(d[a])||!Number.isFinite(d[b])?a:b;
        [choose('soot','load'),'dp',choose('substrate','inlet'),choose('lambda','outlet')].forEach((k,i)=>{
            ID7.stat(cv,P,40+i%2*(480+pad/2),52+Math.floor(i/2)*230,420+pad/2,{label:names[k],value:convert(k,d[k]),unit:unit(k),decimals:k==='lambda'?3:1,caption:'History  -  last 5 min',history:trace.filter((_,j)=>j%2===0).map(p=>convert(k,p.d[k]))});
        });
        const titles=['Overview',...Object.keys(groups)];if(d.cylinders&&d.cylinders.length)titles.push('Cylinders');if(group>=titles.length)group=0;const title=titles[group],x=1010+pad;
        button(translate(title)+'  >',x,43,W-x-32,()=>group=(group+1)%titles.length,true);
        if(title==='Cylinders'){
            txt('°BTDC     Knock °      Misfire      Rough',x+47,128,19,P.dim);
            d.cylinders.slice(0,8).forEach((c,i)=>{
                txt(i+1,x,168+i*40,20,P.dim);
                ['timing','knock','misfire','rough'].forEach((k,j)=>txt(Number.isFinite(c[k])?Number(c[k].toFixed(1)):'--',x+55+j*112,168+i*40,21));
            });
            return false;
        }
        const keys=(groups[title]||'ash calc distance target timing cut flow status heating inhibited').split(' ');
        keys.forEach((k,i)=>ID7.row(cv,P,x,102+i*30,W-x-32,30,names[k],value(k),{size:18,valueSize:18}));
    }else{
        txt('Active regeneration',44,79,30);
        const stats=history.stats;
        ['Passive conditions','Hot fuel cut-off','Peak OPF temperature','Soot trend','Backpressure trend'].forEach((s,i)=>{
            const trend=a=>a.length>1?Number((a[a.length-1]-a[0]).toFixed(2)):'--';
            ID7.row(cv,P,W-615,90+i*62,575,60,s,[settings.get('passiveIndicator')&&stats.passive?stats.passive+' s':'--',stats.hotCut?stats.hotCut+' s':'--',!modeled()||stats.peak==null?'--':T(stats.peak)+' '+tU(),trend(stats.trend)+' g',trend(stats.pressure)+' mbar'][i],{size:21});
        });
        if(!history.log.length)txt('No regeneration recorded yet',44,150,26,P.dim);
        history.log.slice(0,5).forEach((r,i)=>{
            txt(new Date(Date.now()-now()+r.start).toISOString().slice(0,19)+'  '+translate(r.status.replace(/_/g,' ')),44,134+i*74);
            txt(r.seconds.toFixed(0)+' s   '+dist(r.distance).toFixed(2)+' '+du()+'   '+r.soot.toFixed(1)+' > '+r.end.toFixed(1)+' g   '+(Number.isFinite(r.peak)&&modeled()?T(r.peak)+' '+tU():'--')+'   '+r.dp+' mbar '+(r.reason||''),44,163+i*74,20,P.dim);
        });
    }
    return false;
 }
 return {draw,suspend,reset,tick,widgetBank(){
    return lastBank && lastBank===Number(settings.get('opfBank')) ? bank : settings.get('opfBank')===2?1:0;
 },widgetData(){return {data,bank:dual(latest||{})?bank+1:0};},controls(o){opts=o;if(demo()&&!o.dual&&bank){bank=0;last=-Infinity;trace=[];}},keys(){
    const opf=['soot','dp','inlet','ash','substrate','filterTemp','regen'];
    if(page==='Live data'){
        if(settings.get('raw'))return rawKeys();
        const title=Object.keys(groups)[group-1];
        return [...opf,...(groups[title]||'timing target lambda').split(' '),'lambda','outlet'];
    }
    if(page==='3D VIEW'&&view==='VANOS')return ['rpm','engineLoad','pressure','inActual','outActual','inTarget','outTarget','lift'];
    if(page==='3D VIEW'&&view==='Ignition')return ['rpm','lambda','timing'];
    return page==='History'?['regen']:opf;
 }};
}
module.exports={create,names,groups,units};

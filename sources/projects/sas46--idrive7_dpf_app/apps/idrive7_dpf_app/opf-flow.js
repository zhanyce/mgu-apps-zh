'use strict';
// Demonstration only. Temperature lag and oxidation rate are illustrative.
function simulation(){
 let time=null,heat=485,removed=0,km=0,fuel=0;
 return function advance(s,now){
    const pace=s.directPetrol&&[0,1,2,4,8,16].includes(s.pace)?s.pace:1;
    const dt=time===null?0:Math.min(1,Math.max(0,now-time)/1000)*pace;
    time=now;
    const mode=s.mode||'NORMAL',stop=mode==='ENGINE_OFF'||mode==='UNKNOWN';
    const inlet=Number.isFinite(s.temp)?s.temp:507;
    if(!stop){
        km+=dt*.02;
        // Demo only. No injected fuel during simulated overrun.
        if(mode!=='PASSIVE_CONDITIONS')fuel+=dt*.02*.075;
        heat+=(inlet-22-heat)*(1-Math.exp(-dt/6));
        if(s.directPetrol)removed=0;
        else if(mode==='ACTIVE_RUNNING'||mode==='PASSIVE_REGEN_CONFIRMED')
            removed=Math.min(1,removed+dt/(mode==='ACTIVE_RUNNING'?30:95));
        else if(mode==='NORMAL')removed=Math.max(0,removed-dt/120);
    }
    return {km,fuel,inlet,substrate:Math.round(heat),remaining:1-removed};
 };
}
function turbo(cv,x,k){
 const w=Math.round(58*k),h=66;
 const L=require('./kit/gauges').layer('opf-turbo-'+w,w,h,r=>{
    const pix=require('zlib').inflateSync(Buffer.from(require('./kit/dpf-art')[710],'base64'));
    for(let i=0;i<h;i++)for(let j=0;j<w;j++){
        const p=4*(Math.floor(i*236/h)*710+Math.floor(j*182/w));
        if(pix[p+3]>16)r.fillRect(j,i,1.05,1.05,Array.from(pix.slice(p,p+4)));
    }
 },cv.textScale||1);
 cv.blit(L,x,78);
}
function flow(cv,P,cx,w,d,time,layout,enabled){
 const k=Math.min(1,w/670),x=cx-298*k;
 const rect=(a,y,b,h,c)=>cv.fillRect(x+a*k,y+47,b*k,h,c);
 const text=(s,a,y,c=P.dim)=>cv.text(s,x+a*k,y+47,17,c,{align:'center'});
 const gas=enabled&&d.flow>0&&d.rpm>0;
 const air=d.cut===true&&d.lambda>1&&gas;
 const clr=!gas?P.dim:air?'#74dfff':'#ffb156';
 const metal=(a,y,b,h)=>{
    const stops=['#222831','#8994a2','#eef2f8','#808991','#40464d','#191e26','#555f66'];
    for(let i=0;i<7;i++)rect(a,y+i*h/7,b,h/7+.5,stops[i]);
 };
 if(layout){
    const end=layout==='floor'?489:363;
    metal(42,59,536,13);
    turbo(cv,x+19*k,k);
    metal(145,50,106,29);metal(end,50,74,29);
    for(let i=0;i<12;i++)rect(153+i*8,54,4,22,'#745a41');
    for(let i of [116,276]){metal(i,43,9,17);text('Lambda',i+6,36);}
    text('TWC',197,99);text('OPF',end+37,99);
    if(gas)for(let i=0;i<9;i++)cv.circle(x+(70+(i*56+time*76)%506)*k,112,2.1,clr);
 }
}
module.exports={simulation,flow};

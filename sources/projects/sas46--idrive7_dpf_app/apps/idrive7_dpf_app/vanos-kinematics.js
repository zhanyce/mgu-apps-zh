'use strict';
// Educational crank angles only. Zero is gas exchange TDC. No DME conversion here.
const presets={
 minimum:[0,0,85,80,100], return:[-10,30,96,82,118],
 retain:[0,-30,95,82,100], purge:[-10,30,130,110,101],
 balanced:[-10,30,100,100,100]
};
const wrap=a=>(a%720+720)%720, rad=Math.PI/180;
function calibration(mode,opts={}){
 const [open,close,pi,pc,pe]=presets[mode]||presets.minimum;
 return {open,close,pi,pc,pe,lift:Math.max(1,Math.min(10,Number(opts.liftP)||8))};
}
function profile(angle,start){
 const travel=wrap(angle-start);
 return travel>=200?0:Math.sin(Math.PI*travel/200)**2;
}
function cycle(angle,c,running=true){
 const a=wrap(angle), r=45,rod=154,x=r*Math.sin(a*rad);
 const drop=r*(1-Math.cos(a*rad))+rod-Math.sqrt(rod*rod-x*x);
 const intake=profile(a,c.open)*c.lift, exhaust=profile(a,c.close-200)*9;
 // Intersection of the two 200 degree events across the 720/0 boundary.
 const overlap=Math.max(0,Math.min(c.open+200,c.close)-Math.max(c.open,c.close-200));
 const cross=intake>0&&exhaust>0;
 const down=a<180;
 const back=running&&down&&exhaust>0&&c.pe>c.pc;
 const fresh=running&&down&&intake>0&&c.pi>c.pc;
 const purge=fresh&&cross&&c.pc>c.pe;
 const out=running&&exhaust>0&&(a>=540||purge);
 const retained=c.close<0, returned=c.close>0&&c.pe>c.pc;
 const status=!running?'Engine stopped':retained?'Residual gas retention':
    !overlap?'Minimum overlap':returned?'Internal EGR':
    c.pi>c.pc&&c.pc>c.pe?'Scavenging':cross?'Valve overlap':'Flow direction unknown';
 return {a,drop,x,cam:a/2,inCam:(a-c.open)/2,outCam:(a-c.close)/2,
    intake,exhaust,overlap,back,fresh,purge,out,status,
    residual:running&&a<360&&(retained||returned&&a>0),spark:running&&a>=346&&a<363,
    inject:running&&a>65&&a<145,burn:running&&a>=356&&a<508};
}
module.exports={cycle,calibration,presets};

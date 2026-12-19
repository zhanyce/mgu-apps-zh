'use strict';
const {cycle,calibration}=require('./vanos-kinematics');
const blue='#49d9ff',orange='#ff8835',rad=Math.PI/180;
const {withAlpha}=require('./kit/canvas');
const G=require('./kit/gauges');
// Cache the cutaway, valve heads and piston separately, with transparent edges.
function sprite(cv,name,w,h,get){
 const k=cv.textScale||1,s=n=>Math.round(n*k)/k;
 return G.layer('vanos-'+name,w,h,r=>{
    const pix=get(),step=name==='block'?2:1;
    for(let y=0;y<h;y+=step){
        let last=-1,start=0;
        for(let x=0;x<=w;x+=step){
            const i=4*(w*y+x),p=x===w||pix[i+3]<32?-1:
                ((pix[i]&248)<<16)|((pix[i+1]&248)<<8)|(pix[i+2]&248);
            if(last!==p){
                if(last>=0)r.fillRect(s(start),s(y),s(x)-s(start),s(y+step)-s(y),[last>>16,last>>8&255,last&255,255]);
                start=x;last=p;
            }
        }
    }
 },k);
}
let head;
function metal(cv,X,Y,m,demo){
 if(!head)head=require('zlib').inflateSync(Buffer.from(require('./vanos-art'),'base64'));
 cv.blit(sprite(cv,'block',768,512,()=>head),X,Y);
 const top=300+m.drop;
 const line=(x,y,u,v,t,c)=>cv.line(X+x,Y+y,X+u,Y+v,t,c);
 for(const [w,c] of [[37,'#454749'],[30,'#b3b3b3'],[21,'#747679'],[12,'#454545']])
    line(384,top+96,384+m.x,top+96+Math.sqrt(154**2-m.x**2),w,c);
 cv.blit(sprite(cv,'piston',180,134,()=>{
    const src=require('zlib').inflateSync(Buffer.from(require('./ignition-art')[0],'base64'));
    const buf=Buffer.alloc(180*134*4);
    for(let y=0;y<134;y++){
        const i=((235+y)*400+110)*4;
        src.copy(buf,y*720,i,i+720);
        for(let x=0;x<180;x++)if(y<10*((x-90)/90)**2||y>128&&Math.abs(x-90)>26)buf[(y*180+x)*4+3]=0;
    }
    return buf;
 }),X+294,Y+top);
 // Four inclined poppets. Open up the port behind each lifted head.
 for(const [x,y,side] of [[285,258,1],[340,251,1],[450,251,-1],[498,258,-1]]){
    const lift=(side===1?m.intake:m.exhaust)*2.25;
    if(lift<.4)continue;
    const dx=lift*side*.26;
    line(x-21,y+side*5,x+21,y-side*5,12,'#101218');
    line(x-13*side,y-48,x+dx,y+lift,10,'#44444a');
    line(x-12*side,y-48,x+dx+1,y+lift,3,'#e1e1e1');
    cv.blit(sprite(cv,'valve'+x,56,28,()=>{
        const b=Buffer.alloc(56*28*4);
        for(let j=0;j<28;j++)for(let i=0;i<56;i++){
            const u=i-28,v=j-14+side*u*.22;
            if((u/28)**2+(v/8)**2<1){
                const p=((y+j-14)*768+x+i-28)*4;
                head.copy(b,4*(j*56+i),p,p+4);
            }
        }
        return b;
    }),X+x-28+dx,Y+y-14+lift);
 }
 if(!demo)return;
 for(const side of [1,-1]){
    const x=side===1?185:590,y=90,cam=side===1?m.inCam:m.outCam,color=side===1?blue:orange;
    function pt(a,r){return [x+r*Math.sin(a*rad),y-r*Math.cos(a*rad)];}
    for(let j=0;j<24;j++)line(...pt(m.cam+j*15,56),...pt(m.cam+j*15,61),4,'#adb1b5');
    line(...pt(m.cam,46),...pt(m.cam,61),5,'#ffffff');
    line(...pt(cam,19),...pt(cam,44),5,color);
    const lobe=cam+(side===1?130:230);
    cv.circle(X+x,Y+y,23,'#373d47');
    line(x,y,...pt(lobe,26),23,'#848b95');
    line(x,y,...pt(lobe,26),11,'#c8d1da');
    cv.circle(X+x,Y+y,10,'#151921');
    cv.circle(X+x,Y+y,5,'#989fa6');
 }
}
function gases(cv,X,Y,m,cut,clock,flow){
 const dot=(x,y,r,c)=>{
    cv.circle(X+x,Y+y,r*1.65,withAlpha(c,.13));
    cv.circle(X+x,Y+y,r,withAlpha(c,.78));
 };
 const gap=300+m.drop-279;
 // Streamlines follow the port centre and bend through the exposed seat.
 function stream(left,reverse,color,lift){
    const pts=left?[[36,215],[140,208],[223,223],[266,244],[287,258],[320,278],[357,282]]:
       [[724,239],[633,220],[555,226],[518,244],[498,258],[457,278],[419,282]];
    const speed=left?m.a/150:reverse?Math.pow(m.a/30,1.5):m.purge?m.a/30:1-Math.pow((720-m.a)/180,2);
    for(let j=0;j<20;j++){
        let u=(j/20+speed+2)%1;
        if(!left&&!reverse)u=1-u;
        const t=Math.min(5.999,u*6),q=Math.floor(t),f=t-q;
        const [x,y]=pts[q], [xx,yy]=pts[q+1];
        const radius=q===3||q===4?Math.min(3,lift*.76):Math.min(4,8*lift);
        if(radius<.15)continue;
        dot(x+(xx-x)*f,y+(yy-y)*f+Math.sin(j*7.9)*Math.max(0,12-4*q)+
            (q>=3&&q<5?lift*.55:0),radius,color);
    }
 }
 if(flow&&m.fresh)stream(true,false,blue,m.intake);
 if(flow&&(m.back||m.out))stream(false,m.back,m.purge||cut?blue:orange,m.exhaust);
 if(flow&&(m.back||m.purge)){
    const sign=m.back?-1:1,clr=m.back?orange:blue;
    for(let i=0;i<3;i++){
        const x=X+580+i*49,y=Y+223+i*3;
        cv.polyline([[x-8*sign,y-6],[x+5*sign,y],[x-8*sign,y+6]],3,clr);
    }
 }
 for(let j=0;flow&&j<34;j++){
    const u=j*2.4+clock*2;
    const burnt=!cut&&(m.a>=360||m.residual&&j%3===0||m.a<100&&j>m.a*.34);
    dot(384+Math.sin(u)*(48+j%7*4),278+gap*(.49+.32*Math.cos(u*1.4)),2+j%3,burnt?(m.a>360&&m.a<540?'#ff4811':orange):blue);
 }
 if(!cut&&m.inject)for(let j=0;j<18;j++){
    const p=(j/18+clock*4)%1;
    dot(406-p*(24+28*Math.sin(j)),257+p*gap*.86+13*p,1.8,'#ffffff');
 }
 if(!cut&&m.spark)cv.polyline([[X+385,Y+249],[X+381,Y+259],[X+389,Y+261],[X+384,Y+274]],3,'#b9efff');
 if(!cut&&m.burn){
    const r=Math.min(74,5+(m.a-356)*1.25,gap*.46);
    for(let j=10;j;j--)cv.circle(X+384,Y+274+r,r*j/10,withAlpha(j>6?'#ff7810':'#fff79a',.19*(508-m.a)/152));
 }
}
function graph(cv,P,c,m){
 const x=32,y=428,w=210;
 const px=a=>x+(a+360)*w/720;
 cv.line(x,y,x+w,y,1,P.dim);
 cv.line(px(0),y-89,px(0),y+9,1,P.dim);
 if(m.overlap)cv.fillRect(px(c.open),y-85,m.overlap*w/720,85,[241,184,70,80]);
 for(const key of ['intake','exhaust']){
    const pts=[];
    for(let a=-360;a<=360;a+=6)pts.push([px(a),y-8*cycle(a,c)[key]]);
    cv.polyline(pts,2,key==='intake'?blue:orange);
 }
 const cur=px(m.a>360?m.a-720:m.a);
 cv.line(cur,y-90,cur,y+7,2,P.text);
 cv.text('TDC',px(0),y+28,17,P.text,{align:'center'});
 cv.text(Math.round(m.a)+' °CA',x,493,21,P.text);
}
function create(){
 let angle=0,last=null,c,clock=0;
 return function draw(cv,P,d,settings,opts,time,demo){
    const target=demo?calibration(opts.scenario||'return',opts):null;
    const dt=last===null?0:Math.min(.1,(time-last)/1000);last=time;
    const run=demo&&d.rpm>0;
    if(!c||!demo)c=target;
    if(run){
        const rate=settings.get('animationSpeed')==='slow'?0.28:1;
        clock+=dt*rate;
        angle=(angle+dt*rate*d.rpm*.075)%720;
        const prev=c;c={...target};
        for(const k of ['open','close','lift']){
            const diff=target[k]-prev[k];
            c[k]=Math.abs(diff)<.12?target[k]:prev[k]+diff*Math.min(1,dt*5);
        }
    }
    const m=cycle(angle,c||calibration('minimum'),run);
    if(!demo){m.intake=m.exhaust=0;m.cam=m.inCam=m.outCam=0;m.drop=m.x=0;}
    const X=Math.round(254+(cv.w-1600)*.35);
    metal(cv,X,0,m,demo);
    // Intake eccentric and intermediate lever. Only the lift control moves
    // this fulcrum, independently of VANOS phasing.
    if(demo){
        const lift=c.lift/10;
        cv.line(X+239,90,X+310,111,12,'#313744');
        cv.line(X+239,89,X+310,110,4,'#adb9c4');
        cv.circle(X+269,95,16,'#444a52');
        cv.circle(X+269,95,12,'#abb4bf');
        cv.circle(X+263+12*lift,95,6,blue);
        cv.text('Valvetronic',32,286,20,P.dim);
        cv.text(c.lift.toFixed(1)+' mm',32,315,22,blue);
    }
    if(run)gases(cv,X,0,m,d.cut,clock,settings.get('showGas')!==false);
    if(demo&&settings.get('showTiming')!==false)graph(cv,P,c,m);
    const x=X+792,w=cv.w-x-32;
    const text=(s,y,n=21,col=P.text)=>cv.text(s,x,y,n,col);
    text(d.lost?'Flow direction unknown':demo?m.status:d.rpm===0?'Engine stopped':'Flow direction unknown',42,27,P.warn);
    const rows=[
      ['Intake VANOS actual',demo?c.open:d.inActual,'°CA'],['Intake VANOS target',demo?target.open:d.inTarget,'°CA'],
      ['Exhaust VANOS actual',demo?c.close:d.outActual,'°CA'],['Exhaust VANOS target',demo?target.close:d.outTarget,'°CA'],
      ['Intake valve lift',demo?c.lift:d.lift,'mm'],['Valve overlap',demo?m.overlap:null,'°CA'],
      ['Internal EGR',d.internal,'%'],['Residual gas mass',d.residualMass,'mg/cycle'],
      ['Intake pressure (abs)',Number.isFinite(d.pressure)?d.pressure*10:null,'mbar'],
      ['Exhaust manifold (abs)',Number.isFinite(d.exhaust)?d.exhaust*10:null,'mbar'],
      ['Engine speed',d.rpm,'rpm'],['Engine load',d.engineLoad,'%']];
    rows.forEach(([label,v,u],i)=>{
        text(label,83+i*33,20,i<2?blue:i<4?orange:P.dim);
        cv.text(Number.isFinite(v)?Number(v.toFixed(1))+' '+u:'--',x+w,83+i*33,21,P.text,{align:'right'});
    });
    text(demo?'Educational demo':'Live',504,19,P.dim);
    return run;
 };
}
function release(){head=null;G.releaseLayers('vanos-');}
module.exports={create,release};

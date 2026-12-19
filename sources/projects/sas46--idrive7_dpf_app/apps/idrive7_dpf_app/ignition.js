'use strict';
const {orders}=require('./engine-profile');

function motion(angle,offset){
 const phase=((angle-offset)%720+720)%720;
 const a=phase*Math.PI/180;
 const drop=46*(1-Math.cos(a))+160-Math.sqrt(160*160-46*46*Math.sin(a)**2);
 const lift=start=>phase>start&&phase<start+180?Math.sin((phase-start)*Math.PI/180)*14:0;
 return {phase,cam:phase/2,piston:294+drop,intake:lift(360),exhaust:lift(180)};
}

// The metal casting is shared. Only the bore (including the moving valve
// heads) changes. Cache angular samples across cylinders, never per engine.
let casting,flame,signature;
function release(){
 require('./kit/gauges').releaseLayers('ign:');
 casting=flame=signature=null;
}

function prepare(){
 if(casting)return;
 const assets=require('./ignition-art'),z=require('zlib');
 [casting,flame]=assets.map(b=>z.inflateSync(Buffer.from(b,'base64')));

}
function bore(cv,a,fire,flow,scale){
 const y0=184, width=204,height=286;
 const shift=Math.round((a.piston-294)*1.25);
 const lit=fire&&(a.phase>=700||a.phase<140);
 const lift=Math.round(a.intake||a.exhaust),side=a.intake?-1:1;
 const key=lit?'f'+a.phase:shift+'/'+(lift*side)+'/'+(lift&&flow?1:0);
 return layer(cv,key,()=>{
 const out=Buffer.alloc(width*height*4);
 const crown=235+shift;
 const age=a.phase>=700?a.phase-720:a.phase;
 const spread=Math.min(1,.18+age/55);
 const light=lit&&age>=0?Math.min(1,(140-age)/66):0;
 const arc=lit&&age<=20;
 for(let y=y0;y<470;y++){
    let dst=(y-y0)*width*4;
    const start=(y*400+98)*4;
    casting.copy(out,dst,start,start+width*4);
    if(y>=crown){
        // Translate the rigid piston and rod within the stationary liner.
        const row=((y-shift)*400+110)*4;
        casting.copy(out,dst+12*4,row,row+180*4);
    }else if(y>=235){
        for(let x=0;x<180;x++){
            const t=dst+4*(12+x);
            const v=17+Math.round(22*Math.sin(Math.PI*x/180)+13*Math.cos(x*.074));
            out[t]=v;out[t+1]=v;out[t+2]=v+3;
        }
    }
    if(lift&&y<230){
        for(let x=0;x<width;x++){
            const u=side*(x-102),v=y-205-.32*(u-46);
            if(u<13||u>76)continue;
            const t=dst+4*x;
            if(v>=-8&&v<lift&&Math.abs(u-46)<23){
                const hue=side<0?[20,129,213]:[205,79,22];
                for(let k=0;k<3;k++)out[t+k]=flow?hue[k]*lift/17:15;
            }
            const sx=Math.round(u+lift*.32);
            if((Math.abs(sx-46)<22&&v>=lift-9&&v<lift+2)||
               (Math.abs(sx-46+(y-lift-200)*.32)<5&&v<lift-6)){
                const src=((y-lift)*400+200+side*sx)*4;
                casting.copy(out,t,src,src+4);
            }
        }
    }
    if(!lit||y<211||y>crown+12)continue;
    for(let x=0;x<width;x++){
        const dx=x-102,dy=y-224,t=dst+4*x;
        if(Math.abs(dx)>95||y<210+.0026*dx*dx)continue;
        const u=dx/92,v=(y-225)/(crown-225);
        const edge=Math.sqrt(u*u+Math.max(0,v-.36)**2*.55);
        const f=4*(Math.min(71,Math.max(0,Math.floor(v*72)))*270+Math.floor(135+u*126));
        const intensity=light*Math.min(1,Math.max(0,(spread-edge)*8))*Math.min(1,Math.max(0,(dy+6)/7));
        const glow=arc?Math.exp(-(dx*dx+dy*dy)/119):0;
        for(let k=0;k<3;k++){
            const warm=y<crown?flame[f+k]:[115,48,7][k]*(1-(y-crown)/13);
            out[t+k]=Math.min(255,out[t+k]*(y<crown?1-intensity*.74:1)+warm*intensity+glow*[70,150,255][k]);
        }
        if(arc&&dy>=-4&&dy<6&&Math.abs(dx-Math.round(Math.sin(dy)))<=1)out.fill(255,t,t+4);
    }
 }
 return out;
 },width,height,scale);
}
// mgu-render/1 accepts recorded layers. Quantise metal highlights into
// horizontal runs to keep the display list small and cache it in the kit.
function layer(cv,key,source,width,height,scale){
 // Keep logical dimensions. Sample moving regions more coarsely than the head.
 const step=key==='head'?1.5:2.25;
 const W=Math.round(width*scale),H=Math.round(height*scale);
 const w=Math.ceil(W/step),h=Math.ceil(H/step);
 return require('./kit/gauges').layer('ign:'+key+':'+W+'x'+H,W,H,r=>{
    const pixels=source(),k=cv.textScale||1,sx=n=>Math.round(n*W/w*k)/k,sy=n=>Math.round(n*H/h*k)/k;
    for(let y=0;y<h;y++){
        const row=Math.floor((y+.5)*height/h)*width;
        let start=0,last=-1;
        for(let x=0;x<=w;x++){
            const t=4*(row+Math.floor((x+.5)*width/w));
            const color=x===w?-1:((pixels[t]&248)<<16)|((pixels[t+1]&248)<<8)|(pixels[t+2]&248);
            if(color!==last){
                if(x>start)r.fillRect(sx(start),sy(y),sx(x)-sx(start),sy(y+1)-sy(y),[last>>16,(last>>8)&255,last&255,255]);
                start=x;last=color;
            }
        }
    }
 },cv.textScale||1);
}
function draw(cv,P,x0,w,engine,angle,fire,flow){
 const order=orders[engine];
 if(!order)return;
 const next=[engine,w,cv.textScale,flow,fire].join('/');
 if(signature!==next){release();signature=next;}
 prepare();
 const v=order.length===8,n=v?4:order.length;
 const step=Math.min((w-(v?60:0))/n,v?210:360);
 const scale=Math.min(step/413,(v?185:402)/470);
 for(let i=0;i<order.length;i++){
    const phase=Math.round((angle-order.indexOf(i+1)*720/order.length)/20)*20;
    const a=motion(phase,0);
    const cx=x0+w/2+(v?30:0)+(i%n-(n-1)/2)*step;
    const y=v?34+Math.floor(i/4)*217:249-235*scale;
    const left=cx-200*scale;
    const patch=bore(cv,a,fire,flow,scale);
    cv.blit(layer(cv,'head',()=>casting,400,470,scale),left,y);
    cv.blit(patch,Math.round(left)+Math.round(98*scale),Math.round(y)+Math.round(470*scale)-Math.round(286*scale));
    cv.text(String(i+1),cx,y-6,19,P.text,{align:'center'});
 }
}
module.exports={motion,draw,release};

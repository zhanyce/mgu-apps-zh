'use strict';

// G30 design coordinates are relative to the entire 1920 x 720 panel.
// Never paint a protected pixel, even if the text is unusually long.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const media = require('./media');
const glyph = require('./glyphs');
const W = 1728, H = 536;
const white = [241,248,255], blue = [108,215,255], red = [255,86,52], amber = [255,176,86];
const dim = [165,190,209];
const numeric = Number.isFinite;
function readBlock(name) {
    const b = media.blocks[name];
    if (!b || b[2] !== (name.charAt(0) === 'f' ? 432 * 134 * 4 : W * H * 4)) throw Error('Missing artwork');
    const bytes = Buffer.allocUnsafe(b[1]);
    const fd = fs.openSync(path.join(__dirname, 'media.pack'), 'r');
    try {
        let offset = 0;
        while (offset < b[1]) {
            const got = fs.readSync(fd, bytes, offset, bytes.length - offset, b[0] + offset);
            if (!got) throw Error('Incomplete artwork');
            offset += got;
        }
    } finally { fs.closeSync(fd); }
    const raw = zlib.inflateSync(bytes);
    if (raw.length !== b[2]) throw Error('Invalid artwork');
    return raw;
}
function fmt(val, decimals, unit) {
    return numeric(val) ? val.toFixed(decimals) + (unit || '') : '-';
}
function style(mode, choice) {
    if (choice === 'night' || choice === 'comfort' || choice === 'backdrop') return choice;
    return mode === 'sport' || mode === 'sportplus' ? 'backdrop' : 'comfort';
}

// All paint is in full-panel coordinates. The bitmap starts at (96,96)
// and the glass samples each 2 x 2 source block as a single RGBA pixel.
const pitch=W/2, full={x:0,y:0,w:W/2,h:H/2};
function box(x,y,r,b) {
    const l=Math.max(0,Math.floor((x-96)/2)), t=Math.max(0,Math.floor((y-96)/2));
    return {x:l,y:t,w:Math.min(pitch,Math.ceil((r-96)/2))-l,h:Math.min(H/2,Math.ceil((b-96)/2))-t};
}
function restore(work,base,rect) {
    for (let y=rect.y*2;y<(rect.y+rect.h)*2;y++) {
        const i=(y*W+2*rect.x)*4;
        base.copy(work,i,i,i+rect.w*8);
    }
}
// Return the tightest rectangle of changed pixels, keeping every protected
// pixel fully transparent if any of its four source pixels was protected.
function sample(source,dest,rect) {
    const stride=W*4;
    let left=Infinity,top=Infinity,right=-1,bottom=-1;
    for (let y=rect.y;y<rect.y+rect.h;y++) {
        let j=(y*pitch+rect.x)*4;
        let i=(y*W+rect.x)*8;
        for (let x=rect.x;x<rect.x+rect.w;x++,i+=8,j+=4) {
            let r=0,g=0,b=0,a=0;
            if (source[i+3] && source[i+7] && source[i+stride+3] && source[i+stride+7]) {
                r=(source[i]+source[i+4]+source[i+stride]+source[i+stride+4]+2)>>2;
                g=(source[i+1]+source[i+5]+source[i+stride+1]+source[i+stride+5]+2)>>2;
                b=(source[i+2]+source[i+6]+source[i+stride+2]+source[i+stride+6]+2)>>2;
                a=255;
            }
            if (dest[j]===r && dest[j+1]===g && dest[j+2]===b && dest[j+3]===a) continue;
            dest[j]=r;dest[j+1]=g;dest[j+2]=b;dest[j+3]=a;
            if (x<left) left=x;
            if (x>right) right=x;
            if (y<top) top=y;
            bottom=y;
        }
    }
    return bottom<0 ? null : {x:left,y:top,w:right-left+1,h:bottom-top+1};
}
function sendRegions(pixels,rects,send) {
    // No more than 16 rectangles per message. Nearby old/new needle
    // positions merge, but a big jump needn't retransmit the whole dial.
    while (rects.length>1) {
        let cost=Infinity,ii=-1,jj=-1,bounds;
        for (let i=0;i<rects.length-1;i++) for (let j=i+1;j<rects.length;j++) {
            const a=rects[i],b=rects[j];
            const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
            const w=Math.max(a.x+a.w,b.x+b.w)-x,h=Math.max(a.y+a.h,b.y+b.h)-y;
            const extra=w*h-a.w*a.h-b.w*b.h;
            if (extra<cost) { cost=extra;ii=i;jj=j;bounds={x:x,y:y,w:w,h:h}; }
        }
        if (cost>20 && rects.length<=16) break;
        rects[ii]=bounds;
        rects.splice(jj,1);
    }
    if (!rects.length) return;
    const output=Buffer.allocUnsafe(rects.reduce((sum,r)=>sum+4*r.w*r.h,0));
    let offset=0;
    for (const r of rects) {
        for (let y=r.y;y<r.y+r.h;y++) {
            const i=(y*pitch+r.x)*4;
            pixels.copy(output,offset,i,i+r.w*4);
            offset+=r.w*4;
        }
    }
    send(rects,output);
}
const labels={sportplus:'#',sport:'SPORT',comfort:'COMFORT',eco:'ECO'};
const wheels=[[157,176,144,218],[1763,176,1776,218],[171,556,196,598],[1749,556,1724,598]];
const tags=/^(?:P|N|R|[DSM][1-8]?)$/;

function dial() {
    const p=Buffer.alloc(W*H*4);
    const pixels=Buffer.alloc(W*H);
    let base=null,theme='',fields=Object.create(null),pending=[],reset=true;
    function plot(x,y,c,a) {
        const i = ((y-96)*W + (x-96))*4;
        if (x<96 || x>=1824 || y<96 || y>=632 || !p[i+3]) return;
        for (let k=0; k<3; k++) p[i+k] = ((255-a)*p[i+k]+a*c[k]+127)/255;
    }
    function label(str,x,y,size,c,limit,spacing) {
        const shapes = str.split('').map(ch => glyph.index[size+ch]);
        const gap = spacing || 0;
        const width = shapes.reduce((n,g) => n + g[2]+gap, -gap);
        const scale = Math.min(1,limit/width);
        let u = x - (width/2+2)*scale;
        for (const g of shapes) {
            const l = Math.round(u), t = Math.round(y-g[1]/2);
            for (let yy=0; yy<g[1]; yy++) {
                for (let xx=0; xx<g[0]*scale; xx++) {
                    const a = glyph.alpha[g[3]+yy*g[0]+Math.floor(xx/scale)];
                    if (a) plot(l+xx,t+yy,c,a);
                }
            }
            u += (g[2]+gap)*scale;
        }
    }
    // All fixed readout boxes are disjoint from the needle tracks.
    // Restore a changed box from the unpainted artwork before reusing it.
    function changed(key,value,rect) {
        const old=fields[key];
        if (old && old.value===value) return false;
        fields[key]={value:value,rect:rect};
        if (!reset) {
            if (old && old.rect && old.rect!==rect) {
                restore(p,base,old.rect);
                pending.push(old.rect);
            }
            if (rect) {
                restore(p,base,rect);
                pending.push(rect);
            }
        }
        return true;
    }
    function field(key,text,x,y,size,width,color) {
        const rect=box(x-width/2-4,y-(size===164?66:Math.ceil(size*.36)+8),
                       x+width/2+4,y+(size===164?66:Math.ceil(size*.36)+8));
        if (changed(key,text,rect)) label(text,x,y,size,color,width);
    }
    function needle(key,cx,value,limit,color) {
        if (!numeric(value) || value<0) { changed(key,null,null);return; }
        const angle=(144+252*Math.min(1,value/limit))*Math.PI/180;
        const ax=Math.cos(angle),ay=Math.sin(angle);
        const rect=box(cx+Math.min(ax*185,ax*237)-8,365+Math.min(ay*185,ay*237)-8,
                       cx+Math.max(ax*185,ax*237)+8,365+Math.max(ay*185,ay*237)+8);
        if (!changed(key,value,rect)) return;
        for (let t=0;t<52;t+=0.5) {
            const w=1.15+t*.09;
            for (let q=-w;q<=w;q+=.8) {
                plot(Math.round(cx+ax*(185+t)-ay*q),Math.round(365+ay*(185+t)+ax*q),
                     Math.abs(q)<.7 ? white : color,255);
            }
        }
    }
    return function paint(d,choice,send) {
        const look=style(d.mode,choice);
        const first=!base;
        reset=theme!==look;
        pending=[];
        if (reset) {
            base=readBlock(look);
            theme=look;
            base.copy(p);
            fields=Object.create(null);
        }
        const hot=theme==='night'?amber:theme==='comfort'?blue:red;
        const cold=theme==='night'?amber:blue;
        const speed=numeric(d.speed) && d.speed>=0 && d.speed<=330 ? d.speed : null;
        const stage=typeof d.gearLabel==='string' && tags.test(d.gearLabel) ? d.gearLabel : '-';
        const tag=Object.prototype.hasOwnProperty.call(labels,d.mode) ? labels[d.mode] : 'M550i';
        field('range',fmt(d.range,0,' km'),778,215,32,87,white);
        field('ambient',fmt(d.ambient,0,'°C'),1172,215,32,86,white);
        field('coolant',fmt(d.coolant,0,'°C'),440,309,45,119,white);
        field('oil',fmt(d.oil,0,'°C'),1528,309,45,119,white);
        field('fuel',fmt(d.fuel,0,' L'),440,512,45,107,white);
        // No verified passive intake air temperature signal.
        field('intake','-',1528,512,45,105,dim);
        field('speed',fmt(speed,0),960,305,164,270,white);
        needle('speedArm',416,speed,330,cold);
        needle('tachArm',1504,d.rpm,7000,hot);
        if (changed('gear',stage,box(762,424,861,492))) {
            label(stage,stage.length===1?832:814,458,69,white,82,1);
        }
        if (changed('mode',tag,box(863,425,1116,492))) {
            for (let dy=-28;dy<=28;dy++) {
                const left=873-Math.round(dy*.27);
                for (let dx=0;dx<231;dx++) plot(left+dx,458+dy,hot,dx<4?255:Math.floor((231-dx)/5));
            }
            label(tag,991,458,37,hot,186,3);
        }
        field('boost',fmt(d.boost,2),923,536,45,94,white);
        field('peak',fmt(d.peak,2),1153,537,38,70,hot);
        const n=numeric(d.boost) ? Math.max(0,Math.min(36,Math.round(18*d.boost))) : 0;
        if (changed('boostBar',n,box(732,564,1188,588))) {
            for (let j=0;j<n;j++) for (let dy=0;dy<20;dy++) for (let dx=0;dx<10;dx++) {
                plot(Math.round(733+j*448/36+(19-dy)*.31+dx),566+dy,j>28?red:cold,255);
            }
        }
        wheels.forEach(function (xy,i) {
            const bar=d.pressure && d.pressure[i];
            const pressure=fmt(bar,1);
            if (changed('bar'+i,pressure,box(xy[0]-54,xy[1]-23,xy[0]+54,xy[1]+22))) {
                label(pressure,xy[0]-(numeric(bar)?18:0),xy[1],38,white,64);
                if (numeric(bar)) label('bar',xy[0]+32,xy[1]+4,28,cold,37);
            }
            field('tyre'+i,fmt(d.rubber && d.rubber[i],0,'°C'),xy[2],xy[3],28,74,white);
        });
        if (first) {
            sample(p,pixels,full);
            // Do not expose the mutable cache to the transport.
            send(null,Buffer.from(pixels));
        } else if (reset) {
            // A new colourway can change distant regions at once. In a
            // 4 x 4 grid the service still receives one bounded message.
            const rects=[];
            for (let y=0;y<full.h;y+=67) for (let x=0;x<full.w;x+=216) {
                const dirty=sample(p,pixels,{x:x,y:y,w:216,h:67});
                if (dirty) rects.push(dirty);
            }
            sendRegions(pixels,rects,send);
        } else if (pending.length) {
            const rects=[];
            for (const r of pending) {
                const dirty=sample(p,pixels,r);
                if (dirty) rects.push(dirty);
            }
            sendRegions(pixels,rects,send);
        }
    };
}
module.exports={dial:dial,frame:i=>readBlock('f'+i),length:media.frames*1000/media.fps,fps:media.fps};

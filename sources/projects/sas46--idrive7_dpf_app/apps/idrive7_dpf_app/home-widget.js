'use strict';
// A single StartWidget component, one independent presentation per Home placement.
const { ScaledCanvas } = require('./kit/canvas');
const { t, getLanguage } = require('./kit/i18n');
const finite = Number.isFinite;
const clamp = v => Math.max(0, Math.min(1, v));
function format(n, digits, unit) {
    return finite(n) ? n.toFixed(digits) + unit : '--';
}
function select(d) {
    if (d.petrol) {
        const percent=d.choice==='load'||(d.choice!=='mass'&&!finite(d.soot)&&finite(d.load));
        return Object.assign({},d,{percent});
    }
    const calculated=d.choice==='calc'||(d.choice!=='mass'&&!finite(d.soot)&&finite(d.calc));
    const soot=calculated?d.calc:d.soot;
    return Object.assign({},d,{soot,calculated,load:finite(soot)&&d.threshold>0?100*soot/d.threshold:null});
}
function describe(d) {
    const title = (d.petrol ? 'OPF' + (d.bank ? ' B' + d.bank : '') : 'DPF') + (d.demo ? '  DEMO' : '');
    const key = d.petrol ? (d.status || '--').replace(/_/g,' ') :
        ({idle:'Inactive',requested:'Requested',running:'Running'}[d.status] || '--');
    const status = t(key);
    const color = /FAULT|HIGH_LOAD|INHIBITED|INTERRUPTED/.test(d.status) ? '#ff5757' :
        /running|RUNNING/.test(d.status) ? '#fc9d03' :
        /requested|REQUESTED/.test(d.status) ? '#ffd066' :
        /COMPLETED|CONFIRMED/.test(d.status) ? '#62e7b0' : '#c1d5e6';
    const soot = d.percent ? format(d.load,0,'%') : (d.calculated && finite(d.soot)?'~':'')+format(d.soot,1,' g');
    return {title,status,key,color,soot,temp:format(d.temp,0,d.unit),
        distance:format(d.distance,0,' '+d.du),pressure:format(d.dp,0,' mbar')};
}

// The kit strips non-ASCII characters from native text cells. Keep units and
// status readable even when the local translation needs a different alphabet.
function cells(d, big, native = false) {
    const a = describe(d);
    let status = /^[ -~]+$/.test(a.status) ? a.status : a.key;
    if (status.length > 20) status = a.key.replace(' REGEN','');
    if(big && native){
        const readings=[a.soot,a.temp,a.pressure].map(v=>v.replace(/[ °]/g,'')).join(' ');
        return {Title:a.title+' '+a.distance.replace(' ',''),
            TextRecordings:readings,TextCam:status,ProgressbarVisible:false,
            Progress:0,TimeElapsed:'',TimeRemaining:''};
    }
    return {
        Title:big?'':a.title+' '+a.distance.replace(' ',''),
        TextRecordings:big?'':a.soot+'   '+a.temp.replace('°',' '),
        TextCam:big?'':status,
        ProgressbarVisible:!big && finite(d.load),
        Progress:big || !finite(d.load)?0:Math.round(clamp(d.load/100)*100)/100,
        TimeElapsed:'',
        TimeRemaining:''
    };
}

// The HMI darkens BackgroundImage1 at its edges. Keep the centre clear
// for the cutaway, with headroom for BMW's own text on supported units.
function large(d, native = false, fit = 'medium') {
    const cv = new ScaledCanvas(384,256,2);
    const scale = fit==='large'?1:fit==='small' ? .76 : .88;
    const a = describe(d);
    const text = (str,x,y,size,color,align,max) => {
        const opts = {align,literal:true,font:'bold'};
        const w = cv.textWidth(str,size,opts);
        cv.text(str,192+(x-192)*scale,128+(y-128)*scale,
            scale*(w>max?size*max/w:size),color,opts);
    };
    const model = d.petrol ? require('./opf-art') : require('./illustration');
    const art = model.thumbnail(finite(d.load)?clamp(d.load/100):0,finite(d.heat)?clamp((d.heat-300)/300):0);
    const pixels=cv.canvas.d;
    const width=2*Math.round((native?300:246)*scale);
    const height=Math.round(width*art.h/art.w);
    const left=(768-width)/2,top=Math.round((native?304:256-45*scale)-height/2);
    // Compose the original texture and dynamic ceramic in straight RGBA.
    // Avoid flattening the vignette onto a dark rectangle.
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const sx=Math.floor((x+.5)*art.w/width),sy=Math.floor((y+.5)*art.h/height);
        const i=(sy*art.w+sx)*4,j=((y+top)*768+x+left)*4;
        const u=sx-art.x,v=sy-art.y,k=(v*art.cw+u)*4;
        const core=u>=0&&v>=0&&u<art.cw&&v<art.ch?art.core[k+3]/255:0;
        const base=art.base[i+3]/255*(1-core),alpha=core+base;
        if(!alpha)continue;
        for(let c=0;c<3;c++){
            const light=(art.base[i+c]*base+(core?art.core[k+c]*core:0))/alpha;
            pixels[j+c]=Math.min(255,Math.round(light*1.13));
        }
        pixels[j+3]=Math.round(255*alpha);
    }
    if(!native){
        const white='#ffffff';
        text(a.title,40,60,20,white,'left',109);
        text(a.status,344,60,18,a.color==='#c1d5e6'?white:a.color,'right',189);
        text(a.soot,40,171,24,white,'left',92);
        text(a.temp,184,171,24,white,'center',94);
        text(a.pressure,344,171,21,white,'right',108);
        const bar=304*scale, left=192-bar/2, y=128+51*scale;
        cv.fillRect(left,y,bar,2,'#536479');
        if(finite(d.load))cv.fillRect(left,y,bar*clamp(d.load/100),2,'#4ab6ec');
        text(t('Since regeneration'),40,203,17,white,'left',211);
        text(a.distance,344,203,19,white,'right',90);
    }
    return cv.canvas;
}

function install(widget,settings,now,snapshot) {
    const previous = new Map();
    const invalidate = () => previous.clear();
    widget.onChange(invalidate);
    settings.onChange(invalidate);
    widget.loop(.5, async inst => {
        const id=inst.spawnId;
        if(inst.visible===false){previous.delete(id);return null;}
        const last=previous.get(id), time=now();
        if(last && last.big===inst.big && time-last.time<1950)return null;
        const native=inst.big && settings.get('widgetNative')===true;
        const fit=inst.big && settings.get('widgetFit');
        const d=select(snapshot()), values=cells(d,inst.big,native);
        const key=inst.big && JSON.stringify([native,fit,getLanguage(),native?null:describe(d),d.petrol,d.load==null?null:Math.round(d.load),d.heat==null?null:Math.round(d.heat/10)]);
        const refresh=!last || last.big!==inst.big || time-last.sent>=30000;
        const frame=inst.big && (refresh || last.key!==key)?large(d,native,fit):null;
        const next={big:inst.big,time,values,key,sent:refresh?time:last.sent};
        previous.set(id,next);
        for(const name of Object.keys(values)){
            if(!refresh && last.values[name]===values[name])continue;
            const type=name==='Progress'?'Float':name==='ProgressbarVisible'?'Bool':'Text';
            await widget.set(id,name,values[name],type);
            if(previous.get(id)!==next)return null;
        }
        return frame;
    });
}
module.exports={install,large,cells,select};

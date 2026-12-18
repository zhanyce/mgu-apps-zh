'use strict';
const { rasterLayer } = require('./illustration');

// SG_FUNKTIONEN, high-pressure EGR. Only use actual positions on D83BX7C0.
// D75BX7A0 lists duty cycles rather than confirmed openings.
const d83 = new Set([0x0F1FE8,0x0F1FF0,0x0F1FF4,0x0F1FF8,0x0F2670,0x0F2674,0x0F2678,0x0F267C]);
const position = did => ({did, bytes:2, factor:100/8192, offset:-32767*100/8192, min:-.1, max:100.1});
const signals = {
    valve: position('4D8C'), bypass: position('5042'),
    outlet: {did:'484D', bytes:2, factor:.01602197, offset:-50, min:-45, max:980},
    coolant: {did:'49A3', bytes:2, factor:.1, offset:-3276.7, min:-50, max:160}
};
function monitor(reader, now) {
    let variant, retry = {};
    async function read(key, signal) {
        if (now() < retry[key]) return null;
        const value = await reader.read({...signal, timeoutMs:650});
        if (!Number.isFinite(value)) {
            const reply = reader.raws[reader.key(signal)];
            retry[key] = now() + (reply && /^NRC 31/.test(reply.why) ? 60000 : 10000);
            return null;
        }
        return value;
    }
    return async active => {
        if (variant == null && active()) variant = await read('variant',{did:'F150',bytes:3});
        const data = {};
        const keys = d83.has(variant) ? Object.keys(signals) :
            [0x0F1F70,0x0F1F80].includes(variant) ? ['outlet'] : [];
        for (const key of keys) {
            if (!active()) return null;
            const signal = signals[key];
            data[key] = await read(key, signal);
            if (Number.isFinite(data[key]) && (key === 'outlet' || key === 'coolant')) {
                const reply = reader.raws[reader.key(signal)];
                if (reply) (data.raw || (data.raw = {}))[signal.did] = reply.bytes;
            }
        }
        return data;
    };
}

function simulate(d, options) {
    const {valve, inlet} = options;
    const bypass = typeof options.bypass === 'boolean' ? Number(options.bypass)*100 :
        Math.max(0,Math.min(100,options.bypass || 0));
    const hot = inlet == null ? d.tDpf : inlet;
    const cooled = Math.min(hot, Math.max(d.coolant, hot-100));
    const outlet = valve > 0 && Number.isFinite(hot) ? cooled + (hot-cooled)*bypass/100 : null;
    return {valve,bypass,hot,coolant:d.coolant,outlet};
}

let art;
function drawEgr(cv,P,data,T,unit,seconds) {
    if (!art) {
        art = require('zlib').inflateSync(Buffer.from(require('./egr-art'),'base64'));
        if (art.length !== 1090*420*4) throw Error('EGR artwork size mismatch');
        for (let row=0; row<420; row++) for (let col=0; col<32; col++) {
            art[(row*1090+col)*4+3] *= col/32;
            art[(row*1090+1089-col)*4+3] *= col/32;
        }
    }
    const x = 378, y = 41;
    cv.blit(rasterLayer('egr',1090,420,art,cv.textScale || 1),x,y);
    const valid = Number.isFinite;
    const percent = n => valid(n) ? Math.round(n)+' %' : '--';
    const temperature = n => valid(n) ? Math.round(T(n))+' '+unit : '--';
    const leader = (points) => {
        cv.polyline(points,1.4,'#80c7e4');
        const end = points[points.length-1];
        cv.circle(end[0],end[1],3,'#a2e3ff');
    };
    function label(name,value,cx,baseline,colour) {
        cv.text(name,cx,baseline,22,P.text2,{align:'center'});
        cv.text(value,cx,baseline+32,31,colour || P.text,{align:'center',font:'light'});
    }
    const {valve,bypass,hot,outlet,coolant} = data;
    const flow = valid(valve) ? Math.max(0,Math.min(1,valve/100)) : 0;
    const orange = [255,94,15], cold = [54,202,255];
    // Paths show the valve routing, not a measured mass flow.
    function stream(left,right,cy,height,amount,cooled) {
        if (amount <= 0) return;
        const intensity = Math.sqrt(amount);
        const colour = (t,a) => {
            const blend = cooled ? t*t*(3-2*t) : 0;
            return [...orange.map((v,i)=>Math.round(v+(cold[i]-v)*blend)),Math.round(a)];
        };
        for (let i=0;i<80;i++) {
            const a = Math.round(left+(right-left)*i/80), b = Math.round(left+(right-left)*(i+1)/80);
            const fade = Math.min(1,(i+1)/6,(80-i)/6);
            cv.fillRect(a,cy-height/2,b-a,height,colour(i/79,fade*(35+97*intensity)));
        }
        for (let n=0;n<6;n++) {
            const t = (n/6 + seconds*(.06+.20*amount))%1;
            const px = left+12+(right-left-24)*t;
            const alpha = Math.min(1,t*12,(1-t)*12);
            cv.polyline([[px-8,cy-7],[px,cy],[px-8,cy+7]],4,colour(t,255*alpha));
            cv.polyline([[px-12,cy-7],[px-4,cy],[px-12,cy+7]],2,[255,246,214,Math.round(230*alpha)]);
        }
    }
    if (valid(bypass) && flow > 0) {
        const split = Math.max(0,Math.min(1,bypass/100));
        for (const row of [254,281,308,335]) {
            stream(x+282,x+908,row,18,flow*(1-split),valid(outlet) && valid(hot) && outlet < hot);
        }
        stream(x+298,x+874,392,29,flow*split,false);
    }
    leader([[385,102],[385,171],[435,221]]);
    leader([[875,99],[810,99],[710,118]]);
    leader([[1390,103],[1390,189],[1360,251]]);
    leader([[546,451],[546,433],[588,391]]);
    leader([[1180,449],[1180,428],[1145,395]]);
    label('Before DPF',temperature(hot),385,55,'#ffb16d');
    label('EGR valve',percent(valve),875,53);
    label('After EGR cooler',temperature(outlet),1390,55,valid(outlet) && outlet<hot ? '#84dfff' : P.text);
    label('Coolant',temperature(coolant),546,474);
    label('Bypass',percent(bypass),1180,474,bypass>0 ? '#ffb16d' : P.text);
}
module.exports = {monitor, simulate, drawEgr};

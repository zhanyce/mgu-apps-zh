'use strict';
const zlib = require('zlib');
const G = require('./kit/gauges');
const { layerById } = require('./kit/record');
const W = 740, H = 342;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const isNum = G.isNum;
const smooth = x => x * x * (3 - 2 * x);
const mix = (a, b, t) => a + (b - a) * t;

function noise(x, y) {
    let v = Math.imul(x + 31, 374761393) ^ Math.imul(y + 97, 668265263);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

function grain(x, y, size) {
    const gx = Math.floor(x / size), gy = Math.floor(y / size);
    const fx = smooth(x / size - gx), fy = smooth(y / size - gy);
    return mix(mix(noise(gx, gy), noise(gx + 1, gy), fx),
        mix(noise(gx, gy + 1), noise(gx + 1, gy + 1), fx), fy);
}

// The native Store renderer accepts recorded layers. Encode each raster as
// horizontal runs and let the kit cache the resulting renderer textures.
function rasterLayer(key, width, height, pixels, scale) {
    return G.layer(key, width, height, cv => {
        // Snap source pixel boundaries before the renderer applies fractional
        // fullscreen scaling, so neighbouring runs meet without alpha seams.
        const snap = n => Math.round(n * scale) / scale;
        for (let y = 0; y < height; y++) {
            const row = y * width * 4;
            const y0 = snap(y), y1 = snap(y + 1);
            for (let x = 0; x < width;) {
                const i = row + x * 4;
                const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
                let end = x + 1;
                while (end < width) {
                    const next = row + end * 4;
                    if (pixels[next + 3] !== a || (a && (pixels[next] !== r ||
                        pixels[next + 1] !== g || pixels[next + 2] !== b))) break;
                    end++;
                }
                if (a) cv.fillRect(snap(x), y0, snap(end) - snap(x), y1 - y0, [r, g, b, a]);
                x = end;
            }
        }
    }, scale, key.startsWith('ceramic-') ? 'ceramic' : null);
}

// Source coordinates inside the ceramic, following the two curved end faces
// and the shoulders of the cutaway. Leave the cyan callout above the mesh.
const contours = [[296,741,1262],[298,733,1270],[313,716,1287],[315,690,1301],
    [360,678,1318],[450,670,1328],[540,678,1320],[588,690,1304],
    [590,716,1287],[605,732,1272],[607,741,1260]];
// Soft blue vignette from the 0.1.19 palette. Bake it once into the
// empty background so the metal, leaders and active ceramic stay untouched.
function addBacklight(base, w, h) {
    for (let x = 0; x < w; x++) {
        // The source also has transparent black shadows inside the cones.
        // Keep the entire silhouette opaque, ignoring the cyan sensor lines.
        const u = (x + .5) / w;
        // Start the scan just above the housing, below the sensor leaders.
        let top = Math.floor(h * (u < .30 ? .235 : u > .77 ? .26 : .16));
        let bottom = Math.floor(h * .88);
        while (top < h && !base[(top*w+x)*4+3]) top++;
        while (bottom >= 0 && !base[(bottom*w+x)*4+3]) bottom--;
        for (let y = 0; y < h; y++) {
            const i = (y*w+x)*4;
            if ((y >= top && y <= bottom) || base[i+3]) continue;
            const v = (y + .5) / h;
            const radius = ((u-.54)/.46)**2 + ((v-.50)/.52)**2;
            const strength = smooth(clamp((1.08-radius)/.65, 0, 1)) *
                smooth(clamp(Math.min(v, 1-v)/.09, 0, 1));
            const alpha = Math.round(255*strength);
            if (!alpha) continue;
            base[i] = 15;
            base[i+1] = 32;
            base[i+2] = 53;
            base[i+3] = alpha;
        }
    }
}

const models = new Map();
function prepare(w) {
    const k = w / 1774, h = Math.round(590 * k);
    const base = zlib.inflateSync(Buffer.from(require('./kit/dpf-art')[w], 'base64'));
    if (base.length !== w * h * 4) throw Error('DPF artwork size mismatch');
    const left = Math.floor(669*k), top = Math.floor(145*k);
    const width = Math.ceil(1330*k)-left, height = Math.ceil(459*k)-top;
    const pixels = [];
    for (let y = top; y < top + height; y++) {
        const Y = 150 + (y + .5) / k;
        const row = contours.findIndex(p => p[0] > Y);
        if (row < 1) continue;
        const a = contours[row-1], b = contours[row], f = (Y-a[0])/(b[0]-a[0]);
        const l = mix(a[1],b[1],f), r = mix(a[2],b[2],f);
        for (let x = left; x < left + width; x++) {
            const X = (x+.5)/k, i = (y*w+x)*4;
            if (X < l || X > r || base[i+2] > base[i]+8) continue;
            // The raised metal bridge crosses the opening along its top edge.
            // Exclude the machined lip as well as antialiased silver edges.
            if (Y < 316 && X > 775+(Y-296) && X < 1214-(Y-296)) continue;
            if (base[i+2] > 28 && base[i]-base[i+2] < 35) continue;
            const offset = ((y-top)*width+x-left)*4;
            const u = (X-999)/330, v = (Y-452)/155;
            const hot = Math.exp(-1.6*(u*u+v*v));
            const deposit = .52*grain(X,Y,9)+.33*grain(X,Y,31)+.15*noise(Math.floor(X),Math.floor(Y));
            // Reconstruct clean cell walls in areas obscured by deposits in the reference.
            const wall = n => Math.max(0, 1-Math.abs(n-Math.round(n))*4);
            const mesh = Math.max(wall(X/10),wall(Y/10));
            const texture = Math.min(1, .07+.64*Math.sqrt(base[i+1]/210)+.42*mesh);
            const shade = 1-.30*u*u-.27*Math.pow(v,4);
            const cold = (18+232*texture)*shade;
            base[i]=cold; base[i+1]=cold*.91; base[i+2]=cold*.76; base[i+3]=255;
            pixels.push({offset,deposit,cold,hot,texture});
        }
    }
    addBacklight(base, w, h);
    pixels.sort((a,b)=>a.deposit-b.deposit);
    return {base,w,h,left,top,width,height,pixels};
}

function ceramicFrame(m,load,temp) {
    const frame = Buffer.alloc(m.width*m.height*4), thermal = temp/60;
    for (let j=0; j<m.pixels.length; j++) {
        const {offset:i,deposit,cold,hot,texture} = m.pixels[j];
        const cover = load === 0 ? 0 : smooth(clamp((load/100-(j+.5)/m.pixels.length)/.045+.5,0,1));
        const light = cold*(1-cover*(.83+.10*deposit));
        const glow = Math.pow(thermal,.75)*(.68+.32*hot)*(.06+.94*texture)*(1-.32*cover);
        frame[i] = Math.min(255,light*(1-.64*thermal)+365*glow);
        frame[i+1] = Math.min(255,light*.91*(1-thermal)+glow*(112+78*thermal));
        frame[i+2] = light*.76*(1-thermal)**2+8*glow;
        frame[i+3] = 255;
    }
    return frame;
}
function thumbnail(load,heat) {
    if (!models.has(710)) models.set(710,prepare(710));
    const m = models.get(710);
    return {base:m.base,w:m.w,h:m.h,x:m.left,y:m.top,cw:m.width,ch:m.height,
        core:ceramicFrame(m,Math.round(80*clamp(load/.9,0,1)),Math.round(heat*60))};
}
function drawModel(cv, x, y, w, soot, heat) {
    if (!models.has(w)) models.set(w,prepare(w));
    const m = models.get(w), scale = cv.textScale || 1;
    cv.blit(rasterLayer('turbo-'+w,w,m.h,m.base,scale),x,y);
    const load = Math.round(80*clamp(soot/.90,0,1)), temp = Math.round(heat*60);
    const key = [load,temp,scale].join('-');
    if (m.key !== key || !layerById.has(m.layer.layerId)) {
        const frame = ceramicFrame(m,load,temp);
        m.layer = rasterLayer('ceramic-'+w+'-'+key,m.width,m.height,frame,scale);
        m.key = key;
    }
    cv.blit(m.layer,x+m.left,y+m.top);
}

function drawDpf(cv, P, x0, y0, s, large = false) {
    const soot = isNum(s.soot) && s.sootMax > 0 ? s.soot/s.sootMax : 0;
    const heat = isNum(s.tDpf) ? clamp((s.tDpf-300)/300,0,1) : 0;
    const w = large ? 1160 : 710, x = x0 + (large ? 0 : 15), y = y0+(large ? 72 : 63);
    drawModel(cv,x,y,w,soot,heat);
    function caption(pos,label,value,unit,decimals) {
        const cx = x + w*pos/1774;
        const n = isNum(value) ? value.toFixed(decimals) : '--', u = ' '+unit;
        const size = large ? 39 : 32, small = large ? 23 : 19;
        const width = cv.textWidth(n,size,{font:'light'});
        const left = cx-(width+cv.textWidth(u,small))/2;
        cv.text(label,cx,y0+20,small,P.text2,{align:'center'});
        cv.text(n,left,y-9,size,P.text,{font:'light'});
        cv.text(u,left+width,y-9,small,P.text2);
    }
    caption(450,'Before DPF',s.T(s.tDpf),s.tUnit,0);
    caption(956,'Soot',s.soot,'g',1);
    caption(1484,'Ash',s.ash,'g',1);
    const dp = isNum(s.dp) ? s.dp.toFixed(0) : '--';
    const cy = y + Math.round(590*w/1774) + (large ? 34 : 27), cx = x+w*.56;
    cv.text('Pressure difference',cx-8,cy,large?24:19,P.text2,{align:'right'});
    const width = cv.text(dp,cx+8,cy,large?35:29,P.text,{font:'light'});
    cv.text(' mbar',cx+8+width,cy,large?22:18,P.text2);
}
module.exports = { thumbnail, drawDpf, rasterLayer, W, H };

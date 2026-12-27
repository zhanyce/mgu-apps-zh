'use strict';
/**
 * pictures.js - the app's pictures, read once and handed to the kit (record.js setImage): the car, its lit headlights,
 * and the soft light behind the car (worked out here, not a file).
 * To use another car picture see tools/make_car.py.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const BADGE = require('./badge');
const { mask, repaint } = require('./paint');

/** An 8 bit RGBA PNG (as tools/make_car.py writes them) -> { w, h, data: premultiplied RGBA }. */
function readPng(buf) {
    if (buf.readUInt32BE(0) !== 0x89504E47) throw new Error('not a PNG');
    let at = 8, w = 0, h = 0;
    const parts = [];
    while (at + 8 <= buf.length) {
        const n = buf.readUInt32BE(at), type = buf.toString('latin1', at + 4, at + 8), d = at + 8;
        if (type === 'IHDR') {
            w = buf.readUInt32BE(d); h = buf.readUInt32BE(d + 4);
            if (buf[d + 8] !== 8 || buf[d + 9] !== 6 || buf[d + 12] !== 0) throw new Error('PNG: only 8 bit RGBA, not interlaced');
        } else if (type === 'IDAT') parts.push(buf.slice(d, d + n));
        else if (type === 'IEND') break;
        at = d + n + 4;
    }
    const raw = zlib.inflateSync(Buffer.concat(parts)), row = w * 4, out = new Uint8Array(row * h);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (row + 1)], s = y * (row + 1) + 1, o = y * row, up = o - row;
        for (let i = 0; i < row; i++) {
            const a = i >= 4 ? out[o + i - 4] : 0, b = y ? out[up + i] : 0, c = y && i >= 4 ? out[up + i - 4] : 0;
            let p = 0;
            if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1; else if (f === 4) {
                const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
                p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            out[o + i] = raw[s + i] + p;
        }
    }
    for (let i = 0; i < out.length; i += 4) {
        const al = out[i + 3];
        if (al === 255) continue;
        out[i] = Math.round(out[i] * al / 255); out[i + 1] = Math.round(out[i + 1] * al / 255); out[i + 2] = Math.round(out[i + 2] * al / 255);
    }
    return { w, h, data: out };
}

/** A round soft light of colour [r, g, b]: strongest in the middle, nothing at the edge, grained a little so no rings show. */
function softLight(size, rgb, power) {
    const out = new Uint8Array(size * size * 4), m = (size - 1) / 2;
    let seed = 7;
    const grain = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let y = 0, i = 0; y < size; y++) {
        for (let x = 0; x < size; x++, i += 4) {
            const d = Math.min(1, Math.sqrt((x - m) * (x - m) + (y - m) * (y - m)) / m), a = Math.pow(1 - d * d, power || 2);
            const v = Math.max(0, Math.min(255, a * 255 + (a > 0 ? grain() - 0.5 : 0)));
            for (let k = 0; k < 3; k++) out[i + k] = Math.min(Math.floor(v), Math.floor(rgb[k] * v / 255 + grain()));
            out[i + 3] = Math.floor(v);
        }
    }
    return out;
}

/**
 * One pixel of Fiona Red leather (red well over green and blue alike) in another colour, as light and shaded as it was.
 * c: colors.js SEATS { rgb, lift }. Leather at the edge of something else, or in deep shade, takes part of it.
 */
function reseat(d, i, c) {
    const r = d[i], g = d[i + 1], b = d[i + 2], over = r - Math.max(g, b);
    if (over < 4 || b > r * 0.75) return;
    const w = Math.min(1, (over - 3) / 5, over / r / 0.35), v = r * c.lift / Math.max(c.rgb[0], c.rgb[1], c.rgb[2]);
    for (let k = 0; k < 3; k++) d[i + k] += (Math.min(255, c.rgb[k] * v) - d[i + k]) * w;
}

/** One pixel of purple headlight (red or blue over green) in the colour c [r, g, b]; its white core stays light. */
function relight(d, i, c) {
    const g = d[i + 1], e = Math.max(d[i], d[i + 2]) - g, w = Math.min(1, (e - 4) / 10);
    if (w <= 0) return;
    for (let k = 0; k < 3; k++) d[i + k] += (g * (c[k] + 255) / 510 + e * c[k] / 255 - d[i + k]) * w;
}

/** Is pixel n of a picture w wide in this box [x, y, width, height]: the seat's badge, whose red stripe is not leather. */
function inside(b, n, w) {
    if (!b) return false;
    const x = n % w - b[0], y = Math.floor(n / w) - b[1];
    return x >= 0 && x < b[2] && y >= 0 && y < b[3];
}

const FILE = { car8: 'car8', full8: 'car8full', car7: 'car7' };       // (BADGE has them by the file's name)
const ID = { car8: 1, lights8: 2, full8: 3, car7: 4, lights7: 5, light: 6, hot: 7, amber: 8 };
const LIGHT = 160;
// in parts of the car picture's width and height: the cabin, and the lamps (x, y, width, height)
const CABIN = [0.2, 0.05, 0.6, 0.3], LAMPS = [[0.035, 0.41, 0.25, 0.18], [0.715, 0.41, 0.25, 0.18]];

class Pictures {
    constructor(setImage, log) { this.set = setImage; this.log = log; this.has = {}; this.lit = ''; this.src = {}; this.tinted = {}; this.masks = {}; }
    /** Loads the pictures of this iDrive (8 or 7) once, full screen's when it is first used; a missing one is left out. */
    load(id8, full) {
        const want = id8 ? Object.assign({ car8: 'car8.png', lights8: 'lights8.png' }, full ? { full8: 'car8full.png' } : null) : { car7: 'car7.png', lights7: 'lights7.png' };
        Object.keys(want).forEach((k) => {
            if (this.has[k] !== undefined) return;
            this.has[k] = null;
            try {
                const p = readPng(fs.readFileSync(path.join(__dirname, want[k])));
                this.src[k] = p; this.tinted[k] = null;
                this.has[k] = { id: ID[k], w: p.w, h: p.h };
            } catch (e) { this.log.warn('picture ' + want[k] + ': ' + (e && e.message || e)); }
        });
    }
    /**
     * The pictures with the paint, seats and headlights chosen (look: colors.js; null: as they are). only: these pictures and no others, for a page that shows one.
     */
    tint(look, only) {
        const seats = look && look.seats, lights = look && look.lights, paint = look && look.paint, key = [seats ? seats.rgb : '', lights || '', paint || ''].join('|');
        (only || Object.keys(this.src)).forEach((k) => {
            const p = this.src[k], b = BADGE[FILE[k]];
            if (!p || this.tinted[k] === key) return;
            this.tinted[k] = key;
            let d = p.data;
            if (seats || lights || (paint && FILE[k])) {
                d = new Uint8ClampedArray(p.data);
                const each = (q, fn) => {
                    const x0 = Math.round(q[0] * p.w), x1 = Math.round((q[0] + q[2]) * p.w), y1 = Math.round((q[1] + q[3]) * p.h);
                    for (let y = Math.round(q[1] * p.h); y < y1; y++) for (let x = x0, i = (y * p.w + x0) * 4; x < x1; x++, i += 4) if (d[i + 3]) fn(i);
                };
                if (paint && FILE[k]) {
                    const m = this.masks[k] || (this.masks[k] = mask(p.w, p.h));
                    for (let n = 0, i = 0; n < m.length; n++, i += 4) if (m[n] && d[i + 3]) repaint(d, i, paint, m[n]);
                }
                if (seats && FILE[k]) each(CABIN, (i) => { if (!inside(b, i >> 2, p.w)) reseat(d, i, seats); });
                if (lights) (FILE[k] ? LAMPS : [[0, 0, 1, 1]]).forEach((q) => each(q, (i) => relight(d, i, lights)));
                d = new Uint8Array(d.buffer);
            }
            this.set(ID[k], p.w, p.h, d);
        });
    }
    /** The soft light in the theme's colour. */
    lights(t) {
        // (Power's two alarms, effects.js: the same soft light in red and in amber, once)
        if (!this.lit) { this.set(ID.hot, 128, 128, softLight(128, [255, 30, 16], 1.5)); this.set(ID.amber, 96, 96, softLight(96, [255, 170, 0], 2.4)); }
        if (t.light === this.lit) return;
        this.lit = t.light;
        const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
        this.set(ID.light, LIGHT, LIGHT, softLight(LIGHT, rgb(t.light), 2.2));
    }
}

module.exports = { Pictures, readPng, softLight, ID };

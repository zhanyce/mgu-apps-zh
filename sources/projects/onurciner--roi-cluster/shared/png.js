'use strict';
/**
 * png.js - a small PNG decoder for the car's own COVER_FILE.
 *
 * BMW's media service can name a JPEG or a PNG as the cover. The online services hand JPEGs to covers.js, so this
 * decoder only has to cover the PNGs a phone sends: non-interlaced, 1/2/4/8/16-bit greyscale, RGB, palette,
 * greyscale+alpha or RGBA. It returns 8-bit RGBA as { width, height, data }, the same shape jpeg-js gives.
 *
 * No external code. Node 8 (the car's 8.16.2): zlib and Buffer only.
 */
const zlib = require('zlib');

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PIXELS = 16 * 1024 * 1024;

function paeth(a, b, c) {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decode(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.slice(0, 8).equals(SIG)) throw new Error('not a PNG');
    let pos = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
    let palette = null, alpha = null;
    const idat = [];
    while (pos + 12 <= buf.length) {
        const len = buf.readUInt32BE(pos), name = buf.toString('ascii', pos + 4, pos + 8);
        if (len > buf.length - pos - 12) throw new Error('truncated PNG');
        const data = buf.slice(pos + 8, pos + 8 + len);
        if (name === 'IHDR') {
            if (len !== 13) throw new Error('bad PNG header');
            width = data.readUInt32BE(0); height = data.readUInt32BE(4);
            depth = data[8]; type = data[9];
            if (data[10] !== 0 || data[11] !== 0) throw new Error('unsupported PNG compression');
            interlace = data[12];
        } else if (name === 'PLTE') palette = data;
        else if (name === 'tRNS') alpha = data;
        else if (name === 'IDAT') idat.push(data);
        else if (name === 'IEND') break;
        pos += 12 + len;
    }
    if (!width || !height) throw new Error('PNG has no size');
    if (width * height > MAX_PIXELS) throw new Error('PNG is too large');
    if (interlace !== 0) throw new Error('interlaced PNG');
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (!channels) throw new Error('unsupported PNG colour type');
    if ([1, 2, 4, 8, 16].indexOf(depth) < 0 || (![0, 3].includes(type) && depth < 8)) throw new Error('unsupported PNG depth');
    if (type === 3 && (!palette || palette.length < 3)) throw new Error('PNG palette missing');
    if (!idat.length) throw new Error('PNG has no pixels');

    const stride = Math.ceil(width * channels * depth / 8), bpp = Math.max(1, Math.ceil(channels * depth / 8));
    const raw = zlib.inflateSync(Buffer.concat(idat));
    if (raw.length < (stride + 1) * height) throw new Error('truncated PNG pixels');
    const rows = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, out = y * stride, up = out - stride;
        for (let i = 0; i < stride; i++) {
            const x = raw[src + i], left = i >= bpp ? rows[out + i - bpp] : 0, above = y ? rows[up + i] : 0;
            const corner = y && i >= bpp ? rows[up + i - bpp] : 0;
            let v;
            if (filter === 0) v = x;
            else if (filter === 1) v = x + left;
            else if (filter === 2) v = x + above;
            else if (filter === 3) v = x + ((left + above) >> 1);
            else if (filter === 4) v = x + paeth(left, above, corner);
            else throw new Error('bad PNG filter ' + filter);
            rows[out + i] = v & 255;
        }
    }

    const max = (1 << depth) - 1, mask = depth < 8 ? max : 0;
    const sample = (row, index) => {
        if (depth === 8) return rows[row + index];
        if (depth === 16) return rows[row + index * 2];
        const bit = index * depth, byte = row + (bit >> 3), shift = 8 - depth - (bit & 7);
        return (rows[byte] >> shift) & mask;
    };
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        const row = y * stride;
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 4, i = x * channels;
            if (type === 0) {
                const g = sample(row, i);
                data[o] = data[o + 1] = data[o + 2] = g; data[o + 3] = 255;
            } else if (type === 2) {
                data[o] = sample(row, i); data[o + 1] = sample(row, i + 1); data[o + 2] = sample(row, i + 2); data[o + 3] = 255;
            } else if (type === 3) {
                const n = sample(row, i), p = n * 3;
                if (p + 2 >= palette.length) throw new Error('PNG palette index out of range');
                data[o] = palette[p]; data[o + 1] = palette[p + 1]; data[o + 2] = palette[p + 2];
                data[o + 3] = alpha && n < alpha.length ? alpha[n] : 255;
            } else if (type === 4) {
                const g = sample(row, i);
                data[o] = data[o + 1] = data[o + 2] = g; data[o + 3] = sample(row, i + 1);
            } else {
                data[o] = sample(row, i); data[o + 1] = sample(row, i + 1); data[o + 2] = sample(row, i + 2); data[o + 3] = sample(row, i + 3);
            }
        }
    }
    return { width: width, height: height, data: data };
}

module.exports = decode;

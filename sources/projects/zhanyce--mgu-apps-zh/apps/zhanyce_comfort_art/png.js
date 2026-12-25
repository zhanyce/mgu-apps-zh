// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aref
// 适配车机动态封面。按 IHDR 限制解压输出，拒绝超长和不完整的图像。
'use strict';

const zlib = require('zlib');

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a, b, c) {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function inflate(bytes, size) {
    return new Promise((resolve, reject) => {
        const stream = zlib.createInflate();
        const raw = Buffer.alloc(size);
        let filled = 0;
        stream.on('error', reject);
        stream.on('data', chunk => {
            if (filled + chunk.length > size) {
                stream.destroy();
                reject(new Error('PNG: oversized data'));
                return;
            }
            chunk.copy(raw, filled);
            filled += chunk.length;
        });
        stream.on('end', () => filled === size ? resolve(raw) : reject(new Error('PNG: incomplete data')));
        stream.end(bytes);
    });
}

async function decode(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.slice(0, 8).equals(SIG)) throw new Error('not a PNG');
    let o = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, pal = null, trns = null;
    const idat = [];
    let ended = false, chunks = 0;
    while (o + 12 <= buf.length) {
        const len = buf.readUInt32BE(o), kind = buf.toString('latin1', o + 4, o + 8), body = buf.slice(o + 8, o + 8 + len);
        if (o + 12 + len > buf.length || ++chunks > 2048) throw new Error('PNG: invalid chunk');
        if (kind === 'IHDR' && (o !== 8 || len !== 13)) throw new Error('PNG: invalid header');
        o += 12 + len;
        if (kind === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; type = body[9]; interlace = body[12]; }
        else if (kind === 'PLTE') pal = body;
        else if (kind === 'tRNS') trns = body;
        else if (kind === 'IDAT') idat.push(body);
        else if (kind === 'IEND') { ended = true; break; }
    }
    const ch = CHANNELS[type];
    if (!w || !h || w > 1600 || h > 1600 || w * h > 1600000 || !ended) throw new Error('PNG: bad size ' + w + 'x' + h);
    if (depth !== 8 || !ch || interlace) throw new Error('PNG: only 8-bit, non-interlaced images (type ' + type + ', depth ' + depth + ')');
    if (type === 3 && !pal) throw new Error('PNG: palette missing');
    const stride = w * ch;
    const raw = await inflate(Buffer.concat(idat), h * (stride + 1));
    if (raw.length < h * (stride + 1)) throw new Error('PNG: short image data');
    const px = Buffer.alloc(h * stride);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)], si = y * (stride + 1) + 1, di = y * stride, up = di - stride;
        if (f > 4) throw new Error('PNG: bad filter');
        for (let x = 0; x < stride; x++) {
            const a = x >= ch ? px[di + x - ch] : 0, b = y ? px[up + x] : 0, c = x >= ch && y ? px[up + x - ch] : 0;
            const r = raw[si + x];
            px[di + x] = (f === 0 ? r : f === 1 ? r + a : f === 2 ? r + b : f === 3 ? r + ((a + b) >> 1) : f === 4 ? r + paeth(a, b, c) : r) & 255;
        }
    }
    const out = new Uint8Array(w * h * 4);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) {
        const s = i * ch;
        if (type === 6) { out[j] = px[s]; out[j + 1] = px[s + 1]; out[j + 2] = px[s + 2]; out[j + 3] = px[s + 3]; }
        else if (type === 2) { out[j] = px[s]; out[j + 1] = px[s + 1]; out[j + 2] = px[s + 2]; out[j + 3] = 255; }
        else if (type === 3) { const k = px[s]; out[j] = pal[k * 3] || 0; out[j + 1] = pal[k * 3 + 1] || 0; out[j + 2] = pal[k * 3 + 2] || 0; out[j + 3] = trns && k < trns.length ? trns[k] : 255; }
        else if (type === 4) { out[j] = out[j + 1] = out[j + 2] = px[s]; out[j + 3] = px[s + 1]; }
        else { out[j] = out[j + 1] = out[j + 2] = px[s]; out[j + 3] = 255; }
    }
    return { w, h, data: out };
}

module.exports = { decode };

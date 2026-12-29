'use strict';
/**
 * The app's data folder hud/ (fonts, built-in layouts). The kit's build packs it into
 * hud.pack next to this file; kit/pack.js reads the pack, or the plain folder when there
 * is none (running from apps/ on the Mac). json(rel) returns {} for a missing file.
 *
 * pixels(p): the rows of a stored picture (hud/pics, hud/previews: { w, h, z[, f] }, z = base64 of the deflated
 * rows). f "left" means each byte was stored less the same byte of the pixel to its left (tools/pic_filter.py):
 * lossless, and it deflates about a fifth smaller, which keeps the app under the car's disk allowance (1.13.1).
 */
const path = require('path');
const zlib = require('zlib');

const data = require('./kit/pack').open(path.join(__dirname, 'hud'));
data.pixels = function (p) {
    const px = zlib.inflateSync(Buffer.from(p.z, 'base64'));
    if (p.f === 'left') {
        const bpp = Math.round(px.length / (p.w * p.h)) || 1, row = p.w * bpp;
        for (let o = 0; o + row <= px.length; o += row) {
            for (let i = o + bpp, e = o + row; i < e; i++) px[i] = px[i] + px[i - bpp];
        }
    }
    return px;
};
module.exports = data;

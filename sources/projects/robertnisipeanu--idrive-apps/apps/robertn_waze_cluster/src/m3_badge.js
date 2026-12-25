// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// BMW M_GmbH_Main_resources.ramres 的标准 M3 纹理。来源和像素布局见 assets/NOTICE.md。
const WIDTH = 198, HEIGHT = 88;
const SHA256 = 'fbe4649157445f5d90bedd77d10fc39e08936743f2911b0100232266390d0d76';
const STRIDE = WIDTH * 4;

function paeth(a, b, c) {
    const p = a + b - c;
    const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
}

function decode(png) {
    // 只接受随包校验过的 RGBA8 原图，单个 IDAT 紧跟 IHDR。
    if (crypto.createHash('sha256').update(png).digest('hex') !== SHA256) {
        throw new Error('M3 纹理校验失败');
    }
    const idat = 8 + 12 + 13; // PNG 签名、块头及 CRC、IHDR 数据
    const raw = zlib.inflateSync(png.slice(idat + 8, idat + 8 + png.readUInt32BE(idat)));
    const rgba = Buffer.alloc(STRIDE * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) {
        const row = y * (STRIDE + 1);
        const filter = raw[row];
        // RAMSES 纹理从底行开始存储。按仪表显示顺序写入，保留原始阴影和透明度。
        const dst = (HEIGHT - 1 - y) * STRIDE;
        for (let x = 0; x < STRIDE; x++) {
            const i = dst + x;
            const left = x >= 4 ? rgba[i - 4] : 0;
            const above = y ? rgba[i + STRIDE] : 0;
            let value = raw[row + 1 + x];
            if (filter === 1) value += left;
            if (filter === 2) value += above;
            if (filter === 4) value += paeth(left, above, y && x >= 4 ? rgba[i + STRIDE - 4] : 0);
            rgba[i] = value;
        }
    }
    return rgba;
}

let pixels;
function badgePixels() {
    if (!pixels) {
        // 车机上本模块位于 javascript/，源码测试时位于 src/。
        const base = path.join(__dirname, '..');
        const root = fs.existsSync(path.join(base, 'mgu-app.json')) ? path.join(base, 'package') : base;
        pixels = decode(fs.readFileSync(path.join(root, 'assets', 'KI_2D_MLogo_M3_MSPORT.png')));
    }
    return pixels;
}

module.exports = { WIDTH, HEIGHT, badgePixels };

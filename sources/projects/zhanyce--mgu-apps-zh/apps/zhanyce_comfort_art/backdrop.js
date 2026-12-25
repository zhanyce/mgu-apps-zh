// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// 坐标按 1920 × 720 的 ID7 M 仪表计算。渲染器双线性放大 2 倍，统一限制不透明度。
const RECT = { target: 'comfort_art', x: 1180, y: 100, w: 520, h: 480,
    iw: 260, ih: 240, sampling: 'bilinear', fps: 1 };
// 以原厂 134 × 134 小封面为参照，逐行限定在右侧转速表的内弧。
const left = [[105,1182],[118,1195],[131,1243],[141,1282],[154,1300],[186,1323],
    [220,1345],[278,1386],[315,1406],[340,1413],[362,1414],[389,1409],[423,1397],
    [482,1371],[546,1344],[577,1332]];
const right = [[105,1194],[112,1295],[121,1381],[135,1466],[154,1526],[181,1568],
    [216,1609],[251,1647],[282,1673],[310,1689],[338,1696],[358,1695],[386,1688],
    [425,1669],[464,1646],[502,1620],[531,1593],[548,1572],[558,1547],[565,1503],
    [572,1410],[577,1332]];

// 按到边线的垂直距离羽化，避免接近水平的弧线呈阶梯状。
function margin(points, x, y, direction) {
    for (let j = 1; j < points.length; j++) {
        const a = points[j - 1], b = points[j];
        if (y <= b[0]) {
            const slope = (b[1] - a[1]) / (b[0] - a[0]);
            return direction * (x - a[1] - slope * (y - a[0])) / Math.sqrt(1 + slope * slope);
        }
    }
    return 0;
}

function smooth(t) {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
}

function mask(x, y) {
    if (y <= 105 || y >= 577) return 0;
    const inside = Math.min(margin(left, x, y, 1), margin(right, x, y, -1), y - 105, 577 - y);
    if (inside <= 0) return 0;
    // 只在原厂小图内侧和进度条中心留空，避免沿小图外缘形成黑框。
    const cover = smooth((Math.max(Math.abs(x - 1419), Math.abs(y - 267)) - 61) / 7);
    const bar = smooth(Math.max(x - 1540, Math.abs(y - 516) - 3) / 5);
    // 文字区域连续过渡，右半部保留整张专辑的纹理。
    const text = smooth((y - 321) / 72) * smooth((555 - y) / 83) * smooth((1620 - x) / 104);
    return smooth(inside / 5) * cover * bar * (1 - 0.27 * text);
}

function backdrop(image, strength) {
    const { w, h, data } = image;
    const side = Math.min(w, h);
    const out = Buffer.alloc(RECT.iw * RECT.ih * 4);
    const gain = strength === 'soft' ? 0.64 : strength === 'strong' ? 1 : 0.94;
    const tone = strength === 'strong' ? 0.54 : 0.72;
    // 使用等比居中裁切和双线性采样，分别处理亮度与透明度。
    const scale = side / RECT.w;
    for (let row = 0; row < RECT.ih; row++) {
        const y = RECT.y + row * 2 + 1;
        const py = Math.max(0, (h - 1) / 2 + (y - 338) * scale);
        const y0 = Math.floor(py), dy = py - y0;
        const stride = y0 + 1 < h ? w * 4 : 0;
        for (let col = 0; col < RECT.iw; col++) {
            const x = RECT.x + col * 2 + 1;
            const alpha = gain * mask(x, y);
            if (alpha === 0) continue;
            const px = Math.max(0, (w - 1) / 2 + (x - 1440) * scale);
            const x0 = Math.floor(px), dx = px - x0;
            const i = 4 * (y0 * w + x0), j = x0 + 1 < w ? i + 4 : i;
            const o = 4 * (row * RECT.iw + col);
            for (let c = 0; c < 4; c++) {
                const a = data[i + c] * (1 - dx) + data[j + c] * dx;
                const b = data[i + stride + c] * (1 - dx) + data[j + stride + c] * dx;
                out[o + c] = Math.round(a * (1 - dy) + b * dy);
            }
            const luma = (54 * out[o] + 183 * out[o + 1] + 19 * out[o + 2]) / 256;
            const gray = 255 * Math.pow(luma / 255, tone);
            for (let c = 0; c < 3; c++) out[o + c] = Math.round(gray * 0.88 + out[o + c] * 0.12);
            out[o + 3] = Math.round(out[o + 3] * alpha);
        }
    }
    return out;
}

async function decode(bytes) {
    if (bytes[0] === 255 && bytes[1] === 216) {
        const jpeg = require('./jpeg-decoder');
        const img = jpeg(bytes, { useTArray: true, maxResolutionInMP: 2, maxMemoryUsageInMB: 24 });
        return { w: img.width, h: img.height, data: img.data };
    }
    return require('./png').decode(bytes);
}

module.exports = { RECT, mask, backdrop, decode };

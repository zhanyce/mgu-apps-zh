// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// 坐标按 1920 × 720 的 ID7 M 仪表计算。渲染器双线性放大 2 倍，统一限制不透明度。
const RECT = { target: 'comfort_art', x: 1180, y: 100, w: 520, h: 480,
    iw: 260, ih: 240, sampling: 'bilinear', fps: 1 };
const left = [[100,1180],[119,1276],[156,1334],[221,1382],[292,1422],[322,1428],
    [350,1420],[410,1392],[490,1355],[572,1320]];
const right = [[100,1240],[116,1440],[139,1510],[183,1576],[236,1635],[300,1674],
    [330,1682],[361,1677],[421,1652],[480,1614],[538,1560],[562,1500],[572,1320]];

function edge(points, y) {
    for (let j = 1; j < points.length; j++) {
        const a = points[j - 1], b = points[j];
        if (y <= b[0]) return a[1] + (b[1] - a[1]) * (y - a[0]) / (b[0] - a[0]);
    }
    return points[points.length - 1][1];
}

function ramp(t) {
    return Math.min(1, Math.max(0, t));
}

function mask(x, y) {
    if (y <= 100 || y >= 572) return 0;
    const bounds = ramp((x - edge(left, y)) / 20) * ramp((edge(right, y) - x) / 10)
        * ramp((y - 100) / 18) * ramp((572 - y) / 14);
    // 在原厂小封面和进度条的位置完全透明。文字与表盘刻度周围只留很淡的底色。
    const cover = ramp(Math.max(1344 - x, x - 1546, 176 - y, y - 350) / 14);
    const strip = ramp(Math.max(x - 1596, 486 - y, y - 534) / 14);
    const text = ramp(Math.max(x - 1568, 350 - y, y - 492) / 32);
    const dial = ramp(Math.min(1636 - x - Math.abs(y - 330) * 0.18, y - 118, 562 - y) / 35);
    return bounds * cover * strip * (0.24 + 0.76 * text) * (0.36 + 0.64 * dial);
}

function backdrop(image, strength) {
    const { w, h, data } = image;
    const side = Math.min(w, h);
    const out = Buffer.alloc(RECT.iw * RECT.ih * 4);
    const gain = strength === 'soft' ? 0.52 : strength === 'strong' ? 1 : 0.78;
    for (let row = 0; row < RECT.ih; row++) {
        const y = RECT.y + row * 2 + 1;
        const py = Math.floor((h - side) / 2 + side * (row + 0.5) / RECT.ih);
        for (let col = 0; col < RECT.iw; col++) {
            const x = RECT.x + col * 2 + 1;
            const alpha = gain * mask(x, y);
            if (alpha === 0) continue;
            const px = Math.floor((w - side) / 2 + side * (col + 0.5) / RECT.iw);
            const i = 4 * (py * w + px), o = 4 * (row * RECT.iw + col);
            const luma = (54 * data[i] + 183 * data[i + 1] + 19 * data[i + 2]) / 256;
            for (let c = 0; c < 3; c++) out[o + c] = Math.round(luma * 0.68 + data[i + c] * 0.32);
            out[o + 3] = Math.round(data[i + 3] * alpha);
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

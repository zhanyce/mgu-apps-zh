// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// 按图形轮廓逐行填色。透明留边和深色描边让徽标在日间地图上也能看清。
const WIDTH = 160, HEIGHT = 36;
const SHAPES = [
    [[52, 169, 230], [2, 34, 17, 2, 31, 2, 16, 34]],
    [[25, 65, 159], [16, 34, 31, 2, 45, 2, 30, 34]],
    [[226, 29, 51], [30, 34, 45, 2, 59, 2, 44, 34]],
    [[230, 232, 237], [44, 34, 59, 2, 76, 2, 78, 17, 90, 2, 104, 2, 104, 34,
        90, 34, 90, 21, 79, 34, 67, 34, 65, 21, 59, 34]],
    [[230, 232, 237], [110, 2, 155, 2, 158, 5, 158, 15, 154, 18, 158, 21, 158, 31,
        155, 34, 110, 34, 110, 26, 144, 26, 144, 22, 119, 22, 119, 14, 144, 14, 144, 10, 110, 10]]
];

let pixels;
function badgePixels() {
    if (pixels) return pixels;
    const rgba = Buffer.alloc(WIDTH * HEIGHT * 4);
    // 每行采样四次，用左右交点的覆盖长度做抗锯齿。颜色按常规 RGBA 存储。
    for (let y = 0; y < HEIGHT; y++) {
        const row = new Float32Array(WIDTH * 4);
        const light = 0.82 + 0.32 * (1 - y / HEIGHT) - (y >= HEIGHT / 2 ? 0.12 : 0);
        for (let dy = 0.125; dy < 1; dy += 0.25) {
            const scan = y + dy;
            SHAPES.forEach(([colour, points]) => {
                const xs = [];
                for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
                    const a = points[j + 1], b = points[i + 1];
                    if ((a > scan) !== (b > scan)) {
                        xs.push(points[j] + (points[i] - points[j]) * (scan - a) / (b - a));
                    }
                }
                xs.sort((a, b) => a - b);
                for (let i = 0; i < xs.length; i += 2) {
                    for (let x = Math.floor(xs[i]); x < xs[i + 1]; x++) {
                        const coverage = (Math.min(x + 1, xs[i + 1]) - Math.max(x, xs[i])) / 4;
                        for (let c = 0; c < 3; c++) row[x * 4 + c] += colour[c] * light * coverage;
                        row[x * 4 + 3] += coverage;
                    }
                }
            });
        }
        for (let x = 0; x < WIDTH; x++) {
            const at = (y * WIDTH + x) * 4, alpha = row[x * 4 + 3];
            if (!alpha) continue;
            for (let c = 0; c < 3; c++) rgba[at + c] = Math.min(255, Math.round(row[x * 4 + c] / alpha));
            rgba[at + 3] = Math.round(255 * alpha);
        }
    }
    for (let y = 1; y < HEIGHT - 1; y++) {
        for (let x = 1; x < WIDTH - 1; x++) {
            const a = (y * WIDTH + x) * 4 + 3;
            if (!rgba[a] && Math.max(rgba[a - 4], rgba[a + 4], rgba[a - WIDTH * 4], rgba[a + WIDTH * 4]) > 180) {
                rgba[a] = 140;
            }
        }
    }
    pixels = rgba;
    return pixels;
}

module.exports = { WIDTH, HEIGHT, badgePixels };

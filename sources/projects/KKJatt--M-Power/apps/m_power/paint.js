'use strict';
/**
 * paint.js - which parts of the car's picture are painted metal, and giving them another colour.
 *
 * The outlines are measured on the finished car picture at 1590 x 1044; carbon (roof, mirrors, splitter), grille, lamps,
 * glass, emblem, vents and tires are outside them. The picture's own light and shade stay: only the colour changes.
 * (Only for the picture in art/: another car needs outlines of its own, or has none and keeps its colour.)
 */
const W = 1590, H = 1044;
const PAINT = [
    // hood, fenders and bumper
    [[255, 290], [300, 288], [500, 282], [700, 279], [900, 279], [1060, 283], [1150, 284], [1290, 291], [1330, 291], [1355, 301], [1383, 319], [1460, 345], [1590, 430], [1590, 640],
        [1578, 655], [1573, 720], [1562, 790], [1549, 845], [1541, 881], [1518, 883], [1516, 889], [1484, 889], [1400, 907], [1338, 919], [1350, 897], [1368, 884], [1384, 866], [1386, 850], [1370, 806], [1340, 746], [1311, 700],
        [1312, 736], [1122, 747], [1128, 700], [1134, 650], [1132, 600], [1120, 560], [1105, 530], [1085, 500], [1062, 481], [1040, 475], [870, 477], [848, 486], [833, 505], [822, 525], [815, 560], [813, 600], [813, 878],
        [779, 878], [779, 650], [778, 575], [770, 542], [755, 512], [735, 486], [712, 476], [560, 476], [535, 481], [508, 502], [489, 530], [471, 570], [462, 600], [458, 640], [463, 695], [474, 746],
        [280, 736], [284, 700], [254, 765], [225, 815], [209, 847], [214, 868], [240, 888], [258, 916], [180, 907], [107, 889], [80, 889], [74, 881], [50, 881], [46, 850], [36, 800], [27, 750], [20, 700], [14, 655], [0, 640],
        [0, 430], [100, 375], [190, 330], [212, 318], [230, 306]],
    // the pillars beside the windshield
    [[252, 291], [251, 268], [270, 205], [300, 155], [338, 104], [385, 52], [430, 22], [455, 12], [432, 35], [405, 58], [370, 110], [318, 215], [281, 291]],
    [[1143, 12], [1165, 18], [1207, 48], [1252, 98], [1282, 148], [1311, 198], [1327, 228], [1340, 256], [1354, 284], [1352, 292], [1310, 292], [1290, 250], [1265, 200], [1240, 160], [1203, 105], [1174, 60], [1158, 35]],
];
const HOLES = [
    // lamps
    [[59, 467], [96, 446], [125, 444], [170, 450], [300, 477], [440, 504], [458, 511], [464, 525], [463, 540], [451, 558], [420, 580], [400, 587], [340, 585], [250, 577], [150, 566], [108, 558], [86, 540], [70, 505]],
    [[1534, 468], [1500, 449], [1480, 444], [1455, 445], [1420, 450], [1300, 477], [1150, 506], [1136, 514], [1129, 527], [1131, 545], [1150, 563], [1180, 582], [1200, 587], [1300, 581], [1400, 572], [1470, 562], [1502, 550], [1522, 520], [1532, 490]],
    // the vents at the bumper's ends
    [[86, 660], [104, 678], [119, 704], [119, 730], [113, 780], [108, 890], [78, 890], [75, 780], [78, 700]],
    [[1505, 660], [1489, 678], [1474, 704], [1473, 730], [1478, 780], [1484, 890], [1517, 890], [1518, 780], [1514, 700]],
];
const round = (cx, cy, rx, ry) => { const p = []; for (let i = 0; i < 40; i++) p.push([cx + rx * Math.cos(i * Math.PI / 20), cy + ry * Math.sin(i * Math.PI / 20)]); return p; };
HOLES.push(round(796, 467, 41, 26), round(797, 648, 17, 17));           // emblem, camera

const FINE = 4;
/** How much of each pixel of a w x h picture lies in these outlines, 0..FINE * 255 added into out by sign. */
function fill(out, w, h, polys, sign) {
    polys.forEach((poly) => {
        const n = poly.length, sx = w / W, sy = h / H;
        for (let row = 0; row < h * FINE; row++) {
            const y = (row + 0.5) / FINE / sy, cuts = [];
            for (let i = 0; i < n; i++) {
                const a = poly[i], b = poly[(i + 1) % n];
                if ((a[1] <= y) !== (b[1] <= y)) cuts.push((a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) * sx);
            }
            cuts.sort((a, b) => a - b);
            const o = Math.floor(row / FINE) * w;
            for (let i = 0; i + 1 < cuts.length; i += 2) {
                const x0 = Math.max(0, cuts[i]), x1 = Math.min(w, cuts[i + 1]);
                for (let x = Math.floor(x0); x < x1; x++) out[o + x] += sign * 255 * (Math.min(x + 1, x1) - Math.max(x, x0));
            }
        }
    });
}
/** The painted share of each pixel, 0..255, for a picture w x h. */
function mask(w, h) {
    const m = new Float32Array(w * h), out = new Uint8Array(w * h);
    fill(m, w, h, PAINT, 1); fill(m, w, h, HOLES, -1);
    for (let i = 0; i < m.length; i++) out[i] = Math.max(0, Math.min(255, m[i] / FINE));
    return out;
}

/**
 * One pixel (premultiplied, at d[i]) of the photo's black paint in the colour c [r, g, b], share 0..255. How light a black
 * panel is says how much light falls on it: the colour gets that much, and past it the light's own white reflection.
 * A light colour shows less of a panel's shade than a dark one (even: colour's lightness 0..1), or white would look like chrome.
 */
const LIT = new Float32Array(256), SHINE = new Float32Array(256);
for (let v = 0; v < 256; v++) { LIT[v] = Math.min(1.08, 1.12 * Math.pow(v / 75, 0.62)); SHINE[v] = 0.72 * Math.pow(Math.max(0, v - 62) / 193, 1.15); }
function repaint(d, i, c, share) {
    const a = d[i + 3], even = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255, v = Math.min(255, Math.round((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) * 255 / a)), l = LIT[v] > 1 ? LIT[v] : LIT[v] + (Math.sqrt(LIT[v]) - LIT[v]) * even * 1.15, s = SHINE[v], w = share / 255;
    for (let k = 0; k < 3; k++) { const x = Math.min(255, c[k] * l), to = (x + (255 - x) * s) * a / 255; d[i + k] += (to - d[i + k]) * w; }
}

module.exports = { mask, repaint };

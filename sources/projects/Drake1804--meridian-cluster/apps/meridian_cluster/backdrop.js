'use strict';
/* backdrop.js - the song's cover as the picture behind the music, for the time without a map: the middle of the cover, as
 * wide as the map's window, slightly blurred. Bright covers are dimmed, and their brightest places more than the rest: it
 * must not glare at night, and the lines of text on it stay readable.
 *
 *   backdrop(picture)    picture: what jpeg.decode gives; back come W x H pixels, RGBA. The cluster pulls them up eightfold */
const W = 204, H = 82;
const BLUR = 2, TIMES = 3;                                   // three times the average of 2 pixels to each side: about 20 px on the cluster
const LIGHT = 0.42, MOST = 1.1, TOP = 0.54, COLOR = 1.3;     // light on average and at most, how far a dark cover is lifted, how much color is added

/* one blur along the lines: n pixels each, step apart, the next line jump further */
function blur(from, to, n, step, lines, jump) {
  const all = 2 * BLUR + 1;
  for (let l = 0; l < lines; l++) {
    for (let c = 0; c < 3; c++) {
      const a = l * jump + c, z = a + (n - 1) * step; let sum = from[a] * (BLUR + 1);
      for (let i = 1; i <= BLUR; i++) sum += from[a + i * step];
      for (let i = 0, at = a; i < n; i++, at += step) {
        to[at] = sum / all;
        sum += from[Math.min(z, at + (BLUR + 1) * step)] - from[Math.max(a, at - BLUR * step)];
      }
    }
  }
}

function backdrop(picture) {
  const src = picture.data, sw = picture.width, sh = picture.height, n = Math.min(sw, sh), f = n / W;      // the phone sends some covers with black bars: only the square in the middle counts
  const ox = (sw - n) / 2, oy = (sh - H * f) / 2, k = Math.max(1, Math.min(8, Math.ceil(f)));
  let a = new Float32Array(W * H * 3), b = new Float32Array(W * H * 3), light = 0;
  for (let y = 0, o = 0; y < H; y++) {
    for (let x = 0; x < W; x++, o += 3) {
      let r = 0, g = 0, u = 0;
      for (let j = 0; j < k; j++) {
        const row = Math.max(0, Math.min(sh - 1, Math.floor(oy + (y + (j + 0.5) / k) * f))) * sw;
        for (let i = 0; i < k; i++) { const p = (row + Math.min(sw - 1, Math.floor(ox + (x + (i + 0.5) / k) * f))) * 4; r += src[p]; g += src[p + 1]; u += src[p + 2]; }
      }
      a[o] = r / k / k; a[o + 1] = g / k / k; a[o + 2] = u / k / k; light += a[o] * 0.2126 + a[o + 1] * 0.7152 + a[o + 2] * 0.0722;
    }
  }
  for (let i = 0; i < TIMES; i++) { blur(a, b, W, 3, H, W * 3); blur(b, a, H, W * 3, W, 3); }
  const all = Math.min(MOST, LIGHT / Math.max(0.01, light / (W * H * 255))), out = Buffer.alloc(W * H * 4, 255);
  for (let i = 0, o = 0; i < W * H; i++, o += 3) {
    const y = a[o] * 0.2126 + a[o + 1] * 0.7152 + a[o + 2] * 0.0722, v = y / 255 * all, dim = v < 0.001 ? all : all * TOP * (1 - Math.exp(-v / TOP)) / v;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round((y + (a[o + c] - y) * COLOR) * dim)));
  }
  return out;
}

module.exports = { backdrop, W, H };

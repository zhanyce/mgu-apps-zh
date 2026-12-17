'use strict';
/**
 * thumbs.js - the pictures of the bundled themes in the Themes tab.
 *
 * tools/build/build-mgu-themes.ts draws every bundled theme with the theme engine at a calm drive,
 * small (theme-compiler thumbnail.ts), and writes it as thumb_<theme>.wad: "IDT1", width and
 * height (u16 LE), the number of colours n (u8, 0 is 256), n x RGB, then each pixel's colour
 * index, row by row, deflated. Where the Store's renderer draws the page it takes no pixel
 * images, so a picture is drawn as boxes of one colour: the commonest colour once under it all,
 * then each run of another colour along a row, merged with the same run in the rows under it.
 * A theme without a picture (one from USB or the store, or a file that is missing or damaged)
 * shows its sketch instead (page.js drawPreview).
 *
 * Node 8: CommonJS, ES2017, builtins only.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAGIC = 'IDT1';

/** A thumbnail file's contents: { w, h, colours: [[r, g, b, 255]], index: Buffer }. Throws if bad. */
function decode(buf) {
  if (!buf || buf.length < 9 || buf.toString('latin1', 0, 4) !== MAGIC)
    throw new Error('not a thumbnail');
  const w = buf.readUInt16LE(4);
  const h = buf.readUInt16LE(6);
  const n = buf[8] || 256;
  if (!w || !h || buf.length < 9 + n * 3) throw new Error('thumbnail cut short');
  const colours = [];
  for (let i = 0; i < n; i++) {
    const o = 9 + i * 3;
    colours.push([buf[o], buf[o + 1], buf[o + 2], 255]);
  }
  const index = zlib.inflateSync(buf.slice(9 + n * 3));
  if (index.length !== w * h) throw new Error('thumbnail of the wrong size');
  for (let i = 0; i < index.length; i++)
    if (index[i] >= n) throw new Error('thumbnail with an unknown colour');
  return { w, h, colours, index };
}

/**
 * The boxes that draw a picture: { w, h, under (colour of the whole), boxes: [x, y, w, h, colour] }
 * in picture pixels.
 */
function boxesOf(t) {
  const count = new Array(t.colours.length).fill(0);
  for (let i = 0; i < t.index.length; i++) count[t.index[i]]++;
  let under = 0;
  count.forEach((c, i) => {
    if (c > count[under]) under = i;
  });
  const boxes = [];
  let open = {};
  for (let y = 0; y < t.h; y++) {
    const next = {};
    let x = 0;
    while (x < t.w) {
      const c = t.index[y * t.w + x];
      let e = x + 1;
      while (e < t.w && t.index[y * t.w + e] === c) e++;
      if (c !== under) {
        const key = x + ',' + e + ',' + c;
        const b = open[key];
        if (b) {
          b[3]++;
          next[key] = b;
        } else {
          const nb = [x, y, e - x, 1, c];
          boxes.push(nb);
          next[key] = nb;
        }
      }
      x = e;
    }
    open = next;
  }
  return { w: t.w, h: t.h, colours: t.colours, under, boxes };
}

/**
 * The pictures of a folder's themes, read when first asked for. get(file) gives the boxes of
 * thumb file `file`, or null when there is none or it can't be read (logged once).
 */
function library(dir, log) {
  const cache = {};
  return {
    get(file) {
      if (!file) return null;
      if (!Object.prototype.hasOwnProperty.call(cache, file)) {
        try {
          cache[file] = boxesOf(decode(fs.readFileSync(path.join(dir, file))));
          cache[file].key = file;
        } catch (e) {
          if (log) log.warn('picture ' + file + ': ' + e.message + '; its sketch shows instead');
          cache[file] = null;
        }
      }
      return cache[file];
    },
  };
}

/**
 * Draw picture `t` (boxesOf) w wide with its top-left at x, y, on whole pixels so neighbours
 * leave no seam. Returns its height.
 */
function draw(cv, t, x, y, w) {
  const k = w / t.w;
  const h = Math.round(t.h * k);
  cv.fillRect(x, y, w, h, t.colours[t.under]);
  for (let i = 0; i < t.boxes.length; i++) {
    const b = t.boxes[i];
    const x0 = Math.floor(x + b[0] * k);
    const y0 = Math.floor(y + b[1] * k);
    cv.fillRect(
      x0,
      y0,
      Math.ceil(x + (b[0] + b[2]) * k) - x0,
      Math.ceil(y + (b[1] + b[3]) * k) - y0,
      t.colours[b[4]],
    );
  }
  return h;
}

module.exports = { MAGIC, decode, boxesOf, library, draw };

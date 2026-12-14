#!/usr/bin/env node
/**
 * Renders one frame of the wrapper to a PNG without a head unit.
 *
 * There is no mgu-render here, so this walks the same draw ops the app sends
 * over the socket (CLEAR, RECT, RRECT, RSTROKE, CARD, GLYPHS) and rasterises
 * them into an RGBA buffer — enough to see the layout, the text and the
 * colours the car would show. It is a review tool, not a renderer: no
 * gradients on text, no anti-aliasing, no clipping.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const screen = require("../src/screen.js");
const font = require("../src/font.js");
const { Ops } = require("../src/render.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

/* ------------------------------ raster ------------------------------ */

class Canvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  blend(x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || a <= 0) return;
    const at = ((y * this.width) + x) * 4;
    const src = a / 255;
    this.data[at] = (r * src) + (this.data[at] * (1 - src));
    this.data[at + 1] = (g * src) + (this.data[at + 1] * (1 - src));
    this.data[at + 2] = (b * src) + (this.data[at + 2] * (1 - src));
    this.data[at + 3] = Math.max(this.data[at + 3], a);
  }

  fill(colour, inside) {
    const r = (colour >>> 24) & 0xff;
    const g = (colour >>> 16) & 0xff;
    const b = (colour >>> 8) & 0xff;
    const a = colour & 0xff;
    const [x0, y0, x1, y1] = this._bounds;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.height, Math.ceil(y1)); y += 1) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.width, Math.ceil(x1)); x += 1) {
        if (inside(x + 0.5, y + 0.5)) this.blend(x, y, r, g, b, a);
      }
    }
  }

  rect(x, y, w, h, colour) {
    this._bounds = [x, y, x + w, y + h];
    this.fill(colour, () => true);
  }

  roundedRect(x, y, w, h, radius, colour) {
    const r = Math.min(radius, w / 2, h / 2);
    this._bounds = [x, y, x + w, y + h];
    this.fill(colour, (px, py) => {
      const cx = Math.min(Math.max(px, x + r), x + w - r);
      const cy = Math.min(Math.max(py, y + r), y + h - r);
      const dx = px - cx;
      const dy = py - cy;
      return (dx * dx) + (dy * dy) <= r * r;
    });
  }

  roundedStroke(x, y, w, h, radius, lineWidth, colour) {
    const r = Math.min(radius, w / 2, h / 2);
    this._bounds = [x - lineWidth, y - lineWidth, x + w + lineWidth, y + h + lineWidth];
    const inner = 1.5;
    this.fill(colour, (px, py) => {
      const outside = !insideRounded(px, py, x, y, w, h, r);
      const insideInner = insideRounded(px, py, x + lineWidth, y + lineWidth, w - (lineWidth * 2), h - (lineWidth * 2), Math.max(0, r - lineWidth));
      return !outside && !insideInner && insideRounded(px, py, x - inner, y - inner, w + (inner * 2), h + (inner * 2), r + inner);
    });
  }

  card(x, y, w, h, radius, stops) {
    const r = Math.min(radius, w / 2, h / 2);
    const layers = 64; // the gradient, banded
    for (let step = 0; step < layers; step += 1) {
      const t = step / (layers - 1);
      const colour = sample(stops, t);
      const bandTop = y + ((h * step) / layers);
      const bandBottom = y + ((h * (step + 1)) / layers);
      this._bounds = [x, bandTop, x + w, bandBottom];
      this.fill(colour, (px, py) => insideRounded(px, py, x, y, w, h, r));
    }
  }

  glyph(atlas, colour, cell) {
    const r = (colour >>> 24) & 0xff;
    const g = (colour >>> 16) & 0xff;
    const b = (colour >>> 8) & 0xff;
    const a = colour & 0xff;
    const scaleX = cell.w / (cell.u1 - cell.u0);
    const scaleY = cell.h / (cell.v1 - cell.v0);
    for (let py = 0; py < cell.h; py += 1) {
      for (let px = 0; px < cell.w; px += 1) {
        const u = Math.floor(cell.u0 + (px / scaleX));
        const v = Math.floor(cell.v0 + (py / scaleY));
        const coverage = atlas.alpha[(v * atlas.width) + u] || 0;
        this.blend(Math.round(cell.x + px), Math.round(cell.y + py), r, g, b, (a * coverage) / 255);
      }
    }
  }
}

function insideRounded(px, py, x, y, w, h, r) {
  if (w <= 0 || h <= 0) return false;
  const radius = Math.min(r, w / 2, h / 2);
  const cx = Math.min(Math.max(px, x + radius), x + w - radius);
  const cy = Math.min(Math.max(py, y + radius), y + h - radius);
  const dx = px - cx;
  const dy = py - cy;
  return (dx * dx) + (dy * dy) <= radius * radius;
}

function sample(stops, t) {
  if (!stops.length) return 0;
  if (stops.length === 1) return stops[0].colour;
  for (let i = 1; i < stops.length; i += 1) {
    const previous = stops[i - 1];
    const next = stops[i];
    if (t <= next.at) {
      const span = next.at - previous.at || 1;
      const k = (t - previous.at) / span;
      return mix(previous.colour, next.colour, k);
    }
  }
  return stops[stops.length - 1].colour;
}

function mix(a, b, t) {
  const channel = (colour, shift) => (colour >>> shift) & 0xff;
  const out = [24, 16, 8, 0].reduce((acc, shift) => {
    const value = Math.round(channel(a, shift) + ((channel(b, shift) - channel(a, shift)) * t));
    return acc | (value << shift);
  }, 0);
  return out >>> 0;
}

/* ------------------------------ playback ------------------------------ */

function render(frameOps, width, height, atlas) {
  const canvas = new Canvas(width, height);
  const buffer = frameOps;
  let at = 0;
  const u32 = () => {
    const value = buffer.readUInt32LE(at);
    at += 4;
    return value >>> 0;
  };
  const f32 = () => {
    const value = buffer.readFloatLE(at);
    at += 4;
    return value;
  };

  while (at + 4 <= buffer.length) {
    const op = u32();
    switch (op) {
      case 1: {
        const colour = u32();
        canvas.rect(0, 0, width, height, colour);
        break;
      }
      case 2: {
        const x = f32(), y = f32(), w = f32(), h = f32();
        canvas.rect(x, y, w, h, u32());
        break;
      }
      case 4: {
        const x = f32(), y = f32(), w = f32(), h = f32(), r = f32();
        canvas.roundedRect(x, y, w, h, r, u32());
        break;
      }
      case 5: {
        const x = f32(), y = f32(), w = f32(), h = f32(), r = f32(), lw = f32();
        canvas.roundedStroke(x, y, w, h, r, lw, u32());
        break;
      }
      case 6: {
        const x = f32(), y = f32(), w = f32(), h = f32(), r = f32();
        const stops = [];
        const count = u32();
        for (let i = 0; i < count; i += 1) stops.push({ at: f32(), colour: u32() });
        canvas.card(x, y, w, h, r, stops);
        break;
      }
      case 11: {
        u32();
        const colour = u32();
        const count = u32();
        for (let i = 0; i < count; i += 1) {
          canvas.glyph(atlas, colour, {
            x: f32(), y: f32(), w: f32(), h: f32(),
            u0: f32(), v0: f32(), u1: f32(), v1: f32()
          });
        }
        break;
      }
      case 13: { f32(); f32(); f32(); f32(); break; }
      case 14: break;
      case 16: { f32(); break; }
      default:
        throw new Error(`preview cannot draw op ${op}`);
    }
  }
  return canvas;
}

/* ------------------------------ PNG ------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rgba.copy(raw, (y * (stride + 1)) + 1, y * stride, (y * stride) + stride);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/* ------------------------------ main ------------------------------ */

const width = 1440;
const height = 540;
const atlas = font.buildAtlas();

/* The same model the app browses with, so the picture is not a mock-up. */
const Library = require("../src/library.js");
const cartridges = [
  { title: "BALLOON FIGHT", file: "/media/usb0/NES/BALLOON FIGHT.nes", meta: "40 KB · NROM" },
  { title: "BATTLE CITY", file: "/media/usb0/NES/BATTLE CITY.nes", meta: "24 KB · NROM" },
  { title: "CASTLEVANIA", file: "/media/usb0/NES/CASTLEVANIA.nes", meta: "128 KB · CNROM" },
  { title: "CONTRA", file: "/media/usb0/NES/CONTRA.nes", meta: "128 KB · UXROM" },
  { title: "EXCITEBIKE", file: "/media/usb0/NES/EXCITEBIKE.nes", meta: "40 KB · NROM" },
  { title: "ICE CLIMBER", file: "/media/usb0/NES/ICE CLIMBER.nes", meta: "24 KB · NROM" },
  { title: "MEGA MAN 2", file: "/media/usb0/NES/MEGA MAN 2.nes", meta: "256 KB · MMC1" },
  { title: "METROID", file: "/media/usb0/NES/METROID.nes", meta: "128 KB · UXROM" },
  { title: "PARKED PROTO", file: "/media/usb0/NES/PARKED PROTO.nes", meta: "40 KB · NROM" },
  { title: "SUPER MARIO BROS", file: "/media/usb0/NES/SUPER MARIO BROS.nes", meta: "40 KB · NROM" },
  { title: "ZELDA", file: "/media/usb0/NES/ZELDA.nes", meta: "128 KB · MMC1" }
];

const draw = (library, file) => {
  const ops = new Ops();
  screen.draw(ops, {
    width,
    height,
    atlas,
    parked: true,
    controller: "CONTROLLER",
    fps: 30,
    audio: "SOUND",
    library: library.view()
  });
  const canvas = render(ops.bytes(), width, height, atlas);
  const out = path.join(root, "artifacts", file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, encodePng(width, height, Buffer.from(canvas.data.buffer)));
  console.log(`wrote ${path.relative(root, out)} — ${width}x${height}, ${ops.ops} draw commands`);
};

const browsing = new Library({ items: cartridges, rows: 5 });
browsing.select(2);
draw(browsing, "oap-wrapper.png");

const searching = new Library({ items: cartridges, rows: 5 });
searching.openKeyboard();
searching.setQuery("MARIO");
draw(searching, "oap-search.png");

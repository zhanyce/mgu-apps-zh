'use strict';

/*
 * A small client for mgu-render, written from `native/mgu-render/PROTOCOL.md`
 * in MGU Store. It speaks the native dialect (`mgu-render/1`) and falls back
 * to the legacy framing when an older renderer answers READY alone.
 *
 * Every message is `u32 type`, `u32 length`, `length` payload bytes, little
 * endian. Frames carry draw ops (op `u32`, then f32 coordinates and u32
 * 0xRRGGBBAA colours).
 */

const net = require("net");
const { EventEmitter } = require("events");

const TYPE = {
  HELLO: 1,
  PLACE: 2,
  SHOW: 3,
  ATLAS: 4,
  LAYER: 6,
  FRAME: 7,
  X_MODE: 0x4d520001,
  X_GRAB: 0x4d520002,
  X_PIXMAP: 0x4d520003,
  X_PIXELS: 0x4d520004,
  X_PALETTE: 0x4d520005,
  READY: 101,
  TICK: 102,
  ERROR: 103,
  STATS: 104,
  CLOSED: 106,
  X_READY: 0x4d520101,
  X_STATE: 0x4d520102,
  X_CCU: 0x4d520103
};

const OP = {
  CLEAR: 1,
  RECT: 2,
  GRAD: 3,
  RRECT: 4,
  RSTROKE: 5,
  CARD: 6,
  RAMPRECT: 7,
  ARC: 8,
  LINE: 9,
  TRIS: 10,
  GLYPHS: 11,
  LAYER: 12,
  CLIP: 13,
  NOCLIP: 14,
  QUAD: 15,
  ALPHA: 16,
  XF: 17,
  IMAGE: 18,
  VIDEO: 19
};

const MODE_LAYER = 1;
const MODE_EMBED = 2;

const PIXMAP_PREMULTIPLIED_RGBA = 1;
const PIXMAP_RGBA_OPAQUE = 2;
const PIXMAP_INDEX8 = 3;

const DEFAULT_SOCKETS = [
  process.env.MGU_RENDER_SOCKET,
  /* The idrive7-apps emulator and its preview stub hand the app a daemon on
   * this name instead (`kit/tools/emu.js`), speaking the same protocol. */
  process.env.MGU_RENDERD_SOCKET,
  "/run/mgu-render/render.sock",
  "/run/mgu-renderd/renderd.sock"
].filter(Boolean);

/** Builds one frame's draw ops. */
class Ops {
  constructor() {
    this._parts = [];
  }

  _u32(value) {
    const word = Buffer.alloc(4);
    word.writeUInt32LE(value >>> 0, 0);
    this._parts.push(word);
    return this;
  }

  _f32(value) {
    const word = Buffer.alloc(4);
    word.writeFloatLE(value, 0);
    this._parts.push(word);
    return this;
  }

  _op(code) {
    return this._u32(code);
  }

  clear(colour) {
    return this._op(OP.CLEAR)._u32(colour);
  }

  rect(x, y, w, h, colour) {
    return this._op(OP.RECT)._f32(x)._f32(y)._f32(w)._f32(h)._u32(colour);
  }

  rrect(x, y, w, h, radius, colour) {
    return this._op(OP.RRECT)._f32(x)._f32(y)._f32(w)._f32(h)._f32(radius)._u32(colour);
  }

  rstroke(x, y, w, h, radius, lineWidth, colour) {
    return this._op(OP.RSTROKE)
      ._f32(x)._f32(y)._f32(w)._f32(h)._f32(radius)._f32(lineWidth)._u32(colour);
  }

  card(x, y, w, h, radius, stops) {
    this._op(OP.CARD)._f32(x)._f32(y)._f32(w)._f32(h)._f32(radius)._u32(stops.length);
    for (const stop of stops) this._f32(stop.at)._u32(stop.colour);
    return this;
  }

  line(xa, ya, xb, yb, width, colour) {
    return this._op(OP.LINE)._f32(xa)._f32(ya)._f32(xb)._f32(yb)._f32(width)._u32(colour);
  }

  arc(cx, cy, r0, r1, a0, a1, colour, flags, ramp, rf, rt) {
    return this._op(OP.ARC)
      ._f32(cx)._f32(cy)._f32(r0)._f32(r1)._f32(a0)._f32(a1)
      ._u32(colour)._u32(flags || 0)._u32(ramp || 0)._f32(rf || 0)._f32(rt || 0);
  }

  /** One glyph quad each: `cells` come from `font.js`. */
  glyphs(atlasId, colour, cells) {
    this._op(OP.GLYPHS)._u32(atlasId)._u32(colour)._u32(cells.length);
    for (const cell of cells) {
      this._f32(cell.x)._f32(cell.y)._f32(cell.w)._f32(cell.h)
        ._f32(cell.u0)._f32(cell.v0)._f32(cell.u1)._f32(cell.v1);
    }
    return this;
  }

  image(x, y, w, h, radius, imageId) {
    return this._op(OP.IMAGE)._f32(x)._f32(y)._f32(w)._f32(h)._f32(radius)._u32(imageId);
  }

  alpha(opacity) {
    return this._op(OP.ALPHA)._f32(opacity);
  }

  clip(x, y, w, h) {
    return this._op(OP.CLIP)._f32(x)._f32(y)._f32(w)._f32(h);
  }

  noclip() {
    return this._op(OP.NOCLIP);
  }

  bytes() {
    return Buffer.concat(this._parts);
  }

  get ops() {
    return this._parts.length;
  }
}

/**
 * The renderer connection. One app, one client: it places the app's surface,
 * asks for ticks, and sends one frame per tick.
 */
class Renderer extends EventEmitter {
  constructor(options) {
    super();
    const opts = options || {};
    this.appId = opts.appId || "parktoplay_console";
    this.sockets = opts.sockets || DEFAULT_SOCKETS;
    this.log = opts.log || (() => {});
    this._socket = null;
    this._buffer = Buffer.alloc(0);
    this._connected = false;
    this._dialect = "unknown";
    this._closed = false;
    this._refused = [];
    this._attempt = 0;
    this._nativeInfo = null;
    this._readyEmitted = false;
    this._readyTimer = null;
    this._retryTimer = null;
    this._retryDelay = opts.retryDelay == null ? 3000 : opts.retryDelay;
  }

  connect() {
    if (this._closed) return this;
    if (this._connected) return this;
    const target = this.sockets[this._attempt];
    if (!target) {
      const error = new Error(`no renderer on ${this.sockets.join(", ")}`);
      this.log(`connect failed: ${error.message}`);
      this.emit("unavailable", error);
      /* A renderer may be installed or restarted later: keep looking, slowly. */
      this._scheduleRetry();
      return this;
    }

    const socket = net.connect(target);
    let settled = false;

    socket.on("connect", () => {
      settled = true;
      this._socket = socket;
      this._connected = true;
      this._nativeInfo = null;
      this._readyEmitted = false;
      this.log(`renderer connected on ${target}`);
      socket.setNoDelay && socket.setNoDelay(true);
      this._hello();
      this.emit("connect", target);
    });

    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("error", (error) => {
      if (!settled) {
        /* This path has no renderer: try the next one at once. */
        this._refused.push(`${target}: ${error.message}`);
        this._attempt += 1;
        this.connect();
        return;
      }
      this.log(`renderer error: ${error.message}`);
      this.emit("error", error);
    });
    socket.on("close", () => {
      const wasConnected = this._connected;
      this._connected = false;
      this._socket = null;
      clearTimeout(this._readyTimer);
      this._readyTimer = null;
      if (this._closed) return;
      if (wasConnected) {
        this.log("renderer closed the connection");
        this.emit("disconnect");
      }
      this._attempt = 0;
      this._scheduleRetry();
    });

    return this;
  }

  _scheduleRetry() {
    if (this._closed || this._retryTimer) return;
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      this.connect();
    }, this._retryDelay);
    if (this._retryTimer.unref) this._retryTimer.unref();
  }

  get connected() {
    return this._connected;
  }

  get dialect() {
    return this._dialect;
  }

  _send(type, payload) {
    if (!this._socket) return false;
    const body = payload || Buffer.alloc(0);
    const header = Buffer.alloc(8);
    header.writeUInt32LE(type >>> 0, 0);
    header.writeUInt32LE(body.length, 4);
    this._socket.write(Buffer.concat([header, body]));
    return true;
  }

  /** The app id, a NUL, then the field that asks for the native dialect. */
  _hello() {
    const payload = Buffer.concat([
      Buffer.from(this.appId, "utf8"),
      Buffer.from([0]),
      Buffer.from("proto=mgu-render/1", "utf8")
    ]);
    this._send(TYPE.HELLO, payload);
  }

  mode(mode) {
    const body = Buffer.alloc(4);
    body.writeUInt32LE(mode, 0);
    this._send(TYPE.X_MODE, body);
    return this;
  }

  /** `device = logical * scale + (ox, oy)`: 4 ints, 3 floats, 28 bytes. */
  place(x, y, w, h, scale, ox, oy) {
    const body = Buffer.alloc(28);
    body.writeInt32LE(Math.round(x), 0);
    body.writeInt32LE(Math.round(y), 4);
    body.writeInt32LE(Math.round(w), 8);
    body.writeInt32LE(Math.round(h), 12);
    body.writeFloatLE(scale == null ? 1 : scale, 16);
    body.writeFloatLE(ox || 0, 20);
    body.writeFloatLE(oy || 0, 24);
    this._send(TYPE.PLACE, body);
    return this;
  }

  show(on) {
    this._send(TYPE.SHOW, this._u32(on ? 1 : 0));
    return this;
  }

  grab(on) {
    this._send(TYPE.X_GRAB, this._u32(on ? 1 : 0));
    return this;
  }

  /**
   * Says the app is alive without a frame. A shown app silent for 3 s is taken
   * for hung and hidden; GRAB as it stands changes nothing and asks for no
   * input (PROTOCOL.md, "Framing").
   */
  alive() {
    this._send(TYPE.X_GRAB, this._u32(0));
    return this;
  }

  fps(limit) {
    this._send(12, this._u32(limit));
    return this;
  }

  atlas(id, width, height, alpha) {
    const head = Buffer.alloc(12);
    head.writeUInt32LE(id >>> 0, 0);
    head.writeUInt32LE(width, 4);
    head.writeUInt32LE(height, 8);
    this._send(TYPE.ATLAS, Buffer.concat([head, alpha]));
    return this;
  }

  pixmap(id, width, height, format, filter) {
    const body = Buffer.alloc(20);
    body.writeUInt32LE(id >>> 0, 0);
    body.writeUInt32LE(width, 4);
    body.writeUInt32LE(height, 8);
    body.writeUInt32LE(format || PIXMAP_RGBA_OPAQUE, 12);
    body.writeUInt32LE(filter || 0, 16);
    this._send(TYPE.X_PIXMAP, body);
    return this;
  }

  /** An INDEX8 pixmap's colours: 768 bytes, R, G, B per index. */
  palette(id, rgb) {
    const body = Buffer.alloc(4);
    body.writeUInt32LE(id >>> 0, 0);
    this._send(TYPE.X_PALETTE, Buffer.concat([body, rgb.subarray(0, 768)]));
    return this;
  }

  /** `rects`: `[{ x, y, w, h, pixels }]`, rows top-down, packed. */
  pixels(id, rects) {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(id >>> 0, 0);
    head.writeUInt32LE(rects.length, 4);
    const parts = [head];
    const geometry = Buffer.alloc(rects.length * 16);
    rects.forEach((rect, index) => {
      const at = index * 16;
      geometry.writeUInt32LE(rect.x, at);
      geometry.writeUInt32LE(rect.y, at + 4);
      geometry.writeUInt32LE(rect.w, at + 8);
      geometry.writeUInt32LE(rect.h, at + 12);
    });
    parts.push(geometry);
    for (const rect of rects) parts.push(rect.pixels);
    this._send(TYPE.X_PIXELS, Buffer.concat(parts));
    return this;
  }

  frame(ops) {
    const payload = Buffer.isBuffer(ops) ? ops : ops.bytes();
    return this._send(TYPE.FRAME, payload);
  }

  _u32(value) {
    const word = Buffer.alloc(4);
    word.writeUInt32LE(value >>> 0, 0);
    return word;
  }

  _onData(chunk) {
    this._buffer = Buffer.concat([this._buffer, chunk]);
    while (this._buffer.length >= 8) {
      const type = this._buffer.readUInt32LE(0);
      const length = this._buffer.readUInt32LE(4);
      if (length > 24 * 1024 * 1024) {
        this.log("renderer sent an oversized message; closing");
        this.close();
        return;
      }
      if (this._buffer.length < 8 + length) return;
      const payload = this._buffer.subarray(8, 8 + length);
      this._buffer = this._buffer.subarray(8 + length);
      try {
        this._dispatch(type, payload);
      } catch (error) {
        /* A bad payload must not take the app down with it. */
        this.log(`bad message ${type}: ${error && error.message}`);
      }
    }
  }

  _dispatch(type, payload) {
    switch (type) {
      case TYPE.X_READY: {
        /* mgu-render answers X_READY first, then READY (PROTOCOL.md, "Native
         * dialect"): the app is told ready once, on READY, so nothing is sent
         * into a half-open handshake and a reconnect re-sends everything. */
        if (payload.length < 52) {
          this.log(`short X_READY (${payload.length} bytes); ignored`);
          return;
        }
        this._dialect = "native";
        const version = payload.readUInt32LE(0);
        const modes = payload.readUInt32LE(4);
        const caps = payload.readUInt32LE(8);
        const embed = [0, 1, 2, 3].map((i) => payload.readInt32LE(12 + (i * 4)));
        const area = [0, 1, 2, 3].map((i) => payload.readInt32LE(28 + (i * 4)));
        this._nativeInfo = {
          dialect: "native",
          version,
          modes: { layer: Boolean(modes & 1), embed: Boolean(modes & 2) },
          caps: {
            touch: Boolean(caps & 1),
            controller: Boolean(caps & 2),
            frontGate: Boolean(caps & 4),
            pixmaps: Boolean(caps & 8),
            video: Boolean(caps & 16),
            embedZeroCopy: Boolean(caps & 32)
          },
          embed: { x: embed[0], y: embed[1], w: embed[2], h: embed[3] },
          area: { x: area[0], y: area[1], w: area[2], h: area[3] },
          largestPixmap: payload.readUInt32LE(44)
        };
        /* READY should follow at once; if it does not, the data is good enough. */
        clearTimeout(this._readyTimer);
        this._readyTimer = setTimeout(() => this._emitReady(), 1000);
        if (this._readyTimer.unref) this._readyTimer.unref();
        return;
      }
      case TYPE.READY: {
        if (payload.length < 12) {
          this.log(`short READY (${payload.length} bytes); ignored`);
          return;
        }
        clearTimeout(this._readyTimer);
        this._readyTimer = null;
        if (this._nativeInfo) {
          this._emitReady(this._nativeInfo);
          return;
        }
        /* An older renderer answers READY alone: legacy dialect only. */
        this._dialect = "legacy";
        this._emitReady({
          dialect: "legacy",
          version: payload.readUInt32LE(0),
          modes: { layer: true, embed: false },
          caps: { touch: Boolean(payload.length >= 16 && payload.readUInt32LE(12)) },
          area: { x: 0, y: 0, w: payload.readUInt32LE(4), h: payload.readUInt32LE(8) },
          embed: { x: 0, y: 0, w: 0, h: 0 },
          largestPixmap: 0
        });
        return;
      }
      case TYPE.TICK:
        this.emit("tick", {
          frame: payload.length >= 4 ? payload.readUInt32LE(0) : 0,
          ms: payload.length >= 8 ? payload.readUInt32LE(4) : 0
        });
        return;
      case TYPE.STATS:
        this.emit("stats", {
          fps: payload.length >= 4 ? payload.readUInt32LE(0) : 0,
          averageUs: payload.length >= 8 ? payload.readUInt32LE(4) : 0,
          maximumUs: payload.length >= 12 ? payload.readUInt32LE(8) : 0
        });
        return;
      case TYPE.ERROR: {
        const text = payload.toString("utf8").replace(/\0+$/, "");
        this.log(`renderer error: ${text}`);
        this.emit("rendererror", text);
        return;
      }
      case TYPE.CLOSED:
        this.emit("closed");
        return;
      case TYPE.X_STATE:
        this.emit("state", {
          mode: payload.length >= 4 ? payload.readUInt32LE(0) : 0,
          onScreen: payload.length >= 8 ? Boolean(payload.readUInt32LE(4)) : false,
          inFront: payload.length >= 12 ? Boolean(payload.readUInt32LE(8)) : false
        });
        return;
      case TYPE.X_CCU:
        this.emit("controller", payload);
        return;
      case 105:
        this.emit("touch", payload);
        return;
      default:
        /* Unknown types are ignored, as the protocol requires. */
        return;
    }
  }

  _emitReady(info) {
    if (this._readyEmitted) return;
    const ready = info || this._nativeInfo;
    if (!ready) return;
    this._readyEmitted = true;
    this.emit("ready", ready);
  }

  close() {
    this._closed = true;
    clearTimeout(this._readyTimer);
    clearTimeout(this._retryTimer);
    this._readyTimer = null;
    this._retryTimer = null;
    const socket = this._socket;
    this._socket = null;
    this._connected = false;
    if (socket) socket.destroy();
  }
}

module.exports = {
  Renderer,
  Ops,
  TYPE,
  OP,
  MODE_LAYER,
  MODE_EMBED,
  PIXMAP_PREMULTIPLIED_RGBA,
  PIXMAP_RGBA_OPAQUE,
  PIXMAP_INDEX8,
  DEFAULT_SOCKETS
};

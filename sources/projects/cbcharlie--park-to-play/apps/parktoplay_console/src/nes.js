'use strict';

/*
 * The NES itself, for the head unit: jsnes with the frame handed over as
 * bytes instead of a canvas (see `jsnes.js`, vendored).
 *
 * The head unit has no browser and no canvas. jsnes calls `onFrame` with a
 * Uint32Array of 256x240 pixels in 0xAABBGGRR, so on a little-endian CPU that
 * array's bytes are already R, G, B, A in row order: the frame goes to
 * mgu-render as an opaque RGBA pixmap without a conversion pass.
 *
 * Audio: jsnes hands over one stereo sample at a time; `audio.js` turns them
 * into raw PCM for the unit's player (oap/README.md, "Sound"). Without a sink
 * the samples are dropped and the screen says so.
 */

const jsnes = require('./jsnes.js');

const WIDTH = 256;
const HEIGHT = 240;
const HEADER = [0x4e, 0x45, 0x53, 0x1a];
const MAX_BYTES = 8 * 1024 * 1024;

/** The nine buttons a pad has, in jsnes's names. */
const BUTTONS = ['A', 'B', 'SELECT', 'START', 'UP', 'DOWN', 'LEFT', 'RIGHT'];

class Console {
  constructor(options) {
    const opts = options || {};
    this.log = opts.log || function () {};
    /* onFrame(pixels, width, height): called once per emulated frame. */
    this.onFrame = opts.onFrame || function () {};
    /* An Audio sink (audio.js): its push(left, right) gets every APU sample. */
    this.audio = opts.audio || null;
    this.nes = null;
    this.title = null;
    this.frames = 0;
    this.width = WIDTH;
    this.height = HEIGHT;
    /* The last frame as 8-bit palette indices, which is what goes over the
     * socket (an INDEX8 pixmap: 61 KB a frame, not 240 KB of RGBA), and the
     * palette those indices mean. */
    this.indices = null;
    this.palette = null;
    /* Bumped when a colour the palette did not hold is added. */
    this.paletteVersion = 0;
    this.colours = 0;
    this.down = {};
  }

  /** An iNES cartridge: the 16-byte header, then the ROM. */
  static isCartridge(bytes) {
    if (!bytes || bytes.length < 16 || bytes.length > MAX_BYTES) return false;
    return bytes[0] === HEADER[0] && bytes[1] === HEADER[1] && bytes[2] === HEADER[2] && bytes[3] === HEADER[3];
  }

  /**
   * Loads a cartridge: `bytes` is the file, `title` what the screen shows.
   * Throws on a file that is not an iNES cartridge or a mapper jsnes lacks.
   */
  load(bytes, title) {
    if (!Console.isCartridge(bytes)) {
      throw new Error('not an iNES cartridge (no NES\\x1a header, or over 8 MB)');
    }
    const self = this;
    const audio = this.audio;
    const nes = new jsnes.NES({
      onFrame: function (frameBuffer) {
        self._frame(frameBuffer);
      },
      /* 44,100 samples a second, left and right in -1..1. */
      onAudioSample: audio
        ? function (left, right) {
            audio.push(left, right);
          }
        : function () {},
      onStatusUpdate: function (status) {
        if (status) self.log('nes: ' + status);
      },
      emulateSound: Boolean(audio),
      sampleRate: audio ? audio.rate : 44100
    });
    /* jsnes reads the ROM as a binary string, one char a byte. */
    nes.loadROM(Buffer.from(bytes).toString('latin1'));
    this.nes = nes;
    this.title = title || 'CARTRIDGE';
    this.frames = 0;
    this.indices = Buffer.alloc(WIDTH * HEIGHT);
    this.palette = Buffer.alloc(768);
    this.paletteVersion = 1;
    this.colours = 0;
    this._lookup = {};
    this.releaseAll();
    return this;
  }

  _frame(frameBuffer) {
    /* 0xAABBGGRR in a Uint32Array is R, G, B, A in memory on a little-endian
     * CPU, which is what every head unit is. jsnes reuses the array, so the
     * frame is read out now, pixel by pixel: each colour becomes an index
     * into the palette this console sends with the picture. */
    const view = Buffer.from(frameBuffer.buffer, frameBuffer.byteOffset, frameBuffer.byteLength);
    const indices = this.indices;
    const palette = this.palette;
    const lookup = this._lookup;
    let colours = this.colours;
    for (let i = 0, p = 0; p < WIDTH * HEIGHT; i += 4, p += 1) {
      const key = (view[i] << 16) | (view[i + 1] << 8) | view[i + 2];
      let index = lookup[key];
      if (index === undefined) {
        if (colours < 256) {
          index = colours;
          colours += 1;
          lookup[key] = index;
          palette[index * 3] = view[i];
          palette[index * 3 + 1] = view[i + 1];
          palette[index * 3 + 2] = view[i + 2];
          this.paletteVersion += 1;
        } else {
          /* a 256-colour frame is not an NES frame: the rest goes black */
          index = 0;
        }
      }
      indices[p] = index;
    }
    this.colours = colours;
    this.frames += 1;
    this.onFrame(this.indices, WIDTH, HEIGHT);
  }

  /** One frame, 1/60.0988 s of game time; its audio goes to the sink. */
  frame() {
    if (!this.nes) return false;
    this.nes.frame();
    return true;
  }

  /** Starts or stops the sound without touching the cartridge. */
  setAudio(audio) {
    this.audio = audio || null;
    return this;
  }

  reset() {
    if (this.nes) this.nes.reset();
  }

  /** A pad button down or up: A, B, SELECT, START, UP, DOWN, LEFT, RIGHT. */
  press(name, on) {
    if (!this.nes || BUTTONS.indexOf(name) < 0) return this;
    const known = this.down[name];
    if (on && !known) {
      this.nes.buttonDown(1, jsnes.Controller['BUTTON_' + name]);
      this.down[name] = true;
    } else if (!on && known) {
      this.nes.buttonUp(1, jsnes.Controller['BUTTON_' + name]);
      this.down[name] = false;
    }
    return this;
  }

  releaseAll() {
    const names = Object.keys(this.down);
    for (let i = 0; i < names.length; i += 1) {
      if (this.down[names[i]]) this.press(names[i], false);
    }
    return this;
  }

  /** The buttons held right now, for the tests and the on-screen hint. */
  buttons() {
    return BUTTONS.filter((name) => this.down[name]);
  }

  /** True while a cartridge is loaded. */
  get loaded() {
    return Boolean(this.nes);
  }
}

Console.WIDTH = WIDTH;
Console.HEIGHT = HEIGHT;
Console.BUTTONS = BUTTONS;

module.exports = Console;

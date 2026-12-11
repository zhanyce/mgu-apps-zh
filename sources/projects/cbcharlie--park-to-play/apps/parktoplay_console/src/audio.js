'use strict';

/*
 * Sound on the car.
 *
 * The NES core hands over one stereo sample at a time, 44,100 a second; the
 * car has no browser and mgu-render carries a picture, not a stream, so this
 * module turns the samples into raw PCM and hands them to whatever audio
 * output the unit has:
 *
 *   PARKTOPLAY_AUDIO=aplay -q -t raw -f S16_LE -r 44100 -c 2
 *   PARKTOPLAY_AUDIO=pcm:/run/parktoplay.pcm      (a FIFO a native bridge reads)
 *   PARKTOPLAY_AUDIO=off                          (explicitly silent)
 *   PARKTOPLAY_AUDIO unset                        (auto: aplay, gst-launch-1.0, paplay)
 *
 * A sink is a child process reading PCM on stdin, or a file/FIFO opened for
 * writing. Auto-detection only looks for a player; a unit with none leaves the
 * game silent and the screen says NO SOUND rather than pretending otherwise
 * (oap/README.md, "Sound").
 *
 * Backpressure is handled by dropping chunks while the sink is not keeping up:
 * a stalled player must not grow a queue of audio the game has already left
 * behind. What is queued is at most one ~23 ms chunk plus the player's buffer.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const RATE = 44100;
const CHANNELS = 2;
const BYTES_PER_SAMPLE = 2;
/* ~23 ms of audio a chunk: small enough that stopping is quick, large enough
 * that a 60 fps game does not write thousands of tiny buffers a second. */
const CHUNK_FRAMES = 1024;
const VOLUME = 0.7;
/* Two seconds of audio is the most that may wait in the output: past that the
 * sink is not playing, and dropping is better than queueing up a game. */
const MAX_BACKLOG = RATE * CHANNELS * BYTES_PER_SAMPLE * 2;

/* Tried in this order when nothing is configured. All three read raw PCM on
 * stdin, which is what this module writes. */
const CANDIDATES = [
  ['aplay', '-q', '-t', 'raw', '-f', 'S16_LE', '-r', String(RATE), '-c', String(CHANNELS)],
  ['gst-launch-1.0', '-q', 'fdsrc', '!', 'audio/x-raw,format=S16LE,rate=' + RATE + ',channels=' + CHANNELS, '!', 'audioconvert', '!', 'autoaudiosink'],
  ['paplay', '--raw', '--format=s16le', '--rate=' + RATE, '--channels=' + CHANNELS]
];

/** The player's full path if it is on PATH and executable, else null. */
function findCommand(name) {
  const dirs = String(process.env.PATH || '').split(path.delimiter);
  for (let i = 0; i < dirs.length; i += 1) {
    if (!dirs[i]) continue;
    const file = path.join(dirs[i], name);
    try {
      fs.accessSync(file, fs.constants ? fs.constants.X_OK : 1);
      return file;
    } catch (error) {
      /* not here */
    }
  }
  return null;
}

class Audio {
  /** options: { log, env, volume, rate } */
  constructor(options) {
    const opts = options || {};
    this.log = opts.log || function () {};
    this.env = opts.env || process.env;
    this.rate = opts.rate || RATE;
    this.volume = opts.volume == null ? VOLUME : opts.volume;
    this._status = 'idle';
    this._sinkName = null;
    this._stream = null;
    this._child = null;
    this._candidates = [];
    this._blocked = false;
    this._fill = 0;
    this._buffer = Buffer.alloc(CHUNK_FRAMES * CHANNELS * BYTES_PER_SAMPLE);
    this._chunks = 0;
    this._bytes = 0;
    this._dropped = 0;
    this._samples = 0;
  }

  /** 'idle' | 'starting' | 'ready' | 'off' | 'unavailable' */
  get status() {
    return this._status;
  }

  /** What opened the output: 'aplay', 'pcm:/…', … */
  get sink() {
    return this._sinkName;
  }

  get enabled() {
    return this._status === 'ready';
  }

  /** The footer's word for it. */
  label() {
    if (this._status === 'ready') return 'SOUND';
    if (this._status === 'unavailable') return 'NO SOUND';
    return 'SOUND OFF';
  }

  /**
   * Opens the output and drops everything buffered from the last game. Safe to
   * call twice; returns true when samples have somewhere to go.
   */
  start() {
    if (this._status === 'ready') return true;
    this._fill = 0;
    this._blocked = false;
    const spec = String(this.env.PARKTOPLAY_AUDIO == null ? 'auto' : this.env.PARKTOPLAY_AUDIO).trim();
    if (spec === 'off' || spec === 'none') {
      this._status = 'off';
      return false;
    }
    this._status = 'starting';
    this._candidates = [];
    if (spec.indexOf('pcm:') === 0) this._openStream(spec.slice(4));
    else {
      const argv = spec === 'auto' || spec === '' ? null : spec.split(/\s+/).filter(Boolean);
      this._candidates = argv ? [argv] : CANDIDATES.slice();
      this._spawnNext();
    }
    if (this._status === 'unavailable') {
      this.log('audio: no output (set PARKTOPLAY_AUDIO; oap/README.md, "Sound")');
    } else if (this._status === 'ready') {
      this.log('audio: ' + this._sinkName + ' at ' + this.rate + ' Hz');
    }
    return this._status === 'ready';
  }

  /** Raw PCM to a file or FIFO: a native bridge (SmartXbar, a mixer) can read it. */
  _openStream(file) {
    try {
      const stream = fs.createWriteStream(file);
      stream.on('error', (error) => {
        if (this._stream !== stream) return;
        this.log('audio: ' + file + ': ' + (error && error.message));
        this._stream = null;
        this._status = 'unavailable';
      });
      stream.on('drain', () => {
        this._blocked = false;
      });
      this._stream = stream;
      this._sinkName = 'pcm:' + file;
      this._status = 'ready';
    } catch (error) {
      this.log('audio: ' + file + ': ' + (error && error.message));
      this._status = 'unavailable';
    }
  }

  /** Starts the next player that exists; gives up loudly when none does. */
  _spawnNext() {
    const argv = this._candidates.shift();
    if (!argv) {
      this._stream = null;
      this._child = null;
      this._status = 'unavailable';
      return;
    }
    const file = findCommand(argv[0]);
    if (!file) {
      this._spawnNext();
      return;
    }
    let child;
    try {
      child = spawn(file, argv.slice(1), { stdio: ['pipe', 'ignore', 'ignore'] });
    } catch (error) {
      this.log('audio: ' + argv[0] + ': ' + (error && error.message));
      this._spawnNext();
      return;
    }
    this._child = child;
    this._stream = child.stdin;
    this._sinkName = argv[0];
    this._status = 'ready';
    child.on('error', (error) => {
      if (this._child !== child) return;
      this.log('audio: ' + argv[0] + ': ' + (error && error.message));
      this._child = null;
      this._stream = null;
      this._status = 'starting';
      this._spawnNext();
    });
    /* A player that quits (no ALSA device, a busy card) leaves the game
     * silent: say so once instead of restarting it in a loop. */
    child.on('exit', () => {
      if (this._child !== child) return;
      this._child = null;
      this._stream = null;
      if (this._status === 'ready') {
        this._status = 'unavailable';
        this.log('audio: ' + argv[0] + ' exited; the game is silent');
      }
    });
    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.on('drain', () => {
        this._blocked = false;
      });
    }
  }

  /** One sample, left and right in -1..1, as the console's APU hands it over. */
  push(left, right) {
    this._samples += 1;
    if (!this._stream || this._blocked) {
      this._dropped += 1;
      return;
    }
    const gain = this.volume * 32767;
    const at = this._fill * 4;
    const l = Math.max(-32768, Math.min(32767, Math.round(left * gain)));
    const r = Math.max(-32768, Math.min(32767, Math.round(right * gain)));
    this._buffer.writeInt16LE(l, at);
    this._buffer.writeInt16LE(r, at + 2);
    this._fill += 1;
    if (this._fill >= CHUNK_FRAMES) this._flush();
  }

  _flush() {
    const frames = this._fill;
    this._fill = 0;
    if (!this._stream || !frames) return;
    const bytes = Buffer.from(this._buffer.subarray(0, frames * 4));
    try {
      /* A write that returns false has only filled the stream's own buffer;
       * that is fine until the backlog passes two seconds (a player that has
       * stopped reading, a FIFO with no reader). From then on samples are
       * dropped until 'drain': a slow sink costs audio, not memory. */
      const stream = this._stream;
      if (!stream.write(bytes) && this._backlog(stream) > MAX_BACKLOG) this._blocked = true;
      this._bytes += bytes.length;
      this._chunks += 1;
    } catch (error) {
      this._dropped += frames;
      this._stream = null;
    }
  }

  /** Bytes the stream has accepted but not handed to the output yet. */
  _backlog(stream) {
    if (typeof stream.writableLength === 'number') return stream.writableLength;
    if (stream._writableState && typeof stream._writableState.length === 'number') return stream._writableState.length;
    return 0;
  }

  /** Ends the sound: flushes what is buffered, then closes the player. */
  stop() {
    this._flush();
    const stream = this._stream;
    const child = this._child;
    this._stream = null;
    this._child = null;
    this._blocked = false;
    if (stream) {
      try {
        stream.end();
      } catch (error) {
        /* already closed */
      }
    }
    if (child) {
      /* let the player run out its buffer, then take it down */
      const timer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch (error) {
          /* already gone */
        }
      }, 400);
      if (timer.unref) timer.unref();
    }
    if (this._status !== 'unavailable') this._status = 'off';
    return this;
  }

  get stats() {
    return {
      sink: this._sinkName,
      status: this._status,
      rate: this.rate,
      chunks: this._chunks,
      bytes: this._bytes,
      samples: this._samples,
      dropped: this._dropped
    };
  }
}

Audio.RATE = RATE;
Audio.CHANNELS = CHANNELS;
Audio.CHUNK_FRAMES = CHUNK_FRAMES;
Audio.CANDIDATES = CANDIDATES;
Audio.MAX_BACKLOG = MAX_BACKLOG;

module.exports = Audio;

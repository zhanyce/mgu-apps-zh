'use strict';
/**
 * drive_recorder.js - "Record drives": the car's signals written to a file the Studio replays.
 *
 * The file is the simulator's recording (packages/simulator/src/recorder.ts, formatVersion 1):
 *   { formatVersion: 1, name, createdAt, durationMs, intervalMs, signals: { id: [[ms, value]] } }
 * with the signal store sampled every intervalMs, a sample kept only when the value changed, and
 * time 0 at the first sample, as the simulator's Recorder does. Numbers keep 3 decimals.
 *
 * Files go to <the app's data folder>/recordings/drive-<UTC start>.json, written whole every
 * FLUSH_MS (a temporary file renamed over it, so a power cut leaves the last whole copy). A file
 * ends when the car data stops (or turns to demo data), the setting goes off, or it reaches
 * MAX_MS or MAX_BYTES; the next one starts at once. Only the newest KEEP files are kept. A USB
 * stick with an idv7lol folder gets a copy of each finished file in idv7lol/recordings.
 *
 * Node 8: CommonJS, ES2017, builtins only.
 */
const fs = require('fs');
const path = require('path');

const INTERVAL_MS = 100;
const FLUSH_MS = 10000;
const MAX_MS = 10 * 60 * 1000;
const MAX_BYTES = 3 * 1024 * 1024;
const KEEP = 6;
const DIR = 'recordings';
const MEDIA_ROOTS = ['/media', '/run/media'];
const FILE_RE = /^drive-[0-9TZ-]+\.json$/;

const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const kept = (v) =>
  typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && isFinite(v));

/** drive-2026-12-05T10-08-00Z.json for a start time. */
function fileName(at) {
  return (
    'drive-' +
    new Date(at)
      .toISOString()
      .replace(/\.\d+Z$/, 'Z')
      .replace(/:/g, '-') +
    '.json'
  );
}

class DriveRecorder {
  /** opts: { dataDir, log, intervalMs, flushMs, maxMs, maxBytes, keep, roots, fs } */
  constructor(opts) {
    const o = opts || {};
    this.fs = o.fs || fs;
    this.dir = path.join(o.dataDir || process.cwd(), DIR);
    this.log = o.log || null;
    this.intervalMs = o.intervalMs || INTERVAL_MS;
    this.flushMs = o.flushMs || FLUSH_MS;
    this.maxMs = o.maxMs || MAX_MS;
    this.maxBytes = o.maxBytes || MAX_BYTES;
    this.keep = o.keep || KEEP;
    this.roots = o.roots || MEDIA_ROOTS;
    this.rec = null; // the recording being made
    this.file = null;
    this.startAt = 0;
    this.lastSample = -Infinity;
    this.lastFlush = 0;
    this.bytes = 0;
    this.error = '';
  }

  get recording() {
    return this.rec !== null;
  }

  /**
   * Called often (every 100 ms is enough): `on` says whether a drive should be recorded now
   * (the setting is on and live car data comes in, not demo data).
   */
  tick(store, now, on) {
    if (!on) return this.finish(now);
    if (this.rec && now - this.startAt >= this.maxMs) this.finish(now);
    if (now - this.lastSample < this.intervalMs && now >= this.lastSample) return;
    this.lastSample = now;
    if (!this.rec) this.begin(now);
    this.sample(store, now);
    if (now - this.lastFlush >= this.flushMs || now < this.lastFlush) {
      this.flush(now);
      if (this.bytes >= this.maxBytes) this.finish(now);
    }
  }

  begin(now) {
    this.startAt = now;
    this.file = fileName(now);
    this.rec = {
      formatVersion: 1,
      name: 'Drive ' + new Date(now).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      createdAt: new Date(now).toISOString(),
      durationMs: 0,
      intervalMs: this.intervalMs,
      signals: {},
    };
    this.lastFlush = now;
    this.bytes = 0;
    if (this.log) this.log.info('recording the drive to ' + path.join(this.dir, this.file));
  }

  sample(store, now) {
    const t = Math.max(0, now - this.startAt);
    const all = store.snapshot();
    Object.keys(all).forEach((id) => {
      const s = all[id];
      if (!s || !s.valid || !kept(s.value)) return;
      const v = round(s.value);
      const list = this.rec.signals[id] || (this.rec.signals[id] = []);
      const last = list[list.length - 1];
      if (last && last[1] === v) return;
      list.push([t, v]);
    });
    this.rec.durationMs = t;
  }

  /** Write the recording as it is now. */
  flush(now) {
    if (!this.rec) return;
    this.lastFlush = now;
    const file = path.join(this.dir, this.file);
    try {
      if (!this.fs.existsSync(this.dir)) this.fs.mkdirSync(this.dir);
      const text = JSON.stringify(this.rec);
      this.fs.writeFileSync(file + '.tmp', text);
      this.fs.renameSync(file + '.tmp', file);
      this.bytes = text.length;
      this.error = '';
    } catch (e) {
      if (!this.error && this.log) this.log.warn('recording: ' + e.message);
      this.error = e.message;
    }
  }

  /** End the recording under way, if any (its file written one last time), and tidy up. */
  finish(now) {
    if (!this.rec) return;
    this.flush(now);
    if (this.log) this.log.info('recording ended: ' + this.file);
    this.rec = null;
    this.file = null;
    this.prune();
  }

  /** The recordings kept here, oldest first. */
  list() {
    try {
      return this.fs
        .readdirSync(this.dir)
        .filter((f) => FILE_RE.test(f))
        .sort();
    } catch (_e) {
      return [];
    }
  }

  /** Only the newest `keep` files stay (the one being written always does). */
  prune() {
    const files = this.list().filter((f) => f !== this.file);
    const extra = files.length - this.keep;
    for (let i = 0; i < extra; i++) {
      try {
        this.fs.unlinkSync(path.join(this.dir, files[i]));
      } catch (_e) {
        /* gone already */
      }
    }
  }

  /**
   * Copy the finished recordings to every stick that has an idv7lol folder, into
   * idv7lol/recordings (made if missing). Returns the number of files copied.
   */
  copyToSticks() {
    const sticks = [];
    this.roots.forEach((root) => {
      let names = [];
      try {
        names = this.fs.readdirSync(root);
      } catch (_e) {
        return;
      }
      names.forEach((n) => {
        const dir = path.join(root, n, 'idv7lol');
        try {
          if (this.fs.statSync(dir).isDirectory()) sticks.push(dir);
        } catch (_e) {
          /* not a stick of ours */
        }
      });
    });
    if (!sticks.length) return 0;
    let copied = 0;
    const files = this.list().filter((f) => f !== this.file);
    sticks.forEach((dir) => {
      const to = path.join(dir, DIR);
      files.forEach((f) => {
        try {
          const src = path.join(this.dir, f);
          const dst = path.join(to, f);
          const size = this.fs.statSync(src).size;
          let there = -1;
          try {
            there = this.fs.statSync(dst).size;
          } catch (_e) {
            /* not copied yet */
          }
          if (there === size) return;
          if (!this.fs.existsSync(to)) this.fs.mkdirSync(to);
          this.fs.writeFileSync(dst, this.fs.readFileSync(src));
          copied++;
        } catch (e) {
          if (this.log) this.log.warn('recording to USB: ' + e.message);
        }
      });
    });
    if (copied && this.log) this.log.info('recordings copied to USB: ' + copied);
    return copied;
  }

  /** One line for the app's page. */
  status() {
    const n = this.list().length;
    if (this.error) return 'cannot write recordings: ' + this.error;
    if (this.rec)
      return (
        'recording ' +
        this.file +
        ' (' +
        Math.round(this.rec.durationMs / 1000) +
        ' s)  ·  ' +
        n +
        ' kept in ' +
        this.dir
      );
    return n + ' kept in ' + this.dir;
  }
}

module.exports = { DriveRecorder, fileName, INTERVAL_MS, MAX_MS, KEEP, DIR };

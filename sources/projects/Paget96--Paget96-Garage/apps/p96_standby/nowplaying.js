// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Now playing (T442): what the car's media player plays, shown only. Standby sends the player nothing: no play,
 * pause or skip, no seek.
 *
 *   MediaPlayer (de.bmw.infotainment.entertainment.mediaplayer), one watch per source:
 *     currentItemMetadata   a list of { key, value }: 3 title, 5 artist, 7 album, 9 album artist, 17 cover file
 *     currentItemTime       { elapsed, total } in ms
 *     playerState           0 unknown, 1 play, 2 stop, 3 pause, 4 fast forward, 5 fast backward (or PLAYER_STATE_PLAY ...)
 *
 * The source shown is the one that played last. The time runs on between two messages while it plays, so the bar
 * moves smoothly; the car's next message sets it right again. The glow's two colours come from the album cover when
 * the player names one that reads (Cover), else from the album and the artist, the same every time for the same album.
 *
 * Plain logic with no drawing and no car wiring, so the tests run it on a PC. Node 8: no optional chaining, no
 * object spread, no class fields.
 */

const IFACE = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
/** The car's sources: Bluetooth (two phones), CarPlay, Android Auto, USB. */
const SOURCES = ['ExternalDeviceBtA', 'ExternalDeviceBtB', 'CarPlayMedia', 'AndroidAutoProjected', 'ExternalDeviceUsbFrontA'];
const SOURCE_NAME = { ExternalDeviceBtA: 'Bluetooth', ExternalDeviceBtB: 'Bluetooth', CarPlayMedia: 'CarPlay', AndroidAutoProjected: 'Android Auto', ExternalDeviceUsbFrontA: 'USB' };
const FIELDS = ['currentItemMetadata', 'currentItemTime', 'playerState'];
const KEY = { 3: 'TITLE', 5: 'ARTIST', 7: 'ALBUM', 9: 'ALBUM_ARTIST', 17: 'COVER_FILE' };
const STATE = { 0: 'unknown', 1: 'play', 2: 'stop', 3: 'pause', 4: 'ffwd', 5: 'fbwd' };
const MAX_TEXT = 200;          // a title longer than this is cut: the page shows one line anyway
const MAX_MS = 24 * 3600000;   // a time over a day is no time

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPlaying = (s) => s === 'play' || s === 'ffwd' || s === 'fbwd';

/** A playerState as the car sends it (a number or a name) to play, pause, stop, ffwd, fbwd or unknown. */
function stateOf(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const ks = Object.keys(v);
        if (ks.length === 1) return stateOf(v[ks[0]]);
    }
    if (isNum(v)) return STATE[v] || 'unknown';
    const s = String(v === null || v === undefined ? '' : v).toUpperCase();
    if (/FAST_?FORWARD|FFWD/.test(s)) return 'ffwd';
    if (/FAST_?BACKWARD|FBWD|REWIND/.test(s)) return 'fbwd';
    if (/PLAY$/.test(s)) return 'play';
    if (/PAUSE$/.test(s)) return 'pause';
    if (/STOP$/.test(s)) return 'stop';
    return 'unknown';
}
const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_TEXT) : '');
/** currentItemMetadata to { title, artist, album, cover }; the keys may come as numbers or as names. */
function metaOf(v) {
    const list = Array.isArray(v) ? v : v && Array.isArray(v.items) ? v.items : v && Array.isArray(v.metadata) ? v.metadata : [];
    const o = {};
    list.forEach((it) => {
        if (!it || typeof it !== 'object') return;
        const k = isNum(it.key) ? KEY[it.key] : typeof it.key === 'string' ? it.key.toUpperCase().replace(/^METADATA_KEY_|^KEY_/, '') : null;
        if (k && !(k in o)) o[k] = it.value;
    });
    const cover = text(o.COVER_FILE);
    return { title: text(o.TITLE), artist: text(o.ARTIST) || text(o.ALBUM_ARTIST), album: text(o.ALBUM), cover: cover.charAt(0) === '/' ? cover : '' };
}
/** currentItemTime to { elapsed, total } in ms, either null when the car gives none. */
function timeOf(v) {
    const ok = (n) => (isNum(n) && n >= 0 && n <= MAX_MS ? n : null);
    const r = { elapsed: ok(v && v.elapsed), total: ok(v && v.total) };
    if (r.total === 0) r.total = null;      // a stream: no length
    return r;
}

/** A hue (0..360) from a text, the same every time. */
function hueOf(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h % 360;
}
function hsl(h, s, l) {
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const c = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
    return '#' + [c(0), c(8), c(4)].map((x) => ('0' + x.toString(16)).slice(-2)).join('');
}
/** The glow's two colours: from the album (else the title) and the artist. */
function coloursOf(m) {
    const a = hueOf((m.album || m.title || '') + '|' + (m.artist || '')), b = (a + 40 + hueOf(m.artist || m.title || '') % 80) % 360;
    return [hsl(a, 0.7, 0.5), hsl(b, 0.65, 0.45)];
}

class Player {
    constructor() {
        this.src = {};       // source -> { meta, time, timeAt, state, playAt }
        this.dirty = 0;      // counts every change, for the frame signature
    }
    one(s) { return this.src[s] || (this.src[s] = { meta: null, time: { elapsed: null, total: null }, timeAt: 0, state: 'unknown', playAt: 0 }); }
    /** The handlers of one source's watch; now(): ms. */
    handlers(source, now) {
        return {
            currentItemMetadata: (v) => { this.one(source).meta = metaOf(v); this.dirty++; },
            currentItemTime: (v) => { const o = this.one(source); o.time = timeOf(v); o.timeAt = now(); this.dirty++; },
            playerState: (v) => {
                const o = this.one(source), s = stateOf(v);
                if (isPlaying(s) && !isPlaying(o.state)) o.playAt = now();
                if (isPlaying(s) && o.time.elapsed !== null && !isPlaying(o.state)) o.timeAt = now();   // the time runs from now
                if (!isPlaying(s) && isPlaying(o.state) && o.time.elapsed !== null) { o.time.elapsed = this.elapsed(o, now()); o.timeAt = now(); }
                o.state = s; this.dirty++;
            },
        };
    }
    elapsed(o, t) {
        const e = o.time.elapsed;
        if (e === null) return null;
        const run = o.state === 'play' && t > o.timeAt ? t - o.timeAt : 0;
        return o.time.total !== null ? Math.min(o.time.total, e + run) : e + run;
    }
    /**
     * What the page shows at t (ms): the source playing (the one that started last), else the last one with a title;
     * null for none. alive(source): false for a source whose provider is gone (a phone that left), which is skipped.
     */
    shown(t, alive) {
        let best = null, bestK = -1;
        Object.keys(this.src).forEach((s) => {
            const o = this.src[s];
            if (!o.meta || !(o.meta.title || o.meta.artist) || (alive && !alive(s))) return;
            const k = (isPlaying(o.state) ? 2e15 : 0) + o.playAt;
            if (k > bestK) { bestK = k; best = s; }
        });
        if (!best) return null;
        const o = this.src[best];
        return { source: SOURCE_NAME[best] || best, title: o.meta.title, artist: o.meta.artist, album: o.meta.album, cover: o.meta.cover,
            state: o.state, playing: isPlaying(o.state), elapsed: this.elapsed(o, t), total: o.time.total, colours: coloursOf(o.meta) };
    }
}

/**
 * The album cover (T442, lib/jpeg.js): the picture file the player names in COVER_FILE, read and decoded once per
 * song, never in a frame's draw. Only the song shown is read, a file over 2 MB is not, and a picture that cannot be
 * read leaves the sleeve in the album's colours. load(path) -> a Promise of the file's bytes (main.js: the file system;
 * the tests: a stand-in).
 *   want(song)   the song shown (or null): a new cover file or a new song starts its read, the old picture goes
 *   img          { w, h, data, ver } once decoded, else null; ver counts the pictures, for the frame signature
 *   error        why the last cover did not show, in words, or null
 */
const COVER_MAX_BYTES = 2 * 1024 * 1024;
const COVER_PX = 300;          // the longest side kept: the sleeve is at most 300 wide
function jpeg() {
    try { return require('./garage_jpeg'); }            // inside a built app
    catch (e) { return require('../../lib/jpeg'); }     // in the repo
}
/**
 * The glow's two colours from the cover itself: the mean colour of its top left and its bottom right half, each made
 * bright enough to glow (a black cover gives a soft grey, never black).
 */
function coverColours(img) {
    const sum = [[0, 0, 0, 0], [0, 0, 0, 0]], d = img.data, step = Math.max(1, Math.floor(Math.min(img.w, img.h) / 50));
    for (let y = 0; y < img.h; y += step) for (let x = 0; x < img.w; x += step) {
        const s = sum[x / img.w + y / img.h < 1 ? 0 : 1], o = (y * img.w + x) * 4;
        s[0] += d[o]; s[1] += d[o + 1]; s[2] += d[o + 2]; s[3]++;
    }
    return sum.map((s) => {
        const n = s[3] || 1, c = [s[0] / n, s[1] / n, s[2] / n], top = Math.max(c[0], c[1], c[2]);
        if (top < 1) return '#6e6e6e';
        const g = Math.max(1, 150 / top);       // the brightest channel to 150 at least
        return '#' + c.map((x) => ('0' + Math.round(Math.min(255, x * g)).toString(16)).slice(-2)).join('');
    });
}
class Cover {
    constructor(load) { this.load = load; this.key = ''; this.img = null; this.error = null; this.ver = 0; }
    want(song) {
        const path = song && song.cover ? song.cover : '';
        const key = path ? path + '|' + (song.album || '') + '|' + (song.artist || '') + '|' + (song.album ? '' : song.title || '') : '';
        if (key === this.key) return;
        this.key = key; this.error = null;
        if (this.img) { this.img = null; this.ver++; }
        if (!path) return;
        const done = (img, error) => {
            if (this.key !== key) return;               // another song came meanwhile
            this.img = img; this.error = error; this.ver++;
        };
        let p;
        try { p = Promise.resolve(this.load(path, COVER_MAX_BYTES)); } catch (e) { p = Promise.reject(e); }
        p.then((buf) => {
            if (!buf || !buf.length) return done(null, 'the cover file is empty');
            if (buf.length > COVER_MAX_BYTES) return done(null, 'the cover file is over 2 MB');
            const r = jpeg().decode(buf, { max: COVER_PX });
            if (r.error) return done(null, r.error);
            done({ w: r.w, h: r.h, data: r.data, ver: this.ver + 1, colours: coverColours(r) }, null);
        }, (e) => done(null, 'the cover file did not open: ' + (e && e.code ? e.code : e && e.message ? e.message : e)));
    }
}

/** A song for the demo: half way through, playing. */
function demo(t) {
    const total = 247000, start = Math.floor(t / total) * total;
    const p = new Player();
    const h = p.handlers('CarPlayMedia', () => start);
    h.currentItemMetadata([{ key: 3, value: 'Northern Lights' }, { key: 5, value: 'The Quiet Hours' }, { key: 7, value: 'Night Roads' }]);
    h.currentItemTime({ elapsed: 0, total: total });
    h.playerState(1);
    return p.shown(t);
}

/** m:ss, or h:mm:ss from an hour. */
function clock(ms) {
    if (!isNum(ms)) return '--:--';
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = ('0' + (s % 60)).slice(-2);
    return h ? h + ':' + ('0' + m).slice(-2) + ':' + ss : m + ':' + ss;
}

module.exports = { IFACE, SOURCES, FIELDS, Player, Cover, COVER_MAX_BYTES, stateOf, metaOf, timeOf, coloursOf, hueOf, isPlaying, demo, clock };

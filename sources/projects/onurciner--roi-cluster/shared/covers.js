'use strict';
/**
 * covers.js - album art for the media cards (Paw, Horizon, Nocturne, Dusk, Dusk Drive, M view and Aurum).
 *
 * The car's own cover is tried first, because it is exactly what the phone shows and needs no internet:
 *   1. the car's COVER_FILE, the picture the phone sent with the track
 *   2. Deezer (free, no key)
 *   3. the iTunes Search API (free, no key)
 *   4. MusicBrainz + the Cover Art Archive (free; at most one request a second)
 *
 * The first picture found is decoded with the vendored jpeg-js decoder (or png.js for a PNG from the car),
 * cropped square and resized to 128x128 RGBA. It is cached in <data>/covers/<sha1>.rgba, so a song played
 * again is never fetched again. Only the title, artist and album are sent to the search services.
 *
 * The car names its cover in BMW's MediaPlayer currentItemMetadata (COVER_FILE): CarPlay's JPEG on
 * /tmp/mediaramdisk... or Android Auto's PNG in /var/cache/projectedmodes. media_player.js reads it; covers.js
 * reads that file first. If it appears after an online cover, it replaces it. If the metadata has no usable
 * name, the newest fresh picture in the same covers folder is tried on a track change.
 *
 * A missing result is not an error: the HUD keeps its vinyl placeholder.
 *
 * Plain Node 8 (the car's 8.16.2): no optional chaining, no ??, no fetch.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jpeg = require('./jpeg');
const png = require('./png');
const Net = require('./net');
const { isCarCover } = require('./media_player');

const OUT = 128;
const TIMEOUT_MS = 12000;
const MAX_JSON = 1024 * 1024;
const MAX_IMAGE = 3 * 1024 * 1024;
const MAX_CAR_IMAGE = 4 * 1024 * 1024;
const CACHE_MAX_FILES = 60;                 // ~3.8 MB of 128x128 RGBA, the oldest go first
const CACHE_MAX_BYTES = 8 * 1024 * 1024;
const CACHE_MAX_AGE = 60 * 24 * 60 * 60 * 1000;
const MB_GAP_MS = 1100;                     // MusicBrainz asks for at most one request a second
const CAR_RETRIES = 4;                      // a file that is still being written (1.2 s before the online sources)
const CAR_RETRY_MS = 300;
const CAR_STALE_MS = 1500;                  // a reused name older than the track change is last song's picture
const CAR_TICK_MS = 1000;                   // while the song plays, look again for a late car cover this often
const USER_AGENT = 'ClusterThemes/0.67.0 (https://github.com/onurciner/roi-cluster)';
const SOURCES = ['COVER_FILE', 'Deezer', 'iTunes', 'MusicBrainz/Cover Art Archive'];

function clean(v, max) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max || 120);
}

/** Loose match key: case, accents, punctuation and a trailing "(feat. ...)" do not matter. */
function norm(v) {
    let s = clean(v).toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* no ICU */ }
    return s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/\b(feat|ft|featuring)\b.*$/, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function sameWay(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
}

/** The car's own cover file: CarPlay's RAM disk or Android Auto's projected-mode cache. */
function carPath(v) {
    const s = clean(v, 300);
    if (!s) return '';
    const abs = path.resolve(s);
    return isCarCover(abs) ? abs : '';
}

/** Decode a JPEG or PNG, crop the centre square and resize it to OUT x OUT RGBA. */
function squareRGBA(imageBuffer) {
    const img = imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 ? png(imageBuffer) : jpeg(imageBuffer, { useTArray: false, formatAsRGBA: true });
    if (!img || !img.width || !img.height || !img.data) throw new Error('unreadable image');
    const w = img.width, h = img.height, side = Math.min(w, h);
    const sx = (w - side) / 2, sy = (h - side) / 2;
    const src = img.data, out = Buffer.alloc(OUT * OUT * 4);
    const sample = (x, y, o) => {
        const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)));
        const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
        const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
        const fx = x - x0, fy = y - y0;
        const p00 = (y0 * w + x0) * 4, p10 = (y0 * w + x1) * 4, p01 = (y1 * w + x0) * 4, p11 = (y1 * w + x1) * 4;
        for (let c = 0; c < 4; c++) {
            const a = src[p00 + c] + (src[p10 + c] - src[p00 + c]) * fx;
            const b = src[p01 + c] + (src[p11 + c] - src[p01 + c]) * fx;
            out[o + c] = Math.max(0, Math.min(255, Math.round(a + (b - a) * fy)));
        }
    };
    for (let y = 0; y < OUT; y++) {
        const yy = sy + (y + 0.5) * side / OUT - 0.5;
        for (let x = 0; x < OUT; x++) {
            const xx = sx + (x + 0.5) * side / OUT - 0.5;
            sample(xx, yy, (y * OUT + x) * 4);
        }
    }
    return out;
}

/** A Lucene query value: quotes and backslashes escaped, control characters gone. */
function lucene(v) {
    return clean(v, 120).replace(/([\\"])/g, '\\$1');
}

class Covers {
    /**
     * opts: { dataDir }; the log and onChange() are the Hud's.
     * onChange(): the cover for the current track became ready, or was cleared.
     */
    constructor(opts, log, onChange) {
        opts = opts || {};
        this.dir = opts.dataDir ? path.join(opts.dataDir, 'covers') : null;
        this.net = new Net(opts.dataDir, log);
        this.log = log || { info: function () {}, warn: function () {} };
        this.onChange = onChange || function () {};
        this.title = '';
        this.artist = '';
        this.album = '';
        this.coverFile = '';
        this.key = '';
        this.state = 'idle';          // idle | loading | ready | none | error
        this.source = '';             // COVER_FILE or the online source that made the buffer
        this.buffer = null;           // 128 x 128 RGBA
        this.started = false;
        this.wanted = false;
        this.fetching = false;
        this.req = null;
        this.warned = false;
        this.trackAt = 0;             // when this song became current (for a fresh car cover file)
        this.trackSeq = 0;
        this.carSince = 0;
        this.carFile = '';            // the car file actually read (metadata path or a scan)
        this.carMtime = 0;
        this.carSeen = false;         // the car has named a cover in this run
        this.carCheckAt = 0;
        this.carBusy = false;
        this.mbAt = 0;                // when the last MusicBrainz/Cover Art Archive request started
        this.mbTimer = null;
        this.carTimer = null;
    }

    start() { this.started = true; this._prune(); this._fetchIfNeeded(); }
    stop() { this.started = false; this._abort(); }
    rgba() { this._carTick(); return this.state === 'ready' ? this.buffer : null; }

    /** The "coverArt" setting. */
    want(on) {
        on = on === true;
        if (on === this.wanted) return;
        this.wanted = on;
        if (!on) { this._abort(); this.state = 'idle'; this.source = ''; this.buffer = null; this.onChange(); return; }
        this._fetchIfNeeded();
    }

    /**
     * A new track (album and car cover file optional). Same title and artist keep the cover already on screen.
     * A late COVER_FILE replaces an online cover; a changed file under a reused name is read again.
     */
    track(title, artist, album, coverFile) {
        title = clean(title, 120); artist = clean(artist, 120);
        if (!title || !artist) { this.clear(); return; }
        album = clean(album, 120);
        coverFile = carPath(coverFile);
        const key = crypto.createHash('sha1').update((title + '|' + artist).toLowerCase()).digest('hex');
        const same = key === this.key;
        if (coverFile) this.carSeen = true;
        if (same && this.state === 'ready') {
            this.album = album || this.album;
            if (coverFile && coverFile !== this.coverFile) this.carFile = '';
            this.coverFile = coverFile || this.coverFile;
            if (this.coverFile) this._carTick(true);
            return;
        }
        if (same && this.state === 'loading') {
            if (coverFile && coverFile !== this.coverFile) this.carFile = '';
            if (coverFile) this.coverFile = coverFile;
            this.album = album || this.album;
            if (this.coverFile) this._carTick(true);
            return;
        }
        if (same && coverFile === this.coverFile && this.state !== 'error' && this.state !== 'idle') {
            this.album = album || this.album;
            if (this.coverFile) this._carTick(true);
            return;
        }
        this._abort();
        if (!same) {
            this.trackAt = Date.now();
            this.trackSeq++;
            this.carSince = this.trackSeq > 1 ? this.trackAt : 0;
            this.carFile = ''; this.carMtime = 0; this.carCheckAt = 0;
        }
        this.title = title; this.artist = artist; this.album = album; this.coverFile = coverFile; this.key = key;
        this.buffer = null; this.warned = false; this.source = '';
        const cached = this._readCache(key);
        if (cached) {
            this.buffer = cached; this.state = 'ready'; this.source = 'cache';
            this.log.info('covers: ' + JSON.stringify(title) + ' from the cache');
            if (this.coverFile) this._carTick(true);
            this.onChange();
            return;
        }
        this.state = 'loading';
        this.onChange();
        this._fetchIfNeeded();
    }

    clear() {
        this._abort();
        this.title = ''; this.artist = ''; this.album = ''; this.coverFile = ''; this.key = '';
        this.state = 'idle'; this.source = ''; this.buffer = null;
        this.carFile = ''; this.carMtime = 0; this.carCheckAt = 0;
        this.onChange();
    }

    _path() { return this.dir && this.key ? path.join(this.dir, this.key + '.rgba') : null; }

    _readCache(key) {
        if (!this.dir) return null;
        try {
            const b = fs.readFileSync(path.join(this.dir, key + '.rgba'));
            return b.length === OUT * OUT * 4 ? b : null;
        } catch (e) { return null; }
    }

    _writeCache(buf) {
        const p = this._path();
        if (!p) return;
        try {
            if (!fs.existsSync(this.dir)) {
                const parent = path.dirname(this.dir);
                if (!fs.existsSync(parent)) fs.mkdirSync(parent);
                fs.mkdirSync(this.dir);
            }
            fs.writeFileSync(p, buf);
            this._prune();
        } catch (e) { this.log.warn('covers: cannot save ' + p + ' (' + e.message + ')'); }
    }

    /** How much the saved covers take: files and bytes on disk. */
    cacheStats() {
        if (!this.dir) return { covers: 0, bytes: 0, limit: CACHE_MAX_FILES };
        let covers = 0, bytes = 0;
        try {
            fs.readdirSync(this.dir).forEach((name) => {
                if (!/^[a-f0-9]{40}\.rgba$/.test(name)) return;
                try { bytes += fs.statSync(path.join(this.dir, name)).size; covers++; } catch (e) { /* gone */ }
            });
        } catch (e) { /* no folder yet */ }
        return { covers: covers, bytes: bytes, limit: CACHE_MAX_FILES };
    }

    /** Delete every saved cover; the cover on screen stays until the track changes. */
    clearCache() {
        if (!this.dir) return;
        try {
            fs.readdirSync(this.dir).forEach((name) => {
                if (/^[a-f0-9]{40}\.rgba$/.test(name)) { try { fs.unlinkSync(path.join(this.dir, name)); } catch (e) { /* gone */ } }
            });
        } catch (e) { /* no folder */ }
    }

    /** Keep the cache small: oldest files first, with a file, byte and age cap. */
    _prune() {
        if (!this.dir) return;
        let names;
        try { names = fs.readdirSync(this.dir); } catch (e) { return; }
        const files = [];
        names.forEach((name) => {
            if (!/^[a-f0-9]{40}\.rgba$/.test(name)) return;
            const p = path.join(this.dir, name);
            try { const st = fs.statSync(p); files.push({ p: p, size: st.size, at: st.mtimeMs || st.mtime.getTime() }); } catch (e) { /* gone */ }
        });
        files.sort((a, b) => a.at - b.at);
        let total = files.reduce((n, f) => n + f.size, 0);
        let count = files.length;
        const now = Date.now();
        files.forEach((f) => {
            if (count > CACHE_MAX_FILES || total > CACHE_MAX_BYTES || now - f.at > CACHE_MAX_AGE) {
                try { fs.unlinkSync(f.p); total -= f.size; count--; } catch (e) { /* gone */ }
            }
        });
    }

    _abort() {
        const req = this.req;
        this.req = null;
        this.fetching = false;
        if (req) { try { req.abort(); } catch (e) { /* gone */ } }
        if (this.mbTimer) { clearTimeout(this.mbTimer); this.mbTimer = null; }
        if (this.carTimer) { clearTimeout(this.carTimer); this.carTimer = null; }
    }

    _fetchIfNeeded() {
        if (!this.started || !this.wanted || this.fetching || !this.title || !this.artist) return;
        if (this.state !== 'loading') return;
        this.fetching = true;
        const key = this.key, title = this.title, artist = this.artist, album = this.album;
        const errors = [];
        const finish = (err, buf, source, detail) => {
            this.fetching = false; this.req = null;
            if (key !== this.key || !this.wanted) return;
            // the car's own cover won while the online sources were still trying: it stays
            if (source !== 'COVER_FILE' && this.state === 'ready' && this.source === 'COVER_FILE') return;
            if (err) {
                this.state = 'error';
                if (!this.warned) {
                    this.warned = true;
                    this.log.warn('covers: ' + (err && err.message || err));
                }
                this.onChange();
                return;
            }
            if (!buf) {
                this.state = 'none';
                const said = errors.length ? ' (' + errors.join('; ').slice(0, 180) + ')' : '';
                this.log.info('covers: no cover for ' + JSON.stringify(title) + said);
                this.onChange();
                return;
            }
            this.buffer = buf; this.state = 'ready'; this.source = source;
            this._writeCache(buf);
            this.log.info('covers: ' + JSON.stringify(title) + ' - ' + JSON.stringify(artist) + ' from ' + source + (detail ? ' (' + detail + ')' : ''));
            this.onChange();
        };
        const next = (i) => {
            if (key !== this.key || !this.wanted) return;
            if (i >= SOURCES.length) return finish(null, null);
            const source = SOURCES[i];
            const failed = (err) => { if (err) errors.push(source + ': ' + (err.message || err)); next(i + 1); };
            try {
                this._find(source, key, title, artist, album, (err, buf, detail) => {
                    if (key !== this.key || !this.wanted) return;
                    if (err) return failed(err);
                    if (buf) return finish(null, buf, source, detail);
                    next(i + 1);
                });
            } catch (e) { failed(e); }
        };
        next(0);
    }

    /** One source: an online search (Deezer/iTunes/MusicBrainz) or the car's own file. */
    _find(source, key, title, artist, album, cb) {
        if (source === 'COVER_FILE') return this._carCover(key, cb);
        let find;
        if (source === 'Deezer') find = this._findDeezer;
        else if (source === 'iTunes') find = this._findItunes;
        else find = this._findMusicBrainz;
        find.call(this, key, title, artist, album, (err, urls) => {
            if (key !== this.key || !this.wanted) return;
            if (err) return cb(err);
            urls = urls || [];
            if (!urls.length) return cb(null, null);
            let last = null;
            const image = (i) => {
                if (key !== this.key || !this.wanted) return;
                if (i >= urls.length) return cb(last, null);
                const go = () => this._download(urls[i], key, (e, buf) => {
                    if (key !== this.key || !this.wanted) return;
                    if (e) { last = e; return image(i + 1); }
                    cb(null, buf, null);
                });
                if (source.indexOf('MusicBrainz') === 0) this._mbLater(key, go); else go();
            };
            image(0);
        });
    }

    _findDeezer(key, title, artist, album, cb) {
        const q = encodeURIComponent(title + ' ' + artist);
        this._json('https://api.deezer.com/search?q=' + q + '&limit=5', (err, j) => {
            if (key !== this.key || !this.wanted) return;
            if (err) return cb(err);
            const list = j && Array.isArray(j.data) ? j.data : [];
            let hit = null;
            for (let i = 0; i < list.length; i++) {
                const x = list[i];
                if (x && x.album && x.album.cover_big && sameWay(x.title, title) && sameWay(x.artist && x.artist.name, artist)) { hit = x; break; }
            }
            if (!hit) {
                for (let i = 0; i < list.length && !hit; i++) {
                    const x = list[i];
                    if (x && x.album && x.album.cover_big && sameWay(x.title, title)) hit = x;
                }
            }
            cb(null, hit ? [hit.album.cover_big] : []);
        });
    }

    _findItunes(key, title, artist, album, cb) {
        const q = encodeURIComponent(title + ' ' + artist);
        this._json('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=5', (err, j) => {
            if (key !== this.key || !this.wanted) return;
            if (err) return cb(err);
            const rows = j && Array.isArray(j.results) ? j.results : [];
            let found = null;
            for (let i = 0; i < rows.length; i++) {
                const x = rows[i];
                if (x && x.artworkUrl100 && sameWay(x.trackName, title) && sameWay(x.artistName, artist)) { found = x; break; }
            }
            if (!found) {
                for (let i = 0; i < rows.length && !found; i++) {
                    const x = rows[i];
                    if (x && x.artworkUrl100 && sameWay(x.trackName, title)) found = x;
                }
            }
            if (!found) return cb(null, []);
            cb(null, [String(found.artworkUrl100).replace(/\/\d+x\d+bb\./, '/300x300bb.')]);
        });
    }

    /**
     * MusicBrainz finds the recording and its releases; the Cover Art Archive serves the front of a release.
     * Both are free and need no key, but MusicBrainz asks clients to stay at or below one request a second.
     */
    _findMusicBrainz(key, title, artist, album, cb) {
        album = album || this.album;
        const base = 'recording:"' + lucene(title) + '" AND artist:"' + lucene(artist) + '"';
        const pickReleases = (rows) => {
            const found = new Map();
            rows.forEach((r) => {
                if (!r || !sameWay(r.title, title)) return;
                (r.releases || []).forEach((rel) => {
                    if (!rel || !rel.id) return;
                    const group = rel['release-group'] && rel['release-group'].id;
                    let score = 0;
                    if (album && sameWay(rel.title, album)) score += 8;
                    if (/official/i.test(rel.status || '')) score += 4;
                    if (/bootleg|promotion|promo/i.test(rel.status || '')) score -= 6;
                    if (/various artists/i.test(rel.title || '')) score -= 2;
                    if (rel['release-group'] && /album/i.test(rel['release-group']['primary-type'] || '')) score += 1;
                    const old = found.get(rel.id);
                    if (!old || score > old.score) found.set(rel.id, { id: rel.id, score: score, group: false });
                    if (group) {
                        const old2 = found.get(group);
                        if (!old2 || score + 2 > old2.score) found.set(group, { id: group, score: score + 2, group: true });
                    }
                });
            });
            return Array.from(found.values()).sort((a, b) => b.score - a.score).slice(0, 4)
                .map((r) => 'https://coverartarchive.org/' + (r.group ? 'release-group/' : 'release/') + encodeURIComponent(r.id) + '/front-500');
        };
        const search = (query, done) => {
            const url = 'https://musicbrainz.org/ws/2/recording?query=' + encodeURIComponent(query) + '&fmt=json&limit=10&inc=releases';
            this._mbJson(url, key, (err, j) => {
                if (key !== this.key || !this.wanted) return;
                if (err) return done(err);
                done(null, j && Array.isArray(j.recordings) ? j.recordings : []);
            });
        };
        const albumQuery = album ? ' AND release:"' + lucene(album.replace(/\s*[\(\[].*?[\)\]]/g, ' ')) + '"' : '';
        search(base + albumQuery, (err, rows) => {
            if (key !== this.key || !this.wanted) return;
            if (err) return cb(err);
            const urls = pickReleases(rows);
            if (!urls.length && albumQuery) return search(base, (e2, rows2) => {
                if (key !== this.key || !this.wanted) return;
                cb(e2, e2 ? null : pickReleases(rows2));
            });
            cb(null, urls);
        });
    }

    /** The car's own cover file: COVER_FILE from the metadata, else the newest fresh picture after a track change. */
    _carCover(key, cb) {
        const explicit = carPath(this.coverFile);
        let attempt = 0;
        const retry = () => {
            if (attempt++ >= CAR_RETRIES) return cb(null, null);
            this.carTimer = setTimeout(() => {
                this.carTimer = null;
                if (key === this.key && this.wanted) start();
            }, CAR_RETRY_MS);
            if (this.carTimer.unref) this.carTimer.unref();
        };
        const read = (file) => {
            this._readCarImage(file, (err, buf, mtime) => {
                if (key !== this.key || !this.wanted) return;
                if (!err && buf) {
                    this.carFile = file; this.carMtime = mtime; this.carSeen = true;
                    return cb(null, buf, file);
                }
                if (explicit && file === explicit) return retry();
                cb(err || null, null);
            });
        };
        const start = () => {
            if (key !== this.key || !this.wanted) return;
            if (!explicit) {
                return this._carScan((file) => {
                    if (file) { this.carFile = file; read(file); }
                    else if (this.carSeen && attempt < CAR_RETRIES) retry();
                    else cb(null, null);
                });
            }
            this._carUsable(explicit, (ok) => {
                if (key !== this.key || !this.wanted) return;
                if (ok) return read(explicit);
                retry();
            });
        };
        start();
    }

    /**
     * Look again for the car's own file while the song plays: a late file replaces an online cover, and a
     * reused name rewritten by the car is read again. Cheap (one stat a second) and quiet while absent.
     */
    _carTick(force) {
        if (!this.started || !this.wanted || this.carBusy) return;
        const now = Date.now();
        if (!force && now - this.carCheckAt < CAR_TICK_MS) return;
        const file = this.carFile || carPath(this.coverFile);
        if (!file) {
            if (!this.carSeen) return;
            this.carCheckAt = now;
            this._carScan((found) => {
                if (!found || !this.started || !this.wanted) return;
                this.carFile = found;
                this._carTick(true);
            });
            return;
        }
        this.carCheckAt = now;
        const key = this.key;
        this._carUsable(file, (ok) => {
            if (!ok || key !== this.key || !this.wanted) return;
            fs.stat(file, (err, st) => {
                if (err || !st.isFile() || !st.size || st.size > MAX_CAR_IMAGE) return;
                if (this.source === 'COVER_FILE' && this.carFile === file && st.mtime.getTime() <= this.carMtime + 200) return;
                this.carBusy = true;
                this._readCarImage(file, (e, buf, mtime) => {
                    this.carBusy = false;
                    if (e || !buf || key !== this.key || !this.wanted) return;
                    if (this.state === 'ready' && this.source === 'COVER_FILE' && this.carFile === file && mtime <= this.carMtime + 200) return;
                    this.buffer = buf; this.state = 'ready'; this.source = 'COVER_FILE';
                    this.carFile = file; this.carMtime = mtime; this.carSeen = true;
                    this._writeCache(buf);
                    this.log.info('covers: ' + JSON.stringify(this.title) + ' - ' + JSON.stringify(this.artist) + ' from COVER_FILE (' + file + ')');
                    this.onChange();
                });
            });
        });
    }

    /** Is this cover file from this track (not the previous song's picture under a reused name)? */
    _carUsable(file, cb) {
        fs.stat(file, (err, st) => {
            if (err || !st.isFile() || !st.size) return cb(false);
            // Android Auto names the current drawing; the file can be older than the app's first sight of the song
            if (file.indexOf('/var/cache/projectedmodes/') === 0) return cb(true);
            const since = this.carSince ? this.carSince - CAR_STALE_MS : 0;
            cb(!since || st.mtime.getTime() >= since);
        });
    }

    /** The newest JPEG/PNG in a covers folder written since the track change. */
    _carScan(cb) {
        if (!this.carSince) return cb(null);
        const dirs = [];
        if (this.coverFile) dirs.push(path.dirname(this.coverFile));
        ['/tmp/mediaramdisk_hu/covers', '/tmp/mediaramdisk/covers', '/var/cache/projectedmodes'].forEach((d) => { if (dirs.indexOf(d) < 0) dirs.push(d); });
        const since = this.carSince - CAR_STALE_MS;
        let best = null;
        dirs.forEach((d) => {
            let names;
            try { names = fs.readdirSync(d); } catch (e) { return; }
            names.forEach((name) => {
                if (!/^[^/]+\.(jpe?g|png)$/i.test(name)) return;
                const p = path.join(d, name);
                try {
                    const st = fs.statSync(p);
                    if (!st.isFile() || !st.size || st.mtime.getTime() < since) return;
                    if (!best || st.mtime.getTime() > best.at) best = { p: p, at: st.mtime.getTime() };
                } catch (e) { /* gone */ }
            });
        });
        cb(best ? best.p : null);
    }

    _readCarImage(file, cb) {
        if (!carPath(file)) return cb(new Error('not a car cover file'));
        fs.stat(file, (err, st) => {
            if (err) return cb(err);
            if (!st.isFile() || !st.size || st.size > MAX_CAR_IMAGE) return cb(new Error('bad car cover file'));
            fs.readFile(file, (e, buf) => {
                if (e) return cb(e);
                try { cb(null, squareRGBA(buf), st.mtime.getTime()); } catch (e2) { cb(e2); }
            });
        });
    }

    _mbLater(key, fn) {
        const run = () => {
            this.mbTimer = null;
            if (key !== this.key || !this.wanted) return;
            this.mbAt = Date.now();
            fn();
        };
        const wait = this.mbAt ? Math.max(0, MB_GAP_MS - (Date.now() - this.mbAt)) : 0;
        if (!wait) return run();
        this.mbTimer = setTimeout(run, wait);
        if (this.mbTimer.unref) this.mbTimer.unref();
    }

    _mbJson(url, key, cb) {
        let tries = 0;
        const ask = () => this._mbLater(key, () => this._json(url, (err, j) => {
            if (err && /HTTP (429|503)/.test(err.message || '') && tries++ < 2) return ask();
            cb(err, j);
        }));
        ask();
    }

    _json(url, cb) {
        let req = null;
        req = this.net.get(url, { headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' }, limit: MAX_JSON, timeout: TIMEOUT_MS }, (err, res) => {
            if (this.req === req) this.req = null;
            if (err) return cb(err);
            if (res.status !== 200) return cb(new Error('HTTP ' + res.status));
            let j;
            try { j = JSON.parse(res.body.toString('utf8')); } catch (e) { return cb(e); }
            cb(null, j);
        });
        this.req = req;
    }

    _download(url, key, cb) {
        let req = null;
        req = this.net.get(url, { headers: { 'User-Agent': USER_AGENT, 'Accept': 'image/*' }, limit: MAX_IMAGE, timeout: TIMEOUT_MS }, (err, res) => {
            if (this.req === req) this.req = null;
            if (key !== this.key || !this.wanted) return;
            if (err) return cb(err);
            if (res.status !== 200) return cb(new Error('image HTTP ' + res.status));
            let buf;
            try { buf = squareRGBA(res.body); } catch (e) { return cb(e); }
            cb(null, buf);
        });
        this.req = req;
        return req;
    }
}

module.exports = Covers;
module.exports.squareRGBA = squareRGBA;
module.exports.carPath = carPath;
module.exports.OUT = OUT;

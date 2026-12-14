'use strict';
/**
 * lyrics.js - synced lyrics for the Paw, Horizon and Nocturne now-playing cards (online, LRCLIB).
 *
 * The car's HmiMediaState gives the song's title, artist and progress, but no lyrics. This asks LRCLIB
 * (lrclib.net, no key, no account) for the track's synced lyrics, keeps the answer in <data>/lyrics.json, and
 * gives hud.js the line at the current track time. Only the title and artist are sent; no personal data.
 *
 * It is off when the "lyrics" setting is off. A missing answer (no internet, not in LRCLIB, plain lyrics only)
 * is reported as a state, so the layout can show the song and artist in the lyric space instead. The demo drive
 * uses the same online lookup.
 *
 * Plain Node 8 (the car's 8.16.2): no optional chaining, no ??, no fetch.
 */
const fs = require('fs');
const path = require('path');
const Net = require('./net');

const API_HOST = 'lrclib.net';
const USER_AGENT = 'ClusterThemes/0.67.0 (https://github.com/onurciner/roi-cluster)';
const TIMEOUT_MS = 12000;
const CACHE_MAX = 40;
const FOUND_TTL = 30 * 24 * 60 * 60 * 1000;    // a found song's lyrics change rarely
const MISS_TTL = 24 * 60 * 60 * 1000;           // ask again tomorrow for a song LRCLIB did not have
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** One line of text: no newlines, no tabs, a sane length. */
function clean(v, max) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max || 160);
}

/** The cache key: title and artist are enough; case and spacing should not matter. */
function keyOf(title, artist) {
    return clean(title).toLowerCase() + '|' + clean(artist).toLowerCase();
}

/**
 * LRC -> [{ t: seconds, text }]. Handles [mm:ss], [mm:ss.xx], [mm:ss.xxx], several timestamps on one line,
 * metadata tags, and the [offset:+/-ms] tag.
 */
function parseLrc(text) {
    if (!text) return [];
    const lines = String(text).split(/\r?\n/);
    let offset = 0;
    lines.forEach((line) => {
        const o = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(line);
        if (o) offset = Number(o[1]) / 1000;
    });
    const out = [];
    lines.forEach((line) => {
        const re = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
        let m, stamps = [];
        while ((m = re.exec(line))) {
            const frac = m[3] || '0';
            const sub = frac.length === 1 ? Number(frac) / 10
                : frac.length === 2 ? Number(frac) / 100
                    : Number(frac) / 1000;
            stamps.push(Number(m[1]) * 60 + Number(m[2]) + sub);
        }
        if (!stamps.length) return;
        const txt = clean(line.replace(/\[[^\]]*\]/g, ''));
        if (!txt) return;
        stamps.forEach((t) => out.push({ t: t + offset, text: txt }));
    });
    out.sort((a, b) => a.t - b.t);
    return out;
}

/** Loose match key: case, accents and punctuation do not matter. */
function norm(v) {
    let s = clean(v).toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* no ICU */ }
    return s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/[^a-z0-9\u00c0-\uffff]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** The plain title, without "Remastered 2011", "(feat. X)" or similar version tags. */
function baseTitle(t) {
    const s = clean(t);
    return s.replace(/\s+-\s+[^-]*\b(remaster(ed)?|version|edit|mix|live|mono|stereo|deluxe|anniversary|single|bonus|acoustic|demo)\b.*$/i, '')
        .replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/ig, '')
        .trim() || s;
}

/** The main artist, before "feat." and the second name after a comma or ampersand. */
function mainArtist(a) {
    return String(a || '').split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i)[0].trim() || clean(a);
}

class Lyrics {
    /**
     * opts: { dataDir }; the log and onChange() are the Hud's.
     * onChange(): a new track started, the lookup finished, or the state changed.
     */
    constructor(opts, log, onChange) {
        opts = opts || {};
        this.cachePath = opts.dataDir ? path.join(opts.dataDir, 'lyrics.json') : null;
        this.net = new Net(opts.dataDir, log);
        this.log = log || { info: function () {}, warn: function () {} };
        this.onChange = onChange || function () {};
        this.cache = this._load();
        this.title = '';
        this.artist = '';
        this.key = '';
        this.state = 'idle';          // idle | loading | ready | none | instrumental | error
        this.lines = [];
        this.duration = 0;            // track length, seconds (when the car has sent it)
        this.started = false;
        this.wanted = false;
        this.fetching = false;
        this.req = null;
        this.warned = false;
    }

    start() {
        this.started = true;
        this._fetchIfNeeded();
    }

    stop() {
        this.started = false;
        this._abort();
    }

    /** The "lyrics" setting: on asks for the current track, off clears the card at once. */
    want(on) {
        on = on === true;
        if (on === this.wanted) return;
        this.wanted = on;
        if (!on) {
            this._abort();
            this.state = 'idle';
            this.lines = [];
            this.onChange();
            return;
        }
        this._fetchIfNeeded();
    }

    /** A new track (or no track). Same title and artist: keep what is already known. */
    track(title, artist, duration) {
        title = clean(title, 120);
        artist = clean(artist, 120);
        this.duration = isNum(duration) && duration > 0 ? duration : 0;
        if (!title || !artist) { this.clear(); return; }
        const key = keyOf(title, artist);
        if (key === this.key && this.state !== 'error' && this.state !== 'idle') return;
        this._abort();
        this.title = title;
        this.artist = artist;
        this.key = key;
        this.lines = [];
        this.warned = false;
        const cached = this.cache[key];
        if (cached && !this._stale(cached)) {
            this._apply(cached);
            this.onChange();
            return;
        }
        this.state = 'loading';
        this.onChange();
        this._fetchIfNeeded();
    }

    /** The lines to show at `seconds` (the track's elapsed time). */
    display(seconds) {
        if (!this.title) return { now: '', next: '', next2: '', next3: '', next4: '', state: 'idle' };
        if (this.state === 'loading') return { now: 'SEARCHING LYRICS', next: '', next2: '', next3: '', next4: '', state: 'loading' };
        if (this.state === 'none') return { now: 'NO SYNCED LYRICS', next: '', next2: '', next3: '', next4: '', state: 'none' };
        if (this.state === 'instrumental') return { now: 'INSTRUMENTAL', next: '', next2: '', next3: '', next4: '', state: 'instrumental' };
        if (this.state === 'error') return { now: 'LYRICS UNAVAILABLE', next: '', next2: '', next3: '', next4: '', state: 'error' };
        if (this.state !== 'ready' || !this.lines.length) return { now: '', next: '', next2: '', next3: '', next4: '', state: this.state };
        const at = isNum(seconds) ? Math.max(0, seconds) : 0;
        let lo = 0, hi = this.lines.length - 1, i = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (this.lines[mid].t <= at + 0.25) { i = mid; lo = mid + 1; } else hi = mid - 1;
        }
        if (i < 0) return { now: '', next: this.lines[0].text, next2: this.lines[1] ? this.lines[1].text : '', next3: this.lines[2] ? this.lines[2].text : '', next4: this.lines[3] ? this.lines[3].text : '', state: 'ready' };
        return {
            now: this.lines[i].text,
            next: this.lines[i + 1] ? this.lines[i + 1].text : '',
            next2: this.lines[i + 2] ? this.lines[i + 2].text : '',
            next3: this.lines[i + 3] ? this.lines[i + 3].text : '',
            next4: this.lines[i + 4] ? this.lines[i + 4].text : '',
            state: 'ready',
        };
    }

    clear() {
        this._abort();
        this.title = '';
        this.artist = '';
        this.key = '';
        this.state = 'idle';
        this.lines = [];
        this.duration = 0;
        this.onChange();
    }

    _abort() {
        const req = this.req;
        this.req = null;
        this.fetching = false;
        if (req) { try { req.abort(); } catch (e) { /* already gone */ } }
    }

    _fetchIfNeeded() {
        if (!this.started || !this.wanted || this.fetching || !this.title || !this.artist) return;
        if (this.state !== 'loading') return;
        this.fetching = true;
        const key = this.key, title = this.title, artist = mainArtist(this.artist), duration = this.duration;
        let done = false;
        const finish = (err, entry) => {
            if (done) return;
            done = true;
            this.fetching = false;
            this.req = null;
            if (key !== this.key || !this.wanted) return;
            if (err) {
                if (err.code === 'notfound') {
                    entry = { at: Date.now(), miss: true };
                } else {
                    this.state = 'error';
                    if (!this.warned) {
                        this.warned = true;
                        this.log.warn('lyrics: ' + (err && err.message || err));
                    }
                    this.onChange();
                    return;
                }
            }
            this._set(key, entry);
            this._apply(entry);
            this.onChange();
        };
        const titles = [title];
        const base = baseTitle(title);
        if (base && base !== title) titles.push(base);
        const request = (url, cb) => {
            this.req = this.net.get(url, {
                headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' },
                limit: 400000, timeout: TIMEOUT_MS,
            }, (err, res) => {
                if (key !== this.key || !this.wanted) return;
                if (err) return cb(err);
                if (res.status !== 200) return cb({ status: res.status });
                let j;
                try { j = JSON.parse(res.body.toString('utf8')); } catch (e) { return cb(e); }
                cb(null, j);
            });
        };
        const entryOf = (rec) => {
            if (!rec) return null;
            if (rec.instrumental) return { at: Date.now(), instrumental: true };
            const synced = parseLrc(rec.syncedLyrics);
            return synced.length ? { at: Date.now(), lines: synced.map((x) => [x.t, x.text]) } : null;
        };
        const search = () => {
            const q = '/api/search?artist_name=' + encodeURIComponent(artist) + '&track_name=' + encodeURIComponent(baseTitle(title));
            request('https://' + API_HOST + q, (err, j) => {
                if (err) { finish(err); return; }
                const list = Array.isArray(j) ? j : [];
                const nt = norm(baseTitle(title)), na = norm(artist);
                const ok = list.filter((r) => {
                    if (!r || !r.trackName) return false;
                    const rt = norm(baseTitle(r.trackName)), ra = norm(r.artistName);
                    return rt && (rt === nt || rt.indexOf(nt) >= 0 || nt.indexOf(rt) >= 0) &&
                        (!na || !ra || ra.indexOf(na) >= 0 || na.indexOf(ra) >= 0);
                });
                ok.sort((a, b) => {
                    const s = (r) => (r.syncedLyrics ? 3 : r.plainLyrics ? 1 : r.instrumental ? 0.5 : 0) +
                        (duration > 0 && r.duration && Math.abs(r.duration - duration) <= 5 ? 1 : 0);
                    return s(b) - s(a);
                });
                const best = ok[0];
                const entry = entryOf(best);
                if (!entry) {
                    this.log.info('lyrics: no synced lyrics for "' + title + '" - "' + this.artist + '"');
                    finish({ code: 'notfound', message: 'no synced lyrics' });
                    return;
                }
                this.log.info('lyrics: "' + (best.trackName || title) + '" - ' + (entry.lines ? entry.lines.length : 'instrumental'));
                finish(null, entry);
            });
        };
        const get = (i) => {
            if (i >= titles.length) { search(); return; }
            let q = '/api/get?artist_name=' + encodeURIComponent(artist) + '&track_name=' + encodeURIComponent(titles[i]);
            if (duration > 0) q += '&duration=' + Math.round(duration);
            request('https://' + API_HOST + q, (err, j) => {
                if (err) {
                    if (err.status === 404 || err.status >= 500) { get(i + 1); return; }
                    finish(err);
                    return;
                }
                if (j && j.instrumental) {
                    this.log.info('lyrics: "' + title + '" is instrumental');
                    finish(null, { at: Date.now(), instrumental: true });
                    return;
                }
                const entry = entryOf(j);
                if (!entry) { get(i + 1); return; }
                this.log.info('lyrics: "' + title + '" - ' + entry.lines.length + ' lines');
                finish(null, entry);
            });
        };
        get(0);
    }

    _apply(entry) {
        if (!entry || entry.miss) { this.state = 'none'; this.lines = []; return; }
        if (entry.instrumental) { this.state = 'instrumental'; this.lines = []; return; }
        const lines = (entry.lines || []).map((x) => ({ t: Number(x[0]), text: clean(x[1]) }))
            .filter((x) => isNum(x.t) && x.text);
        lines.sort((a, b) => a.t - b.t);
        this.lines = lines;
        this.state = lines.length ? 'ready' : 'none';
    }

    /** How much the saved lyrics take: songs, bytes on disk. */
    cacheStats() {
        let bytes = 0;
        if (this.cachePath) { try { bytes = fs.statSync(this.cachePath).size; } catch (e) { /* none */ } }
        return { songs: Object.keys(this.cache).length, bytes: bytes, limit: CACHE_MAX };
    }

    /** Delete the saved lyrics; the line on screen stays until the track changes. */
    clearCache() {
        this.cache = {};
        if (!this.cachePath) return;
        try { fs.unlinkSync(this.cachePath); } catch (e) { /* already gone */ }
    }

    _load() {
        if (!this.cachePath) return {};
        let c;
        try { c = JSON.parse(fs.readFileSync(this.cachePath, 'utf8')); } catch (e) { return {}; }
        if (!c || typeof c !== 'object' || Array.isArray(c)) return {};
        const keys = Object.keys(c);
        if (keys.length > CACHE_MAX) {
            keys.sort((a, b) => (c[a].at || 0) - (c[b].at || 0));
            keys.slice(0, keys.length - CACHE_MAX).forEach((k) => { delete c[k]; });
            try { fs.writeFileSync(this.cachePath, JSON.stringify(c)); } catch (e) { /* read-only here */ }
        }
        return c;
    }

    _stale(entry) {
        return !entry || !isNum(entry.at) || Date.now() - entry.at > (entry.miss ? MISS_TTL : FOUND_TTL);
    }

    _set(key, entry) {
        this.cache[key] = entry;
        const keys = Object.keys(this.cache);
        if (keys.length > CACHE_MAX) {
            keys.sort((a, b) => (this.cache[a].at || 0) - (this.cache[b].at || 0));
            keys.slice(0, keys.length - CACHE_MAX).forEach((k) => { delete this.cache[k]; });
        }
        if (!this.cachePath) return;
        try { fs.writeFileSync(this.cachePath, JSON.stringify(this.cache)); } catch (e) {
            this.log.warn('lyrics: cannot save ' + this.cachePath + ' (' + e.message + ')');
        }
    }
}

module.exports = Lyrics;
module.exports.parseLrc = parseLrc;
module.exports.keyOf = keyOf;

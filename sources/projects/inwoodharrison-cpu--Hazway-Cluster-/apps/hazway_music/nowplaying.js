'use strict';
/**
 * nowplaying.js - what the car itself shows as playing (BMW's HmiMediaState, front screen: Spotify or any other app
 * over CarPlay, Android Auto, Bluetooth or USB): title, artist and the track's position.
 *
 * playerMetadata: two lines, each tagged TITLE / ARTIST / ALBUM (or three rows of text); trackProgress: elapsed and
 * total (seconds or milliseconds). The same decoding as Hazway Cluster's (shared/hud.js _mediaFeed).
 */
const TYPES = { 1: 'ARTIST', 2: 'ALBUM', 3: 'TITLE' };

function clean(v) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); }

/** The text in letters the kit's fonts have: accents dropped, curly quotes and dashes made plain. */
function plain(v) {
    let t = String(v || '');
    try { t = t.normalize('NFD'); } catch (e) { /* no ICU */ }
    return t.replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}

class NowPlaying {
    constructor(log) {
        this.log = log;
        this.title = ''; this.artist = ''; this.album = '';
        this.elapsed = 0; this.total = 0; this.at = 0; this.moved = 0;
        this.logged = 0;
        this.listeners = [];
    }
    onChange(fn) { this.listeners.push(fn); }
    _changed() { this.listeners.forEach((fn) => { try { fn(this); } catch (e) { if (this.log) this.log.error(e); } }); }

    feed(kind, v) {
        if (!v || typeof v !== 'object') return;
        if (v.sink !== undefined && v.sink !== 0 && v.sink !== 'FRONT') return;
        if (this.logged < 8 && this.log) { this.logged++; this.log.info('media ' + kind + ': ' + JSON.stringify(v).slice(0, 300)); }
        if (kind === 'meta') {
            const type = (t) => TYPES[t] || String(t || '').toUpperCase();
            const lines = [[clean(v.firstLineText), type(v.firstLineType)], [clean(v.secondLineText), type(v.secondLineType)]];
            let title = '', artist = '', album = '';
            lines.forEach(([t, k]) => {
                if (!t) return;
                if (k === 'TITLE' && !title) title = t; else if (k === 'ARTIST' && !artist) artist = t; else if (k === 'ALBUM' && !album) album = t;
            });
            if (!title) title = (lines.find(([t, k]) => t && k !== 'ARTIST' && t !== artist) || [''])[0];
            if (!artist) artist = (lines.find(([t]) => t && t !== title && t !== album) || [''])[0];
            if (!title && v.threeRowText) {
                const rows = String(v.threeRowText).split(/[\r\n]+/).map(clean).filter(Boolean);
                title = rows[0] || ''; artist = rows[1] || ''; album = rows[2] || '';
            }
            const changed = title !== this.title || artist !== this.artist;
            if (changed) { this.elapsed = 0; this.total = 0; this.moved = 0; this.at = Date.now(); }
            this.title = title; this.artist = artist; this.album = album;
            if (changed) this._changed();
        } else {
            const e = Number(v.elapsed), t = Number(v.total);
            if (!isFinite(e) || !isFinite(t) || v.hasProgress === false) { this.total = 0; return; }
            const k = t > 10800 ? 1000 : 1;      // a total over 3 hours in seconds is unlikely: milliseconds
            const was = this.total;
            if (e / k !== this.elapsed) this.moved = Date.now();
            this.elapsed = e / k; this.total = t / k; this.at = Date.now();
            if (!was && this.total) this._changed();       // the length is known now: lyrics can be looked up by it
        }
    }

    on() { return !!this.title; }
    /** Playing: the position moved in the last 2.5 s. */
    playing() { return Date.now() - this.moved < 2500; }
    /** The position now, carried on between updates while it plays. null without a length. */
    position() {
        if (!this.total) return null;
        const run = this.playing() ? (Date.now() - this.at) / 1000 : 0;
        return Math.min(this.total, this.elapsed + run);
    }
}

module.exports = { NowPlaying, plain };

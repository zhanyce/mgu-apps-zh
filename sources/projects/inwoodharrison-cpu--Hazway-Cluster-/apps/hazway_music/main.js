'use strict';
/**
 * Hazway Music: what plays (Spotify through CarPlay, or any of the car's own sources) with its lyrics, timed to the
 * song, on the centre screen; and, with the owner's Spotify linked, album art, play / pause / skip and the owner's
 * playlists. Lyrics from LRCLIB (lrclib.net), kept on the car once fetched. Internet: the MGU Store's uplink.
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { NowPlaying } = require('./nowplaying');
const { Lyrics } = require('./lyrics');
const { Spotify } = require('./spotify');
const { Art } = require('./art');
const { Page } = require('./page');
const { Share } = require('./share');
const net = require('./net');

const MEDIA_IF = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';

class App {
    constructor(ctx) {
        this.ctx = ctx; this.log = ctx.log;
        const cfg = ctx.spec.config || {};
        const ua = 'HazwayMusic/' + ctx.spec.version + ' (iDrive 7 MGU app; https://github.com/inwoodharrison-cpu/Hazway-Cluster-)';
        this.media = new NowPlaying(ctx.log);
        this.lyrics = new Lyrics({ dataDir: ctx.dataDir, log: ctx.log, userAgent: ua });
        this.spotify = new Spotify({ dataDir: ctx.dataDir, log: ctx.log, userAgent: ua, clientId: (cfg.spotify || {}).clientId, pairPage: (cfg.spotify || {}).pairPage });
        this.art = new Art({ dataDir: ctx.dataDir, log: ctx.log, userAgent: ua });
        const extra = {};
        extra[MEDIA_IF] = {
            $instance: 'HMI_CID',
            playerMetadata: (v) => this.media.feed('meta', v),
            trackProgress: (v) => this.media.feed('progress', v),
        };
        this.car = new Car(ctx, ['speed'], extra);
        this.page = new Page(this);
        this.share = new Share(ctx.dataDir, ctx.log);
        const kick = () => this.page.kick();
        this.media.onChange(() => { this._want(); kick(); });
        this.lyrics.onChange(() => { this._share(); kick(); });
        this.spotify.onChange(() => { this._want(); kick(); });
        this.art.onChange(kick);
        this.lastKey = null;
    }

    start() {
        this.page.start();
        this._poll();
        if (this.spotify.linked()) this.spotify.refreshPlaylists();
    }

    online() { return !!net.readLease(this.ctx.dataDir); }

    /** What to show: Spotify's track while it has one (exact position, art), else what the car shows as playing. */
    current() {
        const s = this.spotify.linked() ? this.spotify.now() : null;
        if (s && (s.playing || !this.media.on() || sameSong(s, this.media))) return Object.assign({ source: 'spotify' }, s);
        if (!this.media.on()) return s ? Object.assign({ source: 'spotify' }, s) : null;
        const pos = this.media.position();
        return { source: 'car', title: this.media.title, artist: this.media.artist, album: this.media.album, duration: this.media.total, position: pos || 0, playing: this.media.playing(), art: null };
    }

    _want() {
        const c = this.current();
        const key = c ? c.title + '|' + c.artist + '|' + Math.round(c.duration || 0) : null;
        if (key === this.lastKey) return;
        this.lastKey = key;
        if (!c) this.lyrics.want(null); else this.lyrics.want(c.title, c.artist, c.album, c.duration);
    }

    /** Spotify's player every 2.5 s while linked (10 s while nothing plays there), and the lyrics' song kept current. */
    async _poll() {
        let wait = 3000;
        try {
            if (this.spotify.linked()) {
                const p = await this.spotify.poll();
                wait = p && p.is_playing ? 2500 : 10000;
            }
            this._want();
            this._share();
            this._ahead();
            this.page.kick();
        } catch (e) { this.log.warn('poll: ' + (e.message || e)); }
        setTimeout(() => this._poll(), wait);
    }

    /** The song and its timed lyrics for Hazway Cluster (share.js). */
    _share() {
        try { this.share.update(this.current(), this.lyrics.state, this.ctx.settings.get('lyricsOffset')); } catch (e) { this.log.warn('share: ' + (e.message || e)); }
    }

    /** With Spotify linked: the playlists' songs' lyrics fetched ahead, slowly, about once every 6 hours. */
    async _ahead() {
        if (!this.spotify.linked() || !this.spotify.playlists || !this.online()) return;
        if (this.aheadAt && Date.now() - this.aheadAt < 6 * 3600 * 1000) return;
        this.aheadAt = Date.now();
        try {
            // the owner's own playlists first (Spotify only lets this app read those); one refusing doesn't stop the rest
            const mine = this.spotify.t.name || '';
            const lists = this.spotify.playlists.slice().sort((x, y) => (y.owner === mine) - (x.owner === mine)).slice(0, 12);
            for (let i = 0; i < lists.length && this.lyrics.aheadLeft() < 400; i++) {
                try { this.lyrics.prefetch(await this.spotify.playlistSongs(lists[i].uri, 100)); }
                catch (e) { if (e.offline) throw e; this.log.info('lyrics ahead: ' + lists[i].name + ': ' + (e.message || e)); }
            }
            this.log.info('lyrics ahead: ' + this.lyrics.aheadLeft() + ' songs to fetch');
        } catch (e) { this.log.info('lyrics ahead: ' + (e.message || e)); }
    }

    /** Lyrics off while the car moves, when the owner asked for that. */
    drivingLock() {
        if (this.ctx.settings.get('lyricsDriving') !== false) return false;
        const d = this.car.data();
        return !d.demo && d.speed > 8;
    }
}

function sameSong(s, m) {
    const n = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return n(s.title) === n(m.title);
}

mgu.run({
    start(ctx) {
        try { new App(ctx).start(); } catch (e) { ctx.log.error('Hazway Music failed to start: ' + (e && e.stack || e)); }
    },
});

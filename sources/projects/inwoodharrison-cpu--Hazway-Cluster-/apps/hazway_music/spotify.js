'use strict';
/**
 * spotify.js - the owner's Spotify account, through Spotify's Web API (Premium; the app is the owner's own,
 * Development Mode): what plays, play / pause / next / previous, the owner's playlists, and starting one.
 * Spotify plays on the owner's phone as before (so through CarPlay); this only tells Spotify what to do.
 *
 * Linking, without typing anything on the car: the car makes a PKCE pair (the verifier never leaves it) and shows a
 * QR code for the pairing page (docs/spotify/index.html on the repository's GitHub Pages). The phone opens it, signs in
 * to Spotify there, and Spotify sends it back to the page with a one-time code; the page posts that code to a random,
 * single-use ntfy.sh topic the car is polling. The code is useless without the car's verifier, expires in minutes and
 * can be used once. The car swaps it for tokens and keeps the refresh token in its own data folder (spotify.json).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('./net');

const ACCOUNTS = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const RELAY = 'https://ntfy.sh/';
const PAIR_MS = 10 * 60 * 1000;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative';

const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const form = (o) => Object.keys(o).map((k) => k + '=' + encodeURIComponent(o[k])).join('&');

class Spotify {
    constructor(o) {
        this.o = o; this.log = o.log;
        this.file = path.join(o.dataDir || '.', 'spotify.json');
        this.t = {};
        try { this.t = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.t = {}; }
        this.pair = null;            // { verifier, topic, url, until } while the QR code shows
        this.status = this.linked() ? 'linked' : 'unlinked';
        this.why = '';
        this.player = null;          // the last GET /me/player (null: nothing active), with .at
        this.playlists = null;
        this.backoffUntil = 0;
        this.listeners = [];
    }
    onChange(fn) { this.listeners.push(fn); }
    _changed() { this.listeners.forEach((fn) => { try { fn(); } catch (e) { this.log.error(e); } }); }
    configured() { return !!(this.o.clientId && this.o.pairPage); }
    linked() { return !!this.t.refresh; }
    _save() { try { fs.writeFileSync(this.file, JSON.stringify(this.t), { mode: 0o600 }); } catch (e) { this.log.warn('spotify save: ' + e.message); } }
    _net(url, o) { return net.request(url, Object.assign({ dataDir: this.o.dataDir, userAgent: this.o.userAgent, timeoutMs: 10000 }, o)); }

    /* ---------- linking ---------- */
    startPairing() {
        if (!this.configured()) { this.status = 'error'; this.why = 'No Spotify app set up (app.json config.spotify)'; this._changed(); return; }
        const verifier = b64url(crypto.randomBytes(48));
        const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
        const topic = 'hzw' + b64url(crypto.randomBytes(15)).replace(/[^A-Za-z0-9]/g, 'x');
        const url = this.o.pairPage + '?i=' + this.o.clientId + '&s=' + topic + '&c=' + challenge;
        this.pair = { verifier, topic, url, since: Math.floor(Date.now() / 1000) - 5, until: Date.now() + PAIR_MS };
        this.status = 'pairing'; this.why = '';
        this.log.info('spotify: pairing started');
        this._changed();
        clearTimeout(this.pairTimer);
        this.pairTimer = setTimeout(() => this._pollPair(), 3000);
    }
    cancelPairing() { clearTimeout(this.pairTimer); this.pair = null; this.status = this.linked() ? 'linked' : 'unlinked'; this._changed(); }

    async _pollPair() {
        const p = this.pair;
        if (!p) return;
        if (Date.now() > p.until) { this.pair = null; this.status = 'unlinked'; this.why = 'The code ran out: try again'; this._changed(); return; }
        try {
            const r = await this._net(RELAY + p.topic + '/json?poll=1&since=' + p.since, {});
            const lines = r.buf.toString('utf8').split('\n').filter(Boolean);
            for (let i = 0; i < lines.length; i++) {
                let m = null;
                try { m = JSON.parse(lines[i]); } catch (e) { continue; }
                const msg = m && m.event === 'message' ? String(m.message || '') : '';
                if (msg.indexOf('error:') === 0) { this.pair = null; this.status = 'unlinked'; this.why = 'Spotify said: ' + msg.slice(6, 80); this._changed(); return; }
                if (msg.indexOf('code:') === 0 && this.pair === p) { await this._exchange(msg.slice(5).trim(), p); return; }
            }
            if (this.why) { this.why = ''; this._changed(); }
        } catch (e) {
            this.why = e.offline ? 'The car is not online: lyrics and Spotify need the MGU Store internet uplink' : 'Waiting... (' + (e.message || e) + ')';
            this._changed();
        }
        if (this.pair === p) this.pairTimer = setTimeout(() => this._pollPair(), 3000);
    }

    async _exchange(code, p) {
        const r = await this._net(ACCOUNTS, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form({ grant_type: 'authorization_code', code, redirect_uri: this.o.pairPage, client_id: this.o.clientId, code_verifier: p.verifier }),
        });
        this.pair = null;
        if (r.status !== 200 || !r.json || !r.json.refresh_token) {
            this.status = 'unlinked'; this.why = 'Spotify refused the code (' + r.status + (r.json && r.json.error_description ? ': ' + r.json.error_description : '') + ')';
            this.log.warn('spotify: ' + this.why);
            this._changed();
            return;
        }
        this._took(r.json);
        try { const me = await this.api('GET', '/me'); this.t.name = me && me.display_name || ''; this._save(); } catch (e) { /* the name is only shown */ }
        this.status = 'linked'; this.why = '';
        this.log.info('spotify: linked');
        this._changed();
        this.refreshPlaylists();
    }

    _took(j) {
        this.t.access = j.access_token;
        this.t.expires = Date.now() + (Number(j.expires_in) || 3600) * 1000;
        if (j.refresh_token) this.t.refresh = j.refresh_token;
        this._save();
    }

    unlink() { this.t = {}; this._save(); try { fs.unlinkSync(this.file); } catch (e) { /* gone */ } this.player = null; this.playlists = null; this.status = 'unlinked'; this._changed(); }

    async _token(force) {
        if (!force && this.t.access && Date.now() < this.t.expires - 60000) return this.t.access;
        const r = await this._net(ACCOUNTS, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form({ grant_type: 'refresh_token', refresh_token: this.t.refresh, client_id: this.o.clientId }),
        });
        if (r.status === 400 && r.json && r.json.error === 'invalid_grant') {
            this.log.warn('spotify: the link was revoked'); this.unlink(); this.why = 'Spotify ended the link: link it again';
            throw new Error('unlinked');
        }
        if (r.status !== 200 || !r.json || !r.json.access_token) throw new Error('token refresh ' + r.status);
        this._took(r.json);
        return this.t.access;
    }

    /** One Web API call: the JSON back (null for 204). Retries once on 401 (a fresh token); 429 backs off. */
    async api(method, p, body) {
        if (!this.linked()) throw new Error('not linked');
        if (Date.now() < this.backoffUntil) throw new Error('Spotify asked to wait');
        let tok = await this._token(false);
        for (let i = 0; i < 2; i++) {
            const r = await this._net(API + p, { method, body, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } });
            if (r.status === 401 && i === 0) { tok = await this._token(true); continue; }
            if (r.status === 429) { this.backoffUntil = Date.now() + (r.retryAfter || 5) * 1000; throw new Error('Spotify asked to wait'); }
            if (r.status === 204) return null;
            if (r.status >= 200 && r.status < 300) return r.json;
            const msg = r.json && r.json.error && r.json.error.message || ('HTTP ' + r.status);
            const e = new Error(msg); e.status = r.status; e.reason = r.json && r.json.error && r.json.error.reason; throw e;
        }
        throw new Error('not authorised');
    }

    /* ---------- playing ---------- */
    async poll() {
        if (!this.linked()) return null;
        try {
            const t0 = Date.now();
            const j = await this.api('GET', '/me/player?additional_types=track,episode');
            // the position was read about halfway through the round trip: counted from then, so the lyrics don't lag
            const at = Date.now() - Math.min(1500, (Date.now() - t0) / 2);
            this.player = j ? Object.assign(j, { at }) : null;
            if (this.why && this.status === 'linked') this.why = '';
        } catch (e) {
            if (e.offline) this.why = 'Not online';
            else this.why = String(e.message || e);
        }
        return this.player;
    }
    /** The track playing on Spotify, or null: { title, artist, album, duration, position, playing, art, uri, device } */
    now() {
        const p = this.player;
        if (!p || !p.item) return null;
        const it = p.item, imgs = (it.album && it.album.images) || (it.images) || [];
        const art = imgs.slice().sort((a, b) => Math.abs((a.width || 300) - 300) - Math.abs((b.width || 300) - 300))[0];
        const pos = (p.progress_ms || 0) / 1000 + (p.is_playing ? (Date.now() - p.at) / 1000 : 0);
        return {
            title: it.name || '', artist: (it.artists || []).map((a) => a.name).join(', ') || (it.show && it.show.name) || '',
            album: it.album ? it.album.name : '', duration: (it.duration_ms || 0) / 1000, position: Math.min(pos, (it.duration_ms || 0) / 1000),
            playing: !!p.is_playing, art: art ? art.url : null, uri: it.uri, device: p.device ? p.device.name : '',
        };
    }

    async _cmd(method, p, body, guess) {
        try {
            await this.api(method, p, body);
        } catch (e) {
            if (e.status === 404 || e.reason === 'NO_ACTIVE_DEVICE') {
                // nothing active: wake the phone's Spotify (the first device) and try again
                const d = await this.api('GET', '/me/player/devices').catch(() => null);
                const dev = d && d.devices && (d.devices.find((x) => x.type === 'Smartphone') || d.devices[0]);
                if (!dev) throw new Error('Open Spotify on your phone first');
                await this.api(method, p + (p.indexOf('?') < 0 ? '?' : '&') + 'device_id=' + encodeURIComponent(dev.id), body);
            } else if (e.reason === 'PREMIUM_REQUIRED') {
                throw new Error('Spotify Premium is needed to control playback');
            } else throw e;
        }
        if (guess && this.player) guess(this.player);
        this._changed();
        setTimeout(() => this.poll().then(() => this._changed()), 700);
    }
    playPause() { const on = this.player && this.player.is_playing; return this._cmd('PUT', on ? '/me/player/pause' : '/me/player/play', null, (p) => { p.is_playing = !on; p.progress_ms = (p.progress_ms || 0) + (Date.now() - p.at); p.at = Date.now(); }); }
    next() { return this._cmd('POST', '/me/player/next'); }
    previous() { return this._cmd('POST', '/me/player/previous'); }
    playContext(uri) { return this._cmd('PUT', '/me/player/play', { context_uri: uri }); }

    /**
     * A playlist's songs (up to max): [{ title, artist, album, seconds }]. Spotify's February 2026 rules: the items
     * endpoint (was /tracks) and, for an app in Development Mode, only playlists the owner made: others answer 403.
     */
    async playlistSongs(uri, max) {
        const id = String(uri || '').split(':').pop();
        const out = [];
        const fields = 'fields=next,items(item(name,duration_ms,album(name),artists(name)),track(name,duration_ms,album(name),artists(name)))';
        let url = '/playlists/' + encodeURIComponent(id) + '/items?limit=50&' + fields;
        let first = true;
        while (url && out.length < (max || 300)) {
            let j;
            try { j = await this.api('GET', url); } catch (e) {
                if (first && e.status === 404) { url = '/playlists/' + encodeURIComponent(id) + '/tracks?limit=50&' + fields; first = false; continue; }
                throw e;
            }
            first = false;
            (j && j.items || []).forEach((x) => {
                const t = x && (x.item || x.track);
                if (t && t.name) out.push({ title: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), album: t.album ? t.album.name : '', seconds: (t.duration_ms || 0) / 1000 });
            });
            url = j && j.next ? j.next.replace(API, '') : null;
        }
        return out;
    }

    async refreshPlaylists() {
        if (!this.linked()) return;
        try {
            const out = [];
            let url = '/me/playlists?limit=50';
            for (let i = 0; i < 4 && url; i++) {
                const j = await this.api('GET', url);
                (j && j.items || []).forEach((x) => { if (x && x.uri) out.push({ name: x.name || '', uri: x.uri, owner: x.owner && x.owner.display_name || '', count: x.items && x.items.total || x.tracks && x.tracks.total || 0 }); });
                url = j && j.next ? j.next.replace(API, '') : null;
            }
            this.playlists = out;
            this._changed();
        } catch (e) { this.log.warn('spotify playlists: ' + (e.message || e)); }
    }
}

Spotify.SCOPES = SCOPES;
module.exports = { Spotify, SCOPES };

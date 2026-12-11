'use strict';
/**
 * sound.js - (0.6.0) a short sound with a warning, through the car's own audio, no native code.
 *
 * The iDrive 7 audio manager (GENIVI CommandControl, instance 1) has sources for apps: OAPGenericOverlay (1048, played
 * over the music, as a navigation prompt), OAPGenericInterrupt (1047, the music stops for it, as a call) and
 * OAPGenericMedia (1046, the music's own place). BMW's media player (MediaPlayer) has an instance for each of them; it
 * plays a file once its source is connected to the front speakers (MediaSink_Front, 1024). These are the interface
 * facts other MGU apps found (SpeedCam by zakh294, leschi/mgu-media-client, loenne007/idrive-enginesound); the code
 * here is Blitzer's own.
 *
 *   const s = new Sound(ctx);  s.start();
 *   s.play('chime' | 'alarm', { route: 'overlay' | 'interrupt', volume: 0..1 })   one at a time, a second one waits
 *   s.lines()   what happened last, for the page
 *
 * Each sound: connect the source to the sink, wait until it is connected, playFile a WAV written to the temp folder,
 * wait it out, disconnect. Our open connection is written to the data folder until it is gone, so after a crash the
 * next start disconnects it and the music is not left ducked. Never throws.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const AM = 'org.genivi.am.commandinterface.CommandControl';
const MP = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const ROUTES = { overlay: { id: 1048, inst: 'OapGenericOverlay' }, interrupt: { id: 1047, inst: 'OapGenericInterrupt' } };
const SINK = 1024, CONNECTED = 2, RATE = 48000;
const AM_RETRY_MS = 15000, CALL_MS = 4000, CONNECT_WAIT_MS = 2500;

/**
 * The sounds, made here: [start s, length s, Hz] notes, each a soft bell (a fast attack, a decay, a quiet octave).
 *   chime  two notes up (E6, A6): a camera ahead
 *   alarm  three quick high notes: over the limit
 */
const SOUNDS = {
    chime: { len: 0.62, notes: [[0, 0.3, 1318.5], [0.17, 0.45, 1760]] },
    alarm: { len: 0.52, notes: [[0, 0.12, 1975.5], [0.17, 0.12, 1975.5], [0.34, 0.16, 2349.3]] },
};

/** A sound as a 16-bit 48 kHz stereo WAV at vol 0..1. */
function wav(name, vol) {
    const S = SOUNDS[name] || SOUNDS.chime, n = Math.round(RATE * S.len), pcm = new Float32Array(n);
    S.notes.forEach(([t0, len, hz]) => {
        const a = Math.round(t0 * RATE), b = Math.min(n, a + Math.round(len * RATE));
        for (let i = a; i < b; i++) {
            const t = (i - a) / RATE, env = Math.min(1, t / 0.004) * Math.exp(-t * 7 / len);
            pcm[i] += env * (Math.sin(2 * Math.PI * hz * t) + 0.22 * Math.sin(4 * Math.PI * hz * t));
        }
    });
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    const k = (peak ? 0.9 / peak : 1) * Math.max(0, Math.min(1, vol)) * 32767;
    const buf = Buffer.alloc(44 + n * 4);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(RATE, 24);
    buf.writeUInt32LE(RATE * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
    for (let i = 0; i < n; i++) { const v = Math.round(pcm[i] * k); buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4); }
    return buf;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const brief = (x) => { try { return JSON.stringify(x).slice(0, 80); } catch (e) { return String(x); } };
const list = (r) => (Array.isArray(r) ? r : r && typeof r === 'object' ? (Object.keys(r).map((k) => r[k]).find(Array.isArray) || []) : []);

class Sound {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.sig = ctx.signals;
        this.am = null;
        this.mp = {};
        this.busy = false;
        this.next = null;          // the one waiting
        this.steps = [];           // the last sound's steps
        this.state = 'starting';   // for the page
        this.mark = ctx.dataDir ? path.join(ctx.dataDir, 'sound-connection.json') : null;
        this.tmp = os.tmpdir ? os.tmpdir() : '/tmp';
    }

    start() {
        if (!this.sig || !this.sig.proxy || !this.sig.hasNative || !this.sig.hasNative()) { this.state = 'no car audio here (the bench)'; return; }
        this._amReady().then(() => this._leftover()).catch(() => {});
    }

    /** The audio manager, once it answers (it comes up well after the app). */
    _amReady() {
        if (this.am) return Promise.resolve(this.am);
        if (!this.amWait) {
            this.amWait = (async () => {
                for (;;) {
                    try {
                        const p = await this.sig.proxy(AM, '1');
                        await this.sig.call(p, 'getListMainConnections', {}, CALL_MS);
                        this.am = p;
                        this.state = 'ready';
                        this.log.info('sound: audio manager ready');
                        return p;
                    } catch (e) {
                        this.state = 'waiting for the audio manager (' + String(e && e.message || e).slice(0, 50) + ')';
                        await wait(AM_RETRY_MS);
                    }
                }
            })();
        }
        return this.amWait;
    }

    /** A connection a crash left open: disconnected. */
    async _leftover() {
        let id = null;
        try { id = JSON.parse(fs.readFileSync(this.mark, 'utf8')).id; } catch (e) { return; }
        try { await this.sig.call(this.am, 'disconnect', { mainConnectionID: id }, CALL_MS); this.log.info('sound: left-over connection ' + id + ' closed'); } catch (e) { this.log.warn('sound: left-over ' + id + ': ' + e); }
        try { fs.unlinkSync(this.mark); } catch (e) { /* gone */ }
    }

    play(name, opts) {
        if (!this.am) { this.steps = [this.state]; return; }
        if (this.busy) { this.next = [name, opts]; return; }
        this.busy = true;
        this._play(name, opts || {}).catch((e) => this._step('failed: ' + (e && e.message || e))).then(() => {
            this.busy = false;
            const n = this.next;
            this.next = null;
            if (n) this.play(n[0], n[1]);
        });
    }

    _step(s) { this.steps.push(s); this.log.info('sound: ' + s); }

    async _play(name, o) {
        const R = ROUTES[o.route] || ROUTES.overlay, S = SOUNDS[name] || SOUNDS.chime;
        this.steps = [];
        const file = path.join(this.tmp, 'blitzer-' + name + '.wav');
        fs.writeFileSync(file, wav(name, o.volume === undefined ? 0.7 : o.volume));
        const r = await this.sig.call(this.am, 'connect', { sourceID: R.id, sinkID: SINK }, CALL_MS);
        const id = r && typeof r === 'object' ? (r.mainConnectionID !== undefined ? r.mainConnectionID : r.connectionID) : r;
        this._step('connect ' + R.inst + ': ' + brief(r));
        if (id !== undefined && id !== null && this.mark) { try { fs.writeFileSync(this.mark, JSON.stringify({ id })); } catch (e) { /* no data folder */ } }
        try {
            for (let t = 0; t < CONNECT_WAIT_MS; t += 150) {
                const c = list(await this.sig.call(this.am, 'getListMainConnections', {}, CALL_MS)).find((x) => x && x.sourceID === R.id && x.sinkID === SINK);
                if (c && c.connectionState === CONNECTED) break;
                await wait(150);
            }
            if (!this.mp[R.inst]) this.mp[R.inst] = await this.sig.proxy(MP, R.inst);
            this._step('playFile: ' + brief(await this.sig.call(this.mp[R.inst], 'playFile', { path: file, languageCode: 0 }, CALL_MS)));
            await wait(S.len * 1000 + 400);
        } finally {
            const conn = id !== undefined && id !== null ? id : null;
            if (conn !== null) {
                try { this._step('disconnect: ' + brief(await this.sig.call(this.am, 'disconnect', { mainConnectionID: conn }, CALL_MS))); } catch (e) { this._step('disconnect: ' + e); }
                try { fs.unlinkSync(this.mark); } catch (e) { /* gone */ }
            }
        }
    }

    /** For the page: the state and the last sound's steps. */
    lines() { return ['Audio: ' + this.state].concat(this.steps.length ? ['Last sound:'].concat(this.steps.map((s) => '  ' + s)) : ['No sound played yet.']); }
}

module.exports = { Sound, wav, SOUNDS };

'use strict';
/*
 * mix_player.js - engine sound on top of CarPlay music.
 *
 * A source of our own on the front speakers loses against CarPlay: the phone owns that sink. So this
 * path does not open an audio device at all. It adds the engine sound into the SmartX ring buffer of
 * the CarPlay music stream, a few milliseconds before SmartX reads it: the music keeps playing and
 * nothing is ducked while there is headroom - only when the sum would clip is the music pulled down
 * a little (never hard-clipped).
 *
 * The ring buffer and the mixing itself come from TomWrks Sound (tools/tomwrks-audiod/alsa_play.py
 * 'mix', MIT, see native/sound-mix/LICENSE). That code was proven in a car; the ring layout is
 * hardware and firmware specific, so it is not re-implemented here. This file only finds the
 * channel, feeds 24 kHz PCM and reports the state.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const TOOL = '/var/opt/mgu-sound-mix/current/alsa_play.py';
// The head unit has no python3 on PATH: the interpreter comes with the mgu-python tool, which installs
// into /var/opt/mgu-python/current/bin. spawn('python3') then fails with ENOENT even though it is
// there, so every candidate is looked up on disk first.
const PYTHON = [
    '/var/opt/mgu-python/current/bin/python3',
    '/var/opt/mgu-python/current/bin/python',
    '/usr/bin/python3',
    '/usr/local/bin/python3',
    '/bin/python3',
    '/usr/bin/python3.12',
    '/usr/bin/python3.11',
];
const PYTHON_NAMES = ['python3', 'python', 'python3.12', 'python3.11', 'python3.10', 'python3.9'];
const PYTHON_DIRS = ['/var/opt/mgu-python/current/bin', '/usr/bin', '/usr/local/bin', '/bin'];
PYTHON_DIRS.forEach((d) => { if (PYTHON.indexOf(d + '/python3') < 0) PYTHON.push(d + '/python3'); });
const SHM = '/dev/shm';
const RATE = 24000;          // the PCM we send is 24 kHz stereo; the mixer upsamples it into the music ring
const MUSIC_RING = 48000;    // the ring CarPlay and Android Auto actually play music through is 48 kHz
// Names the car uses for that music channel (TomWrks Sound mixes into exactly these).
const MUSIC_NAMES = ['CarPlayMain_CF_48_STEREO', 'CarPlayMusic_CF_48_STEREO', 'AndroidAutoMedia_CF_48_STEREO'];
// Restrict this workaround to known CarPlay/Android Auto music stream families. A generic "music"
// match can select PhoneMusic or a BMW sink, which is not the stream the user asked us to modify.
const MUSIC_RE = /^(?:CarPlay(?:Main|Music)?|AndroidAutoMedia)_CF_(?:48|24)_STEREO$/i;
const TICK_MS = 10;
const LEAD_MS = 20;          // keep only a short live buffer; the Python mixer has its own ring guard
const RING = /^smartx_(.+)_p_ringbuffer$/;

/** Can this file be started: exists, readable and executable. */
function canExec(file) {
    try {
        if (!fs.statSync(file).isFile()) return false;
        fs.accessSync(file, fs.constants.R_OK | fs.constants.X_OK);
        return true;
    } catch (_) { return false; }
}

/** A python interpreter in this directory, whatever the tool named it (python3, python, python3.12, ...). */
function pythonIn(dir) {
    let i;
    for (i = 0; i < PYTHON_NAMES.length; i++) {
        const p = dir + '/' + PYTHON_NAMES[i];
        if (canExec(p)) return p;
    }
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return ''; }
    names.sort();
    for (i = 0; i < names.length; i++) {
        if (/^python[0-9.]*$/.test(names[i]) && canExec(dir + '/' + names[i])) return dir + '/' + names[i];
    }
    return '';
}

/** The python3 on this head unit: the mgu-python tool's own binary, else a system one, else one on PATH. */
function findPython(name) {
    if (name && name !== 'python3' && name !== 'python') return canExec(name) ? name : '';
    let i, p;
    for (i = 0; i < PYTHON.length; i++) if (canExec(PYTHON[i])) return PYTHON[i];
    let dirs = [];
    try { dirs = fs.readdirSync('/var/opt'); } catch (_) { dirs = []; }
    for (i = 0; i < dirs.length; i++) {
        if (dirs[i] === 'mgu-python') continue;                                 // already tried above
        p = pythonIn('/var/opt/' + dirs[i] + '/current/bin');
        if (p) return p;
    }
    const path = (process.env.PATH || '').split(':');
    for (i = 0; i < path.length; i++) {
        if (!path[i]) continue;
        p = pythonIn(path[i]);
        if (p) return p;
    }
    return '';
}

/** SmartX playback channels present in /dev/shm: [{ file, name, rate }]. */
function channels(dir) {
    let names = [];
    try { names = fs.readdirSync(dir || SHM); } catch (_) { return []; }
    const out = [];
    names.forEach((n) => {
        const m = RING.exec(n);
        if (!m) return;
        const rate = /_CF_24_/i.test(n) ? 24000 : /_CF_48_/i.test(n) ? 48000 : null;
        out.push({ file: path.join(dir || SHM, n), name: m[1], rate: rate });
    });
    return out;
}

/**
 * The music stream to mix into. The engine sound has to land in the ring the car plays the music from,
 * and that one is 48 kHz: the 24 kHz CarPlay channels are converter sources, not the music. The mixer
 * itself takes 24 kHz PCM on stdin and upsamples it into the 48 kHz ring.
 */
function pickChannel(dir, preferred) {
    const all = channels(dir);
    const byName = (n) => all.filter((c) => c.name === n)[0];
    const first = (test) => all.filter(test)[0] || null;
    if (preferred) {
        const hit = byName(preferred);
        if (hit && hit.rate === MUSIC_RING && MUSIC_RE.test(hit.name)) return hit;
    }
    let i, hit;
    for (i = 0; i < MUSIC_NAMES.length; i++) { hit = byName(MUSIC_NAMES[i]); if (hit) return hit; }
    // The vendored mixer reads/writes the SmartX ring as 48 kHz and upsamples 24 kHz input.
    // A 24 kHz ring is not a safe fallback: it can be mis-timed or mis-pitched by that mixer.
    return first((c) => c.rate === MUSIC_RING && MUSIC_RE.test(c.name));
}

/** 48 kHz -> 24 kHz, S16LE stereo: average two frames (two poles of the same decimation). */
function downsample(buf) {
    const frames = Math.floor(buf.length / 4), out = Buffer.alloc(Math.floor(frames / 2) * 4);
    for (let i = 0; i < Math.floor(frames / 2); i++) {
        const a = i * 8, b = a + 4, o = i * 4;
        out.writeInt16LE(Math.round((buf.readInt16LE(a) + buf.readInt16LE(b)) / 2), o);
        out.writeInt16LE(Math.round((buf.readInt16LE(a + 2) + buf.readInt16LE(b + 2)) / 2), o + 2);
    }
    return out;
}

class RingMixPlayer {
    /**
     * opts: { synth, tool, dir, channel, findPython(name), spawn, exists(file), log, onState }
     * The synthesizer is shared with the normal player, so profile, tuning and volume stay in one place.
     */
    constructor(opts) {
        const o = opts || {};
        this.synth = o.synth;
        this.tool = o.tool || TOOL;
        this.dir = o.dir || SHM;
        this.preferred = o.channel || '';
        this.findPython = o.findPython || findPython;
        this.spawn = o.spawn || cp.spawn;
        this.exists = o.exists || ((f) => { try { fs.accessSync(f, fs.constants.R_OK); return true; } catch (_) { return false; } });
        this.log = o.log || console;
        this.onState = o.onState || (() => {});
        this.run = null;
        this.status = 'off';
        this.detail = '';
        this.lastError = '';       // kept until the next successful start: the Setup test and the row show it
        this.lastAccepted = false; // the mixer printed that it took the ring
        this.channel = null;
        this.stats = { written: 0, underruns: 0, late: 0, progress: 0 };
    }

    /** Everything the Setup test can say about this path, one line each. */
    diag() {
        const all = channels(this.dir);
        const c = pickChannel(this.dir, this.preferred);
        const lines = [
            'Mix tool: ' + (this.exists(this.tool) ? this.tool : 'NOT installed (mgu-sound-mix)'),
            'Python: ' + (this.findPython('python3') || 'not found - install mgu-python in MGU Store'),
            'Streams in /dev/shm: ' + (all.length ? all.map((x) => x.name + ' ' + (x.rate || '?') + ' Hz').join(', ') : 'none'),
            'Music stream: ' + (c ? c.name + ' ' + c.rate + ' Hz (engine sound is mixed in, not a device)' : 'no CarPlay music stream - start music over CarPlay'),
        ];
        if (this.lastError) lines.push('Last error: ' + this.lastError);
        return lines;
    }

    /** Start the mixer for a moment and report what happened (Setup test). */
    probe(cb) {
        const self = this;
        if (this.playing()) this.stop();
        if (!this.available()) { cb({ ok: false, detail: this.reason(), written: 0 }); return; }
        this.lastError = '';
        if (!this.start()) { cb({ ok: false, detail: this.detail, written: 0 }); return; }
        const ch = this.channel;
        setTimeout(function () {
            const written = self.stats.written;
            const status = self.status;
            const detail = self.detail;
            const accepted = self.lastAccepted;
            self.stop();
            cb({ ok: status !== 'error' && written > 0, written: written, detail: detail, channel: ch ? ch.name : '',
                accepted: accepted });
        }, 1500);
    }

    /** Is the mixer available: the tool installed and a CarPlay/Android Auto music stream present? */
    available() {
        return this.exists(this.tool) && !!pickChannel(this.dir, this.preferred);
    }

    /** Why not, for the Setup row. */
    reason() {
        if (!this.exists(this.tool)) return 'Install the tool Sound Mix (mgu-sound-mix) in MGU Store';
        const all = channels(this.dir);
        if (!all.length) return 'No CarPlay/Android Auto music stream in /dev/shm (is music playing over CarPlay?)';
        const c = pickChannel(this.dir, this.preferred);
        if (!c) return 'No CarPlay/Android Auto music stream to mix into - start music over CarPlay' + (all.length ? ' (streams: ' + all.map((x) => x.name).join(', ') + ')' : ' (nothing in /dev/shm)');
        return 'Ready to mix into ' + c.name + ' (' + c.rate + ' Hz)';
    }

    state(status, detail) {
        this.status = status;
        this.detail = detail || '';
        if (status === 'error' && this.detail) this.lastError = this.detail;
        this.onState({ status: status, detail: this.detail });
    }

    playing() { return !!this.run; }

    start() {
        if (this.run) return true;
        this.lastAccepted = false;
        const c = pickChannel(this.dir, this.preferred);
        if (!c) { this.state('error', this.reason()); return false; }
        if (!this.exists(this.tool)) { this.state('error', this.reason()); return false; }
        const python = this.findPython('python3');
        if (!python) { this.state('error', 'python3 not found: install mgu-python in MGU Store'); return false; }
        // The mixer writes into the ring the car owns: if this process may not open it read/write, python dies
        // instantly and every write to it is an EPIPE. Say that instead of showing the broken pipe.
        try { fs.accessSync(c.file, fs.constants.R_OK | fs.constants.W_OK); }
        catch (e) { this.state('error', 'Music stream not writable: ' + path.basename(c.file) + ' (' + (e.code || e.message) + ')'); return false; }
        let child;
        try {
            child = this.spawn(python, [this.tool, 'mix', c.name, String(RATE)], { stdio: ['pipe', 'pipe', 'pipe'] });
        } catch (e) { this.state('error', 'mixer did not start: ' + e.message); return false; }
        const run = { child: child, t0: Date.now(), produced: 0, timer: null, error: '', said: '', accepted: false, blocked: false };
        this.run = run;
        this.channel = c;
        this.stats = { written: 0, underruns: 0, late: 0, progress: 0 };
        let err = '';
        child.stderr.on('data', (d) => {
            err += d.toString('utf8');
            let k;
            while ((k = err.indexOf('\n')) >= 0) {
                const line = err.slice(0, k); err = err.slice(k + 1);
                if (!line.trim()) continue;
                if (/underrun!!! \(Musik/.test(line)) this.stats.late++;
                else if (/underrun!!!/.test(line)) this.stats.underruns++;
                else { run.said = line.trim(); run.accepted = run.accepted || /mischt in/.test(line); }
                this.log.warn('[Active Sound] mix: ' + line.trim().slice(0, 200));
            }
            if (err.length > 2000) err = '';
        });
        let out = '';
        child.stdout.on('data', (d) => {
            out += d.toString('utf8');
            const m = /P (\d+)/.exec(out);
            if (m) this.stats.progress = Number(m[1]);
            if (out.length > 500) out = '';
        });
        child.on('error', (e) => this.fail(run, 'mixer: ' + e.message));
        child.stdin.on('error', (e) => this.fail(run, 'music stream: ' + e.message));
        // Do not keep queueing PCM into a backed-up child pipe. On drain, discard stale catch-up
        // audio and resume close to the live timeline; this bounds memory and prevents long lag.
        child.stdin.on('drain', () => {
            if (this.run !== run) return;
            run.blocked = false;
            run.produced = Math.floor((Date.now() - run.t0 + LEAD_MS) / 1000 * RATE);
            this.pump(run, c.rate);
        });
        child.on('close', (code) => {
            if (this.run !== run) return;
            this.fail(run, 'mixer stopped (code ' + code + ')' + (err ? ': ' + err.trim().split('\n').pop().slice(0, 160) : ''));
        });
        child.on('exit', (code, sig) => { if (!run.said) run.said = 'mixer exited (' + (sig || ('code ' + code)) + ') without a message'; });
        this.lastError = '';
        run.said = '';
        this.state('playing', 'Mixing into ' + c.name);
        // Start feeding immediately. Pipe and child error handlers surface an unavailable ring;
        // holding a 120 ms startup buffer only delays the engine sound.
        run.timer = setInterval(() => this.pump(run, c.rate), TICK_MS);
        this.pump(run, c.rate);
        return true;
    }

    pump(run, rate) {
        if (this.run !== run || run.blocked) return;
        const due = Math.floor((Date.now() - run.t0 + LEAD_MS) / 1000 * RATE);
        let want = due - run.produced;
        if (want > RATE / 4) { run.produced = due - RATE / 50; want = RATE / 50; }   // after a stall: resync
        while (want > 0) {
            const n = Math.min(240, want);                  // 10 ms of 24 kHz audio
            const pcm = downsample(this.synth.renderS16(n * 2));
            let accepted;
            try { accepted = run.child.stdin.write(pcm); } catch (e) { return this.fail(run, 'music stream: ' + e.message); }
            run.produced += n;
            this.stats.written += n;
            want -= n;
            if (!accepted) { run.blocked = true; break; }
        }
    }

    fail(run, msg) {
        if (this.run !== run) return;
        // A broker pipe is a symptom: the reason is what the mixer printed before it went away.
        const said = run.said ? ' - ' + run.said : '';
        this.stop();
        this.state('error', msg + said);
    }

    stop() {
        const run = this.run;
        if (!run) return;
        this.run = null;
        if (run.timer) clearInterval(run.timer);
        try { run.child.stdin.destroy(); } catch (_) { /* gone */ }
        try { run.child.kill('SIGTERM'); } catch (_) { /* gone */ }
        this.state('off', '');
    }
}

module.exports = { RingMixPlayer, TOOL, SHM, RATE, MUSIC_RING, MUSIC_NAMES, PYTHON, PYTHON_NAMES, channels, pickChannel, downsample, findPython, pythonIn, canExec };

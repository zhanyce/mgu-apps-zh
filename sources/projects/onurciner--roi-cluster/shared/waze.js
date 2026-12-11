'use strict';
/**
 * waze.js - the phone map in a theme (Cluster Themes, page.js Map tab).
 *
 * The cluster has ONE map slot: 1088x480 at (416, 120) of the panel, under everything an app draws. BMW's own
 * map view fills it, and so does robertnisipeanu's Maps on cluster (the app formerly called Waze on Cluster):
 * Waze, Apple Maps or Google Maps from CarPlay / Android Auto. A theme shows whatever holds the slot by cutting
 * a window over it. Nothing is moved, and the window is not opened by asking Maps on cluster for anything.
 *
 * What this does:
 *  - reads Maps on cluster's status file (/run/waze-on-cluster/status.json, 0644, rewritten about once a second:
 *    { state: idle|starting|showing|frozen|error|off|unsupported, target, cluster, reason }) every second;
 *  - if a map an older version of this app had moved into the panel is still there, asks once for it back on its
 *    own slot ({"cmd":"start","target":"map"}), then never touches the control socket again;
 *  - reports the live phone-map state on the Map tab. The theme's map window is opened by "Show map inside the
 *    theme" and shows BMW's own map even when Maps on cluster is not running.
 *
 * The current Maps on cluster has no "draw in the panel" command: asking for it waits for ever, which is why
 * older builds never showed a map. The car's own Instrument cluster > Central display area must be set to
 * Map view for anything to be in the slot. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const net = require('net');
const path = require('path');

const STATUS_PATH = '/run/waze-on-cluster/status.json';
const CONTROL_PATH = '/dev/shm/waze-on-cluster/ctl.sock';
const POLL_MS = 1000;
const STALE_MS = 10000;          // a status file older than this: the service isn't running
const RETRY_MS = 5000;           // before trying to give a moved map back again
const LINGER_MS = 800;           // how long we stay connected after the command (its answer, then close)

class Waze {
    /**
     * opts: { status, control, dataDir }; env WAZE_STATUS / WAZE_CTL override the paths (the Mac bench's fake).
     * onChange(): called when the phone-map state or the page's status text changes.
     */
    constructor(opts, log, onChange) {
        opts = opts || {};
        this.statusPath = process.env.WAZE_STATUS || opts.status || STATUS_PATH;
        this.controlPath = process.env.WAZE_CTL || opts.control || CONTROL_PATH;
        this.memo = opts.dataDir ? path.join(opts.dataDir, 'waze.json') : null;
        this.log = log;
        this.onChange = onChange || (() => {});
        this.wanted = false;         // the chart's map window is open (the setting, and a map-slot layout)
        this.st = null;              // the last status read: { state, target, cluster, reason } or null
        this.up = false;             // the phone map is on the cluster (for the Map tab's live state)
        this.sending = false;
        this.nextTry = 0;
        this.problem = null;         // 'busy' | an error text, from a give-back
        this.moved = false;          // an older version moved it into the panel; give it back
        try { this.moved = JSON.parse(fs.readFileSync(this.memo, 'utf8')).moved === true; } catch (e) { /* first run */ }
        this.lastText = null;
    }

    start() {
        this.timer = setInterval(() => this._poll(), POLL_MS);
        this._poll();
    }

    /** Stop polling; if an older version moved the map, give it back (best effort: the process may be exiting). */
    stop() {
        clearInterval(this.timer);
        if (this.moved && this.st && this.st.target === 'panel') this._send('map');
    }

    /** Whether the theme's map window is open (used for the page's live state; nothing is sent to the service). */
    want(on) {
        on = on === true;
        if (on === this.wanted) return;
        this.wanted = on;
        this.nextTry = 0;
        this._sync();
    }

    /** For the page: { text, up, ok } (ok: false when something is wrong). */
    info() {
        const s = this.st;
        if (!s) return { text: 'Maps on cluster isn\'t running (BMW\'s own map can still show)', up: false, ok: false };
        if (s.state === 'unsupported') return { text: 'Maps on cluster: this car isn\'t supported', up: false, ok: false };
        if (s.state === 'off' || s.cluster === false) return { text: 'Cluster map is switched off in Maps on cluster', up: false, ok: false };
        if (s.target && s.target !== 'map' && s.target !== 'panel') return { text: 'Phone map is shown by another app', up: false, ok: false };
        if (!this.wanted) return { text: 'Map window off', up: false, ok: true };
        if (s.state === 'showing') return { text: 'Phone map on the cluster', up: true, ok: true };
        if (s.state === 'frozen') return { text: 'Phone map frozen, waiting for the phone', up: false, ok: false };
        if (s.state === 'starting') return { text: 'Phone map starting' + (s.reason ? ' (' + s.reason + ')' : ''), up: false, ok: true };
        if (s.state === 'error') return { text: 'Maps on cluster: ' + (s.reason || 'error'), up: false, ok: false };
        return { text: 'No map from the phone yet', up: false, ok: true };
    }

    _poll() {
        fs.stat(this.statusPath, (err, st) => {
            if (err || Date.now() - st.mtime.getTime() > STALE_MS) return this._update(null);
            fs.readFile(this.statusPath, 'utf8', (e, txt) => {
                let s = null;
                try {
                    if (!e) {
                        const j = JSON.parse(txt);
                        s = {
                            state: String(j.state || ''),
                            target: j.target == null ? null : String(j.target),
                            reason: typeof j.reason === 'string' ? j.reason.slice(0, 60) : '',
                            cluster: !(j.cluster === 0 || j.cluster === false || j.cluster === '0'),
                        };
                    }
                } catch (x) { s = null; }
                this._update(s);
            });
        });
    }

    _update(s) {
        this.st = s;
        // a map an older version moved into the panel goes back to its own slot once
        if (s && s.target !== 'panel' && this.moved) this._setMoved(false);
        const onCluster = !!(s && s.cluster !== false && (s.target === 'map' || s.target === 'panel' || !s.target));
        const up = !!(this.wanted && onCluster && (s.state === 'showing' || s.state === 'starting' || s.state === 'frozen'));
        const text = this.info().text;
        const changed = up !== this.up || text !== this.lastText;
        this.up = up;
        this.lastText = text;
        this._sync();
        if (changed) this.onChange();
    }

    _sync() {
        const s = this.st;
        if (this.sending || Date.now() < this.nextTry || !s) return;
        if (this.moved && s.target === 'panel') this._send('map');
    }

    _send(target) {
        this.sending = true;
        this.nextTry = Date.now() + RETRY_MS;
        let answer = '', done = false;
        const sock = net.connect(this.controlPath);
        const finish = (problem) => {
            if (done) return;
            done = true;
            clearTimeout(t);
            try { sock.destroy(); } catch (e) { /* closed */ }
            this.sending = false;
            if (/"reason"\s*:\s*"busy"/.test(answer)) problem = 'busy';
            this.problem = problem || null;
            if (!this.problem) {
                this._setMoved(false);
                this.log.info('waze: the phone map was given back to its own slot');
            } else this.log.info('waze: "start ' + target + '" not sent (' + this.problem + '), retrying in ' + RETRY_MS / 1000 + ' s');
        };
        const t = setTimeout(() => finish(null), LINGER_MS + 1000);
        sock.setEncoding('utf8');
        sock.on('data', (d) => { if (answer.length < 4096) answer += d; });
        sock.on('error', (e) => finish(e.code || e.message));
        sock.on('close', () => finish(null));
        sock.on('connect', () => {
            sock.write(JSON.stringify({ cmd: 'start', target }) + '\n');
            setTimeout(() => { try { sock.end(); } catch (e) { /* closed */ } }, LINGER_MS);
        });
    }

    _setMoved(on) {
        this.moved = on;
        if (!this.memo) return;
        try { fs.writeFileSync(this.memo, JSON.stringify({ moved: on })); } catch (e) { this.log.warn('waze: cannot save ' + this.memo + ' (' + e.message + ')'); }
    }
}

module.exports = Waze;

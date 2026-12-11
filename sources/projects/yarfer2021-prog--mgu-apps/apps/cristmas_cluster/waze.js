'use strict';
/*
 * waze.js - cooperation with "Maps on cluster" (robertnisipeanu/idrive-apps, waze-on-cluster).
 *
 * Both apps draw on the cluster's panel and share its upload budget
 * (about 5.5 MB/s). When CristmasCluster's lights are on we pause the map on
 * the cluster so the show never starves it or the other way round; when the
 * lights go off we ask for the map back. Only the cluster slot is touched;
 * a HUD map, if any, is left alone.
 *
 * The render control socket /dev/shm/waze-on-cluster/ctl.sock speaks newline-
 * terminated JSON. The app (and this module) send {"cmd":"cluster","on":"0"|"1"}:
 * on "0" the map leaves the cluster (BMW's own content shows); on "1" it comes
 * back. The tool saves the choice, so we persist whether WE turned it off in
 * our data directory and restore on the next app start / lights-off, so a
 * crash cannot strand the user without the map.
 *
 * If the tool is not installed or not running, every call is a harmless
 * no-op that only logs.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');

const CTL = '/dev/shm/waze-on-cluster/ctl.sock';
const STATUS = '/run/waze-on-cluster/status.json';

class MapCtl {
    /** opts: { dataDir, log, ctlPath, statusPath, lingerMs } */
    constructor(opts) {
        const o = opts || {};
        this.dataDir = o.dataDir || null;
        this.log = o.log || console;
        this.markerFile = this.dataDir ? path.join(this.dataDir, 'map-paused.json') : null;
        this.ctlPath = o.ctlPath || CTL;
        this.statusPath = o.statusPath || STATUS;
        this.lingerMs = typeof o.lingerMs === 'number' ? o.lingerMs : 800;
        this.busy = false;
        this.queue = [];
    }

    /** Read the map tool's status file: { state, target, cluster, hud } or null. */
    status() {
        try {
            const raw = fs.readFileSync(this.statusPath, 'utf8');
            const j = JSON.parse(raw);
            return {
                state: String(j.state || ''),
                target: j.target === undefined ? null : String(j.target),
                cluster: j.cluster === 1 || j.cluster === '1',
                hud: j.hud === 1 || j.hud === '1'
            };
        } catch (e) {
            return null;
        }
    }

    /** Did WE pause the map (marker in the data dir)? */
    pausedByUs() {
        if (!this.markerFile) return false;
        try { return JSON.parse(fs.readFileSync(this.markerFile, 'utf8')).paused === true; } catch (e) { return false; }
    }

    _setPaused(v) {
        if (!this.markerFile) return;
        try {
            if (v) fs.writeFileSync(this.markerFile, JSON.stringify({ paused: true }));
            else { try { fs.unlinkSync(this.markerFile); } catch (e) { /* gone */ } }
        } catch (e) {
            this.log.warn('map marker: ' + (e && e.message));
        }
    }

    /**
     * Turn the cluster map off (if we manage to) and remember WE did it.
     * If the map is already off, this is a no-op and the marker is cleared.
     */
    off() {
        const st = this.status();
        if (st && !st.cluster) { this._setPaused(false); this._log('map already off on the cluster'); return; }
        this._send({ cmd: 'cluster', on: '0' }, () => {
            this._setPaused(true); // remember WE paused it, so lights-off/start-up can restore it
            this._log('map paused on the cluster');
        }, (why) => {
            this._log('map pause failed: ' + why);
        });
    }

    /**
     * Bring the map back if WE paused it. Sends the command once; safe to
     * call on every lights-off and on every app start.
     */
    on() {
        if (!this.pausedByUs()) return;
        this._setPaused(false); // optimistic; restored below on failure
        this._send({ cmd: 'cluster', on: '1' }, () => {
            this._log('map back on the cluster');
        }, (why) => {
            this._setPaused(true); // keep the marker so a later call retries
            this._log('map restore failed: ' + why);
        });
    }

    _log(msg) { try { this.log.info('[CristmasCluster] map: ' + msg); } catch (_) {} }

    _send(cmd, ok, fail) {
        // Serialize commands: the render control socket answers one at a time; a queue keeps
        // rapid on/off toggles from silently dropping the restore.
        this.queue.push({ cmd: cmd, ok: ok, fail: fail });
        this._pump();
    }

    _pump() {
        if (this.busy || !this.queue.length) return;
        const item = this.queue.shift();
        this.busy = true;
        const cmd = item.cmd, ok = item.ok, fail = item.fail;
        let done = false;
        const finish = (err) => {
            if (done) return;
            done = true;
            this.busy = false;
            try { sock.destroy(); } catch (e) { /* closed */ }
            if (err) { if (fail) fail(err); } else if (ok) ok();
            this._pump();
        };
        const sock = net.connect(this.ctlPath);
        const timer = setTimeout(() => finish('timeout'), 3000);
        sock.on('connect', () => {
            try { sock.write(JSON.stringify(cmd) + '\n'); } catch (e) { clearTimeout(timer); finish(String(e && e.message || e)); return; }
            // The tool answers with a status event; give it a moment then close.
            setTimeout(() => { clearTimeout(timer); finish(null); }, this.lingerMs);
        });
        sock.on('error', (e) => { clearTimeout(timer); finish(e && e.code ? e.code : String(e && e.message || e)); });
    }
}

module.exports = { MapCtl };

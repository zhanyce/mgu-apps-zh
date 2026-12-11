'use strict';
/**
 * share.js - the song's timed lyrics and where the song is, for Hazway Cluster (it shows the line being sung under the
 * title, its setting "Lyrics on the cluster"). Written to /tmp/hazway-music/now.json (memory, every few seconds) and to
 * this app's data folder (only when the song, the lyrics or the position's anchor changes: a seek, a pause), whichever
 * the cluster can read. The cluster works out the line itself from the anchor, so it is in time between writes.
 *
 *   { v: 1, title, artist, lines: [[t, text]], offset, pos, at, playing, written }
 */
const fs = require('fs');
const path = require('path');

const TMP_DIR = '/tmp/hazway-music';

class Share {
    constructor(dataDir, log) {
        this.files = [path.join(TMP_DIR, 'now.json'), path.join(dataDir || '.', 'hazway-music-now.json')];
        this.log = log; this.last = null; this.lastTmp = 0;
        try { fs.mkdirSync(TMP_DIR); fs.chmodSync(TMP_DIR, 0o777); } catch (e) { /* there, or not allowed */ }
    }
    /** np: app.current(); L: lyrics state; offset: the timing setting (s). */
    update(np, L, offset) {
        const now = Date.now();
        const timed = np && L && L.status === 'synced' && L.lines && L.lines.length;
        const rec = {
            v: 1, title: np ? np.title : '', artist: np ? np.artist : '',
            lines: timed ? L.lines.map((x) => [Math.round(x.t * 100) / 100, x.text]) : [],
            offset: Number(offset) || 0, pos: np ? np.position || 0 : 0, at: now, playing: !!(np && np.playing), written: now,
        };
        const p = this.last;
        const predicted = p ? p.pos + (p.playing ? (now - p.at) / 1000 : 0) : 0;
        const changed = !p || p.title !== rec.title || p.lines.length !== rec.lines.length || p.offset !== rec.offset
            || p.playing !== rec.playing || Math.abs(predicted - rec.pos) > 0.6;
        if (changed) { this.last = rec; this._write(1, rec); }
        if (changed || now - this.lastTmp > 3000) { this.lastTmp = now; this._write(0, Object.assign({}, this.last, { written: now })); }
    }
    _write(i, rec) {
        const f = this.files[i];
        try {
            fs.writeFileSync(f + '.tmp', JSON.stringify(rec));
            try { fs.chmodSync(f + '.tmp', 0o644); } catch (e) { /* fine */ }
            fs.renameSync(f + '.tmp', f);
        } catch (e) {
            if (!this.warned) { this.warned = {}; }
            if (!this.warned[i] && this.log) { this.warned[i] = true; this.log.info('share: ' + f + ': ' + e.message); }
        }
    }
}

module.exports = { Share };

'use strict';
/**
 * updater.js - (0.7.0, the user: "when it gets online, update in the background") newer camera packs from GitHub.
 *
 * A GitHub workflow (.github/workflows/blitzer-packs.yml) rebuilds the packs from OpenStreetMap every week and commits
 * them to data/blitzer/packs on main (0.7.1; not apps/blitzer/packs, where each commit would be a Store update). When the car is online the app fetches that index.json, then each pack whose
 * "built" date is newer than the one it has, and keeps them in its data folder (<dataDir>/packs). Nothing is replaced
 * until a pack is read and checked whole; a failed try (no network, a timeout, a bad file) changes nothing and is tried
 * again later.
 *
 *   const up = new Updater(ctx.dataDir, log);
 *   const store = up.store(pack.open(bundledDir));   // json(name): the newer of the bundled and the downloaded pack
 *   up.start(() => ...)                              // called after a pack came in (the app reloads its packs)
 *
 * A new app version from the Store brings its own packs; a downloaded one counts only while it is newer.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const urlLib = require('url');

// (0.7.1) outside the app's folder: a weekly pack commit there is not a new revision of the app in the Store
const BASE = 'https://raw.githubusercontent.com/vucko-adv/apps/main/data/blitzer/packs/';
const FIRST_MS = 60000;             // the first try, a minute after the start (the car's network comes up late)
const RETRY_MS = 15 * 60000;        // after a failed try (no network yet)
const CHECK_MS = 12 * 3600000;      // after a good one: the packs change once a week
const TIMEOUT_MS = 30000, MAX_BYTES = 4 * 1024 * 1024;
const MIN_KEEP = 0.5;               // a pack with fewer than half the cameras of the one it replaces is refused

function get(url) {
    return new Promise((resolve, reject) => {
        // the car's Node 8: https.get(options, cb), no (url, options, cb)
        const o = Object.assign(urlLib.parse(url), { headers: { 'User-Agent': 'blitzer-app', 'Cache-Control': 'no-cache' }, timeout: TIMEOUT_MS });
        const req = https.get(o, (res) => {
            if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
            const parts = []; let n = 0;
            res.on('data', (b) => { n += b.length; if (n > MAX_BYTES) { req.destroy(new Error('too big')); return; } parts.push(b); });
            res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
            res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('timed out')));
        req.on('error', reject);
    });
}

const isNum = (x) => typeof x === 'number' && isFinite(x);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** an index entry the app can use: { cc, name, built, cams, sections, box } */
function goodEntry(p) {
    return p && typeof p.cc === 'string' && /^[a-z]{2}$/.test(p.cc) && isDate(p.built) && isNum(p.cams) && isNum(p.sections)
        && Array.isArray(p.box) && p.box.length === 4 && p.box.every(isNum);
}

/** a pack the app can read: cameras [lat, lon, limit, dir, kind, axis], sections [lat1, lon1, lat2, lon2, limit] */
function goodPack(x, cc) {
    if (!x || x.cc !== cc || !isDate(x.built) || !Array.isArray(x.cams) || !Array.isArray(x.sections)) return false;
    if (!x.cams.every((c) => Array.isArray(c) && isNum(c[0]) && isNum(c[1]) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180)) return false;
    if (!x.sections.every((s) => Array.isArray(s) && s.length >= 4 && s.slice(0, 4).every(isNum))) return false;
    return x.roads === undefined || Array.isArray(x.roads);
}

class Updater {
    constructor(dataDir, log) {
        this.dir = dataDir ? path.join(dataDir, 'packs') : null;
        this.log = log;
        this.timer = null;
        this.busy = false;
        this.checked = null;        // ms of the last good check
        this.got = [];              // cc of the packs that came in since the start
    }

    _readLocal(name) {
        if (!this.dir) return null;
        try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')); } catch (e) { return null; }
    }

    _write(name, text) {
        if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir);     // Node 8: no recursive; dataDir is there
        const f = path.join(this.dir, name);
        fs.writeFileSync(f + '.tmp', text);
        fs.renameSync(f + '.tmp', f);
    }

    /** a pack store (kit/runtime/pack.js's json) over the bundled packs: per country, the newer of the two */
    store(bundled) {
        const self = this;
        let choice = {};            // cc -> 'dl' when the downloaded pack is used
        return {
            json(name) {
                if (name === 'index.json') {
                    const mine = bundled.json('index.json');
                    const base = Array.isArray(mine) ? mine : [];
                    const dl = self._readLocal('index.json');
                    const have = Array.isArray(dl) ? dl.filter(goodEntry) : [];
                    choice = {};
                    const out = base.map((p) => {
                        const d = have.find((x) => x.cc === p.cc);
                        if (d && d.built > p.built && fs.existsSync(path.join(self.dir, p.cc + '.json'))) { choice[p.cc] = 'dl'; return d; }
                        return p;
                    });
                    // a country the bundled packs do not have yet
                    have.forEach((d) => { if (!base.some((p) => p.cc === d.cc) && fs.existsSync(path.join(self.dir, d.cc + '.json'))) { choice[d.cc] = 'dl'; out.push(d); } });
                    return out;
                }
                const cc = name.replace(/\.json$/, '');
                if (choice[cc] === 'dl') {
                    const x = self._readLocal(name);
                    if (goodPack(x, cc)) return x;
                    if (self.log) self.log.warn('downloaded pack ' + name + ' unreadable, the bundled one is used');
                }
                return bundled.json(name);
            },
        };
    }

    /** current: the index the app uses now (the newer of bundled and downloaded, per country) */
    start(current, onNew) {
        if (!this.dir) { if (this.log) this.log.warn('pack updates: no data folder'); return; }
        this.current = current;
        this.onNew = onNew;
        this._next(FIRST_MS);
    }

    stop() { clearTimeout(this.timer); this.timer = null; }

    _next(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.check(), ms); }

    async check() {
        if (this.busy) return;
        this.busy = true;
        let ok = false, got = [];
        try {
            got = await this._check();
            ok = true;
        } catch (e) {
            if (this.log) this.log.info('pack updates: ' + e.message + ', again in ' + Math.round(RETRY_MS / 60000) + ' min');
        }
        this.busy = false;
        if (ok) this.checked = Date.now();
        this._next(ok ? CHECK_MS : RETRY_MS);
        if (got.length) {
            this.got = this.got.concat(got.filter((cc) => this.got.indexOf(cc) < 0));
            if (this.onNew) this.onNew(got);
        }
    }

    async _check() {
        const remote = JSON.parse(await get(BASE + 'index.json'));
        if (!Array.isArray(remote) || !remote.length || !remote.every(goodEntry)) throw new Error('index.json on GitHub is not usable');
        const cur = this.current() || [];
        const dl = this._readLocal('index.json');
        const kept = Array.isArray(dl) ? dl.filter(goodEntry) : [];
        const got = [];
        for (const r of remote) {
            const now = cur.find((p) => p.cc === r.cc);
            if (now && !(r.built > now.built)) continue;
            let x;
            try { x = JSON.parse(await get(BASE + r.cc + '.json')); } catch (e) { if (this.log) this.log.warn('pack ' + r.cc + ': ' + e.message); continue; }
            if (!goodPack(x, r.cc)) { if (this.log) this.log.warn('pack ' + r.cc + ' from GitHub refused: not a pack this version reads'); continue; }
            if (now && now.cams > 20 && x.cams.length < now.cams * MIN_KEEP) { if (this.log) this.log.warn('pack ' + r.cc + ' from GitHub refused: ' + x.cams.length + ' cameras, ' + now.cams + ' now'); continue; }
            this._write(r.cc + '.json', JSON.stringify(x));
            const e = Object.assign({}, r, { cams: x.cams.length, sections: x.sections.length, built: x.built });
            const i = kept.findIndex((p) => p.cc === r.cc);
            if (i >= 0) kept[i] = e; else kept.push(e);
            this._write('index.json', JSON.stringify(kept));
            got.push(r.cc);
            if (this.log) this.log.info('pack ' + r.cc + ' updated: ' + (now ? now.built + ' -> ' : '') + x.built + ', ' + x.cams.length + ' cameras');
        }
        if (!got.length && this.log) this.log.info('pack updates: all packs current');
        return got;
    }
}

module.exports = { Updater, goodPack, goodEntry, BASE };

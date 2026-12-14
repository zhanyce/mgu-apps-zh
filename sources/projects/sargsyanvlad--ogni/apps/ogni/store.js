'use strict';
/**
 * store.js - what Ogni keeps in the app's data folder, each file written whole (a temporary file renamed over it).
 *
 *   results.json   lamp id -> { r: 'seen' | 'none' | 'noise', at }      what the person saw at each lamp test
 *   units.json     { at, units: [{ addr, index, name, ... }], others }    the last scan
 *   prefs.json     the show picked, speed, length, brightness
 *   run.json       the marker of a run on the car (runner.js); gone once the run gave the lamps back
 *   welcome/       every welcome light read, one file each, never overwritten or deleted by the app
 */
const fs = require('fs');
const path = require('path');

class Store {
    constructor(dir, log) {
        this.dir = dir; this.log = log;
        try { fs.mkdirSync(dir); } catch (e) { /* there */ }
        try { fs.mkdirSync(path.join(dir, 'welcome')); } catch (e) { /* there */ }
        this.cache = {};
    }

    _file(name) { return path.join(this.dir, name); }

    load(name, fallback) {
        if (this.cache[name] !== undefined) return this.cache[name];
        let v = fallback;
        try { v = JSON.parse(fs.readFileSync(this._file(name), 'utf8')); } catch (e) { /* none yet, or unreadable: the fallback */ }
        this.cache[name] = v;
        return v;
    }

    save(name, v) {
        const f = this._file(name), tmp = f + '.tmp';
        this.cache[name] = v;
        try {
            fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
            fs.renameSync(tmp, f);
            return true;
        } catch (e) {
            this.log.warn('could not save ' + name + ': ' + (e && e.message || e));
            return false;
        }
    }

    remove(name) {
        delete this.cache[name];
        try { fs.unlinkSync(this._file(name)); } catch (e) { /* gone */ }
    }

    results() { return this.load('results.json', {}); }
    setResult(id, r) {
        const all = Object.assign({}, this.results());
        if (r) all[id] = { r: r, at: Date.now() }; else delete all[id];
        this.save('results.json', all);
        return all;
    }
    resultMap() {
        const all = this.results(), out = {};
        Object.keys(all).forEach((k) => { out[k] = all[k] && all[k].r; });
        return out;
    }

    units() { return this.load('units.json', null); }
    setUnits(u) { this.save('units.json', u); }

    prefs() { return Object.assign({ effect: 'police', speed: 'normal', seconds: 30, pwm: 60 }, this.load('prefs.json', {})); }
    setPrefs(p) { this.save('prefs.json', Object.assign(this.prefs(), p)); }

    /** marker() -> the run marker or null; marker(m) writes it; marker(null) removes it. */
    marker(m) {
        if (arguments.length === 0) {
            delete this.cache['run.json'];
            return Promise.resolve(this.load('run.json', null));
        }
        if (m === null) this.remove('run.json'); else this.save('run.json', m);
        return Promise.resolve();
    }

    /** Keeps a welcome light read as a new file; returns its name. */
    keepWelcome(side, rec) {
        const d = new Date(), p = (n) => (n < 10 ? '0' : '') + n;
        const stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
        let name = 'welcome-' + stamp + '-' + side + '.json', i = 1;
        while (fs.existsSync(path.join(this.dir, 'welcome', name))) name = 'welcome-' + stamp + '-' + side + '-' + (i++) + '.json';
        try {
            fs.writeFileSync(path.join(this.dir, 'welcome', name), JSON.stringify(rec, null, 1), { flag: 'wx' });
        } catch (e) {
            this.log.warn('could not keep the welcome light read: ' + (e && e.message || e));
            return null;
        }
        return name;
    }

    welcomeReads() {
        let names = [];
        try { names = fs.readdirSync(path.join(this.dir, 'welcome')).filter((n) => /\.json$/.test(n)).sort(); } catch (e) { names = []; }
        return names;
    }

    readWelcome(name) {
        try { return JSON.parse(fs.readFileSync(path.join(this.dir, 'welcome', path.basename(name)), 'utf8')); } catch (e) { return null; }
    }

    writeText(name, text) {
        try { fs.writeFileSync(this._file(path.basename(name)), text); return this._file(path.basename(name)); } catch (e) { return null; }
    }
}

module.exports = { Store };

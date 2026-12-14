'use strict';
/**
 * media_player.js - BMW's own MediaPlayer metadata, for the car's COVER_FILE.
 *
 * HmiMediaState gives the cluster the title, artist and progress, but not the artwork. BMW's MediaPlayer also
 * publishes currentItemMetadata, and for a phone source that list can carry COVER_FILE: the path of the JPEG/PNG
 * the head unit wrote for the phone's artwork. CarPlay writes a JPEG on its RAM disk; Android Auto writes a PNG
 * in the projected-mode cache. That file is the picture the phone really sent, so covers.js tries it first, before
 * Deezer, iTunes and MusicBrainz.
 *
 * The interface has one instance per source (CarPlayMedia, AndroidAutoProjected, Bluetooth, USB...), and none is named "1". Like the apps
 * that read it, this module takes its instance list and fields from the generated SOME/IP config and subscribes to
 * all of them. It only reads.
 *
 *   const mp = new MediaPlayer(ctx.signals, log, onChange); mp.start();
 *   mp.track() // { title, artist, album, cover, at, from } or null
 *   mp.stop()
 *
 * Plain Node 8 (the car's 8.16.2): no optional chaining, no ??.
 */
const IFACE = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const FIELDS = ['currentItemMetadata'];
const EXTRA_FIELDS = /(cover|artwork)/i;
const FALLBACK_INSTANCES = ['CarPlayMedia', 'AndroidAutoProjected', 'BluetoothMedia', 'USBMedia'];
const MAX_DEPTH = 5;

function shortName(iface) { return iface.split('.').pop(); }

/** The names in a generated interface config, as an array, an object's keys, or one string. */
function instancesOf(cfg) {
    const ins = cfg && cfg.instances;
    const declared = [];
    if (Array.isArray(ins)) ins.forEach((x) => declared.push(x && typeof x === 'object' ? x.name || x.instance || x.id : x));
    else if (ins && typeof ins === 'object') Object.keys(ins).forEach((k) => declared.push(k));
    else if (typeof ins === 'string' && ins !== '*') declared.push(ins);
    const out = [];
    (declared.length ? declared : FALLBACK_INSTANCES).forEach((x) => {
        if (x === undefined || x === null || x === '*') return;
        x = String(x);
        if (x && out.indexOf(x) < 0) out.push(x);
    });
    // the sources that can carry a phone's artwork first
    const rank = (x) => (/carplay|apple|iap|projected/i.test(x) ? 0 : /bluetooth|bt|a2dp/i.test(x) ? 1 : 2);
    out.sort((a, b) => rank(a) - rank(b));
    return out.length ? out : ['1'];
}

function fieldsOf(cfg) {
    const f = (cfg && (cfg.fields || cfg.attributes)) || {};
    const list = Array.isArray(f) ? f.map((x) => (x && x.name) || x) : Object.keys(f);
    return list.filter((x) => typeof x === 'string');
}

/**
 * BMW sends metadata as [{ key: 'TITLE', value: { stringValue } }] in some places and as a plain object in
 * others. Make both into { TITLE: 'x' }; typed wrappers ({ stringValue }) become the value itself.
 */
function normalize(v, depth) {
    depth = depth || 0;
    if (!v || typeof v !== 'object' || Buffer.isBuffer(v) || depth > MAX_DEPTH) return v;
    if (Array.isArray(v)) {
        const keyOf = (x) => x && typeof x === 'object' && (x.key || x.name || x.attribute || x.id || x.type);
        const valOf = (x) => x && (x.value !== undefined ? x.value : x.text !== undefined ? x.text : x.data !== undefined ? x.data : x.stringValue);
        if (v.length && v.every((x) => typeof keyOf(x) === 'string' && valOf(x) !== undefined)) {
            const o = {};
            v.forEach((x) => { const k = keyOf(x); if (o[k] === undefined) o[k] = normalize(valOf(x), depth + 1); });
            return o;
        }
        return v.map((x) => normalize(x, depth + 1));
    }
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => /value$/i.test(k))) {
        const k = keys.filter((x) => v[x] !== null && v[x] !== undefined && v[x] !== '')[0];
        if (k !== undefined && typeof v[k] !== 'object') return v[k];
    }
    const o = {};
    keys.forEach((k) => { o[k] = normalize(v[k], depth + 1); });
    return o;
}

function pick(o, re) {
    if (!o || typeof o !== 'object') return '';
    const k = Object.keys(o).filter((x) => re.test(x) && typeof o[x] === 'string')[0];
    return k ? o[k].trim() : '';
}

// CarPlay's JPEG RAM disk and Android Auto's projected-mode PNG cache; no other path is a car cover.
const CAR_COVER = /^\/(?:tmp\/mediaramdisk[^/]*|var\/cache\/projectedmodes)(?:\/[^/]+)*\.(?:jpe?g|png)$/i;

/** Whether a metadata path is a car cover file the app may read. */
function isCarCover(file) {
    const s = String(file === undefined || file === null ? '' : file);
    return CAR_COVER.test(s) && !/(^|\/)\.\.(\/|$)/.test(s);
}

/** The car's cover path in a metadata value, or ''. Only its own RAM disk or projected-mode cache is accepted. */
function coverPathOf(value) {
    const v = normalize(value);
    let found = '';
    const walk = (o, depth) => {
        if (found || !o || typeof o !== 'object' || Buffer.isBuffer(o) || depth > MAX_DEPTH + 1) return;
        Object.keys(o).forEach((k) => {
            const x = o[k];
            if (typeof x === 'string') {
                if (/(cover_?file|cover_?path|artwork_?file|artwork_?path)/i.test(k) && isCarCover(x)) found = x.trim();
            } else if (x && typeof x === 'object') walk(x, depth + 1);
        });
    };
    walk(v, 0);
    return found;
}

/** The album in a metadata value, when the source sends one. */
function albumOf(value) {
    const v = normalize(value);
    return pick(v, /^album$/i) || pick(v, /^album(name|title)$/i);
}

class MediaPlayer {
    constructor(signals, log, onChange) {
        this.signals = signals;
        this.log = log || { info: function () {}, warn: function () {} };
        this.onChange = onChange || function () {};
        this.store = new Map();          // "instance.field" -> { inst, field, value, at, text }
        this.subs = [];
        this.started = false;
    }

    start() {
        if (this.started || !this.signals || !this.signals.loadConfig) return;
        this.started = true;
        let cfg = null;
        try { cfg = this.signals.loadConfig(IFACE); } catch (e) {
            this.log.info('media player: no interface config (' + (e && e.message || e) + ')');
            return;
        }
        let fields = fieldsOf(cfg).filter((f) => FIELDS.indexOf(f) >= 0 || EXTRA_FIELDS.test(f));
        if (!fields.length) fields = FIELDS.slice();
        const insts = instancesOf(cfg);
        this.log.info('media player: ' + fields.length + ' field(s) on ' + insts.length + ' instance(s)');
        insts.forEach((inst) => {
            const handlers = {};
            fields.forEach((f) => { handlers[f] = (v) => this._put(inst, f, v); });
            Promise.resolve(this.signals.watch(IFACE, inst, handlers, this.log, { pollMs: 30000 }))
                .then((sub) => { this.subs.push(sub); })
                .catch((e) => this.log.info('media player: ' + inst + ': ' + (e && e.message || e)));
        });
    }

    stop() {
        this.started = false;
        const subs = this.subs || [];
        this.subs = [];
        subs.forEach((s) => { if (s && s.shutdown) { try { s.shutdown(); } catch (e) { /* gone */ } } });
    }

    /** The best current metadata: CarPlay first, then the newest source. */
    track() {
        const groups = new Map();
        this.store.forEach((e) => {
            const g = groups.get(e.inst) || { inst: e.inst };
            g.at = Math.max(g.at || 0, e.at);
            if (e.field === 'currentItemMetadata') g.meta = e.value;
            groups.set(e.inst, g);
        });
        let best = null;
        groups.forEach((g) => {
            const m = normalize(g.meta);
            const title = pick(m, /^title$/i);
            if (!title) return;
            const cover = coverPathOf(m);
            const row = {
                title: title, artist: pick(m, /^artist$/i), album: albumOf(m), cover: cover, at: g.at || 0,
                from: shortName(IFACE) + '/' + g.inst,
                score: (/carplay|projected/i.test(g.inst) ? 2 : 0) + (cover ? 1 : 0),
            };
            if (!best || row.score > best.score || (row.score === best.score && row.at > best.at)) best = row;
        });
        return best;
    }

    _put(inst, field, value) {
        let text;
        try { text = JSON.stringify(normalize(value)); } catch (e) { text = String(value); }
        const key = inst + '.' + field, old = this.store.get(key);
        if (old && old.text === text) return;
        this.store.set(key, { inst: inst, field: field, value: value, at: Date.now(), text: text });
        try { this.onChange(inst, field); } catch (e) { this.log.warn('media player onChange: ' + (e && e.message || e)); }
    }
}

module.exports = MediaPlayer;
module.exports.IFACE = IFACE;
module.exports.isCarCover = isCarCover;
module.exports.coverPathOf = coverPathOf;
module.exports.albumOf = albumOf;
module.exports.normalize = normalize;

'use strict';
/**
 * news.js - the Dusk Drive news card: technology, science and sport headlines from BBC RSS.
 *
 * The three public BBC feeds need no key and no account. They are fetched every 30 minutes, merged with the
 * items already on the car and cached in <data>/news.json (up to cacheMax items). The card changes once a
 * minute and wraps around the queue until a fresh answer arrives; each headline gets three lines. Only the feed URLs are requested; no car
 * or driver data is sent.
 *
 * Plain Node 8 (the car's 8.16.2): no optional chaining, no ??, no fetch.
 */
const fs = require('fs');
const path = require('path');
const Net = require('./net');

const USER_AGENT = 'ClusterThemes/0.67.0 (https://github.com/onurciner/roi-cluster)';
const FETCH_MS = 30 * 60 * 1000;
const ROTATE_MS = 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 12000;
const MAX_BODY = 1024 * 1024;
const CACHE_MAX = 600;
const TITLE_MAX = 50;                    // the card is 484 px wide; three lines at the paw_lyric_sm size
const DEFAULT_FEEDS = [
    { category: 'TECHNOLOGY', source: 'BBC NEWS', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
    { category: 'SCIENCE', source: 'BBC NEWS', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml' },
    { category: 'SPORT', source: 'BBC SPORT', url: 'https://feeds.bbci.co.uk/sport/rss.xml' },
];

const isNum = (v) => typeof v === 'number' && isFinite(v);

function decodeEntities(s) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return String(s === undefined || s === null ? '' : s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
        if (code.charAt(0) === '#') {
            const n = code.charAt(1).toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            if (isNum(n) && n > 0 && n <= 0x10ffff) {
                try { return String.fromCodePoint(n); } catch (e) { return m; }
            }
            return m;
        }
        const v = named[code.toLowerCase()];
        return v === undefined ? m : v;
    });
}

/** RSS/Atom text: CDATA, tags and entities removed, one line. */
function xmlText(v) {
    let s = String(v === undefined || v === null ? '' : v);
    s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
    s = s.replace(/<[^>]*>/g, ' ');
    s = decodeEntities(s);
    s = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');
    return s.replace(/\s+/g, ' ').trim();
}

/** A stable key for merging the same headline from two fetches. */
function keyOf(title) {
    return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Up to `lines` card lines, cut at word boundaries; the last one ends in ... when the title is longer. */
function splitTitle(title, max, lines) {
    const t = String(title || '').replace(/\s+/g, ' ').trim();
    const n = Math.max(1, lines || 3);
    if (!t) return new Array(n).fill('');
    const out = [];
    let rest = t;
    for (let i = 0; i < n; i++) {
        if (!rest) { out.push(''); continue; }
        if (i === n - 1) {
            if (rest.length <= max) { out.push(rest); continue; }
            let cut = rest.lastIndexOf(' ', max);
            if (cut < Math.floor(max * 0.55)) cut = max;
            out.push(rest.slice(0, cut).replace(/[\s,;:.!?-]+$/, '') + '...');
            continue;
        }
        if (rest.length <= max) { out.push(rest); rest = ''; continue; }
        let cut = rest.lastIndexOf(' ', max);
        if (cut < Math.floor(max * 0.55)) cut = max;
        out.push(rest.slice(0, cut).replace(/[\s,;:.!?-]+$/, ''));
        rest = rest.slice(cut).replace(/^[\s,;:.!?-]+/, '');
    }
    return out;
}

function parseRss(xml, feed) {
    const out = [];
    const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = re.exec(String(xml || '')))) {
        const block = m[1];
        const title = xmlText((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block) || [])[1]);
        if (!title) continue;
        let link = xmlText((/<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block) || [])[1]);
        if (!link) {
            const href = /<link\b[^>]*href="([^"]+)"/i.exec(block);
            link = href ? decodeEntities(href[1]) : '';
        }
        if (!link) link = xmlText((/<guid\b[^>]*>([\s\S]*?)<\/guid>/i.exec(block) || [])[1]);
        const pub = Date.parse(xmlText((/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block) || [])[1])) || 0;
        out.push({
            title: title.slice(0, 300),
            link: link.slice(0, 500),
            category: String(feed.category || 'NEWS').toUpperCase(),
            source: String(feed.source || 'BBC NEWS').toUpperCase(),
            published: pub,
        });
    }
    return out;
}

class News {
    /**
     * opts: { dataDir, feeds, everyMs, rotateMs, cacheMax }; onChange(): the card's texts changed.
     */
    constructor(opts, log, onChange) {
        opts = opts || {};
        this.net = new Net(opts.dataDir, log);
        this.log = log || { info: function () {}, warn: function () {} };
        this.onChange = onChange || function () {};
        this.cachePath = opts.dataDir ? path.join(opts.dataDir, 'news.json') : null;
        if (Array.isArray(opts.feeds)) this.feedSets = { en: opts.feeds, tr: [] };
        else if (opts.feeds && typeof opts.feeds === 'object') this.feedSets = opts.feeds;
        else this.feedSets = { en: DEFAULT_FEEDS, tr: [] };
        this.language = opts.language === 'tr' ? 'tr' : 'en';
        this.feeds = this.feedSets[this.language] || [];
        this.everyMs = isNum(opts.everyMs) && opts.everyMs >= 60000 ? opts.everyMs : FETCH_MS;
        this.rotateMs = isNum(opts.rotateMs) && opts.rotateMs >= 1000 ? opts.rotateMs : ROTATE_MS;
        this.cacheMax = isNum(opts.cacheMax) && opts.cacheMax >= 1 ? Math.min(5000, Math.floor(opts.cacheMax)) : CACHE_MAX;
        this.items = [];
        this.queue = [];
        this.index = 0;
        this.fetchedAt = 0;
        this.fetchedAtByLang = { en: 0, tr: 0 };
        this.fetchGen = 0;
        this.started = false;
        this.wanted = false;
        this.timersOn = false;
        this.fetching = false;
        this.fetchTimer = null;
        this.rotateTimer = null;
        this.reqs = [];
        this.warned = '';
        this._load();
    }

    /** Switch the card between the English and Turkish feed sets. */
    setLanguage(lang) {
        lang = lang === 'tr' ? 'tr' : 'en';
        if (lang === this.language) return;
        this.language = lang;
        this.feeds = this.feedSets[lang] || [];
        this.fetchedAt = this.fetchedAtByLang[lang] || 0;
        this.index = 0;
        this._buildQueue();
        this._publish();
        if (this.fetching) {
            this.fetchGen++;
            this.reqs.forEach((r) => { try { r.abort(); } catch (e) { /* gone */ } });
            this.reqs = [];
            this.fetching = false;
        }
        if (this.timersOn) {
            const age = Date.now() - this.fetchedAt;
            this._scheduleFetch(this.queue.length ? Math.max(0, this.everyMs - age) : 0);
        }
    }

    start() {
        this.started = true;
        if (this.wanted) this._begin();
    }

    stop() {
        this.started = false;
        this._stop();
    }

    /** Start or stop the timers with the shown layout and the "news" setting. */
    want(on) {
        on = on === true;
        if (on === this.wanted) return;
        this.wanted = on;
        if (on) this._begin(); else this._stop();
    }

    /** The headline, category and source the card shows now. */
    display() {
        if (!this.queue.length) {
            const tr = this.language === 'tr';
            return {
                title: '',
                category: tr ? 'HABER' : 'NEWS',
                source: this.fetching ? 'ONLINE' : (tr ? 'CEVRIMDISI' : 'OFFLINE'),
                headline: this.fetching ? (tr ? 'HABERLER ALINIYOR...' : 'FETCHING NEWS...') : (tr ? 'HABER BULUNAMADI' : 'NEWS UNAVAILABLE'),
                headline2: '',
                headline3: '',
                index: 0,
                count: 0,
            };
        }
        const item = this.queue[this.index % this.queue.length];
        const lines = splitTitle(item.title, TITLE_MAX, 3);
        return {
            title: item.title,
            category: item.category,
            source: item.source,
            headline: lines[0],
            headline2: lines[1],
            headline3: lines[2],
            index: (this.index % this.queue.length) + 1,
            count: this.queue.length,
        };
    }

    /** How many items are cached (the page can show this later). */
    cacheStats() {
        let bytes = 0;
        try { bytes = this.cachePath ? fs.statSync(this.cachePath).size : 0; } catch (e) { /* none */ }
        return { items: this.items.length, bytes: bytes };
    }

    _begin() {
        if (!this.started || !this.wanted || this.timersOn) return;
        this.timersOn = true;
        this._publish();
        const age = Date.now() - this.fetchedAt;
        const wait = this.queue.length ? Math.max(0, this.everyMs - age) : 0;
        this._scheduleFetch(wait);
        this.rotateTimer = setInterval(() => this._rotate(), this.rotateMs);
        if (this.rotateTimer.unref) this.rotateTimer.unref();
    }

    _stop() {
        this.timersOn = false;
        if (this.fetchTimer) { clearTimeout(this.fetchTimer); this.fetchTimer = null; }
        if (this.rotateTimer) { clearInterval(this.rotateTimer); this.rotateTimer = null; }
        this.reqs.forEach((r) => { try { r.abort(); } catch (e) { /* gone */ } });
        this.reqs = [];
        this.fetching = false;
        this.fetchGen++;
    }

    _scheduleFetch(ms) {
        if (!this.started || !this.wanted) return;
        if (this.fetchTimer) clearTimeout(this.fetchTimer);
        this.fetchTimer = setTimeout(() => { this.fetchTimer = null; this._fetch(); }, Math.max(0, ms));
        if (this.fetchTimer.unref) this.fetchTimer.unref();
    }

    _rotate() {
        if (!this.started || !this.wanted || !this.queue.length) return;
        this.index = (this.index + 1) % this.queue.length;
        this._publish();
    }

    _fetch() {
        if (!this.started || !this.wanted || this.fetching) return;
        this.fetching = true;
        const gen = ++this.fetchGen;
        const lang = this.language;
        const feeds = (this.feedSets[lang] || []).slice();
        const results = [];
        let left = feeds.length;
        if (!left) {
            this._done(results, gen, lang);
            return;
        }
        feeds.forEach((feed) => {
            this._fetchFeed(feed, lang, (err, items) => {
                if (gen !== this.fetchGen) return;
                if (!err && items && items.length) results.push(items);
                left--;
                if (left === 0) this._done(results, gen, lang);
            });
        });
    }

    _fetchFeed(feed, lang, cb) {
        const url = feed && feed.url;
        if (!url) return cb(new Error('no feed URL'));
        let req = null;
        req = this.net.get(url, {
            headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/rss+xml, application/xml, text/xml' },
            limit: MAX_BODY, timeout: TIMEOUT_MS,
        }, (err, res) => {
            this.reqs = this.reqs.filter((r) => r !== req);
            if (!this.started || !this.wanted) return;
            if (err) return cb(err);
            if (res.status !== 200) return cb(new Error('HTTP ' + res.status));
            let items;
            try { items = parseRss(res.body.toString('utf8'), feed); } catch (e) { return cb(e); }
            items.forEach((it) => { it.lang = lang; });
            cb(null, items);
        });
        if (req) this.reqs.push(req);
    }

    _done(results, gen, lang) {
        if (gen !== this.fetchGen || !this.started || !this.wanted) {
            if (gen === this.fetchGen) this.fetching = false;
            return;
        }
        this.fetching = false;
        if (!results.length) {
            this._warn('news: no feed answered');
            this._publish();
            this._scheduleFetch(Math.min(this.everyMs, RETRY_MS));
            return;
        }
        const incoming = [];
        results.forEach((list) => list.forEach((item) => incoming.push(item)));
        const seen = {};
        const all = [];
        this.items.concat(incoming).forEach((item) => {
            if (!item || !item.title) return;
            const k = (item.lang || 'en') + '|' + keyOf(item.title);
            if (!k || seen[k]) return;
            seen[k] = 1;
            all.push(item);
        });
        all.sort((a, b) => (b.published || 0) - (a.published || 0));
        this.items = all.slice(0, this.cacheMax);
        this.fetchedAtByLang[lang] = Date.now();
        if (lang === this.language) {
            this.fetchedAt = this.fetchedAtByLang[lang];
            this.index = 0;
            this._buildQueue();
        }
        this._save();
        this.warned = '';
        this.log.info('news: ' + this.items.length + ' items from ' + results.length + ' feed' + (results.length === 1 ? '' : 's'));
        this._publish();
        this._scheduleFetch(this.everyMs);
    }

    _buildQueue() {
        const items = this.items.filter((it) => (it.lang || 'en') === this.language);
        const cats = [];
        this.feeds.forEach((f) => {
            const c = String(f.category || 'NEWS').toUpperCase();
            if (cats.indexOf(c) < 0) cats.push(c);
        });
        items.forEach((it) => {
            const c = String(it.category || 'NEWS').toUpperCase();
            if (cats.indexOf(c) < 0) cats.push(c);
        });
        const groups = {};
        cats.forEach((c) => { groups[c] = []; });
        items.forEach((it) => {
            const c = String(it.category || 'NEWS').toUpperCase();
            if (!groups[c]) groups[c] = [];
            groups[c].push(it);
        });
        const out = [];
        let any = true;
        while (any) {
            any = false;
            cats.forEach((c) => {
                const g = groups[c];
                if (g && g.length) { out.push(g.shift()); any = true; }
            });
        }
        this.queue = out;
        if (this.index >= this.queue.length) this.index = 0;
    }

    _publish() {
        try { this.onChange(); } catch (e) { /* the HUD was stopped */ }
    }

    _warn(s) {
        if (s === this.warned) return;
        this.warned = s;
        this.log.warn(s);
    }

    _load() {
        if (!this.cachePath) return;
        let c = null;
        try { c = JSON.parse(fs.readFileSync(this.cachePath, 'utf8')); } catch (e) { return; }
        if (!c || typeof c !== 'object' || !Array.isArray(c.items)) return;
        const items = [];
        c.items.forEach((it) => {
            if (!it || typeof it.title !== 'string' || !it.title.trim()) return;
            items.push({
                title: it.title.trim().slice(0, 300),
                link: typeof it.link === 'string' ? it.link.slice(0, 500) : '',
                category: String(it.category || 'NEWS').toUpperCase(),
                source: String(it.source || 'BBC NEWS').toUpperCase(),
                published: isNum(it.published) ? it.published : 0,
                lang: it.lang === 'tr' ? 'tr' : 'en',
            });
        });
        items.sort((a, b) => (b.published || 0) - (a.published || 0));
        this.items = items.slice(0, this.cacheMax);
        if (isNum(c.fetchedAt)) this.fetchedAtByLang.en = c.fetchedAt;
        else if (c.fetchedAt && typeof c.fetchedAt === 'object') {
            this.fetchedAtByLang.en = isNum(c.fetchedAt.en) ? c.fetchedAt.en : 0;
            this.fetchedAtByLang.tr = isNum(c.fetchedAt.tr) ? c.fetchedAt.tr : 0;
        }
        this.fetchedAt = this.fetchedAtByLang[this.language] || 0;
        this._buildQueue();
    }

    _save() {
        if (!this.cachePath) return;
        try {
            fs.writeFileSync(this.cachePath, JSON.stringify({ v: 2, fetchedAt: this.fetchedAtByLang, items: this.items }));
        } catch (e) { /* read-only data folder */ }
    }
}

module.exports = News;
module.exports.parseRss = parseRss;
module.exports.splitTitle = splitTitle;

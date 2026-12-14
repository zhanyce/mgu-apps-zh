'use strict';
/**
 * remote.js - the phone remote: a small web server in the app, reached from a phone on the car's Wi-Fi hotspot
 * through the QR code on the BMW screen.
 *
 *   const r = new Remote({ log, api, port });   await r.start();   r.url() -> 'http://172.16.222.97:18930/?t=...'
 *   api: { state() -> object, act(name, body) -> Promise<{ ok, error }>, exportText(side) -> string | null }
 *
 * The head unit's firewall drops inbound connections on the car's Wi-Fi. The Store tool ogni-net (native/ogni-net)
 * opens this one port there while the app answers its health probe (GET /.ogni-health from the head unit itself), and
 * closes it when the app does not. r.helper -> { ready, error, version, packets } as ogni-net reports it (packets: what
 * its firewall rule has let in). A tool the Store installs starts only at the next start of the head unit.
 *
 * The phone must be on the car's Wi-Fi (wlan_bridge: the network wireless CarPlay and Android Auto join, or the car's
 * hotspot). A phone whose own hotspot gives the car internet (mgu-uplink) is the car's router on another interface,
 * where mgu-uplink lets nothing in but the Store's own page: r.status() says so when the uplink's lease shows it.
 * r.status() -> everything the Phone page shows: { url, listening, error, helper, wifi, uplink, phones, seen }.
 *
 * Every request but the probe needs the token from the QR code (new at every start of the app), and comes from a
 * private address. Every action goes through the same checks as the BMW screen (main.js): the phone is a second
 * set of buttons, nothing more.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const page = require('./page');

const PORT = 18930;
const HELPER_PORT = 18931;
const BODY_MAX = 4096;
const PER_MIN = 300, BAD_PER_MIN = 10;
const FALLBACK_ADDRESS = '172.16.222.97';
const WIFI = 'wlan_bridge';
const UPLINK_LEASE = '/run/mgu-uplink/lease.json';

function privateAddress(a) {
    const v4 = String(a || '').replace(/^::ffff:/, '');
    if (v4 === '::1' || /^127\./.test(v4)) return true;
    if (/^10\./.test(v4) || /^192\.168\./.test(v4) || /^169\.254\./.test(v4)) return true;
    const m = /^172\.(\d+)\./.exec(v4);
    return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31;
}
const loopback = (a) => { const v4 = String(a || '').replace(/^::ffff:/, ''); return v4 === '::1' || /^127\./.test(v4); };

const v4 = (list) => (list || []).filter((x) => x && (x.family === 'IPv4' || x.family === 4) && !x.internal).map((x) => x.address);
function interfaces() { try { return os.networkInterfaces(); } catch (e) { return {}; } }

/** The car's Wi-Fi address (wlan_bridge's IPv4), or null while it has none (car Wi-Fi off, no CarPlay / hotspot). */
function wifiAddress(ifaces) { return v4((ifaces || interfaces())[WIFI])[0] || null; }

/** The head unit's address on the hotspot: wlan_bridge, else a 172.16.222.x, else the known default. */
function hotspotAddress(ifaces) {
    const all = ifaces || interfaces();
    const bridge = v4(all[WIFI]);
    if (bridge.length) return bridge[0];
    let any = null;
    Object.keys(all).forEach((k) => v4(all[k]).forEach((a) => { if (!any && /^172\.16\.222\./.test(a)) any = a; }));
    return any || FALLBACK_ADDRESS;
}

class Remote {
    constructor(o) {
        this.log = o.log; this.api = o.api;
        this.port = o.port || PORT; this.helperPort = o.helperPort || HELPER_PORT;
        this.now = o.now || Date.now;
        this.token = crypto.randomBytes(8).toString('hex');      // 16 hex digits: a short address to type, a small QR code
        this.server = null; this.listening = false; this.error = null;
        this.helper = { ready: false, running: null, error: 'not asked yet', version: null, packets: null };
        this.hits = new Map();          // ip -> { minute, n, bad }
        this.clients = new Map();       // ip -> last seen
        this.seen = { n: 0, at: 0, last: null };    // every request from off the head unit, and how the last one went
        this.leaseFile = o.leaseFile || UPLINK_LEASE;
        this.ifaces = o.ifaces || null;             // tests: a fixed os.networkInterfaces()
        this._helperTimer = null;
    }

    url() { return 'http://' + hotspotAddress(this.ifaces || undefined) + ':' + this.port + '/?t=' + this.token; }

    /** The car is online through mgu-uplink on another interface (a phone's hotspot, USB tethering): { iface, router }. */
    uplink() {
        try {
            const l = JSON.parse(fs.readFileSync(this.leaseFile, 'utf8'));
            return l && l.interface && l.interface !== WIFI ? { iface: String(l.interface), router: l.router ? String(l.router) : null } : null;
        } catch (e) { return null; }
    }

    /** What the Phone page shows: each link of the chain from the phone to the app. */
    status() {
        return { url: this.url(), listening: this.listening, error: this.error, helper: this.helper,
            wifi: wifiAddress(this.ifaces || undefined), uplink: this.uplink(), phones: this.phones(), seen: this.seen };
    }
    phones() { const now = this.now(); let n = 0; this.clients.forEach((t) => { if (now - t < 5000) n++; }); return n; }

    start() {
        return new Promise((resolve) => {
            this.server = http.createServer((req, res) => this._handle(req, res));
            this.server.on('error', (e) => { this.error = String(e && e.message || e); this.listening = false; this.log.warn('remote: ' + this.error); resolve(false); });
            this.server.listen(this.port, '0.0.0.0', () => { this.listening = true; this.error = null; this.log.info('remote: listening on ' + this.port); resolve(true); });
            this._helperTimer = setInterval(() => this._askHelper(), 3000);
            this._askHelper();
        });
    }

    stop() {
        clearInterval(this._helperTimer);
        if (this.server) try { this.server.close(); } catch (e) { /* closed */ }
        this.listening = false;
    }

    _askHelper() {
        const req = http.get({ host: '127.0.0.1', port: this.helperPort, path: '/status', timeout: 1500 }, (res) => {
            let body = '';
            res.on('data', (c) => { if (body.length < 2048) body += c; });
            res.on('end', () => {
                try {
                    const s = JSON.parse(body);
                    this.helper = { ready: !!s.ready, running: true, error: s.error || null, version: s.version || '0.1.0',
                        packets: typeof s.packets === 'number' ? s.packets : null };
                } catch (e) { this.helper = { ready: false, running: true, error: 'bad answer', version: null, packets: null }; }
            });
        });
        req.on('timeout', () => req.abort());
        req.on('error', () => {
            this.helper = { ready: false, running: false, version: null, packets: null,
                error: 'ogni-net not running: restart the head unit once after installing (Store: Restart head unit)' };
        });
    }

    _tokenOk(t) {
        const a = Buffer.from(String(t || '')), b = Buffer.from(this.token);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    _limit(ip, bad) {
        const minute = Math.floor(this.now() / 60000);
        let h = this.hits.get(ip);
        if (!h || h.minute !== minute) { h = { minute: minute, n: 0, bad: 0 }; this.hits.set(ip, h); }
        h.n++;
        if (bad) h.bad++;
        if (this.hits.size > 64) this.hits.forEach((v, k) => { if (v.minute !== minute) this.hits.delete(k); });
        return h.n > PER_MIN || h.bad > BAD_PER_MIN;
    }

    _send(res, code, type, body, extra) {
        const h = Object.assign({
            'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
            'X-Frame-Options': 'DENY',
        }, extra || {});
        res.writeHead(code, h);
        res.end(body);
    }
    _json(res, code, obj) { this._send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj)); }

    _handle(req, res) {
        const ip = req.socket && req.socket.remoteAddress;
        let u;
        try { u = new (require('url').URL)(req.url, 'http://x'); } catch (e) { this._send(res, 400, 'text/plain', 'bad request'); return; }
        if (u.pathname === '/.ogni-health') {
            if (!loopback(ip)) { this._send(res, 404, 'text/plain', 'not found'); return; }
            this._send(res, 200, 'text/plain', 'ok', { 'X-Ogni': '1' });
            return;
        }
        const note = (last) => { if (!loopback(ip)) { this.seen.n++; this.seen.at = this.now(); this.seen.last = last; } };
        if (!privateAddress(ip)) { note('refused: not a private address'); this._send(res, 403, 'text/plain', 'forbidden'); req.destroy(); return; }
        const t = u.searchParams.get('t') || req.headers['x-ogni-token'];
        const good = this._tokenOk(t);
        if (this._limit(ip, !good)) { note('refused: too many requests'); this._send(res, 429, 'text/plain', 'too many requests'); return; }
        if (!good) { note('refused: an old link (scan the code again)'); this._send(res, 403, 'text/plain', 'Scan the QR code on the BMW screen again: the link changes at every start of Ogni.'); return; }
        note('answered');
        this.clients.set(ip, this.now());
        if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
            this._send(res, 200, 'text/html; charset=utf-8', page.html(), {
                'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'",
            });
            return;
        }
        if (req.method === 'GET' && u.pathname === '/api/state') { this._json(res, 200, this.api.state()); return; }
        if (req.method === 'GET' && u.pathname === '/api/export') {
            const text = this.api.exportText(u.searchParams.get('side') === 'R' ? 'R' : 'L');
            if (!text) { this._send(res, 404, 'text/plain; charset=utf-8', 'Read the welcome light first (Welcome page).'); return; }
            this._send(res, 200, 'text/plain; charset=utf-8', text, { 'Content-Disposition': 'attachment; filename="ogni-welcome-' + (u.searchParams.get('side') === 'R' ? 'right' : 'left') + '.txt"' });
            return;
        }
        const m = /^\/api\/([a-z]+)$/.exec(u.pathname);
        if (req.method === 'POST' && m) {
            let body = '', over = false;
            req.on('data', (c) => { body += c; if (body.length > BODY_MAX) { over = true; req.destroy(); } });
            req.on('end', () => {
                if (over) return;
                let parsed = {};
                try { parsed = body ? JSON.parse(body) : {}; } catch (e) { this._json(res, 400, { ok: false, error: 'bad JSON' }); return; }
                Promise.resolve().then(() => this.api.act(m[1], parsed || {})).then((r) => this._json(res, 200, r || { ok: true }),
                    (e) => this._json(res, 200, { ok: false, error: String(e && e.message || e) }));
            });
            return;
        }
        this._send(res, 404, 'text/plain', 'not found');
    }
}

module.exports = { Remote, PORT, HELPER_PORT, hotspotAddress, wifiAddress, privateAddress };

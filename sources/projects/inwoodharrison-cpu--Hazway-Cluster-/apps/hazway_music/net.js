'use strict';
/**
 * net.js - HTTPS GET of JSON through the MGU Store's internet uplink (mgu-uplink), plain Node 8.
 *
 * The uplink routes only allowed apps (package.json "mguInternet": true, app.json "internet") to the internet, and
 * the head unit's own resolver can't reach it: names are looked up through the lease's DNS servers, which the uplink
 * writes to <app data>/uplink.json (and /run/mgu-uplink/lease.json) while it is online. No lease: offline.
 */
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const https = require('https');
const http = require('http');
const { URL } = require('url');

function readLease(dataDir) {
    const files = [path.join(dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json'];
    for (let i = 0; i < files.length; i++) {
        try {
            const l = JSON.parse(fs.readFileSync(files[i], 'utf8'));
            if (l && (l.ip || l.interface)) return l;
        } catch (e) { /* not there */ }
    }
    return null;
}

/**
 * Connections are kept open between requests (a phone hotspot's round trips are slow, and a new HTTPS connection
 * costs three or four of them), and names are remembered for 5 minutes.
 */
const AGENTS = { https: new https.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 4 }), http: new http.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 4 }) };
const DNS_TTL_MS = 5 * 60 * 1000;
let resolverFor = { key: null, lookup: null };

/** A lookup for http(s).request that asks the lease's DNS servers (IPv4), with a small cache. null: use the system's. */
function lookupFor(lease) {
    const servers = lease && Array.isArray(lease.dns) ? lease.dns.filter((s) => typeof s === 'string' && s) : [];
    if (!servers.length) return null;
    const key = servers.join(',');
    if (resolverFor.key === key) return resolverFor.lookup;
    const r = new dns.Resolver();
    try { r.setServers(servers); } catch (e) { return null; }
    const cache = {};
    const lookup = function (host, opts, cb) {
        if (typeof opts === 'function') { cb = opts; opts = {}; }
        if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return opts && opts.all ? cb(null, [{ address: host, family: 4 }]) : cb(null, host, 4);
        const done = (a) => (opts && opts.all ? cb(null, a.map((x) => ({ address: x, family: 4 }))) : cb(null, a[0], 4));
        const hit = cache[host];
        if (hit && Date.now() - hit.at < DNS_TTL_MS) return done(hit.a);
        r.resolve4(host, (e, a) => {
            if (e || !a || !a.length) return cb(e || new Error('name not resolved: ' + host));
            cache[host] = { a, at: Date.now() };
            done(a);
        });
    };
    resolverFor = { key, lookup };
    // a new lease (another network): connections made over the old one are dropped
    Object.keys(AGENTS).forEach((k) => { try { AGENTS[k].destroy(); } catch (e) { /* none */ } });
    AGENTS.https = new https.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 4 });
    AGENTS.http = new http.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 4 });
    return lookup;
}

function once(url, o, secure) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const lib = secure ? https : http;
        const headers = Object.assign({}, o.headers || {});
        let body = o.body;
        if (body !== undefined && body !== null && typeof body !== 'string' && !Buffer.isBuffer(body)) {
            body = JSON.stringify(body);
            headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        }
        if (body !== undefined && body !== null) headers['Content-Length'] = Buffer.byteLength(body);
        else if (o.method && o.method !== 'GET') headers['Content-Length'] = 0;
        const opt = { hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: o.method || 'GET', headers };
        if (o.lookup) opt.lookup = o.lookup;
        opt.agent = secure ? AGENTS.https : AGENTS.http;
        if (secure) opt.servername = u.hostname;
        const max = o.maxBytes || 2 * 1024 * 1024;
        const req = lib.request(opt, (res) => {
            const chunks = [];
            let size = 0;
            res.on('data', (c) => { size += c.length; if (size > max) { req.abort(); reject(new Error('reply too large')); } else chunks.push(c); });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
            res.on('error', reject);
        });
        req.setTimeout(o.timeoutMs || 12000, () => { req.abort(); reject(new Error('timed out')); });
        req.on('error', reject);
        if (body !== undefined && body !== null) req.write(body);
        req.end();
    });
}

/**
 * One request through the uplink: { status, headers, buf, json, retryAfter }.
 * o: { method, headers, body (string, Buffer or an object sent as JSON), dataDir, userAgent, timeoutMs, maxBytes,
 *      httpFallback (GET only: a refused certificate tries plain HTTP once) }.
 * Rejects with err.offline = true while the uplink has no lease.
 */
async function request(url, o) {
    o = o || {};
    const lease = readLease(o.dataDir);
    if (!lease && !o.anyNetwork) { const e = new Error('no internet (the MGU Store uplink is not online)'); e.offline = true; throw e; }
    const opts = {
        method: o.method || 'GET', body: o.body, maxBytes: o.maxBytes, timeoutMs: o.timeoutMs, lookup: lookupFor(lease),
        headers: Object.assign({ 'User-Agent': o.userAgent || 'mgu-app' }, o.headers || {}),
    };
    let r;
    try {
        r = await once(url, opts, true);
    } catch (e) {
        const tls = /certificate|cert_|self.signed|unable to (get|verify)|CERT_/i.test(String(e && (e.code || e.message)));
        if (!tls || !o.httpFallback || opts.method !== 'GET') throw e;
        r = await once(url.replace(/^https:/, 'http:'), opts, false);
        if (r.status >= 300 && r.status < 400) throw new Error('HTTPS certificate refused and HTTP redirects: ' + (e.code || e.message));
    }
    let json = null;
    const type = String(r.headers['content-type'] || '');
    if (!/^image\//.test(type) && r.buf.length && r.buf.length < 2 * 1024 * 1024) { try { json = JSON.parse(r.buf.toString('utf8')); } catch (e) { /* not JSON */ } }
    return { status: r.status, headers: r.headers, buf: r.buf, json, retryAfter: Number(r.headers['retry-after']) || 0 };
}

/** GET url, JSON back (the lyrics lookups). */
function getJson(url, o) {
    return request(url, Object.assign({ httpFallback: true }, o || {}, { headers: Object.assign({ Accept: 'application/json' }, (o && o.headers) || {}) }));
}

module.exports = { request, getJson, readLease, lookupFor };

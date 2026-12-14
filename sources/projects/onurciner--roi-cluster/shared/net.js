'use strict';
/**
 * net.js - HTTPS for the car, through the Store's mgu-uplink when it has a lease.
 *
 * The head unit's own resolver does not reach the internet. mgu-uplink gives an app whose package.json says
 * "mguInternet": true a route out and writes its lease (DNS servers, optional CA) under the app's data folder
 * or /run/mgu-uplink/lease.json. This client uses that lease's DNS and CA; on a PC or the bench (no lease) it
 * falls back to the system resolver, so the same code works in both places.
 *
 * Redirects, a body-size limit and a timeout are handled here. Node 8: no optional chaining, no ??, no fetch.
 */
const https = require('https');
const url = require('url');
const uplink = require('./uplink');

const TIMEOUT_MS = 12000;
const MAX_BODY = 2 * 1024 * 1024;

class Net {
    constructor(dataDir, log) {
        this.dataDir = dataDir;
        this.log = log || { warn: function () {} };
        this.lookupFor = uplink.resolver();
        this.agent = new https.Agent({ keepAlive: true, keepAliveMsecs: 15000, maxSockets: 4, maxFreeSockets: 4 });
    }

    /** Whether the Store has given this app a route out (false on the bench / a PC). */
    online() { return !!uplink.lease(this.dataDir); }

    /**
     * GET url; cb(err, { status, headers, body: Buffer }). opts: { headers, limit, timeout, method, body }.
     * Returns the request object (for abort()), when there is one.
     */
    get(u, opts, cb) {
        return this.request(u, Object.assign({ method: 'GET' }, opts || {}), cb);
    }

    request(u, opts, cb) {
        opts = opts || {};
        const limit = opts.limit || MAX_BODY, timeout = opts.timeout || TIMEOUT_MS;
        let done = false, redirects = 0;
        const finish = (err, res) => {
            if (done) return;
            done = true;
            cb(err, res);
        };
        const go = (target) => {
            let parsed;
            try { parsed = url.parse(target); } catch (e) { finish(e); return; }
            if (!parsed.hostname) { finish(new Error('bad URL')); return; }
            const headers = Object.assign({}, opts.headers || {});
            const reqOpts = {
                method: opts.method || 'GET', hostname: parsed.hostname, port: parsed.port || 443,
                path: parsed.path || '/', headers: headers, agent: this.agent,
            };
            const lookup = this.lookupFor(uplink.lease(this.dataDir));
            if (lookup) reqOpts.lookup = lookup;               // the Store uplink's DNS servers
            const ca = uplink.trustedCa(this.dataDir);
            if (ca) reqOpts.ca = ca;                            // the uplink's own root, when it needs one
            if (opts.body != null) headers['Content-Length'] = Buffer.byteLength(opts.body);
            let req, redirected = false;
            try {
                req = https.request(reqOpts, (res) => {
                    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 4) {
                        redirects++;
                        redirected = true;
                        res.resume();
                        go(url.resolve(target, res.headers.location));
                        return;
                    }
                    const chunks = [];
                    let n = 0;
                    res.on('data', (c) => {
                        n += c.length;
                        if (n > limit) {
                            try { req.abort(); } catch (e) { /* gone */ }
                            finish(new Error('response too large'));
                            return;
                        }
                        chunks.push(c);
                    });
                    res.on('end', () => finish(null, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
                    res.on('error', finish);
                });
                req.setTimeout(timeout, () => {
                    try { req.abort(); } catch (e) { /* gone */ }
                    finish(new Error('timed out'));
                });
                req.on('error', (e) => { if (!redirected) finish(e); });
                req.on('socket', (s) => { if (s.unref) s.unref(); });
                if (req.unref) req.unref();
                if (opts.body != null) req.write(opts.body);
                req.end();
            } catch (e) { finish(e); return; }
            return req;
        };
        return go(u);
    }
}

module.exports = Net;

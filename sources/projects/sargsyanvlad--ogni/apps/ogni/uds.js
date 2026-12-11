'use strict';
/**
 * uds.js - Ogni's one road to the car: UDS over the head unit's diagnostic transport (the kit's Diag, TASU).
 *
 *   const link = new Link({ diag, log });
 *   const r = await link.ask(addr, sid, data, { timeoutMs })   // { ok, uds, nrc, why, ms }
 *   const m = await link.identities()                           // Map(addr -> index '0F2680') from one functional 22 F1 50
 *   link.trace                                                   // the last requests, newest last
 *
 * Every request goes through catalog.permitted() first: a request that is not one of Ogni's own telegrams is never
 * sent, whatever asked for it. Requests go one at a time (the transport takes one at a time anyway), so the order
 * on the wire is the order of the calls.
 */
const C = require('./catalog');

const ECHO = { 0x10: 1, 0x22: 2, 0x2E: 2, 0x31: 3, 0x3E: 1 };
const NRC = {
    0x10: 'general reject', 0x11: 'service not supported', 0x12: 'sub-function not supported', 0x13: 'wrong length',
    0x21: 'busy, repeat', 0x22: 'conditions not correct', 0x24: 'request sequence error', 0x31: 'out of range',
    0x33: 'security access denied', 0x35: 'invalid key', 0x7E: 'not supported in this session', 0x7F: 'not supported in this session',
};
const TRACE = 80;
const hexs = (b) => (b || []).map(C.hex2).join(' ');

class Link {
    constructor(o) {
        this.diag = o.diag; this.log = o.log;
        this.now = o.now || Date.now;
        this.trace = [];
        this.last = {};                 // addr -> time of the last request sent to it
        this._q = Promise.resolve();
        this.sent = 0; this.failed = 0;
    }

    get available() { return !!(this.diag && this.diag.p) && this.diag.available !== false; }

    /** One request, after every earlier one has finished. Never throws. */
    ask(addr, sid, data, opts) {
        const run = () => this._ask(addr, sid, data || [], opts || {});
        const p = this._q.then(run, run);
        this._q = p.then(() => null, () => null);
        return p;
    }

    async _ask(addr, sid, data, opts) {
        const t0 = this.now(), line = { at: t0, addr: addr, req: C.hex2(sid) + ' ' + hexs(data), res: null, ms: 0 };
        const done = (r) => {
            line.ms = r.ms = this.now() - t0;
            line.res = r.ok ? hexs(r.uds) : r.why;
            this.trace.push(line);
            if (this.trace.length > TRACE) this.trace.shift();
            if (!r.ok) this.failed++;
            return r;
        };
        if (!C.permitted(addr, sid, data)) {
            this.log.error('refused to send a request that is not Ogni\'s: ' + C.hex2(addr) + ' ' + line.req);
            return done({ ok: false, uds: null, nrc: null, why: 'not permitted' });
        }
        if (!this.diag || !this.diag.p) return done({ ok: false, uds: null, nrc: null, why: 'no diagnostic link' });
        const echo = data.slice(0, ECHO[sid] || 0);
        const accept = (u) => (u[0] === sid + 0x40 && echo.every((b, i) => u[i + 1] === b)) || (u[0] === 0x7F && u[1] === sid);
        let uds = null;
        try {
            this.sent++;
            this.last[addr] = t0;
            uds = await this.diag.physical(addr, sid, data, opts.timeoutMs || 1500, accept,
                { retryBaseMs: opts.retryBaseMs || 20, maxRetries: opts.maxRetries === undefined ? 6 : opts.maxRetries });
        } catch (e) {
            return done({ ok: false, uds: null, nrc: null, why: String(e && e.message || e) });
        }
        if (!uds) return done({ ok: false, uds: null, nrc: null, why: 'no answer' });
        if (uds[0] === 0x7F) {
            const nrc = uds[2];
            return done({ ok: false, uds: uds, nrc: nrc, why: 'NRC ' + C.hex2(nrc) + (NRC[nrc] ? ' (' + NRC[nrc] + ')' : '') });
        }
        return done({ ok: true, uds: uds, nrc: null, why: null });
    }

    /**
     * The identities of the light units: one functional 22 F1 50 to every unit, then each light address that did not
     * answer asked once on its own. Map(addr -> index, 6 hex digits).
     */
    async identities(opts) {
        const out = new Map(), o = opts || {};
        if (this.diag && this.diag.p && typeof this.diag.functional === 'function') {
            try {
                const all = await this.diag.functional(0x22, [0xF1, 0x50], { idleMs: o.idleMs || 3000, maxMs: o.maxMs || 15000 });
                all.forEach((uds, addr) => {
                    if (uds && uds[0] === 0x62 && uds[1] === 0xF1 && uds[2] === 0x50 && uds.length >= 6) out.set(addr, C.indexHex(uds.slice(3)));
                });
                this.trace.push({ at: this.now(), addr: 0xDF, req: '22 F1 50', res: all.size + ' units answered', ms: 0 });
            } catch (e) {
                this.log.warn('identity scan: ' + (e && e.message || e));
            }
        }
        for (const addr of C.LIGHT_ADDRESSES) {
            if (out.has(addr)) continue;
            const r = await this.ask(addr, 0x22, [0xF1, 0x50], { timeoutMs: 2000 });
            if (r.ok && r.uds.length >= 6) out.set(addr, C.indexHex(r.uds.slice(3)));
        }
        return out;
    }
}

module.exports = { Link, NRC, hexs };

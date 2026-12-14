'use strict';
/**
 * qm_share.js - sharing the engine unit with a tool on the OBD port (an MHD or BM3 wireless adapter, a scan tool).
 *
 * The head unit asks the engine unit (DME) through the car's gateway, one request at a time, and every SOME/IP
 * call the app makes (the car's signals too) waits in one queue behind each request (kit/signals.js nativeTick).
 * With an MHD adapter logging on the OBD port the DME answers late or the gateway turns requests away: each of
 * the app's requests then waited up to 8 s for the gateway plus 1 + 2 + 3 + 4 s of retries (kit/diag.js send), the
 * whole app with it. This watches for that and, once it sees it, shares politely:
 *
 *   - reads (UDS 22 / 19, OBD) get no retry ladder and a short wait (1.5 s for the gateway, 1 s for the answer), at
 *     least 300 ms apart, and wait while a command is on its way;
 *   - commands (the flap, MHD maps, the lights) go first, with quick retries (250 ms steps) instead of 1 - 4 s;
 *   - main.js reads only what it cannot get from the car's own signals, and slower (qm_share.state().shared).
 *
 * Seen as: 3 or more of (a gateway "busy" verdict, a DME read with no answer, an NRC 21 busy, a DME answer over
 * 1.5 s) within 20 s. Ends after 60 s with none. Setting obdShare: auto (default) / on (always) / off (never).
 *
 *   require('./qm_share').install(Diag, settings, log)    once, before any request
 *   require('./qm_share').state()                          { shared, events, since }
 */
const WINDOW = 20000, NEED = 3, CALM = 60000, SLOW = 1500, GAP = 300;
const ENGINE = new Set([0x12, 0x13]);
const READS = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0A, 0x19, 0x22, 0x3E]);

const st = { events: [], sharedSince: 0, lastEvent: 0, commands: 0, lastRead: 0, settings: null, log: null };

function mode() { return st.settings ? (st.settings.get('obdShare') || 'auto') : 'auto'; }
function shared(now) {
    const m = mode();
    if (m === 'on') return true;
    if (m === 'off') return false;
    now = now || Date.now();
    if (st.sharedSince && now - st.lastEvent > CALM) {
        st.sharedSince = 0;
        if (st.log) st.log.info('obd share: the engine unit is free again, reading at full speed');
    }
    return !!st.sharedSince;
}
function event(why) {
    const now = Date.now();
    st.lastEvent = now;
    st.events.push(now);
    while (st.events.length && now - st.events[0] > WINDOW) st.events.shift();
    if (!st.sharedSince && st.events.length >= NEED && mode() === 'auto') {
        st.sharedSince = now;
        if (st.log) st.log.warn('obd share: another tool is using the engine unit (' + why + '): reading less, commands first');
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function install(Diag, settings, log) {
    st.settings = settings; st.log = log;
    const P = Diag && Diag.prototype;
    if (!P || P._qmShare) return;
    P._qmShare = true;
    const send = P.send, physical = P.physical;
    P.send = async function (target, sid, data, opts) {
        const read = READS.has(sid & 0xFF), sh = shared();
        if (read && sh) {
            // commands first; then a gap since the last read so the other tool gets its turns
            const t0 = Date.now();
            while (st.commands > 0 && Date.now() - t0 < 3000) await sleep(50);
            const wait = st.lastRead + GAP - Date.now();
            if (wait > 0) await sleep(wait);
            st.lastRead = Date.now();
            opts = Object.assign({}, opts, { maxRetries: 0, callTimeoutMs: 1500 });
        } else if (!read && sh) opts = Object.assign({ maxRetries: 8, retryBaseMs: 250 }, opts);
        const b0 = this.busy || 0;
        if (!read) st.commands++;
        try { return await send.call(this, target, sid, data, opts); } finally {
            if (!read) st.commands--;
            if ((this.busy || 0) > b0) event('the gateway was busy');
        }
    };
    P.physical = async function (target, sid, data, timeoutMs, accept, opts) {
        const read = READS.has(sid & 0xFF), t0 = Date.now();
        if (read && shared()) timeoutMs = Math.min(timeoutMs || 4000, 1000);
        const held = typeof this.parked === 'function' && this.parked();       // (the kit's sleep guard holds it: not another tool)
        const r = await physical.call(this, target, sid, data, timeoutMs, accept, opts);
        if (ENGINE.has(target & 0xFF) && !held) {
            if (!r || !r.length) event('no answer');
            else if (r[0] === 0x7F && r[2] === 0x21) event('busy');
            else if (Date.now() - t0 > SLOW) event('slow answer');
        }
        return r;
    };
}

function state() { const now = Date.now(); while (st.events.length && now - st.events[0] > WINDOW) st.events.shift(); return { shared: shared(now), events: st.events.length, since: st.sharedSince, mode: mode() }; }

module.exports = { install, state, _st: st };

'use strict';
/**
 * dme.js - the values the car's own signals do not send, read from the engine unit (DME) over the head unit's
 * diagnostic link. READ ONLY: the link is kit/readonly-diag.js, which lets nothing but 0x22 ReadDataByIdentifier and
 * OBD 0x01 current data leave the head unit (anything else throws before it is sent). Node 8, never throws out.
 *
 *   const dme = createDme({ link, DidReader, cfg: cfg.dme, log, onValue: (k, v) => ... });
 *   dme.round(want, now)   one round of reads for want = ['boost', 'oil', ...] (a promise; a round still running: none)
 *   dme.status()           { baro, failed: { k: time }, busy }
 * boost: absolute kPa minus the outside air pressure (baro, read again every baroEveryMs), in bar. A value the unit
 * refuses is asked again only after retryMs.
 */
const RETRY_MS = 30000;
const isNum = (x) => typeof x === 'number' && isFinite(x);

function createDme(o) {
    const c = o.cfg, rd = new o.DidReader(o.link, { ecu: c.ecu });
    let baro = 101.3, baroAt = 0, busy = false;
    const failed = {};

    async function freshBaro(now) {
        if (now - baroAt < c.baroEveryMs) return;
        baroAt = now;
        const b = await rd.value('baro', c.baro);
        if (isNum(b)) baro = b;
    }

    async function one(k, now) {
        if (!c[k] || !c[k].length || (failed[k] && now - failed[k] < RETRY_MS)) return;
        if (k === 'boost') await freshBaro(now);
        const v = await rd.value(k, c[k]);
        if (!isNum(v)) { if (!failed[k]) o.log.info('dme: ' + k + ' not read (' + why(k) + ')'); failed[k] = now; return; }
        delete failed[k];
        o.onValue(k, k === 'boost' ? (v - baro) / 100 : v);
    }

    /** why the last candidate of k failed (for the log) */
    function why(k) {
        const list = c[k] || [];
        return list.map((x) => { const r = rd.raws[rd.key(x)]; return o.DidReader.label(x) + ': ' + (r ? r.why || 'ok' : '-'); }).join(', ');
    }

    async function round(want, now) {
        if (busy || !want || !want.length) return;
        busy = true;
        try {
            for (let i = 0; i < want.length; i++) await one(want[i], now);
        } catch (e) {
            o.log.warn('dme: ' + (e && e.message || e));
        } finally { busy = false; }
    }

    return { round, status: () => ({ baro, failed: Object.assign({}, failed), busy }), reader: rd };
}

module.exports = { createDme };

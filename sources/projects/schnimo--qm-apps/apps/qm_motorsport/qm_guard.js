'use strict';
/**
 * qm_guard.js - Queensland Motorsport's safety gate for diagnostic (UDS / OBD) requests.
 *
 * Every request the app sends to a control unit goes through Diag.send. This wraps it so that only
 * reading services pass: OBD 01 02 03 06 07 09 0A, UDS 19 (read fault memory), 22 (read data by
 * identifier) and 3E (tester present). Anything else (writes, routines, resets, security access,
 * flashing, clearing faults) is refused here with an error and logged, whatever code asks for it.
 * The exhaust & tune page's link (controller.js) gets guard(diag, log, WRITES): on top of the reading
 * services exactly these writes to the engine unit (0x12, a V8's 0x13) pass, and nothing else:
 *   2F 60FD 03 hh ll / 2F 60FD 00   BMW's exhaust flap job (MG1 / DME8): drive / hand back
 *   2F 611E 03 hh ll / 2F 611E 00   the controlled flap (V8 DME8FF)
 *   2F 01 00..03                    MHD map 1-4
 *   2F 02 00..02                    MHD flap: OEM / open / closed
 *   2F 03 00..01                    MHD Max Cooling off / on
 * (No memory reads or writes, routines, coding, resets or BM3 memory patches.)
 *
 *   require('./qm_guard').guard(diag, log [, WRITES])
 */
const READ = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0A, 0x19, 0x22, 0x3E]);

/** The exhaust & tune writes, exactly (target, sid, data bytes). */
function WRITES(target, sid, data) {
    const t = (target | 0) & 0xFFFF, d = Array.prototype.slice.call(data || []);
    if ((t !== 0x12 && t !== 0x13) || (sid & 0xFF) !== 0x2F) return false;
    const is = (a, b) => d.length === b && d[0] === a[0] && d[1] === a[1];
    if (is([0x60, 0xFD], 5) && d[2] === 0x03) return true;
    if (is([0x60, 0xFD], 3) && d[2] === 0x00) return true;
    if (is([0x61, 0x1E], 5) && d[2] === 0x03) return true;
    if (is([0x61, 0x1E], 3) && d[2] === 0x00) return true;
    if (d.length === 2 && d[0] === 0x01 && d[1] <= 0x03) return true;
    if (d.length === 2 && d[0] === 0x02 && d[1] <= 0x02) return true;
    if (d.length === 2 && d[0] === 0x03 && d[1] <= 0x01) return true;
    return false;
}

function allowed(sid) { return READ.has(sid & 0xFF); }

function guard(diag, log, writes) {
    if (!diag || diag._qmGuarded || typeof diag.send !== 'function') return diag;
    const send = diag.send.bind(diag);
    diag.send = (target, sid, data, opts) => {
        if (!allowed(sid) && !(writes && writes(target, sid, data))) {
            const msg = 'qm_guard: refused service 0x' + (sid & 0xFF).toString(16) + ' to 0x' + ((target | 0) & 0xFFFF).toString(16) + ' (not on the allowed list)';
            try { log.warn(msg); } catch (e) { /* logging */ }
            return Promise.reject(new Error(msg));
        }
        return send(target, sid, data, opts);
    };
    diag._qmGuarded = true;
    return diag;
}

module.exports = { guard, allowed, READ, WRITES };

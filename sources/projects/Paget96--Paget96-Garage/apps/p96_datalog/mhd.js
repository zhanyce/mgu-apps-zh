// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The ethanol share from an MHD map (T326, I79, D70 point 19). Off by default: Settings, Fuel mix, "Ethanol from an
 * MHD map". While it is Off nothing here runs and nothing is sent.
 *
 * An engine unit flashed with an MHD map keeps two ethanol values in its memory: the share the map is using now
 * ("Active") and the share the flex fuel sensor reports over CAN. Neither is in an identifier the unit answers, and
 * our link never reads memory (service 23). So, as MHD's own phone app does, a temporary identifier is defined in
 * the engine unit's RAM that holds those two bytes and is read with an ordinary 22:
 *
 *   22 F1 01                            the unit's software list first (a read): its program entry names the map family
 *   2F 04 4D 48 44                      is MHD there? only for a family we know (6F 04 4D 48 44 32 ... = "MHD2")
 *   22 F3 03                            the identifier free? (7F 22 31 twice in a row: nobody defined it this ignition)
 *   2C 02 F3 03 14 <addr> 01 <addr> 01  define it by memory address: one byte at each of the family's two addresses
 *   22 F3 03                            62 F3 03 <active %> <sensor %>, every 2 s while Datalog is shown
 *
 * Only F303, then F301, and only one we found free: one that already answers belongs to someone else (MHD's phone app
 * uses the same four) and is never redefined. Nothing is cleared: the unit forgets the definition at ignition off, and
 * a hidden Datalog or the switch going off sends nothing at all (F305). After a forgotten one it is defined again at
 * once at most 3 times in a row, then after 5, 10, 20 and 30 s. Every request that is not a read (the probe and the
 * definitions) counts against one cap, CAP_N an hour (F305: theirs allows 18), counted on a clock that never jumps
 * when the head unit sets its time. Nothing is ever written to the unit's memory: a definition only says which bytes a
 * read returns, and lives in RAM until the ignition goes off.
 *
 * The addresses are known for one family only (5D55, B58 gen 2 MG1, captured on PRGID 00005D55503C05); any other
 * family gets no probe and no definition: "not supported yet". Source: alexpereap/pereaperformance-idrive7-apps (read only).
 *
 * Every request that is not a read passes check(): to the engine unit 0x12 only, these exact bytes only.
 * Node 8: no optional chaining, no object spread.
 */
function kit(n) {
    try { return require('./kit/' + n); } catch (e) {
        if (e.code !== 'MODULE_NOT_FOUND') throw e;
        return require('../../kit/runtime/' + n);
    }
}

const ECU = 0x12;
const PROBE = [0x04, 0x4D, 0x48, 0x44];                 // 2F 04 'M' 'H' 'D'
const SLOTS = [0xF303, 0xF301];
const SVK = 0xF101;
/** Map family (program entry of the software list) -> the two one-byte addresses: the map's share, the sensor's. */
const FAMILIES = { '5D55': { active: 0xB00060C2, can: 0xB00060D2 } };
const READ_MS = 2000;           // how often the share is read
const PROBE_MS = 600000;        // a unit of a known family without MHD is asked again this often (10 min)
const SVK_MS = 5000;            // the software list asked again this often while the unit gives none
const CAP_N = 18, CAP_MS = 3600000;   // at most 18 requests that are not reads an hour (F305)
const STALE_MS = 6000;          // a share older than this is not shown
const BACKOFF = [5000, 10000, 20000, 30000];
const AGAIN_NOW = 3;            // definitions again at once after the unit forgot one

const byte = (b) => Number.isInteger(b) && b >= 0 && b <= 0xFF;
const hex2 = (n) => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();
const be32 = (a) => [(a >>> 24) & 0xFF, (a >>> 16) & 0xFF, (a >>> 8) & 0xFF, a & 0xFF];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The 2C 02 request for a slot and a family: define by memory address, 1 byte at each address. */
function defineData(slot, fam) {
    const f = FAMILIES[fam];
    return [0x02, slot >> 8, slot & 0xFF, 0x14].concat(be32(f.active), [0x01], be32(f.can), [0x01]);
}

/** Throws unless the request is one of the few this file sends (see the top). Exported for the tests. */
function check(target, sid, data) {
    if (!Array.isArray(data) || !data.every(byte) || !byte(sid) || !byte(target)) throw new Error('mhd: bad request');
    if (target !== ECU) throw new Error('mhd: only the engine unit (12)');
    if (sid === 0x2F && same(data, PROBE)) return true;
    if (sid === 0x2C) {
        const slot = (data[1] << 8) | data[2];
        if (SLOTS.indexOf(slot) >= 0) {
            if (data[0] === 0x02 && Object.keys(FAMILIES).some((k) => same(data, defineData(slot, k)))) return true;
        }
    }
    throw new Error('mhd: ' + hex2(sid) + ' ' + data.map(hex2).join(' ') + ' is not allowed');
}

/** 6F 04 4D 48 44 <ascii...>: the text after "MHD" (e.g. "2 ..."), else null. */
function parseProbe(r) {
    if (!r || r[0] !== 0x6F || r.length < 5 || !same(r.slice(1, 5), PROBE)) return null;
    return 'MHD' + r.slice(5).filter((b) => b >= 0x20 && b < 0x7F).map((b) => String.fromCharCode(b)).join('').trim();
}
/**
 * 62 F1 01 <version> <count, 2 bytes> then <count> entries of 8 bytes (class, id 4 bytes, version 3 bytes): the family of
 * the one program entry (class 08, id 00 00 hh hh) as 'HHHH', else null. Only whole entries in their places count,
 * never 08 00 00 found anywhere in the reply (F305); two program entries: null.
 */
function familyOf(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0xF1 || r[2] !== 0x01 || r.length < 6) return null;
    const n = (r[4] << 8) | r[5], fams = [];
    for (let k = 0; k < n; k++) {
        const i = 6 + 8 * k;
        if (i + 8 > r.length) break;
        if (r[i] === 0x08 && r[i + 1] === 0 && r[i + 2] === 0) fams.push(hex2(r[i + 3]) + hex2(r[i + 4]));
    }
    return fams.length === 1 ? fams[0] : null;
}
/** 62 <slot> <active> <sensor>, exactly that long: { active, can } in %, else null. */
function parseShare(r, slot) {
    if (!r || r.length !== 5 || r[0] !== 0x62 || r[1] !== slot >> 8 || r[2] !== (slot & 0xFF)) return null;
    if (r[3] > 100 || r[4] > 100) return null;
    return { active: r[3], can: r[4] };
}
const notDefined = (r, sid) => !!(r && r[0] === 0x7F && r[1] === sid && r[2] === 0x31);
/** What the two values say: 'noflex' the map has no flex fuel, 'blending' 10 points or more apart, else 'ok'. */
function verdict(v) {
    if (!v) return null;
    if (v.active === 0 && v.can > 0) return 'noflex';
    if (Math.abs(v.active - v.can) >= 10) return 'blending';
    return 'ok';
}

/** A clock that never jumps when the head unit sets its time (F305), ms. */
function mono() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

/**
 * The steps, one at a time: step(now) every 500 ms or so while it should run, stop() when it should not; now from mono().
 * link: async () -> { probe(), read(did), define(slot, fam) } (each resolves the reply or null).
 * state: svk | probe | slot | define | read | nomhd | unsupported | busy; view().state 'capped' while the cap holds it
 */
class MhdEthanol {
    constructor(o) {
        this.o = o || {};
        this.state = 'svk';
        this.next = 0;
        this.version = null; this.family = null;
        this.slotAt = 0; this.owned = null; this.again = 0; this.backoff = 0; this.free = 0;
        this.value = null; this.valueT = 0;
        this.busy = false;
        this.sentAt = []; this.capped = false;     // the requests that are not reads, the last hour
    }
    log(t) { if (this.o.log) this.o.log.info('mhd: ' + t); }
    /** May one more request that is not a read go now? Counts it when it may; else waits until the oldest is an hour old. */
    capOk(now) {
        this.sentAt = this.sentAt.filter((x) => now - x < CAP_MS);
        if (this.sentAt.length >= CAP_N) {
            if (!this.capped) this.log('cap: ' + CAP_N + ' requests that are not reads this hour, waiting');
            this.capped = true; this.next = this.sentAt[0] + CAP_MS;
            return false;
        }
        this.capped = false; this.sentAt.push(now);
        return true;
    }
    async step(now) {
        if (this.busy || now < this.next) return;
        this.busy = true;
        try { await this.run(now); } catch (e) { this.next = now + READ_MS; } finally { this.busy = false; }
    }
    async run(now) {
        const L = await this.o.link();
        const s = this.state;
        if (s === 'svk') {
            // the software list first, a read: only a family we know is ever probed
            const r = await L.read(SVK), f = familyOf(r);
            if (f) {
                this.family = f;
                this.state = FAMILIES[f] ? 'probe' : 'unsupported';
                this.log('map family ' + f + (FAMILIES[f] ? '' : ': not supported yet'));
            } else this.next = now + SVK_MS;
        } else if (s === 'probe' || s === 'nomhd') {
            if (!this.capOk(now)) return;
            const r = await L.probe(), v = parseProbe(r);
            if (v) { this.version = v; this.state = 'slot'; this.log('found ' + v); return; }
            if (r) this.state = 'nomhd';
            this.next = now + PROBE_MS;
        } else if (s === 'slot' || s === 'busy') {
            if (s === 'busy') { this.state = 'slot'; this.slotAt = 0; }
            const slot = SLOTS[this.slotAt], r = await L.read(slot);
            // free only when it says so twice in a row: one 7F 22 31 may be the answer to another app (F305)
            if (notDefined(r, 0x22)) { if (++this.free >= 2) { this.free = 0; this.state = 'define'; } return; }
            this.free = 0;
            if (r && r[0] === 0x62) return this.nextSlot(now, 'in use by someone else');
            this.next = now + READ_MS;
        } else if (s === 'define') {
            if (!this.capOk(now)) return;
            const slot = SLOTS[this.slotAt], r = await L.define(slot, this.family);
            if (r && r[0] === 0x6C && r[1] === 0x02 && r[2] === slot >> 8 && r[3] === (slot & 0xFF)) {
                this.owned = slot; this.state = 'read'; this.log('defined ' + slot.toString(16).toUpperCase());
                return;
            }
            if (r && r[0] === 0x7F && r[1] === 0x2C) return this.nextSlot(now, 'refused');
            this.next = now + READ_MS;
        } else if (s === 'read') {
            const r = await L.read(this.owned), v = parseShare(r, this.owned);
            if (v) { this.value = v; this.valueT = now; this.again = 0; this.backoff = 0; this.free = 0; this.next = now + READ_MS; return; }
            if (notDefined(r, 0x22)) {
                // the unit forgot it (an ignition cycle): define it again, at once a few times, then slower
                this.owned = null; this.state = 'slot';
                if (++this.again > AGAIN_NOW) this.next = now + BACKOFF[Math.min(this.backoff++, BACKOFF.length - 1)];
                return;
            }
            this.next = now + READ_MS;
        }
    }
    nextSlot(now, why) {
        this.log(SLOTS[this.slotAt].toString(16).toUpperCase() + ' ' + why);
        if (++this.slotAt >= SLOTS.length) { this.slotAt = 0; this.state = 'busy'; this.next = now + PROBE_MS; } else this.state = 'slot';
    }
    /**
     * Stops reading; sends nothing (F305: no clear). The definition stays ours until the ignition goes off, so the next
     * show reads it again at once; what was learned about the unit stays too.
     */
    async stop() {
        this.value = null;
        this.next = 0;
    }
    /** What the page shows: { state, version, family, active, can, verdict } (active and can only while fresh). */
    view(now) {
        const fresh = this.value && now - this.valueT < STALE_MS ? this.value : null;
        return { state: this.capped ? 'capped' : this.state, version: this.version, family: this.family,
            active: fresh ? fresh.active : null, can: fresh ? fresh.can : null, verdict: verdict(fresh) };
    }
}

const WAKE_MIN_MS = 2000, WAKE_MAX_MS = 16000;
/**
 * May a read go to the engine unit now? (F372) The kit's read-only link stops asking a unit after 5 misses in a row
 * until the car wakes again, so a DME quiet for a few seconds while driving stayed dropped for the whole drive. A unit
 * the link holds back is woken (as lib/reads.js does) at once the first time, then after 2 s, doubling up to 16 s;
 * an answer starts the gaps from the beginning (heard()). ro: { silent(unit), wake(unit) }; w: { at, gap }.
 */
function mayAsk(ro, w, now) {
    if (!ro.silent(ECU)) return true;
    if (now < w.at) return false;
    w.gap = w.gap ? Math.min(WAKE_MAX_MS, w.gap * 2) : WAKE_MIN_MS;
    w.at = now + w.gap;
    ro.wake(ECU);
    return true;
}
function heard(w) { w.at = 0; w.gap = 0; }

const PRIVATE = new WeakMap();      // MhdLink -> { diag, ro, ready, wake }
/** The link: reads through the kit's read-only link, the probe and the definition through check(). */
class MhdLink {
    /** ro: Datalog's one read link (main.js, F481), already started; without it the link makes its own. */
    constructor(signals, log, ro) {
        this.log = log;
        const { Diag } = kit('diag');
        const diag = new Diag(signals, log);
        diag.quiet = true;
        // reads: a busy link is asked again after 50, 100, 150, 200 ms, counted, not logged one by one (F224)
        const own = !ro;
        if (own) { const { ReadOnlyDiag } = kit('readonly-diag'); ro = new ReadOnlyDiag(signals, log, { busyMs: 50 }); }
        PRIVATE.set(this, { diag: diag, ro: ro, own: own, ready: null, wake: { at: 0, gap: 0 } });
    }
    init() {
        const p = PRIVATE.get(this);
        if (!p.ready) p.ready = Promise.all([p.diag.init(), p.own ? p.ro.init() : null]).then(() => this);
        return p.ready;
    }
    read(did) {
        const p = PRIVATE.get(this);
        if (!mayAsk(p.ro, p.wake, p.ro.now())) return Promise.resolve(null);
        return p.ro.read(ECU, did, 1500).then((r) => { if (r) heard(p.wake); return r; });
    }
    send(sid, data) {
        check(ECU, sid, data);
        const echo = data.slice(0, 3);
        return PRIVATE.get(this).diag.physical(ECU, sid, data, 2000,
            (u) => (u[0] === sid + 0x40 && echo.every((b, i) => u[i + 1] === b)) || (u[0] === 0x7F && u[1] === sid));
    }
    probe() { return this.send(0x2F, PROBE.slice()); }
    define(slot, fam) { this.log.info('mhd -> DME: 2C 02 ' + slot.toString(16).toUpperCase()); return this.send(0x2C, defineData(slot, fam)); }
}

module.exports = { MhdEthanol, MhdLink, mayAsk, heard, check, parseProbe, familyOf, parseShare, verdict, defineData, mono, FAMILIES, SLOTS, ECU, READ_MS, STALE_MS, CAP_N, CAP_MS, PROBE_MS };

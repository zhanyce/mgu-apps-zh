'use strict';
/**
 * boost.js - what the engine computer is asked: the pressure it measures, minus the outside air's (boost), and, where a page
 * needs them, a manual's gear and how fast fuel is used. All of it goes through the one loop here, so there is never more than one request waiting.
 *
 * Standard OBD requests that only read (service 01), one at a time: the next goes out when the last one's answer is in.
 *   PID 70  boost pressure control: bit 1 = actual pressure A is there (bytes 3-4), bit 4 = actual B (7-8), 1/32 kPa
 *   PID 87  intake manifold pressure: bit 0 = A (1-2), bit 1 = B (3-4), 1/32 kPa
 *   PID 0B  intake manifold pressure, kPa; 255 is as far as it goes, so it counts as no reading
 *   PID 33  outside air pressure, kPa: at the start and then about every 30 s
 * (the first byte of 70 and 87 says what is there; all are absolute pressures; docs/SOURCES.md)
 * The commanded pressures in PID 70 are never used, and without a reading of the outside air there is no boost.
 *
 * JOBS (docs/SOURCES.md): the gear is the engine computer's own (service 22, identifier 5881, "actual gear": 1 to 8 a gear, anything
 * else none); 564F, its internal gear, is only shown raw on the Check page; fuel is PID 5E (0.05 l/h), else identifier 5656 (ml/s).
 *
 * Which PID works is found once, when the Power page opens. A car that answers slowly or not at all is asked less often
 * (up to every 5 s), and faster again as soon as it answers.
 */
const { steady } = require('./kit/steady');

const PSI = 0.1450377;                  // one kPa
const ENGINE = 0x12;
const PIDS = [0x70, 0x87, 0x0B], AIR = 0x33;
const AIR_MS = 30000, TIMEOUT_MS = 1000, TIMEOUT_MAX = 5000, WAIT_MAX = 5000, FRESH_MS = 1500;

// more the Data page shows, one of them now and then between two readings of the pressure: the same standard requests (SAE J1979)
const MORE = {
    load: { pid: 0x04, name: 'Engine load', k: (d) => d[0] * 100 / 255, n: 1 },                 // %
    intake: { pid: 0x0F, name: 'Intake air', k: (d) => (d[0] - 40) * 1.8 + 32, n: 1 },          // F
    volts: { pid: 0x42, name: 'Battery voltage', k: (d) => (d[0] * 256 + d[1]) / 1000, n: 2 },
};
// what else can be asked for (needs()): name: [{ sid, data, n: bytes the answer needs, k }] (the next one when a car refuses the first), how often, how long it holds
const JOBS = {
    gear: { ways: [{ sid: 0x22, data: [0x58, 0x81], n: 1, k: (d) => d[0] }], ms: 220, old: 1200 },
    inner: { ways: [{ sid: 0x22, data: [0x56, 0x4F], n: 1, k: (d) => d[0] }], ms: 500, old: 2000 },
    fuel: { ways: [{ sid: 0x01, data: [0x5E], n: 2, k: (d) => (d[0] * 256 + d[1]) * 0.05 }, { sid: 0x22, data: [0x56, 0x56], n: 2, k: (d) => (d[0] * 256 + d[1]) * 0.00119209 * 3.6 }], ms: 400, old: 2000 },
};
const JOB_KEYS = Object.keys(JOBS), REFUSED_MS = 60000;
const MORE_KEYS = Object.keys(MORE), MORE_MS = 600, MORE_OLD = 8000;

const ok = (kpa) => (kpa > 10 && kpa < 600 ? kpa : null);
/** The measured pressure (kPa, absolute) in an answer 41 <pid> ..., or null. */
function pressureOf(pid, uds) {
    if (!uds || uds[0] !== 0x41 || uds[1] !== pid) return null;
    const d = uds.slice(2), word = (i) => (d.length > i + 1 ? ok((d[i] * 256 + d[i + 1]) / 32) : null);
    if (pid === 0x70) {
        const a = d[0] & 0x02 ? word(3) : null;
        return a !== null ? a : d[0] & 0x10 ? word(7) : null;
    }
    if (pid === 0x87) {
        const a = d[0] & 0x01 ? word(1) : null;
        return a !== null ? a : d[0] & 0x02 ? word(3) : null;
    }
    if (pid === 0x0B) return d.length && d[0] !== 255 ? ok(d[0]) : null;
    if (pid === AIR) return d.length && d[0] >= 50 && d[0] <= 115 ? d[0] : null;
    return null;
}

class Boost {
    /** link: readonly-diag.js ReadOnlyDiag; onReading(psi, t): each real reading. */
    constructor(link, log, onReading) {
        this.link = link; this.log = log; this.onReading = onReading || (() => {});
        this.on = false; this.running = false;
        this.pid = null;                // the one that works on this car
        this.air = null; this.airT = 0; this.airTry = 0;
        this.psi = null; this.t = 0; this.raw = null; this.kpa = null;
        this.patience = TIMEOUT_MAX;    // how long an answer is waited for (_ask)
        this.wait = 0;                  // pause before the next request (0: at once)
        this.reset();
        this.said = {};
        this.need = {}; this.jobs = {};
        JOB_KEYS.forEach((k) => { this.jobs[k] = { way: 0, due: 0, no: 0, v: null, t: 0, raw: null }; });
        this.got = {}; this.no = {}; this.turn = 0; this.wantMore = false; this.moreT = 0; this.findT = 0;
    }
    /** The test's figures from here on. */
    reset() { this.sent = 0; this.missed = 0; this.errors = 0; this.slow = 0; this.took = []; this.at = []; this.last = null; }

    start() {
        if (this.on) return;
        this.on = true; this.wait = 0; this.findT = 0;
        JOB_KEYS.forEach((k) => { this.jobs[k].due = 0; });
        this.link.wake && this.link.wake();
        if (!this.running) this._run();
    }
    stop() { this.on = false; if (this.link.cancel) this.link.cancel(); if (this.wakeUp) this.wakeUp(); }

    /** What to ask for from now on: { pressure, gear, inner, fuel } */
    needs(o) {
        const was = this.need;
        this.need = o;
        if (this.wakeUp && Object.keys(o).some((k) => o[k] && !was[k])) { this.wait = 0; this.wakeUp(); }
    }
    /** A job's value while it is current, else null; job(k): { v, t, raw, no } as it came. */
    job(k) { return this.jobs[k]; }
    now(k, t) { const j = this.jobs[k]; return j.raw && t - j.t <= JOBS[k].old ? j.v : null; }

    /** on: also ask for MORE, one of them about every 0.6 s; every other request is for the pressure */
    more(on) { this.wantMore = !!on; }
    /** One of MORE while it is current, else null */
    extra(k, now) { const x = this.got[k]; return x && now - x.t <= MORE_OLD ? x.v : null; }
    /** The outside air's pressure in psi while it is current, else null */
    outside(now) { return this.air !== null && now - this.airT <= 3 * AIR_MS ? this.air * PSI : null; }
    /** psi while it is current, else null */
    value(now) { return this.psi !== null && (now || steady()) - this.t <= FRESH_MS ? this.psi : null; }
    /** Readings a second over the last three seconds. */
    rate(now) { now = now || steady(); this.at = this.at.filter((x) => now - x < 3000); return this.at.length / 3; }
    average() { return this.took.length ? this.took.reduce((a, b) => a + b, 0) / this.took.length : null; }
    status() { return !this.on || !this.need.pressure ? 'off' : this.pid === null ? 'looking' : this.value() === null ? (this.outside(steady()) === null ? 'no outside air reading' : 'no answer') : 'reading'; }

    _say(key, s) { if (!this.said[key]) { this.said[key] = true; this.log.info('boost: ' + s); } }
    _sleep(ms) {
        return new Promise((res) => {
            const t = setTimeout(done, ms), self = this;
            function done() { clearTimeout(t); self.wakeUp = null; res(); }
            this.wakeUp = done;
        });
    }

    /**
     * One request. -> the answer's bytes, or null (none came). Never called while another waits.
     * An engine computer that has answered quickly and then does not has lost the request: the next goes after a second.
     * One not heard yet, or slow, is given up to five, so a second request never goes out while it works on the first.
     */
    async _ask(pid) { return this._send(0x01, [pid]); }
    async _send(sid, data) {
        const t0 = steady();
        this.sent++;
        let uds = null;
        try { uds = await this.link.physical(ENGINE, sid, data, this.patience, (u) => (u[0] === sid + 0x40 && data.every((b, i) => u[i + 1] === b)) || (u[0] === 0x7F && u[1] === sid)); } catch (e) { this._say('link', 'request failed: ' + (e && e.message || e)); }
        const ms = steady() - t0;
        if (uds === undefined) { this.sent--; return undefined; }           // dropped before it was sent (the page closed)
        if (!uds) this.missed++;
        else {
            this.patience = Math.max(TIMEOUT_MS, Math.min(TIMEOUT_MAX, ms * 5));
            this.took.push(ms); if (this.took.length > 50) this.took.shift();
            this.slow = Math.max(this.slow, ms); this.last = ms;
            if (uds[0] === 0x7F) this.errors++;
        }
        return uds;
    }
    /** After a request: its answer good (faster again) or not (slower). */
    _pace(good) {
        if (good) this.wait = this.wait > 60 ? Math.floor(this.wait / 3) : 0;
        else this.wait = Math.min(WAIT_MAX, Math.max(60, this.wait * 2));
    }

    async _find() {
        for (const pid of PIDS) {
            // (a second try for one that did not answer at all: the car may just have been busy)
            for (let tries = 0; tries < 2 && this.on; tries++) {
                const uds = await this._ask(pid);
                if (!this.on || uds === undefined) return;
                if (!uds) continue;
                if (pressureOf(pid, uds) !== null) { this.pid = pid; this.wait = 0; this._say('pid', 'measured pressure from PID ' + pid.toString(16).toUpperCase()); this._take(pid, uds); return; }
                break;                  // refused, or it does not measure this
            }
            if (!this.on) return;
        }
    }
    _take(pid, uds) {
        const kpa = pressureOf(pid, uds);
        if (kpa === null) return false;
        this.kpa = kpa; this.raw = uds.slice(2);
        const now = steady();
        if (this.outside(now) === null) return true;               // (none, or one from too long ago)
        this.psi = (kpa - this.air) * PSI; this.t = now;
        this.at.push(now); if (this.at.length > 200) this.at.shift();
        this.onReading(this.psi, now);
        return true;
    }
    async _airNow() {
        this.airTry = steady();
        const uds = await this._ask(AIR);
        const kpa = pressureOf(AIR, uds);
        if (kpa !== null) { this.air = kpa; this.airT = steady(); }
        return !!uds || uds === undefined;
    }

    /** The next of MORE this car has (one refused three times is left out). -> did the engine computer answer (null: nothing to ask) */
    async _askMore() {
        const list = MORE_KEYS.filter((k) => !(this.no[k] >= 3));
        this.moreT = steady();
        if (!list.length) return null;
        const k = list[this.turn++ % list.length], m = MORE[k], uds = await this._ask(m.pid);
        if (uds === undefined) return true;
        if (uds && uds[0] === 0x41 && uds.length >= 2 + m.n) { this.got[k] = { v: m.k(uds.slice(2)), t: steady(), raw: uds.slice(2) }; this.no[k] = 0; } else if (uds) this.no[k] = (this.no[k] || 0) + 1;
        return !!uds;
    }

    /** The job most overdue, or null. */
    _due(t) { let k = null; JOB_KEYS.forEach((j) => { if (this.need[j] && this.jobs[j].due <= t && (k === null || this.jobs[j].due < this.jobs[k].due)) k = j; }); return k; }
    /** One request for a job. No answer: asked less and less often (to every 5 s). Refused three times: the next way, or once a minute. */
    async _job(k) {
        const j = this.jobs[k], w = JOBS[k].ways[j.way], t0 = steady(), uds = await this._send(w.sid, w.data);
        if (uds === undefined) return;
        const at = 1 + w.data.length;
        if (uds && uds[0] === w.sid + 0x40 && uds.length >= at + w.n) { j.raw = uds.slice(at); j.v = w.k(j.raw); j.t = steady(); j.no = 0; j.lost = 0; j.refused = false; j.due = t0 + JOBS[k].ms; return; }
        if (uds) {
            j.due = t0 + JOBS[k].ms;
            if (++j.no >= 3) { j.no = 0; j.way = (j.way + 1) % JOBS[k].ways.length; if (!j.way) { j.due = t0 + REFUSED_MS; j.refused = true; this._say(k, 'the engine computer does not give: ' + k); } }
        } else { j.lost = Math.min(6, (j.lost || 0) + 1); j.due = steady() + Math.min(WAIT_MAX, JOBS[k].ms * Math.pow(2, j.lost - 1)); }
    }

    async _run() {
        this.running = true;
        let bad = 0, more = 0;              // more: when one of MORE last had an answer
        try {
            while (this.on) {
                if (this.wait) { await this._sleep(this.wait); if (!this.on) break; }
                const k = this._due(steady());
                if (k) { await this._job(k); if (!this.on) break; }
                if (!this.need.pressure) {
                    // only the jobs: until the next is due
                    const next = Math.min.apply(null, JOB_KEYS.map((x) => (this.need[x] ? this.jobs[x].due : Infinity)));
                    this.wait = Math.max(5, Math.min(1000, next - steady()));
                    continue;
                }
                // outside air: before the first reading, then every 30 s; one that never came is asked for again sooner
                if (steady() - (this.air === null ? this.airTry + 2000 : this.airTry + AIR_MS) >= 0) {
                    const got = await this._airNow();
                    if (!got) this._pace(false);
                    if (!this.on) break;
                    if (!got) continue;
                }
                if (this.wantMore && steady() - this.moreT >= MORE_MS) {
                    const got = await this._askMore();
                    if (!this.on) break;
                    // (no pressure to be had: these alone set the pace, and the search goes on now and then)
                    if (this.pid === null && got) more = steady();
                }
                if (this.pid === null) {
                    const busy = steady() - more < 3000;
                    if (busy && steady() < this.findT) { this.wait = Math.max(20, MORE_MS - (steady() - this.moreT)); continue; }
                    await this._find();
                    this.findT = steady() + WAIT_MAX;
                    if (this.on && this.pid === null) { this._say('none', 'the engine computer gives no measured pressure (tried PIDs 70, 87, 0B)'); this.wait = busy ? 60 : Math.min(WAIT_MAX, Math.max(1000, this.wait * 2)); }
                    continue;
                }
                const uds = await this._ask(this.pid);
                if (!this.on) break;
                const good = uds ? this._take(this.pid, uds) : false;
                this._pace(good);
                bad = good ? 0 : bad + 1;
                // it stopped giving readings for good: look again
                if (bad >= 12) { bad = 0; this.pid = null; this.said = {}; }
            }
        } catch (e) { this.log.error('boost', e); }
        this.running = false;
        if (this.on) setTimeout(() => { if (this.on && !this.running) this._run(); }, 1000);
    }
}

module.exports = { Boost, pressureOf, PSI, FRESH_MS, MORE, JOBS };

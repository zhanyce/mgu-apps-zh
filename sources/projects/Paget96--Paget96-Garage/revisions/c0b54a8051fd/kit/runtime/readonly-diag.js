'use strict';
/**
 * readonly-diag.js - the head unit's diagnostic link (diag.js) restricted to READING.
 *
 * For apps that only look at the car (Live Data). The Diag underneath is private to this
 * module, and every request passes check() first, so nothing else can leave the head unit:
 *
 *   0x22 <DID>...   ReadDataByIdentifier, one to MAX_DIDS (8) identifiers, to one control unit
 *   0x22 F1 50      the same to all units at once (functional 0xDF): which units are there,
 *                   and their SGBD index (what BMW's diagnostic tools identify a unit by)
 *   0x01 / 0x06 / 0x09  OBD-II current data / on-board monitoring results (a MID) / vehicle information, one PID or MID, to one unit
 *
 * Anything else throws before it reaches the transport: sessions (10), resets (11), clearing
 * faults (14), security access (27), communication control (28), dynamic identifiers (2C),
 * writes (2E), I/O control (2F), routines (31), downloads (34-37), tester present (3E), DTC
 * settings (85), any functional request but 22 F1 50, and a physical request to 0xDF.
 *
 * It also paces: one request at a time (two in the trial below) and at least gapMs between two (25 ms), a 1 s pause after a
 * unit answers busy (NRC 21), and a unit that didn't answer silentAfter requests in a row is held back
 * (asleep, or not there): until wake(address), only one request in RETRY_MIN_MS goes to it, the gap doubling up
 * to RETRY_MAX_MS, and its first answer lets everything through again. Before, a held unit was asked again only
 * once the car had been parked and woke, so a DME quiet for a few seconds while driving stayed dropped for the
 * rest of the drive (Datalog's air and pressure cards went to dashes after 1.5 h of driving).
 * An identifier a unit refused as out of range (7F 22 31) REFUSE_STRIKES times in a row on its own is not asked again
 * for REFUSED_MS (one refusal more after that rests it again; an answer clears the count): read() gives
 * the same refusal back without sending (I135; a page polling ten identifiers a unit lacks sent ten requests a
 * second for nothing). A wake of the unit or of the car forgets the refusals. engine(rpm), fed the engine speed,
 * probes every held unit at once when the engine starts (I365).
 * Two lanes, a trial an app turns on with opts.lanes 2 (I398, T451; off by default, simulated only, never measured on
 * a car): a second request may go while one is out, to another unit, never two to one unit and never beside the scan
 * of all units, at least gapMs after the first; replies are told apart by the answering unit (diag.js). After
 * TRIAL_REPLIES overlapped replies the trial counts as proven (trial.state 'proven'); it ends for good, until the app
 * starts again, when the link says busy with two out, a unit that had answered gives no answer with two out, or the
 * transport refuses or errs with two out (neither names its request, so it may end both). trial = { lanes, state, replies, why }.
 * stats: requests sent, replies and the time they took (ms / timed), ones without an answer (missed),
 * refused requests (blocked).
 *
 *   const link = new ReadOnlyDiag(ctx.signals, log);
 *   await link.init();
 *   const units = await link.discover();         // Map(address -> SGBD index '0F26E8' or '')
 *   const uds = await link.read(0x12, 0x4A36);   // the unit's reply (62 4A 36 ... / 7F 22 31), null when
 *                                                // it didn't answer, undefined when cancelled before sending
 *   link.readMany(0x12, [0x4402, 0x586F])        // several identifiers in one request: 62 44 02 <data> 58 6F <data>
 *   new DidReader(link, { ecu: 0x12 })           // kit/dids.js works on top of it (physical())
 *   link.cancel()                                // drop what is still queued (page left)
 */
const { Diag, hex, NRC, ALL } = require('./diag');

const READ = Object.freeze({ 0x22: 'ReadDataByIdentifier', 0x01: 'OBD current data', 0x06: 'OBD on-board monitoring results', 0x09: 'OBD vehicle information' });
const MAX_DIDS = 8;                   // identifiers in one 22 request
const RETRY_MIN_MS = 2000;            // a held unit: the first probe after this long
const RETRY_MAX_MS = 16000;           // and the gap doubles up to this
const REFUSED_MS = 30000;             // an identifier refused as out of range: not asked again for this long
// refusals in a row of its own single reads before an identifier rests: a refusal names no identifier and every app
// sees every reply, so one may be another app's (F244)
const REFUSE_STRIKES = 3;
const ENGINE_RUN_RPM = 400;           // engine(rpm): at or above this the engine runs (kit/runtime/car.js reads lower as stopped)
const TRIAL_REPLIES = 40;             // two lanes (opts.lanes 2): overlapped replies before the trial counts as proven
const DISCOVER = Object.freeze([0xF1, 0x50]);
const LINKS = new WeakMap();          // ReadOnlyDiag -> its Diag, out of reach of the app

const byte = (b) => Number.isInteger(b) && b >= 0 && b <= 0xFF;
const show = (n) => (Number.isInteger(n) ? hex(n) : String(n));

/** Throws unless the request only reads (see the top of this file). Exported for the tests. */
function check(target, sid, data, functional) {
    if (!Array.isArray(data) || !data.every(byte)) throw new Error('read-only: bad request bytes');
    if (!byte(sid) || !READ[sid]) throw new Error('read-only: service ' + show(sid) + ' is not allowed');
    if (!byte(target)) throw new Error('read-only: bad address ' + show(target));
    if (sid === 0x22 && (data.length < 2 || data.length > 2 * MAX_DIDS || data.length % 2)) throw new Error('read-only: 22 takes 1 to ' + MAX_DIDS + ' identifiers');
    if (sid !== 0x22 && data.length !== 1) throw new Error('read-only: ' + show(sid) + ' takes exactly one PID');
    if (functional !== (target === ALL)) throw new Error('read-only: 0xDF only as a functional request');
    if (functional && !(sid === 0x22 && data[0] === DISCOVER[0] && data[1] === DISCOVER[1])) {
        throw new Error('read-only: only 22 F1 50 may go to all units');
    }
}

/** ms on a steady clock: pacing on the wall clock stalled every read for as long as a clock set back went back (F306). */
function steady() { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; }

class ReadOnlyDiag {
    constructor(signals, log, opts) {
        const diag = new Diag(signals, log);
        diag.quiet = true;            // polling: the requests aren't logged one by one
        // the transport is busy now and then (other apps and BMW's own services use it too): try again
        // soon (100, 200, 300, 400 ms) instead of after seconds, and count it rather than log each one
        diag.busyMs = (opts && opts.busyMs) || 100;
        diag.busyLog = false;
        LINKS.set(this, diag);
        this.log = log;
        this.gapMs = (opts && opts.gapMs) || 25;
        this.silentAfter = (opts && opts.silentAfter) || 5;
        this.misses = {};             // address -> requests in a row without an answer
        this.retry = {};              // address -> { at, gap }: when a held unit may be probed next (this.now())
        this.refused = {};            // 'address:DID' -> { until, uds }: refused as out of range, given back until then
        this.stats = { sent: 0, replies: 0, missed: 0, silent: 0, blocked: 0, ms: 0, timed: 0 };
        this.jobs = [];               // requests waiting their turn: { fn, gen, target, resolve, reject, overlap }
        this.running = new Set();     // requests on the link now (one, or two in the trial)
        this.waking = null;           // the timer that starts the next request once the gap has passed
        this.now = (opts && opts.now) || steady;   // the clock the pacing goes by, never the wall clock
        this.next = 0;                // the earliest time (this.now()) the next request may go
        this.gen = 0;                 // cancel() counts it up: older queued requests are dropped
        this.answered = {};           // address -> true: the unit answered at least once (the trial's guard)
        // the two lane trial (opts.lanes 2, see the top of this file): state 'trial', 'proven' after TRIAL_REPLIES
        // overlapped replies, 'off' until restart; replies = overlapped replies so far; why = what ended it
        this.trial = { lanes: opts && opts.lanes === 2 ? 2 : 1, state: opts && opts.lanes === 2 ? 'trial' : 'off', replies: 0, why: '' };
        // a transport rejection or error names no request: with two out it may end both, so the trial ends
        const shared = (what) => () => { if (this.running.size > 1) this.endTrial('the transport ' + what + ' with two requests out'); };
        if (typeof diag.on === 'function') { diag.on('tasReject', shared('refused a request')); diag.on('tasError', shared('reported an error')); }
        // units that went quiet with the car are asked again once it is in use
        diag.sleep.onWake(() => this.wake());
    }

    async init() { await LINKS.get(this).init(); return this; }
    get ready() { return !!LINKS.get(this).p; }
    get available() { return LINKS.get(this).available; }
    get error() { return LINKS.get(this).error; }
    /** how often the transport said busy so far */
    get busy() { return LINKS.get(this).busy; }

    /** Has this unit stopped answering? (held back: one probe now and then, see the top of this file) */
    silent(target) { return (this.misses[target] || 0) >= this.silentAfter; }
    wake(target) {
        if (target === undefined) { this.misses = {}; this.retry = {}; this.refused = {}; return; }
        delete this.misses[target];
        if (this.retry) delete this.retry[target];
        const r = this.refused || {};
        Object.keys(r).forEach((k) => { if (k.split(':')[0] === String(target)) delete r[k]; });
    }

    /**
     * The engine speed, as the app gets it (Car's rpm): when the engine starts (from below ENGINE_RUN_RPM to above
     * it) every held unit is probed at its next read, with the gap back at its start, since units that slept with the
     * engine off often answer once it runs (I365). The misses stay: a unit that is still quiet stays held.
     */
    engine(rpm) {
        if (typeof rpm !== 'number' || !isFinite(rpm)) return;
        const runs = rpm >= ENGINE_RUN_RPM, was = this.runs;
        this.runs = runs;
        if (!runs || was !== false) return;
        const t = this.now();
        Object.keys(this.misses).forEach((k) => { if (this.silent(Number(k))) this.retry[k] = { at: t, gap: RETRY_MIN_MS / 2 }; });
    }

    /** A held unit: may a probe go now? Sets the next one (the gap doubles up to RETRY_MAX_MS). */
    probeDue(target) {
        const r = this.retry[target] || (this.retry[target] = { at: 0, gap: 0 }), t = this.now();
        if (!r.at) { r.gap = RETRY_MIN_MS; r.at = t + r.gap; return false; }
        if (t < r.at) return false;
        r.gap = Math.min(RETRY_MAX_MS, r.gap * 2);
        r.at = t + r.gap;
        return true;
    }

    /** Drop every request still waiting in the queue: they resolve with undefined (not sent), not null. */
    cancel() {
        this.gen++;
        const dropped = this.jobs.splice(0);
        if (this.waking) { clearTimeout(this.waking); this.waking = null; }
        dropped.forEach((j) => j.resolve(undefined));
        this.pump();
    }

    /** Physical request (kit/dids.js calls this): the unit's reply bytes, or null. */
    physical(target, sid, data, timeoutMs, accept) {
        const d = Array.isArray(data) ? data.slice() : data;          // checked = sent: no change after the check
        try { check(target, sid, d, false); } catch (e) { return this.blocked(e); }
        if (this.silent(target) && !this.probeDue(target)) return Promise.resolve(null);
        return this.queue(async (job) => {
            const diag = LINKS.get(this);
            // parked and left: not sent, and no miss of the unit's
            if (diag.sleep.held()) { diag.sleep.skip(); return null; }
            this.stats.sent++;
            const t0 = this.now(), busy0 = diag.busy;
            const uds = await diag.physical(target, sid, d, timeoutMs || 1500, accept);
            if (uds) { this.stats.ms += this.now() - t0; this.stats.timed++; }
            if (job.overlap) {
                if (diag.busy > busy0) this.endTrial('the link said busy with two requests out');
                else if (!uds && this.answered[target]) this.endTrial('unit ' + hex(target) + ', which had answered, gave no answer with two requests out');
                else if (uds && this.trial.state === 'trial' && ++this.trial.replies >= TRIAL_REPLIES) {
                    this.trial.state = 'proven';
                    this.log.info('two lane reads: ' + TRIAL_REPLIES + ' overlapped replies, kept on');
                } else if (uds && this.trial.state === 'proven') this.trial.replies++;
            }
            if (uds) this.answered[target] = true;
            if (!uds) {
                this.stats.missed++;
                this.misses[target] = (this.misses[target] || 0) + 1;
                if (this.misses[target] === this.silentAfter) { this.stats.silent++; this.log.info('unit ' + hex(target) + ': no answer ' + this.silentAfter + ' times in a row - held back, probed now and then'); }
                return null;
            }
            this.misses[target] = 0;
            delete this.retry[target];
            this.stats.replies++;
            if (uds[0] === 0x7F && uds[2] === 0x21) this.next = Math.max(this.next, this.now() + 1000);      // busy: give it a second
            return uds;
        }, target);
    }

    /** One identifier from one unit: its reply (positive 62 or refusal 7F 22), or null. */
    read(target, did, timeoutMs) {
        const key = target + ':' + did, r = this.refused[key];
        if (r && r.until && this.now() < r.until) return Promise.resolve(r.uds.slice());
        // a rest that ran out: asked again, and one more refusal rests it again at once
        if (r && r.until) { r.until = 0; r.n = REFUSE_STRIKES - 1; }
        return this.readMany(target, [did], timeoutMs).then((uds) => {
            if (uds && uds[0] === 0x7F && uds[2] === 0x31) {
                const was = this.refused[key], n = (was ? was.n : 0) + 1;
                this.refused[key] = { n, until: n >= REFUSE_STRIKES ? this.now() + REFUSED_MS : 0, uds: uds.slice() };
            } else if (uds && uds[0] !== 0x7F) delete this.refused[key];
            return uds;
        });
    }

    /**
     * Several identifiers in one request (at most MAX_DIDS): the reply has each answered one with its
     * data, in turn (62 <DID> <data> <DID> <data> ...; kit/sgbd.js split() takes it apart), or a refusal.
     */
    readMany(target, dids, timeoutMs) {
        const data = [];
        dids.forEach((did) => data.push((did >> 8) & 0xFF, did & 0xFF));
        return this.physical(target, 0x22, data, timeoutMs,
            (u) => (u[0] === 0x62 && dids.indexOf((u[1] << 8) | u[2]) >= 0) || (u[0] === 0x7F && u[1] === 0x22));
    }

    /**
     * 22 F1 50 to all units: Map(address -> SGBD index as 6 hex digits, '' when the unit refused).
     * Replies come in until none arrived for idleMs (diag.js functional()).
     */
    discover(opts) {
        const d = DISCOVER.slice();
        try { check(ALL, 0x22, d, true); } catch (e) { return this.blocked(e); }
        return this.queue(async () => {
            this.stats.sent++;
            const replies = await LINKS.get(this).functional(0x22, d, Object.assign({ idleMs: 3000, maxMs: 15000 }, opts));
            const out = new Map();
            replies.forEach((u, addr) => {
                out.set(addr, u[0] === 0x62 && u[1] === 0xF1 && u[2] === 0x50 && u.length >= 6 ? hex(((u[3] << 16) | (u[4] << 8) | u[5]) >>> 0, 6) : '');
            });
            this.stats.replies += out.size;
            return out;
        }, ALL);
    }

    blocked(e) {
        this.stats.blocked++;
        this.log.error('blocked a diagnostic request: ' + e.message);
        return Promise.reject(e);
    }

    /** How many requests may be on the link at once now: 2 only while the two lane trial runs and was not ended. */
    lanesNow() { return this.trial.lanes === 2 && this.trial.state !== 'off' ? 2 : 1; }

    /** Ends the two lane trial until the app starts again (one request at a time from then on). */
    endTrial(why) {
        const tr = this.trial;
        if (tr.lanes !== 2 || tr.state === 'off') return;
        tr.state = 'off'; tr.why = why;
        this.log.info('two lane reads off until restart: ' + why + ' (' + tr.replies + ' overlapped replies before)');
    }

    /**
     * Run fn(job) after the requests before it, at least gapMs after the last one ended (and after the last one
     * started). One lane: strictly in turn. Two lanes (the trial): a second request may go while one is out, never to
     * the same unit and never beside the scan of all units; each unit's requests keep their order.
     */
    queue(fn, target) {
        return new Promise((resolve, reject) => {
            this.jobs.push({ fn, gen: this.gen, target, resolve, reject, overlap: false });
            this.pump();
        });
    }

    pump(waited) {
        if (this.waking) return;
        while (this.running.size < this.lanesNow() && this.jobs.length) {
            let i = 0;
            if (this.running.size) {
                const busy = new Set(Array.from(this.running, (j) => j.target));
                i = -1;
                for (let k = 0; k < this.jobs.length; k++) {
                    const t = this.jobs[k].target;
                    if (t === ALL || busy.has(ALL)) break;           // the scan of all units goes alone, in its turn
                    if (!busy.has(t)) { i = k; break; }
                }
                if (i < 0) return;
            }
            // the wait is taken once: a clock that stands still (tests) or a gap that moved meanwhile never stalls it
            const wait = waited ? 0 : this.next - this.now();
            if (wait > 0) { this.waking = setTimeout(() => { this.waking = null; this.pump(true); }, wait); return; }
            waited = false;
            this.start(this.jobs.splice(i, 1)[0]);
        }
    }

    start(job) {
        if (this.running.size) { job.overlap = true; this.running.forEach((j) => { j.overlap = true; }); }
        this.running.add(job);
        this.next = Math.max(this.next, this.now() + this.gapMs);
        const end = () => {
            this.running.delete(job);
            this.next = Math.max(this.next, this.now() + this.gapMs);
            this.pump();
        };
        Promise.resolve().then(() => job.fn(job)).then((v) => { end(); job.resolve(v); }, (e) => { end(); job.reject(e); });
    }
}

module.exports = { ReadOnlyDiag, check, READ, NRC, MAX_DIDS, RETRY_MIN_MS, RETRY_MAX_MS, REFUSED_MS, REFUSE_STRIKES, ENGINE_RUN_RPM, TRIAL_REPLIES };

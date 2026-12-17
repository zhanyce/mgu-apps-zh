// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * reads.js - the one way a Paget96 Garage app reads identifiers (UDS 22) from the car's units (F110).
 *
 * One request per identifier is slow and costs the head unit's CPU: a page of 30 engine values took 30 requests, each
 * waiting its turn, and a missed one showed a dash. The car's units answer several identifiers in one request
 * (62 <id> <data> <id> <data> ...), but the reply carries no lengths, so it can be taken apart only once each
 * identifier's length is known. So the Reader:
 *
 *   - reads an identifier it has not seen on its own first, and keeps the length of its reply (62 <id> <data>);
 *   - then asks up to MAX_IDS (8, the kit's limit) known identifiers of one unit in one request, and splits the reply;
 *   - a unit that refuses several in one request (MULTI_FAILS times in a row, never once accepted) is read one
 *     identifier at a time;
 *   - a shared request that gets no answer is asked again one by one in the same round; a unit that keeps ignoring
 *     shared requests while it answers single ones is read one identifier at a time (F111);
 *   - an identifier a unit leaves out of a shared reply is read on its own again (twice left out: always on its own);
 *   - a length once known holds against a longer reply to a read of its own, a shorter one sets it, and a shared reply
 *     that does not split cleanly reads the identifier taken last on its own again (F360: another reader's shared reply
 *     that starts with our identifier looks like our answer, and taught a wrong length);
 *   - an identifier the unit refuses (7F 22 31) REFUSE_CONFIRM times in a row, each on its own, is kept as refused and
 *     asked again only every refuseMs; until then it is asked again at once and a read() waits for it (F111: every app
 *     on the head unit sees every unit's replies, and a refusal names no identifier, so one refusal can be another
 *     app's; taken as ours it hid values the car has as "not on this car");
 *   - units take turns, one request at a time, a small gap between two, each unit's round at most every periodMs;
 *   - a unit that stops answering is held back (1 s, doubling up to 8 s) and woken in the kit before it is tried again;
 *   - an identifier asked on its own that gets no answer SILENT_MISSES times in a row while the unit answers the others
 *     is left out for SILENT_MS, then tried once (F349: else it costs the whole timeout in every round);
 *   - nothing is asked that no page wants: no wants and no read() waiting, no requests;
 *   - a shared request the unit refuses or leaves unanswered makes the unit's next ones smaller: 6, then 3, then 1
 *     identifier at a time, and big again after STEP_BACK_MS (2 min) (T451, I398);
 *   - the open tab's need is read at full rate and every other need every BACKGROUND_MS (8 s) once focus() names it, and
 *     a want may ask its own pace (everyMs) (T451);
 *   - a slow link stretches every period in proportion: requests that take longer than NORMAL_MS on average make the
 *     rounds that much further apart, at most MAX_STRETCH times (T451).
 * Values the car pushes on its own (lib/bus.js) never come through here.
 *
 *   const Reads = require('./garage_reads');
 *   const r = new Reads.Reader(link, opts);  link: { read(unit, id, ms), readMany(unit, ids, ms), wake(unit)?, cancel()? }
 *                                            (a kit ReadOnlyDiag, or an app's own link that passes reads through)
 *   r.want(key, unit, ids, o)    what one page or check needs, kept read in turn until want(key, unit, []) or drop(key);
 *                                o.everyMs: read it only that often (0 or none: every round)
 *   r.drop(key)                  that need is gone
 *   r.focus(key)                 the open tab's need: read at full rate, every other need every BACKGROUND_MS unless it
 *                                asked its own pace; focus(null) reads them all at full rate again
 *   r.stretch()                  how much a slow link stretches the periods now (1 to MAX_STRETCH)
 *   r.read(unit, ids)            one round now: Promise of { id: reply } (62 <id> <data>, a refusal 7F 22 .., or null)
 *   r.get(unit, id)              the last value: { reply, bytes, at, age, old } until it is gone (lib/live.js), or null
 *   r.refused(unit, id)          the unit said it has no such identifier
 *   r.none(unit, id)             the same, and the refusal says this car has no such value (see Reads.none)
 *   Reads.none(reply)            the reply says this car has no such value, not "busy" or "not now" (engine off)
 *   r.stop()                     every need dropped, every read() answered with what it has
 *
 * opts: { units: a lib/live.js Units (shared with the app, so its quiet-unit words stay right), onAsked(unit, t, ms,
 * reply, ids) for every request, gapMs (default 30), periodMs (default 250), timeoutMs (default 1500), refuseMs
 * (default 30000), oldMs and goneMs (lib/live.js Values), now() and sleep(ms) for the tests }. Node 8.
 */
const Live = (function () { try { return require('./garage_live'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('./live'); } })();

const MAX_IDS = 8;                    // identifiers in one 22 request (kit/runtime/readonly-diag.js MAX_DIDS)
const GAP_MS = 30;
const PERIOD_MS = 250;
const TIMEOUT_MS = 1500;
const REFUSE_MS = 30000;
const REFUSE_CONFIRM = 3;             // refusals in a row before an identifier counts as refused (F111)
const MULTI_FAILS = 3;                // shared requests refused in a row before a unit is read one at a time
const HOLD_MS = 1000, HOLD_MAX_MS = 8000, MISSES_TO_HOLD = 3;
const SILENT_MISSES = 2, SILENT_MS = 30000;     // an identifier the unit does not answer while it answers others (F349)
/** Ignored shared requests in a row (single ones answered) before a unit is read one at a time: never worked, worked before. */
const IGNORES = 2, IGNORES_AFTER_OK = 4;
/** A shared request refused or not answered: the next ones this many identifiers, step by step; big again after STEP_BACK_MS. */
const STEPS = [6, 3, 1], STEP_BACK_MS = 120000;
/** A need that is not the open tab's, once focus() names one (I398: the rest every 8 s). */
const BACKGROUND_MS = 8000;
/** A request answered in NORMAL_MS on average is a normal link; slower ones stretch the periods, at most MAX_STRETCH times. */
const NORMAL_MS = 150, MAX_STRETCH = 4, LINK_EMA = 0.2;
/** The refusals that say "this unit has no such value" (service or identifier not supported), not "not now". */
const NONE_NRC = [0x11, 0x12, 0x31];
/** The refusals that say "not now": busy, still working, no reply from the unit behind the gateway. */
const BUSY_NRC = [0x21, 0x25, 0x78];
/** The refusals that say "not several in one request" (length, out of range, too long, not supported this way). */
const MULTI_NRC = [0x12, 0x13, 0x14, 0x31];
/** Of those, the ones that say "too many at once": wrong length, reply too long (STEPS). */
const SIZE_NRC = [0x13, 0x14];

const isArr = (x) => Array.isArray(x) && x.length > 0;
const keyOf = (unit, id) => unit + ':' + id;

class Reader {
    constructor(link, opts) {
        const o = opts || {};
        this.link = link;
        this.o = o;
        this.now = o.now || Date.now;
        this.sleep = o.sleep || ((ms) => new Promise((res) => setTimeout(res, ms)));
        this.gapMs = o.gapMs != null ? o.gapMs : GAP_MS;
        this.periodMs = o.periodMs != null ? o.periodMs : PERIOD_MS;
        this.timeoutMs = o.timeoutMs || TIMEOUT_MS;
        this.refuseMs = o.refuseMs || REFUSE_MS;
        this.units = o.units || new Live.Units();
        this.vals = new Live.Values({ oldMs: o.oldMs, goneMs: o.goneMs });
        this.wants = {};              // key -> { unit, ids, everyMs, due, round }
        this.focused = null;          // the open tab's want key (focus)
        this.linkMs = null;           // answered requests' time, averaged (stretch)
        this.waiting = [];            // read() calls: { unit, left: { id: true }, n, out, done }
        this.u = {};                  // unit -> what is known about it (_of)
        this.replies = {};            // 'unit:id' -> the last reply (62 <id> <data>)
        this.turn = 0;
        this.running = false;
        this.gen = 0;
        this.stats = { requests: 0, ids: 0, multi: 0 };
        this.timing = {};             // unit -> { ok, refused, silent, ms, max, maxIds } (_time)
        Reader.all.push(this);
        if (Reader.all.length > 8) Reader.all.shift();
    }

    _of(unit) {
        return this.u[unit] || (this.u[unit] = {
            len: {},          // id -> data length learned from a reply of its own
            refused: {},      // id -> { t, reply }
            refusals: {},     // id -> refusals in a row, not yet REFUSE_CONFIRM
            leftOut: {},      // id -> times a shared reply left it out
            silent: {},       // id -> { n: misses in a row on its own while the unit answered others, until: left out till then }
            single: {},       // id -> ask it on its own in this round
            multi: null,      // true once a shared request worked, false when the unit takes one at a time
            multiFails: 0,
            ignored: false,   // the last shared request got no answer; a single answer after it says why
            ignores: 0,       // shared requests in a row without an answer while single ones were answered
            round: [],        // ids still to ask in this round
            next: 0,          // the earliest start of the next round
            misses: 0, hold: 0, holdMs: HOLD_MS,
            size: MAX_IDS,    // identifiers in one shared request now (STEPS after a failed one)
            sizeAt: 0,        // when it last got smaller
            roundNo: 0,       // counts this unit's rounds; a slow need asked in the current one stays in it
        });
    }

    /* ---------- what is wanted ---------- */

    want(key, unit, ids, opts) {
        const list = (ids || []).filter((x, i, a) => Number.isInteger(x) && a.indexOf(x) === i);
        if (!list.length) { delete this.wants[key]; return; }
        const old = this.wants[key], every = opts && opts.everyMs > 0 ? opts.everyMs : 0;
        // the same need again keeps its place in time, so a page that says what it wants on every redraw is not read sooner
        const keep = old && old.unit === unit;
        this.wants[key] = { unit: unit, ids: list, everyMs: every, due: keep ? old.due : 0, round: keep ? old.round : -1 };
        this._kick();
    }
    drop(key) { delete this.wants[key]; }
    /** The open tab's need is read at full rate, the others every BACKGROUND_MS (or their own everyMs); null: all at full rate. */
    focus(key) {
        if (this.focused === (key == null ? null : key)) return;
        this.focused = key == null ? null : key;
        // the tab just opened is read at once
        const w = this.focused !== null && this.wants[this.focused];
        if (w) { w.due = 0; this._kick(); }
    }
    /** How often a need is read: 0 every round, else every that many ms (before the slow link stretch). */
    _every(key) {
        const w = this.wants[key];
        if (w.everyMs) return w.everyMs;
        return this.focused !== null && key !== this.focused ? BACKGROUND_MS : 0;
    }
    /** How much a slow link stretches every period: answered requests' average time over NORMAL_MS, 1 to MAX_STRETCH. */
    stretch() {
        if (this.linkMs == null || this.linkMs <= NORMAL_MS) return 1;
        return Math.min(MAX_STRETCH, this.linkMs / NORMAL_MS);
    }

    /** One round of these ids now (asked first, shared requests where the lengths are known). */
    read(unit, ids) {
        const list = (ids || []).filter((x, i, a) => Number.isInteger(x) && a.indexOf(x) === i);
        const out = {};
        if (!list.length) return Promise.resolve(out);
        const s = this._of(unit), t = this.now();
        return new Promise((resolve) => {
            const w = { unit: unit, left: {}, n: 0, out: out, done: resolve };
            list.forEach((id) => {
                const rf = s.refused[id];
                if (rf && t - rf.t < this.refuseMs) { out[id] = rf.reply; return; }
                out[id] = null;
                w.left[id] = true; w.n++;
            });
            if (!w.n) { resolve(out); return; }
            this.waiting.push(w);
            // asked first: to the front of this unit's round
            const front = list.filter((id) => w.left[id]);
            s.round = front.concat(s.round.filter((id) => front.indexOf(id) < 0));
            this._kick();
        });
    }

    get(unit, id) {
        const k = keyOf(unit, id), t = this.now(), st = this.vals.state(k, t);
        if (st !== 'fresh' && st !== 'old') return null;
        const r = this.replies[k];
        return { reply: r, bytes: r.slice(3), at: t - this.vals.age(k, t), age: this.vals.age(k, t), old: st === 'old' };
    }
    refused(unit, id) { const s = this.u[unit]; return !!(s && s.refused[id]); }
    none(unit, id) { return this.refused(unit, id) && none(this.u[unit].refused[id].reply); }

    stop() {
        this.wants = {};
        this.gen++;
        this.running = false;
        const w = this.waiting; this.waiting = [];
        w.forEach((x) => x.done(x.out));
        Object.keys(this.u).forEach((k) => { this.u[k].round = []; this.u[k].single = {}; });
    }

    /* ---------- the loop ---------- */

    /** The ids of a unit to read now: full rate needs, slow ones that are due or already in this round, waiting read()s. */
    _wanted(unit, t) {
        const out = [], s = this._of(unit);
        Object.keys(this.wants).forEach((k) => {
            const w = this.wants[k];
            if (w.unit !== unit) return;
            if (this._every(k) && t < w.due && w.round !== s.roundNo) return;
            w.ids.forEach((id) => { if (out.indexOf(id) < 0) out.push(id); });
        });
        this.waiting.forEach((w) => { if (w.unit === unit) Object.keys(w.left).forEach((id) => { id = Number(id); if (out.indexOf(id) < 0) out.push(id); }); });
        return out;
    }
    _unitList() {
        const out = [];
        Object.keys(this.wants).forEach((k) => { if (out.indexOf(this.wants[k].unit) < 0) out.push(this.wants[k].unit); });
        this.waiting.forEach((w) => { if (out.indexOf(w.unit) < 0) out.push(w.unit); });
        return out.sort((a, b) => a - b);
    }
    _needed(unit) { return Object.keys(this.wants).some((k) => this.wants[k].unit === unit); }
    /** The time until the next slow need of a unit is due (Infinity when it has none). */
    _slowWait(unit, t) {
        let w = Infinity;
        Object.keys(this.wants).forEach((k) => { const x = this.wants[k]; if (x.unit === unit && this._every(k)) w = Math.min(w, Math.max(1, x.due - t)); });
        return w;
    }
    /** A new round of a unit: the slow needs that are due join it and are next due one (stretched) period later. */
    _newRound(unit, s, t) {
        s.roundNo++;
        const k = this.stretch();
        Object.keys(this.wants).forEach((key) => {
            const w = this.wants[key], every = w.unit === unit && this._every(key);
            if (!every || t < w.due) return;
            w.round = s.roundNo;
            w.due = t + every * k;
        });
        s.next = t + this.periodMs * k;
    }
    _pending(unit) { return this.waiting.some((w) => w.unit === unit); }

    /** A read() answer for one id (reply, or null when none came). */
    _cover(unit, id, reply) {
        this.waiting = this.waiting.filter((w) => {
            if (w.unit !== unit || !w.left[id]) return true;
            delete w.left[id]; w.n--;
            w.out[id] = reply;
            if (w.n > 0) return true;
            w.done(w.out);
            return false;
        });
    }
    /** Every read() of a unit that cannot be asked now gets what it has. */
    _release(unit) {
        this.waiting = this.waiting.filter((w) => { if (w.unit !== unit) return true; w.done(w.out); return false; });
    }

    _kick() {
        if (this.running) return;
        this.running = true;
        const gen = this.gen;
        // a loop that throws (a link's wake, say) answers every waiting read() with what it has, or a page
        // waiting on one would wait forever (F249); the next want() or read() starts the loop again
        Promise.resolve().then(() => this._loop(gen)).catch(() => {
            if (gen !== this.gen) return;
            this.running = false;
            const w = this.waiting; this.waiting = [];
            w.forEach((x) => x.done(x.out));
        });
    }

    async _loop(gen) {
        while (gen === this.gen) {
            const job = this._next();
            if (!job) break;
            if (job.wait) { await this.sleep(Math.min(job.wait, 250)); continue; }
            await this._ask(job.unit, job.ids, gen);
            if (gen !== this.gen) return;
            if (this.gapMs) await this.sleep(this.gapMs);
        }
        if (gen === this.gen) this.running = false;
    }

    /** The next request: { unit, ids }, { wait: ms } until a round may start, or null when nothing is wanted. */
    _next() {
        const units = this._unitList();
        if (!units.length) return null;
        const t = this.now();
        let wait = Infinity;
        for (let n = 0; n < units.length; n++) {
            const unit = units[(this.turn + n) % units.length], s = this._of(unit);
            const wanted = this._wanted(unit, t);
            if (!wanted.length) { wait = Math.min(wait, this._slowWait(unit, t)); continue; }
            if (s.hold > t) { this._release(unit); wait = Math.min(wait, s.hold - t); continue; }
            const quiet = this.units.quiet(unit, t);
            if (quiet && !this.units.due(unit, t)) { this._release(unit); wait = Math.min(wait, this.units.reaskMs); continue; }
            // what is no longer wanted leaves the round; refused ones wait for refuseMs
            s.round = s.round.filter((id) => wanted.indexOf(id) >= 0 && !this._stillRefused(s, unit, id, t) && !this._stillSilent(s, unit, id, t));
            if (!s.round.length) {
                if (!this._pending(unit) && t < s.next) { wait = Math.min(wait, s.next - t); continue; }
                this._newRound(unit, s, t);
                s.round = this._wanted(unit, t).filter((id) => !this._stillRefused(s, unit, id, t) && !this._stillSilent(s, unit, id, t));
                // every need refused for now: look again later, or they would never be asked again
                if (!s.round.length) { if (this._needed(unit)) wait = Math.min(wait, this.periodMs || 250); continue; }
            }
            if (quiet || s.misses) { if (this.link.wake) this.link.wake(unit); }
            this.turn = (this.turn + n + 1) % units.length;
            // a unit that went quiet is tried with one identifier, the request every unit answers
            if (quiet || s.misses >= MISSES_TO_HOLD) { const id = s.round.shift(); delete s.single[id]; return { unit: unit, ids: [id] }; }
            return { unit: unit, ids: this._take(s) };
        }
        return wait < Infinity ? { wait: wait } : null;
    }
    /** A refused id still inside refuseMs: its read() gets the refusal, and it is not asked. */
    _stillRefused(s, unit, id, t) {
        const rf = s.refused[id];
        if (!rf || t - rf.t >= this.refuseMs) return false;
        this._cover(unit, id, rf.reply);
        return true;
    }
    /** An identifier the unit does not answer, still inside SILENT_MS: its read() gets null, and it is not asked. */
    _stillSilent(s, unit, id, t) {
        const q = s.silent[id];
        if (!q || !(q.until > t)) return false;
        this._cover(unit, id, null);
        return true;
    }
    _batchable(s, id) { return s.multi !== false && s.len[id] != null && !s.single[id] && (s.leftOut[id] || 0) < 2; }
    /** The next request from the round: up to MAX_IDS known ids together, or one on its own. */
    _take(s) {
        const first = s.round[0];
        if (!this._batchable(s, first)) { s.round.shift(); delete s.single[first]; return [first]; }
        if (s.size < MAX_IDS && this.now() - s.sizeAt >= STEP_BACK_MS) s.size = MAX_IDS;     // big again after 2 min
        const ids = [], max = Math.min(MAX_IDS, s.size);
        s.round = s.round.filter((id) => { if (ids.length < max && this._batchable(s, id)) { ids.push(id); return false; } return true; });
        return ids;
    }

    async _ask(unit, ids, gen) {
        const s = this._of(unit), t0 = this.now();
        let r;
        try { r = ids.length === 1 ? await this.link.read(unit, ids[0], this.timeoutMs) : await this.link.readMany(unit, ids, this.timeoutMs); } catch (e) { r = null; }
        if (gen !== this.gen) return;
        if (r === undefined) { ids.forEach((id) => this._cover(unit, id, null)); return; }       // dropped before it went (cancel)
        const t = this.now();
        this.stats.requests++; this.stats.ids += ids.length; if (ids.length > 1) this.stats.multi++;
        this._time(unit, ids, t - t0, r);
        this.units.asked(unit, t, r);
        if (this.o.onAsked) { try { this.o.onAsked(unit, t, t - t0, r, ids); } catch (e) { /* the app's own trouble */ } }
        if (!isArr(r)) {
            s.misses++;
            if (s.misses >= MISSES_TO_HOLD) { s.hold = t + s.holdMs; s.holdMs = Math.min(HOLD_MAX_MS, s.holdMs * 2); }
            // several at once without an answer: each on its own in this round, the unit may only ignore shared requests,
            // and after a second one in a row (one can be a lost frame) the next shared ones smaller
            if (ids.length > 1) { s.ignored = true; if (s.ignores >= 1) this._smaller(s, ids.length, t); this._again(s, ids); return; }
            // the unit answered the request before this one (misses back to 1): only this identifier is silent
            if (s.misses === 1) {
                const q = s.silent[ids[0]] || (s.silent[ids[0]] = { n: 0, until: 0 });
                if (++q.n >= SILENT_MISSES) q.until = t + SILENT_MS;
            }
            this._cover(unit, ids[0], null);
            return;
        }
        if (ids.length > 1) { s.ignored = false; s.ignores = 0; } else if (s.ignored) {
            s.ignored = false;
            if (++s.ignores >= (s.multi === true ? IGNORES_AFTER_OK : IGNORES)) s.multi = false;
        }
        s.misses = 0; s.holdMs = HOLD_MS; s.hold = 0;
        // a slow link stretches the periods (stretch): answered requests' time, averaged
        const ms = Math.max(0, t - t0);
        this.linkMs = this.linkMs == null ? ms : this.linkMs + (ms - this.linkMs) * LINK_EMA;
        if (ids.length === 1) { delete s.silent[ids[0]]; return this._one(unit, s, ids[0], r, t); }
        if (r[0] === 0x7F) {
            if (MULTI_NRC.indexOf(r[2]) >= 0) {
                // "wrong length" or "reply too long": fewer identifiers may fit; "not supported" may be one identifier of them
                if (SIZE_NRC.indexOf(r[2]) >= 0) this._smaller(s, ids.length, t);
                if (s.multi !== true && ++s.multiFails >= MULTI_FAILS) s.multi = false;
            }
            this._again(s, ids);
            return;
        }
        const cut = splitAt(r, s.len, ids), got = cut.out;
        if (Object.keys(got).length) { s.multi = true; s.multiFails = 0; }
        // The id taken last has a wrong length when bytes are left over, or when its data holds the start of an asked id
        // the split did not find (learned from another reader's shared reply, F360): its data is not kept, and it is read
        // on its own again in this round, which sets the length right (_one). That is no "left out" of the unit's.
        let suspect = null;
        if (cut.last !== null && (!cut.whole || ids.some((id) => !got[id] && holds(got[cut.last], id)))) { suspect = cut.last; delete got[suspect]; }
        const missed = [];
        ids.forEach((id) => {
            if (id === suspect) missed.push(id);
            else if (got[id]) { s.leftOut[id] = 0; delete s.silent[id]; this._put(unit, id, got[id], t); this._cover(unit, id, this.replies[keyOf(unit, id)]); }
            else { s.leftOut[id] = (s.leftOut[id] || 0) + 1; missed.push(id); }
        });
        this._again(s, missed);
    }
    /** A shared request of n failed: the unit's next shared requests take the next smaller step (6, 3, 1). */
    _smaller(s, n, t) {
        const from = Math.min(s.size, n);
        let to = 1;
        for (let i = 0; i < STEPS.length; i++) if (STEPS[i] < from) { to = STEPS[i]; break; }
        s.size = to;
        s.sizeAt = t;
    }
    /** These ids again in this round, each on its own (the shared request did not give them). */
    _again(s, ids) {
        ids.forEach((id) => { s.single[id] = true; });
        s.round = ids.concat(s.round.filter((id) => ids.indexOf(id) < 0));
    }
    _one(unit, s, id, r, t) {
        if (r[0] === 0x62 && ((r[1] << 8) | r[2]) === id && r.length >= 4) {
            // Every app hears every reply, and a reply to our id alone cannot be told from another reader's shared reply
            // that starts with the same id (62 <id> <data> <other id> <data>, F360). So a known length holds against a
            // longer reply (the rest is someone else's), and a shorter reply is the true length.
            const n = r.length - 3, known = s.len[id];
            if (known == null || n < known) s.len[id] = n;
            delete s.refused[id]; delete s.refusals[id];
            this._put(unit, id, r.slice(3, 3 + s.len[id]), t);
            this._cover(unit, id, this.replies[keyOf(unit, id)]);
            return;
        }
        // busy (21), still working (78) and no reply from the unit behind the gateway (25: another tester on the
        // port, F343) are "not now", never a refusal
        if (r[0] === 0x7F && BUSY_NRC.indexOf(r[2]) < 0) {
            // a refusal counts only REFUSE_CONFIRM times in a row (it may be another app's): until then asked again at once
            const n = s.refusals[id] = (s.refusals[id] || 0) + 1;
            if (n < REFUSE_CONFIRM) { this._again(s, [id]); return; }
            s.refused[id] = { t: t, reply: r.slice() };
            this._cover(unit, id, r.slice());
            return;
        }
        this._cover(unit, id, null);
    }
    /**
     * Each unit's answers for the app's report (lib/report.js readsLine, owner 2026-12-15: what is slow, what fails):
     * requests answered, refused (7F), not answered, the time they took (sum, worst) and the identifier asked in the
     * slowest one.
     */
    _time(unit, ids, ms, r) {
        const st = this.timing[unit] || (this.timing[unit] = { ok: 0, refused: 0, silent: 0, ms: 0, max: 0, maxIds: null });
        if (!isArr(r)) st.silent++; else if (r[0] === 0x7F) st.refused++; else st.ok++;
        st.ms += ms;
        if (ms > st.max) { st.max = ms; st.maxIds = ids.slice(0, 3); }
    }
    _put(unit, id, data, t) {
        const k = keyOf(unit, id);
        this.replies[k] = [0x62, (id >> 8) & 0xFF, id & 0xFF].concat(data);
        this.vals.put(k, data.length, t);
    }
}

/**
 * A shared reply (62 <id> <data> <id> <data> ...) split with the learned lengths: { id: data bytes } for the ids asked
 * whose data is all there. It stops at an id it was not asked for or does not know the length of.
 */
function split(r, len, ids) { return splitAt(r, len, ids).out; }
/** split(), and where it stopped: { out, last (the id taken last, or null), whole (true: it took the reply to its end) }. */
function splitAt(r, len, ids) {
    const out = {};
    if (!isArr(r) || r[0] !== 0x62) return { out: out, last: null, whole: false };
    let i = 1, last = null;
    while (i + 2 <= r.length) {
        const id = (r[i] << 8) | r[i + 1], n = len[id];
        if (ids.indexOf(id) < 0 || n == null || i + 2 + n > r.length) break;
        out[id] = r.slice(i + 2, i + 2 + n);
        last = id;
        i += 2 + n;
    }
    return { out: out, last: last, whole: i === r.length };
}
/** True when these data bytes hold the two bytes of id one after the other (the start of its part in a shared reply). */
function holds(data, id) {
    const hi = (id >> 8) & 0xFF, lo = id & 0xFF;
    for (let i = 0; data && i + 1 < data.length; i++) if (data[i] === hi && data[i + 1] === lo) return true;
    return false;
}

/** The unit itself said it has no such value. No answer, busy, or "not in this state" (engine off) is no proof (F111). */
function none(r) { return isArr(r) && r[0] === 0x7F && NONE_NRC.indexOf(r[2]) >= 0; }

/** Every Reader made in this app (the newest 8), for the app's report. Node 8: no static class fields. */
Reader.all = [];

module.exports = { SILENT_MS, SILENT_MISSES, STEPS, STEP_BACK_MS, BACKGROUND_MS, NORMAL_MS, MAX_STRETCH, Reader, split, none, MAX_IDS, GAP_MS, PERIOD_MS, REFUSE_MS, REFUSE_CONFIRM, MULTI_FAILS };

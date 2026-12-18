'use strict';
/**
 * qm_pull.js - Queensland Motorsport "Pull Report + Ghost".
 *
 * Every full-throttle pull is caught by itself (throttle >= 90 % above PULL_RPM in a gear; it ends at a lift, a
 * shift or a gear change) and graded A-F the moment it ends, shown as a cluster popup:
 *   - lambda under boost (a lean pull costs most), the intake air's rise, boost holding to the top (fade),
 *     a sudden ignition timing drop (knock retard), each a penalty from 100;
 *   - time against your best pull in that gear over the rpm both cover, and a new best marked.
 * Next pull in that gear your best one runs with you as a ghost: how far ahead or behind you are (seconds, at
 * the rpm you're at now) and the boost it had there, on the cluster widget and the HUD.
 *
 * Best pulls (per gear) and the last reports are kept in <dataDir>/pulls.json.
 *
 *   const pc = new PullCoach({ dir, log });
 *   pc.feed({ rpm, boost (bar), throttle, lambda, iat, timing, speed }, gear (number or null), now)
 *   pc.ghost()  -> null | { delta (s, - = ahead), boost (bar, the best's here), gear }
 *   pc.report() -> the last report { id, grade, score, gear, rpm0, rpm1, secs, peak (bar), lamMin, iatRise,
 *                  fade, knock, delta, best, notes[], shift (the run's last upshift call, or null) } or null
 *   pc.call()   -> the upshift call for 3 s after a full-throttle upshift, or null:
 *                  { word, tone, rpm, from, to }
 *
 * Upshift timing (feed's 4th argument { red, cold, mode }): when a full-throttle pull ends because the driver went
 * up a gear, the top rpm of that gear is called against the red line, or against the cold zone while the oil is
 * cold: SPOT ON (red - 600 to red - 80), EARLY (under that), LATE (touched the limiter), LIMITER (on it 150 ms or
 * more), COLD REV (past the cold zone). Only shifts the driver makes: the gearbox in M (paddles), or a car that
 * sends no gearbox mode.
 */
const fs = require('fs');
const path = require('path');
const QMSave = require('./qm_save');      // files kept whole through a power cut

const PULL_RPM = 2200, END_THR = 75, START_THR = 90, MIN_SECS = 1.2, MIN_SPAN = 1200, BIN = 100, KEEP = 20;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const SHIFT_SHOW_MS = 3000, SHIFT_WAIT_MS = 800, RUN_GAP_MS = 3000;
const mono = () => { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };

/** The word for an upshift at `top` rpm after `dwell` ms on the limiter, or null. */
function shiftWord(top, dwell, red, cold) {
    if (!isNum(top) || !isNum(red) || top < 3000) return null;
    if (isNum(cold) && cold < red) {                       // the oil cold: against the cold zone's start
        if (top > cold + 100) return { word: 'COLD REV', tone: 'red' };
        return top >= cold - 700 ? { word: 'SPOT ON', tone: 'green' } : { word: 'EARLY', tone: 'blue' };
    }
    if (dwell >= 150) return { word: 'LIMITER', tone: 'red' };
    if (top >= red - 80) return { word: 'LATE', tone: 'amber' };
    if (top >= red - 600) return { word: 'SPOT ON', tone: 'green' };
    return { word: 'EARLY', tone: 'blue' };
}

/** Time (s from the first sample) the pull first reached each BIN of rpm: { bin: [t, boost] } */
function profile(samples) {
    const out = {};
    const t0 = samples[0][0];
    let top = -1;
    samples.forEach((s) => {
        const b = Math.floor(s[1] / BIN);
        if (b > top) {
            for (let k = top < 0 ? b : top + 1; k <= b; k++) out[k] = [(s[0] - t0) / 1000, s[2]];
            top = b;
        }
    });
    return out;
}
/** Seconds this profile took from bin a to bin b (null where it doesn't cover both). */
function span(p, a, b) { return p && p[a] && p[b] ? p[b][0] - p[a][0] : null; }
function range(p) { const k = Object.keys(p || {}).map(Number); return k.length ? [Math.min.apply(null, k), Math.max.apply(null, k)] : null; }

class PullCoach {
    constructor(o) {
        this.file = path.join(o.dir, 'pulls.json'); this.log = o.log;
        this.cur = null; this.lowAt = 0; this.last = null;
        this.pend = null; this.shown = null; this.runCall = null; this.endAt = 0;
        this.data = { best: {}, reports: [] };
        try { const d = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (d && d.best) this.data = d; } catch (e) { /* none yet */ }
    }
    _save() { try { QMSave.write(this.file, JSON.stringify(this.data)); } catch (e) { this.log.warn('pull: ' + e.message); } }
    reset() { this.data = { best: {}, reports: [] }; this.last = null; this._save(); }
    active() { return !!this.cur; }

    feed(d, gear, now, opt) {
        const rpm = d.rpm, thr = d.throttle;
        this.opt = opt || this.opt || {};
        // an upshift waiting for its new gear (the gear can come a little after the rpm drop)
        const pd = this.pend;
        if (pd && !pd.done) {
            if (gear != null && gear === pd.gear + 1 && now - pd.at <= SHIFT_WAIT_MS) this._call(pd, gear);
            else if (now - pd.at > SHIFT_WAIT_MS || now < pd.at) pd.done = true;
        }
        if (!isNum(rpm) || !isNum(thr)) { if (this.cur) this._end(now, 'no data', gear); return; }
        const c = this.cur;
        if (!c) {
            if (thr >= START_THR && rpm >= PULL_RPM && gear != null && !(isNum(d.speed) && d.speed < 5)) {
                if (!(now - this.endAt <= RUN_GAP_MS && now >= this.endAt)) this.runCall = null;     // a new run
                this.cur = { gear, t0: now, max: rpm, samples: [], iat0: d.iat, mode: d.gearMode || d.program || null };
                this.lowAt = 0;
            } else return;
        }
        const p = this.cur;
        // the end: a lift (for 0.25 s), a shift (rpm falls well back from the top) or another gear
        if (thr < END_THR) { if (!this.lowAt) this.lowAt = now; if (now - this.lowAt > 250) return this._end(now, 'lift', gear); } else this.lowAt = 0;
        if (rpm < p.max - 400 || (gear != null && gear !== p.gear)) return this._end(now, 'shift', gear);
        if (rpm > p.max) p.max = rpm;
        const n = (v) => (isNum(v) ? v : null);
        // [t, rpm, boost, lambda, iat, timing, boost target, HPFP, LPFP, throttle, speed, oil, coolant, load target,
        //  load actual] (the Tune Analyser reads them all)
        p.samples.push([now, rpm, n(d.boost), n(d.lambda), n(d.iat), n(d.timing), n(d.boostTarget), n(d.hpfp), n(d.lpfp), n(thr), n(d.speed),
            n(d.oil), n(d.coolant), n(d.loadTarget), n(d.loadActual)]);
        if (p.samples.length > 1200) this._end(now, 'long', gear);     // a minute at 20 a second: not a pull any more
    }

    /** The upshift call while it shows (3 s), or null. */
    call() { const c = this.shown; return c && mono() - c.m < SHIFT_SHOW_MS ? c : null; }
    /** An upshift from pd.gear to `to`: its word, shown and kept for the run's report. */
    _call(pd, to) {
        pd.done = true;
        const mode = pd.mode, o = this.opt;
        if (mode != null && mode !== 'M') return;                 // the gearbox shifted by itself (D, S)
        const w = shiftWord(pd.top, pd.dwell, o.red, o.cold);
        if (!w) return;
        this.shown = { word: w.word, tone: w.tone, rpm: Math.round(pd.top / 50) * 50, from: pd.gear, to, m: mono() };
        this.runCall = this.shown;
        // (the gear came after the pull's report was made: the report takes this shift in place of the run's earlier one)
        if (this.last && this.last.id === pd.pullId) { this.last.shift = this._kept(this.shown); this._save(); }
        if (this.log) this.log.info('shift: ' + pd.gear + '>' + to + ' ' + w.word + ' at ' + this.shown.rpm + ' rpm');
    }
    _kept(c) { return c ? { word: c.word, tone: c.tone, rpm: c.rpm, from: c.from, to: c.to } : null; }

    /** The live pull against the best in its gear. */
    ghost() {
        const c = this.cur;
        if (!c || c.samples.length < 3) return null;
        const best = this.data.best[c.gear];
        if (!best) return { delta: null, boost: null, gear: c.gear };
        const p = profile(c.samples), r = range(p), rb = range(best.p);
        if (!r || !rb) return null;
        const a = Math.max(r[0], rb[0]), b = Math.min(r[1], rb[1]);
        if (b <= a) return { delta: null, boost: best.p[r[1]] ? best.p[r[1]][1] : null, gear: c.gear };
        const now = span(p, a, b), then = span(best.p, a, b);
        return { delta: now != null && then != null ? now - then : null, boost: best.p[r[1]] ? best.p[r[1]][1] : null, gear: c.gear };
    }
    report() { return this.last; }
    lastPull() { return this.pulls()[0] || null; }
    pulls() { return this.data.pulls || (this.data.lastPull ? [this.data.lastPull] : []); }
    history() { return this.data.reports; }

    _end(now, why, gear) {
        const c = this.cur;
        this.cur = null; this.lowAt = 0; this.endAt = now;
        const S = c.samples;
        // a shift at full throttle: wait for the next gear to call it (but not the short pull right after a shift that
        // the car still named the old gear: its gear is the one just shifted out of)
        if (why === 'shift' && S.length >= 3 && !(this.pend && c.gear === this.pend.gear && now - this.pend.at < SHIFT_WAIT_MS && now >= this.pend.at)) {
            const red = this.opt && this.opt.red;
            let dwell = 0;
            for (let i = 1; i < S.length; i++) if (isNum(red) && S[i][1] >= red - 80 && S[i - 1][1] >= red - 80) dwell += S[i][0] - S[i - 1][0];
            this.pend = { gear: c.gear, top: c.max, dwell, at: now, mode: c.mode, pullId: S[0][0], done: false };
            if (gear != null && gear === c.gear + 1) this._call(this.pend, gear);
        }
        if (S.length < 5) return;
        const secs = (S[S.length - 1][0] - S[0][0]) / 1000, rpm0 = S[0][1], rpm1 = c.max;
        if (secs < MIN_SECS || rpm1 - rpm0 < MIN_SPAN) return;
        const col = (i) => S.map((s) => s[i]).filter(isNum);
        const boosts = col(2), peak = boosts.length ? Math.max.apply(null, boosts) : null;
        // lambda under boost (or all of it with no boost data)
        // (lambda goes rich as boost builds: only the part of the pull at 60 % of the peak boost or more, or with no boost
        // data the last 70 % of it)
        const n0 = Math.floor(S.length * 0.3);
        const lamB = S.filter((s, i) => isNum(s[3]) && (peak && peak > 0.5 && isNum(s[2]) ? s[2] >= peak * 0.6 : i >= n0)).map((s) => s[3]);
        const lamMin = lamB.length ? Math.min.apply(null, lamB) : null, lamMax = lamB.length ? Math.max.apply(null, lamB) : null;
        const iats = col(4), iatRise = iats.length > 1 ? iats[iats.length - 1] - iats[0] : null;
        // boost at the top against the peak (the last fifth of the pull)
        const tail = boosts.slice(Math.floor(boosts.length * 0.8)), tailAvg = tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : null;
        const fade = peak && peak > 0.3 && tailAvg != null ? Math.max(0, 1 - tailAvg / peak) : null;
        // a sudden timing drop between two readings (the engine pulling timing: knock)
        let knock = 0;
        const tim = S.filter((s) => isNum(s[5]));
        for (let i = 1; i < tim.length; i++) knock = Math.max(knock, tim[i - 1][5] - tim[i][5]);
        let score = 100;
        const notes = [];
        if (lamMax != null && lamMax > 0.9) { const pen = Math.min(40, (lamMax - 0.9) * 500); score -= pen; if (pen >= 8) notes.push('LEAN ' + lamMax.toFixed(2)); }
        if (iatRise != null && iatRise > 8) { const pen = Math.min(20, (iatRise - 8) * 2); score -= pen; if (pen >= 6) notes.push('IAT +' + Math.round(iatRise) + '°'); }
        if (fade != null && fade > 0.15) { const pen = Math.min(20, (fade - 0.15) * 100); score -= pen; if (pen >= 5) notes.push('BOOST FADE ' + Math.round(fade * 100) + '%'); }
        if (knock > 3) { const pen = Math.min(20, (knock - 3) * 5); score -= pen; notes.push('TIMING -' + knock.toFixed(1) + '°'); }
        score = Math.max(0, Math.round(score));
        const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';
        // against the best in this gear, over the rpm both covered
        const p = profile(S), best = this.data.best[c.gear];
        let delta = null, isBest = false;
        if (best) {
            const r = range(p), rb = range(best.p), a = Math.max(r[0], rb[0]), b = Math.min(r[1], rb[1]);
            if ((b - a) * BIN >= MIN_SPAN) { const x = span(p, a, b), y = span(best.p, a, b); if (x != null && y != null) delta = x - y; }
            const wider = r[0] <= rb[0] && r[1] >= rb[1];
            isBest = delta != null ? delta < 0 : wider;
        } else isBest = true;
        if (isBest) this.data.best[c.gear] = { p, at: S[0][0], rpm0, rpm1 };
        this.last = {
            id: S[0][0], at: S[0][0], grade, score, gear: c.gear, rpm0: Math.round(rpm0 / 10) * 10, rpm1: Math.round(rpm1 / 10) * 10, secs,
            peak, lamMin, lamMax, iatRise, fade, knock, delta, best: isBest, first: !best, notes,
            shift: this._kept(this.runCall),
        };
        this.data.reports.unshift(this.last);
        // the whole pull, for the Tune Analyser: the last five
        this.data.pulls = [{ report: this.last, samples: S }].concat(this.data.pulls || []).slice(0, 5);
        delete this.data.lastPull;
        this.data.reports = this.data.reports.slice(0, KEEP);
        this._save();
        this.log.info('pull: ' + grade + ' ' + score + ' gear ' + c.gear + ' ' + this.last.rpm0 + '-' + this.last.rpm1 + ' rpm ' + secs.toFixed(2) + ' s' + (delta != null ? ' ' + (delta >= 0 ? '+' : '') + delta.toFixed(2) + ' s' : '') + (isBest ? ' BEST' : '') + ' (' + why + ')');
    }
}

module.exports = { PullCoach, profile, span, shiftWord };

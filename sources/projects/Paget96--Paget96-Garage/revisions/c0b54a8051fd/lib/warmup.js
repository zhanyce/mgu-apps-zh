// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * warmup.js - the one warm-up model of every Paget96 Garage app (Garage D34, owner 2026-12-01 21:07: "sve app moraju
 * biti umrezene ... one source of truth"): how warm the engine oil, the coolant and the gearbox are, the revs that
 * are safe now, how many minutes each part still needs, and what to do meanwhile. The HUD, Datalog, Health and Exhaust
 * all ask this file; none keeps numbers of its own, so no two apps ever show a different limit.
 *
 *   const W = require('./garage_warmup');
 *   W.state({ oil, coolant, gearbox, redline, fuel })      // -> { rpm, cold, by, parts: { oil: { f, warm }, ... } }
 *   W.tracker()                                            // feed(t, values) each second, eta() -> minutes per part
 *   W.shift({ redline, shift }, st)                        // -> { rpm, cold, word }: the shift point now and why (I54)
 *   W.cooldown()                                           // feed(t, { rpm, kw, boost }) each second, left() -> s
 *   W.ADVICE                                               // what to do while it warms (only safe things)
 *
 * The settled rule and the turbo cool-down numbers (I166, I367, owner Q88 2026-12-16: keep our limits, take the
 * settled rule and the cool-down timer) are ours, taken from what other drivers' apps use; they are not BMW figures.
 *
 * The safe rev limit (after Redline's cold guard, idrive7-apps apps/redline): cold, the limit for the fuel (petrol
 * 4500, diesel 3000 rpm); it climbs with the oil from 30 °C to warm, and with the gearbox oil from 20 °C to warm; the
 * colder of the two holds it down. Warm: the redline. Temperatures in °C, revs in rpm.
 */

const WARM = { oil: 90, coolant: 80, gearbox: 60 };          // warm enough for full revs
const FROM = { oil: 30, coolant: 20, gearbox: 20 };
// how fast each part warms while driving off gently from cold, °C a minute: the first guess before one is measured
const TYPICAL = { oil: 3, coolant: 6, gearbox: 2 };          // where the climb to warm starts
const COLD_LIMIT = { petrol: 4500, diesel: 3000 };
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** How far part `k` has come from cold (0) to warm (1) at temperature c, or null without a value. */
function warmth(k, c) { return isNum(c) ? clamp01((c - FROM[k]) / (WARM[k] - FROM[k])) : null; }

/**
 * The state now. v = { oil, coolant, gearbox (°C), redline (rpm, the engine's), fuel: 'petrol' | 'diesel' }.
 * Returns { rpm: the safe limit now (rounded to 50), cold: below the redline, by: 'oil' | 'gearbox' | null (what holds
 * it), known: false while no temperature is read (rpm is then the cold limit), parts: { oil | coolant | gearbox: { c, f (0..1), warm (bool) } }, warm: everything warm }.
 */
function state(v) {
    v = v || {};
    const redline = isNum(v.redline) ? v.redline : v.fuel === 'diesel' ? 4800 : 6500;
    const cold = Math.min(COLD_LIMIT[v.fuel === 'diesel' ? 'diesel' : 'petrol'], redline);
    const parts = {};
    const settled = v.settled || {};
    ['oil', 'coolant', 'gearbox'].forEach((k) => {
        let f = warmth(k, v[k]);
        if (f == null) return;
        // the settled rule (tracker().settled()): only the coolant and the gearbox oil, never the engine oil
        const s = k !== 'oil' && settled[k] === true && f < 1;
        if (s) f = 1;
        parts[k] = s ? { c: v[k], f: f, warm: true, settled: true } : { c: v[k], f: f, warm: f >= 1 };
    });
    // the revs follow the oils (the engine's and the gearbox's); the coolant warms first and says nothing of the oil
    let f = 1, by = null;
    ['oil', 'gearbox'].forEach((k) => { if (parts[k] && parts[k].f < f) { f = parts[k].f; by = k; } });
    // no oil value at all: hold the cold limit until the coolant is warm, as the safe side
    // (the coolant's own mark here, never the settled rule: with no oil value nothing else stands for the oil)
    if (!parts.oil && parts.coolant && warmth('coolant', v.coolant) < 1) { f = 0; by = 'coolant'; }
    // no temperature at all (the car not answering yet, or before the first reading): the cold limit, never the redline
    const known = Object.keys(parts).length > 0;
    if (!known) f = 0;
    const rpm = Math.round((cold + (redline - cold) * f) / 50) * 50;
    return { rpm: rpm, cold: rpm < redline, by: by, known: known, redline: redline, parts: parts,
        warm: Object.keys(parts).every((k) => parts[k].warm) && Object.keys(parts).length > 0 };
}

/**
 * Minutes until each part is warm, from how fast it warmed over the last two minutes. feed(t ms, { oil, coolant,
 * gearbox }) about once a second; eta() -> { oil: minutes or 0 (warm) or null (not warming yet), ... }.
 * An estimate over ETA_MAX minutes is no estimate (a slow climb read 200 min, F332), and readings that stop for more
 * than GAP_MS start the window again, so the rate is never taken across the gap.
 */
const ETA_MAX = 45, GAP_MS = 45000;
/*
 * The settled rule (I166, I367): the coolant and the gearbox oil count as warm once they stop rising within SETTLE_BAND
 * under their mark (the car's heat management holds them lower under load); a part that settled, or that reached its
 * mark while we watched, stays warm until it falls more than SETTLE_BAND + SETTLE_HYST under the mark. "Stopped
 * rising" means under SETTLE_RATE °C a minute over at least SETTLE_MS of readings. The engine oil must reach its mark.
 */
const SETTLE_BAND = 15, SETTLE_HYST = 3, SETTLE_RATE = 0.5, SETTLE_MS = 60000;
function tracker() {
    const hist = [];
    const set = { coolant: false, gearbox: false };
    function settle() {
        ['coolant', 'gearbox'].forEach((k) => {
            const pts = hist.filter((h) => isNum(h[k]));
            if (!pts.length) return;
            const b = pts[pts.length - 1], now = b[k];
            if (now >= WARM[k]) { set[k] = true; return; }
            if (set[k]) { set[k] = now >= WARM[k] - SETTLE_BAND - SETTLE_HYST; return; }
            if (now < WARM[k] - SETTLE_BAND) return;
            // the newest reading at least SETTLE_MS older than this one: the rate over that stretch
            let a = null;
            for (let i = pts.length - 1; i >= 0; i--) if (b.t - pts[i].t >= SETTLE_MS) { a = pts[i]; break; }
            if (a && (now - a[k]) / ((b.t - a.t) / 60000) < SETTLE_RATE) set[k] = true;
        });
    }
    return {
        feed(t, v) {
            if (hist.length && (t - hist[hist.length - 1].t > GAP_MS || t < hist[hist.length - 1].t)) hist.length = 0;
            hist.push({ t: t, oil: v.oil, coolant: v.coolant, gearbox: v.gearbox });
            while (hist.length > 2 && t - hist[0].t > 120000) hist.shift();
            settle();
        },
        /** { coolant: bool, gearbox: bool }: pass it to state({ ..., settled }) so a settled part counts as warm. */
        settled() { return { coolant: set.coolant, gearbox: set.gearbox }; },
        eta() {
            const out = {};
            ['oil', 'coolant', 'gearbox'].forEach((k) => {
                const pts = hist.filter((h) => isNum(h[k]));
                if (!pts.length) return;
                const now = pts[pts.length - 1][k];
                if (now >= WARM[k] || set[k] === true) { out[k] = 0; return; }
                const a = pts[0], b = pts[pts.length - 1], mins = (b.t - a.t) / 60000;
                // the first half minute has no measured rate yet: a typical one for driving off gently, so the time to
                // full revs shows from the start (owner 2026-12-04 03:16); the measured one replaces it after
                const rate = mins > 0.5 ? (b[k] - a[k]) / mins : TYPICAL[k];          // °C a minute
                const m = rate > 0.2 ? Math.max(1, Math.round((WARM[k] - now) / rate)) : null;
                out[k] = m !== null && m <= ETA_MAX ? m : null;
            });
            return out;
        },
        reset() { hist.length = 0; set.coolant = false; set.gearbox = false; },
    };
}

/*
 * Turbo cool-down advice (I166): hard use is over 3800 rpm, over 90 kW or over 0.8 bar of boost, and counts only once
 * it lasted 8 s; the advice is then 30 s + 3 s per hard second, 30 to 180 s. It counts down only while the engine runs
 * gently (under 2800 rpm and 40 kW); with the engine off it holds, and 15 minutes off clears it. The engine runs at
 * 400 rpm or more; an rpm missing for under 3 s keeps the last state (I367). New hard use starts the countdown again.
 */
const COOL = { hardRpm: 3800, hardKw: 90, hardBar: 0.8, holdS: 8, baseS: 30, perS: 3, minS: 30, maxS: 180,
    gentleRpm: 2800, gentleKw: 40, clearOffMs: 15 * 60000, runRpm: 400, noValueMs: 3000 };
function cooldown() {
    let hardS = 0, burst = 0, gentle = 0, lastT = null, rpmT = null, offSince = null;
    const need = () => Math.max(COOL.minS, Math.min(COOL.maxS, COOL.baseS + COOL.perS * hardS));
    const clear = () => { hardS = 0; burst = 0; gentle = 0; };
    return {
        /** t ms; v = { rpm, kw (engine power), boost (bar over the air outside) }, each null when not known. */
        feed(t, v) {
            v = v || {};
            if (lastT !== null && t - lastT >= COOL.clearOffMs) clear();
            const dt = lastT === null || t < lastT ? 0 : Math.min((t - lastT) / 1000, 5);
            lastT = t;
            if (!isNum(v.rpm)) {
                if (rpmT !== null && t - rpmT < COOL.noValueMs && t >= rpmT) return;   // a short gap keeps the state
            } else rpmT = t;
            if (!isNum(v.rpm) || v.rpm < COOL.runRpm) {
                burst = 0;
                if (offSince === null) offSince = t;
                if (t - offSince >= COOL.clearOffMs) clear();
                return;
            }
            offSince = null;
            const hard = v.rpm > COOL.hardRpm || (isNum(v.kw) && v.kw > COOL.hardKw) ||
                (isNum(v.boost) && v.boost > COOL.hardBar);
            if (hard) {
                const was = burst;
                burst += dt;
                if (burst >= COOL.holdS) { hardS += was < COOL.holdS ? burst : dt; gentle = 0; }
                return;
            }
            burst = 0;
            if (hardS > 0 && v.rpm < COOL.gentleRpm && (!isNum(v.kw) || v.kw < COOL.gentleKw)) {
                gentle += dt;
                if (gentle >= need()) clear();
            }
        },
        /** Seconds of gentle running still advised before the engine is switched off; 0 when none. */
        left() { return hardS > 0 ? Math.max(0, Math.ceil(need() - gentle)) : 0; },
        reset() { clear(); lastT = null; rpmT = null; offSince = null; },
    };
}

/*
 * The shift point while it warms (I54): the HUD's shift cue and Datalog's Warm-up page both take it from here, so the
 * two never show a different number. Cold, it sits SHIFT_GAP under the safe limit of state() (which follows the engine
 * oil and the gearbox oil, never the coolant while an oil is read); warm, it is the engine's own shift point. The
 * reason is one word for the driver: what holds it down.
 */
const SHIFT_GAP = 300;
const WORD = { oil: 'COLD OIL', gearbox: 'COLD GEARBOX', coolant: 'COLD ENGINE', unknown: 'NO TEMP' };
/** rev = { redline, shift } (the engine's, lib/engine.js revScale); st = state(...) -> { rpm, cold, word (null warm) }. */
function shift(rev, st) {
    rev = rev || {};
    const own = isNum(rev.shift) ? rev.shift : (isNum(rev.redline) ? rev.redline : 6500) - SHIFT_GAP;
    if (!st || !st.cold) return { rpm: own, cold: false, word: null };
    const rpm = Math.min(own, st.rpm - SHIFT_GAP);
    return { rpm: rpm, cold: rpm < own, word: st.known === false ? WORD.unknown : WORD[st.by] || WORD.oil };
}

/** What to do while it warms: only what is safe for the engine, the gearbox and the people around. */
const ADVICE = [
    'Drive off gently once the engine runs smoothly: an engine warms faster and more evenly driven than idling.',
    'Stay under the limit shown until the oils are warm: the coolant warms first, the oil only later.',
    'No full throttle, no kick-down and no launch until everything is warm.',
    'Let the gearbox shift early and smoothly while its oil is cold.',
    'In the cold, clear the windows fully before you drive.',
];

module.exports = { state, tracker, warmth, shift, cooldown, ADVICE, WARM, FROM, COLD_LIMIT, SHIFT_GAP, WORD, COOL,
    SETTLE_BAND, SETTLE_HYST };

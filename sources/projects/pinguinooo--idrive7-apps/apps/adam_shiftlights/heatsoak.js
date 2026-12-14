'use strict';
/**
 * heatsoak.js - the HEAT SOAK mark's rule (pure, Node 8, no I/O): the car pulling power back on a hard pull. Ours, not
 * BMW's. No car signal says "torque limited" (no derate flag in any app here, upstream or in the vault; the car's SOME/IP
 * catalog has never been pulled), and intake air temperature, boost target and air charge come only through the
 * diagnostic link, which Shift Lights never uses. So the rule compares the crank torque the car reports (FES) with what the
 * same car gave earlier in the same drive, in the same gear and rpm band, at full pedal. Without intake air it cannot
 * tell heat from another cause of a power cut: the label says HEAT SOAK (Adam's word) and means "the car pulled power
 * back against this drive's earlier pulls". Oil is only a cold-engine gate, never the trigger.
 *
 * A qualifying sample: every input a number; pedal >= pedalOnPct; rpmMin <= rpm < rpmMax (an auto start-stop stop's rpm
 * 0 never qualifies, KB-ANY-231); gear >= gearMin; kmh >= kmhMin; oil >= warmOilC (a cold engine's own limits); |gLat|
 * <= latGMax when the car sends it (a corner, DSC); the same gear and rpm/kmh within ratioTol of the stretch's start (a
 * shift, wheelspin); rpm no more than rpmFallTol under the last sample (a shift cut); all of it held settleMs (spool on
 * tip-in). Anything else ends the stretch and resets the hold timers.
 * Reference per gear and rpm band (bandRpm): the stretch's torque smoothed over smoothMs, the highest seen, decaying
 * refDecayPerMin % a minute; it counts only after refMinMs of qualifying samples (the first pull of a drive has none).
 * sag = 1 - torque / reference. On: sag >= sagOn on every qualifying sample for onHoldMs. Off, only after minOnMs: sag <=
 * sagOff for clearHoldMs (recovered), or no qualifying sample for idleClearMs. No rpm >= runRpm for offResetMs (a real
 * stop, not a start-stop stop) forgets every reference. A now that went back clears the timers and
 * the stretch and keeps `on` and the references (KB-ANY-204).
 *
 *   step(prev, { pedal (%), rpm, torque (Nm), boost (bar, logged only), gear, kmh (null: stale), oil (C), gLat (g) }, now, H)
 *     -> the new state (prev is never changed; never throws). state.ev, on the step that changed `on` (else null):
 *        { kind: 'on'|'off', why: 'sag'|'recovered'|'idle', heldMs, tq, refTq, boost, refBoost, gear, rpm, pedal, oil }
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

function initial() {
    return { on: false, t: null, refs: {}, run: null, sagSince: null, okSince: null, onAt: null, qualAt: null, liveAt: null, seen: null, ev: null };
}

/** A reference's values now (it loses refDecayPerMin % a minute since it was last raised). */
function decayed(ref, now, H) {
    const k = Math.pow(1 - H.refDecayPerMin / 100, Math.max(0, now - ref.at) / 60000);
    return { tq: ref.tq * k, boost: isNum(ref.boost) ? ref.boost * k : null };
}

/** The stretch after this sample, or null when the sample breaks every gate a stretch needs. */
function stretch(r, x, now, H) {
    const base = [x.pedal, x.rpm, x.torque, x.gear, x.kmh, x.oil].every(isNum) && x.pedal >= H.pedalOnPct &&
        x.rpm >= H.rpmMin && x.rpm < H.rpmMax && x.gear >= H.gearMin && x.kmh >= H.kmhMin && x.oil >= H.warmOilC &&
        x.torque >= 0 && (!isNum(x.gLat) || Math.abs(x.gLat) <= H.latGMax);
    if (!base) return null;
    const ratio = x.rpm / x.kmh, boost = isNum(x.boost) ? x.boost : null;
    const keep = r && x.gear === r.gear && Math.abs(ratio / r.ratio - 1) <= H.ratioTol && x.rpm >= r.rpm - H.rpmFallTol;
    if (!keep) return { since: now, gear: x.gear, ratio, rpm: x.rpm, tq: x.torque, boost, at: now, dt: 0 };
    const dt = now - r.at, a = 1 - Math.exp(-dt / H.smoothMs);
    return { since: r.since, gear: r.gear, ratio: r.ratio, rpm: x.rpm, tq: r.tq + (x.torque - r.tq) * a,
        boost: boost === null ? r.boost : r.boost === null ? boost : r.boost + (boost - r.boost) * a, at: now, dt };
}

function next(prev, s, now, H) {
    const p = prev || initial(), x = s || {};
    const n = Object.assign({}, p, { t: now, ev: null });
    if (isNum(p.t) && now < p.t) Object.assign(n, { run: null, sagSince: null, okSince: null, onAt: p.on ? now : null, qualAt: now, liveAt: now });
    if (n.liveAt === null) n.liveAt = now;
    const event = (kind, why, since) => Object.assign({ kind, why, heldMs: now - since }, n.seen || {});
    if (isNum(x.rpm) && x.rpm >= H.runRpm) n.liveAt = now;
    else if (now - n.liveAt >= H.offResetMs) return Object.assign(initial(), { t: now, liveAt: now });   // a new drive (idle cleared `on` long before)

    n.run = stretch(n.run, x, now, H);
    let sag = null;
    if (n.run && now - n.run.since >= H.settleMs) {      // a qualifying sample: learn, and compare when the band has a reference
        const r = n.run, key = r.gear + ':' + Math.floor((x.rpm - H.rpmMin) / H.bandRpm), old = n.refs[key];
        const d = old ? decayed(old, now, H) : { tq: 0, boost: null };
        if (old && old.ms >= H.refMinMs && d.tq > 0) {
            sag = 1 - r.tq / d.tq;
            n.seen = { tq: r.tq, refTq: d.tq, boost: r.boost, refBoost: d.boost, gear: r.gear, rpm: x.rpm, pedal: x.pedal, oil: x.oil };
        }
        const nb = !isNum(d.boost) ? r.boost : !isNum(r.boost) ? d.boost : Math.max(d.boost, r.boost);
        n.refs = Object.assign({}, n.refs, { [key]: { tq: Math.max(d.tq, r.tq), boost: nb, ms: (old ? old.ms : 0) + r.dt, at: now } });
        n.qualAt = now;
    }

    if (!n.on) {
        n.okSince = null;
        if (sag === null || sag < H.sagOn) { n.sagSince = null; return n; }
        if (n.sagSince === null) n.sagSince = now;
        if (now - n.sagSince >= H.onHoldMs) Object.assign(n, { on: true, onAt: now, ev: event('on', 'sag', n.sagSince), sagSince: null });
        return n;
    }
    n.sagSince = null;
    n.okSince = sag !== null && sag <= H.sagOff ? (n.okSince === null ? now : n.okSince) : null;
    if (now - n.onAt < H.minOnMs) return n;
    if (n.okSince !== null && now - n.okSince >= H.clearHoldMs) return Object.assign(n, { on: false, ev: event('off', 'recovered', n.okSince), okSince: null });
    if (now - n.qualAt >= H.idleClearMs) return Object.assign(n, { on: false, ev: event('off', 'idle', n.qualAt), okSince: null });
    return n;
}

function step(prev, s, now, H) {
    try { return next(prev, s, now, H); } catch (e) { return prev || initial(); }
}

module.exports = { step, initial };

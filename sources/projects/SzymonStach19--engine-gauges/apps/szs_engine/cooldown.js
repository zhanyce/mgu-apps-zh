'use strict';
/**
 * cooldown.js - how long the engine should still idle (or drive gently) before it is switched off, after hard driving.
 * Pure, Node 8, never throws. The rule (config.js -> cooldown; in words: ZASADY.md):
 *
 *   load  = max(boost / boostFull, torque / torqueFull), 0..1           (whichever of the two is known)
 *   heat  0..1, the turbo's heat as a number:
 *           load > heat        -> heat climbs towards load: heat += (load - heat) x dt / riseSec
 *           load < heat        -> heat -= dt / maxSec, not under load    (cruising cools it to the cruise's level)
 *           load <= lightLoad  -> counts as 0: idle / gentle driving cools it all the way
 *           engine off         -> heat -= offFactor x dt / maxSec
 *           load unknown       -> heat holds
 *   advice = ceil(heat x maxSec) s, at least hotMinSec while the oil or the coolant is hot, and for hardHoldSec after the
 *            last moment over hardLoad at least what is left of hardHoldSec (engine running); under showFromSec: 0
 *
 *   const cd = createCooldown(cfg.cooldown);
 *   cd.sample({ rpm, boost, torque, oil, coolant }, nowMs)   // every sample (any rate)
 *   cd.state(nowMs) -> { sec, heat, load, peakBoost, engineOn, hot, why }
 *     sec: seconds to wait (0 = fine to switch off), why: 'load' | 'hot' | 'ok' | 'off' | 'nodata'
 *   cd.save() -> { heat, at, hardAt }   the state to keep on disk (main.js writes it every few seconds)
 *   createCooldown(cfg, saved, nowMs)   back after an app / head unit restart: the heat less what it may have lost in the
 *                                       break, at the slower engine-off rate (on the safe side); a saved state from the
 *                                       future or older than maxSec / offFactor is dropped
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function createCooldown(c, saved, now0) {
    let heat = 0, at = null, load = null, engineOn = false, hot = false, loadAt = null, peakBoost = null, peakAt = null;
    let hardAt = null, restored = false;
    if (saved && isNum(saved.heat) && isNum(saved.at) && isNum(now0) && now0 >= saved.at) {
        const gap = (now0 - saved.at) / 1000;
        heat = clamp(saved.heat - c.offFactor * gap / c.maxSec, 0, 1);
        if (isNum(saved.hardAt) && saved.hardAt <= now0) hardAt = saved.hardAt;
        restored = heat > 0;
    }

    function loadOf(d) {
        const parts = [];
        if (isNum(d.boost)) parts.push(clamp(d.boost / c.boostFull, 0, 1));
        if (isNum(d.torque)) parts.push(clamp(d.torque / c.torqueFull, 0, 1));
        return parts.length ? Math.max.apply(null, parts) : null;
    }

    function sample(d, now) {
        if (!d || !isNum(now)) return;
        const dt = at === null || now < at ? 0 : Math.min(c.maxDtSec, (now - at) / 1000);
        at = now;
        const rpmKnown = isNum(d.rpm);
        engineOn = rpmKnown ? d.rpm >= c.engineOffRpm : engineOn;
        const l = rpmKnown && !engineOn ? 0 : loadOf(d);
        if (l !== null) { load = l; loadAt = now; }
        if (engineOn && l !== null && l >= c.hardLoad) hardAt = now;
        // hot oil / coolant asks for a minimum only while the engine runs (stopped, the car's own pump cools on)
        hot = engineOn && ((isNum(d.oil) && d.oil >= c.hotOil) || (isNum(d.coolant) && d.coolant >= c.hotCoolant));
        if (engineOn && isNum(d.boost) && (peakBoost === null || d.boost > peakBoost || now - peakAt > 600000)) { peakBoost = d.boost; peakAt = now; }
        if (!dt) return;
        if (rpmKnown && !engineOn) heat -= c.offFactor * dt / c.maxSec;
        else if (l === null) { /* load unknown: hold */ }
        else {
            const target = l > c.lightLoad ? l : 0;           // light load cools all the way down
            if (target > heat) heat += (target - heat) * Math.min(1, dt / c.riseSec);
            else heat = Math.max(target, heat - dt / c.maxSec);
        }
        heat = clamp(heat, 0, 1);
    }

    function state(now) {
        const fresh = loadAt !== null && isNum(now) && now - loadAt <= c.staleMs;
        let sec = Math.ceil(heat * c.maxSec - 1e-9), why = 'load';
        if (hot && sec < c.hotMinSec) { sec = c.hotMinSec; why = 'hot'; }
        // right after hard load never "fine": what is left of hardHoldSec (counting down), engine running
        const hold = hardAt !== null && isNum(now) && (engineOn || at === null) ? Math.ceil(c.hardHoldSec - (now - hardAt) / 1000) : 0;
        if (hold > sec) { sec = hold; why = 'load'; }
        if (sec < c.showFromSec) { sec = 0; why = 'ok'; }
        if (!engineOn && at !== null) why = sec ? 'off' : 'ok';
        if ((at === null && !restored) || (engineOn && !fresh && why === 'ok')) why = 'nodata';
        return { sec, heat, load: fresh ? load : null, peakBoost, engineOn, hot, why };
    }

    return { sample, state, save: () => ({ heat, at, hardAt }) };
}

module.exports = { createCooldown };

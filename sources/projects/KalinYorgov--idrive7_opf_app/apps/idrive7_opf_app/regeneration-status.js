'use strict';
/**
 * regeneration-status.js - when a petrol particulate filter (OPF) burns its soot.
 *
 * A diesel engine unit says so itself (DDE 44BB: requested / running). The petrol engine unit (DME8FF_R:
 * B48 / B58 / B38) has no such status: its filter mostly cleans itself on the move, when the filter is hot
 * and the engine cuts fuel on overrun (lifting off the throttle), so oxygen reaches the hot soot. BurnWatch
 * infers that from what the DME does report:
 *
 *   hot      the filter temperature (579B, else the one before it) at or above HOT_C
 *   burning  hot, and either the DME is cutting fuel on overrun (4AD6 bit 0) or the soot mass fell by
 *            DROP_G or more within the last DROP_MS
 *   event    starts with the first burning sample, ends after QUIET_MS without one. An event that burnt
 *            less than MIN_BURN_G is dropped (a hot overrun with nothing to burn); one that left little soot
 *            (or the DME restarted its "time since the last successful regeneration", 5784) is 'completed',
 *            otherwise 'partial'
 *   unseen   5784 going back while no event was watched: the DME counted a regeneration while the app was
 *            not looking ('not watched')
 *
 * The thresholds are estimates for these engines, not BMW figures.
 */
const HOT_C = 600;          // °C in the filter: soot oxidises with oxygen from here
const DROP_G = 0.05;        // g of soot gone ...
const DROP_MS = 30000;      // ... within this long counts as burning
const QUIET_MS = 45000;     // an event ends after this long without burning
const MIN_BURN_G = 0.05;    // events that burnt less are not reported
const WINDOW_MS = 90000;    // soot samples kept for the drop and the start value

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** For cluster_notifications.js (written for the DDE's 44BB): 0 = idle, 4 = running. */
function regenerationState(raw) {
    if (raw === 0) return 'idle';
    if (raw === 4) return 'running';
    return null;
}

class BurnWatch {
    constructor() { this.reset(); }

    reset() {
        this.window = [];       // [t, soot]
        this.event = null;      // { t0, date, sootStart, sootMin, peakT, burnMs, cutMs, lastBurn, lastT, dmeReset }
        this.lastSince = null;  // the previous 5784 reading (s)
        this.burning = false;
    }

    /**
     * One sample: { t (ms, steady clock), date (ms, wall clock), soot (g), temp (°C, in the filter),
     * fuelCut (0/1), since (s, 5784) }; missing values are null. Returns a finished event or null:
     * { date, sootStart, sootEnd (the lowest reached), burnt, durS (first to last burning sample), burnS, cutS, peakT,
     *   result: 'completed' | 'partial' | 'not watched' }
     */
    push(s) {
        const t = s.t;
        if (isNum(s.soot)) {
            this.window.push([t, s.soot]);
            while (this.window.length && t - this.window[0][0] > WINDOW_MS) this.window.shift();
        }
        const recent = this.window.filter((p) => t - p[0] <= DROP_MS);
        const top = recent.length ? Math.max(...recent.map((p) => p[1])) : null;
        const dropped = isNum(s.soot) && isNum(top) && top - s.soot >= DROP_G;
        const hot = isNum(s.temp) && s.temp >= HOT_C;
        const cut = s.fuelCut === 1;
        this.burning = hot && (cut || dropped);

        // the DME restarted its time since the last successful regeneration
        let dmeReset = false;
        if (isNum(s.since)) {
            if (isNum(this.lastSince) && s.since < this.lastSince - 600) dmeReset = true;
            this.lastSince = s.since;
        }

        let out = null;
        const e = this.event;
        if (this.burning) {
            if (!e) {
                const start = this.window.length ? Math.max(...this.window.map((p) => p[1])) : s.soot;
                this.event = { t0: t, date: s.date, sootStart: isNum(start) ? start : null, sootMin: s.soot, peakT: s.temp,
                    burnMs: 0, cutMs: 0, lastBurn: t, lastT: t, dmeReset };
            } else {
                const dt = Math.min(5000, Math.max(0, t - e.lastT));
                e.burnMs += dt;
                if (cut) e.cutMs += dt;
                e.lastBurn = t;
            }
        }
        const cur = this.event;
        if (cur) {
            if (isNum(s.soot)) cur.sootMin = isNum(cur.sootMin) ? Math.min(cur.sootMin, s.soot) : s.soot;
            if (isNum(s.temp)) cur.peakT = isNum(cur.peakT) ? Math.max(cur.peakT, s.temp) : s.temp;
            if (dmeReset) cur.dmeReset = true;
            cur.lastT = t;
            if (!this.burning && t - cur.lastBurn >= QUIET_MS) {
                out = this.finish(cur);
                this.event = null;
            }
        } else if (dmeReset) {
            out = { date: s.date, result: 'not watched' };
        }
        return out;
    }

    finish(e) {
        const end = e.sootMin;                  // the lowest it got (afterwards it builds up again)
        const burnt = isNum(e.sootStart) && isNum(e.sootMin) ? e.sootStart - e.sootMin : null;
        if (!e.dmeReset && !(isNum(burnt) && burnt >= MIN_BURN_G)) return null;
        const clean = isNum(end) && isNum(e.sootStart) && (end <= 0.2 || end <= e.sootStart * 0.15);
        return {
            date: e.date, sootStart: e.sootStart, sootEnd: end, burnt,
            durS: Math.round((e.lastBurn - e.t0) / 1000), burnS: Math.round(e.burnMs / 1000), cutS: Math.round(e.cutMs / 1000),
            peakT: e.peakT, result: e.dmeReset || clean ? 'completed' : 'partial',
        };
    }

    /** The event in progress (for the screen), or null. */
    current(t) {
        const e = this.event;
        return e ? { since: ((this.burning ? t : e.lastBurn) - e.t0) / 1000, sootStart: e.sootStart, sootMin: e.sootMin, peakT: e.peakT, burning: this.burning } : null;
    }
}

module.exports = { BurnWatch, regenerationState, HOT_C, DROP_G, DROP_MS, QUIET_MS, MIN_BURN_G };

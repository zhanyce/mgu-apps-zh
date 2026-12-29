'use strict';
/**
 * bc_button.js - the BC button at the end of the left (indicator) stalk, read only.
 *
 * The car sends the stalk's switches over SOME/IP: de.bmw.body.Light, fields IndicatorSteeringColumn and
 * IndicatorSteeringColumnComplete, value { operationColumnStalks: n }. Bit 64 is set while BC is held and clears when
 * it is let go; the other bits are the indicators and the high beam (a press with an indicator on still counts); 255 is
 * "no value". The car repeats the value many times a second, and both fields carry it. (Facts from other iDrive 7
 * projects that saw it on their cars: ShakHybridLab/apps, jaimeen77-cmyk/apps; no code taken.)
 *
 * Listening only: the stock cluster still does its own BC step (its next page) on every press, and an app can't stop it.
 *
 *   const bc = new BcButton(() => toggle());
 *   extra['de.bmw.body.Light'] = { IndicatorSteeringColumn: (v) => bc.value(v), IndicatorSteeringColumnComplete: (v) => bc.value(v) };
 */
const LIGHT_IF = 'de.bmw.body.Light';
const FIELDS = ['IndicatorSteeringColumn', 'IndicatorSteeringColumnComplete'];
const BC_BIT = 64;
const INVALID = 255;
const AGAIN_MS = 250;      // two presses closer than this are one (a bouncing contact, or the two fields)

/** The stalk number in a value (a struct with operationColumnStalks, or a bare number), or null. */
function stalksOf(v) {
    let n = v;
    if (v && typeof v === 'object') {
        const k = Object.keys(v).find((f) => /^operationColumnStalks$/i.test(f));
        n = k === undefined ? NaN : Number(v[k]);
    }
    return typeof n === 'number' && isFinite(n) && n !== INVALID ? n : null;
}

class BcButton {
    /** onPress(): once per press (on the press, not the release). now(): the clock (tests). */
    constructor(onPress, now) {
        this.onPress = onPress;
        this.now = now || Date.now;
        this.down = null;          // null: nothing seen yet; a button already held when the app starts is not a press
        this.at = -Infinity;       // when the last press counted
        this.presses = 0;
    }

    /** Feed a value of either field. */
    value(v) {
        const n = stalksOf(v);
        if (n === null) return;
        const down = (n & BC_BIT) !== 0, was = this.down;
        this.down = down;
        if (!down || was !== false) return;
        const t = this.now();
        if (t >= this.at && t - this.at < AGAIN_MS) return;
        this.at = t;
        this.presses++;
        try { this.onPress(); } catch (e) { /* the caller's own trouble */ }
    }

    /** The source went away: a press half seen is dropped, the next value starts afresh. */
    reset() { this.down = null; }
}

module.exports = { BcButton, stalksOf, LIGHT_IF, FIELDS, BC_BIT };

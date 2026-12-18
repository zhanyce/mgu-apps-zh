'use strict';
/**
 * shiftmode.js - is the driver shifting by hand (the lever in M or the paddles), read only (T766, I103, I177).
 *
 * Two sources, either may be missing on a car:
 *   program: MDrive dataDisplayGearbox.displayProgramGearbox, the gearbox's own programme as the cluster shows it:
 *            0 DUNKELSCHALTUNG (plain D), 1 S_MINUS_PROGRAMM, 2 M_MINUS_PROGRAMM, 3 L, 4 C, 5 B, 7 or else no value
 *   paddle:  FES operationPaddleSwitch: 5 and 6 a debounced tap (minus, plus), 7 a long pull on minus, 8 a long pull
 *            on plus (back to automatic); 1 and 2 (not yet debounced), 3 (fault) and 15 (no value) are not used
 * Rules (upstream #193, cruzen991/Cluster):
 *   - M counts only after it held 2 s with no other programme between (a car that flips between S and M while the
 *     programme settles is not hand shifting);
 *   - a paddle tap from D or S gives a hand shift the gearbox ends by itself and nothing shows that, so it is taken to
 *     end 8 s after the last tap; a long pull on plus ends it at once;
 *   - P, R or N on the selector ends it all.
 * state(stage, t) -> { program: 'D' | 'S' | 'M' | 'L' | 'C' | 'B' | undefined, hand: true | false | undefined }
 * hand is undefined while neither source has said anything, so an app can tell "not hand shifting" from "not known".
 */
const PROGRAMS = { DUNKELSCHALTUNG: 'D', S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', L: 'L', C: 'C', B: 'B',
    L_MINUS_PROGRAMM: 'L', C_MINUS_PROGRAMM: 'C', B_MINUS_PROGRAMM: 'B',
    0: 'D', 1: 'S', 2: 'M', 3: 'L', 4: 'C', 5: 'B' };
const M_HOLD_MS = 2000;
const PADDLE_MS = 8000;

/** The programme letter of a raw displayProgramGearbox (a name or a wire number, or the struct), or undefined. */
function programOf(v) {
    const x = v !== null && typeof v === 'object' ? v.displayProgramGearbox : v;
    return x === undefined || x === null ? undefined : PROGRAMS[x];
}

/** A raw operationPaddleSwitch -> 'tap' | 'plus' (long pull on plus) | undefined. */
function paddleOf(v) {
    const x = v !== null && typeof v === 'object' ? v.operationPaddleSwitch : v;
    const n = typeof x === 'number' ? x : typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : NaN;
    if (n === 5 || n === 6 || n === 7) return 'tap';
    if (n === 8) return 'plus';
    return undefined;
}

class ShiftMode {
    constructor() { this.program = undefined; this.mSince = null; this.tapAt = null; this.seen = false; }

    /** One programme value at t (ms). No value forgets the programme. */
    feedProgram(v, t) {
        const p = programOf(v);
        this.seen = true;
        if (p !== 'M') this.mSince = null;
        else if (this.program !== 'M' || this.mSince === null) this.mSince = t;
        this.program = p;
    }

    /** One paddle value at t (ms). */
    feedPaddle(v, t) {
        const p = paddleOf(v);
        if (p === undefined) return;
        this.seen = true;
        this.tapAt = p === 'tap' ? t : null;
    }

    state(stage, t) {
        if (!this.seen) return { program: this.program, hand: undefined };
        if (stage === 'P' || stage === 'R' || stage === 'N') { this.tapAt = null; return { program: this.program, hand: false }; }
        const m = this.program === 'M' && this.mSince !== null && t - this.mSince >= M_HOLD_MS;
        const tap = this.tapAt !== null && t - this.tapAt >= 0 && t - this.tapAt < PADDLE_MS;
        return { program: this.program, hand: m || tap };
    }
}

ShiftMode.programOf = programOf;
ShiftMode.paddleOf = paddleOf;
ShiftMode.M_HOLD_MS = M_HOLD_MS;
ShiftMode.PADDLE_MS = PADDLE_MS;
module.exports = ShiftMode;

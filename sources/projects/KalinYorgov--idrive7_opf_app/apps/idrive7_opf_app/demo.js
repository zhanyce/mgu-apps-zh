'use strict';
/**
 * demo.js - a made-up petrol particulate filter (OPF) for the PC preview, the emulator and a bench unit
 * (nothing answers UDS there).
 *
 * A drive in a loop, sped up so one loop takes about two minutes: town driving (the filter at 400-500 °C,
 * soot building up), then a motorway stretch that heats the filter past 600 °C, then lifting off the
 * throttle (overrun fuel cut): oxygen reaches the hot soot and it burns off. The DME's time since the
 * last successful regeneration starts again when most of it has gone.
 */
const LOOP_S = 120;               // one loop of the drive, s (demo time)
const SOOT_PER_S = 0.012;         // g per demo second in town

class DemoOpf {
    constructor(threshold) {
        this.thr = threshold || 5;
        this.t = Date.now();
        this.speed = 1;
        this.elapsed = 0;
        this.soot = this.thr * 0.55;
        this.since = 41 * 3600;       // s of engine time since the last successful regeneration
        this.temp = 430;
        this.cut = 0;
    }

    /** Start with a nearly full filter, just before the motorway stretch. */
    restartCycle() {
        this.t = Date.now();
        this.soot = this.thr * 0.92;
        this.elapsed = LOOP_S * 0.45;
    }

    /** Advance to now and return the values as the engine unit would (in real units). */
    sample() {
        const now = Date.now(), dt = Math.min(2, Math.max(0, (now - this.t) / 1000)) * this.speed;
        this.t = now;
        this.elapsed += dt;
        this.since += dt * 60;
        const phase = (this.elapsed % LOOP_S) / LOOP_S;       // 0..0.5 town, 0.5..0.75 motorway, 0.75..1 overrun
        let target;
        if (phase < 0.5) { target = 440 + 50 * Math.sin(this.elapsed / 4); this.cut = 0; }
        else if (phase < 0.75) { target = 660; this.cut = 0; }
        else { target = 700; this.cut = Math.sin(this.elapsed * 1.3) > -0.4 ? 1 : 0; }
        this.temp += (target - this.temp) * Math.min(1, dt * 0.25);
        if (this.cut && this.temp > 600) {
            this.soot = Math.max(0.1, this.soot - dt * 0.09);
            if (this.soot < 0.3 && this.since > 600) this.since = 0;
        } else if (phase < 0.5) {
            this.soot += dt * SOOT_PER_S * (0.7 + 0.6 * Math.random());
        }
        const noise = (a) => 0.5 * a * Math.sin(this.elapsed * 0.8 + a);
        return {
            soot: this.soot,
            sootModel: this.soot * 1.04 + 0.05,
            ash: 6.8,
            load: 6.8 + this.soot,
            dp: 6 + this.soot * 2.2 + (phase >= 0.5 && phase < 0.75 ? 9 : 3) + noise(1),
            tIn: this.temp + noise(4),
            tBefore: this.temp + 35 + noise(5),
            tAfter: this.temp - 25 + noise(4),
            fuelCut: this.cut,
            since: this.since,
            ashKm: 128400,
            adaptKm: 31862,
            dpCorr: 0.87,
        };
    }
}

module.exports = { DemoOpf };

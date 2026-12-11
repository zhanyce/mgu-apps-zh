'use strict';
/**
 * logic.js - the pure parts of M Logo Overlay (no I/O, Node 8).
 *
 *   driveModeOf(raw)          FES statusFESVehicleDynamicSwitchHMI.actualValueModeDrivingExperience ->
 *                             'sportplus' | 'sportind' | 'sport' | 'comfort' | null (Horology Cluster's decoding)
 *   allowed(mode, when)       the "When to show" setting against the drive mode
 *   decide(s, now, since, cfg) -> { want, reason, since }: whether the logo may show now. Every condition must hold
 *                             for showHoldMs first; any failing one gives want false at once, with its reason
 *   boxOf(v, logo, cfg)       the logo's rect inside the strip layer [x, y, w, h] (layer px) from the settings:
 *                             its centre logoShift px right of the panel's middle (negative: left) and logoLift px
 *                             above its bottom edge, logoSize px high; kept inside the layer with its shadow
 *   shadowOf(v, box)          the shadow under the logo [dx, dy (px), mask 0|1, opacity], from the Shadow setting and the
 *                             logo's drawn height (it scales with Size)
 *   levelOf(v)                the brightness 0..1
 *   readSettings(get, schema) the saved settings checked against app.json (a bad value -> its default)
 */
const { clean } = require('./settings_check');

function driveModeOf(raw) {
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    if (typeof v === 'number') {
        if (v === 2 || v === 23 || v === 28) return 'sportplus';       // Sport+, PHEV Sport+, Sport Boost
        if (v === 3 || v === 16) return 'sportind';                    // Sport Individual, PHEV Sport Individual
        if (v === 1 || v === 15) return 'sport';                       // Sport, PHEV Sport
        if (((v >= 4 && v <= 10) || (v >= 17 && v <= 21)) && Math.floor(v) === v) return 'comfort';   // Comfort, Eco, Adaptive; Hybrid, Electric
        return null;
    }
    if (typeof v !== 'string') return null;
    const s = v.trim().toUpperCase();
    if (s.indexOf('SPORT_EXPERT') === 0 || s === 'PHEV_SPORT_PLUS' || s === 'BOOST') return 'sportplus';
    if (s.indexOf('SPORT_INDIVIDUAL') === 0 || s === 'PHEV_SPORT_INDIVIDUAL') return 'sportind';
    if (s.indexOf('SPORT') === 0 || s === 'PHEV_SPORT_STANDARD') return 'sport';
    if (s.indexOf('COMFORT') === 0 || s.indexOf('ECO') === 0 || s.indexOf('ADAPTIVE') === 0 || s.indexOf('PHEV_HYBRID') === 0 || s.indexOf('PHEV_ELECTRIC') === 0) return 'comfort';
    return null;
}

/** 'always': any mode, none too; 'sport': Sport, Sport Individual, Sport+; 'comfort': every mode but those (Horology then has Sport). */
function allowed(mode, when) {
    if (when === 'always') return true;
    if (!mode) return false;
    const sporty = mode === 'sport' || mode === 'sportind' || mode === 'sportplus';
    return when === 'sport' ? sporty : when === 'comfort' ? !sporty : false;
}

const REASONS = {
    off: 'Off: BMW\'s own cluster, untouched',
    kill: 'Off: the kill file is there',
    tripped: 'Stopped after repeated errors: turn the logo off and on',
    error: 'Waiting: an error just now',
    mode: 'Waiting for the drive mode set in When to show',
    renderer: 'Waiting for the cluster renderer',
    held: 'BMW holds the cluster panel: asking again shortly',
    other: 'Gave way to another app on the cluster',
    hold: 'About to show',
    showing: 'Showing on the cluster',
};

/**
 * s = { logoOn, killed, tripped, lastErrorAt, mode, when, link, target, holder, heldUntil, others (count), busy,
 *       yieldUntil }. since: when every condition last started holding (or null).
 */
function decide(s, now, since, cfg) {
    const S = cfg.safety;
    const fail = (reason) => ({ want: false, reason, since: null });
    if (s.logoOn !== true) return fail('off');
    if (s.killed) return fail('kill');
    if (s.tripped) return fail('tripped');
    if (typeof s.lastErrorAt === 'number' && now - s.lastErrorAt >= 0 && now - s.lastErrorAt < S.showHoldMs) return fail('error');
    if (!allowed(s.mode, s.when)) return fail('mode');
    if (s.link !== 'ready') return fail('renderer');
    if (s.target === 'waiting' || s.target === 'parked') return fail('held');
    if (typeof s.heldUntil === 'number' && now < s.heldUntil && now >= s.heldUntil - cfg.renderer.heldBackoffMs) return fail('held');
    if (s.others > 0 || s.busy) return fail('other');
    if (typeof s.yieldUntil === 'number' && now < s.yieldUntil && now >= s.yieldUntil - cfg.yield.yieldMs) return fail('other');
    // a backward clock jump starts the hold again
    const t0 = typeof since === 'number' && since <= now ? since : now;
    if (now - t0 < S.showHoldMs) return { want: false, reason: 'hold', since: t0 };
    return { want: true, reason: 'showing', since: t0 };
}

/** The logo's rect in the strip (layer px): logo = { w, h, pad } of the asset (pad: its transparent border). */
function boxOf(v, logo, cfg) {
    const R = cfg.strip, drawnH = Math.max(8, Number(v.logoSize) || 40);
    const k = drawnH / (logo.h - 2 * logo.pad), w = logo.w * k, h = logo.h * k, m = (logo.haloPad || 0) * k;
    const cx = 960 - R.x + (Number(v.logoShift) || 0), cy = 720 - R.y - (Number(v.logoLift) || 0);
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const r = (x) => Math.round(x * 100) / 100;
    return [r(clamp(cx - w / 2, m, R.w - w - m)), r(clamp(cy - h / 2, -h / 2, R.h - h / 2)), r(w), r(h)];
}

// [dx, dy] as shares of the logo's drawn height, the mask (0 the soft one, 1 the halo), the opacity: Light a soft drop
// shadow down and right; Strong a dark halo all round, nearly centred, as BMW's own eDrive badge on the cluster
const SHADOW = { off: null, light: [0.045, 0.065, 0, 0.55], strong: [0.0, 0.02, 1, 0.92] };
function shadowOf(v, box) {
    const s = Object.prototype.hasOwnProperty.call(SHADOW, v.shadow) ? SHADOW[v.shadow] : SHADOW.light, h = box[3] || 0;
    const r = (x) => Math.round(x * 100) / 100;
    return s ? [r(h * s[0]), r(h * s[1]), s[2], s[3]] : [0, 0, 0, 0];
}

const levelOf = (v) => Math.max(0.05, Math.min(1, (Number(v.bright) || 100) / 100));

function readSettings(get, schema) {
    const raw = {};
    (schema || []).forEach((s) => { let v; try { v = get(s.key); } catch (e) { v = undefined; } if (v !== undefined) raw[s.key] = v; });
    return clean(schema, raw);
}

module.exports = { driveModeOf, allowed, decide, boxOf, shadowOf, SHADOW, levelOf, readSettings, REASONS };

'use strict';
/**
 * qm_ambient.js - Queensland Motorsport "boost light": the car's interior ambient light follows boost and revs.
 *
 *   - Off by default (setting ambientBoost). On: the driver's own colour normally, the boost colour while boost is
 *     over half the boost limit, the peak colour at 85 % of it or at the shift point (setting ambientShift), and the
 *     driver's own colour back once boost has been low for 1.5 s. Switched off: the driver's own colour back.
 *   - Colours are the numbered colours of the car's own ambient light menu (1-12; which colour a number is depends
 *     on the car), set through ComfortFunctionIuK.ambientLightInteriorColour, a SOME/IP setter the head unit offers
 *     apps (no root, no diagnostic writes). A write names only the colour, so brightness and the light's other
 *     settings stay as the driver has them. The driver's own colour is the last one not set by this app.
 *   - At most one write each 1.5 s, only a colour the car does not show already, never from demo data.
 *   - Based on the MGU App Kit's Ambient config (cauliflowermossgrape/idrive7-apps, MIT): the request struct and
 *     the write pacing.
 *
 *   const amb = require('./qm_ambient').start(ctx, { data: () => ({ boost, boostMax, rpm, red, demo }) })
 */
const LIGHT = 'de.bmw.infotainment.misc.ComfortFunctionIuK';
const SLOTS = 12;
const MIN_GAP_MS = 1500, HOLD_MS = 1500, TICK_MS = 200, PREVIEW_MS = 4000;
const UNFILLED = 'SIGNAL_UNBEFUELLT';
const isNum = (x) => typeof x === 'number' && isFinite(x);

/* FARBAUSWAHL_n or n -> n (1..12), or null. */
function slotOf(raw) {
    const m = /^FARBAUSWAHL_(\d+)$/.exec(String(raw));
    const n = m ? Number(m[1]) : Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= SLOTS ? n : null;
}
/* The ambientLightInteriorColour struct that sets colour n and leaves everything else "not filled". */
function request(n) {
    return {
        controlMenuAmbientePanoramicRoofInteriorLighting: 'FARBAUSWAHL_' + n,
        controlModeAmbientePanoramicRoofInteriorLighting: UNFILLED,
        controlDynamicInteriorLighting: UNFILLED,
        controlDynamicAmbienteInteriorLighting: UNFILLED,
        controlHueInteriorLighting: 4095,
        controlHueValueLayer1IndividualGroup: 255,
        controlHueValueLayer2IndividualGroup: 255,
        controlHueValueLayer3IndividualGroup: 255,
        controlBrightnessValueBrightnessOffsetAmbientePanoramicRoofInteriorLighting: 255,
    };
}

/** The level boost and revs ask for: 'peak', 'boost' or 'calm'. */
/** from: the share of the boost gauge where the boost colour starts (setting ambientFrom; half by default) */
function levelOf(s, shiftOn, from) {
    const max = s.boostMax || 37, f = from > 0 && from < 0.85 ? from : 0.5;
    if (shiftOn && isNum(s.rpm) && isNum(s.red) && s.rpm >= s.red) return 'peak';
    if (isNum(s.boost) && s.boost >= max * 0.85) return 'peak';
    if (isNum(s.boost) && s.boost >= max * f) return 'boost';
    return 'calm';
}

function start(ctx, src) {
    const { settings, log } = ctx;
    let proxy = null, slot = null, own = null, ours = null, busy = false, last = -Infinity, lowSince = 0, level = 'calm', wasOn = false, started = false;
    let prevN = null, prevUntil = 0, restore = false;     // a colour tried from the settings (preview)
    // what happened, for the settings' status line: did the car's light answer, did the last colour go through
    let note = '', writes = 0, fails = 0, lastErr = '', watchErr = '';

    function write(n, why) {
        if (busy || !proxy || n === slot || Date.now() - last < MIN_GAP_MS) return;
        busy = true; last = Date.now();
        if (why !== 'own') ours = n; else ours = null;
        log.info('ambient: colour ' + n + ' (' + why + ')');
        Promise.resolve().then(() => ctx.signals.set(proxy, 'ambientLightInteriorColour', request(n)))
            .then(() => { writes++; lastErr = ''; })
            .catch((e) => { fails++; lastErr = String(e && e.message || e); log.warn('ambient: colour ' + n + ': ' + lastErr); })
            .then(() => { busy = false; });
    }

    async function begin() {
        if (started) return;
        started = true;
        try {
            const w = await ctx.signals.watch(LIGHT, '1', {
                statusAmbientLightInteriorColour: (v) => {
                    const n = slotOf(v && v.statusMenuAmbientePanoramicRoofInteriorLighting);
                    if (n === null || n === slot) return;
                    slot = n;
                    if (n !== ours) { own = n; ours = null; }        // a colour the driver picked
                },
            }, log, { pollMs: 5000 });
            proxy = w && w.proxy;
            if (w && w.error) { watchErr = String(w.error); log.warn('ambient: ' + w.error); }
            if (!proxy) log.warn('ambient: the car\'s ambient light does not answer');
        } catch (e) { log.warn('ambient: ' + (e && e.message || e)); }
    }

    const tick = () => {
        try {
            // a colour tried from the settings: shown PREVIEW_MS, then the driver's own colour back
            if (prevN !== null) {
                if (Date.now() < prevUntil) { write(prevN, 'preview'); return; }
                prevN = null; restore = true;
            }
            if (restore && settings.get('ambientBoost') !== true) {
                if (own === null || slot === own) restore = false; else { write(own, 'own'); return; }
            } else restore = false;
            const on = settings.get('ambientBoost') === true;
            if (!on) {
                if (wasOn && own !== null && ours !== null) write(own, 'own');      // switched off: the driver's colour back
                if (ours === null) wasOn = false;
                return;
            }
            wasOn = true;
            begin();
            const s = src.data();
            if (s.demo) return;
            const want = levelOf(s, settings.get('ambientShift') !== false, Number(settings.get('ambientFrom')) / 100);
            const now = Date.now();
            if (want !== 'calm') { level = want === 'peak' || level !== 'peak' ? want : level; lowSince = 0; }
            else if (level !== 'calm') { if (!lowSince) lowSince = now; if (now - lowSince >= HOLD_MS) level = 'calm'; }
            const n = level === 'peak' ? Number(settings.get('ambientPeakColour')) : level === 'boost' ? Number(settings.get('ambientBoostColour')) : own;
            if (n >= 1 && n <= SLOTS) write(n, level === 'calm' ? 'own' : level);
        } catch (e) { log.warn('ambient: ' + (e && e.stack || e)); }
    };
    const timer = setInterval(tick, TICK_MS);
    if (timer.unref) timer.unref();
    /** Show colour n in the cabin for a few seconds (the settings' colour swatches), the driver's own back after. */
    function preview(n) {
        n = Number(n);
        if (!(n >= 1 && n <= SLOTS)) return;
        begin();
        prevN = n; prevUntil = Date.now() + PREVIEW_MS;
        last = -Infinity;      // at once, not after the 1.5 s gap
    }
    /** One line for the settings: whether the car's light answers and whether colours go through. */
    function status() {
        if (!started) return 'Not connected yet: tap a colour below to test it';
        if (!proxy) return 'The car\'s ambient light doesn\'t answer' + (watchErr ? ' (' + watchErr.slice(0, 60) + ')' : '') + ': this car may need another way to set it';
        if (fails && !writes) return 'The car refuses the colour change' + (lastErr ? ' (' + lastErr.slice(0, 60) + ')' : '');
        if (slot === null) return 'Connected · the car hasn\'t said its colour yet (ambient light switched on?)';
        return 'Connected · colour ' + slot + ' now' + (own !== null ? ' · yours: ' + own : '') + (writes ? ' · ' + writes + ' set' : '') + (fails ? ', ' + fails + ' refused' : '');
    }
    return { stop: () => clearInterval(timer), state: () => ({ slot, own, level, preview: prevN, ready: !!proxy, status: status() }), preview };
}

module.exports = { start, request, slotOf, levelOf };

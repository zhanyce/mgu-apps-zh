'use strict';
/**
 * qm_wheel.js - the steering-wheel shortcut (setting wheelHold, Off by default): HOLD the cruise control's Cancel key
 * and QM opens / closes the exhaust flap, switches the MHD map, starts / stops or marks a log, or flips Max Cooling,
 * the cabin light, the boost light, the cluster widget or the HUD (setting wheelAction).
 *
 * Adapted from the MGU App Kit's apps/live_adjustments/cancel_hold.js (MIT, cauliflowermossgrape/idrive7-apps,
 * Engine Config 0.9.24), which uses the same key for xDrive:
 *   the head unit gets no event for this key. The BDC (body domain controller, 0x40) reads the steering-wheel keys
 *   over LIN and reports them by UDS 22, under a DID that depends on the BDC variant:
 *     - BDC_G05: 0xE4B4 LENKRAD_MFL_TASTEN, STAT_FGR_OFF (byte index 5) is Cancel, 00 / 01 pressed;
 *     - BDC_G11: 0xD081 LENKRAD_MFL, no field documented as Cancel: learned once (Settings, Learn).
 *   D081 is tried first, E4B4 when it is refused. Reads only (the kit's ReadOnlyDiag: no session, no write can go out
 *   through it), every 250 ms, only while the setting is on and the ignition is on (nothing sent with it off, so the
 *   car's network is never kept awake), and paused while Stop all is on.
 *
 * Cancel on its own does nothing unless the cruise control is running (then it cancels it, as always). Only a hold
 * counts (2, 3 or 4 s, setting wheelHoldMs): a short press can fall between two polls, and a hold can't happen by
 * accident. After a fire the key must be let go first.
 *
 *   const W = new Wheel(ctx, { fire: (action) => Promise, window: () => bool, stopped: () => bool });
 *   W.start(); W.view()  -> { mode, text, ... } for the settings page
 */
const BDC = 0x40;
const DIDS = [0xD081, 0xE4B4];
const KNOWN = { 0xE4B4: [[5, 0x01]] };
const DID_SGBD_INDEX = 0xF150;
const POLL_MS = 250;
const LEARN_HOLD_MS = 1500, LEARN_RELEASE_MS = 20000, REARM_MS = 1500, WAKE_MS = 10000;
const SETTING = 'wheelHold';           // off | learn | on
const SIGNATURE = 'wheelHoldKey';      // learned "E4B4:index=value,..." (hex values)

const hx = (b) => ('0' + (b & 0xFF).toString(16)).slice(-2).toUpperCase();
const hexOf = (bytes) => bytes.map(hx).join(' ');
const didHex = (d) => d.toString(16).toUpperCase();
function parseSignature(s) {
    if (typeof s !== 'string' || !s) return null;
    const out = s.split(',').map((p) => p.split('=')).filter((p) => p.length === 2)
        .map((p) => [parseInt(p[0], 10), parseInt(p[1], 16)]).filter((p) => p[0] >= 0 && p[1] >= 0);
    return out.length ? out : null;
}
function parseStored(s) {
    if (typeof s !== 'string' || !s) return null;
    const m = /^([0-9A-Fa-f]{4}):(.*)$/.exec(s);
    const sig = parseSignature(m ? m[2] : s);
    return sig ? { did: m ? parseInt(m[1], 16) : 0xD081, sig } : null;
}
const formatSignature = (sig) => sig.map((p) => p[0] + '=' + hx(p[1])).join(',');

class Wheel {
    constructor(ctx, opts) {
        this.ctx = ctx; this.log = ctx.log; this.settings = ctx.settings;
        this.fire = opts.fire;
        this.window = opts.window || (() => true);
        this.stopped = opts.stopped || (() => false);
        this.now = opts.now || (() => Date.now());
        this.link = opts.link || null;
        this.setTimer = opts.setTimer || ((fn, ms) => { const t = setInterval(fn, ms); if (t.unref) t.unref(); return t; });
        this.timer = null; this.polling = false;
        this.supported = null; this.didAt = 0; this.bdcIndex = null;
        this.bytes = null; this.idle = null; this.downAt = 0; this.firedFor = 0; this.blockedUntil = 0;
        this.learn = null; this.lastWake = 0; this.note = null; this.paused = false; this.last = null;
    }

    get mode() { const m = this.settings && this.settings.get(SETTING); return m === 'learn' || m === 'on' ? m : 'off'; }
    get holdMs() { const v = +(this.settings && this.settings.get('wheelHoldMs')); return v >= 1000 && v <= 6000 ? v : 2000; }
    get did() { return DIDS[this.didAt]; }
    get signature() {
        const st = parseStored(this.settings && this.settings.get(SIGNATURE));
        if (st && st.did === this.did) return st.sig;
        return KNOWN[this.did] || null;
    }
    active() {
        const wanted = this.mode !== 'off';
        const open = wanted && !this.stopped() && !!this.window();
        if (wanted && !open !== this.paused) {
            this.paused = !open;
            this.log.info('wheel: ' + (this.paused ? 'paused (ignition off or Stop all)' : 'watching the Cancel key'));
            if (this.paused) { this.downAt = 0; this.learn = null; }
        }
        if (!wanted) this.paused = false;
        return open;
    }

    start() {
        if (this.settings && this.settings.onChange) {
            this.settings.onChange((key) => {
                if (key !== SETTING) return;
                this.idle = null; this.learn = null; this.downAt = 0; this.note = null;
                if (this.supported === false) { this.supported = null; this.didAt = 0; this.bytes = null; }
                this.log.info('wheel: shortcut ' + this.mode);
            });
        }
        this.timer = this.setTimer(() => { this.poll().catch((e) => this.log.warn('wheel poll: ' + e)); }, POLL_MS);
    }
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

    async _link() {
        if (this.link) return this.link;
        const { ReadOnlyDiag } = require('./kit/readonly-diag');
        this.link = await new ReadOnlyDiag(this.ctx.signals, this.log, { gapMs: 25 }).init();
        return this.link;
    }

    async poll() {
        if (this.polling || this.supported === false || !this.active()) return;
        this.polling = true;
        try {
            const link = await this._link();
            if (!link.available) return;
            if (link.silent && link.silent(BDC) && this.now() - this.lastWake >= WAKE_MS) { this.lastWake = this.now(); link.wake(BDC); }
            if (this.bdcIndex === null) {
                const id = await link.read(BDC, DID_SGBD_INDEX);
                if (id && id[0] === 0x62) { this.bdcIndex = hexOf(id.slice(3)).replace(/ /g, '').replace(/^0+(?=.{6})/, ''); this.log.info('wheel: BDC ' + this.bdcIndex); }
            }
            this.onReply(await link.read(BDC, this.did));
        } finally { this.polling = false; }
    }

    onReply(uds) {
        if (!uds || !uds.length) return;
        const did = this.did, name = didHex(did);
        if (uds[0] === 0x7F) {
            if (this.supported !== true && this.didAt + 1 < DIDS.length) { this.log.info('wheel: BDC refused 22 ' + name + ', trying ' + didHex(DIDS[this.didAt + 1])); this.didAt++; this.idle = null; this.bytes = null; return; }
            this.supported = false;
            this.note = 'This car\'s body controller does not report the steering-wheel keys';
            this.log.warn('wheel: BDC refused 22 ' + name + ' (7F 22 ' + hx(uds[2]) + '): shortcut unavailable');
            return;
        }
        if (uds[0] !== 0x62 || uds[1] !== (did >> 8) || uds[2] !== (did & 0xFF)) return;
        if (this.supported !== true) this.log.info('wheel: BDC reports the wheel keys in ' + name + (KNOWN[did] ? ' (Cancel known)' : ' (Cancel to be learned)'));
        this.supported = true;
        const bytes = uds.slice(3), now = this.now();
        if (!this.bytes || hexOf(bytes) !== hexOf(this.bytes)) this.log.info('wheel ' + name + ' ' + hexOf(bytes));
        this.bytes = bytes;
        if (!this.idle) { this.idle = bytes.slice(); return; }
        if (this.mode === 'learn') this._learn(bytes, now);
        else if (this.mode === 'on') this._hold(bytes, now);
    }

    _diff(bytes) { const out = []; bytes.forEach((b, i) => { if (b !== this.idle[i]) out.push([i, b]); }); return out; }
    _learn(bytes, now) {
        const diff = this._diff(bytes), key = formatSignature(diff), L = this.learn;
        if (!L || !L.heldAt) {
            if (!diff.length) { this.learn = null; this.note = 'Hold Cancel about 3 s, then let go'; return; }
            if (!L || L.key !== key) { this.learn = { key, candidate: diff, since: now, heldAt: 0 }; return; }
            if (now - L.since >= LEARN_HOLD_MS) { L.heldAt = now; this.note = 'Got it · now let go of Cancel'; }
            return;
        }
        const back = L.candidate.filter((p) => bytes[p[0]] === this.idle[p[0]]);
        if (back.length) {
            this.log.info('wheel: learned Cancel = ' + formatSignature(back));
            this.settings.set(SIGNATURE, didHex(this.did) + ':' + formatSignature(back));
            this.settings.set(SETTING, 'on');
            this.note = 'Cancel learned · the shortcut is on';
        } else if (now - L.heldAt >= LEARN_RELEASE_MS) {
            this.learn = null;
            this.note = 'Not learned: that value stays after letting go · try again';
        }
    }
    _hold(bytes, now) {
        const sig = this.signature;
        const down = !!sig && sig.every((p) => bytes[p[0]] === p[1]);
        if (!down) { this.downAt = 0; return; }
        if (!this.downAt) this.downAt = now;
        if (now < this.blockedUntil || this.firedFor === this.downAt) return;
        if (now - this.downAt >= this.holdMs) {
            this.firedFor = this.downAt; this.blockedUntil = now + REARM_MS;
            const action = this.settings.get('wheelAction') || 'flap';
            this.log.info('wheel: Cancel held ' + (now - this.downAt) + ' ms -> ' + action);
            Promise.resolve().then(() => this.fire(action)).then((what) => { this.last = what || null; }).catch((e) => { this.log.error('wheel fire', e); this.last = 'did not work (' + String(e && e.message || e).slice(0, 60) + ')'; });
        }
    }

    view() {
        const sig = this.signature, s = this.holdMs / 1000;
        let text;
        if (this.mode === 'off') text = 'Off · turn on below';
        else if (this.supported === false) text = this.note;
        else if (this.paused) text = 'Waiting for the ignition' + (this.stopped() ? ' (Stop all is on)' : '');
        else if (this.mode === 'learn') text = this.note || 'Learn: hold Cancel about 3 s, then let go';
        else if (this.supported === null) text = 'Looking for the steering-wheel keys...';
        else if (!sig) text = 'Cancel not learned yet · pick Learn';
        else if (this.downAt) text = 'Cancel held ' + Math.min(s, Math.floor((this.now() - this.downAt) / 1000)) + ' / ' + s + ' s';
        else text = 'Hold Cancel ' + s + ' s' + (this.last ? ' · last: ' + this.last : '');
        return { mode: this.mode, ok: this.mode === 'on' && this.supported === true && !!sig, warn: this.supported === false, text };
    }
}

module.exports = { Wheel, parseSignature, parseStored, formatSignature, DIDS };

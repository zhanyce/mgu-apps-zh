'use strict';
/**
 * qm_faults.js - the Queensland Motorsport Fault Codes page: read every control unit's fault memory and clear it.
 *
 *   Scan : UDS 19 02 <mask> to every unit at once (0xDF, as BMW's own READ_PRIMARY_DTCS), and the engine unit's
 *          OBD-II codes (service 03, P-codes with plain-English names for the common ones).
 *   Clear: UDS 14 FF FF FF to every unit at once, then to each unit that still has faults (once more in the
 *          extended session 10 03, back to 10 01, where a unit refuses in the default one), and OBD service 04 to the
 *          engine unit; then a new scan. Tap CLEAR ALL twice (the second within 5 s).
 * The approach is the MGU App Kit's Fault Scanner (MIT, cauliflowermossgrape/idrive7-apps). This page has its own
 * diagnostic link, guarded (qm_guard.js) to reading plus exactly those clears and session changes.
 *
 * BMW fault codes are BMW's own hex codes: the head unit has no text for them (BMW's text database isn't free to
 * ship), so they show as unit + code + status, to look up by code; P-codes get a name.
 *
 *   const F = new FaultScanner({ signals, log, dataDir }); F.scan(); F.clearAll()
 *   drawFaults(cv, t, G, F, lay)
 */
const fs = require('fs');
const path = require('path');
const QMSave = require('./qm_save');      // files kept whole through a power cut
const { Diag, parseDtcReply, statusInfo, hex, NRC } = require('./kit/diag');
const { ECU } = require('./kit/ecus');
const QMGuard = require('./qm_guard');

const GOLD = '#f5b814', CREAM = '#f4f0e6', DIM = '#9ea2a9', RED = '#e5172f', GREEN = '#3ddc84', ORANGE = '#ff7a1a';
const KNOWN = {      // from the kit's Fault Scanner (MIT): faults seen on real cars
    '12:CDBA3B': 'FA-CAN message missing: fuel tank level / range (0x373)',
    '63:B7F8E5': 'Debug mode active (SSH open)',
    '63:B7F8F9': 'Head unit: reset',
};
/** OBD-II P-codes worth naming for a tuned petrol turbo (generic meanings, in our words). */
const PCODES = {
    P0010: 'Intake cam timing control circuit', P0011: 'Intake cam timing over-advanced', P0014: 'Exhaust cam timing over-advanced',
    P0087: 'Fuel rail pressure too low', P0088: 'Fuel rail pressure too high', P0089: 'Fuel pressure regulator performance',
    P0101: 'Air flow sensor range / performance', P0106: 'Manifold pressure sensor range / performance', P0111: 'Intake air temp sensor range',
    P0128: 'Coolant below thermostat temperature', P0130: 'O2 sensor circuit (bank 1 sensor 1)', P0171: 'System too lean (bank 1)',
    P0172: 'System too rich (bank 1)', P0174: 'System too lean (bank 2)', P0175: 'System too rich (bank 2)',
    P0191: 'Fuel rail pressure sensor range', P0234: 'Overboost', P0236: 'Boost pressure sensor range / performance',
    P0299: 'Underboost', P0300: 'Random / multiple misfire', P0301: 'Misfire cylinder 1', P0302: 'Misfire cylinder 2',
    P0303: 'Misfire cylinder 3', P0304: 'Misfire cylinder 4', P0305: 'Misfire cylinder 5', P0306: 'Misfire cylinder 6',
    P0307: 'Misfire cylinder 7', P0308: 'Misfire cylinder 8', P0324: 'Knock control system error', P0325: 'Knock sensor 1 circuit',
    P0335: 'Crankshaft position sensor circuit', P0340: 'Camshaft position sensor circuit', P0420: 'Catalyst efficiency low (bank 1)',
    P0430: 'Catalyst efficiency low (bank 2)', P0441: 'Evap purge flow incorrect', P0455: 'Evap large leak', P0456: 'Evap small leak',
    P0500: 'Vehicle speed sensor', P0507: 'Idle speed higher than expected', P0562: 'System voltage low', P0597: 'Thermostat heater circuit open',
    P0600: 'Engine unit communication', P0606: 'Engine unit processor', P0700: 'Gearbox control system fault', P1000: 'OBD readiness not complete',
    P2004: 'Intake runner control stuck open', P2096: 'Post-cat fuel trim too lean (bank 1)', P2097: 'Post-cat fuel trim too rich (bank 1)',
    P2187: 'Too lean at idle (bank 1)', P2188: 'Too rich at idle (bank 1)', P219A: 'Air / fuel imbalance (bank 1)',
    P2261: 'Turbo bypass valve mechanical', P2563: 'Turbo boost control position sensor range', P2599: 'Turbo boost control position sensor high',
    P0016: 'Crank / intake cam position correlation', P0017: 'Crank / exhaust cam position correlation', P0068: 'Manifold pressure / throttle position mismatch',
};
/** Clears this page may send, exactly; everything else stays read-only (qm_guard). */
function FAULT_WRITES(target, sid, data) {
    const d = Array.prototype.slice.call(data || []), s = sid & 0xFF;
    if (s === 0x14) return d.length === 3 && d[0] === 0xFF && d[1] === 0xFF && d[2] === 0xFF;      // clear all of a unit's faults
    if (s === 0x10) return d.length === 1 && (d[0] === 0x01 || d[0] === 0x03);                    // default / extended session
    if (s === 0x04) return d.length === 0 && ((target & 0xFF) === 0x12 || (target & 0xFF) === 0x13);  // OBD clear (engine unit)
    return false;
}
const SHARED = {};
Object.keys(ECU).forEach((a) => { SHARED[ECU[a]] = (SHARED[ECU[a]] || 0) + 1; });
const ecuName = (a) => (ECU[a] ? (SHARED[ECU[a]] > 1 ? ECU[a] + ' (0x' + hex(a) + ')' : ECU[a]) : 'Unit 0x' + hex(a));
const RETRY_NRC = [0x22, 0x31, 0x33, 0x7E, 0x7F];

/** OBD service 03 reply (43 [count] AB AB ...) -> ['P0171', ...] */
function parsePcodes(u) {
    if (!u || u[0] !== 0x43) return [];
    let b = u.slice(1);
    if (b.length % 2 === 1) b = b.slice(1);          // CAN: a count byte first
    const out = [];
    for (let i = 0; i + 1 < b.length; i += 2) {
        const v = (b[i] << 8) | b[i + 1];
        if (!v) continue;
        out.push('PCBU'[v >> 14] + ((v >> 12) & 3) + hex((v & 0xFFF), 3));
    }
    return out;
}

class FaultScanner {
    constructor(o) {
        this.signals = o.signals; this.log = o.log; this.file = path.join(o.dataDir, 'faults.json');
        this.diag = null; this.phase = 'idle'; this.msg = ''; this.replies = 0; this.armed = 0;
        this.scan_ = null;
        try { this.scan_ = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* none yet */ }
    }
    get last() { return this.scan_; }
    get busy() { return this.phase === 'scanning' || this.phase === 'clearing'; }
    count() { return this.scan_ ? this.scan_.ecus.reduce((a, e) => a + e.dtcs.length, 0) + (this.scan_.pcodes || []).length : 0; }
    /** the link, opened on first use (nothing on the car's buses until the page is used) */
    async link() {
        if (this.diag) return this.diag;
        const d = new Diag(this.signals, this.log);
        // the transport takes one request at a time and turns one away while busy (APP_REQUEST_TEMPORARILY_NOT_ACCEPTED):
        // more and longer retries than the default here (a scan is rare and can wait a few seconds)
        d.busyMs = 1500;
        const send = d.send.bind(d);
        d.send = (target, sid, data, opts) => send(target, sid, data, Object.assign({ maxRetries: 10 }, opts || {}));
        QMGuard.guard(d, this.log, FAULT_WRITES);
        await d.init();
        this.diag = d;
        return d;
    }
    /** the app's other diagnostic reads hold off while this page scans or clears (main.js checks .busy); a moment
     *  for one already on its way to finish */
    async quiet() { await new Promise((r) => setTimeout(r, 1200)); }
    async scan() {
        if (this.busy) return;
        this.phase = 'scanning'; this.msg = 'Asking every control unit'; this.replies = 0; this.started = Date.now();
        try {
            const d = await this.link();
            await this.quiet();
            const res = await d.functional(0x19, [0x02, 0x0C], { onReply: (e, n) => { this.replies = n; } });
            const ecus = [];
            res.forEach((uds, addr) => {
                const p = parseDtcReply(uds, [0x02, 0x0C]);
                ecus.push({ addr, dtcs: p.dtcs.map((x) => ({ code: x.code, status: x.status })), nrc: p.ok ? null : p.nrc });
            });
            // the engine unit's OBD codes (P-codes)
            let pcodes = [];
            try {
                const r = await d.physical(0x12, 0x03, [], 3000, (u) => u[0] === 0x43 || (u[0] === 0x7F && u[1] === 0x03));
                pcodes = parsePcodes(r);
            } catch (e) { this.log.warn('faults: OBD 03: ' + e); }
            ecus.sort((a, b) => b.dtcs.length - a.dtcs.length || a.addr - b.addr);
            this.scan_ = { at: Date.now(), ecus, pcodes };
            try { QMSave.write(this.file, JSON.stringify(this.scan_)); } catch (e) { this.log.warn('faults: save: ' + e); }
            const n = this.count();
            this.log.info('faults: ' + ecus.length + ' units answered, ' + n + ' faults' + (pcodes.length ? ' (' + pcodes.join(' ') + ')' : ''));
            this.msg = !ecus.length ? 'No control unit answered: ignition on?' : n ? '' : 'No faults stored';
            this.phase = 'done';
        } catch (e) {
            this.log.warn('faults: scan: ' + e);
            this.phase = 'error';
            this.msg = /TEMPORARILY_NOT_ACCEPTED|BUSY/i.test(String(e.message || e)) ? 'The car\'s diagnostic link is busy (another app using it?): try SCAN again in a moment' : 'Scan failed: ' + (e.message || e);
        }
    }
    async clearUnit(d, addr) {
        const ask = () => d.physical(addr, 0x14, [0xFF, 0xFF, 0xFF], 8000, (u) => u[0] === 0x54 || (u[0] === 0x7F && u[1] === 0x14));
        const session = (n) => d.physical(addr, 0x10, [n], 3000, (u) => (u[0] === 0x50 && u[1] === n) || (u[0] === 0x7F && u[1] === 0x10));
        let r = await ask();
        if (!r) r = await ask();
        if (r && r[0] === 0x7F && RETRY_NRC.indexOf(r[2]) >= 0) {
            const ext = await session(0x03);
            if (ext && ext[0] === 0x50) { r = (await ask()) || r; await session(0x01); }
        }
        if (r && r[0] === 0x54) return null;
        return !r ? 'no answer' : r[0] === 0x7F ? (r[2] === 0x22 ? 'refused now (try with the engine off)' : NRC[r[2]] || 'NRC ' + hex(r[2])) : 'odd reply';
    }
    /** CLEAR ALL: the first tap arms it for 5 s, the second clears. */
    async clearAll() {
        if (this.busy) return;
        if (!this.scan_ || !this.count()) { this.msg = this.scan_ ? 'Nothing to clear' : 'Scan first'; return; }
        if (!this.armed || Date.now() - this.armed > 5000) { this.armed = Date.now(); return; }
        this.armed = 0;
        this.phase = 'clearing'; this.msg = 'Clearing every control unit...';
        const failed = [];
        try {
            const d = await this.link();
            await this.quiet();
            let all = new Map();
            try { all = await d.functional(0x14, [0xFF, 0xFF, 0xFF], { idleMs: 5000 }); } catch (e) { this.log.warn('faults: clear all: ' + e); }
            for (const e of this.scan_.ecus.filter((x) => x.dtcs.length)) {
                const r = all.get(e.addr);
                if (r && r[0] === 0x54) continue;
                this.msg = 'Clearing ' + ecuName(e.addr) + '...';
                try { const why = await this.clearUnit(d, e.addr); if (why) failed.push(ecuName(e.addr) + ': ' + why); } catch (err) { failed.push(ecuName(e.addr) + ': ' + (err.message || err)); }
            }
            if ((this.scan_.pcodes || []).length) { try { await d.physical(0x12, 0x04, [], 4000, (u) => u[0] === 0x44 || (u[0] === 0x7F && u[1] === 0x04)); } catch (e) { this.log.warn('faults: OBD 04: ' + e); } }
            this.log.info('faults: cleared' + (failed.length ? ', not: ' + failed.join('; ') : ''));
        } catch (e) { failed.push(String(e.message || e)); }
        this.phase = 'idle';
        await new Promise((r) => setTimeout(r, 1500));
        await this.scan();
        if (failed.length) this.msg = 'Not cleared: ' + failed.join('; ');
        else if (this.count()) this.msg = 'Cleared. Faults that came straight back are still present (the cause is still there)';
        else this.msg = 'All clear';
    }
}

/* ---------------- the page ---------------- */
let OFFX = 0;
/** An empty panel's grid of tiles (what this page will show), title over it, a line under it. */
function infoTiles(cv, x, y, w, h, title, items, foot, footColor) {
    cv.text(title, x + 26, y + 40, 14, '#9ea2a9', { font: 'bold', spacing: 0.3 });
    const cols = w > 1050 && items.length % 4 === 0 ? 4 : w > 900 && items.length % 3 === 0 ? 3 : 2, gap = 12, tw = (w - 52 - (cols - 1) * gap) / cols, rows = Math.ceil(items.length / cols);
    const th = Math.max(56, Math.min(84, (h - 64 - 44 - (rows - 1) * gap) / rows));
    items.forEach((it, i) => {
        const tx = x + 26 + (i % cols) * (tw + gap), ty = y + 60 + Math.floor(i / cols) * (th + gap);
        cv.fill([[tx, ty], [tx + tw - 10, ty], [tx + tw, ty + 10], [tx + tw, ty + th], [tx, ty + th]], '#1b1e23');
        cv.fillRect(tx, ty, 36, 3, it[2] || '#f5b814');
        cv.text(it[0], tx + 16, ty + th / 2 - 2, 17, '#f4f0e6', { font: 'bold', spacing: 0.15 });
        let s = it[1];
        while (s.length > 6 && cv.textWidth(s, 14) > tw - 30) s = s.slice(0, -2);
        if (s !== it[1]) s = s.replace(/\s*\S?$/, '') + '…';
        cv.text(s, tx + 16, ty + th / 2 + 20, 14, '#9ea2a9');
    });
    if (foot) cv.text(foot, x + w / 2, y + h - 22, 18, footColor || '#5a5e66', { align: 'center', font: 'bold', spacing: 0.3 });
}
function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function button(cv, x, y, w, h, text, fill, tc, run, key) {
    const s = h * 0.25;
    cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], fill);
    cv.text(text, x + w / 2 + s / 2, y + h / 2 + 7, 19, tc, { align: 'center', font: 'bold', spacing: 0.15 });
    if (run && typeof cv.target === 'function') cv.target(x + OFFX, y, w + s, h, run, key, 6, s);
}
function fit(cv, s, size, w, opt) {
    if (cv.textWidth(s, size, opt) <= w) return s;
    while (s.length > 3 && cv.textWidth(s + '...', size, opt) > w) s = s.slice(0, -1);
    return s + '...';
}
const SEVC = { crit: RED, warn: ORANGE, dim: DIM };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };

function drawFaults(cv, t, G, F, lay, state) {
    lay = lay || {};
    OFFX = lay.offX || 0;
    const W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8, S = F.last;
    state = state || {};
    /* ---- left: summary and the buttons ---- */
    const lx = 24, lw = 420;
    panel(cv, lx, top, lw, bot - top);
    cv.text('FAULT CODES', lx + 26, top + 42, 26, CREAM, { font: 'bold', spacing: 0.1 });
    const n = F.count();
    if (F.busy) {
        cv.text(F.phase === 'clearing' ? 'CLEARING' : 'SCANNING', lx + 26, top + 140, 46, GOLD, { font: 'bold' });
        // (no bullet glyph in the font: the line says what is happening, a gold sweep along a track shows it is)
        const sec = Math.floor((Date.now() - (F.started || Date.now())) / 1000);
        const line = F.phase === 'clearing' ? 'Clearing the control units' : F.replies > 0 ? F.replies + (F.replies === 1 ? ' control unit' : ' control units') + ' answered so far' : 'Waiting for the control units to answer';
        cv.text(line, lx + 26, top + 178, 17, CREAM);
        const tx = lx + 26, tw = lw - 52, ty = top + 198, f = (Date.now() % 1600) / 1600;
        cv.fillRect(tx, ty, tw, 4, '#26292f');
        cv.fillRect(tx + Math.max(0, f * tw - 90), ty, Math.min(90, f * tw, tw - Math.max(0, f * tw - 90)), 4, GOLD);
        if (F.phase === 'scanning') cv.text(sec + ' s · a full scan takes about 10 s', lx + 26, top + 226, 14, DIM);
    } else if (S) {
        cv.text(String(n), lx + 26, top + 150, 100, n ? RED : GREEN, { font: 'num' });
        cv.text(n === 1 ? 'FAULT' : 'FAULTS', lx + 40 + cv.textWidth(String(n), 100, { font: 'num' }), top + 150, 22, n ? RED : GREEN, { font: 'bold', spacing: 0.2 });
        cv.text(S.ecus.length + ' control units answered · ' + ago(S.at), lx + 26, top + 186, 16, DIM);
        // what kind: active now, stored, OBD (engine) codes
        if (n) {
            let act = 0, sto = 0;
            S.ecus.forEach((e) => e.dtcs.forEach((d) => { if (statusInfo(d.status).label === 'ACTIVE') act++; else sto++; }));
            const obd = (S.pcodes || []).length, parts = [[act, 'ACTIVE', RED], [sto, 'STORED', ORANGE], [obd, 'OBD', ORANGE]].filter((q) => q[0] > 0);
            let x = lx + 26;
            parts.forEach((q) => { cv.circle(x + 5, top + 216, 5, q[2]); x += 16; x += cv.text(q[0] + ' ' + q[1], x, top + 222, 15, CREAM, { font: 'bold', spacing: 0.15 }) + 18; });
        }
    } else cv.text('Not scanned yet', lx + 26, top + 140, 26, DIM, { font: 'bold' });
    const bw = lw - 52 - 14;
    button(cv, lx + 26, bot - 150, bw, 58, F.busy ? (F.phase === 'clearing' ? 'CLEARING' : 'SCANNING') : S ? 'SCAN AGAIN' : 'SCAN', F.busy ? '#17191c' : GOLD, F.busy ? '#4a4e55' : '#111111', F.busy ? null : () => { F.scan(); }, 'flt.scan');
    const armed = F.armed && Date.now() - F.armed < 5000;
    button(cv, lx + 26, bot - 80, bw, 58, armed ? 'TAP AGAIN TO CLEAR' : 'CLEAR ALL', armed ? RED : '#1e2126', armed ? '#ffffff' : n ? CREAM : '#4a4e55', F.busy || !n ? null : () => { F.clearAll(); }, 'flt.clear');
    if (F.msg) {
        const lines = [], words = F.msg.split(' ');
        let cur = '';
        words.forEach((w) => { const tt = cur ? cur + ' ' + w : w; if (cv.textWidth(tt, 15) > lw - 52 && cur) { lines.push(cur); cur = w; } else cur = tt; });
        if (cur) lines.push(cur);
        lines.slice(0, 3).forEach((l, i) => cv.text(l, lx + 26, top + (F.busy ? 250 : 248) + i * 20, 15, /Not|failed|No control/.test(F.msg) ? ORANGE : /All clear|No faults/.test(F.msg) ? GREEN : '#cfcbc2'));
    } else cv.text('Clear: engine off, ignition on', lx + 26, top + 248, 15, DIM);

    /* ---- right: the faults, per control unit ---- */
    const rx = lx + lw + 24, rw = W - 24 - rx;
    panel(cv, rx, top, rw, bot - top);
    const rows = [];
    if (S) {
        (S.pcodes || []).forEach((p) => rows.push({ unit: 'Engine (OBD)', code: p, text: PCODES[p] || 'Generic OBD code', sev: 'warn', label: 'OBD' }));
        S.ecus.forEach((e) => e.dtcs.forEach((d) => {
            const si = statusInfo(d.status);
            rows.push({ unit: ecuName(e.addr), code: d.code, text: KNOWN[hex(e.addr) + ':' + d.code] || null, sev: si.sev, label: si.label });
        }));
    }
    if (!rows.length) {
        if (S) {     // all clear: a big green tick
            const cx = rx + rw / 2, cy = top + (bot - top) / 2 - 24;
            cv.circle(cx, cy, 46, [61, 220, 132, 40]);
            cv.polyline([[cx - 22, cy + 2], [cx - 6, cy + 18], [cx + 24, cy - 16]], 9, GREEN);
            cv.text('NO FAULTS STORED', cx, cy + 92, 24, GREEN, { align: 'center', font: 'bold', spacing: 0.2 });
            cv.text(S.ecus.length + ' control units checked · ' + ago(S.at), cx, cy + 122, 16, DIM, { align: 'center' });
            return;
        }
        infoTiles(cv, rx, top, rw, bot - top, 'EVERY CONTROL UNIT', [
            ['ENGINE + GEARBOX', 'Engine, OBD codes, gearbox', RED], ['BRAKES + STABILITY', 'ABS / DSC, parking brake', ORANGE],
            ['AIRBAGS', 'Crash and restraint', ORANGE], ['BODY + LIGHTS', 'Lamps, doors, windows', GOLD],
            ['STEERING + CHASSIS', 'Power steering, xDrive, suspension', GOLD], ['CLIMATE', 'Heating, air conditioning', '#5aa9ff'],
            ['CLUSTER + iDRIVE', 'Instruments, head unit, cameras', '#5aa9ff'], ['DRIVER ASSIST', 'Radar, park assist, lane keeping', '#5aa9ff']],
            'READ ONLY  ·  ABOUT 10 S');
        return;
    }
    const rh = 58, y0 = top + 64, per = Math.max(1, Math.floor((bot - 14 - y0) / (rh + 6))), pages = Math.ceil(rows.length / per);
    state.page = Math.max(0, Math.min(pages - 1, state.page || 0));
    cv.text('CONTROL UNIT', rx + 26, top + 40, 14, DIM, { font: 'bold', spacing: 0.3 });
    cv.text('CODE', rx + 330, top + 40, 14, DIM, { font: 'bold', spacing: 0.3 });
    if (pages > 1) {
        cv.text((state.page + 1) + ' / ' + pages, rx + rw - 140, top + 40, 16, DIM, { align: 'right', font: 'bold' });
        [[-1, rx + rw - 126], [1, rx + rw - 74]].forEach((a) => {
            const ok = a[0] < 0 ? state.page > 0 : state.page < pages - 1, x = a[1], y = top + 16;
            cv.quad([[x + 8, y], [x + 48, y], [x + 40, y + 40], [x, y + 40]], ok ? '#2a2d33' : '#191b1f');
            const cx = x + 24, cy = y + 20, c = ok ? CREAM : '#4a4e55';
            cv.polyline(a[0] < 0 ? [[cx + 5, cy - 9], [cx - 5, cy], [cx + 5, cy + 9]] : [[cx - 5, cy - 9], [cx + 5, cy], [cx - 5, cy + 9]], 3, c);
            if (ok && typeof cv.target === 'function') cv.target(x + OFFX, y, 48, 40, () => { state.page += a[0]; }, 'flt.pg' + a[0], 6, 8);
        });
    }
    rows.slice(state.page * per, state.page * per + per).forEach((r, i) => {
        const y = y0 + i * (rh + 6), c = SEVC[r.sev] || DIM;
        cv.fillRect(rx + 20, y, rw - 40, rh, '#1a1d21');
        cv.fillRect(rx + 20, y, 4, rh, c);
        cv.text(fit(cv, r.unit, 17, 280, { font: 'bold' }), rx + 36, y + 25, 17, GOLD, { font: 'bold' });
        cv.text(r.code, rx + 330, y + 25, 20, CREAM, { font: 'bold' });
        const cw = cv.textWidth(r.label, 13, { font: 'bold', spacing: 0.2 }) + 22;
        cv.roundRect(rx + rw - 36 - cw, y + 10, cw, 22, 5, c);
        cv.text(r.label, rx + rw - 36 - cw / 2, y + 26, 13, r.sev === 'dim' ? '#111111' : '#111111', { align: 'center', font: 'bold', spacing: 0.2 });
        cv.text(fit(cv, r.text || ('BMW code: search "' + r.unit.replace(/ \(0x[0-9A-F]+\)$/, '') + ' ' + r.code + '" for what it means'), 15, rw - 80, {}), rx + 36, y + 48, 15, r.text ? '#cfcbc2' : '#6a6e75');
    });
}

module.exports = { FaultScanner, drawFaults, parsePcodes, FAULT_WRITES };

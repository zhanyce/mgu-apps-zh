'use strict';
/**
 * qm_logger.js - the Queensland Motorsport Datalogger page (after the design's Datalogger screen) and its recorder.
 *
 * Recording: 10 rows a second of the channels picked on the page, to <dataDir>/logs/<YYYYMMDD-HHMMSS>.csv (time,
 * then one column per channel, then a "mark" column for MARK EVENT). Started and stopped on the page, or by itself
 * (setting logAuto) above logAutoRpm at full throttle, stopped 5 s after either drops. The newest KEEP logs are kept.
 *
 * Export to USB: the car mounts sticks read-only and an app can't remount them, so this needs the mdev-usb tool
 * (MIT, mfreitas84/id8_motorsportDash, a Store tool): it reports the stick in /dev/shm/mdev-usb/status and makes it
 * writable for a few seconds while /dev/shm/mdev-usb/request holds a fresh time. The logs go to <stick>/QM_logs/.
 *
 *   const L = new Logger({ dir, settings, log });  L.feed(row, now); L.start(); L.stop(); L.mark(); L.exportUsb()
 *   drawLogger(cv, t, L, G, lay)   lay = { W, bottom, offX } as qm_exhaust
 */
const fs = require('fs');
const path = require('path');

const GOLD = '#f5b814', CREAM = '#f4f0e6', RED = '#e5172f', DIM = '#9ea2a9', BLUE = '#5aa9ff', ORANGE = '#ff7a1a';
const ROW_MS = 100, KEEP = 30, AUTO_STOP_MS = 5000, GRAPH_S = 30;
const USB = '/dev/shm/mdev-usb';

/** key, name on the page, CSV column, decimals */
const CHANNELS = [
    ['rpm', 'RPM', 'rpm', 0], ['boost', 'BOOST', 'boost_bar', 3], ['lambda', 'LAMBDA', 'lambda', 3],
    ['iat', 'IAT', 'iat_c', 1], ['oil', 'OIL TEMP', 'oil_c', 1], ['coolant', 'COOLANT', 'coolant_c', 1],
    ['throttle', 'THROTTLE', 'throttle_pct', 1], ['timing', 'TIMING', 'timing_deg', 1], ['speed', 'SPEED', 'speed_kmh', 1],
    ['gear', 'GEAR', 'gear', 0], ['g', 'G-FORCE', 'g_lat,g_long', 2], ['hpfp', 'FUEL PRESS', 'hpfp_bar', 1],
    // more, for a log of your own (the page's second page of channels, or Settings, Datalogger)
    ['lpfp', 'LOW FUEL PRESS', 'lpfp_bar', 2], ['gearbox', 'GEARBOX TEMP', 'gearbox_c', 1], ['torque', 'TORQUE', 'torque_nm', 0],
    ['power', 'POWER', 'power_kw', 0], ['brake', 'BRAKE', 'brake_on', 0], ['ambient', 'OUTSIDE TEMP', 'ambient_c', 1],
    ['tyreP', 'TYRE PRESSURES', 'tyre_fl,tyre_fr,tyre_rl,tyre_rr', 2], ['tyreT', 'TYRE TEMPS', 'tyre_t_fl,tyre_t_fr,tyre_t_rl,tyre_t_rr', 0],
];
const PRESETS = {
    pull: ['rpm', 'boost', 'lambda', 'iat', 'throttle', 'timing', 'gear'],
    track: ['rpm', 'boost', 'lambda', 'oil', 'coolant', 'throttle', 'speed', 'gear', 'g'],
    temp: ['rpm', 'oil', 'coolant', 'iat', 'speed'],
};
const pad = (n) => (n < 10 ? '0' : '') + n;
const stamp = (d) => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());

class Logger {
    constructor(o) {
        this.dir = path.join(o.dir, 'logs'); this.settings = o.settings; this.log = o.log;
        this.rec = null; this.hist = []; this.lastRow = 0; this.autoOn = false; this.overAt = 0; this.markNext = false;
        this.usb = { busy: false, note: '' }; this.files = null;
        try { fs.mkdirSync(this.dir); } catch (e) { /* there */ }
    }
    channels() {
        const s = this.settings.get('logChannels');
        const on = typeof s === 'string' && s ? s.split(',') : PRESETS.pull;
        return CHANNELS.filter((c) => on.indexOf(c[0]) >= 0).map((c) => c[0]);
    }
    toggle(k) {
        if (this.rec) return;      // not while recording: the file's columns are fixed
        const on = this.channels(), i = on.indexOf(k);
        if (i >= 0) on.splice(i, 1); else on.push(k);
        this.settings.set('logChannels', on.join(','));
    }
    allChannels() { return CHANNELS; }
    /** My logs: three saved channel sets of the user's own (setting logMine1..3, empty = none yet) */
    mine(i) { const v = this.settings.get('logMine' + i); return typeof v === 'string' && v ? v.split(',') : null; }
    saveMine() {
        let i = [1, 2, 3].find((n) => !this.mine(n));
        if (!i) { i = ((Number(this.settings.get('logMineNext')) || 0) % 3) + 1; }     // all three taken: the oldest
        this.settings.set('logMine' + i, this.channels().join(','));
        this.settings.set('logMineNext', i);
        return i;
    }
    loadMine(i) { const m = this.mine(i); if (m && !this.rec) this.settings.set('logChannels', m.join(',')); }
    mine_on(i) { const m = this.mine(i), a = this.channels(); return !!m && m.length === a.length && m.every((k) => a.indexOf(k) >= 0); }
    preset(name) { if (!this.rec && PRESETS[name]) this.settings.set('logChannels', PRESETS[name].join(',')); }
    preset_on(name) { const a = this.channels(), b = PRESETS[name]; return a.length === b.length && b.every((k) => a.indexOf(k) >= 0); }

    start(auto) {
        if (this.rec) return;
        const ch = this.channels(), at = new Date(), file = path.join(this.dir, stamp(at) + '.csv');
        const cols = ['t_iso', 't_ms'].concat(ch.map((k) => CHANNELS.find((c) => c[0] === k)[2]), ['mark']);
        try {
            const fd = fs.openSync(file, 'w');
            fs.writeSync(fd, cols.join(',') + '\n');
            this.rec = { fd, file, ch, t0: Date.now(), rows: 0, buf: [], auto: !!auto, marks: 0 };
            this.log.info('logger: recording ' + path.basename(file) + (auto ? ' (auto)' : ''));
        } catch (e) { this.log.warn('logger: ' + e.message); this.usb.note = 'Could not start: ' + e.message; }
    }
    stop() {
        const r = this.rec;
        if (!r) return;
        this.rec = null;
        try { if (r.buf.length) fs.writeSync(r.fd, r.buf.join('')); fs.closeSync(r.fd); } catch (e) { this.log.warn('logger: ' + e.message); }
        if (r.rows < 10) { try { fs.unlinkSync(r.file); } catch (e) {} }     // a tap by mistake: no file
        this.log.info('logger: stopped, ' + r.rows + ' rows');
        this.files = null; this.prune();
    }
    mark() { if (this.rec) { this.markNext = true; this.rec.marks++; } }
    elapsed() { return this.rec ? Date.now() - this.rec.t0 : 0; }

    /** d = the app's values now (data()), gear = gearText(d); called every frame or so. */
    feed(d, gear, now) {
        // auto record: above the rpm at (nearly) full throttle; stops a while after either drops
        if (this.settings.get('logAuto') === true) {
            const lim = Number(this.settings.get('logAutoRpm')) || 4000;
            const over = typeof d.rpm === 'number' && d.rpm >= lim && typeof d.throttle === 'number' && d.throttle >= 90;
            if (over) { this.overAt = now; if (!this.rec) this.start(true); }
            else if (this.rec && this.rec.auto && now - this.overAt > AUTO_STOP_MS) this.stop();
        }
        if (now - this.lastRow < ROW_MS) return;
        this.lastRow = now;
        const g = gear ? (gear.num != null ? gear.num : gear.letter) : null;
        this.hist.push([now, d.rpm, d.boost, d.lambda]);
        while (this.hist.length && this.hist[0][0] < now - GRAPH_S * 1000) this.hist.shift();
        const r = this.rec;
        if (!r) return;
        const num = (v, dec) => (typeof v === 'number' && isFinite(v) ? v.toFixed(dec) : '');
        const vals = r.ch.map((k) => {
            const c = CHANNELS.find((x) => x[0] === k);
            if (k === 'gear') return g == null ? '' : String(g);
            if (k === 'g') return num(d.gLat, 2) + ',' + num(d.gLong, 2);
            if (k === 'gearbox') return num(typeof d.gearbox === 'number' ? d.gearbox : d.egs, 1);
            if (k === 'power') return num(d.powerCalc, 0);
            if (k === 'brake') return d.brakeOn == null ? '' : d.brakeOn ? '1' : '0';
            if (k === 'tyreP') return ['pFL', 'pFR', 'pRL', 'pRR'].map((q) => num(d[q], 2)).join(',');
            if (k === 'tyreT') return ['tFL', 'tFR', 'tRL', 'tRR'].map((q) => num(d[q], 0)).join(',');
            return num(d[k], c[3]);
        });
        r.buf.push(new Date(now).toISOString() + ',' + (now - r.t0) + ',' + vals.join(',') + ',' + (this.markNext ? 'M' + r.marks : '') + '\n');
        this.markNext = false; r.rows++;
        if (r.buf.length >= 20) { try { fs.writeSync(r.fd, r.buf.join('')); } catch (e) { this.log.warn('logger: ' + e.message); this.stop(); return; } r.buf = []; }
    }

    list() {
        if (this.files && Date.now() - this.files.t < 5000) return this.files.list;
        let list = [];
        try {
            list = fs.readdirSync(this.dir).filter((f) => /\.csv$/.test(f)).sort().reverse().map((f) => {
                const st = fs.statSync(path.join(this.dir, f));
                return { name: f, size: st.size, at: st.mtime };
            });
        } catch (e) {}
        this.files = { t: Date.now(), list };
        return list;
    }
    prune() { this.list().slice(KEEP).forEach((f) => { try { fs.unlinkSync(path.join(this.dir, f.name)); } catch (e) {} }); this.files = null; }

    usbStatus() { try { return JSON.parse(fs.readFileSync(path.join(USB, 'status'), 'utf8')); } catch (e) { return null; } }
    /** Copy every finished log to <stick>/QM_logs/ (same size there: skipped), the stick writable only meanwhile. */
    async exportUsb() {
        if (this.usb.busy) return;
        const st0 = this.usbStatus();
        if (!st0) { this.usb.note = 'Needs the mdev-usb tool from the MGU Store'; return; }
        if (!st0.mount) { this.usb.note = 'Plug in a USB stick (FAT32 / exFAT)'; return; }
        this.usb = { busy: true, note: 'Getting the stick ready...' };
        const ask = () => { try { fs.writeFileSync(path.join(USB, 'request'), String(Math.floor(Date.now() / 1000))); } catch (e) {} };
        const keep = setInterval(ask, 1000); ask();
        try {
            let st = st0;
            for (let i = 0; i < 12 && !(st && st.rw); i++) { await new Promise((r) => setTimeout(r, 1000)); st = this.usbStatus(); }
            if (!st || !st.rw) throw new Error('the stick stayed read-only');
            const out = path.join(st.mount, 'QM_logs');
            try { fs.mkdirSync(out); } catch (e) {}
            const live = this.rec && path.basename(this.rec.file);
            let n = 0;
            for (const f of this.list()) {
                if (f.name === live) continue;
                const dst = path.join(out, f.name);
                try { if (fs.statSync(dst).size === f.size) continue; } catch (e) {}
                // copied in the background (a big log to a slow stick would otherwise hold the app up)
                await new Promise((res, rej) => fs.copyFile(path.join(this.dir, f.name), dst, (e) => (e ? rej(e) : res())));
                n++; this.usb.note = 'Copied ' + n + '...';
            }
            this.usb = { busy: false, note: n ? n + ' log' + (n > 1 ? 's' : '') + ' copied to QM_logs on ' + (st.label || 'the stick') : 'All logs already on the stick' };
        } catch (e) {
            this.usb = { busy: false, note: 'USB: ' + e.message };
        } finally { clearInterval(keep); }
    }
}

/* ---------------- the page ---------------- */
let OFFX = 0;
function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function label(cv, s, x, y, c) { return cv.text(s, x, y, 18, c || DIM, { font: 'bold', spacing: 0.3 }); }
function button(cv, x, y, w, h, text, fill, tc, run, key, size, sel) {
    const s = h * 0.25;
    cv.quad([[x + s, y], [x + w + s, y], [x + w, y + h], [x, y + h]], fill);
    cv.text(text, x + w / 2 + s / 2, y + h / 2 + 7, size || 18, tc, { align: 'center', font: 'bold', spacing: 0.15 });
    if (run && typeof cv.target === 'function') cv.target(x + OFFX, y, w + s, h, run, key, 6, s, null, sel);
}
const fmtT = (ms) => { const s = ms / 1000, m = Math.floor(s / 60); return pad(m) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60).toFixed(1); };
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

function drawLogger(cv, t, L, G, lay) {
    lay = lay || {};
    OFFX = lay.offX || 0;
    const W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8, now = Date.now();
    const on = L.channels(), rec = L.rec;

    /* ---- left: channels ---- */
    const lx = 24, lw = 620;
    panel(cv, lx, top, lw, bot - top);
    label(cv, 'CHANNELS · ' + on.length + ' OF ' + CHANNELS.length + (rec ? ' · LOCKED' : ''), lx + 24, top + 34);
    // presets, then the user's own: MY 1-3 (a saved set) and SAVE (the channels now, into the next free one)
    const pb = [['PULL', 'pull'], ['TRACK', 'track'], ['TEMPS', 'temp']], bw0 = (lw - 48 - 6 * 8) / 7;
    pb.forEach((p, i) => {
        const sel = L.preset_on(p[1]);
        button(cv, lx + 24 + i * (bw0 + 8), top + 54, bw0 - 8, 40, p[0], sel ? GOLD : '#1e2126', sel ? '#111111' : CREAM, () => L.preset(p[1]), 'log.p.' + p[1], 14, sel);
    });
    [1, 2, 3].forEach((n, i) => {
        const has = !!L.mine(n), sel = L.mine_on(n), x = lx + 24 + (i + 3) * (bw0 + 8);
        button(cv, x, top + 54, bw0 - 8, 40, 'MY ' + n, sel ? GOLD : has ? '#2a2d33' : '#17191c', sel ? '#111111' : has ? CREAM : '#4a4e55', has ? () => L.loadMine(n) : null, 'log.m.' + n, 14, sel);
    });
    button(cv, lx + 24 + 6 * (bw0 + 8), top + 54, bw0 - 8, 40, '+ SAVE', '#1e2126', GOLD, rec ? null : () => { L.usb.note = 'Saved as MY ' + L.saveMine(); }, 'log.save', 14);
    // the channels, 12 at a time
    const per = 12, pages = Math.ceil(CHANNELS.length / per);
    L.chPage = Math.max(0, Math.min(pages - 1, L.chPage || 0));
    const gx = lx + 24, gy = top + 110, cw = (lw - 48 - 16) / 3, chh = Math.min(50, (bot - 70 - gy - 24) / 4);
    if (pages > 1) {
        const px0 = lx + lw - 24 - 110;
        cv.text('MORE ' + (L.chPage + 1) + '/' + pages, px0 - 8, top + 34, 15, GOLD, { align: 'right', font: 'bold', spacing: 0.15 });
        [[-1, px0], [1, px0 + 56]].forEach((a) => {
            const ok = a[0] < 0 ? L.chPage > 0 : L.chPage < pages - 1;
            cv.quad([[a[1] + 6, top + 14], [a[1] + 52, top + 14], [a[1] + 46, top + 44], [a[1], top + 44]], ok ? '#2a2d33' : '#191b1f');
            const cx = a[1] + 26, cy = top + 29, c = ok ? CREAM : '#4a4e55';
            cv.polyline(a[0] < 0 ? [[cx + 4, cy - 8], [cx - 4, cy], [cx + 4, cy + 8]] : [[cx - 4, cy - 8], [cx + 4, cy], [cx - 4, cy + 8]], 3, c);
            if (ok && typeof cv.target === 'function') cv.target(a[1] + OFFX, top + 14, 52, 30, () => { L.chPage += a[0]; }, 'log.pg' + a[0], 6, 6);
        });
    }
    CHANNELS.slice(L.chPage * per, L.chPage * per + per).forEach((c, i) => {
        const x = gx + (i % 3) * (cw + 8), y = gy + Math.floor(i / 3) * (chh + 8), sel = on.indexOf(c[0]) >= 0;
        cv.fillRect(x, y, cw, chh, sel ? '#2e2509' : '#1a1d21');
        if (sel) cv.fillRect(x, y, 3, chh, GOLD);
        // the tick box
        cv.fillRect(x + 14, y + chh / 2 - 10, 20, 20, sel ? GOLD : '#2a2d33');
        if (sel) cv.polyline([[x + 18, y + chh / 2], [x + 23, y + chh / 2 + 5], [x + 31, y + chh / 2 - 6]], 3, '#111111');
        cv.text(c[1].length > 11 ? c[1].replace('PRESSURES', 'PRESS').replace('LOW FUEL PRESS', 'LP FUEL').replace('OUTSIDE TEMP', 'OUTSIDE').replace('GEARBOX TEMP', 'GEARBOX') : c[1], x + 46, y + chh / 2 + 6, 16, sel ? CREAM : DIM, { font: 'bold', spacing: 0.1 });
        if (!rec && typeof cv.target === 'function') cv.target(x + OFFX, y, cw, chh, () => L.toggle(c[0]), 'log.c.' + c[0], 4);
    });
    const auto = L.settings.get('logAuto') === true;
    cv.fillRect(lx + 24, bot - 62, lw - 48, 44, '#0f1114');
    cv.circle(lx + 46, bot - 40, 9, auto ? GOLD : '#4a4e55');
    cv.text(auto ? 'Auto-record above ' + G.fmt(Number(L.settings.get('logAutoRpm')) || 4000, 0) + ' rpm at full throttle' : 'Auto-record off', lx + 66, bot - 34, 16, '#cfcbc2');

    /* ---- right: recording ---- */
    const rx = lx + lw + 24, rw = W - 24 - rx, savH = 132, ry2 = bot - savH, rh = ry2 - 16 - top;
    panel(cv, rx, top, rw, rh);
    label(cv, 'RECORDING', rx + 24, top + 34);
    if (rec) {
        const blink = Math.floor(now / 500) % 2 === 0;
        cv.circle(rx + 168, top + 28, 7, blink ? '#ff3b30' : '#7a1d18');
        cv.text(fmtT(L.elapsed()), rx + 184, top + 37, 28, '#ff5a4e', { font: 'bold' });
        if (rec.auto) cv.text('AUTO', rx + 300, top + 34, 15, ORANGE, { font: 'bold', spacing: 0.2 });
    } else cv.text('Ready', rx + 168, top + 34, 18, DIM);
    // legend
    [['RPM', '#ff3b4e'], ['BOOST', CREAM], ['LAMBDA', BLUE]].forEach((l, i) => {
        const x = rx + rw - 330 + i * 110;
        cv.fillRect(x, top + 25, 18, 4, l[1]);
        cv.text(l[0], x + 26, top + 32, 14, '#cfcbc2', { font: 'bold', spacing: 0.15 });
    });
    // the graph: the last 30 s (rpm 0..8000, boost -1..2.5 bar, lambda 0.6..1.4)
    const px = rx + 24, py = top + 52, pw = rw - 48, ph = rh - 52 - 92;
    [0.25, 0.5, 0.75].forEach((f) => cv.fillRect(px, py + ph * f, pw, 1, '#22252a'));
    const H = L.hist, xs = (tm) => px + pw * (1 - (now - tm) / (GRAPH_S * 1000));
    const line = (i, lo, hi, c, wdt) => {
        const pts = [];
        H.forEach((h) => { if (typeof h[i] === 'number') pts.push([xs(h[0]), py + ph * (1 - G.clamp((h[i] - lo) / (hi - lo), 0, 1))]); });
        if (pts.length > 1) cv.polyline(pts, wdt, c);
        return pts;
    };
    const rp = line(1, 0, 8000, '#ff3b4e', 3.5);
    if (rp.length > 1) cv.fill(rp.concat([[rp[rp.length - 1][0], py + ph], [rp[0][0], py + ph]]), [245, 184, 20, 40]);
    line(2, -1, 2.5, CREAM, 2.5);
    line(3, 0.6, 1.4, BLUE, 2.5);
    if (!H.length) cv.text('Waiting for data', px + pw / 2, py + ph / 2, 18, DIM, { align: 'center' });
    // START / STOP, MARK EVENT
    const by = top + rh - 78, bw = (rw - 48 - 16 - 14) / 2;
    button(cv, rx + 24, by, bw, 56, rec ? 'STOP' : 'START', rec ? RED : GOLD, rec ? '#ffffff' : '#111111', () => (L.rec ? L.stop() : L.start(false)), 'log.rec');
    button(cv, rx + 24 + bw + 16, by, bw, 56, 'MARK EVENT', rec ? '#1e2126' : '#191b1f', rec ? CREAM : '#4a4e55', rec ? () => L.mark() : null, 'log.mark');

    /* ---- saved logs + export ---- */
    panel(cv, rx, ry2, rw, savH);
    label(cv, 'SAVED LOGS', rx + 24, ry2 + 30);
    const files = L.list().filter((f) => !(rec && f.name === path.basename(rec.file))).slice(0, 2);
    const ew = 270;
    files.forEach((f, i) => {
        const y = ry2 + 46 + i * 40, d = f.at;
        cv.text(f.name.replace('.csv', '').replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)\d\d$/, '$3/$2/$1 $4:$5'), rx + 24, y + 20, 18, CREAM);
        cv.text(fmtSize(f.size), rx + rw - ew - 60, y + 20, 15, DIM, { align: 'right' });
        cv.fillRect(rx + 24, y + 32, rw - ew - 84, 1, '#24272c');
        void d;
    });
    if (!files.length) cv.text('No logs yet · press START', rx + 24, ry2 + 72, 16, DIM);
    const ex = rx + rw - ew - 34;
    button(cv, ex, ry2 + 22, ew - 20, 66, L.usb.busy ? 'EXPORTING...' : 'EXPORT TO USB', GOLD, '#111111', () => { L.exportUsb().catch(() => {}); }, 'log.usb', 18);
    cv.text(L.usb.note || 'CSV · opens in Datazap / Excel', ex + (ew - 20) / 2 + 8, ry2 + 110, 13, L.usb.note && /USB:|Needs|Plug/.test(L.usb.note) ? ORANGE : DIM, { align: 'center' });
}

module.exports = { Logger, drawLogger, CHANNELS, PRESETS };

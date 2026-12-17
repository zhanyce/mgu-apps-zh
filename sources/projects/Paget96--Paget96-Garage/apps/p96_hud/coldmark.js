// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * coldmark.js - a small blue thermometer on BMW's own instrument cluster while the engine runs and its oil is not warm
 * yet (T215, I152): one picture layer at the lower right of the cluster's middle (the map slot), with the oil
 * temperature under it. BMW's gauges, gear, lamps and Check Control window are left as they are; nothing is cut out.
 *
 * When it shows (wanted()): the setting is on, our own cluster picture is not up (that one shows the cold limit itself),
 * the engine runs, the oil temperature is known and fresh, and the oil is cold: cold under WARM_C, and once warm, cold
 * again only under BACK_C (no blinking around one number).
 *
 * The HUD always wins (F214: the cluster's picture and the HUD can share one scene in cluster-render): the mark is drawn
 * only while our HUD is off or shown; when the HUD is wanted and leaves 'shown' while the mark is up, the mark goes and
 * stays off for the rest of this drive.
 *
 * Safety as for the cluster picture (panel.js): picture layers only, nothing until the car's display has been up two
 * minutes (ready.js), the picture sent again only when its text changes.
 *
 *   const m = new ColdMark(log);
 *   m.show(on, { oil, unit }, now)   on: wanted() said yes; oil as shown (the driver's unit), unit '°C' | '°F'
 *   m.hudLost()                      the HUD was wanted and is not shown: drop the mark, off until reset()
 *   m.says()  m.close()  m.reset()
 *   const c = new Cold();  c.feed(oilC) -> true while cold (WARM_C, BACK_C)
 *   wanted({ setting, panel, rpm, oil, oilFresh, cold, held }) -> true | false
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const { PanelRender } = require('./panel');
const { Canvas } = (function () { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();
const { Ready } = require('./ready');

const WARM_C = 90, BACK_C = 80;          // warm at 90 °C, cold again under 80 °C (lib/warmup.js's oil mark)
const RUN_RPM = 300;                     // the engine runs over this
const OIL_FRESH_MS = 5000;               // an oil value older than this is not known
const UP_MS = 120000;                    // the car's display up this long before the first picture (as panel.js)
// the lower right of the cluster's middle: right of BMW's Check Control window (740..1320), under its gear (to y 454),
// above the lamps along the bottom (from y 652)
const MARK = { x: 1368, y: 476, w: 136, h: 112 };
const BLUE = [108, 203, 255, 255], ICE = [232, 241, 255, 255], BLACK = [0, 0, 0, 255];

class Cold {
    constructor() { this.cold = true; }
    feed(oil) {
        if (typeof oil !== 'number' || !isFinite(oil)) return this.cold;
        if (this.cold && oil >= WARM_C) this.cold = false;
        else if (!this.cold && oil < BACK_C) this.cold = true;
        return this.cold;
    }
}

function wanted(s) {
    return !!s && s.setting === true && !s.panel && !s.held && s.oilFresh === true && s.cold === true &&
        typeof s.rpm === 'number' && s.rpm > RUN_RPM && typeof s.oil === 'number' && isFinite(s.oil);
}

/** The mark: a thermometer and the oil temperature, on black, text 24 px and lines 3 px at least (D71). */
function draw(cv, m) {
    cv.clear(BLACK);
    const cx = 34;
    cv.roundRect(cx - 9, 14, 18, 56, 9, BLUE);           // the stem
    cv.circle(cx, 78, 17, BLUE);                         // the bulb
    for (let i = 0; i < 3; i++) cv.line(cx + 14, 24 + i * 14, cx + 26, 24 + i * 14, 3, BLUE);
    const v = typeof m.oil === 'number' && isFinite(m.oil) ? String(Math.round(m.oil)) : '--';
    cv.text(v, 70, 26, 36, ICE, { literal: true });
    cv.text(String(m.unit || ''), 70, 66, 24, BLUE, { literal: true });
    return cv;
}

const clock = () => { const h = process.hrtime(); return h[0] * 1e3 + h[1] / 1e6; };
const asBuffer = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.length);

/**
 * One small picture layer on BMW's own cluster (the cold mark here, the turn card in turnmark.js, T437): connects to
 * cluster-render while wanted, waits for the car's display, sends the picture again only when its key changes, and gives
 * way to the HUD for the rest of the drive. opt: { name (for the log), client (cluster-render's client name),
 * box: { x, y, w, h } on the panel, paint(cv, m) -> cv, key(m) -> string }.
 */
class Mark {
    constructor(log, opt) {
        this.log = log; this.opt = opt; this.cr = null; this.ready = new Ready({ target: 'panel', upMs: UP_MS });
        this.layer = 0; this.key = null; this.may = ''; this.held = false; this.now = 0;
        this.cv = new Canvas(opt.box.w, opt.box.h);
    }
    _client() { return new PanelRender(this.opt.client); }
    _connect() {
        if (this.cr) return;
        const n = this.opt.name;
        this.cr = this._client();
        this.cr.onFail = (where, e) => this.log.warn(n + ': cluster-render ' + where + ' failed: ' + (e && e.message || e));   // F205
        this.cr.on('ready', () => { this._drop(); this.ready.reset(this.now); this.log.info(n + ': connected to cluster-render'); });
        this.cr.on('status', (text) => this.ready.heard(text, this.now));
        this.cr.on('refused', (op, ref, reason) => { this.log.warn(n + ': refused ' + op + ': ' + reason); this._drop(); });
        this.cr.on('quarantine', (reason) => this.log.warn(n + ': quarantined by cluster-render: ' + reason));
        this.cr.connect();
    }
    _drop() { if (this.cr && this.layer) this.cr.drop(this.layer); this.layer = 0; this.key = null; }
    close() { this._drop(); if (this.cr) { this.cr.removeAllListeners(); this.cr.close(); this.cr = null; } this.may = ''; }
    hudLost() { if (this.held) return; this.held = true; if (this.cr) { this.log.info(this.opt.name + ': off for this drive, the HUD comes first'); this.close(); } }
    reset() { this.held = false; }
    says() { if (this.held) return 'held: HUD'; if (!this.cr) return 'off'; if (this.may && this.may !== 'ok') return this.may; return this.layer ? 'shown' : 'off'; }

    show(on, m, now) {
        if (now === undefined) now = clock();
        this.now = now;
        if (!on || this.held) { if (this.cr) this.close(); return; }
        this._connect();
        if (!this.cr.ready) { this.may = ''; return; }
        if (this.ready.due(now)) this.cr.status();
        const may = this.ready.state(now);
        if (may !== this.may) { this.may = may; if (may === 'blocked') this.log.info(this.opt.name + ': the renderer turned the cluster pictures off'); }
        if (may !== 'ok') { this._drop(); return; }
        const b = this.opt.box;
        if (!this.layer) {
            this.layer = this.cr.image({ target: 'panel', klass: 'content', z: 5, x: b.x, y: b.y, w: b.w, h: b.h, iw: b.w, ih: b.h, fps: 1 });
            this.key = null;
            if (!this.layer) return;
        }
        const key = this.opt.key(m);
        if (key === this.key) return;
        if (this.cr.pixels(this.layer, null, asBuffer(this.opt.paint(this.cv, m).d))) this.key = key;
    }
}

class ColdMark extends Mark {
    constructor(log) {
        super(log, { name: 'cold mark', client: 'p96_hud_cold', box: MARK, paint: draw,
            key: (m) => JSON.stringify([typeof m.oil === 'number' ? Math.round(m.oil) : null, m.unit]) });
    }
}

module.exports = { Mark, ColdMark, Cold, wanted, draw, MARK, WARM_C, BACK_C, RUN_RPM, OIL_FRESH_MS };

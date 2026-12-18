// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The HUD itself: the picture (hud-draw.js) as an image layer on cluster-render's 'hud' target, the scene of the
 * head-up display. cluster-render says how big it is when the app connects ("hud:800x480"): 800 x 480 on most cars (on a
 * G21 about x 120..680, y 120..360 of it is seen, Redline's test pattern), 480 x 240 on the smaller HUD (F40, F44, Z4),
 * 353 x 203 on iDrive 8 (all of it is seen: the part the car keeps for such pictures, over the right end of its own speed
 * bar; where that part lies is the car's choice); on those the picture is made as big as fits, in the middle. cluster_render_client.js is cluster-render's own client (MPL-2.0, Robert Nisipeanu), copied as its
 * header asks.
 *
 * Frames: 30 a second at most, only when the frame changed, only the boxes of pixels that changed.
 *
 * Giving way: cluster-render steps the 'hud' target aside by itself while the stock HMI shows its lists on the HUD
 * (the media source list, playlists, recent calls) and for calls and other pop-ups (hud_yield_slots), and brings it
 * back a moment after. The layer keeps yield on (the default) for that (owner 2026-12-02 01:01).
 *
 * Coming back (T140): on iDrive 7 a phone's or BMW's turn card waits behind our picture in the same place, and the renderer
 * would keep the HUD for it as long as the route runs. With our own next turn on, the layer asks to keep its place (contend);
 * pop-ups still win. On iDrive 8 the car itself picks what it shows there and may not show our picture again after something
 * else was there: while it does not, the picture is taken back for a second and offered again, after AGAIN ms.
 *
 * Before the first picture: the car's display has to be up for a while, and the renderer must not have turned the HUD off
 * (ready.js, T81).
 *
 *   const g = new Glass(log); g.show(mode, place, canvas)   mode 'off' | 'on' | 'test' | 'away' (no layer, still linked);
 *                                                            place { size, x, y, keep: before turn cards }
 *   g.close()
 */
const { ClusterRender } = require('./cluster_render_client.js');
const { Canvas } = (function () { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();
const H = require('./hud-draw');
const { Ready } = require('./ready');

const SCENE = { w: 800, h: 480 };
const WIN = { x: 120, y: 120, w: H.IW, h: H.IH };     // what a G21 shows of the scene
const FILL = 0.92;                                    // of a smaller HUD: room to move it and for the edge
const ID8 = { w: 353, h: 203 };                       // iDrive 8's, seen to its edges
const AGAIN = [8000, 15000, 30000, 60000], BACK_MS = 1000, SETTLED_MS = 30000;
// a cluster with no HUD place for apps (F369): the target stays "slot locked" (Z4 G29, likely G16) or "accepted, not
// mapped" (F-series); said on the page once it has lasted NOSLOT_MS, so a slow start is not taken for it
const NOSLOT = /accepted,? not mapped|slot locked/i, NOSLOT_MS = 60000;
// the cluster's display service (Dcsm2) gone (F381): it stays gone until the car sleeps, whatever is restarted
const LOST = /display service gone|dcsm2? not available/i;
// F409: cluster-render never says hello (head unit software from 2019 has vsomeip 2, the renderer needs 3 and stays idle):
// said on the page once it has lasted SILENT_MS from the first try, so a slow start is not taken for it
const SILENT_MS = 180000;
// the Test pattern (T424, I370): "shown" only once the renderer says so after this test's own layer was made (a "shown" left
// from the picture before it does not count), and if that has not come TEST_WAIT_MS after the test started, the page says
// why with the renderer's own word for the HUD (or that it never answered)
const TEST_WAIT_MS = 10000;
// a changed picture not sent for this long is a stalled frame (T587): said once, the last minute dumped into the log
const STALL_MS = 3000;

/** The HUD's size in cluster-render's list of targets ("panel:1920x720 hud:480x240"), or the usual 800 x 480. */
function sceneOf(targets) {
    const m = /(?:^|[\s,;])hud:(\d{2,4})x(\d{2,4})/.exec(String(targets || ''));
    return m && Number(m[1]) >= 100 && Number(m[2]) >= 60 ? { w: Number(m[1]), h: Number(m[2]) } : SCENE;
}
/** The picture's window at 100 % on a scene: the measured one, else the biggest that fits, in the middle. */
function winOf(sc) {
    if (sc.w === SCENE.w && sc.h === SCENE.h) return WIN;
    const fill = sc.w === ID8.w && sc.h === ID8.h ? 1 : FILL, k = Math.min(1, sc.w * fill / H.IW, sc.h * fill / H.IH), w = Math.round(H.IW * k), h = Math.round(H.IH * k);
    return { x: Math.round((sc.w - w) / 2), y: Math.round((sc.h - h) / 2), w: w, h: h };
}
// 30 a second, as Redline's top rate: only the part that changed goes over, so a frame is a few kB, not the whole
// 560 x 240 picture (owner 2026-12-02 02:05: "sto samo 15 slika")
const FPS = 30;
/** Time for pacing and waiting, ms: never set back or forward as the head unit's clock is (GPS, network). */
const clock = () => { const h = process.hrtime(); return h[0] * 1e3 + h[1] / 1e6; };
const asBuffer = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.length);

/** The box of pixels that differ between a and b (w wide), or null; in three bands so a change at the top and one at
 * the bottom go as two small boxes (Redline's changedBoxes). */
function changedBoxes(a, b, w, h) {
    const out = [], bands = [[0, Math.round(h * 0.3)], [Math.round(h * 0.3), Math.round(h * 0.7)], [Math.round(h * 0.7), h]];
    bands.forEach((bd) => {
        let x0 = w, x1 = -1, y0 = -1, y1 = -1;
        for (let y = bd[0]; y < bd[1]; y++) {
            let i = y * w * 4, row = false;
            for (let x = 0; x < w; x++, i += 4) {
                if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) {
                    row = true; if (x < x0) x0 = x; if (x > x1) x1 = x;
                }
            }
            if (row) { if (y0 < 0) y0 = y; y1 = y; }
        }
        if (y0 >= 0) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    });
    return out;
}
/** The rows of rects rs of a w-wide RGBA picture packed one after another, as cr.pixels takes them. */
function packRects(d, w, rs) {
    let n = 0;
    rs.forEach((r) => { n += r.w * r.h * 4; });
    const out = Buffer.alloc(n), src = asBuffer(d);
    let off = 0;
    rs.forEach((r) => { for (let y = 0; y < r.h; y++) { src.copy(out, off, ((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4); off += r.w * 4; } });
    return out;
}

/** The picture's rectangle on the scene: the window at 100 %, scaled about its middle and moved. */
function rectOf(place, scene) {
    const sc = scene || SCENE, win = winOf(sc);
    const k = Math.min(sc.w / win.w, sc.h / win.h, Math.max(0.5, Math.min(1.4, (Number(place && place.size) || 100) / 100)));
    const w = Math.round(win.w * k), h = Math.round(win.h * k);
    const x = Math.round(win.x + (win.w - w) / 2 + (Number(place && place.x) || 0));
    const y = Math.round(win.y + (win.h - h) / 2 + (Number(place && place.y) || 0));
    return { x: Math.max(0, Math.min(sc.w - w, x)), y: Math.max(0, Math.min(sc.h - h, y)), w: w, h: h };
}

/** How far the picture can go either way from the middle at this size: { x, y } px. */
function roomOf(place, scene) {
    const r = rectOf({ size: place && place.size }, scene), sc = scene || SCENE;
    return { x: Math.min(r.x, sc.w - r.w - r.x), y: Math.min(r.y, sc.h - r.h - r.y) };
}

/** The test pattern: the whole scene with frames every 40 px, the picture's rectangle with its alignment grid, so it can be placed. */
function testPattern(r, scene) {
    const sc = scene || SCENE, cv = new Canvas(sc.w, sc.h);
    cv.clear([0, 0, 0, 255]);
    for (let i = 0; i * 40 < sc.h / 2; i++) {
        const c = i === 3 ? [255, 220, 120, 255] : [134, 227, 244, 120];
        cv.strokeRoundRect(i * 40 + 1, i * 40 + 1, sc.w - i * 80 - 2, sc.h - i * 80 - 2, 2, 2, c);
    }
    // the alignment grid (T387, I340): straight lines across the picture, 8 columns by 4 rows, and a centre cross,
    // so a picture the glass shows tilted or bent is seen at once against the car's own frame
    const g = [146, 240, 184, 110];
    for (let i = 1; i < 8; i++) cv.fillRect(Math.round(r.x + r.w * i / 8), r.y, 1, r.h, g);
    for (let i = 1; i < 4; i++) cv.fillRect(r.x, Math.round(r.y + r.h * i / 4), r.w, 1, g);
    const cx = Math.round(r.x + r.w / 2), cy = Math.round(r.y + r.h / 2), arm = Math.round(Math.min(r.w, r.h) / 4);
    cv.fillRect(cx - arm, cy - 1, 2 * arm, 3, [255, 220, 120, 255]);
    cv.fillRect(cx - 1, cy - arm, 3, 2 * arm, [255, 220, 120, 255]);
    cv.strokeRoundRect(r.x, r.y, r.w, r.h, 8, 3, [146, 240, 184, 255]);
    cv.text('HUD', r.x + r.w / 2, r.y + r.h / 2 + 12, Math.min(40, Math.round(r.h / 3)), [242, 248, 255, 255], { align: 'center', font: 'bold', literal: true });
    return cv;
}

class Glass {
    /**
     * log: the app's log. lm: lib/lastminute.js (optional, T587): every line the glass logs is kept there too, and a lost
     * display, a refused renderer, a layer error, a quarantine, a silent renderer or a stalled frame dumps the last minute.
     */
    constructor(log, lm) {
        this.lm = lm || null;
        this.log = log;
        if (this.lm) {
            const w = Object.create(log);
            w.info = (t) => { this.lm.note(t); log.info(t); };
            w.warn = (t) => { this.lm.note(t); log.warn(t); };
            this.log = w;
        }
        this.pendAt = null; this.stallSaid = false;
        this.cr = null; this.layer = 0; this.mode = 'off'; this.rect = null; this.sentKey = ''; this.lastAt = 0; this.capKb = null; this.sentLog = [];
        this.scene = SCENE;            // cluster-render says it at every connect
        this.state = 'off';            // what the target says: shown, waiting, yielded (giving way), ...
        this.ready = new Ready(); this.may = ''; this.now = 0; this.why = '';
        this.parkedAt = null; this.shownAt = null; this.backAt = null; this.tries = 0;
        this.dcsm = false; this.noSlotAt = null; this.noSlotSaid = false;
        this.openAt = null; this.heard = false; this.silentSaid = false;
        this.testAt = null; this.own = false; this.testSaid = false;
        this.cv = new Canvas(H.IW, H.IH); this.prev = new Canvas(H.IW, H.IH); this.whole = true;
    }
    _client() { return new ClusterRender('p96_hud'); }
    _connect() {
        if (this.cr) return;
        this.cr = this._client();
        this.cr.onFail = (where, e) => this.log.warn('hud: cluster-render ' + where + ' failed: ' + (e && e.message || e));   // F205
        if (this.openAt === null) this.openAt = this.now;
        // the client makes its old layer again by itself at a reconnect: it is dropped for a new one of the HUD's size now,
        // else the last picture before a restart stays on the glass under the new one
        this.cr.on('ready', () => { this.heard = true; this.why = ''; this._drop(); this.ready.reset(this.now); this.scene = sceneOf(this.cr.targets); this.log.info('hud: connected to cluster-render (' + this.cr.targets + ')'); });
        this.cr.on('disconnected', () => { this.log.warn('hud: cluster-render went away, reconnecting'); });
        this.cr.on('target', (name, state, holder, reason) => {
            if (name !== 'hud') return;
            this._seen(String(state));
            if (String(state) === 'shown' && this.layer && this.mode === 'test') this.own = true;
            const s = state + (holder ? ' behind ' + holder : '') + (reason ? ' (' + reason + ')' : '');
            if (s !== this.state) { this.state = s; this.log.info('hud: ' + s); }
            this._why(String(state), s);
        });
        this.cr.on('status', (text) => this.ready.heard(text, this.now));
        // why it will not draw (F350): a car the service cannot identify answers the hello with an error and its reason and
        // never says hello, and a layer can end in error; the page shows that reason, not "waiting for cluster-render"
        this.cr.on('refused', (op, ref, reason) => {
            this.log.warn('hud: refused ' + op + ': ' + reason);
            this._dump('renderer refused ' + op);
            if (op === 'hello' || !this.cr.ready || (ref && ref === this.layer)) this.why = String(reason || op || 'no reason given');
        });
        // held off until the next ignition (F194: our layers made the cluster restart twice in 10 min): the client sends
        // nothing more, the page says why
        this.cr.on('quarantine', (reason) => {
            this.why = 'held off until the next drive (' + String(reason || 'cluster restarts') + ')';
            this.log.warn('hud: quarantined by cluster-render: ' + reason);
            this._dump('quarantined');
        });
        this.cr.on('layer', (ref, state, reason) => {
            if (!ref || ref !== this.layer) return;
            if (state === 'shown' && this.mode === 'test') this.own = true;
            if (state === 'error') { this.why = String(reason || 'layer error'); this.log.warn('hud: layer error: ' + this.why); this._dump('layer error'); } else this.why = '';
        });
        // the service's own cap on picture bytes a second (a busy cluster); pictures over it wait for the next frame
        this.cr.on('budget', (capKb, maxKb, reason) => {
            this.capKb = capKb > 0 ? capKb : null;
            this.log.info('hud: picture budget ' + (this.capKb ? this.capKb + ' KB/s' : 'none') + (reason ? ' (' + reason + ')' : ''));
        });
        this.cr.connect();
    }
    /** The last minute into the log (lib/lastminute.js, T587), at most once a minute per reason. */
    _dump(reason) { if (this.lm) this.lm.dump(reason); }
    _drop() { this.pendAt = null; if (this.cr && this.cr.ready) this.why = ''; if (this.cr && this.layer) this.cr.drop(this.layer); this.layer = 0; this.sentKey = ''; this.whole = true; this.backAt = null; this.parkedAt = null; this.own = false; }
    _seen(state) {
        if (state === 'shown') { if (this.shownAt === null) this.shownAt = this.now; } else {
            // it stayed for a while: the next time it goes is a new story
            if (this.shownAt !== null && this.now - this.shownAt >= SETTLED_MS) this.tries = 0;
            this.shownAt = null;
        }
        if (state !== 'parked') this.parkedAt = null; else if (this.parkedAt === null) this.parkedAt = this.now;
    }
    /** The two target states the page names (F369, F381): no HUD place for apps, and the display service gone. */
    _why(state, s) {
        if (LOST.test(s)) {
            if (!this.dcsm) { this.dcsm = true; this.log.warn('hud: lost: the cluster\'s display service (Dcsm2) is gone, back after the car sleeps (' + s + ')'); this._dump('display lost'); }
        } else if (state === 'shown') this.dcsm = false;
        if (state !== 'shown' && NOSLOT.test(s)) { if (this.noSlotAt === null) this.noSlotAt = this.now; } else { this.noSlotAt = null; this.noSlotSaid = false; }
    }
    /** iDrive 8: offered and not shown for a while: taken back for a second, then offered again. */
    _again(now) {
        if (!this.layer || this.cr.backend !== 'id8') return;
        if (this.backAt !== null) {
            if (now - this.backAt >= BACK_MS) { this.backAt = null; this.parkedAt = null; this.cr.set(this.layer, { visible: true }); }
        } else if (this.parkedAt !== null && now - this.parkedAt >= AGAIN[Math.min(this.tries, AGAIN.length - 1)]) {
            this.tries++; this.backAt = now;
            this.log.info('hud: not shown by the car, offered again (' + this.tries + ')');
            this.cr.set(this.layer, { visible: false });
        }
    }
    close() { this._drop(); if (this.cr) { this.cr.removeAllListeners(); this.cr.close(); this.cr = null; } this.state = 'off'; this.may = ''; this.why = ''; this.dcsm = false; this.noSlotAt = null; this.noSlotSaid = false; this.openAt = null; this.heard = false; this.silentSaid = false; this.testAt = null; this.testSaid = false; }
    /** Whether cluster-render has never said hello in SILENT_MS since the first try (F409). */
    silent() { return !this.heard && this.openAt !== null && this.now - this.openAt >= SILENT_MS; }
    /** Whether the target has said it has no HUD place for apps for NOSLOT_MS. */
    noSlot() { return this.noSlotAt !== null && this.now - this.noSlotAt >= NOSLOT_MS; }
    /** What the page says: the renderer's word for the HUD, or why nothing is put there ('refused: <its reason>', 'dcsm':
     * the cluster's display service is gone, 'noslot': this cluster gives apps no HUD place,
     * 'silent': cluster-render never answered, F409). */
    says() {
        const s = this.may === 'wait' || this.may === 'blocked' ? this.may : this.why ? 'refused: ' + this.why : this.dcsm ? 'dcsm' : this.noSlot() ? 'noslot' : this.silent() ? 'silent' : this.state;
        return this.mode === 'test' ? this._testSays(s) : s;
    }
    /** The Test pattern's own line (T424): 'test: sent' until the renderer confirms this test's layer, 'test: no answer' or
     * 'test: not shown: <the renderer's word>' once that has not come in TEST_WAIT_MS; a named reason above wins. */
    _testSays(s) {
        if (this.own || (s !== 'off' && !/^(shown|waiting|idle|parked|yield)/.test(s))) return s;
        const late = this.testAt !== null && this.now - this.testAt >= TEST_WAIT_MS;
        if (!late) return /^shown/.test(s) ? 'test: sent' : s;
        return !this.cr || !this.cr.ready ? 'test: no answer' : 'test: not shown: ' + (!this.layer ? 'no layer made' : /^shown/.test(s) ? 'no word for this frame' : s);
    }

    /**
     * The Test pattern's seven lines for the page (T424, I370): what the renderer, the HUD and the test frame say now, so
     * one photo of the screen tells what went wrong. No position, no VIN. speed: the car's km/h, or null when not known.
     */
    diag(speed) {
        const cr = this.cr, s = (ms) => Math.round(ms / 1000) + ' s';
        const r = this.rect ? this.rect.split(',').map(Number) : null, sc = this.scene;
        const may = this.may === 'ok' ? 'ready' : this.may === 'wait' ? 'waiting for it to be up' : this.may === 'blocked' ? 'the renderer turned the HUD off' : 'not known yet';
        const sp = typeof speed === 'number' && isFinite(speed) ? speed : null;
        return [
            'Cluster renderer: ' + (cr && cr.ready ? 'connected' + (cr.backend ? ' (' + cr.backend + ')' : '') : this.openAt === null ? 'not asked' : this.heard ? 'reconnecting' : 'no answer for ' + s(this.now - this.openAt)),
            'HUD scene: ' + sc.w + ' x ' + sc.h,
            'The HUD says: ' + this.state,
            'Car\'s display: ' + may,
            'Test frame: ' + (!r ? 'not made' : r[2] + ' x ' + r[3] + ' at ' + r[0] + ', ' + r[1] + (this.own ? ', confirmed' : this.testAt !== null ? ', no word for ' + s(this.now - this.testAt) : '')),
            'Last refusal: ' + (this.why || 'none'),
            'Car: ' + (sp === null ? 'speed not known' : sp <= 1 ? 'standing' : 'moving, ' + Math.round(sp) + ' km/h: the Test ends'),
        ];
    }

    /** Each frame: mode, where it sits, and the frame f to draw (hud-draw.js). Sends only what changed, at most FPS.
     * now: only for the tests, else the clock that is never set. */
    show(mode, place, f, now) {
        if (now === undefined) now = clock();
        if (mode !== 'on' && mode !== 'test' && mode !== 'away') { if (this.cr) this.close(); this.mode = mode; return; }
        this.now = now;
        this._connect();
        // giving way (a call ringing): the layer goes, the link stays, so the picture is back at once after
        if (mode === 'away') { if (this.layer) this._drop(); this.mode = mode; return; }
        const r = rectOf(place, this.scene), rk = r.x + ',' + r.y + ',' + r.w + ',' + r.h;
        if (mode !== this.mode || (this.rect && this.rect !== rk && mode === 'test')) this._drop();
        if (mode === 'test' && this.mode !== 'test') { this.testAt = now; this.testSaid = false; }
        if (mode !== 'test') this.testAt = null;
        this.mode = mode;
        if (mode === 'test' && !this.testSaid && /^test: (no answer|not shown)/.test(this.says())) { this.testSaid = true; this.log.warn('hud: Test pattern ' + this.says().slice(6) + ' after ' + TEST_WAIT_MS / 1000 + ' s'); }
        if (!this.silentSaid && this.silent()) { this.silentSaid = true; this.log.warn('hud: cluster-render has not answered for ' + SILENT_MS / 1000 + ' s (installed? head unit software too old for it?)'); this._dump('renderer silent'); }
        if (!this.cr || !this.cr.ready) { this.may = ''; return; }
        if (!this.noSlotSaid && this.noSlot()) { this.noSlotSaid = true; this.log.warn('hud: no HUD place for apps on this cluster: ' + this.state + ' for ' + NOSLOT_MS / 1000 + ' s'); }
        if (this.ready.due(now)) this.cr.status();
        const may = this.ready.state(now);
        if (may !== this.may) {
            this.may = may;
            if (may === 'blocked') { this.log.warn('hud: the renderer turned the HUD off after ' + this.ready.last.strikes + ' display drops'); this._dump('renderer blocked'); }
            else this.log.info('hud: ' + (may === 'ok' ? 'the display is ready' : 'waiting for the car\'s display'));
        }
        if (may !== 'ok') { if (this.layer) this._drop(); return; }
        this._again(now);
        const keep = !!(place && place.keep);
        if (mode === 'test') {
            if (this.layer) return;
            this.layer = this.cr.image({ target: 'hud', klass: 'overlay', x: 0, y: 0, w: this.scene.w, h: this.scene.h, fps: 1 });
            if (this.layer) this.cr.pixels(this.layer, null, asBuffer(testPattern(r, this.scene).d));
            // a new frame (made again after a move) gets its own TEST_WAIT_MS to be confirmed
            this.rect = rk; this.testAt = now; this.testSaid = false;
            return;
        }
        if (!this.layer) {
            this.layer = this.cr.image({ target: 'hud', klass: 'overlay', x: r.x, y: r.y, w: r.w, h: r.h, iw: H.IW, ih: H.IH, fps: FPS, sampling: 'bilinear', contend: keep });
            this.rect = rk; this.keep = keep;
        } else if (this.rect !== rk) { this.cr.set(this.layer, r); this.rect = rk; }
        if (this.layer && this.keep !== keep) { this.cr.set(this.layer, { contend: keep }); this.keep = keep; }
        if (!this.layer || now - this.lastAt < 1000 / FPS - 2) return;
        const key = JSON.stringify(f);
        if (key === this.sentKey) { this.pendAt = null; return; }
        if (this.pendAt === null) this.pendAt = now;
        H.draw(this.cv, f);
        let ok, bytes;
        const rs = this.whole ? null : changedBoxes(this.prev.d, this.cv.d, H.IW, H.IH);
        bytes = rs ? rs.reduce((n, q) => n + 8 + 4 * q.w * q.h, 0) : 4 * H.IW * H.IH;
        // over the service's cap (budget): this picture waits, the next frame sends what changed since the last one sent
        if (!this._fits(bytes, now)) { this._stalled(now); return; }
        if (!rs) ok = this.cr.pixels(this.layer, null, asBuffer(this.cv.d));
        else ok = !rs.length || this.cr.pixels(this.layer, rs, packRects(this.cv.d, H.IW, rs));
        if (ok) {
            this.sentKey = key; this.lastAt = now; this.whole = false; this.prev.d.set(this.cv.d); if (rs === null || rs.length) this.sentLog.push([now, bytes]);
            if (this.stallSaid) this.log.info('hud: frames flow again');
            this.pendAt = null; this.stallSaid = false;
        } else this._stalled(now);
    }

    /** A changed picture not sent for STALL_MS (the socket full, over the budget): said once, the last minute dumped (T587). */
    _stalled(now) {
        if (this.stallSaid || this.pendAt === null || now - this.pendAt < STALL_MS) return;
        this.stallSaid = true;
        this.log.warn('hud: frame stalled: a new picture not sent for ' + Math.round((now - this.pendAt) / 1000) + ' s');
        this._dump('frame stalled');
    }

    /** Whether bytes more stay within the service's budget over the last second; nothing sent in a second always goes. */
    _fits(bytes, now) {
        this.sentLog = (this.sentLog || []).filter((e) => now - e[0] < 1000 && e[0] <= now);
        if (!this.capKb || !this.sentLog.length) return true;
        return this.sentLog.reduce((n, e) => n + e[1], 0) + bytes <= this.capKb * 1024;
    }
}

module.exports = { Glass, STALL_MS, rectOf, roomOf, sceneOf, winOf, testPattern, changedBoxes, packRects, WIN, SCENE };

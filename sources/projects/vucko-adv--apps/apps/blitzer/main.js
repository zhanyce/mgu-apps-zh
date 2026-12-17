'use strict';
/**
 * Blitzer: speed camera warnings on the iDrive 7 instrument cluster (the 1920x720 "panel" target, through
 * cluster-render), from the camera packs (packs/, tools/blitzer/build_packs.py: OpenStreetMap and our own list).
 *
 *   position.js  where the car is (the car's own position once found; the demo drive)
 *   cams.js      the packs near the car, in a grid
 *   alerts.js    which camera to warn about, the average in a section
 *   badge.js     the warning's picture
 *   page.js      the page on the centre screen
 *   updater.js   newer packs from GitHub when the car is online (0.7.0)
 *
 * The centre screen is the app's own page (page.js, a canvas screen, Zeiger's look): the warning now, the cameras,
 * the settings. The app keeps running after the page
 * is closed (OAP apps stay up in the background).
 */
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { Canvas } = require('./kit/canvas');
const pack = require('./kit/pack');
const { ClusterRender, DEFAULT_PATH } = require('./cluster_render_client.js');
const Cams = require('./cams');
const Alerts = require('./alerts');
const geo = require('./geo');
const badge = require('./badge');
const { Position } = require('./position');
const Page = require('./page');
const { Sound } = require('./sound');
const { Updater } = require('./updater');

// (the user, Dec 3 2026: at the bottom of the cluster, not the top) bottom centre by default, over BMW's bottom strip
const PLACES = { bottom: [680, 570], top: [680, 64], left: [100, 440], right: [1260, 440] };
// (0.5.0, the car: the cluster's warning stuck, went and came back, showed an old one, while the page was right) the
// cluster gets few pictures: a new warning at once, its numbers at most every DRAW_MS and only their part (badge.LIVE);
// it goes only after HIDE_STALE_MS without a fix; and a warning shown again waits SHOW_AFTER_MS for its picture
const DRAW_MS = 1000, HIDE_STALE_MS = 6000, SHOW_AFTER_MS = 300;
// (0.6.1, the car again: still stuck, gone and back on the cluster, right on the page) hiding the layer let the renderer
// release the whole panel 3 s later (its linger), and the next warning had to ask the KOMBI for it again, which takes
// seconds and can stall. Now a warning goes by opacity 0: the layer stays visible, so the panel stays mapped (empty and
// transparent) for KEEP_MS after the last warning; and a warning that drops out for a moment waits HIDE_GRACE_MS first.
const HIDE_GRACE_MS = 1500, KEEP_MS = 120000;
// (0.6.2, the user: "it still lags on the cluster, not smooth, the page is fine") the numbers go as the renderer's text
// layers (cluster-render 0.8.11): a string a change, no pixels; the distance counts down between fixes every FLOW_MS
// at the car's speed, in 10 m steps; the picture is written only for a new warning, and the bar's strip (badge.BAR)
// at most every DRAW_MS. A renderer without text layers gets the pixels as before.
// (Blitzer 2) 'you': the car's speed on the card's right (or a section's most)
const FLOW_MS = 250, TEXT_BOX_W = 320, TEXT_SLOTS = ['num', 'unit', 'chip', 'remain', 'you'];
const kitFonts = require('./kit/fonts');
// (0.5.0, the car: a 50 on the motorway with no camera there) on a motorway, a camera counts only this close to it
const ON_ROAD_M = 30;
// (0.5.1) the motorway is remembered this long when a fix does not match it (a GPS offset, a junction)
const ROAD_HOLD_MS = 6000;
// (0.8.0, the user: reliability first) the GPS's quality: a fix further from the last good one than the car could have
// gone (its speed, at least JUMP_MIN_KMH, times JUMP_SLACK, plus JUMP_M) is a jump: not used for the warnings; JUMP_TAKE
// jumps in a row are taken as the new place (out of a tunnel, a garage). The page shows the fixes' rate, their age and
// the jumps of the last QUALITY_MS
const JUMP_MIN_KMH = 30, JUMP_SLACK = 1.8, JUMP_M = 40, JUMP_TAKE = 3, QUALITY_MS = 60000;
// (0.6.0) chimes at least this far apart: in a section its own cameras and the section take turns on the cluster
const CHIME_GAP_MS = 20000;
const CAM_NEAR_M = 600, FIX_STALE_MS = 3000, AROUND_MS = 30000, STATUS_MS = 1000, CAR_SPEED_STALE_MS = 2000, SCAN_DELAY_MS = 4000;

class Blitzer {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.st = ctx.settings;
        this.config = ctx.spec.config || {};
        // (0.7.0) the bundled packs, or the newer ones the updater downloaded
        this.bundled = pack.open(path.join(__dirname, 'packs'));
        this.up = new Updater(ctx.dataDir, this.log);
        this.db = new Cams(this.up.store(this.bundled), this.log);
        this.car = new Car(ctx, ['speed']);
        this.pos = new Position(ctx, this.config.position || []);
        // (0.8.0) each kind off, a picture, or a picture and the chime (kindRed, kindMobile, ...; the old red / mobile
        // switches carried over once)
        if (this.st.get('_kindsV') !== 1) {
            if (this.st.get('red') === false) this.st.set('kindRed', 'off');
            if (this.st.get('mobile') === true) this.st.set('kindMobile', 'both');
            this.st.set('_kindsV', 1);
        }
        const on = (k) => this.st.get(k) !== 'off' && this.st.get(k) !== undefined;
        this.alerts = new Alerts(() => ({ tol: this.st.get('tol'), red: on('kindRed'), mobile: on('kindMobile'), bump: on('kindBump'), school: on('kindSchool'), useDir: this.st.get('useDir'), banned: this.st.get('banned') === true }));
        this.canvas = new Canvas(badge.W, badge.H);
        this.hudCanvas = new Canvas(badge.HW, badge.HH);   // (0.8.0) the HUD's warning (_hud)
        this.hudShown = '';
        this.view = null;
        this.shownKey = '';
        this.aroundAt = -Infinity;
        this.lastStatus = '';
        this.gq = { good: null, run: 0, jumps: [], times: [] };   // the GPS's quality (quality())
        this.warned = 0;
        this.sound = new Sound(ctx);
        this.alarmed = '';
    }

    start() {
        const cr = this.cr = new ClusterRender(this.ctx.spec.id, process.env.HUD_CLUSTER_SOCKET || this.config.socketPath || DEFAULT_PATH);
        const at = this._place();
        this.ref = cr.image({ target: this.config.target || 'panel', klass: 'alert', z: 10, x: at[0], y: at[1], w: badge.W, h: badge.H, visible: 0, opacity: 0 });
        cr.on('ready', () => {
            this.log.info('cluster-render ready (backend=' + cr.backend + ', text layers ' + (cr.texts ? 'yes' : 'no') + ')');
            if (cr.texts && !this.tx) { try { this._makeTexts(); } catch (e) { this.tx = null; this.log.warn('text layers: ' + e.message); } }
            if (this.view) this._show(this.view, true);
        });
        cr.on('layer', (ref, state, reason) => this.log.info('layer ' + ref + ': ' + state + (reason ? ' (' + reason + ')' : '')));
        cr.on('target', (t, state, holder, reason) => this.log.info('target ' + t + ': ' + state + (holder ? ' holder ' + holder : '') + (reason ? ' (' + reason + ')' : '')));
        cr.on('refused', (op, ref, reason) => this.log.warn('refused ' + op + ' ' + ref + ': ' + reason));
        // (0.7.2, cluster-render 0.9.0) kept off the cluster until the next ignition: the page says so
        cr.on('quarantine', (reason) => { this.log.warn('cluster-render keeps Blitzer off the cluster until the next ignition: ' + reason); this.kick(); });
        cr.connect();

        this.sound.start();
        this.pos.on('fix', (f) => this._fix(f));
        // (0.5.1) the demo drive jumped to its next road: nothing of the last one carries over (a passed camera, a section)
        this.pos.on('jump', () => { this.alerts.reset(); this.db.roads.state = null; this.onRoadAt = -Infinity; this.aroundAt = -Infinity; this._show(null, true); });
        this.pos.start();
        setTimeout(() => { this.pos.scan(this.ctx.dataDir); this.kick(); }, SCAN_DELAY_MS);
        this.st.onChange((key) => {
            if (key === 'place') {
                const p = this._place();
                cr.set(this.ref, { x: p[0], y: p[1] });
                if (this.tx) { this.tx.geo = {}; if (this.lit && this.view) this._texts(this.view, this.st.get('lang') || 'sr'); }
            }
            if (key === 'posDemo') { this.alerts.reset(); this.pos.setDemo(this.st.get('posDemo'), this.db); }
            if (key === 'enabled' || key === 'lang' || key === 'posDemo') this._show(this.view, true);
        });
        if (this.st.get('posDemo')) this.pos.setDemo(true, this.db);
        // a fix that stops coming: the warning goes
        this.tick = setInterval(() => {
            if (this.testTimer) return;
            const f = this.pos.fix, age = f ? Date.now() - f.t : Infinity;
            if (this.view && age > HIDE_STALE_MS) this._show(null, true);
            else if (this.view && this.view.mode === 'cam' && age > FIX_STALE_MS) {
                // (0.5.1) no fix for a while (a tunnel, a bridge): the distance counted down at the last speed, gone at 0
                const d = this.view.d0 - (this.view.kmh || 0) / 3.6 * age / 1000;
                if (d <= 0) this._show(null, true); else this._show(Object.assign({}, this.view, { d }));
            }
            if (this.reloadWanted && !this.view && !this.testTimer) this._reloadPacks();
            this.kick();
        }, STATUS_MS);
        // (0.6.2) the distance between fixes: counted down at the car's speed (text layers only: a string, no pixels)
        this.flow = setInterval(() => {
            const v = this.view;
            if (!v || v.mode !== 'cam' || !v.at || !this.lit || this.testTimer || this.shownMode !== 'text' || !this._textMode()) return;
            const age = Date.now() - v.at;
            if (age > FIX_STALE_MS) return;
            this._texts(Object.assign({}, v, { d: Math.max(0, v.d - (v.kmh || 0) / 3.6 * age / 1000) }), this.st.get('lang') || 'sr');
        }, FLOW_MS);
        this.up.start(() => this.db.index, () => { this.reloadWanted = true; });
        this.log.info('Blitzer ' + this.ctx.spec.version + ': ' + this.db.index.length + ' packs, ' + this.db.total() + ' cameras and sections');
    }

    /** (0.7.0) new packs came in: read them again, between warnings (a camera's key is its place in its pack) */
    _reloadPacks() {
        this.reloadWanted = false;
        try {
            const db = new Cams(this.up.store(this.bundled), this.log);
            if (!db.index.length) return;
            this.db = db;
            this.alerts.reset();
            this.onRoadAt = -Infinity;
            this.aroundAt = -Infinity;
            if (this.st.get('posDemo')) { this.pos.setDemo(false); this.pos.setDemo(true, this.db); }
            this.log.info('packs read again: ' + this.db.index.length + ' packs, ' + this.db.total() + ' cameras and sections');
            this.kick();
        } catch (e) { this.log.warn('packs read again: ' + e.message); }
    }

    /** the page redraws (it reads view, pos and db itself) */
    kick() { if (this.page) this.page.kick(); }

    _place() { return PLACES[this.st.get('place')] || PLACES.bottom; }

    /** km/h: the car's own speed while it is fresh (the demo drive has its own) */
    _kmh(f) {
        if (f.src === 'demo') return f.kmh;
        const d = this.car.data(), age = this.car.ageOf('speed');
        if (!d.demo && typeof d.speed === 'number' && age !== null && age < CAR_SPEED_STALE_MS) return d.speed;
        return typeof f.kmh === 'number' ? f.kmh : 0;
    }

    /** (0.8.0) true when the fix fits the last good one at the car's speed; else counted as a jump */
    _plausible(f, kmh) {
        const q = this.gq, g = q.good;
        q.times.push(f.t); while (q.times.length && f.t - q.times[0] > QUALITY_MS) q.times.shift();
        while (q.jumps.length && f.t - q.jumps[0] > QUALITY_MS) q.jumps.shift();
        if (!g || f.src === 'demo' || f.t <= g.t || f.t - g.t > 30000) { q.good = f; q.run = 0; return true; }
        const room = Math.max(kmh || 0, JUMP_MIN_KMH) / 3.6 * (f.t - g.t) / 1000 * JUMP_SLACK + JUMP_M;
        if (geo.dist(g.lat, g.lon, f.lat, f.lon) <= room) { q.good = f; q.run = 0; return true; }
        q.jumps.push(f.t);
        if (++q.run >= JUMP_TAKE) { q.good = f; q.run = 0; this.log.info('GPS: ' + JUMP_TAKE + ' jumps in a row, taken as the new place'); this.alerts.reset(); return true; }
        return false;
    }

    /** (0.8.0) the GPS's quality for the page: { level: 'good' | 'weak' | 'lost', hz, age, jumps, line } */
    quality() {
        const now = Date.now(), f = this.pos.fix, q = this.gq;
        const age = f ? now - f.t : Infinity, recent = q.times.filter((t) => now - t <= 10000);
        const hz = recent.length / 10, jumps = q.jumps.filter((t) => now - t <= QUALITY_MS).length;
        const level = age > FIX_STALE_MS ? 'lost' : jumps >= 2 || hz < 0.5 || age > 1500 ? 'weak' : 'good';
        const line = age === Infinity ? 'no fix yet' : (hz >= 1 ? hz.toFixed(0) : hz.toFixed(1)) + ' fixes/s · last ' + (age < 10000 ? (age / 1000).toFixed(1) + ' s' : Math.round(age / 1000) + ' s') + ' ago'
            + (jumps ? ' · ' + jumps + (jumps === 1 ? ' jump' : ' jumps') + ' this minute' : '');
        return { level, hz, age, jumps, line };
    }

    _fix(f) {
        if (Date.now() - this.aroundAt > AROUND_MS) { this.aroundAt = Date.now(); this.db.around(f.lat, f.lon); }
        const fx = { lat: f.lat, lon: f.lon, heading: f.heading, kmh: this._kmh(f), t: f.t };
        // (0.8.0) a jump (the GPS off by more than the car could have gone): the warning stays as it is, this fix is not used
        if (!this._plausible(f, fx.kmh)) { this.log.info('GPS jump ignored (' + f.src + ')'); return; }
        // on a motorway carriageway: only the cameras on it (a town's camera beside it is in the look-ahead cone too)
        // (0.5.1) any carriageway going the car's way counts (a motorway is several pieces in the data), and the motorway
        // is remembered ROAD_HOLD_MS when a fix misses it
        const roads = this.db.roads, m = roads.match(fx.lat, fx.lon, fx.heading);
        if (m) this.onRoadAt = fx.t;
        const head = fx.heading;
        const keep = fx.t - (this.onRoadAt || -Infinity) <= ROAD_HOLD_MS && head !== null && head !== undefined
            ? (c) => { const cm = roads.match(c.lat, c.lon, head); return !!cm && cm.d <= ON_ROAD_M; } : null;
        const a = this.alerts.update(fx, this.db, keep);
        // (the user, Dec 3 2026) on a motorway: the average from junction to junction, unless a camera or a marked section
        // is close (CAM_NEAR_M)
        const r = this.st.get('motorway') !== false ? this.db.roads.update(fx, this.st.get('tol')) : null;
        const v = a && (a.mode !== 'cam' || a.d < CAM_NEAR_M || !r) ? a : r || a;
        if (v && (!this.view || this.view.key !== v.key)) {
            this.warned++;
            this.log.info('warning: ' + v.mode + ' ' + (v.kind || '') + ' ' + v.key + (v.limit ? ' limit ' + v.limit : '') + (v.d ? ' at ' + Math.round(v.d) + ' m' : ''));
        }
        const was = this.view && this.view.key;
        if (v && v.mode === 'cam') { v.d0 = v.d; v.at = fx.t; }
        this.real = v;
        if (this.testTimer) return;          // the test warning has the cluster
        this._sound(v, was);
        this._show(v);
        if ((v && v.key) !== was) this.kick();
    }

    /**
     * (0.8.0) The warning on the HUD too (setting "hud"): its own small layer on the "hud" target, made the first time,
     * redrawn when its key changes, at most every DRAW_MS; hidden with no warning.
     */
    _hud(v) {
        const lang = this.st.get('lang') || 'sr', want = v && this.st.get('hud') === true ? badge.hudKey(v, lang) : '';
        if (want === this.hudShown) return;
        if (!want) { this.hudShown = ''; clearTimeout(this.hudTimer); this.hudTimer = null; if (this.hudRef) this.cr.set(this.hudRef, { visible: 0 }); return; }
        const now = Date.now();
        if (this.hudShown && now - (this.hudAt || 0) < DRAW_MS) {
            if (!this.hudTimer) this.hudTimer = setTimeout(() => { this.hudTimer = null; this._hud(this.view); }, DRAW_MS - (now - this.hudAt));
            return;
        }
        if (!this.hudRef) this.hudRef = this.cr.image({ target: 'hud', klass: 'alert', z: 10, x: Math.round((800 - badge.HW) / 2), y: 300, w: badge.HW, h: badge.HH, visible: 0, opacity: 1 });
        badge.drawHud(this.hudCanvas, v, lang);
        const d = this.hudCanvas.d;
        this.cr.pixels(this.hudRef, null, Buffer.from(d.buffer, d.byteOffset, d.length));
        if (!this.hudShown) this.cr.set(this.hudRef, { visible: 1, opacity: 1 });
        this.hudShown = want; this.hudAt = now;
    }

    _show(v, force) {
        this.view = v;
        const on = !!v && this.st.get('enabled') !== false;
        this._hud(on ? v : null);
        const lang = this.st.get('lang') || 'sr', k = on ? badge.key(v, lang) : '', id = on ? badge.ident(v, lang) : '';
        if (!on) {
            // (0.6.1) gone after HIDE_GRACE_MS (a fix or two without it, it comes back unseen); at once when forced
            if (force) this._dim();
            else if (!this.offTimer && (this.lit || this.showTimer)) this.offTimer = setTimeout(() => this._dim(), HIDE_GRACE_MS);
            return;
        }
        clearTimeout(this.offTimer); this.offTimer = null;
        if (this._textMode()) { this._showText(v, lang, force); return; }
        if (k === this.shownKey && !force && this.shownMode === 'px') return;
        const now = Date.now();
        const same = id === this.shownId && !force && this.shownMode === 'px';
        if (same && now - (this.drawnAt || 0) < DRAW_MS) {
            // the same warning, its numbers changed: drawn when DRAW_MS has passed, with what is newest then
            if (!this.drawTimer) this.drawTimer = setTimeout(() => { this.drawTimer = null; if (this.view) this._show(this.view); }, DRAW_MS - (now - this.drawnAt));
            return;
        }
        clearTimeout(this.drawTimer); this.drawTimer = null;
        this.shownKey = k; this.shownId = id; this.drawnAt = now; this.shownMode = 'px';
        badge.draw(this.canvas, v, lang);
        const d = this.canvas.d;
        if (same && this.lit) {
            const L = badge.LIVE, rows = [];
            for (let y = L.y; y < L.y + L.h; y++) { const o = (y * badge.W + L.x) * 4; rows.push(Buffer.from(d.buffer, d.byteOffset + o, L.w * 4)); }
            this.cr.pixels(this.ref, [L], Buffer.concat(rows));
        } else {
            this.cr.pixels(this.ref, null, Buffer.from(d.buffer, d.byteOffset, d.length));
        }
        this._showSoon();
    }

    /** the picture first, then the layer shown: never the last warning's picture for a moment */
    _showSoon() {
        clearTimeout(this.releaseTimer); this.releaseTimer = null;
        if (this.lit || this.showTimer) return;
        this.showTimer = setTimeout(() => {
            this.showTimer = null;
            if (!this.shownKey) return;
            this.lit = true;
            if (this.visible) this.cr.set(this.ref, { opacity: 1 });
            else { this.visible = true; this.cr.set(this.ref, { visible: 1, opacity: 1 }); this._textsVisible(1); }
            if (this.pendingT) { const p = this.pendingT; this.pendingT = null; this._texts(p[0], p[1]); }
        }, SHOW_AFTER_MS);
    }

    _textMode() { return !!(this.tx && this.cr.ready && this.cr.texts); }

    /**
     * (0.6.2) The renderer's fonts for the badge's texts (kit fonts, the baked size the picture uses for each) and a
     * text layer for each of TEXT_SLOTS, over the picture.
     */
    _makeTexts() {
        const lang = this.st.get('lang') || 'sr';
        const probe = badge.texts(this.canvas, { mode: 'cam', d: 500, limit: 50, kmh: 80, over: true }, lang);
        const probe2 = badge.texts(this.canvas, { mode: 'road', avg: 100, remain: 1000, len: 2000 }, lang);
        const probe3 = badge.texts(this.canvas, { mode: 'cam', d: 500, limit: 50, kmh: 40, over: false }, lang);
        const items = [probe.num, probe.unit, probe.chip, probe2.remain, probe3.you];
        const fonts = {}, layers = {};
        items.forEach((t) => {
            const f = kitFonts.get(t.font, t.size), key = t.font + ':' + f.size;
            if (fonts[key]) return;
            const glyphs = Object.keys(f.glyphs).map(Number).sort((a, b) => a - b).map((code) => {
                const g = f.glyphs[code];
                return code + ':' + [g[0], g[1], g[2], g[3], Math.round(g[4]), Math.round(f.ascent + g[5]), Math.max(0, Math.round(g[6]))].join(',');
            }).join(' ');
            const pw = Math.ceil(f.atlasW / 8) * 8;
            let px = f.alpha;
            if (pw !== f.atlasW) { px = Buffer.alloc(pw * f.atlasH); for (let y = 0; y < f.atlasH; y++) f.alpha.copy(px, y * pw, y * f.atlasW, (y + 1) * f.atlasW); }
            const ref = this.cr.font({ target: this.config.target || 'panel', w: pw, h: f.atlasH, pixels: px, line: f.ascent + f.descent, glyphs });
            if (!ref) throw new Error('font ' + key + ' refused');
            fonts[key] = { ref, size: f.size, ascent: f.ascent, descent: f.descent };
        });
        TEXT_SLOTS.forEach((n, i) => {
            const t = items[i], f = fonts[t.font + ':' + kitFonts.get(t.font, t.size).size];
            const ref = this.cr.text({ target: this.config.target || 'panel', klass: 'alert', z: 11, x: 0, y: 0, w: TEXT_BOX_W, h: 40,
                visible: this.visible ? 1 : 0, font: f.ref, max: 24, align: t.align, text: '' });
            if (!ref) throw new Error('text layer ' + n + ' refused');
            layers[n] = ref;
        });
        this.tx = { fonts, layers, geo: {}, str: {} };
        this.log.info('text layers: ' + Object.keys(fonts).join(', '));
    }

    _textsVisible(on) { if (this.tx) TEXT_SLOTS.forEach((n) => this.cr.set(this.tx.layers[n], { visible: on })); }

    /** (0.6.2) the texts of a view on the cluster now (or when the layer shows, while it waits for its picture) */
    _texts(v, lang) {
        if (!this.tx) return;
        if (!this.lit) { this.pendingT = [v, lang]; return; }
        // the distance never goes up by a little (a fix behind the count-down); by a lot (a new route) it does
        const id = badge.ident(v, lang);
        if (v.mode === 'cam') {
            if (this.flowId === id && v.d > this.flowD && v.d - this.flowD < 100) v = Object.assign({}, v, { d: this.flowD });
            this.flowId = id; this.flowD = v.d;
        }
        const T = badge.texts(this.canvas, v, lang, 10), at = this._place();
        TEXT_SLOTS.forEach((n) => {
            const t = T[n], ref = this.tx.layers[n];
            if (!t) { if (this.tx.str[n]) { this.tx.str[n] = ''; this.cr.setText(ref, ''); } return; }
            const f = this.tx.fonts[t.font + ':' + kitFonts.get(t.font, t.size).size], k = t.size / f.size;
            const x = at[0] + Math.round(t.align === 'right' ? t.x - TEXT_BOX_W : t.align === 'center' ? t.x - TEXT_BOX_W / 2 : t.x);
            const y = at[1] + Math.round(t.y - f.ascent * k), h = Math.round((f.ascent + f.descent) * k);
            const g = [x, y, h, t.color.join(',')].join('|');
            if (this.tx.geo[n] !== g) {
                this.tx.geo[n] = g;
                this.cr.set(ref, { x, y, w: TEXT_BOX_W, h });
                this.cr.textStyle(ref, { size: h, align: t.align, color: t.color.map((c) => Math.round(c / 255 * 1000) / 1000) });
            }
            if (this.tx.str[n] !== t.str) { this.tx.str[n] = t.str; this.cr.setText(ref, t.str); }
        });
    }

    /** (0.6.2) the bar's strip alone (badge.BAR), from the picture without the texts */
    _bar(v, lang) {
        this.barK = badge.barKey(v); this.drawnAt = Date.now();
        badge.draw(this.canvas, v, lang, { texts: false });
        const d = this.canvas.d, L = badge.BAR, rows = [];
        for (let y = L.y; y < L.y + L.h; y++) { const o = (y * badge.W + L.x) * 4; rows.push(Buffer.from(d.buffer, d.byteOffset + o, L.w * 4)); }
        this.cr.pixels(this.ref, [L], Buffer.concat(rows));
    }

    /** (0.6.2) a view with the texts on text layers: a new warning's picture whole, then only strings and the bar */
    _showText(v, lang, force) {
        const id = badge.ident(v, lang), now = Date.now();
        if (id !== this.shownId || force || this.shownMode !== 'text') {
            clearTimeout(this.drawTimer); this.drawTimer = null;
            this.shownKey = id; this.shownId = id; this.shownMode = 'text'; this.drawnAt = now; this.barK = badge.barKey(v);
            this.flowId = null;
            badge.draw(this.canvas, v, lang, { texts: false });
            const d = this.canvas.d;
            this.cr.pixels(this.ref, null, Buffer.from(d.buffer, d.byteOffset, d.length));
            this._texts(v, lang);
            this._showSoon();
            return;
        }
        this._texts(v, lang);
        if (badge.barKey(v) !== this.barK) {
            if (now - this.drawnAt >= DRAW_MS) this._bar(v, lang);
            else if (!this.drawTimer) this.drawTimer = setTimeout(() => {
                this.drawTimer = null;
                const w = this.view;
                if (w && this.shownMode === 'text' && badge.ident(w, lang) === this.shownId) this._bar(w, lang);
            }, DRAW_MS - (now - this.drawnAt));
        }
        this._showSoon();
    }

    /**
     * (0.6.1) The warning off the cluster: opacity 0, the layer still visible, so the renderer keeps the panel mapped
     * and the next warning shows at once. Only after KEEP_MS with none is the layer hidden and the panel let go.
     */
    _dim() {
        clearTimeout(this.offTimer); this.offTimer = null;
        clearTimeout(this.drawTimer); this.drawTimer = null;
        clearTimeout(this.showTimer); this.showTimer = null;
        this.shownKey = ''; this.shownId = ''; this.pendingT = null;
        if (this.lit) { this.lit = false; this.cr.set(this.ref, { opacity: 0 }); }
        if (this.tx) TEXT_SLOTS.forEach((n) => { if (this.tx.str[n]) { this.tx.str[n] = ''; this.cr.setText(this.tx.layers[n], ''); } });
        if (this.visible && !this.releaseTimer) {
            this.releaseTimer = setTimeout(() => {
                this.releaseTimer = null;
                if (!this.lit && this.visible) { this.visible = false; this.cr.set(this.ref, { visible: 0 }); this._textsVisible(0); }
            }, KEEP_MS);
        }
    }

    /**
     * (0.6.0) The sound: a chime when a camera or a marked section comes (not a motorway's junction to junction: that is
     * on all the time), the alarm once a warning turns over the limit.
     */
    _sound(v, was) {
        const route = this.st.get('sound');
        if (!v || route === 'off' || this.st.get('enabled') === false) return;
        const o = { route, volume: (this.st.get('volume') || 70) / 100 };
        // (0.8.0) the chime only for a kind set to picture and sound
        const kind = v.mode === 'section' ? 'kindSection' : ({ red: 'kindRed', mobile: 'kindMobile', bump: 'kindBump', school: 'kindSchool' })[v.kind] || 'kindFixed';
        const chime = v.key === 'test' || this.st.get(kind) === undefined || this.st.get(kind) === 'both';
        if (chime && v.key !== was && v.mode !== 'road' && Date.now() - (this.chimedAt || 0) > CHIME_GAP_MS) { this.chimedAt = Date.now(); this.sound.play('chime', o); }
        if (v.over && v.mode !== 'road' && this.alarmed !== v.key && this.st.get('alarm') !== false) { this.alarmed = v.key; this.sound.play('alarm', o); }
    }

    /**
     * (0.6.0) A 14 s test warning on the cluster, parked too: a 50 camera from 800 m to 0, the first half at 72 (over,
     * with the alarm), then at 48. The real warnings come back after it.
     */
    test() {
        if (this.testTimer) return;
        const t0 = Date.now(), DUR = 14000;
        this.alarmed = '';
        this.chimedAt = 0;
        const step = () => {
            const e = Date.now() - t0;
            if (e >= DUR) { clearInterval(this.testTimer); this.testTimer = null; this._show(this.real || null, true); this.kick(); return; }
            const kmh = e < DUR / 2 ? 72 : 48, v = { mode: 'cam', key: 'test', kind: 'fixed', limit: 50, d: 800 * (1 - e / DUR), kmh, over: kmh > 50 + (this.st.get('tol') || 0) };
            v.d0 = v.d;
            if (e === 0 || !this.view || this.view.key !== 'test') this._sound(v, null); else this._sound(v, 'test');
            this._show(v);
            this.kick();
        };
        step();
        this.testTimer = setInterval(step, 250);
    }

    /** (0.6.0) The chime now, whatever the settings (Settings › Sound › Sound test). */
    soundTest() {
        const route = this.st.get('sound') === 'interrupt' ? 'interrupt' : 'overlay';
        this.sound.play('chime', { route, volume: (this.st.get('volume') || 70) / 100 });
        setTimeout(() => this.kick(), 3000);
    }

    /** km/h of a fix, for the page */
    kmh(f) { return this._kmh(f); }

    stop() { this.up.stop(); clearInterval(this.tick); clearInterval(this.flow); clearInterval(this.testTimer); clearTimeout(this.drawTimer); clearTimeout(this.showTimer); clearTimeout(this.offTimer); clearTimeout(this.releaseTimer); this.pos.setDemo(false); try { this.cr.close(); } catch (e) { /* exiting */ } }
}

mgu.run({
    start(ctx) {
        let app;
        try {
            app = new Blitzer(ctx);
            app.start();
            // the page on the centre screen (page.js): the warning now, the cameras, the settings
            app.page = new Page(ctx, app);
            app.page.start();
        } catch (e) {
            // nothing drawn, but stay up: an exit here would count as a crash on the car
            ctx.log.error('Blitzer failed to start: ' + (e && e.stack || e));
            return;
        }
        process.on('exit', () => app.stop());
    },
});

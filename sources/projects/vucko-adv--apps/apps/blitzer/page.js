'use strict';
/**
 * page.js - Blitzer's own page on the centre screen (Dec 3 2026; the user: the kit's plain menu was dull, "make it
 * like Zeiger, modern and usable"). Zeiger's system (page.js there): the header's tabs, glass cards, the settings as
 * groups on the left and the open group's rows on the right (a switch, a segmented choice, or - value +), in the same
 * fonts (zsb, zsm). Blitzer's own colour is the camera amber of its warnings.
 *
 *   Drive     what matters at a glance: the warning as the cluster shows it now (or "road clear" / why not), the
 *             speed, the limit, the warnings this drive; on the right the GPS, the camera data and two switches.
 *   Cameras   the country packs (the ones near the car marked) and every kind of warning, drawn as on the cluster.
 *   Settings  Warnings, What to warn about, GPS (the sources the Store found and the catalog list, page by page),
 *             Demo, About.
 *
 * Drawn on the kit's canvas screen, 1600 x 520 logical px (more below when the full-screen layout has room). Every
 * tap target is a stop for the iDrive controller too. The fonts have no Č Ć Š Ž Đ: names go plain (badge.plain).
 *
 *   new Page(ctx, app).start()     app: main.js's Blitzer (view, pos, db, warned, kmh())
 */
const G = require('./kit/gauges');
const rec = require('./kit/record');
const { Canvas } = require('./kit/canvas');
const badge = require('./badge');

const W = 1600, L = 24, R = 1576;
const B = 'zsb', M = 'zsm';
const C = {
    bg: '#050608', panel: '#0b0d11', text: '#ffffff', soft: '#c9ced8', dim: '#9aa3b2', faint: '#ffffff17', glass: '#ffffff0d',
    acc: '#ffb000', accSoft: '#ffd27a', ok: '#3ddc84', warn: '#ff9f1a', bad: '#ff5a4f', sign: '#e3201b',
};
const A = G.withAlpha;
const FIX_STALE_MS = 3000;
// English names for the pack's codes (the packs carry Serbian ones, and the fonts lack their letters)
const COUNTRY = { rs: 'Serbia', ba: 'Bosnia and Herzegovina', me: 'Montenegro', mk: 'North Macedonia', hr: 'Croatia', si: 'Slovenia',
    hu: 'Hungary', bg: 'Bulgaria', ro: 'Romania', gr: 'Greece', al: 'Albania', at: 'Austria', xk: 'Kosovo' };
const GROUPS = [
    { name: 'Warnings', about: 'The warning on the cluster: when, where and in which language.', rows: [
        ['enabled', 'Warnings on the cluster', 'off: nothing is drawn, the page still shows them'],
        ['tol', 'Over the limit from', 'the warning turns red past the limit plus this'],
        ['place', 'Where on the cluster', 'bottom centre is clear of BMW\'s gauges'],
        ['hud', 'On the HUD too', 'the sign and the distance on the windscreen'],
        ['lang', 'Language on the cluster', 'the words in the warning'],
    ] },
    // (0.8.0) each kind: off, a picture, or a picture with the chime
    { name: 'What to warn about', about: 'Each kind: off, a picture, or a picture with the chime.', rows: [
        ['kindFixed', 'Speed cameras', 'fixed cameras, always shown'],
        ['kindSection', 'Average-speed sections', 'marked sections, always shown'],
        ['kindRed', 'Red-light cameras', 'at traffic lights'],
        ['kindMobile', 'Mobile camera spots', 'places where the police often stand'],
        ['kindBump', 'Speed bumps', 'where OpenStreetMap has them, 300 m ahead'],
        ['kindSchool', 'School zones', 'where OpenStreetMap has them, 300 m ahead'],
    ] },
    { name: 'Roads', about: 'Which cameras count on the road you drive.', rows: [
        ['motorway', 'Motorway sections', 'the average from junction to junction'],
        ['useDir', 'Only my side of the road', 'cameras facing the other way stay quiet'],
        ['banned', 'Where not allowed: warn anyway', 'North Macedonia forbids it · at your own risk'],
    ] },
    // (0.6.0) the sound through the car's speakers (sound.js)
    { name: 'Sound', about: 'A chime from the car\'s speakers when a camera comes, an alarm when you are over its limit.', rows: [
        ['sound', 'Warning sound', 'over the music, as a navigation prompt'],
        ['alarm', 'Alarm over the limit', 'three quick notes, once a warning'],
        ['volume', 'Volume', 'of the chime and the alarm'],
        ['_soundTest', 'Sound test', (p) => p.app.sound.lines()[0], 'soundTest'],
    ] },
    { name: 'GPS', about: 'Where the car is comes from the car\'s own navigation. The Store looked for it when it installed Blitzer.', rows: [], gps: true },
    { name: 'Demo', about: 'Try Blitzer without driving: a test warning, or a made-up drive past real Serbian cameras and the A2.', rows: [
        ['_test', 'Test warning', '14 s on the cluster with the sound, parked too', 'test'],
        ['posDemo', 'Demo drive', 'warnings on the cluster as on a real drive'],
        ['demo', 'Demo speed', 'made-up speed while the car sends none'],
    ] },
    { name: 'About', about: [
        'Blitzer is in beta: speed camera warnings on the BMW instrument cluster, for Serbia and its neighbours.',
        'Fixed and red-light cameras, average-speed sections and every Serbian motorway junction to junction.',
        'The cameras travel with the app; when the car is online, newer ones come in the background. Not made by or connected with BMW.',
    ], rows: [] },
];
const CREDITS = [
    'Blitzer by vucko-adv.',
    'Camera and road data: OpenStreetMap contributors (ODbL), and our own list.',
    'MGU App Kit by cauliflowermossgrape (MIT). cluster-render client by Robert Nisipeanu (MPL 2.0).',
    'Fonts: Barlow Semi Condensed (SIL Open Font License).',
];
// the kinds of warning, drawn on the Cameras tab as on the cluster
const SAMPLES = [
    { mode: 'cam', kind: 'fixed', limit: 100, d: 640, kmh: 96, over: false, key: 's1' },
    { mode: 'cam', kind: 'fixed', limit: 60, d: 310, kmh: 78, over: true, key: 's2' },
    { mode: 'cam', kind: 'red', limit: null, d: 180, kmh: 40, over: false, key: 's3' },
    { mode: 'road', ref: 'A2', to: 'Lajkovac', limit: 130, avg: 124, remain: 3800, len: 12700, kmh: 128, over: false, key: 's4' },
];
const IMG_LIVE = 0x424c0001, IMG_SAMPLE = 0x424c0010;
const HERO_BG = '#0c0e12';
const GPS_LH = 24;

class Page {
    constructor(ctx, app) {
        this.ctx = ctx; this.app = app;
        this.tab = 0;
        this.group = 0;
        this.gpsPage = 0;
        this.liveKey = null;
        this.samples = null;
        this.cv = new Canvas(badge.W, badge.H);
    }

    start() {
        const ctx = this.ctx;
        Object.assign(ctx.theme(), { sel: C.acc, selText: '#ffffff', accent2: C.accSoft, bg: C.bg });
        if (ctx.onTab) ctx.onTab((i) => this.openTab(i));
        this.loop = ctx.loop('MAIN', 4, () => this.render());
        ctx.settings.onChange(() => this.kick());
        this.render();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }
    openTab(i) { if (i >= 0 && i <= 2) { this.tab = i; this.kick(); } }

    /* ---------- settings ---------- */
    get(k) { return this.ctx.settings.get(k); }
    set(k, v) { if (this.get(k) !== v) this.ctx.settings.set(k, v); this.kick(); }
    item(k) { return this.ctx.settings.item(k) || {}; }
    steps(k) { const it = this.item(k); return it.steps || (it.options || []).map((o) => o[0]); }
    step(k, d) {
        const list = this.steps(k), it = this.item(k);
        if (!list.length) return;
        const i = Math.max(0, list.indexOf(this.get(k)));
        this.set(k, list[it.steps ? Math.max(0, Math.min(list.length - 1, i + d)) : (i + d + list.length) % list.length]);
    }
    valueText(k, v) {
        if (v === undefined) v = this.get(k);
        const it = this.item(k);
        if (k === 'tol') return v ? '+' + v + ' km/h' : 'At the limit';
        if (k === 'demo') return { auto: 'Auto', on: 'On', off: 'Off' }[v] || String(v);
        if (k === 'volume') return v + ' %';
        if (k === 'sound') return { overlay: 'Over music', interrupt: 'Music stops', off: 'Off' }[v] || String(v);
        if (it.type === 'bool') return v ? 'On' : 'Off';
        const o = (it.options || []).find((x) => x[0] === v);
        return o ? o[1] : String(v);
    }
    summary(g) {
        const on = (k) => this.get(k) !== false;
        if (g.name === 'Warnings') return (on('enabled') ? 'on' : 'off') + ' · red from ' + this.valueText('tol').toLowerCase() + ' · ' + this.valueText('place').toLowerCase();
        if (g.name === 'What to warn about') {
            const s = [['kindRed', 'red lights'], ['kindMobile', 'mobile spots'], ['kindBump', 'bumps'], ['kindSchool', 'schools']].filter((x) => this.get(x[0]) && this.get(x[0]) !== 'off').map((x) => x[1]);
            return 'speed cameras' + (s.length ? ', ' + s.join(', ') : '');
        }
        if (g.name === 'Roads') return [on('motorway') ? 'motorway sections' : null, on('useDir') ? 'my side only' : 'both sides', this.get('banned') === true ? 'warn where banned' : null].filter(Boolean).join(' · ');
        if (g.name === 'GPS') return this.gps().line;
        if (g.name === 'Sound') return this.get('sound') === 'off' ? 'off' : (this.get('sound') === 'interrupt' ? 'music stops' : 'over the music') + ' · ' + this.valueText('volume') + (this.get('alarm') !== false ? ' · alarm' : '');
        if (g.name === 'Demo') return 'demo drive ' + (this.get('posDemo') ? 'on' : 'off');
        return 'version ' + ((this.ctx.spec && this.ctx.spec.version) || '?') + ' · credits';
    }

    /* ---------- the state, for the page ---------- */
    /** the GPS in words: { state: 'live' | 'demo' | 'wait' | 'none', label, line, src } */
    gps() {
        const pos = this.app.pos, f = pos.fix, fresh = f && Date.now() - f.t < FIX_STALE_MS, n = pos.sources.length;
        if (fresh && f.src === 'demo') return { state: 'demo', label: 'DEMO DRIVE', line: 'the demo drive', src: 'Demo drive' };
        // (0.8.0) its quality: weak (jumps, slow or late fixes) shows so, with the numbers
        if (fresh) {
            const q = this.app.quality ? this.app.quality() : null;
            if (q && q.level === 'weak') return { state: 'weak', label: 'GPS WEAK', line: q.line, src: f.src, q };
            return { state: 'live', label: 'GPS', line: q ? q.line : 'from the car', src: f.src, q };
        }
        if (n) return { state: 'wait', label: 'NO GPS YET', line: n + ' sources found, none sending yet', src: null };
        return { state: 'none', label: 'NO GPS', line: 'no source found on this car', src: null };
    }
    stateColor(s) { return s === 'live' ? C.ok : s === 'demo' ? C.acc : s === 'wait' || s === 'weak' ? C.warn : C.bad; }

    /* ---------- drawing ---------- */
    render() {
        const cv = this.ctx.canvas(W, 520), bottom = G.pageBottom(cv);
        cv.clear(C.bg);
        cv.gradientRect(0, 0, W, bottom + 8, [[0, '#0d0f13'], [0.6, C.bg], [1, C.bg]]);
        const g = this.gps();
        G.frame(cv, this.ctx.theme(), ['Drive', 'Cameras', 'Settings'], this.tab, [
            { text: 'BETA', color: C.accSoft },
            { text: g.label, color: this.stateColor(g.state) },
        ]);
        if (!cv.chrome && cv.tabRects) cv.tabRects.forEach((r) => cv.target(r.x, r.y, r.w, r.h, () => this.openTab(r.i), 'tab:' + r.i, 0));
        if (this.tab === 0) this.drive(cv, bottom, g);
        else if (this.tab === 1) this.cameras(cv, bottom);
        else this.settings(cv, bottom);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }

    /**
     * the live warning as the cluster draws it, as an image at 1:1 (the page's images are opaque and scaled nearest
     * pixel): laid over the hero's own colour here, sent again only when it changes
     */
    liveImage(v) {
        const lang = this.get('lang') || 'sr', k = badge.key(v, lang);
        if (k !== this.liveKey) {
            this.liveKey = k;
            badge.draw(this.cv, v, lang);
            rec.setImage(IMG_LIVE, badge.W, badge.H, over(this.cv.d, HERO_BG));
        }
        return IMG_LIVE;
    }

    /** the warning in words, under its picture */
    words(v) {
        const what = v.mode === 'road' ? v.ref + ' to ' + badge.plain(v.to || 'the end') + ': your average since ' + badge.plain(v.from || 'joining')
            : v.mode === 'section' ? 'Average-speed section: your average since its start'
                : v.kind === 'red' ? 'Red-light camera' : v.kind === 'mobile' ? 'A place where mobile cameras stand' : v.kind === 'bump' ? 'Speed bump' : v.kind === 'school' ? 'School zone' : 'Speed camera';
        const lim = v.limit ? ', limit ' + v.limit : '';
        const over = v.over ? (v.mode === 'cam' ? ' · ' + Math.max(1, Math.round(v.kmh - v.limit)) + ' km/h over' : ' · over the limit') : '';
        return what + lim + over;
    }

    drive(cv, bottom, g) {
        const app = this.app, v = app.view, top = 52, tilesH = 132, gap = 14;
        const hx = L, hw = 1000, hy = top, hh = bottom - 12 - top - tilesH - gap;
        // the hero: the warning now, or the road clear, or why there is none
        const acc = v ? badge.accent(v) : null;
        cv.roundRect(hx, hy, hw, hh, 22, HERO_BG);
        if (acc) cv.gradientRect(hx + 2, hy + 2, hw - 4, 56, [[0, A(acc, 0.18)], [1, A(acc, 0)]]);
        cv.strokeRoundRect(hx, hy, hw, hh, 22, acc ? 2 : 1, acc ? A(acc, 0.8) : C.faint);
        if (v) {
            cv.text('ON THE CLUSTER NOW', hx + 32, hy + 40, 17, acc, { font: B, spacing: 2, literal: true });
            if (this.get('enabled') === false) pill(cv, hx + hw - 20, hy + 14, 'HIDDEN: WARNINGS OFF', C.dim);
            const by = hy + 64 + Math.max(0, (hh - 64 - badge.H - 56) / 2);
            cv.image(this.liveImage(v), hx + (hw - badge.W) / 2, by, badge.W, badge.H);
            cv.text(fit(cv, this.words(v), 22, hw - 64, M), hx + hw / 2, by + badge.H + 40, 22, v.over ? C.text : C.soft, { font: M, align: 'center', literal: true });
        } else {
            // (0.7.2) cluster-render 0.9.0 keeps an app off the cluster until the next ignition when its layers kept restarting it
            const q = app.cr && app.cr.quarantined;
            const cx = hx + 120, cy = hy + hh / 2, col = q ? C.bad : g.state === 'live' || g.state === 'weak' || g.state === 'demo' ? C.ok : this.stateColor(g.state);
            cv.circle(cx, cy, 62, A(col, 0.12));
            cv.circle(cx, cy, 44, A(col, 0.22));
            cv.circle(cx, cy, 18, col);
            const big = q ? 'Cluster blocked' : g.state === 'live' || g.state === 'weak' || g.state === 'demo' ? 'Road clear' : g.state === 'wait' ? 'Waiting for GPS' : 'No GPS found';
            const sub = q ? 'Until the next ignition; warnings show here. Why: ' + q : g.state === 'weak' ? 'The GPS is weak (' + g.line + '): a warning may come late.' : g.state === 'live' || g.state === 'demo' ? 'No camera in the next 30 seconds. A warning shows here and on the cluster.'
                : g.state === 'wait' ? 'Blitzer listens to the sources the Store found. Drive off: the position comes with the car.'
                    : 'The Store found no position source on this car. Settings › GPS lists what the car offers.';
            cv.text(big, cx + 110, cy + 4, 54, C.text, { font: B, literal: true });
            cv.text(fit(cv, sub, 20, hw - (cx + 110 - hx) - 32, M), cx + 110, cy + 42, 20, C.dim, { font: M, literal: true });
        }
        // the tiles: the speed, the limit, the warnings this drive
        const ty = hy + hh + gap, tw = (hw - 2 * gap) / 3;
        const fix = app.pos.fix, fresh = fix && Date.now() - fix.t < FIX_STALE_MS, kmh = fresh ? Math.round(app.kmh(fix)) : null;
        const limit = v && v.limit ? v.limit : null;
        tile(cv, hx, ty, tw, tilesH, 'SPEED', kmh === null ? '–' : String(kmh), 'km/h', limit && kmh > limit ? C.bad : C.text);
        tile(cv, hx + tw + gap, ty, tw, tilesH, 'LIMIT AHEAD', limit ? '' : '–', limit ? '' : 'no camera ahead', C.text);
        if (limit) {
            const cx = hx + tw + gap + 24 + 38, cy = ty + 84;
            cv.circle(cx, cy, 38, C.sign); cv.circle(cx, cy, 29, '#ffffff');
            cv.text(String(limit), cx, cy + 11, limit > 99 ? 28 : 34, '#111111', { font: B, align: 'center', literal: true });
            cv.text(v.mode === 'cam' ? badge.distText(v.d) + ' ahead' : badge.distText(v.remain) + ' to the end', cx + 56, cy + 10, 26, C.soft, { font: B, literal: true });
        }
        tile(cv, hx + 2 * (tw + gap), ty, tw, tilesH, 'WARNINGS THIS DRIVE', String(app.warned), app.warned === 1 ? 'camera' : 'cameras', C.text);

        // the right: GPS, the cameras, two switches
        const rx = hx + hw + 24, rw = R - rx;
        let y = top;
        const ch1 = 132;
        card(cv, rx, y, rw, ch1);
        cv.text('GPS', rx + 24, y + 38, 17, C.dim, { font: B, spacing: 2, literal: true });
        pill(cv, rx + rw - 18, y + 16, g.state === 'live' ? 'LIVE' : g.state === 'weak' ? 'WEAK' : g.state === 'demo' ? 'DEMO' : g.state === 'wait' ? 'WAITING' : 'NOT FOUND', this.stateColor(g.state));
        cv.text(fit(cv, g.state === 'live' ? 'Good fix' : g.state === 'weak' ? 'Weak fix' : g.state === 'demo' ? 'Demo drive' : g.state === 'wait' ? 'Not sending yet' : 'Not found', 30, rw - 48, B), rx + 24, y + 82, 30, g.state === 'weak' ? C.warn : C.text, { font: B, literal: true });
        // (0.8.0) the fixes' rate, their age and the jumps; the source's name on the GPS settings page
        cv.text(fit(cv, g.line, 18, rw - 48, M), rx + 24, y + 110, 18, C.dim, { font: M, literal: true });
        cv.target(rx, y, rw, ch1, () => { this.tab = 2; this.group = 2; this.kick(); }, 'gps', 16);
        y += ch1 + 14;
        const ch2 = 132, db = app.db, loaded = Object.keys(db.loaded);
        card(cv, rx, y, rw, ch2);
        cv.text('CAMERAS', rx + 24, y + 38, 17, C.dim, { font: B, spacing: 2, literal: true });
        cv.text(num(db.total()), rx + 24, y + 86, 40, C.text, { font: B, literal: true });
        cv.text('in ' + db.index.length + ' countries', rx + 24 + cv.textWidth(num(db.total()), 40, { font: B, literal: true }) + 12, y + 86, 20, C.dim, { font: M, literal: true });
        let chx = rx + 24;
        if (loaded.length) loaded.forEach((cc) => { chx += chip(cv, chx, y + 98, cc.toUpperCase(), C.acc) + 8; });
        else cv.text('loaded once the position is known', rx + 24, y + 116, 18, C.dim, { font: M, literal: true });
        cv.target(rx, y, rw, ch2, () => this.openTab(1), 'cams', 16);
        y += ch2 + 14;
        const ch3 = bottom - 12 - y;
        card(cv, rx, y, rw, ch3);
        const rh = ch3 / 2;
        switchRow(cv, this, rx + 24, y, rw - 48, rh, 'enabled', 'Warnings on the cluster');
        cv.fillRect(rx + 24, y + rh, rw - 48, 1, C.faint);
        switchRow(cv, this, rx + 24, y + rh, rw - 48, rh, 'posDemo', 'Demo drive');
        // the warning changes with the drive: redraw while one shows or the position is live
        if (v || fresh) { clearTimeout(this.liveT); this.liveT = setTimeout(() => this.kick(), 500); }
    }

    cameras(cv, bottom) {
        const db = this.app.db, top = 52, cols = 4, gap = 14;
        const list = db.index.slice().sort((a, b) => (a.cc === 'rs' ? -1 : b.cc === 'rs' ? 1 : b.cams - a.cams));
        const rows = Math.ceil(list.length / cols), cw = (R - L - gap * (cols - 1)) / cols, sampleH = 128;
        const ch = Math.min(136, (bottom - 12 - top - sampleH - 26 - gap * (rows - 1)) / rows);
        list.forEach((p, i) => {
            const x = L + (i % cols) * (cw + gap), y = top + Math.floor(i / cols) * (ch + gap), on = !!db.loaded[p.cc];
            cv.roundRect(x, y, cw, ch, 16, on ? A(C.acc, 0.1) : C.glass);
            cv.strokeRoundRect(x, y, cw, ch, 16, on ? 2 : 1, on ? C.acc : C.faint);
            cv.roundRect(x + 20, y + 20, 64, 44, 10, on ? C.acc : A('#ffffff', 0.1));
            cv.text(p.cc.toUpperCase(), x + 52, y + 51, 24, on ? '#111111' : C.soft, { font: B, align: 'center', literal: true });
            cv.text(fit(cv, COUNTRY[p.cc] || badge.plain(p.name), 24, cw - 124, B), x + 100, y + 50, 24, C.text, { font: B, literal: true });
            cv.text(num(p.cams) + ' cameras' + (p.sections ? ' · ' + p.sections + (p.sections === 1 ? ' section' : ' sections') : ''), x + 20, y + ch - 44, 20, C.soft, { font: M, literal: true });
            const banned = p.legal === 'banned';
            cv.text(banned ? (this.get('banned') === true ? 'NOT ALLOWED · ON AT YOUR RISK' : 'NOT ALLOWED THERE · OFF') : (on ? 'near the car · ' : '') + 'data of ' + dateText(p.built), x + 20, y + ch - 18, 17, banned ? C.warn : on ? C.accSoft : C.dim, { font: banned ? B : M, literal: true });
        });
        // the kinds of warning, as on the cluster
        const sy = bottom - 12 - sampleH;
        cv.text('THE WARNINGS ON THE CLUSTER', L, sy - 12, 17, C.dim, { font: B, spacing: 2, literal: true });
        if (!this.samples) {
            this.samples = SAMPLES.map((s, i) => {
                const c = new Canvas(badge.W, badge.H);
                badge.draw(c, s, this.get('lang') || 'sr');
                rec.setImage(IMG_SAMPLE + i, badge.W, badge.H, over(c.d, C.bg));
                return IMG_SAMPLE + i;
            });
            this.samplesLang = this.get('lang');
        } else if (this.samplesLang !== this.get('lang')) { this.samples = null; return this.cameras(cv, bottom); }
        const sw = (R - L - gap * 3) / 4, sh = Math.min(sampleH, sw * badge.H / badge.W), bw = sh * badge.W / badge.H;
        this.samples.forEach((id, i) => cv.image(id, L + i * (sw + gap) + (sw - bw) / 2, sy + (sampleH - sh) / 2, bw, sh));
    }

    settings(cv, bottom) {
        const gx = L, gw = 460, gy = 52, gap = 8, gh = Math.min(76, Math.floor((bottom - 12 - gy - gap * (GROUPS.length - 1)) / GROUPS.length));
        GROUPS.forEach((g, i) => {
            const y = gy + i * (gh + gap), sel = i === this.group;
            cv.roundRect(gx, y, gw, gh, 14, sel ? A(C.acc, 0.12) : C.glass);
            cv.strokeRoundRect(gx, y, gw, gh, 14, sel ? 2 : 1, sel ? C.acc : C.faint);
            cv.text(g.name, gx + 22, y + gh / 2 - 2, 25, C.text, { font: B, literal: true });
            cv.text(fit(cv, this.summary(g), 17, gw - 44, M), gx + 22, y + gh / 2 + 22, 17, sel ? C.accSoft : C.dim, { font: M, literal: true });
            cv.target(gx, y, gw, gh, () => { this.group = i; this.gpsPage = 0; this.kick(); }, 'group:' + i, 14);
        });
        const g = GROUPS[this.group], px = gx + gw + 24, pw = R - px, py = gy, ph = bottom - 12 - py;
        cv.roundRect(px, py, pw, ph, 20, A(C.panel, 0.92));
        cv.strokeRoundRect(px, py, pw, ph, 20, 1, C.faint);
        cv.text(g.name, px + 32, py + 52, 38, C.text, { font: B, literal: true });
        const about = [].concat(g.about || []);
        about.forEach((l, j) => cv.text(fit(cv, l, 19, pw - 64, M), px + 32, py + 86 + j * 24, 19, C.dim, { font: M, literal: true }));
        const y = py + 104 + (about.length - 1) * 24;
        if (g.gps) return this.gpsPanel(cv, px + 32, y, pw - 64, py + ph - 16);
        const credits = g.name === 'About', room = py + ph - 10 - y - (credits ? CREDITS.length * 26 + 30 : 0);
        const rh = Math.min(84, Math.floor(room / Math.max(1, g.rows.length)));
        g.rows.forEach((row, j) => this.row(cv, px + 32, y + j * rh, pw - 64, rh, row));
        if (credits) {
            const cy = y + 10;
            cv.fillRect(px + 32, cy - 8, pw - 64, 1, C.faint);
            CREDITS.forEach((s, j) => cv.text(fit(cv, s, 18, pw - 64, M), px + 32, cy + 24 + j * 26, 18, j ? C.dim : C.soft, { font: M, literal: true }));
            cv.text('Version ' + ((this.ctx.spec && this.ctx.spec.version) || '?'), px + pw - 32, py + 52, 20, C.accSoft, { font: B, align: 'right', literal: true });
        }
    }

    /** GPS: the sources the Store found (state each), then every catalog name that speaks of a position; a tap: next page */
    gpsPanel(cv, x, y, w, yEnd) {
        const pos = this.app.pos, sc = pos.scanned, lines = [];
        if (pos.sources.length) {
            lines.push(['Sources the Store found on this car (> the one in use):', C.soft]);
            pos.sourceLines().forEach((l) => lines.push([l, /sending/.test(l) ? C.ok : /error/.test(l) ? C.bad : C.dim]));
        } else lines.push(['The Store found no source when it installed Blitzer. A photo of the list below helps.', C.warn]);
        lines.push(['', C.dim]);
        if (!sc) lines.push(['Reading the car\'s interface catalog...', C.dim]);
        else if (sc.error) lines.push(['No interface catalog here (' + sc.error + ').', C.dim]);
        else {
            lines.push([sc.ifaces.length + ' of ' + sc.interfaces + ' interfaces name a position (also in data/position.txt):', C.soft]);
            String(sc.text || '').split('\n').forEach((l) => lines.push([l, C.dim]));
        }
        const per = Math.max(1, Math.floor((yEnd - y - 34) / GPS_LH)), pages = Math.max(1, Math.ceil(lines.length / per));
        if (this.gpsPage >= pages) this.gpsPage = 0;
        cv.fillRect(x, y - 8, w, 1, C.faint);
        lines.slice(this.gpsPage * per, (this.gpsPage + 1) * per).forEach((l, j) => cv.text(fit(cv, l[0], 18, w, M), x, y + 18 + j * GPS_LH, 18, l[1], { font: M, literal: true }));
        if (pages > 1) {
            cv.text('page ' + (this.gpsPage + 1) + ' of ' + pages + ' · tap for the next', x + w, yEnd - 4, 17, C.accSoft, { font: M, align: 'right', literal: true });
            cv.target(x, y - 8, w, yEnd - y + 8, () => { this.gpsPage = (this.gpsPage + 1) % pages; this.kick(); }, 'gps:page', 12);
        }
    }

    row(cv, x, y, w, h, row) {
        const k = row[0], label = row[1], sub = typeof row[2] === 'function' ? row[2](this) : row[2], mid = y + h / 2;
        cv.fillRect(x, y, w, 1, C.faint);
        cv.text(label, x, sub ? mid + 1 : mid + 9, 25, C.text, { font: B, literal: true });
        if (row[3]) {
            // (0.6.0) a button: the app's method row[3]
            if (sub) cv.text(fit(cv, sub, 17, w - 260, M), x, mid + 25, 17, C.dim, { font: M, literal: true });
            const bw = 200, bh = Math.min(54, h - 16), bx = x + w - bw, by = mid - bh / 2, busy = row[3] === 'test' && !!this.app.testTimer;
            cv.roundRect(bx, by, bw, bh, bh / 2, busy ? A(C.acc, 0.25) : C.acc);
            cv.text(busy ? 'RUNNING' : 'PLAY', bx + bw / 2, mid + 8, 22, busy ? C.accSoft : '#111111', { font: B, align: 'center', spacing: 1.5, literal: true });
            cv.target(bx, by, bw, bh, () => { if (row[3] === 'soundTest') this.app.soundTest(); else this.app[row[3]](); this.kick(); }, 'act:' + k, bh / 2);
            return;
        }
        const it = this.item(k);
        if (sub) cv.text(fit(cv, sub, 17, w - 420, M), x, mid + 25, 17, C.dim, { font: M, literal: true });
        if (it.type === 'bool') {
            toggle(cv, x + w - 76, mid - 20, this.get(k) === true, 76, 40);
            cv.target(x, y + 4, w, h - 8, () => this.set(k, !(this.get(k) === true)), 'set:' + k, 12);
            return;
        }
        const opts = this.steps(k);
        if (it.options && opts.length <= 3) {
            const sw = 380, sh = Math.min(58, h - 16), sx = x + w - sw, sy = mid - sh / 2, cw = sw / opts.length, cur = this.get(k);
            cv.roundRect(sx, sy, sw, sh, sh / 2, A('#ffffff', 0.07));
            cv.strokeRoundRect(sx, sy, sw, sh, sh / 2, 1, A('#ffffff', 0.12));
            opts.forEach((o, i) => {
                const ox = sx + i * cw, on = o === cur, t = this.valueText(k, o);
                if (on) cv.roundRect(ox + 4, sy + 4, cw - 8, sh - 8, (sh - 8) / 2, C.acc);
                cv.text(fit(cv, t, 22, cw - 16, B), ox + cw / 2, mid + 8, 22, on ? '#111111' : C.soft, { font: B, align: 'center', literal: true });
                cv.target(ox, sy, cw, sh, () => this.set(k, o), 'seg:' + k + ':' + o, sh / 2);
            });
            return;
        }
        const sw = 320, sh = Math.min(58, h - 16), sx = x + w - sw, sy = mid - sh / 2, v = this.valueText(k);
        cv.roundRect(sx, sy, sw, sh, sh / 2, A('#ffffff', 0.07));
        cv.strokeRoundRect(sx, sy, sw, sh, sh / 2, 1, A('#ffffff', 0.12));
        cv.text('−', sx + 42, mid + 11, 34, C.text, { font: B, align: 'center', literal: true });
        cv.text('+', sx + sw - 42, mid + 11, 34, C.text, { font: B, align: 'center', literal: true });
        cv.text(fit(cv, v, 24, sw - 170, B), sx + sw / 2, mid + 9, 24, C.acc, { font: B, align: 'center', literal: true });
        cv.target(sx, sy, 84, sh, () => this.step(k, -1), 'dec:' + k, sh / 2);
        cv.target(sx + sw - 84, sy, 84, sh, () => this.step(k, 1), 'inc:' + k, sh / 2);
    }
}

/* ---------- pieces ---------- */
/** straight-alpha RGBA laid over a solid colour (#rrggbb): opaque RGBA bytes */
function over(px, bg) {
    const r = parseInt(bg.slice(1, 3), 16), g = parseInt(bg.slice(3, 5), 16), b = parseInt(bg.slice(5, 7), 16), out = Buffer.alloc(px.length);
    for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3] / 255;
        out[i] = Math.round(px[i] * a + r * (1 - a)); out[i + 1] = Math.round(px[i + 1] * a + g * (1 - a)); out[i + 2] = Math.round(px[i + 2] * a + b * (1 - a)); out[i + 3] = 255;
    }
    return out;
}
function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function dateText(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || '');
    return m ? Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1] : '?';
}
function fit(cv, s, size, w, font) {
    s = String(s);
    if (cv.textWidth(s, size, { font, literal: true }) <= w) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, { font, literal: true }) > w) s = s.slice(0, -1);
    return s + '…';
}
function card(cv, x, y, w, h) {
    cv.roundRect(x, y, w, h, 18, C.glass);
    cv.strokeRoundRect(x, y, w, h, 18, 1, C.faint);
}
function tile(cv, x, y, w, h, label, big, unit, col) {
    card(cv, x, y, w, h);
    cv.text(label, x + 24, y + 36, 16, C.dim, { font: B, spacing: 2, literal: true });
    if (big) {
        const bw = cv.text(big, x + 24, y + h - 26, 56, col, { font: B, literal: true });
        if (unit) cv.text(unit, x + 24 + bw + 10, y + h - 28, 22, C.dim, { font: M, literal: true });
    }
}
function toggle(cv, x, y, on, w, h) {
    cv.roundRect(x, y, w, h, h / 2, on ? C.acc : A('#ffffff', 0.18));
    cv.circle(on ? x + w - h / 2 : x + h / 2, y + h / 2, h / 2 - 4, '#ffffff');
}
function switchRow(cv, page, x, y, w, h, k, label) {
    const mid = y + h / 2;
    cv.text(label, x, mid + 9, 24, C.text, { font: B, literal: true });
    toggle(cv, x + w - 76, mid - 20, page.get(k) === true, 76, 40);
    cv.target(x - 12, y + 4, w + 24, h - 8, () => page.set(k, !(page.get(k) === true)), 'sw:' + k, 12);
}
function pill(cv, xr, y, s, c) {
    const w = cv.textWidth(s, 16, { font: B, spacing: 2, literal: true }) + 52;
    cv.roundRect(xr - w, y, w, 36, 18, A('#000000', 0.5));
    cv.strokeRoundRect(xr - w, y, w, 36, 18, 1, A(c, 0.5));
    cv.circle(xr - w + 20, y + 18, 5, c);
    cv.text(s, xr - w + 33, y + 24, 16, c, { font: B, spacing: 2, literal: true });
}
function chip(cv, x, y, s, c) {
    const w = cv.textWidth(s, 16, { font: B, spacing: 1.5, literal: true }) + 22;
    cv.roundRect(x, y, w, 26, 8, A(c, 0.18));
    cv.text(s, x + 11, y + 19, 16, c, { font: B, spacing: 1.5, literal: true });
    return w;
}

module.exports = Page;

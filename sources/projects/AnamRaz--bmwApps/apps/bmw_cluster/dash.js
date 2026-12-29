'use strict';
/**
 * dash.js - puts a scene (scene.js) on the cluster and keeps it moving.
 *
 * At most 10 layers: a black backdrop, the rev counter, the shift lights, the bars, the left panel, the static
 * picture, the digits, the Track look's power bar, and two small ones for the turn signals. What moves is sent as one small "animate" message a layer:
 * the cluster then slides from the old value to the new one by itself, at its own frame rate, over a little more than
 * the time until the next value is due. The rev counter, which moves the most, follows paths in time (revs, glide.js). Text is redrawn into the static picture a few hundred bytes at a time.
 *
 * Every timer and callback runs in guard(): an uncaught exception would end the app, and the car removes an app
 * that keeps ending. Plain Node 8 (the car runs 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');
const { Art } = require('./art');
const Feed = require('./feed');
const scene = require('./scene');
const styles = require('./styles');
const gauges = require('./gauges');
const shaders = require('./shaders');
const options = require('./options');
const tz = require('./tz');
const { now: time } = require('./clock');
const { Glide } = require('./glide');

const isNum = gauges.isNum;
const Z = { back: 0, dial: 10, lamps: 11, bars: 12, left: 13, pow: 14, turnL: 15, turnR: 15, art: 20, digits: 30 };
const SLIDE_MIN = 40, SLIDE_MAX = 320, SLIDE_LONG = 1.2;   // ms a value takes to its new place: a little longer than until the next, so it never stands still in between
const EPS = 0.0008;                                        // the rev counter: what is too little to move for, 6 rpm of 8000
const LATE = 17;                                           // ms until cluster-render has passed a message on, on average (it does so 30 times a second)
const CLOCK_OLD = 60000, CLOCK_OLDEST = 600000;            // the rev counter's clock is set again after this: while it rests, and in any case
const KNOWN_MODE_LATE = 4000;                              // no drive mode from the car by then: Comfort
const BLINK_MS = 60;                                       // past the shift point: lamps on and off, 8 times a second
const TURN_MS = 640, TURN_ON = 335;                        // a turn signal's flash, as BMW's cluster has it (measured on a G05 by idv7lol)
// towards full boost: from this part of it on, the chevrons move one step in ms and are this bright
const SURGE = [{ from: 0, ms: 0, show: 0 }, { from: 0.7, ms: 800, show: 0.4 }, { from: 0.82, ms: 420, show: 0.7 }, { from: 0.92, ms: 190, show: 1 }];
const CLOCK = { property: 'uniform', name: 'u_clk', loop: true, keys: [[0, 0], [3600000, 3600]] };
const c01 = (c) => c.map((v) => v / 255);

class Dash {
    constructor(ctx) {
        this.ctx = ctx; this.log = ctx.log;
        this.feed = new Feed(ctx, (k) => this.get(k));
        this.client = null;
        this.art = new Art(scene.W, scene.H);
        this.live = {};                                    // layer name -> { ref, last: { uniform -> slide } }
        this.assets = {};
        this.shown = null;                                 // { mode, look, colour, scheme, sc } on the cluster now
        this.preview = null;                               // { mode, until }: the settings page shows another mode for a while
        this.statusFns = []; this.lastStatus = '';
        this.states = {}; this.drops = []; this.sent = 0; this.rate = 0;
        this.count = { revs: 0, ticks: 0, late: 0, at: time() };
        this.noRamp = 0;                                   // animations refused; from the third on, values are set directly
        this.t0 = time();
    }

    start() {
        const path = process.env.CLUSTER_SOCKET || (this.ctx.spec.config || {}).socketPath;
        this.client = new ClusterRender(this.ctx.spec.id, path);
        const c = this.client;
        ['_write'].forEach((n) => { const f = c[n].bind(c); c[n] = (m) => { this.sent++; return f(m); }; });   // messages a second, for the status line
        c.on('ready', () => this.guard('ready', () => { this.log.info('cluster-render ready'); this.status(); }));
        c.on('disconnected', () => this.guard('disconnected', () => this.lost()));
        c.on('layer', (ref, state, reason) => { if (this.states[ref] !== state) { this.states[ref] = state; if (state === 'shown') this.guard('clock', () => this.setClock(ref)); if (reason) this.log.info('layer ' + ref + ' ' + state + ': ' + reason); this.status(); } });
        c.on('refused', (op, ref, reason) => this.guard('refused', () => {
            this.log.warn('cluster-render refused ' + op + ' ' + ref + ': ' + reason);
            if (op === 'animate' && Object.keys(this.live).some((n) => this.live[n].ref === ref) && ++this.noRamp === 3) this.steps();
        }));
        c.on('error', (e) => this.log.warn('cluster-render: ' + e));
        c.connect();
        this.feed.car.onSample(() => this.guard('revs', () => this.revs(true)));
        this.feed.onMode(() => this.guard('mode', () => { this.preview = null; this.refresh(); }));   // a real change ends a preview
        this.feed.turnFns.push(() => this.guard('turn signal', () => this.indicate()));
        this.feed.nightFns.push(() => this.guard('night', () => this.refresh()));
        this.feed.onState(() => this.guard('vehicle state', () => this.refresh()));
        this.ctx.settings.onChange((k) => this.guard('setting', () => this.setting(k)));
        this.refresh();
        this.arm();
        this.slow = setInterval(() => this.guard('slow', () => this.second()), 1000);
    }
    stop() {
        clearInterval(this.timer); clearInterval(this.slow);
        if (this.client) this.client.close();
    }
    guard(what, fn) {
        try { return fn(); } catch (e) {
            const s = what + ': ' + (e && e.stack || e);
            if (s !== this.lastError) { this.lastError = s; this.log.error(s); }
            return undefined;
        }
    }

    /* ---------- settings ---------- */
    /** A setting's definition: the stock list's (app.json) or our own page's (options.js). */
    item(k) { return this.ctx.settings.item(k) || options[k]; }
    /** A setting, or its default when what is saved isn't a value it can have. */
    get(k) {
        const s = this.item(k), v = this.ctx.settings.get(k);
        if (!s) return v;
        const ok = s.type === 'bool' ? typeof v === 'boolean' : s.type === 'choice' ? s.options.some((o) => o[0] === v) : isNum(v) && s.steps.indexOf(v) >= 0;
        return ok ? v : s.default;
    }
    /** The brightness now: the darker of the two settings once the car's light sensor says night. */
    bright() { const b = this.get('bright'); return this.feed.night ? Math.min(b, this.get('brightNight')) : b; }
    units() { return { system: this.get('units'), power: this.get('powerUnit'), press: this.get('pressUnit') }; }
    setting(k) {
        if (k === 'rate') return this.arm();
        if (k === 'needle') { if (this.live.dial) this.live.dial.glide.feel(this.get(k)); return; }
        if (k === 'boostMax') this.feed.forgetBoost();     // picked again: learn again
        if (k !== 'setup' && !this.item(k)) return undefined;      // a saved setup, not a setting
        if (k === 'demo' || k === 'autoStart' || k[0] === '_') return undefined;
        if (this.hush) return undefined;                   // a setup is being written: one refresh at its end
        this.shown = null;
        return this.refresh();
    }
    /** Writes several settings as one change. */
    apply(values) {
        this.hush = true;
        try { Object.keys(values).forEach((k) => { if (this.item(k)) this.ctx.settings.set(k, values[k]); }); } finally { this.hush = false; }
        this.setting('setup');
    }

    /* ---------- what to show ---------- */
    mode() {
        if (this.preview && time() < this.preview.until) return this.preview.mode;
        const pin = this.get('follow');
        if (pin !== 'auto') return pin;
        return this.feed.mode || 'comfort';
    }
    /** Shows a drive mode's look for a while, from the settings page. */
    show(mode, ms, night) { this.preview = { mode, night: !!night, until: time() + (ms || 15000) }; this.guard('preview', () => this.refresh()); }
    lookOf(mode) { return this.get(styles.key('look', mode)); }
    /** Night: the car's light sensor says so, or the settings page shows the colours for it. */
    dark() { return this.feed.night || !!(this.preview && this.preview.night && time() < this.preview.until); }
    /** The colours a mode shows now: its own, or after dark the ones for the dark, if any are picked. */
    /** Whether the gauges take the colour set's colour: the after-dark switch while a colour set of its own is on for the dark. */
    tintOf(day) {
        const n = this.get(styles.NIGHT);
        return !!(!day && n !== 'day' && styles.SCHEMES[n] && this.dark() ? this.get('tintNight') : this.get('tint'));
    }

    colourOf(mode, day) {
        const n = this.get(styles.NIGHT);
        if (!day && n !== 'day' && styles.SCHEMES[n] && this.dark()) return n;
        const c = this.get(styles.key('colour', mode));
        return c === 'own' || !styles.SCHEMES[c] ? styles.OWN[this.lookOf(mode)] || 'amber' : c;
    }

    /**
     * The redline now: 2000 rpm lower up to 25 °C oil, as on the Artura, then it climbs in steps of 250 and is all there once
     * the oil is warm. Each step redraws the dial, so a temperature that wavers between two must not flip it back and forth.
     */
    redline() {
        const r = this.get('redline'), oil = this.feed.num('oil');
        if (!this.get('coldGuard') || !isNum(oil)) return r;
        const warm = gauges.LIST.oil.cold, want = 2000 * Math.max(0, Math.min(1, (warm - oil) / (warm - 25)));
        if (!want || Math.abs(want - (this.lower || 0)) >= 150) this.lower = Math.round(want / 250) * 250;
        return r - this.lower;
    }
    /** Where the engine cuts the fuel, whatever the oil's temperature; null: not shown. */
    cutoff() { const p = this.get('cutPast'); return p < 0 ? null : this.get('redline') + p; }
    scaleMax() { return Math.ceil(Math.max(this.get('redline') + 400, (this.cutoff() || 0) + 200) / 1000) * 1000; }
    /** Where yellow, red and the stripes start, for a redline: 0..1 of the rev counter. 2: never. */
    zones(red) {
        const max = this.scaleMax(), cut = this.cutoff();
        return { yellow: Math.max(0, red - this.get('yellowBefore')) / max, red: red / max, cut: cut === null ? 2 : cut / max };
    }

    refresh() {
        const mode = this.mode(), look = this.lookOf(mode), f = this.feed;
        // BMW Cluster: M8 and R8 are drawn by the M8 Cluster engine (main.js wires this.external); this dash steps aside for them
        const ext = !f.drop() && styles.EXTERNAL[look] || null;
        if (this.external) this.guard('external', () => this.external(ext));
        if (f.drop() || look === 'off' || ext) { if (this.shown || Object.keys(this.live).length) this.clear(); this.shown = null; this.want = look; this.status(); return; }
        if (f.hold()) { this.status(); return; }
        if (!f.mode && this.get('follow') === 'auto' && !this.preview && time() - this.t0 < KNOWN_MODE_LATE && !f.demo()) { this.status(); return; }
        const red = this.redline(), s = this.shown, bright = this.bright();
        if (s && s.mode === mode && s.look === look && s.red === red && s.bright === bright && s.colour === this.colourOf(mode) && s.tint === this.tintOf()) return;
        this.build(mode, look, red);
    }

    /* ---------- layers ---------- */
    clear() {
        Object.keys(this.live).forEach((n) => this.client.drop(this.live[n].ref));
        Object.keys(this.assets).forEach((n) => this.client.drop(this.assets[n]));
        this.live = {}; this.assets = {}; this.states = {};
    }
    /** An effect layer, kept as it is when the same shader is already there at the same place. */
    layer(name, box, fs, sets) {
        const old = this.live[name], z = box.z || Z[name], key = [box.x, box.y, box.w, box.h, z].join() + fs;
        let x = old;
        if (!old || old.key !== key) {
            if (old) { this.client.drop(old.ref); delete this.states[old.ref]; }
            x = this.live[name] = { key, last: {}, ref: this.client.effect({ target: 'panel', klass: 'content', z, x: box.x, y: box.y, w: box.w, h: box.h, fs }) };
        }
        Object.keys(sets || {}).forEach((u) => this.set(x, u, sets[u]));
        this.kept[name] = true;
        return x;
    }
    set(x, name, v, type) {
        const k = v.join(' ');
        if (x.last[name] === k) return;
        x.last[name] = k;
        this.client.uniform(x.ref, name, v, type ? { type } : undefined);
    }
    asset(name, w, h, format, px) {
        if (!this.assets[name]) this.assets[name] = this.client.asset({ target: 'panel', format, w, h, sampling: 'nearest' });
        this.client.pixels(this.assets[name], null, px);
        return this.assets[name];
    }

    build(mode, look, red) {
        const t0 = time(), c = this.client, colour = this.colourOf(mode), bright = this.bright(), tint = this.tintOf(), sc = styles.scheme(look, colour, bright, tint);
        this.art.clear(0, 0, scene.W, scene.H);
        const zones = this.zones(red), s = scene.build(this.art, {
            look, mode, feed: this.feed, get: (k) => this.get(k), units: this.units(), scheme: sc, zones, max: this.scaleMax(),
            panel: this.get(styles.key('panel', mode)), right: this.get(styles.key('right', mode)), clock: () => this.clock(),
        });
        this.kept = {};
        const W = scene.W, H = scene.H, ring = { u_tail: c01(sc.tail), u_head: c01(sc.head), u_warn: c01(sc.warn), u_hot: c01(sc.hot), u_yel: [zones.yellow], u_red: [zones.red], u_cut: [zones.cut], u_flash: [0] };
        this.layer('back', { x: 0, y: 0, w: W, h: H }, shaders.backdrop(W, H, s.hole));
        // the digits' sheets, the picture and its colours
        const sf = scene.sheet(s.digits.speedFont), gf = scene.sheet(s.digits.gearFont);
        const sa = this.assets[s.digits.speedFont] || this.asset(s.digits.speedFont, sf.w, sf.tall, 'r8', sf.px);
        const ga = this.assets[s.digits.gearFont] || this.asset(s.digits.gearFont, gf.w, gf.tall, 'r8', gf.px);
        s.cells.forEach((k) => { k.last = k.key(); k.at = t0; k.draw(this.art); });
        const aa = this.asset('art', W, H, 'r8', this.art.px);
        const pal = Buffer.alloc(64, 255);
        ['line', 'alt', 'text', 'accent', 'hot', 'gear', 'warn', 'cold', 'go', 'empty', 'full'].forEach((n, i) => sc[n].forEach((v, k) => { pal[i * 4 + k] = v; }));
        const pa = this.asset('pal', 16, 1, 'rgba8', pal);

        const main = s.dial || s.strip, had = this.live.dial;
        const dial = this.layer('dial', main, main.fs, ring);
        if (s.strip && s.strip.art && dial !== had) c.bind(dial.ref, 'u_art', aa);       // the 750S look's strip reads the numbers under it
        if (!dial.glide) { dial.glide = new Glide(this.get('needle')); dial.pathAt = 0; this.setClock(dial.ref); }
        if (s.lamps) this.layer('lamps', s.lamps, s.lamps.fs, { u_a: c01(sc.lights[0]), u_b: c01(sc.lights[1]), u_c: c01(sc.lights[2]), u_flash: [0] });
        const heat = { u_warn: c01(sc.warn), u_hot: c01(sc.hot) };
        if (s.bars) this.layer('bars', s.bars, s.bars.fs, s.bars.heat ? heat : {});
        if (s.left) this.layer('left', s.left, s.left.fs, s.left.ball ? { u_head: ring.u_head } : Object.assign({ u_tail: ring.u_tail, u_head: ring.u_head }, heat));
        if (s.pow) this.layer('pow', s.pow, s.pow.fs, { u_tail: ring.u_tail, u_head: ring.u_head });
        if (s.bars) this.live.bars.surge = s.bars.heat;
        if (s.left) this.live.left.surge = !!s.left.heat;
        ['turnL', 'turnR'].forEach((n) => { if (s[n]) this.layer(n, s[n], s[n].fs, { u_col: c01(styles.TURN), u_lit: [0] }); });
        const before = this.live.art, art = this.layer('art', { x: 0, y: 0, w: W, h: H }, shaders.ART);
        if (art !== before) { c.bind(art.ref, 'u_art', aa); c.bind(art.ref, 'u_pal', pa); }
        const was = this.live.digits, dg = this.layer('digits', s.digits, s.digits.fs, { u_sc: c01(sc.speed), u_gc: c01(sc.gear) });
        if (dg !== was) { c.bind(dg.ref, 'u_sf', sa); c.bind(dg.ref, 'u_gf', ga); }
        Object.keys(this.live).forEach((n) => { if (!this.kept[n]) { c.drop(this.live[n].ref); delete this.live[n]; } });

        const first = !this.swept && !this.shown;
        this.shown = { mode, look, colour, tint, scheme: sc, sc: s, red, bright, text: '' };
        this.indicate();
        const panel = this.get(styles.key('panel', mode)), ids = [].concat(s.bars ? s.bars.ids : [], ['read1', 'read2'].map((k) => this.get(k)), s.left && s.left.ids ? ['boost'] : [],
            panel === 'list' ? styles.SLOTS.slice(6).map((k) => this.get(k)) : []);
        const peaks = panel === 'perf' || panel === 'gforce' || ids.some((id) => /^(peak|sprint)/.test(id));     // the BC button is only read while it has something to clear
        this.feed.need(gauges.needs(ids).concat(this.get('show48') ? ['b48', 'b48a'] : [], peaks && this.get('bcReset') ? ['bc'] : []));
        this.log.info('showing ' + mode + ': ' + look + ', ' + colour + ', ' + Object.keys(this.live).length + ' layers, drawn in ' + Math.round(time() - t0) + ' ms');
        if (first && this.get('sweep')) this.sweep();
        this.tick();
        this.status();
    }

    /** The needle runs to the end and back once, when the dash first comes on and the car stands. */
    sweep() {
        this.swept = true;
        const v = this.feed.num('speed');
        if (isNum(v) && v > 3) return;
        const x = this.live.dial, now = time();
        this.sweeping = now + 1500;
        x.glide.p = { t: now / 1000, k: [0.7, 1.45, 1.5], v: [0, 0, 1, 0, 0, 0] }; x.rev = 0;      // then it glides from zero to the revs
        this.path(x);
    }

    /* ---------- moving ---------- */
    arm() {
        clearInterval(this.timer);
        this.step = Math.round(1000 / (this.calm ? 20 : this.get('rate')));
        this.timer = setInterval(() => this.guard('tick', () => this.tick()), this.step);
    }
    /**
     * The rev counter follows the car's revs on paths in time (glide.js), read off a clock the cluster runs by itself: it
     * moves at every frame the display draws, however seldom values come. sample: called as the car sends one, so it goes out at once.
     */
    revs(sample) {
        const x = this.live.dial, s = this.shown, now = time();
        if (!s || !x || this.sweeping > now) return;
        const rpm = this.feed.num('rpm'), v = Math.max(0, Math.min(1, (rpm || 0) / this.scaleMax())), g = x.glide;
        if (this.noRamp >= 3) { this.set(x, 'u_path', [0, 1, 2, 3, v, 0, v, 0, v, 0, 0, 0], 'vec4'); return; }
        if (v !== g.z) { g.see(v, now / 1000); this.count.revs++; }                                             // every value counts, also one too soon or too small to send
        if (x.rev === undefined || Math.abs(v - x.rev) >= EPS) { x.rev = v; x.revAt = now; x.due = true; }
        if (sample && now - x.pathAt < this.step * 0.6) return;
        if (x.due) { x.due = false; g.go(now / 1000); }
        else if (!g.ends(EPS) && now - x.revAt > Math.max(280, g.gap * 3000)) g.settle(now / 1000);
        else return;
        this.path(x, now);
    }
    /** Sends the rev counter's path, in its clock's time. */
    path(x, now) {
        const p = x.glide.p, r = (v) => Math.round(v * 1e4) / 1e4;
        x.pathAt = now || time();
        this.set(x, 'u_path', [((p.t - x.clockAt / 1000) % 3600 + 3600) % 3600].concat(p.k, p.v, 0, 0).map(r), 'vec4');
    }
    /** Starts the rev counter's clock, again if it runs: when its layer comes on, and now and then, as the car's clocks may be corrected. */
    setClock(ref) {
        const x = this.live.dial;
        if (!x || x.ref !== ref || this.noRamp >= 3) return;
        x.clock = this.client.animate(x.ref, Object.assign({ anim: x.clock || 0 }, CLOCK));
        x.clockAt = time() + LATE; x.wall = Date.now() - time();
        if (x.glide.p) this.path(x);
    }
    /**
     * Slides uniform u_val of a layer to vals: the cluster plays the ramp by itself from where it is now, over the
     * time since the last value and a little more, so it still moves as the next one comes. Values closer than eps to the last are not sent.
     */
    slide(name, vals, eps) {
        const x = this.live[name], now = time();
        if (!x) return;
        const p = x.slide, r = (v) => Math.round(v * 1e4) / 1e4;
        vals = vals.map(r);
        if (p && vals.every((v, i) => Math.abs(v - p.to[i]) < eps)) return;
        if (this.noRamp >= 3) { x.slide = { from: vals, to: vals, at: now, ms: 0, anim: 0 }; this.client.uniform(x.ref, 'u_val', vals); return; }
        let from = vals, ms = 0;
        if (p) {
            const t = p.ms ? Math.min(1, (now + LATE - p.at) / p.ms) : 1;
            from = p.from.map((v, i) => v + (p.to[i] - v) * t);
            ms = Math.max(SLIDE_MIN, Math.min(SLIDE_MAX, Math.round((now - p.at) * SLIDE_LONG)));
        }
        const keys = ms ? [[0].concat(from.map(r)), [ms].concat(vals)] : [[0].concat(vals)];
        const anim = this.client.animate(x.ref, { property: 'uniform', name: 'u_val', anim: p ? p.anim : 0, keys });
        x.slide = { from, to: vals, at: now, ms, anim };
    }
    /** This cluster-render plays no animations: from now on every value is set directly, a step at a time. */
    steps() {
        this.log.warn('cluster-render plays no animations here: the needles move in steps');
        Object.keys(this.live).forEach((n) => { const x = this.live[n]; if (x.slide) { this.client.stop(x.ref, x.slide.anim); x.slide = null; } ['turn', 'fade', 'blink', 'clock'].forEach((k) => { if (x[k]) this.client.stop(x.ref, x[k]); x[k] = 0; }); x.full = 0; });
    }
    /**
     * Towards full boost, chevrons run through the boost bar (and the Performance panel's): slow and faint from 70 % of the
     * most this engine makes, faster from 82 %, fast and bright with a glow from 92 % (SURGE). Two small messages a layer at
     * each step; the cluster plays the rest by itself. A new speed goes on from where the chevrons are.
     */
    surge(now) {
        const f = this.feed, b = f.num('boost'), v = f.num('speed'), part = isNum(b) ? b / f.boostTop() : 0, was = this.boosting || 0;
        let to = 0;
        if (this.get('boostFx') && this.noRamp < 3 && b > 0.3 && v > 5) SURGE.forEach((s, i) => { if (i && part >= s.from - (was >= i ? 0.06 : 0)) to = i; });
        this.boosting = to;
        Object.keys(this.live).forEach((n) => {
            const x = this.live[n], c = this.client;
            if (!x.surge || (!to && !x.turn)) return;
            if (to !== (x.full || 0)) {
                const s = SURGE[to], at = x.turn ? Math.round((x.phase + (now - x.turnAt) / x.turnMs) % 1 * 1e3) / 1e3 : 0;
                if (to) {
                    x.turn = c.animate(x.ref, { property: 'uniform', name: 'u_t', anim: x.turn || 0, loop: true, keys: [[0, at], [s.ms, at + 1]] });
                    x.phase = at; x.turnAt = now; x.turnMs = s.ms;
                }
                x.fade = c.animate(x.ref, { property: 'uniform', name: 'u_full', anim: x.fade || 0, keys: [[0, SURGE[x.full || 0].show], [to ? 160 : 320, s.show]] });
                x.full = to; x.since = now;
            } else if (!to && now - x.since > 600) { c.stop(x.ref, x.turn); x.turn = 0; }
        });
    }
    /**
     * The turn signals: one message starts them and one stops them, the cluster plays the flashes by itself. It draws BMW's
     * own above ours, so neither hides the other. Hazards flash both.
     */
    indicate(now) {
        const side = this.feed.turn(), t = now || time();
        if (side !== this.side) { this.side = side; this.sideAt = t; }
        [['turnL', 'left'], ['turnR', 'right']].forEach((p) => {
            const x = this.live[p[0]], on = side === p[1] || side === 'both';
            if (!x) return;
            if (this.noRamp >= 3) { this.set(x, 'u_lit', [on && (t - this.sideAt) % TURN_MS < TURN_ON ? 1 : 0]); return; }
            if (on === !!x.blink) return;
            if (on) x.blink = this.client.animate(x.ref, { property: 'uniform', name: 'u_lit', loop: true, keys: [[0, 1], [TURN_ON, 1], [TURN_ON + 20, 0], [TURN_MS - 10, 0], [TURN_MS, 1]] });
            else { this.client.stop(x.ref, x.blink); x.blink = 0; }          // back to the 0 it was made with
        });
    }
    tick() {
        const s = this.shown, now = time();
        if (!s || !this.live.dial) return;
        const f = this.feed, sc = s.sc, d = f.car.data(), rpm = isNum(d.rpm) ? d.rpm : 0;
        this.n = (this.n || 0) + 1;
        const slowTurn = this.n % Math.max(1, Math.round(100 / this.step)) === 0;       // about 10 times a second
        const late = now - (this.tickAt || now);
        this.tickAt = now; this.count.ticks++; this.count.late = Math.max(this.count.late, late);
        const load = this.get('powerArc') || this.get('centre') === 'power' ? Math.max(0, Math.min(1, f.num('load') || 0)) : 0;
        this.revs();
        if (slowTurn && sc.dial && !(this.sweeping > now)) this.slide('dial', [0, Math.round(load * 100) / 100, 0], 0.004);

        // the shift point: the lamps fill up to it, then everything flashes until the revs fall
        const point = s.red - this.get('shiftBefore'), early = this.get('shiftFrom'), from = early ? Math.max(500, point - early) : point * 0.62;
        const over = this.get('shiftStyle') !== 'off' && rpm >= (this.flashing ? point - 120 : point) && rpm > 1500;
        this.flashing = over;
        const flash = over ? (Math.floor(now / BLINK_MS) % 2 ? 2 : 1) : 0;
        if (sc.lamps) {
            if (slowTurn || over || rpm > from) this.slide('lamps', [Math.max(0, Math.min(1.02, (rpm - from) / (point - from))), 0, 0], 0.004);
            this.set(this.live.lamps, 'u_flash', [flash]);
        }
        this.set(this.live.dial, 'u_flash', [flash === 2 ? 1 : 0]);

        // digits: at most 20 changes a second, faster can't be read
        if (!(now - this.digitsAt < 48) || s.text === '') this.digits(s, d, over, now);
        if (slowTurn) {
            if (sc.pow) this.slide('pow', [load, 0, 0], 0.008);
            if (sc.bars) {
                const r = sc.bars.ids.map((id) => gauges.read(id, f, (k) => this.get(k), this.units()));
                this.slide('bars', [0, 1, 2, 3].map((i) => (r[i] ? r[i].frac : 0)), 0.004);
                r.forEach((g, i) => this.set(this.live.bars, 'u_c' + i, c01((gauges.LIST[sc.bars.ids[i]].rise ? null : { hot: s.scheme.hot, warn: s.scheme.warn, cold: s.scheme.cold }[g.state]) || s.scheme.bar)));
            }
            this.surge(now);
            this.indicate(now);
            if (sc.left && sc.left.ids) this.slide('left', sc.left.ids.map((id) => gauges.read(id, f, (k) => this.get(k), this.units()).frac), 0.004);
        }
        if (sc.left && sc.left.ball && this.n % 2 === 0) {
            const side = this.get('gFlip') ? -1 : 1, cut = (v) => Math.max(-1.1, Math.min(1.1, v / sc.left.ball));
            this.slide('left', [cut(f.g.lat) * side, cut(-f.g.long), 0], 0.006);
        }
        this.texts(sc, now);
    }
    digits(s, d, over, now) {
        const sc = s.sc.digits, k = this.get('units') === 'metric' ? 1 : 1 / 1.609344;
        const speed = isNum(d.speed) ? String(Math.max(0, Math.round(d.speed * k))) : '-', gear = scene.gearText(d, scene.program(this.feed, this.shown.mode)), key = speed + '|' + gear + '|' + over;
        if (key === s.text) return;
        const old = s.text.split('|'), x = this.live.digits;
        s.text = key; this.digitsAt = now;
        if (old[0] !== speed) this.client.uniform(x.ref, 'u_s', [].concat.apply([], scene.layText(sc.speedFont, speed, sc.speedX, 3)), { type: 'vec3' });
        if (old[1] !== gear) this.set(x, 'u_g', scene.layText(sc.gearFont, gear, /\d/.test(gear) ? sc.gearX : sc.midX, 1)[0]);
        this.set(x, 'u_gc', c01(over ? s.scheme.hot : s.scheme.gear));
    }
    /** Redraws the text cells whose value changed, a few at a time so one tick never takes long. */
    texts(sc, now) {
        let n = 0;
        for (let i = 0; i < sc.cells.length && n < 3; i++) {
            const c = sc.cells[(i + (this.cellAt || 0)) % sc.cells.length];
            if (now - c.at < c.ms) continue;
            c.at = now;
            const k = c.key();
            if (k === c.last) continue;
            c.last = k; n++;
            this.art.clear(c.x, c.y, c.w, c.h);
            this.art.clip = [c.x, c.y, c.x + c.w, c.y + c.h];
            c.draw(this.art);
            this.art.clip = [0, 0, scene.W, scene.H];
            const x = c.x & ~3, w = Math.min(scene.W, c.x + c.w + 3 & ~3) - x;      // whole words a line (scene.js ALIGN); what is beside the cell goes along
            this.client.pixels(this.assets.art, [{ x, y: c.y, w, h: c.h }], this.art.rows(x, c.y, w, c.h));
        }
        this.cellAt = ((this.cellAt || 0) + 1) % sc.cells.length;
    }

    /* ---------- housekeeping ---------- */
    second() {
        this.rate = this.sent; this.sent = 0;
        if (this.preview && time() >= this.preview.until) { this.preview = null; this.shown = this.shown && this.mode() === this.shown.mode ? this.shown : null; }
        const L = this.feed.learnt, kept = this.ctx.settings.get('_boost') || {};
        if (L.bar && (L.full !== kept.full || !(Math.abs(L.bar - kept.bar) < 0.02))) this.ctx.settings.set('_boost', { bar: L.bar, full: L.full });
        this.feed.peaks(this.feed.car.data(), time());
        this.measure();
        const x = this.live.dial, now = time();
        if (x && x.clockAt && (Math.abs(Date.now() - now - x.wall) > 50 || now - x.clockAt > (x.glide.ends(EPS) ? CLOCK_OLD : CLOCK_OLDEST))) this.setClock(x.ref);
        this.refresh();
    }
    /** Every ten seconds while the revs move: how often the car sends them, and whether the app keeps up. In the log and on the settings page. */
    measure() {
        const c = this.count, s = (time() - c.at) / 1000;
        if (s < 10) return;
        this.revRate = c.revs / s > 2 ? Math.round(c.revs / s) : 0;
        if (this.revRate && !(time() - this.measuredAt < 60000)) {
            this.measuredAt = time();
            this.log.info('revs: ' + (c.revs / s).toFixed(1) + ' new values a second, ' + (c.ticks / s).toFixed(1) + ' updates a second of ' + Math.round(1000 / this.step) + ', longest pause ' + Math.round(c.late) + ' ms; read by asking: ' + this.feed.car.polled('statusEngineSpeed2'));
        }
        this.count = { revs: 0, ticks: 0, late: 0, at: time() };
        this.status();
    }
    /** The cluster service went away. Twice in a minute: send less often until the next start. */
    lost() {
        const now = time();
        this.states = {};
        this.drops = this.drops.filter((t) => now - t < 60000).concat([now]);
        if (this.drops.length >= 2 && !this.calm && !this.feed.drop()) { this.calm = true; this.log.warn('cluster-render went away twice in a minute: 20 updates a second from now on'); this.arm(); }
        this.status();
    }
    clock() {
        const z = tz.offset(this.get('timeZone')), d = new Date(Date.now() + (z === null ? -new Date().getTimezoneOffset() : z) * 60000);
        let h = d.getUTCHours();
        const m = d.getUTCMinutes(), half = this.get('clock') === '12h', end = half ? (h < 12 ? ' AM' : ' PM') : '';
        if (half) h = h % 12 || 12;
        return h + ':' + (m < 10 ? '0' : '') + m + end;
    }
    onStatus(fn) { this.statusFns.push(fn); }
    status() {
        const f = this.feed, n = Object.keys(this.live).length, up = Object.keys(this.states).filter((r) => this.states[r] === 'shown').length;
        const s = !this.client || !this.client.ready ? 'Waiting for Cluster Render (install it from the Store)'
            : f.drop() || f.hold() ? 'Waiting: the car is switching on or off' : !this.shown ? (this.want === 'off' ? "BMW's own cluster in this mode" : styles.EXTERNAL[this.want] ? (this.externalStatus ? this.externalStatus() : styles.LOOKS[this.want] + ' look') : 'Waiting for the drive mode')
                : styles.MODE_NAMES[this.shown.mode] + ' · ' + styles.LOOKS[this.shown.look] + ' · ' + Math.min(up, n) + ' of ' + n + ' layers' + (this.revRate ? ' · revs ' + this.revRate + ' times a second' : '') + (this.calm ? ' · calm' : '');
        if (s === this.lastStatus) return;
        this.lastStatus = s;
        this.statusFns.forEach((fn) => fn(s));
    }
}

module.exports = Dash;

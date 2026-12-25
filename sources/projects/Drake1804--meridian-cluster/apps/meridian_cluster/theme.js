'use strict';
/* theme.js - Meridian on the cluster: its layers, their places (pixels of the 1920 x 720 cluster) and how they change.
 *
 * The drawing service (cluster-render) keeps the layers and plays every movement by itself; this file only tells it what
 * changed. Things that come and go together are a group: one shared value carries how visible the group is, the texts in
 * it get the same fade as an animation of their color.
 *
 *   theme.show(on, seated)   the whole theme; off = BMW's own gauges. seated: somebody has just got in, the light comes first
 *   theme.leave(now)     the light says goodbye: true while it does
 *   theme.speed(), theme.revs()   straight from the car
 *   theme.apply(view)    everything else (model.js), about ten times a second
 *   theme.cover(picture, radio)   the song's cover */
const zlib = require('zlib');
const { ClusterRender } = require('./cluster_render_client');
const { Letters } = require('./letters');
const { Glide, Fade, inOut, mono, clamp } = require('./motion');
const { COLORS, mmss } = require('./model');
const { FULL } = require('./phonemap');
const jpeg = require('./jpeg');
const behind = require('./backdrop');
const light = require('./light');
const S = require('./shaders');

const LEAN = Math.tan(20 * Math.PI / 180);
const MAP = [144, 0].concat(FULL);                           // the map's window, as large as the phone's picture in its full size
/* where a picture of that size goes: into the window, in its middle, and never pulled up */
const spot = (size) => { const k = Math.min(1, MAP[2] / size[0], MAP[3] / size[1]), w = Math.round(size[0] * k), h = Math.round(size[1] * k); return [MAP[0] + Math.round((MAP[2] - w) / 2), MAP[1] + Math.round((MAP[3] - h) / 2), w, h]; };
/* the map's soft sides: [place, the way in]. At the top the large window follows the cluster's frame, which hangs 112 px into
 * its corners (x 144 and 1776) and ever less towards the middle. There the fade begins 36 px behind the frame, so the map
 * meets it dark, but not black. A smaller window stands free, with black on all four sides */
const sides = (r) => {
  const kx = r[2] / MAP[2], ky = r[3] / MAP[3], w = Math.round(190 * kx), b = Math.round(96 * ky), t = Math.round(124 * ky);
  const behind = r[1] ? 0 : 36, hang = Math.max(0, Math.round(112 * kx * kx * kx) - r[1]), h = t + hang;
  return [[[r[0], r[1], w, r[3]], [1, 0, 0, 0]], [[r[0] + r[2] - w, r[1], w, r[3]], [-1, 0, 1, 0]], [[r[0], r[1] + r[3] - b, r[2], b], [0, -1, 1, 0]], [[r[0], r[1], r[2], h], [0, h / t, behind / t, (behind + hang) / t]]];
};
const GEAR = { x: 1190, y: 660, w: 260, h: 60 };             // BMW's gear and drive mode: never covered
const MESSAGE = { x: 640, y: 606, w: 540, h: 114 };          // where BMW puts its messages
const TURN = { x: 1365 + (90 - 404) * LEAN, y: 90, w: 366, h: 150 };       // the card continues the line of the right panel
const TX = (dx) => Math.round(TURN.x + dx);
const LANES = { x: 1365 + (245 - 404) * LEAN, y: 245, w: 366, h: 68 };       // under the turn card, on the same line
const REV = { x: 1412, u: 57 };                              // zero, and pixels per 1,000 revs
const CARD = { x: 646, y: 554 };                             // the card a new song opens; what is wrong with the car stands on it too
const NOTE = { x: 1480, y: 698, w: 166 };                    // and once that has closed, here: the free place on the foot line
const SUM = { gap: 48, y: 306 };                             // the drive in three numbers
const ART = [336, 228], COVER = { big: [0, 0, 226, 226], card: [230, 0, 104, 104], foot: [230, 108, 54, 54] };

/* when each group comes after the light has begun (ms). The others come when they would after any start, counted from the first of these */
const LATER = { glass: 2050, sign: 2400, cruise: 2400, main: 2450, fuel: 2550, range: 2700, oil: 2700, water: 2850, foot: 2700, trip: 2700, mileage: 2900, outside: 3000, note: 3000, flake: 3550, ready: 3550, scene: 3500, veil: 3500, quiet: 3700, hint: 3700, card: 3700, notice: 3700, turn: 3700, lanes: 3700, sum: 3700 };
const LEAD = 200;                                            // ms between handing the light over and its first glimmer: by then the cluster has all of it

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const of = (c) => c.map((v) => Math.round(v / 255 * 1e4) / 1e4);
const C = { ink: rgb('#f4f7fa'), soft: rgb('#c6cfd9'), dim: rgb('#93a0b0'), ice: rgb('#9ad4ff'), amber: rgb('#ffb020'), red: rgb('#ff5648'), green: rgb('#3ddc84'), white: [1, 1, 1], print: rgb('#15191e'), exit: rgb('#1c7a47'), frost: rgb('#eaf6ff'), grey: rgb('#8b97a6'), copper: of(COLORS.COPPER), alarm: of(COLORS.AMBER) };
const r4 = (v) => Math.round(v * 1e4) / 1e4, fine = (v) => Number(v.toPrecision(7));
/* a fade that waits first, in straight pieces: a third of the keys the service would make of it */
const bend = (k, wait) => { const a = k[0][1], b = k[k.length - 1][1], ms = k[k.length - 1][0] - wait, K = [[0, a]]; for (let i = 0; i <= 10; i++) K.push([wait + Math.round(ms * i / 10), r4(a + (b - a) * inOut(i / 10))]); return K; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/* Another theme on the same screen, from the service's list of layers: an app with four or more of them there. '' if there is
 * none. Maps on cluster only brings the picture into our window; an app with a layer or two is a small addition, not a theme */
function rivalOf(text, me) {
  const n = {};
  String(text).split('\n').forEach((s) => {
    const m = /^(layer|scene) \d+ (?:\S+ )?of (\S+) .*\bpanel\b.*: (?:shown|suspended)/.exec(s), app = m ? m[2].replace(/_\d+$/, '') : me;
    if (app !== me && app !== 'waze-on-cluster') n[app] = (n[app] || 0) + (m[1] === 'scene' ? 4 : 1);
  });
  return Object.keys(n).filter((k) => n[k] >= 4)[0] || '';
}

const MAPPER = /^(?:layer|scene) \d+ (?:\S+ )?of waze-on-cluster /m;       // the phone's picture in the same list
const GUARD = /^loss guard: .*$/m;                                        // and what the service noted when the cluster went dark right after an app drew. Any app: the next one could be ours

class Theme {
  /* o: { app, socket, atlas, log } */
  constructor(o) {
    this.o = o; this.log = o.log; this.L = new Letters(o.atlas);
    this.shown = false; this.hiddenAt = null; this.bootAt = -1e9; this.quick = false; this.sweepTill = 0;
    this.all = []; this.G = {}; this.D = {};
    this.rival = null; this.askedAt = -1e9; this.readyAt = 0;   // rival: the name of another theme on the cluster, null until the service has said
    this.ready = false; this.quarantine = ''; this.missing = ''; this.live = false; this.hostWhy = ''; this.refused = 0; this.dark = false; this.panel = ''; this.panels = 0;
    this.litAt = null; this.trouble = '';                       // since when the cluster is lit, and what the service holds against an app after the cluster went dark
    this.hosted = ''; this.spot = MAP; this.mapper = { at: 0, there: true }; this.map = null; this.mapAt = -1e9; this.message = false; this.messageAt = 0; this.hole = false;
    this.last = { n: null, fast: false, three: false, over: false, rpm: 0, near: 0, fill: -1, dx: 0 }; this.V = null; this.e = new Fade(0); this.open = false; this.up = new Fade(0); this.loud = false; this.beat = false;
    this.play = null; this.warm = null; this.states = new Map(); this.there = 0; this.onAt = 0; this.left = false; this.gearAt = 0; this.kept = null; this.cut = false;      // cut: BMW has taken the screen back in the middle of the welcome. play: the light, { name: 'in' or 'out', at: when it began, 0 while it waits }
    const cr = this.cr = new ClusterRender(o.app, o.socket);
    cr.on('ready', () => {
      this.ready = true; this.dark = false; this.readyAt = mono(); this.rival = null; this.askedAt = -1e9; this.missing = ['texts', 'values', 'cuts', 'curves', 'hostLayers', 'hostLayout'].filter((k) => !cr[k]).join(', ');
      this.log.info('theme: connected to the cluster renderer' + (this.missing ? ', which is too old for: ' + this.missing : ''));
    });
    cr.on('disconnected', () => { this.ready = false; this.there = 0; this.states.clear(); this.live = false; this.litAt = null; this.log.warn('theme: lost the cluster renderer'); });
    cr.on('quarantine', (why) => { this.quarantine = String(why || ''); if (why) this.log.warn('theme: paused by the cluster renderer: ' + why); });
    cr.on('hosting', (target, ev) => { const live = ev.state === 'live'; if (live !== this.live || ev.reason !== this.hostWhy) this.log.info('theme: map window ' + ev.state + (ev.reason ? ' (' + ev.reason + ')' : '')); this.live = live; this.hostWhy = ev.reason || ''; });
    cr.on('target', (target, state, holder, why) => {          // dark: the cluster itself is off
      if (target !== 'panel') return; this.dark = state === 'unavailable'; this.there = state === 'shown' ? this.there || mono() : 0;
      if (state === 'waiting' && this.greets && this.play.at && mono() < this.play.at + 3400) this.cut = true;      // an open door or a red light: the cluster needs the screen for itself
      if (this.dark) this.litAt = null; else if (this.litAt === null) { this.litAt = mono(); this.askedAt = -1e9; }
      const s = state + (why ? ' (' + why + ')' : ''); if (s !== this.panel && this.panels++ < 60) this.log.info('theme: the cluster\'s screen: ' + s); this.panel = s;
    });
    cr.on('refused', (op, ref, why) => { this.refused++; if (this.refused < 30) this.log.warn('theme: refused ' + op + ' ' + ref + ': ' + why); });
    cr.on('layer', (ref, state, why) => { this.states.set(ref, state); if (state === 'error') this.log.warn('theme: layer ' + ref + ': ' + why); });
    cr.on('status', (text) => {
      this.mapper = { at: mono(), there: MAPPER.test(text) };
      const t = (GUARD.exec(text) || [''])[0]; if (t !== this.trouble) this.log.info('theme: ' + (t || 'loss guard: nothing any more')); this.trouble = t;
      const r = rivalOf(text, o.app); if (r !== (this.rival || '')) this.log.info(r ? 'theme: ' + r + ' is on the cluster too' : 'theme: ' + this.rival + ' has left the cluster'); this.rival = r;
    });
    this.make();
  }
  /* asks the service who else draws: often while another theme is there, somebody has just got in, the start is fresh or the map is in doubt, seldom later */
  ask(now, doubt, soon) {
    if (!this.ready || now - this.askedAt < (this.rival || this.rival === null || soon ? 1500 : doubt ? 3000 : now - this.readyAt < 180000 ? 4000 : 15000)) return;
    this.askedAt = now; this.cr.status();
  }
  /* for how many ms the cluster has been lit. -1: it is dark, or the service has not given its account since */
  lit(now) { return this.litAt === null || this.mapper.at < this.litAt ? -1 : now - this.litAt; }
  connect() { this.cr.connect(); }
  close() { this.cr.close(); }

  /* ---------- building blocks ---------- */

  /* after: ms after the start of the boot animation at which the group may appear, rest: how visible it is before, slide: px it comes from */
  group(name, after, o) { const g = this.G[name] = Object.assign({ name, fade: new Fade(0), goal: 0, rest: 0, slide: 0, value: 0, anim: 0, busy: false, vis: false, layers: [], after }, o); g.fade.jump(g.rest); g.goal = g.rest; g.vis = g.rest > 0; g.due = 0; return g; }

  /* a value several layers follow */
  dial(name, v) { this.D[name] = { ref: this.cr.value({ target: 'panel', type: v.length === 3 ? 'vec3' : 'float', v }), a: v, b: v, t: 0, ms: 0, linear: false, anim: 0 }; }

  effect(group, fs, r, o) {
    const l = { kind: 'effect', group, plain: !!o.plain, on: o.on !== false, vis: false, r: null, u: {}, moves: {} }, P = { target: 'panel', klass: o.klass || 'content', z: o.z || 0, x: r[0], y: r[1], w: r[2], h: r[3], visible: false, blend: 'premultiplied', fs };
    if (o.exclusive) P.exclusive = true; if (o.time) P.time = true; if (o.others) P.others_fps = o.others;
    ['px', 'py', 'sx', 'sy'].forEach((k) => { if (o[k] !== undefined) P[k] = r4(o[k]); });
    l.ref = this.cr.effect(P); l.r = r.slice();
    if (!o.plain) this.uniform(l, 'u_r', r);
    if (group) { if (!group.value) group.value = this.cr.value({ target: 'panel', type: 'float', v: group.rest }); this.cr.link(l.ref, 'u_a', group.value); group.layers.push(l); } else this.uniform(l, 'u_a', [1]);
    if (o.cell !== undefined) { this.cr.bind(l.ref, 'u_atlas', this.atlas); this.uniform(l, 'u_px', this.px); this.uniform(l, 'u_cell', o.cell ? this.o.atlas.cells[o.cell] : [0, 0, 0, 0]); }
    Object.keys(o.binds || {}).forEach((k) => this.cr.bind(l.ref, k, o.binds[k]));
    if (o.cover) { this.cr.bind(l.ref, 'u_tex', this.art); this.uniform(l, 'u_px', [1 / ART[0], 1 / ART[1]]); this.uniform(l, 'u_cell', o.cover); }
    Object.keys(o.u || {}).forEach((k) => this.uniform(l, k, o.u[k]));
    Object.keys(o.links || {}).forEach((k) => this.cr.link(l.ref, k, this.D[o.links[k]].ref));
    this.all.push(l); return l;
  }

  /* one line of lettering. p: [x, baseline, width] */
  text(group, set, p, color, o) {
    o = o || {}; const f = this.L.font(set), l = { kind: 'text', group, set, on: o.on !== false, vis: false, color, line: '', anim: 0, r: [p[0], p[1] - f.base, p[2], f.line], base: f.base, moves: {} };
    const P = { target: 'panel', klass: 'content', z: o.z || 0, x: l.r[0], y: l.r[1], w: l.r[2], h: l.r[3], visible: false, font: this.fonts[this.L.sets[set].font], max: o.max || 64, align: o.align || 'left', color: color.concat(group.rest), text: '' };
    ['px', 'py', 'sx', 'sy'].forEach((k) => { if (o[k] !== undefined) P[k] = r4(o[k]); });
    l.ref = this.cr.text(P); group.layers.push(l); this.all.push(l); return l;
  }

  uniform(l, name, v) { const k = v.map(fine), key = k.join(); if (l.u[name] === key) return; l.u[name] = key; this.cr.uniform(l.ref, name, k); }
  place(l, x, y, w, h) { const r = [x, y, w === undefined ? l.r[2] : w, h === undefined ? l.r[3] : h]; if (same(r, l.r)) return; l.r = r; this.cr.set(l.ref, { x: r[0], y: r[1], w: r[2], h: r[3] }); if (l.kind === 'effect' && !l.plain) this.uniform(l, 'u_r', r); }
  write(l, line) { if (l.line === line) return; l.line = line; this.cr.setText(l.ref, line); }
  flag(l, on) { on = !!on; if (l.on === on) return; l.on = on; this.see(l); }
  see(l) { const on = this.shown && (l.warm === true || (l.on && (!l.group || l.group.vis))); if (on === l.vis) return; l.vis = on; this.cr.set(l.ref, { visible: on }); }

  /* a line that says something new comes softly, while its group stays as it is */
  appear(l) { const g = l.group; if (g.busy || g.goal === 0 || !this.V) return; l.soft = mono() + 200; this.recolor(l, [[0, 0], [180, r4(g.fade.b)]], 'linear'); }
  tint(l, color) {
    if (same(l.color, color)) return;
    l.color = color; const g = l.group; if (l.soft) this.steady(l);
    if (g.busy) this.recolor(l, this.rest(g), 'linear'); else this.cr.textStyle(l.ref, { color: color.concat(r4(g.fade.b)) });
  }
  recolor(l, keys, interp) { l.anim = this.cr.animate(l.ref, { property: 'uniform', name: 'u_color', keys: keys.map((k) => [k[0], r4(l.color[0] * k[1]), r4(l.color[1] * k[1]), r4(l.color[2] * k[1]), k[1]]), interp, anim: l.anim }); }
  steady(l) { l.soft = 0; if (l.group.busy) return; this.cr.textStyle(l.ref, { color: l.color.concat(r4(l.group.fade.b)) }); if (l.anim) { this.cr.stop(l.ref, l.anim); l.anim = 0; } }
  /* what is left of a group's running fade */
  rest(g) {
    const f = g.fade, now = mono(), left = Math.max(10, f.t + f.ms - now), keys = [];
    for (let i = 0; i <= 8; i++) keys.push([Math.round(left * i / 8), r4(f.a + (f.b - f.a) * inOut((now + left * i / 8 - f.t) / f.ms))]);
    return keys;
  }

  /* a group comes (v above 0) or goes; ms: for the whole way, wait: how long nothing happens first */
  fade(g, v, ms, wait) {
    if (g.goal === v || (this.waits() && g !== this.G.back)) return;      // before the light there is only the black ground
    const now = mono(), grand = this.play && this.play.name === 'in';
    g.goal = v; wait = Math.round(this.quick ? 0 : Math.max(0, wait || 0, this.bootAt + (grand ? LATER[g.name] || 0 : g.after) - now));
    const k = g.fade.to(v, this.quick ? 300 : grand && !ms ? 60 : ms, wait); if (!k) return;
    if (v > 0 && !g.vis) { if (grand && wait > 300) g.due = now + wait - 150; else this.reveal(g); }      // what is not to be seen yet costs the cluster nothing
    if (!k.keys) { this.settle(g); return; }
    const thin = this.play && wait > 0, K = thin ? bend(k.keys, wait) : k.keys, how = thin ? 'linear' : 'ease_in_out'; g.busy = true;
    if (g.value) g.anim = this.cr.animate(g.value, { property: 'value', keys: K, interp: how, anim: g.anim });
    g.layers.forEach((l) => {
      if (l.kind === 'text') this.recolor(l, K, how);
      if (g.slide) this.move(l, 'translate', K.map((x) => [x[0], 0, r4(g.slide * (1 - x[1])), 0]), how);
    });
  }
  reveal(g) { g.due = 0; g.vis = true; g.layers.forEach((l) => this.see(l)); }
  /* a fade has arrived: its end becomes the layer's own state */
  settle(g) {
    g.busy = false; g.due = 0; const v = r4(g.fade.b);
    if (g.value) { this.cr.setValue(g.value, v); if (g.anim) { this.cr.stop(g.value, g.anim); g.anim = 0; } }
    g.layers.forEach((l) => { if (l.kind === 'text') { this.cr.textStyle(l.ref, { color: l.color.concat(v) }); if (l.anim) { this.cr.stop(l.ref, l.anim); l.anim = 0; } } if (g.slide) this.still(l, 'translate'); });
    if (v === 0) { g.vis = false; g.layers.forEach((l) => this.see(l)); }
  }
  move(l, property, keys, interp) { l.moves[property] = this.cr.animate(l.ref, { property, keys, interp: interp || 'ease_in_out', anim: l.moves[property] }); }
  still(l, property) { if (l.moves[property]) { this.cr.stop(l.ref, l.moves[property]); l.moves[property] = 0; } }

  /* a dial goes to v */
  turn(name, v, ms, linear) {
    const d = this.D[name]; if (same(d.b, v)) return;
    const now = mono(), u = d.ms > 0 ? (now - d.t) / d.ms : 1, k = d.linear ? clamp(u, 0, 1) : inOut(u);
    d.a = d.a.map((x, i) => r4(x + (d.b[i] - x) * k)); d.b = v.map(r4); d.t = now; d.ms = ms; d.linear = !!linear;
    if (ms > 10) d.anim = this.cr.animate(d.ref, { property: 'value', keys: [[0].concat(d.a), [Math.round(ms)].concat(d.b)], interp: linear ? 'linear' : 'ease_in_out', anim: d.anim }); else this.fix(d);
  }
  fix(d) { d.ms = 0; this.cr.setValue(d.ref, d.b); if (d.anim) { this.cr.stop(d.ref, d.anim); d.anim = 0; } }

  /* ---------- the layers, bottom to top ---------- */
  make() {
    const cr = this.cr, A = this.o.atlas, D = (n, v) => this.dial(n, v), E = (g, fs, r, o) => this.effect(g, fs, r, o || {}), T = (g, set, p, c, o) => this.text(g, set, p, c, o);
    this.px = [1 / A.w, 1 / A.h];
    this.atlas = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'bilinear' }); cr.pixels(this.atlas, null, zlib.inflateRawSync(Buffer.from(A.z, 'base64')));
    this.fonts = {}; Object.keys(A.fonts).forEach((n) => { const f = A.fonts[n]; this.fonts[n] = cr.font(this.atlas, { line: f.line, glyphs: f.glyphs, kerning: f.kerning }); });
    this.art = cr.asset({ target: 'panel', format: 'rgba8', w: ART[0], h: ART[1], sampling: 'bilinear' });
    this.backs = [0, 1].map(() => cr.asset({ target: 'panel', format: 'rgba8', w: behind.W, h: behind.H, sampling: 'bilinear' })); this.backs.forEach((ref) => cr.pixels(ref, null, Buffer.alloc(behind.W * behind.H * 4)));      // a layer waits until all its pictures are there
    this.back = { picture: null, made: null, on: false }; this.cover(null, false);

    D('grow', [0]); D('live', [1]); D('over', [0]); D('rpm', [0]); D('lim', [13]); D('engine', of(COLORS.SILVER)); D('road', C.copper); D('pause', [0]); D('song', [-1]); D('near', [0]); D('mix', [0]); D('next', [0]);
    const g = (n, after, o) => this.group(n, after, o);
    g('back', 0); g('veil', 1375, { rest: 1 }); g('glass', 0); g('main', 1500); g('sign', 1500); g('range', 1500); g('fuel', 1500); g('cruise', 1500); g('oil', 1500); g('water', 1500); g('outside', 1500); g('mileage', 1500); g('flake', 1500); g('ready', 1500);
    g('foot', 1500); g('card', 1500); g('trip', 1500); g('scene', 1500); g('quiet', 1500); g('hint', 1500); g('turn', 1800, { slide: -14 }); g('lanes', 1800, { slide: -12 }); g('note', 1500); g('notice', 1500, { slide: 24 }); g('sum', 0); g('light', 0);
    const G = this.G, Y = 595, F = 698, UP = 9;              // baselines of the values: in the panels, on the foot line. UP: beside an icon, with no word over it

    // black behind everything, and the map's window with soft sides
    this.ground = E(G.back, S.BACK, [0, 0, 1920, 720], { klass: 'ambient', exclusive: true, u: { u_hole: [GEAR.x, GEAR.y, GEAR.w, GEAR.h], u_open: [1] } });
    E(G.veil, S.VEIL, MAP, { z: 1 });
    this.shade = sides(MAP).map((s) => E(null, S.SHADE, s[0], { z: 2, plain: true, on: false, u: { u_ax: s[1] } }));

    // no map: what plays, large in the middle, and its cover behind it
    this.scene = E(G.scene, S.BACKDROP, MAP, { z: 3, binds: { u_one: this.backs[0], u_two: this.backs[1] }, links: { u_mix: 'mix', u_pause: 'pause' } });
    this.quiet = {
      cover: E(G.quiet, S.COVER, [607, 168, 226, 226], { z: 5, cover: COVER.big, u: { u_rad: [10] }, links: { u_pause: 'pause' } }),
      phone: E(G.quiet, S.CALL, [634, 195, 172, 172], { z: 5, time: true, on: false, cell: 'phone84', u: { u_rad: [84], u_out: [84], u_ring: [0] } }),
      title: T(G.quiet, 't48', [873, 250, 460], C.ink, { z: 5 }), sub: T(G.quiet, 'a32', [873, 296, 460], C.dim, { z: 5 }),
      bar: E(G.quiet, S.BAR, [873, 338, 440, 4], { z: 5, u: { u_t: [1, 1, 1, 0.2], u_f: C.copper.concat(1) }, links: { u_fill: 'song' } }),
      times: T(G.quiet, 'n25', [873, 378, 460], C.dim, { z: 5, max: 48 })
    };
    this.hint = T(G.hint, 'a27', [660, 520, 600], C.dim, { z: 5, align: 'center' });

    // switched off after a drive: the map or the music steps back, and three numbers stand in the middle
    this.dusk = E(G.sum, S.DARK, MAP, { z: 4, u: { u_c: C.copper, u_col: [0, 1, 1, 0] } });
    this.sum = T(G.sum, 'n60', [460, SUM.y, 1000], C.ink, { z: 6, max: 128 });

    // the two panels
    E(G.glass, S.PANEL, [0, 404, 585, 260], { z: 8, u: { u_x: [555], u_side: [-1] }, links: { u_c: 'road', u_grow: 'grow' } });
    E(G.glass, S.PANEL, [1335, 404, 585, 260], { z: 8, u: { u_x: [30], u_side: [1] }, links: { u_c: 'engine', u_grow: 'grow' } });

    // left: speed, cruise control's over the unit both count in, and the limit. Below them how far the fuel goes and how much of it the car takes
    this.number = T(G.main, 'speed', [14, 522, 320], C.ink, { z: 12, align: 'right', max: 4, px: 320, py: 112 });
    this.unit = T(G.main, 't27', [347, 522, 90], C.dim, { z: 12, max: 8 });
    this.sign = E(G.sign, S.SIGN, [415, 427, 82, 132], { z: 12, cell: 'limit', px: 41, py: 41, u: { u_us: [1] }, links: { u_next: 'next' } });
    this.limit = T(G.sign, 'us38', [396, 543, 120], C.print, { z: 13, max: 48, px: 60, py: 37 });      // both signs' numbers: the line is the lower one's
    this.range = T(G.range, 'n33', [108, Y - UP, 200], C.ink, { z: 12, max: 96 });
    this.fuel = T(G.fuel, 'n33', [292, Y - UP, 180], C.ink, { z: 12, max: 24 });
    this.cruise = T(G.cruise, 'n33', [343, 491, 80], C.green, { z: 12, max: 12 });

    // right: revs, and the two temperatures that decide how many of them are free
    E(G.glass, S.REVS, [1392, 432, 470, 106], { z: 12, links: { u_rpm: 'rpm', u_lim: 'lim', u_over: 'over', u_live: 'live', u_grow: 'grow' } });
    E(G.glass, S.SCALE, [1437, 416, 392, 30], { z: 12, cell: 'revs', links: { u_rpm: 'rpm', u_lim: 'lim', u_live: 'live', u_grow: 'grow' } });
    this.flake = T(G.flake, 'b25', [1593, 498, 200], C.frost, { z: 13, max: 12, align: 'center' });
    this.word = T(G.ready, 'n37', [1522, 498, 200], C.green, { z: 13, align: 'center', max: 8 });
    const heat = (group, x, cell) => ({ mark: E(group, S.HEAT, [x - 4, 549, 176, 67], { z: 12, cell, u: { u_c: C.ink, u_i: C.soft, u_z: [0.4, 1, 0.4], u_at: [0.5] } }), num: T(group, 'n37', [x + 54, Y - 7, 160], C.ink, { z: 12, max: 8 }) });
    this.oil = heat(G.oil, 1480, 'oil'); this.water = heat(G.water, 1662, 'water');

    // foot line: outside, mileage, time. Their icons and lines are lettering, as in the left panel: one layer for each of them
    this.outside = T(G.outside, 'n33', [108, F - UP, 190], C.ink, { z: 14, max: 16 });
    this.mileage = T(G.mileage, 'n33', [292, F - UP, 300], C.ink, { z: 14, max: 12 });
    this.date = T(G.main, 't22', [1662, F - 34, 200], C.dim, { z: 14, max: 16 }); this.time = T(G.main, 'n33', [1661, F, 170], C.ink, { z: 14, max: 8 });
    // no map: what the trip computer counts
    this.trip = T(G.trip, 'n33', [648, F, 360], C.ink, { z: 14, max: 64 });
    // what is wrong with the car, or open: small on the foot line, a line under it. And before that on a card, once
    const car = (group, r, h, u, z) => E(group, S.CAR, r, { z, cell: 'car' + h, u: Object.assign({ u_body: A.cells['body' + h], u_i: C.soft, u_c: C.amber, u_d: C.ink, u_l: C.white, u_line: [0, 0, 0, 0], u_wheel: [0, 0, 0, 0], u_door: [0, 0, 0, 0], u_lid: [0, 0], u_beat: [1] }, u) });
    this.note = { car: car(G.note, [1474, 624, 176, 96], 60, { u_at: [NOTE.x + 27 - 1474, 672 - 624, 0.6, 1], u_line: [NOTE.x - 1474, NOTE.y + 11 - 624, NOTE.w, 0.3] }, 14), num: T(G.note, 'n33', [NOTE.x + 62, NOTE.y - UP, 120], C.amber, { z: 14, max: 8 }) };
    this.notice = {
      car: car(G.notice, [CARD.x + 160 - 68, CARD.y - 5, 136, 168], 122, { u_at: [68, 84, 1.22, 0] }, 17),
      hot: T(G.notice, 'n38', [CARD.x + 40, CARD.y + 127, 440], C.amber, { z: 16, max: 48 }), calm: T(G.notice, 'n38', [CARD.x + 40, CARD.y + 127, 440], C.soft, { z: 16, max: 64 })
    };
    // the song on the foot line ...
    this.foot = {
      cover: E(G.foot, S.COVER, [646, 650, 54, 54], { z: 14, cover: COVER.foot, u: { u_rad: [5] }, links: { u_pause: 'pause' } }),
      phone: E(G.foot, S.CALL, [640, 644, 66, 66], { z: 14, time: true, on: false, cell: 'phone25', u: { u_rad: [24.84], u_out: [27], u_ring: [0] } }),
      title: T(G.foot, 't29', [716, 673, 470], C.ink, { z: 14 }), sub: T(G.foot, 'a24', [716, 700, 470], C.dim, { z: 14 }),
      bar: E(G.foot, S.BAR, [646, 709, 528, 3], { z: 14, u: { u_t: [1, 1, 1, 0.2], u_f: C.copper.concat(1) }, links: { u_fill: 'song' } })
    };
    // ... and the card it grows into. Each part lies where its small twin is and moves up from there ("to"), at its full size
    const part = (l, to, s) => { l.to = to; l.small = s; return l; }, k = { cover: 54 / 104, phone: 0.6455, title: 29 / 35, sub: 24 / 27 };
    this.card = {
      glass: part(E(G.card, S.CARD, [595, 604, 632, 211], { z: 15, u: { u_c: C.copper, u_g: [45, 45, 484, 158], u_near: [-1] } }), [0, -95], null),
      cover: part(E(G.foot, S.COVER, [646, 650, 104, 104], { z: 16, on: false, cover: COVER.card, px: 0, py: 0, sx: k.cover, sy: k.cover, u: { u_rad: [8] }, links: { u_pause: 'pause' } }), [58, -72], [k.cover, k.cover]),
      phone: part(E(G.foot, S.CALL, [612, 616, 122, 122], { z: 16, on: false, time: true, cell: 'phone38', sx: k.phone, sy: k.phone, u: { u_rad: [38.48], u_out: [52], u_ring: [0] } }), [83, -47], [k.phone, k.phone]),
      title: part(T(G.foot, 't35', [716, 673, 330], C.ink, { z: 16, on: false, px: 0, py: 49, sx: k.title, sy: k.title }), [114, -59], [k.title, k.title]),
      sub: part(T(G.foot, 'a27', [716, 700, 330], C.dim, { z: 16, on: false, px: 0, py: 34, sx: k.sub, sy: k.sub }), [114, -51], [k.sub, k.sub]),
      bar: part(E(G.foot, S.BAR, [646, 709, 320, 3], { z: 16, on: false, px: 0, py: 0, sx: 1.65, sy: 1, u: { u_t: [1, 1, 1, 0.2], u_f: C.copper.concat(1) }, links: { u_fill: 'song' } }), [184, -37], [1.65, 1])
    };

    // the next turn
    E(G.turn, S.CARD, [1205, 45, 512, 240], { z: 10, u: { u_g: [TURN.x - 1205, 45, TURN.w, TURN.h] }, links: { u_c: 'engine', u_near: 'near' } });
    this.next = {
      arrow: T(G.turn, 'n44', [TX(72) - 40, 182, TX(120) - TX(72) + 280], C.ink, { z: 11, max: 24 }),      // and how far it is
      plate: E(G.turn, S.PLATE, [TX(121), 150, 100, 28], { z: 11, on: false, u: { u_c: C.exit } }), exit: T(G.turn, 'exit', [TX(129), 172, 180], C.white, { z: 11, on: false, max: 12 }),
      road: T(G.turn, 't27', [TX(121), 174, 280], C.soft, { z: 11 }), at: T(G.turn, 'n27', [TX(68), 225, 160], C.ink, { z: 11, max: 16 }), left: T(G.turn, 't24', [Math.round(TURN.x + TURN.w + TURN.h * LEAN - 32) - 260, 225, 260], C.dim, { z: 11, align: 'right', max: 28 })
    };
    // and the lanes for it, with the turn after that one
    this.lanes = { glass: E(G.lanes, S.CARD, [1262, 200, 482, 158], { z: 10, u: { u_g: [LANES.x - 1262, 45, LANES.w, LANES.h], u_near: [-1] }, links: { u_c: 'engine' } }), ways: T(G.lanes, 'n33', [Math.round(LANES.x), LANES.y + 43, 380], C.ink, { z: 11, max: 192 }) };

    // the light of getting in and leaving, over everything. Nothing of it is drawn at any other time. While it is there the phone's map is asked to take less of the line
    this.lamp = E(G.light, S.LIGHT, light.IN.box, { z: 20, others: 15, cell: 'word', u: { u_soft: A.cells.wordsoft, u_c: C.copper, u_line: [0, 0, 622, 0], u_beam: [0, 1, 5, 0], u_ray: [0, 0, 0, 0], u_glow: [1, 0, 0, 1] } });

    const play = (name) => (keys) => { const d = this.D[name]; d.anim = this.cr.animate(d.ref, { property: 'value', keys, interp: 'linear', anim: d.anim }); };
    this.glide = new Glide(play('rpm')); this.near = new Glide(play('near'), { digits: 3 });
  }

  /* ---------- the whole theme ---------- */
  show(on, seated) {
    if (on === this.shown) return;
    const now = mono(); this.shown = on;
    if (on) {
      const short = this.hiddenAt !== null && now - this.hiddenAt < 20000 && !(seated && this.left), grand = !!seated && !short;      // back after a moment: no start-up show
      this.onAt = now; this.left = this.cut = false; this.play = grand ? { name: 'in', at: 0 } : null;
      Object.keys(this.G).forEach((k) => { const g = this.G[k]; g.fade.jump(g.rest); g.goal = g.rest; g.vis = g.rest > 0; this.settle(g); });
      this.morph(0, true); this.lift(false, true); this.loud = false; this.map = null; this.mapAt = -1e9; this.glide.stop(); this.near.stop();
      this.quick = short; this.bootAt = short ? -1e9 : now; this.V = null;
      const d = this.D.grow, r = this.D.rpm; d.b = [short ? 1 : 0]; this.fix(d); r.b = [short ? this.last.rpm : 0]; this.fix(r); this.glide.from(r.b[0]);
      if (grand) { const l = this.D.live; l.b = [1]; this.fix(l); this.sweepTill = Infinity; this.gear(0); this.warmUp(now); } else { this.sweepTill = 0; if (!short) this.boot(now); this.gear(1); }
    } else { this.hiddenAt = now; this.left = now - this.onAt > 12000; this.dim(); this.gear(0); this.cr.cutout('panel', null, 1); this.hole = false; this.glide.stop(); this.near.stop(); }
    this.all.forEach((l) => this.see(l));
  }

  /* ---------- the light ---------- */

  /* It begins when the cluster has everything that will be drawn: the picture of the letters, and every shader, which the
   * service hands over one by one. A shader the cluster has to prepare while something moves would make it stop for a moment.
   * So every layer is there once before, invisible on black: in portions, none of them more to draw than the theme on the road */
  waits() { return this.play !== null && this.play.at === 0; }
  warmUp(now) {
    const size = (l) => l.r[2] * l.r[3], show = (p, on) => p.forEach((l) => { l.warm = on; if (on && !l.vis) this.states.set(l.ref, 'asked'); this.see(l); });
    if (!this.warm) {
      const parts = []; let sum = Infinity; this.all.filter((l) => l.group !== this.G.back && l.group !== this.G.veil).sort((a, b) => size(b) - size(a)).forEach((l) => { if (sum + size(l) > 900000) { parts.push([]); sum = 0; } parts[parts.length - 1].push(l); sum += size(l); });
      this.warm = { parts, at: now, from: now }; show(parts[0], true); return;
    }
    if (!this.there) return;
    const w = this.warm, late = now - Math.max(this.there, w.from) > 3000, there = (l) => { const s = this.states.get(l.ref); return s === 'shown' || s === 'error' || s === 'suspended'; };
    if (!late && (now - Math.max(this.there, w.at) < 90 || !w.parts[0].every(there))) return;
    show(w.parts.shift(), false); w.at = now;
    if (w.parts.length && !late) show(w.parts[0], true); else { this.cool(); this.welcome(now); }
  }
  cool() { if (!this.warm) return; this.warm = null; this.all.forEach((l) => { if (l.warm) { l.warm = false; this.see(l); } }); }
  /* BMW's gear and drive mode: 1 there, 0 not; or they come and go with the values, "from" ms from now. Then the hole in the ground opens slowly, and the one in all layers is there only when it is open */
  gear(open, from, ms) {
    const l = this.ground; this.gearAt = 0; if (!open || ms) this.cr.cutout('panel', null, 0);
    if (!ms) { this.still(l, 'u_open'); this.uniform(l, 'u_open', [open]); if (open) this.cr.cutout('panel', GEAR, 0); return; }
    l.u.u_open = ''; l.moves.u_open = this.cr.animate(l.ref, { property: 'uniform', name: 'u_open', keys: bend([[0, 1 - open], [from + ms, open]], from), interp: 'linear', anim: l.moves.u_open }); this.gearAt = open ? mono() + from + ms : 0;
  }
  /* hands the light over, whole: from here on the cluster plays it by itself */
  shine(now, name, lead) {
    const M = name === 'in' ? light.IN : light.OUT, l = this.lamp, g = this.G.light; this.play = { name, at: now + lead, end: now + lead + M.ms };
    this.place(l, M.box[0], M.box[1], M.box[2], M.box[3]); this.uniform(l, 'u_c', name === 'in' ? this.D.engine.b : C.copper);
    Object.keys(M.keys).forEach((n) => { l.moves[n] = this.cr.animate(l.ref, { property: 'uniform', name: n, keys: [[0].concat(M.keys[n][0].slice(1))].concat(M.keys[n].map((k) => [k[0] + lead].concat(k.slice(1)))), interp: 'linear', anim: l.moves[n] }); });
    g.fade.jump(1); g.goal = 1; g.vis = true; this.settle(g); g.layers.forEach((x) => this.see(x));
  }
  /* no light any more */
  dim() {
    const l = this.lamp, g = this.G.light, bye = this.leaving; if (!this.play) return; this.play = null; this.cool();
    g.fade.jump(0); g.goal = 0; this.settle(g); Object.keys(l.moves).forEach((n) => this.still(l, n)); this.all.forEach((x) => this.see(x));
    if (this.kept) { const k = this.kept; this.kept = null; this.cover(k[0], k[1]); } if (bye && this.shown) this.gear(1, 60, 440);
  }

  /* somebody has got in: after the light the edges grow out of its two halves, the revs sweep, and the values come */
  welcome(now) {
    this.shine(now, 'in', LEAD); const t = this.play.at, d = this.D.grow, r = this.D.rpm, keys = [[0, 0], [LEAD + 2450, 0]], S = (k) => k * k * (3 - 2 * k); this.bootAt = t;
    for (let i = 1; i <= 24; i++) keys.push([LEAD + 2450 + i * 50, r4(7 * S(i <= 12 ? i / 12 : 2 - i / 12))]);
    d.a = [0]; d.b = [1]; d.t = t + 2150; d.ms = 450; d.linear = false; d.anim = this.cr.animate(d.ref, { property: 'value', keys: [[0, 0]].concat(bend([[0, 0], [LEAD + 2600, 1]], LEAD + 2150).slice(1)), interp: 'linear', anim: d.anim });
    r.anim = this.cr.animate(r.ref, { property: 'value', keys, interp: 'linear', anim: r.anim }); this.sweepTill = t + 3650; this.gear(1, LEAD + 2700, 700);
  }
  /* the driver wants to go while the light still plays, or BMW has something to say: the gauges are needed now */
  hurry(now) {
    const g = this.G.light, d = this.D.grow, k = clamp((now - d.t) / d.ms, 0, 1), u = (now - this.bootAt - 2450) / 600, waited = this.waits();
    if (waited) { this.play = null; this.cool(); this.boot(now); this.bootAt = now; this.gear(1); return; }
    this.play.name = 'fast'; this.play.end = now + 260; this.bootAt = -1e9;
    g.goal = 0; const f = g.fade.to(0, 250); if (f && f.keys) { g.busy = true; g.anim = this.cr.animate(g.value, { property: 'value', keys: f.keys, interp: 'ease_in_out', anim: g.anim }); }
    if (k < 1) { d.a = d.b = [r4(inOut(k))]; d.ms = 0; this.turn('grow', [1], 400); }
    if (this.sweepTill) { const v = u <= 0 || u >= 2 ? 0 : u < 1 ? u : 2 - u; this.sweepTill = 0; this.glide.from(7 * v * v * (3 - 2 * v)); this.glide.to(this.last.rpm); }
    Object.keys(this.G).forEach((n) => { const x = this.G[n]; if (x !== g && x.busy && now < x.fade.t) { x.fade.jump(x.fade.a); x.goal = -1; } });      // whoever still waits comes now
    if (this.gearAt) this.gear(1);
  }
  /* The car has been switched off. The driver sees nothing of ours any more once a door is open, so the light says goodbye now.
   * It covers everything, and behind it the map and the music go too. After it the theme comes back quietly, with the drive in
   * numbers, for whoever stays. Not when the theme has only just come */
  leave(now) {
    if (this.play || !this.shown || !this.there || now - this.onAt < 12000) return;
    const off = (names, ms, wait) => names.forEach((n) => this.fade(this.G[n], 0, ms, wait));
    this.bootAt = -1e9; this.quick = false; this.shine(now, 'out', 60);
    off(['main', 'sign', 'range', 'fuel', 'cruise', 'oil', 'water', 'flake', 'ready'], 550, 110); off(['foot', 'card', 'trip', 'outside', 'mileage', 'hint', 'turn', 'lanes', 'note', 'notice', 'sum'], 500, 60); off(['glass'], 320, 560); off(['quiet', 'scene'], 300, 950); this.fade(this.G.veil, 1, 300, 950); this.gear(0, 60, 500);
  }
  /* the goodbye is over at once: the car is started again */
  stay() { this.dim(); }
  /* the welcome is over, and somebody gets it again in a moment */
  again() { this.show(false); this.left = true; }
  /* it welcomes somebody, or waits to */
  get greets() { return this.play !== null && this.play.name === 'in'; }
  get leaving() { return this.play !== null && this.play.name === 'out'; }

  /* any other start: the edges grow, the revs sweep up and back, then the numbers come */
  boot(now) {
    const grow = this.D.grow, rpm = this.D.rpm, keys = [[0, 0], [750, 0]];
    for (let i = 1; i <= 22; i++) keys.push([750 + Math.round(1450 * i / 22), r4(7 * Math.sin(Math.PI * i / 22))]);
    grow.a = [0]; grow.b = [1]; grow.t = now + 100; grow.ms = 800; grow.linear = false; grow.anim = this.cr.animate(grow.ref, { property: 'value', keys: [[0, 0], [100, 0], [900, 1]], interp: 'ease_in_out', anim: grow.anim });
    rpm.anim = this.cr.animate(rpm.ref, { property: 'value', keys, interp: 'linear', anim: rpm.anim }); this.sweepTill = now + 2250;
  }

  /* ---------- straight from the car ---------- */
  speed(o) {
    if (!this.shown || o.n === null) return;
    const L = this.last;
    if (o.n !== L.n) {
      L.n = o.n; this.write(this.number, this.L.put('speed', o.n));
      const three = o.n > (L.three ? 94 : 98);                                                   // three digits must stay clear of BMW's lamps at the side
      if (three !== L.three) { L.three = three; const s = three ? 106 / 130 : 1; this.move(this.number, 'scale', [[0, L.size || 1, L.size || 1, 1], [300, r4(s), r4(s), 1]]); L.size = r4(s); }
    }
    if (o.fast !== L.fast) {
      L.fast = o.fast; this.tint(this.number, o.fast ? C.amber : C.ink); this.turn('road', o.fast ? C.alarm : C.copper, 300);
      if (o.fast) [this.sign, this.limit].forEach((l) => this.move(l, 'scale', [[0, 1, 1, 1], [150, 1.12, 1.12, 1], [300, 1, 1, 1]]));
    }
  }
  revs(o) {
    const L = this.last; L.rpm = Math.round(o.rpm) / 1000; if (!this.shown) return;
    if (this.sweepTill) { if (mono() < this.sweepTill) return; this.sweepTill = 0; this.glide.from(0); }
    this.glide.to(L.rpm);
    if (o.over !== L.over) { L.over = o.over; this.turn('over', [o.over ? 1 : 0], 180); if (this.V) { this.heat(this.oil, this.V.oil, o.over); this.frost(this.V); } }
  }

  /* ---------- everything else ---------- */
  apply(V) {
    if (!this.shown) return;
    const G = this.G, L = this.L, now = mono(), us = V.us, u = (what, set, a, b) => L.unit(set, us[what] ? a : b);
    if (this.play && this.play.name === 'in' && (!V.stands || V.message)) this.hurry(now);
    this.tick(now);
    if (V.map !== this.map) { if (this.map !== null) this.mapAt = now; this.map = V.map; }
    const moving = now - this.mapAt < 1100, late = moving && !V.map ? 550 : 0;                   // what was there leaves first, then the map comes; and the other way round
    this.fade(G.back, 1, 200); this.fade(G.glass, 1, 0); this.fade(G.main, 1, 500);
    const to = V.map ? spot(V.size) : this.spot, fits = same(to, this.spot);                     // another size: the window changes behind the veil
    this.fade(G.veil, V.map && fits ? 0 : 1, fits ? 825 : 350, V.map && fits ? 275 : 0); const veiled = G.veil.goal === 1 && !G.veil.busy; this.shade.forEach((l) => this.flag(l, !veiled));
    if (!fits && veiled) { this.spot = to; sides(to).forEach((s, i) => { this.place(this.shade[i], s[0][0], s[0][1], s[0][2], s[0][3]); this.uniform(this.shade[i], 'u_ax', s[1]); }); }
    this.window(V.window);

    // left panel
    this.write(this.unit, L.put('t27', us.speed ? 'mph' : 'km/h'));
    if (V.limit) {
      const eu = !V.limit.us, x = eu ? 459 : 456, far = V.next !== null && V.next !== undefined ? V.next : this.D.next.b[0] || this.D.next.ms ? this.last.next : null;      // the next one's number stays until its plate has gone
      this.uniform(this.sign, 'u_us', [eu ? 0 : 1]); this.place(this.sign, x - 41, 427); this.place(this.limit, x - 60, 543 - 112); this.last.next = far;
      const put = (n, set) => [60, set, L.put(set, n), 'center']; this.write(this.limit, L.line([put(V.limit.n, !eu ? 'us38' : V.limit.n > 99 ? 'eu29' : 'eu35'), far === null ? null : put(far, !eu ? 'us24' : far > 99 ? 'eu16' : 'eu20')]));
      this.turn('next', [V.next === null || V.next === undefined ? 0 : 1], this.G.sign.vis ? 300 : 0);
    }
    this.fade(G.sign, V.limit ? 0.95 : 0, 400);
    if (V.range) {
      const unit = V.range.num.length > 3 ? '' : u('distance', 'n33', 'mi', 'km'), n = V.range.fill === null ? 0 : Math.round(V.range.fill * 166); let full = '';      // a thousand kilometers leave no room for the unit
      for (let i = 0; i < 8; i++) if (n >> i & 1) full += L.icon('fill' + i);
      this.write(this.range, L.line([[0, 'n33', L.icon('pump')], [54, 'n33', L.put('n33', V.range.num) + unit], [0, 'n33', L.icon('ruletank')], [4, 'n33', full]])); this.tint(this.range, V.range.low ? C.amber : C.ink);
    }
    this.fade(G.range, V.range ? 1 : 0, 500);
    if (V.fuel) this.write(this.fuel, L.line([[0, 'n33', L.icon('ruleuse')], [1, 'n33', L.put('n33', V.fuel) + u('fuel', 'n33', 'mpg', 'l/100 km')]])); this.fade(G.fuel, V.fuel ? 1 : 0, 500);
    if (V.cruise) { const set = V.cruise.num[0] !== '1' && V.cruise.num.length > 2 ? 'n27' : 'n33'; this.write(this.cruise, L.line([[0, set, L.icon('set')], [4, set, L.put(set, V.cruise.num)]])); this.tint(this.cruise, V.cruise.on ? C.green : C.dim); }
    this.fade(G.cruise, V.cruise ? 1 : 0, 300);

    // right panel
    if (V.oil) this.write(this.oil.num, L.put('n37', V.oil.num) + u('temp', 'n37', '°F', '°C')); if (V.water) this.write(this.water.num, L.put('n37', V.water.num) + u('temp', 'n37', '°F', '°C'));
    this.heat(this.oil, V.oil, this.last.over); this.heat(this.water, V.water, false); this.fade(G.oil, V.oil ? 1 : 0, 500); this.fade(G.water, V.water ? 1 : 0, 500);
    const light = of(V.light), e = this.D.engine.b; if (!this.V || light.some((v, i) => Math.abs(v - e[i]) > 0.012)) this.turn('engine', light, this.V ? 1500 : 0);
    const free = this.D.lim.b[0]; if (V.free !== free) this.turn('lim', [V.free], this.V ? 900 * Math.min(2, Math.abs(V.free - free)) : 0, true);
    this.turn('live', [V.off && !this.sweepTill ? 0.4 : 1], 400); if (V.word) { this.write(this.word, L.put('n37', V.word)); this.tint(this.word, V.word === 'OFF' ? C.soft : C.green); } this.fade(G.ready, V.word ? 1 : 0, 400); this.frost(V);

    // foot line
    if (V.outside) { const icy = V.outside.icy; this.write(this.outside, L.icon(icy ? 'ruleice' : 'ruleout') + L.icon(icy ? 'icy' : 'outside') + L.put('n33', V.outside.num) + u('temp', 'n33', '°F', '°C')); this.tint(this.outside, icy ? C.ice : C.ink); }
    this.fade(G.outside, V.outside ? 1 : 0, 500);
    if (V.mileage) this.write(this.mileage, L.icon(V.mileage.length > 6 ? 'rule258' : 'rule226') + L.icon('road') + L.put('n33', V.mileage) + u('distance', 'n33', 'mi', 'km')); this.fade(G.mileage, V.mileage ? 1 : 0, 500);
    this.write(this.date, L.put('t22', V.date)); this.write(this.time, L.icon('rule166') + L.put('n33', V.time));
    if (V.message !== this.message) { this.message = V.message; this.messageAt = now; if (!V.message) { this.cr.cutout('panel', null, 1); this.hole = false; } }
    if (V.message && !this.hole && now - this.messageAt > 280) { this.hole = true; this.cr.cutout('panel', MESSAGE, 1); }
    const who = V.call || V.song, foot = !!(V.map && who && !V.message && !V.notice), music = !!(!V.map && who), quiet = music && !V.sum, card = foot && V.card;
    this.fade(G.foot, foot ? 1 : 0, moving ? 825 : 350, moving && V.map ? 275 : 0); this.fade(G.quiet, quiet ? 1 : 0, moving ? 550 : 350, late);
    this.backdrop(music && !V.call, moving ? 550 : 700, late);
    this.fade(G.trip, !V.map && !V.message && !V.notice && !V.sum ? 1 : 0, moving ? 550 : 350, late);
    if (V.hint) { this.write(this.hint, L.put('a27', V.hint)); this.tint(this.hint, this.back.on ? C.soft : C.dim); } this.fade(G.hint, V.hint ? 1 : 0, 550, late);
    if (G.trip.goal) { const units = [u('distance', 'n33', 'mi', 'km'), L.unit('n33', 'min')]; const p = []; V.trip.forEach((s, i) => p.push([180 * i, 'n33', L.icon(i ? 'timeword' : 'tripword') + L.icon('ruletrip')], [1 + 180 * i, 'n33', L.put('n33', s) + units[i]])); this.write(this.trip, L.line(p)); }
    // the card belongs to the song, or to what is wrong with the car. Then the song leaves as it is, and is small again when it comes back
    if (!V.notice) this.morph(card ? 1 : 0, false); else if (this.open && G.foot.goal === 0 && !G.foot.busy) this.morph(0, true);
    if (V.notice) this.tell(V); this.lift(V.notice ? 'notice' : card, false); this.fade(G.card, card || V.notice ? 1 : 0, 420); this.fade(G.notice, V.notice ? 1 : 0, 420);
    if (V.sign) this.mark(V.sign); this.fade(G.note, V.sign && !V.notice ? 1 : 0, 350);
    if (who) this.song(V, foot, quiet); if (V.sum) this.drive(V.sum, us); this.fade(G.sum, V.sum ? 1 : 0, 500);

    if (V.turn) this.route(V.turn); this.fade(G.turn, V.turn ? 1 : 0, 350); this.fade(G.lanes, V.turn && (V.turn.lanes || V.turn.then) ? 1 : 0, 350);
    this.V = V; this.quick = false;
  }

  /* a temperature: over = the revs run into the part the cold oil forbids */
  heat(w, v, over) {
    if (!v) return;
    const c = over ? C.amber : v.color ? C[v.color] : null;
    this.tint(w.num, c || C.ink); this.uniform(w.mark, 'u_c', c || C.ink); this.uniform(w.mark, 'u_i', c || C.soft); this.uniform(w.mark, 'u_z', [0, 1, 2].map((i) => (i === v.part ? 1 : 0.4))); this.uniform(w.mark, 'u_at', [Math.round(v.p * 308) / 308]);
  }

  /* one snowflake in the middle of the frosted part, while the engine runs, and how many minutes it will be there, if there is
   * room for them. OFF and READY stand in its place */
  frost(V) {
    const cold = V.free < 13, L = this.L, min = V.minutes && 13 - V.free >= 4 ? L.skip(8) + L.put('b25', V.minutes) + L.unit('b25', 'min') : '';
    if (cold) this.write(this.flake, L.icon('flake') + min);
    if (cold) { const dx = Math.round(REV.u * (Math.min(V.free / 2, 6) - 3) / 2); if (dx !== this.last.dx) { this.move(this.flake, 'translate', [[0, this.last.dx, 0, 0], [this.V ? 900 : 10, dx, 0, 0]]); this.last.dx = dx; } }
    this.fade(this.G.flake, !cold || this.last.over || V.off ? 0 : 1, this.last.over ? 180 : 600);
  }

  /* the phone's map under our own layers. It is always asked for in the full size, the layout of cluster-map-layouts.json;
   * what comes is phonemap.js's business */
  window(on) {
    const r = this.spot, key = on ? r.join() : ''; if (key === this.hosted) return; this.hosted = key;
    if (on) this.cr.host('panel', { target: 'map', x: r[0], y: r[1], w: r[2], h: r[3], layout: this.o.app + '/wide', shown: true }); else { this.cr.unhost('map'); this.live = false; }
  }

  /* song, station or call, in the places that show it */
  song(V, foot, quiet) {
    const L = this.L, call = V.call, s = V.song, plays = !!call || s.playing, bar = !call && s.len > 0;
    let title = call ? call.title : s.title, sub = call ? call.sub : s.artist; const loud = !call && V.volume !== null && V.volume !== undefined;
    if (!L.can('t29', title)) { title = L.can('t29', sub) ? sub : call ? 'Phone call' : s.radio ? 'Radio' : 'Music'; if (title === sub) sub = ''; }
    const fill = loud ? V.volume / 100 || -1 : bar ? clamp(s.at / s.len, 0, 1) : -1, began = loud !== this.loud; this.loud = loud;
    if (fill < 0 !== this.last.fill < 0 || Math.abs(fill - this.last.fill) * 528 >= 0.4) { this.turn('song', [fill], fill < 0 || this.last.fill < 0 || !this.V ? 0 : began ? 220 : loud ? 120 : 0, !began); this.last.fill = fill; }
    this.turn('pause', [plays ? 0 : 1], this.V ? 150 : 0);
    const ink = plays ? C.ink : C.soft, line = call ? C.green.concat(0.9) : [1, 1, 1, 0.2], copper = loud ? C.ink.concat(1) : C.copper.concat(plays ? 1 : 0.55);
    // while somebody turns the volume, it stands where the artist does, and the line under the song is its level
    const level = (font, set) => L.icon('speaker' + font + (V.volume === 0 ? 0 : V.volume > 33 ? 2 : 1)) + L.put(set, V.volume);
    const lines = (w, a, b, room, ring, v) => {
      this.write(w.title, L.fit(a, title, room).s); this.write(w.sub, loud && v ? level(v[0], v[1]) : L.fit(b, sub, room).s); if (v) { this.tint(w.sub, loud ? C.ink : C.dim); if (began) this.appear(w.sub); } this.tint(w.title, ink); this.uniform(w.bar, 'u_f', copper); this.uniform(w.phone, 'u_ring', [ring && call && call.ring ? 1 : 0]);
    };
    if (foot) {
      lines(this.foot, 't29', 'a24', 459, true, ['T4', 'v25']); lines(this.card, 't35', 'a27', 321, true, ['T3', 'v28']); this.uniform(this.foot.bar, 'u_t', line);
      const small = !this.open, K = this.card, F = this.foot;
      this.flag(F.cover, small && !call); this.flag(F.phone, small && call); this.flag(F.title, small); this.flag(F.sub, small); this.flag(F.bar, small);
      this.flag(K.cover, !small && !call); this.flag(K.phone, !small && call); this.flag(K.title, !small); this.flag(K.sub, !small); this.flag(K.bar, !small && !call);
    }
    if (quiet) {
      const Q = this.quiet, narrow = !!V.turn, room = narrow ? 390 : 440, d = bar ? 0 : 22; lines(Q, 't48', 'a32', room, false);
      const w = bar ? room : Math.min(room, Math.max(L.fit('t48', title, room).w, L.fit('a32', call ? 'Incoming call' : sub, room).w)), x = Math.round((narrow ? 940 : 960) - (266 + w) / 2), tx = x + 266;
      this.place(Q.cover, x, 168); this.place(Q.phone, x + 27, 195); this.place(Q.title, tx, 250 + d - Q.title.base); this.place(Q.sub, tx, 296 + d - Q.sub.base); this.place(Q.bar, tx, bar ? 338 : 346, bar ? w : Math.max(w, 260), 4); this.place(Q.times, tx, (bar ? 378 : 390) - Q.times.base);
      this.flag(Q.cover, !call); this.flag(Q.phone, call); this.flag(Q.bar, bar || loud); this.flag(Q.times, bar || loud);
      const grey = this.back.on ? C.soft : C.dim; this.tint(Q.sub, grey); this.tint(Q.times, loud ? C.ink : grey); if (began) this.appear(Q.times);      // lighter where the cover is behind them
      if (loud) this.write(Q.times, level('N', 'n33')); else if (bar) this.write(Q.times, L.line([[0, 'n25', L.put('n25', mmss(s.at))], [Math.round(w), 'n25', L.put('n25', '-' + mmss(s.len - s.at)), 'right']]));
    }
  }

  /* the cover behind the music. It is made when it is about to be seen, so it costs nothing while the map is there. A new one
   * goes into the picture that does not show, and the two blend; one that comes during that waits for the end of it */
  backdrop(on, ms, wait) {
    const B = this.back, g = this.G.scene, mix = this.D.mix; on = on && B.picture !== null && !(this.play && this.play.name === 'in' && mono() < this.bootAt + 3650);      // no large picture on the line while something moves
    if (on && B.made !== B.picture && mix.ms === 0) {
      const to = g.vis ? 1 - mix.b[0] : mix.b[0], t = mono(); this.cr.pixels(this.backs[to], null, behind.backdrop(B.picture));
      if (!B.made) this.log.info('theme: a cover for behind the music, made in ' + Math.round(mono() - t) + ' ms'); B.made = B.picture;
      this.turn('mix', [to], 700);
    }
    B.on = on; this.fade(g, on ? 1 : 0, ms, wait);
  }

  /* the song line grows into the card, or shrinks back */
  morph(v, now) {
    if (now) { this.e.jump(v); this.open = v > 0; Object.keys(this.card).forEach((k) => { const l = this.card[k]; if (k === 'glass') return; this.still(l, 'translate'); this.still(l, 'scale'); this.flag(l, false); }); return; }
    const k = this.e.to(v, 420); if (!k) return;
    if (v > 0) this.open = true;                             // from here on song() shows the card's parts in place of the small ones
    if (k.keys) Object.keys(this.card).forEach((n) => {
      const l = this.card[n]; if (n === 'glass') return; this.move(l, 'translate', k.keys.map((x) => [x[0], r4(l.to[0] * x[1]), r4(l.to[1] * x[1]), 0]));
      if (l.small) this.move(l, 'scale', k.keys.map((x) => [x[0], r4(l.small[0] + (1 - l.small[0]) * x[1]), r4(l.small[1] + (1 - l.small[1]) * x[1]), 1]));
    });
  }

  /* the card's glass: it comes up with the song, or a little way with what is wrong with the car */
  lift(on, now) {
    const g = this.card.glass; if (now) { this.up.jump(0); this.last.what = false; this.still(g, 'translate'); return; }
    if (on === 'notice' && !this.G.card.vis && this.up.b === 0) this.up.jump(0.75);
    const k = this.up.to(on ? 1 : this.last.what ? 0.75 : 0, 420); if (on) this.last.what = on === 'notice'; if (k && k.keys) this.move(g, 'translate', k.keys.map((x) => [x[0], 0, r4(g.to[1] * x[1]), 0]));
    if (!on && !this.G.card.vis && this.up.b !== 0 && this.up.done()) { this.up.jump(0); this.last.what = false; this.still(g, 'translate'); }
  }

  /* what is wrong with the car, on the card: the tire that is low between the other three, or what is open */
  tell(V) {
    const N = this.notice, L = this.L, t = V.notice === 'tire' ? V.sign.tire : null, c = t && t.bad ? C.red : C.amber, K = CARD.x + 40, x = CARD.x + (t ? 160 : 120), D = V.sign.doors; let hot = [], calm = [];
    this.uniform(this.card.glass, 'u_c', c); this.place(N.car, x - 68, CARD.y - 5 - (!t && D.indexOf('trunk') >= 0 ? 6 : 0)); this.shape(N.car, t, t ? [] : D, c, C.amber); this.tint(N.hot, c); this.tint(N.calm, t ? C.soft : C.ink);
    if (t) {
      t.all.forEach((v, i) => { const low = i === t.i, set = (low ? 'q29' : 'p29') + (i < 2 ? 'up' : ''); (low ? hot : calm).push([x + (i % 2 ? 42 : -40) - K, set, L.put(set, v), i % 2 ? 'left' : 'right']); });
      hot.push([CARD.x + 268 - K, 'n38', L.put('n38', t.gap) + L.unit('n38', t.unit + ' low')]); calm.push([CARD.x + 269 - K, 's26', L.icon('should') + L.put('s26', t.want)]);
    } else calm = [[CARD.x + 226 - K, 'n38', L.icon('open' + (D.some((d) => d.length === 2) ? 'door' : D[0]))]];
    this.write(N.hot, L.line(hot)); this.write(N.calm, L.line(calm));
  }
  /* the same, small on the foot line. Driving with something open makes it pulse */
  mark(o) {
    const l = this.note.car, t = o.tire, L = this.L, c = t && t.bad ? C.red : C.amber, line = o.go ? C.amber : t ? c : C.white;
    this.shape(l, t, o.doors, c, o.go ? C.amber : C.ink); this.uniform(l, 'u_at', [NOTE.x + 27 - 1474, 672 - 624 - (o.doors.indexOf('trunk') < 0 ? 0 : 4), 0.6, 1]); this.uniform(l, 'u_i', o.doors.length ? C.grey : C.soft); this.uniform(l, 'u_l', line); this.uniform(l, 'u_line', [NOTE.x - 1474, NOTE.y + 11 - 624, NOTE.w, line === C.white ? 0.3 : 1]);
    this.write(this.note.num, t ? L.put('n33', t.num) + L.unit('n33', t.unit) : ''); this.tint(this.note.num, c);
    if (o.go === this.beat) return; this.beat = o.go;
    if (!o.go) this.still(l, 'u_beat'); else { const K = []; for (let i = 0; i <= 12; i++) K.push([Math.round(i * 1260 / 12), r4(0.72 + 0.28 * Math.cos(i * Math.PI / 6))]); l.moves.u_beat = this.cr.animate(l.ref, { property: 'uniform', name: 'u_beat', keys: K, interp: 'linear', loop: true, anim: l.moves.u_beat }); }
  }
  shape(l, tire, open, c, d) {
    const is = (k) => (open.indexOf(k) >= 0 ? 1 : 0);
    this.uniform(l, 'u_wheel', [0, 1, 2, 3].map((i) => (tire && tire.i === i ? 1 : 0))); this.uniform(l, 'u_door', ['FL', 'FR', 'RL', 'RR'].map(is)); this.uniform(l, 'u_lid', ['trunk', 'hood'].map(is)); this.uniform(l, 'u_c', c); this.uniform(l, 'u_d', d);
  }

  /* the drive in three numbers; two of them if nobody can say what it took */
  drive(o, us) {
    const L = this.L, w = us.fuel && us.distance ? 256 : 290, all = [['road', o.far, us.distance ? 'mi' : 'km'], ['clock', o.time, o.hours ? 'h' : 'min']]; if (o.use) all.push(['pump', o.use, us.fuel ? 'mpg' : 'l/100 km']);
    const x = Math.round(960 - (all.length * w + (all.length - 1) * SUM.gap) / 2), p = []; this.uniform(this.dusk, 'u_col', [x, w, w + SUM.gap, all.length]);
    all.forEach((v, i) => { const X = x + i * (w + SUM.gap) - 460; p.push([X - 4, 'n60', L.icon('big' + v[0])], [X - 2, 'n60', L.put('n60', v[1]) + L.unit('n60', v[2])]); }); this.write(this.sum, L.line(p));
  }

  /* the next turn */
  route(t) {
    this.ways(t); const N = this.next, L = this.L, exit = t.exit ? L.put('exit', 'EXIT ' + t.exit) : '', w = exit ? L.width('exit', exit) + 16 : 0, rx = TX(121) + (exit ? w + 10 : 0);
    this.write(N.arrow, L.line([[0, 'n44', L.icon(t.icon)], [TX(120) - TX(72) + 40, 'n44', L.put('n44', t.dist) + (t.dist ? L.unit('n44', t.unit) : '')]]));
    this.write(N.exit, exit); if (exit) this.place(N.plate, TX(121), 150, w, 28); this.flag(N.plate, exit); this.flag(N.exit, exit);
    this.place(N.road, rx, 174 - N.road.base); this.write(N.road, L.fit('t27', t.road, Math.round(TURN.x + TURN.w + 12) - rx).s);
    this.write(N.at, t.at || t.left ? L.line([[0, 'n27', L.icon('flag')], [TX(97) - TX(68), 'n27', L.put('n27', t.at)]]) : ''); this.write(N.left, L.put('t24', t.left));
    const near = Math.round(t.near * 1000) / 1000, was = this.last.near;
    if (near === was) return; this.last.near = near;
    if (near < was - 0.2 || !this.G.turn.vis) { const d = this.D.near; this.near.from(near); d.b = [near]; this.fix(d); } else this.near.to(near);       // a new turn starts empty at once
  }

  /* the lanes of the road there, those to be in bright, and the turn that follows right after. Without the first the card is shorter */
  ways(t) {
    const W = this.lanes, L = this.L, n = t.lanes ? t.lanes.length : 0, w = n ? LANES.w : 176, p = []; if (!n && !t.then) return;
    const step = n > 1 ? Math.min(54, Math.floor(((t.then ? 246 : 336) - 62) / (n - 1))) : 54;
    (t.lanes || []).forEach((l, i) => {                      // two ways of one lane stand side by side, not over each other
      const x = 62 + i * step, bend = l.ways.filter((k) => k !== 'straight')[0], s = l.ways.length === 2 && l.ways.indexOf('straight') >= 0 ? (/L$/.test(bend) ? 1 : -1) : 0;
      l.ways.map((k) => [x + s * (k === 'straight' ? 8 : 1), 'n33', L.icon('lane' + k + (k === l.take ? '' : 'dim'))]).sort((a, b) => a[0] - b[0]).forEach((q) => p.push(q)); if (i < n - 1) p.push([x + Math.round(step / 2), 'n33', L.icon('lanes')]);
    });
    if (t.then) p.push([w - 42, 'n33', L.icon('then'), 'right'], [w - 36, 'n33', L.icon('then' + t.then)]);
    this.uniform(W.glass, 'u_g', [LANES.x - 1262, 45, w, LANES.h]); this.write(W.ways, L.line(p));
  }

  /* the song's cover in its three sizes; a drawn tile for songs and stations without one, and nothing behind them */
  cover(picture, radio) {
    if (this.play && this.play.at) { this.kept = [picture, radio]; return; }                      // when the light has gone
    this.back.picture = picture || null;
    const out = Buffer.alloc(ART[0] * ART[1] * 4);
    Object.keys(COVER).forEach((k) => { const c = COVER[k], n = c[2], px = picture ? jpeg.scaleCrop(picture, n, n) : this.tile(radio ? 'radio' : 'note', n); for (let y = 0; y < n; y++) px.copy(out, ((c[1] + y) * ART[0] + c[0]) * 4, y * n * 4, (y + 1) * n * 4); });
    this.cr.pixels(this.art, null, out);
  }
  tile(name, n) {
    const m = zlib.inflateRawSync(Buffer.from(this.o.atlas.tiles[name + n], 'base64')), px = Buffer.alloc(n * n * 4), a = [30, 38, 54], b = [14, 19, 30], c = COLORS.COPPER;
    for (let i = 0; i < n * n; i++) { const t = Math.floor(i / n) / n, k = m[i] / 255; for (let j = 0; j < 3; j++) px[i * 4 + j] = Math.round((a[j] + (b[j] - a[j]) * t) * (1 - k) + c[j] * k); px[i * 4 + 3] = 255; }
    return px;
  }

  /* finished fades and dials */
  tick(now) {
    if (this.waits()) this.warmUp(now);
    if (this.play && this.play.at && now >= this.play.end) this.dim();
    if (this.gearAt && now >= this.gearAt) this.gear(1);
    Object.keys(this.G).forEach((k) => { const g = this.G[k]; if (g.due && now >= g.due) this.reveal(g); });
    Object.keys(this.G).forEach((k) => { const g = this.G[k]; if (g.busy && g.fade.done()) this.settle(g); });
    Object.keys(this.D).forEach((k) => { const d = this.D[k]; if (d.ms > 0 && now >= d.t + d.ms) this.fix(d); });
    this.all.forEach((l) => { if (l.soft && now >= l.soft) this.steady(l); });
    if (this.sweepTill && now >= this.sweepTill) { this.sweepTill = 0; this.glide.from(0); this.glide.to(this.last.rpm); }
    if (this.open && this.e.b === 0 && this.e.done()) this.open = false;                          // shrunk: the small line takes over again
  }
}

module.exports = { Theme, rivalOf, spot, MAP };

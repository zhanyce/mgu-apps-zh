'use strict';
/* main.js - Meridian, a map-first theme for the gauge cluster of an iDrive 7 car. This file is the app around it: it
 * reads the car (feed.js), the phone's song, calls and turns (media.js, nav.js), decides what to show (model.js) and
 * hands that to the theme (theme.js), ten times a second; speed and revs go straight through.
 *
 * It never writes to the car. It comes when somebody has got in and the doors are shut, or with the ignition where the car says nothing about that.
 * Switched off, it stays until the driver has left the car or the cluster goes dark. It leaves, and BMW's own gauges are back, when the car says that nobody is in it, when the speed stops coming, when the
 * drawing service is gone, on "Stop theme" and on the Store's "Stop all". It also leaves the screen to another theme:
 * two at once would cover each other. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mgu = require('./kit/mgu');
const clock = require('./kit/carclock');
const pack = require('./kit/pack');
const nav = require('./nav');
const { Feed } = require('./feed');
const { Media } = require('./media');
const { PhoneMap } = require('./phonemap');
const { Model, UNITS } = require('./model');
const { Start } = require('./start');
const { Theme } = require('./theme');
const { mono } = require('./motion');

const APP = 'meridian_cluster';
const SOCKET = process.env.HUD_CLUSTER_SOCKET || '/dev/shm/cluster-render/render.sock';
const COVERS = process.env.MERIDIAN_COVERS || '/var/cache/mediaramdisk/covers';
const TICK = 100;
const BORN = mono() - process.uptime() * 1000, UNIT = Math.max(0, os.uptime() - process.uptime());      // when the app itself began, and for how long the head unit had been up by then

function engine(c) {
  const log = c.log, set = (k) => c.settings.get(k), atlas = pack.open(path.join(__dirname, 'art')).json('atlas.json');
  /* up to 0.1.2 there was one setting for all units: who had chosen metric keeps it */
  const saved = c.settings.values || {}; if (saved.units !== undefined) { const metric = saved.units === 'metric'; delete saved.units; if (metric) UNITS.forEach((k) => c.settings.set(k, 'metric')); }
  let theme = null, timer = null, why = 'stopped', turns = null, phone = null, fails = 0, last = { rpm: null, over: false };

  /* ---------- the car and the phone ---------- */
  const safe = (name, f) => { try { f(); } catch (e) { fails++; if (fails < 20) log.error(name + ': ' + (e && e.stack || e)); } };
  const cruise = { known: () => (set('_cruise') === undefined ? null : set('_cruise') === 'us'), learned: (us) => { if (cruise.known() !== us) c.settings.set('_cruise', us ? 'us' : 'metric'); } };
  const feed = new Feed({ signals: c.signals, log, cruise, metric: () => model.metric(),
    onSpeed: () => { if (theme && theme.shown) safe('speed', () => theme.speed(model.speed())); },
    onRpm: () => { if (theme && theme.shown) safe('revs', () => { last = model.revs(); theme.revs(last); }); } });
  const media = new Media({ signals: c.signals, log, dir: COVERS, onCover: (picture, song) => { if (theme) safe('cover', () => theme.cover(picture, song.radio)); } });
  const map = new PhoneMap({ log, live: () => theme !== null && theme.live, drawn: () => (theme ? theme.mapper : { at: 0, there: true }) });
  const model = new Model({ feed, media, set, offset: () => clock.offset(), map: () => map.now(),
    nav: { phone: () => phone, next: () => (turns ? turns.view('route').show : null) } });
  const began = new Start({ log, app: BORN, unit: UNIT });
  safe('signals', () => feed.start());                       // first in the queue: speed and revs
  setImmediate(() => safe('signals', () => {
    turns = nav.start(c, log, { wanted: () => theme !== null && set('turns') !== 'off', onField: (src, name, v) => {
      if (src !== 'carplay') return;
      if (name === 'available' && !v) phone = null;
      if (name === 'entryButtonSetup') { const on = Number(v) > 0; if (on !== phone) log.info('phone: ' + (on ? 'connected' : 'not connected') + ' (' + v + ')'); phone = on; }
    } });
    media.start();
  }));

  /* ---------- the theme ---------- */
  function tick() {
    const now = mono(), was = fails;
    safe('tick', () => {
      feed.tick(); media.tick(); map.read(now); theme.ask(now, map.quiet(now), feed.came || theme.play !== null);      // the map is there when the light opens
      const no = theme.quarantine ? '显示组件已暂停' : !theme.ready ? '未连接仪表盘显示组件' : theme.missing ? '显示组件版本过低' : theme.rival ? theme.rival + ' is on the cluster'
        : theme.rival === null && now - theme.readyAt < 1500 ? '正在检查其他仪表主题' : model.why(theme.shown && !theme.dark, theme.lit(now), theme.shown ? '' : theme.trouble);
      if (no !== why) { why = no; log.info(no ? 'theme: hidden, ' + no : 'theme: shown'); }
      began.tick(now, feed.isOn(), no, theme.shown && theme.there > 0);
      /* The light plays only where the driver can see it, and the cluster takes its screen back while a door is open. So the
       * goodbye comes with the button, the welcome when the doors are shut, and that one again if a door has cut it short */
      if (feed.bye && feed.resting()) { feed.bye = false; if (!no && !feed.ajar() && !feed.messages.on()) theme.leave(now); }
      if (theme.leaving && !no && feed.isOff() && !feed.messages.on(theme.play.at)) { theme.tick(now); if (theme.leaving) return; } else if (theme.leaving) theme.stay();
      if (theme.shown && feed.fresh && feed.isOff() && (theme.cut || feed.ajar())) { theme.again(); feed.came = true; return; }
      const first = !no && !theme.shown; theme.show(!no, feed.fresh && feed.standing() && !feed.ajar()); if (no) { if (theme.trouble) feed.fresh = false; return; }
      feed.came = false;                                     // one try each time somebody gets in
      theme.speed(model.speed());
      const r = model.revs(); if (first || r.rpm !== last.rpm || r.over !== last.over) { last = r; theme.revs(r); }       // the revs stopped coming, or the oil got warmer
      theme.apply(model.view(theme.greets ? theme.play.at || Infinity : undefined));      // what BMW said before the light began can wait until it is over
      if (!theme.play && feed.door.used) feed.fresh = false;      // and one light. It does not count when no door has been open yet: nobody was there to see it
    });
    if (fails === was) fails = 0; else if (fails > 30) { log.error('theme: stopped after too many errors'); stop(); }
  }
  let wanted = false, held = false;                          // held: "Stop all" is on, in this app or any other of the kit
  function start() { wanted = true; if (!held) begin(); label(); }
  function stop() { wanted = false; end(); label(); }
  function begin() {
    if (theme) return;
    fails = 0; why = '-'; theme = new Theme({ app: APP, socket: SOCKET, atlas, log }); media.again(); theme.connect();
    timer = setInterval(tick, TICK); log.info('theme: started');
  }
  function end() {
    if (!theme) return;
    clearInterval(timer); timer = null; const t = theme; theme = null; why = 'stopped';
    try { t.show(false); } catch (e) { /* the connection is gone */ }
    try { t.close(); } catch (e) { /* closed already */ }
    log.info('theme: stopped');
  }
  process.on('exit', end);

  /* ---------- the app's page on the central display ---------- */
  let screen = null;
  const named = (id) => id.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  function label() { if (screen) { screen.ui.text('BTN_TOGGLE', wanted ? '停止主题' : '启动主题'); draw().catch(() => {}); } }
  if (c.onPanic) c.onPanic((on) => { held = !!on; if (on) end(); else if (wanted) begin(); label(); });
  function rows() {
    const m = map.now(), us = model.us('speed'), v = feed.speed(), k = us ? 1.609344 : 1, unit = us ? ' mph' : ' km/h', r = feed.report(), rpm = feed.rpm(), next = turns ? turns.view('route').show : null;
    const renderer = !theme ? (fs.existsSync(SOCKET) ? ['已找到', 1] : ['缺少组件，请在商店安装地图仪表盘显示', 2]) : theme.quarantine ? ['已暂停，重新启动车辆后恢复 ' + theme.quarantine, 2] : theme.missing ? ['版本过低，请在商店更新', 2] : theme.ready ? ['已连接', 0] : fs.existsSync(SOCKET) ? ['正在连接', 1] : ['缺少组件，请在商店安装地图仪表盘显示', 2];
    const picture = set('map') === 'off' ? ['已在设置中关闭', 1] : !m.there ? ['地图仪表盘显示未运行', 2] : m.showing ? map.words() : m.blocked ? ['请将仪表中央显示区域设为地图视图', 2] : m.bmw ? ['原车导航正在引导', 1] : why ? ['随主题显示', 1] : phone === false ? ['等待手机连接', 1] : phone === null ? ['等待 CarPlay 响应', 1] : ['手机已连接，请在手机上启动一次导航', 1];
    return [['主题', held ? ['已通过全部停止关闭', 1] : !theme ? ['已停止', 1] : theme.rival ? [named(theme.rival) + ' 正在使用仪表，请先在对应应用中停止', 2] : why ? ['正在显示原车仪表，' + why, 1] : [feed.resting() ? '显示到离开车辆时' : '已在仪表显示', 0]], ['仪表盘显示组件', renderer], ['手机地图', picture],
      ['车速和转速', [(v === null ? '-' : (v / k).toFixed(1) + unit + ' 实际，' + model.speed().n + ' 表显') + '     ' + (rpm === null ? '-' : Math.round(rpm) + ' rpm'), v === null ? 2 : 0]],
      ['已收到的信号', [r.got.length + ' / ' + (r.got.length + r.not.length) + ' 项', r.got.length ? 0 : 2]], ['未收到的信号', [r.not.join(', ') || '已收到全部信号', r.not.length ? 1 : 0]],
      ['上次启动', [began.said || '暂无数据', 0]],
      ['音乐、转向和通话', [[media.song ? '正在播放' + (media.found ? '，有封面' : '') : '未播放', next ? '转向' + (next.kind === 'turn' ? '' : ' (' + next.kind + ')') : '无转向提示', media.callState ? '通话 ' + media.callState : '无通话'].join(', '), 0]]];
  }
  async function draw() {
    if (!screen) return;
    if (!theme) await new Promise((ok) => map.read(mono(), ok));                                  // the theme's tick asks while it runs
    const t = screen.theme(), cv = screen.canvas(1600, 560).clear(t.bg), ink = t.text || '#ffffff', dim = t.dim || '#8a96a8', tone = [ink, '#e5b83a', '#ff7a66'];
    cv.text('Meridian ' + (c.spec && c.spec.version || ''), 60, 72, 44, ink, { literal: true, font: 'bold' });
    rows().forEach((r, i) => {
      const s = r[1][0], y = 136 + i * 54, cut = s.length > 118 ? s.lastIndexOf(' ', 118) : -1, two = cut > 0;      // a long line is set smaller, a very long one in two
      cv.text(r[0], 60, y, 30, dim, { literal: true });
      (two ? [s.slice(0, cut), s.slice(cut + 1, cut + 119)] : [s.slice(0, 118)]).forEach((l, k) => cv.text(l, 380, two ? y - 16 + k * 30 : y, s.length < 66 ? 32 : 24, tone[r[1][1]], { literal: true }));
    });
    await screen.ui.image('MAIN_GFX', cv);
  }
  function attach(ctx) {
    if (screen) return;
    screen = ctx;
    ctx.ui.onClick('BTN_TOGGLE', () => { if (wanted) stop(); else start(); });
    ctx.ui.onVisible((name, on) => { if (name === 'MAIN' && on) draw().catch(() => {}); });
    ctx.loop('MAIN', 1, draw); label();
  }
  return { start, stop, attach };
}

mgu.run({
  background(bg) { const e = engine(bg); if (bg.settings.get('autostart') !== 'off') e.start(); return e; },
  start(ctx) { (ctx.background || engine(ctx)).attach(ctx); }
});

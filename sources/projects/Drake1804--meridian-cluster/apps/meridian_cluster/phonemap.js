'use strict';
/* phonemap.js - the phone's map: whether it is on the cluster, and how large its picture is. Maps on cluster, the app that
 * brings it there, says both in two files. It writes them only when something in them has changed: while the map stands
 * still, or without a phone, that can take minutes. So their age means nothing.
 *
 *   status.json   { state: 'showing' | 'idle' | 'starting' | 'frozen' | 'error', ... }
 *   probe.txt     among other things "layouts: session 1 1920x720 [...]; wanted meridian_cluster/wide; active
 *                 meridian_cluster/wide: 1632x656+144+0 made at 1632x656; ..."
 *
 * The phone draws in our size (cluster-map-layouts.json) only when CarPlay was started with the patch that asks for it.
 * Otherwise its picture is 1088 x 480. Pulled up to our window that looks coarse, so the theme shows it as large as it is. */
const fs = require('fs');
const { mono } = require('./motion');

const FULL = [1632, 656], SMALL = [1088, 480];               // FULL: the same as in cluster-map-layouts.json
const DIR = process.env.MERIDIAN_MAP_DIR || '/run/waze-on-cluster';
const PLAN = process.env.MERIDIAN_MAP_PLAN || '/var/opt/waze-on-cluster/inmem-carplay.plan';      // the patch for CarPlay's next start
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

/* probe.txt: { size, how, why }. how: 'sizes' the phone offers more than one, 'one' it does not, 'off' it does not and
 * why says the reason, 'old' this Maps on cluster knows nothing of sizes. Android Auto has a line of its own */
function pictureOf(text) {
  const android = /^sps: .*\b1920x1080\b/m.test(text), line = (android ? /^aa layouts: (.*)$/m : /^layouts: (.*)$/m).exec(text);
  if (!line) return { size: SMALL, how: 'old', why: '' };
  const made = /; active \S+: \S+ made at (\d+)x(\d+)/.exec(line[1]), off = /^session off \((.*?)\)(?:;|$)/.exec(line[1]);
  return made ? { size: [Number(made[1]), Number(made[2])], how: 'sizes', why: '' } : { size: SMALL, how: off ? 'off' : 'one', why: off ? off[1] : '' };
}

class PhoneMap {
  /* o: { log, live(): our window is on the cluster, drawn(): { at, there } when the drawing service last listed what is on
   * the cluster, and whether a picture of Maps on cluster was in it } */
  constructor(o) {
    this.o = o; this.busy = false; this.waiting = []; this.asked = -1e9; this.changed = -1e9;
    this.files = { status: { path: DIR + '/status.json', seen: '' }, probe: { path: DIR + '/probe.txt', seen: '' }, plan: { path: PLAN, seen: '' } };
    this.said = null; this.picture = pictureOf('layouts: '); this.plan = null; this.from = 0; this.size = null; this.told = ''; this.heard = 0; this.misses = 0;
  }

  /* reads what is new, at most about once a second. done, if given, is called in any case: with news or without, and never
   * while the files are still being read: the app's page would say at its start that Maps on cluster is not running */
  read(now, done) {
    if (this.busy) { if (done) this.waiting.push(done); return; }
    if (now - this.asked < 900) { if (done) done(); return; }
    this.busy = true; this.asked = now; if (done) this.waiting.push(done);
    this.file('status', (s) => { let v = null; try { v = JSON.parse(s); } catch (e) { /* not one of its files */ } this.said = v !== null && typeof v === 'object' ? v : null; this.changed = mono(); this.misses = 0; },
      () => this.file('probe', (s) => { this.picture = pictureOf(s || ''); },
        () => this.file('plan', (s) => { this.plan = s === null ? null : /^cp-layouts /m.test(s); },
          () => { this.busy = false; this.waiting.splice(0).forEach((f) => f()); })));
  }
  /* news gets the text of a file that was written since the last time, or null when it is gone */
  file(name, news, next) {
    const f = this.files[name];
    fs.stat(f.path, (e, st) => {
      const seen = e ? '' : [st.ino, st.size, st.mtime.getTime()].join();
      if (seen === f.seen) return next();
      if (e) { f.seen = ''; news(null); return next(); }
      fs.readFile(f.path, 'utf8', (e2, s) => { if (!e2) { f.seen = seen; news(s); } next(); });
    });
  }
  /* nothing new for a while although a map is said to show: time to ask the drawing service whether it still has one */
  quiet(now) { return this.said !== null && this.said.state === 'showing' && now - this.changed > 3000; }

  /* { there: Maps on cluster runs, showing: the map is there and its size is known, size, bmw, blocked } */
  now() {
    const now = mono(), d = this.o.drawn(), v = this.said, claims = v !== null && v.state === 'showing';
    if (d.at !== this.heard) { this.heard = d.at; this.misses = d.there || d.at <= this.changed ? 0 : this.misses + 1; }
    const there = v !== null && !(claims && this.misses > 1);                                     // stopped for good, and "showing" was its last word
    const p = this.picture;
    if (!there || !claims || !this.o.live()) { this.size = null; this.from = 0; } else if (same(p.size, FULL)) { this.size = FULL; this.from = 0; } else {
      if (!this.from) { this.from = now; this.size = null; }                                     // the phone may still be on its way to the full size
      if (now - this.from > (p.how === 'sizes' ? 4000 : 1500)) this.size = p.size;
    }
    const tell = this.size === null ? '' : this.size.join(' x ') + (this.from ? '. For ' + FULL.join(' x ') + ': ' + this.why() : '');
    if (tell !== this.told) { this.told = tell; if (tell) this.o.log.info('map: ' + tell); }
    return { there, showing: this.size !== null, size: this.size, bmw: there && !!v.bmw_route, blocked: there && v.turn_card_blocked ? String(v.turn_card_blocked) : '' };
  }

  /* why the picture is not in the full size, and what to do about it */
  why() {
    const p = this.picture;
    if (p.how === 'old') return '请在商店更新地图仪表盘显示';
    if (p.how === 'sizes') return '请重新连接手机';
    if (p.how === 'one' && this.plan === false) return '本车 CarPlay 不支持';
    return '请在商店设置中重启车机，再重新连接手机' + (p.why ? '。CarPlay 提示 ' + p.why : '');
  }
  /* for the app's page: [words, 0 good or 1 could be better] */
  words() { return this.from ? ['当前地图较小。要全屏显示，' + this.why(), 1] : ['正在全屏显示', 0]; }
}

module.exports = { PhoneMap, pictureOf, FULL, SMALL };

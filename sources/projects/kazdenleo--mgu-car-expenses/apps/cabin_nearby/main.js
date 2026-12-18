'use strict';
/**
 * Nearby — GPS facts & quiz for passengers (iDrive 7/8).
 * Local: thin region seeds. Online: Wikipedia geosearch.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const Parked = require('./kit/parked');
const { Position } = require('./position');
const { Feed } = require('./feed');
const { Speech } = require('./speech');

const PAGES = ['now', 'card', 'settings'];
const PAGE_TITLE = { now: "当前", card: "卡片", settings: "设置" };
const SET_ROWS = [
  { key: 'mode', title: "模式" },
  { key: 'radiusKm', title: "半径（公里）" },
  { key: 'online', title: "联网发送坐标" },
  { key: 'speech', title: "在线朗读（实验功能）" },
  { key: 'parkedOnly', title: "仅限驻车" },
  { key: 'demo', title: 'Demo GPS' },
];

function setPref(settings, log, key, value) {
  try { settings.set(key, value, 'user'); } catch (e) {
    try { settings.set(key, value); } catch (e2) {
      log.warn('settings.set: ' + (e2 && e2.message || e2));
    }
  }
}

function fmtDist(km) {
  if (km == null || !isFinite(km)) return '';
  if (km < 1) return Math.round(km * 1000) + " 米";
  return (Math.round(km * 10) / 10) + " 公里";
}

function wrapLines(text, maxLen, maxLines) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const lines = [];
  let rest = s;
  while (rest && lines.length < maxLines) {
    if (rest.length <= maxLen) { lines.push(rest); rest = ''; break; }
    let cut = rest.lastIndexOf(' ', maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    lines.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  if (rest && lines.length === maxLines) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.slice(0, Math.max(0, maxLen - 1)) + '…';
  }
  return lines;
}

mgu.run({
  async background(bg) {
    const pos = new Position({ signals: bg.signals, settings: bg.settings, log: bg.log });
    await pos.start();
    const feed = new Feed({ settings: bg.settings, log: bg.log, dataDir: bg.dataDir });
    let lastRefresh = 0;
    const maybe = function () {
      const p = pos.fix();
      if (!p) return;
      const now = Date.now();
      if (now - lastRefresh < 20000) return;
      lastRefresh = now;
      feed.refresh(p).catch(function (e) { bg.log.warn('feed: ' + e); });
    };
    pos.on('fix', maybe);
    maybe();
    setInterval(maybe, 45000);
    const speech = new Speech({ log: bg.log, dataDir: bg.dataDir, lang: 'zh-CN' });
    bg.log.info('cabin_nearby background');
    return { pos: pos, feed: feed, speech: speech };
  },

  async start(ctx) {
    const { ui, settings, log, signals: sig } = ctx;
    const guard = function (name, fn) {
      return function () {
        try { return fn.apply(this, arguments); } catch (e) {
          log.error('error in ' + name + ': ' + (e && e.stack || e));
        }
      };
    };

    let shared = ctx.background;
    if (!shared) {
      const pos = new Position({ signals: sig, settings: settings, log: log });
      await pos.start();
      const feed = new Feed({ settings: settings, log: log, dataDir: ctx.dataDir || null });
      const speech = new Speech({ log: log, dataDir: ctx.dataDir || null, lang: 'zh-CN' });
      shared = { pos: pos, feed: feed, speech: speech };
      feed.refresh(pos.fix()).catch(function () {});
    }
    const pos = shared.pos;
    const feed = shared.feed;
    const speech = shared.speech || new Speech({ log: log, dataDir: ctx.dataDir || null, lang: 'zh-CN' });
    const parked = Parked.watch(ctx, log);

    let page = 'now';
    let cardIdx = 0;
    let setIdx = 0;
    let flash = '';
    let flashAt = 0;
    let answered = null;
    let score = { ok: 0, bad: 0 };
    let lastSpokenIdx = -1;

    function say(msg) { flash = msg; flashAt = Date.now(); }

    function cards() { return feed.cards || []; }

    function curCard() {
      const list = cards();
      if (!list.length) return null;
      if (cardIdx < 0 || cardIdx >= list.length) cardIdx = 0;
      return list[cardIdx];
    }

    function blocked() {
      return settings.get('parkedOnly') === true && parked.moving();
    }

    function speechMode() {
      const v = settings.get('speech');
      if (v === 'tap' || v === 'auto') return v;
      return 'off';
    }

    function speakCurrent(why) {
      const mode = speechMode();
      if (mode === 'off') { say("朗读已关闭"); return; }
      const c = curCard();
      if (!c) { say("暂无卡片"); return; }
      say(why || "正在准备朗读…");
      speech.speakCard(c).then(function (r) {
        if (r && r.ok) say("正在朗读（" + (r.player || '?') + ')');
        else say((r && r.error) || "朗读失败");
      });
    }

    function maybeAutoSpeak() {
      if (speechMode() !== 'auto') return;
      if (page !== 'card') return;
      if (blocked()) return;
      if (cardIdx === lastSpokenIdx) return;
      lastSpokenIdx = cardIdx;
      speakCurrent("正在自动朗读…");
    }

    function nextCard() {
      const list = cards();
      if (!list.length) return;
      cardIdx = (cardIdx + 1) % list.length;
      answered = null;
      page = 'card';
      maybeAutoSpeak();
    }

    function cyclePage() {
      const i = PAGES.indexOf(page);
      page = PAGES[(i < 0 ? 0 : i + 1) % PAGES.length];
    }

    function doSelect() {
      if (page === 'settings') {
        setIdx = (setIdx + 1) % SET_ROWS.length;
        return;
      }
      if (page === 'card') {
        const c = curCard();
        if (c && c.kind === 'quiz' && answered == null) {
          // cycle highlight answer via Adj; Select moves selection
          if (c._pick == null) c._pick = 0;
          else c._pick = (c._pick + 1) % (c.answers || []).length;
          return;
        }
        nextCard();
        return;
      }
      page = 'card';
    }

    function doAdj() {
      if (page === 'settings') {
        const row = SET_ROWS[setIdx];
        if (row.key === 'mode') {
          const order = ['mix', 'facts', 'quiz'];
          const i = Math.max(0, order.indexOf(settings.get('mode')));
          setPref(settings, log, 'mode', order[(i + 1) % order.length]);
        } else if (row.key === 'radiusKm') {
          const steps = [3, 5, 8, 12, 20];
          const i = Math.max(0, steps.indexOf(Number(settings.get('radiusKm'))));
          setPref(settings, log, 'radiusKm', steps[(i + 1) % steps.length]);
        } else if (row.key === 'online') {
          setPref(settings, log, 'online', settings.get('online') === 'off' ? 'on' : 'off');
        } else if (row.key === 'speech') {
          const order = ['off', 'tap', 'auto'];
          const i = Math.max(0, order.indexOf(speechMode()));
          setPref(settings, log, 'speech', order[(i + 1) % order.length]);
        } else if (row.key === 'parkedOnly') {
          setPref(settings, log, 'parkedOnly', settings.get('parkedOnly') !== true);
        } else if (row.key === 'demo') {
          const order = ['auto', 'on', 'spb', 'off'];
          const i = Math.max(0, order.indexOf(settings.get('demo')));
          setPref(settings, log, 'demo', order[(i + 1) % order.length]);
        }
        feed.refresh(pos.fix()).catch(function () {});
        say("已更新");
        return;
      }
      if (page === 'card') {
        const c = curCard();
        if (c && c.kind === 'quiz' && answered == null) {
          if (c._pick == null) c._pick = 0;
          answered = c._pick;
          if (answered === c.ok) score.ok++; else score.bad++;
          say(answered === c.ok ? "正确" : "错误");
          return;
        }
        if (speechMode() !== 'off') {
          speakCurrent("正在准备朗读…");
          return;
        }
      }
      nextCard();
    }

    function doGo() {
      if (blocked()) { say("按设置在行驶时停用"); return; }
      if (page === 'settings') {
        doAdj();
        return;
      }
      if (page === 'card' && speechMode() !== 'off' && curCard()) {
        speakCurrent("正在准备朗读…");
        return;
      }
      const p = pos.fix();
      feed.refresh(p).then(function () {
        say(feed.status === 'online' ? "在线内容已更新" : (feed.status === 'local' ? "本地" : feedLabel()));
        page = 'card';
        cardIdx = 0;
        answered = null;
        lastSpokenIdx = -1;
        maybeAutoSpeak();
      }).catch(function (e) { say(String(e && e.message || e)); });
    }

    ui.onClick('BTN_PAGE', guard('page', cyclePage));
    ui.onClick('BTN_SELECT', guard('select', doSelect));
    ui.onClick('BTN_ADJ', guard('adj', doAdj));
    ui.onClick('BTN_GO', guard('go', doGo));
    ctx.onTab(guard('tab', function (i) {
      if (i >= 0 && i < PAGES.length) page = PAGES[i];
    }));

    function header(cv, t, title) {
      const tabs = PAGES.map(function (p) { return PAGE_TITLE[p]; });
      const idx = Math.max(0, PAGES.indexOf(page));
      G.frame(cv, t, tabs, idx, flash && Date.now() - flashAt < 2500 ? [{ text: flash }] : []);
      cv.text(title, 40, 100, 28, t.dim || t.text, { font: 'label' });
    }

    function feedLabel() {
      const names = { idle: '等待中', no_pos: '未定位', cache: '本地缓存', loading: '正在加载', local: '本地', offline: '离线', online: '在线' };
      return names[feed.status] || '暂无数据';
    }

    function drawNow(cv, t) {
      header(cv, t, "定位与内容");
      const p = pos.fix();
      if (!p) {
        cv.text("尚未获取 GPS 定位", 800, 220, 40, t.warn || t.text, { align: 'center', font: 'bold' });
        cv.text("请在设置中开启模拟定位或等待导航定位", 800, 290, 24, t.dim || t.text, { align: 'center', font: 'label' });
      } else {
        cv.text(p.label || ('GPS · ' + (p.source || '')), 800, 180, 36, t.text, { align: 'center', font: 'bold' });
        // privacy: show rounded coords only
        cv.text(p.lat.toFixed(2) + '°, ' + p.lon.toFixed(2) + '°', 800, 240, 28, t.dim || t.text, { align: 'center', font: 'num' });
        cv.text("卡片数 " + cards().length + '   ·   ' + feedLabel()
          + (feed.error ? ('   ·   ' + feed.error) : ''), 800, 310, 24, t.text, { align: 'center', font: 'label' });
        cv.text("答题成绩 " + score.ok + " 正确 / " + score.bad + " 错误", 800, 370, 24, t.dim || t.text, { align: 'center', font: 'label' });
      }
      if (blocked()) {
        cv.text("仅限驻车模式下，行驶时不能答题", 800, 440, 22, t.warn || t.dim, { align: 'center', font: 'label' });
      } else {
        cv.text("下一步刷新，卡片切换内容", 800, 440, 22, t.dim || t.text, { align: 'center', font: 'label' });
      }
    }

    function drawCard(cv, t) {
      header(cv, t, "附近见闻");
      if (blocked()) {
        cv.text("已设置行驶时停用", 800, 260, 36, t.warn || t.text, { align: 'center', font: 'bold' });
        return;
      }
      const c = curCard();
      if (!c) {
        cv.text("暂无内容", 800, 240, 40, t.text, { align: 'center', font: 'bold' });
        cv.text("按下一步查找附近的在线或本地内容", 800, 310, 24, t.dim || t.text, { align: 'center', font: 'label' });
        return;
      }
      const badge = (c.kind === 'quiz' ? "问题" : "知识")
        + (c.source === 'wiki' ? " · 维基百科" : (c.source === 'local' ? " · 本地" : ''))
        + (c.distKm != null ? (' · ' + fmtDist(c.distKm)) : '');
      cv.text(badge, 800, 145, 22, t.dim || t.text, { align: 'center', font: 'label' });
      cv.text(c.title || '', 800, 190, 36, t.text, { align: 'center', font: 'bold' });

      if (c.kind === 'quiz') {
        cv.text(c.text || '', 800, 245, 26, t.text, { align: 'center', font: 'label' });
        const pick = c._pick == null ? 0 : c._pick;
        for (let i = 0; i < (c.answers || []).length; i++) {
          const y = 300 + i * 42;
          const on = i === pick;
          if (on) cv.fillRect(200, y - 28, 1200, 40, 'rgba(255,255,255,0.08)');
          let col = t.text;
          if (answered != null) {
            if (i === c.ok) col = t.ok || t.text;
            else if (i === answered) col = t.danger || t.warn || t.text;
          }
          cv.text((i + 1) + '.  ' + c.answers[i], 240, y, 26, col, { font: on ? 'bold' : 'label' });
        }
        if (answered != null && c.why) {
          cv.text(c.why, 800, 490, 20, t.dim || t.text, { align: 'center', font: 'label' });
        } else {
          cv.text("按选择切换选项，编辑提交答案"
            + (speechMode() !== 'off' ? " · 下一步朗读" : ''), 800, 500, 20, t.dim || t.text, { align: 'center', font: 'label' });
        }
      } else {
        const lines = wrapLines(c.text, 50, 6);
        for (let i = 0; i < lines.length; i++) {
          cv.text(lines[i], 800, 250 + i * 36, 26, t.text, { align: 'center', font: 'label' });
        }
        const hint = speechMode() === 'off'
          ? ((cardIdx + 1) + ' / ' + cards().length + "  ·  选择下一张")
          : ((cardIdx + 1) + ' / ' + cards().length + "  ·  编辑或下一步朗读，选择下一张");
        cv.text(hint, 800, 500, 20, t.dim || t.text, { align: 'center', font: 'label' });
      }
    }

    function drawSettings(cv, t) {
      header(cv, t, "设置");
      for (let i = 0; i < SET_ROWS.length; i++) {
        const y = 160 + i * 48;
        const row = SET_ROWS[i];
        if (i === setIdx) cv.fillRect(80, y - 26, 1440, 44, 'rgba(255,255,255,0.08)');
        let val = settings.get(row.key);
        if (row.key === 'mode') val = { mix: '知识和问答', facts: '仅知识', quiz: '仅问答' }[val] || val;
        if (row.key === 'online') val = val === 'on' ? '已开启' : '仅本地';
        if (row.key === 'demo') val = { auto: '自动', on: '莫斯科', spb: '圣彼得堡', off: '关闭' }[val] || val;
        if (row.key === 'parkedOnly') val = val === true ? "是" : "否";
        if (row.key === 'speech') {
          val = speechMode() === 'auto' ? "自动" : (speechMode() === 'tap' ? "按键朗读" : "关闭");
        }
        cv.text(row.title, 120, y, 26, t.text, { font: 'label' });
        cv.text(String(val), 1480, y, 26, t.ok || t.dim, { align: 'right', font: 'bold' });
      }
      cv.text("在线朗读需向语音服务发送文字，并需要车机播放器", 800, 470, 20, t.warn || t.dim, { align: 'center', font: 'label' });
      cv.text("选择一项，按编辑或下一步更改", 800, 505, 20, t.dim || t.text, { align: 'center', font: 'label' });
    }

    ctx.loop('MAIN', 6, guard('draw', async function () {
      const t = ctx.theme();
      const cv = ctx.canvas(1600, 520).clear(t.bg);
      if (page === 'now') drawNow(cv, t);
      else if (page === 'card') drawCard(cv, t);
      else drawSettings(cv, t);
      await ui.image('MAIN_GFX', cv);
    }));

    log.info('cabin_nearby started v0.1.1');
  },
});

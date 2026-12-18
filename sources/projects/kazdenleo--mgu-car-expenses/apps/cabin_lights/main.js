'use strict';
/**
 * Cabin lights — BMW ambient for iDrive 7/8.
 * OEM colour slots + LIN overlays (turn glow / door red / hazard red).
 * No exterior strobe.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const AmbientMod = require('./ambient');
const { startFx } = require('./fx');

const PAGES = ['now', 'mode', 'slots', 'fx', 'safety'];
const PAGE_TITLE = {
  now: "当前",
  mode: "模式",
  slots: "配色",
  fx: "灯效",
  safety: "安全说明",
};
const APP_MODES = [
  { id: 'off', title: "关闭（原车）" },
  { id: 'manual', title: "手动选色" },
  { id: 'drive', title: "按驾驶模式" },
  { id: 'rpm', title: "按转速" },
];
const FX_TOGGLES = [
  { key: 'turnGlow', title: "转向时亮绿灯" },
  { key: 'doorRed', title: "开门时红灯闪烁" },
  { key: 'hazardRed', title: "双闪时红色脉冲" },
  { key: 'blinkBoth', title: "两条车门灯带同时闪烁" },
  { key: 'footwellDoor', title: "开门时脚部亮白灯" },
];

function setPref(settings, log, key, value) {
  try { settings.set(key, value, 'user'); } catch (e) {
    try { settings.set(key, value); } catch (e2) {
      log.warn('settings.set: ' + (e2 && e2.message || e2));
    }
  }
}

mgu.run({
  async background(bg) {
    const amb = new AmbientMod.Ambient({
      settings: bg.settings,
      signals: bg.signals,
      log: bg.log,
    });
    await amb.start();
    amb.applyMode();

    const fx = await startFx(bg);

    let lastRpm = 0;
    bg.signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
      statusEngineSpeed2: function (v) {
        const raw = v && v.actualValueRPMEngineCrankshaft;
        if (raw == null || raw === 65535) return;
        const rpm = raw * 0.25;
        const use = rpm < 400 ? 0 : rpm;
        lastRpm = use;
        if (bg.settings.get('mode') === 'rpm') amb.setRpmSlot(use);
      },
    }, bg.log).catch(function (e) { bg.log.warn('rpm bg: ' + e); });

    bg.onPanic(function (on) {
      amb.hold(on);
      if (fx && fx.hold) fx.hold(on);
      if (!on) amb.applyMode();
    });

    bg.log.info('cabin_lights background: OEM ambient + LIN fx');
    return { amb: amb, fx: fx, getRpm: function () { return lastRpm; } };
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
      const amb = new AmbientMod.Ambient({ settings: settings, signals: sig, log: log });
      await amb.start();
      const fx = await startFx({ settings: settings, signals: sig, log: log, dataDir: null });
      shared = { amb: amb, fx: fx, getRpm: function () { return 0; } };
      amb.applyMode();
    }
    const amb = shared.amb;
    const fx = shared.fx || {};

    let page = 'now';
    let modeIdx = 0;
    let slotIdx = Math.max(0, (Number(settings.get('manualSlot')) || 1) - 1);
    let fxIdx = 0;
    let flash = '';
    let flashAt = 0;
    let tick = 0;
    let demoRpm = 800;

    for (let i = 0; i < APP_MODES.length; i++) {
      if (APP_MODES[i].id === (settings.get('mode') || 'off')) { modeIdx = i; break; }
    }

    function say(msg) { flash = msg; flashAt = Date.now(); }

    function pageList() { return PAGES.slice(); }

    function cyclePage() {
      const list = pageList();
      let i = list.indexOf(page);
      if (i < 0) i = 0;
      page = list[(i + 1) % list.length];
    }

    function applyAppMode(id) {
      setPref(settings, log, 'mode', id);
      amb.applyMode();
      say(APP_MODES.filter(function (m) { return m.id === id; })[0].title);
    }

    function toggleFx(key) {
      const next = settings.get(key) !== true;
      setPref(settings, log, key, next);
      say((FX_TOGGLES.filter(function (t) { return t.key === key; })[0] || { title: key }).title
        + ': ' + (next ? "开启" : "关闭"));
    }

    ctx.onPanic(guard('panic', function (on) {
      amb.hold(on);
      if (fx && fx.hold) fx.hold(on);
      say(on ? "已停止全部灯效，恢复车辆控制" : "已解除全部停止状态");
      if (!on) amb.applyMode();
    }));

    function doSelect() {
      if (page === 'mode') {
        modeIdx = (modeIdx + 1) % APP_MODES.length;
      } else if (page === 'slots') {
        slotIdx = (slotIdx + 1) % AmbientMod.SLOTS;
      } else if (page === 'fx') {
        fxIdx = (fxIdx + 1) % FX_TOGGLES.length;
      } else if (page === 'now') {
        modeIdx = (modeIdx + 1) % APP_MODES.length;
        applyAppMode(APP_MODES[modeIdx].id);
      }
    }

    function doAdj() {
      if (page === 'mode' || page === 'now') {
        applyAppMode(APP_MODES[modeIdx].id);
        return;
      }
      if (page === 'slots') {
        const n = slotIdx + 1;
        setPref(settings, log, 'manualSlot', n);
        setPref(settings, log, 'mode', 'manual');
        for (let i = 0; i < APP_MODES.length; i++) {
          if (APP_MODES[i].id === 'manual') modeIdx = i;
        }
        amb.setSlot(n);
        say("BMW 色号 #" + n);
        return;
      }
      if (page === 'fx') {
        toggleFx(FX_TOGGLES[fxIdx].key);
        return;
      }
      if (page === 'safety') {
        setPref(settings, log, 'restore', settings.get('restore') === 'off' ? 'on' : 'off');
        say("恢复原色 " + (settings.get('restore') === 'off' ? "关闭" : "开启"));
      }
    }

    function doGo() {
      if (page === 'mode') {
        applyAppMode(APP_MODES[modeIdx].id);
        return;
      }
      if (page === 'slots') {
        doAdj();
        return;
      }
      if (page === 'fx') {
        toggleFx(FX_TOGGLES[fxIdx].key);
        return;
      }
      if (page === 'now' || page === 'safety') {
        setPref(settings, log, 'mode', 'off');
        modeIdx = 0;
        amb.applyMode();
        say("原车氛围灯");
      }
    }

    ui.onClick('BTN_PAGE', guard('page', cyclePage));
    ui.onClick('BTN_SELECT', guard('select', doSelect));
    ui.onClick('BTN_ADJ', guard('adj', doAdj));
    ui.onClick('BTN_GO', guard('go', doGo));
    ctx.onTab(guard('tab', function (i) {
      const list = pageList();
      if (i >= 0 && i < list.length) page = list[i];
    }));

    function header(cv, t, title) {
      const tabs = pageList().map(function (p) { return PAGE_TITLE[p]; });
      const idx = Math.max(0, pageList().indexOf(page));
      G.frame(cv, t, tabs, idx, flash && Date.now() - flashAt < 2500 ? [{ text: flash }] : []);
      cv.text(title, 40, 100, 28, t.dim || t.text, { font: 'label' });
    }

    function liveRpm() {
      if (settings.get('demo') === 'on') return demoRpm;
      return shared.getRpm() || 0;
    }

    function fxStatusLine() {
      if (!fx || !fx.ready) return "LIN 诊断不可用或尚未就绪";
      const n = fx.count || 0;
      if (!n) return "LIN 正在查找模块…";
      return 'LIN: ' + n + " 盏灯" + (fx.blind ? ' (blind)' : '')
        + (fx.away ? ' · parked' : '');
    }

    function drawNow(cv, t) {
      header(cv, t, "状态");
      const mode = settings.get('mode') || 'off';
      const slot = amb.slot();
      const drive = amb.mode();
      const rpm = liveRpm();
      cv.text(APP_MODES.filter(function (m) { return m.id === mode; })[0].title, 800, 170, 44, t.text, { align: 'center', font: 'bold' });
      cv.text("BMW 色号  " + (slot != null ? ('#' + slot) : '—')
        + (amb.own() != null ? ("   ·  自选 #" + amb.own()) : ''), 800, 235, 28, t.dim || t.text, { align: 'center', font: 'label' });
      cv.text("驾驶模式  " + (drive || '—')
        + "     转速  " + (rpm ? Math.round(rpm) : '—'), 800, 290, 28, t.text, { align: 'center', font: 'label' });
      cv.text(fxStatusLine(), 800, 345, 24, t.dim || t.text, { align: 'center', font: 'label' });
      const fxOn = [];
      if (settings.get('turnGlow') === true) fxOn.push("转向");
      if (settings.get('doorRed') === true) fxOn.push("车门");
      if (settings.get('hazardRed') === true) fxOn.push("双闪");
      cv.text(fxOn.length ? ("灯效 " + fxOn.join(', ')) : "LIN 灯效已关闭，请查看灯效页", 800, 395, 22,
        fxOn.length ? (t.ok || t.dim) : (t.warn || t.dim), { align: 'center', font: 'label' });
      if (!amb.available) {
        cv.text("ComfortFunctionIuK 未响应，原车颜色可能无法更改", 800, 450, 20, t.warn || t.dim, { align: 'center', font: 'label' });
      }
      cv.text("选择模式，编辑应用，操作关闭", 800, 500, 20, t.dim || t.text, { align: 'center', font: 'label' });
    }

    function drawMode(cv, t) {
      header(cv, t, "应用模式");
      for (let i = 0; i < APP_MODES.length; i++) {
        const y = 160 + i * 70;
        if (i === modeIdx) cv.fillRect(80, y - 30, 1440, 58, 'rgba(255,255,255,0.08)');
        cv.text(APP_MODES[i].title, 120, y, 32, t.text, { font: 'bold' });
        if (APP_MODES[i].id === (settings.get('mode') || 'off')) {
          cv.text("已启用", 1480, y, 24, t.ok || t.dim, { align: 'right', font: 'label' });
        }
      }
      cv.text("选择一项，按编辑或操作开启", 800, 500, 20, t.dim || t.text, { align: 'center', font: 'label' });
    }

    function drawSlots(cv, t) {
      header(cv, t, "BMW 菜单颜色（1 至 12）");
      const cur = amb.slot();
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          const n = row * 4 + col + 1;
          const x = 200 + col * 320;
          const y = 170 + row * 90;
          const on = (n - 1) === slotIdx;
          if (on) cv.fillRect(x - 20, y - 36, 280, 70, 'rgba(255,255,255,0.10)');
          cv.text('#' + n, x + 100, y, 36, t.text, { align: 'center', font: 'num' });
          if (cur === n) cv.text("当前", x + 100, y + 28, 18, t.ok || t.dim, { align: 'center', font: 'label' });
        }
      }
      cv.text("选择色号，按编辑设为手动颜色", 800, 500, 20, t.dim || t.text, { align: 'center', font: 'label' });
    }

    function drawFx(cv, t) {
      header(cv, t, "LIN 动画（BDC）");
      cv.text(fxStatusLine(), 800, 140, 22, t.dim || t.text, { align: 'center', font: 'label' });
      for (let i = 0; i < FX_TOGGLES.length; i++) {
        const y = 185 + i * 52;
        if (i === fxIdx) cv.fillRect(80, y - 26, 1440, 48, 'rgba(255,255,255,0.08)');
        const on = settings.get(FX_TOGGLES[i].key) === true;
        cv.text(FX_TOGGLES[i].title, 120, y, 26, t.text, { font: 'label' });
        cv.text(on ? "开启" : "关闭", 1480, y, 24, on ? (t.ok || t.text) : (t.dim || t.text), { align: 'right', font: 'bold' });
      }
      cv.text("不含大灯频闪，请勿与 Ambient Config 同时运行", 800, 470, 20, t.warn || t.dim, { align: 'center', font: 'label' });
      cv.text("选择一项，按编辑或操作切换开关", 800, 505, 20, t.dim || t.text, { align: 'center', font: 'label' });
    }

    function drawSafety(cv, t) {
      header(cv, t, "安全说明");
      const lines = [
        "• 仅选用 BMW 菜单中的 FARBAUSWAHL_1 至 12 色号",
        "• 转向、车门及双闪灯效会写入 BDC LIN，与 Ambient Config 相同",
        "• 不含大灯频闪及灯光秀",
        "• 离车上锁后关闭灯效，让车辆进入休眠",
        "• 启用恢复原色后，停止全部灯效或关闭应用会恢复原色",
        "• 同一 LIN 总线请勿同时使用 Ambient Config 或 Iterio Comfort",
      ];
      for (let i = 0; i < lines.length; i++) {
        cv.text(lines[i], 80, 155 + i * 40, 22, t.text, { font: 'label' });
      }
      cv.text("恢复原色 " + (settings.get('restore') === 'off' ? "关闭" : "开启")
        + "  ·  按编辑切换", 800, 480, 22, t.dim || t.text, { align: 'center', font: 'label' });
    }

    ctx.loop('MAIN', 8, guard('draw', async function () {
      tick++;
      if (settings.get('demo') === 'on') {
        demoRpm = 800 + Math.round((Math.sin(tick / 20) * 0.5 + 0.5) * 5000);
        if ((settings.get('mode') || 'off') === 'rpm') amb.setRpmSlot(demoRpm);
      }
      const t = ctx.theme();
      const cv = ctx.canvas(1600, 520).clear(t.bg);
      if (page === 'now') drawNow(cv, t);
      else if (page === 'mode') drawMode(cv, t);
      else if (page === 'slots') drawSlots(cv, t);
      else if (page === 'fx') drawFx(cv, t);
      else drawSafety(cv, t);
      await ui.image('MAIN_GFX', cv);
    }));

    log.info('cabin_lights started v0.2.0 OEM + LIN fx');
  },
});

'use strict';

/**
 * **OAP 启动协议**用例（2026-12-16 加）。返回 Promise，由 tools/app/run-tests.js 依次 await。
 *
 * 为什么必须有一条：车机上装好 app 后点磁贴**一直显示"应用加载中"，永远打不开** ✗。
 * 根因不在界面、也不在打包，而在**应用从来没走 OAP 的启动协议**：
 *   ① 入口模块只 `module.exports = 类`，没有 `new` + `start()`（链接器只保证"入口模块体被执行"）；
 *   ② 覆写了 SDK 的 `start()` ⇒ 即使被调用也拿不到 SDK 那侧的启动；
 *   ③ 从不调 `this.initialized()` / `registerActive()` / `mapEntryState()`。
 * kit 的注释把后果写得很直白：**"MainApp shows 'loading app' until initialized() is called"**、
 * 状态通道就绪不上报 ACTIVE 则 **"MainApp stops the app right after start"**
 * （见 `src/idrive7-apps/kit/runtime/mgu.js`）。
 *
 * 而当时**离线门禁全绿**：`app-link-dryrun` 只断言"链得出来"、替身是个连 `start` 都没有的裸
 * EventEmitter ⇒ 又是"**干跑覆盖谁，就只能证明谁**" ✗。这条用例 + 执行型链接干跑就是补这个洞。
 *
 * 断言的判据是**调用序列**（替身把每次生命周期调用记下来）：
 *   start → initialized → （前台时 registerActive 必须早于 initialized）→ mapEntryState → ENABLED
 * 以及"我们的初始化抛错时，initialized() 仍必须被调用"（否则界面又变回"加载中" ✗）。
 */
var path = require('path');
var fs = require('fs');
var net = require('net');

var APP_SRC = path.join(__dirname, '..', 'src', 'app.js');
var APP_DIR = path.join(__dirname, '..');
var OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
var rendererModule = require('../src/renderer.js');

var APPLICATION = JSON.parse(fs.readFileSync(
  path.join(APP_DIR, 'package', 'rhmiData', 'application.json'), 'utf8'));
var ENTRY_UUID = APPLICATION.application.entryPoints[0].uuid;

/** 一个够用的假 RhmiApplication（上游同形：getByName + mapEntryState）。 */
function makeRhmi(recorder) {
  var state = { name: 'hicar7Main' };
  return {
    getByName: function (name) { return name === 'hicar7Main' ? state : null; },
    mapEntryState: function (uuid, st) {
      recorder.push('mapEntryState:' + uuid + ':' + (st && st.name));
      return Promise.resolve();
    }
  };
}

/** 加载**全新**的 app.js（清掉 require 缓存，让入口里那段自启动重新执行一次）。 */
function freshApp() {
  delete require.cache[require.resolve(APP_SRC)];
  return require(APP_SRC);
}

/** 排空 microtask 与下一轮 tick（替身在 setImmediate 里发事件）。 */
function settle() {
  return new Promise(function (resolve) {
    setImmediate(function () { setImmediate(resolve); });
  });
}

module.exports = function (t) {
  var realConnect = net.connect;
  var realRenderer = rendererModule.Renderer;

  function withFakeSockets(fn) {
    /* 应用会连 /run/hicar7-recv/*.sock；给假 socket（与 app_link.test.js 同一套办法） */
    net.connect = function (p) {
      return {
        path: p, handlers: {},
        on: function (n, f) { (this.handlers[n] = this.handlers[n] || []).push(f); return this; },
        write: function () { return true; },
        end: function () { }
      };
    };
    try { return fn(); } finally { net.connect = realConnect; }
  }

  /* ── 1) 自启动：只 require 就该跑起来（车机上"入口模块体被执行"是唯一保证）─────── */
  function caseAutostart() {
    OnlineApp.reset();
    OnlineApp.activate({ rhmiApplication: makeRhmi([]) });
    return withFakeSockets(function () {
      freshApp();
      return settle().then(settle).then(function () {
        var calls = OnlineApp.calls();
        t.ok(calls.indexOf('start') >= 0,
          '入口模块被 require 时**自启动**（调了 SDK 的 start；只导出类 = 车上永远打不开）');
        t.ok(calls.indexOf('initialized') >= 0,
          '走完协议：调了 this.initialized()（车机上"应用加载中"消失的条件）');
        t.ok(calls.indexOf('registerActive') >= 0,
          '上报了 ACTIVE（否则 MainApp 会在启动后很快把它停掉）');
        var iActive = calls.indexOf('registerActive');
        var iInit = calls.indexOf('initialized');
        t.ok(iActive >= 0 && iInit >= 0 && iActive < iInit,
          '顺序正确：registerActive() 早于 initialized()（与上游一致）');
      });
    });
  }

  /* ── 2) 磁贴入口 → 界面状态（磁贴点了能打开就靠这一步）────────────────────── */
  function caseEntryPoint() {
    OnlineApp.reset();
    var rec = [];
    OnlineApp.activate({ rhmiApplication: makeRhmi(rec) });
    return withFakeSockets(function () {
      freshApp();
      return settle().then(settle).then(function () {
        var want = 'mapEntryState:' + ENTRY_UUID + ':hicar7Main';
        t.ok(rec.indexOf(want) >= 0,
          '把入口点 uuid 映射到界面状态 hicar7Main（' + ENTRY_UUID + '）');
        t.ok(OnlineApp.calls().indexOf('setAvailability:ENABLED') >= 0,
          '入口点置 ENABLED（否则磁贴点了打不开）');
      });
    });
  }

  /* ── 3) 我们的初始化抛错时，initialized() **仍然**要被调用（防"加载中"复发）───── */
  function caseInitFailure() {
    OnlineApp.reset();
    OnlineApp.activate({ rhmiApplication: makeRhmi([]) });
    rendererModule.Renderer = function () { throw new Error('boom（故意的）'); };
    return withFakeSockets(function () {
      freshApp();
      return settle().then(settle).then(function () {
        t.ok(OnlineApp.calls().indexOf('initialized') >= 0,
          '渲染器构造抛错时，initialized() 仍被调用（界面不会卡在"加载中"）');
      });
    }).then(function () {
      rendererModule.Renderer = realRenderer;
    }, function (e) {
      rendererModule.Renderer = realRenderer;
      throw e;
    });
  }

  /* ── 4) 反面对照：sdk 没有 start() 时什么都不发生 ─────────────────────────────
   * 把"入口缺自启动"的后果钉成可复现的事实（这条曾经就是车上的真实状态 ✗）。 */
  function caseNoSdkStart() {
    OnlineApp.reset();
    var realStart = OnlineApp.prototype.start;
    delete OnlineApp.prototype.start;
    return withFakeSockets(function () {
      try {
        freshApp();
      } finally {
        OnlineApp.prototype.start = realStart;
      }
      return settle().then(settle).then(function () {
        t.eq(OnlineApp.calls().indexOf('initialized'), -1,
          'sdk 没有 start() 时什么都不会发生（"只导出类"在车机上的后果：一直是"加载中"）');
      });
    });
  }

  /* ── 5) shutdown 收尾：destroyBundles 一次 + 走退出路径（退出被抽成可替换的方法）── */
  function caseShutdown() {
    OnlineApp.reset();
    OnlineApp.activate({ rhmiApplication: makeRhmi([]) });
    return withFakeSockets(function () {
      freshApp();
      return settle().then(settle).then(function () {
        var before = OnlineApp.state.destroyBundlesCalls;
        t.eq(before, 0, '自启动之后、shutdown 之前：一次都没拆过 bundle');
        var App = freshApp();
        var inst = new App();
        inst.log = { info: function () {}, warn: function () {}, error: function () {} };
        inst.attach();
        inst.connectControl = function () {};
        var exits = 0;
        inst.exitProcess = function () { exits += 1; };
        inst.onShutdown('test');
        t.eq(inst.shutdownDone, true, 'shutdown 收尾已执行');
        inst.onShutdown('test2');
        t.eq(OnlineApp.state.destroyBundlesCalls, before + 1, 'shutdown 调了 destroyBundles（且只有一次）');
        t.eq(exits, 1, '退出走 exitProcess()，且 shutdown 重复触发不会再走一次');
      });
    });
  }

  var cases = [caseAutostart, caseEntryPoint, caseInitFailure, caseNoSdkStart, caseShutdown];
  var chain = Promise.resolve();
  cases.forEach(function (c) {
    chain = chain.then(c).then(function () { OnlineApp.reset(); });
  });
  return chain;
};

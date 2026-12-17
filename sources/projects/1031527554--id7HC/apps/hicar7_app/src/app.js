/**
 * hicar7_app — HiCar on iDrive 7（应用壳）
 *
 * 职责：连接页/连接码/设置的界面，把画面交给 mgu-render 的视频通道，把触摸与旋钮回传给
 * 原生服务 hicar7-recv（后者负责协议、解码与写帧）。
 *
 * ⚠️ **OAP 的启动协议（2026-12-16 修；此前没做 ⇒ 车上"应用一直加载中" ✗）**：
 *   链接器只保证**入口模块体被执行**（`oap_link.js` 末尾 `PRELUDE({…},{},[10000])`），
 *   所以"实例化 + start()"必须由应用自己写；而在车机上，**MainApp 在 `initialized()` 被调用之前
 *   一直显示"应用加载中"**，且**状态通道就绪后不上报 ACTIVE 会被立刻停掉**
 *   （两句都写在 `src/idrive7-apps/kit/runtime/mgu.js` 的注释里）。
 *   上游两个真实应用都是同一形态：入口末尾 `new X()` + `X.start()`，且**从不覆写** `start`，
 *   而在 `initialized` 事件里做初始化、`registerActive()`、入口点映射
 *   （`src/mgu-store/apps/robertn_store/src/store.js:1947`、
 *    `src/idrive-apps/apps/robertn_waze_cluster/src/robertn_waze_cluster.js:703`）。
 *
 * 车机上是 Node 8.16.2：不能用可选链、??、BigInt、catch 无绑定 等。
 * 本模块由车机在安装时与 donor 的 oap-sdk 模块链成 javascript/app.js。
 */
'use strict';

/* 起网受阻时服务给的短 ASCII 码（屏幕只能画 ASCII）。只用来判断"要不要撤掉屏上这条提示"；
   详细的中文原因在服务日志里。取值与 native 侧 net/wifi_radio_guard.h 保持一致。 */
var WIFI_CODES = ['WIFI IFACE', 'WIFI BUSY', 'WIFI SUBNET', 'WIFI CONFIG', 'WIFI FAILED'];

var net = require('net');
var OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
var logging = require('oap-sdk/src/logging/logging');

var st = require('./state.js');
var protocol = require('./protocol.js');
var rendererModule = require('./renderer.js');
var logDisplay = require('./log_display.js');

var ALIVE_TICK_MS = 250;
var RECONNECT_MS = 3000;

/* 前台启动的 start reason（与上游逐字相同：waze_cluster.js:206-207 / store.js:451-452）。
   前台启动要在 initialized() 之前先 registerActive()，否则 MainApp 可能在启动后立刻把它停掉。 */
var FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];

/* 界面状态名 —— 必须与 tools/gen_rhmi.js 的 STATE_NAME 及 uiDescription.json 里的容器名一致
   （两边都写死同一个字符串，由 test_rhmi 与 app_lifecycle 用例守着）。 */
var STATE_NAME = 'hicar7Main';


/* ---- "查看日志"浮层（左上角长按 2 秒开关）---- */
var LOG_HOLD_MS = 2000;        /* 长按多久算"长按" */
var LOG_POLL_MS = 1000;        /* 浮层打开期间向服务要日志的间隔 */
var LOG_FETCH_MAX = 200;       /* 每次最多要多少条（契约里的 max 字段） */
var LOG_LINE_MAX = 400;        /* 单条日志最长保留多少字符（超长截断，不抛） */
var LOG_RING_MAX = 256;        /* 应用侧环形数组容量（最多留 256 行） */
var LOG_HOTSPOT = 0.18;        /* 左上角热点：屏幕宽/高的 18% */
var LOG_SCROLL_STEP_PX = 40;   /* 滑动多少像素滚一行 */
var LOG_BOX = 0.95;            /* 浮层占屏幕的比例（与 renderer.logOp 的 95% 一致） */

/* 状态提示文案：**默认简体中文** ✓（字模见 tools/app/gen-cjk-glyphs.py，来源是开源字体 ✓）。
   改这里之后要重跑字模生成器，否则用例会红（app_cjk_font.test.js ✓）。
   注意：**同一行不要混 ASCII 与中文** —— 两种字模高度不同，混排会抛（见 text_display.js ✓）。
   服务给的短码（WIFI_* 等）仍是 ASCII ✓，单独一行显示 ✓。 */
var ZH = require('./strings.zh.js');
var STATUS_TEXT = {
  connecting: ZH.connecting,
  idle: ZH.idle,
  stopped: ZH.stopped
};
var STATUS_RECEIVER_DOWN = ZH.receiver_down;
/* 服务在跑、但还没有手机连上——`--relisten` 下这是常态（服务一直监听等下一台手机）。
   没有这个文案时，用户会分不清"服务没起来"和"在等手机"。 */
var STATUS_WAITING = ZH.waiting;

/* 事件的字段可能来自任何错误的实现或中间环节：宁可少做一点，也绝不把垃圾交给渲染器或状态机。 */
var PIN_PATTERN = /^[0-9]{4,8}$/;

/** 只有有限正数才认；其余（undefined/NaN/字符串/负数/0）一律当"没有"。 */
function positiveNumber(value) {
  var n = Number(value);
  return isFinite(n) && n > 0 ? n : 0;
}

/** 只有有限整数才认，否则用 fallback。 */
function finiteInteger(value, fallback) {
  var n = Number(value);
  return isFinite(n) && n === Math.floor(n) ? n : fallback;
}

/* ⚠️ **继承形态必须是 `class … extends OnlineApp`，不能用 `OnlineApp.call(this)`** ✗：
   真 SDK 的 `OnlineApp` 到底是 ES5 function 还是 ES6 class，**离线无法判定**（它不在任何包里 ——
   `oap_link` / donor 在**车上**把它链进来；可读的两份上游应用与 13 个真机第三方应用里，
   `class OnlineApp` / `function OnlineApp` 的声明次数都是 **0**）。
   但两种形态下 **`extends` 都成立**，而 `OnlineApp.call(this)` **只在父类是 ES5 function 时成立** ——
   若父类是 ES6 class，构造期直接抛 `Class constructor cannot be invoked without 'new'` ⇒
   表现就是磁贴一直"应用加载中" ✗。证据：**13 个真机第三方应用全部是 `extends OnlineApp`（13/13）、
   `.call(this)` 0 次**；上游两份可读应用（`store.js:228`、`robertn_waze_cluster.js:134`）也是 `class … extends`。
   ⇒ 单边赌注不划算：`extends` 赢了没坏处、输了不至于起不来。静态断言见 tools/app/run-tests.js ✓。 */
class HiCar7App extends OnlineApp {
  constructor() {
    super();
    /* ⚠️ 拼写必须与真 SDK 一致：**`getSDKLogger()`**（无参），不是 `getLogger('XXXX')` ✗。
       `HICR` 那个 4 字符 tag 的正确位置是 `package.json` 的 `oapAppSettings.loggingId`（唯一真值）。
       依据：上游 store/waze/两份 kit 全用 `logging.getSDKLogger()`；13 个真实车机 bundle 里
       `getSDKLogger(` 出现 13 次、`getLogger(` 0 次。用错名字会在**构造期**就抛 ⇒ 应用根本起不来 ✗。 */
    this.log = logging.getSDKLogger();
    this.conn = new st.ConnectionState();
    this.renderer = null;
    this.control = null;
    this.events = null;
    this.receiverStatus = null;
    this.aliveTimer = null;
    this.reconnectTimer = null;
    this.lastAliveAt = 0;
    /* 查看日志浮层：环形数组 + 开关 + 滚动窗口 + 1 秒轮询 */
    this.logLines = [];
    this.logOpen = false;
    this.logScroll = 0;          /* 从最新一行往回滚了多少行（0 = 停在新日志）*/
    this.logTimer = null;        /* 拉日志的定时器 */
    this.logMeta = { seen: false, count: 0, capacity: 0, evicted: 0 };
    this.logHold = null;         /* 左上角长按的候选（down 时记时间，up/cancel 取消）*/
    this.logDrag = null;         /* 浮层打开时的滑动状态 */
    this.logDrawnSig = null;     /* 已上传位图的签名（没变就不重传）*/
    /* OAP 启动协议的状态（都在 onInitialized 里推进；见文件头）*/
    this.mainState = null;       /* uiDescription 里的界面状态（getByName 取到；见 onInitialized）*/
    this.initializedReported = false;   /* 是否已调 this.initialized()（没调 = 车上一直"加载中"）*/
    this.entryMapped = false;    /* 磁贴入口是否已 mapEntryState 到界面状态 */
    this.visible = false;        /* HMI 是否可见（changeVisibility 维护）*/
    this.shutdownDone = false;   /* shutdown 只能收尾一次 */
  }
}

/**
 * 一次性接线（**不是** SDK 的 start，别覆写它 ✗ —— 覆写会把 sdk 那侧的启动与它返回的 Promise 丢掉，
 * 上游两个应用都只在 constructor 里挂监听、从不覆写 start）。
 * 入口模块的顺序是：`new HiCar7App()` → `attach()` → `start()`。
 */
HiCar7App.prototype.attach = function () {
  var self = this;
  this.on('initialized', function () {
    self.onInitialized();
  });
  this.on('entryPointExecute', function (uuid) {
    self.onEntryPointExecute(uuid);
  });
  this.on('shutdown', function (reason) {
    self.onShutdown(reason);
  });
  this.on('error', function (err) {
    self.log.warn('OnlineApp error: ' + (err && err.message));
  });
  /* 状态通道就绪 ⇒ 立刻上报 ACTIVE。**不做这一步，MainApp 会在启动后很快把它停掉**
     （原文见 src/idrive7-apps/kit/runtime/mgu.js 的注释："otherwise MainApp stops the app right after start"）。 */
  this.on('appStatusProxyReady', function () {
    self.registerActive();
  });
  /* HMI 可见性：隐藏时收起资源、恢复时重新连上（上游两个应用都处理这个事件）*/
  this.on('changeVisibility', function (data) {
    self.onVisibility(data);
  });
};

/**
 * SDK 的 `initialized` 事件：做我们的初始化，**然后一定要调 `this.initialized()`**
 * —— 那一句就是车机上"应用加载中"消失的条件（kit 注释："MainApp shows \"loading app\"
 * until initialized() is called"）。
 * 所以：先把 `registerActive()` / `initialized()` 这两件**协议动作**做掉，
 * 我们自己的初始化（渲染器 + 两条 socket + 心跳）**包在 try/catch 里**，失败只记日志，
 * **绝不让它把 initialized() 挤掉** ✗。
 */
HiCar7App.prototype.onInitialized = function () {
  var self = this;
  this.log.info('hicar7_app initialized（start reason: ' + this.startReasonText() + '）');
  /* 前台启动先自报 ACTIVE（顺序与上游一致：registerActive() 在 initialized() 之前）*/
  if (this.isForegroundStart()) {
    this.registerActive();
  }
  /* 界面状态先取好（后面 mapEntryState 要用）——取不到只记日志，不影响 initialized() */
  this.mainState = this.lookupMainState();
  this.startReceiving();
  /* 磁贴 → 界面状态的映射：映射不上，磁贴点了也打不开 ✗ */
  this.mapEntryState();
  this.reportInitialized();
  /* 点磁贴的 execute 事件可能早于我们挂上监听（SDK 保留了最后一次）⇒ 补一次 */
  var lastUuid = this.lastExecutedEntryPoint();
  if (lastUuid && this.isForegroundStart()) this.onEntryPointExecute(lastUuid);
};

/**
 * 调 SDK 的 `initialized()` —— **车机上"应用加载中"消失就靠这一句**
 * （kit 注释原文："MainApp shows \"loading app\" until initialized() is called"）。
 * 所以它放在最后、且**不受我们自己的初始化是否成功影响**：上面的 startReceiving() 内部已经
 * 把每一步都 try/catch 掉了，这里再做一层 typeof 防御（sdk 缺这个名字时至少留下日志 ✗→✓）。
 */
HiCar7App.prototype.reportInitialized = function () {
  var self = this;
  try {
    if (typeof OnlineApp.prototype.initialized !== 'function') {
      this.log.warn('oap-sdk 没有 initialized()：界面会一直"加载中"');
      return;
    }
    var r = OnlineApp.prototype.initialized.call(this);
    if (r && typeof r.then === 'function') r.then(null, function (e) {
      self.log.warn('initialized 失败: ' + (e && e.message));
    });
    this.initializedReported = true;
    this.log.info('initialized(): 已上报（"加载中"到此结束）');
  } catch (e) {
    this.log.warn('initialized 抛了（忽略）: ' + (e && e.message));
  }
};

/** 我们自己的初始化：连渲染器 + 连服务 + 心跳。任何一步失败都只记日志（界面照旧打开）。 */
HiCar7App.prototype.startReceiving = function () {
  var self = this;
  try {
    this.renderer = new rendererModule.Renderer({
      log: this.log,
      onInput: function (ev) {
        self.onRendererInput(ev);
      }
    });
    this.renderer.connect();
  } catch (e) {
    this.log.warn('renderer 接线失败（界面仍打开）: ' + (e && e.message));
  }
  try {
    this.connectControl();
  } catch (e) {
    this.log.warn('连服务失败（界面仍打开）: ' + (e && e.message));
  }
  if (!this.aliveTimer) {
    this.aliveTimer = setInterval(function () {
      self.tickAlive();
    }, ALIVE_TICK_MS);
  }
};

/* ---------------------------------------------------------------- OAP 启动协议
 * 下面这些包装全是**防御式**的：sdk 的某个名字在某个版本上不存在时只记一行日志，
 * 绝不让应用因为"生命周期的某一步调不通"而起不来（车上起不来 = 用户看到打不开 + 可能被算作 crash ✗）。
 */

/** 这次是不是前台启动？（取值与上游逐字相同：getVisibilityData().reason 优先，回退 startReason） */
HiCar7App.prototype.isForegroundStart = function () {
  var reason = '';
  try {
    var data = typeof this.getVisibilityData === 'function' ? this.getVisibilityData() : null;
    if (data && typeof data.reason === 'string') reason = data.reason;
  } catch (e) {
    /* 拿不到就当没有 */
  }
  if (!reason && typeof this.startReason === 'string') reason = this.startReason;
  return FOREGROUND_REASONS.indexOf(reason) >= 0;
};

HiCar7App.prototype.startReasonText = function () {
  try {
    var data = typeof this.getVisibilityData === 'function' ? this.getVisibilityData() : null;
    if (data && typeof data.reason === 'string') return data.reason;
  } catch (e) {
    /* 忽略 */
  }
  return typeof this.startReason === 'string' ? this.startReason : 'unknown';
};

/** 上报 ACTIVE（防 MainApp 启动后立刻停掉）。sdk 不给这个方法时只记日志。 */
HiCar7App.prototype.registerActive = function () {
  var self = this;
  try {
    if (typeof OnlineApp.prototype.registerActive !== 'function') {
      this.log.warn('oap-sdk 没有 registerActive（跳过上报 ACTIVE）');
      return;
    }
    var r = OnlineApp.prototype.registerActive.call(this);
    if (r && typeof r.then === 'function') r.then(null, function (e) {
      self.log.warn('registerActive 失败: ' + (e && e.message));
    });
    this.log.info('registerActive: 已上报 ACTIVE');
  } catch (e) {
    this.log.warn('registerActive 抛了（忽略）: ' + (e && e.message));
  }
};

/** 把磁贴入口映射到界面状态；映射不上就只记日志（界面还能打开，只是磁贴点进来不跳转）。 */
HiCar7App.prototype.mapEntryState = function () {
  var rhmi = this.rhmiApplication;
  if (!rhmi || typeof rhmi.getByName !== 'function' || typeof rhmi.mapEntryState !== 'function') {
    this.log.info('没有 RhmiApplication：跳过磁贴入口映射（本次不显示界面）');
    return;
  }
  try {
    var state = this.mainState;
    if (!state) {
      this.log.warn('uiDescription 里没有 ' + STATE_NAME + '：磁贴入口映射不了');
      return;
    }
    var uuid = this.ourEntryPointUuid();
    if (!uuid) {
      this.log.warn('拿不到入口点 uuid：磁贴入口映射不了');
      return;
    }
    var self = this;
    var mapped = rhmi.mapEntryState(uuid, state);
    var finish = function () {
      self.entryMapped = true;
      self.log.info('磁贴入口已映射到 ' + STATE_NAME);
      self.enableEntryPoint(uuid);
    };
    if (mapped && typeof mapped.then === 'function') mapped.then(finish, function (e) {
      self.log.warn('mapEntryState 失败: ' + (e && e.message));
    });
    else finish();
  } catch (e) {
    this.log.warn('mapEntryState 抛了（忽略）: ' + (e && e.message));
  }
};

/** uiDescription 里那个界面状态（`getByName` 取；容器名与 tools/gen_rhmi.js 的 STATE_NAME 一致）。 */
HiCar7App.prototype.lookupMainState = function () {
  try {
    var rhmi = this.rhmiApplication;
    if (rhmi && typeof rhmi.getByName === 'function') return rhmi.getByName(STATE_NAME) || null;
  } catch (e) {
    this.log.warn('getByName(' + STATE_NAME + ') 抛了: ' + (e && e.message));
  }
  return null;
};

/** 入口点置 ENABLED（上游同形：mapEntryState 之后 setAvailability('ENABLED')）。 */
HiCar7App.prototype.enableEntryPoint = function (uuid) {
  try {
    var list = typeof this.getEntryPoints === 'function' ? this.getEntryPoints() : null;
    if (!list || !list.length) {
      this.log.warn('SDK 没给入口点列表（跳过 setAvailability）');
      return;
    }
    var ours = null;
    for (var i = 0; i < list.length; i++) {
      var d = list[i] && typeof list[i].getDescription === 'function' ? list[i].getDescription() : null;
      if (d && d.uuid === uuid) { ours = list[i]; break; }
    }
    if (!ours) {
      this.log.warn('入口点列表里没有我们的 uuid（跳过 setAvailability）');
      return;
    }
    if (typeof ours.setAvailability === 'function') ours.setAvailability('ENABLED');
    this.log.info('入口点已置 ENABLED');
  } catch (e) {
    this.log.warn('setAvailability 抛了（忽略）: ' + (e && e.message));
  }
};

/** 我们声明在 application.json 里的那个入口点 uuid（appDescription 由 SDK 在 start 时填好）。 */
HiCar7App.prototype.ourEntryPointUuid = function () {
  try {
    var eps = this.appDescription && this.appDescription.application &&
      this.appDescription.application.entryPoints;
    if (eps && eps.length && typeof eps[0].uuid === 'string') return eps[0].uuid;
  } catch (e) {
    /* 忽略 */
  }
  return '';
};

/** SDK 记下的"最后一次执行的入口点"：点磁贴的 execute 事件可能早于我们挂监听，用它补一次。 */
HiCar7App.prototype.lastExecutedEntryPoint = function () {
  try {
    if (typeof this.getLastExecutedEntryPointUuid === 'function') {
      var uuid = this.getLastExecutedEntryPointUuid();
      if (typeof uuid === 'string' && uuid) return uuid;
    }
  } catch (e) {
    /* 忽略 */
  }
  return '';
};

/** HMI 可见性变化：隐藏时把渲染器与 socket 收起来，可见时重新连（上游两个应用都这么做）。 */
HiCar7App.prototype.onVisibility = function (data) {
  var visible = !(data && data.visible === false);
  if (visible === this.visible) return;
  this.visible = visible;
  this.log.info('HMI ' + (visible ? '可见' : '不可见'));
  try {
    var fn = typeof OnlineApp.prototype[visible ? 'registerHmiVisible' : 'unregisterHmiVisible'];
    if (typeof fn === 'function') {
      var r = fn.call(this);
      if (r && typeof r.then === 'function') r.then(null, function () {});
    }
  } catch (e) {
    this.log.warn('可见性上报抛了（忽略）: ' + (e && e.message));
  }
  if (!visible) {
    if (this.aliveTimer) { clearInterval(this.aliveTimer); this.aliveTimer = null; }
    if (this.control) this.control.close();
    if (this.renderer) this.renderer.close();
  } else if (this.initializedReported) {
    this.startReceiving();
  }
};


/**
 * 连原生服务：**两条连接**（契约见 docs/app-shell.md §3）
 *   control.sock — 应用发 op（start/stop/status/input）
 *   events.sock  — 服务发 ev（pin/authenticated/ended/frame/status…）
 * 服务侧只接受一条连接、且 events 方向的入站字节会被直接丢弃，所以**op 绝不能发到 events**。
 * 服务没起来时退避重连（应用不应因此崩溃或卡死）。
 */
HiCar7App.prototype.connectControl = function () {
  var self = this;
  if (this.control && this.control.connected) return;
  var paths = protocol.defaultPaths();
  this.control = new protocol.SocketClient(protocol.netFactory(net), paths.control, 'control');
  this.events = new protocol.SocketClient(protocol.netFactory(net), paths.events, 'events');
  this.events.on('message', function (msg) {
    self.onServiceEvent(msg);
  });
  this.events.on('error', function () {
    self.scheduleReconnect();
  });
  this.events.on('close', function () {
    self.scheduleReconnect();
  });
  this.control.on('error', function () {
    self.scheduleReconnect();
  });
  this.control.on('close', function () {
    self.scheduleReconnect();
  });
  this.control.connect();
  this.events.connect();
  // 连上就问一次权威状态：瞬时事件（listening/pin）可能被错过，重连后靠它对齐
  this.control.send({ op: 'status' });
};

HiCar7App.prototype.scheduleReconnect = function () {
  var self = this;
  if (this.reconnectTimer) return;
  this.reconnectTimer = setTimeout(function () {
    self.reconnectTimer = null;
    self.connectControl();
  }, RECONNECT_MS);
};

/** 设置状态提示文案；**文案没变就不重传位图**（这个方法会被定时器频繁调用）。 */
HiCar7App.prototype.setStatusText = function (text) {
  if (!this.renderer) return false;
  if (this.statusText === text) return true;
  this.statusText = text;
  return text ? this.renderer.showStatus(text) : this.renderer.hideStatus();
};

/** 把当前状态画到画面上（连接码可见时**不画提示**：连接码本身就是要点）。 */
HiCar7App.prototype.refreshStatus = function () {
  if (!this.renderer) return false;
  if (this.conn.state === 'pin' || this.conn.state === 'connected') return this.setStatusText(null);
  var rs = this.receiverStatus;
  if (rs && rs.listeningPort <= 0) return this.setStatusText(STATUS_RECEIVER_DOWN);
  // 手机已经连上（服务报 peer=true / phase 不再是 waiting）→ 让画面说话，不再叠文字
  if (rs && (rs.peer === true || (rs.phase && rs.phase !== 'waiting' && rs.phase !== 'ended'))) {
    return this.setStatusText(null);
  }
  if (rs && rs.phase === 'waiting') return this.setStatusText(STATUS_WAITING);
  return this.setStatusText(STATUS_TEXT[this.conn.state] || null);
};

/**
 * 服务事件入口：**一条坏事件绝不能打死应用**。
 * socket 的 'data' 回调没有外层 try/catch，所以这里兜住一切异常；日志只记事件名，不记内容
 * （事件里可能有连接码/地址）。
 */
HiCar7App.prototype.onServiceEvent = function (ev) {
  if (!ev || !ev.ev) return;
  try {
    this.handleServiceEvent(ev);
  } catch (e) {
    this.log.warn('ignoring malformed event: ' + String(ev.ev));
  }
};

/** 真正的分发：每个分支都要对字段做校验，拿不出可信值时**什么都不做**。 */
HiCar7App.prototype.handleServiceEvent = function (ev) {
  if (ev.ev === 'pin') {
    this.conn.apply('pin', { code: ev.code });
    // 连接码必须显示出来（手机要照着输）；位图交给渲染器，码本身用完即弃、不进日志。
    // 只有 4..8 位数字字符串才画——否则渲染器会抛（它是"宁可不出也不显示乱码"）。
    if (this.renderer && typeof ev.code === 'string' && PIN_PATTERN.test(ev.code)) {
      this.renderer.showPin(ev.code);
    }
    this.refreshStatus();
  } else if (ev.ev === 'authenticated') {
    this.conn.apply('authenticated');
    if (this.renderer) this.renderer.hidePin();
    this.refreshStatus();
  } else if (ev.ev === 'ended') {
    this.conn.apply('ended', { reason: ev.reason });
    if (this.renderer) this.renderer.hidePin();
    this.refreshStatus();
  } else if (ev.ev === 'frame') {
    // 尺寸必须是有限正数、seq 必须是整数：否则不提交画面、也不回执（回执本身就是"我显示了一帧"）
    var width = positiveNumber(ev.w);
    var height = positiveNumber(ev.h);
    var seq = finiteInteger(ev.seq, -1);
    if (width <= 0 || height <= 0 || seq < 0) return;
    if (this.renderer) this.renderer.frame(width, height);
    this.lastAliveAt = Date.now();
    if (this.control) this.control.send({ op: 'frameShown', seq: seq });
  } else if (ev.ev === 'logs') {
    /* 服务对 {"op":"logs"} 的回包（契约：lines/count/capacity/evicted）。
       字段校验全在 applyLogs 里做：坏事件什么都不做、绝不抛。 */
    this.applyLogs(ev);
  } else if (ev.ev === 'status') {
    // 服务端的权威状态（`{"op":"status"}` 的回包）。两个用途：
    //   ① 后连上来的应用能查到监听端口/计数（瞬时事件可能错过）；
    //   ② 服务端说会话已结束而本端还以为连着时，**对齐状态**——否则界面会一直显示"已连接"。
    this.receiverStatus = {
      ended: !!ev.ended,
      // 服务在监听但还没手机连上时 peer=false / phase="waiting"；接了手机 phase 会推进。
      // 只靠 ended 分不清"在等手机"和"手机已连上"（--relisten 下 ended 长期是 false）。
      peer: ev.peer === true,
      phase: typeof ev.phase === 'string' ? ev.phase : '',
      listeningPort: Number(ev.listeningPort) || 0,
      units: Number(ev.units) || 0,
      frames: Number(ev.frames) || 0,
      gaps: Number(ev.gaps) || 0,
      ops: Number(ev.ops) || 0,
      at: Date.now()
    };
    if (this.receiverStatus.ended && (this.conn.state === 'connected' || this.conn.state === 'pin')) {
      this.conn.apply('ended', { reason: 'receiver ended' });
      if (this.renderer) this.renderer.hidePin();
    }
/* 配对二维码：服务给得出就画；给不出就隐藏二维码并给一句中文提示 ✓（文案见 strings.zh.json ✓）。
       详细原因（更长的中文）进日志 ✓。 */
    if (this.renderer) {
      var qrPayload = typeof ev.pairingQr === 'string' ? ev.pairingQr : '';
      var qrReason = typeof ev.pairingQrReason === 'string' ? ev.pairingQrReason : '';
      var canShowQr = typeof this.renderer.showQr === 'function';
      var canHideQr = typeof this.renderer.hideQr === 'function';
      /* 无线流程：连接码由车机生成，随 status 下发（二维码里也带）——必须显示出来，手机照着输。
         位图交给渲染器；码本身不进日志。 */
      if (this.renderer && typeof ev.pin === 'string' && PIN_PATTERN.test(ev.pin)) {
        this.renderer.showPin(ev.pin);
      }
      /* 起网受阻（最典型：原生无线 CarPlay 占着 Wi-Fi，我们拒绝开热点）。
         短码是**服务给的 ASCII**（WIFI_*），单独一行显示 ✓；详细中文原因去日志看 ✓。 */
      var wifiCode = typeof ev.wirelessErrorCode === 'string' ? ev.wirelessErrorCode : '';
/* 无线三态（服务端 status.wirelessMode）+ 起网后端：让屏幕能看出"现在是接管中的无线、还是退回有线"。
   取值与 native 侧 serve.cpp 保持一致；起网被拒时短码优先级更高（先告诉用户为什么不能用）。
      2026-12-02 起**默认中文** ✓（字模见 tools/app/gen-cjk-glyphs.py，文案来自 strings.zh.json ✓）；
   改完要重跑生成器 ✓；起网被拒的短码仍是服务给的 ASCII ✓，单独一行 ✓。 */
var WIRELESS_MODES = { wireless: ZH.wireless_plain, takeover: ZH.wireless_takeover };
var wirelessMode = typeof ev.wirelessMode === 'string' ? ev.wirelessMode : '';
var wirelessBackend = typeof ev.wirelessBackend === 'string' ? ev.wirelessBackend : '';
      if (this.renderer) {
        if (wifiCode) {
          this.setStatusText(wifiCode);   // 起网被拒：先告诉用户为什么不能用
        } else if (WIRELESS_MODES[wirelessMode]) {
                    /* 无线三态：让屏幕一眼看出"无线（不接管）/ 无线接管中" ✓；后端名进日志（不与中文同行混排 ✗）*/
          this.setStatusText(WIRELESS_MODES[wirelessMode]);
          if (wirelessBackend && this.log) this.log.info('无线起网后端：' + wirelessBackend);
        } else if (WIFI_CODES.indexOf(this.statusText) !== -1) {
          this.setStatusText(null);   // 起来了/换了别的原因：撤掉这条提示
        }
      }
      if (qrPayload && canShowQr && this.renderer.showQr(qrPayload)) {
        if (this.statusText === ZH.qr_unavailable) this.setStatusText(null);
      } else {
        if (canHideQr) this.renderer.hideQr();
        if (qrReason && this.log) this.log.info('配对二维码不可用：' + qrReason);
        if (qrReason) this.setStatusText(ZH.qr_unavailable);
      }
    }
    this.refreshStatus();
  }
};

/** 触摸/旋钮 → 服务。坐标系换算由服务侧按 core/hisight 的编码决定（切片 6 结论）。 */
HiCar7App.prototype.forwardInput = function (input) {
  if (!this.control) return false;
  return this.control.send({ op: 'input', input: input });
};

/* ============================================================ 查看日志浮层
 *
 * 开关：**左上角长按 2 秒**。判定用渲染器给的 finger/touch 事件。
 *
 * 坐标空间（结论 + 依据，不猜）：
 *   · mgu_render_client.js 的 `_event` 把 X_FINGER 的 f32 x,y 与 TOUCH 的 f32 x,y 原样派发
 *     （见 lib/mgu_render_client.js:226,228），PROTOCOL.md:79,138 把这两个字段写成 **logical px**。
 *   · PLACE（PROTOCOL.md:40）是 `device = logical × scale + (ox, oy)`；CLAIM（PROTOCOL.md:73）
 *     与触摸同属 logical 空间。
 *   · 本应用的 applyReady 用 state.placementFor(screen)：x=y=0、w/h=屏幕、**scale=1、ox=oy=0**
 *     （client.place 只在 place() 里给 x/y/w/h，scale/ox/oy 取默认 1/0/0），所以在这里
 *     **logical 与 device（屏幕像素）重合**，两种解释得到同一个点。
 *   · 原生实现同样把触摸 PDU 的 x,y 原样当坐标发出（src/mgu-store/native/mgu-render/src/touch.c
 *     的 route_pdu → send_finger）。
 *   ⇒ 用"屏幕宽高 × 0.18"这种**相对**区域判定是安全的：它在两种解释下都是左上角区域。
 *   ⚠️ 还剩两件**未在真机上确认**的事（2026-12-04 静态核对过代码链：客户端 place() 对未给的字段取
 *     scale=1/ox=oy=0（lib/mgu_render_client.js:272，文件头也给了同样的规范用法）、PROTOCOL.md 写明
 *     logical、原生 touch.c 原样转发）：① 真机触摸 PDU 是否确实落在 logical 空间（上车时用"长按左上角
 *     2 秒能否打开"当判据 ✓）；② 若屏幕被 placementFor 夹到 2048、或将来不再整屏/scale≠1，
 *     logical 与屏幕像素就不再重合，这里的相对区域要改成按 placement 换算。
 *   （0..1 归一化坐标是**我们发给服务**的 input 那套，不是渲染器给我们的这套。）
 */

/** 渲染器给的触摸/多指事件的唯一入口。 */
HiCar7App.prototype.onRendererInput = function (ev) {
  if (!ev || (ev.kind !== 'finger' && ev.kind !== 'touch')) return false;
  /* 浮层打开期间：触摸**只用于滚动，绝不回传手机**（否则滑动会把点击送到手机）。 */
  if (this.logOpen) return this.handleLogScroll(ev);
  this.noteLogPress(ev);
  return this.forwardInput(ev);
};

/** 左上角长按的候选：down 在热点里就记时间，up/cancel 取消。真正的判定在心跳里做。 */
HiCar7App.prototype.noteLogPress = function (ev) {
  if (ev.phase === 'down') {
    if (this.inLogHotspot(ev.x, ev.y)) {
      this.logHold = { at: Date.now() };
      return true;
    }
    this.logHold = null;
    return false;
  }
  if (ev.phase === 'up' || ev.phase === 'cancel') this.logHold = null;
  return false;
};

/** 点是不是落在左上角热点里（屏幕尺寸还不知道时宁可不判定）。 */
HiCar7App.prototype.inLogHotspot = function (x, y) {
  var size = this.logScreenSize();
  var px = Number(x);
  var py = Number(y);
  if (!isFinite(px) || !isFinite(py) || px < 0 || py < 0) return false;
  if (size.w <= 0 || size.h <= 0) return false;
  return px <= size.w * LOG_HOTSPOT && py <= size.h * LOG_HOTSPOT;
};

/**
 * 长按判定：挂在本就每 250 ms 跑一次的 tickAlive 上（不额外起定时器）。
 * 手指还按着且超过 LOG_HOLD_MS 才切换浮层；松手/抬起由 noteLogPress 清掉候选。
 */
HiCar7App.prototype.logHoldTick = function (now) {
  if (!this.logHold) return false;
  if (now - this.logHold.at < LOG_HOLD_MS) return false;
  this.logHold = null;
  this.toggleLog();
  return true;
};

HiCar7App.prototype.toggleLog = function () {
  return this.logOpen ? this.closeLog() : this.openLog();
};

/** 打开浮层：立刻要一次日志，之后每 LOG_POLL_MS 要一次，并画第一屏。 */
HiCar7App.prototype.openLog = function () {
  if (this.logOpen) return true;
  var self = this;
  this.logOpen = true;
  this.logScroll = 0;
  this.logDrag = null;
  this.logDrawnSig = null;     /* 收起时位图没了，重开必须重画 */
  this.pollLogs();
  if (!this.logTimer) {
    this.logTimer = setInterval(function () {
      self.pollLogs();
    }, LOG_POLL_MS);
  }
  this.renderLog();
  return true;
};

/** 关闭浮层：停掉轮询、收起位图。 */
HiCar7App.prototype.closeLog = function () {
  if (this.logTimer) {
    clearInterval(this.logTimer);
    this.logTimer = null;
  }
  this.logHold = null;
  this.logDrag = null;
  this.logScroll = 0;
  this.logDrawnSig = null;
  if (!this.logOpen) return false;
  this.logOpen = false;
  if (this.renderer && typeof this.renderer.hideLog === 'function') this.renderer.hideLog();
  return true;
};

/** 向服务要日志：**只走 control 连接**（events 方向的入站字节会被服务直接丢弃）。 */
HiCar7App.prototype.pollLogs = function () {
  if (!this.control) return false;
  return this.control.send({ op: 'logs', max: LOG_FETCH_MAX });
};

/**
 * `{"ev":"logs","lines":[…],"count":N,"capacity":C,"evicted":K}`。
 * 坏事件/缺字段：**什么都不做**（沿用 onServiceEvent 的兜底风格），绝不抛。
 */
HiCar7App.prototype.applyLogs = function (ev) {
  var raw = ev && ev.lines;
  if (!Array.isArray(raw)) return false;
  var limit = raw.length < LOG_FETCH_MAX ? raw.length : LOG_FETCH_MAX;
  var window = [];
  for (var i = 0; i < limit; i++) {
    var line = raw[i];
    if (typeof line !== 'string') continue;            /* 非字符串：丢弃，不抛 */
    window.push(line.length > LOG_LINE_MAX ? line.slice(0, LOG_LINE_MAX) : line);
  }
  this.logMeta = {
    seen: true,
    count: Math.max(0, finiteInteger(ev.count, this.logLines.length)),
    capacity: Math.max(0, finiteInteger(ev.capacity, LOG_RING_MAX)),
    evicted: Math.max(0, finiteInteger(ev.evicted, 0))
  };
  this.appendLogLines(window);
  if (this.logOpen) this.renderLog();
  return true;
};

/**
 * 追加进应用侧环形数组（最多 LOG_RING_MAX 行）。
 * 服务每秒回的是"最近 max 条"的**快照**，所以按**尾部重叠**合并：找环形数组的尾巴与窗口开头
 * 最长的相同段 k，只追加窗口第 k 条之后的部分——同一批日志不会被反复堆叠。
 * 找不到重叠（换了服务/断了重连）就整体追加，历史不丢。
 */
HiCar7App.prototype.appendLogLines = function (window) {
  var k = 0;
  if (this.logLines.length && window.length) {
    var max = Math.min(this.logLines.length, window.length);
    for (var n = max; n >= 1; n--) {
      /* 便宜的前置过滤：候选段的第一行必须与窗口第一行相同（否则整段一定不同）*/
      if (this.logLines[this.logLines.length - n] !== window[0]) continue;
      var same = true;
      for (var j = 1; j < n; j++) {
        if (this.logLines[this.logLines.length - n + j] !== window[j]) {
          same = false;
          break;
        }
      }
      if (same) {
        k = n;
        break;
      }
    }
  }
  for (var i = k; i < window.length; i++) this.logLines.push(window[i]);
  while (this.logLines.length > LOG_RING_MAX) this.logLines.shift();
  return this.logLines.length;
};

HiCar7App.prototype.logScreenSize = function () {
  var s = this.renderer && this.renderer.screen;
  var w = s && positiveNumber(s.w) ? Number(s.w) : 0;
  var h = s && positiveNumber(s.h) ? Number(s.h) : 0;
  return { w: w, h: h };
};

/** 浮层版式：位图宽高按屏幕的 95% 算，正文行数由行距推出来（表头占一行）。 */
HiCar7App.prototype.logLayout = function () {
  var size = this.logScreenSize();
  var m = logDisplay.metrics(1);
  var width = Math.floor(size.w * LOG_BOX);
  var height = Math.floor(size.h * LOG_BOX);
  var rows = Math.floor((height - 2 * m.pad) / m.pitch) - 1;
  if (rows < 1) rows = 1;
  if (rows > m.maxRows) rows = m.maxRows;
  return { width: width, height: height, rows: rows };
};

/** 当前应显示的日志窗口：从底部往回 LOG_SCROLL 行，最多 rows 行。 */
HiCar7App.prototype.logWindow = function (rows) {
  var lines = this.logLines;
  if (!lines.length) return [];
  var offset = this.logScroll;
  if (offset < 0) offset = 0;
  var maxOffset = lines.length - 1;
  if (offset > maxOffset) offset = maxOffset;
  var end = lines.length - offset;
  var start = end - rows;
  if (start < 0) start = 0;
  return lines.slice(start, end);
};

/** 表头后缀（例 '12/256'）；服务还没回过 logs 时没有后缀，只有 BETA LOG。 */
HiCar7App.prototype.logHeaderText = function () {
  if (!this.logMeta.seen) return '';
  var count = finiteInteger(this.logMeta.count, this.logLines.length);
  var capacity = finiteInteger(this.logMeta.capacity, LOG_RING_MAX);
  return count + '/' + capacity;
};

/** 把当前窗口画成位图交给渲染器。服务一直不回 logs 时显示一句 ASCII 提示，不留空白。
 *  renderLines 是**确定性**的（同输入同字节），所以窗口/表头/尺寸都没变时不必每秒重传
 *  好几 MB 的位图；签名一变（新日志、滚动、屏幕尺寸变了）就重画。 */
HiCar7App.prototype.renderLog = function () {
  if (!this.logOpen) return false;
  if (!this.renderer || typeof this.renderer.showLog !== 'function') return false;
  var box = this.logLayout();
  if (box.width <= 0 || box.height <= 0) return false;
  var body = this.logWindow(box.rows);
  var lines = body.length ? body : [this.logMeta.seen ? 'NO LOG LINES' : 'NO LOGS FROM SERVICE'];
  var header = this.logHeaderText();
  var sig = box.width + 'x' + box.height + '\u0000' + header + '\u0000' + lines.join('\u0001');
  if (sig === this.logDrawnSig) return true;
  var bmp = logDisplay.renderLines(lines, {
    width: box.width,
    rows: box.rows,
    header: header,
    scale: 1
  });
  var ok = this.renderer.showLog(bmp);
  if (ok) this.logDrawnSig = sig;
  return ok;
};

/** 浮层打开期间的触摸：上下滑动滚日志，**一次滑动滚几行**（每 LOG_SCROLL_STEP_PX 像素一行）。
 *  左上角热点里的按下仍然是"长按关闭"的候选（同一个手势开关），那种按下不参与滚动。 */
HiCar7App.prototype.handleLogScroll = function (ev) {
  if (ev.phase === 'down') {
    if (this.inLogHotspot(ev.x, ev.y)) {
      this.logHold = { at: Date.now() };
      this.logDrag = null;
      return true;
    }
    var y0 = Number(ev.y);
    this.logDrag = { y: isFinite(y0) ? y0 : 0, accum: 0 };
    return true;
  }
  if (ev.phase === 'move') {
    if (this.logHold) return true;             /* 长按候选期间不滚动 */
    if (!this.logDrag) return true;
    var y = Number(ev.y);
    if (isFinite(y)) {
      this.logDrag.accum += y - this.logDrag.y;
      this.logDrag.y = y;
      var steps = Math.floor(Math.abs(this.logDrag.accum) / LOG_SCROLL_STEP_PX);
      if (steps > 0) {
        var dir = this.logDrag.accum > 0 ? 1 : -1;     /* 手指往下拖 = 往回看更旧的 */
        this.logDrag.accum -= dir * steps * LOG_SCROLL_STEP_PX;
        this.scrollLog(dir * steps);
      }
    }
    return true;
  }
  if (ev.phase === 'up' || ev.phase === 'cancel') {
    this.logHold = null;
    this.logDrag = null;
    return true;
  }
  return true;
};

/** 滚动窗口；返回值就是新的 logScroll（供调用方/测试核对）。 */
HiCar7App.prototype.scrollLog = function (deltaRows) {
  var max = this.logLines.length > 0 ? this.logLines.length - 1 : 0;
  var next = this.logScroll + deltaRows;
  if (next < 0) next = 0;
  if (next > max) next = max;
  var changed = next !== this.logScroll;
  this.logScroll = next;
  if (changed && this.logOpen) this.renderLog();
  return this.logScroll;
};

/** 视频卡住时也要让渲染器知道应用活着（PROTOCOL.md:152-155）。 */
HiCar7App.prototype.tickAlive = function () {
  var now = Date.now();
  // 长按判定跟着心跳走（250 ms 一次），不额外起定时器
  this.logHoldTick(now);
  // 状态提示跟着状态走：渲染器就绪前调用是空操作，就绪后由这里补上（文案没变不会重传位图）
  this.refreshStatus();
  if (!st.shouldSendAlive(now, this.lastAliveAt, 1000)) return;
  if (this.renderer && this.renderer.alive()) this.lastAliveAt = now;
};

HiCar7App.prototype.onEntryPointExecute = function (uuid) {
  this.log.info('entry point executed: ' + uuid);
  this.conn.apply('start');
  this.refreshStatus();
  if (this.control) this.control.send({ op: 'start' });
};

HiCar7App.prototype.onShutdown = function (reason) {
  if (this.shutdownDone) return;
  this.shutdownDone = true;
  this.log.info('hicar7_app shutdown: ' + reason);
  this.conn.apply('stop');
  if (this.aliveTimer) clearInterval(this.aliveTimer);
  if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
  if (this.logTimer) {
    clearInterval(this.logTimer);
    this.logTimer = null;
  }
  this.logOpen = false;
  this.logHold = null;
  this.logDrag = null;
  if (this.renderer && typeof this.renderer.hideLog === 'function') this.renderer.hideLog();
  if (this.control) this.control.close();
  if (this.renderer) this.renderer.close();
  /* 收尾顺序照上游：先让 sdk 拆掉它自己的 bundle，再退出进程。
     退出走 process.exit(0) 是 MainApp 要求的路径（自己悄悄退出会被算作 crash；见 kit 注释）。 */
  try {
    if (typeof this.destroyBundles === 'function') {
      var self = this;
      var d = this.destroyBundles();
      if (d && typeof d.then === 'function') {
        d.then(null, function (e) { self.log.warn('destroyBundles 失败: ' + (e && e.message)); });
      }
    }
  } catch (e) {
    this.log.warn('destroyBundles 抛了（忽略）: ' + (e && e.message));
  }
  this.exitProcess();
};

/**
 * MainApp 要求的退出路径：稍等一拍再 `process.exit(0)`
 * （**自己悄悄退出会被算作 crash** —— 第一次清应用数据、第二次卸载；见 kit 与上游 README）。
 * 单独抽成一个方法，是为了让"收尾走到了退出"这件事可以在离线用例里断言（替换掉它即可，
 * 不必真的把测试进程杀掉）✓。
 */
HiCar7App.prototype.exitProcess = function () {
  try {
    if (typeof process !== 'undefined' && typeof process.exit === 'function') {
      setTimeout(function () { process.exit(0); }, 200);
    }
  } catch (e) {
    /* 忽略：退不出去也不该在收尾里抛 */
  }
};

module.exports = HiCar7App;

/* ============================================================ 入口：**自启动**
 *
 * 这一段必须在 `module.exports` 之后、且**无条件执行**：`oap_link.js` 链出的 bundle 只保证
 * "入口模块体被执行"（末尾 `PRELUDE({…},{},[10000])`），不保证任何人 new 我们的类 ✗
 * —— 这正是 2026-12-16 之前车上"点磁贴一直显示应用加载中"的根因：入口只导出了类。
 * 上游两个真实应用都在这里自启动（store.js:1947 / waze_cluster.js:703）。
 *
 * 失败**不能退出**：车上自行退出的应用会被当成 crash（第一次清数据、第二次卸载）；
 * 而界面能否打开由 `initialized()` 决定（见文件头）。
 *
 * 离线侧怎么不被这一段干扰：测试替身是**惰性**的（`start()` 不自动发 `initialized`、
 * 不连 socket），所以这里多出来的只是一个"没人用"的实例 ✓；生命周期用例与链接干跑会
 * **显式打开**替身的自动初始化，于是"自启动"这件事本身也进了门禁 ✓
 * （见 test/app_lifecycle.test.js 与 tools/build/app-link-dryrun.js）。
 */
/* `typeof` 防御只为"替身缺 start"这种情况留一条活路（真 sdk 一定有）；它不是自启动的条件开关 ✓。 */
var app = new HiCar7App();
app.attach();
if (typeof app.start === 'function') {
  var started = app.start();
  if (started && typeof started.then === 'function') {
    started.then(null, function (err) {
      /* Stays resident so the manager can stop or restart it.（与上游同一句注释）*/
      app.log.warn('hicar7_app failed to start: ' + (err && err.message));
    });
  }
} else {
  app.log.warn('oap-sdk 没有 start()：应用没有被启动（磁贴打开会是"加载中"）');
}

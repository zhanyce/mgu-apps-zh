'use strict';
/**
 * ui_controller.js - Native BMW iDrive 7 split-screen controller for MGU LocalSend.
 *
 * Layout:
 *   - MAIN (LT_State_Wide_Player) + MAIN_TOOLBAR (native vertical control rail: Receive / Send / Settings)
 *   - INCOMING_POPUP (LT_State_PopupSmall) for modal Accept / Decline on incoming transfers
 *   - STATUS_POPUP (LT_State_PopupSmall) for completion feedback with OK button + auto-close
 *   - LT_State_Wide drill-down screens: RECEIVED_FILES, FILE_DETAILS, PICK_USB_FILES,
 *     TRUSTED_DEVICES, DIAGNOSTICS, ABOUT
 *
 * Strict Node 8.16.2 compatibility: no optional chaining, no ??, no object spread.
 */
var fs = require('fs');
var path = require('path');
var LocalFileStore = require('./local_files').LocalFileStore;
var meetsMinVersion = require('./mgu_localsend_client').meetsMinVersion;

var MIN_DAEMON_VERSION = '0.2.5';
var PAGE_SIZE = 8;
var PEER_SLOTS = 5;
var TRUSTED_SLOTS = 6;
var TIMER_CHOICES = [180, 300, 600]; // 3 min, 5 min, 10 min
var APP_SCREENS = [
    'MAIN',
    'RECEIVED_FILES',
    'FILE_DETAILS',
    'PICK_USB_FILES',
    'TRUSTED_DEVICES',
    'DIAGNOSTICS',
    'ABOUT',
    'INCOMING_POPUP',
    'STATUS_POPUP'
];

function formatBytes(n) {
    var num = Number(n) || 0;
    if (num < 1024) return num + ' B';
    if (num < 1024 * 1024) return (num / 1024).toFixed(num < 10 * 1024 ? 1 : 0) + ' KB';
    if (num < 1024 * 1024 * 1024) return (num / (1024 * 1024)).toFixed(1) + ' MB';
    return (num / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function formatCountdown(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : String(r));
}

function formatTimerLabel(sec) {
    var m = Math.round((Number(sec) || 300) / 60);
    return m + (m === 1 ? " 分钟" : " 分钟");
}

function peerSubtitle(peer) {
    var parts = [];
    if (peer.deviceModel) parts.push(peer.deviceModel);
    else if (peer.deviceType) {
        var t = String(peer.deviceType);
        parts.push(t.charAt(0).toUpperCase() + t.slice(1));
    }
    if (peer.trusted) parts.push("可信");
    return parts.length ? parts.join(' - ') : "附近的设备";
}

function friendlyError(err) {
    if (err && err.status === 409) {
        return "已有传输正在进行，请等待完成后重试。";
    }
    var raw = err && err.message ? String(err.message) : String(err || '');
    if (!raw) return "操作失败，请重试。";
    if (/CarPlay|Wi-Fi|wifi/i.test(raw)) return "请先将手机连接到 CarPlay 或车载 Wi-Fi。";
    if (/Declined/i.test(raw)) return "接收设备已拒绝传输。";
    if (/currently in progress|another transfer/i.test(raw)) return "已有传输正在进行，请等待完成后重试。";
    if (/busy/i.test(raw)) return "接收设备正在传输其他文件。";
    if (/PIN/i.test(raw)) return "接收设备要求输入 PIN 码。";
    if (/verification failed/i.test(raw)) return "无法验证文件传输，请重试。";
    if (/no longer available/i.test(raw)) return "设备或文件已不可用，请刷新后重试。";
    if (/free space on the USB|ENOSPC/i.test(raw)) return "U 盘可用空间不足。";
    if (/read-only|write-protected|EROFS/i.test(raw)) return "U 盘为只读或已开启写保护。";
    if (/Could not copy file to USB/i.test(raw)) return "无法将文件复制到 U 盘。";
    if (/USB drive/i.test(raw)) return "请插入 U 盘后重试。";
    if (/storage limit|free disk space|free space|EDQUOT|disk quota/i.test(raw)) return "车机存储空间不足，请在设置中删除已保存的文件。";
    if (/cancelled|canceled/i.test(raw)) return "传输已取消。";
    if (/connect|ENOENT|ECONNREFUSED|not running|timed out|timeout|closed/i.test(raw)) return "LocalSend 服务不可用，请查看 MGU Store。";
    if (/403|permission denied|not owner|cannot cancel|restricted/i.test(raw) || (err && err.status === 403)) {
        return "此操作暂不可用。";
    }
    return "操作失败，请重试。";
}

function LocalSendUIController(opts) {
    opts = opts || {};
    this.ui = opts.ui;
    this.client = opts.client;
    this.settings = opts.settings || null;
    this.dataDir = opts.dataDir || '';
    this.tmpDir = opts.tmpDir || '/tmp';
    this.autoOffSecFallback = 300;
    this.files = opts.fileStore || new LocalFileStore({
        dataDir: opts.dataDir,
        usbRoot: opts.usbRoot || '/media'
    });
    this.log = opts.log || { info: function () {}, warn: function () {}, error: function () {} };
    this.appVersion = opts.version || '0.2.5';
    this._diagLogTempPath = '';
    this.setToolbarIcon = opts.setToolbarIcon || null;
    this.toolbarIcons = {
        TB_RECEIVE: 'tab_receive_active.png',
        TB_SEND: 'tab_send.png',
        TB_SETTINGS: 'tab_settings.png'
    };

    this.connected = false;
    this.state = null;
    this.activeTab = 'receive'; // 'receive' | 'send' | 'settings'
    this.receiveExplicitActive = false;
    this.receiveExpiresAtMs = 0;
    this.sendDiscoveryLease = false;
    this.ownOutboundSend = false;
    this._usbCopyBusy = false;
    this._bgTimer = null;

    // Temporary inline notices
    this.receiveNotice = '';
    this.receiveNoticeUntil = 0;
    this.sendNotice = '';
    this.sendNoticeUntil = 0;
    this.detailStatus = '';
    this.diagNotice = '';
    this.diagSnapshot = null;

    // Pending incoming popup & status popup tracking
    this.lastPromptedTransferId = null;
    this.popupOpen = false;
    this.statusPopupTimer = null;

    // Send selection: { path, name, size, sourceLabel }
    this.sendSelection = null;

    // Local received files & USB browsing state
    this.inboxItems = [];
    this.inboxTotalBytes = 0;
    this.inboxPage = 0;
    this.inboxPickerMode = false;
    this.selectedInboxItem = null;

    this.usbDrives = [];
    this.usbDrive = null;
    this.usbRelPath = '';
    this.usbEntries = [];
    this.usbPage = 0;

    // Two-tap confirmations (expire after 5s)
    this.confirmKey = null;
    this.confirmUntil = 0;
}

LocalSendUIController.prototype.getAutoOffSec = function () {
    var val = this.settings && typeof this.settings.get === 'function'
        ? Number(this.settings.get('autoOffSec'))
        : this.autoOffSecFallback;
    return TIMER_CHOICES.indexOf(val) >= 0 ? val : 300;
};

LocalSendUIController.prototype.setAutoOffSec = function (sec) {
    var val = TIMER_CHOICES.indexOf(sec) >= 0 ? sec : 300;
    this.autoOffSecFallback = val;
    if (this.settings && typeof this.settings.set === 'function') {
        this.settings.set('autoOffSec', val);
    }
};

LocalSendUIController.prototype.refreshLocalStorage = function () {
    var snap = this.files.listReceived();
    this.inboxItems = snap.items;
    this.inboxTotalBytes = snap.totalBytes;
};

LocalSendUIController.prototype.refreshUsbDrives = function () {
    this.usbDrives = this.files.listUsbDrives();
};

LocalSendUIController.prototype.isDaemonIncompatible = function () {
    return !!(this.connected && this.state && !meetsMinVersion(this.state.version, MIN_DAEMON_VERSION));
};

LocalSendUIController.prototype._syncReceiveCountdown = function (st) {
    if (st && st.receiving && st.receiveOwner === 'self' && st.remainingSec > 0) {
        this.receiveExpiresAtMs = Date.now() + Number(st.remainingSec) * 1000;
    } else {
        this.receiveExpiresAtMs = 0;
    }
};

LocalSendUIController.prototype.getRemainingReceiveSec = function () {
    var st = this.state;
    if (!st || !st.receiving || st.receiveOwner !== 'self') return 0;
    if (this.receiveExpiresAtMs > 0) {
        return Math.max(0, Math.ceil((this.receiveExpiresAtMs - Date.now()) / 1000));
    }
    return Math.max(0, Number(st.remainingSec) || 0);
};

LocalSendUIController.prototype.isAnyScreenVisible = function () {
    if (!this.ui || typeof this.ui.isVisible !== 'function') return true;
    for (var i = 0; i < APP_SCREENS.length; i++) {
        if (this.ui.isVisible(APP_SCREENS[i])) return true;
    }
    return false;
};

LocalSendUIController.prototype.init = function () {
    var self = this;
    var ui = this.ui;

    this._sweepStaleDiagLogs();
    this.log.info('localsend started v' + this.appVersion + ' dataDir=' + (this.dataDir || '(none)'));
    this.refreshLocalStorage();
    this.refreshUsbDrives();

    // Side BMW toolbar tabs (3 fixed buttons — never hidden/reordered)
    ui.onClick('TB_RECEIVE', function () { return self.switchTab('receive'); });
    ui.onClick('TB_SEND', function () { return self.switchTab('send'); });
    ui.onClick('TB_SETTINGS', function () { return self.switchTab('settings'); });

    // Receive tab actions
    ui.onClick('BTN_TOGGLE_RCV', function () { return self.onToggleReceive(); });
    ui.onClick('BTN_OPEN_INCOMING', function () {
        if (self.state && self.state.pendingIncoming) {
            self.popupOpen = true;
            return self.renderIncomingPopup().then(function () { return ui.open('INCOMING_POPUP'); });
        }
    });
    ui.onClick('BTN_CANCEL_RCV', function () { return self.onCancelTransfer(); });
    ui.onClick('BTN_RECEIVED_FILES', function () { return self.openReceivedFiles(false); });

    // Incoming Transfer native BMW modal popup
    ui.onClick('BTN_POP_ACCEPT', function () { return self.onRespondIncoming(true); });
    ui.onClick('BTN_POP_DECLINE', function () { return self.onRespondIncoming(false); });

    // Completion / Status native BMW popup
    ui.onClick('BTN_ST_POP_OK', function () { return self.closeStatusPopup(); });

    // Send tab actions
    ui.onClick('BTN_PICK_USB', function () { return self.openUsbPicker(); });
    ui.onClick('BTN_PICK_RCV', function () { return self.openReceivedFiles(true); });
    ui.onClick('BTN_SND_CANCEL', function () { return self.onCancelTransfer(); });
    ui.onClick('BTN_SND_REFRESH', function () { return self.onRefreshPeers(); });
    for (var pi = 0; pi < PEER_SLOTS; pi++) {
        (function (idx) {
            ui.onClick('SND_PEER_' + idx, function () { return self.onPeerClick(idx); });
        })(pi);
    }

    // Settings tab actions
    ui.onClick('SET_NAME', function () { return self.onNewRandomName(); });
    ui.onClick('SET_TIMER', function () { return self.onCycleTimer(); });
    ui.onClick('SET_AUTO_ACCEPT', function () { return self.onToggleAutoAccept(); });
    ui.onClick('SET_TRUSTED', function () { return self.openTrustedDevices(); });
    ui.onClick('SET_STORAGE', function () { return self.onClearAllStorage(); });
    ui.onClick('SET_DIAG', function () { return self.openDiagnostics(); });
    ui.onClick('SET_ABOUT', function () { return self.openAbout(); });

    // Received Files sub-screen
    for (var ii = 0; ii < PAGE_SIZE; ii++) {
        (function (idx) {
            ui.onClick('INBOX_SLOT_' + idx, function () { return self.onInboxSlotClick(idx); });
        })(ii);
    }
    ui.onClick('INBOX_PREV', function () {
        if (self.inboxPage > 0) { self.inboxPage--; self.renderReceivedFiles(); }
    });
    ui.onClick('INBOX_NEXT', function () {
        var maxP = Math.max(0, Math.ceil(self.inboxItems.length / PAGE_SIZE) - 1);
        if (self.inboxPage < maxP) { self.inboxPage++; self.renderReceivedFiles(); }
    });
    ui.onClick('BTN_CLEAR_INBOX', function () { return self.onClearInbox(); });

    // File Details sub-screen
    ui.onClick('BTN_DET_USB', function () { return self.onCopyDetailToUSB(); });
    ui.onClick('BTN_DET_SEND', function () { return self.onSendDetailFile(); });
    ui.onClick('BTN_DET_DELETE', function () { return self.onDeleteDetailFile(); });

    // USB Drive Picker sub-screen
    ui.onClick('PUSB_UP', function () { return self.onUsbUp(); });
    for (var u = 0; u < PAGE_SIZE; u++) {
        (function (idx) {
            ui.onClick('PUSB_SLOT_' + idx, function () { return self.onUsbSlotClick(idx); });
        })(u);
    }
    ui.onClick('PUSB_PREV', function () {
        if (self.usbPage > 0) { self.usbPage--; self.renderUsbPicker(); }
    });
    ui.onClick('PUSB_NEXT', function () {
        var list = self.usbDrive ? self.usbEntries : self.usbDrives;
        var maxP = Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1);
        if (self.usbPage < maxP) { self.usbPage++; self.renderUsbPicker(); }
    });

    // Trusted Devices sub-screen
    for (var ti = 0; ti < TRUSTED_SLOTS; ti++) {
        (function (idx) {
            ui.onClick('TR_SLOT_' + idx, function () { return self.onForgetTrustedSlot(idx); });
        })(ti);
    }

    // Session Diagnostics sub-screen
    ui.onClick('BTN_DIAG_REFRESH', function () { return self.refreshDiagnostics(); });
    ui.onClick('BTN_DIAG_LOG', function () { return self.onToggleDebugLog(); });
    ui.onClick('BTN_DIAG_SEND_LOG', function () { return self.onSendDiagnosticLog(); });
    ui.onClick('BTN_DIAG_RESET', function () { return self.onForceResetSession(); });

    // Visibility listener: release idle sessions when user leaves MGU LocalSend (e.g. for Navigation),
    // while allowing an in-flight inbound transfer to finish cleanly in the background (ifIdle: true).
    if (typeof ui.onVisible === 'function') {
        ui.onVisible(function (stateName, on) {
            if (on) {
                if (self._bgTimer) {
                    clearTimeout(self._bgTimer);
                    self._bgTimer = null;
                }
                if (stateName === 'MAIN') {
                    self.refreshLocalStorage();
                }
                if (self.activeTab === 'send' && self.connected && !self.isDaemonIncompatible() && !self.sendDiscoveryLease) {
                    self.startSendDiscovery();
                }
                self.render();
                return;
            }
            if (self._bgTimer) clearTimeout(self._bgTimer);
            self._bgTimer = setTimeout(function () {
                self._bgTimer = null;
                if (!self.isAnyScreenVisible()) {
                    self.onAppBackgrounded();
                }
            }, 200);
            if (self._bgTimer && self._bgTimer.unref) self._bgTimer.unref();
        });
    }

    // Client event subscriptions
    this.client.on('connected', function () {
        self.connected = true;
        self.log.info('Connected to LocalSend daemon');
        self.render();
    });
    this.client.on('disconnected', function () {
        self.connected = false;
        self.receiveExplicitActive = false;
        self.receiveExpiresAtMs = 0;
        self.sendDiscoveryLease = false;
        self.ownOutboundSend = false;
        self.log.warn('Disconnected from LocalSend daemon');
        self.render();
    });
    this.client.on('socketError', function (err) {
        self.log.warn('LocalSend socket error: ' + (err && err.message || err));
    });
    this.client.on('state', function (st) {
        self.connected = true;
        self.state = st;
        self._syncReceiveCountdown(st);
        if (!st || (!st.receiving && !st.draining)) {
            self.receiveExplicitActive = false;
        }
        if (!st || !st.discovering) {
            self.sendDiscoveryLease = false;
        }
        self.handleIncomingStateChange(st);
        self.render();
    });
    this.client.on('transfer_done', function (ev) {
        self.handleTransferDone(ev);
    });
    this.client.on('receive_revoked', function (ev) {
        self.receiveExplicitActive = false;
        self.receiveExpiresAtMs = 0;
        if (self.state) {
            self.state = Object.assign({}, self.state, {
                receiving: false,
                draining: false,
                receiveOwner: (ev && ev.reason === 'preempted') ? 'other' : 'none',
                remainingSec: 0,
                pendingIncoming: null
            });
        }
        if (self.popupOpen) {
            self.popupOpen = false;
            self.lastPromptedTransferId = null;
            self.ui.close('INCOMING_POPUP');
        }
        if (ev && ev.reason === 'preempted') {
            self.setReceiveNotice("已切换到其他应用接收。");
        } else {
            self.setReceiveNotice("接收会话已结束。");
        }
        self.render();
    });

    this.syncToolbarSelection();
    this.render();
};

LocalSendUIController.prototype.onAppBackgrounded = function () {
    var self = this;
    if (this.popupOpen) {
        this.popupOpen = false;
        this.lastPromptedTransferId = null;
        this.ui.close('INCOMING_POPUP');
    }
    this.closeStatusPopup();
    if (!this.connected) return Promise.resolve();

    var tasks = [];
    var hasOut = !!(this.state && this.state.activeTransfer && this.state.activeTransfer.direction === 'out');
    if (this.sendDiscoveryLease && !hasOut) {
        this.sendDiscoveryLease = false;
        tasks.push(this.client.stopDiscovery().then(function (r) {
            if (r && r.state) self.state = r.state;
        }).catch(function () {}));
    }
    var ownsRcv = !!(this.state && this.state.receiving && this.state.receiveOwner === 'self');
    if (ownsRcv || this.receiveExplicitActive) {
        this.receiveExplicitActive = false;
        tasks.push(this.client.stopReceive({ ifIdle: true }).then(function (r) {
            if (r && r.state) self.state = r.state;
        }).catch(function () {}));
    }
    return Promise.all(tasks);
};

LocalSendUIController.prototype.syncToolbarSelection = function () {
    var self = this;
    var tab = this.activeTab;
    var desired = [
        ['TB_RECEIVE', tab === 'receive' ? 'tab_receive_active.png' : 'tab_receive.png'],
        ['TB_SEND', tab === 'send' ? 'tab_send_active.png' : 'tab_send.png'],
        ['TB_SETTINGS', tab === 'settings' ? 'tab_settings_active.png' : 'tab_settings.png']
    ];
    var setter = this.setToolbarIcon || (this.ui && typeof this.ui.toolbarIcon === 'function'
        ? function (name, icon) { return self.ui.toolbarIcon(name, icon); }
        : null);
    desired.forEach(function (pair) {
        var name = pair[0];
        var icon = pair[1];
        if (self.toolbarIcons[name] === icon) return;
        self.toolbarIcons[name] = icon;
        if (setter) {
            Promise.resolve(setter(name, icon)).catch(function () {});
        }
    });
};

LocalSendUIController.prototype.switchTab = function (tab) {
    var prev = this.activeTab;
    this.activeTab = tab;
    this.confirmKey = null;
    this.syncToolbarSelection();

    if (tab === 'send') {
        this.refreshLocalStorage();
        this.refreshUsbDrives();
        if (this.connected && !this.isDaemonIncompatible() && !this.sendDiscoveryLease) {
            this.startSendDiscovery();
        }
    } else if (prev === 'send' && this.sendDiscoveryLease) {
        var hasOutTransfer = !!(this.state && this.state.activeTransfer && this.state.activeTransfer.direction === 'out');
        if (!hasOutTransfer && this.connected) {
            this.sendDiscoveryLease = false;
            this.client.stopDiscovery().catch(function () {});
        }
    } else if (tab === 'receive' || tab === 'settings') {
        this.refreshLocalStorage();
    }

    this.render();
};

LocalSendUIController.prototype.startSendDiscovery = function () {
    var self = this;
    if (!this.connected) return Promise.resolve();
    if (this.isDaemonIncompatible()) {
        this.setSendNotice("请在 MGU Store 更新 LocalSend 服务后再发送。");
        this.renderMain();
        return Promise.resolve();
    }
    this.sendDiscoveryLease = true;
    return this.client.startDiscovery(180).then(function (resp) {
        if (resp && resp.state) self.state = resp.state;
        self.render();
    }).catch(function (err) {
        self.sendDiscoveryLease = false;
        self.setSendNotice(friendlyError(err));
        self.render();
    });
};

LocalSendUIController.prototype.closeStatusPopup = function () {
    if (this.statusPopupTimer) {
        clearTimeout(this.statusPopupTimer);
        this.statusPopupTimer = null;
    }
    return this.ui.close('STATUS_POPUP');
};

LocalSendUIController.prototype.showStatusPopup = function (title, msg) {
    var self = this;
    if (!msg || this.popupOpen || !this.isAnyScreenVisible()) return Promise.resolve();
    if (this.statusPopupTimer) {
        clearTimeout(this.statusPopupTimer);
        this.statusPopupTimer = null;
    }
    return Promise.all([
        this.ui.text('ST_POP_TITLE', title || "传输完成"),
        this.ui.text('ST_POP_BODY', msg),
        this.ui.text('BTN_ST_POP_OK', "确定")
    ]).then(function () {
        return self.ui.open('STATUS_POPUP');
    }).then(function () {
        self.statusPopupTimer = setTimeout(function () {
            self.statusPopupTimer = null;
            self.ui.close('STATUS_POPUP');
        }, 4000);
        if (self.statusPopupTimer && self.statusPopupTimer.unref) {
            self.statusPopupTimer.unref();
        }
    }).catch(function () {});
};

LocalSendUIController.prototype.setReceiveNotice = function (msg) {
    this.receiveNotice = msg || '';
    this.receiveNoticeUntil = msg ? Date.now() + 6000 : 0;
};

LocalSendUIController.prototype.setSendNotice = function (msg) {
    this.sendNotice = msg || '';
    this.sendNoticeUntil = msg ? Date.now() + 6000 : 0;
};

LocalSendUIController.prototype.armConfirm = function (key) {
    var now = Date.now();
    if (this.confirmKey === key && now < this.confirmUntil) {
        this.confirmKey = null;
        this.confirmUntil = 0;
        return true;
    }
    this.confirmKey = key;
    this.confirmUntil = now + 5000;
    this.render();
    return false;
};

LocalSendUIController.prototype.isConfirmArmed = function (key) {
    return this.confirmKey === key && Date.now() < this.confirmUntil;
};

LocalSendUIController.prototype.handleIncomingStateChange = function (st) {
    var self = this;
    var pend = st && st.pendingIncoming;
    if (pend && pend.transferId && pend.transferId !== this.lastPromptedTransferId) {
        this.lastPromptedTransferId = pend.transferId;
        this.closeStatusPopup();
        this.popupOpen = true;
        this.renderIncomingPopup().then(function () {
            if (self.popupOpen) return self.ui.open('INCOMING_POPUP');
        }).catch(function () {});
    } else if (!pend && this.popupOpen) {
        this.popupOpen = false;
        this.lastPromptedTransferId = null;
        this.ui.close('INCOMING_POPUP');
    }
};

LocalSendUIController.prototype.handleTransferDone = function (ev) {
    if (!ev || !ev.transfer) return;
    var tr = ev.transfer;
    if (tr.direction === 'in') {
        if (tr.state === 'done') {
            if (Array.isArray(ev.files) && ev.files.length) {
                this.files.recordDelivered(ev.files);
            }
            this.refreshLocalStorage();
            var count = (ev.files && ev.files.length) || tr.filesDone || 1;
            var firstFile = (ev.files && ev.files[0] && ev.files[0].fileName) || tr.currentFile || '文件';
            var msg = count === 1
                ? "已保存 " + firstFile + " 到已接收文件"
                : "已保存 " + count + " 个文件到已接收文件";
            this.log.info('Receive complete: count=' + count + ' bytes=' + (tr.bytesTotal || 0) + ' from=' + (tr.peerAlias || '设备'));
            this.setReceiveNotice(msg);
            this.showStatusPopup(count > 1 ? "已收到文件" : "已收到文件", msg);
        } else if (tr.state === 'cancelled') {
            this.log.info("接收已取消");
            this.setReceiveNotice("传输已取消");
        } else if (tr.error) {
            this.log.warn('Receive failed: ' + tr.error);
            this.setReceiveNotice(friendlyError(tr.error));
        }
    } else if (tr.direction === 'out') {
        if (!this.ownOutboundSend) return;
        this.ownOutboundSend = false;
        var sentWasTempLog = !!(this.sendSelection && this.sendSelection.isTempLog);
        if (sentWasTempLog) {
            this._cleanupDiagLogTemp();
            this.sendSelection = null;
        }
        if (this.activeTab !== 'send' && this.sendDiscoveryLease && this.connected) {
            this.sendDiscoveryLease = false;
            this.client.stopDiscovery().catch(function () {});
        }
        if (tr.state === 'done') {
            var outCount = Number(tr.filesDone) || Number(tr.filesTotal) || 1;
            var okMsg = outCount > 1
                ? "已发送 " + outCount + " 个文件到 " + (tr.peerAlias || '设备')
                : "已发送 " + (tr.currentFile || '文件') + " 至 " + (tr.peerAlias || '设备');
            this.log.info('Send complete: files=' + outCount + ' bytes=' + (tr.bytesTotal || 0) + ' to=' + (tr.peerAlias || '设备'));
            this.setSendNotice(okMsg);
            this.showStatusPopup(outCount > 1 ? "文件已发送" : "文件已发送", okMsg);
        } else if (tr.state === 'cancelled') {
            this.log.info("发送已取消");
            this.setSendNotice("传输已取消");
        } else if (tr.error) {
            this.log.warn('Send failed: ' + tr.error);
            this.setSendNotice(friendlyError(tr.error));
        }
    }
    this.render();
};

// --- Action Handlers ---

LocalSendUIController.prototype.onToggleReceive = function () {
    var self = this;
    if (!this.connected) {
        this.setReceiveNotice("LocalSend 服务不可用，请查看 MGU Store。");
        this.renderMain();
        return Promise.resolve();
    }
    if (this.isDaemonIncompatible()) {
        this.setReceiveNotice("请在 MGU Store 更新 LocalSend 服务后再接收。");
        this.renderMain();
        return Promise.resolve();
    }
    var st = this.state;
    var ownsRcv = !!(st && (st.receiving || st.draining) && st.receiveOwner === 'self');
    if (ownsRcv || this.receiveExplicitActive) {
        this.receiveExplicitActive = false;
        this.receiveExpiresAtMs = 0;
        return this.client.stopReceive({ ifIdle: false }).then(function (r) {
            if (r && r.state) {
                self.state = r.state;
                self._syncReceiveCountdown(r.state);
            }
            self.setReceiveNotice('');
            self.render();
        }).catch(function (err) {
            self.setReceiveNotice(friendlyError(err));
            self.render();
        });
    }
    if (st && st.busy) {
        this.setReceiveNotice("已有传输正在进行，请等待完成后重试。");
        this.renderMain();
        return Promise.resolve();
    }
    var dur = this.getAutoOffSec();
    this.receiveExplicitActive = true;
    return this.client.startReceive({
        durationSec: dur,
        destSubdir: 'received',
        appName: 'LocalSend'
    }).then(function (r) {
        if (r && r.state) {
            self.state = r.state;
            self._syncReceiveCountdown(r.state);
        }
        self.setReceiveNotice('');
        self.render();
    }).catch(function (err) {
        self.receiveExplicitActive = false;
        self.receiveExpiresAtMs = 0;
        self.log.warn('startReceive failed: ' + (err && err.message || err));
        self.setReceiveNotice(friendlyError(err));
        self.render();
    });
};

LocalSendUIController.prototype.onRespondIncoming = function (accept) {
    var self = this;
    var pend = this.state && this.state.pendingIncoming;
    this.popupOpen = false;
    this.ui.close('INCOMING_POPUP');
    if (!pend) return Promise.resolve();
    return this.client.respondIncoming(pend.transferId, accept).then(function (r) {
        if (r && r.state) self.state = r.state;
        if (!accept) self.setReceiveNotice("已拒绝接收");
        self.render();
    }).catch(function (err) {
        self.setReceiveNotice(friendlyError(err));
        self.render();
    });
};

LocalSendUIController.prototype.onCancelTransfer = function () {
    var self = this;
    if (!this.connected) return Promise.resolve();
    return this.client.cancelTransfer().then(function (r) {
        if (r && r.state) self.state = r.state;
        self.render();
    }).catch(function (err) {
        if (self.activeTab === 'send') self.setSendNotice(friendlyError(err));
        else self.setReceiveNotice(friendlyError(err));
        self.render();
    });
};

LocalSendUIController.prototype.onRefreshPeers = function () {
    var self = this;
    if (!this.connected) {
        this.setSendNotice("LocalSend 服务不可用，请查看 MGU Store。");
        this.renderMain();
        return Promise.resolve();
    }
    if (!this.state || !this.state.active) {
        return this.startSendDiscovery();
    }
    this.setSendNotice("正在搜索附近的设备…");
    this.renderMain();
    return this.client.refreshPeers().then(function (r) {
        if (r && r.state) self.state = r.state;
        self.renderMain();
    }).catch(function (err) {
        self.setSendNotice(friendlyError(err));
        self.renderMain();
    });
};

LocalSendUIController.prototype.onPeerClick = function (idx) {
    var self = this;
    var peers = (this.state && this.state.peers) || [];
    var peer = peers[idx];
    if (!peer) return Promise.resolve();
    if (!this.sendSelection) {
        this.setSendNotice("请先从 U 盘或已接收文件中选择文件。");
        this.renderMain();
        return Promise.resolve();
    }
    if (this.state && (this.state.activeTransfer || this.state.busy)) {
        this.setSendNotice("已有传输正在进行，请等待完成后重试。");
        this.renderMain();
        return Promise.resolve();
    }
    var sel = this.sendSelection;
    this.ownOutboundSend = true;
    this.setSendNotice("正在发送 " + sel.name + " 至 " + peer.alias + '...');
    this.renderMain();

    this.log.info('Starting send: file=' + sel.name + ' size=' + (sel.size || 0) + ' peer=' + (peer.alias || peer.id));
    return this.client.sendFile(peer.id, sel.path, { title: sel.name }).then(function (r) {
        if (r && r.state) self.state = r.state;
        self.renderMain();
    }).catch(function (err) {
        self.ownOutboundSend = false;
        self.log.warn('sendFile failed: ' + (err && err.message || err) + (err && err.status ? ' status=' + err.status : ''));
        self.setSendNotice(friendlyError(err));
        self.renderMain();
    });
};

// --- Received Files & File Details (Direct Node fs) ---

LocalSendUIController.prototype.openReceivedFiles = function (pickerMode) {
    this.inboxPickerMode = !!pickerMode;
    this.inboxPage = 0;
    this.confirmKey = null;
    this.refreshLocalStorage();
    this.refreshUsbDrives();
    this.renderReceivedFiles();
    return this.ui.open('RECEIVED_FILES');
};

LocalSendUIController.prototype.onInboxSlotClick = function (idx) {
    var item = this.inboxItems[this.inboxPage * PAGE_SIZE + idx];
    if (!item) return Promise.resolve();

    if (this.inboxPickerMode) {
        this.sendSelection = {
            path: item.path,
            name: item.fileName,
            size: item.size,
            sourceLabel: "已接收文件"
        };
        this.inboxPickerMode = false;
        this.setSendNotice('');
        this.ui.close('RECEIVED_FILES');
        this.switchTab('send');
        return Promise.resolve();
    }

    this.selectedInboxItem = item;
    this.detailStatus = '';
    this.confirmKey = null;
    this.refreshUsbDrives();
    this.renderFileDetails();
    return this.ui.open('FILE_DETAILS');
};

LocalSendUIController.prototype.onClearInbox = function () {
    if (!this.inboxItems.length) return Promise.resolve();
    if (!this.armConfirm('clear_inbox')) return Promise.resolve();
    this.files.clearReceived();
    this.refreshLocalStorage();
    this.inboxPage = 0;
    if (this.sendSelection && this.sendSelection.sourceLabel === 'Received Files') {
        this.sendSelection = null;
    }
    this.renderReceivedFiles();
    this.renderMain();
    return Promise.resolve();
};

LocalSendUIController.prototype.onCopyDetailToUSB = function () {
    var self = this;
    var item = this.selectedInboxItem;
    if (!item || this._usbCopyBusy) return Promise.resolve();
    this.refreshUsbDrives();
    if (!this.usbDrives.length) {
        this.detailStatus = "请先插入 U 盘再复制文件。";
        this.renderFileDetails();
        return Promise.resolve();
    }
    var drive = this.usbDrives[0].name;
    this._usbCopyBusy = true;
    this.detailStatus = "正在复制到 " + drive + '... 0%';
    this.renderFileDetails();
    var lastPct = -1;
    return this.files.copyReceivedToUsb(item.fileName, drive, {
        onProgress: function (pct) {
            if (pct !== lastPct && (pct === 100 || pct - lastPct >= 10 || lastPct < 0)) {
                lastPct = pct;
                self.detailStatus = "正在复制到 " + drive + '... ' + pct + '%';
                self.renderFileDetails();
            }
        }
    }).then(function (res) {
        self._usbCopyBusy = false;
        self.detailStatus = "已保存至 " + res.displayPath;
        self.showStatusPopup("已复制到 U 盘", "已保存 " + res.fileName + " 至 " + drive + '/LocalSend');
        self.renderFileDetails();
    }).catch(function (err) {
        self._usbCopyBusy = false;
        self.log.warn('copyReceivedToUsb failed: ' + (err && err.message || err));
        self.detailStatus = friendlyError(err);
        self.renderFileDetails();
    });
};

LocalSendUIController.prototype.onSendDetailFile = function () {
    var item = this.selectedInboxItem;
    if (!item) return Promise.resolve();
    this.sendSelection = {
        path: item.path,
        name: item.fileName,
        size: item.size,
        sourceLabel: "已接收文件"
    };
    this.setSendNotice('');
    this.ui.close('FILE_DETAILS');
    this.ui.close('RECEIVED_FILES');
    this.switchTab('send');
    return Promise.resolve();
};

LocalSendUIController.prototype.onDeleteDetailFile = function () {
    var item = this.selectedInboxItem;
    if (!item) return Promise.resolve();
    if (!this.armConfirm('delete_file_' + item.fileName)) return Promise.resolve();
    try {
        this.files.deleteReceived(item.fileName);
        this.selectedInboxItem = null;
        if (this.sendSelection && this.sendSelection.path === item.path) {
            this.sendSelection = null;
        }
        this.refreshLocalStorage();
        this.ui.close('FILE_DETAILS');
        this.renderReceivedFiles();
        this.renderMain();
    } catch (err) {
        this.detailStatus = friendlyError(err);
        this.renderFileDetails();
    }
    return Promise.resolve();
};

// --- USB Drive Picker (Direct Node fs) ---

LocalSendUIController.prototype.openUsbPicker = function () {
    this.usbPage = 0;
    this.usbDrive = null;
    this.usbRelPath = '';
    this.usbEntries = [];
    this.refreshUsbDrives();
    if (this.usbDrives.length === 1) {
        this.browseUsbDir(this.usbDrives[0].name, '');
    } else {
        this.renderUsbPicker();
    }
    return this.ui.open('PICK_USB_FILES');
};

LocalSendUIController.prototype.browseUsbDir = function (drive, relPath) {
    this.usbDrive = drive;
    this.usbRelPath = relPath || '';
    this.usbPage = 0;
    this.usbEntries = this.files.browseUsb(drive, this.usbRelPath);
    this.renderUsbPicker();
    return Promise.resolve();
};

LocalSendUIController.prototype.onUsbUp = function () {
    if (!this.usbDrive) return Promise.resolve();
    if (!this.usbRelPath) {
        if (this.usbDrives.length > 1) {
            this.usbDrive = null;
            this.usbEntries = [];
            this.usbPage = 0;
            this.renderUsbPicker();
        }
        return Promise.resolve();
    }
    var parts = this.usbRelPath.split('/').filter(Boolean);
    parts.pop();
    return this.browseUsbDir(this.usbDrive, parts.join('/'));
};

LocalSendUIController.prototype.onUsbSlotClick = function (idx) {
    if (!this.usbDrive) {
        var drive = this.usbDrives[this.usbPage * PAGE_SIZE + idx];
        if (!drive) return Promise.resolve();
        return this.browseUsbDir(drive.name, '');
    }
    var entry = this.usbEntries[this.usbPage * PAGE_SIZE + idx];
    if (!entry) return Promise.resolve();
    if (entry.isDir) {
        return this.browseUsbDir(this.usbDrive, entry.relPath);
    }
    this.sendSelection = {
        path: entry.fullPath,
        name: entry.name,
        size: entry.size,
        sourceLabel: "U 盘（" + this.usbDrive + ')'
    };
    this.setSendNotice('');
    this.ui.close('PICK_USB_FILES');
    this.renderMain();
    return Promise.resolve();
};

// --- Settings, Diagnostics & About ---

LocalSendUIController.prototype.onNewRandomName = function () {
    var self = this;
    if (!this.connected) return Promise.resolve();
    return this.client.newRandomName().then(function (r) {
        if (r && r.state) self.state = r.state;
        self.render();
    }).catch(function () {});
};

LocalSendUIController.prototype.onCycleTimer = function () {
    var cur = this.getAutoOffSec();
    var idx = TIMER_CHOICES.indexOf(cur);
    var next = TIMER_CHOICES[(idx + 1) % TIMER_CHOICES.length];
    this.setAutoOffSec(next);
    this.render();
    return Promise.resolve();
};

LocalSendUIController.prototype.onToggleAutoAccept = function () {
    var self = this;
    if (!this.connected) return Promise.resolve();
    var next = !(this.state && this.state.autoAcceptTrusted);
    return this.client.setAutoAccept(next).then(function (r) {
        if (r && r.state) self.state = r.state;
        self.render();
    }).catch(function () {});
};

LocalSendUIController.prototype.openTrustedDevices = function () {
    this.confirmKey = null;
    this.renderTrustedDevices();
    return this.ui.open('TRUSTED_DEVICES');
};

LocalSendUIController.prototype.onForgetTrustedSlot = function (idx) {
    var self = this;
    var list = (this.state && this.state.trusted) || [];
    var dev = list[idx];
    if (!dev || !this.connected) return Promise.resolve();
    if (!this.armConfirm('forget_' + dev.fingerprint)) return Promise.resolve();
    return this.client.forgetTrusted(dev.fingerprint).then(function (r) {
        if (r && r.state) self.state = r.state;
        self.renderTrustedDevices();
        self.renderMain();
    }).catch(function () {});
};

LocalSendUIController.prototype.onClearAllStorage = function () {
    this.refreshLocalStorage();
    if (!this.inboxItems.length) return Promise.resolve();
    if (!this.armConfirm('clear_all')) return Promise.resolve();
    this.files.clearReceived();
    this.refreshLocalStorage();
    if (this.sendSelection && this.sendSelection.sourceLabel === 'Received Files') {
        this.sendSelection = null;
    }
    this.showStatusPopup("已清理存储空间", "所有已接收文件已移除。");
    this.render();
    return Promise.resolve();
};

LocalSendUIController.prototype.openDiagnostics = function () {
    var self = this;
    this.confirmKey = null;
    this.diagNotice = '';
    this.renderDiagnostics();
    return this.refreshDiagnostics().then(function () {
        return self.ui.open('DIAGNOSTICS');
    });
};

LocalSendUIController.prototype.refreshDiagnostics = function () {
    var self = this;
    if (!this.connected) {
        this.diagSnapshot = null;
        this.renderDiagnostics();
        return Promise.resolve();
    }
    return this.client.debugStatus().then(function (r) {
        self.diagSnapshot = (r && r.debug) || null;
        self.renderDiagnostics();
    }).catch(function (err) {
        self.diagNotice = friendlyError(err);
        self.renderDiagnostics();
    });
};

LocalSendUIController.prototype._sweepStaleDiagLogs = function () {
    var uid = typeof process.getuid === 'function' ? process.getuid() : 0;
    var prefix = 'mgu_localsend_log_' + uid + '_';
    try {
        if (!this.tmpDir || !fs.existsSync(this.tmpDir)) return;
        var entries = fs.readdirSync(this.tmpDir);
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].indexOf(prefix) === 0) {
                try { fs.unlinkSync(path.join(this.tmpDir, entries[i])); } catch (e) {}
            }
        }
    } catch (e) {}
};

LocalSendUIController.prototype._cleanupDiagLogTemp = function () {
    if (!this._diagLogTempPath) return;
    try { fs.unlinkSync(this._diagLogTempPath); } catch (e) {}
    this._diagLogTempPath = '';
};

LocalSendUIController.prototype._readLocalAppLogTail = function (maxBytes) {
    if (!this.dataDir) return '';
    var p = path.join(this.dataDir, 'localsend.log');
    var prev = p + '.1';
    var parts = [];
    try { if (fs.existsSync(prev)) parts.push(fs.readFileSync(prev, 'utf8')); } catch (e) {}
    try { if (fs.existsSync(p)) parts.push(fs.readFileSync(p, 'utf8')); } catch (e) {}
    var text = parts.join('');
    if (text.length > maxBytes) {
        var sliced = text.slice(text.length - maxBytes);
        var nl = sliced.indexOf('\n');
        return nl >= 0 ? sliced.slice(nl + 1) : sliced;
    }
    return text;
};

LocalSendUIController.prototype.onToggleDebugLog = function () {
    var self = this;
    if (!this.connected || typeof this.client.setDebugLog !== 'function') {
        this.diagNotice = "LocalSend 服务不可用。";
        this.renderDiagnostics();
        return Promise.resolve();
    }
    var cur = !!((this.diagSnapshot && this.diagSnapshot.debugLog) || (this.state && this.state.debugLog));
    var next = !cur;
    return this.client.setDebugLog(next).then(function (r) {
        if (r && r.state) self.state = r.state;
        if (r && r.debug) self.diagSnapshot = r.debug;
        self.log.info("诊断日志" + (next ? 'enabled' : 'disabled'));
        self.diagNotice = next
            ? "已开启详细诊断日志。"
            : "已关闭详细诊断日志。";
        self.renderDiagnostics();
    }).catch(function (err) {
        self.log.warn('setDebugLog failed: ' + (err && err.message || err));
        self.diagNotice = friendlyError(err);
        self.renderDiagnostics();
    });
};

LocalSendUIController.prototype.onSendDiagnosticLog = function () {
    var self = this;
    if (!this.connected) {
        this.diagNotice = "LocalSend 服务不可用。";
        this.renderDiagnostics();
        return Promise.resolve();
    }
    if (this.isDaemonIncompatible()) {
        this.diagNotice = "请先在 MGU Store 中更新 LocalSend 服务。";
        this.renderDiagnostics();
        return Promise.resolve();
    }

    var daemonLogPromise = typeof this.client.getDebugLog === 'function'
        ? this.client.getDebugLog().then(function (r) { return (r && r.logText) ? String(r.logText) : ''; })
            .catch(function (err) {
                self.log.warn('getDebugLog failed: ' + (err && err.message || err));
                return '(daemon log unavailable: ' + (err && err.message || err) + ')';
            })
        : Promise.resolve('');

    return daemonLogPromise.then(function (daemonText) {
        var appText = self._readLocalAppLogTail(32 * 1024);
        var st = self.state || {};
        var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        var report = [
            '=== MGU LocalSend Diagnostic Log ===',
            'Timestamp: ' + new Date().toISOString(),
            'App Version: ' + self.appVersion,
            'Service Version: ' + (st.version || 'unknown'),
            'Verbose Logging: ' + (st.debugLog ? 'on' : 'off'),
            'Received Files: ' + self.inboxItems.length + ' (' + formatBytes(self.inboxTotalBytes) + ')',
            '',
            '--- App Log (localsend.log) ---',
            appText || '(empty)',
            '',
            '--- Service Log (daemon.log) ---',
            daemonText || '(empty)',
            ''
        ].join('\n');

        var uid = typeof process.getuid === 'function' ? process.getuid() : 0;
        var fileName = 'mgu_localsend_log_' + stamp + '.txt';
        var tmpPath = path.join(self.tmpDir, 'mgu_localsend_log_' + uid + '_' + Date.now() + '.txt');
        self._cleanupDiagLogTemp();
        fs.writeFileSync(tmpPath, report, { encoding: 'utf8', mode: 0o640 });
        self._diagLogTempPath = tmpPath;

        self.sendSelection = {
            path: tmpPath,
            name: fileName,
            size: Buffer.byteLength(report, 'utf8'),
            sourceLabel: "诊断日志",
            isTempLog: true
        };
        self.setSendNotice("请选择接收诊断日志的手机。");
        self.ui.close('DIAGNOSTICS');
        self.switchTab('send');
    }).catch(function (err) {
        self.log.warn('onSendDiagnosticLog failed: ' + (err && err.message || err));
        self.diagNotice = friendlyError(err);
        self.renderDiagnostics();
    });
};

LocalSendUIController.prototype.onForceResetSession = function () {
    var self = this;
    if (!this.connected) return Promise.resolve();
    if (!this.armConfirm('diag_reset')) return Promise.resolve();
    return this.client.debugForceReset().then(function (r) {
        if (r && r.state) self.state = r.state;
        self.diagSnapshot = (r && r.debug) || null;
        self.receiveExplicitActive = false;
        self.sendDiscoveryLease = false;
        self.ownOutboundSend = false;
        self.diagNotice = "所有活动会话已重置。";
        self.render();
    }).catch(function (err) {
        self.diagNotice = friendlyError(err);
        self.renderDiagnostics();
    });
};

LocalSendUIController.prototype.openAbout = function () {
    var self = this;
    return Promise.resolve(this.renderAbout()).then(function () {
        return self.ui.open('ABOUT');
    });
};

LocalSendUIController.prototype.onVehicleSleep = function () {
    this._cleanupDiagLogTemp();
    this.receiveExplicitActive = false;
    this.sendDiscoveryLease = false;
    if (this._bgTimer) {
        clearTimeout(this._bgTimer);
        this._bgTimer = null;
    }
    if (this.statusPopupTimer) {
        clearTimeout(this.statusPopupTimer);
        this.statusPopupTimer = null;
    }
    if (this.connected) {
        if (this.state && (this.state.receiving || this.state.draining) && this.state.receiveOwner === 'self') {
            this.client.stopReceive({ ifIdle: false }).catch(function () {});
        }
        if (this.state && this.state.discovering) {
            this.client.stopDiscovery().catch(function () {});
        }
    }
};

// --- Rendering ---

LocalSendUIController.prototype.render = function () {
    this.renderMain();
    if (this.popupOpen) this.renderIncomingPopup();
    if (this.ui.isVisible && this.ui.isVisible('RECEIVED_FILES')) this.renderReceivedFiles();
    if (this.ui.isVisible && this.ui.isVisible('FILE_DETAILS')) this.renderFileDetails();
    if (this.ui.isVisible && this.ui.isVisible('PICK_USB_FILES')) this.renderUsbPicker();
    if (this.ui.isVisible && this.ui.isVisible('TRUSTED_DEVICES')) this.renderTrustedDevices();
    if (this.ui.isVisible && this.ui.isVisible('DIAGNOSTICS')) this.renderDiagnostics();
    if (this.ui.isVisible && this.ui.isVisible('ABOUT')) this.renderAbout();
};

LocalSendUIController.prototype.renderMain = function () {
    var ui = this.ui;
    var st = this.state;
    var tab = this.activeTab;

    var titleSuffix = tab === 'send' ? "发送" : (tab === 'settings' ? "设置" : "接收");
    ui.text('MAIN_TITLE', "LocalSend 文件传输 · " + titleSuffix);

    var showRcv = tab === 'receive';
    var showSnd = tab === 'send';
    var showSet = tab === 'settings';

    // --- 1. RECEIVE PANE ---
    ui.visible('RCV_HDR', showRcv);
    ui.visible('RCV_STATUS', showRcv);
    ui.visible('RCV_HINT', showRcv);
    ui.visible('BTN_TOGGLE_RCV', showRcv);
    ui.visible('BTN_RECEIVED_FILES', showRcv);

    var rcvNotice = Date.now() < this.receiveNoticeUntil ? this.receiveNotice : '';
    var tr = st && st.activeTransfer;
    var incomingTr = tr && tr.direction === 'in' ? tr : null;
    var pend = st && st.pendingIncoming;
    var inCount = this.inboxItems.length;
    var inBytes = this.inboxTotalBytes;

    if (showRcv) {
        ui.text('RCV_HDR', "接收");
        if (!this.connected || !st) {
            ui.text('RCV_STATUS', "服务不可用");
            ui.text('RCV_HINT', "请在 MGU Store 安装或重启 LocalSend 服务。");
            ui.cells('BTN_TOGGLE_RCV', 0, { Text1stRow: "开始接收", Text2ndRow: "服务不可用" });
            ui.visible('BTN_OPEN_INCOMING', false);
            ui.visible('BTN_CANCEL_RCV', false);
        } else if (this.isDaemonIncompatible()) {
            ui.text('RCV_STATUS', "服务需要更新");
            ui.text('RCV_HINT', "请在 MGU Store 更新 LocalSend 服务后再接收。");
            ui.cells('BTN_TOGGLE_RCV', 0, { Text1stRow: "开始接收", Text2ndRow: "请在 MGU Store 更新" });
            ui.visible('BTN_OPEN_INCOMING', false);
            ui.visible('BTN_CANCEL_RCV', false);
        } else {
            var alias = st.alias || 'My BMW';
            var timerStr = formatTimerLabel(this.getAutoOffSec());
            var isReceiving = !!(st.receiving && st.receiveOwner === 'self');
            var isDraining = !!(st.draining && st.receiveOwner === 'self');

            if (isReceiving) {
                var remSec = this.getRemainingReceiveSec();
                var cd = remSec > 0 ? '（' + formatCountdown(remSec) + " 后关闭）" : '';
                ui.text('RCV_STATUS', "附近设备可发现" + cd + " · 车辆名称：" + alias);
                if (incomingTr) {
                    ui.text('RCV_HINT', "正在接收 " + (incomingTr.peerAlias || '设备') + " 发来的 " +
                        (incomingTr.currentFile || '文件') + ' (' + (incomingTr.percent || 0) + '%)');
                } else if (rcvNotice) {
                    ui.text('RCV_HINT', rcvNotice);
                } else {
                    ui.text('RCV_HINT', "在连接车载 Wi-Fi 的手机或电脑上打开 LocalSend，选择 " + alias + '。');
                }
                ui.cells('BTN_TOGGLE_RCV', 0, { Text1stRow: "停止接收", Text2ndRow: "立即离线" });
            } else if (isDraining) {
                ui.text('RCV_STATUS', "正在完成传输 · 车辆名称：" + alias);
                if (incomingTr) {
                    ui.text('RCV_HINT', "正在接收 " + (incomingTr.peerAlias || '设备') + " 发来的 " +
                        (incomingTr.currentFile || '文件') + ' (' + (incomingTr.percent || 0) + '%)');
                } else {
                    ui.text('RCV_HINT', "正在完成当前文件传输…");
                }
                ui.cells('BTN_TOGGLE_RCV', 0, { Text1stRow: "停止接收", Text2ndRow: "取消传输并离线" });
            } else {
                ui.text('RCV_STATUS', (st.busy ? "忙碌" : "离线") + " · 车辆名称：" + alias);
                if (rcvNotice) {
                    ui.text('RCV_HINT', rcvNotice);
                } else if (st.busy) {
                    ui.text('RCV_HINT', "其他应用正在传输文件，请等传输完成后再接收。");
                } else if (st.receiveOwner === 'other') {
                    ui.text('RCV_HINT', "其他应用正在等待接收，点击开始接收可切换到本应用。");
                } else {
                    ui.text('RCV_HINT', "准备好后请开启接收，自动关闭时间为 " + timerStr + '.');
                }
                ui.cells('BTN_TOGGLE_RCV', 0, {
                    Text1stRow: "开始接收",
                    Text2ndRow: st.busy
                        ? "其他传输进行中，暂不可用"
                        : (st.receiveOwner === 'other'
                            ? "切换至本应用接收，持续 " + timerStr
                            : "允许附近设备发现，持续 " + timerStr)
                });
            }

            ui.visible('BTN_OPEN_INCOMING', !!pend);
            if (pend) {
                var fc = pend.totalFiles || 1;
                ui.cells('BTN_OPEN_INCOMING', 0, {
                    Text1stRow: "待接收的文件来自 " + (pend.senderAlias || "设备"),
                    Text2ndRow: fc + (fc === 1 ? " 个文件" : " 个文件") + ' (' + formatBytes(pend.totalBytes) + "）· 打开"
                });
            }

            ui.visible('BTN_CANCEL_RCV', !!incomingTr);
        }

        ui.cells('BTN_RECEIVED_FILES', 0, {
            Text1stRow: "已接收文件",
            Text2ndRow: inCount > 0
                ? inCount + (inCount === 1 ? " 个文件" : " 个文件") + ' - ' + formatBytes(inBytes)
                : "尚未收到文件"
        });
    } else {
        ui.visible('BTN_OPEN_INCOMING', false);
        ui.visible('BTN_CANCEL_RCV', false);
    }

    // --- 2. SEND PANE ---
    ui.visible('SND_SEL_HDR', showSnd);
    ui.visible('BTN_PICK_USB', showSnd);
    ui.visible('BTN_PICK_RCV', showSnd);
    ui.visible('SND_SEP', showSnd);
    ui.visible('SND_DEV_HDR', showSnd);
    ui.visible('BTN_SND_REFRESH', showSnd);

    var sndNotice = Date.now() < this.sendNoticeUntil ? this.sendNotice : '';
    var outgoingTr = tr && tr.direction === 'out' ? tr : null;

    if (showSnd) {
        ui.text('SND_SEL_HDR', "已选文件");

        ui.visible('SND_SELECTED', !!this.sendSelection);
        if (this.sendSelection) {
            ui.text('SND_SELECTED', "已选择：" + this.sendSelection.name +
                ' (' + formatBytes(this.sendSelection.size) + ' - ' + this.sendSelection.sourceLabel + ')');
        }

        var drives = this.usbDrives || [];
        ui.cells('BTN_PICK_USB', 0, {
            Text1stRow: "从 U 盘选择",
            Text2ndRow: drives.length > 0
                ? (drives.length === 1 ? "浏览" + drives[0].name : drives.length + " 个 U 盘已连接")
                : "未插入 U 盘"
        });

        ui.cells('BTN_PICK_RCV', 0, {
            Text1stRow: "从已接收文件选择",
            Text2ndRow: inCount > 0
                ? inCount + (inCount === 1 ? " 个可用文件" : " 个可用文件")
                : "尚未收到文件"
        });

        var peers = (st && st.peers) || [];
        ui.text('SND_DEV_HDR', peers.length > 0 ? "附近设备（" + peers.length + " 个）" : "附近的设备");

        var statusLine = '';
        if (outgoingTr) {
            if (outgoingTr.state === 'cancelled') {
                statusLine = "正在取消传输…";
            } else if (outgoingTr.state === 'waiting') {
                statusLine = "正在等待 " + (outgoingTr.peerAlias || '设备') + " 接收…";
            } else {
                statusLine = "正在发送 " + (outgoingTr.currentFile || '文件') + " 至 " +
                    (outgoingTr.peerAlias || '设备') + ' (' + (outgoingTr.percent || 0) + '%)';
            }
        } else if (sndNotice) {
            statusLine = sndNotice;
        } else if (st && st.busy) {
            statusLine = "已有传输正在进行，请等待完成后再发送。";
        }
        ui.visible('SND_TR_STATUS', !!statusLine);
        if (statusLine) ui.text('SND_TR_STATUS', statusLine);
        ui.visible('BTN_SND_CANCEL', !!outgoingTr);

        ui.visible('SND_PEER_EMPTY', peers.length === 0);
        if (peers.length === 0) {
            ui.text('SND_PEER_EMPTY', !this.connected
                ? "LocalSend 服务不可用。"
                : (this.isDaemonIncompatible()
                    ? "请在 MGU Store 更新 LocalSend 服务后再发送。"
                    : "找不到附近设备。请在连接车载 Wi-Fi 的手机或电脑上打开 LocalSend。"));
        }

        for (var i = 0; i < PEER_SLOTS; i++) {
            var p = peers[i];
            ui.visible('SND_PEER_' + i, !!p);
            if (p) {
                var sub = peerSubtitle(p);
                var actionHint = this.sendSelection
                    ? "点按发送" + this.sendSelection.name
                    : "请先在上方选择文件";
                ui.cells('SND_PEER_' + i, 0, {
                    Text1stRow: p.alias || p.ip,
                    Text2ndRow: sub + '  -  ' + actionHint
                });
            }
        }
    } else {
        ui.visible('SND_SELECTED', false);
        ui.visible('SND_TR_STATUS', false);
        ui.visible('BTN_SND_CANCEL', false);
        ui.visible('SND_PEER_EMPTY', false);
        for (var j = 0; j < PEER_SLOTS; j++) ui.visible('SND_PEER_' + j, false);
    }

    // --- 3. SETTINGS PANE ---
    ui.visible('SET_HDR', showSet);
    ui.visible('SET_NAME', showSet);
    ui.visible('SET_TIMER', showSet);
    ui.visible('SET_AUTO_ACCEPT', showSet);
    ui.visible('SET_TRUSTED', showSet);
    ui.visible('SET_STORAGE', showSet);
    ui.visible('SET_DIAG', showSet);
    ui.visible('SET_ABOUT', showSet);

    if (showSet) {
        ui.text('SET_HDR', "设置");
        var curAlias = (st && st.alias) || "不可用";
        var curTimer = formatTimerLabel(this.getAutoOffSec());
        var autoAcc = !!(st && st.autoAcceptTrusted);
        var trustedCount = (st && st.trusted && st.trusted.length) || 0;

        ui.cells('SET_NAME', 0, {
            Text1stRow: "车辆名称",
            Text2ndRow: curAlias + " · 点按生成随机名称"
        });
        ui.cells('SET_TIMER', 0, {
            Text1stRow: "自动关闭时间",
            Text2ndRow: curTimer + " · 点按切换 3、5 或 10 分钟"
        });
        ui.cells('SET_AUTO_ACCEPT', 0, {
            Text1stRow: "自动接收可信设备的文件",
            Text2ndRow: autoAcc ? "开 · 接收时自动接受可信设备" : "关 · 保存前始终询问"
        });
        ui.cells('SET_TRUSTED', 0, {
            Text1stRow: "可信设备",
            Text2ndRow: trustedCount > 0 ? trustedCount + (trustedCount === 1 ? " 台设备" : " 台设备") : "无"
        });
        ui.cells('SET_STORAGE', 0, {
            Text1stRow: this.isConfirmArmed('clear_all') ? "确认清空已接收文件" : "已接收文件存储",
            Text2ndRow: this.isConfirmArmed('clear_all')
                ? "再次按下将移除所有已接收文件"
                : (inCount > 0
                    ? inCount + (inCount === 1 ? " 个文件" : " 个文件") + ' (' + formatBytes(inBytes) + "）· 按两次清空"
                    : "没有已保存的接收文件")
        });
        ui.cells('SET_DIAG', 0, {
            Text1stRow: "会话诊断",
            Text2ndRow: "查看活动会话或重置无响应的会话"
        });
        ui.cells('SET_ABOUT', 0, {
            Text1stRow: "关于",
            Text2ndRow: "LocalSend v" + this.appVersion + " · 协议和开源致谢"
        });
    }
};

LocalSendUIController.prototype.renderIncomingPopup = function () {
    var pend = this.state && this.state.pendingIncoming;
    if (!pend) return Promise.resolve();
    var files = pend.files || [];
    var names = files.slice(0, 2).map(function (f) { return f.fileName; }).join(', ');
    if (files.length > 2) names += ' +' + (files.length - 2) + " 个其他文件";
    var count = pend.totalFiles || files.length || 1;
    var body = (pend.senderAlias || "附近设备") + " 想发送 " +
        count + (count === 1 ? " 个文件" : " 个文件") + ' (' + formatBytes(pend.totalBytes) + ')' +
        (names ? ': ' + names : '');
    return Promise.all([
        this.ui.text('POP_TITLE', "待接收的传输"),
        this.ui.text('POP_BODY', body),
        this.ui.text('BTN_POP_ACCEPT', "接收文件"),
        this.ui.text('BTN_POP_DECLINE', "拒绝")
    ]);
};

LocalSendUIController.prototype.renderReceivedFiles = function () {
    var ui = this.ui;
    var list = this.inboxItems || [];
    var total = list.length;
    var start = this.inboxPage * PAGE_SIZE;

    ui.text('RECEIVED_FILES_TITLE', this.inboxPickerMode ? "选择已接收文件" : "已接收文件");
    if (total === 0) {
        ui.text('INBOX_HDR', "尚未收到文件。");
    } else if (this.inboxPickerMode) {
        ui.text('INBOX_HDR', total + (total === 1 ? " 个文件" : " 个文件") + " · 选择要发送的文件");
    } else {
        ui.text('INBOX_HDR', total + (total === 1 ? " 个文件" : " 个文件") + " · 选择文件查看详情");
    }

    for (var i = 0; i < PAGE_SIZE; i++) {
        var item = list[start + i];
        ui.visible('INBOX_SLOT_' + i, !!item);
        if (item) {
            var from = item.senderAlias ? "来自 " + item.senderAlias : "已接收文件";
            ui.cells('INBOX_SLOT_' + i, 0, {
                Text1stRow: item.fileName,
                Text2ndRow: formatBytes(item.size) + '  -  ' + from
            });
        }
    }
    ui.visible('INBOX_PREV', this.inboxPage > 0);
    ui.visible('INBOX_NEXT', start + PAGE_SIZE < total);
    ui.visible('BTN_CLEAR_INBOX', !this.inboxPickerMode && total > 0);
    if (!this.inboxPickerMode && total > 0) {
        ui.text('BTN_CLEAR_INBOX', this.isConfirmArmed('clear_inbox')
            ? "确认清空所有已接收文件"
            : "清空所有已接收文件");
    }
};

LocalSendUIController.prototype.renderFileDetails = function () {
    var ui = this.ui;
    var item = this.selectedInboxItem;
    if (!item) return;

    var from = item.senderAlias ? "来自 " + item.senderAlias : "通过车载 Wi-Fi 接收";
    ui.text('DET_NAME', item.fileName);
    ui.text('DET_META', formatBytes(item.size) + '  -  ' + from + "保存在已接收文件中");

    ui.visible('DET_STATUS', !!this.detailStatus);
    if (this.detailStatus) ui.text('DET_STATUS', this.detailStatus);

    var drives = this.usbDrives || [];
    ui.cells('BTN_DET_USB', 0, {
        Text1stRow: "复制到 U 盘",
        Text2ndRow: drives.length > 0
            ? "保存到 " + drives[0].name + '/LocalSend'
            : "请先插入 U 盘"
    });
    ui.cells('BTN_DET_SEND', 0, {
        Text1stRow: "发送至设备",
        Text2ndRow: "选中此文件后选择附近设备"
    });
    var armed = this.isConfirmArmed('delete_file_' + item.fileName);
    ui.cells('BTN_DET_DELETE', 0, {
        Text1stRow: armed ? "确认删除文件" : "删除文件",
        Text2ndRow: armed ? "再次按下将永久删除 " : "按两次从车机移除"
    });
};

LocalSendUIController.prototype.renderUsbPicker = function () {
    var ui = this.ui;
    var start = this.usbPage * PAGE_SIZE;

    if (!this.usbDrive) {
        var drives = this.usbDrives || [];
        ui.text('PUSB_HDR', drives.length > 0 ? "选择 U 盘" : "未检测到 U 盘，请插入后重新打开。");
        ui.visible('PUSB_UP', false);
        for (var d = 0; d < PAGE_SIZE; d++) {
            var drv = drives[start + d];
            ui.visible('PUSB_SLOT_' + d, !!drv);
            if (drv) {
                ui.cells('PUSB_SLOT_' + d, 0, {
                    Text1stRow: drv.name,
                    Text2ndRow: "浏览 U 盘文件"
                });
            }
        }
        ui.visible('PUSB_PREV', this.usbPage > 0);
        ui.visible('PUSB_NEXT', start + PAGE_SIZE < drives.length);
        return;
    }

    var entries = this.usbEntries || [];
    var loc = this.usbRelPath ? (this.usbDrive + '/' + this.usbRelPath) : this.usbDrive;
    ui.text('PUSB_HDR', entries.length > 0 ? loc : (loc + " · 空目录"));
    ui.visible('PUSB_UP', !!(this.usbRelPath || this.usbDrives.length > 1));
    for (var i = 0; i < PAGE_SIZE; i++) {
        var ent = entries[start + i];
        ui.visible('PUSB_SLOT_' + i, !!ent);
        if (ent) {
            ui.cells('PUSB_SLOT_' + i, 0, {
                Text1stRow: ent.isDir ? '[Folder] ' + ent.name : ent.name,
                Text2ndRow: ent.isDir ? "打开目录" : formatBytes(ent.size)
            });
        }
    }
    ui.visible('PUSB_PREV', this.usbPage > 0);
    ui.visible('PUSB_NEXT', start + PAGE_SIZE < entries.length);
};

LocalSendUIController.prototype.renderTrustedDevices = function () {
    var ui = this.ui;
    var list = (this.state && this.state.trusted) || [];
    ui.text('TR_HDR', list.length > 0
        ? "接收过文件的设备会加入可信列表。按两次移除。"
        : "尚无可信设备，接收一次文件后即可信任该设备。");
    for (var i = 0; i < TRUSTED_SLOTS; i++) {
        var dev = list[i];
        ui.visible('TR_SLOT_' + i, !!dev);
        if (dev) {
            var armed = this.isConfirmArmed('forget_' + dev.fingerprint);
            ui.cells('TR_SLOT_' + i, 0, {
                Text1stRow: armed ? "确认移除 " + (dev.alias || "设备") : (dev.alias || "可信设备"),
                Text2ndRow: armed ? "再次按下从可信列表移除" : (dev.deviceModel || "按两次移除")
            });
        }
    }
};

LocalSendUIController.prototype.renderDiagnostics = function () {
    var ui = this.ui;
    var dbg = this.diagSnapshot;

    ui.text('DIAG_HDR', "当前会话状态");
    if (!this.connected) {
        ui.text('DIAG_SUMMARY', "LocalSend 服务已离线。");
        ui.text('DIAG_CLIENTS', "已连接应用：无");
    } else if (!dbg) {
        ui.text('DIAG_SUMMARY', "正在读取当前会话状态…");
        ui.text('DIAG_CLIENTS', '');
    } else {
        var lines = [];
        if (dbg.sharingActive) {
            var endpoint = dbg.localIp ? (dbg.localIp + ':' + dbg.port) : ("端口 " + dbg.port);
            lines.push("无线连接：活动（" + endpoint + ', ' + (dbg.peerCount || 0) + " 台附近设备）");
        } else {
            lines.push("无线连接：空闲（离线）");
        }

        if (dbg.receiveLease) {
            var rl = dbg.receiveLease;
            var ownerLabel = rl.appName ? (rl.appName + ' [' + rl.ownerApp + ']') : rl.ownerApp;
            var stateLabel = rl.state === 'draining'
                ? "正在后台完成"
                : (rl.state === 'transferring' ? 'receiving' : ('waiting, ' + formatCountdown(rl.remainingSec) + " 剩余"));
            lines.push("接收会话：" + ownerLabel + ' (' + stateLabel + ')');
        } else {
            lines.push("接收会话：无");
        }

        if (dbg.activeTransfer) {
            var at = dbg.activeTransfer;
            var dirLabel = at.direction === 'in' ? "正在接收 " : "正在发送 ";
            lines.push("当前传输：" + dirLabel + " 应用：" + (at.ownerApp || 'app') +
                ' (' + (at.filesDone || 0) + '/' + (at.filesTotal || 1) + ', ' + (at.percent || 0) + '%)');
        } else {
            lines.push("当前传输：无");
        }

        lines.push("发现会话：" + (dbg.discoveryLeaseCount || 0));
        ui.text('DIAG_SUMMARY', lines.join('\n'));

        var clients = dbg.connectedClients || [];
        if (!clients.length) {
            ui.text('DIAG_CLIENTS', "已连接应用：无");
        } else {
            var tags = clients.map(function (c) {
                var roles = [];
                if (c.ownsReceive) roles.push('receive');
                if (c.discoveryLeases > 0) roles.push('discovery');
                return c.appId + (roles.length ? ' (' + roles.join(', ') + ')' : '');
            });
            ui.text('DIAG_CLIENTS', "已连接应用：" + tags.join(', '));
        }
    }

    ui.visible('DIAG_NOTICE', !!this.diagNotice);
    if (this.diagNotice) ui.text('DIAG_NOTICE', this.diagNotice);

    ui.cells('BTN_DIAG_REFRESH', 0, {
        Text1stRow: "刷新状态",
        Text2ndRow: "刷新当前会话和传输所属应用"
    });
    var debugOn = !!((dbg && dbg.debugLog) || (this.state && this.state.debugLog));
    ui.cells('BTN_DIAG_LOG', 0, {
        Text1stRow: "诊断日志",
        Text2ndRow: debugOn
            ? "开 · 保存详细记录以排查故障"
            : "关 · 仅记录基本错误"
    });
    ui.cells('BTN_DIAG_SEND_LOG', 0, {
        Text1stRow: "发送诊断日志",
        Text2ndRow: "向手机发送故障排查日志"
    });
    var armed = this.isConfirmArmed('diag_reset');
    ui.cells('BTN_DIAG_RESET', 0, {
        Text1stRow: armed ? "确认重置当前会话" : "重置当前会话",
        Text2ndRow: armed
            ? "再次按下将关闭所有应用的活动会话"
            : "其他应用的传输会话无响应时使用"
    });
};

LocalSendUIController.prototype.renderAbout = function () {
    var ui = this.ui;
    var protoVer = (this.state && this.state.protocolVersion) || '2.2';
    var lines = [
        "LocalSend 文件传输 · 版本 " + this.appVersion,
        "LocalSend 协议 v" + protoVer + " 兼容",
        '',
        "适用于 BMW iDrive 的非官方开源客户端，与 LocalSend 无隶属关系，未经其背书。",
        '',
        "开源致谢：",
        '- localgo (bethropolis/localgo) - MIT License',
        "提供 LocalSend 协议、设备发现与传输功能。",
        '',
        '- idrive7-apps kit (cauliflowermossgrape/idrive7-apps) - MIT License',
        "BMW iDrive 7 应用运行库和构建工具。",
        '',
        '- LocalSend Protocol Specification (localsend/protocol) - Apache-2.0 License',
        '',
        "源代码：",
        'github.com/chyiz/mgu-localsend (MIT License)'
    ];
    return ui.text('ABT_BODY', lines.join('\n'));
};

module.exports = {
    MIN_DAEMON_VERSION: MIN_DAEMON_VERSION,
    LocalSendUIController: LocalSendUIController,
    formatBytes: formatBytes,
    formatCountdown: formatCountdown,
    friendlyError: friendlyError
};

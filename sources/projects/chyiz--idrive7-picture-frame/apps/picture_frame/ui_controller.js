'use strict';
/**
 * ui_controller.js - End-to-end BMW iDrive 7 RHMI & full-screen GPU controller for Picture Frame.
 *
 * Orchestrates:
 *   - First-run WELCOME screen & automatic FRAME entry-state switching for BMW shortcuts/bookmarks
 *   - USB photo folder browser with multi-select, one-tap folder import, and live right-hand preview
 *   - Optional LocalSend service probe (v0.2.3+ check + chyiz/mgu-apps install/upgrade guidance)
 *     and scoped per-app photo receive with modal Accept/Decline & automatic import
 *   - My Photos library with live cropped previews, enable/disable toggle, Photo Detail, & Reorder
 *   - Full-screen 1920x720 GPU Picture Frame Mode (click anywhere for overlay menu) + RHMI fallback
 *   - Full-screen GPU Crop & Position Editor (multi-touch + HUD + iDrive controller) + RHMI fallback
 *   - Slideshow Settings (duration, startup/playback order, transition) & clean Exit App
 *
 * Strict Node 8.16.2 (ES2017): no optional chaining, no ??, no object spread.
 */

var fs = require('fs');
var path = require('path');
var codec = require('./image_codec');
var viewport = require('./viewport');
var slideshowMod = require('./slideshow');
var lsBridge = require('./localsend_bridge');

var PAGE_SIZE = 8;
var SHOW_DELAY_MS = 320;
var FALLBACK_FRAME_W = 1600;
var FALLBACK_FRAME_H = 520;
var PREVIEW_W = 520;
var PREVIEW_H = 195;

var APP_SCREENS = [
    'FRAME', 'WELCOME', 'SETTINGS', 'MY_PHOTOS', 'PHOTO_DETAIL', 'REORDER_PHOTOS',
    'USB_BROWSER', 'LOCALSEND_RECEIVE', 'EDITOR', 'EDITOR_FALLBACK', 'ABOUT',
    'FRAME_MENU', 'INCOMING_POPUP', 'INTERVAL_POPUP', 'ORDER_POPUP', 'CONFIRM_POPUP', 'NOTICE_POPUP'
];

function formatBytes(n) {
    var num = Number(n) || 0;
    if (num < 1024) return num + ' B';
    if (num < 1024 * 1024) return (num / 1024).toFixed(num < 10 * 1024 ? 1 : 0) + ' KB';
    return (num / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatCountdown(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : String(r));
}

function friendlyImportError(err) {
    var code = err && err.code ? String(err.code) : '';
    var msg = err && err.message ? String(err.message) : '';
    if (code === 'ENOSPC' || /ENOSPC|no space/i.test(msg)) {
        return "相册存储空间不足，请先删除部分照片。";
    }
    if (code === 'ENOENT' || code === 'EACCES' || code === 'EIO' || code === 'EPERM') {
        return "无法从 U 盘读取照片。";
    }
    if (/^(Photo |Not enough storage|Unsupported or unreadable)/.test(msg)) {
        return msg;
    }
    return "无法导入所选照片。";
}

function PictureFrameController(opts) {
    opts = opts || {};
    this.ui = opts.ui;
    this.settings = opts.settings;
    this.album = opts.album;
    this.usb = opts.usb;
    this.slideshow = opts.slideshow || new slideshowMod.SlideshowController();
    this.renderer = opts.renderer || null;
    this.probeLocalSendFn = opts.probeLocalSend || lsBridge.probeLocalSend;
    this.createReceiverFn = opts.createReceiver || function (o) { return new lsBridge.LocalSendPhotoReceiver(o); };
    this.dataDir = opts.dataDir || process.cwd();
    this.version = opts.version || '0.1.0';
    this.log = opts.log || { info: function () {}, warn: function () {}, error: function () {} };
    this.showDelayMs = opts.showDelayMs !== undefined ? Number(opts.showDelayMs) : SHOW_DELAY_MS;

    this._runTag = Date.now().toString(36);
    this._stageSeq = 0;
    this._stageUseRam = true;
    this._uid = process.getuid ? process.getuid() : 0;
    this._tmpStageDir = opts.tmpStageDir || path.join('/tmp', 'mgu-pf-' + this._uid);
    this._rhmiResDir = opts.rhmiResDir || path.resolve(this.dataDir, '..', 'rhmiData', 'resources');
    this._stagedHandles = Object.create(null); // compName -> { live: [], pathCache: {} }

    // Navigation & selection state
    this.libPage = 0;
    this.selectedPhotoId = null;
    this.reorderPage = 0;
    this.reorderPickedId = null;

    // USB browser state
    this.usbDrives = [];
    this.usbDrive = null;
    this.usbRelPath = '';
    this.usbEntries = [];
    this.usbPage = 0;
    this.usbSelected = Object.create(null); // fullPath -> entry
    this.usbPreviewCache = Object.create(null); // fullPath -> stagedPngPath

    // LocalSend state
    this.lsProbe = null; // last probeLocalSend result
    this.lsReceiver = null;
    this.lsState = null;
    this.lsStatusNotice = '';
    this.lsLastPromptedId = null;
    this.lsPopupOpen = false;
    this._lsTick = null;

    // Frame / Editor active state
    this._frameActive = false;
    this._frameShowTimer = null;
    this._framePreserveSequence = false;
    this._frameStartPhotoId = null;
    this._editorOrigin = 'PHOTO_DETAIL'; // 'PHOTO_DETAIL' | 'FRAME'
    this._editorFallbackPhotoId = null;
    this._editorFallbackView = null;
    this._editorFallbackImg = null;
    this._confirmAction = null;
    this._predecodeTimer = null;
    this._fallbackCcuPressed = false;
    this._fallbackCcuPos = null;
    this._screenStack = [];
    this._exiting = false;
}

PictureFrameController.prototype.getCycleSec = function () {
    var v = this.settings && typeof this.settings.get === 'function' ? Number(this.settings.get('cycleSec')) : 15;
    return isFinite(v) && v >= 0 ? v : 15;
};

PictureFrameController.prototype.getOrderMode = function () {
    var v = this.settings && typeof this.settings.get === 'function' ? this.settings.get('orderMode') : 'ordered';
    return slideshowMod.normalizeOrderMode(v);
};

PictureFrameController.prototype.getTransition = function () {
    var v = this.settings && typeof this.settings.get === 'function' ? this.settings.get('transition') : 'fade';
    return v === 'none' ? 'none' : 'fade';
};

/* ---------------- Initialization & Wiring ---------------- */

PictureFrameController.prototype.init = function () {
    var self = this;
    var ui = this.ui;

    this._cleanupTempDir();

    // Welcome screen
    ui.onClick('BTN_WLC_USB', function () { return self.openUsbBrowser(); });
    ui.onClick('BTN_WLC_LOCALSEND', function () { return self.openLocalSend(); });
    ui.onClick('BTN_WLC_PHOTOS', function () { return self.openMyPhotos(); });
    ui.onClick('BTN_WLC_SETTINGS', function () { return self.openSettings(); });
    ui.onClick('BTN_WLC_START', function () { return self.completeSetupAndStartFrame(); });

    // Settings screen
    ui.onClick('BTN_SET_RESUME', function () { return self.resumeOrStartFrame(); });
    ui.onClick('BTN_SET_PHOTOS', function () { return self.openMyPhotos(); });
    ui.onClick('BTN_SET_ADD_USB', function () { return self.openUsbBrowser(); });
    ui.onClick('BTN_SET_ADD_LS', function () { return self.openLocalSend(); });
    ui.onClick('BTN_SET_INTERVAL', function () { return ui.open('INTERVAL_POPUP'); });
    ui.onClick('BTN_SET_ORDER', function () { return ui.open('ORDER_POPUP'); });
    ui.onClick('BTN_SET_TRANSITION', function () { return self.onToggleTransition(); });
    ui.onClick('BTN_SET_CLEAR_ALL', function () { return self.promptClearAll(); });
    ui.onClick('BTN_SET_ABOUT', function () { return self.openAbout(); });
    ui.onClick('BTN_SET_EXIT', function () { return self.exitApp(); });

    // My Photos library
    for (var li = 0; li < PAGE_SIZE; li++) {
        (function (slotIdx) {
            ui.onClick('LIB_SLOT_' + slotIdx, function () { return self.onLibrarySlotClick(slotIdx); });
            var c = ui.comp('LIB_SLOT_' + slotIdx);
            if (c && typeof c.on === 'function') {
                c.on('focus', function (ev) {
                    if (ev && (ev.focus === true || ev.value === true || (ev.focus !== false && ev.row !== undefined))) {
                        self.onLibrarySlotFocus(slotIdx);
                    }
                });
            }
        })(li);
    }
    ui.onClick('BTN_LIB_PREV', function () {
        if (self.libPage > 0) { self.libPage--; self.renderMyPhotos(); }
    });
    ui.onClick('BTN_LIB_NEXT', function () {
        var maxP = Math.max(0, Math.ceil(self.album.listPhotos().length / PAGE_SIZE) - 1);
        if (self.libPage < maxP) { self.libPage++; self.renderMyPhotos(); }
    });
    ui.onClick('BTN_LIB_REORDER', function () { return self.openReorder(); });
    ui.onClick('BTN_LIB_ADD_USB', function () { return self.openUsbBrowser(); });
    ui.onClick('BTN_LIB_ADD_LS', function () { return self.openLocalSend(); });
    ui.onClick('BTN_LIB_START', function () { return self.completeSetupAndStartFrame(); });

    // Photo Detail
    ui.onClick('BTN_DET_SHOW', function () { return self.onToggleDetailEnabled(); });
    ui.onClick('BTN_DET_CROP', function () { return self.openCropEditor(self.selectedPhotoId, 'PHOTO_DETAIL'); });
    ui.onClick('BTN_DET_VIEW_NOW', function () { return self.viewPhotoFullScreen(self.selectedPhotoId); });
    ui.onClick('BTN_DET_MOVE_UP', function () { return self.onMoveDetail(-1); });
    ui.onClick('BTN_DET_MOVE_DOWN', function () { return self.onMoveDetail(1); });
    ui.onClick('BTN_DET_MOVE_FIRST', function () { return self.onMoveDetailFirst(); });
    ui.onClick('BTN_DET_DELETE', function () { return self.promptDeleteDetail(); });

    // Reorder Photos
    for (var ri = 0; ri < PAGE_SIZE; ri++) {
        (function (slotIdx) {
            ui.onClick('REO_SLOT_' + slotIdx, function () { return self.onReorderSlotClick(slotIdx); });
            var rc = ui.comp('REO_SLOT_' + slotIdx);
            if (rc && typeof rc.on === 'function') {
                rc.on('focus', function (ev) {
                    if (ev && (ev.focus === true || ev.value === true || (ev.focus !== false && ev.row !== undefined))) {
                        self.onReorderSlotFocus(slotIdx);
                    }
                });
            }
        })(ri);
    }
    ui.onClick('BTN_REO_UP', function () { return self.onReorderStep(-1); });
    ui.onClick('BTN_REO_DOWN', function () { return self.onReorderStep(1); });
    ui.onClick('BTN_REO_DONE', function () {
        self.reorderPickedId = null;
        return self.renderReorder();
    });
    ui.onClick('BTN_REO_PREV', function () {
        if (self.reorderPage > 0) { self.reorderPage--; self.renderReorder(); }
    });
    ui.onClick('BTN_REO_NEXT', function () {
        var maxP = Math.max(0, Math.ceil(self.album.listPhotos().length / PAGE_SIZE) - 1);
        if (self.reorderPage < maxP) { self.reorderPage++; self.renderReorder(); }
    });

    // USB Browser
    for (var uiIdx = 0; uiIdx < PAGE_SIZE; uiIdx++) {
        (function (slotIdx) {
            ui.onClick('USB_SLOT_' + slotIdx, function () { return self.onUsbSlotClick(slotIdx); });
            var uc = ui.comp('USB_SLOT_' + slotIdx);
            if (uc && typeof uc.on === 'function') {
                uc.on('focus', function (ev) {
                    if (ev && (ev.focus === true || ev.value === true || (ev.focus !== false && ev.row !== undefined))) {
                        self.onUsbSlotFocus(slotIdx);
                    }
                });
            }
        })(uiIdx);
    }
    ui.onClick('BTN_USB_UP', function () { return self.onUsbUp(); });
    ui.onClick('BTN_USB_PREV', function () {
        if (self.usbPage > 0) { self.usbPage--; self.renderUsbBrowser(); }
    });
    ui.onClick('BTN_USB_NEXT', function () {
        var list = self.usbDrive ? self.usbEntries : self.usbDrives;
        var maxP = Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1);
        if (self.usbPage < maxP) { self.usbPage++; self.renderUsbBrowser(); }
    });
    ui.onClick('BTN_USB_IMPORT_SEL', function () { return self.onUsbImportSelected(); });
    ui.onClick('BTN_USB_IMPORT_ALL', function () { return self.onUsbImportAllInFolder(); });
    ui.onClick('BTN_USB_REFRESH', function () { return self.refreshUsb(); });

    // LocalSend Receive screen
    ui.onClick('BTN_LS_TOGGLE', function () { return self.onLocalSendToggle(); });
    ui.onClick('BTN_LS_INCOMING', function () { return self.openIncomingPopup(); });
    ui.onClick('BTN_LS_CANCEL', function () { return self.onLocalSendCancel(); });
    ui.onClick('BTN_LS_RECHECK', function () { return self.recheckLocalSend(); });
    ui.onClick('BTN_LS_PHOTOS', function () { return self.openMyPhotos(); });

    // Software fallback Crop Editor
    ui.onClick('BTN_EDF_ZOOM_IN', function () { return self.onFallbackEditorZoom(1.15); });
    ui.onClick('BTN_EDF_ZOOM_OUT', function () { return self.onFallbackEditorZoom(1 / 1.15); });
    ui.onClick('BTN_EDF_UP', function () { return self.onFallbackEditorPan(0, -56); });
    ui.onClick('BTN_EDF_DOWN', function () { return self.onFallbackEditorPan(0, 56); });
    ui.onClick('BTN_EDF_LEFT', function () { return self.onFallbackEditorPan(-56, 0); });
    ui.onClick('BTN_EDF_RIGHT', function () { return self.onFallbackEditorPan(56, 0); });
    ui.onClick('BTN_EDF_FILL', function () { return self.onFallbackEditorFill(); });
    ui.onClick('BTN_EDF_FIT', function () { return self.onFallbackEditorFit(); });
    ui.onClick('BTN_EDF_RESET', function () { return self.onFallbackEditorReset(); });
    ui.onClick('BTN_EDF_SAVE', function () { return self.onFallbackEditorSave(); });

    // Software fallback Frame Menu popup
    ui.onClick('BTN_FM_PREV', function () {
        return ui.close('FRAME_MENU').then(function () { return self.stepSlideshow(-1); });
    });
    ui.onClick('BTN_FM_NEXT', function () {
        return ui.close('FRAME_MENU').then(function () { return self.stepSlideshow(1); });
    });
    ui.onClick('BTN_FM_PAUSE', function () {
        self.slideshow.togglePause();
        return ui.close('FRAME_MENU');
    });
    ui.onClick('BTN_FM_CROP', function () {
        var cur = self.slideshow.current();
        return ui.close('FRAME_MENU').then(function () {
            if (cur) return self.openCropEditor(cur.id, 'FRAME');
        });
    });
    ui.onClick('BTN_FM_SETTINGS', function () {
        return ui.close('FRAME_MENU').then(function () { return self.openSettings(); });
    });
    ui.onClick('BTN_FM_EXIT', function () {
        return ui.close('FRAME_MENU').then(function () { return self.exitApp(); });
    });

    // LocalSend Incoming Transfer popup
    ui.onClick('BTN_LS_ACCEPT', function () { return self.onRespondIncoming(true); });
    ui.onClick('BTN_LS_DECLINE', function () { return self.onRespondIncoming(false); });

    // Interval popup
    slideshowMod.INTERVAL_CHOICES.forEach(function (sec) {
        ui.onClick('BTN_INT_' + sec, function () {
            if (self.settings) self.settings.set('cycleSec', sec, 'user');
            self.renderSettings();
            return ui.close('INTERVAL_POPUP');
        });
    });

    // Order popup
    ui.onClick('BTN_ORD_ORDERED', function () { return self.onSelectOrder('ordered'); });
    ui.onClick('BTN_ORD_SHUFFLE', function () { return self.onSelectOrder('shuffle'); });
    ui.onClick('BTN_ORD_RSTART', function () { return self.onSelectOrder('random_start_ordered'); });

    // Reusable confirm & notice popups
    ui.onClick('BTN_CNF_YES', function () { return self.onConfirmYes(); });
    ui.onClick('BTN_CNF_NO', function () {
        self._confirmAction = null;
        return ui.close('CONFIRM_POPUP');
    });
    ui.onClick('BTN_NTC_OK', function () { return ui.close('NOTICE_POPUP'); });

    // GPU FrameRenderer events
    if (this.renderer) {
        this.renderer.on('ready', function (ok) {
            if (ok && self._frameActive && self.ui.isVisible('FRAME')) {
                self._presentCurrentFrame(false);
            } else if (ok && self.ui.isVisible('EDITOR') && self.renderer.editorPhoto) {
                self._reloadGpuCurrent();
            }
        });
        this.renderer.on('action', function (act) { self.onRendererAction(act); });
        this.renderer.on('editorSave', function (photoId, newView) { self.onGpuEditorSave(photoId, newView); });
        this.renderer.on('editorCancel', function () { self.onGpuEditorCancel(); });
        this.renderer.on('closedByHmi', function () { self.onRendererClosedByHmi(); });
        this.renderer.on('needReload', function () { self._reloadGpuCurrent(); });
    }

    // Screen visibility & focus lifecycle
    ui.onVisible(function (name, visible) {
        self._onScreenVisible(name, visible);
    });
    if (typeof ui.onFocus === 'function') {
        ui.onFocus(function (name, focused) {
            self._onScreenFocus(name, focused);
        });
    }

    this.renderWelcome();
    this.renderSettings();

    // Sync initial entry state (FRAME if already configured, WELCOME on first launch)
    var entryPromise = this.syncEntryState();
    // Probe optional LocalSend availability in background
    this.refreshLocalSendProbe();
    return entryPromise;
};

PictureFrameController.prototype.syncEntryState = function () {
    var target = this.album.isSetupComplete() ? 'FRAME' : 'WELCOME';
    if (this.ui && typeof this.ui.setEntryState === 'function') {
        return Promise.resolve(this.ui.setEntryState(target)).catch(function () {});
    }
    return Promise.resolve();
};

PictureFrameController.prototype._onScreenVisible = function (name, visible) {
    if (visible) {
        if (this._exiting) return;
        var si = this._screenStack.indexOf(name);
        if (si >= 0) this._screenStack.splice(si, 1);
        this._screenStack.push(name);
    }
    if (name === 'FRAME') {
        if (visible) {
            this._enterFrameScreen();
        } else {
            this._leaveFrameScreen();
        }
        return;
    }
    if (name === 'EDITOR') {
        if (!visible && this.renderer && this.renderer.mode === 'editor') {
            this.renderer.hide();
        }
        return;
    }
    if (name === 'WELCOME' && visible) {
        this.renderWelcome();
        this.refreshLocalSendProbe();
        return;
    }
    if (name === 'SETTINGS' && visible) {
        if (this.renderer) this.renderer.hide();
        this.renderSettings();
        this.refreshLocalSendProbe();
        return;
    }
    if (name === 'MY_PHOTOS' && visible) {
        this.renderMyPhotos();
        return;
    }
    if (name === 'PHOTO_DETAIL' && visible) {
        this.renderPhotoDetail();
        return;
    }
    if (name === 'REORDER_PHOTOS' && visible) {
        this.renderReorder();
        return;
    }
    if (name === 'LOCALSEND_RECEIVE' && !visible && !this.lsPopupOpen) {
        // Stop idle receive cleanly when user navigates away from LocalSend screen
        if (this.lsReceiver) {
            this.lsReceiver.stopReceiving({ ifIdle: true });
        }
        this._stopLsTick();
    }
};

PictureFrameController.prototype._onScreenFocus = function (name, focused) {
    if (name === 'FRAME') {
        if (!focused) {
            // Popup, voice assistant, or system overlay took focus -> pause & hide GPU layer
            this.slideshow.stopTimer();
            this._cancelFrameShowTimer();
            if (this.renderer && this.renderer.mode === 'viewer') {
                this.renderer.hide();
            }
        } else if (this.ui.isVisible('FRAME')) {
            this._presentCurrentFrame(false);
        }
        return;
    }
    if (name === 'EDITOR') {
        if (!focused && this.renderer && this.renderer.mode === 'editor') {
            this.renderer.hide();
        } else if (focused && this.ui.isVisible('EDITOR') && this.renderer && this.renderer.editorPhoto) {
            var photo = this.album.getPhoto(this.renderer.editorPhoto.id);
            var img = photo ? this.album.decodePhoto(photo.id) : null;
            if (photo && img) {
                this.renderer.showEditor(photo, img);
            }
        }
    }
};

/* ---------------- Full-Screen Picture Frame Lifecycle ---------------- */

PictureFrameController.prototype._closeNonFrameScreens = function () {
    var toClose = [];
    for (var i = this._screenStack.length - 1; i >= 0; i--) {
        if (this._screenStack[i] !== 'FRAME') {
            toClose.push(this._screenStack[i]);
        }
    }
    this._screenStack = this._screenStack.indexOf('FRAME') >= 0 ? ['FRAME'] : [];
    var ui = this.ui;
    return Promise.all(toClose.map(function (name) {
        return Promise.resolve(ui.close(name)).catch(function () {});
    }));
};

PictureFrameController.prototype.completeSetupAndStartFrame = function () {
    var active = this.album.listEnabledPhotos();
    if (!active.length) {
        return this.showNotice("没有可播放的照片", "请添加照片并在我的照片中将其设为播放。");
    }
    var self = this;
    this.album.setSetupComplete(true);
    this._framePreserveSequence = false;
    this._frameStartPhotoId = null;
    return this.syncEntryState().then(function () {
        return self.ui.open('FRAME');
    }).then(function () {
        return self._closeNonFrameScreens();
    });
};

PictureFrameController.prototype.resumeOrStartFrame = function () {
    var active = this.album.listEnabledPhotos();
    if (!active.length) {
        return this.showNotice("没有可播放的照片", "请至少添加一张照片再播放。");
    }
    var self = this;
    this.album.setSetupComplete(true);
    this._framePreserveSequence = true;
    this._frameStartPhotoId = null;
    return this.syncEntryState().then(function () {
        return self.ui.open('FRAME');
    }).then(function () {
        return self._closeNonFrameScreens();
    });
};

PictureFrameController.prototype.viewPhotoFullScreen = function (photoId) {
    var photo = this.album.getPhoto(photoId);
    if (!photo) return Promise.resolve();
    if (!photo.enabled) {
        this.album.setPhotoEnabled(photo.id, true);
    }
    var self = this;
    this.album.setSetupComplete(true);
    this._framePreserveSequence = false;
    this._frameStartPhotoId = photo.id;
    return this.syncEntryState().then(function () {
        return self.ui.open('FRAME');
    }).then(function () {
        return self._closeNonFrameScreens();
    });
};

PictureFrameController.prototype._cancelFrameShowTimer = function () {
    if (this._frameShowTimer) {
        clearTimeout(this._frameShowTimer);
        this._frameShowTimer = null;
    }
};

PictureFrameController.prototype._enterFrameScreen = function () {
    var enabled = this.album.listEnabledPhotos();
    if (!enabled.length) {
        this.album.setSetupComplete(false);
        this.syncEntryState();
        this.renderWelcome();
        this.ui.open('WELCOME');
        return;
    }

    this._frameActive = true;
    var orderMode = this.getOrderMode();

    if (this._framePreserveSequence && this.slideshow.current()) {
        this.slideshow.syncPhotos(enabled, orderMode);
    } else {
        this.slideshow.resetForBoot(enabled, orderMode, {
            startPhotoId: this._frameStartPhotoId || null
        });
    }
    this._framePreserveSequence = false;
    this._frameStartPhotoId = null;

    var self = this;
    this._cancelFrameShowTimer();
    var showNow = function () {
        self._frameShowTimer = null;
        if (!self._frameActive || !self.ui.isVisible('FRAME')) return;
        self._presentCurrentFrame(false);
    };

    if (this.showDelayMs > 0 && this.renderer) {
        this._frameShowTimer = setTimeout(showNow, this.showDelayMs);
        if (this._frameShowTimer.unref) this._frameShowTimer.unref();
    } else {
        showNow();
    }
};

PictureFrameController.prototype._leaveFrameScreen = function () {
    this._frameActive = false;
    this._cancelFrameShowTimer();
    this._cancelPredecode();
    this.slideshow.stopTimer();
    if (this.renderer && this.renderer.mode === 'viewer') {
        this.renderer.hide();
    }
};

PictureFrameController.prototype._presentCurrentFrame = function (useFade) {
    if (!this._frameActive || !this.ui.isVisible('FRAME')) return;
    var photo = this.slideshow.current();
    if (!photo) return;
    var img = this.album.decodePhoto(photo.id);
    if (!img) {
        this.log.warn('could not decode photo: ' + photo.name);
        return;
    }

    var pos = this.slideshow.positionInfo();
    var cycleSec = this.getCycleSec();
    var meta = {
        index: pos.index,
        total: pos.total,
        paused: pos.paused,
        canPause: cycleSec > 0 && pos.total > 1
    };

    if (this.renderer && this.renderer.isAvailable()) {
        this.renderer.showViewerPhoto(photo, img, meta, {
            fade: Boolean(useFade && this.getTransition() === 'fade')
        });
    } else {
        // Software RHMI fallback on FRAME_GFX
        var png = codec.renderViewportPng(img, photo.view, FALLBACK_FRAME_W, FALLBACK_FRAME_H, { level: 2 });
        this._setGraphicPng('FRAME_GFX', 'Graphic', png);
    }

    var self = this;
    this.slideshow.startTimer(cycleSec, function () {
        self._presentCurrentFrame(true);
    });
    this._schedulePredecodeNext();
};

PictureFrameController.prototype._cancelPredecode = function () {
    if (this._predecodeTimer) {
        clearTimeout(this._predecodeTimer);
        this._predecodeTimer = null;
    }
};

PictureFrameController.prototype._schedulePredecodeNext = function () {
    this._cancelPredecode();
    var nextPhoto = this.slideshow.peekNext();
    if (!nextPhoto) return;
    var self = this;
    this._predecodeTimer = setTimeout(function () {
        self._predecodeTimer = null;
        if (!self._frameActive) return;
        var nextImg = self.album.decodePhoto(nextPhoto.id);
        if (nextImg && self.renderer && self.renderer.isAvailable()) {
            self.renderer.preuploadNext(nextPhoto.id, nextImg);
        }
    }, 600);
    if (this._predecodeTimer.unref) this._predecodeTimer.unref();
};

PictureFrameController.prototype.stepSlideshow = function (dir) {
    var next = dir < 0 ? this.slideshow.prev() : this.slideshow.next();
    if (!next) return;
    this._presentCurrentFrame(true);
};

PictureFrameController.prototype._reloadGpuCurrent = function () {
    if (!this.renderer || !this.renderer.isAvailable()) return;
    if (this.ui.isVisible('EDITOR') && this.renderer.editorPhoto) {
        var ep = this.album.getPhoto(this.renderer.editorPhoto.id);
        var ei = ep ? this.album.decodePhoto(ep.id) : null;
        if (ep && ei) this.renderer.showEditor(ep, ei);
    } else if (this.ui.isVisible('FRAME') && this._frameActive) {
        this._presentCurrentFrame(false);
    }
};

PictureFrameController.prototype.onRendererAction = function (actionId) {
    if (actionId === 'prev') {
        this.stepSlideshow(-1);
        return;
    }
    if (actionId === 'next') {
        this.stepSlideshow(1);
        return;
    }
    if (actionId === 'pause') {
        var paused = this.slideshow.togglePause();
        if (this.renderer) {
            this.renderer.updateViewerMeta({ paused: paused });
        }
        return;
    }
    if (actionId === 'adjust') {
        var cur = this.slideshow.current();
        if (cur) {
            this.openCropEditor(cur.id, 'FRAME');
        }
        return;
    }
    if (actionId === 'settings') {
        this._framePreserveSequence = true;
        this.slideshow.stopTimer();
        if (this.renderer) this.renderer.hide();
        this.openSettings();
        return;
    }
    if (actionId === 'exit') {
        this.exitApp();
    }
};

PictureFrameController.prototype.onRendererClosedByHmi = function () {
    this.slideshow.stopTimer();
};

/**
 * Handles FrontCCU rotary controller events (used both as fallback when mgu-inputgate isn't
 * installed and to open FRAME_MENU / navigate in software fallback mode).
 */
PictureFrameController.prototype.onFrontCcu = function (v) {
    if (!v) return;
    if (this.renderer && this.renderer.isAvailable() && this.renderer.shown) {
        this.renderer.handleFrontCcuFallback(v);
        return;
    }
    // Software fallback controller handling on FRAME screen
    if (!this.ui.isVisible('FRAME') || this.ui.isVisible('FRAME_MENU')) return;
    var push = v.frontRotaryEncoderPushButton;
    var pressed = push === 1 || push === 2 || push === 'DREHGEBER_KURZ_GEDRUECKT' || push === 'DREHGEBER_LANG_GEDRUECKT';
    var justPressed = pressed && !this._fallbackCcuPressed;
    this._fallbackCcuPressed = pressed;

    if (justPressed) {
        this.openFallbackFrameMenu();
        return;
    }

    var pos = v.frontRotaryEncoderOperation;
    if (typeof pos === 'number' && pos !== 65535) {
        if (this._fallbackCcuPos !== null) {
            var d = ((pos - this._fallbackCcuPos + 32768) & 0xffff) - 32768;
            if (d > 0 && d <= 32) this.stepSlideshow(1);
            else if (d < 0 && d >= -32) this.stepSlideshow(-1);
        }
        this._fallbackCcuPos = pos;
    }
};

PictureFrameController.prototype.openFallbackFrameMenu = function () {
    var pos = this.slideshow.positionInfo();
    var title = pos.photo ? pos.photo.name : "车载相册";
    var sub = pos.total > 0 ? ("照片 " + pos.index + " / " + pos.total) : '';
    var pauseTxt = pos.paused ? "继续播放" : "暂停幻灯片";
    var self = this;
    return Promise.all([
        this.ui.text('FM_TITLE', title),
        this.ui.text('FM_SUB', sub),
        this.ui.text('BTN_FM_PAUSE', pauseTxt),
        this.ui.visible('BTN_FM_PAUSE', this.getCycleSec() > 0 && pos.total > 1)
    ]).then(function () {
        return self.ui.open('FRAME_MENU');
    });
};

PictureFrameController.prototype.exitApp = function () {
    this._exiting = true;
    this._leaveFrameScreen();
    if (this.renderer) this.renderer.hide();
    if (this.lsReceiver) {
        this.lsReceiver.stopReceiving({ ifIdle: true });
    }
    this._stopLsTick();

    var ui = this.ui;
    var seen = Object.create(null);
    var toClose = [];
    for (var s = this._screenStack.length - 1; s >= 0; s--) {
        var sn = this._screenStack[s];
        if (!seen[sn]) {
            seen[sn] = true;
            toClose.push(sn);
        }
    }
    for (var i = APP_SCREENS.length - 1; i >= 0; i--) {
        var name = APP_SCREENS[i];
        if (!seen[name] && ui.isVisible(name)) {
            seen[name] = true;
            toClose.push(name);
        }
    }
    if (!toClose.length) {
        toClose.push('FRAME');
    }
    this._screenStack = [];

    var self = this;
    var p = Promise.resolve();
    toClose.forEach(function (name) {
        p = p.then(function () {
            return Promise.resolve(ui.close(name)).catch(function () {});
        });
    });
    return p.then(function () {
        self._exiting = false;
    }, function (err) {
        self._exiting = false;
        throw err;
    });
};

/* ---------------- Welcome & Settings Screens ---------------- */

PictureFrameController.prototype._localSendSubtitle = function () {
    if (!this.lsProbe) return "从手机无线发送照片";
    if (this.lsProbe.status === 'ready') return "使用车载 Wi-Fi 无线传输照片";
    if (this.lsProbe.status === 'upgrade_required') {
        return "请升级至 v" + lsBridge.MIN_REQUIRED_VERSION + " 或更高版本，来源 " + lsBridge.STORE_REPO + ')';
    }
    return "未安装，请从此处安装 " + lsBridge.STORE_REPO;
};

PictureFrameController.prototype.renderWelcome = function () {
    var stats = this.album.getStats();
    var hasPhotos = stats.totalCount > 0;
    var hasActive = stats.enabledCount > 0;
    var countText = stats.totalCount === 1
        ? "已添加 1 张照片（" + stats.enabledCount + " 张参与播放）"
        : (stats.totalCount + " 张照片已添加（" + stats.enabledCount + " 张参与播放）");

    return Promise.all([
        this.ui.visible('WLC_COUNT', hasPhotos),
        this.ui.text('WLC_COUNT', countText),
        this.ui.cells('BTN_WLC_LOCALSEND', 0, {
            Text1stRow: "通过 LocalSend 接收",
            Text2ndRow: this._localSendSubtitle()
        }),
        this.ui.visible('BTN_WLC_PHOTOS', hasPhotos),
        this.ui.cells('BTN_WLC_PHOTOS', 0, {
            Text1stRow: "我的照片（" + stats.totalCount + ')',
            Text2ndRow: "选择照片、排序并调整取景"
        }),
        this.ui.cells('BTN_WLC_SETTINGS', 0, {
            Text1stRow: "幻灯片设置",
            Text2ndRow: slideshowMod.formatInterval(this.getCycleSec()) + ' · ' + slideshowMod.formatOrderMode(this.getOrderMode())
        }),
        this.ui.visible('BTN_WLC_START', hasActive)
    ]);
};

PictureFrameController.prototype.openSettings = function () {
    if (this.renderer) this.renderer.hide();
    var self = this;
    return this.renderSettings().then(function () {
        return self.ui.open('SETTINGS');
    });
};

PictureFrameController.prototype.renderSettings = function () {
    var stats = this.album.getStats();
    var hasActive = stats.enabledCount > 0;
    var photoSummary = stats.totalCount === 0
        ? "暂无照片"
        : (stats.totalCount + (stats.totalCount === 1 ? " 张照片" : " 张照片") + ' (' + stats.enabledCount + " 张参与播放）");
    var storageSummary = stats.totalCount + (stats.totalCount === 1 ? " 张照片" : " 张照片") + ' · ' + formatBytes(stats.totalBytes);
    var transLabel = this.getTransition() === 'fade' ? "淡入淡出" : "直接切换";

    return Promise.all([
        this.ui.visible('BTN_SET_RESUME', hasActive),
        this.ui.cells('BTN_SET_PHOTOS', 0, {
            Text1stRow: "我的照片",
            Text2ndRow: photoSummary
        }),
        this.ui.cells('BTN_SET_ADD_LS', 0, {
            Text1stRow: "通过 LocalSend 接收",
            Text2ndRow: this._localSendSubtitle()
        }),
        this.ui.cells('BTN_SET_INTERVAL', 0, {
            Text1stRow: "每张播放时长",
            Text2ndRow: slideshowMod.formatInterval(this.getCycleSec())
        }),
        this.ui.cells('BTN_SET_ORDER', 0, {
            Text1stRow: "起始位置和播放顺序",
            Text2ndRow: slideshowMod.formatOrderMode(this.getOrderMode())
        }),
        this.ui.cells('BTN_SET_TRANSITION', 0, {
            Text1stRow: "切换效果",
            Text2ndRow: transLabel
        }),
        this.ui.cells('SET_STORAGE', 0, {
            Text1stRow: "已保存的照片",
            Text2ndRow: storageSummary
        }),
        this.ui.visible('BTN_SET_CLEAR_ALL', stats.totalCount > 0),
        this.ui.cells('BTN_SET_ABOUT', 0, {
            Text1stRow: "关于",
            Text2ndRow: "车载相册 v" + this.version
        })
    ]);
};

PictureFrameController.prototype.onSelectOrder = function (mode) {
    if (this.settings) {
        this.settings.set('orderMode', slideshowMod.normalizeOrderMode(mode), 'user');
    }
    this.renderSettings();
    this.renderWelcome();
    return this.ui.close('ORDER_POPUP');
};

PictureFrameController.prototype.onToggleTransition = function () {
    var next = this.getTransition() === 'fade' ? 'none' : 'fade';
    if (this.settings) this.settings.set('transition', next, 'user');
    return this.renderSettings();
};

PictureFrameController.prototype.openAbout = function () {
    var body = [
        "车载相册 v" + this.version,
        '',
        "将 BMW iDrive 屏幕变为全屏数码相框。",
        '',
        "提示：在应用列表选中车载相册，长按实体预设键 1 至 8 中的任意一个即可设置快捷方式。",
        '',
        "照片保存在本应用内，支持 JPG、PNG 和 BMP 格式。",
        '',
        "无线接收需选装 LocalSend 服务 v" + lsBridge.MIN_REQUIRED_VERSION + " 或更高版本，来源 " + lsBridge.STORE_REPO + "，可在 MGU Store 中添加。",
        '',
        "开源软件（GPL-3.0-only）。"
    ].join('\n');
    var self = this;
    return this.ui.text('ABT_BODY', body).then(function () {
        return self.ui.open('ABOUT');
    });
};

/* ---------------- My Photos Library & Photo Detail ---------------- */

PictureFrameController.prototype.openMyPhotos = function () {
    this.libPage = 0;
    var self = this;
    return this.renderMyPhotos().then(function () {
        return self.ui.open('MY_PHOTOS');
    });
};

PictureFrameController.prototype.renderMyPhotos = function () {
    var photos = this.album.listPhotos();
    var stats = this.album.getStats();
    var totalPages = Math.max(1, Math.ceil(photos.length / PAGE_SIZE));
    if (this.libPage >= totalPages) this.libPage = totalPages - 1;
    var start = this.libPage * PAGE_SIZE;

    var hdr = photos.length > 0
        ? ("我的照片（" + stats.enabledCount + " / " + stats.totalCount + " 张已显示）")
        : "我的照片";

    var tasks = [
        this.ui.text('LIB_HDR', hdr),
        this.ui.visible('LIB_EMPTY', photos.length === 0),
        this.ui.visible('BTN_LIB_PREV', this.libPage > 0),
        this.ui.visible('BTN_LIB_NEXT', this.libPage < totalPages - 1),
        this.ui.visible('BTN_LIB_REORDER', photos.length >= 2),
        this.ui.visible('BTN_LIB_START', stats.enabledCount > 0),
        this.ui.cells('BTN_LIB_ADD_LS', 0, {
            Text1stRow: "通过 LocalSend 接收",
            Text2ndRow: this._localSendSubtitle()
        })
    ];

    for (var i = 0; i < PAGE_SIZE; i++) {
        var idx = start + i;
        var slot = 'LIB_SLOT_' + i;
        if (idx < photos.length) {
            var p = photos[idx];
            var status = p.enabled ? "显示" : "隐藏";
            var framing = viewport.describeView(p.view, p.width, p.height, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
            tasks.push(this.ui.visible(slot, true));
            tasks.push(this.ui.cells(slot, 0, {
                Text1stRow: (idx + 1) + '. ' + p.name,
                Text2ndRow: status + ' · ' + framing
            }));
        } else {
            tasks.push(this.ui.visible(slot, false));
        }
    }

    if (photos.length > 0 && start < photos.length) {
        tasks.push(this._setPreviewFromFile('LIB_PREVIEW', this.album.getThumbPath(photos[start])));
    } else {
        tasks.push(this._clearPreview('LIB_PREVIEW'));
    }

    return Promise.all(tasks);
};

PictureFrameController.prototype.onLibrarySlotFocus = function (slotIdx) {
    var photos = this.album.listPhotos();
    var idx = this.libPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= photos.length) return;
    this._setPreviewFromFile('LIB_PREVIEW', this.album.getThumbPath(photos[idx]));
};

PictureFrameController.prototype.onLibrarySlotClick = function (slotIdx) {
    var photos = this.album.listPhotos();
    var idx = this.libPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= photos.length) return Promise.resolve();
    this.selectedPhotoId = photos[idx].id;
    var self = this;
    return this.renderPhotoDetail().then(function () {
        return self.ui.open('PHOTO_DETAIL');
    });
};

PictureFrameController.prototype.renderPhotoDetail = function () {
    var photo = this.album.getPhoto(this.selectedPhotoId);
    if (!photo) return Promise.resolve();
    var photos = this.album.listPhotos();
    var idx = this.album.getPhotoIndex(photo.id);
    var srcLabel = photo.source === 'localsend' ? "通过 LocalSend 接收" : "从 U 盘复制";
    var framing = viewport.describeView(photo.view, photo.width, photo.height, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    var meta = "位置" + (idx + 1) + " / " + photos.length + ' · ' +
        photo.origWidth + 'x' + photo.origHeight + ' · ' + formatBytes(photo.fileBytes) + '\n' +
        srcLabel + ' · ' + framing;

    return Promise.all([
        this.ui.text('DET_HDR', photo.name),
        this.ui.text('DET_META', meta),
        this.ui.cells('BTN_DET_SHOW', 0, {
            Text1stRow: "加入幻灯片",
            Text2ndRow: photo.enabled ? "开 · 在相册中显示" : "关 · 不在相册中显示"
        }),
        this.ui.cells('BTN_DET_CROP', 0, {
            Text1stRow: "裁剪和调整位置",
            Text2ndRow: framing
        }),
        this.ui.visible('BTN_DET_MOVE_UP', idx > 0),
        this.ui.visible('BTN_DET_MOVE_DOWN', idx >= 0 && idx < photos.length - 1),
        this.ui.visible('BTN_DET_MOVE_FIRST', idx > 0),
        this._setPreviewFromFile('DET_PREVIEW', this.album.getThumbPath(photo))
    ]);
};

PictureFrameController.prototype.onToggleDetailEnabled = function () {
    var photo = this.album.getPhoto(this.selectedPhotoId);
    if (!photo) return Promise.resolve();
    this.album.setPhotoEnabled(photo.id, !photo.enabled);
    this.syncEntryState();
    return Promise.all([this.renderPhotoDetail(), this.renderMyPhotos(), this.renderSettings(), this.renderWelcome()]);
};

PictureFrameController.prototype.onMoveDetail = function (delta) {
    if (!this.selectedPhotoId) return Promise.resolve();
    this.album.movePhoto(this.selectedPhotoId, delta);
    return Promise.all([this.renderPhotoDetail(), this.renderMyPhotos()]);
};

PictureFrameController.prototype.onMoveDetailFirst = function () {
    if (!this.selectedPhotoId) return Promise.resolve();
    this.album.movePhotoToFirst(this.selectedPhotoId);
    return Promise.all([this.renderPhotoDetail(), this.renderMyPhotos()]);
};

PictureFrameController.prototype.promptDeleteDetail = function () {
    var photo = this.album.getPhoto(this.selectedPhotoId);
    if (!photo) return Promise.resolve();
    var self = this;
    return this.openConfirm(
        "删除照片？",
        "从相册移除“" + photo.name + "”？",
        "删除照片",
        function () {
            self.album.deletePhoto(photo.id);
            self.selectedPhotoId = null;
            self.syncEntryState();
            return Promise.all([
                self.renderMyPhotos(),
                self.renderSettings(),
                self.renderWelcome()
            ]).then(function () {
                return self.ui.close('PHOTO_DETAIL');
            });
        }
    );
};

PictureFrameController.prototype.promptClearAll = function () {
    var stats = this.album.getStats();
    if (!stats.totalCount) return Promise.resolve();
    var self = this;
    var countPhrase = stats.totalCount === 1
        ? "从相册删除这张照片？"
        : ("确定删除全部 " + stats.totalCount + " 张已保存的照片？");
    return this.openConfirm(
        "移除全部照片？",
        countPhrase,
        "全部移除",
        function () {
            self.album.clearAll();
            self.selectedPhotoId = null;
            self.syncEntryState();
            return Promise.all([
                self.renderMyPhotos(),
                self.renderSettings(),
                self.renderWelcome()
            ]).then(function () {
                return self.ui.open('WELCOME');
            });
        }
    );
};

/* ---------------- Reorder Photos Screen ---------------- */

PictureFrameController.prototype.openReorder = function () {
    this.reorderPage = 0;
    this.reorderPickedId = null;
    var self = this;
    return this.renderReorder().then(function () {
        return self.ui.open('REORDER_PHOTOS');
    });
};

PictureFrameController.prototype.renderReorder = function () {
    var photos = this.album.listPhotos();
    var totalPages = Math.max(1, Math.ceil(photos.length / PAGE_SIZE));
    if (this.reorderPage >= totalPages) this.reorderPage = totalPages - 1;
    var start = this.reorderPage * PAGE_SIZE;

    var picked = this.reorderPickedId ? this.album.getPhoto(this.reorderPickedId) : null;
    var pickedIdx = picked ? this.album.getPhotoIndex(picked.id) : -1;
    if (!picked) this.reorderPickedId = null;

    var hint = picked
        ? ("正在移动第 " + (pickedIdx + 1) + ' "' + picked.name + "”，上下移动或点击目标位置")
        : "点击照片调整顺序。";

    var tasks = [
        this.ui.text('REO_HDR', "调整顺序（" + photos.length + ')'),
        this.ui.text('REO_HINT', hint),
        this.ui.visible('BTN_REO_UP', Boolean(picked && pickedIdx > 0)),
        this.ui.visible('BTN_REO_DOWN', Boolean(picked && pickedIdx >= 0 && pickedIdx < photos.length - 1)),
        this.ui.visible('BTN_REO_DONE', Boolean(picked)),
        this.ui.visible('BTN_REO_PREV', this.reorderPage > 0),
        this.ui.visible('BTN_REO_NEXT', this.reorderPage < totalPages - 1)
    ];

    for (var i = 0; i < PAGE_SIZE; i++) {
        var idx = start + i;
        var slot = 'REO_SLOT_' + i;
        if (idx < photos.length) {
            var p = photos[idx];
            var isPicked = picked && picked.id === p.id;
            var sub = isPicked
                ? "已选中，等待移动"
                : (picked ? "点击放在这里" : (p.enabled ? "已加入幻灯片" : "隐藏"));
            tasks.push(this.ui.visible(slot, true));
            tasks.push(this.ui.cells(slot, 0, {
                Text1stRow: (isPicked ? '[Moving] ' : '') + (idx + 1) + '. ' + p.name,
                Text2ndRow: sub
            }));
        } else {
            tasks.push(this.ui.visible(slot, false));
        }
    }

    var previewPhoto = picked || (photos.length > start ? photos[start] : null);
    if (previewPhoto) {
        tasks.push(this._setPreviewFromFile('REO_PREVIEW', this.album.getThumbPath(previewPhoto)));
    } else {
        tasks.push(this._clearPreview('REO_PREVIEW'));
    }

    return Promise.all(tasks);
};

PictureFrameController.prototype.onReorderSlotFocus = function (slotIdx) {
    var photos = this.album.listPhotos();
    var idx = this.reorderPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= photos.length) return;
    this._setPreviewFromFile('REO_PREVIEW', this.album.getThumbPath(photos[idx]));
};

PictureFrameController.prototype.onReorderSlotClick = function (slotIdx) {
    var photos = this.album.listPhotos();
    var idx = this.reorderPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= photos.length) return Promise.resolve();
    var clicked = photos[idx];

    if (!this.reorderPickedId) {
        this.reorderPickedId = clicked.id;
        return this.renderReorder();
    }
    if (this.reorderPickedId === clicked.id) {
        this.reorderPickedId = null;
        return this.renderReorder();
    }
    this.album.movePhotoToIndex(this.reorderPickedId, idx);
    this.reorderPickedId = null;
    return Promise.all([this.renderReorder(), this.renderMyPhotos()]);
};

PictureFrameController.prototype.onReorderStep = function (delta) {
    if (!this.reorderPickedId) return Promise.resolve();
    var nextIdx = this.album.movePhoto(this.reorderPickedId, delta);
    if (nextIdx >= 0) {
        this.reorderPage = Math.floor(nextIdx / PAGE_SIZE);
    }
    return Promise.all([this.renderReorder(), this.renderMyPhotos()]);
};

/* ---------------- Crop & Position Editor (GPU + Software Fallback) ---------------- */

PictureFrameController.prototype.openCropEditor = function (photoId, origin) {
    var photo = this.album.getPhoto(photoId);
    if (!photo) return Promise.resolve();
    var img = this.album.decodePhoto(photo.id);
    if (!img) {
        return this.showNotice("照片不可用", "无法打开照片调整取景。");
    }

    this._editorOrigin = origin || 'PHOTO_DETAIL';
    this.slideshow.stopTimer();

    if (this.renderer && this.renderer.isAvailable()) {
        var self = this;
        return this.ui.open('EDITOR').then(function () {
            self.renderer.showEditor(photo, img);
        });
    }

    // Software fallback editor via native RHMI listWithPreview
    this._editorFallbackPhotoId = photo.id;
    this._editorFallbackImg = img;
    this._editorFallbackView = viewport.normalizeView(photo.view, img.w, img.h, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    var self2 = this;
    return this.renderFallbackEditor().then(function () {
        return self2.ui.open('EDITOR_FALLBACK');
    });
};

PictureFrameController.prototype.onGpuEditorSave = function (photoId, newView) {
    this.album.setPhotoView(photoId, newView);
    if (this.renderer) this.renderer.hide();
    var self = this;
    return this.ui.close('EDITOR').then(function () {
        return self._finishEditorReturn();
    });
};

PictureFrameController.prototype.onGpuEditorCancel = function () {
    if (this.renderer) this.renderer.hide();
    var self = this;
    return this.ui.close('EDITOR').then(function () {
        return self._finishEditorReturn();
    });
};

PictureFrameController.prototype._finishEditorReturn = function () {
    if (this._editorOrigin === 'FRAME') {
        this._framePreserveSequence = true;
        if (this.ui.isVisible('FRAME')) {
            this._presentCurrentFrame(false);
            return Promise.resolve();
        }
        return this.ui.open('FRAME');
    }
    return Promise.all([this.renderPhotoDetail(), this.renderMyPhotos()]);
};

PictureFrameController.prototype.renderFallbackEditor = function () {
    var photo = this.album.getPhoto(this._editorFallbackPhotoId);
    var img = this._editorFallbackImg;
    if (!photo || !img || !this._editorFallbackView) return Promise.resolve();

    var desc = viewport.describeView(this._editorFallbackView, img.w, img.h, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    var png = codec.renderViewportPng(img, this._editorFallbackView, PREVIEW_W, PREVIEW_H, { level: 2 });
    return Promise.all([
        this.ui.text('EDF_HDR', "调整：" + photo.name),
        this.ui.text('EDF_INFO', desc),
        this._setGraphicPng('EDF_PREVIEW', 'Illustration', png)
    ]);
};

PictureFrameController.prototype.onFallbackEditorZoom = function (factor) {
    var img = this._editorFallbackImg;
    if (!img || !this._editorFallbackView) return Promise.resolve();
    this._editorFallbackView = viewport.applyZoomAtPoint(
        this._editorFallbackView,
        factor,
        viewport.DEFAULT_VP_W * 0.5,
        viewport.DEFAULT_VP_H * 0.5,
        0,
        0,
        img.w,
        img.h,
        viewport.DEFAULT_VP_W,
        viewport.DEFAULT_VP_H
    );
    return this.renderFallbackEditor();
};

PictureFrameController.prototype.onFallbackEditorPan = function (dx, dy) {
    var img = this._editorFallbackImg;
    if (!img || !this._editorFallbackView) return Promise.resolve();
    this._editorFallbackView = viewport.applyPanDelta(
        this._editorFallbackView,
        dx,
        dy,
        img.w,
        img.h,
        viewport.DEFAULT_VP_W,
        viewport.DEFAULT_VP_H
    );
    return this.renderFallbackEditor();
};

PictureFrameController.prototype.onFallbackEditorFill = function () {
    var img = this._editorFallbackImg;
    if (!img) return Promise.resolve();
    this._editorFallbackView = viewport.makeFillView(img.w, img.h, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    return this.renderFallbackEditor();
};

PictureFrameController.prototype.onFallbackEditorFit = function () {
    var img = this._editorFallbackImg;
    if (!img) return Promise.resolve();
    this._editorFallbackView = viewport.makeFitView(img.w, img.h, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    return this.renderFallbackEditor();
};

PictureFrameController.prototype.onFallbackEditorReset = function () {
    var photo = this.album.getPhoto(this._editorFallbackPhotoId);
    var img = this._editorFallbackImg;
    if (!photo || !img) return Promise.resolve();
    this._editorFallbackView = viewport.normalizeView(photo.view, img.w, img.h, viewport.DEFAULT_VP_W, viewport.DEFAULT_VP_H);
    return this.renderFallbackEditor();
};

PictureFrameController.prototype.onFallbackEditorSave = function () {
    if (this._editorFallbackPhotoId && this._editorFallbackView) {
        this.album.setPhotoView(this._editorFallbackPhotoId, this._editorFallbackView);
    }
    this._editorFallbackImg = null;
    var self = this;
    return this.ui.close('EDITOR_FALLBACK').then(function () {
        return self._finishEditorReturn();
    });
};

/* ---------------- USB Photo Importer ---------------- */

PictureFrameController.prototype.openUsbBrowser = function () {
    this.usbSelected = Object.create(null);
    this.usbPage = 0;
    this.usbRelPath = '';
    this.usbDrive = null;
    var self = this;
    return this.refreshUsb().then(function () {
        return self.ui.open('USB_BROWSER');
    });
};

PictureFrameController.prototype.refreshUsb = function () {
    this.usbDrives = this.usb ? this.usb.listDrives() : [];
    if (this.usbDrives.length === 1) {
        this.usbDrive = this.usbDrives[0].name;
        this.usbEntries = this.usb.browse(this.usbDrive, this.usbRelPath);
    } else if (this.usbDrive) {
        var exists = this.usbDrives.some(function (d) { return d.name === this.usbDrive; }, this);
        if (exists) {
            this.usbEntries = this.usb.browse(this.usbDrive, this.usbRelPath);
        } else {
            this.usbDrive = null;
            this.usbRelPath = '';
            this.usbEntries = [];
        }
    } else {
        this.usbEntries = [];
    }
    this.usbPage = 0;
    return this.renderUsbBrowser();
};

PictureFrameController.prototype.renderUsbBrowser = function () {
    var selCount = Object.keys(this.usbSelected).length;
    var tasks = [];

    if (!this.usbDrives.length) {
        tasks.push(this.ui.text('USB_HDR', "U 盘"));
        tasks.push(this.ui.text('USB_STATUS', "未检测到 U 盘。请插入包含 JPG、PNG 或 BMP 照片的 U 盘，然后刷新列表。"));
        tasks.push(this.ui.visible('BTN_USB_UP', false));
        tasks.push(this.ui.visible('BTN_USB_PREV', false));
        tasks.push(this.ui.visible('BTN_USB_NEXT', false));
        tasks.push(this.ui.visible('BTN_USB_IMPORT_SEL', false));
        tasks.push(this.ui.visible('BTN_USB_IMPORT_ALL', false));
        for (var k = 0; k < PAGE_SIZE; k++) tasks.push(this.ui.visible('USB_SLOT_' + k, false));
        tasks.push(this._clearPreview('USB_PREVIEW'));
        return Promise.all(tasks);
    }

    if (!this.usbDrive) {
        // Multiple USB drives mounted -> let user choose drive
        var dPages = Math.max(1, Math.ceil(this.usbDrives.length / PAGE_SIZE));
        if (this.usbPage >= dPages) this.usbPage = dPages - 1;
        var dStart = this.usbPage * PAGE_SIZE;
        tasks.push(this.ui.text('USB_HDR', "选择 U 盘"));
        tasks.push(this.ui.text('USB_STATUS', "选择要浏览的 U 盘。"));
        tasks.push(this.ui.visible('BTN_USB_UP', false));
        tasks.push(this.ui.visible('BTN_USB_PREV', this.usbPage > 0));
        tasks.push(this.ui.visible('BTN_USB_NEXT', this.usbPage < dPages - 1));
        tasks.push(this.ui.visible('BTN_USB_IMPORT_SEL', false));
        tasks.push(this.ui.visible('BTN_USB_IMPORT_ALL', false));
        for (var di = 0; di < PAGE_SIZE; di++) {
            var idx = dStart + di;
            var slot = 'USB_SLOT_' + di;
            if (idx < this.usbDrives.length) {
                tasks.push(this.ui.visible(slot, true));
                tasks.push(this.ui.cells(slot, 0, {
                    Text1stRow: this.usbDrives[idx].name,
                    Text2ndRow: "U 盘 · 打开"
                }));
            } else {
                tasks.push(this.ui.visible(slot, false));
            }
        }
        tasks.push(this._clearPreview('USB_PREVIEW'));
        return Promise.all(tasks);
    }

    var folderPhotos = this.usbEntries.filter(function (e) { return !e.isDir; });
    var totalPages = Math.max(1, Math.ceil(this.usbEntries.length / PAGE_SIZE));
    if (this.usbPage >= totalPages) this.usbPage = totalPages - 1;
    var start = this.usbPage * PAGE_SIZE;
    var loc = this.usbRelPath ? (this.usbDrive + '/' + this.usbRelPath) : this.usbDrive;

    var statusMsg = this.usbEntries.length === 0
        ? "此目录没有子目录或支持的 JPG、PNG、BMP 照片。"
        : (selCount > 0
            ? (selCount + (selCount === 1 ? " 张照片" : " 张照片") + " 张已选，点击下方导入选中照片")
            : ("点按选择照片，或导入本目录全部 " + folderPhotos.length + " 张照片。"));

    tasks.push(this.ui.text('USB_HDR', loc));
    tasks.push(this.ui.text('USB_STATUS', statusMsg));
    tasks.push(this.ui.visible('BTN_USB_UP', Boolean(this.usbRelPath || this.usbDrives.length > 1)));
    tasks.push(this.ui.visible('BTN_USB_PREV', this.usbPage > 0));
    tasks.push(this.ui.visible('BTN_USB_NEXT', this.usbPage < totalPages - 1));
    tasks.push(this.ui.visible('BTN_USB_IMPORT_SEL', selCount > 0));
    tasks.push(this.ui.cells('BTN_USB_IMPORT_SEL', 0, {
        Text1stRow: "导入选中照片（" + selCount + ')',
        Text2ndRow: "复制选中照片到相册"
    }));
    tasks.push(this.ui.visible('BTN_USB_IMPORT_ALL', folderPhotos.length > 0));
    tasks.push(this.ui.cells('BTN_USB_IMPORT_ALL', 0, {
        Text1stRow: "导入本目录全部照片（" + folderPhotos.length + ')',
        Text2ndRow: "复制此目录中所有支持的照片"
    }));

    var firstPhotoEntry = null;
    for (var i = 0; i < PAGE_SIZE; i++) {
        var eIdx = start + i;
        var slotName = 'USB_SLOT_' + i;
        if (eIdx < this.usbEntries.length) {
            var ent = this.usbEntries[eIdx];
            tasks.push(this.ui.visible(slotName, true));
            if (ent.isDir) {
                tasks.push(this.ui.cells(slotName, 0, {
                    Text1stRow: ent.name + '/',
                    Text2ndRow: "目录 · 点按打开"
                }));
            } else {
                if (!firstPhotoEntry) firstPhotoEntry = ent;
                var isSel = Boolean(this.usbSelected[ent.fullPath]);
                tasks.push(this.ui.cells(slotName, 0, {
                    Text1stRow: (isSel ? '[Selected] ' : '') + ent.name,
                    Text2ndRow: formatBytes(ent.size) + (isSel ? " · 点按取消选择" : " · 点按选择")
                }));
            }
        } else {
            tasks.push(this.ui.visible(slotName, false));
        }
    }

    if (firstPhotoEntry) {
        tasks.push(this._previewUsbEntry(firstPhotoEntry));
    } else {
        tasks.push(this._clearPreview('USB_PREVIEW'));
    }

    return Promise.all(tasks);
};

PictureFrameController.prototype._previewUsbEntry = function (entry) {
    if (!entry || entry.isDir) return this._clearPreview('USB_PREVIEW');
    try {
        var cached = this.usbPreviewCache[entry.fullPath];
        if (cached && fs.existsSync(cached)) {
            return this._setPreviewFromFile('USB_PREVIEW', cached);
        }
        var decoded = codec.decodePhotoFile(entry.fullPath, { maxSide: 640 });
        if (!decoded) return this._clearPreview('USB_PREVIEW');
        var defView = viewport.makeFillView(decoded.w, decoded.h, PREVIEW_W, PREVIEW_H);
        var png = codec.renderViewportPng(decoded, defView, PREVIEW_W, PREVIEW_H, { level: 1 });
        var staged = this._stageBytes('usb_prev_' + (++this._stageSeq) + '.png', png);
        if (staged) this.usbPreviewCache[entry.fullPath] = staged;
        return this._setGraphicPng('USB_PREVIEW', 'Illustration', png);
    } catch (e) {
        return this._clearPreview('USB_PREVIEW');
    }
};

PictureFrameController.prototype.onUsbSlotFocus = function (slotIdx) {
    if (!this.usbDrive) return;
    var idx = this.usbPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= this.usbEntries.length) return;
    var ent = this.usbEntries[idx];
    if (ent.isDir) {
        this._clearPreview('USB_PREVIEW');
    } else {
        this._previewUsbEntry(ent);
    }
};

PictureFrameController.prototype.onUsbSlotClick = function (slotIdx) {
    if (!this.usbDrive) {
        var dIdx = this.usbPage * PAGE_SIZE + slotIdx;
        if (dIdx < 0 || dIdx >= this.usbDrives.length) return Promise.resolve();
        this.usbDrive = this.usbDrives[dIdx].name;
        this.usbRelPath = '';
        this.usbEntries = this.usb.browse(this.usbDrive, '');
        this.usbPage = 0;
        return this.renderUsbBrowser();
    }

    var idx = this.usbPage * PAGE_SIZE + slotIdx;
    if (idx < 0 || idx >= this.usbEntries.length) return Promise.resolve();
    var ent = this.usbEntries[idx];
    if (ent.isDir) {
        this.usbRelPath = ent.relPath;
        this.usbEntries = this.usb.browse(this.usbDrive, this.usbRelPath);
        this.usbPage = 0;
        return this.renderUsbBrowser();
    }

    if (this.usbSelected[ent.fullPath]) {
        delete this.usbSelected[ent.fullPath];
    } else {
        this.usbSelected[ent.fullPath] = ent;
    }
    return this.renderUsbBrowser();
};

PictureFrameController.prototype.onUsbUp = function () {
    if (!this.usbDrive) return Promise.resolve();
    if (!this.usbRelPath) {
        if (this.usbDrives.length > 1) {
            this.usbDrive = null;
            this.usbEntries = [];
            this.usbPage = 0;
        }
        return this.renderUsbBrowser();
    }
    var slash = this.usbRelPath.lastIndexOf('/');
    this.usbRelPath = slash >= 0 ? this.usbRelPath.slice(0, slash) : '';
    this.usbEntries = this.usb.browse(this.usbDrive, this.usbRelPath);
    this.usbPage = 0;
    return this.renderUsbBrowser();
};

PictureFrameController.prototype._importUsbBatch = function (entries) {
    var added = 0;
    var failed = 0;
    var lastErr = '';
    for (var i = 0; i < entries.length; i++) {
        try {
            this.album.importFromFile(entries[i].fullPath, {
                source: 'usb',
                displayName: entries[i].name,
                deleteSource: false
            });
            added++;
        } catch (err) {
            failed++;
            var rawErr = err && err.message ? err.message : String(err || 'unreadable');
            lastErr = friendlyImportError(err);
            this.log.warn('USB import failed for ' + entries[i].name + ': ' + rawErr);
        }
    }
    this.usbSelected = Object.create(null);
    var self = this;
    return Promise.all([
        this.renderUsbBrowser(),
        this.renderMyPhotos(),
        this.renderSettings(),
        this.renderWelcome()
    ]).then(function () {
        if (added > 0) {
            var msg = added === 1
                ? "已复制 1 张照片到相册。"
                : (added + " 张照片已复制到相册。");
            if (failed > 0) {
                msg += ' ' + failed + (failed === 1 ? " 个文件" : " 个文件") + "已跳过。";
            }
            return self.showNotice("照片已添加", msg);
        }
        return self.showNotice("导入失败", lastErr || "无法导入所选照片。");
    });
};

PictureFrameController.prototype.onUsbImportSelected = function () {
    var keys = Object.keys(this.usbSelected);
    if (!keys.length) return Promise.resolve();
    var list = keys.map(function (k) { return this.usbSelected[k]; }, this);
    return this._importUsbBatch(list);
};

PictureFrameController.prototype.onUsbImportAllInFolder = function () {
    if (!this.usbDrive) return Promise.resolve();
    var photos = this.usb.listPhotosInFolder(this.usbDrive, this.usbRelPath);
    if (!photos.length) return Promise.resolve();
    return this._importUsbBatch(photos);
};

/* ---------------- Optional LocalSend Photo Receiver ---------------- */

PictureFrameController.prototype.refreshLocalSendProbe = function () {
    var self = this;
    return Promise.resolve(this.probeLocalSendFn()).then(function (res) {
        self.lsProbe = res;
        self.renderWelcome();
        self.renderSettings();
        if (self.ui.isVisible('MY_PHOTOS')) self.renderMyPhotos();
        if (self.ui.isVisible('LOCALSEND_RECEIVE')) self.renderLocalSend();
        return res;
    }).catch(function () {
        return self.lsProbe;
    });
};

PictureFrameController.prototype.openLocalSend = function () {
    var self = this;
    this.lsStatusNotice = '';
    return this.refreshLocalSendProbe().then(function (res) {
        if (!res || res.status !== 'ready') {
            var title = (res && res.title) || "LocalSend 服务不可用";
            var msg = (res && res.message) ||
                ("未安装 LocalSend 服务，请安装版本 v" +
                    lsBridge.MIN_REQUIRED_VERSION + " 或更高版本。软件源为 " + lsBridge.STORE_REPO + "，可在 MGU Store 中添加。");
            return self.showNotice(title, msg);
        }
        return self.renderLocalSend().then(function () {
            return self.ui.open('LOCALSEND_RECEIVE');
        }).then(function () {
            return self._startLocalSendSession();
        });
    });
};

PictureFrameController.prototype.recheckLocalSend = function () {
    var self = this;
    return this.refreshLocalSendProbe().then(function (res) {
        if (res && res.status === 'ready') {
            return self._startLocalSendSession();
        }
        return self.renderLocalSend();
    });
};

PictureFrameController.prototype._ensureLsReceiver = function () {
    if (this.lsReceiver) return this.lsReceiver;
    var self = this;
    var rec = this.createReceiverFn({ log: this.log });
    this.lsReceiver = rec;

    rec.on('state', function (st) {
        self.lsState = st;
        self._handleLsStateChange(st);
    });

    rec.on('transfer_done', function (ev) {
        self._handleLsTransferDone(ev);
    });

    rec.on('receive_revoked', function () {
        self.lsStatusNotice = "其他应用正在使用 LocalSend，点击开始接收即可恢复。";
        self.renderLocalSend();
    });

    rec.on('error', function (err) {
        self.lsStatusNotice = lsBridge.friendlyReceiveError(err);
        self.renderLocalSend();
    });

    rec.on('disconnected', function () {
        self.renderLocalSend();
    });

    return rec;
};

PictureFrameController.prototype._startLocalSendSession = function () {
    var self = this;
    var rec = this._ensureLsReceiver();
    this.lsStatusNotice = '';
    this._startLsTick();
    return rec.startReceiving(lsBridge.RECEIVE_DURATION_SEC).then(function () {
        return self.renderLocalSend();
    }).catch(function (err) {
        self.lsStatusNotice = lsBridge.friendlyReceiveError(err);
        return self.renderLocalSend();
    });
};

PictureFrameController.prototype.onLocalSendToggle = function () {
    var self = this;
    if (this.lsReceiver && this.lsReceiver.active) {
        return this.lsReceiver.stopReceiving({ ifIdle: false }).then(function () {
            self.lsStatusNotice = "已停止接收。";
            return self.renderLocalSend();
        });
    }
    return this._startLocalSendSession();
};

PictureFrameController.prototype.onLocalSendCancel = function () {
    var self = this;
    if (!this.lsReceiver) return Promise.resolve();
    return this.lsReceiver.cancelTransfer().then(function () {
        self.lsStatusNotice = "传输已取消。";
        return self.renderLocalSend();
    }).catch(function () {});
};

PictureFrameController.prototype._handleLsStateChange = function (st) {
    if (st && st.pendingIncoming && st.pendingIncoming.transferId) {
        if (this.lsLastPromptedId !== st.pendingIncoming.transferId) {
            this.lsLastPromptedId = st.pendingIncoming.transferId;
            this.openIncomingPopup();
        }
    } else if (this.lsPopupOpen) {
        this.lsPopupOpen = false;
        this.ui.close('INCOMING_POPUP');
    }
    if (this.ui.isVisible('LOCALSEND_RECEIVE')) {
        this.renderLocalSend();
    }
};

PictureFrameController.prototype.openIncomingPopup = function () {
    var pend = this.lsState && this.lsState.pendingIncoming;
    if (!pend) return Promise.resolve();
    this.lsPopupOpen = true;
    var sender = pend.senderAlias || "附近的设备";
    var cnt = Number(pend.fileCount) || 1;
    var sizeStr = pend.totalSize ? (' (' + formatBytes(pend.totalSize) + ')') : '';
    var body = sender + " 想发送 " + cnt + (cnt === 1 ? " 张照片" : " 张照片") + sizeStr + " 到车载相册。";
    var self = this;
    return Promise.all([
        this.ui.text('LS_POP_TITLE', "收到照片"),
        this.ui.text('LS_POP_BODY', body)
    ]).then(function () {
        return self.ui.open('INCOMING_POPUP');
    });
};

PictureFrameController.prototype.onRespondIncoming = function (accept) {
    var pend = this.lsState && this.lsState.pendingIncoming;
    this.lsPopupOpen = false;
    var self = this;
    var p = (this.lsReceiver && pend && pend.transferId)
        ? this.lsReceiver.respondIncoming(pend.transferId, accept).catch(function (err) {
            self.lsStatusNotice = lsBridge.friendlyReceiveError(err);
        })
        : Promise.resolve();
    return p.then(function () {
        return self.ui.close('INCOMING_POPUP');
    }).then(function () {
        return self.renderLocalSend();
    });
};

PictureFrameController.prototype._handleLsTransferDone = function (ev) {
    if (!ev) return;
    if (!ev.ok) {
        this.lsStatusNotice = lsBridge.friendlyReceiveError({ message: ev.error || "传输失败" });
        this.renderLocalSend();
        return;
    }
    var files = Array.isArray(ev.files) ? ev.files : [];
    var added = 0;
    var skipped = 0;
    for (var i = 0; i < files.length; i++) {
        var f = files[i];
        if (!f || !f.path) continue;
        try {
            this.album.importFromFile(f.path, {
                source: 'localsend',
                displayName: f.fileName || path.basename(f.path),
                deleteSource: true
            });
            added++;
        } catch (err) {
            skipped++;
            try { fs.unlinkSync(f.path); } catch (e) {}
            this.log.warn('LocalSend photo import skipped ' + (f.fileName || '') + ': ' + err);
        }
    }

    if (added > 0) {
        this.lsStatusNotice = "已添加 " + added + (added === 1 ? " 张照片" : " 张照片") + " 到车载相册！" +
            (skipped > 0 ? (' (' + skipped + " 个已跳过）") : '');
    } else if (skipped > 0) {
        this.lsStatusNotice = "收到的照片格式不支持，请使用 JPG、PNG 或 BMP。";
    }

    this.renderMyPhotos();
    this.renderSettings();
    this.renderWelcome();
    this.renderLocalSend();
    if (added > 0 && this.ui.isVisible('LOCALSEND_RECEIVE')) {
        this.showNotice("已收到照片", this.lsStatusNotice);
    }
};

PictureFrameController.prototype.renderLocalSend = function () {
    var probe = this.lsProbe;
    if (!probe || probe.status !== 'ready') {
        var title = (probe && probe.title) || "LocalSend 服务不可用";
        var msg = (probe && probe.message) ||
            ("安装 LocalSend 服务 v" + lsBridge.MIN_REQUIRED_VERSION + " 或更高版本，来源 " + lsBridge.STORE_REPO + "，可在 MGU Store 中添加。");
        return Promise.all([
            this.ui.text('LS_HDR', title),
            this.ui.text('LS_STATUS', msg),
            this.ui.text('LS_HINT', "也可以随时使用 U 盘添加照片。"),
            this.ui.visible('BTN_LS_TOGGLE', false),
            this.ui.visible('BTN_LS_INCOMING', false),
            this.ui.visible('BTN_LS_CANCEL', false),
            this.ui.visible('BTN_LS_RECHECK', true),
            this.ui.visible('BTN_LS_PHOTOS', this.album.listPhotos().length > 0)
        ]);
    }

    var st = this.lsState || {};
    var receiving = Boolean(st.receiving);
    var activeTr = st.activeTransfer || null;
    var pending = st.pendingIncoming || null;
    var alias = st.alias || 'BMW';

    var statusLine;
    var hintLine;
    if (activeTr && activeTr.direction === 'in') {
        var pct = Number(activeTr.percent) || 0;
        var done = Number(activeTr.filesDone) || 0;
        var total = Number(activeTr.filesTotal) || 1;
        statusLine = "正在接收照片…" + done + ' / ' + total + ' (' + pct + '%)';
        hintLine = "传输完成前请将手机放在车内。";
    } else if (receiving) {
        var rem = formatCountdown(st.remainingSec || 0);
        statusLine = "已准备接收，设备名为“" + alias + '" (' + rem + " 后关闭）";
        hintLine = this.lsStatusNotice ||
            "在同一 Wi-Fi 或无线 CarPlay 下打开手机或电脑上的 LocalSend，选择“" + alias + "”，发送 JPG、PNG 或 BMP 照片。";
    } else {
        statusLine = this.lsStatusNotice || "接收已暂停。";
        hintLine = "点击开始接收，让手机或电脑上的 LocalSend 发现本车。";
    }

    return Promise.all([
        this.ui.text('LS_HDR', "接收照片"),
        this.ui.text('LS_STATUS', statusLine),
        this.ui.text('LS_HINT', hintLine),
        this.ui.visible('BTN_LS_TOGGLE', true),
        this.ui.cells('BTN_LS_TOGGLE', 0, {
            Text1stRow: receiving ? "停止接收" : "开始接收",
            Text2ndRow: receiving ? "关闭无线接收" : "允许接收照片 5 分钟"
        }),
        this.ui.visible('BTN_LS_INCOMING', Boolean(pending)),
        this.ui.visible('BTN_LS_CANCEL', Boolean(activeTr && activeTr.direction === 'in')),
        this.ui.visible('BTN_LS_RECHECK', false),
        this.ui.visible('BTN_LS_PHOTOS', this.album.listPhotos().length > 0)
    ]);
};

PictureFrameController.prototype._startLsTick = function () {
    if (this._lsTick) return;
    var self = this;
    this._lsTick = setInterval(function () {
        if (!self.ui.isVisible('LOCALSEND_RECEIVE')) {
            self._stopLsTick();
            return;
        }
        if (self.lsState && self.lsState.receiving && self.lsState.remainingSec > 0) {
            self.lsState.remainingSec = Math.max(0, self.lsState.remainingSec - 1);
            self.renderLocalSend();
        }
    }, 1000);
    if (this._lsTick.unref) this._lsTick.unref();
};

PictureFrameController.prototype._stopLsTick = function () {
    if (this._lsTick) {
        clearInterval(this._lsTick);
        this._lsTick = null;
    }
};

/* ---------------- Reusable Modal Popups ---------------- */

PictureFrameController.prototype.showNotice = function (title, body) {
    var self = this;
    return Promise.all([
        this.ui.text('NTC_TITLE', title || "提示"),
        this.ui.text('NTC_BODY', body || '')
    ]).then(function () {
        return self.ui.open('NOTICE_POPUP');
    });
};

PictureFrameController.prototype.openConfirm = function (title, body, yesLabel, onYes) {
    this._confirmAction = onYes;
    var self = this;
    return Promise.all([
        this.ui.text('CNF_TITLE', title || "确认"),
        this.ui.text('CNF_BODY', body || ''),
        this.ui.text('BTN_CNF_YES', yesLabel || "确认")
    ]).then(function () {
        return self.ui.open('CONFIRM_POPUP');
    });
};

PictureFrameController.prototype.onConfirmYes = function () {
    var fn = this._confirmAction;
    this._confirmAction = null;
    var self = this;
    return this.ui.close('CONFIRM_POPUP').then(function () {
        if (typeof fn === 'function') return fn();
    });
};

/* ---------------- RHMI Preview / Graphic Resource Staging ---------------- */

PictureFrameController.prototype._cleanupTempDir = function () {
    try {
        if (fs.existsSync(this._tmpStageDir)) {
            fs.readdirSync(this._tmpStageDir).forEach(function (f) {
                try { fs.unlinkSync(path.join(this._tmpStageDir, f)); } catch (e) {}
            }, this);
        }
    } catch (e) {}
};

PictureFrameController.prototype._stageBytes = function (fileName, buf, preferRam) {
    var useRam = preferRam !== undefined ? preferRam : this._stageUseRam;
    if (useRam) {
        try {
            try { fs.mkdirSync(this._tmpStageDir, 493); } catch (e) { if (e.code !== 'EEXIST') throw e; } // 0o755
            try { fs.chmodSync(this._tmpStageDir, 493); } catch (e) {}
            var ramPath = path.join(this._tmpStageDir, 'pf_' + this._runTag + '_' + fileName);
            fs.writeFileSync(ramPath, buf);
            try { fs.chmodSync(ramPath, 420); } catch (e) {} // 0o644
            return ramPath;
        } catch (e) {
            this._stageUseRam = false;
        }
    }
    try {
        try { fs.mkdirSync(this._rhmiResDir, 493); } catch (e) { if (e.code !== 'EEXIST') throw e; }
        var resPath = path.join(this._rhmiResDir, 'dyn_pf_' + this._runTag + '_' + fileName);
        fs.writeFileSync(resPath, buf);
        try { fs.chmodSync(resPath, 420); } catch (e) {}
        return resPath;
    } catch (e) {
        return '';
    }
};

PictureFrameController.prototype._setGraphicPng = function (compName, cellName, pngBuf) {
    var comp = this.ui.comp(compName);
    if (!comp || typeof comp.setValue !== 'function') return Promise.resolve();
    var rhmi = this.ui.rhmi;
    var rb = rhmi && typeof rhmi.getResourceBundle === 'function' ? rhmi.getResourceBundle() : null;
    if (!rb || typeof rb.createResourceHandles !== 'function') return Promise.resolve();

    var st = this._stagedHandles[compName] || (this._stagedHandles[compName] = { n: 0, live: [] });
    var slotName = compName.toLowerCase() + '_' + (st.n++ % 4) + '_' + (++this._stageSeq) + '.png';
    var self = this;

    function push(preferRam) {
        var staged = self._stageBytes(slotName, pngBuf, preferRam);
        if (!staged) return Promise.resolve();
        var uri = cellName === 'Illustration' ? ('file://' + staged) : staged;
        return Promise.resolve(rb.createResourceHandles([uri])).then(function (created) {
            var handle = typeof rb.getResourceHandle === 'function' ? rb.getResourceHandle(uri) : null;
            if (!handle && Array.isArray(created) && created.length > 0) handle = created[0];
            if (!handle) handle = uri;
            return Promise.resolve(comp.setValue(0, cellName, handle, 'Asset')).then(function () {
                if (cellName === 'Illustration') {
                    return comp.setValue(0, 'eParam_Visible', true, 'Bool');
                }
            }).then(function () {
                st.live.push({ uri: uri, path: staged });
                while (st.live.length > 2) {
                    var old = st.live.shift();
                    if (typeof rb.destroyResourceHandles === 'function') {
                        Promise.resolve(rb.destroyResourceHandles([old.uri])).catch(function () {});
                    }
                    try { fs.unlinkSync(old.path); } catch (e) {}
                }
            });
        }).catch(function (err) {
            if (preferRam) {
                self._stageUseRam = false;
                return push(false);
            }
            self.log.warn('graphic update failed (' + compName + '): ' + (err && err.message ? err.message : err));
        });
    }

    return push(this._stageUseRam);
};

PictureFrameController.prototype._setPreviewFromFile = function (compName, filePath) {
    if (!filePath || !fs.existsSync(filePath)) {
        return this._clearPreview(compName);
    }
    try {
        var pngBuf = fs.readFileSync(filePath);
        return this._setGraphicPng(compName, 'Illustration', pngBuf);
    } catch (e) {
        return this._clearPreview(compName);
    }
};

PictureFrameController.prototype._clearPreview = function (compName) {
    var comp = this.ui.comp(compName);
    if (!comp || typeof comp.setValue !== 'function') return Promise.resolve();
    return Promise.resolve(comp.setValue(0, 'eParam_Visible', false, 'Bool')).catch(function () {});
};

/* ---------------- Vehicle Sleep & Shutdown ---------------- */

PictureFrameController.prototype.onVehicleSleep = function () {
    this._leaveFrameScreen();
    if (this.renderer) this.renderer.hide();
    if (this.lsReceiver) {
        this.lsReceiver.stopReceiving({ ifIdle: false });
        this.lsReceiver.close();
    }
    this._stopLsTick();
};

PictureFrameController.prototype.shutdown = function () {
    this.onVehicleSleep();
    if (this.renderer) {
        this.renderer.close();
    }
    this._cleanupTempDir();
};

module.exports = {
    PictureFrameController: PictureFrameController,
    PAGE_SIZE: PAGE_SIZE,
    formatBytes: formatBytes,
    formatCountdown: formatCountdown
};

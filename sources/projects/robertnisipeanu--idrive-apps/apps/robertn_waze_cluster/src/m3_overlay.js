// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const path = require('path');

const CLIENT = 'robertn_waze_cluster_m3';
const POLL_MS = 500;
const MAP_VIDEO = /^layer \d+ video of waze-on-cluster on map, content z 0: shown\b/m;
const GUIDE_CAPABILITY = /^  guide_m3: 1920x720, logo 198x88 at 861,52$/m;
// 原厂贴图按仪表分辨率显示。只使用转向区域，不申请全屏或地图图层。
const GUIDE = { target: 'm3_guide', x: 861, y: 52, w: 198, h: 88 };
const GUIDE_READY = Object.assign({}, GUIDE, { target: 'm3_guide_ready' });

function placement(text, mode) {
    if (mode !== 'guide' || typeof text !== 'string' || !GUIDE_CAPABILITY.test(text) ||
        !/^target map: slot 0x100 scene \S+ 1088x480: shown\b/m.test(text) || !MAP_VIDEO.test(text)) return null;
    // 0.1.1 可在浏览地图时缓存车标，告警和显隐由渲染器处理。
    if (/^  guide_m3_ready: 1$/m.test(text)) return GUIDE_READY;
    // 0.1.0 仍需等 BMW 转向框退到后台才发送贴图。
    const guide = /^target guide_(?:auto|0x10[35]): slot (0x10[35]) scene 0x10004f1 1920x720: shown\b/m.exec(text);
    if (!guide || / 0x1000314 class \d+ map [12]\b/.test(text)) return null;
    const slot = text.split('\n').find((line) => line.indexOf('slot ' + guide[1] + ' status ') === 0);
    return slot && / 0x1000310 class \d+ map 3\b/.test(slot) ? GUIDE : null;
}

class M3Overlay {
    constructor(log, options) {
        const o = options || {};
        this.log = log;
        this.onGuideState = o.onGuideState;
        this.guideState = 'map';
        this.file = path.join(o.dir || process.cwd(), 'navigation-m3.json');
        this.createClient = o.createClient || (() => {
            const { ClusterRender } = require('./cluster_render_client.js');
            return new ClusterRender(CLIENT);
        });
        this.mode = 'off';
        this.client = null;
        this.rect = null;
        this.ref = 0;
        this.timer = null;
    }

    get preparedGuide() {
        return this.rect === GUIDE_READY;
    }

    start() {
        try {
            const mode = JSON.parse(fs.readFileSync(this.file, 'utf8')).mode;
            // 仅恢复主动选择过原厂卡片模式的设置。旧位置选项不会自动启用原生组件。
            if (mode === 'guide') this._apply(mode);
        } catch (err) {
            if (err.code !== 'ENOENT') this.log.warn('读取导航徽标设置失败：' + err.message);
        }
    }

    select(mode) {
        if ((mode !== 'off' && mode !== 'guide') || mode === this.mode) return;
        try {
            fs.writeFileSync(this.file + '.tmp', JSON.stringify({ mode }), { mode: 0o600 });
            fs.renameSync(this.file + '.tmp', this.file);
        } catch (err) {
            this.log.warn('保存导航徽标设置失败：' + err.message);
        }
        this._apply(mode);
    }

    _guideState(state) {
        if (this.mode !== 'guide' || state === this.guideState) return;
        this.guideState = state;
        if (this.onGuideState) this.onGuideState();
    }

    _apply(mode) {
        this.stop();
        if (mode === 'off') return;
        const cr = this.createClient();
        this.mode = mode;
        this.client = cr;
        // guide_auto 没有独立的 target 通知。仅在地图可见时读取状态。
        cr.on('target', (name, state) => {
            if (name !== 'map') return;
            if (state !== 'shown') this._pause();
            else if (!this.timer) {
                this.timer = setInterval(() => this._poll(), POLL_MS);
                this._poll();
            }
        });
        cr.on('status', (text) => {
            if (!this.waiting || !this.timer) return;
            this.waiting = 0;
            if (cr.quarantine) return;
            const rect = placement(text, mode);
            if (!rect) {
                // 只认正在提供服务的渲染器。工具即使已安装，版本不匹配时仍会运行标准版。
                if (!GUIDE_CAPABILITY.test(text)) this._guideState('inactive');
                else this._guideState(MAP_VIDEO.test(text) ? 'waiting' : 'map');
            }
            if (rect === this.rect) return;
            this._drop();
            if (!rect) return;
            let badge, pixels;
            try {
                badge = require('./m3_badge.js');
                pixels = badge.badgePixels();
            } catch (err) {
                this.log.warn('加载导航徽标失败：' + err.message);
                this._pause();
                this._guideState('blocked');
                return;
            }
            this.rect = rect;
            if (rect === GUIDE && this.guideState !== 'blocked') this._guideState('pending');
            if (this.preparedGuide) this._guideState('waiting');
            this.ref = cr.image(Object.assign({ klass: 'content', z: 0, contend: false, exclusive: false,
                iw: badge.WIDTH, ih: badge.HEIGHT, sampling: 'bilinear' }, rect));
            if (!this.ref || !cr.pixels(this.ref, null, pixels)) this._refused('image');
        });
        cr.on('refused', (op, ref, reason) => {
            if (ref === this.ref || !ref) this._refused(reason || op);
        });
        cr.on('layer', (ref, state, reason) => {
            if (!ref || ref !== this.ref) return;
            if (state === 'error') this._refused(reason || state);
            // shown 是服务端对当前图层的回执。仪表最终如何裁切，仍需实车确认。
            else if (this.rect === GUIDE) this._guideState(state === 'shown' ? 'shown' : 'pending');
            else if (this.preparedGuide) this._guideState(state === 'shown' ? 'shown' : 'waiting');
        });
        cr.on('quarantine', () => {
            this._drop();
            this._guideState('blocked');
        });
        cr.on('disconnected', () => this._pause());
        cr.connect();
    }

    _poll() {
        // 同时只发一个请求。超时后重连，丢弃旧连接的迟到应答。
        if (this.waiting) {
            // 缓存图层由渲染器直接控制显隐，单次状态应答延迟无需重传。
            if (!this.preparedGuide) {
                this._drop();
                this._guideState('pending');
            }
            if (++this.waiting >= 3) {
                this._pause();
                this.client.close();
                this.client.connect();
            }
            return;
        }
        this.waiting = 1;
        this.client.status();
    }

    _refused(reason) {
        this.log.warn('仪表渲染器拒绝导航徽标：' + reason);
        this._drop();
        this._guideState('blocked');
    }

    _drop() {
        if (this.ref) this.client.drop(this.ref);
        this.rect = null;
        this.ref = 0;
    }

    _pause() {
        clearInterval(this.timer);
        this.timer = null;
        this.waiting = 0;
        this._drop();
        this._guideState('map');
    }

    stop() {
        this.mode = 'off';
        this._pause();
        if (this.client) {
            this.client.removeAllListeners();
            this.client.close();
            this.client = null;
        }
        this.guideState = 'map';
    }
}

module.exports = { M3Overlay, placement };

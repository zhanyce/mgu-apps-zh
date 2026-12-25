// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const path = require('path');

const MODES = ['off', 'panel', 'map', 'guide'];
const CLIENT = 'robertn_waze_cluster_m3';
const POLL_MS = 500;
const MAP_VIDEO = /^layer (\d+) video of waze-on-cluster on map, content z 0: shown\b/m;
const GUIDE_CAPABILITY = /^  guide_m3: 1920x720, logo 198x88 at 861,52$/m;
// 仪表原图按 1:1 放置，中心在地图起点（y=134）上方约 38 像素。
const PANEL = { target: 'panel', x: 861, y: 52, w: 198, h: 88 };
const GUIDE = Object.assign({}, PANEL, { target: 'm3_guide' });
const GUIDE_READY = Object.assign({}, PANEL, { target: 'm3_guide_ready' });
// 保留原图上方的透明留边，让字标从地图第 26 行附近开始，避开上沿的渐暗区域。
const EDGE = { target: 'map', x: 454, y: 0, w: 180, h: 80 };
// 上游顶部转向卡片从第 16 行开始，紧凑模式的字标在第 1 至 14 行。
const COMPACT = { target: 'map', x: 499, y: -12, w: 90, h: 40 };

function bottomCard() {
    // 地图控制套接字只能连接一个客户端，留给设置页和驾驶员配置。
    try {
        const s = JSON.parse(fs.readFileSync('/run/waze-on-cluster/status.json', 'utf8'));
        return s.state === 'showing' && s.target === 'map' && s.turn_card === 'bottom';
    } catch (err) {
        return false;
    }
}

// 新渲染器可在地图可见时缓存徽标，跟随转向场景显示和退出。
// 其他模式和旧渲染器仍须等到 BMW 转向框退到后台。
function placement(text, mode, current, isBottom = bottomCard) {
    if (MODES.indexOf(mode) <= 0 || typeof text !== 'string') return null;
    if (!/^target map: slot 0x100 scene \S+ 1088x480: shown\b/m.test(text) ||
        !MAP_VIDEO.test(text)) return null;
    if (mode === 'guide' && GUIDE_CAPABILITY.test(text) && /^  guide_m3_ready: 1$/m.test(text)) return GUIDE_READY;
    const guide = /^target guide_(?:auto|0x10[35]): slot (0x10[35]) scene (\S+) (16x16|1920x720): shown\b/m.exec(text);
    if (!guide) return null;
    const extended = guide[2] === '0x10004f1' && guide[3] === '1920x720' && GUIDE_CAPABILITY.test(text);
    if (guide[3] !== '16x16' && !extended) return null;
    const slot = text.split('\n').find((line) => line.indexOf('slot ' + guide[1] + ' status ') === 0);
    if (!slot || !/ 0x1000310 class \d+ map 3\b/.test(slot) || / 0x1000314 class \d+ map [12]\b/.test(text)) return null;

    // 工具缺失或停用时等待下一次状态更新，禁止回退到会收起原厂卡片的全屏层。
    if (mode === 'guide') return extended ? GUIDE : null;

    // 部分 KOMBI 会把 panel 换成 HUD 的场景 0x1000400。只使用独立场景，
    // 其他仪表应用、原车内容和 HUD 均优先，绝不申请或改写 HUD 图层。
    if (mode === 'panel') {
        const panel = /^target panel: slot 0x203 scene 0x10004f8 1920x720: (\w+)/m.exec(text);
        const busy = text.split('\n').some((line) => /^layer \d+ \w+ of \S+ on panel,/.test(line) &&
            !line.includes(' of ' + CLIENT + ' on panel,'));
        const shared = /^target hud: slot \S+ scene 0x10004f8 /m.test(text);
        if (panel && !shared && !busy && (panel[1] === 'idle' ||
            (current === PANEL && ['acquiring', 'shown', 'lingering'].includes(panel[1])))) return PANEL;
    }
    return /^layer \d+ image of waze-on-cluster on map, .*: shown\b/m.test(text) && !isBottom() ? COMPACT : EDGE;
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
            if (MODES.indexOf(mode) > 0) this._apply(mode);
        } catch (err) {
            if (err.code !== 'ENOENT') this.log.warn('读取导航徽标设置失败：' + err.message);
        }
    }

    select(mode) {
        if (!MODES.includes(mode) || mode === this.mode) return;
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
            if (name === 'panel' && this.rect === PANEL && ['parked', 'waiting', 'unavailable'].includes(state)) {
                this.panelBlocked = true;
                this._drop();
            }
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
            const rect = placement(text, this.panelBlocked ? 'map' : mode, this.rect);
            if (mode === 'guide' && !rect) {
                // 只认正在提供服务的渲染器。工具即使已安装，版本不匹配时仍会运行标准版。
                if (!GUIDE_CAPABILITY.test(text)) this._guideState('inactive');
                else this._guideState(MAP_VIDEO.test(text) ? 'waiting' : 'map');
            }
            if (!rect) this.panelBlocked = false;
            if (this.rect === PANEL && rect && rect !== PANEL) this.panelBlocked = true;
            // 同级视频重建后会盖住旧图层，地图内的徽标要跟着重建一次。
            const video = rect && rect.target === 'map' ? MAP_VIDEO.exec(text)[1] : null;
            if (rect === this.rect && video === this.video) return;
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
            // 与地图视频同级，后创建的徽标在视频之上，在转向卡片（z 1）之下。
            this.rect = rect;
            this.video = video;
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
        if (this.rect === PANEL) {
            this.panelBlocked = true;
            this._drop();
        } else if (this.rect === GUIDE || this.preparedGuide) {
            // 状态查询和创建图层之间，转向场景可能因告警或结束导航而退出。
            this._drop();
            this._guideState('blocked');
        } else {
            this._pause();
        }
    }

    _drop() {
        if (this.ref) this.client.drop(this.ref);
        this.rect = null;
        this.video = null;
        this.ref = 0;
    }

    _pause() {
        clearInterval(this.timer);
        this.timer = null;
        this.waiting = 0;
        this.panelBlocked = false;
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

module.exports = { MODES, M3Overlay, placement };

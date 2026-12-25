// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { RECT } = require('./backdrop');
const { ClusterRender } = require('./cluster_render_client');

const messages = {
    blocked: '运动布局或仪表提示占用',
    card: '等待原厂右侧卡片',
    waiting: '等待仪表显示',
    shown: '封面已提交到仪表'
};

// 读取渲染器已有的槽位表。主界面可直接拍照，第二行保留封面来源和大小。
function slotLabel(text, id) {
    const row = new RegExp('^slot 0x' + id + ' status (\\d+): (.*)$', 'm').exec(text);
    if (!row) return id + ' 未上报';
    if (row[1] === '0') return id + ' 停用';
    if (row[1] === '1' && !/ map [1-9]/.test(row[2])) return id + ' 空闲';
    return id + ' 占用';
}

function trialStatus(text) {
    const match = /^  comfort_art_104: (\w+)$/m.exec(text);
    return match && match[1];
}

function renderStatus(text, state, trial) {
    const slot = /^  comfort_art_slot: 0x([0-9a-f]+)$/m.exec(text);
    if (!slot && state === 'slot') return '请更新渲染组件并停车重启主机';
    if (state === 'slot' || state === 'busy') {
        const labels = [slotLabel(text, '103'), slotLabel(text, '105')];
        const status = { refused: '被拒', missing: '未上报', disabled: '停用', free: '空闲', busy: '占用' };
        if (trial) labels.splice(1, 0, '104 ' + (status[trialStatus(text)] || '不支持'));
        return '等待图层 · ' + labels.join(' · ');
    }
    const selected = slot && (slot[1] === '103' || slot[1] === '105' || (trial && slot[1] === '104'));
    const message = messages[state] || messages.waiting;
    return selected && (state === 'shown' || state === 'waiting') ? message + ' · ' + slot[1] : message;
}

// 每次只上传一张小纹理。没有播放、模式切换和全局停止时关闭整个连接。
class Display {
    constructor(report, create) {
        this.create = create || (() => new ClusterRender('zhanyce_comfort_art'));
        this.report = report;
        this.client = null;
    }

    stop() {
        const c = this.client;
        this.client = this.pixels = this.sent = this.ref = null;
        if (c) {
            c.removeAllListeners();
            c.close();
        }
    }

    show(pixels, now, trial) {
        // 申请类型属于当前连接。切换时先撤销旧图层，避免继续占用 104。
        if (this.trial !== (trial === true)) {
            this.stop();
            this.failedAt = 0;
            this.trial = trial === true;
        }
        if (this.failedAt && now - this.failedAt < 60000) return;
        this.pixels = pixels;
        if (this.client) {
            if (this.waiting && now - this.asked > 5000) {
                this.stop();
                this.report('仪表连接超时');
            } else if (this.client.ready && !this.waiting && (now - this.asked >= 2500 || this.sent !== pixels)) {
                this.poll(now);
            }
            return;
        }
        const c = this.client = this.create();
        this.waiting = false;
        this.report('等待仪表渲染器');
        c.on('ready', () => this.poll(Date.now()));
        c.on('disconnected', () => {
            if (this.ref) c.drop(this.ref);
            this.waiting = this.ref = this.sent = null;
            this.report('仪表连接中断');
        });
        c.on('status', text => {
            this.waiting = false;
            const match = /^  comfort_art: 1 (\w+)$/m.exec(text);
            if (!match) {
                this.sent = this.pixels;
                this.report('请检查渲染组件并停车重启主机');
                return;
            }
            this.state = match[1];
            if (this.sent !== this.pixels || !this.ref) {
                // 旧组件只支持常规图层，不向它发送未知目标。
                const use104 = this.trial && trialStatus(text);
                this.ref = this.ref || c.image(use104 ? Object.assign({}, RECT, { target: 'comfort_art_104' }) : RECT);
                if (!this.ref || !c.pixels(this.ref, null, this.pixels)) return this.fail();
                this.sent = this.pixels;
            }
            if (this.trial && !trialStatus(text) && this.state !== 'shown')
                this.report('试用 104 请更新渲染组件至 0.1.3 并重启主机');
            else this.report(renderStatus(text, this.state, this.trial));
        });
        c.on('layer', (ref, state) => {
            if (ref !== this.ref) return;
            if (state === 'error') this.fail();
            else if (state === 'shown') this.report(messages.shown);
            else if (this.state === 'shown') this.report(messages.waiting);
        });
        c.on('refused', () => this.fail());
        c.on('quarantine', () => this.fail());
        c.connect();
    }

    poll(now) {
        this.asked = now;
        this.waiting = true;
        this.client.status();
    }

    fail() {
        this.failedAt = Date.now();
        this.stop();
        this.report('渲染器拒绝显示，已暂停');
    }
}

module.exports = { Display, renderStatus };

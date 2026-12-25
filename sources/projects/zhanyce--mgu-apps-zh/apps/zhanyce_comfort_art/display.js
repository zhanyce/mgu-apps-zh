// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { RECT } = require('./backdrop');
const { ClusterRender } = require('./cluster_render_client');

const messages = {
    blocked: '运动布局或仪表提示占用',
    card: '等待原厂右侧卡片',
    slot: '未找到空闲的仪表图层',
    busy: '等待原厂提示结束',
    waiting: '等待仪表显示',
    shown: '封面已提交到仪表'
};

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

    show(pixels, now) {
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
                this.ref = this.ref || c.image(RECT);
                if (!this.ref || !c.pixels(this.ref, null, this.pixels)) return this.fail();
                this.sent = this.pixels;
            }
            this.report(messages[this.state] || '等待仪表');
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

module.exports = { Display };

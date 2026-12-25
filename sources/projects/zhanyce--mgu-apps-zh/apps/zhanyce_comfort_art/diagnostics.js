// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// 限制 UTF-8 长度，避免截断汉字。只导出本应用记录的状态，不采集系统日志。
function clip(value, limit) {
    let result = '', size = 0;
    for (const c of String(value == null ? '' : value).replace(/[\x00-\x1f\x7f]+/g, ' ').trim()) {
        size += Buffer.byteLength(c);
        if (size > limit) break;
        result += c;
    }
    return result;
}

class Diagnostics {
    constructor(ctx) {
        this.version = ctx.spec && ctx.spec.version;
        this.events = [];
        this.info = () => [];
        this.began = Date.now();
        this.event('start');
    }

    elapsed() {
        return Math.floor((Date.now() - this.began) / 1000);
    }

    event(value) {
        this.events.push(this.elapsed() + 's ' + clip(value, 54));
        if (this.events.length > 24) this.events.shift();
    }

    report() {
        const top = ['zhanyce_comfort_art ' + this.version + ' +' + this.elapsed() + 's']
            .concat(this.info()).join('\n');
        // 中等纠错等级，最多一张 17 版码。优先保留状态和最近发生的事件。
        let text = clipLines(top, 366);
        for (let i = this.events.length - 1; i >= 0; i--) {
            if (Buffer.byteLength(text) + 1 + Buffer.byteLength(this.events[i]) > 500) break;
            text += '\n' + this.events[i];
        }
        return text;
    }

    bind(ui) {
        let busy = false;
        const show = async open => {
            if (busy) return;
            busy = true;
            try {
                const image = draw(this.report(), this.version);
                await ui.image('REPORT_GFX', image);
                if (open) await ui.open('REPORT');
            } catch (err) {
                this.event('QR error');
                await ui.text('GUIDE', '日志二维码生成失败，请重新打开应用');
            } finally {
                busy = false;
            }
        };
        ui.onClick('EXPORT', () => show(true));
        ui.onClick('REFRESH_LOG', () => show(false));
    }
}

function clipLines(text, limit) {
    while (Buffer.byteLength(text) > limit) text = text.slice(0, text.lastIndexOf('\n'));
    return text;
}

function draw(text, version) {
    const { Canvas } = require('./kit/canvas');
    const qr = require('./kit/qr').encode(Buffer.from(text), { ecl: 'M' });
    const cv = new Canvas(1600, 520);
    const scale = Math.floor(480 / (qr.size + 8));
    const left = Math.round(310 - qr.size * scale / 2), top = Math.round(260 - qr.size * scale / 2);
    cv.fillRect(70, 20, 480, 480, '#fff');
    for (let y = 0; y < qr.size; y++) {
        for (let x = 0; x < qr.size; x++) {
            if (qr.get(x, y)) cv.fillRect(left + x * scale, top + y * scale, scale, scale, '#000');
        }
    }
    const line = (s, y, size, color) => cv.text(s, 640, y, size, color, { literal: true });
    line('音乐封面背景   v' + version, 90, 34, '#a8c7e3');
    line('扫码导出日志', 171, 56, '#fff');
    line('停车后用手机扫码，复制文字发给开发者。', 264, 36, '#fff');
    line('也可以直接拍下二维码发送。', 323, 36, '#fff');
    line('无需连接车载热点。', 414, 30, '#b5c5d3');
    line('日志可能含曲名或歌词片段，请勿公开分享。', 461, 30, '#b5c5d3');
    return cv;
}

module.exports = { Diagnostics, draw, clip };

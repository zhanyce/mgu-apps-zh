// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const root = process.env.APP_JS || path.join(__dirname, '../apps/zhanyce_comfort_art');
const { Media } = require(root + '/media');
const { Display, renderStatus } = require(root + '/display');
const ready = '  comfort_art_slot: 0x103\n';
const locked = 'slot 0x105 status 0: 0x0 class 0 map 0\n';
const other = 'slot 0x103 status 2: 0x1000311 class 0 map 1\n';
assert.equal(renderStatus(ready + locked, 'slot'), '等待图层 · 103 未上报 · 105 停用');
assert.equal(renderStatus(ready + locked + other, 'busy'), '等待图层 · 103 占用 · 105 停用');
assert.equal(renderStatus(ready, 'shown'), '封面已提交到仪表 · 103');
assert(renderStatus('', 'slot').includes('重启主机'));
const trialReady = '  comfort_art_slot: 0x104\n  comfort_art_104: busy\n';
assert.equal(renderStatus(trialReady, 'shown', true), '封面已提交到仪表 · 104');
assert.equal(renderStatus(trialReady + locked, 'busy', true), '等待图层 · 103 未上报 · 104 占用 · 105 停用');
assert(renderStatus(trialReady.replace('busy', 'refused'), 'slot', true).includes('104 被拒'));
assert(renderStatus(trialReady.replace('busy', 'missing'), 'slot', true).includes('104 未上报'));
assert(renderStatus(ready + 'slot 0x103 status 1: 0x0 class 0 map 0\n', 'slot').includes('103 空闲'));
assert(renderStatus(ready + 'slot 0x103 status 1: 0x1000311 class 0 map 3\n', 'slot').includes('103 占用'));
const { start, comfort } = require(root + '/controller');
const { RECT, mask, decode, backdrop } = require(root + '/backdrop');
const spec = require(process.env.APP_JS ? root + '/kit/app-spec.json' : root + '/app.json');
const png = fs.readFileSync(path.join(__dirname, '../apps/zhanyce_comfort_art/icon.png'));
const wait = ms => new Promise(r => setTimeout(r, ms));
const meta = { sink: 'FRONT', menuEntry: 5, trackId: 9, firstLineText: 'A' };
const part = (offset, end) => Object.assign({}, meta, {
    totalSize: png.length, coverArtId: { high: 0, low: 42 }, offset, coverArt: png.slice(offset, end)
});

async function main() {
    [4, '5', { value: 6 }, 'COMFORT', 'COMFORT_PLUS'].forEach(x => assert(comfort(x)));
    [undefined, '', 0, 1, 2, 3, 7, 10, 23, 'UNKNOWN', 'SPORT', 'TRACK', 'ADAPTIVE'].forEach(x => assert(!comfort(x)));
    const media = new Media();
    media.cover(part(10));
    media.cover(part(10));
    media.cover(part(0, 10));
    assert(!media.art);
    media.metadata(meta);
    assert(media.art.data.equals(png));
    media.cover(Object.assign({}, part(0), { totalSize: 0, sink: 'REAR' }));
    assert(media.art);
    media.metadata(Object.assign({}, meta, { trackId: 10 }));
    media.cover(part(0));
    assert(!media.art);
    media.metadata(meta);
    media.cover(Object.assign({}, part(0), { totalSize: 0, coverArt: [] }));
    assert(!media.art);
    media.cover(part(0, 18));
    media.cover(part(17));
    assert(!media.art);
    media.cover(Object.assign({}, part(0), { totalSize: 2e6 }));
    assert(!media.art);
    media.progress({ elapsed: 1, total: 100 }, 1000);
    assert(!media.until);
    media.progress({ elapsed: 2, total: 100, trackId: 9 }, 2000);
    assert(media.until > 2000 && media.until < 9000);
    media.progress({ hasProgress: false }, 3000);
    assert(!media.until);
    const img = await decode(png);
    const pixels = backdrop(img, 'normal');
    assert.equal(pixels.length, 260 * 240 * 4);
    assert(pixels.some((v, i) => i % 4 === 3 && v > 50));
    assert.equal(mask(1440, 245), 0);
    assert.equal(mask(1460, 518), 0);
    // 小图外缘、标题和进度条两侧的背景必须连续，避免横向黑带。
    for (const y of [150, 190, 260, 340, 397, 440, 507, 530]) {
        assert(mask(1500, y) > 0.7);
    }
    for (let y = 203; y <= 508; y++) assert(Math.abs(mask(1510, y) - mask(1510, y - 1)) < 0.02);
    assert.equal(mask(1697, 310), 0);
    assert.equal(mask(1280, 404), 0);
    assert(mask(1585, 292) > 0.65);
    assert(mask(1450, 415) >= 0.70 && mask(1450, 415) < 0.8);
    // 检查小图、单像素和透明封面，以及文字区、内弧和仪表外侧的最终透明度。
    const solid = { w: 1, h: 1, data: Buffer.from([240, 80, 30, 255]) };
    const normal = backdrop(solid, 'normal');
    const offset = (x, y) => 4 * (((y - 101) / 2) * RECT.iw + (x - 1181) / 2);
    const j = offset(1531, 279);
    assert(normal[j + 3] >= 230 && normal[j] - normal[j + 2] < 32);
    assert(normal[offset(1441, 415) + 3] < normal[j + 3]);
    assert.equal(normal[offset(1291, 351) + 3], 0);
    assert(backdrop(solid, 'strong')[j + 3] > normal[j + 3]);
    assert(backdrop(solid, 'soft')[j + 3] < normal[j + 3]);
    solid.data[3] = 0;
    assert(backdrop(solid, 'normal').every((v, i) => i % 4 !== 3 || v === 0));
    assert(!backdrop(img, 'soft').equals(pixels));
    for (const bad of [png.slice(0, 12), png.slice(0, -15), Buffer.from([255, 216, 0])]) {
        let rejected = false;
        try { await decode(bad); } catch (_) { rejected = true; }
        assert(rejected);
    }
    if (process.env.JPEG) {
        const picture = await decode(fs.readFileSync(process.env.JPEG));
        assert(picture.w && picture.h && backdrop(picture, 'normal').length === pixels.length);
    }
    console.log('PASS 驾驶模式、分片、迟到事件、停播、无封面、遮罩和图像解码');
    const config = {};
    spec.settings.forEach(s => { config[s.key] = s.default; });
    let changed, panic, click, label, opens = 0, closes = 0, sent = 0, subs = 0;
    const api = {};
    const ctx = {
        log: { warn: s => { throw Error(s); } },
        onPanic: f => { panic = f; },
        ui: {
            text: (key, v) => { if (key === 'STATUS') label = v; return Promise.resolve(); },
            onClick: (k, f) => { if (k === 'REMEMBER') click = f; }
        },
        settings: {
            get: k => config[k],
            set: (k, v) => { config[k] = v; changed(k); },
            onChange: f => { changed = f; }
        },
        signals: { watch: (iface, instance, handlers) => {
            Object.assign(api, handlers);
            subs++;
            return Promise.resolve({ shutdown: () => { subs--; } });
        } }
    };
    class Fake extends EventEmitter {
        connect() { opens++; this.ready = true; this.emit('ready'); }
        status() { this.emit('status', '  comfort_art: 1 waiting\n'); }
        image(rect) { assert.deepEqual(rect, RECT); return 1; }
        pixels(ref, unused, data) { sent++; assert(data.equals(pixels)); return true; }
        close() { closes++; }
    }
    // 已安装新应用但尚未重启旧渲染器时，继续使用旧协议并提示车主。
    let target = '', notice = '', version = '';
    class Renderer extends EventEmitter {
        connect() { this.emit('ready'); }
        status() { this.emit('status', '  comfort_art: 1 slot\n  comfort_art_slot: 0x0\n' + version); }
        image(rect) { target = rect.target; return 1; }
        pixels() { return true; }
        close() { target = ''; }
    }
    const display = new Display(msg => { notice = msg; }, () => new Renderer());
    display.show(pixels, Date.now(), true);
    assert.equal(target, 'comfort_art');
    assert(notice.includes('重启主机'));
    display.stop();
    version = '  comfort_art_104: free\n';
    display.show(pixels, Date.now(), true);
    assert.equal(target, 'comfort_art_104');
    assert(notice.includes('104 空闲'));
    display.show(pixels, Date.now(), false);
    assert.equal(target, 'comfort_art');
    assert(!notice.includes('104'));
    display.stop();
    start(ctx, () => new Fake());
    assert.strictEqual(config.enabled, false);
    assert.strictEqual(config.trial104, false);
    assert(!subs && !opens);
    ctx.settings.set('enabled', true);
    assert.equal(subs, 5);
    const mode = n => api.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: n });
    const page = n => api.statusKombiSelection({ statusActivationInstrumentPackBC: n });
    const play = n => api.trackProgress({ elapsed: n, total: 60 });
    const drive = n => api.controlDisplayMSystems({ controlDisplayCID: n });
    page(42);
    api.playerMetadata(meta);
    api.coverArt(part(0));
    play(2); play(3);
    assert.equal(opens, 0);
    mode(4);
    mode(1);
    await wait(100);
    assert.equal(opens, 0);
    mode(4);
    await wait(120);
    assert.equal(sent, 1);
    play(4);
    assert.equal(sent, 1);
    page(43);
    assert.equal(closes, 1);
    page(42);
    await wait(100);
    assert.equal(sent, 2);
    drive('MODE2_INFO');
    assert.equal(closes, 2);
    drive('MODE1_INFO');
    await wait(100);
    assert.equal(sent, 3);
    api.playerMetadata(Object.assign({}, meta, { trackId: 10 }));
    assert.equal(closes, 3);
    api.coverArt(part(0));
    assert.equal(sent, 3);
    page(55);
    click();
    assert.equal(config.bc, '55');
    panic(true);
    assert.equal(subs, 0);
    panic(false);
    assert.equal(subs, 5);
    const old = api.statusFESVehicleDynamicSwitchHMI;
    ctx.settings.set('enabled', false);
    old({ actualValueModeDrivingExperience: 5 });
    await wait(50);
    assert.equal(subs, 0);
    assert.equal(label, '已关闭');
    assert.equal(sent, 3);
    console.log('PASS 默认关闭、切歌、BC 切换、运动模式、全局停止、重启与停用');
    await require('./carplay')(root, png, spec);
}
main().catch(e => { console.error(e); process.exit(1); });

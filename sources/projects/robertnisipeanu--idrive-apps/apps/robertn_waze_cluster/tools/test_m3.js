// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { M3Overlay, placement } = require('../src/m3_overlay.js');
const { badgePixels, WIDTH, HEIGHT } = require('../src/m3_badge.js');

// cluster-render 的 ID7 状态节选。地图、HUD 和转向框共存。
const route = [
    'target map: slot 0x100 scene 0x10004f0 1088x480: shown (us); renderer subscription not observable',
    'target panel: slot 0x203 scene 0x10004f8 1920x720: idle',
    'target hud: slot 0x323 scene 0x1000400 800x480: shown (us)',
    'target guide_auto: slot 0x105 scene 0x10004f1 16x16: shown (us)',
    'slot 0x105 status 2: 0x10004f1 class 0 map 1, 0x1000310 class 0 map 3',
    'layer 2 image of redline on hud, overlay z 0: shown',
    'layer 1 video of waze-on-cluster on map, content z 0: shown'
].join('\n');
const rect = { x: 861, y: 52, w: 198, h: 88 };
const trial = route.replace('16x16: shown (us)', '1920x720: shown (us)\n  guide_m3: 1920x720, logo 198x88 at 861,52');
const guide = placement(trial, 'guide');
const prepared = trial + '\n  guide_m3_ready: 1';
const idle = prepared.replace(/^target guide_.*$\n|^slot 0x105.*$\n/gm, '');
const cache = placement(idle, 'guide');
assert.deepStrictEqual(cache, Object.assign({}, rect, { target: 'm3_guide_ready' }));
for (const mode of ['off', 'panel', 'map']) assert.strictEqual(placement(idle, mode), null);
for (const text of [idle.replace('1088x480: shown', '1088x480: parked'), idle.replace('waze-on-cluster', 'other'),
    idle.replace('guide_m3_ready: 1', 'guide_m3_ready: 0'), idle.replace('guide_m3:', 'other:')]) {
    assert.strictEqual(placement(text, 'guide'), null);
}
assert.deepStrictEqual(guide, Object.assign({}, rect, { target: 'm3_guide' }));
assert.strictEqual(placement(trial.replace(/0x105/g, '0x103').replace('guide_auto', 'guide_0x103'), 'guide'), guide);
assert.strictEqual(placement(trial.replace('0x10004f8', '0x1000400'), 'guide'), guide);
assert.strictEqual(placement(trial, 'map'), null);
assert.strictEqual(placement(trial, 'panel'), null);
for (const status of [route, trial.replace('guide_m3:', 'other:'), trial.replace('0x10004f1', '0x1000400'),
    trial.replace('map 3', 'map 1'), trial.replace('map 3', 'map 3, 0x1000314 class 0 map 2'),
    trial.replace('1920x720: shown', '1920x720: parked'), trial.replace('video of waze-on-cluster', 'video of other')]) {
    assert.strictEqual(placement(status, 'guide'), null);
}
assert.strictEqual(placement(trial.replace('0x105 status', '0x103 status'), 'guide'), null);
assert.strictEqual(placement(trial, 'off'), null);
assert.strictEqual(guide.x * 2 + guide.w, 1920);
assert.strictEqual(guide.y + guide.h / 2, 96);
assert.strictEqual(guide.w * HEIGHT, guide.h * WIDTH);
const pixels = badgePixels();
assert.strictEqual(pixels.length, WIDTH * HEIGHT * 4);
// 独立解码原图得到的 RGBA 摘要，覆盖行序、颜色、透明度和阴影。
assert.strictEqual(crypto.createHash('sha256').update(pixels).digest('hex'),
    '817516786343e785e2a3c151f169020f03ba8abf65a3b2aa89557f647581cb74');
assert.strictEqual(badgePixels(), pixels);
console.log('ok   导航识别、告警优先、原厂位置及徽标像素');

// 模拟车机链接后的目录。缺失或损坏的贴图不进入渲染器。
const installed = fs.mkdtempSync(path.join(os.tmpdir(), 'm3-installed-'));
try {
    const manifest = require('../mgu-app.json');
    const pkg = require('../package/package.json');
    assert(manifest.onDemand.includes('src/m3_badge.js'));
    assert(pkg.files.includes('assets'));
    const js = path.join(installed, 'javascript');
    const assets = path.join(installed, 'assets');
    const name = 'KI_2D_MLogo_M3_MSPORT.png';
    fs.mkdirSync(js);
    fs.mkdirSync(assets);
    fs.copyFileSync(require.resolve('../src/m3_badge.js'), path.join(js, 'm3_badge.js'));
    const linked = require(path.join(js, 'm3_badge.js'));
    assert.throws(() => linked.badgePixels(), /ENOENT/);
    fs.writeFileSync(path.join(assets, name), Buffer.alloc(32));
    assert.throws(() => linked.badgePixels(), /校验失败/);
    fs.copyFileSync(path.join(__dirname, '..', 'package', 'assets', name), path.join(assets, name));
    assert.deepStrictEqual(linked.badgePixels(), pixels);
    console.log('ok   车机目录、贴图校验和离线加载');
} finally {
    fs.rmSync(installed, { recursive: true, force: true });
}

class Render extends EventEmitter {
    constructor() {
        super();
        this.requests = this.images = this.connections = this.closed = 0;
        this.live = null;
    }
    connect() { this.connections++; }
    close() { this.closed++; }
    status() { this.requests++; }
    image(opts) {
        assert.strictEqual(this.live, null);
        assert(['m3_guide', 'm3_guide_ready'].includes(opts.target));
        assert.strictEqual(opts.contend, false);
        assert.strictEqual(opts.exclusive, false);
        assert.deepStrictEqual([opts.iw, opts.ih], [198, 88]);
        this.live = opts.target;
        return ++this.images;
    }
    pixels(ref, rect, data) {
        assert.strictEqual(ref, this.images);
        assert.strictEqual(data, pixels);
        return true;
    }
    drop(ref) {
        assert.strictEqual(ref, this.images);
        this.live = null;
    }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm3-'));
const warnings = [];
const states = [];
const app = new M3Overlay({ warn: (message) => warnings.push(message) }, {
    dir, createClient: () => new Render(), onGuideState: () => states.push(app.guideState)
});
try {
    app.start();
    app.select('unknown');
    assert.strictEqual(app.client, null);
    assert.strictEqual(app.timer, null);
    assert(!fs.existsSync(app.file));
    for (const mode of ['off', 'map', 'panel', 'unknown']) {
        fs.writeFileSync(app.file, JSON.stringify({ mode }));
        app.start();
        app.select(mode);
        assert.strictEqual(app.mode, 'off');
        assert.strictEqual(app.client, null);
        assert.strictEqual(app.timer, null);
    }
    fs.writeFileSync(app.file, JSON.stringify({ mode: 'guide' }));
    app.start();
    assert.strictEqual(app.mode, 'guide');
    assert.deepStrictEqual(states, []);
    console.log('ok   原厂卡片模式保持开启，原关闭和旧位置选项均不连接渲染器');
    const trialClient = app.client;
    trialClient.emit('target', 'map', 'shown');
    function guideStatus(status) {
        if (!app.waiting) app._poll();
        trialClient.emit('status', status);
        assert.strictEqual(trialClient.live, status === trial ? 'm3_guide' : null);
    }
    guideStatus(route);
    guideStatus(route);
    assert.deepStrictEqual(states, ['inactive']);
    assert.strictEqual(trialClient.images, 0);
    const ready = trial.replace(', 0x1000310 class 0 map 3', '');
    guideStatus(ready);
    guideStatus(trial);
    guideStatus(trial);
    assert.deepStrictEqual(states, ['inactive', 'waiting', 'pending']);
    trialClient.emit('layer', app.ref + 1, 'shown');
    assert.strictEqual(app.guideState, 'pending');
    trialClient.emit('layer', app.ref, 'shown');
    guideStatus(trial);
    assert.strictEqual(app.guideState, 'shown');
    trialClient.emit('refused', 'layer', app.ref, 'guide badge unavailable');
    assert.strictEqual(app.guideState, 'blocked');
    assert.strictEqual(trialClient.live, null);
    trialClient.emit('layer', 1, 'shown');
    assert.strictEqual(app.guideState, 'blocked');
    guideStatus(trial);
    trialClient.emit('layer', app.ref, 'shown');
    assert.strictEqual(app.guideState, 'shown');
    guideStatus(ready);
    assert.strictEqual(app.guideState, 'waiting');
    trialClient.emit('target', 'map', 'parked');
    assert.strictEqual(app.guideState, 'map');
    assert.strictEqual(trialClient.images, 2);
    assert(warnings.pop().includes('guide badge unavailable'));
    console.log('ok   标准版、等待导航、图层回执、拒绝、重试和地图退出的状态提示');
    trialClient.emit('target', 'map', 'shown');
    trialClient.emit('status', idle);
    assert(app.preparedGuide);
    assert.strictEqual(app.guideState, 'waiting');
    trialClient.emit('layer', app.ref, 'shown');
    app._poll();
    app._poll();
    assert.strictEqual(app.guideState, 'shown');
    for (const status of [prepared.replace(', 0x1000310 class 0 map 3', ''), prepared, idle, prepared]) {
        if (!app.waiting) app._poll();
        trialClient.emit('status', status);
        assert.strictEqual(trialClient.live, 'm3_guide_ready');
        assert.strictEqual(trialClient.images, 3);
    }
    trialClient.emit('layer', app.ref, 'waiting');
    assert.strictEqual(app.guideState, 'waiting');
    app._poll();
    trialClient.emit('status', idle.replace('waze-on-cluster', 'other'));
    assert.strictEqual(trialClient.live, null);
    app._poll();
    trialClient.emit('status', idle);
    assert(app.preparedGuide);
    trialClient.emit('target', 'map', 'parked');
    assert.strictEqual(trialClient.live, null);
    console.log('ok   导航前缓存原图，切换时复用，视频或地图退出时释放');
    trialClient.emit('target', 'map', 'shown');
    trialClient.emit('status', prepared);
    trialClient.emit('disconnected');
    assert.strictEqual(trialClient.live, null);
    assert.strictEqual(app.timer, null);
    trialClient.emit('target', 'map', 'shown');
    trialClient.emit('status', prepared);
    app._poll();
    app._poll();
    assert.strictEqual(trialClient.live, 'm3_guide_ready');
    app._poll();
    assert.strictEqual(trialClient.live, null);
    assert.strictEqual(trialClient.connections, 2);
    trialClient.emit('status', prepared);
    assert.strictEqual(trialClient.live, null);
    trialClient.emit('target', 'map', 'shown');
    trialClient.emit('status', prepared);
    trialClient.emit('quarantine');
    assert.strictEqual(app.guideState, 'blocked');
    assert.strictEqual(trialClient.live, null);
    app.select('off');
    app.start();
    assert.strictEqual(app.client, null);
    assert.strictEqual(warnings.length, 0);
    app.select('guide');
    app.stop();
    app.start();
    assert.strictEqual(app.mode, 'guide');
    app.select('off');
    fs.writeFileSync(app.file, '{');
    app.start();
    assert.strictEqual(app.client, null);
    assert.strictEqual(warnings.length, 1);
    console.log('ok   默认关闭、状态保存、拒绝显示、超时重连、关闭和异常设置');
} finally {
    app.stop();
    if (fs.existsSync(app.file)) fs.unlinkSync(app.file);
    fs.rmdirSync(dir);
}

// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const file = '/tmp/mediaramdisk_hu/covers/cover_MGU_MediaEngineWifi_7.jpg';
const track = (n, title) => ({ sink: 'FRONT', trackId: n, menuEntry: 12,
    firstLineText: '字幕', secondLineText: title + '-歌手' });
const meta = (title, url) => ({ items: [
    { key: 3, value: { stringValue: title } }, { key: 'ARTIST', value: '歌手' },
    { key: { name: 'COVER_FILE' }, value: { stringValue: url || file } }
] });

module.exports = async (root, png, spec) => {
    const { start } = require(root + '/controller');
    const { Media } = require(root + '/media');
    const { CarPlay, playing, itemOf, readPhoto } = require(root + '/carplay');
    const { Diagnostics } = require(root + '/diagnostics');
    const m = new Media();
    m.metadata(track(7, '甲'));
    m.cover({ trackId: { high: 0, low: 7 }, coverArt: { byteBufferValue: png } });
    assert(m.art.data.equals(png));
    m.metadata(track(8, '乙'));
    assert(!m.art);
    m.cover({ menuEntry: 99, trackId: 8, coverArt: png });
    m.cover({ sink: { name: 'FOND_LEFT' }, trackId: 8, coverArt: png });
    m.cover({ coverArtId: 1, data: png });
    assert(!m.art);
    m.cover({ coverArtId: 1, data: png, totalSize: 0 }, true);
    assert(m.art.data.equals(png));
    m.metadata(track(9, '丙'));
    assert(!m.art);
    m.metadata(track(10, '甲'));
    m.progress({ elapsed: 5, total: 100 }, 1000);
    m.progress({ elapsed: 6, total: 100 }, 2000);
    m.metadata(Object.assign(track(11, '甲'), { firstLineText: '下一行字幕' }));
    assert(m.until > 2000);

    assert.strictEqual(playing('PLAYER_STATE_PLAY'), true);
    assert.strictEqual(playing({ value: 3 }), false);
    assert.strictEqual(playing('STOPPED'), false);
    assert.equal(itemOf([{ key: 17, value: 'file://localhost' + file }]).file, file);
    assert.equal(itemOf(meta('甲', 'file://' + file)).file, file);
    for (const bad of ['/etc/hosts', file + '/../other', 'http://example.org/a.jpg', file + '\0.jpg']) {
        assert.strictEqual(itemOf(meta('甲', bad)).file, '');
        let refused = false;
        try { await readPhoto(bad); } catch (e) { refused = e.message === '路径不支持'; }
        assert(refused);
    }
    let resolve, stamp = 1;
    const cp = new CarPlay(() => new Promise(done => { resolve = done; }));
    cp.metadata(meta('甲'));
    const early = cp.load(m);
    cp.metadata(meta('乙'));
    resolve({ data: png, stamp });
    await early;
    assert(!cp.current(m));
    m.metadata(track(12, '乙'));
    assert(!cp.current(m));
    async function load() {
        const result = cp.load(m);
        resolve({ data: png, stamp });
        await result;
    }
    await load();
    assert(cp.current(m).data.equals(png));
    cp.metadata(meta('丙'));
    m.metadata(track(13, '丙'));
    await load();
    assert(!cp.current(m));
    stamp++;
    await load();
    assert(cp.current(m));
    cp.active = false;
    assert(!cp.current(m));
    cp.active = true;
    cp.metadata([{ key: 'TITLE', value: '丙' }, { key: 'COVER_ART', value: { binaryValue: png } }]);
    assert(cp.current(m).data.equals(png));
    console.log('PASS 前排封面、缺少可选字段、歌词变化、旧图隔离和文件范围');

    const logs = new Diagnostics({ spec });
    for (let i = 0; i < 50; i++) logs.event('记录' + i + ' 中文🎵'.repeat(20));
    const report = logs.report();
    assert(logs.events.length <= 24 && Buffer.byteLength(report) <= 500);
    assert(report.includes('记录49') && !report.includes('记录0') && !report.includes('\ufffd'));

    // 播放中才打开应用。车机先给空封面，CarPlay 通过补读才返回文件名，文件稍后才写好。
    const api = {}, ui = {}, buttons = {}, config = { enabled: true, bc: '7', strength: 'normal' };
    let sync, oldResponse, reads = 0, uploads = 0, calls = 0, hmiReads = 0, images = 0;
    class Fake extends EventEmitter {
        connect() { this.ready = true; this.emit('ready'); }
        status() { this.emit('status', '  comfort_art: 1 shown\n'); }
        image() { return 1; }
        pixels() { uploads++; return true; }
        close() {}
    }
    const ctx = { spec, log: console, onPanic() {},
        settings: { get: k => config[k], onChange: f => { sync = f; } },
        ui: {
            text(k, v) { ui[k] = v; return Promise.resolve(); },
            onClick(k, f) { buttons[k] = f; },
            async open(name) { ui.opened = name; },
            async image(k, image) {
                assert.equal(k, 'REPORT_GFX');
                const frame = image.png();
                assert(frame.length > 1000 && frame[0] === 137);
                if (process.env.QR_TEST) fs.writeFileSync(process.env.QR_TEST, frame);
                images++;
            }
        },
        signals: { async watch(iface, instance, fields) {
            Object.assign(api, fields);
            return { shutdown() {}, available: true, proxy: { async getValue(name) {
                if (name === 'coverArt') {
                    hmiReads++;
                    if (hmiReads === 1) return new Promise(r => { oldResponse = r; });
                    return { trackId: 22, coverArt: [], totalSize: 0 };
                }
                if (name === 'currentItemMetadata') { calls++; return meta('乙'); }
                return { elapsed: 7, total: 100 };
            } } };
        } }
    };
    start(ctx, () => new Fake(), async name => {
        assert.equal(name, file);
        reads++;
        if (reads === 1) throw Object.assign(Error('pending'), { code: 'ENOENT' });
        return { stamp: 'ready', data: png };
    });
    try {
        await wait(5);
        api.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 4 });
        api.statusKombiSelection({ statusActivationInstrumentPackBC: 7 });
        api.playerState('PLAYER_STATE_PLAY');
        const play = (n, title) => {
            api.playerMetadata(track(n, title));
            [5, 6].forEach(elapsed => api.trackProgress({ elapsed, total: 100 }));
        };
        play(21, '甲');
        play(22, '乙');
        oldResponse({ data: png });
        await wait(50);
        assert(!uploads && ui.STATUS === '等待当前曲目的封面');
        for (let i = 0; i < 40 && !uploads; i++) await wait(100);
        assert.equal(uploads, 1);
        assert.equal(reads, 2);
        assert(ui.GUIDE.includes('CarPlay 本机文件'));
        const lastCalls = calls;
        api.playerMetadata(Object.assign(track(23, '乙'), { firstLineText: '更新字幕' }));
        await wait(550);
        assert.equal(uploads, 1);
        assert.equal(calls, lastCalls);
        if (process.env.APP_JS) {
            await buttons.EXPORT();
            assert.equal(ui.opened, 'REPORT');
            await buttons.REFRESH_LOG();
            assert.equal(images, 2);
        }
        api.playerState('PLAYER_STATE_PAUSE');
        assert(ui.GUIDE.includes('未播放'));
        assert(ui.STATUS === '等待当前曲目的封面');
        console.log('PASS 播放中启用、补读、切歌后丢弃旧响应、延迟文件、成功后停止补读、日志容量');
    } finally {
        config.enabled = false;
        sync();
    }
};

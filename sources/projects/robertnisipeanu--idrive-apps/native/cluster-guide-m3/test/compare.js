// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { once } = require('events');
const { spawn } = require('child_process');
const { createInterface } = require('readline');
const { createHash } = require('crypto');
const assert = require('assert').strict;
const fs = require('fs');
const { ClusterRender } = require('/tmp/app/src/cluster_render_client');
const { M3Overlay } = require('/tmp/app/src/m3_overlay');
const { badgePixels } = require('/tmp/app/src/m3_badge');
const Redline = require('/tmp/red/package/javascript/cluster_render_client').ClusterRender;
const Nav = require('/tmp/red/package/javascript/nav');
const H = require('/tmp/red/package/javascript/hud-nav');
const { Canvas } = require('/tmp/red/package/javascript/kit/canvas');
const wait = ms => new Promise(r => setTimeout(r, ms));
const name = 'robertn_waze_cluster_m3';
const badgeLine = 'image of ' + name + ' on ';
const digest = pixels => createHash('sha256').update(pixels).digest('hex');
assert.equal(digest(badgePixels()), '817516786343e785e2a3c151f169020f03ba8abf65a3b2aa89557f647581cb74');

// 使用正式包里的 CarPlay 解析、方向图绘制及客户端，输入模拟的路口事件。
function turns() {
    const tracker = Nav.Tracker();
    tracker.field('carplay', 'projectedGuidanceActive', true, 10);
    tracker.field('guidance', 'guidingProvider', 'CAR_PLAY', 11);
    let now = 20;
    return (direction, distance) => {
        now += 100;
        const intersection = { uid: now, direction, formattedDistance: { distance, unit: 'METER' } };
        assert(tracker.events({ viewContent: [{ eventsInView: [{ intersection }] }] }, now, now - 2).ok);
        const m = tracker.view('route', now + 1).show;
        assert.deepEqual([m.dir, m.dist, m.unit], [direction, distance, 'm']);
        const cv = new Canvas(H.NW, H.NH);
        H.drawNav(cv, m, { palette: 'colour' });
        const data = Buffer.from(cv.d);
        assert(data.some(x => x));
        return data;
    };
}

async function run(trial, slot, fixed = false) {
    const target = trial ? (fixed ? 'guide_0x' + slot : 'guide_auto') : 'panel';
    const dir = fs.mkdtempSync('/tmp/lab-');
    const sock = dir + '/render.sock';
    const srv = spawn('build/linux/host/guide_host', [sock, trial ? '1' : '0', fixed ? '0x' + slot : 'auto'],
        { stdio: ['pipe', 'pipe', 'inherit'] });
    const out = createInterface({ input: srv.stdout });
    const cmd = action => srv.stdin.write(action + ' ' + slot + '\n');
    const map = new ClusterRender('waze-on-cluster', sock);
    const hud = new Redline('redline', sock);
    // 对照组直接模拟全屏客户端，地图应用本身只允许使用转向区域。
    const control = trial ? null : new ClusterRender(name, sock);
    const badge = new M3Overlay(console, { dir, createClient: () => new ClusterRender(name, sock) });
    const turn = turns();
    const hudLost = [];
    let status = '', timer, listOpen = false, hudRequests = 1;
    const shown = text => status.split('\n').some(l => l.includes(text) && l.endsWith(': shown'));
    const media = () => /^slot 0x200 status 2: 0x100a200 class 0 map 1/m.test(status);
    const normal = () => media() && /^target panel: .*: idle\b/m.test(status);
    const clear = () => !status.includes(badgeLine);
    const cached = () => status.includes(badgeLine + target) && !shown(badgeLine) &&
        !status.includes(badgeLine + 'panel') && !status.includes(badgeLine + 'map');
    const together = () => shown(badgeLine + target) && shown('video of waze-on-cluster on map') &&
        shown('image of redline on hud') && (trial ? normal() : !media());
    async function check(label, ok, ms = 5000) {
        const end = Date.now() + ms;
        do {
            await wait(75);
            const reply = once(map, 'status');
            map.status();
            status = (await reply)[0];
            if (ok()) return console.log('PASS ' + label);
        } while (Date.now() < end);
        throw Error(label + '\n' + status);
    }
    async function snapshot() {
        const next = once(out, 'line');
        cmd('capture');
        const s = (await next)[0];
        console.log(s);
        assert(s.includes('panel_requests=' + (trial ? '0' : '1') + ' media_requests=0 lost=' +
            (trial ? '0' : '1') + ' hud_requests=' + hudRequests + ' '));
        return s;
    }
    async function rejectImage(options, reason) {
        const test = new ClusterRender(name, sock);
        try {
            const ready = once(test, 'ready');
            test.connect();
            await ready;
            const reply = once(test, 'refused');
            const ref = test.image(Object.assign({target: 'm3_guide', x: 861, y: 52, w: 198, h: 88}, options));
            assert.deepEqual((await reply).slice(0, 3), ['layer', ref, reason]);
            console.log('PASS 拒绝越界或重复请求 ' + reason);
        } finally {
            test.close();
        }
    }
    async function pixels(expected) {
        await wait(410);
        const s = await snapshot();
        assert(s.includes(' ' + target + '=861,52,198,88'));
        assert(s.includes(' hud='));
        assert(fs.readFileSync(sock + (trial ? '.guide' : '.panel')).equals(badgePixels()));
        assert(fs.readFileSync(sock + '.hud').equals(expected));
        console.log('PASS M3 和 HUD 的实际提交像素与两个正式包逐字节一致');
    }
    console.log('CASE ' + (trial ? '实验' : '对照') + ' ' + target + ' 0x' + slot);
    try {
        assert.equal((await once(out, 'line'))[0], 'ready');
        const ready = Promise.all([once(map, 'ready'), once(hud, 'ready')]);
        hud.connect();
        map.connect();
        await ready;
        const v = map.video({ target: 'map', contend: true, stall_ms: 1600 });
        const nav = hud.image({ target: 'hud', klass: 'overlay', z: 0, x: 480, y: 250, w: H.NW, h: H.NH,
            iw: H.NW, ih: H.NH, fps: 5, sampling: 'bilinear' });
        const left = turn('LEFT', '354');
        assert(hud.pixels(nav, null, left));
        const px = Buffer.alloc(map.frameBytes(v), 127);
        timer = setInterval(() => map.frame(v, px, Date.now()), 100);
        badge.start();
        assert.equal(badge.client, null);
        await check('默认关闭，地图、原厂媒体槽位和 HUD 同时可用', () =>
            clear() && normal() && shown('video of waze-on-cluster') && shown('image of redline on hud'));
        hud.on('layer', (ref, state) => {
            if (ref === nav && state !== 'shown' && !listOpen) hudLost.push(state);
        });
        if (trial) badge.select('guide');
        else {
            const ready = once(control, 'ready');
            control.connect();
            await ready;
        }
        await wait(620);
        await check('浏览地图不补画车标', () => normal() && (trial ? cached() : clear()));
        if (trial) {
            assert(!status.includes('0x10004f1 class 0 map 1'));
            assert(!(await snapshot()).includes(' ' + target + '='));
        }
        if (trial && fixed) await rejectImage({}, 'guide badge unavailable');
        cmd('navigate');
        if (control) {
            const ref = control.image({ target: 'panel', klass: 'content', x: 861, y: 52,
                w: 198, h: 88, iw: 198, ih: 88, contend: false, exclusive: false });
            assert(control.pixels(ref, null, badgePixels()));
        }
        await check(trial ? '导航时媒体在前台，未申请全屏层' : '原方案申请全屏层，模拟媒体随后被收起', together);
        console.log(status.split('\n').filter(l => /^(target|layer|slot 0x(10[35]|200)|  guide_m3:)/.test(l)).join('\n'));
        await pixels(left);
        const right = turn('RIGHT', '180');
        assert(!left.equals(right));
        assert(hud.pixels(nav, null, right));
        await pixels(right);
        await check('Redline 从 354 米左转更新为 180 米右转', together);
        if (trial && fixed) {
            await rejectImage({ target }, 'unknown target ' + target);
            await rejectImage({}, 'guide badge unavailable');
            // 参考 Cockpit+ 的原厂模式，检查右侧原车内容和方向盘媒体列表的优先级。
            cmd('trip');
            await check('BC 可切换到行程页，车标和 HUD 保留', () =>
                /^slot 0x200 status 2: 0x100a201 class 0 map 1/m.test(status) &&
                shown(badgeLine + target) && shown('image of redline on hud'));
            cmd('music');
            await check('BC 切回原厂音乐页', together);
            listOpen = true;
            cmd('list');
            await check('方向盘媒体列表优先，HUD 按原车规则暂时让出', () =>
                normal() && shown(badgeLine + target) && status.includes('0x1000251 class 0 map 1') &&
                /^target hud: .*: waiting\b/m.test(status));
            cmd('dismiss');
            await check('退出媒体列表后 HUD 自动恢复', together);
            listOpen = false;
            hudRequests++;
            await pixels(right);
        }
        if (trial && !fixed) {
            cmd('warning');
            await check('安全带警告优先，车标退出', () =>
                cached() && normal() && status.includes('0x1000314 class 0 map 1'));
            assert(!(await snapshot()).includes(' ' + target + '='));
            cmd('clear');
            cmd('navigate');
            await check('警告解除，转向场景恢复', together, 7500);
            map.set(v, { guide_hold: false });
            await check('保留 BMW 转向提示时隐藏徽标', () => normal() && cached());
            map.set(v, { guide_hold: true });
            await check('重新隐藏转向提示后恢复徽标', together);
            badge.select('off');
            await check('关闭后车标退出，原厂媒体和 HUD 保留', () =>
                clear() && normal() && shown('image of redline on hud'));
            badge.select('guide');
            await check('再次开启后在顶部显示，未请求全屏层', together);
        }
        cmd('end');
        if (control) control.close();
        await check('结束导航释放车标', () => (trial ? cached() && !status.includes('0x10004f1 class 0 map 1') : clear()) &&
            normal() && shown('image of redline on hud'), 6500);
        if (trial) {
            assert(!(await snapshot()).includes(' ' + target + '='));
            cmd('navigate');
            await check('再次开始导航', together);
            map.set(v, { visible: false });
            await check('地图隐藏时释放车标', () => clear() && normal() && /^target map: .*: idle/m.test(status));
            map.set(v, { visible: true });
            await check('地图恢复后显示车标', together);
            badge.select('off');
            await check('关闭选项后只保留原来的转向占位场景', () =>
                normal() && clear() && status.includes('0x1000310 class 0 map 3'));
            if (fixed) await rejectImage({ x: 1244 }, 'unexpected guide badge size or position');
            if (fixed) await rejectImage({ target: 'm3_guide_ready', y: 32 }, 'unexpected guide badge size or position');
            assert(!(await snapshot()).includes(' ' + target + '='));
        }
        assert.deepEqual(hudLost, []);
        console.log('PASS HUD 没有意外中断');
    } finally {
        clearInterval(timer);
        if (control) control.close();
        badge.stop();
        hud.close();
        map.close();
        srv.stdin.end();
        if (srv.exitCode === null) await once(srv, 'close');
    }
}

const timeout = setTimeout(() => { console.error('实验超时'); process.exit(2); }, 80000);
(async () => {
    await run(false, '105');
    await run(true, '105');
    await run(true, '103');
    await run(true, '103', true);
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => clearTimeout(timeout));

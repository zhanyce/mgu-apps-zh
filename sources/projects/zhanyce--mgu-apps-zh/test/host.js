// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Linux 主机测试使用真实套接字、合成器及地图应用。模拟端只替代实车槽位表和 GPU。
const { once } = require('events');
const { spawn } = require('child_process');
const { createInterface } = require('readline');
const assert = require('assert').strict;
const fs = require('fs');
const { ClusterRender } = require('../apps/zhanyce_comfort_art/cluster_render_client');
const { Display } = require('../apps/zhanyce_comfort_art/display');
const { backdrop, decode, RECT } = require('../apps/zhanyce_comfort_art/backdrop');
const { M3Overlay } = require('/tmp/app/src/m3_overlay');
const { badgePixels } = require('/tmp/app/src/m3_badge');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function run(slot) {
    const dir = fs.mkdtempSync('/tmp/comfort-');
    const sock = dir + '/render.sock';
    const srv = spawn('build/linux/host/guide_host', [sock, '1', 'auto', slot], { stdio: ['pipe','pipe','inherit'] });
    const out = createInterface({ input: srv.stdout });
    const ready = once(out, "line");
    const cmd = name => srv.stdin.write(name + ' ' + slot + '\n');
    const make = name => new ClusterRender(name, sock);
    const map = make('waze-on-cluster'), hud = make('redline');
    const badge = new M3Overlay(console, { dir, createClient: () => make('robertn_waze_cluster_m3') });
    const display = new Display(text => console.log(text), () => make('zhanyce_comfort_art'));
    const art = backdrop(await decode(fs.readFileSync(__dirname + '/../apps/zhanyce_comfort_art/icon.png')), 'normal');
    const arrow = Buffer.alloc(200 * 76 * 4, 232);
    let video, state;
    async function capture() {
        const reply = once(out, 'line');
        cmd('measure');
        return (await reply)[0];
    }
    async function check(label, artOn, badgeOn, hudOn, held) {
        for (let i = 0; i < 100; i++) {
            await wait(60);
            state = await capture();
            assert(state.includes('panel_requests=0 media_requests=0 lost=0'));
            if (state.includes(' art=1180,100,520,480') !== artOn ||
                state.includes(' guide_auto=861,52,198,88') !== badgeOn ||
                state.includes(' hud=480,250,200,76') !== hudOn ||
                (held !== undefined && state.includes(' held=1') !== held)) continue;
            if (artOn) assert(fs.readFileSync(sock + '.art').equals(art));
            if (badgeOn) assert(fs.readFileSync(sock + '.guide').equals(badgePixels()));
            if (hudOn) assert(fs.readFileSync(sock + '.hud').equals(arrow));
            console.log('PASS', slot, label, state);
            return;
        }
        const reply = once(map, 'status');
        map.status();
        throw Error(label + ' ' + state + '\n' + (await reply)[0]);
    }
    async function refuse(name, rect) {
        const c = make(name);
        try {
            c.connect();
            await once(c, 'ready');
            const reply = once(c, 'refused');
            const ref = c.image(rect);
            const result = await reply;
            assert.deepEqual(result.slice(0, 2), ['layer', ref]);
        } finally { c.close(); }
    }
    try {
        assert.equal((await ready)[0], 'ready');
        if (slot === 'none' || slot === 'late') {
            // 仅连接封面客户端。模拟开机没有导航记录，随后仪表补报或切换空闲槽位。
            display.show(art, Date.now());
            if (slot === 'late') {
                await check('主动读取后显示封面', true, false, false, true);
                assert(state.includes('selected=105 polls=1'));
            } else {
                await wait(650);
                await check('没有槽位信息时不申请', false, false, false, false);
                assert(state.includes('selected=0 polls=1'));
                for (const rows of ['disabled', 'occupied', 'parked']) {
                    cmd('rows ' + rows);
                    await wait(220);
                    await check(rows, false, false, false, false);
                    assert(state.includes('selected=0 polls=1'));
                }
                await wait(4500);
                await check('持续等待时按间隔查询', false, false, false, false);
                assert(state.includes('selected=0 polls=2'));
                cmd('rows free105');
                await check('补报空闲槽位', true, false, false, true);
                assert(state.includes('selected=105'));
            }
            cmd('rows free103');
            await wait(400);
            await check('播放中自动切换图层', true, false, false, true);
            assert(state.includes('selected=103'));
            for (const id of ['105', '103', '105', '103']) {
                display.stop();
                await check('应用暂停释放槽位', false, false, false, false);
                cmd('rows free' + id);
                display.show(art, Date.now());
                await check('原槽位停用后换到 ' + id, true, false, false, true);
                assert(state.includes('selected=' + id));
                assert(state.includes('hud_requests=0'));
            }
            return;
        }
        map.connect();
        await once(map, 'ready');
        await check('默认关闭', false, false, false, false);
        await refuse('other', RECT);
        await refuse('zhanyce_comfort_art', Object.assign({}, RECT, { x: 0 }));
        display.show(art, Date.now());
        await check('无导航时借用空闲区域', true, false, false, true);
        await refuse('zhanyce_comfort_art', RECT);
        cmd('navigate');
        await check('原厂转向优先', false, false, false, false);
        cmd('end');
        await check('原厂转向结束', true, false, false, true);
        hud.connect();
        await once(hud, 'ready');
        const ref = hud.image({ target: 'hud', klass: 'overlay', x: 480, y: 250, w: 200, h: 76 });
        assert(hud.pixels(ref, null, arrow));
        const v = map.video({ target: 'map', contend: true, stall_ms: 1600 });
        const px = Buffer.alloc(map.frameBytes(v), 127);
        video = setInterval(() => map.frame(v, px, Date.now()), 100);
        badge.start();
        badge.select('guide');
        await wait(950);
        await check('浏览地图', true, false, true);
        cmd('navigate');
        await check('导航、徽标、HUD 和封面', true, true, true);
        for (const [hide, show] of [['trip', 'music'], ['sport', 'road'], ['list','dismiss']]) {
            cmd(hide);
            await check(hide, false, true, true);
            cmd(show);
            await check(show, true, true, true);
        }
        display.stop();
        await check('关闭封面保留导航和 HUD', false, true, true);
        display.show(art, Date.now());
        await check('重新打开', true, true, true);
        cmd('warning');
        await check('告警优先', false, false, true, false);
        cmd('clear');
        cmd('navigate');
        await check('告警结束', true, true, true);
        cmd('end');
        await check('退出导航后只留背景', true, false, true);
        display.stop();
        await check('释放槽位', false, false, true, false);
    } finally {
        clearInterval(video);
        display.stop();
        badge.stop();
        map.close();
        hud.close();
        out.close();
        srv.stdin.end();
    }
}
(async () => {
    for (const slot of ['none', 'late', '105', '103']) await run(slot);
})().catch(e => { console.error(e); process.exitCode = 1; });

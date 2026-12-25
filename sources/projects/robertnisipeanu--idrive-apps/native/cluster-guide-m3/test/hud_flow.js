// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { once } = require('events');
const { spawn } = require('child_process');
const { createInterface } = require('readline');
const assert = require('assert').strict;
const fs = require('fs');
const { ClusterRender } = require('/tmp/app/src/cluster_render_client');
const { M3Overlay } = require('/tmp/app/src/m3_overlay');
const { badgePixels } = require('/tmp/app/src/m3_badge');
const Hud = require('/tmp/red/package/javascript/hud');
const Nav = require('/tmp/red/package/javascript/nav');
const Draw = require('/tmp/red/package/javascript/hud-nav');
const { Canvas } = require('/tmp/red/package/javascript/kit/canvas');
const wait = ms => new Promise(r => setTimeout(r, ms));
const name = 'robertn_waze_cluster_m3';
const dir = fs.mkdtempSync('/tmp/redline-');
const sock = '/dev/shm/cluster-render/render.sock';
fs.mkdirSync('/dev/shm/cluster-render', { recursive: true });
const srv = spawn('build/linux/host/guide_host', [sock, '1', 'auto'], { stdio: ['pipe', 'pipe', 'inherit'] });
const out = createInterface({ input: srv.stdout });
const map = new ClusterRender('waze-on-cluster', sock);
const badge = new M3Overlay(console, { dir, createClient: () => new ClusterRender(name, sock) });
let hud, timer, status;

// 只模拟车机输入。导航状态判断、仪表连接、增量像素更新和方向图层生命周期均由 Redline 负责。
const config = { hud: 'on', hudNav: 'route', hudWithMap: 'redline' };
const settings = { get: k => config[k], set: (k, v) => { config[k] = v; }, onChange() {} };
const ctx = { settings, dataDir: dir, log: console };
const nav = Nav.start(ctx, console, { write: s => console.log(s) });
const data = { condition: 7, rpm: 1700, speed: 30, gear: 3, oil: 90 };
const car = {
    data: () => data, driveMode: () => 'sport', nav,
    redline: () => 7200, maxRpm: () => 8000, shiftPoint: () => ({ rpm: 6800, cold: false }),
    launch: () => null, indicators: () => null, mode: () => null, extras: () => ({})
};
const active = () => /layer \d+ image of robertn_waze_cluster_m3 on guide_auto, .*: shown/m.test(status);
const stock = () => /^target panel: .*: idle\b/m.test(status) &&
    /^slot 0x200 status 2: 0x100a200 class 0 map 1/m.test(status);
const hudLayers = () => (status.match(/^layer \d+ image of redline on hud, .*: shown/gm) || []).length;
async function check(label, ok) {
    const end = Date.now() + 5000;
    do {
        await wait(100);
        const reply = once(map, 'status');
        map.status();
        status = (await reply)[0];
        if (ok()) return console.log('PASS ' + label);
    } while (Date.now() < end);
    throw Error(label + '\n' + status);
}
async function capture() {
    const reply = once(out, 'line');
    srv.stdin.write('capture\n');
    const line = (await reply)[0];
    console.log(line);
    assert(line.includes('panel_requests=0 media_requests=0 lost=0 hud_requests=1'));
    return line;
}
let uid = 0;
async function turn(direction, distance) {
    const intersection = { uid: ++uid, direction, formattedDistance: { distance, unit: 'METER' } };
    nav.tap('events', 'reply', { viewContent: [{ eventsInView: [{ intersection }] }] }, Nav.mono());
    const m = nav.view('route').show;
    assert.deepEqual([m.dir, m.dist], [direction, distance]);
    await check('Redline 控制转速和转向图层 ' + direction + ' ' + distance + ' m',
        () => stock() && active() && hud.directionsShown() && hudLayers() >= 2);
    await wait(450);
    const s = await capture();
    assert(s.includes(' guide_auto=861,52,198,88') && s.includes(' hud='));
    const cv = new Canvas(Draw.NW, Draw.NH);
    Draw.drawNav(cv, m, { palette: 'colour' });
    assert(fs.readFileSync(sock + '.guide').equals(badgePixels()));
    assert(fs.readFileSync(sock + '.hud').equals(Buffer.from(cv.d)));
    console.log('PASS Redline 实际上传的转向图与当前路口一致');
}
async function run() {
    console.log('CASE 启动 Redline 2.2.8 的 Hud.start 和 Nav.start');
    assert.equal((await once(out, 'line'))[0], 'ready');
    const ready = once(map, 'ready');
    map.connect();
    await ready;
    const v = map.video({ target: 'map', contend: true, stall_ms: 1600 });
    const frame = Buffer.alloc(map.frameBytes(v), 127);
    timer = setInterval(() => map.frame(v, frame, Date.now()), 100);
    badge.select('guide');
    hud = Hud.start(ctx, car);
    await check('未导航时保留转速图层，无额外徽标和方向箭头',
        () => stock() && hudLayers() && !active() && !hud.directionsShown());
    nav.tap('carplay', 'projectedGuidanceActive', true);
    nav.tap('guidance', 'guidingProvider', 'CAR_PLAY');
    srv.stdin.write('navigate 105\n');
    await turn('LEFT', '354');
    await turn('RIGHT', '180');
    nav.tap('carplay', 'projectedGuidanceActive', false);
    nav.tap('guidance', 'guidingProvider', 'NONE');
    srv.stdin.write('end 105\n');
    await check('结束导航后箭头和徽标退出，原厂媒体槽位、转速图层保留',
        () => stock() && !active() && !hud.directionsShown() && hudLayers());
    const s = await capture();
    assert(!s.includes(' guide_auto=') && !s.includes(' hud='));
}
const timeout = setTimeout(() => { console.error('HUD 超时'); process.exit(2); }, 22000);
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
    clearInterval(timer);
    badge.stop();
    if (hud) hud.stop();
    map.close();
    srv.stdin.end();
    if (srv.exitCode === null) await once(srv, 'close');
    clearTimeout(timeout);
});

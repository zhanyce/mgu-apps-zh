// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { once } = require('events');
const { spawn } = require('child_process');
const { createInterface } = require('readline');
const { performance } = require('perf_hooks');
const assert = require('assert').strict;
const fs = require('fs');
const { ClusterRender } = require('/tmp/app/src/cluster_render_client');
const { M3Overlay } = require('/tmp/app/src/m3_overlay');
const { badgePixels } = require('/tmp/app/src/m3_badge');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const now = () => Math.round(performance.now());

// 测量转向场景处于前台时，模拟图形后端是否已经提交完整车标。不会读取实车数据。
async function run(slot, delay) {
    const dir = fs.mkdtempSync('/tmp/transition-');
    const sock = dir + '/render.sock';
    const srv = spawn('build/linux/host/guide_host', [sock, '1', 'auto'], { stdio: ['pipe', 'pipe', 'inherit'] });
    const out = createInterface({ input: srv.stdout });
    const cmd = action => srv.stdin.write(action + ' ' + slot + '\n');
    const map = new ClusterRender('waze-on-cluster', sock);
    const badge = new M3Overlay(console, { dir, createClient: () => new ClusterRender('robertn_waze_cluster_m3', sock) });
    let timer;
    async function sample() {
        await wait(15);
        const reply = once(out, 'line');
        cmd('measure');
        const state = (await reply)[0];
        assert(state.includes('panel_requests=0 media_requests=0 lost=0 hud_requests=0'));
        if (state.includes(' held=0')) assert(state.includes(' allowed=0'));
        return { held: state.includes(' held=1'), shown: state.includes(' guide_auto=861,52,198,88') };
    }
    try {
        assert.equal((await once(out, 'line'))[0], 'ready');
        const ready = once(map, 'ready');
        map.connect();
        await ready;
        const video = map.video({ target: 'map', contend: true, stall_ms: 1600 });
        const data = Buffer.alloc(map.frameBytes(video), 127);
        timer = setInterval(() => map.frame(video, data, Date.now()), 100);
        badge.select('guide');
        const start = now();
        while (badge.guideState !== 'waiting' && now() - start < 5500) await wait(25);
        assert.equal(badge.guideState, 'waiting');
        await wait(75);
        assert.deepEqual(await sample(), { held: false, shown: false });
        if (delay) cmd('defer');
        const request = now();
        cmd('navigate');
        let held, shown, restored = !delay;
        while (now() - request < 5500) {
            const frame = await sample();
            if (!held && frame.held) held = now();
            if (frame.held && frame.shown && !shown) shown = now();
            if (shown) assert(frame.held && frame.shown);
            if (!restored && held && now() - held >= delay) {
                cmd('navigate');
                restored = true;
            }
            if (shown && restored) break;
        }
        assert(held && shown && restored);
        await wait(250);
        assert.deepEqual(await sample(), { held: true, shown: true });
        assert(fs.readFileSync(sock + '.guide').equals(badgePixels()));
        const end = now();
        cmd('end');
        let blank, released;
        while (now() - end < 4500) {
            const frame = await sample();
            if (!frame.held) {
                released = now();
                break;
            }
            if (!frame.shown && !blank) blank = now();
        }
        assert(released);
        const gap = blank ? released - blank : 0;
        console.log('0x' + slot, { remapDelayMs: delay, requestToSlotMs: held - request, startGapMs: shown - held,
            endGapMs: gap, heldAfterEndMs: released - end });
        assert(shown - held < 150);
        assert.equal(gap, 0);
        assert(released - end < 3500);
        assert.deepEqual(await sample(), { held: false, shown: false });
        console.log('PASS 转向场景交接期间保留完整车标，交还仪表后不再补画');
    } finally {
        clearInterval(timer);
        badge.stop();
        map.close();
        srv.stdin.end();
        if (srv.exitCode === null) await once(srv, 'close');
        fs.rmSync(dir, { recursive: true, force: true });
    }
}
const timeout = setTimeout(() => process.exit(2), 35000);
run('105', 0).then(() => run('103', 2200))
    .catch(e => { console.error(e); process.exitCode = 1; }).finally(() => clearTimeout(timeout));

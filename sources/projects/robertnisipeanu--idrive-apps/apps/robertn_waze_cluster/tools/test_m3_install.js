// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('assert');
const EventEmitter = require('events');
const { GuideInstaller } = require('../src/m3_install.js');

const source = 'zhanyce/mgu-apps-zh';
const tool = 'cluster-guide-m3';
const renderer = 'cluster-render';
const query = { op: 'status' };
const install = { op: 'install', id: tool };
function snapshot() {
    return {
        type: 'state', unit: { hmi: 'ID7' }, online: true, catalog: { checking: false },
        sources: [{ id: 'zh', type: 'github', label: source, channel: 'releases', status: 'ok' }],
        components: [
            { id: tool, kind: 'tool', version: '0.1.1', installed: null, from: source, source: 'zh',
                installAs: tool, status: 'available', compat: 'yes' },
            { id: renderer, kind: 'tool', installed: '0.11.0', from: 'robertnisipeanu/idrive-apps' }
        ]
    };
}

function start() {
    const requests = [], states = [];
    let connections = 0;
    const socket = Object.assign(new EventEmitter(), {
        setEncoding(enc) { assert.strictEqual(enc, 'utf8'); },
        write(line) { requests.push(JSON.parse(line)); },
        destroy() { this.closed = true; },
        send(s) { this.emit('data', JSON.stringify(s) + '\n'); }
    });
    const client = new GuideInstaller(() => states.push(client.state), path => {
        assert.strictEqual(path, '/dev/shm/mgu-updater/updater.sock');
        assert.strictEqual(++connections, 1);
        return socket;
    });
    client.start();
    socket.emit('connect');
    assert.deepStrictEqual(requests, [query]);
    return { socket, client, states, requests };
}

{
    const { socket, client, states, requests } = start();
    const s = snapshot();
    s.catalog.checking = true;
    socket.send(s);
    assert.deepStrictEqual(requests, [query]);
    s.catalog.checking = false;
    const line = JSON.stringify(s) + '\n';
    socket.emit('data', line.slice(0, 40));
    socket.emit('data', line.slice(40) + line);
    client.start();
    s.busy = { id: tool, op: 'install' };
    socket.send(s);
    s.busy = null;
    s.components[0].installed = '0.1.1';
    socket.send(s);
    socket.emit('close');
    assert.deepStrictEqual(requests, [query, install]);
    assert.deepStrictEqual(states, ['checking', 'installing', 'restart']);
    assert(socket.closed);
}
console.log('ok   只安装中文源实验工具一次，等待商店确认安装成功');

{
    const { socket, states, requests } = start();
    const s = snapshot();
    Object.assign(s.components[0], { installed: '0.1.0', status: 'update' });
    socket.send(s);
    socket.send(s);
    assert.deepStrictEqual(states, ['checking', 'installing']);
    Object.assign(s.components[0], { installed: '0.1.1', status: 'installed' });
    socket.send(s);
    assert.deepStrictEqual(states, ['checking', 'installing', 'restart']);
    assert.deepStrictEqual(requests, [query, install]);
}
console.log('ok   只升级已知旧版，商店报告新版安装成功后才提示重启');

for (const modify of [
    s => { s.unit.hmi = 'ID8'; }, s => { s.online = false; }, s => { s.safeMode = {}; },
    s => { s.busy = { id: 'other' }; }, s => { s.rebooting = true; },
    s => { s.sources[0].type = 'file'; }, s => { s.sources[0].error = 'offline'; },
    s => { s.sources[0].label = 'other/mgu-apps-zh'; }, s => { s.sources[0].channel = 'branch:dev'; },
    (s, c) => { c.from = 'other/mgu-apps-zh'; }, (s, c) => { c.source = 'other'; },
    (s, c) => { c.installAs = 'other'; }, (s, c) => { c.version = '0.2.0'; },
    (s, c) => { c.version = '0.1.0'; }, (s, c) => { c.installed = '0.1.0'; },
    (s, c) => { c.installed = '0.1.2'; c.status = 'update'; },
    (s, c) => { c.compat = 'no'; }, (s, c) => { c.blocked = 'busy'; },
    (s, c) => { c.kind = 'app'; }, s => { s.components.shift(); },
    s => { s.components.push({ id: tool + '@other', installAs: tool }); }
]) {
    const { socket, client, requests } = start();
    const s = snapshot();
    modify(s, s.components[0]);
    socket.send(s);
    assert.strictEqual(client.state, 'store');
    assert.deepStrictEqual(requests, [query]);
}
for (const change of [{ installed: null }, { installed: '0.9.2' }, { installed: '2.9.11' },
    { from: 'other/renderer' }, { pendingReboot: true }, { queued: true }, { repair: 'required' }]) {
    const { socket, client, requests } = start();
    const s = snapshot();
    Object.assign(s.components[1], change);
    socket.send(s);
    assert.strictEqual(client.state, 'renderer');
    assert.deepStrictEqual(requests, [query]);
}
console.log('ok   来源、重名、版本、兼容性、忙碌、离线和安全模式检查');

for (const queued of [false, true]) {
    const { socket, client, requests } = start();
    const s = snapshot();
    if (queued) {
        s.components[0].queued = true;
        socket.send(s);
        assert.strictEqual(client.state, 'installing');
        s.components[0].queued = false;
    }
    s.components[0].installed = '0.1.1';
    socket.send(s);
    assert.strictEqual(client.state, queued ? 'restart' : 'installed');
    assert.deepStrictEqual(requests, [query]);
}
for (const fail of [
    socket => socket.emit('error', new Error('offline')),
    socket => socket.emit('close'),
    socket => socket.emit('data', '{\n'),
    socket => socket.send({ type: 'error', op: 'install' }),
    socket => {
        const s = snapshot();
        s.components[0].error = 'install failed';
        socket.send(s);
    }
]) {
    const { socket, client, requests } = start();
    socket.send(snapshot());
    fail(socket);
    socket.send(snapshot());
    assert.deepStrictEqual(requests, [query, install]);
    assert.strictEqual(client.state, 'store');
    assert(socket.closed);
}
{
    const { socket, client, requests } = start();
    client.stop();
    socket.send(snapshot());
    assert.deepStrictEqual(requests, [query]);
    assert.strictEqual(client.state, '');
}
console.log('ok   已安装、已排队、安装失败、断开和取消选择均不重复提交');

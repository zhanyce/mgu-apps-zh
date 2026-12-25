// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const net = require('net');
const SOCKET = '/dev/shm/mgu-updater/updater.sock';
const TOOL = 'cluster-guide-m3';
const VERSION = '0.1.1';
const SOURCE = 'zhanyce/mgu-apps-zh';
const STANDARD = 'robertnisipeanu/idrive-apps';

// 商店给同名组件分配不同的行 ID。只接受目标安装名和来源都能核实的工具。
function matches(row, id, repo) {
    return row && row.id === id && row.kind === 'tool' && row.from === repo &&
        (!row.installAs || row.installAs === id) && (!row.listedId || row.listedId === id) &&
        !row.blocked && !row.problem && !row.repair && !row.needsSetup && !row.nextStart;
}

class GuideInstaller {
    constructor(onChange, connect = net.connect) {
        this.onChange = onChange;
        this.connect = connect;
        this.state = '';
        this.socket = null;
    }

    _set(state) {
        if (this.state === state) return;
        this.state = state;
        this.onChange();
    }

    stop(state = '') {
        clearTimeout(this.timer);
        const socket = this.socket;
        this.socket = null;
        if (socket) socket.destroy();
        this._set(state);
    }

    // 仅在车主主动选择第 4 项时连接。启动恢复设置、浏览选项和状态轮询都不会安装。
    start() {
        if (this.socket) return;
        this._set('checking');
        let socket;
        try {
            socket = this.socket = this.connect(SOCKET);
        } catch (_) {
            this.stop('store');
            return;
        }
        const failed = () => {
            if (socket === this.socket) this.stop('store');
        };
        const timeout = (ms) => {
            clearTimeout(this.timer);
            this.timer = setTimeout(failed, ms);
        };
        timeout(10000);
        socket.setEncoding('utf8');
        socket.on('error', failed);
        socket.on('close', failed);
        socket.once('connect', () => {
            if (socket === this.socket) socket.write('{"op":"status"}\n');
        });
        // 状态可能包含账号信息。逐行处理，不记录或保存商店返回的数据。
        let buffer = '';
        socket.on('data', (chunk) => {
            if (socket !== this.socket) return;
            buffer += chunk;
            if (buffer.length > 8 * 1024 * 1024) return failed();
            let end;
            while (socket === this.socket && (end = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, end);
                buffer = buffer.slice(end + 1);
                try {
                    const msg = JSON.parse(line);
                    if (msg.type === 'error') return failed();
                    if (msg.type === 'state') this._status(msg, timeout);
                } catch (_) {
                    return failed();
                }
            }
        });
    }

    _status(s, timeout) {
        if (!s.unit || s.unit.hmi !== 'ID7' || s.safeMode || s.rebooting ||
            !Array.isArray(s.components) || !Array.isArray(s.sources)) return this.stop('store');
        if (s.catalog && s.catalog.checking) return;

        const tools = s.components.filter(c => c.id === TOOL || c.installAs === TOOL || c.listedId === TOOL);
        const tool = tools[0];
        if (tools.length !== 1 || !matches(tool, TOOL, SOURCE)) return this.stop('store');
        const source = s.sources.find(x => x.id === tool.source);
        if (!source || source.type !== 'github' || source.label !== SOURCE ||
            (source.channel && source.channel !== 'releases')) return this.stop('store');

        // 已排队的请求只跟踪结果，即使重复选择或切换页面也不重发。
        if (tool.queued || (s.busy && s.busy.id === TOOL)) {
            if (s.busy && s.busy.id === TOOL && s.busy.op && s.busy.op !== 'install') return this.stop('store');
            if (this.state !== 'installing') timeout(90000);
            this._set('installing');
            return;
        }
        if (tool.installed === VERSION) {
            return this.stop(this.state === 'installing' || tool.pendingReboot ? 'restart' : 'installed');
        }
        if (tool.installed && tool.installed !== '0.1.0') return this.stop('store');
        if (this.state === 'installing') {
            if (tool.error) this.stop('store');
            return;
        }

        // 避免商店为实验自动升级或替换 HUD 和地图共用的渲染器。
        const renderer = s.components.find(c => c.id === 'cluster-render');
        if (!matches(renderer, 'cluster-render', STANDARD) || renderer.installed !== '0.11.0' ||
            renderer.pendingReboot || renderer.queued) return this.stop('renderer');
        if (s.busy || !s.online || source.error || source.status !== 'ok' ||
            tool.version !== VERSION || tool.status !== (tool.installed ? 'update' : 'available') || tool.compat !== 'yes' ||
            tool.pendingReboot) return this.stop('store');
        this._set('installing');
        timeout(90000);
        this.socket.write(JSON.stringify({ op: 'install', id: TOOL }) + '\n');
    }
}

module.exports = { GuideInstaller };

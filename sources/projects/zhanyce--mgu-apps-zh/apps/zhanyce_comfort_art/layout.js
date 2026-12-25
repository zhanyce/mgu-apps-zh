// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const net = require('net');
const endpoint = '/run/cluster-comfort-art/layout.sock';
const fields = ['LAY_RESULT', 'LAY_CARD', 'LAY_IMAGES', 'LAY_HINT', 'LAY_FILES'];

// 每次点击只接收一行摘要。绝对超时覆盖连接和响应，不反复启动检查。
function request() {
    return new Promise(resolve => {
        const socket = net.createConnection(endpoint);
        let data = '', done = false;
        const timer = setTimeout(() => finish({ state: 'SOCKET', issue: 'TIMEOUT' }), 40000);
        function finish(r) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            socket.destroy();
            resolve(r);
        }
        function fail(code) { finish({ state: 'SOCKET', issue: code }); }
        socket.on('error', e => fail(e.code || 'IO'));
        socket.on('close', () => fail('CLOSED'));
        socket.on('data', chunk => {
            data += chunk.toString('ascii');
            if (data.length > 2048) return fail('SIZE');
            if (data.indexOf('\n') < 0) return;
            try {
                const r = JSON.parse(data);
                if (!r || !/^(OK|MULTI|CARD|FILES|HMI|ERROR)$/.test(r.state)) return fail('FORMAT');
                finish(r);
            } catch (_) { fail('FORMAT'); }
        });
    });
}

function lines(r) {
    if (r.state === 'SOCKET' || r.state === 'ERROR') {
        return ['检查未完成', '检查组件 · ' + (r.issue || 'ERROR'),
            '请确认渲染组件已更新至 0.1.3', '停车重启主机后再试', '如仍失败，请拍下此页'];
    }
    const limit = (s, n) => !s ? '-' : s.length > n ? s.slice(0, n - 1) + '…' : s;
    const states = {
        FILES: '未读到布局文件', HMI: '无法解析主机标识表', CARD: '未识别音乐卡片', MULTI: '卡片定义有多份'
    };
    const warnings = {
        EACCES: '读取权限不足', ENOENT: '未找到主机程序', IDS: '标识表格式未知',
        LIMIT: '达到读取上限', PBW: '部分布局未解析', IO: '文件读取异常'
    };
    let result = states[r.state];
    if (r.state === 'OK') {
        if (r.shared) result = '小图与背景引用同一参数';
        else if (r.small && r.large && !r.missing && !r.issue) result = '小图与背景引用不同参数';
        else if (r.missing || r.issue) result = '仅解析了部分布局';
        else if (r.large) result = '识别到背景图片绑定';
        else if (!r.small) result = '未确认卡片图片来源';
        else result = '未识别到背景图片绑定';
    }
    const status = r.issue ? (warnings[r.issue] || r.issue) + ' ' + r.issue : '';
    const hint = r.missing ? '未解析 ' + limit(r.missing, 20) :
        r.control ? '显示参数 ' + limit(r.control, 20) : r.linked ? '有背景控件，未识别控制参数' : '';
    const small = r.small ? limit(r.small, 16) : r.coverNode ? '仅控件' : '未识别';
    const large = r.large ? limit(r.large, 16) : r.linked ? '仅控件' : '未识别';
    const skipped = r.skipped ? ' · 跳过 ' + r.skipped : '';
    return [
        result,
        (r.card ? limit(r.card, 22) + (r.cards > 1 ? ' 等' + r.cards + '个' : '') : '卡片 -') + ' · 已读 ' + r.count + skipped,
        '小图 ' + small + '    背景 ' + large,
        status && hint ? hint + ' · ' + r.issue : status || hint || '请拍下此页供分析',
        'PBW ' + (r.pbw || '-') + '    PBA ' + (r.pba || '-')
    ];
}

function bindLayout(ui, read) {
    let busy = false;
    const show = rows => Promise.all(fields.map((key, i) => ui.text(key, rows[i] || ' ')));
    async function inspect(open) {
        if (busy) return;
        busy = true;
        try {
            // 先打开菜单，独立显示进度和结果，播放状态刷新只写主界面。
            if (open) await Promise.all([ui.text('INSPECT', '正在检查原厂布局…'), ui.open('LAYOUT')]);
            await show(['正在读取原厂布局…', '请稍候，最多约 40 秒']);
            const rows = lines(await (read || request)());
            const title = '检查原厂布局 · ' + rows[0];
            rows[0] += ' · 重查';
            await Promise.all([show(rows), ui.text('INSPECT', title)]);
        } catch (_) {
            await Promise.all([show(['检查未完成 · 重查', '请拍下此页 · UI']), ui.text('INSPECT', '检查原厂布局 · UI 异常')]);
        } finally {
            busy = false;
        }
    }
    ui.onClick('INSPECT', () => inspect(true));
    ui.onClick('LAY_RESULT', () => inspect(false));
}

module.exports = { bindLayout, lines };

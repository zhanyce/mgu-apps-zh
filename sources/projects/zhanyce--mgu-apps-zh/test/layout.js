// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const net = require('net');
const { inspect } = require((process.env.TOOL_JS || '../native/cluster-comfort-art/files') + '/inspect');
const { bindLayout, lines } = require((process.env.APP_JS || '../apps/zhanyce_comfort_art') + '/layout');

// 合成一个 ELF64 标识表和 PBW 消息，通过生产读取器验证参数映射，不依赖车机文件。
const ids = new Map();
function ref(name) {
    if (!ids.has(name)) ids.set(name, ids.size + 1);
    return Buffer.from([8, ids.get(name)]);
}
function program() {
    const data = Buffer.alloc(65536);
    Buffer.from('7f454c460201', 'hex').copy(data, 0);
    data.writeUInt32LE(64, 32);
    data.writeUInt16LE(56, 54);
    data.writeUInt16LE(1, 56);
    data.writeUInt32LE(1, 64);
    data.writeUInt32LE(data.length, 96);
    const names = Array.from(ids.keys()).concat('eGfxIdWidgetType_eWidgetType_EmbeddedSurface');
    let offset = 12000;
    for (let i = 0; i < 1100; i++) {
        data.writeUInt32LE(offset, 256 + i * 8);
        offset += data.write(names[i] || ('eGfxIdTest' + i), offset) + 1;
    }
    return data;
}
function msg(tag, ...parts) {
    const b = Buffer.concat(parts), n = b.length;
    const size = n < 128 ? [n] : [128 | (n & 127), n >> 7];
    return Buffer.concat([Buffer.from([tag * 8 + 2].concat(size)), b]);
}
const param = n => ref('eGfxIdParameter_' + n);
const type = n => ref('eGfxIdWidgetType_' + n);
const bind = (input, name) => msg(3, msg(1, param(input)), msg(2, msg(1, param(name))));
const child = (name, t, ...pairs) => msg(3, msg(1, ref('eGfxIdWidget_' + name)), msg(2, type(t)), ...pairs);
const def = (name, ...parts) => msg(1, msg(1, type(name)), ...parts);
const media = 'LT_Table_IC_MediaWidget47422';
const small = child('Small', 'LT_Label_CoverArt46476', bind('art', 'track'));
const bg = source => child('CoverBackground', 'LT_Mask', bind('art', source), bind('visible', 'showBg'));
const leaf = def('LT_Label_CoverArt46476', child('CoverArt', 'eWidgetType_Image', bind('image', 'art')));
const mask = def('LT_Mask', child('MaskedImage', 'eWidgetType_MaskedImage', bind('image', 'art')));

async function layouts(root) {
    const main = path.join(root, 'HmiMain3D');
    const dir = path.join(root, 'bmw/widget/generated');
    const pbw = path.join(dir, 'Spec_IC.pbw');
    const page = path.join(root, 'bmw/app/hmiic/hmiicwidgetmedia.pba');
    const run = () => inspect([root + '/absent', root], main);
    assert.equal((await run()).state, 'FILES');
    for (const d of ['bmw', 'bmw/widget', 'bmw/widget/generated', 'bmw/app', 'bmw/app/hmiic', 'common', 'common/widget']) {
        fs.mkdirSync(path.join(root, d));
    }
    fs.writeFileSync(page, 'synthetic');
    fs.writeFileSync(path.join(root, 'common/widget/Spec_Label.pbw'), Buffer.concat([leaf, mask]));
    fs.writeFileSync(pbw, def(media, small, bg('track')));
    assert.equal((await run()).issue, 'ENOENT');
    fs.writeFileSync(main, 'invalid');
    assert.equal((await run()).issue, 'IDS');
    async function sample(...parts) {
        fs.writeFileSync(main, program());
        fs.writeFileSync(pbw, Buffer.concat(parts));
        const before = fs.readFileSync(pbw);
        const result = await run();
        assert(before.equals(fs.readFileSync(pbw)));
        return result;
    }
    const same = await sample(def(media, small, bg('track')));
    assert.equal(same.state, 'OK');
    assert.equal(same.card, 'MediaWidget47422');
    assert(same.shared && same.control === 'showBg' && same.small === 'track');
    assert(same.pba.length === 8 && same.pbw.length === 8);
    assert(lines(same)[0].includes('同一参数'));
    const diff = await sample(def(media, small, bg('wallpaper')));
    assert(!diff.shared && diff.large === 'wallpaper' && lines(diff)[0].includes('不同参数'));
    const other = await sample(def(media, small), def('LT_CID', bg('track')));
    assert(!other.large && !other.shared && !other.linked);
    const staticMask = child('CoverBackground', 'eWidgetType_MaskedImage', bind('maskImage', 'track'));
    assert(!(await sample(def(media, small, staticMask))).large);
    assert.equal((await sample(def(media, small), def(media, bg('track')))).state, 'MULTI');
    assert((await sample(def(media, child('CoverBackground', media, bind('image', 'track'))))).missing);
    assert((await sample(def(media, child('CoverBackground', 'LT_Unknown')))).missing);
    // 多个同名文件时保留实际卡片文件的摘要。非卡片文件缺少定义单独计数。
    const extra = path.join(root, 'common/widget/Spec_IC.pbw');
    const skipped = path.join(root, 'common/widget/Extra.pbw');
    fs.writeFileSync(extra, def('LT_CID', bg('track')));
    fs.writeFileSync(skipped, Buffer.from([10, 30, 1]));
    fs.writeFileSync(main, program());
    const selected = await sample(def(media, small, bg('track')));
    assert.equal(selected.pbw, same.pbw);
    assert.equal(selected.skipped, 1);
    assert(!selected.issue && selected.shared && lines(selected)[1].includes('跳过 1'));
    const unbound = await sample(def(media, child('CoverArt', 'LT_Label_CoverArt46476'), staticMask));
    assert(unbound.coverNode && unbound.linked && !unbound.shared && !unbound.small && !unbound.large);
    assert(lines(unbound)[2].includes('小图 仅控件') && lines(unbound)[2].includes('背景 仅控件'));
    fs.unlinkSync(extra);
    fs.unlinkSync(skipped);
    const broken = await sample(Buffer.from([10, 30, 1]));
    assert(broken.state === 'CARD' && broken.issue === 'PBW');
    console.log('PASS 原厂布局解析、同源和独立参数、静态遮罩、文件缺失、冲突和循环引用');
    return same;
}

async function screen(root, result) {
    const file = path.join(root, 'layout.sock');
    const connect = net.createConnection;
    const handlers = {}, rows = {};
    let calls = 0, opens = 0;
    const server = net.createServer(socket => {
        calls++;
        if (calls === 1) {
            const data = JSON.stringify(result);
            socket.write(data.slice(0, 13));
            setTimeout(() => socket.end(data.slice(13) + '\n'), 10);
        } else socket.end('invalid\n');
    });
    await new Promise(resolve => server.listen(file, resolve));
    net.createConnection = dest => {
        assert.equal(dest, '/run/cluster-comfort-art/layout.sock');
        return connect(file);
    };
    try {
        bindLayout({
            onClick: (key, fn) => { handlers[key] = fn; },
            open: name => { assert.equal(name, 'LAYOUT'); opens++; },
            text: (key, value) => { rows[key] = value; }
        });
        assert.equal(calls, 0);
        await Promise.all([handlers.INSPECT(), handlers.INSPECT()]);
        assert.equal(calls, 1);
        assert(rows.LAY_RESULT.includes('同一参数') && rows.LAY_HINT.includes('showBg'));
        assert(rows.LAY_CARD.includes('47422') && rows.LAY_IMAGES.includes('track'));
        assert(rows.LAY_FILES.includes(result.pba) && rows.LAY_FILES.includes(result.pbw));
        await handlers.LAY_RESULT();
        assert(rows.LAY_CARD.includes('FORMAT') && !rows.LAY_FILES.includes(result.pbw));
        assert.equal(opens, 1);
        await new Promise(resolve => server.close(resolve));
        await handlers.INSPECT();
        assert(rows.LAY_CARD.includes('ENOENT') && rows.LAY_IMAGES.includes('0.1.3'));
        assert(!rows.STATUS && !rows.GUIDE);
        console.log('PASS 手动启动、结果页、防重复、分段传输、重查、无组件和异常响应');
    } finally {
        net.createConnection = connect;
        if (server.listening) server.close();
    }
}

async function main() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'layout-'));
    function remove(p) {
        if (!fs.lstatSync(p).isDirectory()) return fs.unlinkSync(p);
        fs.readdirSync(p).forEach(n => remove(path.join(p, n)));
        fs.rmdirSync(p);
    }
    try { await screen(root, await layouts(root)); } finally { remove(root); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });

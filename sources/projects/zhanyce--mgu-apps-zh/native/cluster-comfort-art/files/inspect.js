// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const widgets = require('./widgets');

const roots = ['/mnt/dataro/data/hmi', '/mnt/dataro/dataro1/hmi'];
const program = '/usr/bin/HmiMain3D';
const media = /^eGfxIdWidgetType_LT_(?:Table_)?IC_(?:MediaWidget|WidgetMedia)[a-z0-9_]*$/i;
const art = /cover_?art|album_?(?:art|cover)|artwork/i;
const bg = /(?:cover(?:_?art)?|album|media|artwork)_?(?:background|bg|backdrop)|(?:background|bg)_?(?:cover|album)/i;
const decoration = /border|frame|placeholder|shadow|overlay|icon/i;
const picture = /image|graphic|texture|picture|bitmap|cover|artwork|photo/i;
const property = /visible|visibility|opacity|enable|alpha|mask|size|width|height|color|colour|offset|position|scale|index|mode|type|fade|frame|border/i;
const brief = s => s.replace(/^eGfxId(?:WidgetType|Widget|Parameter)_/, '').replace(/^eParam_/, '')
    .replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
const digest = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 8);
const denied = e => e.code === 'EACCES' || e.code === 'EPERM';

// 仅从仪表音乐卡片出发，逐层核对形参和实参。不能用全局遮罩或静态图标推断背景绑定。
function trace(name, defs, nm) {
    const small = new Set(), large = new Set(), controls = new Set();
    const stack = new Set(), children = new Map();
    let visits = 0, missing = '', linked = false, coverNode = false;
    function walk(type, parent, inArt, inBg) {
        if (stack.size >= 16 || stack.has(type) || ++visits > 1500 || !defs.get(type)) {
            missing = missing || brief(type);
            return;
        }
        stack.add(type);
        if (!children.has(type)) children.set(type, widgets.children(defs.get(type), nm));
        for (const child of children.get(type)) {
            if (!child.type) { missing = missing || '?'; continue; }
            const label = (child.name || '') + '/' + child.type;
            if (decoration.test(label)) continue;
            const background = inBg || bg.test(label);
            const cover = inArt || art.test(label);
            if (background) linked = true;
            else if (cover) coverNode = true;
            const next = new Map();
            for (const p of child.params) {
                if (!p.param || !p.bound) continue;
                const source = parent ? parent.get(p.bound) : p.bound;
                if (!source) continue;
                next.set(p.param, source);
                if (background && /visible|visibility|alpha|opacity|enable/i.test(p.param)) controls.add(source);
                if (!background && !cover) continue;
                if (defs.has(child.type) || !/eWidgetType_.*(?:Image|Picture|Graphic|Bitmap|CoverArt)/i.test(child.type)) continue;
                if (picture.test(p.param) && !property.test(p.param) && !decoration.test(source)) {
                    (background ? large : small).add(source);
                }
            }
            if (defs.has(child.type)) walk(child.type, next, cover, background);
            else if (!/eWidgetType_/i.test(child.type) && (background || cover || next.size)) {
                missing = missing || brief(child.type);
            }
        }
        stack.delete(type);
    }
    walk(name, null, false, false);
    const first = set => set.size ? brief(set.values().next().value) + (set.size > 1 ? '+' : '') : '';
    const shared = Array.from(small).find(s => large.has(s));
    return {
        small: shared ? brief(shared) : first(small), large: shared ? brief(shared) : first(large),
        shared: !!shared, control: first(controls), linked, coverNode, missing
    };
}

// 分别检查每个 HMI 目录，避免拼接两套固件。widget 和 generated 的位置沿用 mgu-render。
function locate(root) {
    const files = [], pages = [], seen = new Set();
    let count = 0, issue = '';
    function note(e) {
        if (denied(e)) issue = 'EACCES';
        else if (!issue && e.code !== 'ENOENT') issue = 'IO';
    }
    function visit(dir, depth, widget) {
        if (count > 16000 || files.length >= 4096) { issue = 'LIMIT'; return; }
        let names;
        try {
            const stat = fs.statSync(dir);
            if (!stat.isDirectory()) return;
            const key = stat.dev + ':' + stat.ino;
            if (seen.has(key)) return;
            seen.add(key);
            names = fs.readdirSync(dir);
        } catch (e) { note(e); return; }
        // 先读已知目录，避免其他资源过多时漏掉卡片。
        const rank = n => /^(?:bmw|common|widget|generated|app|spec_ic\.pbw|spec_label\.pbw|.*cover.*\.pbw)$/i.test(n) ? 0 : 1;
        names.sort((a, b) => rank(a) - rank(b));
        for (const n of names) {
            if (++count > 16000 || files.length >= 4096) { issue = 'LIMIT'; return; }
            if (n[0] === '.') continue;
            const p = path.join(dir, n);
            if (/\.pbw$/i.test(n)) files.push(p);
            else if (/^hmiicwidgetmedia\.pba$/i.test(n)) pages.push(p);
            else if (!widget && n === 'app') visit(path.join(p, 'hmiic'), 0, true);
            else if (!widget && n === 'widget') visit(p, 0, true);
            else if (depth < 2 && n.indexOf('.') < 0) visit(p, depth + 1, widget);
        }
    }
    visit(root, 0, false);
    return { files, pages, issue };
}

async function inspect(dirs, binary) {
    const report = { state: 'FILES', count: 0, pba: '', pbw: '', issue: '' };
    let group;
    for (const root of dirs) {
        const current = locate(root);
        if (!group || current.files.length > group.files.length ||
            (!group.files.length && !group.pages.length && (current.pages.length || current.issue))) group = current;
        if (current.files.some(f => /^spec_ic\.pbw$/i.test(path.basename(f)))) { group = current; break; }
    }
    report.issue = group.issue;
    const priority = f => /^(?:spec_ic|spec_label|.*cover.*)\.pbw$/i.test(path.basename(f)) ? 0 : 1;
    const files = group.files.sort((a, b) => priority(a) - priority(b));
    const defs = new Map(), cardFiles = new Set();
    report.skipped = 0;
    let budget = 48 * 1024 * 1024;
    function read(file, key) {
        try {
            const st = fs.statSync(file);
            if (!st.isFile() || st.size > Math.min(budget, 8 * 1024 * 1024)) {
                report.issue = 'LIMIT';
                return;
            }
            budget -= st.size;
            const b = fs.readFileSync(file);
            if (key) {
                const h = digest(b);
                report[key] = report[key] && report[key] !== h ? 'MULTI' : h;
            }
            return b;
        } catch (e) { report.issue = denied(e) ? 'EACCES' : 'IO'; }
    }
    group.pages.forEach(file => read(file, 'pba'));
    if (!files.length) return report;
    let nm;
    try {
        nm = new widgets.Namer(await widgets.identifiers(binary, 15));
    } catch (e) {
        report.state = 'HMI';
        report.issue = denied(e) ? 'EACCES' : e.code === 'ENOENT' ? 'ENOENT' : 'IDS';
        files.filter(f => /^spec_ic\.pbw$/i.test(path.basename(f))).forEach(f => read(f, 'pbw'));
        return report;
    }
    for (const file of files) {
        const ic = /^spec_ic\.pbw$/i.test(path.basename(file));
        const buf = read(file, ic ? 'pbw' : '');
        if (!buf) continue;
        const list = widgets.definitions(buf, nm);
        if (list.length) report.count++;
        else {
            report.skipped++;
            if (ic && !report.issue) report.issue = 'PBW';
        }
        // 同一目录可包含多份 Spec_IC。优先标识实际声明音乐卡片的文件。
        if (list.some(d => media.test(d.name))) cardFiles.add(digest(buf));
        for (const d of list) {
            if (defs.size >= 32000) { report.issue = 'LIMIT'; break; }
            // 同名定义内容不同，停止使用这个定义，避免猜测原厂选择的版本。
            if (!defs.has(d.name)) defs.set(d.name, d.raw);
            else if (defs.get(d.name) && !defs.get(d.name).equals(d.raw)) defs.set(d.name, null);
        }
    }
    const cards = Array.from(defs.keys()).filter(n => media.test(n));
    report.cards = cards.length;
    if (cardFiles.size) {
        report.pbw = Array.from(cardFiles).slice(0, 2).join('/') + (cardFiles.size > 2 ? '+' : '');
    }
    if (!cards.length) { report.state = 'CARD'; return report; }
    const name = cards[0];
    report.card = brief(name).replace(/^LT_(?:Table_)?IC_/, '');
    if (cards.length !== 1 || !defs.get(name)) { report.state = 'MULTI'; return report; }
    report.state = 'OK';
    return Object.assign(report, trace(name, defs, nm));
}

// systemd 每次连接只启动一次检查。只向连接返回摘要，不读取客户端输入或接收文件路径。
if (require.main === module) {
    inspect(roots, program).catch(() => ({ state: 'ERROR' })).then(report => {
        try { fs.writeSync(1, JSON.stringify(report) + '\n'); } catch (_) { /* 应用已退出 */ }
    });
}
module.exports = { inspect };

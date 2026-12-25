// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

// 仅适配上游 0.11.0。其他分支可能也使用 cluster-render 这个组件名。
const standard = {
    'cluster-render': 'b944cff9d0c1fb4e6e1f0ea38f2de34b2e5320274ca34eaa15cab9f1054c5abf',
    'cluster-render-idrive7': 'df7936ccc74728c93eb8ee34a35fd18d7f2ba20c532100afcde41dea177feea9',
    'cluster-render.conf': 'fd4b8ce04726eb1c48ce0a9ec82561b08e925b15bc1b37601a6ca44b733803f8'
};

function matches(dir, name, hash) {
    const file = path.join(dir, name);
    if (name !== 'cluster-render.conf') fs.accessSync(file, fs.constants.X_OK);
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === hash;
}

function compatible(root, tool) {
    const main = path.join(root, 'usr/lib/oap-mainapp');
    if (!fs.statSync(main).isDirectory() || fs.existsSync(main + '21')) return false;
    const base = path.join(root, 'var/opt/cluster-render');
    const dir = path.join(base, 'current');
    const manifest = (p) => JSON.parse(fs.readFileSync(path.join(p, 'component.json'), 'utf8'));
    const installed = manifest(dir);
    if (installed.id !== 'cluster-render' || installed.version !== '0.11.0') return false;
    const local = path.join(base, 'cluster-render.local.conf');
    if (fs.existsSync(local) && /^\s*generation\s*=\s*8\b/m.test(fs.readFileSync(local, 'utf8'))) return false;
    if (!Object.keys(standard).every((name) => matches(dir, name, standard[name]))) return false;
    // 部署程序在安装时为每个文件记录摘要。缺少任一实验程序时保留标准版。
    const m3 = path.join(root, 'var/opt/cluster-guide-m3/current');
    if (fs.existsSync(m3)) {
        const old = manifest(m3);
        if (old.id !== 'cluster-guide-m3' || !['0.1.0', '0.1.1'].includes(old.version)) return false;
    }
    const self = manifest(tool);
    return self.id === 'cluster-comfort-art' && ['cluster-render', 'cluster-render-idrive7'].every((name) => {
        const entry = self.files.find((f) => f.path === name);
        return entry && matches(tool, name, entry.sha256);
    });
}

if (require.main === module) {
    let useTrial = false;
    try {
        useTrial = compatible('/', __dirname);
    } catch (err) {
        console.warn('cluster-comfort-art: ' + err.message);
    }
    console.log('cluster-comfort-art: ' + (useTrial ? '加载 ID7 封面背景组件' : '保留原有渲染器'));
    process.exitCode = useTrial ? 0 : 1;
}

module.exports = compatible;

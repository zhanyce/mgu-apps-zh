// Read the same entries as MGU Store. The caller verifies the upstream JS digests.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const [js, op, output] = process.argv.slice(2);
const sourceRoot = path.resolve(__dirname, '../../src');
const S = require(path.resolve(js, 'sources.js'));
const C = require(path.resolve(js, 'catalog.js'));
const load = name => fs.readFileSync(name);
const fields = ['id', 'kind', 'version', 'title', 'description', 'author', 'texts',
    'mguHmi', 'mguProvides', 'mguNeeds', 'optional', 'uninstallable', 'requires'];

async function main() {
    if (op === 'check') {
        const raw = load(output);
        const source = {id: 'zhanyce', type: 'github', repo: 'zhanyce/mgu-apps-zh', channel: 'releases'};
        let requests = 0;
        const net = {
            cached: async (url, headers, name, max) => {
                assert.strictEqual(url, 'https://github.com/' + source.repo + '/releases/download/catalog/catalog.json');
                assert(raw.length <= max);
                requests++;
                return raw;
            },
            get: async (url, headers, name, max) => {
                assert(url.startsWith('https://github.com/' + source.repo + '/releases/download/packages-'));
                assert(url.endsWith('/' + name));
                return max;
            }
        };
        const context = {net, tokenFor: () => '', githubApi: 'https://api.github.com', version: 'test'};
        const reader = S.reader(source, context);
        const parsed = await reader.catalog();
        assert.strictEqual(parsed.mode, 'catalog');
        assert(parsed.components.length && !parsed.skipped.length);
        const apps = parsed.components.filter(r => r.kind === 'app').length;
        assert(apps, '当前目录只有运行组件，缺少主源应用');
        const identities = rows => rows.map(r => r.kind + '/' + r.id).sort();
        assert.deepStrictEqual(identities(parsed.components), identities(JSON.parse(load(path.join(sourceRoot, 'mgu-repo.json'))).components));
        // 不同版本的商店可能跳过渠道选择。两种入口必须读取同一批组件。
        const automatic = await S.reader({id: source.id, type: source.type, repo: source.repo}, context).catalog();
        assert.strictEqual(automatic.channel, 'releases');
        assert.deepStrictEqual(automatic.components, parsed.components);
        const entries = parsed.components.map(entry => ({entry, source: source.id}));
        const redline = C.plan(entries, [{id: 'redline', version: '2.1.17'}]).find(r => r.id === 'redline');
        assert(redline && redline.status === 'update', '换挡提示 2.1.17 未识别到更新');
        const installed = C.plan(entries, parsed.components);
        for (let i = 0; i < entries.length; i++) {
            const {entry} = entries[i];
            assert.strictEqual(installed[i].status, 'installed');
            assert.strictEqual(await reader.artifact(entry), entry.artifact.size);
        }
        assert.strictEqual(requests, 2);
        console.log('Catalog OK', parsed.components.length, raw.length, 'auto + releases, apps', apps, 'redline', redline.version);
        return;
    }
    // 只有构建任务读取内部清单，车机通过 Releases 读取发布目录。
    const {components, skipped} = await S.repoCatalog(async p =>
        S.readInside(sourceRoot, p, p === 'mgu-repo.json' ? Number.MAX_SAFE_INTEGER : 1 << 20));
    if (!components.length || skipped.length) throw new Error(JSON.stringify(skipped));
    if (op === 'list') {
        const entries = components.map(c => {
            const entry = Object.fromEntries(fields.filter(k => c[k] != null).map(k => [k, c[k]]));
            if (c.kind === 'app' && !c.script) entry.build = 'unit';
            return entry;
        });
        fs.writeFileSync(output, JSON.stringify(entries));
        return;
    }
    if (op !== 'pack') throw new Error('Unsupported operation');
    const wanted = new Set(JSON.parse(fs.readFileSync(0, 'utf8')));
    for (const c of components) {
        if (!wanted.has(c.id)) continue;
        if (c.script) throw new Error('Scripted app requires a build');
        const files = S.walkInside(sourceRoot, c.path, 200 << 20);
        const bytes = await S.packComponent(c, files);
        fs.writeFileSync(path.join(output, c.artifact.name), bytes, {flag:'wx'});
        wanted.delete(c.id);
    }
    if (wanted.size) throw new Error('Unpacked IDs: ' + Array.from(wanted));
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });

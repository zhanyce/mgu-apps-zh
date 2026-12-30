'use strict';
// 已安装的应用仍记得原仓库名。移除 GitHub 来源后，独立的运行组件源不能代替它。
const assert = require('assert');
const path = require('path');
const root = path.resolve(__dirname, '../../src');
const app = require(path.join(root, 'mgu-repo.json')).components.find(c => c.id === 'robertn_store');
const src = path.join(root, app.path, 'src');
const {parseSource, missingRepos} = require(path.join(src, 'store_view'));
const {view} = require(path.join(src, 'store_ui'));
const i18n = require(path.join(src, 'i18n'));
i18n.setHmiLanguage('CHINESISCH_SIMPLE');
// 商店将语言字体作为独立组件安装。源码目录缺少字体时，先验证回退，再检查中文资源。
i18n.useDrawn(true);
if (!i18n.languageFonts) {
    assert.strictEqual(i18n.language(), 'en');
    i18n.useDrawn(false);
}
assert.strictEqual(i18n.language(), 'zh-CN');
assert.strictEqual(i18n.t('System'), '主机');
assert.strictEqual(i18n.t('Data'), '应用存储');

const repo = 'zhanyce/mgu-apps-zh';
const base = 'https://github.com/' + repo;
const github = {type: 'github', repo};
assert.deepStrictEqual(parseSource(repo), github);
assert.deepStrictEqual(parseSource(base + '/tree/main'), {...github, channel: 'branch:main'});
assert.deepStrictEqual(parseSource(base + '/releases'), {...github, channel: 'releases'});
assert.strictEqual(parseSource(base + '/releases/download/catalog/catalog.json'), null);

const installed = {id: 'redline', kind: 'app', title: '换挡提示', source: 'old', from: repo,
    installed: '2.1.17', version: '2.1.17', status: 'installed', previous: '2.1.16', uninstallable: true};
const runtime = {id: 'runtime', type: 'https', components: 28,
    label: 'https://raw.githubusercontent.com/' + repo + '/main/runtime/catalog.json'};
const st = {online: true, catalog: {}, sources: [runtime], components: [installed]};
const screen = (tab, stack = []) => view({connected: true, filter: 'app', st, tab, stack}).values;
const details = () => screen('installed', [{name: 'app', id: installed.id}]);
const recover = () => screen('sources').repos.items.filter(r => r.act && r.act.do === 'restore-source');
assert.deepStrictEqual(recover().map(r => r.act.repo), [repo]);
assert.match(screen('store').subtitle.text, /来源页重新添加/);
assert.match(details().note1.text, /来源页重新添加/);
assert.strictEqual(details().primary.act.page.kind, 'undo');
assert.strictEqual(details().secondary.act.page.kind, 'remove');
assert.deepStrictEqual(missingRepos({...st, components: [installed, {...installed, id: 'another'},
    {...installed, from: runtime.label}, {...installed, from: 'USB'}]}), [repo]);
assert.deepStrictEqual(missingRepos({...st, sources: [{id: 'new', label: repo.toUpperCase()}]}), []);
assert.deepStrictEqual(missingRepos({...st, sources: null}), []);
st.sources.push({...github, id: 'old', label: repo, channel: 'releases'});
assert.strictEqual(recover().length, 0);
assert.strictEqual(details().note1.text, '');
assert.match(screen('store').subtitle.text, /已是最新/);
Object.assign(installed, {status: 'update', version: '2.1.33'});
assert.strictEqual(details().primary.act.do, 'install');
assert(details().primary.text.includes('2.1.33'));

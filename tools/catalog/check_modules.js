// Parse the packaged CommonJS graph as data. Never execute an app in CI.
'use strict';
const acorn = require('acorn');
const path = require('path').posix;
const fs = require('fs');
const builtins = new Set(require('module').builtinModules);

function dependencies(source) {
    const refs = [];
    const ast = acorn.parse(source, {ecmaVersion: 'latest', allowHashBang: true,
        allowReturnOutsideFunction: true, locations: true});
    function visit(node) {
        if (!node || typeof node.type !== 'string') return;
        // Do not flag optional features, fallback imports or bundled vendor
        // functions using their own resolver as unconditional startup imports.
        if (/Function(Expression|Declaration)$/.test(node.type)) return;
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require') {
            const arg = node.arguments[0];
            if (arg && arg.type === 'Literal' && typeof arg.value === 'string' && /^\.\.?\//.test(arg.value))
                refs.push({name: arg.value, line: node.loc.start.line});
        }
        for (const [key, child] of Object.entries(node)) {
            if (key === 'loc') continue;
            if (node.type === 'TryStatement' && node.handler && key !== 'finalizer') continue;
            if (['IfStatement', 'ConditionalExpression'].includes(node.type) && key !== 'test') continue;
            if (node.type === 'LogicalExpression' && key === 'right') continue;
            if (Array.isArray(child)) child.forEach(visit);
            else visit(child);
        }
    }
    visit(ast);
    return refs;
}

// mgu-deploy 0.8.53 的 oap_link.js 在链接前用正则扫描完整源码，包含注释。
// 按需加载的模块放在主包旁边，只能引用 Node 内置模块。
function checkOnDemand(file, source) {
    for (const match of source.matchAll(/require\('([^']+)'\)/g)) {
        if (!builtins.has(match[1])) {
            const line = source.slice(0, match.index).split('\n').length;
            throw Error(file + ':' + line + ' onDemand requires "' + match[1] + '": only Node builtins load beside the bundle');
        }
    }
}

function check({main, files, modules, onDemand = []}) {
    const names = new Map(Object.entries(files));
    for (const file of onDemand) checkOnDemand(file, names.get(file));
    const seen = new Set();
    function resolve(file) {
        const name = path.normalize(file);
        if (path.isAbsolute(name) || name === '..' || name.startsWith('../')) throw Error('outside package: ' + file);
        for (const ext of ['', '.js', '.json', '.node']) if (names.has(name + ext)) return name + ext;
        const pkg = names.get(name + '/package.json');
        if (pkg) {
            const entry = JSON.parse(pkg).main;
            if (entry) {
                const base = path.join(name, entry);
                if (base.startsWith('../')) throw Error('outside package: ' + base);
                for (const ext of ['', '.js', '.json', '.node', '/index.js', '/index.json', '/index.node'])
                    if (names.has(base + ext)) return base + ext;
            }
        }
        for (const ext of ['/index.js', '/index.json', '/index.node']) if (names.has(name + ext)) return name + ext;
        return null;
    }
    const first = resolve(main || 'index.js');
    if (!first) throw Error('missing entry point ' + main);
    const todo = modules ? modules.slice() : [first];
    // 行车总览按子应用 ID 动态加载 main.js，静态 require 分析无法找到这些入口。
    const children = new Set();
    if (!modules && names.has('javascript/kit/hub.js') && names.has('javascript/kit/hub_mgu.js')) {
        for (const name of names.keys()) {
            if (!/^javascript\/[^/]+\/app-spec\.json$/.test(name)) continue;
            const dir = path.dirname(name);
            if (dir === 'javascript/kit') continue;
            children.add(dir);
            todo.push(path.join(dir, 'main.js'));
        }
    }
    while (todo.length) {
        const file = todo.pop();
        if (seen.has(file)) continue;
        seen.add(file);
        if (file.endsWith('.json')) {
            JSON.parse(names.get(file));
            continue;
        }
        if (file.endsWith('.node')) continue;
        const source = names.get(file);
        if (typeof source !== 'string') throw Error('expected JavaScript: ' + file);
        let refs;
        try { refs = dependencies(source); }
        catch (e) { throw Error(file + ': ' + e.message); }
        for (const {name, line} of refs) {
            // 与 kit/hub.js 的 hookRequire 一致，子应用共用 kit，启动时使用 hub_mgu。
            const dir = path.dirname(file);
            const shared = children.has(dir) && name.startsWith('./kit/');
            const target = shared && (name === './kit/mgu' || name === './kit/mgu.js')
                ? resolve('javascript/kit/hub_mgu.js')
                : resolve(path.join(shared ? 'javascript' : dir, name));
            if (target) todo.push(target);
            else throw Error(file + ':' + line + ' missing ' + name);
        }
    }
    return seen.size;
}

module.exports = check;
if (require.main === module) {
    try {
        check(JSON.parse(fs.readFileSync(0, 'utf8')));
    } catch (e) {
        console.error(e.message);
        process.exitCode = 1;
    }
}

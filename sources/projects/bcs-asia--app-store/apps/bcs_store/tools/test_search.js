'use strict';
/* Search on the Apps page (3.4.23): matches by name, description and source; the clear chip; the count. */
const assert = require('assert');
const { view } = require('../src/store_ui.js');
const c = (o) => Object.assign({ kind: 'app', version: '1.0', installed: null, source: 'a/b', description: '' }, o);
const st = { online: true, busy: null, catalog: {}, updates: [], sources: [{ id: 'a/b', label: 'alice/maps', repo: 'alice/maps' }, { id: 'c/d', label: 'bob/games', repo: 'bob/games' }],
    components: [c({ id: 'doom', title: 'DOOM', description: 'shooter game', source: 'c/d' }), c({ id: 'waze', title: 'Waze HUD', description: 'navigation', source: 'a/b' }),
        c({ id: 'snake', title: 'Snake', description: 'classic', source: 'c/d' })] };
const run = (q) => view({ st, connected: true, tab: 'store', stack: [], filter: 'all', view: 'all', query: q, limit: { app: 12, tool: 12 }, look: {} });
let v = run('');
assert.ok(v.values.search && !v.values.search.hidden, 'Search shows');
v = run('shooter');
assert.ok(v.values.search.act && v.values.search.act.do === 'search-clear', 'the chip clears');
assert.ok(JSON.stringify(v).includes('"DOOM"') && !JSON.stringify(v).includes('Waze'), 'description match only');
v = run('bob');
assert.ok(JSON.stringify(v).includes('Snake') && JSON.stringify(v).includes('DOOM') && !JSON.stringify(v).includes('Waze'), 'source match');
v = run('zzz');
assert.ok(!JSON.stringify(v).includes('DOOM'), 'nothing found');
console.log('search: pass');

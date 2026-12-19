// Read a local firmware schema, never an app directory or vehicle state.
// Emit a deterministic membership index only. No IDs, values or raw schema.
'use strict';
const crypto = require('crypto');
const fs = require('fs');

function profile(db) {
    const rows = new Map();
    function mark(parts, mask = 0) {
        const key = crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
        if (rows.has(key)) throw new Error('Duplicate capability key');
        rows.set(key, mask);
    }
    const map = x => x && typeof x === 'object' && !Array.isArray(x);
    if (!map(db.interfaces) || !map(db.instanceIDs) || !Object.keys(db.interfaces).length)
        throw new Error('Expected an ID7 SOME/IP interface schema');
    for (const [id, iface] of Object.entries(db.interfaces)) {
        const instances = db.instanceIDs[id];
        mark(['interface', id], map(instances) ? 1 : 0);
        if (map(instances)) {
            for (const name of Object.keys(instances))
                if (instances[name]) mark(['instances', id, name]);
        }
        const chain = [iface];
        while (chain[0].extends) {
            const parent = db.interfaces[chain[0].extends];
            if (!parent || chain.length > 20) throw new Error('Invalid interface inheritance');
            chain.unshift(parent);
        }
        for (const kind of ['fields', 'methods', 'events']) {
            const members = Object.assign(Object.create(null), ...chain.map(i => i[kind]));
            for (const [name, value] of Object.entries(members)) {
                if (!value) continue;
                const mask = kind === 'fields' ?
                    (value.getter ? 1 : 0) | (value.setter ? 2 : 0) | (value.notifier ? 4 : 0) : 0;
                mark([kind, id, name], mask);
            }
        }
    }
    const body = Array.from(rows.keys()).sort().map(key => key + rows.get(key) + '\n').join('');
    return 'id7-v1 ' + crypto.createHash('sha256').update(body).digest('hex') + '\n' + body;
}
module.exports = profile;
if (require.main === module) process.stdout.write(profile(JSON.parse(fs.readFileSync(0, 'utf8'))));

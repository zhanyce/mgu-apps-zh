// Read the same entries as MGU Store. The caller verifies the upstream JS digests.
'use strict';
const fs = require('fs');
const path = require('path');
const [js, op, output] = process.argv.slice(2);
const S = require(path.join(js, 'sources.js'));
const C = require(path.join(js, 'catalog.js'));
const load = name => fs.readFileSync(name);
const fields = ['id', 'kind', 'version', 'title', 'description', 'author', 'texts',
    'mguHmi', 'mguProvides', 'mguNeeds', 'optional', 'uninstallable', 'requires'];

async function main() {
    if (op === 'check') {
        const raw = load(output);
        const parsed = C.parse(raw.toString('utf8'));
        if (raw.length > 4194304 || !parsed.components.length || parsed.skipped.length)
            throw new Error('Invalid catalog size or skipped entries');
        console.log('Catalog OK', parsed.components.length, raw.length);
        return;
    }
    // Only the runner reads this source manifest, independent of the car's tree budget.
    const {components, skipped} = await S.repoCatalog(async p =>
        S.readInside('.', p, p === 'mgu-repo.json' ? 8 << 20 : 1 << 20));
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
        const files = S.walkInside('.', c.path, 200 << 20);
        const bytes = await S.packComponent(c, files);
        fs.writeFileSync(path.join(output, c.artifact.name), bytes, {flag:'wx'});
        wanted.delete(c.id);
    }
    if (wanted.size) throw new Error('Unpacked IDs: ' + Array.from(wanted));
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });

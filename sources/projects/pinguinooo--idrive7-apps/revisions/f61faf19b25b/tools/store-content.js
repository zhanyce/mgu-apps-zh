'use strict';
/**
 * Which components the car's Store lists as changed, worked out as the Store does (mgu-store mgu-updater 0.8.69, the
 * Go daemon: go/sources_repo.go repoEntries, contentSpec and contentOf; go/updater.go makeState). On a branch source
 * an installed component whose version did not change is listed as an update when its content differs from the
 * content recorded when it was installed:
 *   content  sha256(listing + "\n" + one "<path> <git id>" line per path it is made of)
 *   listing  sha256 of its mgu-repo.json entry as JSON.stringify writes it; an `apps` pattern's is the whole pattern
 *            (exclude, requires, build) plus id, kind, path and pattern: true, so one edit there changes every app in it
 *   paths    its folder, its build's `shared` paths and build script (without `shared`, the whole repo), less the
 *            folders of other components inside them
 *   node tools/store-content.js <old commit> <new commit>    what the car lists when the branch moves from old to new
 * test/store_content.test.js holds the layout to "a change to one app lists only that app". Node 8.
 */
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PATTERN = /^((?:[^*{}]+\/)?)\*$/;
const MANIFEST = /^[A-Za-z0-9._-]+$/;
const IGNORED = ['.git', 'node_modules', 'oap-sdk', 'dist', '__pycache__', '.DS_Store'];  // never in a commit (.gitignore)
const hash = (alg, s) => crypto.createHash(alg).update(s, 'utf8').digest('hex');
const safeRel = (p) => typeof p === 'string' && p !== '' && p[0] !== '/' && p.indexOf('\\') < 0 &&
    p.split('/').every((x) => x !== '' && x !== '.' && x !== '..');

// mgu-repo.json's entries in the Store's order: components, tools, then each pattern's folders not in its exclude
function entries(doc, listDir) {
    const out = (Array.isArray(doc.components) ? doc.components : []).slice();
    (Array.isArray(doc.tools) ? doc.tools : []).forEach((t) => out.push(Object.assign({}, t, { kind: 'tool' })));
    (doc.apps === undefined ? [] : [].concat(doc.apps)).forEach((pat) => {
        const m = pat && typeof pat.path === 'string' && PATTERN.exec(pat.path);
        const dir = m && m[1].replace(/\/$/, '');
        if (!m || (dir && !safeRel(dir))) return;
        const exclude = Array.isArray(pat.exclude) ? pat.exclude : [];
        listDir(dir).sort().forEach((name) => {
            if (exclude.indexOf(name) < 0 && exclude.indexOf(m[1] + name) < 0) {
                out.push(Object.assign({}, pat, { id: name, kind: 'app', path: m[1] + name, pattern: true }));
            }
        });
    });
    return out;
}

function contentSpec(rc, scripted) {
    const listing = hash('sha256', JSON.stringify(rc));
    const one = rc.kind !== 'tool' ? '' : rc.service && rc.service.exec ? String(rc.service.exec)
        : rc.preload && rc.preload.library ? String(rc.preload.library) : '';
    if (one) return { paths: [rc.path + '/' + one], listing: listing };
    if (!scripted) return { paths: [rc.path], listing: listing };
    const b = rc.build, shared = Array.isArray(b.shared) ? b.shared : [];
    const run = [b.python, b.node].filter(safeRel);
    return { paths: shared.length && shared.every(safeRel) ? [rc.path].concat(shared, run) : [''], listing: listing };
}

/** The components the Store lists ({id, kind, path, entry, manifest, spec}); has(p) and listDir(p) read the tree. */
function catalog(doc, has, listDir) {
    const seen = {}, comps = [];
    entries(doc, listDir).forEach((rc) => {
        if (!rc || !ID.test(rc.id) || (rc.kind !== 'app' && rc.kind !== 'tool') || !safeRel(rc.path) || seen[rc.id]) return;
        seen[rc.id] = true;
        const scripted = rc.kind === 'app' && rc.build !== undefined && rc.build !== 'unit';
        const service = rc.kind === 'tool' && (rc.service !== undefined || rc.preload !== undefined);
        const names = rc.kind === 'tool' ? ['component.json'] : typeof rc.manifest === 'string' && MANIFEST.test(rc.manifest)
            ? [rc.manifest] : scripted ? ['app.json', 'package.json'] : ['mgu-app.json'];
        const manifest = service ? 'mgu-repo.json' : names.map((n) => rc.path + '/' + n).filter(has)[0];
        // left out by the Store: no manifest, a tool with a build, a pattern without a build script, a build that is not
        // an object (manifests are taken as valid: test/apps.test.js and each app's tests check them)
        if (!manifest || (rc.kind === 'tool' && rc.build !== undefined) || (rc.pattern && !scripted) ||
            (scripted && (!rc.build || typeof rc.build !== 'object' || Array.isArray(rc.build)))) return;
        comps.push({ id: rc.id, kind: rc.kind, path: rc.path, entry: rc, manifest: manifest, spec: contentSpec(rc, scripted) });
    });
    // a component leaves out the folders of the components inside it; a whole-repo build leaves out every other app
    comps.forEach((c) => {
        const own = c.spec.paths[0];
        c.spec.skip = comps.filter((o) => o !== c && (own === '' ? o.kind === 'app' : o.spec.paths[0].indexOf(own + '/') === 0))
            .map((o) => own === '' ? o.path : o.spec.paths[0]);
    });
    return comps;
}

/** The content of one component (its spec from catalog) in a tree ({sha, shaOf, kids}); '' when its folder is missing. */
function contentOf(tree, spec) {
    const skip = spec.skip, ids = [];
    const holds = (p) => skip.some((s) => p === '' || s.indexOf(p + '/') === 0);
    const walk = (p) => {
        if (skip.indexOf(p) >= 0) return;
        if (p !== '' && !(p in tree.shaOf)) ids.push(p + ' -');
        else if (holds(p)) (tree.kids[p] || []).slice().sort().forEach(walk);
        else ids.push(p === '' ? ' ' + tree.sha : p + ' ' + tree.shaOf[p]);
    };
    if (!spec.paths.length || (spec.paths[0] !== '' && !(spec.paths[0] in tree.shaOf))) return '';
    spec.paths.forEach(walk);
    return hash('sha256', spec.listing + '\n' + ids.join('\n'));
}

/** Every component the Store lists in this tree, each with its content. */
function listing(doc, tree) {
    const listDir = (p) => (tree.kids[p] || []).filter((k) => tree.dirs[k]).map((k) => k.slice(p ? p.length + 1 : 0));
    return catalog(doc, (p) => p in tree.shaOf, listDir).map((c) => Object.assign(c, { content: contentOf(tree, c.spec) }));
}

/** A tree from [path, 'blob' or 'tree', git id] entries, as `git ls-tree -r -t` or GitHub's trees API list them. */
function treeFrom(sha, list) {
    const t = { sha: sha, shaOf: Object.create(null), kids: Object.create(null), dirs: Object.create(null) };
    list.forEach((e) => {
        const i = e[0].lastIndexOf('/'), parent = i < 0 ? '' : e[0].slice(0, i);
        t.shaOf[e[0]] = e[2];
        (t.kids[parent] = t.kids[parent] || []).push(e[0]);
        if (e[1] === 'tree') t.dirs[e[0]] = true;
    });
    return t;
}

/** The tree of a commit, with its git ids. */
function gitTree(repo, commit) {
    const git = (args) => cp.execFileSync('git', ['-C', repo].concat(args), { encoding: 'utf8', maxBuffer: 1 << 28 });
    return treeFrom(git(['rev-parse', commit + '^{tree}']).trim(), git(['ls-tree', '-r', '-t', '-z', '--full-tree', commit])
        .split('\0').filter(Boolean).map((l) => { const m = /^\d+ (\w+) ([0-9a-f]+)\t([^]*)$/.exec(l); return [m[3], m[1], m[2]]; }));
}

/** The files of a working tree, build output and .git left out. */
function files(root) {
    const out = [];
    (function walk(rel) {
        fs.readdirSync(path.join(root, rel)).sort().forEach((n) => {
            const p = rel ? rel + '/' + n : n;
            if (IGNORED.indexOf(n) >= 0 || /\.(pyc|mgu|tgz)$/.test(n)) return;
            if (fs.lstatSync(path.join(root, p)).isDirectory()) walk(p); else out.push(p);
        });
    }(''));
    return out;
}

/** A tree of these files whose ids stand in for git's: a file's id is its path (plus a mark for each touched one), a
 * folder's the hash of its entries, so touching a file changes it and every folder above it, as a commit would. */
function treeOf(paths, touched) {
    const list = [], dirs = {};
    const sha1 = (s) => hash('sha1', s);
    paths.forEach((p) => {
        list.push([p, 'blob', sha1('blob ' + p + ((touched || []).indexOf(p) >= 0 ? ' touched' : ''))]);
        for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) dirs[p.slice(0, i)] = true;
    });
    Object.keys(dirs).forEach((d) => list.push([d, 'tree', '']));
    const t = treeFrom('', list);
    Object.keys(dirs).concat(['']).sort((a, b) => b.split('/').length - a.split('/').length || (a ? 0 : 1) - (b ? 0 : 1))
        .forEach((d) => {
            const id = sha1('tree ' + t.kids[d].slice().sort().map((k) => k + ' ' + t.shaOf[k]).join('\n'));
            if (d) t.shaOf[d] = id; else t.sha = id;
        });
    return t;
}

module.exports = { catalog, contentOf, listing, treeFrom, gitTree, files, treeOf };

if (require.main === module) {
    const repo = path.join(__dirname, '..');
    const commits = process.argv.slice(2);
    if (commits.length !== 2) {
        console.error('usage: node tools/store-content.js <old commit> <new commit>');
        process.exit(2);
    }
    const show = (commit, rel) => cp.execFileSync('git', ['-C', repo, 'show', commit + ':' + rel], { encoding: 'utf8' });
    const at = commits.map((commit) => {
        const byId = {};
        listing(JSON.parse(show(commit, 'mgu-repo.json')), gitTree(repo, commit)).forEach((c) => {
            const m = JSON.parse(show(commit, c.manifest));
            byId[c.id] = { version: c.manifest === 'mgu-repo.json' ? c.entry.version : m.version, content: c.content };
        });
        return byId;
    });
    let sameVersion = 0;
    Object.keys(Object.assign({}, at[0], at[1])).sort().forEach((id) => {
        const a = at[0][id] || {}, b = at[1][id] || {};
        const what = !a.version || !b.version ? (a.version ? 'removed' : 'added') : a.version !== b.version ? 'new version'
            : a.content !== b.content ? 'same version, new content: listed as an update' : 'unchanged';
        if (/listed/.test(what)) sameVersion++;
        console.log(id + ' '.repeat(Math.max(1, 18 - id.length)) + (a.version || '-') + ' -> ' + (b.version || '-') + '  ' + what);
    });
    console.log(sameVersion ? sameVersion + ' component(s) listed with an unchanged version' : 'no component listed with an unchanged version');
    process.exit(sameVersion ? 1 : 0);
}

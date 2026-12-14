'use strict';
/**
 * qm_running.js - "Running on the car" (Settings): which apps and head-unit tools are installed, which run now,
 * which follow the kit's Stop all, and where the cluster and the HUD stand.
 *
 * Apps: the folders beside QM's own (the head unit keeps every app in one folder). Tools: /var/opt/<id>/current
 * (the Store's deploy tool installs each there). Running: a process whose command line names that folder (/proc).
 * Follows Stop all: an app built on the MGU App Kit (it carries kit/panic.js). Cluster and HUD: cluster-render's
 * /run/cluster-render/status.txt. What the head unit doesn't let QM read is shown as not known, never guessed.
 * QM cannot close another app (the head unit doesn't allow it): Stop all stops the kit apps' work on the car.
 *
 *   const R = require('./qm_running');
 *   R.scan()            // { apps: [{ id, title, running, kit, self }], tools: [{ id, title, running, store }], cluster, procs }
 *                       //   (cached 4 s; running is true / false / null when not known)
 */
const fs = require('fs');
const path = require('path');

const SELF_ROOT = path.resolve(__dirname, '..', '..');
const SELF_ID = path.basename(SELF_ROOT);
const TOOLS_DIR = process.env.QM_TOOLS_DIR || '/var/opt';
const PROC = process.env.QM_PROC || '/proc';
const CR_STATUS = process.env.QM_CR_STATUS || '/run/cluster-render/status.txt';
// head-unit plumbing in /var/opt that isn't a tool someone installed to use
const SKIP_TOOLS = /^(public|mgu-deploy-home-backups|lost\+found)$/;
const NAMES = {
    'cluster-render': 'Cluster Render', 'mgu-render': 'Store renderer', 'mgu-deploy': 'Store deploy tool', 'mgu-updater': 'Store updater',
    'mgu-uplink': 'Internet uplink', 'mgu-python': 'Python', 'app-privacy': 'App privacy', 'iteriodev-overlays': 'IterioDev Overlays',
};

let cache = null, cacheAt = 0;

function list(dir) { try { return fs.readdirSync(dir); } catch (e) { return null; } }
function read(file) { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; } }

/** every process's command line (null: /proc can't be read) */
function procs() {
    const pids = list(PROC);
    if (!pids) return null;
    const out = [];
    pids.forEach((p) => { if (/^\d+$/.test(p)) { const c = read(path.join(PROC, p, 'cmdline')); if (c) out.push(c.replace(/\0/g, ' ')); } });
    return out;
}
function titleOf(dir, id) {
    for (const f of ['app.json', 'manifest.json', 'package.json']) {
        const s = read(path.join(dir, f));
        if (!s) continue;
        try { const j = JSON.parse(s); const t = j.title || j.name || (j.app && j.app.title); if (t && typeof t === 'string') return t; } catch (e) { /* not json */ }
    }
    return id === SELF_ID ? 'QLD Motorsport' : id;
}

function scan() {
    const now = Date.now();
    if (cache && now - cacheAt < 4000) return cache;
    const ps = procs();
    const runs = (needle) => (ps ? ps.some((c) => c.indexOf(needle) >= 0) : null);
    const appsDir = path.dirname(SELF_ROOT);
    const apps = (list(appsDir) || [SELF_ID]).filter((id) => id[0] !== '.').map((id) => {
        const dir = path.join(appsDir, id);
        let st = null; try { st = fs.statSync(dir); } catch (e) { /* gone */ }
        if (st && !st.isDirectory()) return null;
        const self = id === SELF_ID;
        const kit = self || fs.existsSync(path.join(dir, 'source', 'javascript', 'kit', 'panic.js')) || fs.existsSync(path.join(dir, 'kit', 'panic.js'));
        return { id, title: titleOf(dir, id), running: self ? true : runs(dir + '/'), kit, self };
    }).filter(Boolean).sort((a, b) => (b.self - a.self) || ((b.running === true) - (a.running === true)) || a.title.localeCompare(b.title));
    const tools = (list(TOOLS_DIR) || []).filter((id) => !SKIP_TOOLS.test(id) && fs.existsSync(path.join(TOOLS_DIR, id, 'current'))).map((id) => ({
        id, title: NAMES[id] || id, running: runs(path.join(TOOLS_DIR, id) + '/'), store: /^(mgu-|app-privacy$)/.test(id),
    })).sort((a, b) => ((b.running === true) - (a.running === true)) || a.title.localeCompare(b.title));
    // the cluster and the HUD: one line each from cluster-render's status ("target hud: slot ... : shown (app)")
    let cluster = null;
    const cs = read(CR_STATUS);
    if (cs) {
        const lines = cs.split('\n').filter((l) => /^target (hud|widget|popup|panel|map)\b/.test(l));
        cluster = lines.map((l) => { const m = /^target (\w+):.*?:\s*(\w+)(?:\s*\(([^)]*)\))?/.exec(l); return m ? m[1] + ' ' + m[2] + (m[3] ? ' (' + m[3] + ')' : '') : null; }).filter(Boolean).join(' · ') || null;
    }
    cache = { apps, tools, cluster, procs: !!ps };
    cacheAt = now;
    return cache;
}

module.exports = { scan, SELF_ID };

'use strict';
/**
 * qm_strip.js - the climate bar feature is gone (0.25.0). What is left tidies up after it, once, quietly: any IterioDev
 * Overlays slot that still opens QM goes back to Overlays' default for it, and the old live picture file is deleted.
 * Nothing else talks to Overlays any more.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');

const CTL = '/run/iteriodev-overlays/ctl.sock';
const LIVE_DIR = process.env.MGU_LIVE_DIR || '/dev/shm/mgu-live';
const APP = 'qm_motorsport';
const DEFAULT_TITLES = ['Media', 'Navigation', 'Phone', 'All apps'];      // (what Overlays puts in its four slots by default)

/** The Overlays service is there (its control socket). */
const present = () => { try { return fs.statSync(CTL).isSocket(); } catch (e) { return false; } };

/** One request to the Overlays control socket; resolves with the first JSON line that has key (or null). */
function ask(lines, key, ms) {
    return new Promise((res) => {
        let buf = '', done = false;
        const end = (v) => { if (done) return; done = true; try { c.destroy(); } catch (e) { /* closed */ } res(v); };
        const c = net.createConnection(CTL);
        c.setEncoding('utf8');
        c.on('connect', () => lines.forEach((l) => c.write(JSON.stringify(l) + '\n')));
        c.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const l = buf.slice(0, i); buf = buf.slice(i + 1);
                try { const j = JSON.parse(l); if (!key || j[key] !== undefined) return end(j); } catch (e) { /* not JSON */ }
            }
        });
        c.on('error', () => end(null));
        setTimeout(() => end(null), ms || 3000);
    });
}

/**
 * Take QM out of the climate bar: every Overlays slot that opens QM goes back to what Overlays puts there by default
 * (Media, Navigation, Phone, All apps, by the slot's place). The other slots, and Overlays itself, stay as they are.
 */
async function remove(log) {
    if (!present()) return 'Overlays is not installed: nothing to remove';
    const st = await ask([{ op: 'get' }], 'state'), t = await ask([{ op: 'targets' }], 'targets');
    const slots = st && st.state && st.state.slots || [], bmw = t && t.targets && t.targets.bmw || [];
    // QM by its id or its name as Overlays lists it (the head unit may know the app by another id than its folder)
    const NAME = /^(QLD|Queensland) Motorsport$/i;
    const ids = (t && t.targets && t.targets.apps || []).filter((a) => a.id === APP || NAME.test(a.title || '')).map((a) => a.id).concat([APP]);
    const mine = slots.map((x, i) => (x && x.kind === 'app' && (ids.indexOf(x.app) >= 0 || NAME.test(x.title || '')) ? i : -1)).filter((i) => i >= 0);
    if (!mine.length) return 'QM is not in the climate bar';
    const lines = [];
    mine.forEach((i) => {
        const d = bmw.find((b) => b.title === DEFAULT_TITLES[i]) || bmw[i];
        if (d) lines.push({ op: 'slot', i, target: { state: d.state, applet: d.applet } }, { op: 'icon', i, icon: null });
    });
    if (!lines.length) return 'Could not reach Overlays';
    await ask(lines, null, 1500);
    log.info('strip: QM taken out of Overlays slot(s) ' + mine.map((i) => i + 1).join(', '));
    return 'Done: QM taken out of slot ' + mine.map((i) => i + 1).join(' and ') + ' (back to ' + mine.map((i) => DEFAULT_TITLES[i]).join(', ') + ')';
}

/** Once after the start: QM out of Overlays' slots (if it is still in one) and the old picture file gone. */
async function cleanup(log) {
    try { fs.unlinkSync(path.join(LIVE_DIR, APP + '.png')); } catch (e) { /* not there */ }
    try { const m = await remove(log); if (/^Done/.test(m)) log.info('climate bar: ' + m); } catch (e) { /* Overlays not reachable: nothing to tidy */ }
}

module.exports = { cleanup, remove, present };

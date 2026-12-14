// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * For the benches (bench_drift.js, bench_car3d.js): an app's own connection to a renderer that only counts. It holds as many
 * pictures as renderer/src/gfx.h says and refuses the rest, as the real one does.
 *
 *   const g = gpu(root, kit, old)   old: one that holds 64 pictures and does not say so (the Store's, ours before 0.3.7); kit: the folder with the kit's record.js and renderd.js, lib/render.js already loaded on it
 *   g.client.frame(recorder)      g.sent (bytes of pictures), g.refused, g.missing (drawn, but not there), g.held (a Set), g.max
 *   await g.rest(ms)              what was asked for in the background comes in for ms; returns the longest piece of it
 */
const fs = require('fs');
const path = require('path');
const now = () => { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };
function gpu(root, kit, old) {
    const src = fs.existsSync(path.join(root, 'renderer', 'src', 'gfx.h')) ? fs.readFileSync(path.join(root, 'renderer', 'src', 'gfx.h'), 'utf8') : '';
    const max = old ? 64 : Number(/GFX_IMG_MAX (\d+)/.exec(src)[1]);
    const g = { held: new Set(), sent: 0, refused: 0, missing: 0, max: max, now: now };
    const { RenderClient } = require(path.join(kit, 'renderd'));
    const client = g.client = new RenderClient('bench', { info() {}, warn() {} }, { native: true });
    client.native = client.ready = client.visible = client.connected = true;
    if (max > 64) client.p96 = { version: 1, caps: 15, pics: max, bytes: 96 << 20 };
    client.placement = { x: 0, y: 0, w: 1600, h: 520, scale: 1 };
    client._write = (b) => {
        const type = b.readUInt32LE(0), id = b.length >= 12 ? b.readUInt32LE(8) : 0;
        if (type === 0x4d520003) {
            g.held.delete(id);
            if (g.held.size < max) g.held.add(id);
            else { g.refused++; if (client._refused) client._refused('image ' + id + ': an app holds at most'); }
        } else if (type === 0x4d520004) g.sent += b.length; else if (type === 11) g.held.delete(id);
        return true;
    };
    const frame = client.frame;
    client.frame = function (r) { const x = frame.call(this, r); r.images.forEach((id) => { if (!g.held.has(id)) g.missing++; }); return x; };
    g.rest = async (ms) => {
        const until = now() + ms;
        let most = 0;
        while (now() < until) { const t = now(); await new Promise((res) => setImmediate(res)); most = Math.max(most, now() - t); }
        return most;
    };
    return g;
}
module.exports = { gpu, now };

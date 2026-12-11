'use strict';
/**
 * stages.js - what M Logo Overlay puts on cluster-render's `panel` target: one layer, built by output.js (confirmed by
 * the renderer's status before it shows). Pure apart from inflating the logo once; Node 8.
 *
 *   logoStages(cfg)   1 LOGO: the strip (cfg.strip, transparent but for the logo), one rgba8 bilinear asset (the logo at
 *                     its largest size, logo_px.js) and two r8 shadow masks (the logo's alpha blurred, baked); live: u_box (where the logo is, the Height and Size settings, so
 *                     moving it needs no rebuild), u_shadow and u_bright
 *   logoPixels()      the logo's RGBA (inflated once); haloPixels('light' | 'strong') a shadow mask (r8, HALO)
 *   memoryOf(cfg)     the layer's share of the renderer's pixel memory (every asset counted twice)
 * A stage: { id, name, what, rect, z, fs, assets: [{ name, format, w, h, sampling, px() }], binds: { sampler: asset },
 *   statics() -> uniforms after the bind, live(frame) -> uniforms on show and update, on(frame) -> used at all }
 */
const zlib = require('zlib');
const S = require('./shader');
const LOGO = require('./logo_px');

const HALO = { w: LOGO.w + 2 * LOGO.haloPad, h: LOGO.h + 2 * LOGO.haloPad, pad: LOGO.haloPad };
const cache = {};
function inflate(key, bytes) {
    if (!cache[key]) cache[key] = zlib.inflateSync(Buffer.from(LOGO[key], 'base64'));
    if (cache[key].length !== bytes) throw new Error('logo_px.js ' + key + ': ' + cache[key].length + ' B, not ' + bytes);
    return cache[key];
}
const logoPixels = () => inflate('deflated', LOGO.w * LOGO.h * 4);
const haloPixels = (kind) => inflate(kind, HALO.w * HALO.h);
const bytesOf = (a) => a.w * a.h * (a.format === 'r8' ? 1 : 4);

function logoStages(cfg) {
    return [{
        id: 'logo', name: 'LOGO', what: 'the M logo', rect: cfg.strip, z: cfg.build.z,
        fs: S.logoFs(cfg.strip, LOGO, HALO),
        assets: [{ name: 'logo', format: 'rgba8', w: LOGO.w, h: LOGO.h, sampling: 'bilinear', px: logoPixels },
            { name: 'haloL', format: 'r8', w: HALO.w, h: HALO.h, sampling: 'bilinear', px: () => haloPixels('light') },
            { name: 'haloS', format: 'r8', w: HALO.w, h: HALO.h, sampling: 'bilinear', px: () => haloPixels('strong') }],
        binds: { u_logo: 'logo', u_haloL: 'haloL', u_haloS: 'haloS' },
        statics: () => [],
        live: (f) => [['u_box', f.box || [0, 0, 0, 0]], ['u_shadow', f.shadow || [0, 0, 0, 0]], ['u_bright', [typeof f.level === 'number' ? f.level : 1]]],
        on: () => true,
    }];
}
function memoryOf(cfg) {
    let b = 0;
    logoStages(cfg).forEach((s) => s.assets.forEach((a) => { b += bytesOf(a) * 2; }));
    return b;
}

module.exports = { logoStages, logoPixels, haloPixels, memoryOf, bytesOf, LOGO, HALO };

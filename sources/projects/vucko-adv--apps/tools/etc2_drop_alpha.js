'use strict';
/**
 * etc2_drop_alpha.js - an opaque etc2rgba picture as etc2rgb, in place, without encoding it again (Zeiger 0.72).
 *
 *   node tools/etc2_drop_alpha.js <app> <picture name> [...]
 *
 * An etc2rgba block is 8 bytes of EAC alpha and then 8 bytes of ETC2 colour, the very block an etc2rgb picture is made
 * of; a picture whose alpha is 255 everywhere loses nothing when the alpha halves go (checked: both decode to the same
 * pixels), and goes up at half a byte a pixel instead of one. A picture with any see-through pixel is left as it is.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const etc2 = require('../shared/etc2');

const [app, ...names] = process.argv.slice(2);
if (!app || !names.length) { console.error('usage: node tools/etc2_drop_alpha.js <app> <picture name> [...]'); process.exit(2); }
names.forEach((name) => {
    const file = path.join(__dirname, '..', 'apps', app, 'hud', 'pictures', name + '.json');
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (p.format !== 'etc2rgba') { console.log(name + ': ' + (p.format || 'rgba') + ', left as it is'); return; }
    const blocks = zlib.inflateSync(Buffer.from(p.z, 'base64')), n = blocks.length / 16;
    const rgba = etc2.decode(blocks, p.w, p.h, 'etc2rgba');
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { console.log(name + ': see-through pixels, left etc2rgba'); return; }
    const rgb = Buffer.alloc(n * 8);
    for (let b = 0; b < n; b++) blocks.copy(rgb, b * 8, b * 16 + 8, b * 16 + 16);
    const back = etc2.decode(rgb, p.w, p.h, 'etc2rgb');
    if (!back.equals(rgba)) { console.log(name + ': decodes differently without its alpha, left etc2rgba'); return; }
    fs.writeFileSync(file, JSON.stringify(Object.assign({}, p, { format: 'etc2rgb', z: zlib.deflateSync(rgb, { level: 9 }).toString('base64') })));
    console.log(name + ': etc2rgb, ' + rgb.length + ' bytes (was ' + blocks.length + '), the same pixels');
});

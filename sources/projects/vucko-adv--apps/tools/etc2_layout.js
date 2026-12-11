'use strict';
/**
 * etc2_layout.js - a theme's still pictures as ETC2, each on an image layer of its own (Zeiger 0.72).
 *
 *   node tools/etc2_layout.js <app> <layout> [<layout> ...] --pictures <regex> [--rgb <regex>] [--cache <dir>]
 *
 * Every picture widget of the layouts (hud/layouts/<layout>.json) whose picture name matches --pictures:
 *   - the picture is compressed (tools/etc2_picture.js; etc2rgba, or etc2rgb, half a byte a pixel, for names matching
 *     --rgb: opaque ones only), so it goes to cluster-render as an ETC2 asset, a quarter (an eighth) of its RGBA;
 *   - its widget loses "own": false: a picture packed into a sheet is sent as RGBA pixels whole with the sheet; on a
 *     layer of its own it is the asset as it is. A face piece with a z of its own was a sheet of its own already, so
 *     the layer count stays;
 *   - a picture padded to whole 4x4 blocks (see-through rows on top, columns on the right) gets its widget fitted: up
 *     by the rows added, as wide and tall as the picture now is.
 * Live pictures (segments bars, whose pixels the app lights one by one) stay RGBA: only "picture" widgets are touched.
 * --cache dir: the compressed pictures kept by their RGBA file's hash, so a rebuild that leaves a picture as it was
 * takes no time. Run it after the theme's install.js (which writes the RGBA pictures and the layouts fresh); running
 * it again changes nothing.
 * ETC2 is lossy: the watermark's lowest bits don't survive it (as Concours's dash and Horizon's rings since 0.68);
 * the pictures keep their author fields.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');

const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
    if (/^--(pictures|rgb|cache)$/.test(argv[i])) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
}
const [app, ...layouts] = pos;
if (!app || !layouts.length || !opt.pictures) {
    console.error('usage: node tools/etc2_layout.js <app> <layout> [...] --pictures <regex> [--rgb <regex>] [--cache <dir>]');
    process.exit(2);
}
const repo = path.join(__dirname, '..'), hud = path.join(repo, 'apps', app, 'hud');
const match = new RegExp(opt.pictures), rgb = opt.rgb ? new RegExp(opt.rgb) : null;
const pic = (n) => path.join(hud, 'pictures', n + '.json');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
if (opt.cache) fs.mkdirSync(opt.cache, { recursive: true });

const done = {};
function compress(name) {
    if (done[name]) return;
    done[name] = true;
    const file = pic(name);
    if (!fs.existsSync(file)) { console.log(name + ': no such picture'); return; }
    const p = read(file), format = rgb && rgb.test(name) ? 'etc2rgb' : 'etc2rgba';
    if (p.format) return;
    let hit = null;
    if (opt.cache) {
        hit = path.join(opt.cache, name + '.' + crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 16) + '.' + format + '.json');
        if (fs.existsSync(hit)) { fs.copyFileSync(hit, file); console.log(name + ': ' + format + ' from the cache'); return; }
    }
    process.stdout.write(execFileSync(process.execPath, [path.join(__dirname, 'etc2_picture.js'), app, name, format], { cwd: repo, encoding: 'utf8' }));
    if (hit) {
        fs.readdirSync(opt.cache).filter((f) => f.startsWith(name + '.')).forEach((f) => fs.unlinkSync(path.join(opt.cache, f)));
        fs.copyFileSync(file, hit);
    }
}

layouts.forEach((lay) => {
    const file = path.join(hud, 'layouts', lay + '.json');
    const L = read(file);
    let n = 0, fitted = 0, owned = 0;
    (L.widgets || []).forEach((w) => {
        if (w.type !== 'picture' || !w.picture || !match.test(w.picture)) return;
        // (0.74) a stretched picture stays as it is: on the car cluster-render drew an ETC2 one at its own size in the
        // top left corner, not over the widget's rect (Apex's glows in 0.72-0.73; the bench stretched it)
        if (w.stretch) return;
        compress(w.picture);
        if (!fs.existsSync(pic(w.picture))) return;
        n++;
        if (w.own === false) { delete w.own; owned++; }
        const p = read(pic(w.picture));
        if (p.h > w.h && p.w >= w.w) { w.y -= p.h - w.h; w.h = p.h; w.w = p.w; fitted++; }
        else if (p.w > w.w && p.h === w.h) { w.w = p.w; fitted++; }
    });
    fs.writeFileSync(file, JSON.stringify(L, null, 1));
    console.log(lay + ': ' + n + ' picture widget(s) ETC2, ' + owned + ' now on a layer of their own, ' + fitted + ' fitted to padded pictures');
});

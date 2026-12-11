// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Does with a catalog package what the head unit does, and starts the app: the Store's own linker builds it against an
 * oap-sdk (a small stand-in here, BMW's on the car), the result must need nothing more, and its javascript/app.js must
 * get as far as starting OnlineApp. tools/publish_catalog.py runs it on every package before anything is published.
 *
 *   node tools/check_package.js <checkout of mgu-store> <id>@<version>.tgz [...]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const zlib = require('zlib');

const store = path.resolve(process.argv[2]);
const link = require(path.join(store, 'tools', 'oap_link.js'));

// a browserify bundle that holds the two SDK modules under the names every donor has them
const DONOR = "(function(){function r(e,n,t){function o(i,f){if(!n[i]){if(!e[i]){var c=\"function\"==typeof require&&require;if(!f&&c)return c(i,!0);if(u)return u(i,!0);" +
    "var a=new Error(\"Cannot find module '\"+i+\"'\");throw a.code=\"MODULE_NOT_FOUND\",a}var p=n[i]={exports:{}};e[i][0].call(p.exports,function(r){var n=e[i][1][r];return o(n||r)}," +
    "p,p.exports,r,e,n,t)}return n[i].exports}for(var u=\"function\"==typeof require&&require,i=0;i<t.length;i++)o(t[i]);return o}return r})()" +
    '({1:[function(require,module,exports){' +
    'module.exports = class OnlineApp extends require("events") { start() { console.log("P96 STARTED"); process.exit(0); } registerActive() {} };' +
    '},{}],2:[function(require,module,exports){' +
    'var l = {}; ["trace","debug","info","warn","error","fatal"].forEach(function (k) { l[k] = function () {}; });' +
    'exports.getSDKLogger = exports.getLogger = function () { return l; };' +
    '},{}],3:[function(require,module,exports){' +
    'require("oap-sdk/src/core/OnlineApp.js"); require("oap-sdk/src/logging/logging");' +
    '},{"oap-sdk/src/core/OnlineApp.js":1,"oap-sdk/src/logging/logging":2}]},{},[3]);\n';

function untar(file, to) {
    const buf = zlib.gunzipSync(fs.readFileSync(file));
    for (let off = 0; off + 512 <= buf.length && buf[off];) {
        const f = (s, n) => buf.slice(off + s, off + s + n).toString('utf8').replace(/\0[\s\S]*$/, '');
        const size = parseInt(f(124, 12), 8) || 0;
        const name = (f(345, 155) ? f(345, 155) + '/' : '') + f(0, 100);
        const dest = path.join(to, name);
        path.dirname(name).split('/').reduce((d, p) => { const n = path.join(d, p); if (!fs.existsSync(n)) fs.mkdirSync(n); return n; }, to);
        fs.writeFileSync(dest, buf.slice(off + 512, off + 512 + size));
        off += 512 + Math.ceil(size / 512) * 512;
    }
}

process.argv.slice(3).forEach((tgz) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'garage-check-'));
    const at = (n) => { const d = path.join(work, n); if (!fs.existsSync(d)) fs.mkdirSync(d); return d; };
    const id = path.basename(tgz).split('@')[0];
    const fail = (why) => { console.error('FAIL ' + path.basename(tgz) + ': ' + why); process.exit(1); };
    const donor = path.join(work, 'donor.js'), built = path.join(work, 'built.tgz');
    fs.writeFileSync(donor, DONOR);
    untar(tgz, at('src'));
    const r = link.build(at('src'), built, { donors: [donor], workDir: work });
    const home = at('home'), app = path.join(home, 'source');
    fs.mkdirSync(app);
    fs.mkdirSync(path.join(home, 'data'));
    untar(built, app);
    const pkg = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
    // what the deploy tool asks of the linked package before it hands it to the car's app manager
    if (pkg.name !== id || pkg.mguLocalOnly !== true) fail('package.json is not the installed form');
    if (link.needsSdk(app)) fail('still needs an oap-sdk');
    if (link.needsCertification && link.needsCertification(app)) fail('no certification service in its manifest');
    ['manifest.json', 'permissions.json', 'npm-shrinkwrap.json', 'config/base.json', 'rhmiData/application.json', pkg.main].forEach((f) => {
        if (!fs.existsSync(path.join(app, f))) fail('the installed package has no ' + f);
    });
    ['rhmiData', 'rhmiDataStartWidget'].forEach((d) => {       // a screen description for every head unit it is for
        const f = path.join(app, d, 'application.json');
        if (!fs.existsSync(f)) return;
        const a = JSON.parse(fs.readFileSync(f, 'utf8')).application;
        pkg.mguHmi.forEach((h) => {
            const ui = a.uiDescriptions.filter((u) => u.hmi.indexOf(h) >= 0)[0];
            if (!ui || !fs.existsSync(path.join(app, d, ui.applicationFilePath)) || !fs.existsSync(path.join(app, d, ui.uiDescriptionFilePath))) fail(d + ' has no screens for ' + h);
            if (!a.variantGroups.some((v) => v.hmi.indexOf(h) >= 0)) fail(d + ' has no texts for ' + h);
        });
    });
    const run = cp.spawnSync(process.execPath, [path.join(app, pkg.main)], { cwd: app, encoding: 'utf8', timeout: 60000,
        env: Object.assign({}, process.env, { HOME: home }) });
    if (!/P96 STARTED/.test(run.stdout || '')) fail('does not start:\n' + (run.stdout || '') + (run.stderr || ''));
    console.log('ok   ' + path.basename(tgz) + ': linked by the Store\'s linker (' + r.moduleCount + ' modules) and started');
    cp.spawnSync(process.execPath, ['-e', 'const fs=require("fs"),p=require("path");(function d(x){if(fs.lstatSync(x).isDirectory()){fs.readdirSync(x).forEach(n=>d(p.join(x,n)));fs.rmdirSync(x)}else fs.unlinkSync(x)})(process.argv[1])', work]);
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The Test pattern's diagnosis lines kept as a file (T387, I342): a press on "Save these lines" writes the seven lines
 * glass.diag() shows now to <dataDir>/diag/diag-<time>.json, so a HUD that shows nothing can be reported later from the
 * file and not only from a photo of the screen. What is kept: the time, the app's version and the lines as shown; the
 * lines hold no position and no VIN (glass.js diag). At most KEEP files: the oldest go first. Written through the kit's
 * writeWhole, so a power cut keeps the old or the new file.
 *
 *   const name = saveDiag(dir, lines, { version, now, fs });   // the file's name, or throws
 */
const path = require('path');
const durable = (function () { try { return require('./kit/durable'); } catch (e) { return require('../../kit/runtime/durable'); } })();

const KEEP = 10, PREFIX = 'diag-';

/** 2026-12-17 09:05:03 as 20261217-090503, in the MGU's own time (the file name only; the file holds the ms too). */
function stamp(t) {
    const d = new Date(t), p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function saveDiag(dir, lines, opts) {
    const o = opts || {}, fs = o.fs || require('fs'), t = o.now != null ? o.now : Date.now();
    if (!dir) throw new Error('no data folder');
    const list = (Array.isArray(lines) ? lines : []).map((l) => String(l));
    if (!list.length) throw new Error('no lines: Show on the HUD is not Test');
    fs.mkdirSync(dir, { recursive: true });
    let name = PREFIX + stamp(t) + '.json', n = 2;
    while (fs.existsSync(path.join(dir, name))) name = PREFIX + stamp(t) + '-' + (n++) + '.json';
    durable.writeWhole(path.join(dir, name), JSON.stringify({ time: t, version: o.version || null, lines: list }, null, 1), { fs });
    // the newest KEEP stay; names sort by time
    const old = fs.readdirSync(dir).filter((f) => f.indexOf(PREFIX) === 0 && /\.json$/.test(f)).sort();
    old.slice(0, Math.max(0, old.length - KEEP)).forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* the next save tries again */ } });
    return name;
}

module.exports = { saveDiag, stamp, KEEP };

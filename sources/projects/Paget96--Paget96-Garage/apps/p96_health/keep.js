// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Health's own file kept safe (I171, T231): every save leaves the one before as <file>.bak, and a file that cannot be
 * read is never written over: it is moved aside as <file>.damaged-<time> once and Health goes on from the .bak.
 *
 *   load(fs, file, now) -> { data: object | null, from: 'file' | 'bak' | null, damaged: path | null }
 *   write(fs, file, text)  the new text to <file>.tmp through the kit's durable writeWhole (flushed to the disk, T732,
 *                          F402), the file now to <file>.bak, the .tmp to the file
 *
 * Never throws from load; write throws what the file system throws (the caller logs it).
 */
const durable = (function () {
    try { return require('./kit/durable'); } catch (e) {
        if (e.code !== 'MODULE_NOT_FOUND') throw e;
        return require('../../kit/runtime/durable');
    }
})();

function parse(fs, f) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { return { missing: true }; }
    try {
        const o = JSON.parse(text);
        return o && typeof o === 'object' && !Array.isArray(o) ? { data: o } : { bad: true };
    } catch (e) { return { bad: true }; }
}

function load(fs, file, now) {
    const out = { data: null, from: null, damaged: null };
    const main = parse(fs, file);
    if (main.data) { out.data = main.data; out.from = 'file'; return out; }
    if (main.bad) {
        // kept as it is, for a look later; the name has the time so an older damaged file is never replaced
        const aside = file + '.damaged-' + new Date(now || Date.now()).toISOString().replace(/[:.]/g, '-');
        try { fs.renameSync(file, aside); out.damaged = aside; } catch (e) { out.damaged = null; }
    }
    const bak = parse(fs, file + '.bak');
    if (bak.data) { out.data = bak.data; out.from = 'bak'; }
    return out;
}

function write(fs, file, text) {
    durable.writeWhole(file + '.tmp', text, { fs: fs });
    let had = false;
    try { fs.statSync(file); had = true; } catch (e) { had = false; }
    if (had) {
        // the file now is whole (it was read at the start or written by us): it becomes the .bak
        try { fs.unlinkSync(file + '.bak'); } catch (e) { /* none yet */ }
        fs.renameSync(file, file + '.bak');
    }
    fs.renameSync(file + '.tmp', file);
}

module.exports = { load, write };

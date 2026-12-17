'use strict';
/**
 * qm_save.js - QM's own files written so a power cut can't empty them (pull bests and reports, light shows,
 * presets, the last fault scan, what the car has sent).
 *
 * The text goes to a temp file beside the file, is flushed to the disk (fsync), and only then renamed over the
 * old one; the folder is flushed after, so the rename is on the disk too. A cut at any moment leaves the old
 * file or the new one, never an empty or half-written one (a plain writeFileSync empties the file first).
 * Node 8 has all of it (openSync, writeSync, fsyncSync, renameSync).
 *
 *   require('./qm_save').write(file, text)    throws as fs.writeFileSync would (callers keep their try)
 */
const fs = require('fs');
const path = require('path');

function write(file, text) {
    const tmp = file + '.' + process.pid + '.tmp';
    const buf = Buffer.isBuffer(text) ? text : Buffer.from(String(text), 'utf8');
    try {
        const fd = fs.openSync(tmp, 'w', 0o644);
        try {
            let off = 0;
            while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
            fs.fsyncSync(fd);
        } finally { fs.closeSync(fd); }
        fs.renameSync(tmp, file);
    } catch (e) {
        try { fs.unlinkSync(tmp); } catch (e2) { /* never made */ }
        throw e;
    }
    // the rename itself: flush the folder (a folder that can't be opened or flushed: the file is safe, the
    // rename follows with the system's next flush)
    try {
        const d = fs.openSync(path.dirname(file), 'r');
        try { fs.fsyncSync(d); } finally { fs.closeSync(d); }
    } catch (e) { /* as above */ }
}

module.exports = { write };

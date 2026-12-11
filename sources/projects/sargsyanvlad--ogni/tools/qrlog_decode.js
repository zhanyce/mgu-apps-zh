#!/usr/bin/env node
'use strict';
/**
 * qrlog_decode.js - Settings > QR log for phone, back into the log: the text a phone's camera copied from the codes
 * (apps/ogni/qrphone.js), pasted into a file or piped in. Any order, several pages in one file, words around them: fine.
 *   node tools/qrlog_decode.js pasted.txt [more.txt ...]
 *   pbpaste | node tools/qrlog_decode.js
 * Prints the log, oldest first, then which pages are missing or did not read. (The kit's binary QR log, MGULOG2, needs
 * photos and a QR reader; this reads only the text codes, OGNILOG1.)
 */
const fs = require('fs');
const path = require('path');
const { decode, dictionary } = require(path.join(__dirname, '..', 'apps', 'ogni', 'qrphone.js'));

function main(text) {
    const r = decode(text, dictionary());
    if (!r.pages.length && !r.bad.length) { console.error('no OGNILOG1 page in the text'); process.exit(1); }
    console.log('# ' + (r.app || 'app') + ': pages ' + r.pages.join(', ') + ' of ' + r.of);
    console.log(r.text);
    if (r.missing.length) console.error('# missing pages: ' + r.missing.join(', '));
    if (r.bad.length) console.error('# pages that did not read (cut or changed text?): ' + r.bad.join(', '));
    process.exit(r.bad.length ? 2 : 0);
}

const files = process.argv.slice(2);
if (files.length) main(files.map((f) => fs.readFileSync(f, 'utf8')).join('\n'));
else {
    let s = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { s += c; });
    process.stdin.on('end', () => main(s));
}

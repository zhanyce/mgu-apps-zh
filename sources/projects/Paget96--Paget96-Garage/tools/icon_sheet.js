// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * A contact sheet of the line icons (lib/ui.js drawIcon), drawn through the head unit's software path (a record.js
 * Recorder played into canvas.js): every icon at 21 px and 42 px, on the dark page and the light one, the icons of a
 * git revision beside today's so a redraw can be judged side by side.
 *
 *   node tools/icon_sheet.js [out.png] [--ref <git revision>]    (default: docs/media/icons.png, --ref HEAD)
 *   node tools/icon_sheet.js [out.png] --ref none                today's icons only
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const RT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));

let args = process.argv.slice(2), ref = 'HEAD';
const ri = args.indexOf('--ref');
if (ri >= 0) { ref = args[ri + 1]; args.splice(ri, 2); }
const out = args[0] || path.join(__dirname, '..', 'docs', 'media', 'icons.png');

const UI = require('../lib/ui');
// the icon names: every name drawIcon tests for, then one it does not know (the list)
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'ui.js'), 'utf8');
const body = src.slice(src.indexOf('function drawIcon('), src.indexOf('\n}\n', src.indexOf('function drawIcon(')));
const names = [...new Set((body.match(/name === '([a-z]+)'/g) || []).map((m) => m.slice(10, -1)))].concat(['list']);

// the revision's drawIcon, loaded from a copy of its lib/ui.js beside today's (its requires resolve the same)
let OLD = null;
if (ref && ref !== 'none') {
    const tmp = path.join(__dirname, '..', 'lib', '.icon_sheet_ref.js');
    try {
        fs.writeFileSync(tmp, cp.execFileSync('git', ['show', ref + ':lib/ui.js'], { cwd: path.join(__dirname, '..'), maxBuffer: 1 << 26 }));
        OLD = require(tmp);
    } finally { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } }
}

const THEMES = [{ name: 'dark', bg: '#0e4e9c', ink: '#f2f8ff', dim: '#b8d4ef' }, { name: 'light', bg: '#e8eef6', ink: '#132031', dim: '#56657a' }];
const SIZES = [21, 42], CELL = 58, LABEL = 84, COLS = 2;
const sets = OLD ? [['old', OLD.drawIcon], ['new', UI.drawIcon]] : [['new', UI.drawIcon]];
const colW = LABEL + SIZES.length * sets.length * CELL + 16, rows = Math.ceil(names.length / COLS);
const W = THEMES.length * COLS * colW, HEAD = 56, H = HEAD + rows * CELL + 12;

const rec = new Recorder(W, H);
THEMES.forEach((th, ti) => {
    const x0 = ti * COLS * colW;
    rec.fillRect(x0, 0, COLS * colW, H, th.bg);
    for (let c = 0; c < COLS; c++) {
        const cx0 = x0 + c * colW;
        rec.text(th.name, cx0 + 8, 22, 16, th.ink, { literal: true });
        let hx = cx0 + LABEL;
        SIZES.forEach((sz) => sets.forEach((st) => { rec.text(st[0] + ' ' + sz, hx + CELL / 2, 46, 13, th.dim, { literal: true, align: 'center' }); hx += CELL; }));
        names.slice(c * rows, (c + 1) * rows).forEach((nm, r) => {
            const y = HEAD + r * CELL + CELL / 2;
            rec.text(nm, cx0 + 8, y + 5, 14, th.dim, { literal: true });
            let x = cx0 + LABEL;
            SIZES.forEach((sz) => sets.forEach((st) => { st[1](rec, nm, x + CELL / 2, y, sz, th.ink, UI.THEMES[th.name].icon); x += CELL; }));
        });
    }
});
const cv = new Canvas(W, H);
play(rec.words(), cv);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, cv.png(9));
console.log(out + ': ' + names.length + ' icons' + (OLD ? ', ' + ref + ' beside today' : ''));

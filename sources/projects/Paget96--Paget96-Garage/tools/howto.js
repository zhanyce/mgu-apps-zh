#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The How to use page of every app, drawn as in the car. tools/howto_docs.py makes the READMEs' part of it.
 *
 *   node tools/howto.js topics                      every topic as JSON: { id: [{ title, text, note, moves }] }
 *   node tools/howto.js art <dir> [id]              every topic's animation alone, 10 frames a second: <dir>/<id>/<topic>/0000.png
 *   node tools/howto.js sheet <dir>                 one picture per topic, <id>-<n>.png
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), RT = path.join(ROOT, 'kit', 'runtime');
const { Recorder, play } = require(path.join(RT, 'record'));
const { Canvas } = require(path.join(RT, 'canvas'));
let VT = new Date(2026, 10, 26, 18, 40).getTime();
const START = VT;
Date.now = () => VT;
const UI = require(path.join(ROOT, 'lib', 'ui'));
const app = (id, f) => require(path.join(ROOT, 'apps', id, f));
const withReport = (list) => list.concat([UI.REPORT_TOPIC, UI.DATA_TOPIC].filter((tp) => list.indexOf(tp) < 0));

/** The topics each app's own page shows. */
const APPS = {
    p96_datalog: () => withReport(app('p96_datalog', 'info').TOPICS),
    p96_electric: () => withReport(app('p96_electric', 'pages').TOPICS),
    p96_exhaust: () => app('p96_exhaust', 'view').helpTopics(),
    p96_health: () => app('p96_health', 'view').helpTopics(),
    p96_hud: () => withReport(app('p96_hud', 'pages').TOPICS),
    p96_lights: () => withReport(app('p96_lights', 'pages').TOPICS),
    p96_roadconditions: () => withReport(app('p96_roadconditions', 'pages').TOPICS),
    p96_standby: () => withReport(app('p96_standby', 'pages').TOPICS),
};
const nameOf = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', id, 'app.json'), 'utf8')).name;
const none = () => {};

function frame(id, topics, i, t) {
    const rec = UI.shotRec(Recorder);
    UI.howToUse(rec, topics, i, t, { title: nameOf(id), onSelect: none, onBack: none, onSettings: none });
    return rec;
}
function png(rec, file) {
    const cv = new Canvas(UI.RW, UI.RH + UI.SHOT_EXTRA);
    play(rec.words(), cv);
    fs.writeFileSync(file, cv.png(1));
}
/** How many different pictures a topic's own drawing has in 6 seconds, 4 looks a second (1: it stands still). */
function moves(tp) {
    if (!tp.draw) return 0;
    const seen = new Set();
    for (let k = 0; k < 24; k++) {
        const rec = UI.shotRec(Recorder);
        VT += 250;
        tp.draw(rec, 60, 120, 560, 360, k * 0.25 + 0.1);
        seen.add(Buffer.from(new Uint8Array(new Uint32Array(rec.words()).buffer)).toString('latin1'));
    }
    return seen.size;
}

/* ---------- the animations alone, for the READMEs ---------- */

const SHARED = ['Demo data', 'Send a report'];          // the same in every app: one GIF for all
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ART = { x: 40, y: 130, w: 440, h: 350, fps: 10 };
/** How long a topic's animation lasts until it is back where it began, 4 to 10 s (looked at four times a second). */
function lengthOf(tp) {
    const look = (t) => { const rec = UI.shotRec(Recorder); VT += 50; tp.draw(rec, ART.x, ART.y, ART.w, ART.h, t); return rec.words().length; };
    const first = [0, 1, 2, 3].map((k) => look(20 + k * 0.25)).join();
    if ([1.3, 2.1, 3.7].every((d) => [0, 1, 2, 3].map((k) => look(20 + d + k * 0.25)).join() === first)) return 8.4;      // it tells nothing (a picture that is redrawn)
    for (let s = 4; s <= 10; s += 0.5) if ([0, 1, 2, 3].map((k) => look(20 + s + k * 0.25)).join() === first) return s;
    return 8;
}
function artFrames(tp, dir) {
    if (fs.existsSync(dir)) return;
    fs.mkdirSync(dir, { recursive: true });
    const secs = lengthOf(tp), n = Math.round(secs * ART.fps), from = 60;
    for (let i = -12; i < n; i++) {
        let rec = null;
        // 40 frames a second in between, so what eases and smokes does it as in the car
        for (let q = 0; q < 4; q++) {
            const t = from + i / ART.fps + q / 4 / ART.fps;
            VT += 25;
            rec = UI.shotRec(Recorder);
            rec.fillRect(0, 0, UI.W, 700, UI.look.theme === 'light' ? '#eef2f7' : '#0b2a5c');
            tp.draw(UI.boxed(rec, ART.x, ART.y, ART.w, ART.h), ART.x, ART.y, ART.w, ART.h, t);
            if (q === 0 && i >= 0) png(rec, path.join(dir, String(i).padStart(4, '0') + '.png'));
        }
    }
    // where the picture is on the frame, in its pixels
    const r = UI.shotRec(Recorder), k = r.__zk || 1, zy = r.__zy || 0;
    fs.writeFileSync(path.join(dir, 'box.json'), JSON.stringify([ART.x * k - 12, zy + (ART.y - zy) * k - 12, (ART.x + ART.w) * k + 12, zy + (ART.y + ART.h - zy) * k + 12].map(Math.round)));
}

module.exports = { APPS, SHARED, slug, moves };
if (require.main === module) {
    const [what, a, b] = process.argv.slice(2);
    if (what === 'topics') {
        const out = {};
        Object.keys(APPS).forEach((id) => { out[id] = APPS[id]().map((tp) => ({ title: tp.title, text: tp.text, note: tp.note || '', moves: moves(tp) })); });
        console.log(JSON.stringify(out, null, 1));
    } else if (what === 'art') {
        (b ? [b] : Object.keys(APPS)).forEach((id) => APPS[id]().forEach((tp) => artFrames(tp, path.join(a, SHARED.indexOf(tp.title) >= 0 ? 'shared' : id, slug(tp.title)))));
    } else if (what === 'sheet') {
        fs.mkdirSync(a, { recursive: true });
        Object.keys(APPS).forEach((id) => { const topics = APPS[id](); topics.forEach((tp, i) => { for (let q = 0; q < 60; q++) { VT += 33; frame(id, topics, i, (VT - START) / 1000); } png(frame(id, topics, i, (VT - START) / 1000), path.join(a, id + '-' + (i + 1) + '.png')); }); });
    } else { console.error('topics | art <dir> [id] | sheet <dir>'); process.exit(2); }
}

'use strict';
/**
 * qrphone.js - Settings > QR log for phone (0.4.1): the app's log as QR codes a phone's own camera reads.
 *
 * The kit's QR log (kit/runtime/qrlog.js, kept unchanged) puts raw deflate in its codes: a phone's camera shows nothing
 * for them (the owner's iPhone, 2026-12-04), only a photo and a decoder read them. Here the same compressed lines go as
 * Base64 text: the camera shows the code's text and can copy it. Paste every page's text into an issue or the chat;
 * `node tools/qrlog_decode.js` turns it back into the log.
 *
 * A code: "OGNILOG1 d<dictionary> <app> <version> <page>/<pages>", a newline, then the Base64 of that page's lines
 * compressed (raw deflate with the kit's preset dictionary, kit/qrlog-dict-<n>.txt). In a page a line's time is
 * "+<seconds> " after the line before (the first keeps hh:mm:ss), as in the kit's codes. Each page compressed on its
 * own, so any page reads without the others; page 1 has the newest lines (oldest first within a page).
 * Base64 costs about a third more room than the kit's binary codes: about 8 pages where the kit shows 6.
 *
 *   pages(text, size, head, dict)  the log cut into codes' text, the newest on page 1: [string]
 *   decode(pasted, dict)           the pasted text of any pages, in any order -> { text, pages, of, missing, bad }
 *   qrPhoneSheet(opts)             the sheet: { file, app, version, dict } -> a page with the code, page and size buttons
 *
 * Plain Node 8 (ES2017), as the rest of the app.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAGIC = 'OGNILOG1';
// the kit's code sizes (qrlog.js SIZES: Large / Medium / Small), with their byte capacity at error correction L
// (qr.capacity), so the pages can be cut without loading the kit
const SIZES = {
    large: { version: 15, cap: 520, label: 'Large' },
    medium: { version: 20, cap: 858, label: 'Medium' },
    small: { version: 30, cap: 1732, label: 'Small' },
};
const ORDER = ['large', 'medium', 'small'];
const MAX_PAGES = 10;
// the kit's compression dictionary (it never changes once published; a new one gets the next number)
const DICT = 1;

/** The kit's dictionary file: kit/ next to this file in the built app, kit/runtime in the repository; null without it. */
function dictionary() {
    const tries = [path.join(__dirname, 'kit', 'qrlog-dict-' + DICT + '.txt'), path.join(__dirname, '..', '..', 'kit', 'runtime', 'qrlog-dict-' + DICT + '.txt')];
    for (let i = 0; i < tries.length; i++) { try { return fs.readFileSync(tries[i]); } catch (e) { /* next */ } }
    return null;
}

/** A page's lines with each time after the first as "+<seconds>" since the line before (a step back: the time again). */
function relTimes(lines) {
    let last = null;
    return lines.map((l) => {
        const m = /^(\d\d):(\d\d):(\d\d) (.*)$/.exec(l);
        if (!m) return l;
        const t = +m[1] * 3600 + +m[2] * 60 + +m[3], out = last === null || t < last ? l : '+' + (t - last) + ' ' + m[4];
        last = t;
        return out;
    });
}
/** relTimes undone: "+<seconds> " lines back to hh:mm:ss. */
function absTimes(lines) {
    let last = null;
    const two = (n) => ('0' + n).slice(-2);
    return lines.map((l) => {
        const m = /^(\d\d):(\d\d):(\d\d) /.exec(l), r = /^\+(\d+) (.*)$/.exec(l);
        if (m) { last = +m[1] * 3600 + +m[2] * 60 + +m[3]; return l; }
        if (r && last !== null) {
            last += +r[1];
            const t = last % 86400;
            return two(Math.floor(t / 3600)) + ':' + two(Math.floor(t / 60) % 60) + ':' + two(t % 60) + ' ' + r[2];
        }
        return l;
    });
}

const pack = (lines, dict) => zlib.deflateRawSync(Buffer.from(relTimes(lines).join('\n'), 'utf8'), dict ? { level: 9, dictionary: dict } : { level: 9 });
const b64len = (n) => 4 * Math.ceil(n / 3);
const head = (dict, app) => MAGIC + ' d' + (dict ? DICT : 0) + ' ' + String(app || 'app').replace(/\s+/g, ' ').trim();

/**
 * The log cut into pages, each the most whole lines whose Base64 fits the size's code, from the newest back: page 1 has
 * the newest lines, the oldest are left out past MAX_PAGES. app: "<id> <version>". -> [string] (header line + Base64)
 */
function pages(text, size, app, dict) {
    const top = (n, of) => head(dict, app) + ' ' + n + '/' + of + '\n';
    const room = SIZES[size].cap - Buffer.byteLength(top(MAX_PAGES, MAX_PAGES));
    const fits = (ls) => b64len(pack(ls, dict).length) <= room;
    const lines = String(text || '').split('\n').filter((l) => l.length);
    // each page starts with its day (the "-- date" line before its first line), so every page reads alone
    const days = [];
    lines.forEach((l, i) => { days[i] = /^-- /.test(l) ? null : (i && (/^-- /.test(lines[i - 1]) ? lines[i - 1] : days[i - 1])) || null; });
    const part = (a, b) => (days[a] ? [days[a]] : []).concat(lines.slice(a, b));
    const rev = [];
    let end = lines.length;
    while (end > 0 && rev.length < MAX_PAGES) {
        if (!fits(part(end - 1, end))) { end--; continue; }        // one line too long alone: left out
        let lo = 1, hi = end;                                       // the most lines ending at `end` that fit
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (fits(part(end - mid, end))) lo = mid; else hi = mid - 1;
        }
        rev.push(pack(part(end - lo, end), dict));
        end -= lo;
    }
    if (!rev.length) rev.push(pack(['(the log is empty)'], dict));
    return rev.map((z, i) => top(i + 1, rev.length) + z.toString('base64'));
}

/**
 * The pasted text of one or more pages (any order, extra words, wrapped lines or spaces in the Base64 are fine) back
 * into the log, oldest first. dict: the dictionary the header names (d1); a page that does not inflate is in `bad`.
 */
function decode(pasted, dict) {
    const re = new RegExp(MAGIC + ' d(\\d+) (.+?) (\\d+)/(\\d+)\\s*\\n?', 'g');
    const src = String(pasted || '');
    const found = [];
    let m;
    while ((m = re.exec(src)) !== null) found.push({ at: m.index, end: re.lastIndex, d: +m[1], app: m[2], n: +m[3], of: +m[4] });
    const byPage = {};
    let of = 0;
    const bad = [];
    found.forEach((f, i) => {
        const body = src.slice(f.end, i + 1 < found.length ? found[i + 1].at : src.length);
        // the Base64 run at the start of the body (a chat or a mail may wrap it or add words after it)
        const run = /^[\sA-Za-z0-9+/=]*/.exec(body)[0].replace(/\s+/g, '');
        of = Math.max(of, f.of);
        try {
            const z = Buffer.from(run, 'base64');
            const raw = zlib.inflateRawSync(z, f.d && dict ? { dictionary: dict } : {}).toString('utf8');
            byPage[f.n] = { app: f.app, lines: absTimes(raw.split('\n')) };
        } catch (e) { bad.push(f.n); }
    });
    const have = Object.keys(byPage).map(Number).sort((a, b) => b - a);      // the highest page has the oldest lines
    const missing = [];
    for (let n = 1; n <= of; n++) if (!byPage[n] && bad.indexOf(n) < 0) missing.push(n);
    // every page starts with its day line: once is enough where the day goes on from the page before
    let day = null;
    const out = [];
    have.forEach((n) => byPage[n].lines.forEach((l) => {
        if (/^-- /.test(l)) { if (l === day) return; day = l; }
        out.push(l);
    }));
    const text = out.join('\n');
    return { text: text, pages: have.slice().reverse(), of: of, missing: missing, bad: bad, app: have.length ? byPage[have[0]].app : null };
}

/**
 * The sheet (the kit's sheet.js interface, drawn as the kit's QR log sheet): opts { file (the app's log), app, version }.
 * Needs the kit (the built app's kit/ next to this file): qrlog.logText, qr.encode, sheet.pill / TOP, and ui.drawQr.
 */
function qrPhoneSheet(opts) {
    const o = opts || {};
    const qr = require('./kit/qr');
    const { logText } = require('./kit/qrlog');
    const { pill, TOP } = require('./kit/sheet');
    const { drawQr } = require('./ui');
    const dict = dictionary();
    const st = { size: 'medium', page: 0, list: null, codes: {} };
    const load = () => {
        st.list = pages(logText(o.file), st.size, (o.app || 'app') + ' ' + (o.version || ''), dict);
        st.page = Math.min(st.page, st.list.length - 1);
        st.codes = {};
    };
    const turn = (d) => { st.page = Math.max(0, Math.min(st.list.length - 1, st.page + d)); };
    const BUTTONS = [
        { id: 'prev', label: () => 'Previous', run: () => { turn(-1); return null; } },
        { id: 'next', label: () => 'Next', run: () => { turn(1); return null; } },
        { id: 'size', label: () => 'Size: ' + SIZES[st.size].label, run: () => { st.size = ORDER[(ORDER.indexOf(st.size) + 1) % ORDER.length]; st.page = 0; load(); return null; } },
        { id: 'refresh', label: () => 'Refresh', run: () => { load(); return null; } },
        { id: 'back', label: () => 'Back', run: () => 'close' },
    ];
    st.focus = 1;
    const code = (i) => st.codes[i] || (st.codes[i] = qr.encode(Buffer.from(st.list[i], 'utf8'), { version: SIZES[st.size].version, ecl: 'L' }));
    load();
    return {
        title: 'QR log for phone',
        draw(r, t) {
            r.clear(t.bg);
            const targets = [], bottom = 512 + (r.extra || 0) - 6, box = bottom - (TOP + 4);
            drawQr(r, code(st.page), 40 + box / 2, TOP + 4, box);
            const tx = 40 + box + 50, tw = 1600 - 40 - tx;
            r.text('QR log for phone', tx, TOP + 46, 34, t.text, { font: 'bold' });
            r.text('Page ' + (st.page + 1) + ' of ' + st.list.length, tx, TOP + 92, 26, t.text);
            ['Point the phone\'s camera at the code, tap', 'its text and copy it. Paste every page', 'into the chat or your issue. Newest: page 1.']
                .forEach((h, i) => r.text(h, tx, TOP + 138 + i * 32, 22, t.dim));
            const by = TOP + 250, bw = Math.floor((tw - 16) / 2), sy = by + 68, ky = sy + 68;
            const place = { prev: [tx, by, bw], next: [tx + bw + 16, by, bw], size: [tx, sy, bw], refresh: [tx + bw + 16, sy, bw], back: [tx, ky, tw] };
            BUTTONS.forEach((b, i) => {
                const p = place[b.id];
                pill(r, t, p[0], p[1], p[2], 50, b.label(), i === st.focus);
                targets.push({ x: p[0], y: p[1] - 6, w: p[2], h: 62, act: () => { st.focus = i; return b.run(); } });
            });
            r.text(st.size === 'large' ? 'Large: easiest to scan, more pages.' : st.size === 'small' ? 'Small: more text per code, hold the phone steady.' : 'Too hard to scan? Try Size: Large.',
                tx, Math.min(bottom - 8, ky + 92), 20, t.dim);
            return targets;
        },
        move(d) { st.focus = Math.max(0, Math.min(BUTTONS.length - 1, st.focus + (d > 0 ? 1 : -1))); },
        press() { return BUTTONS[st.focus].run(); },
        back() { return 'close'; },
        top() { return st.focus === 0; },
        /** The codes' text as it is now (the tests). */
        contents() { return st.list.slice(); },
    };
}

module.exports = { pages, decode, qrPhoneSheet, dictionary, relTimes, absTimes, SIZES, MAGIC, MAX_PAGES };

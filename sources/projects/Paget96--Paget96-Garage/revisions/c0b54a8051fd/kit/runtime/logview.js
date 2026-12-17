// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * logview.js - pages of plain text lines on the car's screen, read only (sheets, sheet.js):
 *
 *   logViewSheet(o)    Log viewer (T357, I280): every Garage app's log, the renderer's, and an Info page (the process's
 *                      user and groups, Node's version). A log opens at its newest lines; FATAL and ERROR in red, WARN
 *                      in yellow; "Issues only" keeps the warnings and errors with the places of their stack; Older
 *                      reads the 64 KB before; "As QR" shows the lines on the page as plain codes for a phone.
 *                      o = { logs: () => [{ app, file } or { app, why, dir }], app, version }
 *   supportSheet(o)    the hidden support sheet for remote testers (T452, I399): five taps on the tab already open
 *                      within 3 s (taps()). The car's last raw replies with their age (support.js), the renderer's
 *                      state, Info. Made to be photographed; a VIN is masked.
 *                      o = { renderer: () => [lines], app, version }
 *   taps(n, ms)        fn(now) -> true at the n-th tap within ms (then counts from zero again)
 *
 * Read only: a log is only opened for reading, a window of 64 KB at a time, never the whole file; nothing is written,
 * nothing is sent to the car.
 */
const fs = require('fs');
const os = require('os');
const { pill, TOP } = require('./sheet');
const { withAlpha } = require('./canvas');

const W = 1600, BOTTOM = 512, WINDOW = 64 * 1024, LH = 27, SIZE = 20, MAX_LINES = 4000;
const RED = '#e5332a';
const LINE = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)\.\d+Z (\w+) (.*)$/;
const ISSUE = /^(WARN|ERROR|FATAL|SDK_ERROR|SDK_WARN)$/;
const mask = (s) => String(s).replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, '<VIN>');

/**
 * Up to WINDOW bytes of file ending at byte `end` (default: the file's end): { lines, start } with start the byte the
 * window begins at (0: the file's first). A window that starts inside a line drops that part line.
 */
function readWindow(file, end, bytes) {
    const size = bytes || WINDOW;
    const fd = fs.openSync(file, 'r');
    try {
        const st = fs.fstatSync(fd), e = end === undefined || end === null ? st.size : Math.min(end, st.size);
        const s = Math.max(0, e - size), buf = Buffer.alloc(e - s);
        let got = 0;
        while (got < buf.length) { const n = fs.readSync(fd, buf, got, buf.length - got, s + got); if (!n) break; got += n; }
        let text = buf.slice(0, got).toString('utf8'), start = s;
        if (s > 0) { const nl = text.indexOf('\n'); start = s + Buffer.byteLength(text.slice(0, nl + 1)); text = text.slice(nl + 1); }
        const lines = text.split('\n');
        if (lines.length && lines[lines.length - 1] === '') lines.pop();
        return { lines, start };
    } finally { fs.closeSync(fd); }
}

/** A log line's level (INFO, WARN, ...) or null for a line that is not a log line (a stack line, a wrapped dump). */
function levelOf(l) { const m = LINE.exec(l); return m ? m[3] : null; }

/** Only the warnings and errors, each with the lines under it that are not log lines (its stack). */
function issues(lines) {
    const out = [];
    let keep = false;
    lines.forEach((l) => {
        const lv = levelOf(l);
        if (lv) keep = ISSUE.test(lv);
        if (keep) out.push(l);
    });
    return out;
}

/** A log line as shown: the time without the date (the date once when it changes) and its colour. */
function shown(lines, t) {
    const out = [];
    let day = '', under = null;
    lines.forEach((l) => {
        const m = LINE.exec(l);
        if (!m) { out.push({ text: '    ' + mask(l.trim()), color: under || t.dim }); return; }
        if (m[1] !== day) { day = m[1]; out.push({ text: '-- ' + day + ' (UTC)', color: t.dim }); }
        const lv = m[3];
        under = lv === 'FATAL' || lv === 'ERROR' || lv === 'SDK_ERROR' ? RED : lv === 'WARN' || lv === 'SDK_WARN' ? t.warn : null;
        out.push({ text: m[2] + ' ' + (lv === 'INFO' ? '' : lv + ' ') + mask(m[4]), color: under || t.text });
    });
    return out;
}

/** The process's own facts: who it runs as, Node, where its data is. */
function infoLines(o) {
    const out = [];
    const add = (k, f) => { let v; try { v = f(); } catch (e) { v = 'not known (' + (e && e.code || e && e.message || e) + ')'; } out.push(k + ': ' + v); };
    add('App', () => (o.app || '?') + ' ' + (o.version || ''));
    add('User', () => { const u = os.userInfo(); return u.username + ' (uid ' + u.uid + ', gid ' + u.gid + ')'; });
    add('Groups', () => (process.getgroups ? process.getgroups().join(', ') : 'not known here'));
    add('Node', () => process.version + ' on ' + process.platform + ' ' + process.arch);
    add('Process', () => 'pid ' + process.pid + ', running ' + Math.round(process.uptime()) + ' s, rss ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB');
    add('Head unit up', () => Math.round(os.uptime() / 60) + ' min');
    add('Folder', () => process.cwd());
    return out;
}

function taps(n, ms) {
    const N = n || 5, MS = ms || 3000;
    let at = [];
    return (now) => {
        const t = now === undefined ? Date.now() : now;
        at = at.filter((x) => t - x <= MS);
        at.push(t);
        if (at.length >= N) { at = []; return true; }
        return false;
    };
}

/** A line cut to the page's width with "..." (r.textWidth). */
function fitLine(r, s, w) {
    if (r.textWidth(s, SIZE) <= w) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (r.textWidth(s.slice(0, mid) + '...', SIZE) <= w) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo) + '...';
}

/**
 * The page: a row of buttons over the lines. pages: () => [{ name, lines(t, issuesOnly) -> [{ text, color }],
 * older() -> true when more was read, issues: bool (the filter applies) }]. o.qr(text, name) -> a sheet.
 */
function linesSheet(title, pages, o) {
    const st = { page: 0, issues: false, off: 0, focus: 0, controller: false, child: null, note: null };
    const cur = () => { const p = pages(); st.page = Math.max(0, Math.min(st.page, p.length - 1)); return p[st.page]; };
    let lastShown = [], perPage = 14;
    const buttons = () => {
        const p = cur(), list = [
            { id: 'page', label: p ? p.name : '-', w: 420, run: () => { st.page = (st.page + 1) % Math.max(1, pages().length); st.off = 0; st.note = null; } },
        ];
        if (p && p.issues) list.push({ id: 'issues', label: st.issues ? 'Issues only' : 'All lines', w: 200, run: () => { st.issues = !st.issues; st.off = 0; } });
        list.push({ id: 'up', label: 'Up', w: 120, run: () => scrollBy(perPage - 1) });
        list.push({ id: 'down', label: 'Down', w: 120, run: () => scrollBy(-(perPage - 1)) });
        if (p && p.older) list.push({ id: 'older', label: 'Older', w: 140, run: () => { if (!p.older()) st.note = 'That is the start of this log.'; } });
        if (o && o.qr) list.push({ id: 'qr', label: 'As QR', w: 140, run: () => { const c = o.qr(lastShown.map((x) => x.text).join('\n'), p ? p.name : title); if (c) st.child = c; } });
        list.push({ id: 'done', label: 'Done', w: 130, run: () => 'close' });
        return list;
    };
    const all = (t) => { const p = cur(); return p ? p.lines(t, st.issues) : []; };
    let total = 0;
    const scrollBy = (n) => { st.off = Math.max(0, Math.min(Math.max(0, total - perPage), st.off + n)); return null; };
    const child = (v) => {
        if (v && typeof v.then === 'function') return v.then(child);
        if (v === 'close') st.child = null;
        return null;
    };
    const sh = {
        title,
        draw(r, t) {
            if (st.child) return (st.child.draw(r, t) || []).map((q) => Object.assign({}, q, { act: () => child(q.act && q.act()) }));
            r.clear(t.bg);
            const targets = [], bs = buttons();
            st.focus = Math.min(st.focus, bs.length - 1);
            let x = 40;
            const by = TOP + 8;
            bs.forEach((b, i) => {
                pill(r, t, x, by, b.w, 46, b.label, st.controller && i === st.focus);
                targets.push({ x, y: by - 6, w: b.w, h: 58, act: () => { st.focus = i; return b.run(); } });
                x += b.w + 12;
            });
            const lines = all(t), y0 = TOP + 76, bottom = BOTTOM + (r.extra || 0) - 6;
            perPage = Math.max(1, Math.floor((bottom - y0) / LH));
            total = lines.length;
            st.off = Math.max(0, Math.min(st.off, Math.max(0, total - perPage)));
            // the newest at the bottom: off lines up from the end
            const end = total - st.off, from = Math.max(0, end - perPage);
            lastShown = lines.slice(from, end);
            if (st.note || !lastShown.length) r.text(st.note || 'Nothing here.', W - 40, by + 32, 20, t.dim, { align: 'right' });
            r.clip(0, y0 - 4, W, bottom - y0 + 8);
            lastShown.forEach((l, i) => r.text(fitLine(r, l.text, W - 100), 44, y0 + (i + 1) * LH - 7, SIZE, l.color || t.text));
            r.noclip();
            if (total > perPage) {
                const H = bottom - y0, bh = Math.max(30, H * perPage / total), top = y0 + (H - bh) * (from / Math.max(1, total - perPage));
                r.roundRect(W - 22, top, 6, bh, 3, withAlpha('#ffffff', 0.3));
            }
            return targets;
        },
        move(d) {
            if (st.child) return st.child.move(d);
            st.controller = true;
            st.focus = Math.max(0, Math.min(buttons().length - 1, st.focus + (d > 0 ? 1 : -1)));
            return null;
        },
        press() {
            if (st.child) return child(st.child.press());
            st.controller = true;
            return buttons()[st.focus].run() || null;
        },
        back() { if (st.child) return child(st.child.back()); return 'close'; },
        top() { return !st.child && st.focus === 0; },
        // a finger drags the lines (up: older)
        scroll(dy) { st.acc = (st.acc || 0) + dy; const n = Math.trunc(st.acc / LH); if (n) { st.acc -= n * LH; scrollBy(-n); } },
        release() { st.acc = 0; },
        /** For tests: the lines shown now as text, and the state. */
        shownText() { return lastShown.map((l) => l.text); },
        state: st,
    };
    return sh;
}

/** A log's page: its lines read in 64 KB windows from the end, Older reads the window before. */
function logPage(g) {
    if (!g.file) return { name: g.app, issues: false, lines: (t) => [{ text: g.app + ': not readable here (' + g.why + ')', color: t.warn }, { text: 'Folder: ' + (g.dir || '?'), color: t.dim }] };
    let raw = null, start = null, err = null;
    const load = () => { try { const w = readWindow(g.file); raw = w.lines; start = w.start; err = null; } catch (e) { raw = []; start = 0; err = e && e.code || String(e); } };
    return {
        name: g.app, issues: true,
        lines(t, only) {
            if (raw === null) load();
            if (err) return [{ text: g.app + ': ' + err, color: t.warn }];
            return shown(only ? issues(raw) : raw, t);
        },
        older() {
            if (raw === null) load();
            if (!start) return false;
            try {
                const w = readWindow(g.file, start);
                raw = w.lines.concat(raw);
                if (raw.length > MAX_LINES) raw = raw.slice(raw.length - MAX_LINES);
                start = w.start;
                return true;
            } catch (e) { err = e && e.code || String(e); return false; }
        },
    };
}

function qrOf(o) {
    return (text, name) => require('./qrlog').qrLogSheet({ text: () => text, plain: true, app: name, version: '', title: 'As QR: ' + name,
        help: ['The lines shown on the page, as plain', 'text: a phone camera reads them as they are.'] });
}

function logViewSheet(o) {
    let pages = null;
    const list = () => {
        if (!pages) {
            let logs = [];
            try { logs = o.logs() || []; } catch (e) { logs = [{ app: 'logs', why: e && e.message || String(e) }]; }
            pages = logs.map(logPage);
            pages.push({ name: 'Info', issues: false, lines: (t) => infoLines(o).map((s) => ({ text: s, color: t.text })) });
        }
        return pages;
    };
    return linesSheet('Log viewer', list, { qr: qrOf(o) });
}

function supportSheet(o) {
    const support = require('./support');
    const pages = [
        { name: 'Raw replies', issues: false, lines: (t) => {
            const now = support.now(), rows = support.list();
            if (!rows.length) return [{ text: 'No reply from the car yet.', color: t.dim }];
            return rows.map((x) => ({ text: support.age(now - x.at) + '   ' + x.key + ' = ' + mask(support.rawText(x.raw)), color: now - x.at > 10000 ? t.dim : t.text }));
        } },
        { name: 'Renderer', issues: false, lines: (t) => { let ls; try { ls = o.renderer ? o.renderer() : []; } catch (e) { ls = ['not known: ' + (e && e.message || e)]; } return ls.map((s) => ({ text: s, color: t.text })); } },
        { name: 'Info', issues: false, lines: (t) => infoLines(o).map((s) => ({ text: s, color: t.text })) },
    ];
    return linesSheet('Support', () => pages, { qr: qrOf(o) });
}

module.exports = { logViewSheet, supportSheet, linesSheet, readWindow, issues, shown, infoLines, taps, levelOf, WINDOW };

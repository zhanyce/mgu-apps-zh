// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Self check (T497, I431): twelve rows a person can photograph and send instead of logging in over SSH. Each row is
 * ok, a warning, failed, or "not checked" with why. Shown on screen only, never sent by itself.
 *
 * Read only. The internet rows (name lookup, a secure connection to our own pages) ask only when the user taps Check,
 * the same one host as Describe faults, nothing about the car; every other row reads what Health already has or one
 * small file. The whole check ends within DEADLINE_MS: a probe still waiting then is "not checked: no answer in time".
 *
 *   const facts = await gather(probes, { deadlineMs })   probes: { name: () => value or a promise }
 *   rows(facts, now)                                     [{ key, name, state: ok|warm|bad|not, text }]
 */
const DEADLINE_MS = 8000, NET_MS = 3500;
const NOT = 'not';

/** Runs every probe at once; each settles to { ok, value } or { ok: false, error } by the deadline. */
function gather(probes, o) {
    const opt = o || {}, ms = opt.deadlineMs || DEADLINE_MS, keys = Object.keys(probes || {});
    const one = (k) => new Promise((resolve) => {
        let done = false;
        const end = (r) => { if (done) return; done = true; clearTimeout(t); resolve(r); };
        const t = setTimeout(() => end({ ok: false, late: true }), ms);
        try { Promise.resolve(probes[k]()).then((v) => end({ ok: true, value: v }), (e) => end({ ok: false, error: e })); } catch (e) { end({ ok: false, error: e }); }
    });
    return Promise.all(keys.map(one)).then((rs) => { const out = {}; keys.forEach((k, i) => { out[k] = rs[i]; }); return out; });
}

const why = (r) => (!r ? 'not asked' : r.late ? 'no answer in time' : String((r.error && (r.error.message || r.error.code)) || r.error || 'failed'));
const val = (r) => (r && r.ok ? r.value : undefined);
const ago = (ms) => (ms < 90000 ? Math.max(0, Math.round(ms / 1000)) + ' s ago' : ms < 2 * 3600000 ? Math.round(ms / 60000) + ' min ago' : Math.round(ms / 3600000) + ' h ago');
const mb = (n) => (n >= 1024 ? (n / 1024).toFixed(1) + ' GB' : Math.round(n) + ' MB');
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const RENDER = { auto: 'Garage GPU', garage: 'Garage GPU', store: 'Store GPU', software: 'Software' };

/**
 * The rows from what gather() found. facts (each a gather result): lease { dns, own } or null, dns (an address), tls
 * (true: our pages answered), clock { now, floor }, link (true: the diagnostic link is open), units (how many answered
 * the last scan, null before one), signals (ms since the car last sent a value, null: none yet), saved (ms since
 * health.json was written, null: never), dataBytes, storage { life, eol }, freeMb, renderer { kind, drawnMs }.
 */
function rows(f, now) {
    const F = f || {}, out = [];
    const add = (key, name, state, text) => out.push({ key: key, name: name, state: state, text: text });
    // 1 to 4: the internet, as Describe faults needs it
    const lease = F.lease;
    if (!lease || !lease.ok) add('uplink', 'Internet uplink', NOT, 'not checked: ' + why(lease));
    else if (!lease.value) add('uplink', 'Internet uplink', 'warm', 'no lease: offline, or the MGU Store uplink is not installed');
    else add('uplink', 'Internet uplink', lease.value.own ? 'ok' : 'warm', (lease.value.own ? 'online' : 'online, but Health\'s own lease is not there yet') + ', DNS ' + lease.value.dns.slice(0, 2).join(', '));
    const online = !!val(lease);
    if (!online) add('dns', 'Name lookup', NOT, 'not checked: offline');
    else if (!F.dns || !F.dns.ok) add('dns', 'Name lookup', 'bad', 'failed: ' + why(F.dns));
    else add('dns', 'Name lookup', 'ok', 'our pages found at ' + F.dns.value);
    if (!online) add('tls', 'Secure connection', NOT, 'not checked: offline');
    else if (!F.dns || !F.dns.ok) add('tls', 'Secure connection', NOT, 'not checked: the name lookup failed');
    else if (!F.tls || !F.tls.ok) add('tls', 'Secure connection', 'bad', 'failed: ' + why(F.tls));
    else add('tls', 'Secure connection', 'ok', 'our pages answered and their certificate checked');
    const c = val(F.clock);
    if (!c) add('clock', 'Clock', NOT, 'not checked: ' + why(F.clock));
    else if (c.now < c.floor) add('clock', 'Clock', 'warm', 'behind: it says ' + new Date(c.now).toISOString().slice(0, 10) + ', a secure connection may fail');
    else add('clock', 'Clock', 'ok', new Date(c.now).toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
    // 5 to 7: the car
    const link = val(F.link);
    if (F.link == null || !F.link.ok) add('link', 'Diagnostic link', NOT, 'not checked: ' + why(F.link));
    else add('link', 'Diagnostic link', link ? 'ok' : 'warm', link ? 'open' : 'not open: is the car awake?');
    const u = val(F.units);
    if (F.units == null || !F.units.ok) add('units', 'Control units', NOT, 'not checked: ' + why(F.units));
    else if (u == null) add('units', 'Control units', NOT, 'not checked: no scan yet, open the Faults page');
    else add('units', 'Control units', u > 0 ? 'ok' : 'bad', u > 0 ? u + ' answered the last scan' : 'none answered the last scan');
    const sg = val(F.signals);
    if (F.signals == null || !F.signals.ok) add('signals', 'Car signals', NOT, 'not checked: ' + why(F.signals));
    else if (sg == null) add('signals', 'Car signals', 'warm', 'none yet since Health started');
    else add('signals', 'Car signals', sg < 30000 ? 'ok' : 'warm', 'last value ' + ago(sg));
    // 8 to 12: the head unit
    const sv = val(F.saved);
    if (F.saved == null || !F.saved.ok) add('saved', 'Saved data', NOT, 'not checked: ' + why(F.saved));
    else if (sv == null) add('saved', 'Saved data', 'warm', 'not written yet');
    else add('saved', 'Saved data', 'ok', 'health.json written ' + ago(sv));
    const db = val(F.dataBytes);
    if (F.dataBytes == null || !F.dataBytes.ok || db == null) add('data', 'Data folder', NOT, 'not checked: ' + why(F.dataBytes));
    else add('data', 'Data folder', db > 50 * 1048576 ? 'warm' : 'ok', kb(db) + ' kept by Health');
    const st = val(F.storage);
    if (!st || (st.life == null && st.eol == null)) add('storage', 'Storage wear', NOT, 'not checked: this head unit does not let an app read it');
    else {
        const bad = st.eol === 3 || st.life >= 10, warm = st.eol === 2 || st.life >= 8;
        add('storage', 'Storage wear', bad ? 'bad' : warm ? 'warm' : 'ok', (st.life != null ? (st.life === 11 ? 'past its rated life' : (st.life - 1) * 10 + ' to ' + st.life * 10 + ' % used') : 'life not given') + (st.eol != null ? ', spare blocks ' + ['', 'normal', 'running low', 'almost used up'][st.eol] : ''));
    }
    const fm = val(F.freeMb);
    if (fm == null) add('memory', 'Free memory', NOT, 'not checked: ' + (F.freeMb && F.freeMb.ok ? 'this head unit does not let an app read it' : why(F.freeMb)));
    else add('memory', 'Free memory', fm < 300 ? 'bad' : fm < 600 ? 'warm' : 'ok', mb(fm) + ' available');
    const r = val(F.renderer);
    if (!r) add('renderer', 'Screen', NOT, 'not checked: ' + why(F.renderer));
    else add('renderer', 'Screen', r.drawnMs != null && r.drawnMs < 10000 ? 'ok' : 'warm', (RENDER[r.kind] || String(r.kind || 'Garage GPU')) + (r.drawnMs != null ? ', last frame ' + ago(r.drawnMs) : ', no frame drawn yet'));
    return out;
}

/** One line per row for the log, so a check also reaches a Send a report. */
const logLine = (rs) => rs.map((r) => r.name + ' ' + (r.state === NOT ? '-' : r.state === 'ok' ? 'ok' : r.state === 'warm' ? 'warn' : 'FAIL')).join(', ');

module.exports = { gather, rows, logLine, DEADLINE_MS, NET_MS };

'use strict';
/**
 * qm_checkin.js - the anonymous install count (setting statsShare, on; Settings, System). Once a day, when the car
 * has internet (the Store's uplink), QM tells Queensland Motorsport's counter that one more car runs it today.
 *
 * What one report holds, and nothing else: the app's version, iDrive 7 or 8, whether it is this install's first
 * report ever and its first this month. No id of any kind (no car, head unit, VIN, install number), no location, no
 * settings, no data from the car. The counter (tools/qm-stats-worker) keeps only totals per day and month: cars
 * today (one report a car a day), new installs (first reports), cars this month (first reports this month), per
 * version and per iDrive generation. Off: nothing is sent.
 *
 * Nothing is sent until STATS_URL is set (the counter deployed). One HTTPS POST, 10 s limit, tried again an hour
 * later when it fails; nothing else in the app depends on it.
 *
 *   require('./qm_checkin').start({ dataDir, settings, log, version, hmi: () => 'ID8' })
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const url = require('url');
const QMSave = require('./qm_save');      // files kept whole through a power cut

const STATS_URL = process.env.QM_STATS_URL || '';    // e.g. https://qm-stats.<account>.workers.dev/report (set once deployed)
const DAY = 24 * 3600 * 1000, RETRY = 3600 * 1000;

function today(t) { return new Date(t).toISOString().slice(0, 10); }

function post(target, body, cb) {
    let done = false;
    const end = (ok) => { if (!done) { done = true; cb(ok); } };
    try {
        const u = url.parse(target), data = JSON.stringify(body);
        const req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.path, method: 'POST', timeout: 10000,
            headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
            res.resume(); end(res.statusCode >= 200 && res.statusCode < 300);
        });
        req.on('timeout', () => { req.abort(); end(false); });
        req.on('error', () => end(false));
        req.end(data);
    } catch (e) { end(false); }
}

function start(o) {
    const file = path.join(o.dataDir || '.', 'checkin.json');
    let st = {};
    try { st = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { /* first run */ }
    const save = () => { try { QMSave.write(file, JSON.stringify(st)); } catch (e) { /* read-only: try again next start */ } };
    let timer = null;
    const tick = () => {
        timer = null;
        const now = Date.now(), day = today(now);
        if (!STATS_URL || o.settings.get('statsShare') === 'off') { st.pending = false; return later(DAY); }
        if (st.day === day) return later(DAY);
        const first = !st.sent, firstMonth = st.month !== day.slice(0, 7);
        const body = { app: 'qm_motorsport', v: o.version, hmi: (o.hmi && o.hmi()) || '?', first, firstMonth };
        post(STATS_URL, body, (ok) => {
            if (ok) { st.sent = true; st.day = day; st.month = day.slice(0, 7); save(); o.log.info('stats: counted for ' + day); later(DAY); }
            else later(RETRY);
        });
    };
    const later = (ms) => { if (timer) clearTimeout(timer); timer = setTimeout(tick, Math.min(ms, RETRY)); if (timer.unref) timer.unref(); };
    // a while after the start (the uplink comes up after the app), then hourly looks (one report a day)
    timer = setTimeout(tick, 120000); if (timer.unref) timer.unref();
    if (o.settings.onChange) o.settings.onChange((k, v) => { if (k === 'statsShare' && v === 'off') o.log.info('stats: off, nothing sent'); });
    return { stop() { if (timer) clearTimeout(timer); }, enabled: () => !!STATS_URL && o.settings.get('statsShare') !== 'off' };
}

module.exports = { start, STATS_URL };

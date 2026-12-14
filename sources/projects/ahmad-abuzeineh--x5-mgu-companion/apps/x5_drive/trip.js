'use strict';

const fs = require('fs');
const path = require('path');

const IDLE_MS = 10 * 60 * 1000;
const MAX_SAMPLE_GAP_MS = 2500;
const MAX_RECENT = 10;

function number(value) {
    return typeof value === 'number' && isFinite(value);
}

class Journey {
    constructor(dataDir, log, clock) {
        this.file = dataDir ? path.join(dataDir, 'journey.json') : null;
        this.log = log || { warn: function () {} };
        this.now = clock || function () { return Date.now(); };
        this.data = { schema: 1, current: null, recent: [], soc: null, socAt: 0 };
        this.lastSampleAt = 0;
        this.lastSpeedKmh = null;
        this.lastSaveAt = 0;
        this._load();
        const current = this.data.current;
        if (current && this.now() - current.lastMoveAt >= IDLE_MS) this._finish(this.now());
    }

    _load() {
        if (!this.file) return;
        try {
            const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            if (saved && saved.schema === 1) {
                this.data.current = saved.current || null;
                this.data.recent = Array.isArray(saved.recent) ? saved.recent.slice(0, MAX_RECENT) : [];
                this.data.soc = number(saved.soc) && saved.soc >= 0 && saved.soc <= 100 ? saved.soc : null;
                this.data.socAt = number(saved.socAt) ? saved.socAt : 0;
            }
        } catch (e) { /* first run, or an interrupted older write */ }
    }

    _save(force) {
        if (!this.file) return;
        const now = this.now();
        if (!force && now - this.lastSaveAt < 30000) return;
        const temp = this.file + '.' + process.pid + '.tmp';
        try {
            fs.writeFileSync(temp, JSON.stringify(this.data));
            fs.renameSync(temp, this.file);
            this.lastSaveAt = now;
        } catch (e) {
            try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (ignore) {}
            this.log.warn('trip save: ' + (e && e.message || e));
        }
    }

    _start(now, speedKmh) {
        const socFresh = number(this.data.soc) && now - this.data.socAt <= 120000;
        this.data.current = {
            startedAt: now,
            lastMoveAt: now,
            distanceKm: 0,
            movingSec: 0,
            maxSpeedKmh: speedKmh,
            socStart: socFresh ? this.data.soc : null,
            socEnd: socFresh ? this.data.soc : null
        };
        this.lastSampleAt = 0;
        this.lastSpeedKmh = null;
        this._save(true);
    }

    _finish(now) {
        const current = this.data.current;
        if (!current) return;
        if (current.distanceKm > 0 || current.movingSec > 0) {
            this.data.recent.unshift({
                startedAt: current.startedAt,
                finishedAt: now,
                distanceKm: current.distanceKm,
                movingSec: current.movingSec,
                maxSpeedKmh: current.maxSpeedKmh,
                socStart: current.socStart,
                socEnd: current.socEnd
            });
            this.data.recent = this.data.recent.slice(0, MAX_RECENT);
        }
        this.data.current = null;
        this.lastSampleAt = 0;
        this.lastSpeedKmh = null;
        this._save(true);
    }

    sample(speedKmh, at, demo) {
        if (demo || !number(speedKmh) || speedKmh < 0 || speedKmh > 400) return;
        const now = number(at) ? at : this.now();
        this.tick(now);
        if (!this.data.current && speedKmh >= 3) this._start(now, speedKmh);
        const current = this.data.current;
        if (!current) {
            this.lastSampleAt = 0;
            this.lastSpeedKmh = null;
            return;
        }

        if (this.lastSampleAt && this.lastSpeedKmh !== null) {
            const dtMs = now - this.lastSampleAt;
            if (dtMs > 0 && dtMs <= MAX_SAMPLE_GAP_MS) {
                const dt = dtMs / 1000;
                const averageSpeed = (this.lastSpeedKmh + speedKmh) / 2;
                current.distanceKm += averageSpeed * dt / 3600;
                if (averageSpeed >= 3) current.movingSec += dt;
            }
        }
        if (speedKmh >= 3) current.lastMoveAt = now;
        current.maxSpeedKmh = Math.max(current.maxSpeedKmh, speedKmh);
        if (number(this.data.soc) && now - this.data.socAt <= 120000) {
            if (current.socStart === null) current.socStart = this.data.soc;
            current.socEnd = this.data.soc;
        }
        this.lastSampleAt = now;
        this.lastSpeedKmh = speedKmh;
        this._save(false);
    }

    setSoc(percent, at) {
        if (!number(percent) || percent < 0 || percent > 100) return false;
        const now = number(at) ? at : this.now();
        this.data.soc = percent;
        this.data.socAt = now;
        if (this.data.current) {
            if (this.data.current.socStart === null) this.data.current.socStart = percent;
            this.data.current.socEnd = percent;
        }
        this._save(false);
        return true;
    }

    tick(now) {
        const current = this.data.current;
        const t = number(now) ? now : this.now();
        if (current && t - current.lastMoveAt >= IDLE_MS) this._finish(t);
    }

    snapshot(now) {
        const t = number(now) ? now : this.now();
        return {
            current: this.data.current ? Object.assign({}, this.data.current) : null,
            recent: this.data.recent.map(function (trip) { return Object.assign({}, trip); }),
            soc: this.data.soc,
            socAgeSec: this.data.socAt ? Math.max(0, Math.round((t - this.data.socAt) / 1000)) : null
        };
    }
}

module.exports = { Journey: Journey, IDLE_MS: IDLE_MS, MAX_SAMPLE_GAP_MS: MAX_SAMPLE_GAP_MS };

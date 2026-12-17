// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * carmap.js: what Lights takes from the car's own fields, in one place so each is tested against a known value (F230).
 * A no value code (SIGNAL_UNBEFUELLT, SIGNAL_UNGUELTIG and the like) is never a value, and a field never sent is null
 * or nothing, never 0.
 *
 *   noValue(x)              true for nothing sent, '' or a SIGNAL_ code
 *   flasherOn(v)            Vehicle2 statusLightStatus: the high beam flasher pulled
 *   openDoors(v, keys)      DoorsWindowsRoofMirrors CentralLockingSystemAndPanelStatus: the keys (of keys) open now
 *   fesRaw(v)               FES statusFESVehicleDynamicSwitchHMI: the drive mode as sent, or null
 *   ambientText(hue, v)     ComfortFunctionIuK statusAmbientLightInteriorColour: 'hue N', 'colour N of the car menu' or null
 *
 * And the pause after "not supported" (F277): a unit that says it has no such identifier (7F 22 11, 12 or 31) is not
 * asked for it again for PAUSE_MS, so a car without it is not asked every pass. No answer or busy is no proof.
 *   const ns = new NoSuch(now);  ns.skip(addr, did) -> true while paused;  ns.heard(addr, did, reply);  ns.list()
 */
const PAUSE_MS = 30 * 60 * 1000;
const NONE_NRC = [0x11, 0x12, 0x31];

const noValue = (x) => x === undefined || x === null || x === '' || /^SIGNAL_/.test(String(x));

function flasherOn(v) {
    const x = v && v.statusMainBeam_headlightFlasher, y = x && typeof x === 'object' ? (x.name !== undefined ? x.name : x.value) : x;
    return y === 1 || y === 'EIN' || y === true;
}

function openDoors(v, keys) {
    if (!v || typeof v !== 'object') return [];
    return keys.filter((k) => v[k] === 1 || /_OFFEN$/.test(String(v[k])));
}

function fesRaw(v) {
    const raw = v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v;
    return noValue(raw) ? null : raw;
}

function ambientText(hue, v) {
    if (typeof hue === 'number' && isFinite(hue)) return 'hue ' + hue;
    const m = /(\d+)$/.exec(String((v && v.statusMenuAmbientePanoramicRoofInteriorLighting) || ''));
    return m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? 'colour ' + Number(m[1]) + ' of the car menu' : null;
}

class NoSuch {
    constructor(now, ms) { this.now = now || Date.now; this.ms = ms || PAUSE_MS; this.until = {}; }
    key(addr, did) { return addr + ':' + did; }
    skip(addr, did) {
        const k = this.key(addr, did), t = this.until[k];
        if (t === undefined) return false;
        if (this.now() < t) return true;
        delete this.until[k];
        return false;
    }
    heard(addr, did, r) {
        const k = this.key(addr, did);
        if (r && r[0] === 0x7F && r[1] === 0x22 && NONE_NRC.indexOf(r[2]) >= 0) this.until[k] = this.now() + this.ms;
        else if (r && r[0] === 0x62) delete this.until[k];
    }
    list() {
        const hx = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
        return Object.keys(this.until).filter((k) => this.now() < this.until[k]).map((k) => { const p = k.split(':').map(Number); return hx(p[0], 2) + ' 22 ' + hx(p[1], 4); });
    }
}

module.exports = { PAUSE_MS, NONE_NRC, noValue, flasherOn, openDoors, fesRaw, ambientText, NoSuch };

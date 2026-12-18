// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Health: the logic, with no screen and no car in it, so the tests run it with plain node.
 *
 *   faults      the replies of 19 02 / 19 17 (UDS) and 0A (OBD permanent faults) taken apart, grouped by unit
 *   history     every scan kept as events per fault: first seen, seen again, gone by itself, cleared
 *   score       0 to 100 from six checks (faults, 12 V, oil, service, tyres, Check Control)
 *   battery     the verdict on the resting voltage
 *   service     the car's CBS list (KombiInterface_2 cbsDataServiceList) as items with what is left
 *   tyres       a slow leak from the daily cold pressures
 *   readiness   OBD 01 PID 01 / 41 (SAE J1979): the engine light and the emission monitors, ready or not
 *   clear       which units the Clear faults dialog ticks, and its engine unit warning
 *   report      the plain-text report the Share page puts in a QR code
 *
 * Node 8: no optional chaining, no ??, no object spread.
 */

function need(local, repo) {
    try { return require(local); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require(repo); }
}
const E = need('./garage_engine', '../../lib/engine');
const CT = need('./garage_time', '../../lib/cartime');   // the car's time (the head unit keeps UTC)
const UN = need('./garage_units', '../../lib/units');    // the shared Units setting (T52)
const variantLine = require('./variant').line;          // the head unit and cluster variant line (I146)
const storageLine = require('./storage').line;          // the head unit storage wear line (I459)
const DAY = 86400000, WEEK = 7 * DAY;

/* ---------- control units ---------- */

/** The units people know, by diagnostic address: short plain name and the unit's own letters. */
const UNITS = {
    0x01: ['Airbag', 'ACSM'], 0x10: ['Gateway', 'BDC'], 0x12: ['Engine', 'DME'], 0x13: ['Engine 2', 'DME2'],
    0x18: ['Gearbox', 'EGS'], 0x1D: ['Fuel tank', 'TFM'], 0x29: ['Brakes', 'DSC'], 0x30: ['Steering', 'EPS'],
    0x38: ['xDrive', 'VTG'], 0x40: ['Body', 'BDC'], 0x43: ['Lights', 'FLE'], 0x44: ['Lights', 'FLE'],
    0x56: ['Roof', 'FZD'], 0x5D: ['Camera', 'KAFAS'], 0x60: ['Cluster', 'KOMBI'], 0x61: ['Telematics', 'ATM'],
    0x63: ['Head unit', 'HU'], 0x64: ['Parking', 'PDC'], 0x6D: ['Seats', 'SM'], 0x76: ['Dampers', 'VDP'],
    0x78: ['Climate', 'IHKA'], 0x2C: ['Park sensors', 'USS'], 0x21: ['Front radar', 'FRR'],
};
const hex2 = (n) => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();
/** "Engine (DME)", or "Unit 0x5A" for one we do not name. */
function unitName(addr) {
    const u = UNITS[addr];
    return u ? u[0] + ' (' + u[1] + ')' : 'Unit 0x' + hex2(addr);
}

/*
 * What a fault costs the score (owner, 2026-11-26: "mora da se zna kakva greska utice na score i koliko"). A fault in a
 * unit the car drives, brakes, steers or protects with counts whole; one in a body or comfort unit a quarter; one in
 * the cluster, head unit or telematics nothing, because those hold the faults that retrofits and coding leave
 * (a coded M cluster, a swapped head unit) and none of them changes how the car runs. A bus message fault (code
 * starting C, D or E, BMW's network range) counts a quarter of its unit's share (unsure: the range is from fault lists
 * read on cars, not from a spec). Info memory never counts.
 */
const UNIT_WEIGHT = {
    0x01: 1, 0x12: 1, 0x13: 1, 0x18: 1, 0x1D: 1, 0x29: 1, 0x30: 1, 0x38: 1, 0x76: 1,
    0x60: 0, 0x61: 0, 0x63: 0,
};
const FAULT_BASE = { active: 15, perm: 10, stored: 4 };
/** { cost, kind ('active', 'perm', 'stored', 'info'), why } for one fault: what it takes off the score. */
function faultCost(d) {
    if (!d || d.mem === 'info') return { cost: 0, kind: 'info', why: 'info memory, not a fault' };
    const kind = d.mem === 'perm' ? 'perm' : (d.status & 1) ? 'active' : 'stored';
    let w = d.addr in UNIT_WEIGHT ? UNIT_WEIGHT[d.addr] : 0.25, why = w === 1 ? 'a unit the car drives with' : w === 0
        ? 'display or infotainment unit, coding and retrofit faults live here' : 'body or comfort unit';
    if (w > 0 && /^[CDE]/i.test(String(d.code || ''))) { w *= 0.25; why = 'a missing bus message'; }
    return { cost: FAULT_BASE[kind] * w, kind: kind, why: why };
}

/* ---------- fault replies ---------- */

const hex6 = (n) => ('000000' + (n >>> 0).toString(16).toUpperCase()).slice(-6);

/**
 * A 19 xx reply (59 <sub> <mask> [code(3) status(1)]...) as faults of memory `mem` ('fault' or 'info').
 * params: the request bytes after 19 ([0x02, mask] or [0x17, mask, 0x01]); the records start after them and the
 * availability mask. Returns { ok, nrc, dtcs: [{ code, status, mem }] }.
 */
function parseDtcReply(uds, params, mem) {
    const out = { ok: false, nrc: null, dtcs: [] };
    if (!uds || !uds.length) return out;
    if (uds[0] === 0x7F) { out.nrc = uds[2] === undefined ? null : uds[2]; return out; }
    if (uds[0] !== 0x59 || uds[1] !== params[0]) return out;
    out.ok = true;
    // the unit's availability mask: a status bit it does not support means nothing (ISO 14229), so it is dropped before
    // anything reads the status; 0 or no mask at all is read as not given and the status kept as sent
    const avail = uds.length > params.length && uds[params.length] ? uds[params.length] : 0xFF;
    for (let i = 1 + params.length; i + 4 <= uds.length; i += 4) {
        const status = uds[i + 3] & avail;
        // only what was asked for: a unit that ignores the mask lists every code it knows, most of them no fault (status 40, 50)
        if (!(status & params[1])) continue;
        out.dtcs.push({ code: hex6((uds[i] << 16) | (uds[i + 1] << 8) | uds[i + 2]), status: status, mem: mem || 'fault' });
    }
    return out;
}

/**
 * The Check Control messages the cluster lists (KombiIF statusMenuCCMessage, up to three numbers), for cars whose head
 * unit does not offer CheckControlMaster. 0 and 65534 are empty places, 65535 no value: null when nothing could be read.
 */
function ccListed(msg) {
    const all = [1, 2, 3].map((i) => msg && msg['numberCheckControlMessage' + i]).filter((n) => typeof n === 'number' && n >= 0 && n < 65535);
    return all.length ? all.filter((n, i) => n > 0 && n < 65534 && all.indexOf(n) === i) : null;
}
const CC_STAYS_MS = 20000;      // a hint ("press the brake to start") is listed for some 10 s and is no warning
/** The listed messages that stayed; since: Map(number -> when it was first listed), kept up to date here. */
function ccStayed(ids, since, now) {
    Array.from(since.keys()).forEach((k) => { if (ids.indexOf(k) < 0) since.delete(k); });
    ids.forEach((k) => { if (!since.has(k)) since.set(k, now); });
    return ids.filter((k) => now - since.get(k) >= CC_STAYS_MS);
}
/** Is a message matching `re` on? null (no word) while one that is on has no name yet, so it is never called fine unread. */
function ccSays(on, names, re) {
    if (on.some((k) => re.test(names.get(k) || ''))) return true;
    return on.some((k) => !names.get(k)) ? null : false;
}

/**
 * The VIN in a 22 F190 reply (62 F1 90 + 17 bytes), or null. Only 17 of A-Z and 0-9 without I, O and Q count: a
 * reply padded, cut short or with other bytes in it is no VIN, never one with the odd bytes left out (I271).
 */
function vinOf(r) {
    if (!r || r[0] !== 0x62 || r[1] !== 0xF1 || r[2] !== 0x90 || r.length < 20) return null;
    const v = String.fromCharCode.apply(null, Array.from(r.slice(3, 20)));
    return /^[A-HJ-NPR-Z0-9]{17}$/.test(v) ? v : null;
}
/**
 * The car's VIN from the engine unit (0x12) and the body unit (0x40), each a vinOf result or null (I271). Both the
 * same, or only one answered: that VIN. Both answered and they differ (a unit from another car): no VIN, and the two
 * kept as mismatch, so nothing is remembered under the wrong car.
 */
function vinPick(engine, body) {
    if (engine && body && engine !== body) return { vin: null, mismatch: [engine, body] };
    return { vin: engine || body || null, mismatch: null };
}

/** OBD mode 0A (permanent emission faults): 4A <count> [hi lo]... as P0420 style codes. */
function parsePermanent(uds) {
    const out = { ok: false, dtcs: [] };
    if (!uds || uds[0] !== 0x4A) return out;
    out.ok = true;
    // CAN replies carry the count first; a reply without it (old style) has an even number of bytes after 4A
    const hasCount = uds.length >= 2 && (uds.length - 2) === uds[1] * 2;
    for (let i = hasCount ? 2 : 1; i + 2 <= uds.length; i += 2) {
        const a = uds[i], b = uds[i + 1];
        if (!a && !b) continue;
        const code = 'PCBU'[a >> 6] + ((a >> 4) & 3) + hex2(a & 0x0F).slice(1) + hex2(b);
        out.dtcs.push({ code: code, status: 0x08, mem: 'perm' });
    }
    return out;
}

/** The status byte (ISO 14229) in one word: active (failing now), stored, pending, or history. */
function faultState(status) {
    if (status & 0x01) return 'active';
    if (status & 0x08) return 'stored';
    if (status & 0x04) return 'pending';
    return 'history';
}

/** The eight status bits in words, for the details. */
const STATUS_BITS = [
    'Failing at this moment', 'Failed during this drive', 'Pending, not yet confirmed', 'Confirmed and stored',
    'Not tested since cleared', 'Failed since cleared', 'Not tested this drive', 'Asks for a warning light',
];
/** own: the unit's own words for the bits (faults/<unit>.json _status, T288): the same bit reads differently on two units. */
const statusWords = (b, own) => STATUS_BITS.map((s, i) => (own && typeof own[i] === 'string' && own[i] ? own[i] : s)).filter((s, i) => b & (1 << i));

/**
 * One freeze frame field of a record (T288): { name, value, text }. value = raw x mul / div + add, raw the field's
 * bytes big endian, unsigned; null when the record is too short or the form cannot say it (its raw bytes then shown).
 */
function frameField(f, data) {
    const d = data || [], hex = (a) => a.map((b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join(' ');
    const bytes = d.slice(f.at, f.at + f.len);
    if (bytes.length < f.len) return { name: f.name, value: null, text: '--' };
    if (f.mul == null || f.div == null || f.add == null || !f.div) return { name: f.name, value: null, text: hex(bytes) };
    const raw = bytes.reduce((a, b) => a * 256 + b, 0), v = raw * f.mul / f.div + f.add;
    const r = Math.round(v * 100) / 100;
    return { name: f.name, value: r, text: String(r) + (f.unit ? ' ' + f.unit : '') };
}

/**
 * What an identifier we have no name for is, by its range in ISO 14229-1 (annex C, T290): { text, own }. own: in a
 * range the car maker or the supplier fills as they like, so only BMW's own tables could say more.
 */
const DID_RANGES = [
    [0x0000, 0x00FF, 'reserved by ISO'], [0x0100, 0xA5FF, 'BMW\'s own', 1], [0xA600, 0xA7FF, 'for the law'],
    [0xA800, 0xACFF, 'BMW\'s own', 1], [0xAD00, 0xAFFF, 'for the law'], [0xB000, 0xB1FF, 'BMW\'s own', 1],
    [0xB200, 0xBFFF, 'for the law'], [0xC000, 0xC2FF, 'BMW\'s own', 1], [0xC300, 0xCEFF, 'for the law'],
    [0xCF00, 0xEFFF, 'BMW\'s own', 1], [0xF000, 0xF00F, 'trailer network'], [0xF010, 0xF0FF, 'BMW\'s own', 1],
    [0xF100, 0xF17F, 'BMW\'s identification', 1], [0xF180, 0xF19F, 'identification'], [0xF1A0, 0xF1EF, 'BMW\'s identification', 1],
    [0xF1F0, 0xF1FF, 'supplier\'s identification', 1], [0xF200, 0xF2FF, 'periodic data'], [0xF300, 0xF3FF, 'defined while running'],
    [0xF400, 0xF4FF, 'OBD PID'], [0xF500, 0xF5FF, 'OBD data'], [0xF600, 0xF6FF, 'OBD monitor'], [0xF700, 0xF7FF, 'OBD data'],
    [0xF800, 0xF8FF, 'OBD info type'], [0xF900, 0xF9FF, 'tachograph'], [0xFA00, 0xFA0F, 'airbag deployment'],
    [0xFA10, 0xFAFF, 'safety systems'], [0xFB00, 0xFCFF, 'reserved by ISO'], [0xFD00, 0xFEFF, 'supplier\'s own', 1],
    [0xFF00, 0xFF00, 'UDS version'], [0xFF01, 0xFFFF, 'reserved by ISO'],
];
function didRange(did) {
    if (typeof did !== 'number' || did < 0 || did > 0xFFFF) return null;
    const r = DID_RANGES.filter((x) => did >= x[0] && did <= x[1])[0];
    const hx = ('0' + (did & 0xFF).toString(16).toUpperCase()).slice(-2);
    // an OBD identifier names its PID, monitor or info type in the low byte, as a scan tool shows it
    const text = r[2] === 'OBD PID' || r[2] === 'OBD monitor' || r[2] === 'OBD info type' ? r[2] + ' ' + hx : r[2];
    return { text: text, own: !!r[3] };
}

/**
 * A fault's details as the unit kept them (diaglink.js readContext) in rows for the freeze frame block: { rows, wide }.
 * One record with values: its id and its bytes two by two (two columns). More records, or one that was refused or
 * not answered: one line each (wide), its id and its first bytes, a refusal with its code, silence as no answer (I414).
 * frames: the unit's freeze frame fields by identifier (T288); one record on a known identifier shows its fields by
 * name and value instead of its bytes.
 */
function contextRows(c, frames) {
    const hex = (a) => a.map((b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join(' ');
    const id4 = (n) => ('000' + n.toString(16).toUpperCase()).slice(-4);
    const recs = (c && c.records) || [], s = c && c.snapshot;
    // the identifier's ISO 14229 range after it (T290), as we have no names for them
    const rg = (did) => { const r = didRange(did); return r ? ', ' + r.text : ''; };
    if (recs.length > 1 || (recs.length === 1 && !s)) {
        return { wide: true, trend: contextTrend(c), rows: recs.map((r) => (r.refused != null ? ['Record ' + r.record, 'refused (' + hex([r.refused]) + ')']
            : r.silent ? ['Record ' + r.record, 'no answer']
                : ['Record ' + r.record + (r.did != null ? ', id ' + id4(r.did) + rg(r.did) : ''), r.data.length ? hex(r.data.slice(0, 8)) + (r.data.length > 8 ? ' ...' : '') : 'no values'])) };
    }
    const rows = [];
    if (s) {
        rows.push(['Record ' + s.record + rg(s.did), 'id ' + id4(s.did)]);
        const defs = frames && s.did != null && frames[id4(s.did)];
        if (Array.isArray(defs) && defs.length) defs.slice(0, 7).forEach((f) => { const v = frameField(f, s.data); rows.push([v.name, v.text]); });
        else for (let i = 0; i < s.data.length && rows.length < 8; i += 2) rows.push(['Bytes ' + (i + 1) + '-' + (i + 2), hex(s.data.slice(i, i + 2))]);
    }
    return { rows: rows };
}

/**
 * Records that keep the same identifier, one after another (I466, T474): two or more with values, every one with
 * values on one identifier and of one length, drawn as a line in the details. We have no names for the bytes, so
 * the line is the first two bytes as one number (the first byte alone for a one byte record), said so in its label.
 * Returns { did, label, values, records: [record numbers], lo, hi } or null.
 */
function contextTrend(c) {
    const recs = ((c && c.records) || []).filter((r) => r.refused == null && !r.silent && r.did != null && r.data && r.data.length);
    if (recs.length < 2) return null;
    const did = recs[0].did, len = recs[0].data.length;
    if (recs.some((r) => r.did !== did || r.data.length !== len)) return null;
    const values = recs.map((r) => (len >= 2 ? r.data[0] * 256 + r.data[1] : r.data[0]));
    const id4 = ('000' + did.toString(16).toUpperCase()).slice(-4);
    return { did: did, values: values, records: recs.map((r) => r.record), lo: Math.min.apply(null, values), hi: Math.max.apply(null, values),
        label: 'id ' + id4 + ' over records ' + recs[0].record + ' to ' + recs[recs.length - 1].record + ', ' + (len >= 2 ? 'first two bytes as one number' : 'its byte') };
}

/**
 * The rows of the By unit card: every unit that answered, with how many faults and info entries it holds,
 * the units with something first. units: [{ addr, dtcs }] (dtcs with mem). Returns [{ addr, name, faults, info, perm, text, color }].
 */
function byUnit(units) {
    const rows = (units || []).map((u) => {
        const n = (m) => u.dtcs.filter((d) => d.mem === m).length;
        const r = { addr: u.addr, name: unitName(u.addr), faults: n('fault'), info: n('info'), perm: n('perm') };
        const parts = [];
        if (r.faults) parts.push(r.faults + (r.faults === 1 ? ' fault' : ' faults'));
        if (r.perm) parts.push(r.perm + ' permanent');
        if (r.info) parts.push(r.info + ' info');
        r.text = parts.length ? parts.join(', ') : 'clear';
        r.color = r.faults || r.perm ? 'warm' : r.info ? 'info' : 'ok';
        if (u.dtcs.some((d) => d.mem === 'fault' && (d.status & 1))) r.color = 'bad';
        return r;
    });
    return rows.sort((a, b) => (b.faults + b.perm) - (a.faults + a.perm) || b.info - a.info || a.addr - b.addr);
}

/*
 * Where each unit sits in the car, seen from above (I413, T473): [from the nose 0 to the tail 1, from the left -1 to
 * the right 1], a left hand drive car. Rough places, for a picture, not a workshop map; no extra requests.
 */
const CAR_SPOTS = {
    0x21: [0.03, 0], 0x43: [0.05, -0.8], 0x44: [0.05, 0.8], 0x29: [0.12, -0.55], 0x12: [0.16, 0], 0x13: [0.19, 0.35],
    0x30: [0.21, -0.25], 0x18: [0.31, 0], 0x38: [0.35, -0.3], 0x5D: [0.37, 0.15], 0x60: [0.40, -0.45], 0x63: [0.42, 0],
    0x40: [0.44, 0.6], 0x78: [0.47, 0], 0x10: [0.50, 0.6], 0x01: [0.53, 0], 0x6D: [0.58, -0.45], 0x56: [0.66, 0],
    0x1D: [0.72, 0.3], 0x76: [0.80, -0.5], 0x61: [0.86, 0], 0x64: [0.95, 0], 0x2C: [0.97, 0.4],
};
const CAR_LABELS = 9;
/**
 * The marks for the car from above: units null (no scan yet) gives every place grey; else each unit that answered
 * and has a place, green with nothing in its fault memory, amber with a stored or permanent fault, red with an active
 * one (info notes are not faults). Labels (name and count) only on units with faults, the most first, at most
 * CAR_LABELS, the active ones first; the rest are counted in more. Units with faults and no place are in elsewhere.
 * Returns { marks: [{ addr, f, s, color, faults, label }], more, elsewhere: [{ addr, name, faults }] }.
 */
function carMarks(units) {
    if (!units) return { marks: Object.keys(CAR_SPOTS).map((a) => ({ addr: +a, f: CAR_SPOTS[a][0], s: CAR_SPOTS[a][1], color: 'dim', faults: 0, label: false })), more: 0, elsewhere: [] };
    const rows = byUnit(units), marks = [], elsewhere = [];
    rows.forEach((r) => {
        const n = r.faults + r.perm, sp = CAR_SPOTS[r.addr];
        const color = r.color === 'bad' ? 'bad' : n ? 'warm' : 'ok';
        if (sp) marks.push({ addr: r.addr, f: sp[0], s: sp[1], color: color, faults: n, name: r.name, label: false });
        else if (n) elsewhere.push({ addr: r.addr, name: r.name, faults: n });
    });
    // the labels go to the active ones first, then the most faults
    const faulty = marks.filter((m) => m.faults > 0).sort((a, b) => (b.color === 'bad') - (a.color === 'bad') || b.faults - a.faults || a.addr - b.addr);
    faulty.slice(0, CAR_LABELS).forEach((m) => { m.label = true; });
    return { marks: marks, more: Math.max(0, faulty.length - CAR_LABELS), elsewhere: elsewhere };
}
/**
 * Labels that do not overlap: ys (wanted heights, any order) spread at least gap apart between top and bottom, each
 * as near its wish as it can be, the order kept. Returns the heights in the order given.
 */
function spreadLabels(ys, gap, top, bottom) {
    const idx = ys.map((y, i) => i).sort((a, b) => ys[a] - ys[b] || a - b), out = ys.slice();
    let at = top - gap;
    idx.forEach((i) => { at = Math.max(ys[i], at + gap, top); out[i] = at; });
    let lim = bottom + gap;
    for (let k = idx.length - 1; k >= 0; k--) { const i = idx[k]; lim = Math.min(out[i], lim - gap); out[i] = lim; }
    return out;
}

/*
 * Temperatures where they live (I433, T499): each kind's bands in degrees C, [cold below, high from, too hot from].
 * Engine oil and coolant as the engine's own warm-up and limits, the gearbox oil as an automatic's, a tyre as the
 * sensors report the air inside it. Rough bands for a colour, not a diagnosis.
 */
const TEMP_BANDS = { oil: [60, 125, 140], coolant: [60, 112, 120], gearbox: [40, 105, 125], tyre: [5, 60, 80] };
/** 'info' (cold, blue), 'ok', 'warm' (high) or 'bad' (too hot) for one temperature, 'dim' for none. */
function tempState(kind, c) {
    const b = TEMP_BANDS[kind];
    if (!b || typeof c !== 'number' || !isFinite(c)) return 'dim';
    return c >= b[2] ? 'bad' : c >= b[1] ? 'warm' : c < b[0] ? 'info' : 'ok';
}

/** Every fault of one memory ('fault', 'info', 'perm'), with its unit's address, active ones first. */
function listOf(units, mem) {
    const out = [];
    (units || []).forEach((u) => u.dtcs.forEach((d) => { if (d.mem === mem) out.push(Object.assign({ addr: u.addr }, d)); }));
    return out.sort((a, b) => (b.status & 1) - (a.status & 1) || a.addr - b.addr || (a.code < b.code ? -1 : 1));
}

/* ---------- fault history (I9): every scan kept ---------- */

const fkey = (addr, d) => addr + ':' + d.code + ':' + (d.mem || 'fault');

/**
 * Adds one scan to the history log. log: { faults: { key: { addr, code, mem, events: [{ t, km, kind }] } }, last: Set-like
 * array of keys present at the last scan, units: addresses that answered then, clearedAt }. scan: { at, km, units }.
 * Events: 'first' (never seen before), 'again' (back after it had gone, or it failed again this drive while stored),
 * 'gone' (no longer there, nobody cleared it), 'cleared' (gone after a clear by this app). Only units that answered
 * both times count, so a silent unit does not make its faults look gone. Returns the events added.
 */
function addScan(log, scan) {
    log.faults = log.faults || {};
    const before = new Set(log.last || []), answered = new Set(log.units || []);
    const now = new Set(), added = [];
    const ev = (key, f, kind) => {
        const e = { t: scan.at, km: scan.km == null ? null : scan.km, kind: kind };
        f.events.push(e);
        if (f.events.length > 40) f.events.splice(0, f.events.length - 40);
        added.push({ key: key, kind: kind, code: f.code, addr: f.addr, mem: f.mem, t: scan.at });
    };
    (scan.units || []).forEach((u) => u.dtcs.forEach((d) => {
        if (d.mem === 'info') return;                // info memory entries are notes, not faults: no history
        const key = fkey(u.addr, d);
        now.add(key);
        let f = log.faults[key];
        if (!f) {
            f = log.faults[key] = { addr: u.addr, code: d.code, mem: d.mem || 'fault', events: [], status: d.status };
            ev(key, f, 'first');
            // new since the last scan only if its unit answered then; otherwise it may have been there already
            if (!answered.has(u.addr)) added[added.length - 1].unseen = true;
        } else if (!before.has(key)) {
            // not there at the last scan: back again, if its unit answered then or it had gone before that
            const lastKind = f.events.length ? f.events[f.events.length - 1].kind : '';
            if (answered.has(u.addr) || lastKind === 'gone' || lastKind === 'cleared') ev(key, f, 'again');
        } else if ((d.status & 0x02) && !(f.status & 0x02)) {
            ev(key, f, 'again');                     // still stored, and it failed again during this drive
            added[added.length - 1].stored = true;
        }
        f.status = d.status;
    }));
    const nowUnits = new Set((scan.units || []).map((u) => u.addr));
    before.forEach((key) => {
        const f = log.faults[key];
        if (!f || now.has(key) || !nowUnits.has(f.addr)) return;
        ev(key, f, log.clearedAt && log.clearedAt > (log.lastAt || 0) ? 'cleared' : 'gone');
    });
    log.last = Array.from(now);
    log.units = Array.from(nowUnits);
    log.lastAt = scan.at;
    return added;
}
/**
 * One line for the Faults page from addScan's events: what is new and what is gone since the previous scan, or ''
 * when nothing changed or there was no previous scan to compare with (then every fault would look new).
 */
function scanSummary(added, hadScan) {
    if (!hadScan) return '';
    const n = { first: 0, again: 0, stored: 0, gone: 0, cleared: 0 };
    (added || []).forEach((e) => {
        if (e.unseen) return;                    // its unit did not answer the previous scan: nothing to compare with
        const k = e.kind === 'again' && e.stored ? 'stored' : e.kind;
        if (n[k] != null) n[k]++;
    });
    const parts = [];
    if (n.first) parts.push(n.first + ' new');
    if (n.again) parts.push(n.again + ' back');
    if (n.stored) parts.push(n.stored + ' failed again');
    if (n.gone) parts.push(n.gone + ' gone by itself');
    if (n.cleared) parts.push(n.cleared + ' cleared');
    return parts.length ? 'Since the last scan: ' + parts.join(', ') + '. History shows each one.' : '';
}
/** Marks that this app cleared the fault memory now: the next scan calls what went missing 'cleared'. */
function markCleared(log, t) { log.clearedAt = t; }

/**
 * The History tab's rows: the faults with events, newest first, each with bars between its events.
 * Returns [{ key, addr, code, mem, events, present }].
 */
function historyRows(log, max) {
    const last = new Set(log.last || []);
    return Object.keys(log.faults || {}).map((k) => Object.assign({ key: k, present: last.has(k) }, log.faults[k]))
        .filter((f) => f.events.length)
        .sort((a, b) => b.events[b.events.length - 1].t - a.events[a.events.length - 1].t)
        .slice(0, max || 6);
}
const EVENT_WORDS = { first: 'First seen', again: 'Seen again', gone: 'Gone by itself', cleared: 'Cleared' };

/* ---------- 12 V battery ---------- */

/** What the resting voltage says. v in volts (null: not known). warn: the warning level (default 12.4 V). */
function batteryVerdict(v, warn) {
    warn = warn || 12.4;
    if (v == null) return { word: 'Not known yet', color: 'dim', text: 'Health reads it after the car has slept. Open the app before you start the engine.' };
    if (v >= 12.6) return { word: 'Healthy', color: 'ok', text: 'Rests above 12.6 V: fully charged.' };
    if (v >= warn) return { word: 'Healthy', color: 'ok', text: 'Rests above ' + warn.toFixed(1) + ' V. No sign of a weak cell.' };
    if (v >= 12.0) return { word: 'Charge it', color: 'warm', text: 'Rests below ' + warn.toFixed(1) + ' V: a long drive or a charger helps.' };
    return { word: 'Weak', color: 'bad', text: 'Rests below 12.0 V: flat or a weak cell. Have it tested.' };
}
/** About how full a lead-acid or AGM battery is at rest (12.0 V empty, 12.7 V full), 0..100. */
function restCharge(v) {
    if (v == null) return null;
    return Math.round(Math.max(0, Math.min(1, (v - 12.0) / 0.7)) * 100);
}
/** The lowest voltage while cranking: normal above 9.6 V. */
function startVerdict(v) {
    if (v == null) return { text: 'measured when you start with the app open', color: 'dim' };
    if (v >= 10.0) return { text: 'cranking dip, normal', color: 'ok' };
    if (v >= 9.6) return { text: 'cranking dip, a bit deep', color: 'warm' };
    return { text: 'deep dip: the battery struggles', color: 'bad' };
}

/* ---------- service (the car's CBS and our own intervals) ---------- */

/** The car's CBS items we show, by CBS id, with a nominal interval for the bar (km and months; either may be 0). */
const CBS = {
    0x01: { name: 'Engine oil', km: 30000, months: 24, reset: true },
    0x02: { name: 'Front brakes', km: 60000, months: 0, reset: true },
    0x06: { name: 'Rear brakes', km: 80000, months: 0, reset: true },
    0x03: { name: 'Brake fluid', km: 0, months: 24, reset: true },
    0x64: { name: 'Vehicle check', km: 60000, months: 24, reset: true },
    0x11: { name: 'Vehicle check', km: 60000, months: 24, reset: false },
    0x0A: { name: 'Spark plugs', km: 60000, months: 0, reset: false },
    0x07: { name: 'Particulate filter', km: 0, months: 0, reset: false },
    0x20: { name: 'Inspection', km: 0, months: 24, reset: false },
    0x23: { name: 'Gearbox oil', km: 0, months: 0, reset: false },
    0x21: { name: 'Exhaust emissions test', km: 0, months: 0, reset: false },
};
/** The car's own name for an id we do not know, when our fonts can draw it (Latin letters only); else a plain name of ours. */
function cbsName(e) {
    const n = String(e.name || '').trim();
    return n && !/[^ -ſ‘-”]/.test(n) ? n : 'Service item ' + e.id;
}
/** The ids Health may reset (D20): oil, front and rear brakes, brake fluid, vehicle check; and only when the cluster lets it. */
const RESETTABLE = Object.keys(CBS).map(Number).filter((id) => CBS[id].reset);

/** "4 200 km", "12300km", "-1 500 km", "2 600 mi" -> km (miles converted); null when there is none. */
function parseWay(s) {
    const m = /(-?)\s*([\d][\d\s.,']*)\s*(km|mi|miles)\b/i.exec(String(s || ''));
    if (!m) return null;
    const n = Number(m[2].replace(/[\s.,']/g, ''));
    if (!isFinite(n)) return null;
    const km = /^mi/i.test(m[3]) ? n * 1.609344 : n;
    return Math.round(m[1] ? -km : km);
}
/**
 * "09/2027", "09.2027", "15.09.2027", "2027-09", or a date in any language read from its numbers (a Korean iDrive
 * sends year, a word, month, a word; "9 2027") -> whole months from now (negative: overdue); null when unknown.
 */
function parseDue(s, now) {
    const ym = dueMonth(s);
    if (!ym) return null;
    const d = CT.carTime(now || Date.now());
    return (ym.y - d.getFullYear()) * 12 + (ym.mo - 1 - d.getMonth());
}
/** The due date's month and year from the same texts as parseDue: { y, mo } or null. */
function dueMonth(s) {
    const str = String(s || '');
    let y, mo;
    let m = /(\d{1,2})[./](\d{4})/.exec(str);
    if (m) { mo = Number(m[1]); y = Number(m[2]); } else if ((m = /(\d{4})-(\d{1,2})/.exec(str))) { y = Number(m[1]); mo = Number(m[2]); }
    else if ((m = /(?:^|\D)(\d{4})\D+(\d{1,2})(?!\d)/.exec(str))) { y = Number(m[1]); mo = Number(m[2]); }
    else if ((m = /(?:^|\D)(\d{1,2})\D+(\d{4})(?!\d)/.exec(str))) { mo = Number(m[1]); y = Number(m[2]); } else return null;
    return mo >= 1 && mo <= 12 ? { y: y, mo: mo } : null;
}
const CBS_COLOURS = { DEFAULT: 0, RED: 1, YELLOW: 2, GREEN: 3, ORANGE: 4 };
/**
 * The car's CBS list as our items: [{ id, name, kmLeft, monthsLeft, left (text), frac (0..1 left), color, resettable }],
 * in the order oil, brakes, fluid, check, then the rest. list: [{ id, name, way, date, colour }] as the cluster sends it.
 */
function cbsItems(list, now, units) {
    const order = [0x01, 0x02, 0x06, 0x03, 0x64, 0x11, 0x0A, 0x20];
    return (list || []).filter((e) => e && e.id != null).map((e) => {
        const def = CBS[e.id] || { name: cbsName(e), km: 0, months: 0 };
        const kmLeft = parseWay(e.way), monthsLeft = parseDue(e.date, now);
        const fr = [];
        if (kmLeft != null && def.km) fr.push(kmLeft / def.km);
        if (monthsLeft != null && def.months) fr.push(monthsLeft / def.months);
        const frac = fr.length ? Math.max(0, Math.min(1, Math.min.apply(null, fr))) : null;
        let left = '';
        // the nearer of the two first, the other one beside it (I416): "27 510 km left, due 06/2028"
        const ym = dueMonth(e.date), dueText = ym ? 'due ' + (ym.mo < 10 ? '0' : '') + ym.mo + '/' + ym.y : '';
        const wayText = kmLeft == null ? '' : kmLeft < 0 ? distText(-kmLeft, units) + ' over' : distText(kmLeft, units) + ' left';
        if (kmLeft != null && (monthsLeft == null || (def.km && (!def.months || kmLeft / def.km <= monthsLeft / def.months)))) {
            left = wayText + (dueText ? ', ' + dueText : '');
        } else if (monthsLeft != null) {
            left = (monthsLeft < 0 ? -monthsLeft + (monthsLeft === -1 ? ' month' : ' months') + ' over'
                : monthsLeft === 0 ? 'this month' : monthsLeft + (monthsLeft === 1 ? ' month' : ' months') + ' left') + (wayText ? ', or ' + wayText : '');
        }
        const col = typeof e.colour === 'number' ? e.colour : CBS_COLOURS[String(e.colour)] || 0;
        const due = (kmLeft != null && kmLeft <= 1000) || (monthsLeft != null && monthsLeft <= 1);
        const color = col === 1 || (kmLeft != null && kmLeft < 0) || (monthsLeft != null && monthsLeft < 0) ? 'bad'
            : col === 2 || col === 4 || due ? 'warm' : 'ok';
        return { id: e.id, name: def.name, kmLeft: kmLeft, monthsLeft: monthsLeft, left: left, frac: frac, color: color,
            resettable: RESETTABLE.indexOf(e.id) >= 0 };
    }).sort((a, b) => {
        const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
}
/** 4200 -> "4 200" (a thin gap, as the mockups and the car write it). */
function fmtThousands(n) {
    const s = String(Math.round(Math.abs(n)));
    return (n < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
/** A distance kept in km, as the Units setting shows it: 4200 -> "4 200 km", or "2 610 mi" in Imperial. */
function distText(km, units) {
    const u = UN.of(units);
    return fmtThousands(u.dist(km)) + ' ' + u.distU;
}

/** A cluster reply to 22 10 02 (which items may be reset): 62 10 02 [id reason reserve]... -> ids it allows now. */
function resettableNow(uds) {
    if (!uds || uds[0] !== 0x62 || uds[1] !== 0x10 || uds[2] !== 0x02) return null;
    const ok = [];
    for (let i = 3; i + 3 <= uds.length; i += 3) if (uds[i + 1] === 0 && RESETTABLE.indexOf(uds[i]) >= 0) ok.push(uds[i]);
    return ok;
}
/** The reset request for one item, byte for byte the workshop tool's CBS_RESET (upstream Service app). */
function resetRequest(id) {
    if (RESETTABLE.indexOf(id) < 0) throw new Error('CBS item ' + id + ' may not be reset');
    return [0x10, 0x01, 0x01, id, 0x64, 0x1F, 0x80, 0x00, 0x0F, 0xFF, 0x0F, 0x3F, 0xFF, 0x00];
}

/**
 * Our own intervals (I10): stricter defaults for harder driving, each changeable in Settings. One item is due after
 * `every` km (or years); `used` is how far it is since it was done: from the engine unit where it counts it (oil km
 * 4404, spark plug km 4163), else from the km this app counted since the user marked it done.
 */
const OURS = [
    { key: 'oil', name: 'Engine oil', unit: 'km', every: 10000, setting: 'ivOil', fac: 15000, facSetting: 'fvOil' },
    { key: 'plugs', name: 'Spark plugs', unit: 'km', every: 40000, setting: 'ivPlugs', fac: 60000, facSetting: 'fvPlugs' },
    { key: 'air', name: 'Air filter', unit: 'km', every: 30000, setting: 'ivAir', fac: 60000, facSetting: 'fvAir' },
    { key: 'gearbox', name: 'Gearbox oil', unit: 'km', every: 60000, setting: 'ivGearbox', fac: 0, facSetting: 'fvGearbox' },
    { key: 'coolant', name: 'Coolant', unit: 'years', every: 4, setting: 'ivCoolant', fac: 0, facSetting: 'fvCoolant' },
];
/**
 * The maintenance log (I171, T231): every "Done today" kept as { key, km, t }, the newest last, at most LOG_MAX; the
 * oldest go first. log: the list so far (anything else counts as empty). Returns the new list.
 */
const LOG_MAX = 500;
function logDone(log, entry) {
    const out = (Array.isArray(log) ? log : []).filter((e) => e && typeof e.key === 'string' && typeof e.t === 'number').concat([entry]);
    return out.length > LOG_MAX ? out.slice(out.length - LOG_MAX) : out;
}
/** "Done before: 3 Mar 2026 at 45 000 km, 2 times in all." for one item, or null when the log has none. */
function doneLine(log, key, units) {
    const mine = (Array.isArray(log) ? log : []).filter((e) => e && e.key === key && typeof e.t === 'number');
    if (!mine.length) return null;
    const last = mine[mine.length - 1];
    // the car's odometer when it was read at the time (T269), else the km Health counted
    return 'Done before: ' + dayMonthYear(last.t) + (typeof last.odo === 'number' ? ' at ' + distText(last.odo, units) + ' on the odometer'
        : typeof last.km === 'number' ? ' at ' + distText(last.km, units) + ' counted by Health' : '')
        + (mine.length > 1 ? ', ' + mine.length + ' times in all.' : '.');
}
/*
 * The car's odometer (I201, T269): OBD service 01 PID A6 from the engine unit, read only, at most once a minute while
 * the Service page is shown. Reply 41 A6 A B C D: (A B C D) / 10 km. Many engine units do not give it (the PID came
 * with the 2019 OBD rules); then the reply is a refusal and Health stops asking after ODO_REFUSED of them until restart.
 */
const ODO_PID = 0xA6, ODO_REFUSED = 3, ODO_LIVE_MS = 3 * 60000;
const odoAgo = (t, now) => (now - t < 3600000 ? Math.max(1, Math.round((now - t) / 60000)) + ' min ago' : now - t < 2 * DAY ? Math.round((now - t) / 3600000) + ' h ago' : ago(t, now));
function parseOdometer(u) {
    if (!u || u.length < 6 || u[0] !== 0x41 || u[1] !== ODO_PID) return null;
    const km = ((u[2] * 16777216) + (u[3] << 16) + (u[4] << 8) + u[5]) / 10;
    return km > 0 && km < 2000000 ? km : null;      // 0 and the top of the range are not a car's distance
}
/*
 * The cluster's own odometer first (I313, T380): 22 D122 on the cluster (0x60), 4 bytes of km, big endian, from a
 * public read of a G-series cluster, not yet confirmed on one of our cars. FFFFFF and FFFFFFFF are no value. Then
 * OBD 01 A6. The source that answered is asked first next time.
 */
const ODO_SOURCES = ['cluster', 'engine'];
function parseClusterOdometer(u) {
    if (!u || u.length !== 7 || u[0] !== 0x62 || u[1] !== 0xD1 || u[2] !== 0x22) return null;
    const km = u[3] * 16777216 + (u[4] << 16) + (u[5] << 8) + u[6];
    return km > 0 && km < 2000000 ? km : null;      // the sentinels are far above any car's distance
}
/** The order to ask in: the source that answered last first. */
function odoOrder(last) { return ODO_SOURCES.indexOf(last) > 0 ? [last].concat(ODO_SOURCES.filter((s) => s !== last)) : ODO_SOURCES.slice(); }
const ODO_FROM = { cluster: 'from the cluster', engine: 'from the engine unit' };
/**
 * What the Service page says about the odometer, with its source and quality (I201): never a made-up value.
 * odo: { km, at, counted } (the car's reading, when, Health's own km count at that moment) or null; counted: Health's
 * km count now; state: 'unsupported' after the refusals, 'error' after a read that failed, else null.
 * Returns { text, color, source ('car', 'car + counted' or null), quality ('live', 'stale', 'unsupported', 'error', 'none') }.
 */
function odoReading(odo, counted, state, now, units) {
    if (odo && typeof odo.km === 'number' && typeof odo.at === 'number') {
        const age = now - odo.at, from = ODO_FROM[odo.src] || 'from the car';
        if (age < ODO_LIVE_MS) return { text: 'Odometer ' + distText(odo.km, units) + ', ' + from, color: 'ok', source: 'car', quality: 'live' };
        const since = typeof counted === 'number' && typeof odo.counted === 'number' && counted >= odo.counted ? counted - odo.counted : null;
        if (since != null) {
            return { text: 'Odometer about ' + distText(odo.km + since, units) + ': the car\'s ' + distText(odo.km, units) + ' ' + odoAgo(odo.at, now) + ' plus the km Health counted since',
                color: 'dim', source: 'car + counted', quality: 'stale' };
        }
        return { text: 'Odometer ' + distText(odo.km, units) + ', ' + from + ' ' + odoAgo(odo.at, now), color: 'dim', source: 'car', quality: 'stale' };
    }
    if (state === 'unsupported') return { text: 'Odometer: neither the cluster nor the engine unit gives it on this car', color: 'dim', source: null, quality: 'unsupported' };
    if (state === 'error') return { text: 'Odometer: no answer from the car yet', color: 'dim', source: null, quality: 'error' };
    return { text: 'Odometer: --', color: 'dim', source: null, quality: 'none' };
}

/*
 * Modifications (I201, T269): what you fitted or removed, with the date and the km, kept in health.json only. A
 * fixed list to pick from (the head unit has no keyboard for a name). log: [{ name, on (fitted true, removed
 * false), t, km, odo }], the newest last, at most LOG_MAX.
 */
const MODS = ['Intake', 'Exhaust', 'Downpipe', 'Intercooler', 'Engine tune', 'Gearbox tune', 'Suspension', 'Wheels', 'Brakes', 'Lights', 'Tow bar', 'Dash camera'];
function logMod(log, entry) {
    const out = (Array.isArray(log) ? log : []).filter((e) => e && typeof e.name === 'string' && typeof e.t === 'number').concat([entry]);
    return out.length > LOG_MAX ? out.slice(out.length - LOG_MAX) : out;
}
/** The modifications on the car now: the names whose newest entry says fitted, in the order they were fitted. */
function modsFitted(log) {
    const last = {};
    (Array.isArray(log) ? log : []).forEach((e) => { if (e && typeof e.name === 'string' && typeof e.t === 'number') { delete last[e.name]; last[e.name] = !!e.on; } });
    return Object.keys(last).filter((k) => last[k]);
}
/** One line for a log entry: "Exhaust fitted 3 Mar 2026 at 45 000 km on the odometer". */
function modLine(e, units) {
    return e.name + (e.on ? ' fitted ' : ' removed ') + dayMonthYear(e.t)
        + (typeof e.odo === 'number' ? ' at ' + distText(e.odo, units) + ' on the odometer' : typeof e.km === 'number' ? ' at ' + distText(e.km, units) + ' counted by Health' : '');
}

/*
 * A baseline (I266, T344): a snapshot you take when the car is as you want it, then only what differs from it. Kept
 * in health.json, never sent. S: the page state after derive. Lists are null when there was no scan yet.
 */
function baselineOf(S, now) {
    const units = Array.isArray(S.units) ? S.units.filter((u) => u && typeof u.addr === 'number') : null;
    const faults = units ? [] : null;
    if (units) units.forEach((u) => (u.dtcs || []).forEach((d) => { if (d && (d.mem === 'fault' || d.mem === 'perm')) faults.push(u.addr + '|' + d.code + '|' + d.mem); }));
    const service = {};
    (S.service || []).forEach((it) => { if (it && it.id != null) service[it.id] = { name: it.name, color: it.color }; });
    return { t: now, score: S.score && typeof S.score.value === 'number' ? S.score.value : null,
        units: units ? units.map((u) => u.addr).sort((a, b) => a - b) : null, faults: faults ? faults.sort() : null,
        rest: S.battery && typeof S.battery.rest === 'number' ? S.battery.rest : null, service: service };
}
const BASE_SCORE = 3, BASE_VOLTS = 0.2, RANK = { ok: 0, warm: 1, bad: 2 };
/**
 * What differs now from the baseline, deviations only: [{ kind ('ok', 'warm', 'bad', 'dim'), text }], the worst first.
 * A fault counts as gone only when its unit answered now, so a quiet unit never makes a fault look gone.
 */
function baselineDiff(base, S) {
    const now = baselineOf(S, S.at || Date.now()), out = [];
    if (!base || typeof base !== 'object') return out;
    if (typeof base.score === 'number' && now.score != null && Math.abs(now.score - base.score) >= BASE_SCORE) {
        out.push({ kind: now.score < base.score ? 'warm' : 'ok', text: 'Score ' + Math.round(base.score) + ' then, ' + Math.round(now.score) + ' now' });
    }
    if (Array.isArray(base.faults) && now.faults) {
        const was = {}, is = {}, answered = {};
        base.faults.forEach((k) => { was[k] = true; });
        now.faults.forEach((k) => { is[k] = true; });
        now.units.forEach((a) => { answered[a] = true; });
        const words = (k) => { const p = k.split('|'); return { addr: +p[0], code: p[1], perm: p[2] === 'perm' }; };
        now.faults.filter((k) => !was[k]).forEach((k) => { const f = words(k); out.push({ kind: 'bad', text: 'New ' + (f.perm ? 'permanent fault' : 'fault') + ' in ' + unitName(f.addr) + ': ' + f.code }); });
        base.faults.filter((k) => !is[k] && answered[words(k).addr]).forEach((k) => { const f = words(k); out.push({ kind: 'ok', text: 'Gone from ' + unitName(f.addr) + ': ' + f.code }); });
    }
    if (Array.isArray(base.units) && now.units) {
        base.units.filter((a) => now.units.indexOf(a) < 0).forEach((a) => out.push({ kind: 'warm', text: unitName(a) + ' did not answer this time' }));
        now.units.filter((a) => base.units.indexOf(a) < 0).forEach((a) => out.push({ kind: 'dim', text: unitName(a) + ' answers now, not then' }));
    }
    if (typeof base.rest === 'number' && now.rest != null && Math.abs(now.rest - base.rest) >= BASE_VOLTS - 1e-9) {
        out.push({ kind: now.rest < base.rest ? 'warm' : 'ok', text: 'Resting voltage ' + base.rest.toFixed(2) + ' V then, ' + now.rest.toFixed(2) + ' V now' });
    }
    const bs = base.service && typeof base.service === 'object' ? base.service : {};
    (S.service || []).forEach((it) => {
        const b = bs[it.id];
        if (b && RANK[it.color] != null && RANK[b.color] != null && RANK[it.color] > RANK[b.color]) out.push({ kind: it.color, text: it.name + ': ' + it.left });
    });
    const order = { bad: 0, warm: 1, ok: 2, dim: 3 };
    return out.map((x, i) => [x, i]).sort((a, b) => order[a[0].kind] - order[b[0].kind] || a[1] - b[1]).map((x) => x[0]);
}

/*
 * The km Health counts may lag (I171, T231): the car sends its speed every second while it is polled, so no speed for
 * KM_STALE_MS while the engine runs means the count stopped. Returns how long ago the last speed came (ms), or null when
 * the count is fresh or the car stands with the engine off (then the km cannot have changed).
 */
const KM_STALE_MS = 90000;
function kmStale(speedAt, now, engineOff) {
    if (engineOff) return null;
    if (!speedAt) return now;            // never had a speed while the engine runs: nothing counted yet
    return now - speedAt >= KM_STALE_MS ? now - speedAt : null;
}

/*
 * Tyre sets of your own (I171, T231): summer, winter and all-season, each with a pressure and a size per axle. Kept
 * in health.json only, never sent to the car. A field never set is null; its first step starts from TYRE_FIELDS' start.
 */
const TYRE_SETS = [['summer', 'Summer'], ['winter', 'Winter'], ['allseason', 'All-season']];
const TYRE_FIELDS = {
    p: { min: 1.5, max: 4.0, step: 0.05, start: 2.4 },     // bar
    w: { min: 135, max: 355, step: 10, start: 225 },       // mm
    a: { min: 25, max: 85, step: 5, start: 45 },           // profile, % of the width
    r: { min: 13, max: 23, step: 1, start: 18 },           // rim, inches
};
const TYRE_AXLES = ['front', 'rear'];
function tyreSetsOf(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const on = TYRE_SETS.some((s) => s[0] === src.on) ? src.on : null;
    const sets = {};
    TYRE_SETS.forEach((s) => {
        const a = src.sets && src.sets[s[0]] && typeof src.sets[s[0]] === 'object' ? src.sets[s[0]] : {};
        sets[s[0]] = {};
        TYRE_AXLES.forEach((ax) => {
            const b = a[ax] && typeof a[ax] === 'object' ? a[ax] : {}, o = sets[s[0]][ax] = {};
            Object.keys(TYRE_FIELDS).forEach((f) => {
                const d = TYRE_FIELDS[f], v = b[f];
                o[f] = typeof v === 'number' && isFinite(v) && v >= d.min - 1e-9 && v <= d.max + 1e-9 ? v : null;
            });
        });
    });
    return { on: on, sets: sets };
}
/** One step of one field (set, axle, field, dir +1 or -1): a field never set takes its start value first. */
function tyreStep(ts, set, axle, field, dir) {
    const out = tyreSetsOf(ts), d = TYRE_FIELDS[field], o = out.sets[set] && out.sets[set][axle];
    if (!o || !d) return out;
    const v = o[field] == null ? d.start : Math.round((o[field] + dir * d.step) * 100) / 100;
    o[field] = Math.max(d.min, Math.min(d.max, v));
    return out;
}
/** "225/45 R18" for one axle, or null while any part of the size is not set. */
function tyreSizeText(ax) {
    return ax && ax.w != null && ax.a != null && ax.r != null ? ax.w + '/' + ax.a + ' R' + ax.r : null;
}
/** One line for a set: "Summer: 225/45 R18 front, 255/40 R18 rear, 2.4 / 2.6 bar", or "Summer: not set yet". */
function tyreSetText(ts, set, units) {
    const t = tyreSetsOf(ts), s = t.sets[set], name = (TYRE_SETS.filter((x) => x[0] === set)[0] || [set, set])[1];
    if (!s) return name + ': not set yet';
    const u = UN.of(units), sf = tyreSizeText(s.front), sr = tyreSizeText(s.rear);
    const parts = [];
    if (sf && sr && sf === sr) parts.push(sf + ' all round');
    else { if (sf) parts.push(sf + ' front'); if (sr) parts.push(sr + ' rear'); }
    const pt = (b) => u.press(b).toFixed(u.pressD);
    if (s.front.p != null && s.rear.p != null) parts.push(pt(s.front.p) + ' / ' + pt(s.rear.p) + ' ' + u.pressU);
    else if (s.front.p != null) parts.push(pt(s.front.p) + ' ' + u.pressU + ' front');
    else if (s.rear.p != null) parts.push(pt(s.rear.p) + ' ' + u.pressU + ' rear');
    return name + ': ' + (parts.length ? parts.join(', ') : 'not set yet');
}

/** "3 Mar 2026" in the car's own time, as dayMonth. */
function dayMonthYear(t) { return dayMonth(t) + ' ' + CT.carTime(t).getFullYear(); }
/** After your interval has passed, a reminder each REMIND_KM km until the work is marked done (owner 2026-12-04 03:18). */
const REMIND_KM = 500;
/**
 * Your interval and the factory's for each item (owner 2026-12-04 03:18: both on the screen, both changeable, a
 * reminder for each). [{ key, name, every (yours), fac (the factory's, 0 none), left, leftText, everyText, frac,
 * color, stage, remindKey, remindText }]. stage: 'yours' before your interval, 'factory' past yours and before the
 * factory's, 'over' past both. remindKey: one per REMIND_KM km once yours has passed (a reminder each), else null.
 * used: { key: km or years }.
 */
function ourItems(values, used, caps) {
    // oil and plugs need the engine unit's counters; the others count the km Health sees (the speed signal)
    const src = { oil: 'oilKm', plugs: 'plugKm', air: 'speed', gearbox: 'speed', coolant: null };
    const km = (n) => distText(n, values && values.units);
    return OURS.filter((o) => !caps || src[o.key] === null || has(caps, src[o.key])).map((o) => {
        const every = values && values[o.setting] != null ? values[o.setting] : o.every;
        const fac = values && values[o.facSetting] != null ? values[o.facSetting] : o.fac;
        const isKm = o.unit === 'km', u = used && used[o.key] != null ? used[o.key] : null;
        const left = u == null ? null : every - u;
        const frac = left == null ? null : Math.max(0, Math.min(1, left / every));
        const unitText = (n) => (isKm ? km(n) : n + (n === 1 ? ' year' : ' years'));
        const everyText = 'yours ' + unitText(every) + ', factory ' + (fac ? unitText(fac) : 'none');
        let leftText, color, stage = 'yours', remindKey = null, remindText = null;
        if (u == null) { leftText = '--'; color = 'dim'; }
        else if (left >= 0) {
            stage = 'yours';
            leftText = isKm ? km(left) : left >= 1 ? Math.round(left) + (Math.round(left) === 1 ? ' year' : ' years') : Math.round(left * 12) + ' months';
            color = frac < 0.34 ? 'warm' : 'ok';
        } else if (fac > every && u < fac) {
            stage = 'factory';
            leftText = isKm ? km(fac - u) + ' to factory' : (fac - u).toFixed(1) + ' y to factory';
            color = 'warm';
        } else {
            stage = 'over';
            const over = u - Math.max(every, fac || 0);
            leftText = isKm ? km(over) + ' over' : 'over by ' + over.toFixed(1) + ' y';
            color = 'bad';
        }
        if (u != null && left < 0) {
            // a reminder at your interval, then every REMIND_KM km (by year items: once a month) until it is done
            const past = -left, step = isKm ? REMIND_KM : 1 / 12;
            remindKey = o.key + '|' + Math.floor(past / step);
            remindText = stage === 'factory'
                ? 'your interval passed ' + (isKm ? km(past) : past.toFixed(1) + ' y') + ' ago; the factory\'s comes in ' + (isKm ? km(fac - u) : (fac - u).toFixed(1) + ' y')
                : (fac ? 'the factory interval passed too: ' : 'your interval passed: ') + leftText;
        }
        return { key: o.key, name: o.name, every: every, fac: fac, left: left, leftText: leftText, everyText: everyText, frac: frac, color: color,
            stage: stage, remindKey: remindKey, remindText: remindText };
    });
}

/**
 * True only when the engine is known to stand still: a fresh engine speed of 0 (a plug-in hybrid driving on the
 * motor, T203). No engine speed, or an old one, counts as running, so a car that never sends it loses no km.
 */
const RPM_FRESH_MS = 10000;
function engineKnownOff(rpm, rpmAt, now) {
    return rpm === 0 && typeof rpmAt === 'number' && now - rpmAt < RPM_FRESH_MS;
}

/**
 * The engine km since an item was marked done (T203, I143: an air filter wears with the engine's km, not the
 * motor's). done: { km, engKm } as saved by Done today; a mark from before engKm was kept counts all km.
 */
function engineKmSince(done, km, engKm) {
    if (!done || typeof done.km !== 'number') return null;
    if (typeof done.engKm === 'number' && typeof engKm === 'number') return Math.max(0, engKm - done.engKm);
    return typeof km === 'number' ? km - done.km : null;
}

/** The parts a user can plan for the next service (I10), grouped as the Add a part dialog shows them. */
const PARTS = {
    Engine: E.engineParts(null),
    Brakes: ['Front pads', 'Rear pads', 'Front discs', 'Rear discs', 'Brake fluid'],
    Other: ['Cabin filter', 'Wipers', 'Coolant', 'Gearbox oil', '12 V battery'],
};

/** The parts for this engine (lib/engine.js): spark plugs on a petrol, glow plugs and AdBlue on a diesel, an electric
 * car's Engine group gone (its motor needs none of these). */
function partsFor(p) {
    const out = {};
    const eng = p ? E.engineParts(p) : PARTS.Engine;
    if (eng.length) out.Engine = eng;
    out.Brakes = PARTS.Brakes;
    out.Other = p && p.engine === false ? PARTS.Other.filter((x) => x !== 'Gearbox oil') : PARTS.Other;
    return out;
}

/* ---------- the engine, per cylinder (owner rule 2026-11-26 19:03: sized by the car, never a fixed 4) ---------- */

/**
 * The engine unit's per-cylinder values (BMW's DME8FF_R description, as upstream Live Data lists them; the S63 /
 * S68 pairs share the identifiers, kit/twin_dme.js):
 *   misfire  misfire counter, whole engine, on the master (0x12): cylinders 1..6, 7 and 8 on a V8
 *   rough    rough running (crankshaft speed wobble) per cylinder, rad/s², whole engine on the master
 *   ignition ignition angle per cylinder, °: each engine unit its own bank's cylinders 1..4 (or 1..6 with one unit)
 * Diesels have no spark: no ignition angle, no knock (their engine units also use other identifiers, F51).
 */
const CYL_DIDS = {
    misfire: ['4B23', '4B24', '4B25', '4B30', '4B31', '4B32', '4B33', '4B34'],
    rough: ['4A30', '4A31', '4A32', '4A33', '4A34', '4A35', '4A43', '4A44'],
    ignition: ['4A49', '4A4A', '4A4C', '4A4D', '4A4E', '4A4F'],
};
const CYL_FMT = { misfire: { t: 'u16', k: 1, min: 0, max: 65000 }, rough: { t: 's16', k: 0.0625, min: -500, max: 500 }, ignition: { t: 's16', k: 0.1, min: -60, max: 70 } };
/** One-value engine reads: knock retard, the camshafts, lambda, rail pressure (MPa -> bar). */
const ENGINE_DIDS = {
    knock: { did: 0x554C, t: 's8', k: 0.375, min: -30, max: 30 },
    vanosIn: { did: 0x452E, t: 's16', k: 0.1, min: -100, max: 150, cap: 'vanos' },
    vanosEx: { did: 0x452C, t: 's16', k: 0.1, min: -100, max: 150, cap: 'vanos' },
    lambda: { did: 0x5889, t: 'u16', k: 0.000244140625, min: 0.5, max: 2.5 },
    rail: { did: 0x58EF, t: 'u16', k: 0.005, min: 1, max: 3000 },
};
const ENGINE_CAPS = ['misfire', 'rough', 'ignition', 'knock', 'vanos', 'lambda', 'rail'];
/*
 * F223: a value whose own identifier answered in the last PIN_MS is not taken from its standard OBD form when one read
 * misses (the rail's 58EF against OBD 01 23: another step and range), so one miss never swaps the source, and the OBD
 * read is not even sent then. pinned(at, now): at is when the identifier last gave a value, null for never.
 */
const PIN_MS = 35000;
const pinned = (at, now) => at != null && now >= at && now - at < PIN_MS;
/**
 * What the Drive check reads besides ENGINE_DIDS: load, the air, boost and its target, and the targets the camshafts,
 * mixture and fuel pressure are compared with (F199: without them those rows could never be judged on a car). The
 * targets are DME8FF_R's (452B / 452A camshaft spread targets, 5816 lambda target at the sensor, 5837 the rail
 * pressure target in the same scale as 58EF), as upstream's Live Data lists them; not yet confirmed on a car. needs:
 * the engine capability whose actual value the target belongs to, so an engine without it is not asked.
 */
const DRIVE_DIDS = {
    load: { did: 0x5813, t: 'u8', k: 0.75, min: 0, max: 192 },
    intakeAir: { did: 0x580F, t: 'u8', k: 0.75, min: -48, max: 150, off: -48 },
    chargeAir: { did: 0x59D4, t: 'u16', k: 0.0234375, min: -40, max: 250, off: -273.15 },
    manifold: { did: 0x4A2D, t: 'u16', k: 0.078125 / 1000, min: 0.2, max: 4 },
    ambient: { did: 0x4201, t: 'u16', k: 0.0390625 / 1000, min: 0.5, max: 1.2 },
    boostTargetAbs: { did: 0x4AB0, t: 'u16', k: 0.0390625 / 1000, min: 0.2, max: 4, invalid: 0xFFFF },   // FFFF: the ceiling, no value (F308)
    vanosInTarget: { did: 0x452B, t: 's16', k: 0.1, min: -100, max: 150, needs: 'vanos' },
    vanosExTarget: { did: 0x452A, t: 's16', k: 0.1, min: -100, max: 150, needs: 'vanos' },
    lambdaTarget: { did: 0x5816, t: 'u16', k: 0.000244140625, min: 0.5, max: 2.5, needs: 'lambda' },
    railTarget: { did: 0x5837, t: 'u16', k: 0.005, min: 1, max: 3000, needs: 'rail' },
};
/**
 * The reads for the Engine page on this engine: [{ kind, cyl, addr, did }]. Never more cylinders than the car has; on
 * a V8 the second engine unit (0x13) reads its own bank's ignition angles (its cylinders perBank + 1 ..). A car
 * whose cylinder count is not known yet: the first four only, until the count comes (upstream lists all six).
 */
function cylinderReads(p) {
    const n = p && p.cylinders ? p.cylinders : 0, out = [];
    if (!p || p.engine === false) return out;
    const upTo = n || 4;
    ['misfire', 'rough'].forEach((kind) => CYL_DIDS[kind].slice(0, Math.min(8, upTo)).forEach((d, i) => out.push({ kind: kind, cyl: i + 1, addr: 0x12, did: parseInt(d, 16) })));
    if (p.ignition) {
        const per = p.units === 2 ? Math.min(4, p.perBank || 4) : Math.min(6, upTo);
        CYL_DIDS.ignition.slice(0, per).forEach((d, i) => out.push({ kind: 'ignition', cyl: i + 1, addr: 0x12, did: parseInt(d, 16) }));
        if (p.units === 2) CYL_DIDS.ignition.slice(0, per).forEach((d, i) => out.push({ kind: 'ignition', cyl: per + i + 1, addr: 0x13, did: parseInt(d, 16) }));
    }
    return out;
}
/** The value in a 22 reply (62 <did> <data>) with fmt, or null (also when the raw bytes, unsigned, are fmt.invalid). */
function decodeNum(fmt, did, r) {
    if (!r || r[0] !== 0x62 || ((r[1] << 8) | r[2]) !== did || r.length < 4) return null;
    let raw;
    const wide = !(fmt.t === 'u8' || fmt.t === 's8');
    if (wide && r.length < 5) return null;
    raw = wide ? (r[3] << 8) | r[4] : r[3];
    if (fmt.invalid != null && raw === fmt.invalid) return null;
    if (fmt.t === 's8' && raw & 0x80) raw -= 0x100;
    if (fmt.t === 's16' && raw & 0x8000) raw -= 0x10000;
    const v = raw * fmt.k + (fmt.off || 0);
    return v < fmt.min || v > fmt.max ? null : v;
}
/**
 * What is normal for the misfire counters Health reads (since the last clear, per cylinder), per engine family (I55).
 * BMW publishes no such figure, so every band here is our own conservative estimate (estimate: true) and the words
 * on screen say "usually". A family not in this table, or an engine whose family the car did not tell: no band.
 */
const MISFIRE_NORMS = {
    B38: { max: 2, estimate: true }, B46: { max: 2, estimate: true }, B48: { max: 2, estimate: true },
    B58: { max: 2, estimate: true }, N20: { max: 2, estimate: true }, N55: { max: 2, estimate: true },
    S55: { max: 3, estimate: true }, S58: { max: 3, estimate: true }, S63: { max: 3, estimate: true },
    N63: { max: 3, estimate: true }, B47: { max: 1, estimate: true }, B57: { max: 1, estimate: true },
};
/** The engine family of a profile (lib/engine.js) as far as the car or the demo car names it, else null. */
function engineFamily(p) {
    if (!p || p.engine === false) return null;
    const src = [p.family, p.engineCode, p.id, p.label, p.name];
    for (let i = 0; i < src.length; i++) {
        const m = /\b([BNS]\d{2})\b/i.exec(String(src[i] == null ? '' : src[i]));
        if (m) return m[1].toUpperCase();
    }
    return null;
}
/** The misfire band for this engine: { family, min: 0, max, estimate }, or null when the band is not known. */
function misfireNorm(p) {
    const fam = engineFamily(p), n = fam && MISFIRE_NORMS[fam];
    return n ? { family: fam, min: 0, max: n.max, estimate: !!n.estimate } : null;
}
/** The misfires of one drive, from the standard monitors (monitors.js): a few each drive are normal. Our own estimate. */
const DRIVE_NORM = { family: null, min: 0, max: 49, estimate: true, drive: true };
/** The band in words, "usually 0 to 2 since cleared on a B58", or that it is not known for this engine. */
function misfireNormWords(norm) {
    if (!norm) return 'normal band not known for this engine';
    if (norm.drive) return 'this drive; a few each drive are normal';
    return (norm.estimate ? 'usually ' : 'normal ') + norm.min + ' to ' + norm.max + ' since cleared on a ' + norm.family;
}
/**
 * A cylinder's state on the Engine page, in the fixed data colours: misfires since the last clear (0 ok, a few amber,
 * many red), rough running (the crankshaft's wobble: small ok), an ignition angle well below the others' (amber: the
 * knock control pulls it back on that cylinder). (unsure: the bands are ours, from the scale BMW's tables give.)
 */
function cylStatus(kind, v, all, norm) {
    if (v == null) return 'dim';
    if (kind === 'misfire') return v === 0 || (norm && v <= norm.max) ? 'ok' : v < (norm && norm.drive ? 100 : 20) ? 'warm' : 'bad';
    if (kind === 'rough') return Math.abs(v) < 2 ? 'ok' : Math.abs(v) < 5 ? 'warm' : 'bad';
    const nums = Object.keys(all || {}).map((k) => all[k]).filter((x) => typeof x === 'number');
    const mean = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : v;
    return v < mean - 3 ? 'warm' : 'ok';
}
/** A demo car's caps (lib/engine.js): an electric car has no engine values, a diesel no plugs, ignition or knock. */
function capsForCar(p) {
    const o = Object.assign({}, ALL_CAPS);
    if (!p) return o;
    if (p.engine === false) ['oilLevel', 'oilTemp', 'oilKm', 'plugKm', 'readiness', 'readinessDrive', 'perm'].concat(ENGINE_CAPS).forEach((k) => { o[k] = false; });
    if (p.diesel) ['plugKm', 'ignition', 'knock', 'vanos', 'misfire', 'lambda'].forEach((k) => { o[k] = false; });
    return o;
}

/* ---------- tyres ---------- */

/** Least squares slope of [[t ms, value]] in value per week; null with fewer than 3 points or under 5 days. */
function slopePerWeek(pts) {
    const p = (pts || []).filter((q) => q && isFinite(q[1]));
    if (p.length < 3 || p[p.length - 1][0] - p[0][0] < 5 * DAY) return null;
    const n = p.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    p.forEach((q) => { const x = q[0] / WEEK; sx += x; sy += q[1]; sxx += x * x; sxy += x * q[1]; });
    const d = n * sxx - sx * sx;
    return d ? (n * sxy - sx * sy) / d : null;
}
const WHEELS = ['FL', 'FR', 'RL', 'RR'];
const WHEEL_NAMES = { FL: 'Front left', FR: 'Front right', RL: 'Rear left', RR: 'Rear right' };
/**
 * Tyres: which one is low now (warn bar below the average of the others) and which one loses air over the weeks
 * faster than the other three (the weather moves all four alike). cold: { FL: [[t, bar]] ... } daily cold pressures. Returns
 * { low: wheel | null, lowBy, lowByText, leak: wheel | null, perWeek, perWeekText, slopes, color, text, hint, dev: { wheel: bar
 * against the car's target }, under: wheel | null, underBy, target }; units: the Units setting, for the texts only (bar or
 * psi, lib/units.js); every number stays in bar. target: { FL... } the car's own target pressures (TPMS), or null.
 */
function tyreCheck(now, cold, warn, units, target) {
    warn = warn || 0.1;
    const pu = UN.of(units), pt = (b) => pu.press(b).toFixed(pu.pressD) + ' ' + pu.pressU;
    const out = { low: null, lowBy: 0, leak: null, perWeek: 0, slopes: {}, color: 'dim', text: 'no pressures yet', hint: '',
        dev: {}, under: null, underBy: 0, target: null };
    const have = WHEELS.filter((w) => now && now[w] != null);
    // each wheel against the pressure the car itself asks for (I206): the headline when the car sends it. Only a wheel
    // under it by the warning step or more matters; a warm tyre over it after a drive is normal and says nothing
    WHEELS.forEach((w) => {
        const t = target && target[w], p = now && now[w];
        if (typeof t === 'number' && t > 0.5 && typeof p === 'number') out.dev[w] = Math.round((p - t) * 100) / 100;
    });
    const devs = Object.keys(out.dev);
    if (devs.length) {
        out.target = target;
        devs.forEach((w) => { if (out.dev[w] <= -warn + 1e-9 && -out.dev[w] > out.underBy) { out.under = w; out.underBy = -out.dev[w]; } });
    }
    if (have.length === 4) {
        // with the car's target on all four, each wheel's distance from its own target is compared, so a car that asks
        // more at the rear than at the front is not one low front tyre
        let worst = null, by = 0;
        const rel = (x) => (devs.length === 4 ? out.dev[x] : now[x]);
        WHEELS.forEach((w) => {
            const others = WHEELS.filter((x) => x !== w).map(rel);
            const diff = others.reduce((a, b) => a + b, 0) / 3 - rel(w);
            if (diff > by) { by = diff; worst = w; }
        });
        if (by >= warn - 1e-9) { out.low = worst; out.lowBy = Math.round(by * 100) / 100; }
    }
    WHEELS.forEach((w) => { out.slopes[w] = slopePerWeek(cold && cold[w]); });
    // each wheel against the other three (F329): colder weather lowers all four alike, so a wheel counts as leaking
    // when it falls 0.02 bar a week or more faster than the middle of the others, and those three move together
    let leak = null, rate = 0;
    WHEELS.forEach((w) => {
        const s = out.slopes[w];
        if (s == null) return;
        const others = WHEELS.filter((x) => x !== w).map((x) => out.slopes[x]).filter((x) => x != null).sort((a, b) => a - b);
        if (!others.length || others[others.length - 1] - others[0] > 0.01) return;
        const rel = s - others[Math.floor(others.length / 2)];
        if (rel <= -0.02 && rel < rate) { rate = rel; leak = w; }
    });
    if (leak) { out.leak = leak; out.perWeek = Math.round(-rate * 100) / 100; }
    out.lowByText = pt(out.lowBy); out.perWeekText = pt(out.perWeek);
    if (!have.length) return out;
    if (out.leak) {
        out.color = 'warm';
        out.text = 'Losing about ' + out.perWeekText + ' a week more than the others.';
        out.hint = 'A slow leak is likely: check the valve and tread for a nail.';
    } else if (out.under) {
        out.color = 'warm';
        out.text = WHEEL_NAMES[out.under] + ' is ' + pt(out.underBy) + ' under the car\'s target.';
        out.hint = 'The car asks for ' + pt(target[out.under]) + ' there: fill it when the tyres are cold.';
    } else if (out.low) {
        out.color = 'warm';
        out.text = WHEEL_NAMES[out.low] + ' is ' + out.lowByText + ' lower than the others.';
        out.hint = 'Check it cold and fill it to the door pillar value.';
    } else {
        out.color = 'ok';
        out.text = devs.length === 4 ? 'All four at the car\'s target.' : 'All four hold their pressure.';
        out.hint = devs.length === 4 ? 'None under it by ' + pt(warn) + ' or more, and none losing air over the weeks.'
            : 'Compared with each other and over the weeks.';
    }
    return out;
}

/* ---------- the score ---------- */

/**
 * The Health score (0 to 100) from six checks. in = {
 *   faults: [{ status, mem }] (fault and perm memory), battery: resting V or null, batteryWarn,
 *   oil: 'ok' | 'low' | null, service: [cbsItems], tyres: tyreCheck result, cc: number of Check Control messages or null }.
 * A check that is not known costs nothing and shows dim. Returns { value, word, color, checks: [{ key, label, color, cost }] }.
 */
function score(inp) {
    inp = inp || {};
    const checks = [];
    const add = (key, label, color, cost) => checks.push({ key: key, label: label, color: color, cost: Math.round(cost) });
    // faults: an active one counts a lot, a stored one a little, a permanent emission fault in between
    const fl = (inp.faults || []).filter((d) => d.mem !== 'info');
    if (inp.faults == null) add('faults', 'Faults', 'dim', 0);
    else {
        // each fault weighed by its unit (faultCost); colour from the faults that count
        const sum = { active: 0, perm: 0, stored: 0 };
        fl.forEach((d) => { const c = faultCost(d); sum[c.kind] += c.cost; });
        const cost = Math.min(40, sum.active) + Math.min(20, sum.perm) + Math.min(16, sum.stored);
        const hard = fl.some((d) => { const c = faultCost(d); return c.kind === 'active' && c.cost >= FAULT_BASE.active; });
        add('faults', 'Faults', hard ? 'bad' : cost >= 1 ? 'warm' : 'ok', cost);
    }
    const warn = inp.batteryWarn || 12.4;
    if (inp.battery == null) add('battery', '12 V', 'dim', 0);
    else add('battery', '12 V', inp.battery < 12.0 ? 'bad' : inp.battery < warn ? 'warm' : 'ok', inp.battery < 12.0 ? 20 : inp.battery < warn ? 10 : 0);
    if (inp.oil == null) add('oil', 'Oil', 'dim', 0);
    else add('oil', 'Oil', inp.oil === 'low' ? 'bad' : 'ok', inp.oil === 'low' ? 12 : 0);
    if (!inp.service || !inp.service.length) add('service', 'Service', 'dim', 0);
    else {
        const over = inp.service.filter((s) => s.color === 'bad').length, soon = inp.service.filter((s) => s.color === 'warm').length;
        add('service', 'Service', over ? 'bad' : soon ? 'warm' : 'ok', Math.min(20, over * 10) + Math.min(8, soon * 4));
    }
    const ty = inp.tyres;
    if (!ty || ty.color === 'dim') add('tyres', 'Tyres', 'dim', 0);
    else add('tyres', 'Tyres', ty.color, ty.low || ty.leak ? 6 : 0);    // one tyre to look at, whether low now or losing air
    if (inp.cc == null) add('cc', 'Check Control', 'dim', 0);
    else add('cc', 'Check Control', inp.cc ? 'warm' : 'ok', Math.min(15, inp.cc * 5));
    const value = Math.max(0, Math.min(100, 100 - checks.reduce((a, c) => a + c.cost, 0)));
    const known = checks.some((c) => c.color !== 'dim');
    return { value: known ? value : null, word: !known ? 'NOT CHECKED' : value >= 80 ? 'GOOD' : value >= 60 ? 'FAIR' : 'POOR',
        color: !known ? 'dim' : value >= 80 ? 'ok' : value >= 60 ? 'warm' : 'bad', checks: checks };
}


/* ---------- OBD readiness (I22): service 01, PID 01 and PID 41, as SAE J1979 lays them out ---------- */

/**
 * The monitors, by their bit. Byte B bits 0 to 2 are the continuous ones (misfire, fuel system, components), bits 4 to 6
 * their "not complete" flags; bit 3 is the engine type (0 spark, 1 compression). Bytes C and D: the other monitors,
 * C "supported" (PID 41: "enabled this drive"), D "not complete", with their meaning by engine type.
 */
const READY_CONT = [['misfire', 'Misfire'], ['fuel', 'Fuel system'], ['components', 'Components']];
const READY_SPARK = [['catalyst', 'Catalyst'], ['heatedCat', 'Heated catalyst'], ['evap', 'Evaporative system'], ['secAir', 'Secondary air'],
    ['ac', 'A/C refrigerant'], ['o2', 'Oxygen sensors'], ['o2Heater', 'Oxygen sensor heaters'], ['egr', 'EGR / VVT']];
const READY_DIESEL = [['nmhc', 'NMHC catalyst'], ['nox', 'NOx aftertreatment'], null, ['boost', 'Boost pressure'],
    null, ['exhaustSensor', 'Exhaust gas sensor'], ['pm', 'Particulate filter'], ['egr', 'EGR / VVT']];

/**
 * A reply to 01 01 (pid 0x01) or 01 41 (pid 0x41): 41 <pid> A B C D. Returns { ok, pid, mil, dtcCount, engine
 * ('spark' or 'compression'), monitors: [{ key, name, continuous, on, complete }] } with only the monitors this car has
 * (PID 01: supported; PID 41: all it lists, on = enabled this drive). engine: the type from PID 01, for PID 41 replies.
 */
function parseReadiness(uds, pid, engine) {
    const out = { ok: false, pid: pid, mil: null, dtcCount: null, engine: engine || 'spark', monitors: [] };
    if (!uds || uds.length < 6 || uds[0] !== 0x41 || uds[1] !== pid) return out;
    const A = uds[2], B = uds[3], C = uds[4], D = uds[5];
    out.ok = true;
    if (pid === 0x01) {
        out.mil = !!(A & 0x80);
        out.dtcCount = A & 0x7F;
        out.engine = B & 0x08 ? 'compression' : 'spark';
    }
    const first = pid === 0x41;            // PID 41 lists every monitor the car has, enabled or not
    READY_CONT.forEach((m, i) => {
        const on = !!(B & (1 << i));
        if (on || first) out.monitors.push({ key: m[0], name: m[1], continuous: true, on: on, complete: !(B & (0x10 << i)) });
    });
    (out.engine === 'compression' ? READY_DIESEL : READY_SPARK).forEach((m, i) => {
        if (!m) return;
        const on = !!(C & (1 << i));
        if (on || first) out.monitors.push({ key: m[0], name: m[1], continuous: false, on: on, complete: !(D & (1 << i)) });
    });
    return out;
}

/**
 * What the Readiness card shows: PID 01 (since the last clear) with PID 41 (this drive) beside it when the car answers it.
 * Returns null without a PID 01 reply, else { mil, dtcCount, rows: [{ key, name, continuous, complete, drive }],
 * ready, total, word, color, text }. drive: 'done' (complete this drive), 'running' (enabled, not complete yet),
 * 'off' (not enabled this drive), or null (no PID 41).
 */
function readiness(r01, r41) {
    if (!r01 || !r01.ok) return null;
    const dm = {};
    if (r41 && r41.ok) r41.monitors.forEach((m) => { dm[m.key] = !m.on ? 'off' : m.complete ? 'done' : 'running'; });
    const rows = r01.monitors.map((m) => ({ key: m.key, name: m.name, continuous: m.continuous, complete: m.complete,
        drive: r41 && r41.ok ? dm[m.key] || 'off' : null }));
    const ready = rows.filter((r) => r.complete).length, total = rows.length;
    const notReady = rows.filter((r) => !r.complete).map((r) => r.name.toLowerCase());
    return {
        mil: r01.mil, dtcCount: r01.dtcCount, engine: r01.engine, rows: rows, ready: ready, total: total, drive: !!(r41 && r41.ok),
        word: r01.mil ? 'ENGINE LIGHT ON' : ready === total ? 'ALL READY' : (total - ready) + ' NOT READY',
        color: r01.mil ? 'bad' : ready === total ? 'ok' : 'warm',
        text: r01.mil ? 'The engine light is on: the engine unit reports an emission fault.'
            : ready === total ? 'Every monitor has finished its self-test since the last clear.'
            : 'Not ready yet: ' + notReady.join(', ') + '. They finish by themselves over normal drives.',
    };
}

/**
 * What changed between two readiness reads, as History lines: a monitor that finished again, all of them ready again,
 * or monitors back to not ready (a clear, or the 12 V battery disconnected). prev, now: readiness() results.
 */
function readinessChanges(prev, now) {
    const out = [];
    if (!prev || !now) return out;
    const was = {};
    prev.rows.forEach((r) => { was[r.key] = r.complete; });
    const back = now.rows.filter((r) => was[r.key] === false && r.complete);
    const reset = now.rows.filter((r) => was[r.key] === true && !r.complete);
    if (reset.length) out.push({ kind: 'warm', text: 'Readiness reset: ' + reset.length + (reset.length === 1 ? ' monitor' : ' monitors') + ' not ready' });
    if (back.length && now.ready === now.total) out.push({ kind: 'ok', text: 'All readiness monitors ready again' });
    else back.forEach((r) => out.push({ kind: 'ok', text: r.name + ' monitor ready again' }));
    if (prev.mil === false && now.mil === true) out.push({ kind: 'bad', text: 'Engine light came on' });
    if (prev.mil === true && now.mil === false) out.push({ kind: 'ok', text: 'Engine light went off' });
    return out;
}

/* ---------- the clear dialog (I22): which units are ticked, and the engine warning ---------- */

/** The engine units: clearing one of them also resets the emission readiness. */
const ENGINE_UNITS = [0x12, 0x13];
const isEngine = (addr) => ENGINE_UNITS.indexOf(addr) >= 0;
/**
 * The units ticked when the dialog opens, and what "All but the engine" ticks: every unit with a fault in its fault
 * memory, except the engine units. They need their own tick. units: [{ addr, dtcs }].
 */
function clearDefaults(units, mem) {
    const m = mem || 'fault';
    return (units || []).filter((u) => !isEngine(u.addr) && u.dtcs.some((d) => d.mem === m)).map((u) => u.addr);
}
const CLEAR_ENGINE_WARNING = 'Clearing the engine unit also sets its emission readiness monitors (catalyst, oxygen sensors, misfire, ' +
    'fuel system and the others) back to not ready and erases its freeze frames. They come back only after a drive cycle: ' +
    'a cold start and a mix of town and steady driving, often over a few days. Until then an emissions test can fail. ' +
    'The learned adaptations (fuel trims, throttle, knock) are a separate function and should not be cleared by this.';
/** The warning the dialog shows, only when an engine unit is ticked; null otherwise. ticked: addresses. */
function clearWarning(ticked) {
    return (ticked || []).some(isEngine) ? CLEAR_ENGINE_WARNING : null;
}

/* ---------- what this car supports (owner rule, 2026-11-26 18:21) ---------- */

/**
 * Health shows only what this car reports or answers: every card, page, chart line, setting and action appears only
 * once its capability is true. A capability is found at start or on first use and remembered per car: true (the car
 * reports it), false (asked, no answer), missing (not asked yet). Demo data has them all.
 */
const CAPS = ['faults', 'info', 'perm', 'readiness', 'readinessDrive', 'volts', 'soc', 'oilLevel', 'oilTemp', 'coolantTemp', 'oilKm', 'plugKm', 'speed', 'tpms', 'cbs', 'cc',
    'misfire', 'rough', 'ignition', 'knock', 'vanos', 'lambda', 'rail'];
const ALL_CAPS = (function () { const o = { cbsIds: null }; CAPS.forEach((k) => { o[k] = true; }); return o; })();
const has = (caps, k) => !!(caps && caps[k] === true);
/** Notes what a reply or a signal showed: sets caps[k] and says whether it changed. A true is never taken back by a miss. */
function found(caps, k, yes) {
    const was = caps[k];
    if (yes) caps[k] = true; else if (was !== true) caps[k] = false;
    return was !== caps[k];
}
/** The pages this car has something for (indexes into the tab list: Overview, Faults, Battery, Service, Tyres, Fluids, History, Share, Engine, Drive check, Misfires). */
/** The Charging page's index in view.js TABS (added last, so the others keep theirs). */
const CHARGING_PAGE = 11, HEADUNIT_PAGE = 12, SELFCHECK_PAGE = 13, ZF_PAGE = 14, COMFORT_PAGE = 15, HUNTER_PAGE = 16, RULES_PAGE = 17, DIAG_PAGE = 18;
function pagesFor(caps, S) {
    const out = [0];
    if (has(caps, 'faults')) out.push(1);
    if (has(caps, 'volts') || has(caps, 'soc')) out.push(2);
    if (has(caps, 'volts')) out.push(CHARGING_PAGE);   // Charging, beside Battery (owner 2026-12-10)
    if (has(caps, 'cbs') || (S && S.ours && S.ours.length)) out.push(3);
    if (has(caps, 'tpms') || has(caps, 'rdc')) out.push(4);   // rdc: the pressures read from the brake unit (T380)
    if (has(caps, 'oilLevel') || has(caps, 'cc') || has(caps, 'oilTemp') || has(caps, 'coolantTemp') || has(caps, 'mdiff')) out.push(5);
    if (has(caps, 'zf')) out.push(ZF_PAGE);   // the ZF 8HP gearbox, once its unit named a variant we read (T202)
    if (has(caps, 'faults')) out.push(COMFORT_PAGE);   // seat and wheel heating, DPF, remote start: read on a tap (T380, T376)
    // Engine and Drive check: unless the car has shown it has none of their values (or no engine); until it has
    // answered they stay, and the pages say they are still waiting for the engine unit
    const engineNo = ENGINE_CAPS.every((k) => caps && caps[k] === false) && !caps.misfireWay;
    if (!engineNo && !(S && S.engine && S.engine.engine === false)) {
        out.push(8, 9, 10);   // Engine, Drive check, Events (what happened, one after the other)
    }
    out.push(RULES_PAGE, DIAG_PAGE);   // Rules (the Watchdog) and Diagnose, on the values the car broadcasts (T5)
    out.push(6, 7, HEADUNIT_PAGE, SELFCHECK_PAGE);   // Head unit and its Self check last: the screen's own computer, not the car
    if (S && S.dev && has(caps, 'faults')) out.push(HUNTER_PAGE);   // Compare, the developer page, only when Settings turned it on (T201, T308)
    return out;
}

/* ---------- days, weeks ---------- */

/** One value per week for the last n weeks from [[t, v]] (the week's mean; null for a week without any). */
function weekly(pts, now, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
        const t1 = now - i * WEEK, t0 = t1 - WEEK;
        const v = (pts || []).filter((p) => p[0] > t0 && p[0] <= t1).map((p) => p[1]);
        out.push(v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    }
    return out;
}
/** "today", "yesterday", "3 days ago", "2 weeks ago" */
function ago(t, now) {
    const d = Math.floor((now - t) / DAY);
    if (d <= 0) return 'today';
    if (d === 1) return 'yesterday';
    if (d < 14) return d + ' days ago';
    if (d < 60) return Math.round(d / 7) + ' weeks ago';
    return Math.round(d / 30) + ' months ago';
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = (t) => { const d = CT.carTime(t); return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); };
const dayMonth = (t) => { const d = CT.carTime(t); return d.getDate() + ' ' + MON[d.getMonth()]; };

/* ---------- the report (Share) ---------- */

/**
 * The plain-text report for the QR code: short lines a phone camera shows as they are. s = {
 *   at, km, score, faults: [{ addr, code, text, status, count }], battery, batteryVerdict, oil, service: [cbsItems],
 *   tyres: tyreCheck, pressures, parts: [names], ready: readiness() or null, variant: variant.js read() or null,
 *   storage: storage.js read() or null }. Stays within one QR code (about 1000 bytes).
 */
function report(s) {
    const L = [];
    const sc = s.score || {};
    L.push('Paget96 Garage Health report');
    L.push('Health ' + (sc.value == null ? '--' : sc.value) + ' of 100, ' + String(sc.word || '').toLowerCase() + '. Checked ' +
        dateText(s.at) + (s.km != null ? ', ' + distText(s.km, s.units) : '') + '.');
    const f = (s.faults || []).filter((d) => d.mem !== 'info');
    const act = f.filter((d) => d.status & 1).length;
    if (s.faults) L.push('Faults: ' + (f.length ? f.length + ' stored, ' + (act ? act + ' active' : 'none active') : 'none') + '.');
    if (s.faults) f.slice(0, 6).forEach((d) => L.push('  ' + d.code + ' ' + (d.text || '') + ' (' + (UNITS[d.addr] ? UNITS[d.addr][0].toLowerCase() : unitName(d.addr)) + ')' +
        (d.count ? ', seen ' + (d.count === 1 ? 'once' : d.count + ' times') : '') + '.'));
    if (s.faults && f.length > 6) L.push('  and ' + (f.length - 6) + ' more.');
    if (s.battery != null) L.push('12 V battery: rests at ' + s.battery.toFixed(2) + ' V, ' + String((s.batteryVerdict || batteryVerdict(s.battery)).word).toLowerCase() + '.');
    const svc = (s.service || [])[0];
    const oilL = s.oil === 'low' ? 'Oil: level low.' : s.oil === 'ok' ? 'Oil: level OK.' : '';
    const svcL = svc ? 'Service: ' + svc.name.toLowerCase() + ' ' + svc.left.replace(' left', '') + '.' : '';
    if (oilL || svcL) L.push((oilL + ' ' + svcL).trim());
    const ty = s.tyres, pu = UN.of(s.units), bar = (b) => pu.press(b).toFixed(pu.pressD) + ' ' + pu.pressU;
    if (ty && ty.leak) L.push('Tyres: ' + WHEEL_NAMES[ty.leak].toLowerCase() + ' ' + (s.pressures && s.pressures[ty.leak] != null ? bar(s.pressures[ty.leak]) + ', ' : '') + 'slowly losing air.');
    else if (ty && ty.low) L.push('Tyres: ' + WHEEL_NAMES[ty.low].toLowerCase() + ' ' + bar(ty.lowBy) + ' low.');
    else if (ty && ty.color === 'ok') L.push('Tyres: all four OK.');
    const rd = s.ready;
    if (rd) L.push('Readiness: ' + rd.ready + ' of ' + rd.total + ' ready' + (rd.ready < rd.total ? ' (not: ' + rd.rows.filter((r) => !r.complete)
        .map((r) => r.name.toLowerCase()).join(', ') + ')' : '') + ', engine light ' + (rd.mil ? 'on' : 'off') + '.');
    if (s.parts && s.parts.length) L.push('Next service parts: ' + s.parts.join(', ') + '.');
    if (s.mods && s.mods.length) L.push('Modifications fitted: ' + s.mods.join(', ') + '.');   // your own log (T269)
    // which head unit and cluster this car has, as the unit names them (I146): helps read the faults of those two
    const vl = variantLine(s.variant);
    if (vl) L.push(vl);
    // how worn the head unit's own storage is, only when its eMMC says (I459): a worn one explains a slow or failing unit
    const sl = storageLine(s.storage);
    if (sl) L.push(sl);
    let text = L.join('\n');
    if (Buffer.byteLength(text, 'utf8') > 1000) text = text.slice(0, 990) + '...';
    return text;
}

/**
 * The derived parts of the page state, the same for live and demo data: service items, our intervals, tyres, the
 * score and the report. S: the raw state (units, battery, cbs, used, pressures, cold, fluids, cc, seen, parts, km).
 * values: the settings. textOf(code): a fault's short words. Returns S, filled in.
 */
function derive(S, values, textOf) {
    const vals = values || {}, now = S.at || Date.now();
    const caps = S.caps = S.caps || ALL_CAPS;
    S.values = vals;
    S.service = has(caps, 'cbs') ? cbsItems(S.cbs, now, vals.units) : [];
    // an item can be reset only when the cluster lists it (22 10 02, read when the screen first shows)
    S.service.forEach((it) => { if (caps.cbsIds && caps.cbsIds.indexOf(it.id) < 0) it.resettable = false; if (!caps.cbsIds && caps !== ALL_CAPS) it.resettable = false; });
    S.ours = vals.intervals === 'car' ? [] : ourItems(vals, S.used, caps);
    // the engine's own items only where the car has that engine: no plugs on a diesel, no oil or air filter on an EV
    const eng = S.engine;
    if (eng && eng.fuel) S.ours = S.ours.filter((o) => !(o.key === 'plugs' && !eng.petrol) && !((o.key === 'oil' || o.key === 'air') && eng.engine === false));
    S.tyres = has(caps, 'tpms') ? tyreCheck(S.pressures, S.cold, vals.tyreWarn || 0.1, vals.units, S.targets) : null;
    const fl = S.units && has(caps, 'faults') ? listOf(S.units, 'fault').concat(has(caps, 'perm') ? listOf(S.units, 'perm') : []) : null;
    const oil = !has(caps, 'oilLevel') || !S.fluids || S.fluids.oilCl == null ? null : S.fluids.oilCl < 20 ? 'low' : 'ok';
    const bat = has(caps, 'volts') && S.battery ? S.battery.rest : null;
    S.score = score({ faults: fl, battery: bat, batteryWarn: vals.batteryWarn, oil: oil, service: S.service, tyres: S.tyres, cc: has(caps, 'cc') ? S.cc : null });
    S.score.checks = S.score.checks.filter((c) => c.color !== 'dim');
    // readiness (I22): shown on its own, never part of the score: "not ready" after a clear is normal, not a fault
    S.ready = has(caps, 'readiness') && S.obd ? readiness(S.obd.r01, has(caps, 'readinessDrive') ? S.obd.r41 : null) : null;
    const rep = fl && fl.map((f) => Object.assign({}, f, { text: textOf ? textOf(f.code) : '', count: S.seen && S.seen[f.code] ? S.seen[f.code].count : null }));
    S.report = report({ at: now, km: S.km, units: vals.units, score: S.score, faults: rep, battery: bat, oil: oil, service: S.service, tyres: S.tyres,
        pressures: S.pressures, parts: S.parts, mods: S.mods, ready: S.ready, variant: S.variant, storage: S.storage });
    S.cards = null;
    return S;
}

/**
 * I366: the car says "no value" (or one out of range) for a reading: the last good one stays NO_VALUE_MS, then it is
 * dropped (null, shown as not known) and changed() is called. Silence drops nothing: the car sends only on a change.
 *   const drop = noValueDrop(live, changed);   drop('oil', bad, why)   bad: this push held no usable value
 * why: what the car sent, kept in live.noValue[key] once the reading is dropped, so the page says why it shows "--"
 * (T420): { none: true } the car's own "no value", { c: 212 } a temperature out of range. drop.ok(key) forgets it
 * when a good value comes. timers: { set, clear } for the tests, else setTimeout and clearTimeout.
 */
const NO_VALUE_MS = 10000;
function noValueDrop(live, changed, timers) {
    const T = timers || { set: (f, ms) => { const h = setTimeout(f, ms); if (h.unref) h.unref(); return h; }, clear: (h) => clearTimeout(h) };
    const wait = {};
    const drop = (key, bad, why) => {
        if (!bad) { if (wait[key]) { T.clear(wait[key]); wait[key] = null; } return; }
        if (wait[key] || live[key] === null || live[key] === undefined) return;
        wait[key] = T.set(() => {
            wait[key] = null; live[key] = null;
            (live.noValue = live.noValue || {})[key] = why || { none: true };
            try { changed(); } catch (e) { /* a raw timer: a throw here would end the app (T688); main passes a guarded changed */ }
        }, NO_VALUE_MS);
    };
    drop.ok = (key) => { if (live.noValue) delete live.noValue[key]; };
    return drop;
}
/**
 * The words for a dropped reading (T420), from noValueDrop's why: "The car sent no value" or "Out of range (212 °C),
 * not shown"; temp(c) and unit give the user's units. null when there is no reason.
 */
function noValueWords(why, temp, unit) {
    if (!why) return null;
    if (typeof why.c === 'number') return 'Out of range (' + Math.round(temp ? temp(why.c) : why.c) + ' ' + (unit || '°C') + '), not shown';
    return 'The car sent no value';
}

/**
 * fn(now) at most every ms (T702): the same answer in between, so a page drawn at every frame takes its numbers that
 * often only (the Diagnose page every DIAG_VIEW_MS). A clock set back asks again.
 */
const DIAG_VIEW_MS = 900;
function every(ms, fn) {
    let at = null, v;
    return (now) => {
        if (at === null || now - at >= ms || now < at) { v = fn(now); at = now; }
        return v;
    };
}

module.exports = {
    PIN_MS, pinned,
    every, DIAG_VIEW_MS,
    noValueDrop, noValueWords, NO_VALUE_MS,
    ccListed, ccStayed, ccSays, CC_STAYS_MS, vinOf, vinPick,
    faultCost, UNIT_WEIGHT,
    derive, CAPS, ALL_CAPS, has, found, pagesFor, CHARGING_PAGE, HEADUNIT_PAGE, SELFCHECK_PAGE, ZF_PAGE, COMFORT_PAGE, HUNTER_PAGE, RULES_PAGE, DIAG_PAGE,
    DAY, WEEK, UNITS, unitName, parseDtcReply, parsePermanent, faultState, statusWords, frameField, contextRows, contextTrend, didRange, logDone, doneLine, LOG_MAX, ODO_PID, ODO_REFUSED, ODO_LIVE_MS, ODO_SOURCES, parseOdometer, parseClusterOdometer, odoOrder, odoReading, MODS, logMod, modsFitted, modLine, baselineOf, baselineDiff, BASE_SCORE, BASE_VOLTS, dayMonthYear, byUnit, listOf, CAR_SPOTS, CAR_LABELS, carMarks, spreadLabels, TEMP_BANDS, tempState,
    kmStale, KM_STALE_MS, TYRE_SETS, TYRE_FIELDS, TYRE_AXLES, tyreSetsOf, tyreStep, tyreSizeText, tyreSetText,
    fkey, addScan, scanSummary, markCleared, historyRows, EVENT_WORDS,
    batteryVerdict, restCharge, startVerdict,
    CBS, RESETTABLE, parseWay, parseDue, dueMonth, cbsItems, fmtThousands, distText, resettableNow, resetRequest, OURS, REMIND_KM, ourItems, engineKnownOff, engineKmSince, PARTS, partsFor,
    CYL_DIDS, ENGINE_DIDS, ENGINE_CAPS, DRIVE_DIDS, cylinderReads, decodeNum, cylStatus, MISFIRE_NORMS, engineFamily, misfireNorm, DRIVE_NORM, misfireNormWords, capsForCar, CYL_FMT,
    slopePerWeek, WHEELS, WHEEL_NAMES, tyreCheck, score, weekly, ago, dateText, dayMonth, report,
    parseReadiness, readiness, readinessChanges, ENGINE_UNITS, isEngine, clearDefaults, clearWarning, CLEAR_ENGINE_WARNING,
};

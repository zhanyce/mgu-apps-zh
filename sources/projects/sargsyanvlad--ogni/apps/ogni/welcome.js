'use strict';
/**
 * welcome.js - the headlamps' welcome light as their coding holds it: read, kept, shown, changed, exported.
 * Ogni never writes coding: the changed data goes out as text, for BimmerCode's expert mode or E-Sys.
 *
 * The data (FLM2 family; read and decoded on a G20's FLM02 by the MIT-licensed bimmerlight-visualizer, not yet seen
 * on a G05): two coding records per headlamp, 0x3009 (252 bytes) and 0x300A (168 bytes), read in the default
 * session with 22 3009 / 22 300A. Joined they are one 420-byte list of sequences:
 *   <sequence id, 1 byte> <pairs N, 2 bytes big-endian> N x (<duration, 1 byte> <brightness at its end, 1 byte>)
 * ended by 00 00 00 and zeros after it. A sequence starts at brightness 0, runs linearly to each pair's brightness
 * over its duration, and holds the last one; all sequences run at once. One duration unit measured about 20 ms on
 * that car (TICK_MS); brightness 0..100.
 *
 *   const w = parse(bytes420)          -> { seqs: [{ id, pairs: [[dur, b], ...] }], used, error }
 *   serialize(seqs)                    -> 420 bytes (throws when it does not fit)
 *   split(bytes420)                    -> { r3009: 252 bytes, r300A: 168 bytes }
 *   levelAt(seq, ms)                   -> brightness 0..100 at ms after the start
 *   lengthMs(seqs)                     -> when the last sequence ends
 *   transform(seqs, { speed, peak })   -> new seqs: durations x 1/speed, brightness scaled to peak
 *   readSide(link, addr)               -> { ok, bytes, why }  (two reads, nothing else)
 */
const crypto = require('crypto');

const R1 = 0x3009, R1_LEN = 252, R2 = 0x300A, R2_LEN = 168, TOTAL = R1_LEN + R2_LEN;
const TICK_MS = 20;
const MAX_B = 100;

function parse(bytes) {
    const b = Array.prototype.slice.call(bytes || []);
    const out = { seqs: [], used: 0, error: null };
    if (b.length !== TOTAL) { out.error = 'expected ' + TOTAL + ' bytes, got ' + b.length; return out; }
    let o = 0;
    while (o + 3 <= TOTAL) {
        const id = b[o], n = (b[o + 1] << 8) | b[o + 2];
        if (id === 0 && n === 0) { out.used = o + 3; return out; }
        if (o + 3 + 2 * n > TOTAL) { out.error = 'sequence ' + id + ' at byte ' + o + ' runs past the end (' + n + ' pairs)'; return out; }
        const pairs = [];
        for (let i = 0; i < n; i++) pairs.push([b[o + 3 + 2 * i], b[o + 4 + 2 * i]]);
        out.seqs.push({ id: id, pairs: pairs });
        o += 3 + 2 * n;
    }
    out.used = TOTAL;
    out.error = 'no end mark (00 00 00)';
    return out;
}

function serialize(seqs) {
    const b = [];
    (seqs || []).forEach((s) => {
        if (!(s.id >= 1 && s.id <= 255)) throw new Error('sequence id ' + s.id + ' out of range');
        const n = s.pairs.length;
        b.push(s.id, (n >> 8) & 0xFF, n & 0xFF);
        s.pairs.forEach((p) => {
            const d = Math.round(p[0]), v = Math.round(p[1]);
            if (!(d >= 0 && d <= 255)) throw new Error('duration ' + d + ' out of range in sequence ' + s.id);
            if (!(v >= 0 && v <= MAX_B)) throw new Error('brightness ' + v + ' out of range in sequence ' + s.id);
            b.push(d, v);
        });
    });
    b.push(0, 0, 0);
    if (b.length > TOTAL) throw new Error('the welcome light needs ' + b.length + ' bytes, the headlamp holds ' + TOTAL);
    while (b.length < TOTAL) b.push(0);
    return b;
}

function split(bytes) { return { r3009: bytes.slice(0, R1_LEN), r300A: bytes.slice(R1_LEN, TOTAL) }; }
function join(r3009, r300A) { return Array.prototype.slice.call(r3009).concat(Array.prototype.slice.call(r300A)); }

function levelAt(seq, ms) {
    let t = 0, from = 0;
    for (const p of seq.pairs) {
        const d = p[0] * TICK_MS;
        if (ms < t + d) return from + (p[1] - from) * (d > 0 ? (ms - t) / d : 1);
        t += d; from = p[1];
    }
    return from;
}
const seqMs = (seq) => seq.pairs.reduce((a, p) => a + p[0] * TICK_MS, 0);
const lengthMs = (seqs) => (seqs || []).reduce((a, s) => Math.max(a, seqMs(s)), 0);

/** Durations divided by speed (each at least 1 tick where it was), brightness scaled so the brightest is peak. */
function transform(seqs, o) {
    const speed = Math.max(0.25, Math.min(4, (o && o.speed) || 1));
    const top = (seqs || []).reduce((a, s) => s.pairs.reduce((m, p) => Math.max(m, p[1]), a), 0);
    const peak = Math.max(0, Math.min(MAX_B, o && o.peak !== undefined ? o.peak : top));
    const k = top > 0 ? peak / top : 1;
    return (seqs || []).map((s) => ({
        id: s.id,
        pairs: s.pairs.map((p) => [p[0] === 0 ? 0 : Math.max(1, Math.min(255, Math.round(p[0] / speed))), Math.min(MAX_B, Math.round(p[1] * k))]),
    }));
}

const hex = (b) => Array.prototype.map.call(b, (x) => (x < 16 ? '0' : '') + x.toString(16).toUpperCase()).join('');
const sha = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');

/** Reads one headlamp's two records (22 3009, 22 300A): { ok, bytes (420), why }. */
async function readSide(link, addr) {
    const out = [];
    for (const r of [[R1, R1_LEN], [R2, R2_LEN]]) {
        const did = [r[0] >> 8, r[0] & 0xFF];
        const res = await link.ask(addr, 0x22, did, { timeoutMs: 3000 });
        if (!res.ok) return { ok: false, bytes: null, why: 'record ' + r[0].toString(16).toUpperCase() + ': ' + res.why };
        const data = res.uds.slice(3);
        if (data.length !== r[1]) return { ok: false, bytes: null, why: 'record ' + r[0].toString(16).toUpperCase() + ' is ' + data.length + ' bytes, not ' + r[1] };
        out.push(data);
    }
    return { ok: true, bytes: join(out[0], out[1]), why: null };
}

/** The text a person pastes into a coding tool, for both records of one side. */
function exportText(side, unit, bytes) {
    const s = split(bytes);
    return [
        'Ogni welcome light export - ' + (side === 'L' ? 'left' : 'right') + ' headlamp' + (unit ? ' (' + unit + ')' : ''),
        'Not written by Ogni. Check it, keep your coding backup, then write it with your coding tool.',
        'Record 3009 (Staging1_Data, ' + R1_LEN + ' bytes):',
        hex(s.r3009),
        'Record 300A (Staging2_Data, ' + R2_LEN + ' bytes):',
        hex(s.r300A),
        'SHA-256 of both: ' + sha(bytes),
    ].join('\n');
}

module.exports = { R1, R2, R1_LEN, R2_LEN, TOTAL, TICK_MS, MAX_B, parse, serialize, split, join, levelAt, seqMs, lengthMs,
    transform, readSide, exportText, hex, sha };

// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const LIMIT = 1024 * 1024;
function id(v) {
    if (typeof v === 'string' || Number.isSafeInteger(v)) return String(v);
    if (v && Number.isInteger(v.high) && Number.isInteger(v.low)) return v.high + ':' + v.low;
    return null;
}

function front(v) {
    return v && (v.sink == null || v.sink === 0 || v.sink === 'FRONT');
}

function key(v) {
    const track = id(v.trackId);
    return track === null ? null : JSON.stringify([id(v.menuEntry), track]);
}

// 最多保留当前曲目和一份先于元数据到达的封面。用区间检查乱序、重传和重叠的分片。
class Media {
    constructor() {
        this.track = null;
        this.art = null;
        this.pending = null;
        this.last = null;
        this.until = 0;
    }

    metadata(v) {
        if (!front(v)) return;
        let track = key(v);
        const fields = [v.firstLineText, v.secondLineText, v.thirdLineText, v.threeRowText];
        if (fields.some(f => typeof f === 'string') && !fields.some(f => typeof f === 'string' && f.trim()))
            track = null;
        if (track === this.track && track !== null) return;
        this.track = track;
        this.trackId = id(v.trackId);
        this.entry = id(v.menuEntry);
        this.art = track && this.pending && this.pending.track === track && this.pending.complete ? this.pending : null;
        if (!track || (this.pending && this.pending.track !== track)) this.pending = null;
        this.last = null;
        this.until = 0;
    }

    progress(v, now) {
        if (!front(v) || !this.track || (v.trackId != null && id(v.trackId) !== this.trackId) ||
            (v.menuEntry != null && id(v.menuEntry) !== this.entry)) return;
        const elapsed = Number(v.elapsed), total = Number(v.total);
        if (v.hasProgress === false || !(elapsed >= 0 && elapsed < total && total < 0xfffffff0)) {
            this.until = 0;
            this.last = null;
            return;
        }
        // 前排媒体的进度跨音源通用。一次静止的初始读数不足以判断播放中。
        if (this.last !== null && elapsed > this.last) this.until = now + 6500;
        this.last = elapsed;
    }

    cover(v) {
        if (!front(v)) return;
        const track = key(v);
        if (!track) return;
        const bytes = v.coverArt, n = v.totalSize, start = v.offset;
        if (!Number.isInteger(n) || n < 1 || n > LIMIT) {
            if (this.track === track) this.art = null;
            if (this.pending && this.pending.track === track) this.pending = null;
            return;
        }
        if (!(Array.isArray(bytes) || bytes instanceof Uint8Array) || !bytes.length ||
            !Number.isInteger(start) || start < 0 || start + bytes.length > n) return;
        const token = JSON.stringify([track, id(v.coverArtId), n]);
        const chunk = Buffer.from(bytes);
        if (this.art && this.art.token === token && this.art.data.slice(start, start + chunk.length).equals(chunk))
            return;
        let p = this.pending;
        if (!p || p.token !== token || p.complete) {
            if (this.track === track) this.art = null;
            this.pending = p = { token, track, data: Buffer.alloc(n), parts: [], size: 0 };
        }
        const end = start + chunk.length;
        for (const r of p.parts) {
            if (r.start === start && r.end === end && p.data.slice(start, end).equals(chunk)) return;
            if (start < r.end && end > r.start) {
                this.pending = null;
                return;
            }
        }
        if (p.parts.length >= 512) { this.pending = null; return; }
        chunk.copy(p.data, start);
        p.parts.push({ start, end });
        p.size += chunk.length;
        if (p.size === n) {
            p.complete = true;
            if (track === this.track) this.art = p;
        }
    }
}

module.exports = { Media };

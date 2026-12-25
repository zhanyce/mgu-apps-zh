// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const LIMIT = 1024 * 1024;
function id(v) {
    if (v && typeof v === 'object' && v.value != null) v = v.value;
    if (typeof v === 'string' || Number.isSafeInteger(v)) return String(v);
    if (v && Number.isInteger(v.high) && Number.isInteger(v.low))
        return v.high === 0 ? String(v.low >>> 0) : v.high + ':' + v.low;
    return null;
}

function front(v) {
    if (!v) return false;
    let sink = v.sink;
    if (sink && typeof sink === 'object') sink = sink.name || sink.value;
    return sink == null || sink === 0 || sink === '0' || sink === 'FRONT';
}

function bytes(v) {
    if (v && !Array.isArray(v) && !(v instanceof Uint8Array))
        v = v.byteBufferValue || v.binaryValue || v.bytes || v.data;
    if (!(Array.isArray(v) || v instanceof Uint8Array) || !v.length || v.length > LIMIT) return null;
    return Buffer.isBuffer(v) ? v : Buffer.from(v);
}

function same(a, b) {
    return a == null || b == null || a === b;
}

// 最多保留当前曲目和一份先于元数据到达的封面。用区间检查乱序、重传和重叠的分片。
class Media {
    constructor() {
        this.track = this.pending = this.art = this.last = null;
        this.lines = [];
        this.revision = this.until = 0;
        this.issue = '未收到封面';
    }

    accepts(p) {
        if (!this.track || !same(p.entry, this.entry) || !same(p.trackId, this.trackId) ||
            !same(p.coverId, this.coverId)) return false;
        return p.revision === this.revision || (p.trackId != null && p.trackId === this.trackId) ||
            (p.coverId != null && p.coverId === this.coverId);
    }

    metadata(v) {
        if (!front(v)) return;
        const fields = [v.firstLineText, v.secondLineText, v.thirdLineText, v.threeRowText];
        this.lines = fields.filter(f => typeof f === 'string').join('\n').split(/[\r\n]+/)
            .map(f => f.replace(/\0/g, '').trim().slice(0, 512)).filter(Boolean);
        const trackId = id(v.trackId), entry = id(v.menuEntry), coverId = id(v.coverArtId);
        const empty = !this.lines.length && (trackId === null || fields.some(f => typeof f === 'string'));
        const combined = typeof v.secondLineText === 'string' && /.+[-–—].+/.test(v.secondLineText)
            ? v.secondLineText : '';
        const track = empty ? null : JSON.stringify([entry, trackId, coverId,
            combined || (trackId == null ? this.lines.join('\n') : null)]);
        if (track === this.track) return;
        // 歌词滚动时某些播放器也变更曲目编号。保留播放进度，封面仍需通过新曲目的检查。
        const rolling = track && combined && this.combined === combined && entry === this.entry;
        const reused = this.track && trackId === this.trackId && entry === this.entry && combined !== this.combined;
        this.combined = combined;
        this.revision++;
        this.track = track;
        this.trackId = trackId;
        this.entry = entry;
        this.coverId = coverId;
        if (this.pending && (reused || !this.accepts(this.pending))) this.pending = null;
        this.art = this.pending && this.pending.complete ? this.pending : null;
        this.issue = '未收到封面';
        if (!rolling) {
            this.last = null;
            this.until = 0;
        }
    }

    progress(v, now) {
        if (!front(v) || !this.track || !same(id(v.trackId), this.trackId) ||
            !same(id(v.menuEntry), this.entry)) return;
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

    cover(v, current) {
        if (!front(v)) return;
        const owner = { entry: id(v.menuEntry), trackId: id(v.trackId), coverId: id(v.coverArtId),
            revision: this.revision };
        this.packet = [owner.entry, owner.trackId, owner.coverId].map(k => k == null ? '-' : '+').join('') +
            ' ' + (v.offset || 0) + '/' + (v.totalSize == null ? '?' : v.totalSize);
        // 无曲目标识的响应只能来自本次主动读取，或与当前曲目明确给出的封面编号相符。
        if (owner.trackId == null && !(owner.coverId && owner.coverId === this.coverId) && !current) {
            this.issue = '缺少曲目标识';
            return;
        }
        const matches = this.accepts(owner);
        if (!owner.trackId && !matches) return;
        if (current && !matches) {
            this.issue = '曲目标识不符';
            return;
        }
        const chunk = bytes(v.coverArt) || bytes(v.data) || bytes(v.image) || bytes(v.bytes) ||
            bytes(v.imageData) || bytes(v.binaryData);
        const n = (v.totalSize == null || v.totalSize === 0) && chunk ? chunk.length : v.totalSize;
        const start = v.offset == null ? 0 : v.offset;
        if (!chunk || !Number.isInteger(n) || n < 1 || n > LIMIT ||
            !Number.isInteger(start) || start < 0 || start + chunk.length > n) {
            this.issue = n > LIMIT ? '封面过大' : n ? '分片格式异常' : '封面为空';
            if (matches && !current && !n) this.art = this.pending = null;
            return;
        }
        const token = JSON.stringify([owner.entry, owner.trackId, owner.coverId, n]);
        if (this.art && this.art.token === token && this.art.data.slice(start, start + chunk.length).equals(chunk))
            return;
        let p = this.pending;
        if (!p || p.token !== token || p.complete) {
            if (matches) this.art = null;
            this.pending = p = Object.assign(owner, { token, data: Buffer.alloc(n), parts: [], size: 0 });
        }
        const end = start + chunk.length;
        for (const r of p.parts) {
            if (r.start === start && r.end === end && p.data.slice(start, end).equals(chunk)) return;
            if (start < r.end && end > r.start) {
                this.issue = '分片重叠';
                this.pending = null;
                return;
            }
        }
        if (p.parts.length >= 512) { this.pending = null; return; }
        chunk.copy(p.data, start);
        p.parts.push({ start, end });
        p.size += chunk.length;
        this.issue = matches ? '已收 ' + p.size + '/' + n : '曲目标识不符';
        if (p.size === n) {
            p.complete = true;
            if (matches) this.art = p;
        }
    }
}

module.exports = { Media, bytes, LIMIT };

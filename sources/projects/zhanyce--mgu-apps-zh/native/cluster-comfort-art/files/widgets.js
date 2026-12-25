// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aref，许可见 LICENSE-Aref.txt。
// 节选自 kit/runtime/hmi_widgets.js，来源见 SOURCE.json。按页查找 ID7 标识符，解析 PBW 组件和参数。
// 在原版基础上限制了扫描范围与字段数量，只保留卡片分析所需的接口。
'use strict';
const fs = require('fs');
const ANCHOR = Buffer.from('\0eGfxIdWidgetType_eWidgetType_EmbeddedSurface\0', 'latin1');
const CHUNK = 4 * 1024 * 1024, PAGE = 64 * 1024, PAGES = 96;

const later = () => new Promise((r) => setImmediate(r));
function ReadError(where, e) { const x = new Error(where + ': ' + (e.code || e.message)); x.code = e.code || 'READ'; x.where = where; return x; }

// 按页读取主机程序。
class Paged {
    constructor(file) {
        try { this.fd = fs.openSync(file, 'r'); this.size = fs.fstatSync(this.fd).size; } catch (e) { throw ReadError(file, e); }
        this.pages = new Map();
    }
    close() { try { fs.closeSync(this.fd); } catch (e) { /* 已关闭 */ } }
    page(i) {
        let p = this.pages.get(i);
        if (p) { this.pages.delete(i); this.pages.set(i, p); return p; }
        p = Buffer.alloc(Math.min(PAGE, Math.max(0, this.size - i * PAGE)));
        fs.readSync(this.fd, p, 0, p.length, i * PAGE);
        this.pages.set(i, p);
        if (this.pages.size > PAGES) this.pages.delete(this.pages.keys().next().value);
        return p;
    }
    bytes(off, len) {
        if (off < 0 || off + len > this.size) return null;
        const first = Math.floor(off / PAGE), last = Math.floor((off + len - 1) / PAGE);
        if (first === last) { const p = this.page(first); return p.slice(off - first * PAGE, off - first * PAGE + len); }
        const out = Buffer.alloc(len);
        for (let i = first, o = 0; i <= last; i++) {
            const p = this.page(i), s = i === first ? off - first * PAGE : 0, e = Math.min(p.length, off + len - i * PAGE);
            p.copy(out, o, s, e); o += e - s;
        }
        return out;
    }
    u64(off) { const b = this.bytes(off, 8); return b ? b.readUInt32LE(0) + b.readUInt32LE(4) * 0x100000000 : -1; }
    // 分块查找字节串，每轮留出时间处理事件。
    async find(needle, yieldMs) {
        const out = [], buf = Buffer.alloc(CHUNK + needle.length);
        let t0 = Date.now();
        for (let base = 0; base < this.size; base += CHUNK) {
            const n = fs.readSync(this.fd, buf, 0, Math.min(buf.length, this.size - base), base);
            const view = buf.slice(0, n);
            for (let i = view.indexOf(needle); i >= 0 && i < CHUNK; i = view.indexOf(needle, i + 1)) {
                if (out.length >= 64) throw new Error('too many anchors');
                out.push(base + i);
            }
            if (Date.now() - t0 > yieldMs) { await later(); t0 = Date.now(); }
        }
        return out;
    }
}

async function identifiers(file, yieldMs) {
    const f = new Paged(file);
    try {
        if (f.size > 512 * 1024 * 1024) throw new Error('size');
        const magic = f.bytes(0, 6);
        if (!magic || magic.toString('hex') !== '7f454c460201') throw new Error('unsupported ELF');
        const phoff = f.u64(0x20), hdr = f.bytes(0x36, 4);
        if (!hdr) throw new Error('not an ELF file');
        const phentsize = hdr.readUInt16LE(0), phnum = hdr.readUInt16LE(2), loads = [];
        if (phentsize < 56 || phnum > 512 || phoff < 0 || phoff + phnum * phentsize > f.size) throw new Error('ELF header');
        for (let i = 0; i < phnum; i++) {
            const h = phoff + i * phentsize, ty = f.bytes(h, 4);
            if (ty && ty.readUInt32LE(0) === 1) loads.push({ off: f.u64(h + 8), vaddr: f.u64(h + 16), size: f.u64(h + 32) });
        }
        const toOff = (va) => { const l = loads.find((s) => va >= s.vaddr && va < s.vaddr + s.size); return l ? va - l.vaddr + l.off : -1; };
        const toVaddr = (off) => { const l = loads.find((s) => off >= s.off && off < s.off + s.size); return l ? off - l.off + l.vaddr : -1; };
        const nameAt = (ptrOff) => {
            if (ptrOff < 0 || ptrOff + 8 > f.size) return null;
            const off = toOff(f.u64(ptrOff));
            if (off < 0) return null;
            const b = f.bytes(off, Math.min(1024, f.size - off));
            if (!b || b.toString('latin1', 0, 6) !== 'eGfxId') return null;
            const end = b.indexOf(0);
            return end > 0 ? b.toString('latin1', 0, end) : null;
        };
        const anchors = await f.find(ANCHOR, yieldMs);
        let best = new Map();
        for (const a of anchors) {
            const va = toVaddr(a + 1);
            if (va < 0) continue;
            const ptr = Buffer.alloc(8);
            ptr.writeUInt32LE(va % 0x100000000, 0); ptr.writeUInt32LE(Math.floor(va / 0x100000000), 4);
            for (const e of await f.find(ptr, yieldMs)) {
                if (e % 8) continue;
                let start = e;
                while (nameAt(start - 8)) {
                    if (e - start >= 8 * 350000) throw new Error('table size');
                    start -= 8;
                }
                const ids = new Map();
                for (let off = start, name; (name = nameAt(off)); off += 8) {
                    if (off - start >= 8 * 350000) throw new Error('table size');
                    if (!ids.has(name)) ids.set(name, (off - start) / 8 + 1);
                }
                if (ids.size > best.size) best = ids;
                await later();
            }
        }
        if (best.size < 1000) throw new Error('no identifier table in ' + file);
        return best;
    } finally { f.close(); }
}

// 只解码需要的 protobuf 字段。
function varint(b, o) {
    let n = 0, mul = 1, i = o;
    for (;;) {
        if (i >= b.length || i - o > 9) return null;
        const c = b[i++];
        n += (c & 0x7f) * mul; mul *= 128;
        if (!(c & 0x80)) return { n, end: i };
    }
}
function fields(b) {
    const out = [];
    let o = 0;
    while (o < b.length) {
        if (out.length >= 32000) return null;
        const k = varint(b, o);
        if (!k || k.n < 8) return null;
        const f = Math.floor(k.n / 8), wt = k.n % 8;
        o = k.end;
        if (wt === 0) { const v = varint(b, o); if (!v) return null; out.push({ f, wt, v: v.n }); o = v.end; }
        else if (wt === 1) { if (o + 8 > b.length) return null; out.push({ f, wt, raw: b.slice(o, o + 8) }); o += 8; }
        else if (wt === 5) { if (o + 4 > b.length) return null; out.push({ f, wt, raw: b.slice(o, o + 4) }); o += 4; }
        else if (wt === 2) {
            const l = varint(b, o);
            if (!l || l.end + l.n > b.length) return null;
            out.push({ f, wt, raw: b.slice(l.end, l.end + l.n) }); o = l.end + l.n;
        } else return null;
    }
    return out;
}

class Namer {
    constructor(ids) { this.byNum = new Map(); ids.forEach((n, name) => { if (!this.byNum.has(n)) this.byNum.set(n, name); }); }
    name(n) { return this.byNum.get(n) || null; }
    ref(b) { const x = fields(b); return x && x.length === 1 && x[0].f === 1 && x[0].wt === 0 ? this.name(x[0].v) : null; }
}

// PBW 顶层字段 1 保存组件定义，定义的字段 1 是类型。
function definitions(buf, nm) {
    const top = fields(buf);
    if (!top) return [];
    return top.filter((x) => x.f === 1 && x.wt === 2).map((x) => {
        const y = fields(x.raw), head = y && y.find((z) => z.f === 1 && z.wt === 2);
        return { name: head ? nm.ref(head.raw) : null, raw: x.raw };
    }).filter((d) => d.name);
}

// 子组件参数区分动态绑定和常量。
function children(raw, nm) {
    return (fields(raw) || []).filter((x) => x.f === 3 && x.wt === 2).map((x) => {
        const c = fields(x.raw) || [];
        const one = (f) => { const y = c.find((z) => z.f === f && z.wt === 2); return y ? nm.ref(y.raw) : null; };
        const params = c.filter((z) => z.f === 3 && z.wt === 2).map((z) => {
            const pf = fields(z.raw) || [], pn = pf.find((q) => q.f === 1 && q.wt === 2), pv = pf.find((q) => q.f === 2 && q.wt === 2);
            const param = pn ? nm.ref(pn.raw) : null;
            if (!pv) return { param };
            const vf = fields(pv.raw) || [], src = vf.find((q) => q.f === 1 && q.wt === 2), bound = src ? nm.ref(src.raw) : null;
            return bound ? { param, bound } : { param, set: true };
        });
        return { name: one(1), type: one(2), params };
    });
}

module.exports = { identifiers, Namer, definitions, children };

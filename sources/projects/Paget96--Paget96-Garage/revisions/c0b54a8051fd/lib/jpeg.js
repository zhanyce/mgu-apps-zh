'use strict';
/*
 * jpeg.js - Paget96 Garage: a small JPEG decoder for pictures an app is handed as a file, such as the album cover a
 * phone sends over Bluetooth (T636, for T442's Now playing page). Pure JavaScript, no native part, Node 8 and up.
 *
 *   const Jpeg = require('../../lib/jpeg');
 *   const img = Jpeg.decode(buf, { max: 200 });
 *   if (img.error) log.info('cover: ' + img.error);
 *   else REC.setImage(id, img.w, img.h, img.data);        // or cv.drawImage(img.data, img.w, img.h, x, y, w, h)
 *
 * decode(buf, opts) -> { w, h, data } with data the opaque RGBA bytes (Uint8Array, w * h * 4), or { error } in plain
 * words. Never throws. opts:
 *   max        the longest side of the picture handed back; a larger one is shrunk, each pixel the mean of the
 *              pixels it covers (a 500 px cover for a 200 px sleeve). Left out: the picture's own size.
 *   maxPixels  the largest picture decoded at all (width x height), so a huge file cannot fill the memory; default
 *              2048 x 2048. A larger one comes back as an error before any pixel is decoded.
 *
 * What it reads: baseline and extended sequential JPEG (SOF0, SOF1) with Huffman coding, 8 bit samples, grey or three
 * components (YCbCr, or RGB when an Adobe marker or the component ids say so), any sampling factors (4:4:4, 4:2:2,
 * 4:2:0 and the rest), restart intervals, several scans. Not read, each an error: progressive (SOF2, which some phones
 * send for large covers), lossless, arithmetic coding, 12 bit samples, CMYK. The EXIF turn of a photo is not applied:
 * a cover is drawn upright.
 *
 * Cost: it runs in one go on the app's thread, about 180 ms for 1000 x 1000 on a PC (several times that on a head
 * unit), a 200 x 200 Bluetooth thumbnail a small part of it. Decode once per picture, keep the result, and never in a
 * frame's draw. Its output matches libjpeg within a step or two (libjpeg smooths shared colour, this takes the nearest).
 */

const DEFAULT_MAX_PIXELS = 2048 * 2048;

// the zigzag order: ZIG[k] is the natural (row major) place of the k-th coefficient in the file
const ZIG = new Int32Array([
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21,
    28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61,
    54, 47, 55, 62, 63]);

// the inverse DCT's table: COS[x * 8 + u] = c(u) / 2 * cos((2x + 1) u pi / 16)
const COS = new Float64Array(64);
for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) COS[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) / 2 * Math.cos((2 * x + 1) * u * Math.PI / 16);

function fail(msg) { const e = new Error(msg); e.jpeg = true; return e; }

/** A Huffman table from the 16 code length counts and the symbols, as maxcode / valptr / mincode by length. */
function huffTable(counts, symbols) {
    const maxcode = new Int32Array(18).fill(-1), valptr = new Int32Array(17), mincode = new Int32Array(17);
    let code = 0, k = 0;
    for (let l = 1; l <= 16; l++) {
        const n = counts[l - 1];
        if (n) { valptr[l] = k; mincode[l] = code; code += n; k += n; maxcode[l] = code - 1; }
        code <<= 1;
    }
    maxcode[17] = 0x7fffffff;
    return { maxcode: maxcode, valptr: valptr, mincode: mincode, symbols: symbols };
}

/** Reads the entropy coded bits from pos on; stops at a marker and then gives zeros, as the standard asks. */
function BitReader(buf, pos) {
    this.buf = buf; this.pos = pos; this.acc = 0; this.n = 0; this.marker = false;
}
BitReader.prototype.bit = function () {
    if (this.n === 0) {
        const b = this.buf;
        let v = 0;
        if (!this.marker && this.pos < b.length) {
            v = b[this.pos];
            if (v === 0xff) {
                const nx = this.pos + 1 < b.length ? b[this.pos + 1] : 0xd9;
                if (nx === 0) this.pos += 2;            // a stuffed 0xFF
                else { this.marker = true; v = 0; }      // a marker: leave it for the caller
            } else this.pos++;
        }
        this.acc = v; this.n = 8;
    }
    this.n--;
    return (this.acc >> this.n) & 1;
};
BitReader.prototype.bits = function (count) { let v = 0; for (let i = 0; i < count; i++) v = (v << 1) | this.bit(); return v; };
BitReader.prototype.huff = function (t) {
    let code = this.bit(), l = 1;
    while (code > t.maxcode[l]) {
        if (++l > 16) throw fail('the picture is damaged (a code that is in no table)');
        code = (code << 1) | this.bit();
    }
    const s = t.symbols[t.valptr[l] + code - t.mincode[l]];
    if (s === undefined) throw fail('the picture is damaged (a code that is in no table)');
    return s;
};
/** The next marker at or after the reader: its byte after 0xFF and its place. */
BitReader.prototype.nextMarker = function () {
    const b = this.buf;
    let p = this.pos;
    while (p + 1 < b.length) {
        if (b[p] === 0xff && b[p + 1] !== 0 && b[p + 1] !== 0xff) return { m: b[p + 1], at: p };
        p++;
    }
    return { m: -1, at: b.length };
};

function extend(v, t) { return v < (1 << (t - 1)) ? v - (1 << t) + 1 : v; }

/** One 8 x 8 block: Huffman decode, dequantise, inverse DCT, written into the component's plane at (bx, by). */
function decodeBlock(br, c, bx, by, zz, tmp) {
    zz.fill(0);
    const q = c.q;
    const t = br.huff(c.dc);
    c.pred += t === 0 ? 0 : extend(br.bits(t), t);
    zz[0] = c.pred * q[0];
    for (let k = 1; k < 64;) {
        const rs = br.huff(c.ac), r = rs >> 4, s = rs & 15;
        if (s === 0) { if (r === 15) { k += 16; continue; } break; }
        k += r;
        if (k > 63) throw fail('the picture is damaged (a block runs over its end)');
        zz[ZIG[k]] = extend(br.bits(s), s) * q[k];
        k++;
    }
    // rows, then columns
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            let v = 0;
            for (let u = 0; u < 8; u++) v += COS[x * 8 + u] * zz[y * 8 + u];
            tmp[y * 8 + x] = v;
        }
    }
    const pw = c.pw, plane = c.plane, ox = bx * 8, oy = by * 8;
    for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 8; y++) {
            let v = 0;
            for (let u = 0; u < 8; u++) v += COS[y * 8 + u] * tmp[u * 8 + x];
            v = Math.round(v + 128);
            plane[(oy + y) * pw + ox + x] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
    }
}

function u16(b, p) { return (b[p] << 8) | b[p + 1]; }

function parse(buf, opts) {
    if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw fail('not a JPEG picture');
    const qt = [], dcT = [], acT = [];
    let frame = null, restart = 0, adobe = -1, pos = 2, scans = 0;
    for (;;) {
        // find the next marker (fill bytes 0xFF are allowed before it)
        while (pos < buf.length && buf[pos] !== 0xff) pos++;
        while (pos < buf.length && buf[pos] === 0xff) pos++;
        if (pos >= buf.length) break;
        const m = buf[pos++];
        if (m === 0xd9) break;                                   // the end
        if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) continue;
        if (pos + 2 > buf.length) throw fail('the picture is cut short');
        const len = u16(buf, pos), end = pos + len;
        if (len < 2 || end > buf.length) throw fail('the picture is cut short');
        let p = pos + 2;
        if (m === 0xdb) {                                        // quantisation tables
            while (p < end) {
                const pq = buf[p] >> 4, tq = buf[p] & 15; p++;
                if (tq > 3) throw fail('the picture is damaged (a fifth quantisation table)');
                const t = new Int32Array(64);
                for (let i = 0; i < 64; i++) { t[i] = pq ? u16(buf, p) : buf[p]; p += pq ? 2 : 1; }
                qt[tq] = t;
            }
        } else if (m === 0xc4) {                                 // Huffman tables
            while (p < end) {
                const tc = buf[p] >> 4, th = buf[p] & 15; p++;
                if (th > 3 || tc > 1) throw fail('the picture is damaged (a Huffman table out of range)');
                const counts = buf.slice(p, p + 16); p += 16;
                let n = 0; for (let i = 0; i < 16; i++) n += counts[i];
                if (p + n > end) throw fail('the picture is damaged (a Huffman table runs over)');
                const t = huffTable(counts, Array.prototype.slice.call(buf, p, p + n)); p += n;
                (tc === 0 ? dcT : acT)[th] = t;
            }
        } else if (m === 0xdd) restart = u16(buf, p);            // restart interval
        else if (m === 0xee && len >= 14 && String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3], buf[p + 4]) === 'Adobe') adobe = buf[p + 11];
        else if (m === 0xc0 || m === 0xc1) {
            if (frame) throw fail('the picture is damaged (two frames)');
            if (buf[p] !== 8) throw fail('a ' + buf[p] + ' bit JPEG is not read here, only 8 bit');
            const h = u16(buf, p + 1), w = u16(buf, p + 3), nf = buf[p + 5];
            if (!w || !h) throw fail('the picture has no size');
            if (nf !== 1 && nf !== 3) throw fail(nf === 4 ? 'a CMYK JPEG is not read here' : 'a JPEG with ' + nf + ' components is not read here');
            const max = opts.maxPixels || DEFAULT_MAX_PIXELS;
            if (w * h > max) throw fail('the picture is too large (' + w + ' x ' + h + ')');
            const comps = [];
            let hmax = 1, vmax = 1;
            for (let i = 0; i < nf; i++) {
                const q = p + 6 + i * 3, hs = buf[q + 1] >> 4, vs = buf[q + 1] & 15;
                if (hs < 1 || hs > 4 || vs < 1 || vs > 4) throw fail('the picture is damaged (a sampling factor out of range)');
                comps.push({ id: buf[q], h: hs, v: vs, tq: buf[q + 2] });
                hmax = Math.max(hmax, hs); vmax = Math.max(vmax, vs);
            }
            const mx = Math.ceil(w / (8 * hmax)), my = Math.ceil(h / (8 * vmax));
            comps.forEach((c) => {
                c.bw = Math.ceil(Math.ceil(w * c.h / hmax) / 8);  // blocks a line holds of picture (a scan of this alone)
                c.bh = Math.ceil(Math.ceil(h * c.v / vmax) / 8);
                c.pw = mx * c.h * 8;                              // the plane holds whole MCUs
                c.ph = my * c.v * 8;
                c.plane = new Uint8Array(c.pw * c.ph);
            });
            frame = { w: w, h: h, comps: comps, hmax: hmax, vmax: vmax, mx: mx, my: my };
        } else if (m >= 0xc2 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
            throw fail(m === 0xc2 || m === 0xc6 ? 'a progressive JPEG is not read here' : 'this kind of JPEG is not read here (SOF' + (m - 0xc0) + ')');
        } else if (m === 0xda) {                                 // a scan
            if (!frame) throw fail('the picture is damaged (a scan before its frame)');
            const ns = buf[p], sc = [];
            for (let i = 0; i < ns; i++) {
                const id = buf[p + 1 + i * 2], tt = buf[p + 2 + i * 2];
                const c = frame.comps.find((x) => x.id === id);
                if (!c) throw fail('the picture is damaged (a scan of a component it does not have)');
                c.dc = dcT[tt >> 4]; c.ac = acT[tt & 15]; c.q = qt[c.tq];
                if (!c.dc || !c.ac || !c.q) throw fail('the picture is damaged (a table it never gave)');
                sc.push(c);
            }
            const br = new BitReader(buf, end);
            decodeScan(br, frame, sc, restart);
            scans++;
            const nm = br.nextMarker();
            pos = nm.at;
            continue;
        }
        pos = end;
    }
    if (!frame) throw fail('not a JPEG picture (no frame)');
    if (!scans) throw fail('the picture is cut short (no picture data)');
    return toRgba(frame, adobe);
}

function decodeScan(br, f, sc, restart) {
    const zz = new Float64Array(64), tmp = new Float64Array(64);
    sc.forEach((c) => { c.pred = 0; });
    const single = sc.length === 1;
    const total = single ? sc[0].bw * sc[0].bh : f.mx * f.my;
    for (let n = 0; n < total; n++) {
        if (restart && n > 0 && n % restart === 0) {
            // a restart: drop the bits left, step over the RSTn marker, predictions back to 0
            const nm = br.nextMarker();
            if (nm.m >= 0xd0 && nm.m <= 0xd7) { br.pos = nm.at + 2; }
            else if (nm.m >= 0) br.pos = nm.at;
            br.n = 0; br.marker = false;
            sc.forEach((c) => { c.pred = 0; });
        }
        if (single) {
            const c = sc[0];
            decodeBlock(br, c, n % c.bw, (n / c.bw) | 0, zz, tmp);
        } else {
            const mx = n % f.mx, my = (n / f.mx) | 0;
            for (let i = 0; i < sc.length; i++) {
                const c = sc[i];
                for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) decodeBlock(br, c, mx * c.h + h, my * c.v + v, zz, tmp);
            }
        }
    }
}

function toRgba(f, adobe) {
    const w = f.w, h = f.h, out = new Uint8Array(w * h * 4), cs = f.comps;
    // a component's sample for a pixel: its plane holds it at h / hmax across and v / vmax down (nearest)
    const col = cs.map((c) => { const a = new Int32Array(w); for (let x = 0; x < w; x++) a[x] = (x * c.h / f.hmax) | 0; return a; });
    const rgb = cs.length === 3 && (adobe === 0 || (adobe < 0 && cs[0].id === 0x52 && cs[1].id === 0x47 && cs[2].id === 0x42));
    for (let y = 0; y < h; y++) {
        const rows = cs.map((c) => ((y * c.v / f.vmax) | 0) * c.pw);
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4;
            if (cs.length === 1) { const g = cs[0].plane[rows[0] + col[0][x]]; out[o] = g; out[o + 1] = g; out[o + 2] = g; }
            else {
                const a = cs[0].plane[rows[0] + col[0][x]], b = cs[1].plane[rows[1] + col[1][x]], c = cs[2].plane[rows[2] + col[2][x]];
                if (rgb) { out[o] = a; out[o + 1] = b; out[o + 2] = c; }
                else {
                    const cb = b - 128, cr = c - 128;
                    const r = Math.round(a + 1.402 * cr), g = Math.round(a - 0.344136 * cb - 0.714136 * cr), bl = Math.round(a + 1.772 * cb);
                    out[o] = r < 0 ? 0 : r > 255 ? 255 : r;
                    out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
                    out[o + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
                }
            }
            out[o + 3] = 255;
        }
    }
    return { w: w, h: h, data: out };
}

/** The picture shrunk so its longest side is max, each new pixel the mean of the pixels it covers. */
function shrink(img, max) {
    const w = img.w, h = img.h, k = max / Math.max(w, h);
    if (!(k < 1)) return img;
    const ow = Math.max(1, Math.round(w * k)), oh = Math.max(1, Math.round(h * k)), out = new Uint8Array(ow * oh * 4), d = img.data;
    for (let oy = 0; oy < oh; oy++) {
        const y0 = Math.floor(oy * h / oh), y1 = Math.max(y0 + 1, Math.floor((oy + 1) * h / oh));
        for (let ox = 0; ox < ow; ox++) {
            const x0 = Math.floor(ox * w / ow), x1 = Math.max(x0 + 1, Math.floor((ox + 1) * w / ow));
            let r = 0, g = 0, b = 0;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
            const n = (y1 - y0) * (x1 - x0), o = (oy * ow + ox) * 4;
            out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = 255;
        }
    }
    return { w: ow, h: oh, data: out };
}

function decode(buf, opts) {
    opts = opts || {};
    try {
        const img = parse(buf, opts);
        return opts.max > 0 ? shrink(img, opts.max) : img;
    } catch (e) {
        return { error: e && e.jpeg ? e.message : 'the picture could not be read (' + (e && e.message) + ')' };
    }
}

module.exports = { decode: decode, shrink: shrink, DEFAULT_MAX_PIXELS: DEFAULT_MAX_PIXELS };

// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Robert Nisipeanu
/**
 * Node 8 client for the cluster render service (../PROTOCOL.md): an app's
 * layers on the instrument cluster and the HUD. Copy this file into an app's
 * src/ and bundle it like any other module; it needs only the `net` and
 * `events` builtins.
 *
 *   const { ClusterRender } = require('./cluster_render_client.js');
 *   const cr = new ClusterRender('robertn_myapp');
 *   const badge = cr.image({ target: 'panel', klass: 'overlay', x: 1700, y: 40, w: 160, h: 64, iw: 160, ih: 64 });
 *   cr.on('layer', (ref, state, reason) => { ... });   // shown, waiting, suspended, stalled, hidden, error
 *   cr.on('target', (name, state, holder, reason, guideDisabled) => { ... });
 *   cr.on('budget', (capKb, maxKb, reason) => { ... });
 *   cr.on('ready', () => cr.pixels(badge, null, rgba));   // after every (re)connect
 *   cr.connect();
 *   ...
 *   cr.pixels(badge, [{ x: 0, y: 0, w: 40, h: 64 }], changedRows);   // only what changed
 *   cr.set(badge, { visible: false, rotate: 15 });
 *   cr.host('panel', { target: 'map', x: 600, y: 120, w: 720, h: 480 });   // Waze's map under our panel layers (0.8.2)
 *   cr.on('hosting', (target, ev) => { ... });   // ev.state 'live' or 'waiting', ev.reason
 *   cr.unhost('map');
 *
 *   const font = cr.asset({ target: 'panel', format: 'r8', w: 256, h: 128 });
 *   cr.pixels(font, null, glyphs);
 *   const label = cr.effect({ target: 'panel', x: 40, y: 600, w: 300, h: 60, fs: GLYPH_FS, time: true });
 *   cr.bind(label, 'u_atlas', font);
 *   cr.uniform(label, 'u_cells', cells, { type: 'vec4' });
 *   const car = cr.mesh({ target: 'panel', x: 700, y: 200, w: 520, h: 400, cz: 6 });
 *   cr.part(car, 1, { vs: LIT_VS, fs: LIT_FS });
 *   cr.geometry(car, 1, { positions, normals, indices });
 *   cr.animate(car, { part: 1, property: 'rotate', keys: '0:0,0,0 4000:0,360,0', loop: true });
 *   cr.close();
 *
 * Nothing blocks and nothing queues without bound. The client reconnects
 * whenever the service goes, makes every asset and layer again with its last
 * settings: uniforms, mesh parts with their geometry and transforms, binds
 * and animations, and sends each image layer and asset whole; 'ready' then
 * asks the app for anything else. An image layer or asset is kept here
 * whole: what changed since it last went is sent as one update when the
 * socket takes it. A video frame not yet sent is replaced by the next
 * (newest wins).
 */
'use strict';

const net = require('net');
const EventEmitter = require('events');

const DEFAULT_PATH = '/dev/shm/cluster-render/render.sock';
const PROTO = 1;
const JSON_T = 0x4a;    /* 'J' */
const FRAME_T = 0x46;   /* 'F' */
const MESH_T = 0x4d;    /* 'M' */
const MAX_DIRTY = 16;
const BACKOFF_MS = [250, 500, 1000, 2000];
// others_fps (cluster-render 0.8.0): 15-60 while the layer is shown, the other apps' videos (Waze's map) are written
// at most that often; send it only when this.othersFps (an older service ignores it)
const SET_KEYS = ['klass', 'z', 'x', 'y', 'w', 'h', 'visible', 'exclusive', 'prewarm', 'contend', 'guide_hold',
    'others_fps', 'opacity', 'rotate', 'sx', 'sy', 'px', 'py'];
const MESH_KEYS = ['projection', 'fov', 'ortho_h', 'near', 'far', 'cx', 'cy', 'cz', 'crx', 'cry', 'crz'];
const UNIFORM_WIDTH = { float: 1, vec2: 2, vec3: 3, vec4: 4, mat4: 16 };

function message(type, body) {
    const m = Buffer.alloc(5 + body.length);
    m.writeUInt32LE(body.length + 1, 0);
    m[4] = type;
    body.copy(m, 5);
    return m;
}

function jsonMessage(obj) {
    return message(JSON_T, Buffer.from(JSON.stringify(obj), 'utf8'));
}

/* A frame message: u32 ref, u64 id, u16 rect count, rects, pixels. */
function frameMessage(ref, id, rects, pixels) {
    const head = 14 + rects.length * 8;
    const body = Buffer.alloc(head + pixels.length);
    body.writeUInt32LE(ref >>> 0, 0);
    body.writeUInt32LE(id % 0x100000000, 4);
    body.writeUInt32LE(Math.floor(id / 0x100000000), 8);
    body.writeUInt16LE(rects.length, 12);
    rects.forEach((r, i) => {
        body.writeUInt16LE(r.x, 14 + i * 8);
        body.writeUInt16LE(r.y, 16 + i * 8);
        body.writeUInt16LE(r.w, 18 + i * 8);
        body.writeUInt16LE(r.h, 20 + i * 8);
    });
    pixels.copy(body, head);
    return message(FRAME_T, body);
}

/* A mesh message: u32 ref, part, vertices, indices, u8 mask, then the
 * float32 arrays and the u16 indices. */
function meshMessage(ref, part, g) {
    const v = g.positions.length / 3;
    const arrays = [g.positions, g.normals, g.texcoords, g.colors].filter((a) => a && a.length);
    const floats = arrays.reduce((n, a) => n + a.length, 0);
    const body = Buffer.alloc(17 + floats * 4 + g.indices.length * 2);
    body.writeUInt32LE(ref >>> 0, 0);
    body.writeUInt32LE(part >>> 0, 4);
    body.writeUInt32LE(v, 8);
    body.writeUInt32LE(g.indices.length, 12);
    body[16] = (g.normals && g.normals.length ? 1 : 0) | (g.texcoords && g.texcoords.length ? 2 : 0) |
        (g.colors && g.colors.length ? 4 : 0);
    let off = 17;
    arrays.forEach((a) => { for (let i = 0; i < a.length; i++, off += 4) body.writeFloatLE(a[i], off); });
    for (let i = 0; i < g.indices.length; i++, off += 2) body.writeUInt16LE(g.indices[i], off);
    return message(MESH_T, body);
}

function flag(v) { return v ? 1 : 0; }

/* A text layer's look as PROTOCOL.md "Text" has it: align, spacing, size, color ("r g b a", 0-1). */
function textFields(o) {
    return { align: o.align || 'left', spacing: o.spacing || 0, size: o.size || 0, color: [].concat(o.color || [1, 1, 1, 1]).join(' ') };
}

/* A string a text layer takes: at most 1024 bytes of UTF-8, no lone surrogate. */
function textOk(s) {
    if (Buffer.byteLength(s, 'utf8') > 1024) return false;
    return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
}

class ClusterRender extends EventEmitter {
    constructor(app, socketPath) {
        super();
        this.app = app;
        this.path = socketPath || DEFAULT_PATH;
        this.sock = null;
        this.ready = false;
        this.closed = true;
        this.backoff = 0;
        this.timer = null;
        this.layers = new Map();     /* ref -> { kind, opts, uniforms, parts, binds, anims, image, dirty, whole } */
        this.nextRef = 1;
        this.pendingFrames = new Map();   /* ref -> frame message waiting for the socket */
        this.blocked = false;
        this.inbuf = Buffer.alloc(0);
        this.backend = '';
        this.targets = '';
        this.othersFps = false;        /* the service knows a layer's others_fps (cluster-render 0.8.0) */
        this.curves = false;           /* cluster-render 0.8.5+: animations cheap to replace */
        this.hostLayers = false;       /* the service takes host() from layers (cluster-render 0.8.2) */
        this.layerHosts = new Map();   /* hosted target -> { into, msg }: sent again after each hello */
        this.texts = false;            /* the service takes fonts and text layers (cluster-render 0.8.11, hello text) */
        this.canCut = false;           /* the service takes cut-outs (cluster-render 0.8.19, hello cutout) */
        this.cuts = new Map();         /* target:id -> its cutout message: sent again after each hello */
    }

    connect() {
        this.closed = false;
        this._open();
    }

    close() {
        this.closed = true;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        if (this.sock) this.sock.destroy();
        this.sock = null;
        this.ready = false;
    }

    _open() {
        if (this.closed || this.sock) return;
        const sock = net.connect(this.path);
        this.sock = sock;
        this.blocked = false;
        this.connected = false;
        this.inbuf = Buffer.alloc(0);
        sock.on('connect', () => {
            /* Everything made before now goes in the replay below. */
            this.connected = true;
            this.quarantined = null;
            this._send({ op: 'hello', app: this.app, proto: PROTO });
            /* Assets first, so binds find them; binds and animations once
             * every layer and part is made. */
            [true, false].forEach((assets) => this.layers.forEach((l, ref) => {
                if ((l.kind === 'asset') !== assets || l.kind === 'font' || l.kind === 'text') return;
                this._send(this._layerMsg(ref, l));
                l.parts.forEach((p) => {
                    this._send(p.msg);
                    if (p.geometry) this._write(p.geometry);
                    if (p.transform) this._send(p.transform);
                });
                Object.keys(l.uniforms).forEach((k) => this._send(l.uniforms[k]));
                if ((l.kind === 'image' || l.kind === 'asset') && l.have) { l.whole = true; l.dirty = []; l.dirtyBytes = 0; }
            }));
            this.layers.forEach((l) => Object.keys(l.binds).forEach((k) => this._send(l.binds[k].msg)));
            this.layers.forEach((l) => { if (l.kind !== 'text') l.anims.forEach((m) => this._send(m)); });
        });
        /* A socket close() let go is not this.sock any more: its late events
         * are ignored. */
        sock.on('data', (d) => { if (this.sock === sock) this._data(d); });
        sock.on('drain', () => { if (this.sock === sock) { this.blocked = false; this._pump(); } });
        sock.on('error', () => {});
        sock.on('close', () => {
            if (this.sock !== sock) return;
            const wasReady = this.ready;
            this.sock = null;
            this.ready = false;
            this.connected = false;
            this.pendingFrames.clear();
            if (wasReady) this.emit('disconnected');
            if (this.closed) return;
            const ms = BACKOFF_MS[Math.min(this.backoff, BACKOFF_MS.length - 1)];
            this.backoff++;
            this.timer = setTimeout(() => { this.timer = null; this._open(); }, ms);
        });
    }

    _data(d) {
        this.inbuf = this.inbuf.length ? Buffer.concat([this.inbuf, d]) : d;
        let off = 0;
        while (this.inbuf.length - off >= 5) {
            const len = this.inbuf.readUInt32LE(off);
            if (len < 1 || len > 8 * 1024 * 1024) { this.sock.destroy(); return; }
            if (this.inbuf.length - off < 4 + len) break;
            const type = this.inbuf[off + 4];
            const body = this.inbuf.slice(off + 5, off + 4 + len);
            off += 4 + len;
            if (type !== JSON_T) continue;
            let ev;
            try { ev = JSON.parse(body.toString('utf8')); } catch (e) { continue; }
            this._event(ev);
        }
        this.inbuf = this.inbuf.slice(off);
    }

    _event(ev) {
        if (ev.ev === 'hello') {
            this.backend = ev.backend;
            this.targets = ev.targets;
            this.othersFps = ev.others_fps === 1;
            this.hostLayers = ev.host_layers === 1;
            /* cluster-render 0.8.5+ (eased curves): on iDrive 7 replacing an animation no longer makes every
             * animation of the target again, so an app may replace one many times a second */
            this.curves = ev.curves === 1;
            this.texts = ev.text === 1;
            this.canCut = ev.cutout === 1;
            this.ready = true;
            /* fonts and text layers wait for this hello (an older service never gets them): the fonts, then the
             * text layers, then their animations */
            if (this.texts) {
                [true, false].forEach((fonts) => this.layers.forEach((l, ref) => {
                    if ((l.kind === 'font' || l.kind === 'text') && (l.kind === 'font') === fonts) this._send(this._layerMsg(ref, l));
                }));
                this.layers.forEach((l) => { if (l.kind === 'text') l.anims.forEach((m) => this._send(m)); });
            }
            this.backoff = 0;
            /* after the layers, which went at connect (a host needs this app's layers over its rect) */
            if (this.hostLayers) this.layerHosts.forEach((h) => this._send(h.msg));
            if (this.canCut) this.cuts.forEach((m) => this._send(m));
            this._pump();
            this.emit('ready');
        } else if (ev.ev === 'layer') {
            this.emit('layer', ev.ref, ev.state, ev.reason);
        } else if (ev.ev === 'target') {
            this.emit('target', ev.target, ev.state, ev.holder, ev.reason, ev.guide_disabled === 1);
        } else if (ev.ev === 'budget') {
            this.emit('budget', ev.cap_kb_per_s, ev.max_kb_per_s, ev.reason);
        } else if (ev.ev === 'error') {
            /* a host refused: the service ended it, so it is not sent again (unless one into another target was sent since) */
            const lh = ev.op === 'host' && 'into' in ev ? this.layerHosts.get(ev.target) : null;
            if (lh && lh.into === ev.into) this.layerHosts.delete(ev.target);
            this.emit('refused', ev.op, ev.ref, ev.reason);
        } else if (ev.ev === 'status') {
            this.emit('status', ev.text);
        } else if (ev.ev === 'hosting') {
            this.emit('hosting', ev.target, ev);   /* this app's host: ev.state 'live' or 'waiting', ev.reason, ev.by */
        } else if (ev.ev === 'host') {
            this.emit('host', ev.target, ev);      /* where target is drawn now: ev.into, '' for its own slot */
        } else if (ev.ev === 'fps_cap') {
            this.emit('fps_cap', ev.fps || 0, ev.app || '');
        } else if (ev.ev === 'quarantine') {
            /* cluster-render 0.9.0: in place of the hello, to an app whose layers kept restarting the cluster or the
             * HUD; nothing it sends reaches the display until the next ignition cycle, so it sends nothing more on
             * this connection (a reconnect asks again) */
            this.quarantined = ev.reason || 'quarantine';
            this.ready = false;
            this.connected = false;
            this.emit('quarantine', this.quarantined);
        }
    }

    _send(obj) { this._write(jsonMessage(obj)); }

    _write(m) {
        if (!this.sock || !this.connected) return;
        if (!this.sock.write(m)) this.blocked = true;
    }

    /* Writes frames while the socket takes them: image changes first, then
     * the newest video frame of each layer. */
    _pump() {
        if (!this.sock || !this.ready) return;
        this.layers.forEach((l, ref) => {
            if (this.blocked || (l.kind !== 'image' && l.kind !== 'asset') || !(l.whole || l.dirty.length)) return;
            const rects = l.whole ? [] : l.dirty;
            let px;
            if (l.whole) {
                px = l.image;
            } else {
                const parts = [];
                rects.forEach((r) => {
                    for (let y = 0; y < r.h; y++) {
                        const start = ((r.y + y) * l.iw + r.x) * l.bpp;
                        parts.push(l.image.slice(start, start + r.w * l.bpp));
                    }
                });
                px = Buffer.concat(parts);
            }
            l.whole = false;
            l.dirty = [];
            l.dirtyBytes = 0;
            if (!this.sock.write(frameMessage(ref, 0, rects, px))) this.blocked = true;
        });
        for (const ref of Array.from(this.pendingFrames.keys())) {
            if (this.blocked) break;
            const m = this.pendingFrames.get(ref);
            this.pendingFrames.delete(ref);
            if (!this.sock.write(m)) this.blocked = true;
        }
    }

    _layerMsg(ref, l) {
        const o = l.opts;
        if (l.kind === 'asset') {
            return { op: 'asset', ref: ref, target: o.target, format: o.format || 'rgba8', w: o.w, h: o.h,
                sampling: o.sampling || 'nearest', wrap: o.wrap || 'clamp' };
        }
        if (l.kind === 'font') return l.msg;
        const m = { op: 'layer', ref: ref, target: o.target, kind: l.kind };
        this._setFields(m, o);
        if (l.kind === 'text') {
            m.font = o.font;
            m.max = o.max;
            Object.assign(m, textFields(o));
            m.text = l.text;
            return m;
        }
        if (l.kind === 'video') {
            ['vw', 'vh', 'fps', 'level_bits', 'dirty_threshold', 'settle_ms', 'stall_ms'].forEach((k) => {
                if (o[k] !== undefined) m[k] = o[k];
            });
            if (o.pan_blocks !== undefined) m.pan_blocks = flag(o.pan_blocks);
        } else if (l.kind === 'image') {
            m.iw = o.iw;
            m.ih = o.ih;
            if (o.fps !== undefined) m.fps = o.fps;
            if (o.sampling) m.sampling = o.sampling;
        } else if (l.kind === 'mesh') {
            MESH_KEYS.forEach((k) => { if (o[k] !== undefined) m[k] = o[k]; });
        } else {
            m.fs = o.fs;
            if (o.vs) m.vs = o.vs;
            if (o.time_fps !== undefined) m.time_fps = o.time_fps;
            if (o.time) m.time = 1;
        }
        return m;
    }

    _setFields(m, o) {
        SET_KEYS.forEach((k) => {
            if (o[k] === undefined) return;
            const key = k === 'klass' ? 'class' : k;
            m[key] = typeof o[k] === 'boolean' ? flag(o[k]) : o[k];
        });
    }

    _uniformMsg(ref, name, v) {
        return { op: 'uniform', ref: ref, name: name, v: v.join(' ') };
    }

    _add(kind, opts) {
        const o = Object.assign({}, opts);
        const l = { kind: kind, opts: o, uniforms: {}, parts: new Map(), binds: {}, anims: new Map(), nextAnim: 1,
            dirty: [], dirtyBytes: 0, whole: false, have: false };
        if (kind === 'image') {
            o.iw = o.iw || o.w;
            o.ih = o.ih || o.h;
            if (!(o.iw > 0 && o.ih > 0 && o.iw <= 1920 && o.ih <= 720)) return 0;
            l.iw = o.iw;
            l.ih = o.ih;
            l.bpp = 4;
        } else if (kind === 'asset') {
            // bytes a pixel; the ETC2 formats (cluster-render 0.5.8) are 4x4 blocks sent whole once: 16 or 8 bytes a block
            l.bpp = o.format === 'r8' || o.format === 'etc2rgba' ? 1 : o.format === 'etc2rgb' ? 0.5 : 4;
            if (/^etc2/.test(o.format || '') && (o.w % 4 || o.h % 4)) return 0;
            if (!(o.w > 0 && o.h > 0 && o.w <= 2048 && o.h <= 2048 && o.w * o.h * l.bpp <= 1920 * 720 * 4)) return 0;
            l.iw = o.w;
            l.ih = o.h;
        }
        if (l.bpp) l.image = Buffer.alloc(l.iw * l.ih * l.bpp);
        const ref = this.nextRef++;
        this.layers.set(ref, l);
        if (this.sock) this._send(this._layerMsg(ref, l));
        return ref;
    }

    /* opts: target, klass, z, x, y, w, h, visible, exclusive, prewarm,
     * contend, guide_hold, opacity, rotate, sx, sy, px, py, then per kind (see
     * PROTOCOL.md); an image's iw and ih default to its w and h; an
     * effect's time: true takes u_time from the renderer's clock. A mesh's:
     * projection, fov, ortho_h, near, far and its camera cx, cy, cz, crx,
     * cry, crz (degrees, right-handed). Returns the layer's ref, 0 when
     * refused. */
    video(opts) { return this._add('video', opts); }
    image(opts) { return this._add('image', opts); }
    effect(opts) { return this._add('effect', opts); }
    mesh(opts) { return this._add('mesh', opts); }
    /* opts: target, format ('rgba8', 'r8'), w, h (up to 2048), sampling
     * ('nearest', 'bilinear'), wrap ('clamp', 'repeat'). */
    asset(opts) { return this._add('asset', opts); }

    /*
     * Text (cluster-render 0.8.11, PROTOCOL.md "Text"; written for Zeiger from the protocol): a font is an r8 atlas
     * and its glyph table, sent once; a text layer then takes only its string. Both are held until a hello with text 1
     * and never sent to an older service (this.texts: the last hello had it).
     *
     * font(o): o.target, o.w, o.h, o.pixels (an r8 Buffer, w x h), o.line (the line's height in atlas px), o.glyphs
     * ('code:x,y,w,h,left,top,advance ...'), o.kerning, o.sdf. The atlas is an asset of the font's own, dropped with
     * it. Returns the font's ref, 0 when refused here.
     */
    font(o) {
        if (!o || !(o.line > 0) || !o.glyphs || !Buffer.isBuffer(o.pixels) || o.pixels.length !== o.w * o.h) return 0;
        const atlas = this.asset({ target: o.target, format: 'r8', w: o.w, h: o.h, sampling: 'bilinear' });
        if (!atlas) return 0;
        if (!this.pixels(atlas, null, o.pixels)) { this.drop(atlas); return 0; }
        const ref = this.nextRef++;
        const msg = { op: 'font', ref: ref, asset: atlas, line: o.line, glyphs: o.glyphs };
        if (o.kerning) msg.kerning = o.kerning;
        if (o.sdf) msg.sdf = o.sdf;
        this.layers.set(ref, { kind: 'font', opts: { target: o.target }, msg: msg, atlas: atlas, uniforms: {}, parts: new Map(), binds: {}, anims: new Map(), nextAnim: 1 });
        if (this.ready && this.texts) this._send(msg);
        return ref;
    }

    /* A text layer: the layer fields (target, klass, z, x, y, w, h, visible, ...), font (font()'s ref), max (1-256
     * glyphs, 64 by default), align, spacing, size (the line's height on screen; 0: the layer's h), color ([r, g, b, a]
     * 0-1), text. Returns its ref, 0 when refused here. */
    text(opts) {
        const f = this.layers.get(opts.font);
        const o = Object.assign({ max: 64, align: 'left', spacing: 0, size: 0, color: [1, 1, 1, 1] }, opts);
        const text = o.text === undefined ? '' : String(o.text);
        delete o.text;
        if (!f || f.kind !== 'font' || !(Number.isInteger(o.max) && o.max >= 1 && o.max <= 256) || !textOk(text)) return 0;
        const ref = this.nextRef++;
        const l = { kind: 'text', opts: o, text: text, uniforms: {}, parts: new Map(), binds: {}, anims: new Map(), nextAnim: 1 };
        this.layers.set(ref, l);
        if (this.ready && this.texts) this._send(this._layerMsg(ref, l));
        return ref;
    }

    /* A text layer's string; false, nothing sent, for one past 1024 bytes of UTF-8 (the last one stays). */
    setText(ref, text) {
        const l = this.layers.get(ref);
        if (!l || l.kind !== 'text') return false;
        text = String(text);
        if (!textOk(text)) return false;
        if (l.text === text) return true;
        l.text = text;
        if (this.ready && this.texts) this._send({ op: 'text', ref: ref, text: text });
        return true;
    }

    /* A text layer's look: any of align, spacing, size, color. */
    textStyle(ref, opts) {
        const l = this.layers.get(ref);
        if (!l || l.kind !== 'text') return false;
        ['align', 'spacing', 'size', 'color'].forEach((k) => { if (opts[k] !== undefined) l.opts[k] = opts[k]; });
        if (this.ready && this.texts) this._send(Object.assign({ op: 'text', ref: ref }, textFields(l.opts)));
        return true;
    }

    /* (Zeiger 0.59.0) Holds this connection's messages until uncork(), so a tick's needle turns leave in one socket
     * write: one wake of the service and one flush, not one for each needle and shadow (cruzen991/Cluster and
     * samagotia/idrive7 batch the same way). */
    cork() { if (this.sock && this.connected && !this.corked) { this.sock.cork(); this.corked = this.sock; } }
    uncork() { const s = this.corked; this.corked = null; if (s) s.uncork(); }

    set(ref, opts) {
        const l = this.layers.get(ref);
        if (!l || l.kind === 'asset' || l.kind === 'font') return;
        const keys = l.kind === 'mesh' ? SET_KEYS.concat(MESH_KEYS) : SET_KEYS;
        keys.forEach((k) => { if (opts[k] !== undefined) l.opts[k] = opts[k]; });
        const m = { op: 'set', ref: ref };
        this._setFields(m, opts);
        if (l.kind === 'mesh') MESH_KEYS.forEach((k) => { if (opts[k] !== undefined) m[k] = opts[k]; });
        this._send(m);
    }

    /* values: 1-4 numbers; or, with opts.type ('float', 'vec2', 'vec3',
     * 'vec4', 'mat4'), whole elements of it, up to 1024 numbers: an array
     * uniform. opts.part: a mesh layer's part. */
    uniform(ref, name, values, opts) {
        const l = this.layers.get(ref);
        const o = opts || {};
        if (!l || !values.length) return;
        const m = this._uniformMsg(ref, name, values);
        if (o.type) {
            const w = UNIFORM_WIDTH[o.type];
            if ((l.kind !== 'effect' && l.kind !== 'mesh') || !w || values.length > 1024 || values.length % w) return;
            m.type = o.type;
        } else if ((l.kind !== 'effect' && l.kind !== 'mesh') || values.length > 4) return;
        if (o.part) m.part = o.part;
        l.uniforms[(o.part || 0) + ':' + name] = m;
        this._send(m);
    }

    /* The effect layer's (or mesh part's) sampler samples the asset. */
    bind(ref, sampler, asset, part) {
        const l = this.layers.get(ref), a = this.layers.get(asset);
        if (!l || !a || a.kind !== 'asset') return;
        const m = { op: 'bind', ref: ref, sampler: sampler, asset: asset };
        if (part) m.part = part;
        l.binds[(part || 0) + ':' + sampler] = { asset: asset, msg: m };
        this._send(m);
    }

    /* A mesh layer's part, numbered from 1: opts vs, fs, depth, cull
     * ('back', 'front', 'none'), blend ('alpha', 'add', 'none'). */
    part(ref, part, opts) {
        const l = this.layers.get(ref);
        if (!l || l.kind !== 'mesh' || !(part > 0) || l.parts.has(part)) return false;
        const m = { op: 'part', ref: ref, part: part, vs: opts.vs, fs: opts.fs };
        if (opts.depth !== undefined) m.depth = flag(opts.depth);
        if (opts.cull) m.cull = opts.cull;
        if (opts.blend) m.blend = opts.blend;
        l.parts.set(part, { msg: m, geometry: null, transform: null });
        this._send(m);
        return true;
    }

    /* g: positions (xyz), normals (xyz), texcoords (uv), colors (rgba) per
     * vertex, the last three optional, and indices (triangles). The service
     * takes a part's new geometry at most once a second. */
    geometry(ref, part, g) {
        const l = this.layers.get(ref);
        const p = l && l.parts.get(part);
        const v = g.positions.length / 3;
        const per = (a, n) => !a || !a.length || a.length === v * n;
        if (!p || !(v >= 1 && v <= 65535 && Number.isInteger(v)) || !per(g.normals, 3) || !per(g.texcoords, 2) ||
            !per(g.colors, 4) || !(g.indices.length >= 3 && g.indices.length % 3 === 0 && g.indices.length <= 196605)) {
            return false;
        }
        for (let i = 0; i < g.indices.length; i++) if (!(g.indices[i] < v)) return false;
        p.geometry = meshMessage(ref, part, g);
        this._write(p.geometry);
        return true;
    }

    /* t: tx, ty, tz, rx, ry, rz (degrees, right-handed), sx, sy, sz.
     * False, and nothing sent, when a value is out of the service's range. */
    transform(ref, part, t) {
        const l = this.layers.get(ref);
        const p = l && l.parts.get(part);
        if (!p) return false;
        const keys = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].filter((k) => t[k] !== undefined);
        if (!keys.every((k) => typeof t[k] === 'number' && Math.abs(t[k]) <= (k[0] === 'r' ? 36000 : 1000000)))
            return false;
        /* The service merges each transform into the part's pose, so the
         * replay carries every field set so far. */
        p.transform = p.transform || { op: 'transform', ref: ref, part: part };
        keys.forEach((k) => { p.transform[k] = t[k]; });
        this._send(p.transform);
        return true;
    }

    /* opts: part, property ('rotate', 'translate', 'scale', 'uniform'),
     * name (the uniform's), keys ("t:v[,v,v] ..." or [[t, v...], ...], t in
     * ms), loop, interp ('linear', 'step'), anim (a number of the caller's:
     * sent again, the service replaces that animation, starting it over;
     * else a new number). Returns the animation's number, 0 when refused
     * here. */
    animate(ref, opts) {
        const l = this.layers.get(ref);
        if (!l || !opts.property || !opts.keys) return 0;
        const keys = typeof opts.keys === 'string' ? opts.keys
            : opts.keys.map((k) => k[0] + ':' + k.slice(1).join(',')).join(' ');
        const anim = opts.anim > 0 ? Math.floor(opts.anim) : l.nextAnim++;
        if (anim >= l.nextAnim) l.nextAnim = anim + 1;
        const m = { op: 'animate', ref: ref, anim: anim, property: opts.property, keys: keys,
            loop: flag(opts.loop), interp: opts.interp || 'linear' };
        if (opts.part) m.part = opts.part;
        if (opts.name) m.name = opts.name;
        l.anims.set(anim, m);
        this._send(m);
        return anim;
    }

    stop(ref, anim) {
        const l = this.layers.get(ref);
        if (!l || !l.anims.delete(anim)) return;
        this._send({ op: 'stop', ref: ref, anim: anim });
    }

    /* A layer or an asset; an asset a layer samples stays (the service
     * refuses it). */
    drop(ref) {
        if (!this.layers.has(ref)) return;
        const fl = this.layers.get(ref);
        if (fl.kind === 'font' || fl.kind === 'text') {
            /* never sent to an older service: only forgotten there */
            this.layers.delete(ref);
            if (this.ready && this.texts) this._send({ op: 'drop', ref: ref });
            if (fl.kind === 'font') this.drop(fl.atlas);
            return;
        }
        let sampled = false;
        this.layers.forEach((l) => Object.keys(l.binds).forEach((k) => { sampled = sampled || l.binds[k].asset === ref; }));
        if (!sampled) this.layers.delete(ref);
        this.pendingFrames.delete(ref);
        this._send({ op: 'drop', ref: ref });
    }

    frameBytes(ref) {
        const l = this.layers.get(ref);
        if (!l) return 0;
        if (l.kind === 'video') {
            const w = l.opts.vw || 1088, h = l.opts.vh || 480;
            return w * (h + (h >> 1));
        }
        return l.image ? l.image.length : 0;
    }

    /* A video frame: the whole 4:2:0 atlas. False while not connected. */
    frame(ref, atlas, id) {
        const l = this.layers.get(ref);
        if (!this.ready || !l || l.kind !== 'video' || atlas.length !== this.frameBytes(ref)) return false;
        this.pendingFrames.set(ref, frameMessage(ref, id || 0, [], atlas));
        this._pump();
        return true;
    }

    /* An image or asset update: rects ([{x, y, w, h}]) with their rows
     * packed one rect after another in px, or no rects (null) and the whole
     * image. */
    pixels(ref, rects, px) {
        const l = this.layers.get(ref);
        if (!l || !l.image) return false;
        const iw = l.iw, ih = l.ih, bpp = l.bpp;
        if (!rects || !rects.length) {
            if (px.length !== l.image.length) return false;
            px.copy(l.image);
            l.whole = true;
            l.dirty = [];
            l.dirtyBytes = 0;
        } else {
            let need = 0;
            for (const r of rects) {
                if (!(r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= iw && r.y + r.h <= ih)) return false;
                need += r.w * r.h * bpp;
            }
            if (need !== px.length) return false;
            let off = 0;
            for (const r of rects) {
                for (let y = 0; y < r.h; y++) {
                    px.copy(l.image, ((r.y + y) * iw + r.x) * bpp, off, off + r.w * bpp);
                    off += r.w * bpp;
                }
                if (l.whole) continue;
                /* An update of rects (8 bytes of header each) never outgrows
                 * the whole image, which is within the service's message
                 * limit. */
                l.dirtyBytes += r.w * r.h * bpp;
                if (l.dirty.length >= MAX_DIRTY || l.dirtyBytes + 8 * (l.dirty.length + 1) >= l.image.length) {
                    l.whole = true;
                    l.dirty = [];
                    l.dirtyBytes = 0;
                } else l.dirty.push(r);
            }
        }
        l.have = true;
        this._pump();
        return true;
    }

    /* Hosting from layers (cluster-render 0.8.2, PROTOCOL.md "Hosting from layers"): this app's layers on `into`
     * ('panel') host opts.target ('map', Waze's picture) at opts x, y, w, h (at least 64x32), showing the part
     * src_x, src_y, src_w, src_h of it (all four, or none: all of it); opts.shown false keeps it on its own target.
     * The picture is drawn just under this app's lowest layer over the rect, so the artwork must be transparent
     * there, and it is live only while one of this app's layers is drawn over the rect ('hosting' event). Kept
     * here and sent again after every hello; sent only to a service whose hello has host_layers 1. */
    host(into, opts) {
        if (!into || !opts || !opts.target || opts.target === into) return false;
        if (!(opts.w >= 64 && opts.h >= 32)) return false;
        const m = { op: 'host', into: into, target: opts.target, x: opts.x, y: opts.y, w: opts.w, h: opts.h,
            shown: flag(opts.shown !== false) };
        if (opts.src_w && opts.src_h) {
            if (!(opts.src_w >= 64 && opts.src_h >= 32)) return false;
            m.src_x = opts.src_x || 0;
            m.src_y = opts.src_y || 0;
            m.src_w = opts.src_w;
            m.src_h = opts.src_h;
        }
        this.layerHosts.set(opts.target, { into: into, msg: m });
        if (this.ready && this.hostLayers) this._send(m);
        return true;
    }

    /* Ends this app's host of target (sent even with nothing kept: the service ends whatever it holds). */
    unhost(target) {
        const h = this.layerHosts.get(target);
        this.layerHosts.delete(target);
        if (this.ready && this.hostLayers) this._send({ op: 'unhost', into: h ? h.into : '', target: target });
    }

    /* A window through every layer of every app on target (cluster-render 0.8.19, PROTOCOL.md "Cut-outs"), so what the
     * cluster draws below shows there (BMW's own pop-ups); r null: it goes. One per id (0-255). Kept here and sent again
     * after every hello; sent only to a service whose hello has cutout 1 (iDrive 8 and older services: never). */
    cutout(target, r, id) {
        const k = target + ':' + (id || 0);
        const m = r ? { op: 'cutout', target: target, id: id || 0, x: r.x, y: r.y, w: r.w, h: r.h } : { op: 'cutout', target: target, id: id || 0 };
        if (r) this.cuts.set(k, m);
        else if (!this.cuts.delete(k)) return;
        if (this.ready && this.canCut) this._send(m);
    }

    status() { this._send({ op: 'status' }); }
}

module.exports = { ClusterRender, DEFAULT_PATH };

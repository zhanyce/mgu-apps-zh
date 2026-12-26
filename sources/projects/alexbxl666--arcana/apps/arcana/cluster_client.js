// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * cluster_client.js - transport du protocole cluster-render v1, et rien
 * d'autre : connexion, trames, contre-pression, reconnexion bornee.
 * Il ne memorise AUCUN layer : apres une coupure, rien n'est recree ni
 * rendu visible tout seul. overlay.js est le seul a savoir ce qui existe.
 */
const net = require('net');
const EventEmitter = require('events');

const DEFAULT_PATH = '/dev/shm/cluster-render/render.sock';
const BACKOFF = [500, 1000, 2000, 4000, 8000, 16000, 30000];
const FILE_MAX = 8 * 1024 * 1024;     // au-dela : reconnexion
const OCCUPE = 512 * 1024;            // au-dela : ne plus produire de contenu

function jsonMessage(obj) {
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    const m = Buffer.alloc(5 + body.length);
    m.writeUInt32LE(body.length + 1, 0);
    m[4] = 0x4a; /* 'J' */
    body.copy(m, 5);
    return m;
}
function frameMessage(ref, id, rects, pixels) {
    const head = 14 + rects.length * 8;
    const m = Buffer.alloc(5 + head + pixels.length);
    m.writeUInt32LE(head + pixels.length + 1, 0);
    m[4] = 0x46; /* 'F' */
    m.writeUInt32LE(ref >>> 0, 5);
    m.writeUInt32LE(id % 0x100000000, 9);
    m.writeUInt32LE(Math.floor(id / 0x100000000), 13);
    m.writeUInt16LE(rects.length, 17);
    rects.forEach((r, i) => {
        m.writeUInt16LE(r.x, 19 + i * 8);
        m.writeUInt16LE(r.y, 21 + i * 8);
        m.writeUInt16LE(r.w, 23 + i * 8);
        m.writeUInt16LE(r.h, 25 + i * 8);
    });
    pixels.copy(m, 5 + head);
    return m;
}

class ClusterClient extends EventEmitter {
    constructor(app, socketPath) {
        super();
        this.app = app;
        this.path = socketPath || DEFAULT_PATH;
        this.sock = null;
        this.ready = false;
        this.closed = true;
        this.backoffIdx = 0;
        this.timer = null;
        this.helloTimer = null;
        this.inbuf = Buffer.alloc(0);
        this.file = [];
        this.enAttente = 0;
        this.bloque = false;
        this.frameId = 1;
        this.hello = null;
        this.lastError = '';
        this.connects = 0;
        this.lastReadyAt = 0;
    }

    connect() { this.closed = false; this._open(); }

    close() {
        this.closed = true;
        clearTimeout(this.timer); clearTimeout(this.helloTimer);
        this.timer = null;
        const s = this.sock;
        this.sock = null; this.ready = false;
        this._vider();
        if (s) { try { s.end(); setTimeout(() => s.destroy(), 200).unref(); } catch (e) { /* deja fermee */ } }
    }

    /* true si le message est accepte dans la file (FIFO : l'ordre est garanti). */
    send(obj) { return this._ecrire(jsonMessage(obj)); }
    frame(ref, rects, pixels) { return this._ecrire(frameMessage(ref, this.frameId++, rects, pixels)); }

    pendingBytes() { return this.enAttente + (this.sock && this.sock.writableLength || 0); }
    busy() { return this.bloque || this.pendingBytes() > OCCUPE; }

    _vider() { this.file = []; this.enAttente = 0; this.bloque = false; }

    _ecrire(buf) {
        if (!this.sock || !this.ready) return false;
        if (this.enAttente + buf.length > FILE_MAX) { this._fail(new Error('file cluster-render pleine')); return false; }
        this.file.push(buf); this.enAttente += buf.length;
        this._pomper();
        return true;
    }

    _pomper() {
        const sock = this.sock;
        while (sock && sock === this.sock && !this.bloque && this.file.length) {
            const buf = this.file.shift();
            this.enAttente -= buf.length;
            let ok;
            try { ok = sock.write(buf); } catch (e) { this._fail(e); return; }
            if (!ok) {
                this.bloque = true;
                sock.once('drain', () => { if (this.sock === sock) { this.bloque = false; this._pomper(); } });
            }
        }
    }

    _open() {
        if (this.closed || this.sock) return;
        let sock;
        try { sock = net.connect(this.path); } catch (e) { this.lastError = String(e.message || e); this._retry(); return; }
        this.sock = sock;
        this.inbuf = Buffer.alloc(0);
        sock.on('connect', () => {
            this.connects++;
            // hello part avant "ready" : ecriture directe.
            sock.write(jsonMessage({ op: 'hello', app: this.app, proto: 1 }));
            this.helloTimer = setTimeout(() => {
                if (!this.ready && this.sock === sock) { this.lastError = 'pas de hello cluster-render sous 3 s'; sock.destroy(); }
            }, 3000);
        });
        sock.on('data', chunk => { try { this._data(chunk); } catch (e) { this._fail(e); } });
        sock.on('error', e => { this.lastError = String(e && e.message || e); });
        sock.on('close', () => {
            clearTimeout(this.helloTimer);
            if (this.sock !== sock) return;
            const etaitPret = this.ready;
            this.sock = null; this.ready = false;
            this._vider();
            if (etaitPret) this.emit('down');
            this._retry();
        });
    }

    _retry() {
        if (this.closed || this.timer) return;
        const attente = BACKOFF[Math.min(this.backoffIdx++, BACKOFF.length - 1)];
        this.timer = setTimeout(() => { this.timer = null; this._open(); }, attente);
    }

    _fail(e) {
        this.lastError = String(e && e.message || e);
        if (this.sock) { try { this.sock.destroy(); } catch (err) { /* deja detruite */ } }
    }

    _data(chunk) {
        this.inbuf = Buffer.concat([this.inbuf, chunk]);
        while (this.inbuf.length >= 5) {
            const len = this.inbuf.readUInt32LE(0);
            if (len < 1 || len > 6 * 1024 * 1024) throw new Error('message cluster-render invalide');
            if (this.inbuf.length < 4 + len) return;
            const type = this.inbuf[4], body = this.inbuf.slice(5, 4 + len);
            this.inbuf = this.inbuf.slice(4 + len);
            if (type !== 0x4a) continue;
            let ev = null;
            try { ev = JSON.parse(body.toString('utf8')); } catch (e) { continue; }
            if (ev && ev.ev) this._event(ev);        // service -> client : champ "ev"
        }
    }

    _event(ev) {
        if (ev.ev === 'hello') {
            clearTimeout(this.helloTimer);
            this.hello = ev; this.ready = true;
            // Reconnexions rapprochees : le delai continue de croitre.
            if (Date.now() - this.lastReadyAt > 120000) this.backoffIdx = 0;
            this.lastReadyAt = Date.now();
            this.emit('ready', ev);
        } else if (ev.ev === 'error' || ev.ev === 'quarantine') {
            this.lastError = (ev.op ? ev.op + ' : ' : '') + String(ev.reason || ev.text || ev.ev);
            this.emit('serviceError', ev);
        }
    }
}

module.exports = { ClusterClient, DEFAULT_PATH, jsonMessage, frameMessage };

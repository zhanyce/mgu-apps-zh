'use strict';
/**
 * cluster_client.js - client minimal et original du protocole cluster-render
 * v1 (socket /dev/shm/cluster-render/render.sock), ecrit d'apres
 * native/cluster-render/PROTOCOL.md de robertnisipeanu/idrive-apps.
 * On n'utilise que : hello, layer image, frames RGBA par rectangles,
 * set visible/opacity, drop. Rien d'autre.
 *
 * Securite : reconnexion bornee (backoff), file de sortie FIFO unique
 * bornee (JSON et frames dans l'ordre, aucun diff ecrase), toute erreur
 * = layer cache puis reconnexion, jamais d'exception qui remonte.
 * 0.3.4, voie des themes concurrents : backdrop effect content
 * exclusive+contend (Cluster-3D), tuiles content, host ancre sur le
 * backdrop exclusive (carte juste au-dessus), evenements hosting/host/
 * budget ecoutes. Aucun champ ne supprime le natif KOMBI : panel est
 * au-dessus des jauges, on couvre avec de l'opaque, et on s'arrete a
 * y=646 pour laisser la strip native (boites noires absentes).
 */
var net = require('net');
var EventEmitter = require('events');

var DEFAULT_PATH = '/dev/shm/cluster-render/render.sock';
var BACKOFF = [500, 1000, 2000, 4000, 8000];

function jsonMessage(obj) {
    var body = Buffer.from(JSON.stringify(obj), 'utf8');
    var m = Buffer.alloc(5 + body.length);
    m.writeUInt32LE(body.length + 1, 0);
    m[4] = 0x4a; /* 'J' */
    body.copy(m, 5);
    return m;
}
function frameMessage(ref, id, rects, pixels) {
    var head = 14 + rects.length * 8;
    var m = Buffer.alloc(5 + head + pixels.length);
    m.writeUInt32LE(head + pixels.length + 1, 0);
    m[4] = 0x46; /* 'F' */
    m.writeUInt32LE(ref >>> 0, 5);
    m.writeUInt32LE(id % 0x100000000, 9);
    m.writeUInt32LE(Math.floor(id / 0x100000000), 13);
    m.writeUInt16LE(rects.length, 17);
    rects.forEach(function (r, i) {
        m.writeUInt16LE(r.x, 19 + i * 8);
        m.writeUInt16LE(r.y, 21 + i * 8);
        m.writeUInt16LE(r.w, 23 + i * 8);
        m.writeUInt16LE(r.h, 25 + i * 8);
    });
    pixels.copy(m, 5 + head);
    return m;
}

function ClusterClient(app, socketPath) {
    EventEmitter.call(this);
    this.app = app;
    this.path = socketPath || DEFAULT_PATH;
    this.sock = null;
    this.ready = false;
    this.closed = true;
    this.backoffIdx = 0;
    this.timer = null;
    this.inbuf = Buffer.alloc(0);
    this.hello = null;          // dernier hello du service
    this.hostLayers = false; this.hostLayout = false; this.hostReq = null;
    this.cutoutSupported = false; this.cutouts = []; /* 0.5.7 fenetre native sous montee */
    this.layers = [];           // [{ ref, opts, visible, failed }] tuiles image
    this.layer = null;          // compat : premiere tuile
    this.firstError = '';       // 1re erreur service (la cause, pas ses suites)
    this.layerRetryTimer = null;
    this.frameId = 1;
    this.outQueue = [];         // FIFO unique JSON+frames, jamais ecrasee
    this.pendingBytes = 0;
    this.blocked = false;
    this.drainArmed = false;
    this.hosting = null;        // dernier evenement hosting (live/waiting)
    this.hostEvent = null;      // dernier evenement host (layout servi)
    this.budget = null;
    this.hostSent = false;
    this.lastFlushAt = 0;
    this.lastError = '';
    this.connects = 0;
}
ClusterClient.prototype = Object.create(EventEmitter.prototype);
ClusterClient.prototype.constructor = ClusterClient;

ClusterClient.prototype.connect = function () {
    this.closed = false;
    this._open();
};
ClusterClient.prototype.close = function () {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.layerRetryTimer) clearTimeout(this.layerRetryTimer);
    this.timer = null; this.layerRetryTimer = null;
    if (this.sock) { try { this.sock.destroy(); } catch (e) {} }
    this.sock = null;
    this.ready = false;
    this.outQueue = []; this.pendingBytes = 0;
    this.blocked = false; this.drainArmed = false;
};
ClusterClient.prototype._open = function () {
    if (this.closed || this.sock) return;
    var self = this;
    var sock;
    try { sock = net.connect(this.path); } catch (e) { this._retry(e); return; }
    this.sock = sock;
    this.inbuf = Buffer.alloc(0);
    sock.on('connect', function () {
        self.connects++;
        self._send(jsonMessage({ op: 'hello', app: self.app, proto: 1 }));
        /* Pas de hello sous 3 s = connexion morte : on coupe pour
         * relancer le backoff au lieu d'attendre pour toujours. */
        self.helloTimer = setTimeout(function () {
            if (!self.ready && self.sock === sock) {
                self.lastError = 'pas de hello cluster-render sous 3 s';
                try { sock.destroy(); } catch (e) {}
            }
        }, 3000);
    });
    sock.on('data', function (chunk) {
        try { self._data(chunk); } catch (e) { self._fail(e); }
    });
    sock.on('error', function (e) { self.lastError = String(e && e.message || e); });
    sock.on('close', function () {
        if (self.helloTimer) { clearTimeout(self.helloTimer); self.helloTimer = null; }
        if (self.sock === sock) self.sock = null;
        var wasReady = self.ready;
        self.ready = false;
        self.blocked = false; self.drainArmed = false;
        self.outQueue = []; self.pendingBytes = 0;
        self.hostSent = false; self.hosting = null;
        if (wasReady) self.emit('down');
        self._retry(null);
    });
};
ClusterClient.prototype._retry = function (e) {
    if (e) this.lastError = String(e && e.message || e);
    if (this.closed || this.timer) return;
    var wait = BACKOFF[Math.min(this.backoffIdx, BACKOFF.length - 1)];
    this.backoffIdx++;
    var self = this;
    this.timer = setTimeout(function () { self.timer = null; self._open(); }, wait);
};
ClusterClient.prototype._fail = function (e) {
    this.lastError = String(e && e.message || e);
    if (this.sock) { try { this.sock.destroy(); } catch (err) {} }
};
ClusterClient.prototype._send = function (buf) {
    if (!this.sock) return false;
    if (this.pendingBytes + buf.length > 8 * 1024 * 1024) {
        this.lastError = 'file cluster-render pleine, reconnexion';
        this._fail(new Error(this.lastError));
        return false;
    }
    this.outQueue.push(buf);
    this.pendingBytes += buf.length;
    this._pump();
    return true;
};
ClusterClient.prototype._pump = function () {
    if (!this.sock || this.blocked) return;
    while (this.outQueue.length) {
        var buf = this.outQueue[0];
        var ok;
        try { ok = this.sock.write(buf); } catch (e) { this._fail(e); return; }
        this.outQueue.shift();
        this.pendingBytes -= buf.length;
        this.lastFlushAt = Date.now();
        if (!ok) { this.blocked = true; this._drainSoon(); return; }
    }
};
ClusterClient.prototype._data = function (chunk) {
    this.inbuf = Buffer.concat([this.inbuf, chunk]);
    for (;;) {
        if (this.inbuf.length < 5) return;
        var len = this.inbuf.readUInt32LE(0);
        if (len < 1 || len > 6 * 1024 * 1024) throw new Error('message cluster-render invalide');
        if (this.inbuf.length < 4 + len) return;
        var type = this.inbuf[4];
        var body = this.inbuf.slice(5, 4 + len);
        this.inbuf = this.inbuf.slice(4 + len);
        if (type !== 0x4a) continue;    // seuls les evenements JSON nous interessent
        var ev = null;
        try { ev = JSON.parse(body.toString('utf8')); } catch (e) { continue; }
        this._event(ev);
    }
};
ClusterClient.prototype._event = function (ev) {
    /* Service -> client : le champ est `ev`, pas `op` (PROTOCOL.md,
     * "Every JSON message has ev"). Lire ev.op laissait ready=false
     * pour toujours : socket connecte, hello recu mais ignore, layer
     * jamais cree (constate en voiture sur 0.2.7, diagnostic PAS PRET). */
    if (!ev || !ev.ev) return;
    if (ev.ev === 'hello') {
        this.hello = ev;
        this.hostLayers = ev.host_layers === 1;
        this.hostLayout = ev.host_layout === 1;
        this.cutoutSupported = ev.cutout === 1;
        if (this.helloTimer) { clearTimeout(this.helloTimer); this.helloTimer = null; }
        this.ready = true;
        this.backoffIdx = 0;
        var self2 = this;
        this.layers.forEach(function (l) { self2._makeLayer(l); });
        if (this.cutouts.length) this._sendCutouts();
        if (this.hostReq && this.hostLayers) this._sendHost();
        this.emit('ready', ev);
    } else if (ev.ev === 'error') {
        var reason = String(ev.reason || ev.text || 'erreur cluster-render');
        /* Un layer refuse fait revenir frame/set en "no such layer" :
         * cette suite ne doit pas ecraser la cause (constate 0.2.8 :
         * diagnostic "no such layer", raison initiale perdue). */
        if (!this.firstError || reason !== 'no such layer') {
            this.firstError = (ev.op ? ev.op + ' : ' : '') + reason;
        }
        this.lastError = this.firstError;
        if (ev.op === 'layer') this._layerRefused(ev.ref);
        if (ev.op === 'cutout') this.cutoutSupported = false; /* refuse : ne pas reessayer en boucle */
        if (ev.op === 'host') {
            this.hostSent = false;
            /* layout refuse/inconnu : un repli sans layout, borne */
            if (this.hostReq && this.hostReq.layout && !this.hostReq.noLayoutTried) {
                this.hostReq.noLayoutTried = true;
                this.hostReq.layout = null;
                if (this.ready && this.hostLayers) this._sendHost();
            }
        }
        this.emit('serviceError', this.lastError, ev);
    } else if (ev.ev === 'quarantine') {
        this.lastError = 'quarantaine cluster-render : ' + String(ev.reason || '');
        this.emit('serviceError', this.lastError);
    } else if (ev.ev === 'layer') {
        this.emit('layer', ev);
    } else if (ev.ev === 'target') {
        this.emit('target', ev);
        if (this.hostReq && this.hostLayers && this.ready) this._sendHost();
    } else if (ev.ev === 'hosting') {
        this.hosting = ev;
        this.emit('hosting', ev);
    } else if (ev.ev === 'host') {
        this.hostEvent = ev;
        this.emit('host', ev);
    } else if (ev.ev === 'budget') {
        this.budget = ev;
        this.emit('budget', ev);
    }
};
/* Declare (ou redeclare) l'unique layer image. opts : target, x, y, w, h,
 * klass, z, opacity, fps. Toujours visible:0 au depart : on ne montre que
 * quand une frame fraiche est prete (fail-safe). */
ClusterClient.prototype.setLayer = function (opts) { this.setLayers([opts]); };
/* Plusieurs tuiles image plutot qu'un plein panel 1920x720 : un layer
 * image coute iw*ih*8 octets de memoire pixel service (plafond 16 Mo
 * partage avec Maps/HUD/autres apps) ; le plein ecran coutait 11 Mo et
 * etait refuse en voiture (0.2.8, frame/set ensuite "no such layer").
 * Les tuiles ne couvrent que les instruments, centre transparent libre. */
ClusterClient.prototype.setLayers = function (list) {
    var self = this;
    this.layers = list.map(function (opts, i) {
        return { ref: i + 1, opts: opts, visible: false, visibleDesired: false, failed: false };
    });
    this.layer = this.layers[0] || null;
    if (this.ready) this.layers.forEach(function (l) { self._makeLayer(l); });
};
ClusterClient.prototype._makeLayer = function (l) {
    l = l || this.layer;
    if (!l) return;
    var o = l.opts;
    /* PROTOCOL.md, layer image : sampling vaut 'nearest' ou 'bilinear'
     * uniquement. 'linear' a fait refuser les 4 tuiles en voiture
     * (0.3.1, "sampling must be nearest or bilinear", ancien compteur
     * revenu) : normaliser ici pour qu'aucun appelant ne puisse
     * reintroduire une valeur refusee. */
    var sampling = o.sampling === 'bilinear' || o.sampling === 'linear'
        ? 'bilinear' : 'nearest';
    l.visible = false; l.failed = false;
    var msg = {
        op: 'layer', ref: l.ref, target: o.target || 'panel',
        kind: o.kind || 'image',
        'class': o.klass || 'content', z: o.z || 0,
        x: o.x, y: o.y, w: o.w, h: o.h, visible: 0,
        exclusive: o.exclusive ? 1 : 0, contend: o.contend ? 1 : 0
    };
    /* 0.4.5 bande passante : Waze video limite a 15/s si service le connait,
     * budget upload libere pour regime/vitesse (PROTOCOL Bandwidth). */
    if (o.othersFps && this.hello && this.hello.others_fps === 1) msg.others_fps = o.othersFps;
    if (msg.kind === 'effect') {
        /* Masque plein panel sans memoire pixel (0.3.3) : un shader
         * opaque hors hexagone, transparent dans la fenetre carte. */
        msg.fs = o.fs;
    } else {
        msg.iw = o.iw || o.w; msg.ih = o.ih || o.h;
        msg.opacity = o.opacity === undefined ? 1 : o.opacity;
        msg.fps = o.fps || 10; msg.sampling = sampling;
    }
    this._send(jsonMessage(msg));
    /* 0.5.0 fx uniforms memorises renvoyes a la recreation du layer */
    var self3 = this;
    Object.keys(l.uniforms || {}).forEach(function (k) { self3._send(jsonMessage(l.uniforms[k])); });
    if (l.visibleDesired) {
        l.visible = true;
        this._send(jsonMessage({ op: 'set', ref: l.ref, visible: 1 }));
    }
    this.emit('layerMade', l.ref);
};
/* Tuile refusee : marquee, puis recreee seule apres 5 s (la memoire
 * pixel peut se liberer) ; les tuiles acceptees ne sont pas retouchees
 * (leur ref serait "ref in use"). */
ClusterClient.prototype._layerRefused = function (ref) {
    var self = this, any = false;
    /* Sans ref, ne pas marquer toutes les tuiles : les recreer alors
     * qu'elles existent donne "ref in use"/memoire pleine et des tuiles
     * perimees (regime 0,0 photo 0.3.0). */
    if (!ref) return;
    this.layers.forEach(function (l) {
        if (l.ref === ref) { l.failed = true; l.visible = false; any = true; }
    });
    if (!any || this.layerRetryTimer || this.closed) return;
    this.layerRetryTimer = setTimeout(function () {
        self.layerRetryTimer = null;
        if (!self.ready || self.closed) return;
        self.layers.forEach(function (l) { if (l.failed) self._makeLayer(l); });
        if (self.hostReq && self.hostLayers) self._sendHost();
        self.emit('layerRetry');
    }, 5000);
};
/* Heberge la carte (target map) dans le panel, layout optionnel.
 * Envoye seulement si le hello annonce host_layers (et host_layout pour
 * le nom de layout) ; sinon garde et envoye a la reconnexion. */
ClusterClient.prototype.hostMap = function (rect, layout) {
    this.hostReq = { rect: rect, layout: layout || null, noLayoutTried: false };
    if (this.ready && this.hostLayers) this._sendHost();
};
ClusterClient.prototype._sendHost = function () {
    var r = this.hostReq.rect;
    var msg = { op: 'host', into: 'panel', target: 'map',
                x: r.x, y: r.y, w: r.w, h: r.h, shown: 1 };
    if (this.hostReq.layout && this.hostLayout) msg.layout = this.hostReq.layout;
    this.hostSent = true;
    this._send(jsonMessage(msg));
};
/* 0.5.7 cutouts (PROTOCOL.md Cut-outs) : fenetres rectangulaires
 * a travers toutes les layers du service, pour rouvrir le natif
 * sous la montee centrale pendant que Waze descend a y616 a
 * gauche/droite. Envoyes seulement si le hello annonce cutout 1 ;
 * desires memorises et renvoyes a la reconnexion, effaces au hide
 * (la fermeture de connexion les efface aussi cote service). */
ClusterClient.prototype.setCutouts = function (rects) {
    this.cutouts = (rects || []).map(function (r) {
        return { x: r.x, y: r.y, w: r.w, h: r.h };
    });
    if (this.ready) this._sendCutouts();
};
ClusterClient.prototype.clearCutouts = function () {
    var had = this.cutouts.length;
    this.cutouts = [];
    if (!had || !this.ready || !this.cutoutSupported) return;
    for (var i = 0; i < had; i++) {
        this._send(jsonMessage({ op: 'cutout', target: 'panel', id: i, x: 0, y: 0, w: 0, h: 0 }));
    }
};
ClusterClient.prototype._sendCutouts = function () {
    if (!this.cutoutSupported) return;
    var self = this;
    this.cutouts.forEach(function (r, i) {
        self._send(jsonMessage({ op: 'cutout', target: 'panel', id: i,
                                 x: r.x, y: r.y, w: r.w, h: r.h }));
    });
};
ClusterClient.prototype.unhostMap = function () {
    var had = !!this.hostReq;
    this.hostReq = null; this.hostSent = false; this.hosting = null;
    if (had && this.ready && this.hostLayers) {
        this._send(jsonMessage({ op: 'unhost', into: 'panel', target: 'map' }));
    }
};
/* 0.5.0 uniform layer effect (PROTOCOL Uniforms), memorise pour renvoi */
ClusterClient.prototype.uniform = function (ref, name, values, type) {
    var l = this.layers[ref - 1];
    if (!l || l.failed) return false;
    var m = { op: 'uniform', ref: ref, name: name, v: values.join(' ') };
    if (type) m.type = type;
    (l.uniforms || (l.uniforms = {}))[name] = m;
    return this.ready ? this._send(jsonMessage(m)) : true;
};
/* Retire les layers a partir de ref (repli si un effet fx est refuse) */
ClusterClient.prototype.removeFrom = function (ref) {
    var self = this;
    this.layers.slice(ref - 1).forEach(function (l) {
        if (self.ready && !l.failed) self._send(jsonMessage({ op: 'drop', ref: l.ref }));
    });
    this.layers = this.layers.slice(0, ref - 1);
};
/* 0.7.0 changement de design Road<->M (garé uniquement, bloque en
 * roulant cote main) : les shaders fx different, on drop puis recree
 * les layers a partir de ref, memes refs. Si le service refuse, le
 * handler overlay retombe en fxStage 0 (image), compteur garde. */
ClusterClient.prototype.replaceFrom = function (ref, list, visibleDesired) {
    var self = this;
    this.layers.slice(ref - 1).forEach(function (l) {
        if (self.ready && !l.failed) self._send(jsonMessage({ op: 'drop', ref: l.ref }));
    });
    this.layers = this.layers.slice(0, ref - 1).concat(list.map(function (opts, i) {
        return { ref: ref + i, opts: opts, visible: false,
                 visibleDesired: !!visibleDesired, failed: false };
    }));
    this.layer = this.layers[0] || null;
    if (this.ready) this.layers.slice(ref - 1).forEach(function (l) { self._makeLayer(l); });
};
ClusterClient.prototype.setVisible = function (visible) {
    var self = this;
    this.layers.forEach(function (l) {
        l.visibleDesired = !!visible;
        if (l.visible === !!visible) return;
        l.visible = !!visible;
        if (self.ready && !l.failed) {
            self._send(jsonMessage({ op: 'set', ref: l.ref, visible: visible ? 1 : 0 }));
        }
    });
};
ClusterClient.prototype.dropLayer = function () {
    var self = this;
    if (this.layerRetryTimer) { clearTimeout(this.layerRetryTimer); this.layerRetryTimer = null; }
    this.layers.forEach(function (l) {
        if (self.ready && !l.failed) self._send(jsonMessage({ op: 'drop', ref: l.ref }));
    });
    this.layers = []; this.layer = null;
};
/* Envoie des pixels RGBA : rects = [{x,y,w,h}] dans l'image du layer,
 * pixels = Buffer des rects concatenees. File FIFO unique : un diff
 * n'est jamais ecrase par le suivant (0.3.3 : frame initiale complete
 * ecrasee par un petit diff pendant backpressure = trous figes). */
ClusterClient.prototype.pixels = function (rects, pixels, ref) {
    var l = ref ? this.layers[ref - 1] : this.layer;
    if (!this.ready || !l || l.failed) return false;
    return this._send(frameMessage(l.ref, this.frameId++, rects, pixels));
};
ClusterClient.prototype._drainSoon = function () {
    if (!this.sock || this.drainArmed) return;
    var self = this, sock = this.sock;
    this.drainArmed = true;
    sock.once('drain', function () {
        if (self.sock !== sock) return;
        self.drainArmed = false;
        self.blocked = false;
        self._pump();
    });
};
ClusterClient.prototype.status = function () {
    var failed = this.layers.filter(function (l) { return l.failed; }).length;
    return {
        ready: this.ready, connects: this.connects,
        /* Diagnostic coherent (photo 0.3.0 : tuiles 5/5 mais erreur
         * memoire pleine perimee) : une erreur layer resolue par la
         * recreation ne s'affiche plus quand toutes les tuiles vivent. */
        lastError: this.lastError,
        firstError: this.firstError, hello: this.hello,
        layerVisible: this.layers.some(function (l) { return l.visible && !l.failed; }),
        layersTotal: this.layers.length,
        layersFailed: failed,
        pendingBytes: this.pendingBytes + (this.sock && this.sock.writableLength || 0),
        pendingMessages: this.outQueue.length,
        blocked: this.blocked,
        lastFlushAt: this.lastFlushAt,
        hostLayers: this.hostLayers, hostLayout: this.hostLayout, cutoutSupported: this.cutoutSupported,
        hostSent: this.hostSent, hosting: this.hosting,
        hostEvent: this.hostEvent, budget: this.budget
    };
};

module.exports = { ClusterClient: ClusterClient, DEFAULT_PATH: DEFAULT_PATH,
                   jsonMessage: jsonMessage, frameMessage: frameMessage };

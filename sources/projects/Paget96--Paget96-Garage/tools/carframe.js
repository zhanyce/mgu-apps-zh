// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Pictures as the car shows them (owner, 2026-11-26 22:18: README pictures must show the side menu, never the old
 * header): preload with `node -r ./tools/carframe.js tools/<app>_shots.js`. Every 1600 x 520 page a shot tool draws is
 * drawn in the side menu layout with the room the iDrive 7 screen has below it, and every picture it writes is the
 * whole 1920 x 720 screen: the HMI's status strip and back arrow column, and the page placed as the kit places it
 * (display.js FULL.bare). A tool tells the menu what to list with CF.tabs = () => [names, page index, mode].
 * GARAGE_FRAME=off leaves the tools as they were.
 * GARAGE_SCREEN=id8: the iDrive 8 screen instead, 2880 x 960, the page in the app area under its status bar
 * (0,76 2880 x 764) at the scale the kit gives it there (display.js barePlace), the car's climate bar below.
 * GARAGE_PAGE=whole: mgu-render's whole-screen page on iDrive 7, as the kit places it (display.js _place): the HMI's
 * title strip (88 px) over the top, no back arrow column, the side menu from the screen's left edge.
 */
const path = require('path');
if (process.env.GARAGE_FRAME !== 'off') {
    const RT = path.join(__dirname, '..', 'kit', 'runtime');
    const REC = require(path.join(RT, 'record')), CAN = require(path.join(RT, 'canvas'));
    const DISP = require(path.join(RT, 'display'));
    const UI = require('../lib/ui');
    const ID8 = process.env.GARAGE_SCREEN === 'id8';
    const WHOLE = !ID8 && process.env.GARAGE_PAGE === 'whole';
    const GAP = 6, TOP = 100;
    // the menu's width in the kit's page px: the rail and our back column, drawn ZOOM times bigger (lib/ui.js zoom()),
    // read when a frame is drawn (an app's view sets its zoom after this loads)
    const RAIL = () => Math.round((220 + 70) * UI.ZOOM);
    /*
     * Where the page goes. iDrive 7: drawn 1:1 (the software canvas blends scaled layers badly; the car scales the same
     * picture by 1.031) under the 76 px status strip, the back arrow column the app's own. iDrive 8: as the kit places
     * it there, scaled.
     */
    const geom = () => {
        if (ID8) {
            const H8 = DISP.HMI8, a = H8.area, p = DISP.barePlace(a.w, a.h, H8, { column: true, rail: RAIL(), top: TOP });
            return { SW: H8.screen.w, SH: H8.screen.h, S: p.scale, OX: a.x + p.ox, OY: a.y + p.oy, EXTRA: p.extra, STRIP: a.y, BAR: a.y + a.h };
        }
        if (WHOLE) {
            // the rail's width as lib/ui.js railPlace() gives the kit on this page (look.bare.rail, after a first frame)
            const H7 = DISP.HMI7, hm = Object.assign({}, H7, { left: 0, status: Object.assign({}, H7.status, { h: 88 }) });
            const p = DISP.barePlace(1920, 720, hm, { column: false, rail: UI.look.bare ? UI.look.bare.rail : RAIL(), top: TOP });
            return { SW: 1920, SH: 720, S: p.scale, OX: p.ox, OY: p.oy, EXTRA: p.extra, STRIP: 88, BAR: 720 };
        }
        const SH = 720, STRIP = 76, OY = STRIP + GAP - TOP;
        return { SW: RAIL() + 1600, SH, S: 1, OX: RAIL(), OY, EXTRA: Math.floor(SH - GAP - OY - 520), STRIP, BAR: SH };
    };
    let g = geom();
    UI.useRail(true);
    if (UI.setBack) UI.setBack(() => {});
    if (UI.setBare) UI.setBare(WHOLE ? { column: true, rail: RAIL(), top: TOP, hmiBack: true } : { column: true, rail: RAIL(), top: TOP });
    const CF = module.exports = { tabs: null, clock: '22:10', geom: () => g };
    global.CF = CF;
    const BaseRec = REC.Recorder;
    class Rec extends BaseRec {
        constructor(w, h, o) {
            const frame = w === 1600 && h === 520;
            if (frame) g = geom();
            // text set at the size it shows at, as the kit's recorder does there (display.js canvas)
            super(w, h, frame && g.S !== 1 ? Object.assign({}, o, { textScale: g.S }) : o);
            if (frame) {
                this.place = { full: true };
                // the room the car gives below the 520 (display.js): a shot tool's own GARAGE_EXTRA must not replace it,
                // or every picture shows the page squeezed into 520 over an empty band the car fills
                const ex = g.EXTRA;
                Object.defineProperty(this, 'extra', { get: () => ex, set: () => {}, configurable: true });
            }
        }
    }
    REC.Recorder = Rec;
    const BaseCan = CAN.Canvas;
    class Can extends BaseCan {
        constructor(w, h) {
            const frame = w === 1600 && h === 520;
            if (frame) g = geom();
            super(frame ? g.SW : w, frame ? g.SH : h);
            this.carFrame = frame;
        }
    }
    CAN.Canvas = Can;
    /** A layer (a canvas) S times its size, nearest pixel, alpha kept: blended by blit afterwards. */
    const scaledOf = new WeakMap();
    function scaled(src, S) {
        const had = scaledOf.get(src);
        if (had && had.S === S) return had.out;
        const out = scaleLayer(src, S);
        scaledOf.set(src, { S, out });
        return out;
    }
    function scaleLayer(src, S) {
        const w = Math.max(1, Math.round(src.w * S)), h = Math.max(1, Math.round(src.h * S));
        const out = new BaseCan(w, h), s = src.d, d = out.d;
        for (let y = 0; y < h; y++) {
            const sy = Math.min(src.h - 1, ((y + 0.5) / S) | 0) * src.w;
            for (let x = 0, di = y * w * 4; x < w; x++, di += 4) {
                const si = (sy + Math.min(src.w - 1, ((x + 0.5) / S) | 0)) * 4;
                d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
            }
        }
        return out;
    }
    /** Draws the page's logical coordinates onto the screen canvas: x * S + OX, y * S + OY. */
    class Off {
        constructor(c) { this.c = c; this.w = 1600; this.h = 520; this.S = g.S; this.OX = g.OX; this.OY = g.OY; }
        X(v) { return v * this.S + this.OX; }
        Y(v) { return v * this.S + this.OY; }
        P(pts) { return pts.map((q) => [this.X(q[0]), this.Y(q[1])]); }
        clear() { return this; }
        fillRect(x, y, w, h, c) { const S = this.S; this.c.fillRect(this.X(x), this.Y(y), w * S, h * S, c); return this; }
        gradientRect(x, y, w, h, st) { const S = this.S; this.c.gradientRect(this.X(x), this.Y(y), w * S, h * S, st); return this; }
        roundRect(x, y, w, h, r, c) { const S = this.S; this.c.roundRect(this.X(x), this.Y(y), w * S, h * S, r * S, c); return this; }
        strokeRoundRect(x, y, w, h, r, lw, c) { const S = this.S; this.c.strokeRoundRect(this.X(x), this.Y(y), w * S, h * S, r * S, lw * S, c); return this; }
        card(x, y, w, h, r, st) { const S = this.S; this.c.card(this.X(x), this.Y(y), w * S, h * S, r * S, st); return this; }
        rampRect(x, y, w, h, r, st, sx, sw) { const S = this.S; this.c.rampRect(this.X(x), this.Y(y), w * S, h * S, r * S, st, sx === undefined ? sx : this.X(sx), sw === undefined ? sw : sw * S); return this; }
        arc(cx, cy, r0, r1, a0, a1, c, o) { const S = this.S; this.c.arc(this.X(cx), this.Y(cy), r0 * S, r1 * S, a0, a1, c, o); return this; }
        line(xa, ya, xb, yb, lw, c) { this.c.line(this.X(xa), this.Y(ya), this.X(xb), this.Y(yb), lw * this.S, c); return this; }
        quad(pts, c) { this.c.convex(this.P(pts), c); return this; }
        triangle(pts, c) { this.c.convex(this.P(pts), c); return this; }
        fillPolys(polys, c) { this.c.fillPolys(polys.map((q) => this.P(q)), c); return this; }
        drawImage(src, sw, sh, x, y, w, h, alpha) { const S = this.S; this.c.drawImage(src, sw, sh, this.X(x), this.Y(y), w * S, h * S, alpha); return this; }
        // blends (drawImage is opaque); a layer is drawn S times its size
        blit(src, x, y) { this.c.blit(this.S === 1 ? src : scaled(src, this.S), this.X(x), this.Y(y)); return this; }
        _blit(f, gx, gy, gw, gh, dx, dy, sc, col) { this.c._blit(f, gx, gy, gw, gh, this.X(dx), this.Y(dy), sc * this.S, col); }
    }
    const basePlay = REC.play;
    REC.play = (words, cv) => {
        if (!(cv && cv.carFrame)) return basePlay(words, cv);
        const SW = g.SW, SH = g.SH, STRIP = g.STRIP;
        cv.fillRect(0, 0, SW, SH, '#000000');
        basePlay(words, new Off(cv));
        // the HMI around the page: its status strip (the clock), on iDrive 7 the back arrow column (home), on iDrive 8
        // the climate bar under the app area
        const o = new BaseRec(SW, SH);
        o.fillRect(0, 0, SW, STRIP, '#000000');
        o.fillRect(0, STRIP - 2, SW, 2, '#2a2d33');
        if (!ID8 && !WHOLE) {
            o.fillRect(0, 0, 84, STRIP - 2, '#15171b');
            o.fill([[42, 22], [62, 38], [56, 38], [56, 54], [28, 54], [28, 38], [22, 38]], '#ffffff');
        } else if (ID8) {
            o.fillRect(0, g.BAR, SW, SH - g.BAR, '#0b0c0e');
            o.fillRect(0, g.BAR, SW, 2, '#2a2d33');
        }
        o.text(CF.clock, SW - 40, 50, 34, '#ffffff', { align: 'right', literal: true });
        return basePlay(o.words(), cv);
    };
    // every page draws its background first: the menu lists the tool's pages with the one shown lit
    const background = UI.background;
    UI.background = function () {
        if (CF.tabs) { const t = CF.tabs(); if (t) { if (t[3] === 'groups') UI.groupMenu(t[0], t[1], t[2]); else UI.menu(t[0], t[1], t[2]); } }
        return background.apply(this, arguments);
    };
}

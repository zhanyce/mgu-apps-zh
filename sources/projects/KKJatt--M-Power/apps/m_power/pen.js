'use strict';
/**
 * pen.js - draws in a page's own pixels. A page is laid out in the pixels of the car's screen; the kit's surface
 * (record.js) has its own units, a fixed step apart. A pen does the sum, so a text gets the glyphs of its real size and
 * stays sharp. pen.at(x, y, k) is a pen whose 0,0 is at x, y and whose pixel is k times as large: for a dial or a block.
 */
class Pen {
    constructor(cv, ox, oy, k) { this.cv = cv; this.ox = ox; this.oy = oy; this.k = k; }
    at(x, y, k) { return new Pen(this.cv, this.ox + x * this.k, this.oy + y * this.k, this.k * (k || 1)); }
    x(v) { return this.ox + v * this.k; }
    y(v) { return this.oy + v * this.k; }
    /** from the surface's units to this pen's */
    from(x, y) { return { x: (x - this.ox) / this.k, y: (y - this.oy) / this.k }; }

    rect(x, y, w, h, c) { this.cv.fillRect(this.x(x), this.y(y), w * this.k, h * this.k, c); }
    grad(x, y, w, h, stops) { this.cv.gradientRect(this.x(x), this.y(y), w * this.k, h * this.k, stops); }
    round(x, y, w, h, r, c) { this.cv.roundRect(this.x(x), this.y(y), w * this.k, h * this.k, r * this.k, c); }
    circle(x, y, r, c) { this.cv.circle(this.x(x), this.y(y), r * this.k, c); }
    arc(x, y, r0, r1, a0, a1, c, o) { this.cv.arc(this.x(x), this.y(y), r0 * this.k, r1 * this.k, a0, a1, c, o); }
    line(x0, y0, x1, y1, w, c) { this.cv.line(this.x(x0), this.y(y0), this.x(x1), this.y(y1), w * this.k, c); }
    quad(p, c) { this.cv.quad(p.map((q) => [this.x(q[0]), this.y(q[1])]), c); }
    image(id, x, y, w, h) { this.cv.image(id, this.x(x), this.y(y), w * this.k, h * this.k); }
    alpha(a) { this.cv.alpha(a); }
    text(s, x, y, size, c, o) { return this.cv.text(String(s), this.x(x), this.y(y), size * this.k, c, this._o(o)) / this.k; }
    width(s, size, o) { return this.cv.textWidth(String(s), size * this.k, this._o(o)) / this.k; }
    _o(o) { return Object.assign({ literal: true }, o, o && o.spacing ? { spacing: o.spacing * this.k } : null); }
}

module.exports = { Pen };

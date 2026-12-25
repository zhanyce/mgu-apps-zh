'use strict';
/* letters.js - the baked lettering (art/atlas.json): which sizes there are, how wide a line gets, how to make it fit.
 *
 * A "set" is one size of one weight. Several sets share a font of the drawing service, told apart by a shift of the
 * character codes into the private-use plane. put() gives the string the service wants for a line in a set. */

class Letters {
  constructor(atlas) {
    this.sets = atlas.sets; this.units = atlas.units; this.icons = atlas.icons; this.fonts = {}; this.kept = new Map();
    Object.keys(atlas.fonts).forEach((name) => {
      const f = atlas.fonts[name], advance = new Map(), kerning = new Map();
      f.glyphs.split(' ').forEach((p) => { const i = p.indexOf(':'); advance.set(Number(p.slice(0, i)), Number(p.slice(p.lastIndexOf(',') + 1))); });
      (f.kerning || '').split(' ').forEach((p) => { const i = p.indexOf(':'); if (i > 0) kerning.set(p.slice(0, i), Number(p.slice(i + 1))); });
      this.fonts[name] = { line: f.line, base: f.base, advance, kerning };
    });
  }

  font(set) { return this.fonts[this.sets[set].font]; }

  /* what the lettering lacks (Greek, Chinese, emoji ...) is left out; accents it lacks fall off their letters */
  put(set, s) {
    const shift = this.sets[set].shift, have = this.font(set).advance; let out = '';
    for (const c of String(s)) {
      const k = c.codePointAt(0) + shift;
      if (have.has(k)) out += String.fromCodePoint(k);
      else for (const b of c.normalize('NFKD')) if (have.has(b.codePointAt(0) + shift)) out += String.fromCodePoint(b.codePointAt(0) + shift);
    }
    return out;
  }
  unit(set, name) { const k = this.units[set + name]; return k ? String.fromCodePoint(k) : ''; }
  icon(name) { const k = this.icons[name]; return k ? String.fromCodePoint(k) : ''; }

  /* pixels a line from put() takes */
  width(set, line) {
    const f = this.font(set); let w = 0, last = 0;
    for (const c of line) { const k = c.codePointAt(0); if (last) w += f.kerning.get(last + ',' + k) || 0; w += f.advance.get(k) || 0; last = k; }
    return w;
  }

  /* Moves the pen by px, to the right or, below 0, back to the left. The lettering has characters without a picture for it, one
   * for each power of two; one more before them turns them round. So one line of text can hold several things, each where it belongs */
  skip(px) { let s = '', n = Math.abs(Math.round(px)); for (let i = 0; n; i++, n >>= 1) if (n & 1) s += (px < 0 ? this.icon('back') : '') + this.icon('skip' + i); return s; }
  /* Things in one layer: each [x, set, line], x counted from the layer's left side; with 'right' or 'center' that is where it ends or has its middle */
  line(parts) {
    let at = 0, out = '';
    parts.forEach((p) => { if (!p || !p[2]) return; const w = this.width(p[1], p[2]), x = Math.round(p[3] === 'right' ? p[0] - w : p[3] === 'center' ? p[0] - w / 2 : p[0]); out += this.skip(x - at) + p[2]; at = x + w; });
    return out;
  }

  /* a line no wider than max: { s, w }. Too long ones end in "…" */
  fit(set, text, max) {
    const key = set + '|' + max + '|' + text, have = this.kept.get(key); if (have) return have;
    let s = this.put(set, text), w = this.width(set, s);
    if (w > max) {
      const dots = this.put(set, '…'), all = Array.from(s);
      while (all.length > 1 && this.width(set, all.join('') + dots) > max) all.pop();
      const space = String.fromCodePoint(32 + this.sets[set].shift); while (all.length > 1 && all[all.length - 1] === space) all.pop();
      s = all.join('') + dots; w = this.width(set, s);
    }
    if (this.kept.size > 60) this.kept.clear();
    const r = { s, w }; this.kept.set(key, r); return r;
  }

  /* can this be read in our lettering? Not if more than a third of it is missing */
  can(set, text) {
    const all = Array.from(String(text)).filter((c) => c.trim() !== ''); if (!all.length) return false;
    return all.filter((c) => this.put(set, c) !== '').length >= all.length * 0.67;
  }
}

module.exports = { Letters };

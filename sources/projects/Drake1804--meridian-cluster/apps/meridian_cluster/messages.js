'use strict';
/* messages.js - is BMW showing one of its own messages (Check Control) right now? Then the foot line makes room for it.
 *
 * What a list looks like and which numbers mean which color is taken from Cluster-threeads (warn.js) and the DTC scanner
 * in idrive7-apps, both MIT. The app only needs to know that there is a message; its text stays BMW's. */
const { mono } = require('./motion');

const FRESH_MS = 15000;                                      // how long BMW keeps a new one on the screen, with some to spare

/* every object in a value, however deep */
function walk(o, f, depth) {
  if (o === null || typeof o !== 'object' || depth > 8) return;
  if (Array.isArray(o)) { o.forEach((x) => walk(x, f, (depth || 0) + 1)); return; }
  f(o);
  Object.keys(o).forEach((k) => walk(o[k], f, (depth || 0) + 1));
}
const idOf = (o) => (o.ccmId !== undefined ? o.ccmId : o.cCIdentifer !== undefined ? o.cCIdentifer : o.cCIdentifier);
const isRed = (c) => c === 1 || /^RED$/i.test(String(c));

class Messages {
  constructor(clock) { this.clock = clock || mono; this.active = new Set(); this.red = new Set(); this.fresh = new Map(); this.known = false; }
  clear() { this.active.clear(); this.fresh.clear(); this.known = false; }

  /* the car's list of messages. What is on it the first time was there before this app: not news */
  list(v) {
    const t = this.clock(); let any = false;
    walk(v, (o) => {
      if (o.ccmId === undefined) return;
      any = true;
      const on = o.activeState === 'AKTIV' || o.activeState === 0;
      if (on && !this.active.has(o.ccmId)) { this.active.add(o.ccmId); if (this.known) this.fresh.set(o.ccmId, t); }
      if (!on) { this.active.delete(o.ccmId); this.fresh.delete(o.ccmId); }
    });
    if (any || (v !== null && typeof v === 'object')) this.known = true;
  }
  colors(v) { walk(v, (o) => { const id = idOf(o); if (id === undefined || o.cCColor === undefined) return; if (isRed(o.cCColor)) this.red.add(id); else this.red.delete(id); }); }
  /* the cluster puts up a new one */
  announce(v) {
    this.colors(v); let id;
    walk(v, (o) => { if (id === undefined) id = idOf(o); });
    if (id !== undefined && id !== null) this.fresh.set(id, this.clock());
  }

  /* is there something of BMW's to see? A red one counts as long as it is there. since: only what has come after that moment,
   * and not in its first instant: the word about a door is out before the door's own */
  on(since) {
    const t = this.clock(); let yes = false;
    if (since !== undefined) { this.fresh.forEach((at) => { if (at > since && t - at > 400 && t - at < FRESH_MS) yes = true; }); return yes; }
    this.fresh.forEach((at, id) => { if (t - at < FRESH_MS) yes = true; else this.fresh.delete(id); });
    this.active.forEach((id) => { if (this.red.has(id)) yes = true; });
    return yes;
  }
}

module.exports = { Messages, walk };

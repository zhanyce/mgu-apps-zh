'use strict';
/**
 * check_control.js - keep BMW's Check Control pop-up area free while a message pops up.
 *
 * The signal is the cluster's own list of Check Control messages, KombiIF statusMenuCCMessage
 * (numberCheckControlMessage1 to 3): another cluster project saw on a car that it holds a
 * pop-up's number exactly while the pop-up shows (james10424/idrive7-custom, Custom Cluster
 * 0.1.75 in its CHANGELOG and shared/car/signals.js _ccmWindow, Nov 2026), and that one message,
 * 275, stays listed after its pop-up has gone (0.1.95, Dec 2026). The same project found
 * statusActiveCCMessage "not available" on that car, and CheckControlMaster "service not
 * available" on the head unit.
 *
 * While a message that came into the list stays there, the app asks cluster-render for a
 * cut-out (RENDERER.md, cluster-render 0.8.15 to 0.8.19, `cutout(target, rect, id)` in
 * cluster_render_client.js) over WINDOW, so no layer draws there and the pop-up shows through.
 * A message in LASTING closes the window after LASTING_MS while it stays listed. WINDOW is the
 * same project's rect, "measured roughly from a photo"; idv7lol hasn't measured it.
 *
 * Node 8: CommonJS, ES2017, builtins only.
 */

/** Bottom middle of the 1920x720 panel (james10424/idrive7-custom config.checkControlWindow). */
const WINDOW = { x: 740, y: 570, w: 580, h: 150 };
/** Messages that stay listed after their pop-up (275, james10424/idrive7-custom 0.1.95). */
const LASTING = [275];
const LASTING_MS = 12000;
/** This app's id for the cut-out (0-255). */
const CUTOUT_ID = 1;

const isNum = (v) => typeof v === 'number' && isFinite(v);

/** The message numbers listed now: 0 none, 65534 an empty slot, 65535 not available. */
function listed(msg) {
  const out = [];
  [1, 2, 3].forEach((i) => {
    const n = msg && typeof msg === 'object' ? msg['numberCheckControlMessage' + i] : undefined;
    if (isNum(n) && n > 0 && n < 65534) out.push(n);
  });
  return out;
}

class CheckControlWindow {
  constructor(opts) {
    const o = opts || {};
    this.lasting = Array.isArray(o.lasting) ? o.lasting : LASTING;
    this.lastingMs = isNum(o.lastingMs) ? o.lastingMs : LASTING_MS;
    this.ids = [];
    this.openFor = [];
    this.open = false;
    this.closeAt = null;
    this.why = '';
  }

  /** The list changed (statusMenuCCMessage). Returns whether the window is open. */
  feed(msg, now) {
    const ids = listed(msg);
    const fresh = ids.filter((n) => this.ids.indexOf(n) < 0);
    this.ids = ids;
    if (fresh.length) {
      this.openFor = fresh;
      this.open = true;
      this.why = 'message ' + fresh.join(', ');
      this.closeAt = fresh.every((n) => this.lasting.indexOf(n) >= 0) ? now + this.lastingMs : null;
    } else if (this.open && !this.openFor.some((n) => ids.indexOf(n) >= 0)) {
      // the message it opened for has left the list: its pop-up is gone
      this.open = false;
      this.closeAt = null;
      this.why = '';
    }
    return this.open;
  }

  /** Time passing: a lasting message's window closes. Returns whether the window is open. */
  tick(now) {
    if (this.open && this.closeAt !== null && now >= this.closeAt) {
      this.open = false;
      this.closeAt = null;
      this.why = '';
    }
    return this.open;
  }
}

module.exports = { WINDOW, LASTING, LASTING_MS, CUTOUT_ID, listed, CheckControlWindow };
